/**
 * AsuraCombatWorld · 阿修罗（天帝）战斗世界（纯规则层，继承 CombatWorld）。
 *
 * 核心职责：
 * 1. 进图常驻（persistentBuffs 默认 true）：波动刻印（自动生成，默认上限 5，大地 9 升至 7）、杀意波动、天雷·降魔杵暗蓝雷云；
 * 2. 波动刻印生成与消耗：地裂不叠印；冰刃(+1)、爆炎(+1)、修罗邪光斩(+1)、波动爆发(+2)、扎热(大地 3 +1)；鬼印珠与不动明王阵消耗全部刻印并按刻印数缩放；
 * 3. 绝对感知柔化：释放地裂 / 大小冰刃 / 大小爆炎期间按修罗邪光斩（G），可立即柔化中断并瞬发满蓄气修罗邪光斩（X 0.75 屏 720px / Y 全覆盖）；
 * 4. 大小冰刃长度 0.8 屏 (768px) + 冰冻，大小爆炎长度 0.5 屏 (480px) + 灼伤/破冰；
 * 5. 鬼印珠（左 Ctrl）：棉花糖白球，未命中移动 1.0 屏 (960px)，命中后减速粘怪高速多段连击再爆炸；
 * 6. 邪光波动阵（扎热，R）：释放后人物立马可移动，范围同不动明王阵（radius 230px），脱手 7 段强控震击；
 * 7. 旧版不动明王阵（T）：单手推掌 0.5s 强控温和浮空（≤78px）→ 默认 5 颗（大地 9 为 7 颗）明王珠加速 50% 高速旋转 2s → 握拳原地直接爆炸（不合拢）；
 * 8. 天雷·波动剑（E，CD 25s）：瞬爆模式，X 0.5 屏 (480px) / Y 全覆盖，对标狂战士浴血之怒（620 伤害 = Boss 6.20% 血）；
 * 9. 天雷·降魔杵：进图常驻雷云全程自动攻击；↓+Space 召唤巨剑砸中人物前 4 身位 (240px) 爆炸高伤（CD 40s），不影响自动攻击；
 * 10. 暗天波动眼（←+→+Space）：开启 30s 变身（平 X 第 3 段 / 地裂→光翼 / 冰刃→天照 / 爆炎→闪枪）；再次按键触发满屏幽蓝巨眼开眼爆炸终结；
 * 11. 刀魂之卡赞（→+Space）：鬼剑士通用绯红符文大圆阵（20s 智力/力量 +165）；
 * 12. 雷神之息：全技能光属性 + 命中必挂感电 + 对感电目标周期性降下垂直青白天雷。
 */

import { DEFAULT_BOUNDS, knockbackVelocityFor } from '../../core/body';
import type { BuffDef } from '../../core/buffs';
import { canCancelAt, phaseAt } from '../../core/frame-data';
import { isAlive, type CombatEntity, type EntitySpawn } from '../../core/entity';
import { setState } from '../../core/state-machine';
import type { Action } from '../../input';
import type { ResolvedTuning } from '../../tuning';
import { CombatWorld, GETUP_INVULN_TICKS, type CastAttempt, type CombatWorldOptions, type HitOutcome } from '../../combat/combat';
import type { DamageFunction } from '../../combat/damage';
import { COMMAND_SLOT, NO_MODIFIERS, type HitSpec, type SkillDef, type SkillModifiers } from '../../combat/skills';
import type { Box3 } from '../../hitbox';
import { AS, AS_BUFF, ASURA_BUFFS, ASURA_NUMBERS } from '../../../data/characters/asura';
import { createAsuraDamage } from './damage';
import {
  asuraBaseSkillId,
  asuraSpeedBonusPct,
  createAsuraProfile,
  currentMarksOf,
  EYE_VARIANT_MAP,
  guiyinMarkScaleOf,
  isAsuraSoftCancelSource,
  markDamageScaleOf,
  maxMarksOf,
  type AsuraBudongOrb,
  type AsuraFxEvent,
  type AsuraProfile,
  type AsuraPulseZone,
  type AsuraTripleComboState,
  type AsuraZoneMode,
} from './profile';

export interface AsuraWorldOptions extends CombatWorldOptions {
  fallbackDamage?: DamageFunction;
  /** 进图是否自动永久开启波动刻印 / 杀意波动 / 降魔杵雷云；缺省 true（基准定标测试可传 false） */
  persistentBuffs?: boolean;
  /** 装备/异界套当前激活的特殊词条 ID 列表（如 keyin_9 / zhare_mark / guiyin_interval / budong_cast / xiuluo_3 / xiuluo_6） */
  specialIdsProvider?: () => ReadonlySet<string>;
}

export const AS_TRIPLE_MAX_STAGES = 3;
export const AS_TRIPLE_CHAIN_WINDOW_TICKS = 36;

/** 纯自定义区域/投射物结算的技能（不走基类默认 attackBoxOf 近战框，防止重复判定） */
const CUSTOM_ZONE_SKILLS: ReadonlySet<string> = new Set([
  AS.dilie,
  AS.dilieEye,
  AS.bingren,
  AS.bingrenEye,
  AS.baoyan,
  AS.baoyanEye,
  AS.xieguang,
  AS.jibing,
  AS.jiyan,
  AS.guiyin,
  AS.xieguangBodong,
  AS.budong,
  AS.tianleiBodong,
  AS.tianleiJiangmo,
  AS.antian,
  AS.leishenJiangshi,
]);

/** 仅走基类 AreaEffect 判定的技能（避免再走 melee attackBoxOf 造成双倍伤害） */
const AREA_ONLY_SKILLS: ReadonlySet<string> = new Set([AS.bodongBaofa, AS.wushuang]);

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
  for (const def of ASURA_BUFFS) merged.set(def.id, def);
  return merged;
}

export class AsuraCombatWorld extends CombatWorld {
  private readonly profiles: WeakMap<CombatEntity, AsuraProfile>;
  readonly persistentBuffsEnabled: boolean;
  private readonly specialIdsProvider?: () => ReadonlySet<string>;
  private readonly modProvider?: (skillId: string) => SkillModifiers;
  readonly tripleCombos = new Map<number, AsuraTripleComboState>();
  private inputDir: { x: -1 | 0 | 1; y: -1 | 0 | 1 } = { x: 0, y: 0 };
  private seq = 1;

  constructor(options: AsuraWorldOptions) {
    const profiles = new WeakMap<CombatEntity, AsuraProfile>();
    const buffs = mergeBuffRegistry(options.buffs);
    super({ ...options, buffs, damage: options.damage ?? createAsuraDamage(profiles, options.fallbackDamage) });
    this.profiles = profiles;
    this.persistentBuffsEnabled = options.persistentBuffs ?? true;
    this.specialIdsProvider = options.specialIdsProvider;
    this.modProvider = options.modifiers;
  }

  private modsOf(skillId: string): SkillModifiers {
    if (!this.modProvider) return NO_MODIFIERS;
    const base = asuraBaseSkillId(skillId);
    const m = this.modProvider(base);
    if (base === AS.xieguang) {
      const ex = this.modProvider(AS.xiuluoXieguang);
      if (ex.damagePct || ex.rangePct || ex.cooldownPct || ex.hitsPct) {
        return {
          damagePct: m.damagePct + ex.damagePct,
          cooldownPct: m.cooldownPct + ex.cooldownPct,
          mpPct: m.mpPct + ex.mpPct,
          hitsPct: m.hitsPct + ex.hitsPct,
          rangePct: m.rangePct + ex.rangePct,
          hitstopPct: m.hitstopPct + ex.hitstopPct,
        };
      }
    }
    return m;
  }

  setInputDirection(moveX: -1 | 0 | 1, moveY: -1 | 0 | 1): void {
    this.inputDir = { x: moveX, y: moveY };
  }

  tripleStateOf(casterId: number): Readonly<AsuraTripleComboState> | undefined {
    return this.tripleCombos.get(casterId);
  }

  canChainTripleNow(casterId: number): boolean {
    const existing = this.tripleCombos.get(casterId);
    if (!existing || existing.stage >= existing.maxStages) return false;
    const curCast = this.casts.get(casterId);
    if (!curCast) return existing.windowTicks > 0;
    if (asuraBaseSkillId(curCast.skillId) !== AS.triple) return false;
    const minChainFrame = curCast.def.dash?.frames ?? 12;
    return curCast.frame >= minChainFrame;
  }

  /** 受身蹲伏：倒地按 Space 立即起身并获 60 tick 无敌 */
  recover(entity: CombatEntity): boolean {
    if (!this.profiles.has(entity) || entity.state !== 'down') return false;
    entity.knockdownTicks = 0;
    entity.invulnerableTicks = Math.max(entity.invulnerableTicks, GETUP_INVULN_TICKS);
    setState(entity, 'idle');
    return true;
  }

  override spawn(spawn: EntitySpawn): CombatEntity {
    const entity = super.spawn(spawn);
    if (spawn.kind === 'player' && spawn.skills?.slots.some((id) => id?.startsWith('as_'))) {
      this.attach(entity);
      if (this.persistentBuffsEnabled) this.applyPermanentOpeningBuffs(entity);
    }
    return entity;
  }

  attach(entity: CombatEntity): AsuraProfile {
    const specials = this.specialIdsProvider?.() ?? new Set<string>();
    const profile = createAsuraProfile(specials);
    this.profiles.set(entity, profile);
    return profile;
  }

  profileOf(entity: CombatEntity): AsuraProfile | undefined {
    return this.profiles.get(entity);
  }

  isAsura(entity: CombatEntity): boolean {
    return this.profiles.has(entity);
  }

  /** 进图自动永久开启核心常驻状态：波动刻印（满印）/ 杀意波动 / 天雷·降魔杵雷云 */
  applyPermanentOpeningBuffs(entity: CombatEntity): void {
    const profile = this.profiles.get(entity);
    if (!profile) return;
    this.syncSpecialIds(profile);
    const maxMarks = maxMarksOf(profile);
    this.setMarks(entity, profile, maxMarks);
    this.applyBuff(entity, entity, AS_BUFF.shayi, { permanent: true });
    this.applyBuff(entity, entity, AS_BUFF.jiangmoCloud, { permanent: true });
  }

