/**
 * BerserkerCombatWorld · 狂战士战斗世界（纯规则层）。
 *
 * 以 CombatWorld 子类的方式接入，只用基类的公开扩展点，不改核心：
 *   - spawn：带 bz_ 技能槽的玩家自动挂画像；persistentBuffs 默认 true（进图永久开启暴走 / 双刀 / 嗜血且不扣血）
 *   - tryCast / tryCastSkillId：支持手搓/专用键不占槽直接施放（↓+Space 魔狱血刹、↑↑+Space 死亡抗拒、左 Ctrl 按住持续大吸）；
 *     三段斩严格上限 3 段逐段可控方向前冲；血剑二次按键提前引爆；魔狱二段脱手砸剑
 *   - step：每步重算被动、双刀变体同步、大吸持续范围拉拽至手部与松手即斩、三段斩续段窗、落地无敌
 *   - applyHit：按帧段序号与命中序号解析分段 HitSpec、吸血、暴走被击叠怒气、显式松手释放抓取防粘怪
 */

import { DEFAULT_BOUNDS } from '../../core/body';
import type { BuffDef } from '../../core/buffs';
import { activeStartOf, canCancelAt, hitCountOf, phaseAt } from '../../core/frame-data';
import { isAlive, type CombatEntity, type EntitySpawn } from '../../core/entity';
import { setState } from '../../core/state-machine';
import type { Action } from '../../input';
import type { ResolvedTuning } from '../../tuning';
import { CombatWorld, GETUP_INVULN_TICKS, type AreaEffect, type CastAttempt, type CombatWorldOptions, type HitOutcome } from '../../combat/combat';
import type { DamageFunction } from '../../combat/damage';
import { COMMAND_SLOT, NO_MODIFIERS, type ActiveCast, type HitSpec, type SkillDef, type SkillModifiers } from '../../combat/skills';
import type { Box3 } from '../../hitbox';
import {
  BERSERKER_BUFFS,
  BERSERKER_CAST_RULES,
  BERSERKER_NUMBERS,
  BERSERKER_OPENING_BUFFS,
  BERSERKER_SLOT_PAGES,
  BZ,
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
  /**
   * 进图是否自动永久开启三大核心 Buff（暴走 / 血之狂暴·双刀 / 嗜血，不扣血、不进冷却）；缺省 true。
   * 单元测试 / Boss 40% 裸面板基准验收可传 false 关闭。
   */
  persistentBuffs?: boolean;
}

export type BerserkerSlotPage = keyof typeof BERSERKER_SLOT_PAGES;

/** 狂战士三段斩逐段可控方向连放状态（严格上限 3 段，剑魂为 5 段） */
export interface BzTripleComboState {
  readonly skillId: string;
  readonly slot: number;
  /** 当前已释放段数（1..3） */
  stage: number;
  readonly maxStages: number;
  readonly cooldownTicks: number;
  /** 单段结束后的连段等待窗剩余 tick（0.6s = 36 tick） */
  windowTicks: number;
  /** 本段冲刺的纵深方向（-1 上 / 0 水平 / 1 下） */
  dirY: -1 | 0 | 1;
  /** 是否仍在执行当前段冲刺 */
  dashing: boolean;
}

export const BZ_TRIPLE_MAX_STAGES = 3;
export const BZ_TRIPLE_CHAIN_WINDOW_TICKS = 36;

