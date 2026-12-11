/**
 * 基础职业：鬼剑士（sword）技能与 Buff 数据表（纯数据，不碰 Phaser / DOM）。
 *
 * 数值按 BOSS_HP_SCALE（Boss 10,000 血口径）折算，与既有剑魂基础招式保持同一量级。
 */

import { COMMAND_SLOT, SLOT_COUNT, type SkillDef, type SkillSlots } from '../../../sim/combat/skills';
import type { BuffDef } from '../../../sim/core/buffs';
import { scaledPercent, sec } from '../../../sim/skills/swordmaster/common';

export const SW = {
  basic1: 'sw_basic_1',
  basic2: 'sw_basic_2',
  basic3: 'sw_basic_3',
  upslash: 'sw_upslash',
  guard: 'sw_guard',
  ghost: 'sw_ghost',
  silver: 'sw_silver',
} as const;

export const SWORD_BASE_BUFFS: readonly BuffDef[] = [
  {
    id: SW.guard,
    name: '格挡',
    durationTicks: sec(1.5),
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { defensePct: 60 },
    source: '基础鬼剑士·格挡（短时举剑格挡减伤 60%）',
  },
];

export const SWORD_BASE_SKILLS: readonly SkillDef[] = [
  // —— 普攻三段 ——
  {
    id: SW.basic1,
    name: '鬼剑普攻·一式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 12, frames: 4 },
    hit: { damagePercent: scaledPercent(115), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 12 },
    range: { reach: 56, depth: 40, z0: 0, z1: 66 },
    comboNext: SW.basic2,
    airOk: true,
    source: '基础鬼剑士·普攻一段',
  },
  {
    id: SW.basic2,
    name: '鬼剑普攻·二式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 9, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 12, frames: 4 },
    hit: { damagePercent: scaledPercent(125), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 14 },
    range: { reach: 58, depth: 40, z0: 0, z1: 66 },
    comboNext: SW.basic3,
    airOk: true,
    source: '基础鬼剑士·普攻二段',
  },
  {
    id: SW.basic3,
    name: '鬼剑普攻·三式',
    type: 'melee',
    frame: { startup: 6, active: 4, recovery: 13, cancelFrom: 10, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 18, frames: 5 },
    hit: { damagePercent: scaledPercent(170), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 18, knockbackDistance: 64 },
    range: { reach: 66, depth: 44, z0: 0, z1: 72 },
    airOk: true,
    source: '基础鬼剑士·普攻三段',
  },

  // —— 共通基础技能 ——
  {
    id: SW.upslash,
    name: '上挑',
    type: 'melee',
    frame: { startup: 5, active: 4, recovery: 12, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: sec(2),
    mpCost: 10,
    dash: { distance: 14, frames: 4 },
    superArmorTicks: 8,
    hit: { damagePercent: scaledPercent(180), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 16, knockbackDistance: 18, launchHeight: 110, knockdownTicks: 40 },
    range: { reach: 64, depth: 42, z0: 0, z1: 80 },
    source: '基础鬼剑士·上挑（起手霸体浮空）',
  },
  {
    id: SW.guard,
    name: '格挡',
    type: 'buff',
    frame: { startup: 2, active: 10, recovery: 8, cancelFrom: 8, cancelInto: ['skill', 'move', 'jump'] },
    cooldownTicks: sec(2),
    mpCost: 5,
    selfBuffId: SW.guard,
    source: '基础鬼剑士·格挡（60% 减伤）',
  },
  {
    id: SW.ghost,
    name: '鬼斩',
    type: 'melee',
    frame: { startup: 7, active: 5, recovery: 14, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: sec(6),
    mpCost: 18,
    dash: { distance: 20, frames: 5 },
    hit: { damagePercent: scaledPercent(260), damageType: 'magical', element: 'dark', hitstopTicks: 6, hitstunTicks: 20, knockbackDistance: 96, knockdownTicks: 40 },
    range: { reach: 92, depth: 50, z0: 0, z1: 78 },
    source: '基础鬼剑士·鬼斩（暗属性魔法击飞）',
  },
  {
    id: SW.silver,
    name: '银光落刃',
    type: 'area',
    frame: { startup: 6, active: 5, recovery: 14, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: sec(4),
    mpCost: 12,
    airOk: true,
    superArmorTicks: 14,
    hit: { damagePercent: scaledPercent(240), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 18, knockbackDistance: 56, knockdownTicks: 45 },
    range: { reach: 36, depth: 50, z0: 0, z1: 64 },
    area: { radius: 95, ticks: 6, hitInterval: 6, z0: 0, z1: 64 },
    source: '基础鬼剑士·银光落刃（空中下劈冲击波）',
  },
];

export const SWORD_BASE_SLOTS: SkillSlots = (() => {
  const slots = new Array<string | null>(SLOT_COUNT).fill(null);
  slots[0] = SW.basic1;
  slots[1] = SW.upslash;
  slots[2] = SW.guard;
  slots[3] = SW.ghost;
  slots[4] = SW.silver;
  slots[COMMAND_SLOT] = SW.upslash;
  return Object.freeze(slots);
})();
