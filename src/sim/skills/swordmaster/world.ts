/**
 * SwordmasterCombatWorld · 剑魂战斗世界（纯规则层）。
 *
 * 以 CombatWorld 子类的方式接入，只用基类的公开扩展点（spawn / step / tryCast / applyHit 覆写 +
 * 注入 DamageFunction + ModifierProvider + 合并 buff 注册表），不改核心：
 *   - spawn：带 sm_ 技能槽的玩家自动登记为剑魂（太刀），并自动施加常驻 buff 破极兵刃 / 刀魂之卡赞
 *   - step：常驻 buff 到期前 1s 自动续（PERSISTENT_BUFF_REFRESH_TICKS）
 *   - applyHit：按命中序号取分段 HitSpec（破军升龙击 / 猛龙断空斩 / 暴风式 / 斩龙击 / 流星落 / 万剑归宗）、
 *               蓄力末段追加固伤（破空斩爆炸）、极限境界追加固伤（后跳斩 / 猛龙旋风 / 破军暴风式 / 剑舞影子）、
 *               暴击时给目标叠斩铁式减防
 *   - recover：受身蹲伏（倒地立即起身）
 *   - setWeapon / setLoadout：换武器（技能槽换成武器变体 + 疾影手）/ 换技能页
 *
 * 场景接入：把 `new CombatWorld({...})` 换成 `createSwordmasterWorld({...})`（非剑魂攻击者走默认伤害公式，可通用）。
 */

import { DEFAULT_BOUNDS } from '../../core/body';
import type { BuffDef } from '../../core/buffs';
import { canCancelAt, hitCountOf } from '../../core/frame-data';
import { isAlive, type CombatEntity, type EntitySpawn } from '../../core/entity';
import type { Action } from '../../input';
import type { Rng } from '../../rng';
import { CombatWorld, type CastAttempt, type CombatWorldOptions, type HitOutcome } from '../../combat/combat';
import { NO_MODIFIERS, type HitSpec, type SkillDef, type SkillModifiers } from '../../combat/skills';
import { SM, baseSkillIdOf, scaledPercent, type WeaponType } from './common';
import { SWORDMASTER_BUFFS } from './buffs';
import { SM_BADAO_PHASES, SM_MENGLONG_PHASES, SM_POJUN_PHASES } from './arts';
import { SM_BAOFENG_PHASES, SM_ZHANLONG_PHASES } from './awakening';
import { SHENKONG_EXPLOSION_FLAT, SM_LIUXING_PHASES, SM_WANJIAN_PHASES, WANJIAN_CHUANYUN_PERCENT, WANJIAN_WANJIUE_PERCENT } from './second';
import { jixianExtraFlatBase, quickhandProcOnSwitch, tryQuickGetup } from './passives';
import { buffDefList, createSwordmasterRules, type SwordmasterRules } from './rules';
import { SWORDMASTER_DEFAULT_LOADOUT_ID, buildSwordmasterSlots, getSwordmasterLoadout, type SkillLoadout } from './loadouts';

export interface SwordmasterWorldOptions extends CombatWorldOptions {
  /** 剑魂规则（缺省按传入 buff 注册表 + 一期预设被动创建） */
  rules?: SwordmasterRules;
  /**
   * 常驻 buff（规格 §4：破极兵刃 / 刀魂之卡赞 出生自动施加 + 到期自动续）；缺省 true。
   * 测试 / 伤害基线（规格 §1「无 buff」实测）可关掉，以便按裸面板核对数值。
   */
  persistentBuffs?: boolean;
}

/** 多阶段技能的分段 HitSpec（按命中序号取；缺段 = 沿用最后一段） */
export const SWORDMASTER_HIT_PHASES: Readonly<Record<string, readonly Partial<HitSpec>[]>> = {
  [SM.badao]: SM_BADAO_PHASES,
  [SM.pojun]: SM_POJUN_PHASES,
  [SM.menglong]: SM_MENGLONG_PHASES,
  [SM.baofeng]: SM_BAOFENG_PHASES,
  [SM.zhanlong]: SM_ZHANLONG_PHASES,
  [SM.liuxing]: SM_LIUXING_PHASES,
  [SM.wanjian]: SM_WANJIAN_PHASES,
};

