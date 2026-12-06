/**
 * 怪物 AI（纯规则层）：每个怪物实体一个 MonsterBrain，每 tick 决定「走 / 停 / 出手 / 行为」。
 *
 * 原型（MonsterDef.archetype）：
 *   melee  追到攻击距离内出手（普攻；有技能且就绪时按概率优先放技能）
 *   ranged 与玩家保持 preferredRangeX，进入射程即施放；起手帧 = 预警
 *   elite  同 melee / ranged，但实体带可破霸体（由 DungeonRun 在 spawn 时套精英变体）
 *   boss   同 melee，但特殊技 / 阶段由 boss.ts 的 BossController 驱动；控制器忙时 brain.busy = true
 *   summon 不动或自爆（按 behaviors）
 *
 * 行为（behaviors，参数在 behaviorParams）：wander / blink / possess / explode / reviveOnce /
 * corpseExplosion / corpseTornado / summonBombs / healBoss / stationary —— 见 schema.ts 注释。
 * 大脑只通过 host（DungeonRun）的公开方法影响世界：tryCast / addZone / spawnMonster / killEntity。
 */

import { SLOT_COUNT } from '../combat/skills';
import type { CombatWorld } from '../combat/combat';
import { ROOM } from '../core/body';
import { canAct, isAlive, type CombatEntity } from '../core/entity';
import { setState } from '../core/state-machine';
import type { Rng } from '../rng';
import type { ActiveZone, BehaviorId, MonsterDef, SpawnDef, ZoneSpec } from './schema';

/** 大脑能调用的宿主接口（DungeonRun 实现） */
export interface BrainHost {
  readonly world: CombatWorld;
  readonly hero: CombatEntity;
  readonly rng: Rng;
  /** 当前房间的 Boss 实体（没有则 undefined） */
  readonly bossEntity: CombatEntity | undefined;
  addZone(spec: ZoneSpec): ActiveZone;
  spawnMonster(monsterId: string, x: number, y: number, options?: { elite?: boolean; summonedBy?: number; facing?: 1 | -1 }): CombatEntity | undefined;
  /** 让实体「自毁」（自爆怪爆炸后消失）：走 applyHit 的死亡流程 */
  killEntity(id: number): void;
  /** 某种怪还活着几只（回血物分摊回血量用） */
  countAlive(monsterId: string): number;
  emit(type: 'monster:aggro' | 'monster:blink' | 'monster:summon' | 'monster:revive' | 'monster:armor' | 'boss:heal', payload: Record<string, unknown>): void;
}

const WANDER_MOVE_TICKS = 36;

export class MonsterBrain {
  aggro = false;
  /** Boss 控制器专用：true 时大脑只刹车站桩 */
  busy = false;
  /** 霸体被打破后的重装倒计时（tick）；> 0 时霸体失效 */
  armorRearm = 0;
  private armorRearmHits = 3;
  private attackCooldown: number;
  private wanderTimer = 0;
  private wanderDir: -1 | 0 | 1 = 0;
  private readonly timers = new Map<string, number>();
  private reviveUsed = false;
  private reviveTimer = 0;
  private fuseZoneId: number | undefined;
  private bombCycle = 0;
  private armorTimer = 0;

  constructor(
    readonly entity: CombatEntity,
    readonly def: MonsterDef,
  ) {
    this.attackCooldown = Math.round(def.ai.cooldownTicks * 0.5);
  }

  // ---------- 查询 ----------

  has(behavior: BehaviorId): boolean {
    return this.def.behaviors?.includes(behavior) ?? false;
  }

  param(name: string, fallback: number): number {
    const raw = this.def.behaviorParams?.[name];
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
  }

  paramString(name: string): string | undefined {
    const raw = this.def.behaviorParams?.[name];
    return typeof raw === 'string' ? raw : undefined;
  }

  /** 死亡时是否会假死再站起（DungeonRun 据此不计数 / 不掉落） */
  willRevive(): boolean {
    return this.has('reviveOnce') && !this.reviveUsed;
  }

  /** 自爆引信是否已点燃 */
  get fuseLit(): boolean {
    return this.fuseZoneId !== undefined;
  }

  /** 霸体是否处于被打破状态 */
  get armorBroken(): boolean {
    return this.armorRearm > 0;
  }

  /** 距下一次可出手的剩余 tick（0 = 随时能出手；表现层预警 / 自动试玩的读条风险评估用） */
  get attackCooldownTicks(): number {
    return this.attackCooldown;
  }

  /** 能否出手（活着、受控、没在施放） */
  get canAttackNow(): boolean {
    return isAlive(this.entity) && canAct(this.entity);
  }

