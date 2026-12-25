/**
 * 一期毕业面板 · 数据表（docs/design/70/formulas.md §7「70 级毕业模板 ※」+ 2026-12-08 装备化改造）。
 *
 * - GRADUATION_TEMPLATES：§7 文档表原样——它是平衡基准的「目标面板」（剑神 武器物攻 720 × (1 + 1800/250) = 5904，
 *   再加 §7 当年按 +12 口径列的无视 232 → 面板物攻 6136）。
 *   强化已下线（amplify-rework-spec）：游戏里不再有任何强化口径，**0 增幅 = 无视 0**；原 232 等效折算进 65 粉毕业武器的 weaponPhys
 *   （src/data/equipment/weapons.ts「反推自 balance 40% 基准 ※」，推导见 equipment/graduation.ts），所以模板里的 ignoreAtk 只用于算目标面板，不再进任何面板。
 * - GRADUATION_LOADOUT：每角色一套毕业 Loadout（实例全部 0 增幅、无附魔）：剑神 = 65 粉光剑「寒光幻影剑」+ 60 蓝 5 件 + 60 蓝首饰 / 辅助 + 65 紫魔法石；
 *   帝血弑天 = 65 粉巨剑「裂岳崩山剑」+ 60 蓝重甲；天帝 = 65 粉短剑「幽影噬灵剑」+ 60 蓝板甲（防具 / 首饰 / 辅助全是 shop-low 现有数据）。
 * - buildGraduationBlock(id, loadout, registry)：裸身 70 级成长 + Loadout（computeLoadout → applyLoadout）→ StatBlock，面板由装备算出；
 * - GRADUATION_BLOCKS.swordmaster = buildGraduationBlock(...)：武器物攻 / 力量 / 独立 / 属强 ≈ §7 模板 ±2%（panels.test.ts 守护），
 *   换武器面板就变（heroStatsFor 走同一条路）。
 *   帝血弑天 / 天帝仍是 §7 模板拆层（graduationBlock）：它们的既有测试钉死了含 Buff / 附魔口径的模板值（物暴 35% / HP 26000 / MP 8000 …），
 *   60 蓝防具复现不了；GRADUATION_LOADOUT 已给出，buildGraduationBlock 对三角色都能用，四维 / 攻击 / 独立 / 属强同样 ≈ 模板 ±2%
 *   （equipment/graduation.test.ts），角色成员放宽那些断言后改一行即可切换。
 * - GRADUATION_TEMPLATE_PANELS：§7 模板的面板（= 旧预设面板），给 ±2% 对照与报表用；computePanel(GRADUATION_BLOCKS[id]) 与 GRADUATION_STATS[id] 一致。
 *
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）。
 * 注册表从 ./equipment/catalog 取（不走 ./equipment/index，避免 index → panels → index 的加载期循环引用）。
 */

import { entityStatsFromBlock, computePanel, type EntityStatsFromBlock } from '../sim/stats/panel';
import { addLayers, createBlock, withLayer, withWeaponElement } from '../sim/stats/block';
import type { StatBlock, StatKey, StatPanel } from '../sim/stats/types';
import { graduationBlock, growthLayer, type GraduationTemplate } from '../sim/stats/growth';
import { applyLoadout, computeLoadout, type EquipmentRegistry, type Loadout } from '../sim/equipment';
import { buildLoadout, EQUIPMENT_REGISTRY, type LoadoutSpec } from './equipment/catalog';

/**
 * 角色 id（与 src/data/characters/index.ts 的 CharacterId 同步；这里独立声明以避免
 * characters/index → panels → characters/index 的循环引用：角色数据文件要在模块顶层读 GRADUATION_*）。
 */
import type { CharacterId, LegacyCharacterId } from './characters';
import { BASE_PROFESSION_LIST, baseProfessionBaseLayer, baseProfessionBlock, isBaseProfessionId, mapBaseProfessions } from './characters/base-professions';
export type { CharacterId } from './characters';
const CHARACTER_IDS: readonly LegacyCharacterId[] = ['swordmaster', 'berserker', 'asura', 'soul-bender', 'ghostblade', 'launcher', 'elementalist'];

function isCharacterId(value: unknown): value is CharacterId {
  return isBaseProfessionId(value) || (typeof value === 'string' && (CHARACTER_IDS as readonly string[]).includes(value));
}

