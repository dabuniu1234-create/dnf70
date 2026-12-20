/**
 * 二觉主动 · 极·神剑术（75 级破空斩·护石 / 80 级瞬斩·护石 / 流星落 / 85 级万剑归宗）。
 *
 * 伤害基准（Boss 10_000 血，白板毕业面板无 Buff 一套 = 36.0%，比狂战士 40% 低 10%）：
 * | 技能 | 定位 | CD | MP | 护石/核心效果 | 目标占比 |
 * | 极·神剑术（破空斩） | 75 级主力 | 20s | 120 | 2 残像脱手三路齐爆，X 轴 +25%（550px），1 秒内完成 30 次高频斩击 | 4.60% |
 * | 极·神剑术（瞬斩） | 80 级主力 | 28s | 140 | 准备 -40%（8 帧），X 轴扩大 1/3（588px）+ 全 Y 轴覆盖，1 秒 30 连斩，命中强制中断后摇自动转身 | 4.80% |
 * | 极·神剑术（流星落） | 控场大技 | 45s | 150 | 佩恩神罗天征飞天悬停无敌控场 + 铺天盖地流星剑雨 | 3.00% |
 * | 万剑归宗 | 85 级二觉 | 180s | 300 | 一段快速开启 30s 背剑浮游态天降流星剑 + 二段全图锁敌吊起万剑穿心终结 | 3.60% |
 */

import type { HitSpec, SkillDef } from '../../combat/skills';
import { SM, independentFlat, perHit, scaledPercent, sec } from './common';