  /** 霸体值被打空（DungeonRun 调用）：霸体失效 rearmTicks 后重装 hits 点 */
  breakArmor(rearmTicks: number, hits: number): void {
    this.armorRearm = Math.max(1, Math.round(rearmTicks));
    this.armorRearmHits = Math.max(1, Math.round(hits));
    this.entity.superArmor = false;
    this.entity.superArmorBase = false;
    this.entity.superArmorHits = 0;
  }

  // ---------- 每步 ----------

  tick(host: BrainHost, dt: number): void {
    void dt;
    const e = this.entity;
    if (e.state === 'dead') {
      this.tickDead(host);
      return;
    }
    this.tickTimers(host);
    if (this.busy) {
      this.brake();
      return;
    }
    if (!canAct(e) || host.world.casts.has(e.id)) return;
    if (!isAlive(host.hero)) {
      this.brake();
      return;
    }

    const acted = this.tickBehaviors(host);
    if (acted) return;
    this.tickCombat(host);
  }

  /** 死亡瞬间回调（DungeonRun 在 entity:died 时调用）：尸体爆炸 / 龙卷 */
  onDeath(host: BrainHost): void {
    const e = this.entity;
    if (this.has('corpseExplosion')) {
      host.addZone({
        kind: 'explosion',
        ownerId: e.id,
        team: 'enemy',
        x: e.pos.x,
        y: e.pos.y,
        radius: this.param('radius', 100),
        z0: 0,
        z1: 120,
        telegraphTicks: this.param('telegraphTicks', 24),
        ticks: 1,
        hitInterval: 1,
        hit: { damageFlat: this.param('damageFlat', 2000), damageType: 'true', hitstopTicks: 4, hitstunTicks: 20, knockbackDistance: 90, knockdownTicks: 30 },
      });
    }
    if (this.has('corpseTornado')) {
      host.addZone({
        kind: 'tornado',
        ownerId: e.id,
        team: 'enemy',
        x: e.pos.x,
        y: e.pos.y,
        radius: this.param('radius', 70),
        z0: 0,
        z1: 140,
        telegraphTicks: this.param('telegraphTicks', 20),
        ticks: this.param('ticks', 180),
        hitInterval: this.param('hitInterval', 15),
        vx: e.facing * this.param('vx', 140),
        hit: { damageFlat: this.param('damageFlat', 700), damageType: 'true', hitstopTicks: 0, hitstunTicks: 10, launchHeight: 40, knockdownTicks: 30 },
      });
    }
  }

  /** 区域结算回调：自爆怪的引信区域生效 → 自毁 */
  onZoneFired(zone: ActiveZone, host: BrainHost): void {
    if (zone.id === this.fuseZoneId) {
      this.fuseZoneId = undefined;
      host.killEntity(this.entity.id);
    }
  }

  // ---------- 内部 ----------

  private tickTimers(host: BrainHost): void {
    if (this.attackCooldown > 0) this.attackCooldown--;
    for (const [key, value] of this.timers) {
      if (value <= 1) this.timers.delete(key);
      else this.timers.set(key, value - 1);
    }
    if (this.armorTimer > 0) {
      this.armorTimer--;
      if (this.armorTimer === 0) this.entity.superArmorBase = false;
    }
    if (this.armorRearm > 0) {
      this.armorRearm--;
      if (this.armorRearm === 0) {
        // 重装霸体（怪物还活着才重装）
        if (this.entity.state !== 'dead') {
          this.entity.superArmorBase = true;
          this.entity.superArmor = true;
          this.entity.superArmorHits = this.armorRearmHits;
          host?.emit('monster:armor', { id: this.entity.id, monsterId: this.def.id, broken: false });
        }
      }
    }
    if (this.wanderTimer > 0) this.wanderTimer--;
  }

  private timer(name: string): number {
    return this.timers.get(name) ?? 0;
  }

  private setTimer(name: string, ticks: number): void {
    this.timers.set(name, Math.max(1, Math.round(ticks)));
  }

  private brake(): void {
    this.entity.vel.x = 0;
    this.entity.vel.y = 0;
    this.reflectState(false);
  }

  private speedMult(world: CombatWorld): number {
    const effects = this.entity.buffs.aggregate(world.buffs);
    return Math.max(0.2, 1 + effects.speedPct / 100);
  }

  /** 朝目标移动；返回是否在动 */
  private steer(host: BrainHost, vx: -1 | 0 | 1, vy: -1 | 0 | 1): boolean {
    const e = this.entity;
    const mult = this.speedMult(host.world);
    e.vel.x = vx * this.def.speed.x * mult;
    e.vel.y = vy * this.def.speed.y * mult;
    const moving = vx !== 0 || vy !== 0;
    this.reflectState(moving);
    return moving;
  }

  private reflectState(moving: boolean): void {
    const e = this.entity;
    if (!canAct(e)) return;
    const wanted = moving ? 'move' : 'idle';
    if (e.state !== wanted) setState(e, wanted);
  }

