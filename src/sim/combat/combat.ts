/**
 * CombatWorld · 战斗核心（纯规则层）。
 *
 * 负责：施放推进（帧数据）、三轴判定、命中结算（伤害接口 / 顿帧 / 击退 / 浮空 / 倒地 / 起身无敌 / 霸体破除）、
 * 投射物、区域、buff 计时、实体运动（怪 / 木桩）。
 *
 * 不负责：玩家受控移动（stepPlayer）、表现。玩家实体 motion = 'external'：
 * 场景在它能行动时调用 stepPlayer，不能行动时（受击 / 施放中 / 倒地）调用 world.stepBody()。
 *
 * 顿帧：命中后整个世界冻结 N tick（含施放帧、冷却、buff 计时），表现层照常渲染。
 */

import { KNOCKBACK_FRICTION, integrateBody, jumpVelocityFor, knockbackVelocityFor, DEFAULT_BOUNDS, type Vec3 } from '../core/body';
import { createBuffRegistry, type BuffDef } from '../core/buffs';
import { canAct, createEntity, DEFAULT_BODY, hurtboxOf, isAlive, type CombatEntity, type EntitySpawn } from '../core/entity';
import { canCancelAt, hitCountOf, phaseAt, totalFrames } from '../core/frame-data';
import { isStunned, setState } from '../core/state-machine';
import type { CastRejectionReason, SimEventBus, SimEvents } from '../events';
import { box3, boxesOverlap, type Box3 } from '../hitbox';
import type { Action } from '../input';
import { createRng, type Rng } from '../rng';
import type { ResolvedTuning } from '../tuning';
import { defaultDamage, isCounterHit, type DamageFunction, type DamageResult } from './damage';
import { COMMAND_SLOT, NO_MODIFIERS, SLOT_ACTIONS, type ActiveCast, type HitSpec, type ModifierProvider, type SkillDef, type SkillModifiers } from './skills';
import {
  WEAPON_STATUS_BUFFS,
  handleWeaponOnCast,
  handleWeaponOnHit,
  handleWeaponOnMiss,
  weaponSkillModFor,
  type WeaponProjectileRequest,
} from './weapon-effects';

export interface Projectile {
  readonly onEnd?: (pos: Readonly<Vec3>) => void;
  readonly id: number;
  readonly ownerId: number;
  readonly skillId: string;
  readonly hit: HitSpec;
  readonly mods: SkillModifiers;
  readonly chargeBonusPct: number;
  pos: Vec3;
  vel: Vec3;
  readonly radius: number;
  remainingTicks: number;
  readonly pierce: boolean;
  readonly gravity: number;
  readonly hitRegistered: Set<number>;
}

export interface AreaEffect {
  readonly id: number;
  readonly ownerId: number;
  readonly skillId: string;
  readonly hit: HitSpec;
  readonly mods: SkillModifiers;
  readonly chargeBonusPct: number;
  pos: Vec3;
  readonly z0: number;
  readonly z1: number;
  readonly radius: number;
  readonly startRadius?: number;
  readonly depthRatio: number;
  readonly hitOncePerTarget: boolean;
  readonly totalTicks: number;
  remainingTicks: number;
  readonly hitInterval: number;
  counter: number;
  hitIndex: number;
  readonly followCaster: boolean;
  readonly hitRegistered: Map<number, Set<number>>;
}

export interface CombatWorldOptions {
  tuning: ResolvedTuning;
  rng: Rng;
  /** 技能注册表（id → 定义） */
  skills: ReadonlyMap<string, SkillDef>;
  events?: SimEventBus;
  damage?: DamageFunction;
  /** 装备（异界套等）注入的技能修改器 */
  modifiers?: ModifierProvider;
  buffs?: Iterable<BuffDef> | ReadonlyMap<string, BuffDef>;
  /** 地下城抗魔门槛（formulas §6）；缺省 = 不结算抗魔 */
  antiMagicThreshold?: number;
  /**
   * 破招判定（formulas §2.3 破招 ×1.25）。缺省 = 目标处于攻击 / 技能动作中（isCounterHit）；
   * false 关闭；也可传自定义判定（如只在起手 / 有效帧内）。
   */
  counterHits?: boolean | ((target: CombatEntity) => boolean);
}

export interface HitOutcome {
  skipped: boolean;
  missed: boolean;
  damage: DamageResult;
  killed: boolean;
  hitstopTicks: number;
  armorBroken: boolean;
  targetState: CombatEntity['state'];
}

export type CastAttempt = ActiveCast | { rejected: CastRejectionReason; skillId: string | null };

/** 起身无敌 tick */
export const GETUP_INVULN_TICKS = 60;
/** 浮空落地后的默认倒地 tick */
export const DEFAULT_KNOCKDOWN_TICKS = 45;
/** 全职业全技能受击浮空高度硬上限（人物标准身高 56px 的 2.5 倍 = 140px） */
export const MAX_AIRBORNE_Z = DEFAULT_BODY.z1 * 2.5;

export class CombatWorld {
  readonly entities: CombatEntity[] = [];
  /** 进行中的施放（按施放者 id） */
  readonly casts = new Map<number, ActiveCast>();
  readonly projectiles: Projectile[] = [];
  readonly areas: AreaEffect[] = [];
  readonly buffs: ReadonlyMap<string, BuffDef>;
  readonly skills: ReadonlyMap<string, SkillDef>;
  /** 世界帧计数 */
  tick = 0;
  /** 剩余顿帧 tick */
  hitStopTicks = 0;
  /** 顿帧触发次数（测试 / 调试） */
  hitStopCount = 0;
  /** 上一次命中的快照（调试 / 试玩桥） */
  lastHit: { attackerId: number; targetId: number; damage: number; crit: boolean; tick: number } | null = null;
  /** 防递归锁：武器特效追加伤害期间置 true，避免触发二次武器特效死循环 */
  resolvingWeaponProc = false;
  private hitStopTotal = 0;