/** 75 级 · 极·神剑术（破空斩 · 护石强化：2 残像脱手三路裂空，X 轴 +25% 至 550px，1 秒内完成 30 次斩击，CD 20s） */
export const SHENKONG_PERCENT = 104;
export const SHENKONG_HITS = 30;
export const SHENKONG_EXPLOSION_INDEPENDENT = 6.4;
export const SM_SHENKONG: SkillDef = {
  id: SM.shenkong,
  name: '极·神剑术（破空斩）',
  type: 'area',
  // 护石脱手化：人物 12 帧挥剑生成 2 个破空斩残像，随即收刀自由行动，前方 3 处空间裂隙 1 秒（60 tick）内脱手连爆 30 段
  frame: { startup: 12, active: 2, recovery: 12, cancelFrom: 20, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(20),
  mpCost: 120,
  charge: { maxTicks: 30, damageBonusPctPerTick: 1.5 },
  superArmorTicks: 32,
  hit: { damagePercent: scaledPercent(SHENKONG_PERCENT), damageType: 'physical', hitstopTicks: 0, hitstunTicks: 18, knockbackDistance: 0, debuffId: SM.bleed },
  // 护石 X 轴攻击范围 +25%（原 440px → 550px：圆心前方 185px、半径 275px → 覆盖 [-90, +460]，纵深 264px）；30×2 = 60 tick = 1.0 秒
  area: { offset: 185, radius: 275, depthRatio: 0.48, ticks: SHENKONG_HITS * 2, hitInterval: 2, z0: 0, z1: 220, followCaster: false },
  source: '75级主力 · 极·神剑术（破空斩·护石）：1 秒 30 段 × 102%（总 3060%，占 Boss 4.60%）；CD 20s，2 残像脱手齐爆，X 轴 +25%，蓄力末段追加爆炸 独立×6.4',
};

/** 破空斩分段：前 29 段零顿帧高频连斩 → 第 30 段终结轻顿帧爆裂 */
export const SM_SHENKONG_PHASES: readonly Partial<HitSpec>[] = [
  ...Array.from({ length: SHENKONG_HITS - 1 }, () => ({ hitstopTicks: 0 })),
  { hitstopTicks: 4 },
];

/** 破空斩蓄力后末段追加的爆炸固伤基准（独立×6.4 → k × 1000） */
export const SHENKONG_EXPLOSION_FLAT = independentFlat(SHENKONG_EXPLOSION_INDEPENDENT);

/** 80 级 · 极·神剑术（瞬斩 · 护石强化：准备 -40%，X 轴 +1/3，全 Y 轴覆盖，1 秒 30 连斩，CD 28s，命中强制中断后摇并自动转身） */
export const SHUNZHAN_SLASH_HITS = 29;
export const SHUNZHAN_SLASH_PERCENT = 93;
export const SHUNZHAN_FINISH_PERCENT = 503;
export const SHUNZHAN_TOTAL_PERCENT = SHUNZHAN_SLASH_PERCENT * SHUNZHAN_SLASH_HITS + SHUNZHAN_FINISH_PERCENT;
export const SHUNZHAN_HITS = SHUNZHAN_SLASH_HITS + 1;
export const SHUNZHAN_DASH_DISTANCE = 348;
export const SM_SHUNZHAN: SkillDef = {
  id: SM.shunzhan,
  name: '极·神剑术（瞬斩）',
  type: 'dash',
  // 护石准备 -40%（8 帧完成 348px 穿背），随后 active(1)+hitInterval(1)=2 tick/段 × 30 段 = 58 tick（严格 ≤ 1.0 秒完成 30 斩）
  frame: { startup: 8, active: 1, recovery: 16, hits: SHUNZHAN_HITS, hitInterval: 1, cancelFrom: 70, cancelInto: ['jump'] },
  cooldownTicks: sec(28),
  mpCost: 140,
  dash: { distance: SHUNZHAN_DASH_DISTANCE, frames: 8 },
  superArmorTicks: 82,
  hit: {
    damagePercent: perHit(scaledPercent(SHUNZHAN_TOTAL_PERCENT), SHUNZHAN_HITS),
    damageType: 'physical',
    hitstopTicks: 0,
    hitstunTicks: 20,
    knockbackDistance: 0,
  },
  // X 轴扩大 1/3（440 → 588px，offset -380 完整覆盖 348px 穿刺路径与前后延伸），Y 轴 depth 440（半深 220px ≥ 全走廊 206px）实现全纵深无死角覆盖
  range: { offset: -380, reach: 588, depth: 440, z0: 0, z1: 220 },
  source: '80级主力 · 极·神剑术（瞬斩·护石）：1 秒 30 段（29×93% + 终结 503% = 3200%，占 Boss 4.80%）；CD 28s，X 轴 +1/3，Y 轴全覆盖，准备 -40%，命中可强制中断后摇自动转身',
};

/** 瞬斩分段：29 段零顿帧极速一闪切割 93% → 第 30 段终结裂空重斩 503%（不打飞，留住目标供回头衔接） */
export const SM_SHUNZHAN_PHASES: readonly Partial<HitSpec>[] = [
  ...Array.from({ length: SHUNZHAN_SLASH_HITS }, () => ({
    damagePercent: scaledPercent(SHUNZHAN_SLASH_PERCENT),
    hitstopTicks: 0,
    hitstunTicks: 20,
    knockbackDistance: 0,
  })),
  {
    damagePercent: scaledPercent(SHUNZHAN_FINISH_PERCENT),
    hitstopTicks: 4,
    hitstunTicks: 26,
    knockbackDistance: 0,
  },
];

/** 流星落（总占 Boss 3.00%：42×25% = 1050% + 独立×(0.85 + 5.20)） */
export const LIUXING_SWORD_PERCENT = 25;
export const LIUXING_SWORD_HITS = 42;
export const LIUXING_JUMP_INDEPENDENT = 0.85;
export const LIUXING_FALL_INDEPENDENT = 5.2;
export const SM_LIUXING: SkillDef = {
  id: SM.liuxing,
  name: '极·神剑术（流星落）',
  type: 'area',
  // 飞天悬停全程（0..145 帧）禁止被 X 普攻或连发打断掉落，第 145 帧落地瞬间同步第 42 段下坠砸地大伤并开放无缝衔接
  frame: { startup: 20, active: 2, recovery: 126, cancelFrom: 146, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: sec(45),
  mpCost: 150,
  area: { radius: 340, ticks: LIUXING_SWORD_HITS * 3, hitInterval: 3, z0: 0, z1: 240, followCaster: true },
  superArmorTicks: 160,
  invulnerableTicks: 160,
  hit: { damagePercent: scaledPercent(LIUXING_SWORD_PERCENT), damageType: 'physical', hitstopTicks: 0, hitstunTicks: 22, knockbackDistance: 0 },
  source: 'S01 极·神剑术（流星落）流星剑 25%×42 + 起跳 独立×0.85 / 下坠 独立×5.20（占 Boss 3.00%；佩恩神罗天征飞天悬停无敌压制控场）',
};

/** 流星落分段：第 1 段追加起跳固伤，末段追加下坠固伤（重顿帧 + 浮空） */
export const SM_LIUXING_PHASES: readonly Partial<HitSpec>[] = [
  { damageFlat: independentFlat(LIUXING_JUMP_INDEPENDENT) },
  ...Array.from({ length: LIUXING_SWORD_HITS - 2 }, () => ({})),
  { damageFlat: independentFlat(LIUXING_FALL_INDEPENDENT), hitstopTicks: 9, launchHeight: 80, knockdownTicks: 42 },
];

/** 万剑归宗（一段本体总 2401%，占 Boss 3.60% + 30s 流星剑雨 + 二段万剑诀额外爆发） */
export const WANJIAN_CHUANYUN_HITS = 3;
export const WANJIAN_CHUANYUN_PERCENT = 133;
export const WANJIAN_YUJIAN_HITS = 6;
export const WANJIAN_YUJIAN_PERCENT = 200;
export const WANJIAN_WANJIUE_HITS = 1;
export const WANJIAN_WANJIUE_PERCENT = 802;
export const WANJIAN_TOTAL_PERCENT = WANJIAN_CHUANYUN_PERCENT * WANJIAN_CHUANYUN_HITS + WANJIAN_YUJIAN_PERCENT * WANJIAN_YUJIAN_HITS + WANJIAN_WANJIUE_PERCENT * WANJIAN_WANJIUE_HITS;
export const WANJIAN_HITS = WANJIAN_CHUANYUN_HITS + WANJIAN_YUJIAN_HITS + WANJIAN_WANJIUE_HITS;
export const SM_WANJIAN: SkillDef = {
  id: SM.wanjian,
  name: '万剑归宗',
  type: 'grab',
  // 一段释放时间减半 50%：总时长 65 帧（~1.0s），干脆利落展翅进入背剑浮游态
  frame: { startup: 8, active: 2, recovery: 10, hits: WANJIAN_HITS, hitInterval: 3, cancelFrom: 56, cancelInto: ['jump'] },
  cooldownTicks: sec(180),
  mpCost: 300,
  superArmorTicks: 70,
  hit: {
    damagePercent: perHit(scaledPercent(WANJIAN_TOTAL_PERCENT), WANJIAN_HITS),
    damageType: 'physical',
    hitstopTicks: 2,
    hitstunTicks: 24,
    knockbackDistance: 0,
    grabTicks: 60,
  },
  range: { offset: -40, reach: 240, depth: 170, z0: 0, z1: 200 },
  source: '85级二觉 · 万剑归宗：穿云刺 133%×3 / 御剑术 200%×6 / 万剑诀 802%（占 Boss 3.60%；一段极速开启 30s 背剑浮游态天降流星剑；二段悬空吊起全图最高阶级目标终结爆炸）',
};

/** 万剑归宗分段：穿云刺 3 × 133%（首段抓取）→ 御剑术 6 × 200% → 万剑诀 802%（浮空） */
export const SM_WANJIAN_PHASES: readonly Partial<HitSpec>[] = [
  ...Array.from({ length: WANJIAN_CHUANYUN_HITS }, (_, index) => ({ damagePercent: scaledPercent(WANJIAN_CHUANYUN_PERCENT), grabTicks: index === 0 ? 48 : 0, launchHeight: 0, knockdownTicks: 0 })),
  ...Array.from({ length: WANJIAN_YUJIAN_HITS }, () => ({ damagePercent: scaledPercent(WANJIAN_YUJIAN_PERCENT), grabTicks: 0, launchHeight: 0, knockdownTicks: 0 })),
  { damagePercent: scaledPercent(WANJIAN_WANJIUE_PERCENT), hitstopTicks: 6, grabTicks: 0, launchHeight: 110, knockdownTicks: 44 },
];

export const SWORDMASTER_SECOND_SKILLS: readonly SkillDef[] = [SM_SHENKONG, SM_SHUNZHAN, SM_LIUXING, SM_WANJIAN];