  /** 行为：返回 true = 本步已行动（不再做普通战斗逻辑） */
  private tickBehaviors(host: BrainHost): boolean {
    const e = this.entity;
    const hero = host.hero;
    const dx = hero.pos.x - e.pos.x;
    const dy = hero.pos.y - e.pos.y;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);

    // 自爆：引信已点燃 → 站桩等爆
    if (this.has('explode')) {
      if (this.fuseLit) {
        this.brake();
        return true;
      }
      if (this.aggro && adx <= this.def.ai.attackRangeX + hero.body.hw && ady <= this.def.ai.attackRangeY) {
        const zone = host.addZone({
          kind: 'explosion',
          ownerId: e.id,
          team: 'enemy',
          x: e.pos.x,
          y: e.pos.y,
          radius: this.param('radius', 90),
          z0: 0,
          z1: this.param('z1', 120),
          telegraphTicks: this.param('fuseTicks', 30),
          ticks: 1,
          hitInterval: 1,
          followOwnerId: e.id,
          hit: { damageFlat: this.param('damageFlat', 2500), damageType: 'true', hitstopTicks: 4, hitstunTicks: 20, knockbackDistance: 120, knockdownTicks: 36 },
        });
        this.fuseZoneId = zone.id;
        this.brake();
        return true;
      }
      return false;
    }

    // 召唤自爆怪：周期无敌 + 召唤 1 → 3 → 6
    if (this.has('summonBombs')) {
      if (this.armorTimer > 0) {
        this.brake();
        return true;
      }
      if (this.aggro && this.timer('summon') <= 0) {
        const invuln = this.param('invulnTicks', 150);
        e.invulnerableTicks = Math.max(e.invulnerableTicks, invuln);
        e.superArmorBase = true;
        e.superArmor = true;
        this.armorTimer = invuln;
        const counts = this.parseCounts(this.paramString('counts') ?? '1,3,6');
        const count = counts[this.bombCycle % counts.length] ?? 1;
        this.bombCycle++;
        const monsterId = this.paramString('monsterId') ?? 'gt_bomb_ghost';
        for (let i = 0; i < count; i++) {
          const x = 120 + host.rng.next() * (ROOM.width - 240);
          const y = 20 + host.rng.next() * (ROOM.depth - 40);
          const spawned = host.spawnMonster(monsterId, x, y, { summonedBy: e.id });
          if (spawned) host.emit('monster:summon', { id: spawned.id, monsterId, x, y, by: e.id });
        }
        this.setTimer('summon', this.param('everyTicks', 480));
        this.brake();
        return true;
      }
    }

    // 瞬移：离得远时闪到玩家附近
    if (this.has('blink') && this.aggro && this.timer('blink') <= 0 && adx > 180) {
      const side: 1 | -1 = host.rng.chance(0.5) ? 1 : -1;
      const fromX = e.pos.x;
      const fromY = e.pos.y;
      e.pos.x = Math.min(ROOM.width - 80, Math.max(80, hero.pos.x + side * host.rng.range(60, 110)));
      e.pos.y = hero.pos.y;
      e.vel.x = 0;
      e.vel.y = 0;
      this.setTimer('blink', this.param('everyTicks', 150));
      host.emit('monster:blink', { id: e.id, monsterId: this.def.id, fromX, fromY, toX: e.pos.x, toY: e.pos.y });
      return true;
    }

    // 附身：贴近后长起手施放（起手 = 预警，玩家可走开）
    if (this.has('possess') && this.aggro && this.timer('possess') <= 0 && adx <= 70 + hero.body.hw && ady <= 18) {
      const skillId = this.paramString('possessSkillId') ?? 'gt_possess';
      const slot = this.slotOf(skillId);
      if (slot !== undefined) {
        const attempt = host.world.tryCast(e.id, slot);
        if (!('rejected' in attempt)) {
          this.setTimer('possess', this.param('possessEveryTicks', 240));
          this.brake();
          return true;
        }
      }
    }

    // 给 Boss 回血（封印柱）：hpPct 是「同类回血物每秒合计」的比例，多根同时在场时分摊
    if (this.has('healBoss') && this.timer('heal') <= 0) {
      const boss = host.bossEntity;
      if (boss && isAlive(boss)) {
        const sharers = Math.max(1, host.countAlive(this.def.id));
        const amount = Math.round((this.param('hpPct', 0.5) / 100) * boss.maxHp / sharers);
        boss.hp = Math.min(boss.maxHp, boss.hp + amount);
        host.emit('boss:heal', { id: boss.id, amount, sourceId: e.id });
      }
      this.setTimer('heal', this.param('everyTicks', 60));
    }

