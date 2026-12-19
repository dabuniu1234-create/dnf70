/**
 * 剑魂 → 剑圣 → 剑神 · 技能公共常量与类型（纯规则层）。
 *
 * 数值唯一依据：docs/design/70/characters/swordmaster.md（S01 = 17173《剑魂技能详解》2013，S46 = 163 剑神百科）。
 * 口径：技能取二觉版本（85）满级值；MP 为文档 ※ 设计值；帧数据（起手 / 有效 / 收招 / 取消点）原版无公开帧表，全部 ※。
 * 1 秒 = 60 tick。
 *
 * 分层：本目录只依赖 src/sim/core、src/sim/combat、src/sim/stats 的类型 / 纯函数，不碰 data / phaser / 浏览器。
 */

import { FORMULA } from '../../stats/types';

/** 每秒 tick 数（规则层固定步长 60Hz） */
export const S = 60;

/** 武器类型（二觉后武器奥义统一精通；id 用于技能变体后缀 `@<weapon>`） */
export type WeaponType = 'light' | 'katana' | 'greatsword' | 'shortsword' | 'blunt';
export const WEAPON_TYPES: readonly WeaponType[] = ['light', 'katana', 'greatsword', 'shortsword', 'blunt'];

/** 太刀是剑魂的标志性武器，也是技能表「基础值」的口径（幻影剑舞 20 斩） */
export const DEFAULT_WEAPON: WeaponType = 'katana';

export const WEAPON_NAMES = {
  light: '光剑',
  katana: '太刀',
  greatsword: '巨剑',
  shortsword: '短剑',
  blunt: '钝器',
} as const satisfies Record<WeaponType, string>;

/** 一期预设独立攻击（formulas.md §7「剑神」），固伤追加 = 独立倍率 × 该值 */
export const SWORDMASTER_INDEPENDENT_ATK = 1200;

/** 技能 / buff / 被动 id 目录（id 永不改：存档、UI、技能页都引用它） */
export const SM = Object.freeze({
  // —— 普攻：里·鬼剑术 ——
  basic1: 'sm_basic_1',
  basic2: 'sm_basic_2',
  basic3: 'sm_basic_3',
  basic4: 'sm_basic_4',
  // —— 鬼剑士共通（代码内统一 sm_ 前缀，避免与其它角色注册表撞 id；文档 id 见各技能 source） ——
  uppercut: 'sm_uppercut', // 文档 cb_uppercut
  triple: 'sm_triple', // 文档 cb_triple
  backstep: 'sm_backstep', // 文档 cb_backstep
  backstepSlash: 'sm_backstep_slash', // 极限境界「后跳斩」
  block: 'sm_block', // 文档 cb_block
  silver: 'sm_silver', // 文档 cb_silver
  ghostslash: 'sm_ghostslash', // 文档 cb_ghostslash
  wave: 'sm_wave', // 文档 cb_wave
  kazan: 'sm_kazan', // 文档 cb_kazan
  // —— 剑魂 / 剑神（流心系列已按 2026-12-08 重构规格删除） ——
  poji: 'sm_poji',
  pojun: 'sm_pojun',
  badao: 'sm_badao',
  menglong: 'sm_menglong',
  jianwu: 'sm_jianwu',
  baofeng: 'sm_baofeng',
  zhanlong: 'sm_zhanlong',
  dabadao: 'sm_dabadao',
  shenkong: 'sm_shenkong',
  liuxing: 'sm_liuxing',
  shunzhan: 'sm_shunzhan',
  wanjian: 'sm_wanjian',
  // —— buff id（与技能同名的沿用同一 id；sm_poji / sm_bleed 已在 src/data/buffs.ts） ——
  bleed: 'sm_bleed',
  zhantie: 'sm_zhantie',
  stun: 'sm_stun',
  stunLong: 'sm_stun_long',
  electrocuted: 'sm_electrocuted',
  quickhand: 'sm_quickhand',
  wanjianAura: 'sm_wanjian_aura',
  // —— 被动 id ——
  passivePhyscrit: 'sm_physcrit', // 文档 cb_physcrit
  passiveCrouch: 'sm_crouch', // 文档 cb_crouch
  passiveAircombo: 'sm_aircombo', // 文档 cb_aircombo
  passiveQuickhand: 'sm_quickhand', // 疾影手（与 buff 同 id，不同注册表）
  passiveMastery: 'sm_mastery', // 武器奥义
  passiveAutoblock: 'sm_autoblock',
  passiveZhantie: 'sm_zhantie', // 极·鬼剑术（斩铁式）
  passiveJixian: 'sm_jixian', // 极限境界（极·神剑术）
  passiveShenying: 'sm_shenying', // 神影手（P2）
});

