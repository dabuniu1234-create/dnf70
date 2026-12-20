/**
 * 阿修罗（大暗黑天 → 天帝）· 角色数据表（2026-12-19 完整重构版）。
 *
 * 定位：中短距离 CD 技能流魔法固伤法师（主智力、板甲、全技能由二觉被动「雷神之息」自带光属性）。
 *
 * 核心设计口径：
 * - 技能 ID 全面对齐 src/data/equipment/sets-otherverse.ts（黑山流波 / 暗影之怒 / 虚空之怒波 / 终结之波动 / 大地之裂波 3/6/9 件全实战生效）；
 * - 常驻机制（进图自动开启，免手动开 Buff）：波动刻印（自动生成，默认上限 5 印，大地 9 升至 7 印）、杀意波动、
 *   雷神之息（全技能附光属性 + 感电 + 周期性天雷落雷）、天雷·降魔杵暗蓝雷云（全程自动劈雷，不受主动巨剑影响）；
 * - 刻印生成：地裂·波动剑不叠刻印；冰刃(+1) / 爆炎(+1) / 修罗邪光斩(+1) / 波动爆发(+2) / 扎热(大地 3 件 +1)；
 * - 绝对感知柔化：释放地裂 / 大小冰刃 / 大小爆炎期间按修罗邪光斩（G），可柔化中断并瞬发满蓄气修罗邪光斩；
 * - 14 格默认键位：X 普攻 / A 地裂 / S 后跳 / D 小冰刃 / F 小爆炎 / G 修罗邪光斩 / H 大爆炎 /
 *   Q 三段斩 / W 波动爆发 / E 天雷·波动剑 / R 扎热 / T 不动明王阵 / Y 二觉雷神降世 / 左Ctrl 鬼印珠；
 * - 3 组手搓指令：→+Space 刀魂之卡赞（红阵）/ ←+→+Space 一觉暗天波动眼（再按开眼终结）/ ↓+Space 降魔杵主动巨剑砸爆（前 4 身位，CD 40s）；
 * - 数值定标：70 级 0 增幅毕业面板（INT 2360 / 独立 1450 / 光强 60 / 无 Buff / 暴击 0）打 70 级 20,000 防 Boss（HP 10,000），
 *   15 项核心输出全套 = 4,000 伤害（40.00%），其中 E 天雷·波动剑精准对标狂战士浴血之怒（620 伤害 = 6.20%）。
 *
 * 本文件纯数据：不得 import Phaser，也不得访问浏览器 API（src/sim/purity.test.ts 守护）。
 */

import { SLOT_COUNT, type SkillDef, type SkillSlots } from '../../sim/combat/skills';
import type { BuffDef } from '../../sim/core/buffs';
import { addLayers, defineLayer, withLayer } from '../../sim/stats/block';
import { entityStatsFromBlock } from '../../sim/stats/panel';
import type { GraduationTemplate } from '../../sim/stats/growth';
import type { StatBlock, StatLayer } from '../../sim/stats/types';
import { GRADUATION_BLOCKS, GRADUATION_TEMPLATES } from '../panels';
import type { CharacterBaseStats, CharacterDef } from './index';

const S = 60;

/** 端游逻辑视野宽度（960px，与 src/phaser/pixel/stage.ts GAMEPLAY_TARGET_WIDTH 1:1 对齐） */
export const ASURA_SCREEN_W = 960;
/** 全 Y 轴纵深判定宽度（房间纵深 206px，半深 230 > 206 确保任意 Y 站位均可覆盖整条走廊） */
export const ASURA_FULL_Y_DEPTH = 460;
/** 人物 1 个身位宽度（px） */
export const ASURA_BODY_STEP = 60;

// ---------------------------------------------------------------------------
// 技能 ID 常量（与 sets-otherverse.ts 拼音 ID 100% 对齐）
// ---------------------------------------------------------------------------

export const AS = {
  // 普攻三段
  basic1: 'as_basic_1',
  basic2: 'as_basic_2',
  basic3: 'as_basic_3',
  // 鬼剑士通用主动
  backstep: 'as_backstep',
  triple: 'as_triple',
  kazan: 'as_kazan',
  // 核心主动（快捷栏 + 手搓 + 页外兼容）
  dilie: 'as_dilie',
  bingren: 'as_bingren',
  baoyan: 'as_baoyan',
  xieguang: 'as_xieguang',
  xiuluoXieguang: 'as_xiuluo_xieguang',
  jiyan: 'as_jiyan',
  jibing: 'as_jibing',
  bodongBaofa: 'as_bodong_baofa',
  tianleiBodong: 'as_tianlei_bodong',
  xieguangBodong: 'as_xieguang_bodong',
  wushuang: 'as_wushuang',
  budong: 'as_budong',
  guiyin: 'as_guiyin',
  antian: 'as_antian',
  tianleiJiangmo: 'as_tianlei_jiangmo',
  leishenJiangshi: 'as_leishen_jiangshi',
  // 一觉变身期间形态变体（地裂→光翼 / 冰刃→天照 / 爆炎→闪枪）
  dilieEye: 'as_dilie_eye',
  bingrenEye: 'as_bingren_eye',
  baoyanEye: 'as_baoyan_eye',
  // 常驻 Buff / 被动 ID
  bodongKeyin: 'as_bodong_keyin',
  shayi: 'as_shayi',
  jueduiGanzhi: 'as_juedui_ganzhi',
  cuozhe: 'as_cuozhe',
  xinyan: 'as_xinyan',
  leishenZhixi: 'as_leishen_zhixi',
  banjia: 'as_banjia',
} as const;

export const AS_BUFF = {
  /** 波动刻印（每层提高智力/暴击/释放，上限 5，大地 9 升至 7） */
  mark: 'as_bodong_keyin',
  /** 杀意波动（进图常驻光环：魔暴 + 技攻 + 贴身波动灼感） */
  shayi: 'as_shayi',
  /** 暗天波动眼（一觉 30s 变身领域） */
  antian: 'as_antian',
  /** 天雷·降魔杵（进图常驻暗蓝雷云自动攻击） */
  jiangmoCloud: 'as_jiangmo_cloud',
  /** 刀魂之卡赞（红阵增益：智力 + 力量） */
  kazan: 'as_kazan',
  /** 挫折意志（施放波动技/受击叠层加智力） */
  cuozhe: 'as_cuozhe_stack',
  /** 敌方异常：感电（雷神之息全技能附加） */
  shock: 'as_shock',
  /** 敌方异常：冰冻（大小冰刃附加，爆炎破冰增伤） */
  freeze: 'as_freeze',
  /** 敌方异常：灼伤（大小爆炎附加，持续灼烧 DOT） */
  burn: 'as_burn',
  /** 敌方异常：失明（暗天波动眼领域附加） */
  blind: 'as_blind',
} as const;

