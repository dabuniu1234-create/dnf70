/**
 * 武器基础面板统一曲线 · 纯数据 / 纯函数（2026-12-12 统一校准）。
 *
 * 核心规则：
 * 1. 同品类（同武器类型 + 同品级）每提高 5 级，基础面板复利提高 5%：
 *    scale(level) = 1.05 ^ ((level - 50) / 5)
 *    - 50 级 = 1.0000（基准 100%）
 *    - 55 级 = 1.0500（+5.00%）
 *    - 60 级 = 1.1025（+10.25%）
 *    - 65 级 = 1.1576（+15.76%）
 *    - 70 级 = 1.2155（+21.55%）
 * 2. 同等级不同品级系数（以史诗 SS = 1.00 为基准）：
 *    SS 1.00 > 粉 0.94 > 勇者 0.92 > 传承 0.90 > 紫 0.86 > 蓝 0.78 > 白 0.70。
 *    由此 65 级白板紫武器（0.86 × 1.05³ ≈ 0.9956）严格略低于 50 级 SS（1.000），
 *    杜绝高等级白板装备反超经典神兵（无影剑 / 魔剑 / 光炎剑等）的数值断层。
 * 3. 本模块零数据表依赖（不 import catalog / panels / weapons），供所有武器表与测试单向复用，杜绝循环引用。
 */

import type {
  FighterWeaponType,
  GunnerWeaponType,
  MageWeaponType,
  PriestWeaponType,
  Rarity,
  SlayerWeaponType,
  WeaponType,
} from '../../sim/equipment/types';
import type { StatLayer } from '../../sim/stats/types';

export type { FighterWeaponType, GunnerWeaponType, MageWeaponType, PriestWeaponType, SlayerWeaponType };

/** 等级成长基准与步进率：每 5 级 +5% 复利 */
export const WEAPON_LEVEL_BASE = 50;
export const WEAPON_LEVEL_STEP = 5;
export const WEAPON_LEVEL_STEP_RATE = 0.05;

/** 同品类按等级的复利缩放系数：50 级 = 1，每 +5 级 ×1.05 */
export function weaponLevelScale(level: number): number {
  return Math.pow(1 + WEAPON_LEVEL_STEP_RATE, (level - WEAPON_LEVEL_BASE) / WEAPON_LEVEL_STEP);
}

/** 同等级不同品级的基础面板系数（史诗 SS = 1.00） */
export const WEAPON_RARITY_SCALE: Readonly<Record<Rarity, number>> = Object.freeze({
  white: 0.7,
  blue: 0.78,
  purple: 0.86,
  inherit: 0.9,
  brave: 0.92,
  pink: 0.94,
  ss: 1.0,
});

export interface WeaponBaseTemplate {
  readonly weaponPhys: number;
  readonly weaponMag: number;
  readonly independent: number;
  readonly str: number;
  readonly int: number;
}

/**
 * 50 级史诗（SS，基准系数 1.000）鬼剑士五系武器标准基础面板：
 * - 光剑：物攻均衡偏快（65 粉寒光正好 750 / 675，无缝对接 70 级剑神毕业平衡基准）
 * - 太刀：物魔均衡 + 双力智
 * - 巨剑：最高物攻、偏低魔攻
 * - 短剑：最高魔攻、纯智力
 * - 钝器：高物攻 + 最高基础力量
 */
export const SLAYER_WEAPON_BASE_50_SS: Readonly<Record<SlayerWeaponType, WeaponBaseTemplate>> = Object.freeze({
  光剑: Object.freeze({ weaponPhys: 689, weaponMag: 620, independent: 380, str: 48, int: 0 }),
  太刀: Object.freeze({ weaponPhys: 672, weaponMag: 707, independent: 380, str: 44, int: 66 }),
  巨剑: Object.freeze({ weaponPhys: 792, weaponMag: 585, independent: 380, str: 48, int: 0 }),
  短剑: Object.freeze({ weaponPhys: 620, weaponMag: 770, independent: 380, str: 0, int: 48 }),
  钝器: Object.freeze({ weaponPhys: 758, weaponMag: 551, independent: 380, str: 64, int: 0 }),
});

/**
 * 50 级史诗（SS，基准系数 1.000）全职业五系×五类（25 种）武器标准基础面板：
 * 鬼剑士沿用 SLAYER_WEAPON_BASE_50_SS；神枪手 / 魔法师 / 格斗家 / 圣职者各五系按 WEAPON_TYPE_RATIO 校准。
 */