/** 武器变体 id：`<base>@<weapon>` */
export const VARIANT_SEPARATOR = '@';

/** 取变体 / 本体共用的基础技能 id（`sm_jianwu@light` → `sm_jianwu`） */
export function baseSkillIdOf(skillId: string): string {
  const index = skillId.indexOf(VARIANT_SEPARATOR);
  return index >= 0 ? skillId.slice(0, index) : skillId;
}

/** 变体 id */
export function variantIdOf(baseId: string, weapon: WeaponType): string {
  return `${baseId}${VARIANT_SEPARATOR}${weapon}`;
}

/**
 * Boss 血量口径（重构规格 §3 / §5，2026-12-08 二次校准）：新 Boss 统一 10_000 血，一套技能（15 主动 + 普攻四式）= 40% = 4000 伤害。
 * 规格 §1/§2 的百分比是按「旧布鲁 140 万血」实测 / 校准的文档值（毕业预设面板下一套 ≈ 654,000 伤害），
 * 代码里统一乘 BOSS_HP_SCALE 把文档值折算到 10_000 血口径；各技能表仍写文档值，经 scaledPercent / independentFlat 折算后进 HitSpec。
 * 缩放后百分比很小（拔刀斩 1542% → 9.43%），HitSpec.damagePercent 为 number，直接用小数（保留 4 位）。
 */
export const BOSS_HP = 10_000;
export const ONE_SET_TARGET_PERCENT = 36;
/** 一套目标伤害 = Boss 血量 × 36%（狂战士 40% 基准的 90%，剑魂靠短 CD 循环取胜） */
export const ONE_SET_TARGET_DAMAGE = BOSS_HP * ONE_SET_TARGET_PERCENT / 100;
/** 二次校准前（文档值）一套实测伤害（毕业预设面板、无 buff、2 万防木桩；balance.test.ts 守护） */
export const ONE_SET_DOC_DAMAGE = 654_000;
/** 文档值 → Boss 10_000 血口径 的统一缩放系数（= 3600 / 654000 ≈ 0.005505） */
export const BOSS_HP_SCALE = ONE_SET_TARGET_DAMAGE / ONE_SET_DOC_DAMAGE;

/** 百分比缩放（文档值 → HitSpec.damagePercent），保留 4 位小数 */
export function scaledPercent(docPercent: number): number {
  return Math.round(docPercent * BOSS_HP_SCALE * 10_000) / 10_000;
}

/** 把技能总百分比均摊到每段（多阶段技能在当前引擎下只有一份 HitSpec，见 docs/api/combat.md §10 与本目录 README 备注）；保留 4 位小数 */
export function perHit(totalPercent: number, hits: number): number {
  return Math.round((totalPercent / Math.max(1, hits)) * 10_000) / 10_000;
}

/** 秒 → tick */
export function sec(seconds: number): number {
  return Math.round(seconds * S);
}

/**
 * 「独立×k」→ 引擎固伤基准 damageFlat（文档值 k × 1000，再乘 BOSS_HP_SCALE 折算到 Boss 10_000 血口径；
 * 见 combat/skills.ts HitSpec.damageFlat 与 stats/types.ts）。真实固伤 = 该值 × 独立/1000 × (1 + 力量/250)，由伤害公式结算。
 */
export function independentFlat(k: number): number {
  return scaledPercent(k * FORMULA.INDEPENDENT_BASE);
}
