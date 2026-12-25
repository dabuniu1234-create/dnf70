/**
 * 65 级毕业武器反推 · 纯数据 / 纯函数（docs/design/70/formulas.md §7、amplify-rework-spec.md §4「0 增幅一套 = Boss 40%」）。
 *
 * 问题：§7 预设面板（剑神 力量 1800 / 武器物攻 720 / 独立 1200 / 光强 60）原是手写模板，与装备表无关。
 * 做法：把「70 级裸身成长 + 60 级蓝防具 / 首饰 / 辅助 + 65 粉武器 + 0 增幅」定为毕业配装（panels.ts GRADUATION_LOADOUT），
 *       武器补齐 §7 目标面板与「裸身 + 其它装备」之间的差（weaponResidualFor）：
 *   - 主属性（力量 / 智力）：目标 − 裸身 − 其它装备；
 *   - 武器物攻 / 魔攻：目标面板攻击 ÷ (1 + 主属性 / 250)——强化已下线，0 增幅 = 无视 0，原 +12 口径的 232 折算进来
 *     （剑神 (720 × 8.2 + 232) / 8.2 = 748.3 → 取整 750）；
 *   - 独立、属强：目标 − 其它装备；
 *   - 攻击 / 独立 / 属强取整到 5（WEAPON_TIER_RULES.roundTo）；主属性取精确值（要让面板主属性正好等于模板，如 剑神 962 → 1800）。
 * 品级 / 等级比例（WEAPON_TIER_RULES）：65 紫 = 65 粉 × 0.9；65 SS 物攻 × 1.15、独立 × 1.2、多一条属强 +20；55 级 = 65 级 × 0.88、60 级 × 0.95
 * （55 / 60 级只缩放 weaponPhys / weaponMag / independent，四维等保留原占位）。各类型物攻 / 魔攻比沿用 60 蓝占位表（WEAPON_TYPE_RATIO）。
 * 本文件只被测试 / 报表引用（panels.ts 不依赖它），数据表 weapons.ts 里是写死的反推结果；graduation.test.ts 逐项核对。
 */

import { addLayers } from '../../sim/stats/block';
import type { Element, StatLayer, StatPanel } from '../../sim/stats/types';
import type { GraduationTemplate } from '../../sim/stats/growth';
import { getItem, itemLayer } from '../../sim/equipment';
import type { EquipSlot, Loadout, WeaponType } from '../../sim/equipment/types';
import type { LegacyCharacterId as CharacterId } from '../characters';
import { GRADUATION_LOADOUT, GRADUATION_TEMPLATE_PANELS, GRADUATION_TEMPLATES, graduationBaseOf } from '../panels';
import { EQUIPMENT_REGISTRY } from './catalog';
import { WEAPON_LEVEL_STEP_RATE, WEAPON_RARITY_SCALE, weaponLevelScale } from './weapon-curve';

export { SLAYER_WEAPON_BASE_50_SS, WEAPON_LEVEL_BASE, WEAPON_LEVEL_STEP, WEAPON_LEVEL_STEP_RATE, WEAPON_RARITY_SCALE, standardWeaponLayer, standardWeaponStats, weaponLevelScale } from './weapon-curve';

/** 品级 / 等级缩放规则（2026-12-12 统一：同品类每 +5 级 +5% 复利；品级 SS 1.00 / 粉 0.94 / 紫 0.86） */
export const WEAPON_TIER_RULES = Object.freeze({
  /** 紫 / 粉比（0.86 / 0.94） */
  purpleToPink: WEAPON_RARITY_SCALE.purple / WEAPON_RARITY_SCALE.pink,
  /** SS / 粉比（1.00 / 0.94） */
  ssToPink: WEAPON_RARITY_SCALE.ss / WEAPON_RARITY_SCALE.pink,
  /** 每 5 级复利增幅（5%） */
  levelStepRate: WEAPON_LEVEL_STEP_RATE,
  /** 设计值取整 */
  roundTo: 1,
});