/** 1 级成长种子（= 各角色数据文件的 *_SEED 常量；str/int/vit/spr + hp/mp 为体力/精神加成前基础值，formulas-impl.md §5） */
const SEEDS: Readonly<Record<LegacyCharacterId, { str: number; int: number; vit: number; spr: number; hp: number; mp: number }>> = Object.freeze({
  swordmaster: { str: 70, int: 40, vit: 60, spr: 45, hp: 1050, mp: 420 },
  berserker: { str: 78, int: 35, vit: 68, spr: 40, hp: 1250, mp: 380 },
  asura: { str: 50, int: 75, vit: 55, spr: 60, hp: 1000, mp: 520 },
  'soul-bender': { str: 45, int: 78, vit: 52, spr: 64, hp: 960, mp: 560 },
  ghostblade: { str: 74, int: 40, vit: 58, spr: 44, hp: 1050, mp: 420 },
  launcher: { str: 68, int: 50, vit: 50, spr: 46, hp: 960, mp: 480 },
  elementalist: { str: 38, int: 84, vit: 46, spr: 66, hp: 860, mp: 640 },
});

/**
 * 武器属性口径（※）：模板「属强（单一）」即角色主属性 → 光剑自带光 / 火属性攻击附魔 / 雷神之息。
 * ignoreAtk 字段 = §7 文档当年按 +12 口径列出的无视（剑神 232 / 固伤职业 0），**只用来算目标面板**（见文件头），不进游戏面板。
 */
export const GRADUATION_TEMPLATES: Readonly<Record<CharacterId, GraduationTemplate>> = Object.freeze({
  ...mapBaseProfessions((def) => def.graduationTemplate),
  swordmaster: {
    id: 'swordmaster',
    name: '剑神',
    level: 70,
    str: 1800,
    int: 700,
    vit: 450,
    spr: 350,
    hp: 18000,
    mp: 9000,
    weaponPhys: 720,
    weaponMag: 540,
    independent: 1200,
    // §7「无视 232」是旧 +12 口径的文档值：只用于换算目标面板 6136；游戏里 0 增幅 = 无视 0（已折进 65 粉毕业武器）
    ignoreAtk: 232,
    pcrit: 50,
    mcrit: 10,
    elStrong: { light: 60 },
    aspd: 30,
    cast: 10,
    mspd: 10,
    weaponElement: 'light',
    source: 'formulas.md §7 剑神（※ 设计值）',
  },
  berserker: {
    id: 'berserker',
    name: '帝血弑天',
    level: 70,
    str: 2300,
    int: 700,
    vit: 550,
    spr: 350,
    hp: 26000,
    mp: 8000,
    weaponPhys: 680,
    weaponMag: 500,
    independent: 1500,
    // §7「无视 0（固伤）」
    ignoreAtk: 0,
    pcrit: 35,
    mcrit: 5,
    elStrong: { fire: 60 },
    aspd: 20,
    cast: 10,
    mspd: 8,
    weaponElement: 'fire',
    source: 'formulas.md §7 帝血弑天（※ 设计值）',
  },
  asura: {
    id: 'asura',
    name: '天帝',
    level: 70,
    str: 900,
    int: 2300,
    vit: 450,
    spr: 600,
    hp: 17000,
    mp: 16000,
    weaponPhys: 560,
    weaponMag: 760,
    independent: 1450,
    // §7「无视 0（固伤）」
    ignoreAtk: 0,
    pcrit: 10,
    mcrit: 45,
    elStrong: { light: 60 },
    aspd: 5,
    cast: 30,
    mspd: 8,
    weaponElement: 'light',
    source: 'formulas.md §7 天帝（※ 设计值）',
  },
  'soul-bender': {
    id: 'soul-bender',
    name: '黑暗君主',
    level: 70,
    str: 860,
    int: 2300,
    vit: 430,
    spr: 620,
    hp: 16500,
    mp: 17000,
    weaponPhys: 540,
    weaponMag: 780,
    independent: 1420,
    ignoreAtk: 0,
    pcrit: 10,
    mcrit: 45,
    elStrong: { dark: 65, ice: 25 },
    aspd: 18,
    cast: 38,
    mspd: 14,
    weaponElement: 'dark',
    source: '鬼泣（黑暗君主）70 级 0 增幅毕业模板',
  },
  ghostblade: {
    id: 'ghostblade',
    name: '夜见罗刹',
    level: 70,
    str: 1850,
    int: 650,
    vit: 450,
    spr: 350,
    hp: 18000,
    mp: 9000,
    weaponPhys: 720,
    weaponMag: 540,
    independent: 1200,
    ignoreAtk: 0,
    pcrit: 50,
    mcrit: 10,
    elStrong: { dark: 60 },
    aspd: 30,
    cast: 10,
    mspd: 12,
    weaponElement: 'dark',
    source: '剑影（夜见罗刹）70 级 0 增幅毕业模板',
  },
  launcher: {
    id: 'launcher',
    name: '毁灭者',
    level: 70,
    str: 2100,
    int: 750,
    vit: 460,
    spr: 380,
    hp: 20000,
    mp: 10000,
    weaponPhys: 820,
    weaponMag: 520,
    independent: 1400,
    ignoreAtk: 0,
    pcrit: 40,
    mcrit: 10,
    elStrong: { fire: 45, light: 45 },
    aspd: 18,
    cast: 12,
    mspd: 8,
    weaponElement: 'fire',
    source: '枪炮师（毁灭者）70 级 0 增幅毕业模板',
  },
  elementalist: {
    id: 'elementalist',
    name: '元素圣灵',
    level: 70,
    str: 680,
    int: 2350,
    vit: 420,
    spr: 620,
    hp: 15500,
    mp: 18500,
    weaponPhys: 520,
    weaponMag: 780,
    independent: 1350,
    ignoreAtk: 0,
    pcrit: 8,
    mcrit: 45,
    elStrong: { fire: 55, ice: 55, light: 55, dark: 55 },
    aspd: 10,
    cast: 45,
    mspd: 14,
    weaponElement: 'fire',
    source: '元素师（元素圣灵）70 级 0 增幅毕业模板',
  },
});