  private tuning: ResolvedTuning;
  private rng: Rng;
  private readonly events: SimEventBus | undefined;
  private readonly damageFn: DamageFunction;
  private readonly modifierProvider: ModifierProvider;
  /** 抗魔门槛（地下城属性） */
  readonly antiMagicThreshold: number | undefined;
  private readonly counterPredicate: (target: CombatEntity) => boolean;
  private nextId = 1;

  constructor(options: CombatWorldOptions) {
    this.tuning = options.tuning;
    this.rng = options.rng;
    this.events = options.events;
    this.damageFn = options.damage ?? defaultDamage;
    this.modifierProvider = options.modifiers ?? (() => NO_MODIFIERS);
    this.antiMagicThreshold = options.antiMagicThreshold;
    this.counterPredicate = options.counterHits === undefined ? isCounterHit : typeof options.counterHits === 'function' ? options.counterHits : () => false;
    const buffs = options.buffs;
    const baseBuffs = buffs instanceof Map ? buffs : createBuffRegistry(buffs ? [...(buffs as Iterable<BuffDef>)] : []);
    const mergedBuffs = new Map<string, BuffDef>(baseBuffs);
    for (const wb of WEAPON_STATUS_BUFFS) {
      if (!mergedBuffs.has(wb.id)) mergedBuffs.set(wb.id, wb);
    }
    this.buffs = mergedBuffs;
    this.skills = options.skills;
  }

  get rngSource(): Rng {
    return this.rng;
  }

  private effectiveModifiers(caster: CombatEntity, skillId: string): SkillModifiers {
    const base = this.modifierProvider(skillId);
    const wMod = weaponSkillModFor(caster.weaponId, skillId);
    if (!wMod) return base;
    return {
      damagePct: base.damagePct + (wMod.damagePct ?? 0),
      cooldownPct: base.cooldownPct + (wMod.cooldownPct ?? 0),
      mpPct: base.mpPct + (wMod.mpPct ?? 0),
      rangePct: base.rangePct + (wMod.rangePct ?? 0),
      hitsPct: base.hitsPct + (wMod.hitsPct ?? 0),
      hitstopPct: base.hitstopPct + (wMod.hitstopPct ?? 0),
    };
  }

  get stepMs(): number {
    return 1000 / 60;
  }

  /** 角色有效攻速倍率（1 + 有效攻速% / 100，钳位 [0.6, 2.0]；无 block 且无速度 buff 时恒为 1） */
  attackSpeedScaleOf(entity: CombatEntity): number {
    const block = entity.block;
    const blockAspd = block ? (block.base.aspd ?? 0) + (block.equipment.aspd ?? 0) + (block.buff.aspd ?? 0) : 0;
    const buffSpeed = entity.buffs.aggregate(this.buffs).speedPct;
    return Math.max(0.6, Math.min(2.0, 1 + (blockAspd + buffSpeed) / 100));
  }

  /** 换种子（试玩桥 setSeed 用）：影响暴击等后续随机 */
  reseed(seed: number): void {
    this.rng = createRng(seed);
  }

  // ---------- 实体 ----------

  spawn(spawn: EntitySpawn): CombatEntity {
    const entity = createEntity(this.nextId++, spawn);
    this.entities.push(entity);
    return entity;
  }

  remove(id: number): CombatEntity | undefined {
    const index = this.entities.findIndex((entity) => entity.id === id);
    if (index < 0) return undefined;
    const [entity] = this.entities.splice(index, 1);
    this.casts.delete(id);
    return entity;
  }

  get(id: number): CombatEntity | undefined {
    return this.entities.find((entity) => entity.id === id);
  }

  alive(): CombatEntity[] {
    return this.entities.filter(isAlive);
  }

  /** 攻击框（世界坐标）：从施放者身体前缘向朝向侧伸出 reach */
  attackBoxOf(caster: CombatEntity, def: SkillDef, mods: SkillModifiers = NO_MODIFIERS): Box3 | undefined {
    const range = def.range;
    if (!range) return undefined;
    const scale = 1 + mods.rangePct / 100;
    const reach = range.reach * scale;
    const cx = caster.pos.x + caster.facing * (caster.body.hw + (range.offset ?? 0) + reach / 2);
    return box3(cx, caster.pos.y, Math.max(0, reach / 2), Math.max(0, (range.depth * scale) / 2), caster.pos.z + range.z0, caster.pos.z + range.z1);
  }

  // ---------- 施放 ----------

