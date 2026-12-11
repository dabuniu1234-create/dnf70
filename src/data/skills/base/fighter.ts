/**
 * 基础职业：格斗家（男）（fighter）技能与 Buff 数据表（纯数据，不碰 Phaser / DOM）。
 *
 * 数值按 BOSS_HP_SCALE（Boss 10,000 血口径）折算，含拳腿四段连击与上踢/前踢/下段踢/瞬步。
 */

import { COMMAND_SLOT, SLOT_COUNT, type SkillDef, type SkillSlots } from '../../../sim/combat/skills';
import type { BuffDef } from '../../../sim/core/buffs';
import { scaledPercent, sec } from '../../../sim/skills/swordmaster/common';

export const FG = {
  basic1: 'fg_basic_1',
  basic2: 'fg_basic_2',
  basic3: 'fg_basic_3',
  basic4: 'fg_basic_4',
  highkick: 'fg_highkick',
  hammer: 'fg_hammer',
  lowkick: 'fg_lowkick',
  flash: 'fg_flash',
} as const;

export const FIGHTER_BASE_BUFFS: readonly BuffDef[] = [];

export const FIGHTER_BASE_SKILLS: readonly SkillDef[] = [
  // —— 拳腿四段普攻 ——
  {
    id: FG.basic1,
    name: '格斗连击·快拳',
    type: 'melee',
    frame: { startup: 3, active: 3, recovery: 7, cancelFrom: 5, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 10, frames: 3 },
    hit: { damagePercent: scaledPercent(85), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 11, knockbackDistance: 10 },
    range: { reach: 48, depth: 36, z0: 0, z1: 62 },
    comboNext: FG.basic2,
    airOk: true,
    source: '基础格斗家（男）·普攻一段',
  },
  {
    id: FG.basic2,
    name: '格斗连击·低踢',
    type: 'melee',
    frame: { startup: 3, active: 3, recovery: 7, cancelFrom: 5, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 10, frames: 3 },
    hit: { damagePercent: scaledPercent(90), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 11, knockbackDistance: 12 },
    range: { reach: 52, depth: 38, z0: 0, z1: 48 },
    comboNext: FG.basic3,
    airOk: true,
    source: '基础格斗家（男）·普攻二段',
  },
  {
    id: FG.basic3,
    name: '格斗连击·中段踢',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 12, frames: 4 },
    hit: { damagePercent: scaledPercent(105), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 14, knockbackDistance: 20 },
    range: { reach: 56, depth: 40, z0: 0, z1: 66 },
    comboNext: FG.basic4,
    airOk: true,
    source: '基础格斗家（男）·普攻三段',
  },
  {
    id: FG.basic4,
    name: '格斗连击·下劈腿',
    type: 'melee',
    frame: { startup: 6, active: 4, recovery: 12, cancelFrom: 10, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 16, frames: 4 },
    hit: { damagePercent: scaledPercent(145), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 18, knockbackDistance: 56, knockdownTicks: 38 },
    range: { reach: 60, depth: 42, z0: 0, z1: 72 },
    airOk: true,
    source: '基础格斗家（男）·普攻四段',
  },

  // —— 共通基础技能 ——
  {
    id: FG.highkick,
    name: '上踢',
    type: 'melee',
    frame: { startup: 5, active: 4, recovery: 12, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: sec(2),
    mpCost: 10,
    dash: { distance: 28, frames: 4 },
    superArmorTicks: 12,
    hit: { damagePercent: scaledPercent(180), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 16, knockbackDistance: 18, launchHeight: 118, knockdownTicks: 40 },
    range: { reach: 58, depth: 36, z0: 0, z1: 82 },
    source: '基础格斗家（男）·上踢（滑步霸体高浮空）',
  },
  {
    id: FG.hammer,
    name: '前踢',
    type: 'melee',
    frame: { startup: 5, active: 4, recovery: 12, cancelFrom: 11, cancelInto: ['skill', 'jump'] },
    cooldownTicks: sec(2.7),
    mpCost: 10,
    dash: { distance: 20, frames: 4 },
    hit: { damagePercent: scaledPercent(210), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 20, knockbackDistance: 135 },
    range: { reach: 66, depth: 46, z0: 12, z1: 70 },
    source: '基础格斗家（男）·前踢（强击退）',
  },
  {
    id: FG.lowkick,
    name: '下段踢',
    type: 'melee',
    frame: { startup: 4, active: 4, recovery: 10, cancelFrom: 9, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: sec(1.8),
    mpCost: 10,
    hit: { damagePercent: scaledPercent(200), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 24, knockbackDistance: 26 },
    range: { reach: 68, depth: 46, z0: 0, z1: 42 },
    source: '基础格斗家（男）·下段踢（贴地快速重硬直）',
  },
  {
    id: FG.flash,
    name: '瞬步',
    type: 'dash',
    frame: { startup: 1, active: 6, recovery: 5, cancelFrom: 10, cancelInto: ['attack', 'skill', 'move', 'jump'] },
    cooldownTicks: sec(5),
    mpCost: 14,
    dash: { distance: 210, frames: 10 },
    invulnerableTicks: 6,
    source: '基础格斗家（男）·瞬步（210px 疾冲突进）',
  },
];

export const FIGHTER_BASE_SLOTS: SkillSlots = (() => {
  const slots = new Array<string | null>(SLOT_COUNT).fill(null);
  slots[0] = FG.basic1;
  slots[1] = FG.highkick;
  slots[2] = FG.hammer;
  slots[3] = FG.lowkick;
  slots[4] = FG.flash;
  slots[COMMAND_SLOT] = FG.highkick;
  return Object.freeze(slots);
})();