/**
 * 规则层与表现层 1:1 同源几何/数值常数（修改范围必同时生效判定与特效，杜绝视觉打中却丢伤）。
 */
export const ASURA_NUMBERS = Object.freeze({
  /** 波动刻印系统 */
  marks: {
    baseMax: 5,
    dadi9MaxAdd: 2,
    autoIntervalTicks: 5 * S,
    dadi9IntervalScale: 0.7,
    intPerStack: 42,
    critPerStack: 1.5,
    damagePctPerStack: 3,
    /** 鬼印珠 / 不动明王阵 5 印为 1.0 基准；0 印保底 0.45，每印 +0.11（7 印 = 1.22 + 7 珠多段质变） */
    scaleBase: 0.45,
    scalePerMark: 0.11,
  },
  /** 雷神之息（二觉被动）：全技能光属性 + 感电 + 周期落雷 */
  leishen: {
    shockBonusPct: 8,
    boltIntervalTicks: Math.round(2.5 * S),
    boltFlat: 2.2,
    boltRadius: 72,
  },
  /** 地裂·波动剑：短 CD 无霸体起手，前方 2.5×1.5 身位扇形波动剑气，命中击倒或击退 1 个身位 */
  dilie: {
    reach: 155, // ≈ 2.5 个人物身位 (2.5 × 60 = 150)
    depth: 95, // ≈ 1.5 个人物身位 (1.5 × 60 = 90)
    knockback: ASURA_BODY_STEP, // 60px = 1 个身位
    knockdownTicks: 42,
    launchHeight: 16,
    travelTicks: 14, // ~233ms 扇形波前推出
    lingerTicks: 10,
    hits: 2,
    hitIntervalTicks: 4,
    hitFlat: 6.3026, // 2 段合 ~100
  },
  /** 修罗邪光斩：取消蓄力直接满大小发射（X 0.8 屏 / Y 全覆盖 / 0.5× 慢推）；柔化触发自地裂/大小冰刃/大小爆炎 */
  xieguang: {
    chargeFullTicks: 30,
    unChargedReach: 340,
    unChargedDepth: 110,
    /** 满蓄修罗邪光斩：X 轴 0.8 屏 (768px)，Y 轴全覆盖，飞行速度放慢一倍 */
    fullReach: Math.round(ASURA_SCREEN_W * 0.8), // 768
    fullDepth: ASURA_FULL_Y_DEPTH, // 460
    unChargedHits: 3,
    fullHits: 5,
    unChargedIntervalTicks: 8,
    fullIntervalTicks: 20,
    /** 移动碰撞窗与视觉 1840ms 慢推 1:1 同步 */
    fullTravelTicks: 110, // 1833ms
    boxHalfW: 115,
    perTargetIntervalTicks: 6,
    unChargedHitFlat: 5.8824, // 3段合 ~140
    fullHitFlat: 6.3026, // 5段合 ~250
    softCancelSources: [AS.dilie, AS.bingren, AS.jibing, AS.baoyan, AS.jiyan] as readonly string[],
  },
  /** 大小冰刃：小冰长 3/4 屏 (720px) 无缝渐进（1.25s 波前推进）；大冰保持 0.8 屏 (768px) */
  ice: {
    length: Math.round(ASURA_SCREEN_W * 0.8), // 768（大冰与一觉闪击）
    smallLength: Math.round(ASURA_SCREEN_W * 0.75), // 720（小冰：从人物到结束正好屏幕 3/4）
    smallDepth: 112,
    bigDepth: 176,
    smallTravelTicks: 75, // 1.25s 逐根推进（24 根 × 52ms）
    smallLingerTicks: 34, // 冰柱留存窗口确保末端怪吃满 5 段
    smallPerTargetInterval: 6,
    bigTravelTicks: 24, // 400ms 楔形推进
    bigLingerTicks: 30,
    bigPerTargetInterval: 4,
    smallHits: 5,
    smallHitFlat: 4.5378, // 5段合 ~180
    bigHits: 7,
    bigHitFlat: 5.2221, // 7段合 ~290
  },
  /** 大小爆炎：技能长度 0.5 个屏幕 (480px)；小火 600ms 推进对齐端游原版 GIF，大火三幕核爆对齐 1637133373 GIF */
  fire: {
    length: Math.round(ASURA_SCREEN_W * 0.5), // 480
    smallDepth: 120,
    bigDepth: 184,
    smallTravelTicks: 36, // 600ms 推进（对标 1747964848336.jpg 原版 780ms→1380ms）
    smallLingerTicks: 34,
    smallPerTargetInterval: 8,
    /** 大火三幕时刻表：第 6 帧挥斩 → 18..74 帧焦黑熔岩裂地 5 段灼烧 → 第 88 帧 (1467ms) 通天火柱核爆！ */
    bigScheduleTicks: [6, 18, 32, 46, 60, 74, 88] as readonly number[],
    vsFreezeBonusPct: 20,
    smallHits: 3,
    smallHitFlat: 8.4034, // 3段合 ~200
    bigImpactFlat: 10.0,
    bigFieldHits: 5,
    bigFieldFlat: 3.6,
    bigExplodeFlat: 11.0757, // 10 + 18 + 11.0757 = 39.0757 → ~310
  },
  /** 鬼印珠：棉花糖白球（放大 0.5 倍），有刻印即可释放，每多 1 印 +20% 伤害；1.5s 攻击 30 段后爆炸 */
  guiyin: {
    speed: 480,
    lifetimeTicks: 120, // 480 px/s × 2s = 960px (1.0 屏)
    radius: 66, // 较原 44px 放大 0.5 倍 (×1.5)
    stickSpeed: 28,
    stickTicks: 90, // 1.5s 粘怪极速连击
    stickHits: 30, // 1.5s 内精准攻击 30 段后爆炸
    stickIntervalTicks: 3, // 90 / 3 = 30 段
    dadi3IntervalTicks: 2, // 大地 3 件进一步提速
    perExtraMarkBonus: 0.2, // 1 印 = 1.0×，每多 1 个刻印 +20%（5 印 = 1.8×，大地 7 印 = 2.2×）
    tickFlat: 0.4, // 30 × 0.40 = 12.0
    explodeFlat: 6.2, // 12.0 + 6.2 = 18.2；5 印 ×1.8 = 32.76 → 精准 ~260
    explodeRadius: 155,
  },
  /** 邪光波动阵（扎热）：释放后人物立马可移动，固定范围内每个怪物（身上套白圈），每 0.5s 受一次伤害 */
  zhare: {
    radius: 230,
    offset: 130,
    depthRatio: 0.65,
    ticks: 180, // 3.0s 固定控怪（6 段 × 0.5s）
    hitInterval: 30, // 每 0.5 秒 (30 tick) 受一次扎热伤害
    hits: 6,
    hitFlat: 5.042, // 6段合 ~240
  },
  /** 不动明王阵（旧版方案）：人物立于大阵正中央，转速加快 50%，0.5s 推掌强控浮空 → 2s 旋转 → 握拳原地直接爆炸 */
  budong: {
    radius: 230, // 与扎热范围完全一致
    offset: 0, // 旧版不动明王阵：人物位于法阵正中央
    depthRatio: 0.65,
    /** 明王珠旋转椭圆弹道与浮空怪物共用 2.5D 纵深压扁比（保证怪物与明王珠 1:1 共轨贴合） */
    orbitDepthRatio: 0.42,
    holdTicks: 30, // 0.5s 强控敌人温和浮空
    spinTicks: 120, // 2.0s 高速旋转（转速加快 50%，12 段每 10 tick 一次）
    spinIntervalTicks: 10,
    spinHits: 12,
    /** 旋转角速度（弧度/秒，较原版 1 圈/秒加快 50% → 2.25 圈/秒） */
    spinSpeedRadPerSec: Math.PI * 4.5,
    /** 温和托浮上限（严格低于全局 140px 硬上限） */
    maxFloatZ: 78,
    spinHitFlat: 2.35, // 12×2.35 = 28.2
    explodeFlat: 20.9599, // 28.2 + 20.9599 = 49.1599 → 5 印精准 390
    /** 原地直接爆炸单颗明王珠爆破半径 */
    orbExplodeRadius: 120,
    /** 虚空 9 件：转速翻倍、总旋转时间缩短至 1.1s、瞬发无僵直 */
    xukong9SpinTicks: 66,
    xukong9SpinIntervalTicks: 6,
  },
  /** 天雷·波动剑（E 键）：CD 25s，范围增加 60% 至 X 0.8 屏 (768px) / Y 全覆盖，1 秒内召唤 4 颗螺旋丸球体立体悬浮并瞬间同时爆炸 */
  tianlei: {
    reach: Math.round(ASURA_SCREEN_W * 0.8), // 768 (+60%)
    depth: ASURA_FULL_Y_DEPTH, // 460
    offset: 320,
    ticks: 54,
    intervalTicks: 16,
    /** 3 段螺旋丸充能连电 + 第 41 tick (683ms) 精准对齐 4 球同时核爆 */
    scheduleTicks: [12, 24, 34, 41] as readonly number[],
    chainHits: 3,
    chainFlat: 10.0,
    nukeFlat: 43.0, // 3 段连电 + 终结核爆（含自身触发感电 +8%）精准 ~620 (6.20% Boss 血)
  },
  /** 天雷·降魔杵：进图默认暗蓝雷云自动落雷 + ↓+Space 巨剑砸中前 4 个身位 (240px) 爆炸，CD 40s */
  jiangmo: {
    autoIntervalTicks: 75, // 每 1.25s 自动劈一次小降魔杵
    autoSearchRadius: 520,
    autoFlat: 3.0,
    autoRadius: 68,
    /** 主动巨剑落点：人物前 4 个身位 = 240px */
    slamOffset: ASURA_BODY_STEP * 4, // 240
    slamRadius: 210,
    slamDepthRatio: 0.72,
    /** 第 14 tick (233ms) 精准对齐降魔杵触地砸击，第 19 tick (317ms) 对齐炽金雷暴大爆炸 */
    slamScheduleTicks: [14, 19] as readonly number[],
    slamImpactFlat: 13.597,
    slamExplodeFlat: 28.0, // 合计 41.597 → 精准 330
  },
  /** 暗天波动眼（一觉）：30s 变身 + 二次按键三幕演出（满屏怒睁 → 750ms 真实裂镜碎屏 → 1320ms 碎屏崩飞核爆） */
  antian: {
    durationTicks: 30 * S,
    finisherMinDelayTicks: 15,
    openRadius: 260,
    openFlat: 7.4202,
    finisherRadius: 620,
    finisherTicks: 84,
    finisherIntervalTicks: 18,
    /** 4 段开眼压制/碎屏震颤 + 第 80 tick (1333ms) 精准对齐碎屏崩飞大核爆 */
    finisherScheduleTicks: [12, 28, 46, 62, 80] as readonly number[],
    finisherBeamFlat: 5.5, // 4×5.5 = 22.0
    finisherBurstFlat: 15.5, // 配合全套完整 3 段普攻与演化期 DOT 精准对齐总套 4,000 定标区间
    eyeVariantBonusPct: 28,
  },
  /** 雷神降世·裁决（二觉，脱手 5.0 秒水墨骨骼完整演出：2.1s 张臂聚怪 → 1.25s 高举抱拳蓄力 → 3.56s 砸地大爆炸） */
  leishenSkill: {
    offset: 180,
    radius: 360,
    depthRatio: 0.8,
    ticks: 270,
    intervalTicks: 45,
    /** 4 段聚怪落雷 + 第 212 tick (3533ms) 双拳触地重砸 + 第 224 tick (3733ms) 裁决全屏光束引爆 */
    scheduleTicks: [42, 72, 102, 132, 212, 224] as readonly number[],
    boltFlat: 5.2, // 4×5.2 = 20.8
    slamFlat: 14.2,
    verdictFlat: 22.9836, // 20.8 + 14.2 + 22.9836 = 57.9836 → 精准 460
  },
  /** 刀魂之卡赞（→+Space 鬼剑士通用红阵） */
  kazan: {
    radius: 210,
    depthRatio: 0.56,
    durationTicks: 20 * S,
    intAdd: 165,
    strAdd: 165,
  },
  /** 杀意波动常驻贴身尖刺波动灼感（范围回调 50% → 155px，透明度同步弱化 50%） */
  shayi: {
    auraRadius: 155,
    pulseIntervalTicks: 45,
    pulseFlat: 1.2,
  },
});

