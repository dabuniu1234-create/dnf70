/**
 * 二觉主动 · 极·神剑术（S01，高）。
 *
 * | 技能 | CD | MP | 满级 | 段数 |
 * | 极·神剑术（破空斩） | 35s | 120 | LV6 386%，爆炸 独立×5.79；光剑感电 1107 100% 2s；太刀出血 6637 100% 3s；钝器眩晕 100% | 5~7 段 / 范围 → 爆炸；蓄力追加爆炸；短剑吸怪放大爆炸 |
 * | 极·神剑术（流星落）P1 | 45s | 150 | LV3 起跳 独立×1.05，流星剑 35%×42，下坠 独立×6.30 | 多段 / 投射 + 范围；掷剑期间无敌 |
 * | 万剑归宗 | 180s | 300 | LV1 穿云刺 143% / 御剑术 215% / 万剑诀 858% | 多段 / 抓取 + 持续 30s；控场为主；伤害按开启时面板锁定 |
 *
 * 常量为 2026-12-08 重构规格 §2 的文档值（原 1672 + 独立×25.08、449 + 独立×13.46 / 80.75、417 / 626 / 2501 等比缩放而来），
 * 进 HitSpec 时经 scaledPercent / independentFlat 乘 BOSS_HP_SCALE 折算到 Boss 10_000 血口径（见 common.ts）。
 * 破空斩取 ※6 段（文档 5~7），每段 386%；蓄力（chargeBonusPct > 0）时最后一段追加爆炸固伤 独立×5.79（world.ts）。
 * 流星落：以施放者为中心的区域每 2 tick 结算一次，共 42 段 35%；第 1 段追加起跳 独立×1.05、末段追加下坠 独立×6.30。
 * 万剑归宗：穿云刺 ※3 + 御剑术 ※6 + 万剑诀 1 = 10 段，首段抓取、末段浮空；「持续 30s」的剑域无数值，暂不实装。
 */

import type { HitSpec, SkillDef } from '../../combat/skills';
import { SM, independentFlat, perHit, scaledPercent, sec } from './common';

