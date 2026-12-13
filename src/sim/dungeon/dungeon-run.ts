/**
 * DungeonRun · 一次副本挑战的完整规则（纯规则层，可无头运行）。
 *
 * 职责：门槛 → 建世界（玩家 / 怪物 / Boss）→ 房间流转（刷波次 / 清空开门 / 进门换房）
 *      → 每步推进（玩家控制 + 怪物 AI + Boss 控制器 + 区域 + 环境 + 副本机制 + 战斗世界）
 *      → 连击 / 被击 / 击杀统计 → 死亡（复活币）/ 通关（评分 + 掉落接口）/ 回城 → RunResult。
 *
 * 表现场景（src/phaser/scenes/dungeon）只需要：create → 每固定步 step(dt, InputFrame) → 读状态 / 订阅事件。
 * 规则层不认识 DOM / Phaser；掉落只通过 LootProvider（由 systems 成员实现）。
 */

import type { DamageFunction } from '../combat/damage';
import { CombatWorld, type CombatWorldOptions } from '../combat/combat';
import { NO_MODIFIERS, SLOT_ACTIONS, SkillRuntime, type ModifierProvider, type SkillDef } from '../combat/skills';
import { DEFAULT_BOUNDS, KNOCKBACK_FRICTION, ROOM, type Vec3 } from '../core/body';
import { atRoomExit, exitPosition } from '../dungeon-layout';
import { canAct, DEFAULT_BODY, isAlive, type CombatEntity } from '../core/entity';
import { isStunned, setState } from '../core/state-machine';
import { createEventBus, type EventBus, type SimEventBus, type SimEvents } from '../events';
import type { InputFrame } from '../input';
import { stepPlayer } from '../player';
import { createRng, type Rng } from '../rng';
import type { ResolvedTuning } from '../tuning';
import { createBlock } from '../stats/block';
import { entityStatsFromBlock } from '../stats/panel';
import { MonsterBrain, type BrainHost, type MonsterRecord } from './ai';
import { BossController, type BossHost } from './boss';
import type { DungeonEvents } from './events';
import { antiMagicFactor, checkGate, gateOf, type GateResult } from './gate';
import { createFog, tickFog, type FogState } from './hazard';
import type { DungeonMechanic } from './mechanics';
import { evaluate, formatTicks } from './score';
import {
  DEFAULT_REVIVE_POLICY,
  DIFFICULTY_TABLE,
  NO_LOOT,
  type ActiveZone,
  type AntiMagicFactor,
  type BossSpecialDef,
  type DifficultyDef,
  type DungeonDef,
  type DungeonDifficulty,
  type GateProfile,
  type HeroTemplate,
  type LootGrant,
  type LootProvider,
  type MonsterDef,
  type RevivePolicy,
  type RoomDef,
  type RunResult,
  type ZoneSpec,
} from './schema';
import { applyAilments, rollAilments, statusOfBuffId, STATUS_BUFF_IDS } from './status';
import { createZone, tickZone } from './zones';

export type RunPhase = 'lobby' | 'room' | 'roomClear' | 'dead' | 'cleared' | 'failed' | 'aborted';

/** 连击保留间隔 tick（※ 3s） */
export const COMBO_GAP_TICKS = 180;
/** 进门需要在门边停留的 tick（※ 防误触） */
export const DOOR_DWELL_TICKS = 12;
/** 进房后玩家出生点 */
export const ROOM_ENTRY: Readonly<Vec3> = { x: 120, y: Math.round(ROOM.depth / 2), z: 0 };
/** Boss 可破霸体值（※） */
export const BOSS_SUPER_ARMOR_HITS = 8;
/** 破霸体后的硬直 / 重装间隔（※） */
export const ELITE_BREAK_STUN_TICKS = 60;
export const ELITE_ARMOR_REARM_TICKS = 240;
export const BOSS_BREAK_STUN_TICKS = 90;
export const BOSS_ARMOR_REARM_TICKS = 300;
/** 清房回复最大 HP 的百分比（※ 一期没有药水系统：清房回 30% HP、MP 回满；药水系统落地后回调） */
export const ROOM_CLEAR_HEAL_PCT = 30;

export interface DungeonRunOptions {
  readonly dungeon: DungeonDef;
  readonly difficulty: DungeonDifficulty;
  readonly hero: HeroTemplate;
  readonly monsters: ReadonlyMap<string, MonsterDef>;
  readonly skills: ReadonlyMap<string, SkillDef>;
  readonly buffs: CombatWorldOptions['buffs'];
  /** 调参（每次使用重新取，Tune 面板改了立即生效） */
  readonly tuning: () => ResolvedTuning;
  readonly seed: number;
  readonly simEvents?: SimEventBus;
  readonly events?: EventBus<DungeonEvents>;
  readonly loot?: LootProvider;
  readonly mechanic?: DungeonMechanic;
  readonly damage?: DamageFunction;
  readonly modifiers?: ModifierProvider;
  /** 玩家档案；给了就先过门槛（不通过 → phase 停在 lobby，gate 可读） */
  readonly profile?: GateProfile;
  readonly revivePolicy?: RevivePolicy;
  /**
   * 破招（×1.25）判定：缺省 = 只对「正在出手的怪物」生效（玩家破招），
   * 怪打施放中的玩家不加分（否则近身读条会被惩罚得更狠）。
   */
  readonly counterHits?: boolean | ((target: CombatEntity) => boolean);
}