  /**
   * 请求施放。slot 0 = 普攻（连段由 comboNext 决定），1..6 = 技能格。
   * 返回进行中的施放，或被拒绝的原因。
   */
  tryCast(casterId: number, slot: number): CastAttempt {
    const caster = this.get(casterId);
    const reject = (reason: CastRejectionReason, skillId: string | null = null): CastAttempt => {
      this.events?.emit('skill:rejected', { id: casterId, skillId: skillId ?? '', reason });
      return { rejected: reason, skillId };
    };
    if (!caster?.skills) return reject('noSkill');
    if (caster.state === 'dead' || caster.grabbedById !== undefined) return reject('state');

    const current = this.casts.get(casterId);
    let skillId: string | null;
    let resolvedSlot = slot;
    let escapingHit = false;
    if (isStunned(caster.state)) {
      const candidateId = caster.skills.slots[slot] ?? null;
      const candidateDef = candidateId ? this.skills.get(candidateId) : undefined;
      const canEscapeState = caster.state === 'hit' || caster.state === 'down';
      const hasStunBuff = caster.buffs.aggregate(this.buffs).stun;
      if (!candidateDef?.castWhileHit || !canEscapeState || hasStunBuff) {
        return reject('state', candidateId);
      }
      skillId = candidateId;
      escapingHit = true;
    } else if (current) {
      const target = slot === 0 ? 'attack' : 'skill';
      if (!canCancelAt(current.def.frame, current.frame, target)) return reject('busy', current.skillId);
      skillId = slot === 0 && current.def.comboNext ? current.def.comboNext : caster.skills.slots[slot] ?? null;
      if (slot === 0 && current.def.comboNext) resolvedSlot = 0;
    } else {
      if (!canAct(caster)) return reject('state');
      skillId = caster.skills.slots[slot] ?? null;
    }
    if (!skillId) return reject('noSkill');
    const def = this.skills.get(skillId);
    if (!def) return reject('unknown', skillId);
    if (def.onlyWhileHit && !escapingHit) return reject('state', skillId);
    if (!def.airOk && !caster.onGround && !escapingHit) return reject('state', skillId);

    const mods = this.effectiveModifiers(caster, skillId);
    if (def.cooldownTicks > 0 && caster.skills.remaining(skillId) > 0) return reject('cooldown', skillId);
    const cost = Math.ceil(def.mpCost * (1 + mods.mpPct / 100));
    if (caster.mp < cost) return reject('mp', skillId);

    // —— 扣 MP、进冷却、建施放 ——
    caster.mp -= cost;
    const cooldownTicks = Math.max(0, def.cooldownTicks * (1 + mods.cooldownPct / 100));
    caster.skills.startCooldown(skillId, cooldownTicks);
    if (escapingHit) {
      caster.hitstunTicks = 0;
      caster.knockdownTicks = 0;
      caster.vel.x = 0;
      caster.vel.y = 0;
      this.transition(caster, 'idle');
    }
    this.transition(caster, resolvedSlot === 0 ? 'attack' : 'skill');
    // 起手清掉水平与纵深残余速度：跑步、斜走、上一个冲刺留下的速度不带进原地技能（如幻影剑舞）；空中施放保留跳跃动量
    if (caster.onGround) {
      caster.vel.x = 0;
      caster.vel.y = 0;
      if (def.dash?.hopTicks && def.dash.hopTicks > 0) {
        caster.vel.z = ((def.dash.hopTicks + 1) / 2) * this.tuning.gravity * (1 / 60);
        caster.onGround = false;
      }
    }
    if (def.superArmorTicks) caster.superArmor = true;
    if (def.invulnerableTicks) caster.invulnerableTicks = Math.max(caster.invulnerableTicks, def.invulnerableTicks);
    if (def.selfBuffId) {
      if (def.toggleSelfBuff && caster.buffs.has(def.selfBuffId)) {
        caster.buffs.remove(def.selfBuffId);
        this.events?.emit('buff:ended', { id: caster.id, buffId: def.selfBuffId });
      } else {
        this.applyBuff(caster, caster, def.selfBuffId);
      }
    }
    const hits = Math.max(1, Math.round(hitCountOf(def.frame) * (1 + mods.hitsPct / 100)));
    const cast: ActiveCast = {
      skillId,
      def,
      slot: resolvedSlot,
      startTick: this.tick,
      frame: 0,
      hits,
      chargedTicks: 0,
      hitRegistered: new Map(),
      spawned: false,
    };
    this.casts.set(casterId, cast);
    this.events?.emit('skill:cast', { id: casterId, skillId, slot: resolvedSlot });
    handleWeaponOnCast(this, caster, skillId, resolvedSlot);
    return cast;
  }

  /**
   * 按技能 id 直接施放（不改变快捷栏布局）：供全职业通用 ↓+C 后跳及手搓技能使用。
   */
  tryCastSkillId(casterId: number, skillId: string): CastAttempt {
    const caster = this.get(casterId);
    if (!caster?.skills) return { rejected: 'noSkill', skillId };
    const existingSlot = caster.skills.slots.findIndex((id) => id === skillId);
    if (existingSlot > 0) return this.tryCast(casterId, existingSlot);
    const prev = caster.skills.slots[COMMAND_SLOT] ?? null;
    caster.skills.setSlot(COMMAND_SLOT, skillId);
    try {
      return this.tryCast(casterId, COMMAND_SLOT);
    } finally {
      caster.skills.setSlot(COMMAND_SLOT, prev);
    }
  }

  /** 当前施放的蓄力伤害加成（%） */
  chargeBonusOf(cast: ActiveCast): number {
    return cast.def.charge ? cast.chargedTicks * cast.def.charge.damageBonusPctPerTick : 0;
  }

  // ---------- 推进 ----------

  /** 推进一个固定步。held = 当前按住的动作（蓄力判定用）。 */
  step(dt: number, held?: ReadonlySet<Action>): void {
    this.tick++;
    if (this.hitStopTicks > 0) {
      this.hitStopTicks--;
      if (this.hitStopTicks === 0) this.events?.emit('hitstop:end', { ticks: this.hitStopTotal });
      return;
    }

    this.tickTimers();
    this.tickCasts(dt, held);
    this.tickProjectiles(dt);
    this.tickAreas();
    for (const entity of this.entities) {
      if (entity.motion === 'world') this.stepBody(entity, dt, KNOCKBACK_FRICTION);
      this.followGrab(entity);
    }
  }