export const ALL_WEAPON_BASE_50_SS: Readonly<Record<WeaponType, WeaponBaseTemplate>> = Object.freeze({
  ...SLAYER_WEAPON_BASE_50_SS,
  // 神枪手（左轮 / 自动手枪 / 手炮 / 步枪 / 手弩）
  左轮枪: Object.freeze({ weaponPhys: 689, weaponMag: 586, independent: 380, str: 48, int: 0 }),
  自动手枪: Object.freeze({ weaponPhys: 606, weaponMag: 792, independent: 380, str: 0, int: 48 }),
  手炮: Object.freeze({ weaponPhys: 827, weaponMag: 496, independent: 380, str: 60, int: 0 }),
  步枪: Object.freeze({ weaponPhys: 744, weaponMag: 634, independent: 380, str: 48, int: 32 }),
  手弩: Object.freeze({ weaponPhys: 661, weaponMag: 717, independent: 380, str: 36, int: 36 }),
  // 魔法师（法杖 / 魔杖 / 棍棒 / 矛 / 扫把）
  法杖: Object.freeze({ weaponPhys: 537, weaponMag: 827, independent: 380, str: 0, int: 64 }),
  魔杖: Object.freeze({ weaponPhys: 586, weaponMag: 744, independent: 380, str: 0, int: 52 }),
  棍棒: Object.freeze({ weaponPhys: 703, weaponMag: 655, independent: 380, str: 44, int: 44 }),
  矛: Object.freeze({ weaponPhys: 772, weaponMag: 565, independent: 380, str: 56, int: 0 }),
  扫把: Object.freeze({ weaponPhys: 634, weaponMag: 723, independent: 380, str: 0, int: 48 }),
  // 格斗家（手套 / 臂铠 / 爪 / 东方棍 / 拳套）
  手套: Object.freeze({ weaponPhys: 593, weaponMag: 785, independent: 380, str: 0, int: 54 }),
  臂铠: Object.freeze({ weaponPhys: 813, weaponMag: 524, independent: 380, str: 62, int: 0 }),
  爪: Object.freeze({ weaponPhys: 689, weaponMag: 661, independent: 380, str: 44, int: 44 }),
  东方棍: Object.freeze({ weaponPhys: 655, weaponMag: 655, independent: 380, str: 42, int: 42 }),
  拳套: Object.freeze({ weaponPhys: 717, weaponMag: 593, independent: 380, str: 48, int: 0 }),
  // 圣职者（十字架 / 念珠 / 图腾 / 镰刀 / 战斧）
  十字架: Object.freeze({ weaponPhys: 620, weaponMag: 723, independent: 380, str: 0, int: 48 }),
  念珠: Object.freeze({ weaponPhys: 565, weaponMag: 813, independent: 380, str: 0, int: 60 }),
  图腾: Object.freeze({ weaponPhys: 744, weaponMag: 579, independent: 380, str: 52, int: 0 }),
  镰刀: Object.freeze({ weaponPhys: 661, weaponMag: 730, independent: 380, str: 36, int: 44 }),
  战斧: Object.freeze({ weaponPhys: 827, weaponMag: 524, independent: 380, str: 64, int: 0 }),
});

export function isSlayerWeaponType(type: WeaponType): type is SlayerWeaponType {
  return type === '光剑' || type === '太刀' || type === '巨剑' || type === '短剑' || type === '钝器';
}

export interface StandardWeaponStats {
  readonly weaponPhys: number;
  readonly weaponMag: number;
  readonly independent: number;
  readonly str?: number;
  readonly int?: number;
}

/** 计算指定武器类型、品级与等级的统一标准基础面板 */
export function standardWeaponStats(type: WeaponType, rarity: Rarity, level: number): StandardWeaponStats {
  const base = ALL_WEAPON_BASE_50_SS[type];
  const scale = WEAPON_RARITY_SCALE[rarity] * weaponLevelScale(level);
  const str = base.str > 0 ? Math.round(base.str * scale) : undefined;
  const int = base.int > 0 ? Math.round(base.int * scale) : undefined;
  return Object.freeze({
    weaponPhys: Math.round(base.weaponPhys * scale),
    weaponMag: Math.round(base.weaponMag * scale),
    independent: Math.round(base.independent * scale),
    ...(str !== undefined ? { str } : {}),
    ...(int !== undefined ? { int } : {}),
  });
}

/** 构造统一基础面板 + 武器特色附加属性层（不会覆盖非零特色增量，且保持基础面板唯一口径） */
export function standardWeaponLayer(type: WeaponType, rarity: Rarity, level: number, extras: StatLayer = {}): StatLayer {
  const std = standardWeaponStats(type, rarity, level);
  return Object.freeze({
    ...extras,
    weaponPhys: std.weaponPhys,
    weaponMag: std.weaponMag,
    independent: std.independent,
    ...(std.str !== undefined ? { str: std.str + (extras.str ?? 0) } : {}),
    ...(std.int !== undefined ? { int: std.int + (extras.int ?? 0) } : {}),
  });
}