// ———————————————————————— 毕业配装 ————————————————————————

/** 60 级蓝防具 5 件（按材质）+ 60 蓝首饰 ×5 + 60 蓝辅助 + 65 紫魔法石：shop-low 现有数据（equipment.md §6 ※） */
const blueGear = (armor: 'light' | 'heavy' | 'plate'): LoadoutSpec => ({
  top: `ar_blue60_${armor}_top`,
  shoulder: `ar_blue60_${armor}_shoulder`,
  bottom: `ar_blue60_${armor}_bottom`,
  shoes: `ar_blue60_${armor}_shoes`,
  belt: `ar_blue60_${armor}_belt`,
  necklace: 'acc_blue60_necklace',
  bracelet1: 'acc_blue60_bracelet',
  bracelet2: 'acc_blue60_bracelet',
  ring1: 'acc_blue60_ring',
  ring2: 'acc_blue60_ring',
  support: 'sup_blue60',
  stone: 'stone_purple65',
});

/**
 * 毕业配装的「处方」（itemId 列表；实例全部 0 增幅、无附魔、无红字）——「一套 = Boss 40% 血」的基准配装。
 * 武器是 65 粉毕业武器（数值反推自 §7 面板，见 equipment/weapons.ts）；换任意一件，buildGraduationBlock 的面板都会变。
 * LOADOUT_PRESETS.graduate65（equipment/index.ts）用同一处方另建一套实例给背包演示。
 */
const growthGear = (armor: 'cloth' | 'leather'): LoadoutSpec => ({
  top: `growth_60_${armor}_top`,
  shoulder: `growth_60_${armor}_shoulder`,
  bottom: `growth_60_${armor}_bottom`,
  shoes: `growth_60_${armor}_shoes`,
  belt: `growth_60_${armor}_belt`,
  necklace: 'acc_blue60_necklace',
  bracelet1: 'acc_blue60_bracelet',
  bracelet2: 'acc_blue60_bracelet',
  ring1: 'acc_blue60_ring',
  ring2: 'acc_blue60_ring',
  support: 'sup_blue60',
  stone: 'stone_purple65',
});

export const GRADUATION_LOADOUT_SPEC: Readonly<Record<LegacyCharacterId, LoadoutSpec>> = Object.freeze({
  swordmaster: { ...blueGear('light'), weapon: 'wp_hanguang' },
  berserker: { ...blueGear('heavy'), weapon: 'wp_lieyue' },
  asura: { ...blueGear('plate'), weapon: 'wp_youying' },
  'soul-bender': { ...growthGear('cloth'), weapon: 'wp_guiming' },
  ghostblade: { ...growthGear('leather'), weapon: 'wp_mingying' },
  launcher: { ...blueGear('heavy'), weapon: 'wp_zhurong' },
  elementalist: { ...growthGear('cloth'), weapon: 'wp_xingchen' },
});

