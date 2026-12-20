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
import {
  MENGLONG_CHAIN_WINDOW_TICKS,
  MENGLONG_MAX_STAGES,
  MENGLONG_SHORTSWORD_STAGES,
  MENGLONG_TORNADO_HIT_INTERVAL,
  MENGLONG_TORNADO_LIFETIME_TICKS,
  MENGLONG_TORNADO_PULL_RADIUS,
  MENGLONG_TORNADO_RADIUS,
  MENGLONG_TORNADO_SPEED,
  MENGLONG_TORNADO_TICK_PERCENT,
  SM_BADAO_PHASES,
  SM_MENGLONG_PHASES,
  SM_MENGLONG_SHORTSWORD_PHASES,
  SM_POJUN_PHASES,
} from './arts';
import { TRIPLE_CHAIN_WINDOW_TICKS, TRIPLE_MAX_STAGES } from './guards';
import { SM_BAOFENG_PHASES, SM_ZHANLONG_PHASES, ZHANLONG_TURN_FRAME } from './awakening';
import {
  SHENKONG_EXPLOSION_FLAT,
  SHENKONG_HITS,
  SM_LIUXING_PHASES,
  SM_SHENKONG_PHASES,
  SM_SHUNZHAN_PHASES,
  SM_WANJIAN_PHASES,
  WANJIAN_CHUANYUN_PERCENT,
  WANJIAN_WANJIUE_PERCENT,
} from './second';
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
  [SM.shenkong]: SM_SHENKONG_PHASES,
  [SM.shunzhan]: SM_SHUNZHAN_PHASES,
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

/** 猛龙断空斩三段手动连放状态（单段释放后开启 1 秒等待窗，窗口内再按可转向续放，超时自动进冷却） */
export interface MenglongComboState {
  readonly skillId: string;
  readonly slot: number;
  /** 当前已释放段数（1..maxStages） */
  stage: number;
  readonly maxStages: number;
  readonly cooldownTicks: number;
  /** 冲刺结束后的 1 秒等待窗剩余 tick（冲刺进行中为 0，动作结束即置 60） */
  windowTicks: number;
  /** 本段冲刺的纵深方向（-1 上 / 0 水平 / 1 下） */
  dirY: -1 | 0 | 1;
  /** 是否仍在执行当前段冲刺 */
  dashing: boolean;
  /** 本段冲刺是否已释放对应的巨型白色追踪龙卷风 */
  tornadoSpawned?: boolean;
}

/** 猛龙断空斩每段生成的巨型白色追踪龙卷风（自动追怪 + 小范围聚怪 + 持续多段切割伤害） */
export interface MenglongTornado {
  readonly id: number;
  readonly casterId: number;
  x: number;
  y: number;
  facing: 1 | -1;
  elapsedTicks: number;
  readonly maxTicks: number;
  hitCooldown: number;
}

/** 五段斩逐段可控方向连放状态（支持副本按住连发 + 每段按方向键实时转向/斜冲，超时或满 5 段进 5s CD） */
export interface TripleComboState {
  readonly skillId: string;
  readonly slot: number;
  /** 当前已释放段数（1..5） */
  stage: number;
  readonly maxStages: number;
  readonly cooldownTicks: number;
  /** 单段结束后的连段等待窗剩余 tick（0.6s = 36 tick） */
  windowTicks: number;
  /** 本段斩击的纵深方向（-1 上 / 0 水平 / 1 下） */
  dirY: -1 | 0 | 1;
  /** 是否仍在执行当前段冲刺 */
  dashing: boolean;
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
  const hits = base === SM.shenkong ? SHENKONG_HITS : hitCountOf(skill.frame);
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
  /** 猛龙断空斩三段手动连放状态（按施放者 id） */
  readonly menglongCombos = new Map<number, MenglongComboState>();
  /** 猛龙断空斩当前场上的巨型白色追踪龙卷风（供规则推进与表现层同步渲染） */
  readonly menglongTornadoes: MenglongTornado[] = [];
  private tornadoSeq = 1;
  /** 五段斩逐段可控方向连放状态（按施放者 id） */
  readonly tripleCombos = new Map<number, TripleComboState>();
  /** 破军升龙击前冲霸体肩撞期间被顶推在身前的目标集合（按施放者 id） */
  private readonly pojunCarried = new Map<number, Set<number>>();
  /** 破军斩龙击来回两次突进期间被聚拢拖曳在身前的目标集合（按施放者 id） */
  private readonly zhanlongCarried = new Map<number, Set<number>>();
  /** 极·神剑术（瞬斩·护石）：记录本次瞬斩是否已命中敌人，用于开放命中强制中断后摇 + 自动转向衔接转职技能 */
  private readonly shunzhanHitLanded = new Map<number, boolean>();
  /** 瞬斩提前强制中断后摇时，残留于目标身上的 1 秒 30 连斩脱手延爆队列（每 2 tick 爆 1 段） */
  private readonly pendingShunzhanSlashes: {
    readonly casterId: number;
    readonly targetId: number;
    readonly def: SkillDef;
    readonly hit: HitSpec;
    readonly facing: 1 | -1;
    nextHitIndex: number;
    readonly totalHits: number;
    cooldown: number;
  }[] = [];
  /** 幻影剑舞末斩同步放出的 3 重远端满月剑气浪波前（对近身未命中的 160~380px 远端目标按波前实时结算，不改变贴脸 20 斩基线） */
  private readonly jianwuWaves: {
    readonly casterId: number;
    readonly def: SkillDef;
    readonly facing: 1 | -1;
    x: number;
    readonly y: number;
    readonly speed: number;
    delayTicks: number;
    remainingTicks: number;
    readonly excludedTargets: Set<number>;
    readonly hitTargets: Set<number>;
  }[] = [];
  /** 记录已发射终结剑气浪的幻影剑舞施放 key，防止重复生成 */
  private readonly jianwuWaveSpawned = new Set<string>();
  /** 最近一帧方向输入（供猛龙 / 五段斩转向与斜冲读取） */
  private inputDir: { x: -1 | 0 | 1; y: -1 | 0 | 1 } = { x: 0, y: 0 };

