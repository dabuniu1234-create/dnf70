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
import { CombatWorld, type CastAttempt, type CombatWorldOptions, type HitOutcome } from '../../combat/combat';
import { NO_MODIFIERS, type HitSpec, type SkillDef, type SkillModifiers } from '../../combat/skills';
import { SM, baseSkillIdOf, scaledPercent, type WeaponType } from './common';
import { SWORDMASTER_BUFFS } from './buffs';
import { SM_MENGLONG_PHASES, SM_POJUN_PHASES } from './arts';
import { SM_BAOFENG_PHASES, SM_ZHANLONG_PHASES } from './awakening';
import { SHENKONG_EXPLOSION_FLAT, SM_LIUXING_PHASES, SM_WANJIAN_PHASES, WANJIAN_WANJIUE_PERCENT } from './second';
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
  [SM.pojun]: SM_POJUN_PHASES,
  [SM.menglong]: SM_MENGLONG_PHASES,
  [SM.baofeng]: SM_BAOFENG_PHASES,
  [SM.zhanlong]: SM_ZHANLONG_PHASES,
  [SM.liuxing]: SM_LIUXING_PHASES,
  [SM.wanjian]: SM_WANJIAN_PHASES,
};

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
  const phases = SWORDMASTER_HIT_PHASES[base];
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
  private primarySwordmaster: CombatEntity | undefined;
  /** 最近一次万剑归宗二段「万剑诀·贯日终结」的触发事件（供表现层订阅播放满月苍蓝水墨终结演出） */
  lastWanjianFinisher: { tick: number; casterId: number; x: number; y: number; facing: 1 | -1 } | null = null;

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

  /** 施加（或续）全部常驻 buff；返回本次实际刷新的 buff id（不受 persistentBuffs 开关限制，供测试 / 调试直接调用） */
  applyPersistentBuffs(entity: CombatEntity): string[] {
    const applied: string[] = [];
    for (const buffId of SWORDMASTER_PERSISTENT_BUFFS) {
      if (!this.buffs.has(buffId)) continue; // 注册表没并入（如裸用剑魂世界）时静默跳过
      this.applyBuff(entity, entity, buffId);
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

  /** 消耗「万剑归宗·剑域」背剑状态，爆发全屏「万剑诀」范围贯日终结斩击 */
  triggerWanjianFinisher(casterId: number): boolean {
    const caster = this.get(casterId);
    if (!caster || !isAlive(caster) || !caster.buffs.has(SM.wanjianAura)) return false;
    caster.buffs.remove(SM.wanjianAura);
    const skill = this.skills.get(SM.wanjian) ?? null;
    const spec: HitSpec = {
      damagePercent: scaledPercent(WANJIAN_WANJIUE_PERCENT),
      damageType: 'physical',
      hitstopTicks: 6,
      hitstunTicks: 24,
      knockbackDistance: 40,
      launchHeight: 110,
      knockdownTicks: 42,
    };
    for (const target of this.entities) {
      if (target.team === caster.team || !isAlive(target)) continue;
      if (Math.abs(target.pos.x - caster.pos.x) > 360 || Math.abs(target.pos.y - caster.pos.y) > 160) continue;
      this.applyHit(caster, target, spec, skill, NO_MODIFIERS, 0, SM_WANJIAN_PHASES.length - 1, caster.facing);
    }
    this.lastWanjianFinisher = { tick: this.tick, casterId: caster.id, x: caster.pos.x, y: caster.pos.y, facing: caster.facing };
    return true;
  }

  /** 流星落冲天滞空期跳过重力，由 step() 精确控制离地高度与直坠轨迹 */
  override stepBody(entity: CombatEntity, dt: number, frictionPerTick?: number): void {
    const cast = this.casts.get(entity.id);
    if (cast && baseSkillIdOf(cast.skillId) === SM.liuxing && cast.frame >= 1 && cast.frame <= 86) {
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

    // 剑魂专属动作手感编排：猛龙方向键跨屏折返穿梭 + 流星落冲天滞空控落点
    for (const [casterId, cast] of this.casts) {
      const caster = this.get(casterId);
      if (!caster || !isAlive(caster)) continue;
      const base = baseSkillIdOf(cast.skillId);

      // 1. 猛龙断空斩：按住方向键时加速跨屏穿梭，并在冲刺间隙允许自由折返转向
      if (base === SM.menglong && cast.def.dash && cast.frame <= cast.def.dash.frames) {
        const moveX = (held?.has('right') ? 1 : 0) - (held?.has('left') ? 1 : 0);
        const moveY = (held?.has('down') ? 1 : 0) - (held?.has('up') ? 1 : 0);
        if (moveX !== 0 || moveY !== 0) {
          if (moveX !== 0 && cast.frame % 5 === 1) caster.facing = moveX > 0 ? 1 : -1;
          caster.vel.x = caster.facing * 285;
          caster.vel.y = moveY * 125;
        }
      }

      // 2. 极·神剑术（流星落）：纵身冲天滞空（z=330），方向键微调地面锁定落点，末段化作流星高速直坠砸地
      if (base === SM.liuxing) {
        if (cast.frame <= 10) {
          const t = cast.frame / 10;
          caster.pos.z = Math.round(330 * (1 - (1 - t) * (1 - t)));
          caster.onGround = false;
          caster.vel.z = 0;
        } else if (cast.frame <= 78) {
          caster.pos.z = 330;
          caster.onGround = false;
          caster.vel.z = 0;
          const moveX = (held?.has('right') ? 1 : 0) - (held?.has('left') ? 1 : 0);
          const moveY = (held?.has('down') ? 1 : 0) - (held?.has('up') ? 1 : 0);
          if (moveX !== 0) {
            caster.facing = moveX > 0 ? 1 : -1;
            caster.pos.x = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, caster.pos.x + moveX * 255 * dt));
          }
          if (moveY !== 0) {
            caster.pos.y = Math.max(DEFAULT_BOUNDS.minY, Math.min(DEFAULT_BOUNDS.maxY, caster.pos.y + moveY * 115 * dt));
          }
        } else if (cast.frame <= 85) {
          const t = (cast.frame - 78) / 7;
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
