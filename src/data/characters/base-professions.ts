/**
 * 5 个基础职业的角色定义与 1→70 级成长锚定数据表（纯数据，不碰 Phaser / DOM）。
 *
 * 成长公式沿用 src/sim/stats/growth.ts：
 * - Lv.1 = baseStats（力量 / 智力 / 体力 / 精神 + 换算前基础 HP / MP）
 * - Lv.70 裸装四维 = graduationTemplate × 0.40，Lv.70 全量面板由 graduationBlock(seed, template) 给出
 * - 1~69 级按 growthLayer(seed, template, level) 线性插值
 */

import type { SkillSlots } from '../../sim/combat/skills';
import {
  createBlock,
  entityStatsFromBlock,
  graduationBlock,
  growthLayer,
  LEVEL_CAP,
  type CoreSeed,
  type Element,
  type EntityStatsFromBlock,
  type GraduationTemplate,
  type StatBlock,
  type StatLayer,
} from '../../sim/stats';
import type { ArmorType, WeaponType } from '../../sim/equipment/types';
import { BASE_PROFESSION_SKILL_IDS_BY_ID, BASE_PROFESSION_SLOTS_BY_ID } from '../skills/base';
import type { ProfessionId } from './careers';
import type { CharacterBaseStats, GreyboxPalette } from './index';

export type DamageArchetype = 'percent_phys' | 'percent_mag' | 'fixed_phys' | 'fixed_mag' | 'hybrid';

export interface BaseProfessionDef {
  readonly id: ProfessionId;
  readonly name: string;
  readonly title: string;
  readonly tier: 'base';
  readonly armorType: ArmorType;
  readonly weapons: readonly WeaponType[];
  readonly damageArchetype: DamageArchetype;
  readonly primaryStat: 'str' | 'int';
  readonly preferredElement?: Element;
  readonly greybox: GreyboxPalette;
  readonly baseStats: CharacterBaseStats;
  readonly graduationTemplate: GraduationTemplate;
  readonly basicAttackId: string;
  readonly skillIds: readonly string[];
  readonly defaultSlots: SkillSlots;
}

/** 从同一组职业定义派生完整的五职业查找表。 */
export function mapBaseProfessions<T>(select: (def: BaseProfessionDef) => T): Record<ProfessionId, T> {
  return {
    sword: select(BASE_PROFESSION_DEFS.sword),
    gun: select(BASE_PROFESSION_DEFS.gun),
    mage: select(BASE_PROFESSION_DEFS.mage),
    fighter: select(BASE_PROFESSION_DEFS.fighter),
    priest: select(BASE_PROFESSION_DEFS.priest),
  };
}