/** 万剑归宗 30s 背剑浮游态：其他技能/普攻命中时召唤高空天降流星剑的概率与内部冷却 */
export const WANJIAN_METEOR_PROC_CHANCE = 0.75;
export const WANJIAN_METEOR_COOLDOWN_TICKS = 10;
export const WANJIAN_METEOR_DELAY_TICKS = 8;

/** 天降流星剑事件（规则层生成，表现层读取并绘制高空斜坠穿插仙剑） */
export interface WanjianMeteorStrike {
  readonly id: number;
  readonly spawnTick: number;
  readonly casterId: number;
  readonly targetId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly facing: 1 | -1;
  delayTicks: number;
}

/** 万剑归宗二段「万剑诀·天剑镇魂」多阶段悬空吊起控制 + 万剑穿心 + 终结大爆炸状态机 */
export interface WanjianFinisherState {
  readonly id: number;
  readonly startTick: number;
  readonly casterId: number;
  readonly targetId: number | null;
  readonly x: number;
  readonly y: number;
  readonly facing: 1 | -1;
  elapsedTicks: number;
  readonly totalTicks: number;
  readonly liftTicks: number;
  readonly barrageEndTicks: number;
  readonly explodeTick: number;
  exploded: boolean;
}

function targetPriorityScore(entity: CombatEntity): number {
  if (entity.rank === 'boss') return 3;
  if (entity.rank === 'elite') return 2;
  if (entity.rank === 'mob') return 1;
  return 0;
}

/** 蓄力后末段追加的固伤基准（k × 1000） */
export const CHARGED_LAST_HIT_FLAT: Readonly<Record<string, number>> = {
  [SM.shenkong]: SHENKONG_EXPLOSION_FLAT,
};

/**
 * 常驻 buff（规格 §4）：破极兵刃（120s）/ 刀魂之卡赞（20s）不再是技能格技能，
 * 玩家实体出生时自动施加，并在到期前 PERSISTENT_BUFF_REFRESH_TICKS 内由规则层自动续。
 * 卡赞是地面阵，这里按规格简化为「实体自身带 buff（力 / 智 +150）」，不再画阵。
 */
export const SWORDMASTER_PERSISTENT_BUFFS: readonly string[] = [SM.poji, SM.kazan];
/** 到期前多少 tick 自动续常驻 buff（1s） */
export const PERSISTENT_BUFF_REFRESH_TICKS = 60;

function mergeBuffRegistry(buffs: CombatWorldOptions['buffs']): Map<string, BuffDef> {
  const merged = new Map<string, BuffDef>();
  for (const def of buffDefList(buffs)) merged.set(def.id, def);
  for (const def of SWORDMASTER_BUFFS) merged.set(def.id, def);
  return merged;
}

/**
 * 按命中序号取多阶段技能的分段 HitSpec。
 * 段数 = frame.hits；frame.hits 缺省（多段由区域 / 投射物次数决定，如暴风式 / 流星落）时以表长为准。
 * 表长 = 段数：逐段对应（越界沿用末段）。
 * 表长 ≠ 段数（武器变体显式改了段数，如短剑猛龙 7 段 vs 太刀 5 段表）：只有最后一次命中取终结段
 * （浮空 / 释放抓取），之前的全部取首段非终结段 —— 短剑猛龙 = 268% × 6 + 537%，
 * 总百分比与变体本体（2145%）一致，且不会第 5 段就浮空把目标打出院。
 */
export function phaseSpecForHit(phases: readonly Partial<HitSpec>[], hitIndex: number, declaredHits?: number): Partial<HitSpec> | undefined {
  const last = phases.length - 1;
  const hits = declaredHits === undefined ? phases.length : Math.max(1, Math.floor(declaredHits));
  if (hits === phases.length) return phases[Math.min(Math.max(0, hitIndex), last)];
  return phases[hitIndex >= hits - 1 ? last : 0];
}