export interface RunSnapshot {
  readonly phase: RunPhase;
  readonly dungeonId: string;
  readonly difficulty: DungeonDifficulty;
  readonly room: number;
  readonly roomName: string;
  readonly wave: number;
  readonly doorsOpen: boolean;
  readonly tick: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly hitsTaken: number;
  readonly kills: number;
  readonly enemies: readonly {
    id: number;
    monsterId: string;
    name: string;
    grade: string;
    hp: number;
    maxHp: number;
    state: string;
    x: number;
    y: number;
    superArmor: boolean;
    aggro: boolean;
  }[];
  readonly boss: {
    id: number;
    name: string;
    hp: number;
    maxHp: number;
    phase: number;
    phaseName: string;
    /** 进行中的特殊技 id（含潜地 burrow）；没有 = null */
    special: string | null;
    specialName: string | null;
    /** telegraph = 预警中（红框提示）；broken = 被破招硬直中；burrow = 潜地（无敌） */
    specialState: 'telegraph' | 'broken' | 'burrow' | null;
    specialRemainingTicks: number;
    specialTotalTicks: number;
    burrowed: boolean;
    /** 剩余无敌 tick（潜地 / 预警无敌） */
    invulnerableTicks: number;
  } | null;
  /** 副本专属机制给表现层的状态（安全地带 safeZone / 封印柱计时等，由各机制写入；没有 = 空对象） */
  readonly mechanicState: Readonly<Record<string, unknown>>;
  readonly zones: readonly { id: number; kind: string; x: number; y: number; radius: number; telegraph: number; remaining: number }[];
  readonly fog: { x: number; breath: number; inFog: boolean; started: boolean } | null;
  readonly hero: { hp: number; maxHp: number; mp: number; state: string; x: number; y: number; z: number; buffs: string[] };
  readonly result: RunResult | null;
  readonly gate: GateResult | null;
  readonly time: string;
}

export type DungeonEmitType = 'monster:aggro' | 'monster:blink' | 'monster:summon' | 'monster:revive' | 'monster:armor' | 'boss:heal' | 'boss:special' | 'boss:telegraphHit' | 'boss:phase';

type EmitMap = {
  'monster:aggro': { id: number; monsterId: string };
  'monster:blink': { id: number; monsterId: string; fromX: number; fromY: number; toX: number; toY: number };
  'monster:summon': { id: number; monsterId: string; x: number; y: number; by: number };
  'monster:revive': { id: number; monsterId: string; hpPct: number };
  'monster:armor': { id: number; monsterId: string; broken: boolean };
  'boss:heal': { id: number; amount: number; sourceId: number };
  'boss:special': { id: number; specialId: string; specialName: string; state: 'telegraph' | 'fire' | 'broken'; ticks: number };
  'boss:telegraphHit': { id: number; specialId: string; hits: number; needed: number };
  'boss:phase': { id: number; phase: number; name: string; hpPct: number };
};

export class DungeonRun implements BrainHost, BossHost {
  readonly dungeon: DungeonDef;
  readonly difficulty: DungeonDifficulty;
  readonly world: CombatWorld;
  readonly hero: CombatEntity;
  readonly events: EventBus<DungeonEvents>;
  readonly simEvents: SimEventBus;
  readonly rng: Rng;
  readonly seed: number;
  readonly lootProvider: LootProvider;
  readonly mechanic: DungeonMechanic | undefined;
  /** 副本机制给表现层看的中间状态（只读快照） */
  readonly mechanicState: Record<string, unknown> = {};
  readonly gate: GateResult | null;

  phase: RunPhase = 'lobby';
  roomIndex = 0;
  waveIndex = -1;
  doorsOpen = false;
  /** 本次挑战累计 tick（不含大厅；顿帧期间不涨） */
  tick = 0;
  /** 进房后的 tick（迷雾计时用） */
  roomTick = 0;
  combo = 0;
  maxCombo = 0;
  hitsTaken = 0;
  kills = 0;
  deaths = 0;
  revives = 0;
  reviveCoinsUsed = 0;
  result: RunResult | null = null;

  readonly monsters: MonsterRecord[] = [];
  readonly zones: ActiveZone[] = [];
  boss: BossController | undefined;
  fog: FogState | undefined;

  private readonly monsterDefs: ReadonlyMap<string, MonsterDef>;
  /** 技能注册表（角色 + 怪物） */
  readonly skills: ReadonlyMap<string, SkillDef>;
  private readonly tuning: () => ResolvedTuning;
  private readonly loot: LootGrant[] = [];
  private readonly revivePolicy: RevivePolicy;
  private readonly antiMagic: AntiMagicFactor;
  /** 抗魔门槛（异界本 10/40/90/110；远古 / 普通本 undefined） */
  private readonly antiMagicThreshold: number | undefined;
  private readonly difficultyDef: DifficultyDef;
  private readonly cleanups: (() => void)[] = [];
  private readonly byEntity = new Map<number, MonsterRecord>();
  private pendingWave: number | null = null;
  private waveDelay = 0;
  private doorDwell = 0;
  private lastComboTick = -9999;
  private nextZoneId = 1;

