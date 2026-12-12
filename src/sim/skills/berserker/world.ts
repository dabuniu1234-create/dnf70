/**
 * BerserkerCombatWorld · 狂战士战斗世界（纯规则层）。
 *
 * 以 CombatWorld 子类的方式接入，只用基类的公开扩展点（spawn / tryCast / step / applyHit / attackBoxOf 覆写 +
 * 注入 DamageFunction + 合并 buff 注册表），不改核心：
 *   - spawn：给带 bz_ 技能槽的玩家自动挂画像（力量 / 独立 / 精通 / 被动）
 *   - tryCast：施放条件（死亡抗拒 HP ≤ 25%）、HP 消耗（嗜血 / 血剑 / 大蹦 / 浴血之怒 / 双刀）、施放成功回血、
 *               段数缺省值（十字斩 2 段）、命中计数清零
 *   - step：每步重算被动（血气唤醒 / 鲜血之忆）、双刀耗血、双刀槽位变体、施放中 / 结束的技能行为（落地无敌 / 按住追加 / 蓄力）
 *   - applyHit：按命中序号取分段 HitSpec、段数上限、吸血、暴走被击叠怒气、命中后行为
 *   - attackBoxOf：只有区域判定的技能（浴血之怒 / 魔煞血陨）不做近战窗口判定
 *
 * 场景接入：把 `new CombatWorld({...})` 换成 `createBerserkerWorld({...})`（非狂战士攻击者走默认伤害公式，可通用）；
 * 移动时用 `world.tuningFor(hero, resolved)` 取带移速加成的调参喂 stepPlayer。
 */

import type { BuffDef } from '../../core/buffs';
import { canCancelAt, hitCountOf, phaseAt } from '../../core/frame-data';
import { isAlive, type CombatEntity, type EntitySpawn } from '../../core/entity';
import type { Action } from '../../input';
import type { ResolvedTuning } from '../../tuning';
import { CombatWorld, type CastAttempt, type CombatWorldOptions, type HitOutcome } from '../../combat/combat';
import type { DamageFunction } from '../../combat/damage';
import { NO_MODIFIERS, type HitSpec, type SkillDef, type SkillModifiers } from '../../combat/skills';
import type { Box3 } from '../../hitbox';
import {
  BERSERKER_BUFFS,
  BERSERKER_CAST_RULES,
  BERSERKER_NUMBERS,
  BERSERKER_OPENING_BUFFS,
  BERSERKER_SLOT_PAGES,
  BZ_BUFF,
  type HpCostRule,
} from '../../../data/characters/berserker';
import { behaviorOf, resolveHitSpec, type HitContext } from './behavior';
import { createBerserkerDamage } from './damage';
import { applyBaozouRage, applyLifesteal, updatePassives } from './passives';
import { baseSkillId, berserkerStats, createProfile, hpPctOf, type BerserkerProfile } from './profile';
import { applyStanceToSlots, drainDoubleBlade, syncDoubleBlade } from './stance';

export interface BerserkerWorldOptions extends CombatWorldOptions {
  /** 非狂战士攻击者使用的伤害函数（缺省 defaultDamage） */
  fallbackDamage?: DamageFunction;
}

export type BerserkerSlotPage = keyof typeof BERSERKER_SLOT_PAGES;

type BuffRegistryInput = Iterable<BuffDef> | ReadonlyMap<string, BuffDef> | undefined;

function isReadonlyMap(buffs: BuffRegistryInput): buffs is ReadonlyMap<string, BuffDef> {
  return typeof (buffs as ReadonlyMap<string, BuffDef> | undefined)?.forEach === 'function';
}

function mergeBuffRegistry(buffs: BuffRegistryInput): Map<string, BuffDef> {
  const merged = new Map<string, BuffDef>();
  if (buffs) {
    if (isReadonlyMap(buffs)) buffs.forEach((def, id) => merged.set(id, def));
    else for (const def of buffs) merged.set(def.id, def);
  }
  for (const def of BERSERKER_BUFFS) merged.set(def.id, def);
  return merged;
}

function skippedOutcome(target: CombatEntity): HitOutcome {
  return { skipped: true, missed: false, damage: { amount: 0, crit: false }, killed: false, hitstopTicks: 0, armorBroken: false, targetState: target.state };
}

export class BerserkerCombatWorld extends CombatWorld {
  private readonly profiles: WeakMap<CombatEntity, BerserkerProfile>;