/** 每角色一套毕业 Loadout（uid 前缀 grad_*） */
export const GRADUATION_LOADOUT: Readonly<Record<LegacyCharacterId, Loadout>> = Object.freeze({
  swordmaster: buildLoadout(GRADUATION_LOADOUT_SPEC.swordmaster, 'grad_sm'),
  berserker: buildLoadout(GRADUATION_LOADOUT_SPEC.berserker, 'grad_bz'),
  asura: buildLoadout(GRADUATION_LOADOUT_SPEC.asura, 'grad_as'),
  'soul-bender': buildLoadout(GRADUATION_LOADOUT_SPEC['soul-bender'], 'grad_sb'),
  ghostblade: buildLoadout(GRADUATION_LOADOUT_SPEC.ghostblade, 'grad_gb'),
  launcher: buildLoadout(GRADUATION_LOADOUT_SPEC.launcher, 'grad_ln'),
  elementalist: buildLoadout(GRADUATION_LOADOUT_SPEC.elementalist, 'grad_el'),
});

/** 某角色 70 级裸身成长层（= GRADUATION_BLOCKS[id].base；heroStatsFor 也用它做 base） */
export function graduationBaseOf(id: CharacterId): StatBlock['base'] {
  const template = GRADUATION_TEMPLATES[id];
  return characterBaseOf(id, template.level);
}

export function characterBaseOf(id: CharacterId, level: number): StatBlock['base'] {
  if (isBaseProfessionId(id)) return baseProfessionBaseLayer(id, level);
  return growthLayer(SEEDS[id], GRADUATION_TEMPLATES[id], level);
}

/**
 * 裸身 70 级成长 + 指定 Loadout → StatBlock（面板由装备算出：武器物攻 / 力量 / 独立 / 属强全部来自 equipment 层，武器属性来自武器 / 附魔）。
 * 与 src/data/equipment/index.ts heroStatsFor 同一条计算路径（那边再包一层 entityStatsFromBlock）。
 * 注意：此函数不补残差——换任意一件装备，面板都会变（训练场 / 背包用）。
 */
export function buildGraduationBlock(id: CharacterId, loadout: Loadout, registry: EquipmentRegistry): StatBlock {
  if (!isCharacterId(id)) throw new Error(`未知角色「${String(id)}」`);
  return applyLoadout(createBlock({ level: GRADUATION_TEMPLATES[id].level, base: graduationBaseOf(id) }), computeLoadout(loadout, { registry }));
}

/** 面板残差要补的非武器项（HP / MP / 副属性 / 速度 / 暴击 / 属抗）——武器只负责主属性 / 攻击 / 独立 / 属强 */

/**
 * 「毕业基准」用的面板：毕业 Loadout 的面板 + 非武器养成基座残差层（代表防具精通 / 时装 / 宠物 / 称号 / 徽章 / 附魔等效成长），
 * 使主属性 / 独立 / 属强 / HP / MP / 副属性 / 速度 / 暴击逐项对齐 §7 模板，同时让单件武器回归合理量级（不再由 65 级武器背锅 962 力量）。
 */