  constructor(options: DungeonRunOptions) {
    this.dungeon = options.dungeon;
    this.difficulty = options.difficulty;
    this.difficultyDef = DIFFICULTY_TABLE[options.difficulty];
    this.seed = options.seed >>> 0;
    this.rng = createRng(this.seed);
    this.monsterDefs = options.monsters;
    this.skills = options.skills;
    this.tuning = options.tuning;
    this.events = options.events ?? createEventBus<DungeonEvents>();
    this.simEvents = options.simEvents ?? createEventBus<SimEvents>();
    this.lootProvider = options.loot ?? NO_LOOT;
    this.mechanic = options.mechanic;
    this.revivePolicy = options.revivePolicy ?? DEFAULT_REVIVE_POLICY;
    this.gate = options.profile ? checkGate(options.dungeon, options.difficulty, options.profile) : null;
    const threshold = gateOf(options.dungeon, options.difficulty).antiMagic;
    this.antiMagicThreshold = threshold;
    this.antiMagic = this.gate
      ? this.gate.ok
        ? this.gate.antiMagicFactor
        : antiMagicFactor(options.profile?.antiMagic ?? 0, threshold)
      : { atkMult: 1, hpMult: 1 };

    // 抗魔：伤害侧交给 CombatWorld（stats/panel 的奖惩）；HP 侧在这里按倍率缩放
    const baseDamage = options.damage;

    this.world = new CombatWorld({
      tuning: options.tuning(),
      rng: this.rng,
      skills: options.skills,
      events: this.simEvents,
      buffs: options.buffs,
      damage: baseDamage,
      modifiers: options.modifiers,
      antiMagicThreshold: threshold,
      counterHits: options.counterHits ?? ((target) => target.team === 'enemy' && (target.state === 'attack' || target.state === 'skill')),
    });

    this.hero = this.world.spawn({
      kind: 'player',
      name: options.hero.name,
      pos: { ...ROOM_ENTRY },
      stats: {
        ...options.hero.stats,
        maxHp: Math.round(options.hero.stats.maxHp * this.antiMagic.hpMult),
        hp: Math.round(options.hero.stats.hp * this.antiMagic.hpMult),
        // 武器增幅伤害乘区：模板自带（场景从 Loadout 用 loadout.weaponAmplifyOf 读出），这里显式带进实体
        weaponAmplify: options.hero.stats.weaponAmplify,
      },
      skills: new SkillRuntime(options.hero.slots),
      body: { ...DEFAULT_BODY, ...options.hero.body },
    });

    this.bindEvents();
  }

  // ———————————————————————————————— 生命周期 ————————————————————————————————

  /** 开始（门槛不通过时什么都不做，场景读 gate 显示原因） */
  start(): void {
    if (this.gate && !this.gate.ok) return;
    if (this.phase !== 'lobby') return;
    this.mechanic?.onRunStart?.(this);
    this.events.emit('run:start', { dungeonId: this.dungeon.id, difficulty: this.difficulty, seed: this.seed });
    this.enterRoom(0);
  }

  /** 复活币复活（一期默认 0 枚 → 返回 false） */
  reviveWithCoin(): boolean {
    if (this.phase !== 'dead') return false;
    const left = this.revivePolicy.coins - this.reviveCoinsUsed;
    if (left <= 0) return false;
    this.reviveCoinsUsed++;
    this.revives++;
    const hero = this.hero;
    hero.hp = Math.max(1, Math.round(hero.maxHp * this.revivePolicy.hpPct));
    hero.mp = hero.maxMp;
    hero.state = 'idle';
    hero.stateTicks = 0;
    hero.hitstunTicks = 0;
    hero.knockdownTicks = 0;
    hero.grabbedById = undefined;
    hero.invulnerableTicks = this.revivePolicy.invulnerableTicks;
    hero.buffs.clear();
    hero.vel.x = 0;
    hero.vel.y = 0;
    hero.vel.z = 0;
    hero.pos.z = 0;
    hero.onGround = true;
    this.combo = 0;
    this.phase = this.doorsOpen ? 'roomClear' : 'room';
    this.events.emit('hero:revive', { coinsLeft: left - 1 });
    return true;
  }

  /** 回城 / 放弃 */
  abort(): RunResult {
    if (this.phase === 'cleared' || this.phase === 'failed' || this.phase === 'aborted') return this.result as RunResult;
    const result = this.buildResult('abort');
    this.result = result;
    this.phase = 'aborted';
    this.events.emit('run:abort', { roomIndex: this.roomIndex, ticks: this.tick });
    return result;
  }

  /** 死亡后放弃（无复活币）→ 失败结算 */
  giveUp(): RunResult {
    if (this.phase !== 'dead') return this.result as RunResult;
    const result = this.buildResult('fail');
    this.result = result;
    this.phase = 'failed';
    this.events.emit('run:fail', { roomIndex: this.roomIndex, ticks: this.tick });
    return result;
  }

  /** 场景销毁时取消订阅 */
  dispose(): void {
    for (const cleanup of this.cleanups.splice(0)) cleanup();
  }

  get room(): RoomDef {
    return this.dungeon.rooms[this.roomIndex] as RoomDef;
  }

  get reviveCoinsLeft(): number {
    return Math.max(0, this.revivePolicy.coins - this.reviveCoinsUsed);
  }