export const BASE_PROFESSION_DEFS: Readonly<Record<ProfessionId, BaseProfessionDef>> = Object.freeze({
  sword: {
    id: 'sword',
    name: '鬼剑士',
    title: '鬼手剑士',
    tier: 'base',
    armorType: '轻甲',
    weapons: ['太刀', '光剑', '巨剑', '短剑', '钝器'],
    damageArchetype: 'percent_phys',
    primaryStat: 'str',
    preferredElement: 'dark',
    greybox: { body: 0x3a3442, dark: 0x221d27, accent: 0xdcaf70 },
    baseStats: { hp: 1050, mp: 420, strength: 70, intellect: 40, vitality: 60, spirit: 45 },
    graduationTemplate: {
      id: 'sword',
      name: '鬼剑士',
      level: LEVEL_CAP,
      str: 1750,
      int: 700,
      vit: 450,
      spr: 350,
      hp: 18000,
      mp: 9000,
      weaponPhys: 700,
      weaponMag: 520,
      independent: 1200,
      ignoreAtk: 0,
      pcrit: 30,
      mcrit: 10,
      elStrong: { dark: 20 },
      aspd: 20,
      cast: 10,
      mspd: 8,
      source: '基础鬼剑士 70 级基准成长模板（※ 设计值）',
    },
    basicAttackId: BASE_PROFESSION_SKILL_IDS_BY_ID.sword[0]!,
    skillIds: BASE_PROFESSION_SKILL_IDS_BY_ID.sword,
    defaultSlots: BASE_PROFESSION_SLOTS_BY_ID.sword,
  },
  gun: {
    id: 'gun',
    name: '神枪手（女）',
    title: '天界游侠',
    tier: 'base',
    armorType: '皮甲',
    weapons: ['左轮枪', '自动手枪', '步枪', '手炮', '手弩'],
    damageArchetype: 'percent_phys',
    primaryStat: 'str',
    greybox: { body: 0x674538, dark: 0x3b261e, accent: 0xe47d69 },
    baseStats: { hp: 920, mp: 460, strength: 64, intellect: 52, vitality: 48, spirit: 48 },
    graduationTemplate: {
      id: 'gun',
      name: '神枪手（女）',
      level: LEVEL_CAP,
      str: 1800,
      int: 850,
      vit: 380,
      spr: 380,
      hp: 15500,
      mp: 9600,
      weaponPhys: 720,
      weaponMag: 560,
      independent: 1200,
      ignoreAtk: 0,
      pcrit: 35,
      mcrit: 12,
      elStrong: {},
      aspd: 24,
      cast: 12,
      mspd: 12,
      source: '基础神枪手（女）70 级基准成长模板（※ 设计值）',
    },
    basicAttackId: BASE_PROFESSION_SKILL_IDS_BY_ID.gun[0]!,
    skillIds: BASE_PROFESSION_SKILL_IDS_BY_ID.gun,
    defaultSlots: BASE_PROFESSION_SLOTS_BY_ID.gun,
  },
  mage: {
    id: 'mage',
    name: '魔法师（女）',
    title: '魔界旅人',
    tier: 'base',
    armorType: '布甲',
    weapons: ['法杖', '魔杖', '矛', '棍棒', '扫把'],
    damageArchetype: 'percent_mag',
    primaryStat: 'int',
    preferredElement: 'light',
    greybox: { body: 0x634970, dark: 0x372740, accent: 0xc594f1 },
    baseStats: { hp: 820, mp: 600, strength: 38, intellect: 82, vitality: 42, spirit: 62 },
    graduationTemplate: {
      id: 'mage',
      name: '魔法师（女）',
      level: LEVEL_CAP,
      str: 780,
      int: 2050,
      vit: 340,
      spr: 560,
      hp: 14000,
      mp: 15500,
      weaponPhys: 540,
      weaponMag: 760,
      independent: 1300,
      ignoreAtk: 0,
      pcrit: 12,
      mcrit: 38,
      elStrong: { light: 30 },
      aspd: 8,
      cast: 28,
      mspd: 10,
      source: '基础魔法师（女）70 级基准成长模板（※ 设计值）',
    },
    basicAttackId: BASE_PROFESSION_SKILL_IDS_BY_ID.mage[0]!,
    skillIds: BASE_PROFESSION_SKILL_IDS_BY_ID.mage,
    defaultSlots: BASE_PROFESSION_SLOTS_BY_ID.mage,
  },
  fighter: {
    id: 'fighter',
    name: '格斗家（男）',
    title: '武道行者',
    tier: 'base',
    armorType: '轻甲',
    weapons: ['手套', '臂铠', '爪', '拳套', '东方棍'],
    damageArchetype: 'percent_phys',
    primaryStat: 'str',
    greybox: { body: 0x754138, dark: 0x42221d, accent: 0xcab397 },
    baseStats: { hp: 1080, mp: 400, strength: 74, intellect: 44, vitality: 62, spirit: 42 },
    graduationTemplate: {
      id: 'fighter',
      name: '格斗家（男）',
      level: LEVEL_CAP,
      str: 1900,
      int: 680,
      vit: 470,
      spr: 340,
      hp: 19500,
      mp: 8400,
      weaponPhys: 710,
      weaponMag: 500,
      independent: 1250,
      ignoreAtk: 0,
      pcrit: 32,
      mcrit: 8,
      elStrong: {},
      aspd: 22,
      cast: 8,
      mspd: 12,
      source: '基础格斗家（男）70 级基准成长模板（※ 设计值）',
    },
    basicAttackId: BASE_PROFESSION_SKILL_IDS_BY_ID.fighter[0]!,
    skillIds: BASE_PROFESSION_SKILL_IDS_BY_ID.fighter,
    defaultSlots: BASE_PROFESSION_SLOTS_BY_ID.fighter,
  },
  priest: {
    id: 'priest',
    name: '圣职者（男）',
    title: '圣堂修士',
    tier: 'base',
    armorType: '板甲',
    weapons: ['十字架', '念珠', '图腾', '战斧', '镰刀'],
    damageArchetype: 'hybrid',
    primaryStat: 'str',
    preferredElement: 'light',
    greybox: { body: 0x4c515d, dark: 0x2c3038, accent: 0xd8c5a4 },
    baseStats: { hp: 1200, mp: 500, strength: 66, intellect: 66, vitality: 72, spirit: 68 },
    graduationTemplate: {
      id: 'priest',
      name: '圣职者（男）',
      level: LEVEL_CAP,
      str: 1780,
      int: 1450,
      vit: 560,
      spr: 520,
      hp: 23000,
      mp: 13500,
      weaponPhys: 700,
      weaponMag: 660,
      independent: 1300,
      ignoreAtk: 0,
      pcrit: 24,
      mcrit: 22,
      elStrong: { light: 25 },
      aspd: 12,
      cast: 18,
      mspd: 6,
      source: '基础圣职者（男）70 级基准成长模板（※ 设计值）',
    },
    basicAttackId: BASE_PROFESSION_SKILL_IDS_BY_ID.priest[0]!,
    skillIds: BASE_PROFESSION_SKILL_IDS_BY_ID.priest,
    defaultSlots: BASE_PROFESSION_SLOTS_BY_ID.priest,
  },
});

