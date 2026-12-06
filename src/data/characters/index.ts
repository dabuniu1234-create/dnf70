/**
 * 角色注册表 · 数据表。
 *
 * 剑魂 / 狂战士已按 docs/design/70 的数值与技能实现（见 ./swordmaster.ts、./berserker.ts）；
 * 阿修罗仍为占位（stub: true），角色成员替换内容即可，**不要改 id**（存档、UI、场景都用 id 引用）。
 *
 * 本目录是纯数据：不得 import phaser，也不得访问浏览器 API（有测试守护）。
 */

import { SWORDMASTER } from './swordmaster';
import { BERSERKER } from './berserker';

export type CharacterId = 'swordmaster' | 'berserker' | 'asura';

/** 1 级裸属性（占位；70 级成长曲线由角色成员补） */
export interface CharacterBaseStats {
  hp: number;
  mp: number;
  strength: number;
  intellect: number;
  vitality: number;
  spirit: number;
}

/** 灰盒配色（0xRRGGBB），表现层画方块用 */
export interface GreyboxPalette {
  body: number;
  dark: number;
  accent: number;
}

export interface CharacterDef {
  id: CharacterId;
  /** 中文名 */
  name: string;
  /** 职业称号 */
  title: string;
  /** 一觉名称（50 级，main-design §0） */
  awakening1Name: string;
  /** 二觉名称（团队口径：技能取二觉完全体） */
  awakening2Name: string;
  /** 可用武器类型 */
  weapons: readonly string[];
  /** 专精防具 */
  armorType: string;
  greybox: GreyboxPalette;
  /** 占位数值；70 级毕业模板见 docs/design/70/formulas.md §7 */
  baseStats: CharacterBaseStats;
  /** 技能 id 列表（技能成员按 docs/design/70/characters/<id>.md 填充） */
  skillIds: readonly string[];
  /** true = 占位条目，等待对应成员替换；false = 已按设计文档实现 */
  stub: boolean;
  notes?: string;
}

const CHARACTERS: Record<CharacterId, CharacterDef> = {
  swordmaster: SWORDMASTER,
  berserker: BERSERKER,
  asura: {
    id: 'asura',
    name: '阿修罗',
    title: '鬼剑士（阿修罗）',
    awakening1Name: '大暗黑天',
    awakening2Name: '天帝',
    weapons: ['短剑', '太刀', '巨剑', '钝器', '光剑'],
    armorType: '板甲',
    greybox: { body: 0x8b7cf6, dark: 0x3d3578, accent: 0xd4b46a },
    baseStats: { hp: 1000, mp: 520, strength: 50, intellect: 75, vitality: 55, spirit: 60 },
    skillIds: [],
    stub: true,
    notes: '数值与技能为占位，等待角色成员按 docs/design/70/characters/asura.md 替换。',
  },
};

export const CHARACTER_LIST: readonly CharacterDef[] = [CHARACTERS.swordmaster, CHARACTERS.berserker, CHARACTERS.asura];

export function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === 'string' && value in CHARACTERS;
}

export function getCharacter(id: string): CharacterDef | undefined {
  return isCharacterId(id) ? CHARACTERS[id] : undefined;
}