  get bossEntity(): CombatEntity | undefined {
    return this.boss?.entity;
  }

  // ———————————————————————————————— 每步 ————————————————————————————————

  /**
   * 一个固定步。frame = 本步输入（与 GameScene 相同的读法）。
   * 顿帧期间只推进顿帧计数（玩家 / 输入边沿由调用方保留）；大厅 / 结算阶段不推进。
   */
  step(dt: number, frame: InputFrame): void {
    if (this.phase !== 'room' && this.phase !== 'roomClear' && this.phase !== 'dead') return;
    if (this.world.hitStopTicks > 0) {
      this.world.step(dt);
      return;
    }
    this.tick++;
    const hero = this.hero;
    const alive = hero.state !== 'dead';

    // —— 玩家 ——
    if (alive) {
      const acting = canAct(hero) && !this.world.casts.has(hero.id);
      if (acting) {
        stepPlayer(hero, frame, this.heroTuning(), dt, DEFAULT_BOUNDS, this.simEvents);
        this.reflectLocomotion(frame.moveX, frame.moveY);
      } else {
        this.world.stepBody(hero, dt, isStunned(hero.state) ? KNOCKBACK_FRICTION : undefined);
      }
      if (frame.pressed.has('attack')) this.castHero(0);
      for (let slot = 1; slot < SLOT_ACTIONS.length; slot++) {
        const action = SLOT_ACTIONS[slot];
        if (action && frame.pressed.has(action)) this.castHero(slot);
      }
    }

    // —— 怪物 / Boss ——
    // Boss 控制器忙（特殊技预警 / 破招硬直 / 潜地）时大脑只刹车站桩：不再追击、不出手
    const bossEntity = this.boss?.entity;
    const bossBusy = this.boss?.busy ?? false;
    for (const record of this.monsters) {
      record.brain.busy = bossBusy && record.entity === bossEntity;
      record.brain.tick(this, dt);
    }
    this.boss?.tick(this, this.tick);

    // —— 区域 ——
    this.tickZones();

    // —— 环境（迷雾）——
    const room = this.room;
    const hazard = room.hazard;
    if (this.fog && alive && hazard?.type === 'fog') {
      tickFog(this.fog, hazard, hero, this.roomTick, { onSuffocate: (damage) => this.damageHeroDirect(damage, 'fog') });
    }

    // —— 副本机制 ——
    this.mechanic?.onTick?.(this, room, this.roomIndex);

    // —— 波次 / 清房 / 进门 ——
    this.tickWaves();
    this.tickDoors();

    // —— 战斗世界 ——
    this.world.step(dt, frame.held);

    // —— 连击超时 ——
    if (this.combo > 0 && this.tick - this.lastComboTick > COMBO_GAP_TICKS) {
      this.combo = 0;
      this.events.emit('combo:changed', { combo: 0, max: this.maxCombo });
    }
    this.roomTick++;
  }

  // ———————————————————————————————— 宿主接口（AI / Boss / 机制用） ————————————————————————————————

  addZone(spec: ZoneSpec): ActiveZone {
    const zone = createZone(spec, this.nextZoneId++);
    this.zones.push(zone);
    this.events.emit('zone:spawn', { id: zone.id, kind: zone.kind, x: zone.x, y: zone.y, radius: zone.radius, telegraphTicks: zone.telegraphTicks, ticks: zone.ticks, team: zone.team });
    return zone;
  }

  spawnMonster(monsterId: string, x: number, y: number, options: { elite?: boolean; summonedBy?: number; facing?: 1 | -1 } = {}): CombatEntity | undefined {
    const def = this.monsterDefs.get(monsterId);
    if (!def) return undefined;
    const elite = options.elite ?? def.grade === 'named';
    const eliteDef = def.elite ?? { hpMult: 1, atkMult: 1, superArmorHits: 3 };
    const eliteHp = elite ? eliteDef.hpMult : 1;
    const eliteAtk = elite ? eliteDef.atkMult : 1;
    const isBoss = def.grade === 'boss';
    const facing: 1 | -1 = options.facing ?? (this.hero.pos.x >= x ? 1 : -1);
    const maxHp = Math.round(def.stats.hp * this.difficultyDef.hpMult * eliteHp);
    const physicalAtk = (def.stats.physicalAtk ?? 0) * this.difficultyDef.atkMult * eliteAtk;
    const magicalAtk = (def.stats.magicalAtk ?? 0) * this.difficultyDef.atkMult * eliteAtk;
    const defense = def.stats.defense ?? 0;
    const critChance = def.stats.critChance ?? 0;
    // 分层属性源：走 formulas 全公式（物魔防 / 等级差 / 抗魔）；抗魔值取门槛本身 → 怪物不受奖惩
    const resist = def.grade === 'boss' ? 20 : def.grade === 'named' ? 10 : 0;
    const block = createBlock({
      level: this.dungeon.dungeonLevel,
      base: { hp: maxHp, weaponPhys: physicalAtk, weaponMag: magicalAtk, pdef: defense, mdef: defense, pcrit: critChance * 100, mcrit: critChance * 100, fireResist: resist, iceResist: resist, lightResist: resist, darkResist: resist, antiMagic: this.antiMagicThreshold ?? 0 },
    });
    const stats = entityStatsFromBlock(block, { antiMagicThreshold: this.antiMagicThreshold });
    const entity = this.world.spawn({
      kind: 'enemy',
      name: def.name,
      pos: { x, y },
      facing,
      body: { ...DEFAULT_BODY, ...def.body },
      motion: 'world',
      stats,
      skills: new SkillRuntime(elite ? (eliteDef.skills ?? def.skills) : def.skills),
      // 站桩物（封印柱等）不被打退 / 打断：命中不吃硬直与击退
      superArmor: isBoss || elite || (def.behaviors?.includes('stationary') ?? false),
      superArmorHits: isBoss ? BOSS_SUPER_ARMOR_HITS : elite ? eliteDef.superArmorHits : undefined,
    });
    const brain = new MonsterBrain(entity, def);
    if (options.summonedBy !== undefined || isBoss || def.grade === 'named') brain.aggro = true;
    const record: MonsterRecord = { entity, def, brain, spawn: { monsterId, x, y, facing }, roomId: this.roomIndex, summonedBy: options.summonedBy, elite };
    this.monsters.push(record);
    this.byEntity.set(entity.id, record);
    if (isBoss && this.dungeon.boss) {
      this.boss = new BossController(entity, this.dungeon.boss, this.tick, BOSS_SUPER_ARMOR_HITS);
    }
    return entity;
  }