/** 各类型相对本职业基准类型的物攻 / 魔攻比（取自 shop-low 60 蓝占位表：光 400/360、太 390/400、巨 460/340、钝 440/320、短 360/420） */
export const WEAPON_TYPE_RATIO: Readonly<Record<WeaponType, { readonly phys: number; readonly mag: number }>> = Object.freeze({
  光剑: { phys: 1, mag: 0.9 },
  太刀: { phys: 0.975, mag: 1.026 },
  巨剑: { phys: 1.15, mag: 0.739 },
  钝器: { phys: 1.1, mag: 0.727 },
  短剑: { phys: 0.9, mag: 1.167 },
  // 神枪手
  左轮枪: { phys: 1.0, mag: 0.85 },
  手炮: { phys: 1.2, mag: 0.72 },
  自动手枪: { phys: 0.88, mag: 1.15 },
  步枪: { phys: 1.08, mag: 0.92 },
  手弩: { phys: 0.96, mag: 1.04 },
  // 魔法师
  法杖: { phys: 0.78, mag: 1.2 },
  魔杖: { phys: 0.85, mag: 1.08 },
  矛: { phys: 1.12, mag: 0.82 },
  棍棒: { phys: 1.02, mag: 0.95 },
  扫把: { phys: 0.92, mag: 1.05 },
  // 格斗家
  手套: { phys: 0.86, mag: 1.14 },
  臂铠: { phys: 1.18, mag: 0.76 },
  爪: { phys: 1.0, mag: 0.96 },
  拳套: { phys: 1.04, mag: 0.86 },
  东方棍: { phys: 0.95, mag: 0.95 },
  // 圣职者
  十字架: { phys: 0.9, mag: 1.05 },
  念珠: { phys: 0.82, mag: 1.18 },
  图腾: { phys: 1.08, mag: 0.84 },
  战斧: { phys: 1.2, mag: 0.76 },
  镰刀: { phys: 0.96, mag: 1.06 },
});

/** 各角色的毕业武器类型（其它类型按 WEAPON_TYPE_RATIO 相对它换算） */
export const GRADUATION_WEAPON_TYPE: Readonly<Record<CharacterId, WeaponType>> = Object.freeze({
  swordmaster: '光剑',
  berserker: '巨剑',
  asura: '短剑',
  'soul-bender': '太刀',
  ghostblade: '太刀',
  launcher: '手炮',
  elementalist: '法杖',
});

const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

/** 除武器外，一套 Loadout 的装备层逐件相加（60 蓝防具 / 首饰 / 辅助 / 魔法石） */
export function gearLayerWithoutWeapon(loadout: Loadout): StatLayer {
  const parts: StatLayer[] = [];
  for (const [slot, instance] of Object.entries(loadout) as [EquipSlot, Loadout[EquipSlot]][]) {
    if (!instance || slot === 'weapon') continue;
    parts.push(itemLayer(instance, getItem(EQUIPMENT_REGISTRY, instance.itemId), EQUIPMENT_REGISTRY));
  }
  return addLayers(...parts);
}

export interface WeaponResidual {
  readonly id: CharacterId;
  readonly name: string;
  /** 主属性：剑神 / 帝血弑天 力量，天帝 智力 */
  readonly mainStat: 'str' | 'int';
  /** §7 目标面板（含旧 +12 口径的无视，只作对照） */
  readonly target: StatPanel;
  /** 70 级裸身成长 */
  readonly base: StatLayer;
  /** 其它装备（60 蓝 5 件 / 首饰 / 辅助 / 魔法石） */
  readonly gear: StatLayer;
  /** 武器应补的精确值 */
  readonly exact: Readonly<{ mainStat: number; attack: number; independent: number; element: Element | undefined; elementStrong: number }>;
  /** 取整到 WEAPON_TIER_RULES.roundTo 的设计值（weapons.ts 写的就是这组） */
  readonly rounded: Readonly<{ mainStat: number; attack: number; independent: number; element: Element | undefined; elementStrong: number }>;
}