/** 按命中序号解析 HitSpec：分段表 + 固伤追加（极限境界均摊、蓄力末段） */
export function resolveSwordmasterHitSpec(
  skill: SkillDef,
  spec: HitSpec,
  hitIndex: number,
  chargeBonusPct: number,
  rules: SwordmasterRules,
): HitSpec {
  const base = baseSkillIdOf(skill.id);
  let out: HitSpec = spec;
  const isCustomTestSpec = skill.hit !== undefined && spec !== skill.hit && spec.damagePercent !== skill.hit.damagePercent;
  const phases = isCustomTestSpec ? undefined : SWORDMASTER_HIT_PHASES[base];
  if (phases && phases.length > 0) {
    const phase = phaseSpecForHit(phases, hitIndex, skill.frame.hits);
    if (phase) out = { ...out, ...phase };
  }
  const hits = hitCountOf(skill.frame);
  const jixianFlat = jixianExtraFlatBase(base, rules.levels);
  if (jixianFlat > 0) out = { ...out, damageFlat: (out.damageFlat ?? 0) + jixianFlat / hits };
  const chargedFlat = chargeBonusPct > 0 ? (CHARGED_LAST_HIT_FLAT[base] ?? 0) : 0;
  if (chargedFlat > 0 && hitIndex >= hits - 1) out = { ...out, damageFlat: (out.damageFlat ?? 0) + chargedFlat };
  return out;
}

/** 常驻 buff 是否需要续：身上没有（被驱散 / 从未施加）或剩余时间 ≤ 刷新窗 */
export function persistentBuffNeedsRefresh(entity: CombatEntity, buffId: string, refreshTicks = PERSISTENT_BUFF_REFRESH_TICKS): boolean {
  return !entity.buffs.has(buffId) || entity.buffs.remainingOf(buffId) <= refreshTicks;
}

export class SwordmasterCombatWorld extends CombatWorld {
  readonly rules: SwordmasterRules;
  /** 是否启用常驻 buff（出生自动施加 + 到期自动续） */
  readonly persistentBuffsEnabled: boolean;
  private readonly loadouts = new Map<number, string>();
  private readonly smRng: Rng;
  private primarySwordmaster: CombatEntity | undefined;
  private wanjianSeq = 1;
  private readonly wanjianMeteorCd = new Map<number, number>();
  private readonly pendingWanjianMeteors: WanjianMeteorStrike[] = [];
  private resolvingWanjianExtra = false;
  /** 最近触发的高空天降流星剑事件（供表现层消费播放） */
  readonly wanjianMeteorEvents: WanjianMeteorStrike[] = [];
  /** 进行中的万剑诀二段悬空吊起 + 万剑穿心 + 终结爆炸状态（供规则与表现层同步） */
  activeWanjianFinisher: WanjianFinisherState | null = null;
  /** 最近一次万剑归宗二段「万剑诀·天剑镇魂」的触发快照（供表现层启动全套 3.3s 演出） */
  lastWanjianFinisher: { id: number; tick: number; casterId: number; targetId: number | null; x: number; y: number; facing: 1 | -1 } | null = null;

  constructor(options: SwordmasterWorldOptions) {
    const buffs = mergeBuffRegistry(options.buffs);
    const rules = options.rules ?? createSwordmasterRules({ buffs });
    super({
      ...options,
      buffs,
      damage: options.damage ?? rules.damage,
      // 剑魂自身不再叠加姿态修改器：外部（异界套）修改器原样透传，rules.modifierProviderFor 恒为 NO_MODIFIERS
      modifiers: (skillId) => (options.modifiers ?? (() => NO_MODIFIERS))(skillId),
    });
    this.rules = rules;
    this.smRng = options.rng;
    // 必须在 super() 之后赋值（基类构造期间不会触发 spawn，延迟一拍赋值不影响出生自动施加）
    this.persistentBuffsEnabled = options.persistentBuffs ?? true;
  }

  // ---------- 登记 ----------

  override spawn(spawn: EntitySpawn): CombatEntity {
    const entity = super.spawn(spawn);
    if (spawn.kind === 'player' && spawn.skills?.slots.some((id) => id !== null && baseSkillIdOf(id).startsWith('sm_'))) this.register(entity);
    return entity;
  }