  killEntity(id: number): void {
    const entity = this.world.get(id);
    if (!entity || entity.state === 'dead') return;
    this.world.applyHit(entity, entity, { damageType: 'true', damageFlat: 1e9, hitstopTicks: 0, hitstunTicks: 0, knockbackDistance: 0 }, null, NO_MODIFIERS, 0, 0);
  }

  /** 直接扣玩家 HP（窒息 / 地带外 / 后续黑水），不走命中结算；归零则走死亡流程 */
  damageHeroDirect(amount: number, cause: string): void {
    const hero = this.hero;
    if (hero.state === 'dead' || !(amount > 0)) return;
    if (cause === 'fog') this.events.emit('hero:suffocate', { damage: amount, x: hero.pos.x, y: hero.pos.y, z: hero.pos.z + hero.body.z1 });
    if (amount >= hero.hp) {
      // 致命：交给 applyHit 触发 entity:died（它要求目标还活着）
      this.world.applyHit(hero, hero, { damageType: 'true', damageFlat: amount, hitstopTicks: 0, hitstunTicks: 0 }, null, NO_MODIFIERS, 0, 0);
      return;
    }
    hero.hp = Math.max(0, hero.hp - amount);
  }

  monstersOf(monsterId: string): MonsterRecord[] {
    return this.monsters.filter((record) => record.def.id === monsterId);
  }

  countMonstersAlive(monsterId: string): number {
    return this.monstersOf(monsterId).filter((record) => isAlive(record.entity)).length;
  }

  /** BrainHost：某种怪还活着几只 */
  countAlive(monsterId: string): number {
    return this.countMonstersAlive(monsterId);
  }

  recordOf(entityId: number): MonsterRecord | undefined {
    return this.byEntity.get(entityId);
  }

  emit<K extends DungeonEmitType>(type: K, payload: EmitMap[K]): void {
    this.events.emit(type, payload as unknown as DungeonEvents[K]);
  }

  // ———————————————————————————————— BossHost ————————————————————————————————

  fireSpecial(boss: BossController, special: BossSpecialDef): void {
    this.mechanic?.onBossSpecial?.(this, boss, special);
  }

  phaseChanged(boss: BossController, phase: number): void {
    this.mechanic?.onBossPhase?.(this, boss, phase);
  }

  // ———————————————————————————————— 快照 ————————————————————————————————

  snapshot(): RunSnapshot {
    const bossEntity = this.boss?.entity;
    const special = this.boss?.specialView() ?? null;
    return {
      phase: this.phase,
      dungeonId: this.dungeon.id,
      difficulty: this.difficulty,
      room: this.roomIndex,
      roomName: this.room?.name ?? '',
      wave: this.waveIndex,
      doorsOpen: this.doorsOpen,
      tick: this.tick,
      combo: this.combo,
      maxCombo: this.maxCombo,
      hitsTaken: this.hitsTaken,
      kills: this.kills,
      enemies: this.monsters
        .filter((record) => record.entity.state !== 'dead')
        .map((record) => ({
          id: record.entity.id,
          monsterId: record.def.id,
          name: record.def.name,
          grade: record.def.grade,
          hp: record.entity.hp,
          maxHp: record.entity.maxHp,
          state: record.entity.state,
          x: record.entity.pos.x,
          y: record.entity.pos.y,
          superArmor: record.entity.superArmor,
          aggro: record.brain.aggro,
        })),
      boss:
        bossEntity && this.boss
          ? {
              id: bossEntity.id,
              name: bossEntity.name,
              hp: bossEntity.hp,
              maxHp: bossEntity.maxHp,
              phase: this.boss.phaseIndex,
              phaseName: this.boss.phaseName,
              special: special?.specialId ?? null,
              specialName: special?.specialName ?? null,
              specialState: special?.state ?? null,
              specialRemainingTicks: special?.remainingTicks ?? 0,
              specialTotalTicks: special?.totalTicks ?? 0,
              burrowed: this.boss.burrowed,
              invulnerableTicks: bossEntity.invulnerableTicks,
            }
          : null,
      zones: this.zones.map((zone) => ({ id: zone.id, kind: zone.kind, x: zone.x, y: zone.y, radius: zone.radius, telegraph: zone.telegraphRemaining, remaining: zone.remainingTicks })),
      fog: this.fog ? { x: this.fog.x, breath: this.fog.breath, inFog: this.fog.inFog, started: this.fog.started } : null,
      mechanicState: this.mechanicState,
      hero: { hp: this.hero.hp, maxHp: this.hero.maxHp, mp: this.hero.mp, state: this.hero.state, x: this.hero.pos.x, y: this.hero.pos.y, z: this.hero.pos.z, buffs: this.hero.buffs.all().map((instance) => instance.defId) },
      result: this.result,
      gate: this.gate,
      time: formatTicks(this.tick),
    };
  }