  /** 增减波动刻印（严格钳位 0..maxMarks；默认 5，大地 9 件 7） */
  addMarks(entity: CombatEntity, profile: AsuraProfile, delta: number): number {
    if (delta === 0) return currentMarksOf(entity);
    const max = maxMarksOf(profile);
    const next = Math.max(0, Math.min(max, currentMarksOf(entity) + delta));
    return this.setMarks(entity, profile, next);
  }

  setMarks(entity: CombatEntity, profile: AsuraProfile, count: number): number {
    const max = maxMarksOf(profile);
    const target = Math.max(0, Math.min(max, Math.round(count)));
    entity.buffs.remove(AS_BUFF.mark);
    for (let i = 0; i < target; i++) {
      this.applyBuff(entity, entity, AS_BUFF.mark, { permanent: true });
    }
    return target;
  }

  private consumeAllMarks(entity: CombatEntity, profile: AsuraProfile): number {
    const count = currentMarksOf(entity);
    if (count > 0) this.setMarks(entity, profile, 0);
    return count;
  }

  private syncSpecialIds(profile: AsuraProfile): void {
    if (this.specialIdsProvider) {
      profile.specialIds = this.specialIdsProvider();
    }
  }

  private pushFx(profile: AsuraProfile, ev: Omit<AsuraFxEvent, 'seq' | 'tick'>): void {
    profile.fxEvents.push({ ...ev, seq: this.seq++, tick: this.tick });
    if (profile.fxEvents.length > 48) {
      profile.fxEvents.splice(0, profile.fxEvents.length - 48);
    }
  }

  // ---------- 槽位与一觉变身同步 ----------

  private syncEyeStanceSlots(entity: CombatEntity): void {
    const runtime = entity.skills;
    if (!runtime) return;
    const active = entity.buffs.has(AS_BUFF.antian);
    for (let i = 1; i < runtime.slots.length; i++) {
      const id = runtime.slots[i];
      if (!id) continue;
      if (active) {
        const variant = EYE_VARIANT_MAP[id];
        if (variant) runtime.setSlot(i, variant);
      } else if (id.endsWith('_eye')) {
        runtime.setSlot(i, asuraBaseSkillId(id));
      }
    }
  }

  // ---------- 手搓 / 专属键施放 ----------

  override tryCastSkillId(casterId: number, skillId: string): CastAttempt {
    const caster = this.get(casterId);
    if (!caster?.skills) return { rejected: 'noSkill', skillId };
    const existingSlot = caster.skills.slots.findIndex((id) => id !== null && asuraBaseSkillId(id) === asuraBaseSkillId(skillId));
    if (existingSlot > 0) return this.tryCast(casterId, existingSlot);
    const prev = caster.skills.slots[COMMAND_SLOT] ?? null;
    caster.skills.setSlot(COMMAND_SLOT, skillId);
    try {
      return this.tryCast(casterId, COMMAND_SLOT);
    } finally {
      caster.skills.setSlot(COMMAND_SLOT, prev);
    }
  }

  // ---------- 施放逻辑 ----------