  constructor(options: BerserkerWorldOptions) {
    const profiles = new WeakMap<CombatEntity, BerserkerProfile>();
    const buffs = mergeBuffRegistry(options.buffs);
    super({ ...options, buffs, damage: options.damage ?? createBerserkerDamage(profiles, options.fallbackDamage) });
    this.profiles = profiles;
  }

  // ---------- 画像 ----------

  override spawn(spawn: EntitySpawn): CombatEntity {
    const entity = super.spawn(spawn);
    if (spawn.kind === 'player' && spawn.skills?.slots.some((id) => id?.startsWith('bz_'))) this.attach(entity);
    return entity;
  }

  /** 给实体挂狂战士画像（满级被动）；四维 / 独立 / 精通来自实体的 StatBlock（出生属性 stats.block） */
  attach(entity: CombatEntity): BerserkerProfile {
    const profile = createProfile();
    this.profiles.set(entity, profile);
    syncDoubleBlade(this, entity, profile);
    updatePassives(this, entity, profile);
    return profile;
  }

  profileOf(entity: CombatEntity): BerserkerProfile | undefined {
    return this.profiles.get(entity);
  }

  isBerserker(entity: CombatEntity): boolean {
    return this.profiles.has(entity);
  }

  /** 当前被 id 抓取（grabbedById）且存活的敌人数 */
  countGrabbedBy(id: number): number {
    let count = 0;
    for (const entity of this.entities) if (entity.grabbedById === id && isAlive(entity)) count++;
    return count;
  }

  // ---------- HP 消耗 ----------

  /** 消耗 HP，不低于下限（缺省 1 HP，永不被自身消耗致死）；返回实际扣除量 */
  spendHp(entity: CombatEntity, amount: number, floorHpPct?: number): number {
    const floor = floorHpPct === undefined ? 1 : Math.max(1, Math.round((entity.maxHp * floorHpPct) / 100));
    const real = Math.max(0, Math.min(Math.round(amount), entity.hp - floor));
    if (real <= 0) return 0;
    entity.hp -= real;
    const profile = this.profiles.get(entity);
    if (profile) profile.stats.hpSpent += real;
    return real;
  }

  /** 技能的 HP 消耗（名义值；charged = 蓄力后的额外消耗） */
  hpCostOf(rule: HpCostRule, entity: CombatEntity, charged = false): number {
    let cost = 0;
    if (rule.pct) cost += (entity.maxHp * rule.pct) / 100;
    if (rule.flat) cost += rule.flat;
    if (charged && rule.chargedExtraPct) cost += (entity.maxHp * rule.chargedExtraPct) / 100;
    return Math.round(cost);
  }

  private canAfford(entity: CombatEntity, rule: HpCostRule): boolean {
    const cost = this.hpCostOf(rule, entity);
    const floor = rule.floorHpPct === undefined ? 1 : Math.max(1, Math.round((entity.maxHp * rule.floorHpPct) / 100));
    if (rule.allowPartial) return entity.hp - floor > 0;
    return cost <= 0 || entity.hp - cost >= floor;
  }

  // ---------- 施放 ----------

  override tryCast(casterId: number, slot: number): CastAttempt {
    const caster = this.get(casterId);
    const profile = caster ? this.profiles.get(caster) : undefined;
    if (caster && profile && slot !== 0) {
      const current = this.casts.get(casterId);
      const cancelOpen = !current || canCancelAt(current.def.frame, current.frame, 'skill');
      const skillId = caster.skills?.slots[slot] ?? null;
      const def = skillId ? this.skills.get(skillId) : undefined;
      if (cancelOpen && def) {
        const rule = BERSERKER_CAST_RULES[baseSkillId(def.id)];
        if (rule?.maxHpPctToCast !== undefined && hpPctOf(caster) > rule.maxHpPctToCast) return { rejected: 'state', skillId };
        if (rule?.hpCost && !this.canAfford(caster, rule.hpCost)) return { rejected: 'state', skillId };
      }
    }
    const result = super.tryCast(casterId, slot);
    if ('rejected' in result || !caster || !profile) return result;
    const base = baseSkillId(result.skillId);
    const rule = BERSERKER_CAST_RULES[base];
    this.resetHitCounters(profile, base);
    if (rule?.hpCost) this.spendHp(caster, this.hpCostOf(rule.hpCost, caster), rule.hpCost.floorHpPct);
    if (rule?.healOnCast) caster.hp = Math.min(caster.maxHp, caster.hp + rule.healOnCast);
    if (rule?.hitsByDefault !== undefined && rule.hitsByDefault < result.hits) result.hits = rule.hitsByDefault;
    profile.watchedCast = { skillId: result.skillId, chargedTicks: 0, cast: result };
    behaviorOf(base)?.onCast?.(this, caster, result);
    return result;
  }

