/**
 * 阿修罗（天帝）战斗画像与状态快照（纯规则层）。
 *
 * 表现层（asura-fx.ts / GameScene.ts）只读这里的实时状态与事件快照来驱动特效，
 * 保证明王珠旋转坐标、原地爆炸点、棉花糖鬼印珠、常驻雷云落雷、一觉开眼与判定框 1:1 严格一致。
 */

import type { CombatEntity } from '../../core/entity';
import type { AggregatedEffects, BuffDef } from '../../core/buffs';
import type { ActiveCast } from '../../combat/skills';
import { addLayers, withLayer } from '../../stats/block';
import { computePanel } from '../../stats/panel';
import type { StatLayer, StatPanel } from '../../stats/types';
import { AS, AS_BUFF, ASURA_BUFF_EXTRAS, ASURA_NUMBERS, ASURA_PASSIVE_LAYER } from '../../../data/characters/asura';

/** 剥离一觉变体后缀 `_eye`，确保异界套 modifiers 在变身期照常命中基础技能 ID */
export function asuraBaseSkillId(skillId: string): string {
  const at = skillId.indexOf('@');
  const clean = at >= 0 ? skillId.slice(0, at) : skillId;
  return clean.endsWith('_eye') ? clean.slice(0, -4) : clean;
}

/** 鬼印珠（棉花糖白色圆球）实时实例 */
export interface AsuraGuiyinOrb {
  readonly id: number;
  readonly ownerId: number;
  readonly facing: 1 | -1;
  readonly marks: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  /** 'fly' 空飞（最远 1.0 屏 = 960px） | 'stick' 命中后减速粘怪高速连击 */
  phase: 'fly' | 'stick';
  remainingTicks: number;
  tickCounter: number;
  tickInterval: number;
  radius: number;
  hitCount: number;
}

/** 旧版不动明王阵单颗明王珠坐标 */
export interface AsuraBudongOrb {
  readonly index: number;
  x: number;
  y: number;
  z: number;
  angle: number;
}

/** 旧版不动明王阵实时运行态（0.5s 推掌强控浮空 → 2s 加速 50% 旋转 → 握拳原地直接爆炸） */
export interface AsuraBudongState {
  readonly id: number;
  readonly ownerId: number;
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly depthRatio: number;
  readonly marks: number;
  readonly orbCount: number;
  readonly holdTicks: number;
  readonly spinTicks: number;
  readonly spinInterval: number;
  readonly spinSpeedRadPerSec: number;
  elapsedTicks: number;
  spinHitCounter: number;
  spinHitsDone: number;
  phase: 'hold' | 'spin';
  orbs: AsuraBudongOrb[];
  capturedIds: Set<number>;
  /** 每只被捕获怪物在明王珠旋转弹道上的轨道角（绝不拉向中心，只在旋转弹道上浮空） */
  capturedAngles: Map<number, number>;
}

/** 脱手波浪 / 区域脉冲物理碰撞模式（确保判定与视觉波前/爆点 1:1 严密同步，杜绝抢跑出伤或提前冰冻） */
export type AsuraZoneMode = 'instant' | 'wavefront' | 'moving_box' | 'delayed';

/** 脱手波浪 / 区域脉冲事件（地裂、大小冰刃、大小爆炎、修罗邪光斩、扎热、天雷波动剑、降魔杵、一觉、二觉） */
export interface AsuraPulseZone {
  readonly id: number;
  readonly ownerId: number;
  readonly skillId: string;
  readonly facing: 1 | -1;
  readonly originX: number;
  readonly originY: number;
  readonly reach: number;
  readonly depth: number;
  readonly totalPulses: number;
  readonly intervalTicks: number;
  readonly radius?: number;
  readonly depthRatio?: number;
  /** 满蓄/柔化修罗邪光斩标记 */
  readonly fullCharged?: boolean;
  /** 物理同步模式：instant 瞬时领域 | wavefront 推进波前 | moving_box 移动实体窗口 | delayed 精确时刻表爆破 */
  readonly mode: AsuraZoneMode;
  /** wavefront / moving_box：从 originX 推满 reach 的总 tick 数（与视觉动画同源） */
  readonly travelTicks?: number;
  /** wavefront：波前推至终点后的留存 tick（保证远端怪吃满多段） */
  readonly lingerTicks?: number;
  /** wavefront：波前有效活性带宽度（px） */
  readonly waveBand?: number;
  /** moving_box：移动实体碰撞半宽（px）与起点偏移（px） */
  readonly boxHalfW?: number;
  readonly startOffset?: number;
  /** wavefront：是否为前宽后窄扇形（地裂·波动剑专用） */
  readonly fanShape?: boolean;
  /** wavefront / moving_box：单目标多段命中最小间隔 tick */
  readonly perTargetIntervalTicks?: number;
  /** delayed：每段伤害精确触发的 elapsedTicks 时刻表（严格对齐视觉触地/引爆毫秒帧） */
  readonly scheduleTicks?: readonly number[];
  /** wavefront / moving_box：按目标独立追踪命中次数与上次受击 tick */
  readonly targetHits: Map<number, { count: number; lastTick: number }>;
  elapsedTicks: number;
  pulsesDone: number;
  counter: number;
  /** 固定中心圆（如扎热 / 降魔杵砸击 / 二觉 / 暗天开眼）；否则沿 facing 向前推进 */
  readonly centered?: boolean;
  /** 扎热捕获并牢牢固定在原地的怪物 ID 集合（表现层为每只怪物套上白色圆圈） */
  boundTargetIds?: Set<number>;
}

