import { mapBaseProfessions } from '../data/characters/base-professions';
/**
 * 技能窗口数据（纯 TS：不碰 DOM、不 import phaser；layering.test.ts 守护）。
 *
 * 技能窗口（K，一期只读）显示：角色名 / 二觉名、技能栏 14 格里放了什么、未放入技能栏的主动技能、被动。
 * - 技能名称 / 冷却 / MP / 形态全部来自 SKILL_REGISTRY（src/data/skills → 角色技能表）；
 * - 技能栏放法来自表现层当前用的 SkillSlots；角标来自当前角色键位表（改键后跟着变）；
 * - 角色技能表的来源按角色 id 查表（SOURCES）：三角色都已接入；角色表里标了「未实装」的被动（如阿修罗绝对感知 P2）按 implemented=false 显示。
 */

import { getCharacter, BASE_PROFESSION_DEFS, isBaseProfessionId, type CharacterId } from '../data/characters';
import { ASURA_PASSIVES, ASURA_SKILL_META, ASURA_SKILL_IDS } from '../data/characters/asura';
import { BERSERKER_PASSIVES, BERSERKER_SKILL_IDS, BERSERKER_SKILL_META } from '../data/characters/berserker';
import { SOUL_BENDER_PASSIVES, SOUL_BENDER_SKILL_IDS } from '../data/characters/soul-bender';
import { GHOSTBLADE_PASSIVES, GHOSTBLADE_SKILL_IDS } from '../data/characters/ghostblade';
import { LAUNCHER_PASSIVES, LAUNCHER_SKILL_IDS, LAUNCHER_SKILL_META } from '../data/characters/launcher';
import { ELEMENTALIST_PASSIVES, ELEMENTALIST_SKILL_IDS } from '../data/characters/elementalist';
import { skillIconFor } from '../data/icons';
import {
  ASURA_SLOTS,
  BERSERKER_SLOTS,
  ELEMENTALIST_SLOTS,
  getSkill,
  GHOSTBLADE_SLOTS,
  LAUNCHER_SLOTS,
  SOUL_BENDER_SLOTS,
  SWORDMASTER_SLOTS,
} from '../data/skills';
import { SLOT_ACTIONS, type SkillDef, type SkillSlots, type SkillType } from '../sim/combat/skills';
import { DEFAULT_KEYMAP } from '../sim/input';
import { keyLabel, type Keybinds } from '../sim/keybinds';
import { SWORDMASTER_ACTIVE_SKILL_IDS, SWORDMASTER_PASSIVES } from '../sim/skills/swordmaster';
import type { Element } from '../sim/stats/types';

export const SKILL_TYPE_LABELS: Readonly<Record<SkillType, string>> = Object.freeze({
  melee: '近战',
  multi: '多段',
  projectile: '投射物',
  area: '区域',
  sustained: '持续',
  dash: '位移',
  grab: '抓取',
  buff: 'Buff',
});

export const ELEMENT_LABELS: Readonly<Record<Element, string>> = Object.freeze({ fire: '火', ice: '冰', light: '光', dark: '暗' });

export interface SkillRow {
  id: string;
  name: string;
  icon: string;
  type: SkillType;
  typeLabel: string;
  /** 冷却秒（0 = 无冷却） */
  cooldownSeconds: number;
  mp: number;
  /** 学习等级（角色表给了才显示） */
  learnLv: number | null;
  /** 技能栏下标（0 普攻 … 13 指令）；null = 未放入技能栏 */
  slot: number | null;
  /** 技能栏角标（当前键位） */
  key: string;
  charged: boolean;
  airOk: boolean;
  elementLabel?: string;
  /** 数值为占位 / 待确认 */
  stub: boolean;
}

export interface PassiveRow {
  id: string;
  name: string;
  icon: string;
  learnLv: number | null;
  level: number | null;
  maxLevel: number | null;
  effect: string;
  /** 角色表标注了实装状态才显示 */
  implemented: boolean | null;
}

export interface SkillWindowData {
  character: { id: CharacterId; name: string; title: string; awakening1: string; awakening2: string };
  /** 技能栏（按槽位 0..13 顺序；空槽不列） */
  bar: SkillRow[];
  /** 主动技能里没放进技能栏的 */
  others: SkillRow[];
  passives: PassiveRow[];
  /** 数据来源 / 空态说明 */
  note: string;
}

interface SkillSource {
  ids: readonly string[];
  passives: PassiveRow[];
  note: string;
}