/** 魔狱血刹一段后防同帧误连点瞬发二段的最小间隔（tick） */
const MOYU_FINISHER_MIN_DELAY_TICKS = 12;
/** 嗜魂封魔斩起手后允许松手或按攻击键斩出的最小帧 */
const DAXI_EARLY_SLASH_MIN_FRAME = 14;
/** 嗜魂封魔斩范围持续吸附参数（将范围内敌人强控拉向人物手部位置） */
const DAXI_PULL_REACH = 280;
const DAXI_PULL_DEPTH = 160;
/** 后跳空中抛物线滞空帧数（第 1 步蹬地离地，第 2..29 步向后蹦 90px 并于第 29 步精准落地，顶点约 64px） */
const BZ_BACKSTEP_AIR_TICKS = 29;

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
  private readonly worldGravity: number;
  readonly persistentBuffsEnabled: boolean;
  /** 三段斩逐段可控方向连放状态（按施放者 id，严格上限 3 段） */
  readonly tripleCombos = new Map<number, BzTripleComboState>();
  private inputDir: { x: -1 | 0 | 1; y: -1 | 0 | 1 } = { x: 0, y: 0 };
  private customAreaSeq = 900_000;

  constructor(options: BerserkerWorldOptions) {
    const profiles = new WeakMap<CombatEntity, BerserkerProfile>();
    const buffs = mergeBuffRegistry(options.buffs);
    super({ ...options, buffs, damage: options.damage ?? createBerserkerDamage(profiles, options.fallbackDamage) });
    this.profiles = profiles;
    this.worldGravity = options.tuning.gravity;
    this.persistentBuffsEnabled = options.persistentBuffs ?? true;
  }

  /** 同步最新方向键输入（GameScene 在 tryCast 前调用，确保三段斩每段按当前方向键立即转向/斜冲） */
  setInputDirection(moveX: -1 | 0 | 1, moveY: -1 | 0 | 1): void {
    this.inputDir = { x: moveX, y: moveY };
  }

  /** 查询当前三段斩连段状态 */
  tripleStateOf(casterId: number): Readonly<BzTripleComboState> | undefined {
    return this.tripleCombos.get(casterId);
  }

  /** 当前是否处于三段斩可续放下一段（第 2 / 3 段）的窗口 */
  canChainTripleNow(casterId: number): boolean {
    const existing = this.tripleCombos.get(casterId);
    if (!existing || existing.stage >= existing.maxStages) return false;
    const curCast = this.casts.get(casterId);
    if (!curCast) return existing.windowTicks > 0;
    if (baseSkillId(curCast.skillId) !== BZ.triple) return false;
    const minChainFrame = curCast.def.dash?.frames ?? 14;
    return curCast.frame >= minChainFrame;
  }

  /** 受身蹲伏：倒地时按 Space 立即起身并获 60 tick 无敌 */
  recover(entity: CombatEntity): boolean {
    const profile = this.profiles.get(entity);
    if (!profile || !profile.learned.has(BZ.crouch)) return false;
    if (entity.state !== 'down') return false;
    entity.knockdownTicks = 0;
    entity.invulnerableTicks = Math.max(entity.invulnerableTicks, GETUP_INVULN_TICKS);
    setState(entity, 'idle');
    return true;
  }

  // ---------- 画像 ----------

  override spawn(spawn: EntitySpawn): CombatEntity {
    const entity = super.spawn(spawn);
    if (spawn.kind === 'player' && spawn.skills?.slots.some((id) => id?.startsWith('bz_'))) {
      this.attach(entity);
      if (this.persistentBuffsEnabled) this.applyPermanentOpeningBuffs(entity);
    }
    return entity;
  }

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

  countGrabbedBy(id: number): number {
    let count = 0;
    for (const entity of this.entities) if (entity.grabbedById === id && isAlive(entity)) count++;
    return count;
  }

  // ---------- HP 消耗 ----------

  spendHp(entity: CombatEntity, amount: number, floorHpPct?: number): number {
    const floor = floorHpPct === undefined ? 1 : Math.max(1, Math.round((entity.maxHp * floorHpPct) / 100));
    const real = Math.max(0, Math.min(Math.round(amount), entity.hp - floor));
    if (real <= 0) return 0;
    entity.hp -= real;
    const profile = this.profiles.get(entity);
    if (profile) profile.stats.hpSpent += real;
    return real;
  }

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

  // ---------- 手搓 / 专属键施放（不占 14 格技能栏） ----------

  /**
   * 按技能 id 直接施放（供 ↓+Space 魔狱血刹、↑↑+Space 死亡抗拒、左 Ctrl 大吸等手搓/专用键调用，不改变技能栏布局）。
   */
  tryCastSkillId(casterId: number, skillId: string): CastAttempt {
    const caster = this.get(casterId);
    if (!caster?.skills) return { rejected: 'noSkill', skillId };
    const existingSlot = caster.skills.slots.findIndex((id) => id !== null && baseSkillId(id) === baseSkillId(skillId));
    if (existingSlot > 0) return this.tryCast(casterId, existingSlot);
    const prev = caster.skills.slots[COMMAND_SLOT] ?? null;
    caster.skills.setSlot(COMMAND_SLOT, skillId);
    try {
      return this.tryCast(casterId, COMMAND_SLOT);
    } finally {
      caster.skills.setSlot(COMMAND_SLOT, prev);
    }
  }

  /** 左 Ctrl 按下：启动按住持续释放嗜魂封魔斩（大吸） */
  startHoldDaxi(casterId: number): CastAttempt {
    const caster = this.get(casterId);
    const profile = caster ? this.profiles.get(caster) : undefined;
    if (!caster || !profile) return { rejected: 'state', skillId: BZ.daxi };
    const current = this.casts.get(casterId);
    if (current && baseSkillId(current.skillId) === BZ.daxi) {
      profile.daxiHoldControlled = true;
      profile.daxiHeld = true;
      return current;
    }
    const result = this.tryCastSkillId(casterId, BZ.daxi);
    if (!('rejected' in result)) {
      profile.daxiHoldControlled = true;
      profile.daxiHeld = true;
    }
    return result;
  }

  /** 左 Ctrl 状态同步：holding = false 时（松开左 Ctrl）若处于吸附期立即挥出终结大横斩 */
  setDaxiHoldActive(casterId: number, holding: boolean): void {
    const caster = this.get(casterId);
    const profile = caster ? this.profiles.get(caster) : undefined;
    if (!caster || !profile) return;
    profile.daxiHeld = holding;
    if (!holding && profile.daxiHoldControlled) {
      const current = this.casts.get(casterId);
      if (current && baseSkillId(current.skillId) === BZ.daxi && current.frame >= DAXI_EARLY_SLASH_MIN_FRAME) {
        const finalStart = activeStartOf(current.def.frame, BERSERKER_NUMBERS.daxi.absorbHits);
        if (current.frame < finalStart) current.frame = finalStart - 1;
      }
    }
  }

  // ---------- 专属技能主动触发（血剑必爆 / 魔狱二段脱手） ----------

  /** 血气之刃无条件必爆（无论是否碰到敌人均必然引爆） */
  triggerXuejianExplosion(caster: CombatEntity, cast: ActiveCast): number {
    const profile = this.profiles.get(caster);
    if (!profile || profile.xuejianExploded) return 0;
    profile.xuejianExploded = true;
    const k = BERSERKER_NUMBERS.xuejian;
    const cx = caster.pos.x + caster.facing * k.explodeOffset;
    const cy = caster.pos.y;
    profile.lastXuejianExplosion = { tick: this.tick, x: cx, y: cy };
    const explodeSpec: HitSpec = {
      damageFlat: k.explodeFlat,
      damageType: 'fixed',
      hitstopTicks: 10,
      hitstunTicks: 28,
      launchHeight: 85,
      knockbackDistance: 110,
      knockdownTicks: 45,
      superArmorBreak: 120,
    };
    let hitCount = 0;
    const chargeBonus = this.chargeBonusOf(cast);
    for (const target of this.entities) {
      if (target.team === caster.team || !isAlive(target)) continue;
      if (Math.abs(target.pos.x - cx) > k.explodeRadius + target.body.hw) continue;
      if (Math.abs(target.pos.y - cy) > k.explodeRadius + target.body.hd) continue;
      if (target.pos.z > caster.pos.z + 120) continue;
      const outcome = super.applyHit(caster, target, explodeSpec, cast.def, NO_MODIFIERS, chargeBonus, 2, caster.facing);
      if (outcome.missed || outcome.skipped) continue;
      hitCount++;
      applyLifesteal(caster, profile, berserkerStats(caster, profile, this.buffs), outcome.damage.amount);
      applyBaozouRage(this, target);
    }
    return hitCount;
  }

  /** 魔狱血刹二段脱手砸剑（巨剑砸地触发暗红熔岩喷发 8 段穿刺 + 终结血爆，进 140s CD） */
  triggerMoyuFinisher(caster: CombatEntity): boolean {
    const profile = this.profiles.get(caster);
    const def = this.skills.get(BZ.moyuXuesha);
    if (!profile || !def || !profile.moyuFinisherReady || !caster.buffs.has(BZ_BUFF.moyuXuesha)) return false;
    profile.moyuFinisherReady = false;
    caster.skills?.startCooldown(BZ.moyuXuesha, def.cooldownTicks);
    this.resetHitCounters(profile, BZ.moyuXuesha);
    const k = BERSERKER_NUMBERS.moyu;
    const x = caster.pos.x + caster.facing * k.finisherOffset;
    const y = caster.pos.y;
    profile.lastMoyuFinisher = { tick: this.tick, x, y };
    const totalPulses = k.finisherPierceHits + 1;
    const totalTicks = totalPulses * k.finisherIntervalTicks;
    const area: AreaEffect = {
      id: this.customAreaSeq++,
      ownerId: caster.id,
      skillId: BZ.moyuXuesha,
      hit: { damageFlat: k.finisherPierceFlat, damageType: 'fixed', hitstopTicks: 3, hitstunTicks: 16, launchHeight: 50, knockbackDistance: 5 },
      mods: NO_MODIFIERS,
      chargeBonusPct: 0,
      pos: { x, y, z: caster.pos.z },
      z0: 0,
      z1: 140,
      radius: k.finisherRadius,
      depthRatio: 1,
      hitOncePerTarget: false,
      totalTicks,
      remainingTicks: totalTicks,
      hitInterval: k.finisherIntervalTicks,
      counter: 0,
      hitIndex: 0,
      followCaster: false,
      hitRegistered: new Map(),
    };
    this.areas.push(area);
    return true;
  }

  // ---------- 施放 ----------

  override tryCast(casterId: number, slot: number): CastAttempt {
    const caster = this.get(casterId);
    const profile = caster ? this.profiles.get(caster) : undefined;
    if (caster && profile) {
      const current = this.casts.get(casterId);
      const slotSkillId = caster.skills?.slots[slot] ?? null;
      const slotBase = slotSkillId ? baseSkillId(slotSkillId) : null;

      // 1. 魔狱血刹二段脱手砸剑（65s 血域期间再次按 ↓+Space 或槽位立即砸剑喷发暗红熔岩）
      if (
        slotBase === BZ.moyuXuesha &&
        caster.buffs.has(BZ_BUFF.moyuXuesha) &&
        profile.moyuFinisherReady &&
        this.tick - profile.moyuOpenTick >= MOYU_FINISHER_MIN_DELAY_TICKS
      ) {
        this.triggerMoyuFinisher(caster);
        return { rejected: 'cooldown', skillId: slotSkillId };
      }

      // 2. 血气之刃二次按键主动提前引爆（无论是否碰到目标）
      if (current && baseSkillId(current.skillId) === BZ.xuejian && slotBase === BZ.xuejian && !profile.xuejianExploded && current.frame >= 1) {
        caster.vel.x = 0;
        this.triggerXuejianExplosion(caster, current);
        return current;
      }

      // 3. 嗜魂封魔斩（大吸）吸附阶段按大吸键或普攻键提前斩出
      if (current && baseSkillId(current.skillId) === BZ.daxi && (slot === 0 || slotBase === BZ.daxi) && current.frame >= DAXI_EARLY_SLASH_MIN_FRAME) {
        const finalStart = activeStartOf(current.def.frame, BERSERKER_NUMBERS.daxi.absorbHits);
        if (current.frame < finalStart) {
          current.frame = finalStart - 1;
          return current;
        }
      }

      // 4. 三段斩逐段可控方向前冲（狂战士严格最多 3 次，第 3 次后立即进 4s CD）
      if (slotBase === BZ.triple && slotSkillId) {
        const existing = this.tripleCombos.get(casterId);
        if (existing && existing.stage < existing.maxStages) {
          const minChainFrame = current?.def.dash?.frames ?? 14;
          if (current && baseSkillId(current.skillId) === BZ.triple && current.frame < minChainFrame) {
            return { rejected: 'busy', skillId: slotSkillId };
          }
          if (this.inputDir.x !== 0) caster.facing = this.inputDir.x;
          const dirY = this.inputDir.y;
          this.casts.delete(casterId);
          caster.skills?.clearCooldown(slotSkillId);
          const nextStage = existing.stage + 1;
          existing.stage = nextStage;
          existing.windowTicks = 0;
          existing.dirY = dirY;
          existing.dashing = true;
          const savedMp = caster.mp;
          setState(caster, caster.onGround ? 'idle' : 'jump');
          const attempt = super.tryCast(casterId, slot);
          caster.mp = savedMp;
          if (!('rejected' in attempt)) {
            this.resetHitCounters(profile, BZ.triple);
            profile.watchedCast = { skillId: attempt.skillId, chargedTicks: 0, cast: attempt };
            if (nextStage >= existing.maxStages) {
              // 第 3 次已放出：立即进入正式 4s CD，绝不超过 3 段
              caster.skills?.startCooldown(slotSkillId, existing.cooldownTicks);
            } else {
              caster.skills?.clearCooldown(slotSkillId);
            }
          }
          return attempt;
        }
        if (this.inputDir.x !== 0) caster.facing = this.inputDir.x;
      }

      if (slot !== 0) {
        const cancelOpen = !current || canCancelAt(current.def.frame, current.frame, 'skill');
        const def = slotSkillId ? this.skills.get(slotSkillId) : undefined;
        if (cancelOpen && def) {
          const rule = BERSERKER_CAST_RULES[baseSkillId(def.id)];
          if (rule?.maxHpPctToCast !== undefined && hpPctOf(caster) > rule.maxHpPctToCast) return { rejected: 'state', skillId: slotSkillId };
          if (rule?.hpCost && !this.canAfford(caster, rule.hpCost)) return { rejected: 'state', skillId: slotSkillId };
        }
      }
    }
    const result = super.tryCast(casterId, slot);
    if ('rejected' in result || !caster || !profile) return result;
    const base = baseSkillId(result.skillId);
    const rule = BERSERKER_CAST_RULES[base];
    this.resetHitCounters(profile, base);
    if (base === BZ.backstep && caster.onGround) {
      caster.vel.z = ((BZ_BACKSTEP_AIR_TICKS + 1) / 2) * this.worldGravity * (1 / 60);
      caster.onGround = false;
    }
    if (base === BZ.daxi) {
      profile.daxiHoldControlled = false;
      profile.daxiHeld = false;
    }
    if (base === BZ.triple) {
      this.tripleCombos.set(casterId, {
        skillId: result.skillId,
        slot,
        stage: 1,
        maxStages: BZ_TRIPLE_MAX_STAGES,
        cooldownTicks: result.def.cooldownTicks,
        windowTicks: 0,
        dirY: this.inputDir.y,
        dashing: true,
      });
      caster.skills?.clearCooldown(result.skillId);
    }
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
        if (profile.moyuFinisherReady && !entity.buffs.has(BZ_BUFF.moyuXuesha)) {
          profile.moyuFinisherReady = false;
          const def = this.skills.get(BZ.moyuXuesha);
          if (def) entity.skills?.startCooldown(BZ.moyuXuesha, def.cooldownTicks);
        }
        this.tickTripleCombo(entity, dt);
        this.tickDaxiSuction(entity, profile);
        updatePassives(this, entity, profile);
        drainDoubleBlade(this, entity, profile);
        syncDoubleBlade(this, entity, profile);
        this.tickCastRules(entity, profile, held);
      }
    }
    super.step(dt, held);
  }

  /** 三段斩逐段冲刺纵深位移与 0.6s 续段窗维护（超时或满 3 段进 4s CD） */
  private tickTripleCombo(entity: CombatEntity, dt: number): void {
    const combo = this.tripleCombos.get(entity.id);
    if (!combo) return;
    const cast = this.casts.get(entity.id);
    const inTriple = !!cast && baseSkillId(cast.skillId) === BZ.triple;
    if (inTriple) {
      if (combo.dirY !== 0 && cast.def.dash && cast.frame < cast.def.dash.frames) {
        const nextY = entity.pos.y + combo.dirY * 140 * dt;
        entity.pos.y = Math.max(DEFAULT_BOUNDS.minY, Math.min(DEFAULT_BOUNDS.maxY, nextY));
      }
      return;
    }
    if (combo.dashing) {
      combo.dashing = false;
      if (combo.stage >= combo.maxStages) {
        this.tripleCombos.delete(entity.id);
        return;
      }
      combo.windowTicks = BZ_TRIPLE_CHAIN_WINDOW_TICKS;
      return;
    }
    if (combo.windowTicks > 0) {
      combo.windowTicks--;
      if (combo.windowTicks === 0) {
        entity.skills?.startCooldown(combo.skillId, combo.cooldownTicks);
        this.tripleCombos.delete(entity.id);
      }
    }
  }

  /** 嗜魂封魔斩（大吸）：吸附期间每帧强控并把范围内敌人持续吸至人物手部位置；左 Ctrl 松手即挥斩 */
  private tickDaxiSuction(entity: CombatEntity, profile: BerserkerProfile): void {
    const cast = this.casts.get(entity.id);
    if (!cast || baseSkillId(cast.skillId) !== BZ.daxi) return;
    const finalStart = activeStartOf(cast.def.frame, BERSERKER_NUMBERS.daxi.absorbHits);
    if (cast.frame >= finalStart) return;
    // 左 Ctrl 控制模式下松手即提前进入终结大横斩
    if (profile.daxiHoldControlled && !profile.daxiHeld && cast.frame >= DAXI_EARLY_SLASH_MIN_FRAME) {
      cast.frame = finalStart - 1;
      return;
    }
    // 将前方大范围敌人持续拉向人物手部位置并强控
    const handX = entity.pos.x + entity.facing * (entity.body.hw + 22);
    const handY = entity.pos.y;
    for (const target of this.entities) {
      if (target.team === entity.team || !isAlive(target)) continue;
      const forward = (target.pos.x - entity.pos.x) * entity.facing;
      if (forward < -30 || forward > DAXI_PULL_REACH) continue;
      if (Math.abs(target.pos.y - handY) > DAXI_PULL_DEPTH) continue;
      target.pos.x += (handX - target.pos.x) * 0.14;
      target.pos.y += (handY - target.pos.y) * 0.14;
      target.vel.x = 0;
      target.vel.y = 0;
      if (Math.abs(target.pos.x - handX) <= 36 && Math.abs(target.pos.y - handY) <= 28) {
        target.grabbedById = entity.id;
        target.hitstunTicks = Math.max(target.hitstunTicks, 8);
      }
    }
  }

  /** 施放中：落地无敌 / 按技能行为；施放结束：buffOnFinish / 释放抓取 / onCastFinished */
  private tickCastRules(entity: CombatEntity, profile: BerserkerProfile, held: ReadonlySet<Action> | undefined): void {
    const cast = this.casts.get(entity.id);
    if (cast) {
      const base = baseSkillId(cast.skillId);
      const rule = BERSERKER_CAST_RULES[base];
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
    if (base === BZ.daxi) {
      profile.daxiHoldControlled = false;
      profile.daxiHeld = false;
    }
    const rule = BERSERKER_CAST_RULES[base];
    if (rule?.buffOnFinish && watched.cast.hitRegistered.size > 0) this.applyBuff(entity, entity, rule.buffOnFinish);
    for (const other of this.entities) if (other.grabbedById === entity.id) other.grabbedById = undefined;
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
    const melee = this.isMeleeWindowHit(attacker, skill, base);
    const key = `${base}:${target.id}:${melee ? 'm' : 'a'}`;
    const n = profile.hitCounters.get(key) ?? 0;
    const index = melee ? n : n + this.meleeWindowHits(skill, base);
    const ctx: HitContext = { world: this, attacker, target, skill, spec, index, castHitIndex: hitIndex };
    if (behavior?.skipHit?.(index, ctx)) return skippedOutcome(target);
    const resolvedSpec = resolveHitSpec(base, index, ctx);
    if (resolvedSpec.grabTicks === 0 && target.grabbedById === attacker.id) target.grabbedById = undefined;
    const outcome = super.applyHit(attacker, target, resolvedSpec, skill, mods, chargeBonusPct, hitIndex, knockDir);
    if (outcome.missed || outcome.skipped) return outcome;
    // 怒气爆发 / 血气爆发 / 大崩多段岩浆防过度浮空：把目标稳稳托在技能最高点以下，避免越打越高飞出判定框或出屏
    if (base === BZ.nuqi || base === BZ.xueqiBaofa) {
      const isFinalBurst = base === BZ.xueqiBaofa && index === BERSERKER_NUMBERS.xueqiBaofa.totalPulses - 1;
      if (!isFinalBurst) {
        if (target.pos.z > 82) target.pos.z = 82;
        if (target.pos.z > 50 && target.vel.z > 150) target.vel.z = 150;
      }
    } else if (base === BZ.dabeng && index >= 1) {
      if (target.pos.z > 105) target.pos.z = 105;
      if (target.pos.z > 70 && target.vel.z > 160) target.vel.z = 160;
    }
    profile.hitCounters.set(key, n + 1);
    applyLifesteal(attacker, profile, berserkerStats(attacker, profile, this.buffs), outcome.damage.amount);
    applyBaozouRage(this, target);
    behavior?.onHitLanded?.(index, ctx, outcome);
    return outcome;
  }

  private isMeleeWindowHit(attacker: CombatEntity, skill: SkillDef, base: string): boolean {
    if (!skill.range || BERSERKER_NUMBERS.areaOnly.includes(base)) return false;
    const cast = this.casts.get(attacker.id);
    if (!cast || baseSkillId(cast.skillId) !== base) return false;
    return phaseAt(cast.def.frame, cast.frame, cast.hits).phase === 'active';
  }

  private meleeWindowHits(skill: SkillDef, base: string): number {
    if (!skill.range || BERSERKER_NUMBERS.areaOnly.includes(base)) return 0;
    return hitCountOf(skill.frame);
  }

  override attackBoxOf(caster: CombatEntity, def: SkillDef, mods: SkillModifiers = NO_MODIFIERS): Box3 | undefined {
    if (BERSERKER_NUMBERS.areaOnly.includes(baseSkillId(def.id))) return undefined;
    return super.attackBoxOf(caster, def, mods);
  }

  // ---------- 场景辅助 ----------

  tuningFor(entity: CombatEntity, base: ResolvedTuning): ResolvedTuning {
    const profile = this.profiles.get(entity);
    if (!profile) return base;
    const pct = berserkerStats(entity, profile, this.buffs).speedPct;
    if (pct === 0) return base;
    const mul = 1 + pct / 100;
    return { ...base, moveSpeed: base.moveSpeed * mul, depthSpeed: base.depthSpeed * mul };
  }

  setSlotPage(entity: CombatEntity, page: BerserkerSlotPage): void {
    const runtime = entity.skills;
    if (!runtime) return;
    const slots = BERSERKER_SLOT_PAGES[page];
    for (let i = 0; i < runtime.slots.length; i++) runtime.setSlot(i, slots[i] ?? null);
    const profile = this.profiles.get(entity);
    if (profile && entity.buffs.has(BZ_BUFF.xuezhiKuangbao)) applyStanceToSlots(this, entity, true);
  }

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

export function createBerserkerWorld(options: BerserkerWorldOptions): BerserkerCombatWorld {
  return new BerserkerCombatWorld(options);
}