    return false;
  }

  /** 普通战斗：追击 / 保持距离 / 出手 */
  private tickCombat(host: BrainHost): void {
    const e = this.entity;
    const hero = host.hero;
    const p = this.def.ai;
    const dx = hero.pos.x - e.pos.x;
    const dy = hero.pos.y - e.pos.y;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);

    if (!this.aggro) {
      if (adx <= p.aggroRangeX && ady <= p.aggroRangeY) {
        this.aggro = true;
        host.emit('monster:aggro', { id: e.id, monsterId: this.def.id });
      } else {
        this.tickWander(host);
        return;
      }
    }

    if (dx !== 0) e.facing = dx > 0 ? 1 : -1;
    const stationary = this.has('stationary') || p.aggroRangeX <= 0;
    const inRangeX = adx <= p.attackRangeX + hero.body.hw;
    const inRangeY = ady <= p.attackRangeY;

    let vx: -1 | 0 | 1 = 0;
    let vy: -1 | 0 | 1 = 0;
    if (!stationary) {
      if (this.def.archetype === 'ranged') {
        const preferred = p.preferredRangeX ?? p.attackRangeX * 0.6;
        if (adx < preferred * 0.7) vx = dx > 0 ? -1 : 1;
        else if (adx > p.attackRangeX) vx = dx > 0 ? 1 : -1;
      } else if (!inRangeX) {
        vx = dx > 0 ? 1 : -1;
      }
      if (ady > 6) vy = dy > 0 ? 1 : -1;
    }
    this.steer(host, vx, vy);

    if (!(inRangeX && inRangeY) || this.attackCooldown > 0) return;
    // 玩家倒地 / 浮空时不追打（※ 给起身留余地；自爆怪照常点燃引信）
    if (hero.state === 'down' || hero.state === 'airborne') return;
    // 先按概率放就绪的技能（槽 1..6），再普攻
    for (let slot = 1; slot < SLOT_COUNT; slot++) {
      const skillId = e.skills?.slots[slot];
      if (!skillId || !e.skills?.isReady(skillId)) continue;
      if (host.rng.chance(0.3)) {
        const attempt = host.world.tryCast(e.id, slot);
        if (!('rejected' in attempt)) {
          this.resetCooldown(host);
          return;
        }
      }
    }
    const basicId = e.skills?.slots[0];
    if (basicId && e.skills?.isReady(basicId)) {
      const attempt = host.world.tryCast(e.id, 0);
      if (!('rejected' in attempt)) this.resetCooldown(host);
    }
  }

  private resetCooldown(host: BrainHost): void {
    const jitter = this.def.ai.cooldownJitter ?? 0;
    this.attackCooldown = this.def.ai.cooldownTicks + (jitter > 0 ? host.rng.int(0, jitter) : 0);
  }

  private tickWander(host: BrainHost): void {
    if (!this.has('wander')) {
      this.brake();
      return;
    }
    if (this.wanderTimer <= 0) {
      // 一半时间站着，一半时间随机走一小段
      if (host.rng.chance(0.5)) {
        this.wanderTimer = host.rng.int(60, 150);
        this.wanderDir = 0;
      } else {
        this.wanderTimer = WANDER_MOVE_TICKS;
        this.wanderDir = host.rng.chance(0.5) ? 1 : -1;
        this.entity.facing = this.wanderDir;
      }
    }
    if (this.wanderDir !== 0) this.steer(host, this.wanderDir, 0);
    else this.brake();
  }

  private slotOf(skillId: string): number | undefined {
    const slots = this.entity.skills?.slots ?? [];
    const index = slots.indexOf(skillId);
    return index >= 0 ? index : undefined;
  }

  private parseCounts(raw: string): number[] {
    const out = raw
      .split(',')
      .map((part) => Number.parseInt(part.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
    return out.length > 0 ? out : [1];
  }

  private tickDead(host: BrainHost): void {
    if (!this.willRevive()) return;
    this.reviveTimer++;
    if (this.reviveTimer < this.param('delayTicks', 60)) return;
    this.reviveUsed = true;
    const e = this.entity;
    const hpPct = this.param('hpPct', 30);
    e.hp = Math.max(1, Math.round((e.maxHp * hpPct) / 100));
    e.state = 'idle';
    e.stateTicks = 0;
    e.hitstunTicks = 0;
    e.knockdownTicks = 0;
    e.invulnerableTicks = 60;
    e.vel.x = 0;
    e.vel.y = 0;
    e.vel.z = 0;
    e.pos.z = 0;
    e.onGround = true;
    this.aggro = true;
    host.emit('monster:revive', { id: e.id, monsterId: this.def.id, hpPct });
  }
}

/** DungeonRun 里的怪物记录 */
export interface MonsterRecord {
  readonly entity: CombatEntity;
  readonly def: MonsterDef;
  readonly brain: MonsterBrain;
  readonly spawn: SpawnDef;
  readonly roomId: number;
  readonly summonedBy?: number;
  /** 精英变体是否生效 */
  readonly elite: boolean;
}