/** 破空斩 */
export const SHENKONG_PERCENT = 386;
export const SHENKONG_HITS = 6;
export const SHENKONG_EXPLOSION_INDEPENDENT = 5.79;
export const SM_SHENKONG: SkillDef = {
  id: SM.shenkong,
  name: '极·神剑术（破空斩）',
  type: 'multi',
  frame: { startup: 14, active: 2, recovery: 32, hits: SHENKONG_HITS, hitInterval: 8, cancelFrom: 70, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(35),
  mpCost: 120,
  charge: { maxTicks: 30, damageBonusPctPerTick: 1.5 },
  superArmorTicks: 105,
  hit: { damagePercent: scaledPercent(SHENKONG_PERCENT), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 18, knockbackDistance: 0, debuffId: SM.bleed },
  range: { offset: -110, reach: 440, depth: 240, z0: 0, z1: 220 },
  source: 'S01 极·神剑术（破空斩）LV6 386%（重构规格 §2 由 1672% 缩放；※6 段；太刀出血 6637 / 3s；蓄力时末段追加爆炸 独立×5.79；官方 ~2.0s 节奏）',
};

/** 破空斩蓄力后末段追加的爆炸固伤基准（独立×5.79 → k × 1000） */
export const SHENKONG_EXPLOSION_FLAT = independentFlat(SHENKONG_EXPLOSION_INDEPENDENT);

/** 流星落 */
export const LIUXING_SWORD_PERCENT = 35;
export const LIUXING_SWORD_HITS = 42;
export const LIUXING_JUMP_INDEPENDENT = 1.05;
export const LIUXING_FALL_INDEPENDENT = 6.3;
export const SM_LIUXING: SkillDef = {
  id: SM.liuxing,
  name: '极·神剑术（流星落）',
  type: 'area',
  // 飞天悬停全程（0..145 帧）禁止被 X 普攻或连发打断掉落，第 146 帧落地瞬间立即开放无缝衔接其他攻击
  frame: { startup: 12, active: 2, recovery: 138, cancelFrom: 146, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: sec(45),
  mpCost: 150,
  area: { radius: 340, ticks: LIUXING_SWORD_HITS * 3, hitInterval: 3, z0: 0, z1: 240, followCaster: true },
  superArmorTicks: 160,
  invulnerableTicks: 160,
  hit: { damagePercent: scaledPercent(LIUXING_SWORD_PERCENT), damageType: 'physical', hitstopTicks: 0, hitstunTicks: 22, knockbackDistance: 0 },
  source: 'S01 极·神剑术（流星落）LV3 流星剑 35%×42（重构规格 §2；快速飞天佩恩神罗天征悬停压制控场 + 铺天盖地流星剑雨 + 迅速落地；空中无敌防打断）',
};

/** 流星落分段：第 1 段追加起跳固伤，末段追加下坠固伤（重顿帧 + 浮空） */
export const SM_LIUXING_PHASES: readonly Partial<HitSpec>[] = [
  { damageFlat: independentFlat(LIUXING_JUMP_INDEPENDENT) },
  ...Array.from({ length: LIUXING_SWORD_HITS - 2 }, () => ({})),
  { damageFlat: independentFlat(LIUXING_FALL_INDEPENDENT), hitstopTicks: 9, launchHeight: 80, knockdownTicks: 42 },
];

/** 万剑归宗 */
export const WANJIAN_CHUANYUN_HITS = 3;
export const WANJIAN_CHUANYUN_PERCENT = 143;
export const WANJIAN_YUJIAN_HITS = 6;
export const WANJIAN_YUJIAN_PERCENT = 215;
export const WANJIAN_WANJIUE_HITS = 1;
export const WANJIAN_WANJIUE_PERCENT = 858;
export const WANJIAN_TOTAL_PERCENT = WANJIAN_CHUANYUN_PERCENT * WANJIAN_CHUANYUN_HITS + WANJIAN_YUJIAN_PERCENT * WANJIAN_YUJIAN_HITS + WANJIAN_WANJIUE_PERCENT * WANJIAN_WANJIUE_HITS;
export const WANJIAN_HITS = WANJIAN_CHUANYUN_HITS + WANJIAN_YUJIAN_HITS + WANJIAN_WANJIUE_HITS;
export const SM_WANJIAN: SkillDef = {
  id: SM.wanjian,
  name: '万剑归宗',
  type: 'grab',
  // 一段释放时间减半 50%：总时长由 129 帧压缩至 65 帧（~1.0s），干脆利落展翅进入背剑浮游态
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
  source: 'S01 万剑归宗 LV1 穿云刺 143% / 御剑术 215% / 万剑诀 858%（重构规格 §2；一段极速开启 30s 背剑浮游态高概率天降流星剑穿插；二段悬空吊起全图最高阶级目标万剑穿插终结爆炸）',
};

/** 万剑归宗分段：穿云刺 3 × 143%（首段抓取）→ 御剑术 6 × 215% → 万剑诀 858%（浮空） */
export const SM_WANJIAN_PHASES: readonly Partial<HitSpec>[] = [
  ...Array.from({ length: WANJIAN_CHUANYUN_HITS }, (_, index) => ({ damagePercent: scaledPercent(WANJIAN_CHUANYUN_PERCENT), grabTicks: index === 0 ? 48 : 0, launchHeight: 0, knockdownTicks: 0 })),
  ...Array.from({ length: WANJIAN_YUJIAN_HITS }, () => ({ damagePercent: scaledPercent(WANJIAN_YUJIAN_PERCENT), grabTicks: 0, launchHeight: 0, knockdownTicks: 0 })),
  { damagePercent: scaledPercent(WANJIAN_WANJIUE_PERCENT), hitstopTicks: 6, grabTicks: 0, launchHeight: 110, knockdownTicks: 44 },
];

export const SWORDMASTER_SECOND_SKILLS: readonly SkillDef[] = [SM_SHENKONG, SM_LIUXING, SM_WANJIAN];