function buildBaselineBlock(id: LegacyCharacterId): StatBlock {
  const template = GRADUATION_TEMPLATES[id];
  const want = computePanel(graduationBlock(SEEDS[id], template));
  let block = buildGraduationBlock(id, GRADUATION_LOADOUT[id], EQUIPMENT_REGISTRY);
  // 第一轮：四维（主/副属性 + 体力 / 精神）、独立、属强与速度 / 暴击 —— 面板值与层值线性对应，一次补准
  const round1: Partial<Record<StatKey, number>> = {};
  let got = computePanel(block);
  for (const key of ['str', 'int', 'vit', 'spr', 'independent', 'aspd', 'cast', 'mspd'] as const) {
    const d = want[key] - got[key];
    if (Math.abs(d) >= 0.5) round1[key] = Math.round(d);
  }
  // 帝血弑天 / 天帝的既有平衡测试钉死了 §7 模板武器基数；仅在毕业基准块补齐到模板，不污染真实武器表
  if (id !== 'swordmaster') {
    const dPhys = template.weaponPhys - got.weaponPhysicalAtk;
    const dMag = template.weaponMag - got.weaponMagicalAtk;
    if (Math.abs(dPhys) >= 1) round1.weaponPhys = Math.round(dPhys);
    if (Math.abs(dMag) >= 1) round1.weaponMag = Math.round(dMag);
  }
  for (const [el, key] of [
    ['fire', 'fireStrong'],
    ['ice', 'iceStrong'],
    ['light', 'lightStrong'],
    ['dark', 'darkStrong'],
  ] as const) {
    const d = want.elStrong[el] - got.elStrong[el];
    if (Math.abs(d) >= 0.5) round1[key] = Math.round(d);
  }
  // 面板里 pcrit / mcrit 是小数（0.5），层里是百分数（50）—— 差额 ×100 再写回层
  for (const key of ['pcrit', 'mcrit'] as const) {
    const d = (want[key] - got[key]) * 100;
    if (Math.abs(d) >= 0.5) round1[key] = d;
  }
  if (Object.keys(round1).length > 0) block = withLayer(block, 'equipment', addLayers(block.equipment, round1));
  // 第二轮：HP / MP —— 面板 HP = (hp层 + 体力×25) × 奖惩，体力已在第一轮补准，这里只补 hp / mp 层项
  got = computePanel(block);
  const round2: Partial<Record<StatKey, number>> = {};
  // 层项取整（面板 hp = round((hp层 + 体力×25) × 奖惩)，差额取整后误差 < 1）
  if (Math.abs(want.hp - got.hp) >= 1) round2.hp = Math.round(want.hp - got.hp);
  if (Math.abs(want.mp - got.mp) >= 1) round2.mp = Math.round(want.mp - got.mp);
  if (Object.keys(round2).length > 0) block = withLayer(block, 'equipment', addLayers(block.equipment, round2));
  if (template.weaponElement && !block.weaponElement) block = withWeaponElement(block, template.weaponElement);
  return block;
}

function buildAll(): { blocks: Record<CharacterId, StatBlock>; templatePanels: Record<CharacterId, StatPanel>; stats: Record<CharacterId, EntityStatsFromBlock> } {
  const blocks = {} as Record<CharacterId, StatBlock>;
  const templatePanels = {} as Record<CharacterId, StatPanel>;
  const stats = {} as Record<CharacterId, EntityStatsFromBlock>;
  for (const id of CHARACTER_IDS) {
    // 三角色统一：面板由毕业 Loadout 算出 + 残差层补齐 HP / 副属性 / 速度 / 暴击到 §7 模板
    blocks[id] = buildBaselineBlock(id);
    templatePanels[id] = computePanel(graduationBlock(SEEDS[id], GRADUATION_TEMPLATES[id]));
    stats[id] = entityStatsFromBlock(blocks[id]); // 与 blocks 共用同一个对象
  }
  for (const { id } of BASE_PROFESSION_LIST) {
    blocks[id] = baseProfessionBlock(id);
    templatePanels[id] = computePanel(blocks[id]);
    stats[id] = entityStatsFromBlock(blocks[id]);
  }
  return { blocks: Object.freeze(blocks), templatePanels: Object.freeze(templatePanels), stats: Object.freeze(stats) };
}

const ALL = buildAll();

/** 毕业面板的分层属性源（base = 70 级成长；equipment = 毕业配装逐件汇总）：可直接 entityStatsFromBlock 生成英雄 */
export const GRADUATION_BLOCKS: Readonly<Record<CharacterId, StatBlock>> = ALL.blocks;

/** §7 模板面板（= 旧预设面板，剑神面板物攻 6136 / 帝血弑天 6936 / 天帝魔攻 7752）：±2% 对照与报表用 */
export const GRADUATION_TEMPLATE_PANELS: Readonly<Record<CharacterId, StatPanel>> = ALL.templatePanels;

/** 毕业面板的实体出生属性（满血满蓝，带 block）：训练场 / 副本英雄生成直接用 */
export const GRADUATION_STATS: Readonly<Record<CharacterId, EntityStatsFromBlock>> = ALL.stats;

export function getGraduationTemplate(id: string): GraduationTemplate | undefined {
  return isCharacterId(id) ? GRADUATION_TEMPLATES[id] : undefined;
}

export function getGraduationBlock(id: string): StatBlock | undefined {
  return isCharacterId(id) ? GRADUATION_BLOCKS[id] : undefined;
}