  /** 实体运动（external 实体由场景在它不能行动时调用）：重力 / 地面 / 边界 / 摩擦，并处理浮空上限与落地 → 倒地 */
  stepBody(entity: CombatEntity, dt: number, frictionPerTick?: number): void {
    const result = integrateBody(entity, dt, { gravity: this.tuning.gravity, frictionPerTick, bounds: DEFAULT_BOUNDS });
    if (entity.state === 'airborne' && entity.pos.z > MAX_AIRBORNE_Z) {
      entity.pos.z = MAX_AIRBORNE_Z;
      if (entity.vel.z > 0) entity.vel.z = 0;
    }
    if (result.landed && entity.state === 'airborne') {
      entity.vel.x = 0;
      entity.vel.y = 0;
      this.transition(entity, 'down');
    }
  }

  /** 按当前高度与全局 2.5 倍人物身高浮空上限（MAX_AIRBORNE_Z）反推允许的竖直起跳速度 */
  private launchVelocityFor(target: CombatEntity, desiredHeight: number): number {
    const remaining = Math.max(0, MAX_AIRBORNE_Z - target.pos.z);
    const effective = Math.min(Math.max(0, desiredHeight), remaining);
    return effective > 0 ? jumpVelocityFor(effective, this.tuning.gravity) : 0;
  }

  private tickTimers(): void {
    for (const entity of this.entities) {
      entity.stateTicks++;
      entity.skills?.tickCooldowns();
      if (entity.invulnerableTicks > 0) entity.invulnerableTicks--;
      const buffResult = entity.buffs.tick(this.buffs);
      for (const def of buffResult.expired) this.events?.emit('buff:ended', { id: entity.id, buffId: def.id });
      for (const dot of buffResult.dots) {
        this.loseHealth(entity, dot.damage);
        this.events?.emit('buff:tick', { id: entity.id, buffId: dot.def.id, damage: dot.damage, x: entity.pos.x, y: entity.pos.y, z: entity.pos.z + entity.body.z1 });
        if (entity.hp <= 0 && entity.state !== 'dead') this.kill(entity);
      }
      if (entity.state !== 'dead') {
        for (const hot of buffResult.hots) {
          const rawHeal = Math.round(hot.healFlat + (entity.maxHp * hot.healPct) / 100);
          const nextHp = Math.min(entity.maxHp, entity.hp + Math.max(0, rawHeal));
          const actual = nextHp - entity.hp;
          entity.hp = nextHp;
          if (actual > 0) {
            this.events?.emit('buff:heal', { id: entity.id, buffId: hot.def.id, amount: actual, x: entity.pos.x, y: entity.pos.y, z: entity.pos.z + entity.body.z1 });
          }
        }
      }
      const effects = entity.buffs.aggregate(this.buffs);
      // 保留正在施放（含蓄力 frame === 0）且带有 superArmorTicks 技能的霸体，防止蓄力瞬间丢霸体或怪物同帧穿霸体打断
      const activeCast = this.casts.get(entity.id);
      const castSuperArmor = Boolean(activeCast?.def.superArmorTicks && activeCast.frame <= activeCast.def.superArmorTicks);
      entity.superArmor = entity.superArmorBase || effects.superArmor || castSuperArmor;
      if (entity.state === 'dead') continue;

      if (entity.hitstunTicks > 0) {
        entity.hitstunTicks--;
        if (entity.hitstunTicks === 0 && entity.state === 'hit') {
          entity.grabbedById = undefined;
          this.transition(entity, 'idle');
        }
      }
      if (entity.knockdownTicks > 0 && entity.state === 'down') {
        entity.knockdownTicks--;
        if (entity.knockdownTicks === 0) {
          // 仅玩家享受倒地起身无敌保护；怪物/敌人起身不白嫖 1 秒无敌，避免视觉命中却全判 MISS 丢伤害
          if (entity.team === 'player') {
            entity.invulnerableTicks = Math.max(entity.invulnerableTicks, GETUP_INVULN_TICKS);
          }
          this.transition(entity, 'idle');
        }
      }
      if (effects.stun && canAct(entity)) {
        entity.hitstunTicks = Math.max(entity.hitstunTicks, 2);
        this.transition(entity, 'hit');
      }
    }
  }