/** 刀魂之卡赞红阵实时光环区域 */
export interface AsuraKazanZone {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly depthRatio: number;
  remainingTicks: number;
  totalTicks: number;
}

/** 表现层一次性特效广播事件 */
export interface AsuraFxEvent {
  readonly seq: number;
  readonly tick: number;
  readonly kind:
    | 'xieguang_wave'
    | 'guiyin_explode'
    | 'budong_explode'
    | 'tianlei_nuke'
    | 'jiangmo_auto_bolt'
    | 'jiangmo_slam'
    | 'leishen_bolt'
    | 'antian_open'
    | 'antian_finisher'
    | 'antian_wheel'
    | 'leishen_verdict'
    | 'soft_cancel'
    | 'bodong_baofa'
    | 'zhare_pulse'
    | 'wushuang_vortex';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly facing: 1 | -1;
  readonly radius?: number;
  readonly reach?: number;
  readonly depth?: number;
  readonly fullCharged?: boolean;
  /** 不动明王阵原地直接爆炸时的全部明王珠坐标列表 */
  readonly orbPoints?: readonly { x: number; y: number; z: number }[];
}

export interface AsuraTripleComboState {
  readonly skillId: string;
  readonly slot: number;
  stage: number;
  readonly maxStages: number;
  readonly cooldownTicks: number;
  windowTicks: number;
  dirY: -1 | 0 | 1;
  dashing: boolean;
}

export interface AsuraProfile {
  /** 当前激活的异界套特殊词条 ID 集合（如 keyin_9 / zhare_mark / guiyin_interval / budong_cast / xiuluo_3 / xiuluo_6） */
  specialIds: ReadonlySet<string>;
  /** 波动刻印自动生成计时器 */
  markAutoTimer: number;
  /** 雷神之息周期性天雷落雷计时器 */
  leishenBoltTimer: number;
  /** 天雷·降魔杵进图常驻雷云自动攻击计时器 */
  jiangmoAutoTimer: number;
  /** 杀意波动贴身灼感计时器 */
  shayiPulseTimer: number;
  /** 一觉暗天波动眼开启帧与二段开眼就绪状态 */
  antianOpenTick: number;
  antianFinisherReady: boolean;
  /** 当前技能是否为柔化瞬发满蓄修罗邪光斩 */
  pendingFullXieguang: boolean;
  /** 最近一次柔化取消 tick（供 GameScene 播放蓝紫残影） */
  lastSoftCancelTick: number;
  /** 活跃鬼印珠列表 */
  guiyinOrbs: AsuraGuiyinOrb[];
  /** 当前正在引导的旧版不动明王阵 */
  activeBudong: AsuraBudongState | null;
  /** 当前脱手多段波/法阵（大小冰、大小火、修罗邪光斩、扎热、天雷波动剑、二觉等） */
  pulseZones: AsuraPulseZone[];
  /** 当前刀魂之卡赞红阵 */
  kazanZone: AsuraKazanZone | null;
  /** 表现层事件队列（单调递增 seq，表现层按 lastSeq 消费，零遗漏） */
  fxEvents: AsuraFxEvent[];
  /** 当前帧正在观察的施放 */
  watchedCast: { skillId: string; cast: ActiveCast } | null;
  /** 用于技能伤害公式的临时刻印消耗上下文（鬼印珠 / 不动明王阵按消耗刻印数缩放） */
  activeMarkScale: number;
}