  /** 登记为剑魂（第一个登记的作为主剑魂）；自动施加常驻 buff（破极兵刃 / 刀魂之卡赞） */
  register(entity: CombatEntity, weapon?: WeaponType): void {
    this.rules.registerSwordmaster(entity.id, weapon ?? this.rules.weaponOf(entity));
    this.primarySwordmaster ??= entity;
    if (!this.loadouts.has(entity.id)) this.loadouts.set(entity.id, SWORDMASTER_DEFAULT_LOADOUT_ID);
    if (this.persistentBuffsEnabled) this.applyPersistentBuffs(entity);
  }

  /** 施加（或续）全部常驻 buff；传 permanent=true 时设为永久无限（进图实战口径） */
  applyPersistentBuffs(entity: CombatEntity, options?: { permanent?: boolean }): string[] {
    const applied: string[] = [];
    for (const buffId of SWORDMASTER_PERSISTENT_BUFFS) {
      if (!this.buffs.has(buffId)) continue; // 注册表没并入（如裸用剑魂世界）时静默跳过
      this.applyBuff(entity, entity, buffId, options);
      applied.push(buffId);
    }
    return applied;
  }

  isSwordmaster(entity: CombatEntity): boolean {
    return this.rules.isSwordmaster(entity);
  }

  // ---------- 施放（支持万剑归宗 30s 背剑浮游态 + 二段按键触发「万剑诀」终结） ----------

  override tryCast(casterId: number, slot: number): CastAttempt {
    const caster = this.get(casterId);
    const slotSkillId = caster?.skills?.slots[slot] ?? null;
    if (
      caster &&
      slotSkillId &&
      baseSkillIdOf(slotSkillId) === SM.wanjian &&
      caster.buffs.has(SM.wanjianAura) &&
      (caster.skills?.remaining(slotSkillId) ?? 0) > 0 &&
      !this.casts.has(casterId)
    ) {
      this.triggerWanjianFinisher(casterId);
      return { rejected: 'cooldown', skillId: slotSkillId };
    }
    const attempt = super.tryCast(casterId, slot);
    if (!('rejected' in attempt) && caster && baseSkillIdOf(attempt.skillId) === SM.wanjian && this.buffs.has(SM.wanjianAura)) {
      this.applyBuff(caster, caster, SM.wanjianAura);
    }
    return attempt;
  }

  /** 全图锁定最高优先级目标：BOSS > 当前血量最高精英怪 > 当前血量最高小怪（/木桩） */
  pickWanjianPriorityTarget(caster: CombatEntity): CombatEntity | null {
    let best: CombatEntity | null = null;
    for (const candidate of this.entities) {
      if (candidate.team === caster.team || !isAlive(candidate)) continue;
      if (!best) {
        best = candidate;
        continue;
      }
      const sa = targetPriorityScore(candidate);
      const sb = targetPriorityScore(best);
      if (sa !== sb) {
        if (sa > sb) best = candidate;
        continue;
      }
      if (candidate.hp !== best.hp) {
        if (candidate.hp > best.hp) best = candidate;
        continue;
      }
      if (candidate.maxHp !== best.maxHp) {
        if (candidate.maxHp > best.maxHp) best = candidate;
        continue;
      }
      const da = Math.hypot(candidate.pos.x - caster.pos.x, candidate.pos.y - caster.pos.y);
      const db = Math.hypot(best.pos.x - caster.pos.x, best.pos.y - caster.pos.y);
      if (da < db) best = candidate;
    }
    return best;
  }

