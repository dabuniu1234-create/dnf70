/**
 * 角色注册表 · 数据表。
 *
 * 剑魂 / 狂战士 / 阿修罗均已按 docs/design/70 的数值与技能实现（见 ./swordmaster.ts、./berserker.ts、./asura.ts）；
 * 条目由对应成员维护，**不要改 id**（存档、UI、场景都用 id 引用）。
 *
 * 本目录是纯数据：不得 import phaser，也不得访问浏览器 API（有测试守护）。
 */

import { SWORDMASTER } from './swordmaster';
import { BERSERKER } from './berserker';
import { ASURA } from './asura';
import { SOUL_BENDER } from './soul-bender';
import { GHOSTBLADE } from './ghostblade';
import { LAUNCHER } from './launcher';
import { ELEMENTALIST } from './elementalist';

import type { ProfessionId } from './careers';
import { mapBaseProfessions } from './base-professions';

export type CharacterId = LegacyCharacterId | ProfessionId;
export type LegacyCharacterId = 'swordmaster' | 'berserker' | 'asura' | 'soul-bender' | 'ghostblade' | 'launcher' | 'elementalist';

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

export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  swordmaster: SWORDMASTER,
  berserker: BERSERKER,
  asura: ASURA,
  'soul-bender': SOUL_BENDER,
  ghostblade: GHOSTBLADE,
  launcher: LAUNCHER,
  elementalist: ELEMENTALIST,
  ...mapBaseProfessions((def) => ({ ...def, awakening1Name: '', awakening2Name: '', stub: false })),
};

export const CHARACTER_LIST: readonly CharacterDef[] = Object.values(CHARACTERS);

export function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === 'string' && Object.hasOwn(CHARACTERS, value);
}

export {
  BASE_PROFESSION_DEFS,
  BASE_PROFESSION_LIST,
  baseProfessionBaseLayer,
  baseProfessionBlock,
  baseProfessionSeedOf,
  baseProfessionStats,
  getBaseProfessionDef,
  isBaseProfessionId,
  type BaseProfessionDef,
  type DamageArchetype,
} from './base-professions';

export function getCharacter(id: string): CharacterDef | undefined {
  return isCharacterId(id) ? CHARACTERS[id] : undefined;
}