export function createAsuraProfile(specialIds: ReadonlySet<string> = new Set()): AsuraProfile {
  return {
    specialIds,
    markAutoTimer: 0,
    leishenBoltTimer: 0,
    jiangmoAutoTimer: 0,
    shayiPulseTimer: 0,
    antianOpenTick: -999,
    antianFinisherReady: false,
    pendingFullXieguang: false,
    lastSoftCancelTick: -1,
    guiyinOrbs: [],
    activeBudong: null,
    pulseZones: [],
    kazanZone: null,
    fxEvents: [],
    watchedCast: null,
    activeMarkScale: 1,
  };
}

/** 读取实体当前波动刻印上限（默认 5，大地之裂波 9 件 +2 = 7） */
export function maxMarksOf(profile: AsuraProfile): number {
  return ASURA_NUMBERS.marks.baseMax + (profile.specialIds.has('keyin_9') ? ASURA_NUMBERS.marks.dadi9MaxAdd : 0);
}

/** 当前刻印层数（0..7） */
export function currentMarksOf(entity: CombatEntity): number {
  return entity.buffs.stacksOf(AS_BUFF.mark);
}

/** 鬼印珠专用刻印缩放：有刻印即可释放，1 印 = 1.0×，每多 1 个刻印 +20% 伤害（5 印 = 1.8×，大地 7 印 = 2.2×） */
export function guiyinMarkScaleOf(marks: number): number {
  const clamped = Math.max(1, Math.min(7, Math.floor(marks)));
  return 1 + (clamped - 1) * ASURA_NUMBERS.guiyin.perExtraMarkBonus;
}

/** 按消耗刻印数换算不动明王阵伤害系数（5 印 = 1.00，0 印 = 0.45，7 印 = 1.22） */
export function markDamageScaleOf(marks: number): number {
  const clamped = Math.max(0, Math.min(7, marks));
  return ASURA_NUMBERS.marks.scaleBase + clamped * ASURA_NUMBERS.marks.scalePerMark;
}

/** 汇总阿修罗动态 Buff 属性层（波动刻印智力 / 刀魂之卡赞智+力 / 挫折意志智力 / 板甲专精兜底） */
export function asuraDynamicLayer(entity: CombatEntity, includePlateFallback = false): StatLayer {
  let intAdd = 0;
  let strAdd = 0;
  for (const buff of entity.buffs.all()) {
    const extra = ASURA_BUFF_EXTRAS[buff.defId];
    if (!extra) continue;
    if (extra.intAdd) intAdd += extra.intAdd * buff.stacks;
    if (extra.strAdd) strAdd += extra.strAdd * buff.stacks;
  }
  const base: StatLayer = {
    ...(intAdd ? { int: intAdd } : {}),
    ...(strAdd ? { str: strAdd } : {}),
  };
  return includePlateFallback ? addLayers(ASURA_PASSIVE_LAYER, base) : base;
}

export function asuraPanelOf(
  entity: CombatEntity,
  effects: AggregatedEffects,
  extraLayer: StatLayer,
  antiMagicThreshold?: number,
): StatPanel {
  if (!entity.block) {
    return computePanel(
      {
        level: entity.level,
        base: { int: 1000, independent: 1000 },
        equipment: {},
        buff: extraLayer,
        weaponElement: 'light',
      },
      { antiMagicThreshold },
    );
  }
  const buffLayer = addLayers(
    entity.block.buff,
    extraLayer,
    {
      ...(effects.atkAdd ? { atk: effects.atkAdd } : {}),
      ...(effects.critAdd ? { pcrit: effects.critAdd, mcrit: effects.critAdd } : {}),
      ...(effects.speedPct ? { aspd: effects.speedPct, mspd: effects.speedPct, cast: effects.speedPct } : {}),
    },
  );
  const block = withLayer(entity.block, 'buff', buffLayer);
  return computePanel(block, { antiMagicThreshold });
}

export function asuraSpeedBonusPct(entity: CombatEntity, buffs: ReadonlyMap<string, BuffDef>): number {
  return entity.buffs.aggregate(buffs).speedPct;
}

export function isAsuraSoftCancelSource(skillId: string): boolean {
  const base = asuraBaseSkillId(skillId);
  return ASURA_NUMBERS.xieguang.softCancelSources.includes(base);
}

/** 一觉变身期间基础技能与变体的双向映射 */
export const EYE_VARIANT_MAP: Readonly<Record<string, string>> = Object.freeze({
  [AS.dilie]: AS.dilieEye,
  [AS.bingren]: AS.bingrenEye,
  [AS.baoyan]: AS.baoyanEye,
});