  private resetHitCounters(profile: BerserkerProfile, base: string): void {
    const prefix = `${base}:`;
    for (const key of [...profile.hitCounters.keys()]) if (key.startsWith(prefix)) profile.hitCounters.delete(key);
  }

  // ---------- 推进 ----------

  override step(dt: number, held?: ReadonlySet<Action>): void {
    if (this.hitStopTicks <= 0) {
      for (const entity of this.entities) {
        const profile = this.profiles.get(entity);
        if (!profile || entity.state === 'dead') continue;
        updatePassives(this, entity, profile);
        drainDoubleBlade(this, entity, profile);
        syncDoubleBlade(this, entity, profile);
        this.tickCastRules(entity, profile, held);
      }
    }
    super.step(dt, held);
  }

  /** 施放中：落地无敌 / 按技能行为；施放结束：buffOnFinish（需至少命中一次）/ onCastFinished */
  private tickCastRules(entity: CombatEntity, profile: BerserkerProfile, held: ReadonlySet<Action> | undefined): void {
    const cast = this.casts.get(entity.id);
    if (cast) {
      const base = baseSkillId(cast.skillId);
      const rule = BERSERKER_CAST_RULES[base];
      // 位移段结束即停：核心只在 dash.frames 内赋速度、不清零，多段突进技（弑天）会在后续段数里继续滑行
      if (cast.def.dash && cast.frame >= cast.def.dash.frames) entity.vel.x = 0;
      if (rule?.landingFrame !== undefined && rule.landingInvulnerableTicks && cast.frame + 1 === rule.landingFrame) {
        entity.invulnerableTicks = Math.max(entity.invulnerableTicks, rule.landingInvulnerableTicks);
      }
      behaviorOf(base)?.onCastFrame?.(this, entity, cast, held);
      profile.watchedCast = { skillId: cast.skillId, chargedTicks: cast.chargedTicks, cast };
      return;
    }
    const watched = profile.watchedCast;
    if (!watched) return;
    profile.watchedCast = null;
    const base = baseSkillId(watched.skillId);
    const rule = BERSERKER_CAST_RULES[base];
    if (rule?.buffOnFinish && watched.cast.hitRegistered.size > 0) this.applyBuff(entity, entity, rule.buffOnFinish);
    behaviorOf(base)?.onCastFinished?.(this, entity, { chargedTicks: watched.chargedTicks, cast: watched.cast });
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
    const profile = this.profiles.get(attacker);
    if (!profile || !skill) {
      const outcome = super.applyHit(attacker, target, spec, skill, mods, chargeBonusPct, hitIndex, knockDir);
      if (!outcome.missed && !outcome.skipped) applyBaozouRage(this, target);
      return outcome;
    }
    const base = baseSkillId(skill.id);
    const behavior = behaviorOf(base);
    // 近战窗口命中与区域脉冲分别计数：分段表布局 = [近战窗口各段, 区域各脉冲]
    const melee = this.isMeleeWindowHit(attacker, skill, base);
    const key = `${base}:${target.id}:${melee ? 'm' : 'a'}`;
    const n = profile.hitCounters.get(key) ?? 0;
    const index = melee ? n : n + this.meleeWindowHits(skill, base);
    const ctx: HitContext = { world: this, attacker, target, skill, spec, index };
    if (behavior?.skipHit?.(index, ctx)) return skippedOutcome(target);
    const outcome = super.applyHit(attacker, target, resolveHitSpec(base, index, ctx), skill, mods, chargeBonusPct, hitIndex, knockDir);
    if (outcome.missed || outcome.skipped) return outcome;
    profile.hitCounters.set(key, n + 1);
    applyLifesteal(attacker, profile, berserkerStats(attacker, profile, this.buffs), outcome.damage.amount);
    applyBaozouRage(this, target);
    behavior?.onHitLanded?.(index, ctx, outcome);
    return outcome;
  }