  /** 同步最新方向键输入（GameScene 在 tryCast 前调用，确保猛龙与五段斩每段按当前方向键立即转向） */
  setInputDirection(moveX: -1 | 0 | 1, moveY: -1 | 0 | 1): void {
    this.inputDir = { x: moveX, y: moveY };
  }

  /** 查询当前猛龙连段状态（表现层判断第 3 段升龙终结 & HUD 连段提示用） */
  menglongStateOf(casterId: number): Readonly<MenglongComboState> | undefined {
    return this.menglongCombos.get(casterId);
  }

  /** 查询当前五段斩连段状态（表现层绘制对应段数弧光 & 副本连发判定用） */
  tripleStateOf(casterId: number): Readonly<TripleComboState> | undefined {
    return this.tripleCombos.get(casterId);
  }

  /** 当前是否处于五段斩可无缝续放下一段的窗口（供副本按住连发判定，避免空刷 rejected） */
  canChainTripleNow(casterId: number): boolean {
    const existing = this.tripleCombos.get(casterId);
    if (!existing || existing.stage >= existing.maxStages) return false;
    const curCast = this.casts.get(casterId);
    if (!curCast) return existing.windowTicks > 0;
    return baseSkillIdOf(curCast.skillId) === SM.triple && curCast.frame >= (curCast.def.dash?.frames ?? 39);
  }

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
    const curCastForWanjian = this.casts.get(casterId);
    const isJustStartedWanjian =
      !!curCastForWanjian && baseSkillIdOf(curCastForWanjian.skillId) === SM.wanjian && curCastForWanjian.frame < 8;
    if (
      caster &&
      slotSkillId &&
      baseSkillIdOf(slotSkillId) === SM.wanjian &&
      caster.buffs.has(SM.wanjianAura) &&
      !this.activeWanjianFinisher &&
      !isJustStartedWanjian
    ) {
      // 脱手触发万剑归宗二段：释放任意其他技能期间均可立即吊起怪物并执行万剑穿心终结，绝不打断当前技能
      this.triggerWanjianFinisher(casterId);
      return { rejected: 'cooldown', skillId: slotSkillId };
    }

    // 80 级极·神剑术（瞬斩·护石）：拔剑斩击命中敌人后，可强制中断后摇并自动转换方向施放任意转职技能
    if (
      caster &&
      slot > 0 &&
      slotSkillId &&
      curCastForWanjian &&
      baseSkillIdOf(curCastForWanjian.skillId) === SM.shunzhan &&
      curCastForWanjian.frame >= 14 &&
      this.shunzhanHitLanded.get(casterId)
    ) {
      const nextBase = baseSkillIdOf(slotSkillId);
      const nextDef = this.skills.get(slotSkillId);
      const isJobSkill =
        nextBase !== SM.shunzhan &&
        nextBase !== SM.backstep &&
        nextBase !== SM.backstepSlash &&
        nextBase !== SM.block &&
        !nextBase.startsWith('sm_basic_');
      const readyAndAffordable =
        !!nextDef &&
        (nextDef.cooldownTicks <= 0 || (caster.skills?.remaining(slotSkillId) ?? 0) <= 0) &&
        caster.mp >= nextDef.mpCost;
      if (isJobSkill && readyAndAffordable) {
        // 中断前将瞬斩尚未结算的剩余段数转为脱手延时连斩（每 2 tick 1 斩），在 1 秒内逐段爆满 30 斩不亏伤害
        if (curCastForWanjian.def.hit) {
          for (const [tid, hitSet] of curCastForWanjian.hitRegistered) {
            const target = this.get(tid);
            if (!target || !isAlive(target)) continue;
            let firstPending = curCastForWanjian.hits;
            for (let hi = 0; hi < curCastForWanjian.hits; hi++) {
              if (!hitSet.has(hi)) {
                firstPending = hi;
                break;
              }
            }
            if (firstPending < curCastForWanjian.hits) {
              this.pendingShunzhanSlashes.push({
                casterId,
                targetId: tid,
                def: curCastForWanjian.def,
                hit: curCastForWanjian.def.hit,
                facing: caster.facing,
                nextHitIndex: firstPending,
                totalHits: curCastForWanjian.hits,
                cooldown: 2,
              });
            }
          }
        }
        this.casts.delete(casterId);
        this.shunzhanHitLanded.delete(casterId);
        // 护石核心机制：中断后摇瞬间自动转换角色方向（回头面向刚穿过的目标）
        caster.facing = caster.facing === 1 ? -1 : 1;
        caster.vel.x = 0;
        caster.vel.y = 0;
        caster.state = caster.onGround ? 'idle' : 'jump';
        // 防止下方猛龙/五段斩首次起手逻辑用旧方向键把自动转向覆盖掉
        const savedDir = this.inputDir;
        this.inputDir = { x: 0, y: savedDir.y };
        try {
          return this.tryCast(casterId, slot);
        } finally {
          this.inputDir = savedDir;
        }
      }
    }