export const ASURA_BASE_STATS: CharacterBaseStats = {
  hp: 1000,
  mp: 520,
  strength: 50,
  intellect: 75,
  vitality: 55,
  spirit: 60,
};

export interface AsuraSkillMeta {
  readonly learnLv: number;
  readonly maxLv: number;
  readonly sp: number;
  readonly priority: 'P0' | 'P1' | 'P2';
}

export const ASURA_SKILL_META: Readonly<Record<string, AsuraSkillMeta>> = {
  [AS.backstep]: { learnLv: 1, maxLv: 1, sp: 0, priority: 'P0' },
  [AS.triple]: { learnLv: 5, maxLv: 20, sp: 15, priority: 'P0' },
  [AS.kazan]: { learnLv: 5, maxLv: 10, sp: 15, priority: 'P0' },
  [AS.dilie]: { learnLv: 15, maxLv: 21, sp: 25, priority: 'P0' },
  [AS.guiyin]: { learnLv: 20, maxLv: 36, sp: 30, priority: 'P0' },
  [AS.xieguang]: { learnLv: 25, maxLv: 33, sp: 30, priority: 'P0' },
  [AS.bodongBaofa]: { learnLv: 25, maxLv: 36, sp: 30, priority: 'P0' },
  [AS.bingren]: { learnLv: 30, maxLv: 33, sp: 30, priority: 'P0' },
  [AS.baoyan]: { learnLv: 35, maxLv: 31, sp: 30, priority: 'P0' },
  [AS.wushuang]: { learnLv: 40, maxLv: 26, sp: 40, priority: 'P1' },
  [AS.xieguangBodong]: { learnLv: 40, maxLv: 23, sp: 40, priority: 'P0' },
  [AS.budong]: { learnLv: 45, maxLv: 21, sp: 50, priority: 'P0' },
  [AS.antian]: { learnLv: 50, maxLv: 13, sp: 100, priority: 'P0' },
  [AS.jibing]: { learnLv: 60, maxLv: 13, sp: 60, priority: 'P1' },
  [AS.jiyan]: { learnLv: 70, maxLv: 8, sp: 70, priority: 'P0' },
  [AS.tianleiBodong]: { learnLv: 75, maxLv: 6, sp: 80, priority: 'P0' },
  [AS.tianleiJiangmo]: { learnLv: 80, maxLv: 3, sp: 100, priority: 'P0' },
  [AS.leishenJiangshi]: { learnLv: 85, maxLv: 1, sp: 500, priority: 'P0' },
};