  /** 这次结算是否来自近战窗口（施放正处于有效帧）；否则视为区域 / 投射物 */
  private isMeleeWindowHit(attacker: CombatEntity, skill: SkillDef, base: string): boolean {
    if (!skill.range || BERSERKER_NUMBERS.areaOnly.includes(base)) return false;
    const cast = this.casts.get(attacker.id);
    if (!cast || baseSkillId(cast.skillId) !== base) return false;
    return phaseAt(cast.def.frame, cast.frame, cast.hits).phase === 'active';
  }

  /** 分段表里近战窗口占的段数（区域脉冲从它之后开始） */
  private meleeWindowHits(skill: SkillDef, base: string): number {
    if (!skill.range || BERSERKER_NUMBERS.areaOnly.includes(base)) return 0;
    return hitCountOf(skill.frame);
  }

  override attackBoxOf(caster: CombatEntity, def: SkillDef, mods: SkillModifiers = NO_MODIFIERS): Box3 | undefined {
    if (BERSERKER_NUMBERS.areaOnly.includes(baseSkillId(def.id))) return undefined;
    return super.attackBoxOf(caster, def, mods);
  }

  // ---------- 场景辅助 ----------

  /** 带移速加成（buff + 血气唤醒）的调参；场景在 stepPlayer 前调用 */
  tuningFor(entity: CombatEntity, base: ResolvedTuning): ResolvedTuning {
    const profile = this.profiles.get(entity);
    if (!profile) return base;
    const pct = berserkerStats(entity, profile, this.buffs).speedPct;
    if (pct === 0) return base;
    const mul = 1 + pct / 100;
    return { ...base, moveSpeed: base.moveSpeed * mul, depthSpeed: base.depthSpeed * mul };
  }

  /** 切换技能槽页（切页键位由表现层绑定）；双刀形态下自动换成变体 */
  setSlotPage(entity: CombatEntity, page: BerserkerSlotPage): void {
    const runtime = entity.skills;
    if (!runtime) return;
    const slots = BERSERKER_SLOT_PAGES[page];
    for (let i = 0; i < runtime.slots.length; i++) runtime.setSlot(i, slots[i] ?? null);
    const profile = this.profiles.get(entity);
    if (profile && entity.buffs.has(BZ_BUFF.xuezhiKuangbao)) applyStanceToSlots(this, entity, true);
  }

  /** 进本自动施放（暴走 → 血之狂暴 → 嗜血）：直接上 buff、扣 HP、进冷却，不走施放动作 */
  applyOpeningBuffs(entity: CombatEntity, ids: readonly string[] = BERSERKER_OPENING_BUFFS): void {
    const profile = this.profiles.get(entity);
    if (!profile) return;
    for (const id of ids) {
      const def = this.skills.get(id);
      if (!def?.selfBuffId) continue;
      const rule = BERSERKER_CAST_RULES[id];
      if (rule?.hpCost && !this.canAfford(entity, rule.hpCost)) continue;
      if (rule?.hpCost) this.spendHp(entity, this.hpCostOf(rule.hpCost, entity), rule.hpCost.floorHpPct);
      if (rule?.healOnCast) entity.hp = Math.min(entity.maxHp, entity.hp + rule.healOnCast);
      this.applyBuff(entity, entity, def.selfBuffId);
      entity.skills?.startCooldown(id, def.cooldownTicks);
    }
    syncDoubleBlade(this, entity, profile);
    updatePassives(this, entity, profile);
  }

  /** 进图永久开启核心 Buff（暴走 / 血之狂暴·双刀 / 嗜血）：不扣进图血量、持续时间无限、立即切双刀形态并刷新全部被动 */
  applyPermanentOpeningBuffs(entity: CombatEntity, ids: readonly string[] = BERSERKER_OPENING_BUFFS): void {
    const profile = this.profiles.get(entity);
    if (!profile) return;
    for (const id of ids) {
      const def = this.skills.get(id);
      if (!def?.selfBuffId) continue;
      this.applyBuff(entity, entity, def.selfBuffId, { permanent: true });
    }
    syncDoubleBlade(this, entity, profile);
    updatePassives(this, entity, profile);
  }
}

/** 建世界：与 CombatWorld 同参；buff 注册表自动并入狂战士 buff，伤害函数自动换成狂战士公式（非狂战士回退默认） */
export function createBerserkerWorld(options: BerserkerWorldOptions): BerserkerCombatWorld {
  return new BerserkerCombatWorld(options);
}