    // 猛龙断空斩：1 秒等待窗内（或上一段冲刺末期）再次按键 → 结合当前方向键转向发动下一段，不重复耗 MP
    if (caster && slotSkillId && baseSkillIdOf(slotSkillId) === SM.menglong) {
      const existing = this.menglongCombos.get(casterId);
      if (existing && existing.stage < existing.maxStages) {
        const curCast = this.casts.get(casterId);
        // 上一段冲刺前 14 帧内防止误连点瞬吞两段；14 帧后或冲刺结束的 1 秒等待窗内立即续段
        if (curCast && baseSkillIdOf(curCast.skillId) === SM.menglong && curCast.frame < 14) {
          return { rejected: 'busy', skillId: slotSkillId };
        }
        if (this.inputDir.x !== 0) caster.facing = this.inputDir.x;
        const dirY = this.inputDir.y;
        const def = this.skills.get(slotSkillId);
        if (def) {
          // 保留第 1 段起手时已开始倒计时的剩余冷却，续放第 2 / 3 段绝不重置冷却
          const savedCd = caster.skills?.remaining(slotSkillId) ?? 0;
          this.casts.delete(casterId);
          caster.skills?.clearCooldown(slotSkillId);
          const nextStage = existing.stage + 1;
          existing.stage = nextStage;
          existing.windowTicks = 0;
          existing.dirY = dirY;
          existing.dashing = true;
          existing.tornadoSpawned = false;
          // 强制状态回到可施放再借用基类建新段（不重复扣 MP）
          const savedMp = caster.mp;
          caster.state = caster.onGround ? 'idle' : 'jump';
          const attempt = super.tryCast(casterId, slot);
          caster.mp = savedMp;
          if (!('rejected' in attempt)) {
            caster.skills?.clearCooldown(slotSkillId);
            if (savedCd > 0) caster.skills?.startCooldown(slotSkillId, savedCd);
          }
          return attempt;
        }
      }
      // 首次起手猛龙：按当前方向键设定初段朝向
      if (this.inputDir.x !== 0) caster.facing = this.inputDir.x;
    }

    // 五段斩：逐段可控方向连放（支持手动连按或副本内按住连发），单段冲完 285px 或等待窗内续出下一段，不重复耗 MP
    if (caster && slotSkillId && baseSkillIdOf(slotSkillId) === SM.triple) {
      const existing = this.tripleCombos.get(casterId);
      if (existing && existing.stage < existing.maxStages) {
        const curCast = this.casts.get(casterId);
        const minChainFrame = curCast?.def.dash?.frames ?? 39;
        if (curCast && baseSkillIdOf(curCast.skillId) === SM.triple && curCast.frame < minChainFrame) {
          return { rejected: 'busy', skillId: slotSkillId };
        }
        if (this.inputDir.x !== 0) caster.facing = this.inputDir.x;
        const dirY = this.inputDir.y;
        const def = this.skills.get(slotSkillId);
        if (def) {
          this.casts.delete(casterId);
          caster.skills?.clearCooldown(slotSkillId);
          const nextStage = existing.stage + 1;
          existing.stage = nextStage;
          existing.windowTicks = 0;
          existing.dirY = dirY;
          existing.dashing = true;
          const savedMp = caster.mp;
          caster.state = caster.onGround ? 'idle' : 'jump';
          const attempt = super.tryCast(casterId, slot);
          caster.mp = savedMp;
          if (!('rejected' in attempt)) {
            if (nextStage >= existing.maxStages) {
              // 第 5 段已放出：立即进入正式 5s CD
              caster.skills?.startCooldown(slotSkillId, existing.cooldownTicks);
            } else {
              caster.skills?.clearCooldown(slotSkillId);
            }
          }
          return attempt;
        }
      }
      // 首次起手五段斩：按当前方向键设定初段朝向
      if (this.inputDir.x !== 0) caster.facing = this.inputDir.x;
    }