  // ———————————————————————————————— 内部 ————————————————————————————————

  /**
   * 玩家起手。地面出招（非位移技）时清掉横向 / 纵深残余速度：出招即站定，
   * 不会带着起手前的速度滑过整个施放（空中攻击保留惯性，位移技自带速度）。
   */
  private castHero(slot: number): void {
    const hero = this.hero;
    const attempt = this.world.tryCast(hero.id, slot);
    if ('rejected' in attempt) return;
    if (hero.onGround && !attempt.def.dash) {
      hero.vel.x = 0;
      hero.vel.y = 0;
    }
  }

  private heroTuning(): ResolvedTuning {
    const t = this.tuning();
    const effects = this.hero.buffs.aggregate(this.world.buffs);
    const mult = Math.max(0.2, 1 + effects.speedPct / 100);
    return effects.speedPct === 0 ? t : { ...t, moveSpeed: t.moveSpeed * mult, depthSpeed: t.depthSpeed * mult };
  }

  private reflectLocomotion(moveX: -1 | 0 | 1, moveY: -1 | 0 | 1): void {
    const hero = this.hero;
    if (!canAct(hero)) return;
    const wanted = !hero.onGround ? 'jump' : moveX !== 0 || moveY !== 0 ? 'move' : 'idle';
    if (hero.state !== wanted) setState(hero, wanted);
  }

  private enterRoom(index: number): void {
    this.roomIndex = index;
    this.waveIndex = -1;
    this.doorsOpen = false;
    this.roomTick = 0;
    this.doorDwell = 0;
    this.pendingWave = null;
    this.clearRoomEntities();
    const room = this.room;
    const hero = this.hero;
    hero.pos = { ...ROOM_ENTRY };
    hero.vel = { x: 0, y: 0, z: 0 };
    hero.facing = 1;
    if (hero.state !== 'dead' && hero.state !== 'idle') {
      hero.hitstunTicks = 0;
      hero.knockdownTicks = 0;
      hero.grabbedById = undefined;
      setState(hero, 'idle');
    }
    this.fog = room.hazard?.type === 'fog' ? createFog(room.hazard) : undefined;
    this.phase = 'room';
    this.events.emit('room:enter', { index, name: room.name, kind: room.kind, waves: room.waves.length });
    this.mechanic?.onRoomEnter?.(this, room, index);
    if (room.waves.length > 0) {
      this.pendingWave = 0;
      this.waveDelay = room.waves[0]?.delayTicks ?? 0;
    } else {
      this.clearRoom();
    }
  }

  private clearRoomEntities(): void {
    for (const record of this.monsters) this.world.remove(record.entity.id);
    this.monsters.length = 0;
    this.byEntity.clear();
    this.boss = undefined;
    this.zones.length = 0;
    this.world.projectiles.length = 0;
    this.world.areas.length = 0;
  }

  private spawnWave(index: number): void {
    const room = this.room;
    const wave = room.waves[index];
    if (!wave) return;
    this.waveIndex = index;
    for (const spawn of wave.spawns) {
      this.spawnMonster(spawn.monsterId, spawn.x, spawn.y, { elite: spawn.elite, facing: spawn.facing });
    }
    this.events.emit('room:wave', { index: this.roomIndex, wave: index, count: wave.spawns.length });
  }

  private tickWaves(): void {
    if (this.pendingWave !== null) {
      this.waveDelay--;
      if (this.waveDelay <= 0) {
        const next = this.pendingWave;
        this.pendingWave = null;
        this.spawnWave(next);
      }
      return;
    }
    if (this.phase !== 'room') return;
    // 清房只看波次刷出的怪（含假死再站起的）；召唤物（封印柱 / 自爆怪…）不阻塞清房——
    // 主人死了房间就清，它们在 clearRoom 里随之消失（不结算死亡、不掉落）
    const blocks = this.monsters.some((record) => record.summonedBy === undefined && (isAlive(record.entity) || record.brain.willRevive()));
    if (blocks) return;
    const room = this.room;
    if (this.waveIndex + 1 < room.waves.length) {
      this.pendingWave = this.waveIndex + 1;
      this.waveDelay = room.waves[this.waveIndex + 1]?.delayTicks ?? 0;
      return;
    }
    this.clearRoom();
  }