const SOURCES: Readonly<Record<CharacterId, () => SkillSource>> = Object.freeze({
  ...mapBaseProfessions((def) => () => ({ ids: def.skillIds, passives: [], note: '基础职业技能' })),
  swordmaster: () => ({
    ids: SWORDMASTER_ACTIVE_SKILL_IDS,
    passives: SWORDMASTER_PASSIVES.map((passive) => ({ id: passive.id, name: passive.name, icon: skillIconFor(passive.id), learnLv: null, level: passive.presetLevel, maxLevel: passive.maxLevel, effect: passive.effect, implemented: passive.implemented })),
    note: '技能表：src/sim/skills/swordmaster（数值取 swordmaster.md 满级 / 契约列；MP 与帧数据为 ※ 设计值）',
  }),
  berserker: () => ({
    ids: BERSERKER_SKILL_IDS,
    passives: BERSERKER_PASSIVES.map((passive) => ({ id: passive.id, name: passive.name, icon: skillIconFor(passive.id), learnLv: passive.learnLv, level: null, maxLevel: passive.maxLv, effect: '', implemented: null })),
    note: '技能表：src/data/characters/berserker（S02 高；帧数据 / MP / 标 ※ 的 CD 为设计值）',
  }),
  asura: () => ({
    ids: ASURA_SKILL_IDS,
    passives: ASURA_PASSIVES.map((passive) => ({ id: passive.id, name: passive.name, icon: skillIconFor(passive.id), learnLv: passive.learnLv, level: passive.maxLv, maxLevel: passive.maxLv, effect: passive.effect, implemented: true })),
    note: '技能表：src/data/characters/asura（参考 dawnbreak sword_asura 技能体系）',
  }),
  'soul-bender': () => ({
    ids: SOUL_BENDER_SKILL_IDS,
    passives: SOUL_BENDER_PASSIVES.map((passive) => ({ id: passive.id, name: passive.name, icon: skillIconFor(passive.id), learnLv: 15, level: 10, maxLevel: 10, effect: passive.source, implemented: true })),
    note: '技能表：src/data/characters/soul-bender（鬼泣·黑暗君主技能体系）',
  }),
  ghostblade: () => ({
    ids: GHOSTBLADE_SKILL_IDS,
    passives: GHOSTBLADE_PASSIVES.map((passive) => ({ id: passive.id, name: passive.name, icon: skillIconFor(passive.id), learnLv: passive.learnLv, level: passive.maxLv, maxLevel: passive.maxLv, effect: passive.effect, implemented: true })),
    note: '技能表：src/data/characters/ghostblade（剑影·夜见罗刹技能体系）',
  }),
  launcher: () => ({
    ids: LAUNCHER_SKILL_IDS,
    passives: LAUNCHER_PASSIVES.map((passive) => ({ id: passive.id, name: passive.name, icon: skillIconFor(passive.id), learnLv: passive.learnLv, level: passive.maxLv, maxLevel: passive.maxLv, effect: passive.effect, implemented: true })),
    note: '技能表：src/data/characters/launcher（枪炮师·毁灭者技能体系）',
  }),
  elementalist: () => ({
    ids: ELEMENTALIST_SKILL_IDS,
    passives: ELEMENTALIST_PASSIVES.map((passive) => ({ id: passive.id, name: passive.name, icon: skillIconFor(passive.id), learnLv: passive.learnLv, level: passive.maxLv, maxLevel: passive.maxLv, effect: passive.effect, implemented: true })),
    note: '技能表：src/data/characters/elementalist（元素师·元素圣灵技能体系）',
  }),
});

/** 冷却 tick → 秒（保留 1 位；整秒不带小数） */
export function cooldownText(ticks: number): string {
  if (ticks <= 0) return '无冷却';
  const seconds = ticks / 60;
  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)}s`;
}

/** 城镇里（没有战斗会话）技能窗口预览用：三职业各自用自己的默认栏 */
export function defaultSlotsFor(characterId: CharacterId): SkillSlots {
  if (characterId === 'berserker') return BERSERKER_SLOTS;
  if (characterId === 'asura') return ASURA_SLOTS;
  if (characterId === 'soul-bender') return SOUL_BENDER_SLOTS;
  if (characterId === 'ghostblade') return GHOSTBLADE_SLOTS;
  if (characterId === 'launcher') return LAUNCHER_SLOTS;
  if (characterId === 'elementalist') return ELEMENTALIST_SLOTS;
  if (isBaseProfessionId(characterId)) return BASE_PROFESSION_DEFS[characterId].defaultSlots;
  return SWORDMASTER_SLOTS;
}

export function skillRowOf(def: SkillDef, slot: number | null, keybinds: Keybinds): SkillRow {
  const action = slot !== null ? SLOT_ACTIONS[slot] : undefined;
  const code = action ? keybinds[action][0] : undefined;
  const element = def.hit?.element;
  const learnLv = BERSERKER_SKILL_META[def.id]?.learnLv ?? ASURA_SKILL_META[def.id]?.learnLv ?? LAUNCHER_SKILL_META[def.id]?.learnLv ?? null;
  return {
    id: def.id,
    name: def.name,
    icon: skillIconFor(def.id, def.type),
    type: def.type,
    typeLabel: SKILL_TYPE_LABELS[def.type] ?? def.type,
    cooldownSeconds: def.cooldownTicks / 60,
    mp: def.mpCost,
    learnLv,
    slot,
    key: code ? keyLabel(code) : '',
    charged: !!def.charge,
    airOk: !!def.airOk,
    elementLabel: element ? `${ELEMENT_LABELS[element]}属性` : undefined,
    stub: !!def.stub,
  };
}

export function buildSkillWindowData(characterId: CharacterId, slots: SkillSlots, keybinds: Keybinds = DEFAULT_KEYMAP): SkillWindowData {
  const character = getCharacter(characterId);
  const source = SOURCES[characterId]();
  // 技能栏预览反映「场景实际会放的技能」：有定义就显示，不按角色表过滤（训练场一期借剑魂默认栏给其它职业）；
  // 「未放入技能栏的主动技能 / 被动」只认该角色自己的技能表（source.ids），不把别的职业的技能算进来
  const bar: SkillRow[] = [];
  const placed = new Set<string>();
  for (let slot = 0; slot < slots.length; slot++) {
    const id = slots[slot];
    if (!id || placed.has(id)) continue;
    const def = getSkill(id);
    if (!def) continue;
    placed.add(id);
    bar.push(skillRowOf(def, slot, keybinds));
  }
  const others: SkillRow[] = [];
  for (const id of source.ids) {
    if (placed.has(id)) continue;
    const def = getSkill(id);
    if (def) others.push(skillRowOf(def, null, keybinds));
  }
  return {
    character: {
      id: characterId,
      name: character?.name ?? characterId,
      title: character?.title ?? '',
      awakening1: character?.awakening1Name ?? '',
      awakening2: character?.awakening2Name ?? '',
    },
    bar,
    others,
    passives: source.passives,
    note: source.note,
  };
}