  /** 消耗「万剑归宗·剑域」背剑状态：全图锁敌悬空吊起强控 → 大批量流星剑穿插狂轰 → 苍蓝满月终结大爆炸 */
  triggerWanjianFinisher(casterId: number): boolean {
    const caster = this.get(casterId);
    if (!caster || !isAlive(caster) || !caster.buffs.has(SM.wanjianAura)) return false;
    caster.buffs.remove(SM.wanjianAura);
    caster.invulnerableTicks = Math.max(caster.invulnerableTicks, 195);

    const locked = this.pickWanjianPriorityTarget(caster);
    const anchorX = locked ? locked.pos.x : caster.pos.x + caster.facing * 140;
    const anchorY = locked ? locked.pos.y : caster.pos.y;
    const id = this.wanjianSeq++;

    if (locked) {
      // 立即打断并强制悬空吊起（无视霸体）
      locked.vel.x = 0;
      locked.vel.y = 0;
      locked.vel.z = 0;
      locked.onGround = false;
      locked.state = 'airborne';
      locked.hitstunTicks = Math.max(locked.hitstunTicks, 40);
      locked.invulnerableTicks = 0;
    }

    this.activeWanjianFinisher = {
      id,
      startTick: this.tick,
      casterId: caster.id,
      targetId: locked?.id ?? null,
      x: anchorX,
      y: anchorY,
      facing: caster.facing,
      elapsedTicks: 0,
      totalTicks: 195,
      liftTicks: 36,
      barrageEndTicks: 144,
      explodeTick: 162,
      exploded: false,
    };
    this.lastWanjianFinisher = {
      id,
      tick: this.tick,
      casterId: caster.id,
      targetId: locked?.id ?? null,
      x: anchorX,
      y: anchorY,
      facing: caster.facing,
    };
    return true;
  }

  /** 流星落冲天滞空期 & 万剑诀被吊起悬空控制目标跳过重力与击退 */
  override stepBody(entity: CombatEntity, dt: number, frictionPerTick?: number): void {
    const cast = this.casts.get(entity.id);
    if (cast && baseSkillIdOf(cast.skillId) === SM.liuxing && cast.frame >= 1 && cast.frame <= 164) {
      return;
    }
    const fin = this.activeWanjianFinisher;
    if (fin && !fin.exploded && fin.targetId === entity.id && isAlive(entity)) {
      return;
    }
    super.stepBody(entity, dt, frictionPerTick);
  }

  // ---------- 推进 ----------