  private tickCasts(dt: number, held?: ReadonlySet<Action>): void {
    for (const [casterId, cast] of [...this.casts]) {
      const caster = this.get(casterId);
      if (!caster) {
        this.casts.delete(casterId);
        continue;
      }
      if (isStunned(caster.state)) {
        this.casts.delete(casterId);
        continue;
      }
      const def = cast.def;
      // 蓄力：按住技能键停留在施放帧，直到松手或蓄满
      if (def.charge && cast.frame === 0 && held?.has(SLOT_ACTIONS[cast.slot] ?? 'attack') && cast.chargedTicks < def.charge.maxTicks) {
        cast.chargedTicks++;
        continue;
      }
      const speedScale = def.scaleWithAspd ? this.attackSpeedScaleOf(caster) : 1;
      const prevProgress = cast.frameProgress ?? cast.frame;
      const nextProgress = def.scaleWithAspd ? prevProgress + speedScale : cast.frame + 1;
      if (def.scaleWithAspd) cast.frameProgress = nextProgress;
      const targetFrame = def.scaleWithAspd ? Math.floor(nextProgress) : cast.frame + 1;

      // 位移：按本 tick 跨过的冲刺帧分数匀速赋速，保证高/低攻速下总位移严格等于 def.dash.distance
      if (def.dash) {
        const dashEnd = def.dash.frames;
        const deltaDashFrames = Math.max(0, Math.min(dashEnd, nextProgress) - Math.min(dashEnd, prevProgress));
        caster.vel.x = deltaDashFrames > 0 ? (caster.facing * (def.dash.distance / dashEnd) * deltaDashFrames) / dt : 0;
      }

      const limit = totalFrames(def.frame, cast.hits);
      const startFrame = cast.frame + 1;
      for (let f = startFrame; f <= targetFrame; f++) {
        cast.frame = f;
        if (def.superArmorTicks && cast.frame <= def.superArmorTicks) caster.superArmor = true;
        if (def.invulnerableTicks && cast.frame === 1) caster.invulnerableTicks = Math.max(caster.invulnerableTicks, def.invulnerableTicks);
        const info = phaseAt(def.frame, cast.frame, cast.hits);
        if (!cast.spawned && info.phase === 'active') {
          cast.spawned = true;
          if (def.projectile) this.spawnProjectiles(caster, cast);
          if (def.area) this.spawnArea(caster, cast);
        }
        if (info.phase === 'active' && def.hit && def.range) this.resolveMeleeWindow(caster, cast, info.hitIndex);
        if (cast.frame >= limit) break;
      }

      if (cast.frame >= limit) {
        this.casts.delete(casterId);
        if (caster.state === 'attack' || caster.state === 'skill') this.transition(caster, caster.onGround ? 'idle' : 'jump');
        caster.superArmor = caster.superArmorBase || caster.buffs.aggregate(this.buffs).superArmor;
      }
    }
  }

  private resolveMeleeWindow(caster: CombatEntity, cast: ActiveCast, hitIndex: number): void {
    const def = cast.def;
    const mods = this.effectiveModifiers(caster, cast.skillId);
    const box = this.attackBoxOf(caster, def, mods);
    if (!box || !def.hit) return;
    for (const target of this.entities) {
      if (target.team === caster.team || !isAlive(target)) continue;
      const registered = cast.hitRegistered.get(target.id);
      if (registered?.has(hitIndex)) continue;
      if (!boxesOverlap(hurtboxOf(target), box)) continue;
      const outcome = this.applyHit(caster, target, def.hit, def, mods, this.chargeBonusOf(cast), hitIndex, caster.facing);
      if (!outcome.missed && !outcome.skipped) {
        if (!registered) cast.hitRegistered.set(target.id, new Set([hitIndex]));
        else registered.add(hitIndex);
      }
    }
  }

  private tickProjectiles(dt: number): void {
    for (const projectile of [...this.projectiles]) {
      projectile.remainingTicks--;
      if (projectile.gravity) projectile.vel.z -= projectile.gravity * dt;
      projectile.pos.x += projectile.vel.x * dt;
      projectile.pos.y += projectile.vel.y * dt;
      projectile.pos.z += projectile.vel.z * dt;
      const owner = this.get(projectile.ownerId);
      if (owner) {
        const box = box3(projectile.pos.x, projectile.pos.y, projectile.radius, projectile.radius, projectile.pos.z - projectile.radius, projectile.pos.z + projectile.radius);
        for (const target of this.entities) {
          if (!owner || target.team === owner.team || !isAlive(target) || projectile.hitRegistered.has(target.id)) continue;
          if (!boxesOverlap(hurtboxOf(target), box)) continue;
          const dir = projectile.vel.x >= 0 ? 1 : -1;
          const outcome = this.applyHit(owner, target, projectile.hit, this.skills.get(projectile.skillId) ?? null, projectile.mods, projectile.chargeBonusPct, 0, dir);
          if (outcome.missed || outcome.skipped) continue;
          projectile.hitRegistered.add(target.id);
          if (!projectile.pierce) {
            this.removeProjectile(projectile, true);
            break;
          }
        }
      }
      if (projectile.remainingTicks <= 0 || projectile.pos.z < 0) {
        this.removeProjectile(projectile, false);
      }
    }
  }

  private removeProjectile(projectile: Projectile, hit: boolean): void {
    const index = this.projectiles.indexOf(projectile);
    if (index < 0) return;
    this.projectiles.splice(index, 1);
    projectile.onEnd?.(projectile.pos);
    this.events?.emit('projectile:end', { id: projectile.id, x: projectile.pos.x, y: projectile.pos.y, z: projectile.pos.z, hit });
  }