export const BASE_PROFESSION_LIST: readonly BaseProfessionDef[] = Object.freeze([
  BASE_PROFESSION_DEFS.sword,
  BASE_PROFESSION_DEFS.gun,
  BASE_PROFESSION_DEFS.mage,
  BASE_PROFESSION_DEFS.fighter,
  BASE_PROFESSION_DEFS.priest,
]);

export function isBaseProfessionId(value: unknown): value is ProfessionId {
  return typeof value === 'string' && Object.hasOwn(BASE_PROFESSION_DEFS, value);
}

export function getBaseProfessionDef(id: string): BaseProfessionDef | undefined {
  return isBaseProfessionId(id) ? BASE_PROFESSION_DEFS[id] : undefined;
}

export function baseProfessionSeedOf(id: ProfessionId): CoreSeed {
  const s = BASE_PROFESSION_DEFS[id].baseStats;
  return { str: s.strength, int: s.intellect, vit: s.vitality, spr: s.spirit, hp: s.hp, mp: s.mp };
}

export function baseProfessionBaseLayer(id: ProfessionId, level: number): StatLayer {
  return growthLayer(baseProfessionSeedOf(id), BASE_PROFESSION_DEFS[id].graduationTemplate, level);
}

export function baseProfessionBlock(id: ProfessionId, level: number = LEVEL_CAP): StatBlock {
  const seed = baseProfessionSeedOf(id);
  const template = BASE_PROFESSION_DEFS[id].graduationTemplate;
  if (level >= template.level) return graduationBlock(seed, template);
  return createBlock({ level, base: growthLayer(seed, template, level), weaponElement: template.weaponElement });
}

export function baseProfessionStats(id: ProfessionId, level: number = LEVEL_CAP): EntityStatsFromBlock {
  return entityStatsFromBlock(baseProfessionBlock(id, level));
}