    const attempt = super.tryCast(casterId, slot);
    if (!('rejected' in attempt) && caster) {
      const base = baseSkillIdOf(attempt.skillId);
      if (base === SM.wanjian && this.buffs.has(SM.wanjianAura)) {
        this.applyBuff(caster, caster, SM.wanjianAura);
      } else if (base === SM.shunzhan) {
        this.shunzhanHitLanded.set(casterId, false);
      } else if (base === SM.menglong) {
        const maxStages = attempt.skillId.endsWith('@shortsword') ? MENGLONG_SHORTSWORD_STAGES : MENGLONG_MAX_STAGES;
        const fullCd = caster.skills?.remaining(attempt.skillId) ?? attempt.def.cooldownTicks;
        // 第 1 段起手即刻进入 9s 冷却（不再清 CD），1 秒连段窗内仍可继续放出第 2 / 3 段
        this.menglongCombos.set(casterId, {
          skillId: attempt.skillId,
          slot,
          stage: 1,
          maxStages,
          cooldownTicks: fullCd,
          windowTicks: 0,
          dirY: this.inputDir.y,
          dashing: true,
          tornadoSpawned: false,
        });
      } else if (base === SM.triple) {
        const fullCd = caster.skills?.remaining(attempt.skillId) ?? attempt.def.cooldownTicks;
        // 五段斩第 1 段起手：暂不进正式 CD，待满 5 段或 0.6s 连段窗超时再进 5s CD
        caster.skills?.clearCooldown(attempt.skillId);
        this.tripleCombos.set(casterId, {
          skillId: attempt.skillId,
          slot,
          stage: 1,
          maxStages: TRIPLE_MAX_STAGES,
          cooldownTicks: fullCd,
          windowTicks: 0,
          dirY: this.inputDir.y,
          dashing: true,
        });
      }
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

  /** 幻影剑舞原地站桩锁定 + 流星落冲天滞空期 + 万剑诀悬空吊起目标跳过重力与位移 */
  override stepBody(entity: CombatEntity, dt: number, frictionPerTick?: number): void {
    const cast = this.casts.get(entity.id);
    if (cast && baseSkillIdOf(cast.skillId) === SM.jianwu) {
      entity.vel.x = 0;
      entity.vel.y = 0;
      return;
    }
    if (cast && baseSkillIdOf(cast.skillId) === SM.liuxing && cast.frame >= 0 && cast.frame <= 146) {
      entity.vel.x = 0;
      entity.vel.y = 0;
      entity.vel.z = 0;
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
    if (held) {
      const hx = ((held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0)) as -1 | 0 | 1;
      const hy = ((held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0)) as -1 | 0 | 1;
      this.inputDir = { x: hx, y: hy };
    }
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

    // 推进猛龙断空斩三段连放的 1 秒等待窗（冲刺结束开启 60 tick，超时自动进正式冷却）
    for (const [casterId, combo] of [...this.menglongCombos]) {
      const caster = this.get(casterId);
      if (!caster || !isAlive(caster)) {
        this.menglongCombos.delete(casterId);
        continue;
      }
      const curCast = this.casts.get(casterId);
      const isDashingNow = !!curCast && baseSkillIdOf(curCast.skillId) === SM.menglong;
      if (isDashingNow) {
        combo.dashing = true;
        // 每段猛龙突进中段（第 6 帧）卷起一道巨大的银白色追踪龙卷风（自动跟踪怪物 + 小范围聚怪 + 持续风刃伤害）
        if (!combo.tornadoSpawned && curCast.frame >= 6) {
          combo.tornadoSpawned = true;
          this.spawnMenglongTornado(caster);
        }
        if (curCast.def.dash && curCast.frame <= curCast.def.dash.frames) {
          caster.vel.y = combo.dirY * 180;
        } else {
          caster.vel.y = 0;
        }
        continue;
      }
      if (combo.dashing) {
        combo.dashing = false;
        if (!combo.tornadoSpawned) {
          combo.tornadoSpawned = true;
          this.spawnMenglongTornado(caster);
        }
        caster.vel.y = 0;
        if (combo.stage >= combo.maxStages) {
          this.menglongCombos.delete(casterId);
          continue;
        }
        combo.windowTicks = MENGLONG_CHAIN_WINDOW_TICKS;
      } else if (combo.windowTicks > 0) {
        combo.windowTicks--;
        if (combo.windowTicks <= 0) {
          // 冷却自第 1 段起手即已开始倒计时，连段窗超时仅结束续段机会，不重置冷却
          this.menglongCombos.delete(casterId);
        }
      }
    }

    // 推进五段斩逐段连放的 0.6 秒等待窗（冲刺期随 dirY 斜冲，动作结束开启 36 tick 等待窗，超时自动进 5s CD）
    for (const [casterId, combo] of [...this.tripleCombos]) {
      const caster = this.get(casterId);
      if (!caster || !isAlive(caster)) {
        this.tripleCombos.delete(casterId);
        continue;
      }
      const curCast = this.casts.get(casterId);
      const isTripleNow = !!curCast && baseSkillIdOf(curCast.skillId) === SM.triple;
      if (isTripleNow) {
        combo.dashing = true;
        if (curCast.def.dash && curCast.frame <= curCast.def.dash.frames) {
          caster.vel.y = combo.dirY * 48 * this.attackSpeedScaleOf(caster);
        } else {
          caster.vel.y = 0;
        }
        continue;
      }
      if (combo.dashing) {
        combo.dashing = false;
        caster.vel.y = 0;
        if (combo.stage >= combo.maxStages) {
          this.tripleCombos.delete(casterId);
          continue;
        }
        combo.windowTicks = TRIPLE_CHAIN_WINDOW_TICKS;
      } else if (combo.windowTicks > 0) {
        combo.windowTicks--;
        if (combo.windowTicks <= 0) {
          caster.skills?.startCooldown(combo.skillId, combo.cooldownTicks);
          this.tripleCombos.delete(casterId);
        }
      }
    }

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

    // 推进瞬斩强制中断后残留在敌身上的 1 秒 30 连斩脱手延爆
    for (let i = this.pendingShunzhanSlashes.length - 1; i >= 0; i--) {
      const entry = this.pendingShunzhanSlashes[i]!;
      entry.cooldown--;
      if (entry.cooldown > 0) continue;
      const caster = this.get(entry.casterId);
      const target = this.get(entry.targetId);
      if (!caster || !isAlive(caster) || !target || !isAlive(target) || entry.nextHitIndex >= entry.totalHits) {
        this.pendingShunzhanSlashes.splice(i, 1);
        continue;
      }
      this.applyHit(caster, target, entry.hit, entry.def, NO_MODIFIERS, 0, entry.nextHitIndex, entry.facing);
      entry.nextHitIndex++;
      if (entry.nextHitIndex >= entry.totalHits) {
        this.pendingShunzhanSlashes.splice(i, 1);
      } else {
        entry.cooldown = 2;
      }
    }

    // 推进幻影剑舞末斩 3 重满月剑气浪波前（与视觉 520ms Linear 前推 320px 1:1 咬合）
    for (let i = this.jianwuWaves.length - 1; i >= 0; i--) {
      const w = this.jianwuWaves[i]!;
      if (w.delayTicks > 0) {
        w.delayTicks--;
        continue;
      }
      const caster = this.get(w.casterId);
      if (!caster || !isAlive(caster)) {
        this.jianwuWaves.splice(i, 1);
        continue;
      }
      w.x += w.facing * w.speed * dt;
      w.remainingTicks--;
      const waveSpec: HitSpec = {
        damagePercent: scaledPercent(110),
        damageType: 'physical',
        hitstopTicks: 0,
        hitstunTicks: 18,
        knockbackDistance: 24,
      };
      for (const target of this.entities) {
        if (target.team === caster.team || !isAlive(target)) continue;
        if (w.excludedTargets.has(target.id) || w.hitTargets.has(target.id)) continue;
        if (Math.abs(target.pos.x - w.x) <= 58 + target.body.hw && Math.abs(target.pos.y - w.y) <= 96 + target.body.hd && target.pos.z <= 190) {
          w.hitTargets.add(target.id);
          this.applyHit(caster, target, waveSpec, w.def, NO_MODIFIERS, 0, 0, w.facing);
        }
      }
      if (w.remainingTicks <= 0) {
        this.jianwuWaves.splice(i, 1);
      }
    }

    // 推进猛龙巨型白色追踪龙卷风（自动追怪 + 小范围聚怪 + 持续多段切割伤）
    this.stepMenglongTornadoes(dt);

    // 推进万剑诀二段「悬空吊起控制 → 万剑穿心 9 段狂轰 → 终结大爆炸」状态机
    this.stepWanjianFinisher();

    // 剑魂专属动作手感编排：猛龙苍蓝巨龙方向键跨屏折返穿梭 + 流星落 2.1s 冲天滞空控落点
    for (const [casterId, cast] of this.casts) {
      const caster = this.get(casterId);
      if (!caster || !isAlive(caster)) continue;
      const base = baseSkillIdOf(cast.skillId);

      // 1. 破军升龙击前冲肩撞：将已撞上的非霸体目标持续顶推在身前，确保高速前冲 3 段稳中
      if (base === SM.pojun) {
        const carried = this.pojunCarried.get(casterId);
        if (carried && carried.size > 0) {
          if (!cast.def.dash || cast.frame > cast.def.dash.frames) {
            this.pojunCarried.delete(casterId);
          } else {
            const frontX = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, caster.pos.x + caster.facing * 44));
            for (const tid of [...carried]) {
              const target = this.get(tid);
              if (!target || !isAlive(target) || target.superArmor) {
                carried.delete(tid);
                continue;
              }
              target.pos.x = frontX;
              target.pos.y += (caster.pos.y - target.pos.y) * 0.35;
              target.vel.x = 0;
            }
          }
        }
      }

      // 1.5 破军斩龙击：第 1 段去程前冲聚怪 → 第 19 帧自动掉头回程折返再聚怪 → 第 37 帧转回初始方向，第 38 帧正面巨型重斩轰飞
      if (base === SM.zhanlong) {
        if (cast.frame === ZHANLONG_TURN_FRAME || cast.frame === 37) {
          caster.facing = caster.facing === 1 ? -1 : 1;
        }
        const carried = this.zhanlongCarried.get(casterId);
        if (carried && carried.size > 0) {
          if (cast.frame >= 39) {
            this.zhanlongCarried.delete(casterId);
          } else {
            const frontX = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, caster.pos.x + caster.facing * 46));
            for (const tid of [...carried]) {
              const target = this.get(tid);
              if (!target || !isAlive(target) || target.superArmor) {
                carried.delete(tid);
                continue;
              }
              target.pos.x = frontX;
              target.pos.y += (caster.pos.y - target.pos.y) * 0.45;
              target.vel.x = 0;
              target.vel.y = 0;
            }
          }
        }
      }