  private tickAreas(): void {
    for (const area of [...this.areas]) {
      const owner = this.get(area.ownerId);
      if (!owner) {
        this.removeArea(area);
        continue;
      }
      if (area.followCaster) {
        area.pos.x = owner.pos.x;
        area.pos.y = owner.pos.y;
      }
      area.remainingTicks--;
      area.counter++;
      if (area.counter >= area.hitInterval) {
        area.counter = 0;
        const skill = this.skills.get(area.skillId) ?? null;
        const progress = area.totalTicks > 1 ? Math.min(1, Math.max(0, (area.totalTicks - area.remainingTicks) / area.totalTicks)) : 1;
        const curRadius = area.startRadius !== undefined ? area.startRadius + (area.radius - area.startRadius) * progress : area.radius;
        const curDepth = curRadius * area.depthRatio;
        for (const target of this.entities) {
          if (target.team === owner.team || !isAlive(target)) continue;
          const dx = Math.abs(target.pos.x - area.pos.x);
          const dy = Math.abs(target.pos.y - area.pos.y);
          if (area.depthRatio < 1) {
            const rx = Math.max(1, curRadius + target.body.hw);
            const ry = Math.max(1, curDepth + target.body.hd);
            if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 1) continue;
          } else {
            if (dx > curRadius + target.body.hw) continue;
            if (dy > curDepth + target.body.hd) continue;
          }
          const registered = area.hitRegistered.get(target.id);
          if (area.hitOncePerTarget && registered && registered.size > 0) continue;
          if (registered?.has(area.hitIndex)) continue;
          // 扩散型单次命中区域（如全屏大拔刀）仅在首个命中波次触发顿帧，避免横扫 15 怪时反复冻结整屏造成明显卡顿
          const alreadyTriggeredHitstop = area.hitOncePerTarget && area.hitRegistered.size > 0 && (area.hit.hitstopTicks ?? 0) > 0;
          const hitSpec = alreadyTriggeredHitstop ? { ...area.hit, hitstopTicks: 0 } : area.hit;
          const outcome = this.applyHit(owner, target, hitSpec, skill, area.mods, area.chargeBonusPct, area.hitIndex, owner.facing);
          if (outcome.missed || outcome.skipped) continue;
          if (!registered) area.hitRegistered.set(target.id, new Set([area.hitIndex]));
          else registered.add(area.hitIndex);
        }
        area.hitIndex++;
      }
      if (area.remainingTicks <= 0) this.removeArea(area);
    }
  }

  private removeArea(area: AreaEffect): void {
    const index = this.areas.indexOf(area);
    if (index >= 0) this.areas.splice(index, 1);
    this.events?.emit('area:end', { id: area.id, x: area.pos.x, y: area.pos.y });
  }

  private followGrab(entity: CombatEntity): void {
    if (entity.grabbedById === undefined) return;
    const grabber = this.get(entity.grabbedById);
    if (!grabber || !isAlive(grabber)) {
      entity.grabbedById = undefined;
      return;
    }
    entity.pos.x = grabber.pos.x + grabber.facing * (grabber.body.hw + entity.body.hw + 4);
    entity.pos.y = grabber.pos.y;
    entity.pos.z = grabber.pos.z;
    entity.vel.x = 0;
    entity.vel.y = 0;
    entity.vel.z = 0;
  }

  // ---------- 生成 ----------

  private spawnProjectiles(caster: CombatEntity, cast: ActiveCast): void {
    const spec = cast.def.projectile;
    if (!spec || !cast.def.hit) return;
    const mods = this.effectiveModifiers(caster, cast.skillId);
    const count = Math.max(1, spec.count ?? 1);
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * (spec.spreadDepth ?? 0);
      const projectile: Projectile = {
        id: this.nextId++,
        ownerId: caster.id,
        skillId: cast.skillId,
        hit: cast.def.hit,
        mods,
        chargeBonusPct: this.chargeBonusOf(cast),
        pos: {
          x: caster.pos.x + caster.facing * (caster.body.hw + spec.radius + 4),
          y: caster.pos.y + offset,
          z: caster.pos.z + (cast.def.range?.z0 ?? 20) + spec.radius,
        },
        vel: { x: caster.facing * spec.speed, y: 0, z: 0 },
        radius: spec.radius,
        remainingTicks: spec.lifetimeTicks,
        pierce: spec.pierce ?? false,
        gravity: spec.gravity ?? 0,
        hitRegistered: new Set(),
      };
      this.projectiles.push(projectile);
      this.events?.emit('projectile:spawn', { id: projectile.id, ownerId: caster.id, skillId: cast.skillId, x: projectile.pos.x, y: projectile.pos.y, z: projectile.pos.z, vx: projectile.vel.x, vy: projectile.vel.y, vz: projectile.vel.z, radius: projectile.radius });
    }
  }

  private spawnArea(caster: CombatEntity, cast: ActiveCast): void {
    const spec = cast.def.area;
    if (!spec || !cast.def.hit) return;
    const mods = this.effectiveModifiers(caster, cast.skillId);
    const scale = 1 + mods.rangePct / 100;
    const reach = (cast.def.range?.reach ?? 0) * scale;
    const centerOffset = spec.followCaster
      ? 0
      : spec.offset !== undefined
        ? caster.facing * spec.offset * scale
        : spec.startRadius !== undefined
          ? caster.facing * 20
          : caster.facing * reach * 0.5;
    const area: AreaEffect = {
      id: this.nextId++,
      ownerId: caster.id,
      skillId: cast.skillId,
      hit: cast.def.hit,
      mods,
      chargeBonusPct: this.chargeBonusOf(cast),
      pos: { x: caster.pos.x + centerOffset, y: caster.pos.y, z: 0 },
      z0: spec.z0 ?? 0,
      z1: spec.z1 ?? 120,
      radius: spec.radius * scale,
      startRadius: spec.startRadius !== undefined ? spec.startRadius * scale : undefined,
      depthRatio: spec.depthRatio ?? 1,
      hitOncePerTarget: spec.hitOncePerTarget ?? false,
      totalTicks: spec.ticks,
      remainingTicks: spec.ticks,
      hitInterval: Math.max(1, spec.hitInterval),
      counter: 0,
      hitIndex: 0,
      followCaster: spec.followCaster ?? false,
      hitRegistered: new Map(),
    };
    this.areas.push(area);
    this.events?.emit('area:spawn', { id: area.id, ownerId: caster.id, skillId: cast.skillId, x: area.pos.x, y: area.pos.y, z0: area.z0, z1: area.z1, radius: area.radius, ticks: area.remainingTicks });
  }

  // ---------- 武器特效辅助 ----------

  spawnWeaponProjectile(req: WeaponProjectileRequest, onEnd?: Projectile['onEnd']): void {
    const projectile: Projectile = {
      id: this.nextId++,
      ownerId: req.owner.id,
      onEnd,
      skillId: req.skillId,
      hit: req.hit,
      mods: NO_MODIFIERS,
      chargeBonusPct: 0,
      pos: { x: req.pos.x, y: req.pos.y, z: req.pos.z },
      vel: { x: req.vel.x, y: req.vel.y, z: req.vel.z },
      radius: req.radius,
      remainingTicks: req.lifetimeTicks,
      pierce: req.pierce ?? false,
      gravity: req.gravity ?? 0,
      hitRegistered: new Set(),
    };
    this.projectiles.push(projectile);
    this.events?.emit('projectile:spawn', {
      id: projectile.id,
      ownerId: req.owner.id,
      skillId: req.skillId,
      x: projectile.pos.x,
      y: projectile.pos.y,
      z: projectile.pos.z,
      vx: projectile.vel.x,
      vy: projectile.vel.y,
      vz: projectile.vel.z,
      radius: projectile.radius,
    });
  }

  emitWeaponProc(payload: SimEvents['weapon:proc']): void {
    this.events?.emit('weapon:proc', payload);
  }

  /** 护盾先吸收伤害。阶段锁只持续到下一次首领逻辑步。 */
  private loseHealth(target: CombatEntity, amount: number, attacker?: CombatEntity): number {
    if (target.mirrorGuard && attacker && attacker !== target) {
      const near = Math.abs(attacker.pos.x - target.pos.x) <= 105;
      if (near !== (target.mirrorGuard === 'near')) return 0;
    }
    if (target.frontalGuard && attacker && (attacker.pos.x - target.pos.x) * target.facing > 0) {
      amount = Math.ceil(amount / 2);
    }
    const absorbed = Math.min(target.barrier ?? 0, amount);
    if (absorbed) target.barrier = (target.barrier ?? 0) - absorbed;
    if (target.phaseFloor) amount = Math.min(amount, Math.max(0, target.hp - target.phaseFloor) + absorbed);
    target.hp = Math.max(0, target.hp - (amount - absorbed));
    return amount;
  }

  dealWeaponProcDamage(
    attacker: CombatEntity,
    target: CombatEntity,
    damage: number,
    options?: { launchHeight?: number; interruptTicks?: number; debuffId?: string },
  ): void {
    if (!isAlive(target) || damage <= 0) return;
    const amount = this.loseHealth(target, Math.max(1, Math.round(damage)), attacker);
    if (options?.debuffId) this.applyBuff(target, attacker, options.debuffId);
    if (options?.launchHeight && options.launchHeight > 0 && !target.superArmor) {
      target.vel.z = this.launchVelocityFor(target, options.launchHeight);
      target.onGround = false;
      target.knockdownTicks = DEFAULT_KNOCKDOWN_TICKS;
      this.transition(target, 'airborne');
    } else if (options?.interruptTicks && options.interruptTicks > 0) {
      this.casts.delete(target.id);
      target.hitstunTicks = Math.max(target.hitstunTicks, options.interruptTicks);
      this.transition(target, 'hit');
    }
    let killed = false;
    if (target.hp <= 0) {
      this.kill(target);
      killed = true;
    }
    this.events?.emit('combat:hit', {
      attackerId: attacker.id,
      targetId: target.id,
      skillId: null,
      hitIndex: 0,
      tick: this.tick,
      x: target.pos.x,
      y: target.pos.y,
      z: target.pos.z + target.body.z1,
      damage: amount,
      crit: false,
      killed,
      hitstopTicks: 0,
      targetState: target.state,
    });
  }

  // ---------- 命中结算 ----------

  applyBuff(target: CombatEntity, source: CombatEntity, buffId: string, options?: { permanent?: boolean }): number {
    const def = this.buffs.get(buffId);
    if (!def) return 0;
    const stacks = target.buffs.add(def, source.id, options);
    this.events?.emit('buff:added', { id: target.id, buffId, stacks });
    return stacks;
  }

  /**
   * 命中结算。knockDir：击退方向（近战 = 攻击者朝向；投射物 = 飞行方向）。
   * 顺序：无敌判定 → 伤害 → 顿帧 → 霸体破除 → 打击反馈状态（浮空 / 倒地 / 硬直 / 抓取）→ debuff → 死亡。
   */
  applyHit(
    attacker: CombatEntity,
    target: CombatEntity,
    spec: HitSpec,
    skill: SkillDef | null,
    mods: SkillModifiers,
    chargeBonusPct: number,
    hitIndex: number,
    knockDir: 1 | -1 = attacker.facing,
  ): HitOutcome {
    const anchor = { x: target.pos.x, y: target.pos.y, z: target.pos.z + target.body.z1 };
    const skillId = skill?.id ?? null;
    if (!isAlive(target)) {
      return { skipped: true, missed: false, damage: { amount: 0, crit: false }, killed: false, hitstopTicks: 0, armorBroken: false, targetState: target.state };
    }
    if (target.invulnerableTicks > 0) {
      this.events?.emit('combat:miss', { attackerId: attacker.id, targetId: target.id, skillId, ...anchor });
      handleWeaponOnMiss(this, attacker, target);
      return { skipped: false, missed: true, damage: { amount: 0, crit: false }, killed: false, hitstopTicks: 0, armorBroken: false, targetState: target.state };
    }

    const targetEffects = target.buffs.aggregate(this.buffs);
    const counter = this.counterPredicate(target);
    const roll = this.damageFn({
      attacker,
      target,
      skill,
      hit: spec,
      modifiers: mods,
      chargeBonusPct,
      targetDefensePct: targetEffects.defensePct,
      attackerEffects: attacker.buffs.aggregate(this.buffs),
      antiMagicThreshold: this.antiMagicThreshold,
      counter,
      rng: this.rng,
    });
    const amount = this.loseHealth(target, roll.amount, attacker);
    const damage = roll.amount === amount ? roll : { ...roll, amount };
    target.lastHitSkillId = skillId ?? undefined;

    const hitstopTicks = Math.max(0, Math.round((spec.hitstopTicks ?? this.defaultHitstopTicks()) * (1 + mods.hitstopPct / 100)));
    if (hitstopTicks > 0 && this.hitStopTicks < hitstopTicks) {
      this.hitStopTicks = hitstopTicks;
      this.hitStopTotal = hitstopTicks;
      this.hitStopCount++;
      this.events?.emit('hitstop:start', { ticks: hitstopTicks });
    }

    // —— 霸体：不打断；可破除的霸体扣霸体值 ——
    let armorBroken = false;
    if (target.superArmor && spec.superArmorBreak && target.superArmorHits !== undefined) {
      target.superArmorHits = Math.max(0, target.superArmorHits - spec.superArmorBreak);
      if (target.superArmorHits === 0) {
        target.buffs.removeByFlag('superArmor', this.buffs);
        target.superArmorBase = false;
        target.superArmor = false;
        armorBroken = true;
      }
    }

    if (!target.superArmor || armorBroken) {
      const dt = this.stepMs / 1000;
      const distance = spec.knockbackDistance ?? this.tuning.knockbackDistance;
      target.vel.x = knockbackVelocityFor(Math.max(0, distance), dt) * knockDir;
      const depth = spec.knockbackDepth ?? 0;
      const depthSign = target.pos.y === attacker.pos.y ? 1 : Math.sign(target.pos.y - attacker.pos.y);
      target.vel.y = knockbackVelocityFor(Math.max(0, depth), dt) * depthSign;

      if (spec.launchHeight !== undefined && spec.launchHeight > 0) {
        target.vel.z = this.launchVelocityFor(target, spec.launchHeight);
        target.onGround = false;
        target.knockdownTicks = spec.knockdownTicks ?? DEFAULT_KNOCKDOWN_TICKS;
        this.transition(target, 'airborne');
      } else if (target.state === 'airborne') {
        // 追打：保持柔和浮空但严格受 2.5 倍人物身高上限约束，绝不越打越飞上天
        target.vel.z = Math.max(target.vel.z, this.launchVelocityFor(target, 18));
        target.knockdownTicks = spec.knockdownTicks ?? DEFAULT_KNOCKDOWN_TICKS;
      } else if (spec.knockdownTicks !== undefined && spec.knockdownTicks > 0) {
        target.knockdownTicks = spec.knockdownTicks;
        this.transition(target, 'down');
      } else {
        target.hitstunTicks = Math.max(target.hitstunTicks, spec.hitstunTicks);
        this.transition(target, 'hit');
      }
      if (spec.grabTicks && spec.grabTicks > 0) {
        target.grabbedById = attacker.id;
        target.hitstunTicks = Math.max(target.hitstunTicks, spec.grabTicks);
        this.transition(target, 'hit');
      }
      if (spec.debuffId) this.applyBuff(target, attacker, spec.debuffId);
    }

    let killed = false;
    if (target.hp <= 0) {
      this.kill(target);
      killed = true;
    }

    const backAttack =
      attacker.kind === 'player' &&
      target.kind !== 'player' &&
      ((target.facing === 1 && attacker.pos.x < target.pos.x - 4) ||
        (target.facing === -1 && attacker.pos.x > target.pos.x + 4));
    this.lastHit = { attackerId: attacker.id, targetId: target.id, damage: damage.amount, crit: damage.crit, tick: this.tick };
    this.events?.emit('combat:hit', {
      attackerId: attacker.id,
      targetId: target.id,
      skillId,
      hitIndex,
      tick: this.tick,
      ...anchor,
      damage: damage.amount,
      crit: damage.crit,
      killed,
      hitstopTicks,
      targetState: target.state,
      element: damage.breakdown?.element ?? null,
      whiteDamage: damage.breakdown && damage.breakdown.white > 0 ? Math.min(damage.amount, damage.breakdown.white) : undefined,
      whiteCrit: damage.breakdown?.whiteCrit || undefined,
      counter: counter || undefined,
      backAttack: backAttack || undefined,
    });
    handleWeaponOnHit(this, attacker, target, skill, hitIndex, counter);
    return { skipped: false, missed: false, damage, killed, hitstopTicks, armorBroken, targetState: target.state };
  }

  private kill(entity: CombatEntity): void {
    entity.grabbedById = undefined;
    this.transition(entity, 'dead');
    this.events?.emit('entity:died', { id: entity.id, kind: entity.kind, x: entity.pos.x, y: entity.pos.y, z: entity.pos.z });
  }

  private defaultHitstopTicks(): number {
    return Math.round(this.tuning.hitStopMs / this.stepMs);
  }

  private transition(entity: CombatEntity, to: CombatEntity['state']): void {
    const change = setState(entity, to);
    if (change) this.events?.emit('entity:state', change);
  }
}

export function createWorld(options: CombatWorldOptions): CombatWorld {
  return new CombatWorld(options);
}