  override tryCast(casterId: number, slot: number): CastAttempt {
    const caster = this.get(casterId);
    const profile = caster ? this.profiles.get(caster) : undefined;
    if (caster && profile) {
      this.syncSpecialIds(profile);
      const current = this.casts.get(casterId);
      const slotSkillId = caster.skills?.slots[slot] ?? null;
      const slotBase = slotSkillId ? asuraBaseSkillId(slotSkillId) : null;

      // 1. 一觉暗天波动眼二段开眼爆炸终结（变身期间再次 ←+→+Space 立刻满屏幽蓝巨眼爆裂）
      if (
        slotBase === AS.antian &&
        caster.buffs.has(AS_BUFF.antian) &&
        profile.antianFinisherReady &&
        this.tick - profile.antianOpenTick >= ASURA_NUMBERS.antian.finisherMinDelayTicks
      ) {
        this.triggerAntianFinisher(caster, profile);
        return { rejected: 'cooldown', skillId: slotSkillId };
      }

      // 1.5 鬼印珠：有波动刻印即可释放，0 印时拒绝释放
      if (slotBase === AS.guiyin && currentMarksOf(caster) <= 0) {
        return { rejected: 'state', skillId: slotSkillId };
      }

      // 2. 绝对感知柔化：释放地裂 / 大小冰刃 / 大小爆炎期间按 G（修罗邪光斩），立即柔化中断并瞬发满蓄气修罗邪光斩！
      if (
        slotBase === AS.xieguang &&
        current &&
        isAsuraSoftCancelSource(current.skillId) &&
        (caster.skills?.isReady(AS.xieguang) ?? true)
      ) {
        const def = this.skills.get(AS.xieguang);
        if (def && caster.mp >= def.mpCost) {
          this.casts.delete(casterId);
          setState(caster, caster.onGround ? 'idle' : 'jump');
          profile.pendingFullXieguang = true;
          profile.lastSoftCancelTick = this.tick;
          this.pushFx(profile, {
            kind: 'soft_cancel',
            x: caster.pos.x,
            y: caster.pos.y,
            z: caster.pos.z,
            facing: caster.facing,
          });
        }
      }

      // 3. 三段斩逐段可控方向连放（Q 键，严格上限 3 段）
      if (slotBase === AS.triple && slotSkillId) {
        const existing = this.tripleCombos.get(casterId);
        if (existing && existing.stage < existing.maxStages) {
          const minChainFrame = current?.def.dash?.frames ?? 12;
          if (current && asuraBaseSkillId(current.skillId) === AS.triple && current.frame < minChainFrame) {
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
            profile.watchedCast = { skillId: attempt.skillId, cast: attempt };
            if (nextStage >= existing.maxStages) {
              caster.skills?.startCooldown(slotSkillId, existing.cooldownTicks);
            } else {
              caster.skills?.clearCooldown(slotSkillId);
            }
          }
          return attempt;
        }
        if (this.inputDir.x !== 0) caster.facing = this.inputDir.x;
      }

      // 4. 普攻 X 任意帧可瞬切阿修罗主动技能，流畅零卡手
      if (slot !== 0 && current && current.skillId.startsWith('as_basic_')) {
        const def = slotSkillId ? this.skills.get(slotSkillId) : undefined;
        if (
          def &&
          !canCancelAt(current.def.frame, current.frame, 'skill') &&
          (def.cooldownTicks <= 0 || (caster.skills?.remaining(def.id) ?? 0) <= 0) &&
          caster.mp >= def.mpCost &&
          (def.airOk || caster.onGround)
        ) {
          this.casts.delete(casterId);
          setState(caster, caster.onGround ? 'idle' : 'jump');
        }
      }
    }

    const result = super.tryCast(casterId, slot);
    if ('rejected' in result || !caster || !profile) {
      if (profile) profile.pendingFullXieguang = false;
      return result;
    }

    const skillId = result.skillId;
    const base = asuraBaseSkillId(skillId);
    profile.watchedCast = { skillId, cast: result };

    // 若是柔化瞬发修罗邪光斩，直接预填满蓄力 tick，跳过 0.5s 蓄力等待立即发射！
    if (base === AS.xieguang && profile.pendingFullXieguang) {
      result.chargedTicks = ASURA_NUMBERS.xieguang.chargeFullTicks;
      profile.pendingFullXieguang = false;
    }

    // 三段斩第 1 段起手登记连段状态
    if (base === AS.triple) {
      this.tripleCombos.set(casterId, {
        skillId,
        slot,
        stage: 1,
        maxStages: AS_TRIPLE_MAX_STAGES,
        cooldownTicks: result.def.cooldownTicks,
        windowTicks: 0,
        dirY: this.inputDir.y,
        dashing: true,
      });
      caster.skills?.clearCooldown(skillId);
    }

    // 挫折意志：施放波动技叠层（仅在实战常驻模式开启）
    if (this.persistentBuffsEnabled && base !== AS.backstep && base !== AS.triple && !base.startsWith('as_basic_')) {
      this.applyBuff(caster, caster, AS_BUFF.cuozhe);
    }

    // 波动刻印精确生成规则（地裂·波动剑不叠刻印！）
    if (base === AS.bingren || base === AS.baoyan || base === AS.xieguang) {
      this.addMarks(caster, profile, 1);
    } else if (base === AS.bodongBaofa) {
      this.addMarks(caster, profile, 2);
      this.pushFx(profile, {
        kind: 'bodong_baofa',
        x: caster.pos.x,
        y: caster.pos.y,
        z: caster.pos.z,
        facing: caster.facing,
      });
    } else if (base === AS.xieguangBodong && profile.specialIds.has('zhare_mark')) {
      this.addMarks(caster, profile, 1);
    } else if (base === AS.wushuang) {
      // 无双波：前方 140px 生成护石吸怪漩涡，先把周围敌人拉向涡心再终结斩击爆裂
      const cx = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, caster.pos.x + caster.facing * 140));
      for (const t of this.entities) {
        if (t.team === caster.team || !isAlive(t) || t.invulnerableTicks > 0) continue;
        const dist = Math.hypot(t.pos.x - cx, (t.pos.y - caster.pos.y) / 0.65);
        if (dist <= 300) {
          t.pos.x += (cx - t.pos.x) * 0.55;
          t.pos.y += (caster.pos.y - t.pos.y) * 0.55;
        }
      }
      this.pushFx(profile, {
        kind: 'wushuang_vortex',
        x: caster.pos.x,
        y: caster.pos.y,
        z: caster.pos.z,
        facing: caster.facing,
        radius: 235,
      });
    }

    // 刀魂之卡赞（→+Space）：脚下展开 20s 绯红古代符文大圆阵
    if (base === AS.kazan) {
      profile.kazanZone = {
        id: this.seq++,
        x: caster.pos.x,
        y: caster.pos.y,
        radius: ASURA_NUMBERS.kazan.radius,
        depthRatio: ASURA_NUMBERS.kazan.depthRatio,
        remainingTicks: ASURA_NUMBERS.kazan.durationTicks,
        totalTicks: ASURA_NUMBERS.kazan.durationTicks,
      };
    }

    // 一觉暗天波动眼一段开启：暂清 CD 以便 30s 内再次 ←+→+Space 触发开眼爆炸，同步切换三招变身形态
    if (base === AS.antian) {
      profile.antianOpenTick = this.tick;
      profile.antianFinisherReady = true;
      caster.skills?.clearCooldown(AS.antian);
      this.syncEyeStanceSlots(caster);
      this.executeAntianOpenShock(caster, profile);
    }

    // 虚空之怒波 9 件：不动明王阵释放时间 -100%（跳过起手直接展开法阵）
    if (base === AS.budong && profile.specialIds.has('budong_cast')) {
      result.frame = Math.max(0, result.def.frame.startup - 1);
    }

    return result;
  }

  override attackBoxOf(caster: CombatEntity, def: SkillDef, mods: SkillModifiers = NO_MODIFIERS): Box3 | undefined {
    if (CUSTOM_ZONE_SKILLS.has(def.id) || AREA_ONLY_SKILLS.has(def.id)) return undefined;
    // 一觉暗天波动眼期间，普攻第 3 段进化为「波动眼·转轮」：向前推出持续旋转碾压的高速猩红车轮！
    if (def.id === AS.basic3 && caster.buffs.has(AS_BUFF.antian) && def.range) {
      const boosted: SkillDef = { ...def, range: { ...def.range, reach: def.range.reach + 120, depth: def.range.depth + 36 } };
      return super.attackBoxOf(caster, boosted, mods);
    }
    return super.attackBoxOf(caster, def, mods);
  }

  // ---------- 每帧推进 ----------

  override step(dt: number, held?: ReadonlySet<Action>): void {
    if (this.hitStopTicks <= 0) {
      for (const entity of this.entities) {
        const profile = this.profiles.get(entity);
        if (!profile || entity.state === 'dead') continue;
        this.syncSpecialIds(profile);
        this.tickTripleCombo(entity, dt);
        this.tickMarksAuto(entity, profile);
        this.tickAntianDomain(entity, profile);
        this.tickKazanZone(profile);
        this.tickShayiAura(entity, profile);
        this.tickJiangmoCloud(entity, profile);
        this.tickLeishenPassiveBolts(entity, profile);
        this.tickXieguangCharge(entity, profile, held);
        this.tickCustomCastTriggers(entity, profile);
        this.tickGuiyinOrbs(entity, profile, dt);
        this.tickBudong(entity, profile, dt);
        this.tickPulseZones(entity, profile);
      }
    }
    super.step(dt, held);
  }

  /** 修罗邪光斩 0.5s（30 tick）蓄力控制（暗影 3/6 减半至 15 tick）；满蓄自动立即释放，柔化瞬发直接跳过等待 */
  private tickXieguangCharge(entity: CombatEntity, profile: AsuraProfile, held?: ReadonlySet<Action>): void {
    const cast = this.casts.get(entity.id);
    if (!cast || asuraBaseSkillId(cast.skillId) !== AS.xieguang || cast.frame !== 0) return;
    const needTicks =
      profile.specialIds.has('xiuluo_3') || profile.specialIds.has('xiuluo_6')
        ? Math.round(ASURA_NUMBERS.xieguang.chargeFullTicks * 0.5)
        : ASURA_NUMBERS.xieguang.chargeFullTicks;
    if (cast.chargedTicks >= needTicks) {
      cast.chargedTicks = ASURA_NUMBERS.xieguang.chargeFullTicks;
      // 已蓄满或柔化瞬发：推进至 frame 1 脱离基类蓄力冻结立刻释放！
      cast.frame = 1;
      void held;
    }
  }

  /** 在各技能有效帧起点生成自定义波浪 / 棉花糖鬼印珠 / 脱手扎热 / 旧版不动 / 瞬爆天雷 / 降魔巨剑 / 二觉 */
  private tickCustomCastTriggers(entity: CombatEntity, profile: AsuraProfile): void {
    const cast = this.casts.get(entity.id);
    if (!cast) {
      profile.watchedCast = null;
      return;
    }
    if (cast.spawned) return;
    const speedScale = cast.def.scaleWithAspd ? this.attackSpeedScaleOf(entity) : 1;
    const nextProgress = cast.def.scaleWithAspd ? (cast.frameProgress ?? cast.frame) + speedScale : cast.frame + 1;
    const targetFrame = cast.def.scaleWithAspd ? Math.floor(nextProgress) : cast.frame + 1;
    let entersActive = false;
    for (let f = cast.frame + 1; f <= targetFrame; f++) {
      if (phaseAt(cast.def.frame, f, cast.hits).phase === 'active') {
        entersActive = true;
        break;
      }
    }
    if (!entersActive) return;

    const id = cast.skillId;
    const base = asuraBaseSkillId(id);
    // 一觉暗天波动眼期间平 X 第 3 段：额外向前方推出多段滚压的「波动眼·滚轮」（移动实体碰撞窗与视觉 680ms 同步）
    if (base === AS.basic3 && entity.buffs.has(AS_BUFF.antian)) {
      cast.spawned = true;
      this.spawnPulseZone(profile, entity, {
        skillId: AS.basic3,
        mode: 'moving_box',
        reach: 380,
        depth: 112,
        totalPulses: 4,
        intervalTicks: 6,
        travelTicks: 40,
        boxHalfW: 82,
        startOffset: 56,
        perTargetIntervalTicks: 6,
      });
      this.pushFx(profile, {
        kind: 'antian_wheel',
        x: entity.pos.x,
        y: entity.pos.y,
        z: entity.pos.z,
        facing: entity.facing,
        reach: 380,
      });
      return;
    }
    if (!CUSTOM_ZONE_SKILLS.has(id)) return;
    cast.spawned = true;

    if (id === AS.dilie || id === AS.dilieEye) {
      const isEye = id === AS.dilieEye;
      if (isEye) {
        // 一觉「波动眼·光翼」：双光翼高速向前横扫（移动窗口与视觉同步）
        this.spawnPulseZone(profile, entity, {
          skillId: id,
          mode: 'moving_box',
          reach: 310,
          depth: 136,
          totalPulses: 3,
          intervalTicks: 4,
          travelTicks: 16,
          boxHalfW: 110,
          startOffset: 48,
          perTargetIntervalTicks: 4,
        });
      } else {
        // 常态地裂·波动剑：前方 2.5×1.5 身位 (155×95) 扇形波前推进，命中击倒或击退 1 个身位
        this.spawnPulseZone(profile, entity, {
          skillId: id,
          mode: 'wavefront',
          reach: ASURA_NUMBERS.dilie.reach,
          depth: ASURA_NUMBERS.dilie.depth,
          totalPulses: ASURA_NUMBERS.dilie.hits,
          intervalTicks: ASURA_NUMBERS.dilie.hitIntervalTicks,
          travelTicks: ASURA_NUMBERS.dilie.travelTicks,
          lingerTicks: ASURA_NUMBERS.dilie.lingerTicks,
          waveBand: ASURA_NUMBERS.dilie.reach,
          fanShape: true,
          perTargetIntervalTicks: ASURA_NUMBERS.dilie.hitIntervalTicks,
        });
      }
      return;
    }

    if (id === AS.bingren || id === AS.bingrenEye || id === AS.jibing) {
      const isBig = id === AS.jibing;
      const isEye = id === AS.bingrenEye;
      // 全部切换 wavefront 波前推进：特效冰柱/闪击光刃真正推到怪物坐标那一帧才触发伤害与冰冻！
      this.spawnPulseZone(profile, entity, {
        skillId: id,
        mode: 'wavefront',
        reach: id === AS.bingren ? ASURA_NUMBERS.ice.smallLength : ASURA_NUMBERS.ice.length,
        depth: isBig ? ASURA_NUMBERS.ice.bigDepth : isEye ? 156 : ASURA_NUMBERS.ice.smallDepth,
        totalPulses: isBig ? ASURA_NUMBERS.ice.bigHits : ASURA_NUMBERS.ice.smallHits,
        intervalTicks: isBig ? ASURA_NUMBERS.ice.bigPerTargetInterval : isEye ? 5 : ASURA_NUMBERS.ice.smallPerTargetInterval,
        travelTicks: isBig ? ASURA_NUMBERS.ice.bigTravelTicks : isEye ? 28 : ASURA_NUMBERS.ice.smallTravelTicks,
        lingerTicks: isBig ? ASURA_NUMBERS.ice.bigLingerTicks : isEye ? 24 : ASURA_NUMBERS.ice.smallLingerTicks,
        waveBand: isBig ? 320 : 240,
        perTargetIntervalTicks: isBig ? ASURA_NUMBERS.ice.bigPerTargetInterval : isEye ? 5 : ASURA_NUMBERS.ice.smallPerTargetInterval,
      });
      return;
    }

    if (id === AS.baoyan || id === AS.baoyanEye) {
      const isEye = id === AS.baoyanEye;
      if (isEye) {
        // 一觉「波动眼·刺枪」：5 根电光神兵长枪高速向前贯穿齐射（移动碰撞窗）
        this.spawnPulseZone(profile, entity, {
          skillId: id,
          mode: 'moving_box',
          reach: ASURA_NUMBERS.fire.length,
          depth: 148,
          totalPulses: ASURA_NUMBERS.fire.smallHits,
          intervalTicks: 5,
          travelTicks: 20,
          boxHalfW: 120,
          startOffset: 64,
          perTargetIntervalTicks: 5,
        });
      } else {
        // 小爆炎：600ms 波前推进（对标端游原版 GIF 速度，烈焰浪推到怪物脚下才灼伤爆燃！）
        this.spawnPulseZone(profile, entity, {
          skillId: id,
          mode: 'wavefront',
          reach: ASURA_NUMBERS.fire.length,
          depth: ASURA_NUMBERS.fire.smallDepth,
          totalPulses: ASURA_NUMBERS.fire.smallHits,
          intervalTicks: ASURA_NUMBERS.fire.smallPerTargetInterval,
          travelTicks: ASURA_NUMBERS.fire.smallTravelTicks,
          lingerTicks: ASURA_NUMBERS.fire.smallLingerTicks,
          waveBand: 220,
          perTargetIntervalTicks: ASURA_NUMBERS.fire.smallPerTargetInterval,
        });
      }
      return;
    }

    if (id === AS.jiyan) {
      // 极炎·裂波剑（大火）：三幕精准定时（挥斩 → 焦黑熔岩裂地 5 段灼烧 → 1467ms 通天火柱核爆！）
      this.spawnPulseZone(profile, entity, {
        skillId: id,
        mode: 'delayed',
        reach: ASURA_NUMBERS.fire.length,
        depth: ASURA_NUMBERS.fire.bigDepth,
        totalPulses: ASURA_NUMBERS.fire.bigScheduleTicks.length,
        intervalTicks: 12,
        scheduleTicks: ASURA_NUMBERS.fire.bigScheduleTicks,
      });
      return;
    }

    if (base === AS.xieguang) {
      // 取消蓄力直接满大小发射：移动实体碰撞窗严格跟随 1840ms 慢推金色新月！
      const full = true;
      const reach = ASURA_NUMBERS.xieguang.fullReach;
      const depth = ASURA_NUMBERS.xieguang.fullDepth;
      this.spawnPulseZone(profile, entity, {
        skillId: id,
        mode: 'moving_box',
        reach,
        depth,
        totalPulses: ASURA_NUMBERS.xieguang.fullHits,
        intervalTicks: ASURA_NUMBERS.xieguang.perTargetIntervalTicks,
        travelTicks: ASURA_NUMBERS.xieguang.fullTravelTicks,
        boxHalfW: ASURA_NUMBERS.xieguang.boxHalfW,
        startOffset: 56,
        perTargetIntervalTicks: ASURA_NUMBERS.xieguang.perTargetIntervalTicks,
        fullCharged: full,
      });
      this.pushFx(profile, {
        kind: 'xieguang_wave',
        x: entity.pos.x,
        y: entity.pos.y,
        z: entity.pos.z,
        facing: entity.facing,
        reach,
        depth,
        fullCharged: full,
      });
      return;
    }

    if (base === AS.guiyin) {
      const consumed = this.consumeAllMarks(entity, profile);
      const interval = profile.specialIds.has('guiyin_interval')
        ? ASURA_NUMBERS.guiyin.dadi3IntervalTicks
        : ASURA_NUMBERS.guiyin.stickIntervalTicks;
      profile.guiyinOrbs.push({
        id: this.seq++,
        ownerId: entity.id,
        facing: entity.facing,
        marks: Math.max(1, consumed),
        x: entity.pos.x + entity.facing * 48,
        y: entity.pos.y,
        z: entity.pos.z + 40,
        vx: entity.facing * ASURA_NUMBERS.guiyin.speed,
        phase: 'fly',
        remainingTicks: ASURA_NUMBERS.guiyin.lifetimeTicks,
        tickCounter: 0,
        tickInterval: interval,
        radius: ASURA_NUMBERS.guiyin.radius,
        hitCount: 0,
      });
      return;
    }

    if (base === AS.xieguangBodong) {
      const cx = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, entity.pos.x + entity.facing * ASURA_NUMBERS.zhare.offset));
      const boundTargetIds = new Set<number>();
      const rx = ASURA_NUMBERS.zhare.radius;
      const ry = rx * ASURA_NUMBERS.zhare.depthRatio;
      for (const target of this.entities) {
        if (target.team === entity.team || !isAlive(target) || target.invulnerableTicks > 0) continue;
        const dx = target.pos.x - cx;
        const dy = target.pos.y - entity.pos.y;
        if ((dx * dx) / ((rx + target.body.hw) ** 2) + (dy * dy) / ((ry + target.body.hd) ** 2) <= 1) {
          boundTargetIds.add(target.id);
        }
      }
      this.spawnPulseZone(profile, entity, {
        skillId: id,
        originX: cx,
        originY: entity.pos.y,
        reach: ASURA_NUMBERS.zhare.radius * 2,
        depth: Math.round(ASURA_NUMBERS.zhare.radius * 2 * ASURA_NUMBERS.zhare.depthRatio),
        radius: ASURA_NUMBERS.zhare.radius,
        depthRatio: ASURA_NUMBERS.zhare.depthRatio,
        totalPulses: ASURA_NUMBERS.zhare.hits,
        intervalTicks: ASURA_NUMBERS.zhare.hitInterval,
        centered: true,
        boundTargetIds,
      });
      return;
    }

    if (base === AS.budong) {
      this.startBudong(entity, profile);
      return;
    }

    if (base === AS.tianleiBodong) {
      const cx = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, entity.pos.x + entity.facing * ASURA_NUMBERS.tianlei.offset));
      this.spawnPulseZone(profile, entity, {
        skillId: id,
        mode: 'delayed',
        originX: cx,
        originY: entity.pos.y,
        reach: ASURA_NUMBERS.tianlei.reach,
        depth: ASURA_NUMBERS.tianlei.depth,
        totalPulses: ASURA_NUMBERS.tianlei.scheduleTicks.length,
        intervalTicks: ASURA_NUMBERS.tianlei.intervalTicks,
        scheduleTicks: ASURA_NUMBERS.tianlei.scheduleTicks,
        centered: true,
      });
      this.pushFx(profile, {
        kind: 'tianlei_nuke',
        x: cx,
        y: entity.pos.y,
        z: 0,
        facing: entity.facing,
        reach: ASURA_NUMBERS.tianlei.reach,
        depth: ASURA_NUMBERS.tianlei.depth,
      });
      return;
    }

    if (base === AS.tianleiJiangmo) {
      const cx = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, entity.pos.x + entity.facing * ASURA_NUMBERS.jiangmo.slamOffset));
      this.spawnPulseZone(profile, entity, {
        skillId: id,
        mode: 'delayed',
        originX: cx,
        originY: entity.pos.y,
        reach: ASURA_NUMBERS.jiangmo.slamRadius * 2,
        depth: Math.round(ASURA_NUMBERS.jiangmo.slamRadius * 2 * ASURA_NUMBERS.jiangmo.slamDepthRatio),
        radius: ASURA_NUMBERS.jiangmo.slamRadius,
        depthRatio: ASURA_NUMBERS.jiangmo.slamDepthRatio,
        totalPulses: ASURA_NUMBERS.jiangmo.slamScheduleTicks.length, // 233ms 巨剑砸击 + 317ms 剧烈爆炸
        intervalTicks: 10,
        scheduleTicks: ASURA_NUMBERS.jiangmo.slamScheduleTicks,
        centered: true,
      });
      this.pushFx(profile, {
        kind: 'jiangmo_slam',
        x: cx,
        y: entity.pos.y,
        z: 0,
        facing: entity.facing,
        radius: ASURA_NUMBERS.jiangmo.slamRadius,
      });
      return;
    }

    if (base === AS.leishenJiangshi) {
      const cx = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, entity.pos.x + entity.facing * ASURA_NUMBERS.leishenSkill.offset));
      this.spawnPulseZone(profile, entity, {
        skillId: id,
        mode: 'delayed',
        originX: cx,
        originY: entity.pos.y,
        reach: ASURA_NUMBERS.leishenSkill.radius * 2,
        depth: Math.round(ASURA_NUMBERS.leishenSkill.radius * 2 * ASURA_NUMBERS.leishenSkill.depthRatio),
        radius: ASURA_NUMBERS.leishenSkill.radius,
        depthRatio: ASURA_NUMBERS.leishenSkill.depthRatio,
        totalPulses: ASURA_NUMBERS.leishenSkill.scheduleTicks.length, // 4 段天雷 + 3533ms 抱拳重砸 + 3733ms 裁决终结
        intervalTicks: ASURA_NUMBERS.leishenSkill.intervalTicks,
        scheduleTicks: ASURA_NUMBERS.leishenSkill.scheduleTicks,
        centered: true,
      });
      this.pushFx(profile, {
        kind: 'leishen_verdict',
        x: cx,
        y: entity.pos.y,
        z: 0,
        facing: entity.facing,
        radius: ASURA_NUMBERS.leishenSkill.radius,
      });
    }
  }

  // ---------- 旧版不动明王阵（0.5s 推掌强控浮空 → 2s 加速 50% 旋转 → 握拳原地直接爆炸） ----------

  private startBudong(entity: CombatEntity, profile: AsuraProfile): void {
    const consumed = this.consumeAllMarks(entity, profile);
    const effectiveMarks = consumed > 0 ? consumed : (this.persistentBuffsEnabled ? 0 : 5);
    const hasDadi9 = profile.specialIds.has('keyin_9');
    // 默认 5 颗球；穿大地 9 且达到 6/7 印时提升至 6/7 颗球！
    const orbCount = hasDadi9 ? Math.max(5, Math.min(7, consumed || 5)) : 5;
    const hasXukong9 = profile.specialIds.has('budong_cast');
    const spinTicks = hasXukong9 ? ASURA_NUMBERS.budong.xukong9SpinTicks : ASURA_NUMBERS.budong.spinTicks;
    const spinInterval = hasXukong9 ? ASURA_NUMBERS.budong.xukong9SpinIntervalTicks : ASURA_NUMBERS.budong.spinIntervalTicks;
    const spinSpeed = ASURA_NUMBERS.budong.spinSpeedRadPerSec * (hasXukong9 ? 2 : 1);
    const cx = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, entity.pos.x + entity.facing * ASURA_NUMBERS.budong.offset));
    const cy = entity.pos.y;
    const orbitR = ASURA_NUMBERS.budong.radius * 0.64;
    const orbitDepth = ASURA_NUMBERS.budong.orbitDepthRatio;
    const orbs: AsuraBudongOrb[] = Array.from({ length: orbCount }, (_, index) => {
      const angle = (Math.PI * 2 * index) / orbCount;
      return {
        index,
        angle,
        x: cx + Math.cos(angle) * orbitR,
        y: cy + Math.sin(angle) * orbitR * orbitDepth,
        z: 54,
      };
    });
    profile.activeBudong = {
      id: this.seq++,
      ownerId: entity.id,
      cx,
      cy,
      radius: ASURA_NUMBERS.budong.radius,
      depthRatio: ASURA_NUMBERS.budong.depthRatio,
      marks: effectiveMarks,
      orbCount,
      holdTicks: ASURA_NUMBERS.budong.holdTicks,
      spinTicks,
      spinInterval,
      spinSpeedRadPerSec: spinSpeed,
      elapsedTicks: 0,
      spinHitCounter: 0,
      spinHitsDone: 0,
      phase: 'hold',
      orbs,
      capturedIds: new Set(),
      capturedAngles: new Map(),
    };
  }

  private tickBudong(entity: CombatEntity, profile: AsuraProfile, dt: number): void {
    const bd = profile.activeBudong;
    if (!bd) return;
    bd.elapsedTicks++;
    const def = this.skills.get(AS.budong);
    if (!def) {
      profile.activeBudong = null;
      return;
    }

    // 捕获阵内敌人：绝不往阵心集中，只将怪物温和浮空并吸附到明王珠的 2.5D 旋转椭圆弹道上！
    const rx = bd.radius;
    const ry = bd.radius * bd.depthRatio;
    const orbitR = bd.radius * 0.64;
    const orbitDepth = ASURA_NUMBERS.budong.orbitDepthRatio;
    for (const target of this.entities) {
      if (target.team === entity.team || !isAlive(target) || target.invulnerableTicks > 0) continue;
      const dx = target.pos.x - bd.cx;
      const dy = target.pos.y - bd.cy;
      const inside = (dx * dx) / ((rx + target.body.hw) ** 2) + (dy * dy) / ((ry + target.body.hd) ** 2) <= 1;
      if (inside && !bd.capturedIds.has(target.id)) {
        bd.capturedIds.add(target.id);
        const rawDist = Math.hypot(dx, dy / orbitDepth);
        const initAngle =
          rawDist > 12 ? Math.atan2(dy / orbitDepth, dx) : ((bd.capturedAngles.size * 2.39996) % (Math.PI * 2));
        bd.capturedAngles.set(target.id, initAngle);
      }
      if (bd.capturedIds.has(target.id)) {
        // 怪物浮空到明王珠旋转弹道后保持静止不动（不聚向中心、也不绕轨道公转），仅由明王珠高速旋转碾压！
        const ang = bd.capturedAngles.get(target.id) ?? 0;
        const tx = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, bd.cx + Math.cos(ang) * orbitR));
        const ty = Math.max(DEFAULT_BOUNDS.minY, Math.min(DEFAULT_BOUNDS.maxY, bd.cy + Math.sin(ang) * orbitR * orbitDepth));
        target.pos.x += (tx - target.pos.x) * 0.25;
        target.pos.y += (ty - target.pos.y) * 0.25;
        const targetZ = Math.min(ASURA_NUMBERS.budong.maxFloatZ, 56);
        target.pos.z += (targetZ - target.pos.z) * 0.22;
        target.onGround = false;
        target.vel.x = 0;
        target.vel.y = 0;
        target.vel.z = 0;
        if (!target.superArmor) {
          target.hitstunTicks = Math.max(target.hitstunTicks, 12);
          setState(target, 'airborne');
        }
      }
    }

    if (bd.elapsedTicks <= bd.holdTicks) {
      bd.phase = 'hold';
      // 起手阶段焰珠在轨道上缓慢蓄势旋转
      for (const orb of bd.orbs) {
        orb.angle += Math.PI * 0.9 * dt;
        orb.x = bd.cx + Math.cos(orb.angle) * orbitR;
        orb.y = bd.cy + Math.sin(orb.angle) * orbitR * orbitDepth;
      }
      return;
    }

    // 阶段 2（0.5s ~ 2.5s）：5/7 颗明王珠高速旋转（转速加快 50%），高频多段碾压
    bd.phase = 'spin';
    for (const orb of bd.orbs) {
      orb.angle += bd.spinSpeedRadPerSec * dt;
      orb.x = bd.cx + Math.cos(orb.angle) * orbitR;
      orb.y = bd.cy + Math.sin(orb.angle) * orbitR * orbitDepth;
      orb.z = 56 + Math.sin(orb.angle * 2) * 8;
    }

    bd.spinHitCounter++;
    if (bd.spinHitCounter >= bd.spinInterval && bd.spinHitsDone < ASURA_NUMBERS.budong.spinHits) {
      bd.spinHitCounter = 0;
      const hitIdx = bd.spinHitsDone++;
      const scale = markDamageScaleOf(bd.marks) * (bd.orbCount / 5);
      const spinSpec: HitSpec = {
        damageFlat: ASURA_NUMBERS.budong.spinHitFlat,
        damageType: 'fixed',
        fixedScale: 'int',
        element: 'light',
        hitstopTicks: 0,
        hitstunTicks: 18,
        knockbackDistance: 0,
        launchHeight: 0,
        debuffId: AS_BUFF.shock,
      };
      this.applyAreaDamage(entity, profile, def, bd.cx, bd.cy, bd.radius, bd.depthRatio, spinSpec, hitIdx, scale);
    }

    // 阶段 3（2 秒旋转结束）：人物由推掌变握拳，明王珠不用合拢，直接在各自当前位置原地同步爆炸！
    if (bd.elapsedTicks >= bd.holdTicks + bd.spinTicks) {
      const orbPoints = bd.orbs.map((o) => ({ x: o.x, y: o.y, z: o.z }));
      const scale = markDamageScaleOf(bd.marks) * (bd.orbCount / 5);
      const explodeSpec: HitSpec = {
        damageFlat: ASURA_NUMBERS.budong.explodeFlat,
        damageType: 'fixed',
        fixedScale: 'int',
        element: 'light',
        hitstopTicks: 5,
        hitstunTicks: 26,
        knockbackDistance: 28,
        launchHeight: 46,
        superArmorBreak: 140,
        debuffId: AS_BUFF.shock,
      };
      this.applyAreaDamage(
        entity,
        profile,
        def,
        bd.cx,
        bd.cy,
        bd.radius + ASURA_NUMBERS.budong.orbExplodeRadius * 0.35,
        bd.depthRatio,
        explodeSpec,
        ASURA_NUMBERS.budong.spinHits,
        scale,
      );
      this.pushFx(profile, {
        kind: 'budong_explode',
        x: bd.cx,
        y: bd.cy,
        z: 48,
        facing: entity.facing,
        radius: bd.radius,
        orbPoints,
      });
      profile.activeBudong = null;
      const curCast = this.casts.get(entity.id);
      if (curCast && asuraBaseSkillId(curCast.skillId) === AS.budong) {
        const endActive = curCast.def.frame.startup + curCast.def.frame.active;
        if (curCast.frame < endActive) curCast.frame = endActive;
      }
    }
  }

  // ---------- 鬼印珠（棉花糖白色圆球，空飞 1 屏 = 960px，命中粘怪高速连击 + 爆炸） ----------

  private tickGuiyinOrbs(entity: CombatEntity, profile: AsuraProfile, dt: number): void {
    const def = this.skills.get(AS.guiyin);
    if (!def || profile.guiyinOrbs.length === 0) return;

    for (let i = profile.guiyinOrbs.length - 1; i >= 0; i--) {
      const orb = profile.guiyinOrbs[i]!;
      orb.remainingTicks--;
      orb.x += orb.vx * dt;

      if (orb.phase === 'fly') {
        // 检测是否接触到任意活着敌人：一旦命中立即减速进入粘怪连击期！
        const hitTarget = this.entities.find(
          (t) =>
            t.team !== entity.team &&
            isAlive(t) &&
            Math.abs(t.pos.x - orb.x) <= orb.radius + t.body.hw &&
            Math.abs(t.pos.y - orb.y) <= orb.radius * 0.85 + t.body.hd,
        );
        if (hitTarget) {
          orb.phase = 'stick';
          orb.vx = orb.facing * ASURA_NUMBERS.guiyin.stickSpeed;
          orb.remainingTicks = ASURA_NUMBERS.guiyin.stickTicks;
          orb.tickCounter = orb.tickInterval; // 接触首帧立即出第一段伤害
        } else if (orb.remainingTicks <= 0 || orb.x < DEFAULT_BOUNDS.minX - 60 || orb.x > DEFAULT_BOUNDS.maxX + 60) {
          profile.guiyinOrbs.splice(i, 1);
          continue;
        }
      }

      if (orb.phase === 'stick') {
        orb.tickCounter++;
        const maxHits = ASURA_NUMBERS.guiyin.stickHits + (profile.specialIds.has('guiyin_6') ? 6 : 0);
        if (orb.tickCounter >= orb.tickInterval && orb.hitCount < maxHits) {
          orb.tickCounter = 0;
          const idx = orb.hitCount++;
          const scale = guiyinMarkScaleOf(orb.marks);
          const tickSpec: HitSpec = {
            damageFlat: ASURA_NUMBERS.guiyin.tickFlat,
            damageType: 'fixed',
            fixedScale: 'int',
            element: 'light',
            hitstopTicks: 0,
            hitstunTicks: 14,
            knockbackDistance: 1,
            launchHeight: 0,
            debuffId: AS_BUFF.shock,
          };
          this.applyAreaDamage(entity, profile, def, orb.x, orb.y, orb.radius + 24, 0.85, tickSpec, idx, scale);
        }
        if (orb.remainingTicks <= 0) {
          const scale = guiyinMarkScaleOf(orb.marks);
          const explodeSpec: HitSpec = {
            damageFlat: ASURA_NUMBERS.guiyin.explodeFlat,
            damageType: 'fixed',
            fixedScale: 'int',
            element: 'light',
            hitstopTicks: 3,
            hitstunTicks: 22,
            knockbackDistance: 26,
            launchHeight: 36,
            debuffId: AS_BUFF.shock,
          };
          this.applyAreaDamage(entity, profile, def, orb.x, orb.y, ASURA_NUMBERS.guiyin.explodeRadius, 0.85, explodeSpec, orb.hitCount, scale);
          this.pushFx(profile, {
            kind: 'guiyin_explode',
            x: orb.x,
            y: orb.y,
            z: orb.z,
            facing: orb.facing,
            radius: ASURA_NUMBERS.guiyin.explodeRadius,
          });
          profile.guiyinOrbs.splice(i, 1);
        }
      }
    }
  }

  // ---------- 通用脱手波浪 / 区域脉冲（地裂 / 大小冰 / 大小火 / 修罗邪光 / 扎热 / 瞬爆天雷 / 降魔巨剑 / 一觉开眼 / 二觉） ----------

  private spawnPulseZone(
    profile: AsuraProfile,
    entity: CombatEntity,
    cfg: {
      skillId: string;
      mode?: AsuraZoneMode;
      originX?: number;
      originY?: number;
      reach: number;
      depth: number;
      totalPulses: number;
      intervalTicks: number;
      radius?: number;
      depthRatio?: number;
      fullCharged?: boolean;
      travelTicks?: number;
      lingerTicks?: number;
      waveBand?: number;
      boxHalfW?: number;
      startOffset?: number;
      fanShape?: boolean;
      perTargetIntervalTicks?: number;
      scheduleTicks?: readonly number[];
      centered?: boolean;
      boundTargetIds?: Set<number>;
    },
  ): void {
    const mode: AsuraZoneMode = cfg.mode ?? 'instant';
    profile.pulseZones.push({
      id: this.seq++,
      ownerId: entity.id,
      skillId: cfg.skillId,
      facing: entity.facing,
      originX: cfg.originX ?? entity.pos.x,
      originY: cfg.originY ?? entity.pos.y,
      reach: cfg.reach,
      depth: cfg.depth,
      totalPulses: cfg.totalPulses,
      intervalTicks: cfg.intervalTicks,
      radius: cfg.radius,
      depthRatio: cfg.depthRatio,
      fullCharged: cfg.fullCharged,
      mode,
      travelTicks: cfg.travelTicks,
      lingerTicks: cfg.lingerTicks,
      waveBand: cfg.waveBand,
      boxHalfW: cfg.boxHalfW,
      startOffset: cfg.startOffset,
      fanShape: cfg.fanShape,
      perTargetIntervalTicks: cfg.perTargetIntervalTicks,
      scheduleTicks: cfg.scheduleTicks,
      targetHits: new Map(),
      elapsedTicks: 0,
      pulsesDone: 0,
      counter: mode === 'instant' ? cfg.intervalTicks : 0,
      centered: cfg.centered,
      boundTargetIds: cfg.boundTargetIds,
    });
  }

  private tickPulseZones(entity: CombatEntity, profile: AsuraProfile): void {
    for (let i = profile.pulseZones.length - 1; i >= 0; i--) {
      const zone = profile.pulseZones[i]!;
      zone.elapsedTicks++;

      // 二觉雷神降世·裁决：前 2.1s（126 tick）水墨巨人张开双臂，将大阵内怪物持续聚拢至正中心，随后高举抱拳猛砸中心引爆！
      if (asuraBaseSkillId(zone.skillId) === AS.leishenJiangshi && zone.elapsedTicks <= 126) {
        const rx = zone.radius ?? ASURA_NUMBERS.leishenSkill.radius;
        const ry = rx * (zone.depthRatio ?? ASURA_NUMBERS.leishenSkill.depthRatio);
        for (const target of this.entities) {
          if (target.team === entity.team || !isAlive(target) || target.invulnerableTicks > 0) continue;
          const dx = target.pos.x - zone.originX;
          const dy = target.pos.y - zone.originY;
          if ((dx * dx) / ((rx + target.body.hw) ** 2) + (dy * dy) / ((ry + target.body.hd) ** 2) <= 1) {
            target.pos.x += (zone.originX - target.pos.x) * 0.072;
            target.pos.y += (zone.originY - target.pos.y) * 0.072;
          }
        }
      }

      // 邪光波动阵（扎热）：每帧牢牢固定范围内所有怪物（原地定身不位移，每 0.5s 受一次伤害）
      if (asuraBaseSkillId(zone.skillId) === AS.xieguangBodong && zone.boundTargetIds) {
        const rx = zone.radius ?? ASURA_NUMBERS.zhare.radius;
        const ry = rx * (zone.depthRatio ?? ASURA_NUMBERS.zhare.depthRatio);
        for (const target of this.entities) {
          if (target.team === entity.team || !isAlive(target) || target.invulnerableTicks > 0) {
            zone.boundTargetIds.delete(target.id);
            continue;
          }
          const dx = target.pos.x - zone.originX;
          const dy = target.pos.y - zone.originY;
          if ((dx * dx) / ((rx + target.body.hw) ** 2) + (dy * dy) / ((ry + target.body.hd) ** 2) <= 1) {
            zone.boundTargetIds.add(target.id);
          }
          if (zone.boundTargetIds.has(target.id)) {
            target.vel.x = 0;
            target.vel.y = 0;
            target.vel.z = 0;
            if (!target.superArmor) {
              target.hitstunTicks = Math.max(target.hitstunTicks, 20);
              if (target.state !== 'hit' && target.state !== 'airborne') {
                setState(target, 'hit');
              }
            }
          }
        }
      }

      // 模式 1：推进波前（小冰刃/大冰刃/小爆炎/地裂/一觉闪击）—— 特效波前推进碰到怪物那一帧才触发伤害与冰冻/灼伤/击倒！
      if (zone.mode === 'wavefront') {
        const travel = Math.max(1, zone.travelTicks ?? 24);
        const linger = Math.max(0, zone.lingerTicks ?? 18);
        this.resolveWavefrontTick(entity, profile, zone, travel);
        if (zone.elapsedTicks >= travel + linger) {
          profile.pulseZones.splice(i, 1);
        }
        continue;
      }

      // 模式 2：移动实体窗口（修罗邪光斩/一觉滚轮/一觉光翼/一觉刺枪）—— 碰撞框随视觉实体同步移动！
      if (zone.mode === 'moving_box') {
        const travel = Math.max(1, zone.travelTicks ?? 30);
        this.resolveMovingBoxTick(entity, profile, zone, travel);
        if (zone.elapsedTicks >= travel + 6) {
          profile.pulseZones.splice(i, 1);
        }
        continue;
      }

      // 模式 3：精准时刻表爆破（大火/天雷4球齐爆/降魔杵砸地/一觉碎屏终爆/二觉抱拳砸地）
      if (zone.mode === 'delayed' && zone.scheduleTicks && zone.scheduleTicks.length > 0) {
        while (zone.pulsesDone < zone.scheduleTicks.length && zone.elapsedTicks >= zone.scheduleTicks[zone.pulsesDone]!) {
          const pulseIdx = zone.pulsesDone++;
          this.resolvePulseZoneHit(entity, profile, zone, pulseIdx);
        }
        if (zone.pulsesDone >= zone.scheduleTicks.length) {
          profile.pulseZones.splice(i, 1);
        }
        continue;
      }

      // 模式 4：常规周期领域（扎热等即时展开领域）
      zone.counter++;
      if (zone.counter >= zone.intervalTicks) {
        zone.counter = 0;
        const pulseIdx = zone.pulsesDone++;
        this.resolvePulseZoneHit(entity, profile, zone, pulseIdx);
        if (zone.pulsesDone >= zone.totalPulses) {
          profile.pulseZones.splice(i, 1);
        }
      }
    }
  }

  private buildPulseHitSpec(def: SkillDef, zone: AsuraPulseZone, pulseIdx: number): HitSpec {
    const base = asuraBaseSkillId(zone.skillId);
    let spec: HitSpec = def.hit ?? { damageFlat: 5, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstunTicks: 18 };
    if (base === AS.dilie && !zone.skillId.endsWith('_eye')) {
      return {
        ...spec,
        damageFlat: ASURA_NUMBERS.dilie.hitFlat,
        hitstopTicks: pulseIdx === 0 ? 3 : 0,
        hitstunTicks: 20,
        // 第 1 段小幅挑起退半身位，第 2 段推足完整 1 个身位 (~60px) 并落地直接倒地，避免第 2 段把 vel.x 清零截停
        knockbackDistance: pulseIdx === 0 ? 44 : 52,
        launchHeight: pulseIdx === 0 ? 32 : 18,
        knockdownTicks: ASURA_NUMBERS.dilie.knockdownTicks,
      };
    }
    if (base === AS.xieguang) {
      return {
        ...spec,
        damageFlat: zone.fullCharged ? ASURA_NUMBERS.xieguang.fullHitFlat : ASURA_NUMBERS.xieguang.unChargedHitFlat,
        hitstopTicks: pulseIdx === 0 ? 3 : 0,
        knockbackDistance: 24,
      };
    }
    if (base === AS.jiyan) {
      const isImpact = pulseIdx === 0;
      const isEnd = pulseIdx === zone.totalPulses - 1;
      return {
        ...spec,
        damageFlat: isImpact
          ? ASURA_NUMBERS.fire.bigImpactFlat
          : isEnd
            ? ASURA_NUMBERS.fire.bigExplodeFlat
            : ASURA_NUMBERS.fire.bigFieldFlat,
        hitstopTicks: isEnd ? 5 : isImpact ? 2 : 0,
        launchHeight: isEnd ? 56 : 0,
        knockbackDistance: isEnd ? 34 : 4,
      };
    }
    if (base === AS.tianleiBodong) {
      const isNuke = pulseIdx === zone.totalPulses - 1;
      return {
        ...spec,
        damageFlat: isNuke ? ASURA_NUMBERS.tianlei.nukeFlat : ASURA_NUMBERS.tianlei.chainFlat,
        hitstopTicks: isNuke ? 5 : 0,
        launchHeight: isNuke ? 64 : 0,
        knockbackDistance: isNuke ? 38 : 4,
      };
    }
    if (base === AS.tianleiJiangmo) {
      const isExplode = pulseIdx === zone.totalPulses - 1;
      return {
        ...spec,
        damageFlat: isExplode ? ASURA_NUMBERS.jiangmo.slamExplodeFlat : ASURA_NUMBERS.jiangmo.slamImpactFlat,
        hitstopTicks: isExplode ? 5 : 3,
        launchHeight: isExplode ? 58 : 16,
        knockbackDistance: isExplode ? 28 : 4,
      };
    }
    if (base === AS.antian) {
      const isBurst = pulseIdx === zone.totalPulses - 1;
      return {
        ...spec,
        damageFlat: isBurst ? ASURA_NUMBERS.antian.finisherBurstFlat : ASURA_NUMBERS.antian.finisherBeamFlat,
        hitstopTicks: isBurst ? 6 : 0,
        launchHeight: isBurst ? 56 : 0,
        knockbackDistance: isBurst ? 24 : 0,
        debuffId: AS_BUFF.blind,
      };
    }
    if (base === AS.leishenJiangshi) {
      const isVerdict = pulseIdx === zone.totalPulses - 1;
      const isSlam = pulseIdx === zone.totalPulses - 2;
      return {
        ...spec,
        damageFlat: isVerdict
          ? ASURA_NUMBERS.leishenSkill.verdictFlat
          : isSlam
            ? ASURA_NUMBERS.leishenSkill.slamFlat
            : ASURA_NUMBERS.leishenSkill.boltFlat,
        hitstopTicks: isVerdict ? 6 : isSlam ? 3 : 0,
        launchHeight: isVerdict ? 68 : 0,
        knockbackDistance: isVerdict ? 30 : 4,
      };
    }
    if (base === AS.xieguangBodong) {
      return {
        ...spec,
        damageFlat: ASURA_NUMBERS.zhare.hitFlat,
        hitstopTicks: 0,
        hitstunTicks: 32,
        knockbackDistance: 0,
        launchHeight: 0,
      };
    }
    return spec;
  }

  /** 推进波前判定：只有当波前推进真正接触到怪物所在 X 区间时，才开始出伤与冰冻/灼伤/击倒 */
  private resolveWavefrontTick(entity: CombatEntity, profile: AsuraProfile, zone: AsuraPulseZone, travelTicks: number): void {
    const def = this.skills.get(zone.skillId);
    if (!def) return;
    const mods = this.modsOf(def.id);
    const rangeMul = 1 + mods.rangePct / 100;
    const effReach = zone.reach * rangeMul;
    const progress = Math.min(1, zone.elapsedTicks / travelTicks);
    const frontDist = effReach * progress;
    const band = (zone.waveBand ?? effReach) * rangeMul;
    const tailDist = zone.elapsedTicks <= travelTicks ? Math.max(0, frontDist - band) : Math.max(0, effReach - band * 1.35);
    const minInterval = Math.max(1, zone.perTargetIntervalTicks ?? zone.intervalTicks);
    const isNormalDilie = zone.skillId === AS.dilie;

    const prevScale = profile.activeMarkScale;
    profile.activeMarkScale = 1;
    try {
      for (const target of this.entities) {
        if (target.team === entity.team || !isAlive(target)) continue;
        const rec = zone.targetHits.get(target.id);
        if (rec && (rec.count >= zone.totalPulses || zone.elapsedTicks - rec.lastTick < minInterval)) continue;

        const relX = (target.pos.x - zone.originX) * zone.facing;
        const enemyNear = relX - target.body.hw;
        const enemyFar = relX + target.body.hw;
        // 波前尚未推到怪物身前，或者波尾已经完全走过怪物身后，绝不命中！
        if (enemyNear > frontDist || enemyFar < tailDist || enemyFar < 0 || enemyNear > effReach) continue;

        // 扇形宽度（地裂·波动剑近端略窄、远端展开至 1.5 身位）或常规矩形纵深
        const frac = Math.min(1, Math.max(0, relX / Math.max(1, effReach)));
        const effHalfDepth = (zone.fanShape ? zone.depth * (0.48 + 0.52 * frac) : zone.depth) * 0.5 * rangeMul;
        if (Math.abs(target.pos.y - zone.originY) > effHalfDepth + target.body.hd) continue;

        const hitIdx = rec ? rec.count : 0;
        const spec = this.buildPulseHitSpec(def, zone, hitIdx);
        const wasSuperArmor = target.superArmor;
        const outcome = this.applyHit(entity, target, spec, def, mods, 0, hitIdx, zone.facing);
        if (outcome.missed || outcome.skipped) continue;
        // 地裂·波动剑专属：不可倒地的霸体怪/领主（非无敌）首段仍被稳定击退 1 个身位（60px），但不强制倒地
        if (isNormalDilie && hitIdx === 0 && wasSuperArmor && !outcome.armorBroken) {
          target.vel.x = knockbackVelocityFor(ASURA_NUMBERS.dilie.knockback, this.stepMs / 1000) * zone.facing;
        }
        zone.targetHits.set(target.id, { count: hitIdx + 1, lastTick: zone.elapsedTicks });
      }
    } finally {
      profile.activeMarkScale = prevScale;
    }
  }

  /** 移动实体碰撞窗判定（修罗邪光斩 / 一觉滚轮 / 一觉光翼 / 一觉刺枪）：碰撞盒随视觉实体同步移动 */
  private resolveMovingBoxTick(entity: CombatEntity, profile: AsuraProfile, zone: AsuraPulseZone, travelTicks: number): void {
    const def = this.skills.get(zone.skillId);
    if (!def) return;
    const mods = this.modsOf(def.id);
    const rangeMul = 1 + mods.rangePct / 100;
    const effReach = zone.reach * rangeMul;
    const progress = Math.min(1, zone.elapsedTicks / travelTicks);
    const curDist = (zone.startOffset ?? 48) + effReach * progress;
    const halfW = (zone.boxHalfW ?? 96) * rangeMul;
    const effHalfDepth = zone.depth * 0.5 * rangeMul;
    const minInterval = Math.max(1, zone.perTargetIntervalTicks ?? zone.intervalTicks);

    const prevScale = profile.activeMarkScale;
    profile.activeMarkScale = 1;
    try {
      for (const target of this.entities) {
        if (target.team === entity.team || !isAlive(target)) continue;
        const rec = zone.targetHits.get(target.id);
        if (rec && (rec.count >= zone.totalPulses || zone.elapsedTicks - rec.lastTick < minInterval)) continue;

        const relX = (target.pos.x - zone.originX) * zone.facing;
        if (Math.abs(relX - curDist) > halfW + target.body.hw) continue;
        if (Math.abs(target.pos.y - zone.originY) > effHalfDepth + target.body.hd) continue;

        const hitIdx = rec ? rec.count : 0;
        const spec = this.buildPulseHitSpec(def, zone, hitIdx);
        const outcome = this.applyHit(entity, target, spec, def, mods, 0, hitIdx, zone.facing);
        if (outcome.missed || outcome.skipped) continue;
        zone.targetHits.set(target.id, { count: hitIdx + 1, lastTick: zone.elapsedTicks });
      }
    } finally {
      profile.activeMarkScale = prevScale;
    }
  }

  private resolvePulseZoneHit(entity: CombatEntity, profile: AsuraProfile, zone: AsuraPulseZone, pulseIdx: number): void {
    const def = this.skills.get(zone.skillId);
    if (!def) return;
    const base = asuraBaseSkillId(zone.skillId);
    const spec = this.buildPulseHitSpec(def, zone, pulseIdx);

    if (base === AS.xieguangBodong) {
      this.pushFx(profile, {
        kind: 'zhare_pulse',
        x: zone.originX,
        y: zone.originY,
        z: 0,
        facing: zone.facing,
        radius: zone.radius,
      });
    }

    if (zone.centered && zone.radius !== undefined) {
      this.applyAreaDamage(entity, profile, def, zone.originX, zone.originY, zone.radius, zone.depthRatio ?? 1, spec, pulseIdx, 1);
    } else if (zone.centered) {
      this.applyRectDamage(entity, profile, def, zone.originX - zone.reach / 2, zone.originX + zone.reach / 2, zone.originY, zone.depth / 2, spec, pulseIdx);
    } else {
      const startX = zone.originX;
      const endX = zone.originX + zone.facing * zone.reach;
      const minX = Math.min(startX, endX);
      const maxX = Math.max(startX, endX);
      this.applyRectDamage(entity, profile, def, minX, maxX, zone.originY, zone.depth / 2, spec, pulseIdx);
    }
  }

  // ---------- 一觉暗天波动眼（开域 + 30s 领域维护 + 二次按键全屏蓝瞳开眼爆炸） ----------

  private executeAntianOpenShock(entity: CombatEntity, profile: AsuraProfile): void {
    const def = this.skills.get(AS.antian);
    if (!def) return;
    const spec: HitSpec = {
      damageFlat: ASURA_NUMBERS.antian.openFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'light',
      hitstopTicks: 4,
      hitstunTicks: 22,
      launchHeight: 42,
      knockbackDistance: 18,
      debuffId: AS_BUFF.blind,
    };
    this.applyAreaDamage(entity, profile, def, entity.pos.x, entity.pos.y, ASURA_NUMBERS.antian.openRadius, 0.85, spec, 0, 1);
    this.pushFx(profile, {
      kind: 'antian_open',
      x: entity.pos.x,
      y: entity.pos.y,
      z: entity.pos.z,
      facing: entity.facing,
      radius: ASURA_NUMBERS.antian.openRadius,
    });
  }

  triggerAntianFinisher(entity: CombatEntity, profile: AsuraProfile): boolean {
    const def = this.skills.get(AS.antian);
    if (!def || !profile.antianFinisherReady) return false;
    profile.antianFinisherReady = false;
    entity.buffs.remove(AS_BUFF.antian);
    this.syncEyeStanceSlots(entity);
    entity.skills?.startCooldown(AS.antian, def.cooldownTicks);
    this.spawnPulseZone(profile, entity, {
      skillId: AS.antian,
      mode: 'delayed',
      originX: entity.pos.x,
      originY: entity.pos.y,
      reach: ASURA_NUMBERS.antian.finisherRadius * 2,
      depth: 520,
      radius: ASURA_NUMBERS.antian.finisherRadius,
      depthRatio: 1,
      totalPulses: ASURA_NUMBERS.antian.finisherScheduleTicks.length, // 4 段满屏魔眼压制/碎屏 + 第 80 tick (1333ms) 崩爆终结
      intervalTicks: ASURA_NUMBERS.antian.finisherIntervalTicks,
      scheduleTicks: ASURA_NUMBERS.antian.finisherScheduleTicks,
      centered: true,
    });
    this.pushFx(profile, {
      kind: 'antian_finisher',
      x: entity.pos.x,
      y: entity.pos.y,
      z: entity.pos.z,
      facing: entity.facing,
      radius: ASURA_NUMBERS.antian.finisherRadius,
    });
    return true;
  }

  private tickAntianDomain(entity: CombatEntity, profile: AsuraProfile): void {
    const hasBuff = entity.buffs.has(AS_BUFF.antian);
    if (!hasBuff && profile.antianFinisherReady) {
      // 30 秒自然到期时自动释放开眼终结！
      this.triggerAntianFinisher(entity, profile);
      return;
    }
    this.syncEyeStanceSlots(entity);
    if (hasBuff && this.tick % 60 === 0) {
      for (const t of this.entities) {
        if (t.team === entity.team || !isAlive(t)) continue;
        if (Math.hypot(t.pos.x - entity.pos.x, t.pos.y - entity.pos.y) <= 380) {
          this.applyBuff(t, entity, AS_BUFF.blind);
        }
      }
    }
  }

  // ---------- 常驻光环与自动机制：刻印自动生成 / 红阵 / 杀意灼感 / 降魔雷云自动劈雷 / 雷神之息落雷 ----------

  private tickMarksAuto(entity: CombatEntity, profile: AsuraProfile): void {
    if (!this.persistentBuffsEnabled) return;
    const max = maxMarksOf(profile);
    if (currentMarksOf(entity) >= max) {
      profile.markAutoTimer = 0;
      return;
    }
    const interval = Math.round(
      ASURA_NUMBERS.marks.autoIntervalTicks * (profile.specialIds.has('keyin_9') ? ASURA_NUMBERS.marks.dadi9IntervalScale : 1),
    );
    profile.markAutoTimer++;
    if (profile.markAutoTimer >= interval) {
      profile.markAutoTimer = 0;
      this.addMarks(entity, profile, 1);
    }
  }

  private tickKazanZone(profile: AsuraProfile): void {
    if (!profile.kazanZone) return;
    profile.kazanZone.remainingTicks--;
    if (profile.kazanZone.remainingTicks <= 0) {
      profile.kazanZone = null;
    }
  }

  private tickShayiAura(entity: CombatEntity, profile: AsuraProfile): void {
    if (!entity.buffs.has(AS_BUFF.shayi)) return;
    profile.shayiPulseTimer++;
    if (profile.shayiPulseTimer < ASURA_NUMBERS.shayi.pulseIntervalTicks) return;
    profile.shayiPulseTimer = 0;
    const def = this.skills.get(AS.dilie);
    if (!def) return;
    const spec: HitSpec = {
      damageFlat: ASURA_NUMBERS.shayi.pulseFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'light',
      hitstopTicks: 0,
      hitstunTicks: 0,
      knockbackDistance: 0,
      debuffId: AS_BUFF.shock,
    };
    this.applyAreaDamage(entity, profile, def, entity.pos.x, entity.pos.y, ASURA_NUMBERS.shayi.auraRadius, 0.72, spec, 0, 1);
  }

  /** 天雷·降魔杵：进图默认开启的暗蓝雷云全程自动攻击（独立计时，不受 ↓+Space 主动巨剑影响） */
  private tickJiangmoCloud(entity: CombatEntity, profile: AsuraProfile): void {
    if (!entity.buffs.has(AS_BUFF.jiangmoCloud)) return;
    profile.jiangmoAutoTimer++;
    if (profile.jiangmoAutoTimer < ASURA_NUMBERS.jiangmo.autoIntervalTicks) return;
    const target = this.findNearestEnemy(entity, ASURA_NUMBERS.jiangmo.autoSearchRadius);
    if (!target) return;
    profile.jiangmoAutoTimer = 0;
    const def = this.skills.get(AS.tianleiJiangmo);
    if (!def) return;
    const spec: HitSpec = {
      damageFlat: ASURA_NUMBERS.jiangmo.autoFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'light',
      hitstopTicks: 0,
      hitstunTicks: 10,
      knockbackDistance: 0,
      debuffId: AS_BUFF.shock,
    };
    this.applyAreaDamage(entity, profile, def, target.pos.x, target.pos.y, ASURA_NUMBERS.jiangmo.autoRadius, 0.85, spec, 0, 1);
    this.pushFx(profile, {
      kind: 'jiangmo_auto_bolt',
      x: target.pos.x,
      y: target.pos.y,
      z: target.pos.z,
      facing: entity.facing,
      radius: ASURA_NUMBERS.jiangmo.autoRadius,
    });
  }

  /** 雷神之息（二觉被动）：对感电目标每 2.5s 自动降下一道垂直青白天雷 */
  private tickLeishenPassiveBolts(entity: CombatEntity, profile: AsuraProfile): void {
    if (!this.persistentBuffsEnabled) return;
    profile.leishenBoltTimer++;
    if (profile.leishenBoltTimer < ASURA_NUMBERS.leishen.boltIntervalTicks) return;
    const shocked = this.entities.find((t) => t.team !== entity.team && isAlive(t) && t.buffs.has(AS_BUFF.shock));
    if (!shocked) return;
    profile.leishenBoltTimer = 0;
    const def = this.skills.get(AS.tianleiBodong);
    if (!def) return;
    const spec: HitSpec = {
      damageFlat: ASURA_NUMBERS.leishen.boltFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'light',
      hitstopTicks: 0,
      hitstunTicks: 8,
      knockbackDistance: 0,
      debuffId: AS_BUFF.shock,
    };
    this.applyAreaDamage(entity, profile, def, shocked.pos.x, shocked.pos.y, ASURA_NUMBERS.leishen.boltRadius, 0.85, spec, 0, 1);
    this.pushFx(profile, {
      kind: 'leishen_bolt',
      x: shocked.pos.x,
      y: shocked.pos.y,
      z: shocked.pos.z,
      facing: entity.facing,
      radius: ASURA_NUMBERS.leishen.boltRadius,
    });
  }

  private findNearestEnemy(entity: CombatEntity, maxDist: number): CombatEntity | undefined {
    let best: CombatEntity | undefined;
    let bestDist = maxDist;
    for (const t of this.entities) {
      if (t.team === entity.team || !isAlive(t)) continue;
      const d = Math.hypot(t.pos.x - entity.pos.x, t.pos.y - entity.pos.y);
      if (d <= bestDist) {
        bestDist = d;
        best = t;
      }
    }
    return best;
  }

  // ---------- 三段斩推进 ----------

  private tickTripleCombo(entity: CombatEntity, dt: number): void {
    const combo = this.tripleCombos.get(entity.id);
    if (!combo) return;
    const cast = this.casts.get(entity.id);
    const inTriple = !!cast && asuraBaseSkillId(cast.skillId) === AS.triple;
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
      combo.windowTicks = AS_TRIPLE_CHAIN_WINDOW_TICKS;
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

  // ---------- 区域 / 矩形命中封装 + 雷神之息全技能感电 ----------

  private applyAreaDamage(
    attacker: CombatEntity,
    profile: AsuraProfile,
    skill: SkillDef,
    cx: number,
    cy: number,
    radius: number,
    depthRatio: number,
    spec: HitSpec,
    hitIndex: number,
    markScale: number,
  ): void {
    const prevScale = profile.activeMarkScale;
    profile.activeMarkScale = markScale;
    const mods = this.modsOf(skill.id);
    const rangeMul = 1 + mods.rangePct / 100;
    try {
      const rx = radius * rangeMul;
      const ry = radius * depthRatio * rangeMul;
      for (const target of this.entities) {
        if (target.team === attacker.team || !isAlive(target)) continue;
        const dx = Math.abs(target.pos.x - cx);
        const dy = Math.abs(target.pos.y - cy);
        if (depthRatio < 1) {
          const ex = Math.max(1, rx + target.body.hw);
          const ey = Math.max(1, ry + target.body.hd);
          if ((dx * dx) / (ex * ex) + (dy * dy) / (ey * ey) > 1) continue;
        } else {
          if (dx > rx + target.body.hw || dy > ry + target.body.hd) continue;
        }
        this.applyHit(attacker, target, spec, skill, mods, 0, hitIndex, attacker.facing);
      }
    } finally {
      profile.activeMarkScale = prevScale;
    }
  }

  private applyRectDamage(
    attacker: CombatEntity,
    profile: AsuraProfile,
    skill: SkillDef,
    minX: number,
    maxX: number,
    cy: number,
    halfDepth: number,
    spec: HitSpec,
    hitIndex: number,
  ): void {
    const prevScale = profile.activeMarkScale;
    profile.activeMarkScale = 1;
    const mods = this.modsOf(skill.id);
    const rangeMul = 1 + mods.rangePct / 100;
    const span = maxX - minX;
    const extraX = span * (rangeMul - 1);
    const effMinX = attacker.facing >= 0 ? minX : minX - extraX;
    const effMaxX = attacker.facing >= 0 ? maxX + extraX : maxX;
    const effHalfDepth = halfDepth * rangeMul;
    try {
      for (const target of this.entities) {
        if (target.team === attacker.team || !isAlive(target)) continue;
        if (target.pos.x + target.body.hw < effMinX || target.pos.x - target.body.hw > effMaxX) continue;
        if (Math.abs(target.pos.y - cy) > effHalfDepth + target.body.hd) continue;
        this.applyHit(attacker, target, spec, skill, mods, 0, hitIndex, attacker.facing);
      }
    } finally {
      profile.activeMarkScale = prevScale;
    }
  }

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
    const outcome = super.applyHit(attacker, target, spec, skill, mods, chargeBonusPct, hitIndex, knockDir);
    if (!outcome.missed && !outcome.skipped && this.profiles.has(attacker)) {
      // 二觉被动「雷神之息」：阿修罗全技能命中自动施加/刷新感电（persistentBuffs 关闭的裸基准测试除外）
      if (this.persistentBuffsEnabled) {
        this.applyBuff(target, attacker, AS_BUFF.shock);
      }
      // 施放/受击触发挫折意志
      if (this.profiles.has(target)) {
        this.applyBuff(target, target, AS_BUFF.cuozhe);
      }
    }
    return outcome;
  }

  // ---------- 场景辅助 ----------

  tuningFor(entity: CombatEntity, base: ResolvedTuning): ResolvedTuning {
    if (!this.profiles.has(entity)) return base;
    const pct = asuraSpeedBonusPct(entity, this.buffs);
    if (pct === 0) return base;
    const mul = 1 + pct / 100;
    return { ...base, moveSpeed: base.moveSpeed * mul, depthSpeed: base.depthSpeed * mul };
  }
}

export function createAsuraWorld(options: AsuraWorldOptions): AsuraCombatWorld {
  return new AsuraCombatWorld(options);
}