      // 2. 极·神剑术（流星落）：极速拔地起飞（0..10 帧）→ 高空双手托天悬停压制控场（11..135 帧）→ 极速瞬落回地（136..145 帧，第 145 帧触地与第 42 段砸地大伤 1:1 同步）
      if (base === SM.liuxing) {
        caster.vel.x = 0;
        caster.vel.y = 0;
        caster.vel.z = 0;
        if (cast.frame <= 10) {
          const t = cast.frame / 10;
          caster.pos.z = Math.round(175 * (1 - (1 - t) * (1 - t)));
          caster.onGround = false;
        } else if (cast.frame <= 134) {
          caster.pos.z = 175;
          caster.onGround = false;
          // 剑雨期间将覆盖圈内的非霸体目标轻柔拉向剑雨中心并持续压制硬直，体现控场打击感
          if (cast.frame % 4 === 0) {
            for (const target of this.entities) {
              if (target.team === caster.team || !isAlive(target) || target.superArmor) continue;
              const dx = caster.pos.x - target.pos.x;
              const dy = caster.pos.y - target.pos.y;
              if (Math.abs(dx) <= 340 && Math.abs(dy) <= 180) {
                target.pos.x += dx * 0.04;
                target.pos.y += dy * 0.05;
              }
            }
          }
        } else if (cast.frame <= 144) {
          const t = (cast.frame - 134) / 10;
          caster.pos.z = Math.max(0, Math.round(175 * (1 - t * t)));
          caster.onGround = caster.pos.z === 0;
        } else {
          caster.pos.z = 0;
          caster.onGround = true;
        }
      }