  override step(dt: number, held?: ReadonlySet<Action>): void {
    // 常驻 buff 到期前 1s 自动续（顿帧期间 buff 计时本就冻结，放在 super.step 之前不会多计一次）
    if (this.persistentBuffsEnabled) {
      for (const entity of this.entities) {
        if (!isAlive(entity) || entity.kind !== 'player' || !this.rules.isSwordmaster(entity)) continue;
        for (const buffId of SWORDMASTER_PERSISTENT_BUFFS) if (persistentBuffNeedsRefresh(entity, buffId)) this.applyBuff(entity, entity, buffId);
      }
    }
    super.step(dt, held);
    // 顿帧冻结时不重复推进剑魂异步计时器
    if (this.hitStopTicks > 0) return;

    // 推进天降流星剑冷却与延迟落地伤害结算
    for (const [id, cd] of this.wanjianMeteorCd) {
      if (cd <= 1) this.wanjianMeteorCd.delete(id);
      else this.wanjianMeteorCd.set(id, cd - 1);
    }
    for (let i = this.pendingWanjianMeteors.length - 1; i >= 0; i--) {
      const strike = this.pendingWanjianMeteors[i]!;
      strike.delayTicks--;
      if (strike.delayTicks > 0) continue;
      this.pendingWanjianMeteors.splice(i, 1);
      const caster = this.get(strike.casterId);
      const target = this.get(strike.targetId);
      if (!caster || !isAlive(caster) || !target || !isAlive(target)) continue;
      const spec: HitSpec = {
        damagePercent: scaledPercent(Math.round(WANJIAN_CHUANYUN_PERCENT * 0.75)),
        damageType: 'physical',
        hitstopTicks: 1,
        hitstunTicks: 10,
        knockbackDistance: 0,
      };
      this.resolvingWanjianExtra = true;
      try {
        this.applyHit(caster, target, spec, null, NO_MODIFIERS, 0, 0, strike.facing);
      } finally {
        this.resolvingWanjianExtra = false;
      }
    }

    // 推进万剑诀二段「悬空吊起控制 → 万剑穿心 9 段狂轰 → 终结大爆炸」状态机
    this.stepWanjianFinisher();

    // 剑魂专属动作手感编排：猛龙苍蓝巨龙方向键跨屏折返穿梭 + 流星落 2.1s 冲天滞空控落点
    for (const [casterId, cast] of this.casts) {
      const caster = this.get(casterId);
      if (!caster || !isAlive(caster)) continue;
      const base = baseSkillIdOf(cast.skillId);

      // 1. 猛龙断空斩：按住方向键时加速跨屏穿梭，并在每段前窜间隙自由掉头折返
      if (base === SM.menglong && cast.def.dash && cast.frame <= cast.def.dash.frames) {
        const moveX = (held?.has('right') ? 1 : 0) - (held?.has('left') ? 1 : 0);
        const moveY = (held?.has('down') ? 1 : 0) - (held?.has('up') ? 1 : 0);
        if (moveX !== 0 || moveY !== 0) {
          if (moveX !== 0 && cast.frame % 10 === 1) caster.facing = moveX > 0 ? 1 : -1;
          caster.vel.x = caster.facing * 295;
          caster.vel.y = moveY * 130;
        }
      }

      // 2. 极·神剑术（流星落）：纵身冲天滞空（z=330，持续 2.1s），方向键从容拖动锁定落点，末段化作陨星直坠砸地
      if (base === SM.liuxing) {
        if (cast.frame <= 16) {
          const t = cast.frame / 16;
          caster.pos.z = Math.round(330 * (1 - (1 - t) * (1 - t)));
          caster.onGround = false;
          caster.vel.z = 0;
        } else if (cast.frame <= 150) {
          caster.pos.z = 330;
          caster.onGround = false;
          caster.vel.z = 0;
          const moveX = (held?.has('right') ? 1 : 0) - (held?.has('left') ? 1 : 0);
          const moveY = (held?.has('down') ? 1 : 0) - (held?.has('up') ? 1 : 0);
          if (moveX !== 0) {
            caster.facing = moveX > 0 ? 1 : -1;
            caster.pos.x = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, caster.pos.x + moveX * 265 * dt));
          }
          if (moveY !== 0) {
            caster.pos.y = Math.max(DEFAULT_BOUNDS.minY, Math.min(DEFAULT_BOUNDS.maxY, caster.pos.y + moveY * 120 * dt));
          }
        } else if (cast.frame <= 162) {
          const t = (cast.frame - 150) / 12;
          caster.pos.z = Math.max(0, Math.round(330 * (1 - t * t)));
          caster.onGround = caster.pos.z === 0;
          caster.vel.z = 0;
        } else {
          caster.pos.z = 0;
          caster.onGround = true;
          caster.vel.z = 0;
        }
      }
    }
  }

  private stepWanjianFinisher(): void {
    const fin = this.activeWanjianFinisher;
    if (!fin) return;
    fin.elapsedTicks++;
    const caster = this.get(fin.casterId);
    if (!caster || !isAlive(caster)) {
      this.activeWanjianFinisher = null;
      return;
    }
    const locked = fin.targetId !== null ? this.get(fin.targetId) : undefined;
    const targetAlive = locked !== undefined && isAlive(locked);

    // 阶段 1 & 2：将锁定目标持续悬空吊起（z=96）并完全强控定身
    if (targetAlive && fin.elapsedTicks < fin.explodeTick) {
      const liftRatio = Math.min(1, fin.elapsedTicks / fin.liftTicks);
      const targetZ = Math.round(96 * (1 - (1 - liftRatio) * (1 - liftRatio)));
      locked.pos.z = targetZ;
      locked.vel.x = 0;
      locked.vel.y = 0;
      locked.vel.z = 0;
      locked.onGround = false;
      locked.state = 'airborne';
      locked.hitstunTicks = Math.max(locked.hitstunTicks, 24);
      locked.invulnerableTicks = 0;
    }

    // 阶段 2（36..144 tick，每 12 tick 一次，共 9 段）：大批量流星仙剑高频穿插伤害
    if (fin.elapsedTicks > fin.liftTicks && fin.elapsedTicks <= fin.barrageEndTicks && (fin.elapsedTicks - fin.liftTicks) % 12 === 0) {
      const barrageSpec: HitSpec = {
        damagePercent: scaledPercent(145),
        damageType: 'physical',
        hitstopTicks: 3,
        hitstunTicks: 22,
        knockbackDistance: 0,
      };
      this.resolvingWanjianExtra = true;
      try {
        for (const target of this.entities) {
          if (target.team === caster.team || !isAlive(target)) continue;
          const isLocked = target.id === fin.targetId;
          if (!isLocked && (Math.abs(target.pos.x - fin.x) > 195 || Math.abs(target.pos.y - fin.y) > 110)) continue;
          this.applyHit(caster, target, barrageSpec, null, NO_MODIFIERS, 0, 0, fin.facing);
        }
      } finally {
        this.resolvingWanjianExtra = false;
      }
    }

    // 阶段 3（第 162 tick）：苍蓝满月万剑归一终结大爆炸，解除悬空并将全场敌人轰飞砸地
    if (!fin.exploded && fin.elapsedTicks >= fin.explodeTick) {
      fin.exploded = true;
      const explodeSpec: HitSpec = {
        damagePercent: scaledPercent(WANJIAN_WANJIUE_PERCENT),
        damageType: 'physical',
        hitstopTicks: 10,
        hitstunTicks: 30,
        knockbackDistance: 55,
        launchHeight: 130,
        knockdownTicks: 48,
      };
      this.resolvingWanjianExtra = true;
      try {
        for (const target of this.entities) {
          if (target.team === caster.team || !isAlive(target)) continue;
          const isLocked = target.id === fin.targetId;
          if (!isLocked && (Math.abs(target.pos.x - fin.x) > 380 || Math.abs(target.pos.y - fin.y) > 170)) continue;
          this.applyHit(caster, target, explodeSpec, null, NO_MODIFIERS, 0, SM_WANJIAN_PHASES.length - 1, fin.facing);
        }
      } finally {
        this.resolvingWanjianExtra = false;
      }
    }

    if (fin.elapsedTicks >= fin.totalTicks) {
      this.activeWanjianFinisher = null;
    }
  }

  // ---------- 武器 / 技能页 ----------

  loadoutIdOf(entity: CombatEntity): string {
    return this.loadouts.get(entity.id) ?? SWORDMASTER_DEFAULT_LOADOUT_ID;
  }

  /** 换技能页：槽位整体替换（按当前武器取变体） */
  setLoadout(entity: CombatEntity, loadoutId: string): SkillLoadout {
    this.loadouts.set(entity.id, loadoutId);
    this.applySlots(entity, buildSwordmasterSlots(loadoutId, this.rules.weaponOf(entity)));
    return getSwordmasterLoadout(loadoutId);
  }

  /** 换武器：技能槽换成该武器的变体；切换不同种类武器触发疾影手（返回是否触发） */
  setWeapon(entity: CombatEntity, weapon: WeaponType): boolean {
    const previous = this.rules.weaponOf(entity);
    this.rules.setWeapon(entity.id, weapon);
    this.applySlots(entity, buildSwordmasterSlots(this.loadoutIdOf(entity), weapon));
    if (!quickhandProcOnSwitch(previous, weapon, this.rules.levels)) return false;
    this.applyBuff(entity, entity, SM.quickhand);
    return true;
  }

  private applySlots(entity: CombatEntity, slots: readonly (string | null)[]): void {
    const runtime = entity.skills;
    if (!runtime) return;
    for (let i = 0; i < runtime.slots.length; i++) runtime.setSlot(i, slots[i] ?? null);
  }

  // ---------- 命中 ----------

  override applyHit(
    attacker: CombatEntity,
    target: CombatEntity,
    spec: HitSpec,
    skill: SkillDef | null,
    mods: SkillModifiers,
    chargeBonusPct: number,
    hitIndex: number,
    knockDir: 1 | -1 = attacker.facing,
  ): HitOutcome {
    const swordmaster = skill !== null && this.rules.isSwordmaster(attacker);
    const resolved = skill && swordmaster ? resolveSwordmasterHitSpec(skill, spec, hitIndex, chargeBonusPct, this.rules) : spec;
    const outcome = super.applyHit(attacker, target, resolved, skill, mods, chargeBonusPct, hitIndex, knockDir);
    if (swordmaster && !outcome.missed && !outcome.skipped) {
      // 终结段（浮空且不再抓取）释放抓取，避免目标被浮空后仍跟随抓取者
      if ((resolved.launchHeight ?? 0) > 0 && !(resolved.grabTicks && resolved.grabTicks > 0)) target.grabbedById = undefined;
      // 极·鬼剑术（斩铁式）：暴击时给目标叠 1 层减防（10s，最多 10 层）
      if (outcome.damage.crit && this.rules.hasPassive('sm_zhantie') && attacker.team !== target.team && isAlive(target)) {
        this.applyBuff(target, attacker, SM.zhantie);
      }
      // 聚怪手感：破军/斩龙前段拖拽聚怪 + 暴风式剑阵向心轻聚拢（仅作用于可移动怪物，不动静态木桩）
      if (skill && target.motion === 'world' && !target.superArmor && isAlive(target)) {
        const base = baseSkillIdOf(skill.id);
        if ((base === SM.pojun || base === SM.zhanlong) && hitIndex < 2) {
          const idealX = attacker.pos.x + attacker.facing * 44;
          target.pos.x += (idealX - target.pos.x) * 0.45;
          target.pos.y += (attacker.pos.y - target.pos.y) * 0.45;
        } else if (base === SM.baofeng) {
          target.pos.x += (attacker.pos.x - target.pos.x) * 0.22;
          target.pos.y += (attacker.pos.y - target.pos.y) * 0.22;
        }
      }
      // 万剑归宗 30s 背剑浮游态：其他技能/普攻命中时高概率（75%）召唤天降流星仙剑穿插攻击一次后消散
      if (
        !this.resolvingWanjianExtra &&
        skill &&
        baseSkillIdOf(skill.id) !== SM.wanjian &&
        attacker.team !== target.team &&
        isAlive(target) &&
        attacker.buffs.has(SM.wanjianAura) &&
        (this.wanjianMeteorCd.get(attacker.id) ?? 0) <= 0 &&
        this.smRng.chance(WANJIAN_METEOR_PROC_CHANCE)
      ) {
        this.wanjianMeteorCd.set(attacker.id, WANJIAN_METEOR_COOLDOWN_TICKS);
        const strike: WanjianMeteorStrike = {
          id: this.wanjianSeq++,
          spawnTick: this.tick,
          casterId: attacker.id,
          targetId: target.id,
          x: target.pos.x,
          y: target.pos.y,
          z: target.pos.z,
          facing: attacker.facing,
          delayTicks: WANJIAN_METEOR_DELAY_TICKS,
        };
        this.pendingWanjianMeteors.push(strike);
        this.wanjianMeteorEvents.push(strike);
        if (this.wanjianMeteorEvents.length > 24) this.wanjianMeteorEvents.shift();
      }
    }
    return outcome;
  }

  // ---------- 受身 ----------

  /** 受身蹲伏：倒地时立即起身（下一 tick 由引擎起身并给起身无敌）。返回是否生效。 */
  recover(entity: CombatEntity): boolean {
    return tryQuickGetup(entity, this.rules.levels);
  }

  /** 当前施放是否已进入取消窗（场景用来决定能否接技能 / 普攻） */
  canCancelNow(entity: CombatEntity, target: 'attack' | 'skill' | 'jump' | 'move' = 'skill'): boolean {
    const cast = this.casts.get(entity.id);
    return cast ? canCancelAt(cast.def.frame, cast.frame, target) : true;
  }
}

/** 建世界：与 CombatWorld 同参；buff 注册表自动并入剑魂 buff，伤害 / 修改器自动换成剑魂规则（非剑魂回退默认） */
export function createSwordmasterWorld(options: SwordmasterWorldOptions): SwordmasterCombatWorld {
  return new SwordmasterCombatWorld(options);
}