  private clearRoom(): void {
    this.phase = 'roomClear';
    this.doorsOpen = this.room.doors.length > 0;
    // 上下出口在地图中线，清房后收雾，避免玩家必须逆着毒雾返回门口。
    this.fog = undefined;
    this.boss?.release();
    this.despawnSummons();
    const room = this.room;
    // 清房喘息（※ 一期没有药水系统）：回复 ROOM_CLEAR_HEAL_PCT（30%）HP、MP 全满、清异常
    const hero = this.hero;
    if (hero.state !== 'dead') {
      const heal = Math.round(hero.maxHp * ROOM_CLEAR_HEAL_PCT / 100);
      hero.hp = Math.min(hero.maxHp, hero.hp + heal);
      hero.mp = hero.maxMp;
      hero.buffs.clear();
      if (heal > 0) this.events.emit('hero:heal', { amount: heal, x: hero.pos.x, y: hero.pos.y, z: hero.pos.z + hero.body.z1 });
    }
    this.events.emit('room:clear', { index: this.roomIndex, ticks: this.tick });
    const sides = room.doors.map((door) => door.side);
    const side = sides.includes('left') && sides.includes('right') ? 'both' : (sides[0] ?? 'both');
    if (this.doorsOpen) this.events.emit('door:open', { index: this.roomIndex, side });
    this.mechanic?.onRoomClear?.(this, room, this.roomIndex);
    if (this.roomIndex >= this.dungeon.rooms.length - 1) this.finish();
  }

  private tickDoors(): void {
    if (this.phase !== 'roomClear') return;
    const room = this.room;
    if (room.doors.length === 0) return;
    const hero = this.hero;
    if (hero.state === 'dead') return;
    let atDoor: number | null = null;
    for (const door of room.doors) {
      const atEdge = door.side === 'left' ? hero.pos.x <= DEFAULT_BOUNDS.minX + 1
        : door.side === 'right' ? hero.pos.x >= DEFAULT_BOUNDS.maxX - 1 && atRoomExit(exitPosition('right'), hero.pos)
        : atRoomExit(exitPosition(door.side), hero.pos);
      if (atEdge) {
        atDoor = door.to;
        break;
      }
    }
    if (atDoor === null) {
      this.doorDwell = 0;
      return;
    }
    this.doorDwell++;
    if (this.doorDwell < DOOR_DWELL_TICKS) return;
    const next = Math.min(this.dungeon.rooms.length - 1, atDoor);
    this.events.emit('room:leave', { index: this.roomIndex, next });
    this.enterRoom(next);
  }

  /** 清房时还活着的召唤物（封印柱 / 自爆怪等，summonedBy ≠ undefined）随主人一起消失：移出世界、不发死亡 / 掉落 */
  private despawnSummons(): void {
    for (const record of this.monsters) {
      const entity = record.entity;
      if (record.summonedBy === undefined || entity.state === 'dead') continue;
      this.world.remove(entity.id);
      setState(entity, 'dead');
    }
  }

  /** 破霸体：霸体失效 + 硬直，rearmTicks 后重装（※ 精英 60 硬直 / 4s 重装；Boss 90 / 5s） */
  private breakArmor(record: MonsterRecord): void {
    const e = record.entity;
    const isBoss = record.def.grade === 'boss';
    const stun = isBoss ? BOSS_BREAK_STUN_TICKS : ELITE_BREAK_STUN_TICKS;
    const rearm = isBoss ? BOSS_ARMOR_REARM_TICKS : ELITE_ARMOR_REARM_TICKS;
    record.brain.breakArmor(rearm, isBoss ? BOSS_SUPER_ARMOR_HITS : (record.def.elite?.superArmorHits ?? 3));
    e.buffs.removeByFlag('superArmor', this.world.buffs);
    e.hitstunTicks = Math.max(e.hitstunTicks, stun);
    if (e.state !== 'dead' && e.state !== 'hit' && e.state !== 'airborne' && e.state !== 'down') setState(e, 'hit');
    this.emit('monster:armor', { id: e.id, monsterId: record.def.id, broken: true });
  }

  private tickZones(): void {
    for (const zone of [...this.zones]) {
      const result = tickZone(zone, this.world, {
        onZoneFired: (fired) => {
          for (const record of this.monsters) record.brain.onZoneFired(fired, this);
          this.mechanic?.onZoneFired?.(this, fired);
        },
      });
      if (result.ended) {
        const index = this.zones.indexOf(zone);
        if (index >= 0) this.zones.splice(index, 1);
        this.events.emit('zone:end', { id: zone.id, kind: zone.kind, x: zone.x, y: zone.y });
      }
    }
  }

  private finish(): void {
    const room = this.room;
    const grants = this.lootProvider({
      dungeonId: this.dungeon.id,
      lootTableId: this.dungeon.lootTableId,
      difficulty: this.difficulty,
      roomIndex: this.roomIndex,
      source: 'clear',
      rng: this.rng,
      tick: this.tick,
    });
    for (const grant of grants) {
      this.loot.push(grant);
      this.events.emit('loot:grant', { ...grant, x: room.kind === 'boss' ? this.hero.pos.x : 800, y: this.hero.pos.y });
    }
    const base = this.buildResult('clear');
    const evaluation = evaluate({ ticks: this.tick, maxCombo: this.maxCombo, hitsTaken: this.hitsTaken }, this.dungeon.scoring);
    this.result = { ...base, points: evaluation.points, grade: evaluation.grade };
    this.phase = 'cleared';
    this.events.emit('run:clear', { grade: evaluation.grade, points: evaluation.points, ticks: this.tick });
  }