      // 3. 幻影剑舞末斩：非钝器武器在最后一斩帧同步发射 3 重满月剑气浪波前（精准对齐视觉 520ms Linear 前推 320px）
      if (base === SM.jianwu && !cast.skillId.endsWith('@blunt')) {
        const stride = cast.def.frame.active + (cast.def.frame.hitInterval ?? 0);
        const lastHitFrame = cast.def.frame.startup + Math.max(0, cast.hits - 1) * stride;
        const waveKey = `${cast.startTick}:${casterId}`;
        if (cast.frame >= lastHitFrame && !this.jianwuWaveSpawned.has(waveKey)) {
          this.jianwuWaveSpawned.add(waveKey);
          if (this.jianwuWaveSpawned.size > 32) this.jianwuWaveSpawned.clear();
          const excluded = new Set<number>(cast.hitRegistered.keys());
          for (let k = 0; k < 3; k++) {
            this.jianwuWaves.push({
              casterId,
              def: cast.def,
              facing: caster.facing,
              x: caster.pos.x + caster.facing * (66 + k * 18),
              y: caster.pos.y,
              speed: 615,
              delayTicks: k * 5,
              remainingTicks: 31,
              excludedTargets: excluded,
              hitTargets: new Set(),
            });
          }
        }
      }
    }
    // 清理已结束破军 / 斩龙动作的顶推聚怪记录
    for (const casterId of [...this.pojunCarried.keys()]) {
      const cast = this.casts.get(casterId);
      if (!cast || baseSkillIdOf(cast.skillId) !== SM.pojun) {
        this.pojunCarried.delete(casterId);
      }
    }
    for (const casterId of [...this.zhanlongCarried.keys()]) {
      const cast = this.casts.get(casterId);
      if (!cast || baseSkillIdOf(cast.skillId) !== SM.zhanlong) {
        this.zhanlongCarried.delete(casterId);
      }
    }
    for (const casterId of [...this.shunzhanHitLanded.keys()]) {
      const cast = this.casts.get(casterId);
      if (!cast || baseSkillIdOf(cast.skillId) !== SM.shunzhan) {
        this.shunzhanHitLanded.delete(casterId);
      }
    }
  }

  /** 在猛龙突进路径上卷起一道巨型银白色追踪龙卷风（最多同屏 4 道） */
  private spawnMenglongTornado(caster: CombatEntity): void {
    if (this.menglongTornadoes.length >= 4) {
      this.menglongTornadoes.shift();
    }
    this.menglongTornadoes.push({
      id: this.tornadoSeq++,
      casterId: caster.id,
      x: Math.max(DEFAULT_BOUNDS.minX + 30, Math.min(DEFAULT_BOUNDS.maxX - 30, caster.pos.x + caster.facing * 24)),
      y: Math.max(DEFAULT_BOUNDS.minY, Math.min(DEFAULT_BOUNDS.maxY, caster.pos.y)),
      facing: caster.facing,
      elapsedTicks: 0,
      maxTicks: MENGLONG_TORNADO_LIFETIME_TICKS,
      hitCooldown: 6,
    });
  }

  /** 推进场上所有猛龙追踪龙卷风：自动追向最近怪物 + 小范围柔和聚怪 + 定时切割伤 */
  private stepMenglongTornadoes(dt: number): void {
    for (let i = this.menglongTornadoes.length - 1; i >= 0; i--) {
      const t = this.menglongTornadoes[i]!;
      t.elapsedTicks++;
      if (t.elapsedTicks >= t.maxTicks) {
        this.menglongTornadoes.splice(i, 1);
        continue;
      }
      const caster = this.get(t.casterId);
      if (!caster || !isAlive(caster)) {
        this.menglongTornadoes.splice(i, 1);
        continue;
      }

      // 1) 自动搜寻 640px 内最近存活目标并高速追踪移动
      let nearest: CombatEntity | null = null;
      let bestDistSq = 640 * 640;
      for (const e of this.entities) {
        if (e.team === caster.team || !isAlive(e)) continue;
        const dx = e.pos.x - t.x;
        const dy = e.pos.y - t.y;
        const d2 = dx * dx + dy * dy * 2.2;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          nearest = e;
        }
      }
      if (nearest) {
        const dx = nearest.pos.x - t.x;
        const dy = nearest.pos.y - t.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 14) {
          const stepX = (dx / dist) * MENGLONG_TORNADO_SPEED * dt;
          const stepY = (dy / dist) * (MENGLONG_TORNADO_SPEED * 0.65) * dt;
          t.x = Math.max(DEFAULT_BOUNDS.minX + 20, Math.min(DEFAULT_BOUNDS.maxX - 20, t.x + stepX));
          t.y = Math.max(DEFAULT_BOUNDS.minY, Math.min(DEFAULT_BOUNDS.maxY, t.y + stepY));
          t.facing = dx >= 0 ? 1 : -1;
        }
      } else {
        t.x = Math.max(DEFAULT_BOUNDS.minX + 20, Math.min(DEFAULT_BOUNDS.maxX - 20, t.x + t.facing * 130 * dt));
      }

      // 2) 宽范围柔和聚怪：把风眼周围非霸体敌人轻拉向风眼中心
      for (const target of this.entities) {
        if (target.team === caster.team || !isAlive(target) || target.superArmor) continue;
        const dx = t.x - target.pos.x;
        const dy = t.y - target.pos.y;
        if (Math.abs(dx) <= MENGLONG_TORNADO_PULL_RADIUS && Math.abs(dy) <= 125) {
          target.pos.x += dx * 0.085;
          target.pos.y += dy * 0.1;
        }
      }

      // 3) 高频持续风刃切割伤害（每 15 tick 一次，攻速翻倍）
      t.hitCooldown--;
      if (t.hitCooldown <= 0) {
        t.hitCooldown = MENGLONG_TORNADO_HIT_INTERVAL;
        const spec: HitSpec = {
          damagePercent: scaledPercent(MENGLONG_TORNADO_TICK_PERCENT),
          damageType: 'physical',
          hitstopTicks: 0,
          hitstunTicks: 10,
          knockbackDistance: 0,
        };
        for (const target of this.entities) {
          if (target.team === caster.team || !isAlive(target)) continue;
          if (
            Math.abs(target.pos.x - t.x) <= MENGLONG_TORNADO_RADIUS &&
            Math.abs(target.pos.y - t.y) <= 115 &&
            target.pos.z <= 170
          ) {
            this.applyHit(caster, target, spec, null, NO_MODIFIERS, 0, 0, t.facing);
          }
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

    // 阶段 1 & 2：将锁定目标持续悬空吊起（z=68，视觉明显凌空悬吊且不超出幻影剑舞/拔刀等地面技垂直判定框）并完全强控定身
    if (targetAlive && fin.elapsedTicks < fin.explodeTick) {
      const liftRatio = Math.min(1, fin.elapsedTicks / fin.liftTicks);
      const targetZ = Math.round(68 * (1 - (1 - liftRatio) * (1 - liftRatio)));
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
    let resolved = skill && swordmaster ? resolveSwordmasterHitSpec(skill, spec, hitIndex, chargeBonusPct, this.rules) : spec;
    // 猛龙断空斩三段（短剑四段）按当前连段 stage 取对应段伤害与终结浮空
    if (swordmaster && skill && baseSkillIdOf(skill.id) === SM.menglong) {
      const combo = this.menglongCombos.get(attacker.id);
      const stageIdx = Math.max(0, (combo?.stage ?? 1) - 1);
      const phases = skill.id.endsWith('@shortsword') ? SM_MENGLONG_SHORTSWORD_PHASES : SM_MENGLONG_PHASES;
      const stagePhase = phases[Math.min(stageIdx, phases.length - 1)];
      if (stagePhase) {
        const jixianFlat = jixianExtraFlatBase(SM.menglong, this.rules.levels);
        const extraFlat = jixianFlat > 0 ? jixianFlat / phases.length : 0;
        resolved = { ...spec, ...stagePhase, damageFlat: (stagePhase.damageFlat ?? spec.damageFlat ?? 0) + extraFlat };
      }
    }
    const outcome = super.applyHit(attacker, target, resolved, skill, mods, chargeBonusPct, hitIndex, knockDir);
    if (swordmaster && !outcome.missed && !outcome.skipped) {
      // 终结段（浮空且不再抓取）释放抓取，避免目标被浮空后仍跟随抓取者
      if ((resolved.launchHeight ?? 0) > 0 && !(resolved.grabTicks && resolved.grabTicks > 0)) target.grabbedById = undefined;
      // 极·神剑术（瞬斩·护石）：记录拔剑斩击命中，开放后摇强制中断 + 自动转向衔接转职技能
      if (skill && baseSkillIdOf(skill.id) === SM.shunzhan && attacker.team !== target.team) {
        this.shunzhanHitLanded.set(attacker.id, true);
      }
      // 极·鬼剑术（斩铁式）：暴击时给目标叠 1 层减防（10s，最多 10 层）
      if (outcome.damage.crit && this.rules.hasPassive('sm_zhantie') && attacker.team !== target.team && isAlive(target)) {
        this.applyBuff(target, attacker, SM.zhantie);
      }
      // 破军升龙击前两段肩撞将非霸体敌人纳入持续顶推列表，第 3 段升龙上挑时释放浮空
      if (skill && baseSkillIdOf(skill.id) === SM.pojun) {
        if (hitIndex < 2 && !target.superArmor && isAlive(target)) {
          let carried = this.pojunCarried.get(attacker.id);
          if (!carried) {
            carried = new Set<number>();
            this.pojunCarried.set(attacker.id, carried);
          }
          carried.add(target.id);
        } else if (hitIndex >= 2) {
          this.pojunCarried.get(attacker.id)?.delete(target.id);
        }
      }
      // 破军斩龙击来回两次突进将碰到的非霸体敌人聚在一起，第 3 段终点重斩释放高浮空
      if (skill && baseSkillIdOf(skill.id) === SM.zhanlong) {
        if (hitIndex < 2 && !target.superArmor && isAlive(target)) {
          let carried = this.zhanlongCarried.get(attacker.id);
          if (!carried) {
            carried = new Set<number>();
            this.zhanlongCarried.set(attacker.id, carried);
          }
          carried.add(target.id);
        } else if (hitIndex >= 2) {
          this.zhanlongCarried.get(attacker.id)?.delete(target.id);
        }
      }
      // 聚怪手感：破军/斩龙前段拖拽聚怪 + 暴风式剑阵向心轻聚拢（仅作用于可移动怪物，不动静态木桩）
      if (skill && target.motion === 'world' && !target.superArmor && isAlive(target)) {
        const base = baseSkillIdOf(skill.id);
        if ((base === SM.pojun || base === SM.zhanlong) && hitIndex < 2) {
          const idealX = attacker.pos.x + attacker.facing * 44;
          target.pos.x += (idealX - target.pos.x) * 0.78;
          target.pos.y += (attacker.pos.y - target.pos.y) * 0.55;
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
    if (!cast) return true;
    if (target === 'skill' && baseSkillIdOf(cast.skillId) === SM.shunzhan && cast.frame >= 14 && this.shunzhanHitLanded.get(entity.id)) {
      return true;
    }
    return canCancelAt(cast.def.frame, cast.frame, target);
  }
}

/** 建世界：与 CombatWorld 同参；buff 注册表自动并入剑魂 buff，伤害 / 修改器自动换成剑魂规则（非剑魂回退默认） */
export function createSwordmasterWorld(options: SwordmasterWorldOptions): SwordmasterCombatWorld {
  return new SwordmasterCombatWorld(options);
}