export interface AsuraPassiveMeta {
  readonly id: string;
  readonly name: string;
  readonly learnLv: number;
  readonly maxLv: number;
  readonly effect: string;
}

export const ASURA_PASSIVES: readonly AsuraPassiveMeta[] = [
  { id: AS.bodongKeyin, name: '波动刻印', learnLv: 15, maxLv: 24, effect: '进图常驻自动生成刻印（上限 5，大地 9 升至 7）；冰刃/爆炎/修罗邪光斩 +1 印、波动爆发 +2 印（地裂不叠印）；鬼印珠与不动明王阵消耗刻印增幅' },
  { id: AS.jueduiGanzhi, name: '绝对感知', learnLv: 18, maxLv: 1, effect: '免疫失明并提高背击回避；释放地裂/大小冰刃/大小爆炎时按 G 可柔化瞬发满蓄气修罗邪光斩' },
  { id: AS.cuozhe, name: '挫折意志', learnLv: 17, maxLv: 21, effect: '受击或施放波动技叠加智力（最高 5 层）' },
  { id: AS.shayi, name: '杀意波动', learnLv: 30, maxLv: 24, effect: '进图常驻波动气场：魔暴 +15%、技攻 +12%，周身持续造成波动灼感' },
  { id: AS.xinyan, name: '心眼', learnLv: 48, maxLv: 13, effect: '回避与暴击提升，强化暗天波动眼与满蓄力修罗邪光斩' },
  { id: AS.leishenZhixi, name: '雷神之息', learnLv: 75, maxLv: 1, effect: '二觉被动：全技能自带光属性并附加感电，对感电目标周期性降下天雷补伤' },
  { id: AS.banjia, name: '阿修罗板甲专精', learnLv: 18, maxLv: 1, effect: '板甲精通：智力 +60、施放速度 +15%、HP/MP 提升' },
];

export interface AsuraBuffExtra {
  readonly intAdd?: number;
  readonly strAdd?: number;
  readonly critAdd?: number;
  readonly damagePct?: number;
}

export const ASURA_BUFF_EXTRAS: Readonly<Record<string, AsuraBuffExtra>> = {
  [AS_BUFF.mark]: { intAdd: ASURA_NUMBERS.marks.intPerStack },
  [AS_BUFF.kazan]: { intAdd: ASURA_NUMBERS.kazan.intAdd, strAdd: ASURA_NUMBERS.kazan.strAdd },
  [AS_BUFF.cuozhe]: { intAdd: 48 },
};

export const ASURA_BUFFS: readonly BuffDef[] = [
  {
    id: AS_BUFF.mark,
    name: '波动刻印',
    durationTicks: 0,
    maxStacks: 7,
    stackMode: 'stack',
    effects: { critAdd: ASURA_NUMBERS.marks.critPerStack, damagePct: ASURA_NUMBERS.marks.damagePctPerStack },
    source: '阿修罗核心常驻刻印（常规上限 5，大地之裂波 9 件升至 7）',
  },
  {
    id: AS_BUFF.shayi,
    name: '杀意波动',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { critAdd: 15, damagePct: 12 },
    source: '阿修罗常驻波动气场：魔暴 +15%、技攻 +12%（进图永久生效）',
  },
  {
    id: AS_BUFF.jiangmoCloud,
    name: '天雷·降魔杵（雷云）',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '进图默认开启的暗蓝雷云：全程自动劈雷攻击，不受主动 ↓+Space 巨剑砸击影响',
  },
  {
    id: AS_BUFF.antian,
    name: '暗天波动眼',
    durationTicks: ASURA_NUMBERS.antian.durationTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: 18, speedPct: 16, critAdd: 12 },
    source: '一觉暗天波动眼（30s 变身领域：平 X/地裂/小冰刃/小爆炎形态蜕变；再次 ←+→+Space 满屏蓝瞳开眼爆炸）',
  },
  {
    id: AS_BUFF.kazan,
    name: '刀魂之卡赞',
    durationTicks: ASURA_NUMBERS.kazan.durationTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '鬼剑士通用红阵（→+Space 释放，绯红符文大圈，智力/力量 +165）',
  },
  {
    id: AS_BUFF.cuozhe,
    name: '挫折意志',
    durationTicks: 20 * S,
    maxStacks: 5,
    stackMode: 'stack',
    effects: {},
    source: '挫折意志叠层（每层智力 +48，上限 5 层）',
  },
  {
    id: AS_BUFF.shock,
    name: '感电',
    durationTicks: 5 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 60,
    dotDamage: 12,
    source: '雷神之息全技能附加感电（受击增伤 +8%，并触发周期性垂直天雷）',
  },
  {
    id: AS_BUFF.freeze,
    name: '冰冻',
    durationTicks: Math.round(2.5 * S),
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true },
    source: '大小冰刃附加冰冻（定身 2.5s；爆炎命中冰冻目标触发 +20% 破冰增伤）',
  },
  {
    id: AS_BUFF.burn,
    name: '灼伤',
    durationTicks: 4 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 40,
    dotDamage: 14,
    source: '大小爆炎附加灼伤（4s 持续灼烧 DOT）',
  },
  {
    id: AS_BUFF.blind,
    name: '失明',
    durationTicks: 5 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '暗天波动眼领域附加失明',
  },
];