const templateMainStat = (template: GraduationTemplate): 'str' | 'int' => (template.str >= template.int ? 'str' : 'int');

/** 反推某角色 65 粉毕业武器应补的量 */
export function weaponResidualFor(id: CharacterId): WeaponResidual {
  const template = GRADUATION_TEMPLATES[id];
  const mainStat = templateMainStat(template);
  const base = graduationBaseOf(id);
  const gear = gearLayerWithoutWeapon(GRADUATION_LOADOUT[id]);
  const target = GRADUATION_TEMPLATE_PANELS[id];
  const mainValue = mainStat === 'str' ? template.str : template.int;
  const attack = mainStat === 'str' ? target.physicalAtk : target.magicalAtk;
  const element: Element | undefined = template.weaponElement;
  const elementStrongKey = element ? (`${element}Strong` as const) : undefined;
  const exact = {
    mainStat: mainValue - (base[mainStat] ?? 0) - (gear[mainStat] ?? 0),
    // 面板攻击 = round(武器攻击 × (1 + 主属性 / 250)) + 无视；0 增幅无视 0，旧 232 在 target 里一并折算
    attack: attack / (1 + mainValue / 250),
    independent: template.independent - (base.independent ?? 0) - (gear.independent ?? 0),
    element,
    elementStrong: element && elementStrongKey ? (template.elStrong[element] ?? 0) - (gear[elementStrongKey] ?? 0) : 0,
  };
  const { roundTo: step } = WEAPON_TIER_RULES;
  return {
    id,
    name: template.name,
    mainStat,
    target,
    base,
    gear,
    exact,
    rounded: { ...exact, attack: roundTo(exact.attack, step), independent: roundTo(exact.independent, step), elementStrong: roundTo(exact.elementStrong, step) },
  };
}

/** 等级缩放（fromLevel 的武器折到 toLevel：每 +5 级 ×1.05 复利，缩放攻击 / 独立 / 主属性） */
export function scaleByLevel(layer: StatLayer, fromLevel: number, toLevel: number): StatLayer {
  const factor = weaponLevelScale(toLevel) / weaponLevelScale(fromLevel);
  return {
    ...layer,
    weaponPhys: layer.weaponPhys === undefined ? undefined : Math.round(layer.weaponPhys * factor),
    weaponMag: layer.weaponMag === undefined ? undefined : Math.round(layer.weaponMag * factor),
    independent: layer.independent === undefined ? undefined : Math.round(layer.independent * factor),
    str: layer.str === undefined ? undefined : Math.round(layer.str * factor),
    int: layer.int === undefined ? undefined : Math.round(layer.int * factor),
  };
}

/** 品级缩放（粉 → 紫：按 0.86 / 0.94 缩放基础面板） */
export function scalePurpleFromPink(layer: StatLayer): StatLayer {
  const f = WEAPON_TIER_RULES.purpleToPink;
  const out: Record<string, number | undefined> = {};
  for (const [key, value] of Object.entries(layer)) {
    out[key] = ['weaponPhys', 'weaponMag', 'independent', 'str', 'int'].includes(key) ? Math.round((value ?? 0) * f) : value;
  }
  return out;
}

/** 品级缩放（粉 → SS：按 1.00 / 0.94 缩放基础面板） */
export function scaleSsFromPink(layer: StatLayer, elementStrongKey: string | undefined): StatLayer {
  const f = WEAPON_TIER_RULES.ssToPink;
  const out: Record<string, number | undefined> = {};
  for (const [key, value] of Object.entries(layer)) {
    const v = value ?? 0;
    out[key] = ['weaponPhys', 'weaponMag', 'independent', 'str', 'int'].includes(key) ? Math.round(v * f) : v;
  }
  if (elementStrongKey && out[elementStrongKey] !== undefined) out[elementStrongKey] = out[elementStrongKey]! + 8;
  return out;
}