  private buildResult(outcome: RunResult['outcome']): RunResult {
    return {
      outcome,
      dungeonId: this.dungeon.id,
      dungeonName: this.dungeon.name,
      difficulty: this.difficulty,
      roomsCleared: outcome === 'clear' ? this.dungeon.rooms.length : this.roomIndex,
      roomsTotal: this.dungeon.rooms.length,
      kills: this.kills,
      ticks: this.tick,
      maxCombo: this.maxCombo,
      hitsTaken: this.hitsTaken,
      deaths: this.deaths,
      revives: this.revives,
      points: 0,
      grade: null,
      loot: [...this.loot],
      reviveCoinsUsed: this.reviveCoinsUsed,
      seed: this.seed,
    };
  }

  private bindEvents(): void {
    const sim = this.simEvents;
    this.cleanups.push(
      sim.on('combat:hit', (hit) => {
        const hero = this.hero;
        // 玩家命中怪：连击 + 仇恨
        if (hit.attackerId === hero.id) {
          const record = this.byEntity.get(hit.targetId);
          if (record) {
            record.brain.aggro = true;
            this.combo = this.tick - this.lastComboTick <= COMBO_GAP_TICKS ? this.combo + 1 : 1;
            this.lastComboTick = this.tick;
            if (this.combo > this.maxCombo) this.maxCombo = this.combo;
            this.events.emit('combo:changed', { combo: this.combo, max: this.maxCombo });
          }
        }
        // 怪命中玩家：被击 + 连击断 + 异常
        if (hit.targetId === hero.id) {
          this.hitsTaken++;
          if (this.combo !== 0) {
            this.combo = 0;
            this.events.emit('combo:changed', { combo: 0, max: this.maxCombo });
          }
          const attacker = this.byEntity.get(hit.attackerId);
          if (attacker?.def.ailments) {
            const rolled = rollAilments(attacker.def.ailments, this.rng);
            if (rolled.length > 0) {
              const outcome = applyAilments(this.world, hero, attacker.entity, rolled, undefined, this.rng);
              for (const status of outcome.applied) this.events.emit('ailment:applied', { id: hero.id, status, buffId: STATUS_BUFF_IDS[status] });
            }
          }
        }
        // Boss 预警期被打 → 破招计数
        if (this.boss && hit.targetId === this.boss.entity.id) this.boss.onHit(this);
        // 霸体值：每次命中扣 1（专门的 superArmorBreak 技能由战斗核心先扣），归零 → 破霸体（硬直 + 一段时间后重装）
        const armored = this.byEntity.get(hit.targetId);
        if (armored && isAlive(armored.entity) && armored.entity.superArmor && armored.entity.superArmorHits !== undefined && !armored.brain.armorBroken) {
          armored.entity.superArmorHits -= 1;
          if (armored.entity.superArmorHits <= 0) this.breakArmor(armored);
        }
      }),
    );

    this.cleanups.push(
      sim.on('entity:died', (died) => {
        if (died.kind === 'player') {
          if (this.phase === 'room' || this.phase === 'roomClear') {
            this.deaths++;
            this.phase = 'dead';
            this.combo = 0;
            this.events.emit('hero:dead', { x: died.x, y: died.y, z: died.z });
          }
          return;
        }
        if (died.kind !== 'enemy') return;
        const record = this.byEntity.get(died.id);
        if (!record) return;
        record.brain.onDeath(this);
        if (record.brain.willRevive()) return;
        if (!record.def.noLoot) {
          this.kills++;
          const grants = this.lootProvider({
            dungeonId: this.dungeon.id,
            lootTableId: this.dungeon.lootTableId,
            difficulty: this.difficulty,
            roomIndex: this.roomIndex,
            source: record.def.grade === 'boss' ? 'boss' : 'monster',
            monsterId: record.def.id,
            grade: record.def.grade,
            rng: this.rng,
            tick: this.tick,
          });
          for (const grant of grants) {
            this.loot.push(grant);
            this.events.emit('loot:grant', { ...grant, x: died.x, y: died.y });
          }
        }
      }),
    );

    // 玩家技能给怪上的异常 → 按抗性掷骰
    this.cleanups.push(
      sim.on('buff:added', (added) => {
        const status = statusOfBuffId(added.buffId);
        if (!status) return;
        const record = this.byEntity.get(added.id);
        if (!record) return;
        const chance = record.def.resist?.[status] ?? 0;
        if (chance > 0 && this.rng.chance(Math.min(1, chance))) {
          record.entity.buffs.remove(added.buffId);
          this.events.emit('ailment:resisted', { id: added.id, status });
          return;
        }
        this.events.emit('ailment:applied', { id: added.id, status, buffId: added.buffId });
      }),
    );

    // 无色感应
    this.cleanups.push(
      sim.on('skill:cast', (cast) => {
        if (cast.id !== this.hero.id || !this.boss) return;
        if (this.boss.isCubeSkill(cast.skillId, (id) => this.skills.get(id)?.cooldownTicks)) {
          this.mechanic?.onHeroCubeCast?.(this, cast.skillId);
        }
      }),
    );
  }
}

export type { SimEvents };