/** 阿修罗常驻板甲专精层（对齐狂战士 BERSERKER_PASSIVE_LAYER：INT +60，基准 INT = 2360） */
export const ASURA_PASSIVE_LAYER: StatLayer = defineLayer({
  int: 60,
  cast: 15,
  evade: 10,
});

/** 兼容旧调用名（GameScene 若不走 AsuraCombatWorld 时的兜底层） */
export function asuraPassiveLayer(): StatLayer {
  return ASURA_PASSIVE_LAYER;
}

/** 天帝基准分层属性源（70 级毕业模板 + 板甲专精层：INT 2360 / 独立 1450 / 光强 60） */
export const ASURA_BLOCK: StatBlock = withLayer(
  GRADUATION_BLOCKS.asura,
  'buff',
  addLayers(GRADUATION_BLOCKS.asura.buff, ASURA_PASSIVE_LAYER),
);

// ---------------------------------------------------------------------------
// 技能定义表（Boss 10,000 血 40.00% 精准定标；每 1 flat ≈ 7.9333 伤害）
// ---------------------------------------------------------------------------

export const ASURA_SKILLS: readonly SkillDef[] = [
  // —— 普攻三段（波动斩，合计 ~90 伤害 = 0.90%） ——
  {
    id: AS.basic1,
    name: '波动斩·一式',
    type: 'melee',
    scaleWithAspd: true,
    frame: { startup: 4, active: 3, recovery: 12, cancelFrom: 4, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 12, frames: 4 },
    hit: { damageFlat: 3.0, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 10 },
    range: { reach: 82, depth: 56, z0: 0, z1: 72 },
    comboNext: AS.basic2,
    airOk: true,
    source: '阿修罗波动剑气普攻一段（全技能光属性）',
  },
  {
    id: AS.basic2,
    name: '波动斩·二式',
    type: 'melee',
    scaleWithAspd: true,
    frame: { startup: 4, active: 3, recovery: 12, cancelFrom: 4, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 12, frames: 4 },
    hit: { damageFlat: 3.4, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 12 },
    range: { reach: 86, depth: 58, z0: 0, z1: 72 },
    comboNext: AS.basic3,
    airOk: true,
    source: '阿修罗波动剑气普攻二段',
  },
  {
    id: AS.basic3,
    name: '波动斩·三式',
    type: 'melee',
    scaleWithAspd: true,
    frame: { startup: 5, active: 4, recovery: 13, cancelFrom: 9, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damageFlat: 4.9446, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 4, hitstunTicks: 18, knockbackDistance: 44, launchHeight: 42 },
    range: { reach: 104, depth: 64, z0: 0, z1: 78 },
    airOk: true,
    source: '阿修罗波动剑气普攻三段（一觉期间进化为长距波动刺枪）',
  },

  // —— 鬼剑士通用主动 ——
  {
    id: AS.backstep,
    name: '后跳',
    type: 'dash',
    frame: { startup: 2, active: 21, recovery: 9, cancelFrom: 25, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: -90, frames: 22, hopTicks: 23 },
    invulnerableTicks: 16,
    source: '鬼剑士通用后跳（S 键，真实抛物线后移 90px + 起跳无敌）',
  },
  {
    id: AS.triple,
    name: '三段斩',
    type: 'dash',
    scaleWithAspd: true,
    frame: { startup: 3, active: 6, recovery: 9, cancelFrom: 11, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 4 * S,
    mpCost: 20,
    dash: { distance: 128, frames: 12 },
    hit: { damageFlat: 2.521, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 2, hitstunTicks: 16, knockbackDistance: 18 },
    range: { reach: 96, depth: 62, z0: 0, z1: 78 },
    source: '鬼剑士通用三段斩（Q 键，3 段可控方向前冲斩击，合 ~60 伤害）',
  },
  {
    id: AS.kazan,
    name: '刀魂之卡赞',
    type: 'buff',
    frame: { startup: 7, active: 3, recovery: 10, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 20 * S,
    mpCost: 30,
    selfBuffId: AS_BUFF.kazan,
    source: '鬼剑士通用红阵（→+Space 释放，地面展开绯红古代符文大圆阵，智力/力量 +165，持续 20s）',
  },

  // —— 下排快捷栏 A S D F G H ——
  // A: 地裂·波动剑（3s 无霸体短 CD 起手，不叠刻印，X 2.5 身位 155px / Y 1.5 身位 95px 扇形，击倒或击退 1 身位，2 段合 ~100 伤害）
  {
    id: AS.dilie,
    name: '地裂·波动剑',
    type: 'area',
    frame: { startup: 5, active: 4, recovery: 11, hits: 2, hitInterval: 4, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 3 * S,
    mpCost: 18,
    hit: {
      damageFlat: ASURA_NUMBERS.dilie.hitFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'light',
      hitstopTicks: 3,
      hitstunTicks: 20,
      knockbackDistance: ASURA_NUMBERS.dilie.knockback,
      launchHeight: ASURA_NUMBERS.dilie.launchHeight,
      knockdownTicks: ASURA_NUMBERS.dilie.knockdownTicks,
      debuffId: AS_BUFF.shock,
    },
    range: { reach: ASURA_NUMBERS.dilie.reach, depth: ASURA_NUMBERS.dilie.depth, z0: 0, z1: 80 },
    source: '地裂·波动剑（CD 3s 无霸体起手，前方 2.5×1.5 身位扇形波动剑气，命中击倒或击退 1 身位，不叠刻印，可柔化邪光斩；一觉变「光翼」）',
  },
  // D: 冰刃·波动剑（小冰刃，5s，+1 印，长 0.8 屏 = 768px，冰+光，5 段合 ~180 伤害 = 1.80%）
  {
    id: AS.bingren,
    name: '冰刃·波动剑',
    type: 'area',
    frame: { startup: 6, active: 4, recovery: 12, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 5 * S,
    mpCost: 32,
    hit: { damageFlat: ASURA_NUMBERS.ice.smallHitFlat, damageType: 'fixed', fixedScale: 'int', elements: ['ice', 'light'], hitstopTicks: 1, hitstunTicks: 18, knockbackDistance: 12, debuffId: AS_BUFF.freeze },
    range: { reach: ASURA_NUMBERS.ice.smallLength, depth: ASURA_NUMBERS.ice.smallDepth, z0: 0, z1: 110 },
    source: '冰刃·波动剑（CD 5s，+1 刻印，长 3/4 屏 720px，26 根无缝推进冰刺 + 冰冻，可柔化瞬发修罗邪光斩；一觉变「穿爪」）',
  },
  // F: 爆炎·波动剑（小爆炎，7s，+1 印，长 0.5 屏 = 480px，火+光，3 段合 ~200 伤害 = 2.00%）
  {
    id: AS.baoyan,
    name: '爆炎·波动剑',
    type: 'area',
    frame: { startup: 7, active: 4, recovery: 13, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 7 * S,
    mpCost: 40,
    hit: { damageFlat: ASURA_NUMBERS.fire.smallHitFlat, damageType: 'fixed', fixedScale: 'int', elements: ['fire', 'light'], hitstopTicks: 3, hitstunTicks: 20, knockbackDistance: 28, launchHeight: 42, debuffId: AS_BUFF.burn },
    range: { reach: ASURA_NUMBERS.fire.length, depth: ASURA_NUMBERS.fire.smallDepth, z0: 0, z1: 120 },
    source: '爆炎·波动剑（CD 7s，+1 刻印，长 0.5 屏 480px，3 段连环火柱 + 灼伤/破冰，可柔化瞬发修罗邪光斩；一觉变「闪枪」）',
  },
  // G: 修罗邪光斩（5s，+1 印，取消蓄力直接满大小发射：X 0.8 屏 768px / Y 全覆盖，0.5× 慢推；仍支持柔化瞬发）
  {
    id: AS.xieguang,
    name: '修罗邪光斩',
    type: 'projectile',
    frame: { startup: 6, active: 4, recovery: 12, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 5 * S,
    mpCost: 36,
    hit: { damageFlat: ASURA_NUMBERS.xieguang.fullHitFlat, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 3, hitstunTicks: 22, knockbackDistance: 36, debuffId: AS_BUFF.shock },
    range: { reach: ASURA_NUMBERS.xieguang.fullReach, depth: ASURA_NUMBERS.xieguang.fullDepth, z0: 0, z1: 130 },
    source: '修罗邪光斩（CD 5s，+1 刻印，无需蓄力直接满大小发射：X 0.8 屏 768px、Y 全覆盖，5 段慢推合 ~250 伤害，支持柔化瞬发）',
  },
  // H: 极炎·裂波剑（大爆炎，20s，长 0.5 屏 = 480px，火+光，巨型火球+火焰地带 7 段合 ~310 伤害 = 3.10%）
  {
    id: AS.jiyan,
    name: '极炎·裂波剑',
    type: 'area',
    frame: { startup: 8, active: 5, recovery: 14, cancelFrom: 13, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 20 * S,
    mpCost: 78,
    superArmorTicks: 24,
    hit: { damageFlat: ASURA_NUMBERS.fire.bigImpactFlat, damageType: 'fixed', fixedScale: 'int', elements: ['fire', 'light'], hitstopTicks: 3, hitstunTicks: 22, knockbackDistance: 20, debuffId: AS_BUFF.burn },
    range: { reach: ASURA_NUMBERS.fire.length, depth: ASURA_NUMBERS.fire.bigDepth, z0: 0, z1: 140 },
    source: '极炎·裂波剑（CD 20s，长 0.5 屏 480px，巨型旋转火球 + 火焰地带持续灼伤，合 ~310 伤害，可柔化瞬发修罗邪光斩）',
  },

  // —— 上排快捷栏 Q W E R T Y ——
  // W: 波动爆发（7s，+2 刻印，霸体周身强击退，合 ~110 伤害 = 1.10%）
  {
    id: AS.bodongBaofa,
    name: '波动爆发',
    type: 'area',
    frame: { startup: 4, active: 4, recovery: 10, cancelFrom: 9, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 7 * S,
    mpCost: 26,
    superArmorTicks: 18,
    area: { radius: 165, ticks: 6, hitInterval: 6, z0: 0, z1: 120, followCaster: true, hitOncePerTarget: true, depthRatio: 0.75 },
    hit: { damageFlat: 13.8656, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 4, hitstunTicks: 22, knockbackDistance: 105, launchHeight: 58, superArmorBreak: 80, debuffId: AS_BUFF.shock },
    range: { reach: 165, depth: 140, z0: 0, z1: 120 },
    source: '波动爆发（CD 7s，霸体周身强击退 + 立即生成 2 颗波动刻印，合 ~110 伤害）',
  },
  // E: 天雷·波动剑（CD 25s，瞬爆模式，X 0.5 屏 480px / Y 全覆盖，对标浴血之怒 ~620 伤害 = 6.20%）
  {
    id: AS.tianleiBodong,
    name: '天雷·波动剑',
    type: 'area',
    frame: { startup: 6, active: 4, recovery: 14, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 25 * S,
    mpCost: 100,
    superArmorTicks: 24,
    hit: { damageFlat: ASURA_NUMBERS.tianlei.nukeFlat, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 5, hitstunTicks: 28, launchHeight: 68, knockbackDistance: 42, superArmorBreak: 150, debuffId: AS_BUFF.shock },
    range: { reach: ASURA_NUMBERS.tianlei.reach, depth: ASURA_NUMBERS.tianlei.depth, z0: 0, z1: 220 },
    source: '天雷·波动剑（CD 25s，瞬爆模式，X 0.5 屏 480px / Y 全覆盖，对标狂战士浴血之怒 ~620 伤害 = 6.20%）',
  },
  // R: 邪光波动阵（扎热，12s，释放后人物立马可移动，脱手青蓝法阵范围同不动，7 段合 ~240 伤害 = 2.40%）
  {
    id: AS.xieguangBodong,
    name: '邪光波动阵',
    type: 'area',
    frame: { startup: 6, active: 3, recovery: 5, cancelFrom: 9, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 12 * S,
    mpCost: 56,
    superArmorTicks: 12,
    hit: { damageFlat: ASURA_NUMBERS.zhare.hitFlat, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 0, hitstunTicks: 26, knockbackDistance: 0, superArmorBreak: 90, debuffId: AS_BUFF.shock },
    range: { reach: ASURA_NUMBERS.zhare.radius * 2, depth: Math.round(ASURA_NUMBERS.zhare.radius * 2 * ASURA_NUMBERS.zhare.depthRatio), z0: 0, z1: 150 },
    source: '邪光波动阵/扎热（CD 12s，释放后人物立马可移动，范围同不动明王阵，脱手 7 段强控震击合 ~240 伤害）',
  },
  // T: 不动明王阵（旧版方案 + 转速加快 50%：0.5s 推掌强控浮空 → 2s 旋转 → 握拳原地直接爆炸，5 印基准 ~390 伤害 = 3.90%）
  {
    id: AS.budong,
    name: '不动明王阵',
    type: 'sustained',
    frame: {
      startup: 6,
      active: ASURA_NUMBERS.budong.holdTicks + ASURA_NUMBERS.budong.spinTicks,
      recovery: 16,
      cancelFrom: ASURA_NUMBERS.budong.holdTicks + ASURA_NUMBERS.budong.spinTicks + 8,
      cancelInto: ['attack', 'skill', 'jump'],
    },
    cooldownTicks: 28 * S,
    mpCost: 95,
    superArmorTicks: ASURA_NUMBERS.budong.holdTicks + ASURA_NUMBERS.budong.spinTicks + 14,
    hit: { damageFlat: ASURA_NUMBERS.budong.explodeFlat, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 5, hitstunTicks: 26, knockbackDistance: 24, launchHeight: 52, superArmorBreak: 140, debuffId: AS_BUFF.shock },
    range: { reach: ASURA_NUMBERS.budong.radius * 2, depth: Math.round(ASURA_NUMBERS.budong.radius * 2 * ASURA_NUMBERS.budong.depthRatio), z0: 0, z1: 180 },
    source: '旧版不动明王阵（CD 28s，0.5s 推掌强控温和浮空 + 2s 加速 50% 旋转 + 握拳原地直接爆炸；大地 9 升至 7 球）',
  },
  // Y: 雷神降世·裁决（二觉，CD 150s 同步狂战士二觉；极速脱手起手后人物立马可自由移动并衔接其他打击，合 ~460 伤害 = 4.60%）
  {
    id: AS.leishenJiangshi,
    name: '雷神降世·裁决',
    type: 'area',
    frame: { startup: 6, active: 2, recovery: 8, cancelFrom: 8, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 150 * S,
    mpCost: 220,
    superArmorTicks: 24,
    invulnerableTicks: 20,
    hit: { damageFlat: ASURA_NUMBERS.leishenSkill.verdictFlat, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 6, hitstunTicks: 30, launchHeight: 74, knockbackDistance: 32, superArmorBreak: 180, debuffId: AS_BUFF.shock },
    range: { reach: ASURA_NUMBERS.leishenSkill.radius * 2, depth: Math.round(ASURA_NUMBERS.leishenSkill.radius * 2 * ASURA_NUMBERS.leishenSkill.depthRatio), z0: 0, z1: 240 },
    source: '二觉雷神降世·裁决（CD 150s 同步狂战士二觉，脱手 4s 演出：水墨雷神降临张臂聚怪 → 抱拳重砸中心引爆，人物释放后可立即自由打击，合 ~460 伤害）',
  },

  // —— 槽 13（左 Ctrl）：鬼印珠（棉花糖白色圆球，空飞 1.0 屏 960px，粘怪 10 段 + 爆裂，5 印基准 ~260 伤害 = 2.60%） ——
  {
    id: AS.guiyin,
    name: '鬼印珠',
    type: 'projectile',
    frame: { startup: 6, active: 4, recovery: 11, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 5 * S,
    mpCost: 30,
    hit: { damageFlat: ASURA_NUMBERS.guiyin.explodeFlat, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 2, hitstunTicks: 18, knockbackDistance: 8, debuffId: AS_BUFF.shock },
    range: { reach: ASURA_SCREEN_W, depth: 96, z0: 0, z1: 110 },
    source: '鬼印珠（左 Ctrl，CD 5s，消耗全部刻印，棉花糖白球空飞 1 屏 960px，命中粘怪高速多段连击再爆炸，5 印基准 ~260 伤害）',
  },

  // —— 手搓指令技能（不占快捷栏） ——
  // ←+→+Space: 暗天波动眼（一觉，50s，30s 变身 + 再次按键全屏幽蓝巨眼开眼终结，合 ~400 伤害 = 4.00%）
  {
    id: AS.antian,
    name: '暗天波动眼',
    type: 'buff',
    frame: { startup: 10, active: 4, recovery: 14, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 50 * S,
    mpCost: 160,
    selfBuffId: AS_BUFF.antian,
    superArmorTicks: 32,
    invulnerableTicks: 20,
    hit: { damageFlat: ASURA_NUMBERS.antian.openFlat, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 4, hitstunTicks: 22, launchHeight: 45, knockbackDistance: 20, superArmorBreak: 120, debuffId: AS_BUFF.blind },
    range: { reach: ASURA_NUMBERS.antian.openRadius * 2, depth: 260, z0: 0, z1: 200 },
    source: '一觉暗天波动眼（←+→+Space 开启 30s 变身，平 X/地裂/小冰/小火形态蜕变；再次 ←+→+Space 满屏蓝瞳开眼爆炸，合 ~400 伤害）',
  },
  // ↓+Space: 天雷·降魔杵主动巨剑砸击（CD 40s，前 4 个身位 = 240px 爆炸高伤，不影响常驻雷云自动攻击，合 ~330 伤害 = 3.30%）
  {
    id: AS.tianleiJiangmo,
    name: '天雷·降魔杵',
    type: 'area',
    frame: { startup: 6, active: 4, recovery: 12, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 40 * S,
    mpCost: 110,
    superArmorTicks: 20,
    hit: { damageFlat: ASURA_NUMBERS.jiangmo.slamExplodeFlat, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 5, hitstunTicks: 26, launchHeight: 62, knockbackDistance: 24, superArmorBreak: 140, debuffId: AS_BUFF.shock },
    range: { reach: ASURA_NUMBERS.jiangmo.slamRadius * 2, depth: Math.round(ASURA_NUMBERS.jiangmo.slamRadius * 2 * ASURA_NUMBERS.jiangmo.slamDepthRatio), z0: 0, z1: 240 },
    source: '天雷·降魔杵（进图常驻雷云自动攻击；↓+Space 召唤巨剑砸中前 4 个身位 240px 后爆炸，CD 40s，合 ~330 伤害）',
  },

  // —— 一觉变身期间三基础技形态变体（地裂→光翼 / 小冰刃→天照 / 小爆炎→闪枪） ——
  {
    id: AS.dilieEye,
    name: '波动眼·光翼',
    type: 'area',
    frame: { startup: 4, active: 4, recovery: 9, hits: 3, hitInterval: 3, cancelFrom: 8, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 2 * S,
    mpCost: 18,
    hit: { damageFlat: 5.5, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 2, hitstunTicks: 18, knockbackDistance: 26, debuffId: AS_BUFF.shock },
    range: { reach: 310, depth: 128, z0: 0, z1: 100 },
    source: '暗天波动眼变身期地裂形态：青白交叉光翼高速连刺',
  },
  {
    id: AS.bingrenEye,
    name: '波动眼·闪击',
    type: 'area',
    frame: { startup: 5, active: 4, recovery: 10, cancelFrom: 9, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 4 * S,
    mpCost: 32,
    hit: { damageFlat: 6.2, damageType: 'fixed', fixedScale: 'int', elements: ['ice', 'light'], hitstopTicks: 2, hitstunTicks: 20, knockbackDistance: 12, debuffId: AS_BUFF.freeze },
    range: { reach: ASURA_NUMBERS.ice.length, depth: 148, z0: 0, z1: 180 },
    source: '暗天波动眼变身期冰刃演变：破土连环冲天刺出 4 道纯白电光锯齿闪击光刃柱',
  },
  {
    id: AS.baoyanEye,
    name: '波动眼·刺枪',
    type: 'area',
    frame: { startup: 5, active: 4, recovery: 10, cancelFrom: 9, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 5 * S,
    mpCost: 40,
    hit: { damageFlat: 10.8, damageType: 'fixed', fixedScale: 'int', elements: ['fire', 'light'], hitstopTicks: 3, hitstunTicks: 20, knockbackDistance: 24, launchHeight: 36, debuffId: AS_BUFF.burn },
    range: { reach: ASURA_NUMBERS.fire.length, depth: 148, z0: 0, z1: 140 },
    source: '暗天波动眼变身期爆炎演变：极速贯穿齐射 5 根纯白电光神兵刺枪',
  },

  // —— 页外兼容技能（保留注册表以完整兼容黑山 9 / 虚空 6，并可在 K 技能窗口拖入快捷栏） ——
  {
    id: AS.jibing,
    name: '极冰·裂波剑',
    type: 'area',
    frame: { startup: 8, active: 5, recovery: 14, cancelFrom: 13, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 17 * S,
    mpCost: 72,
    superArmorTicks: 24,
    hit: { damageFlat: ASURA_NUMBERS.ice.bigHitFlat, damageType: 'fixed', fixedScale: 'int', elements: ['ice', 'light'], hitstopTicks: 2, hitstunTicks: 24, knockbackDistance: 10, debuffId: AS_BUFF.freeze },
    range: { reach: ASURA_NUMBERS.ice.length, depth: ASURA_NUMBERS.ice.bigDepth, z0: 0, z1: 150 },
    source: '极冰·裂波剑（页外兼容，长 0.8 屏 768px，巨型冰山 7 段强冻，可柔化瞬发修罗邪光斩）',
  },
  {
    id: AS.wushuang,
    name: '无双波',
    type: 'area',
    frame: { startup: 7, active: 6, recovery: 14, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 14 * S,
    mpCost: 58,
    superArmorTicks: 28,
    area: { radius: 225, ticks: 24, hitInterval: 8, z0: 0, z1: 130, followCaster: true, depthRatio: 0.72 },
    hit: { damageFlat: 10.9245, damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 3, hitstunTicks: 20, knockbackDistance: 22, superArmorBreak: 100, debuffId: AS_BUFF.shock },
    range: { reach: 225, depth: 170, z0: 0, z1: 130 },
    source: '无双波（页外兼容，霸体聚怪震爆，合 ~260 伤害）',
  },
];

function slotPage(...rest: readonly (string | null)[]): SkillSlots {
  if (rest.length !== SLOT_COUNT) throw new Error(`asura: 技能栏应为 ${SLOT_COUNT} 格，实际 ${rest.length}`);
  if (rest[0] !== AS.basic1) throw new Error('asura: 技能栏第 0 格必须是普通攻击');
  return rest;
}

export const ASURA_BASIC = AS.basic1;

/**
 * 14 格默认技能栏（与用户确认口径 100% 一致）：
 * 0(X) 普攻 | 1(A) 地裂 | 2(S) 后跳 | 3(D) 小冰刃 | 4(F) 小爆炎 | 5(G) 修罗邪光斩 | 6(H) 大爆炎
 * 7(Q) 三段斩 | 8(W) 波动爆发 | 9(E) 天雷·波动剑 | 10(R) 扎热 | 11(T) 不动明王阵 | 12(Y) 二觉 | 13(左Ctrl) 鬼印珠
 */
export const ASURA_SLOTS: SkillSlots = slotPage(
  AS.basic1,
  AS.dilie,
  AS.backstep,
  AS.bingren,
  AS.baoyan,
  AS.xieguang,
  AS.jiyan,
  AS.triple,
  AS.bodongBaofa,
  AS.tianleiBodong,
  AS.xieguangBodong,
  AS.budong,
  AS.leishenJiangshi,
  AS.guiyin,
);

/** 不占快捷栏、通过手搓或进图常驻/K 窗口使用的技能 */
export const ASURA_OFF_PAGE_SKILL_IDS: readonly string[] = [
  AS.kazan,
  AS.antian,
  AS.tianleiJiangmo,
  AS.jibing,
  AS.wushuang,
];

export const ASURA_SKILL_IDS: readonly string[] = [
  AS.basic1,
  AS.basic2,
  AS.basic3,
  ...Object.keys(ASURA_SKILL_META),
  ...ASURA_PASSIVES.map((passive) => passive.id),
];

export interface AsuraDef extends Omit<CharacterDef, 'stub' | 'baseStats'> {
  readonly stub: false;
  readonly baseStats: CharacterBaseStats;
  readonly panel70: GraduationTemplate;
  readonly passiveIds: readonly string[];
}

export const ASURA: AsuraDef = {
  id: 'asura',
  name: '阿修罗',
  title: '鬼剑士（阿修罗）',
  awakening1Name: '大暗黑天',
  awakening2Name: '天帝',
  weapons: ['短剑', '太刀', '巨剑', '钝器', '光剑'],
  armorType: '板甲',
  greybox: { body: 0x6ba8ff, dark: 0x26396b, accent: 0xb896ff },
  baseStats: ASURA_BASE_STATS,
  skillIds: ASURA_SKILL_IDS,
  stub: false,
  panel70: GRADUATION_TEMPLATES.asura,
  passiveIds: ASURA_PASSIVES.map((p) => p.id),
  notes: '中短距离 CD 技能流魔法固伤法师（二觉被动全技能光属性 + 绝对感知柔化修罗邪光斩 + 旧版不动明王阵 + 常驻降魔雷云 + 5 套异界全对齐）。',
};

export const ASURA_TRAINING = {
  name: '阿修罗（天帝·训练场）',
  slots: ASURA_SLOTS,
  stats: entityStatsFromBlock(ASURA_BLOCK),
} as const;
