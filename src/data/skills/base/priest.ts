/**
 * 基础职业：圣职者（男）（priest）技能与 Buff 数据表（纯数据，不碰 Phaser / DOM）。
 *
 * 数值按 BOSS_HP_SCALE（Boss 10,000 血口径）折算，含三拳+巨兵重砸、空斩打、虎袭抓取、直拳冲击与缓慢愈合 HoT。
 */

import { COMMAND_SLOT, SLOT_COUNT, type SkillDef, type SkillSlots } from '../../../sim/combat/skills';
import type { BuffDef } from '../../../sim/core/buffs';
import { perHit, scaledPercent, sec } from '../../../sim/skills/swordmaster/common';

export const PR = {
  basic1: 'pr_basic_1',
  basic2: 'pr_basic_2',
  basic3: 'pr_basic_3',
  basic4: 'pr_basic_4',
  launcher: 'pr_launcher',
  smasher: 'pr_smasher',
  lucky: 'pr_lucky',
  slowheal: 'pr_slowheal',
} as const;

export const PRIEST_BASE_BUFFS: readonly BuffDef[] = [
  {
    id: PR.slowheal,
    name: '缓慢愈合',
    durationTicks: sec(20),
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    hotIntervalTicks: sec(2),
    hotHealPct: 2.5,
    source: '基础圣职者（男）·缓慢愈合（20 秒内每 2 秒回复 2.5% 最大 HP，共 25%）',
  },
];

export const PRIEST_BASE_SKILLS: readonly SkillDef[] = [
  // —— 三拳 + 巨兵重砸四段 ——
  {
    id: PR.basic1,
    name: '圣职连击·左拳',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 10, frames: 4 },
    hit: { damagePercent: scaledPercent(85), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 12 },
    range: { reach: 54, depth: 40, z0: 0, z1: 68 },
    comboNext: PR.basic2,
    airOk: true,
    source: '基础圣职者（男）·普攻一段',
  },
  {
    id: PR.basic2,
    name: '圣职连击·右拳',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 10, frames: 4 },
    hit: { damagePercent: scaledPercent(90), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 14 },
    range: { reach: 56, depth: 40, z0: 0, z1: 68 },
    comboNext: PR.basic3,
    airOk: true,
    source: '基础圣职者（男）·普攻二段',
  },
  {
    id: PR.basic3,
    name: '圣职连击·重直拳',
    type: 'melee',
    frame: { startup: 5, active: 3, recovery: 9, cancelFrom: 7, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 14, frames: 4 },
    hit: { damagePercent: scaledPercent(105), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 15, knockbackDistance: 24 },
    range: { reach: 60, depth: 42, z0: 0, z1: 70 },
    comboNext: PR.basic4,
    airOk: true,
    source: '基础圣职者（男）·普攻三段',
  },
  {
    id: PR.basic4,
    name: '圣职连击·巨兵重砸',
    type: 'melee',
    frame: { startup: 8, active: 5, recovery: 16, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 20, frames: 6 },
    hit: { damagePercent: scaledPercent(185), damageType: 'physical', hitstopTicks: 6, hitstunTicks: 22, knockbackDistance: 84, knockdownTicks: 42 },
    range: { reach: 76, depth: 48, z0: 0, z1: 82 },
    airOk: true,
    source: '基础圣职者（男）·普攻四段',
  },

  // —— 共通基础技能 ——
  {
    id: PR.launcher,
    name: '空斩打',
    type: 'melee',
    frame: { startup: 6, active: 5, recovery: 12, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: sec(2),
    mpCost: 0,
    superArmorTicks: 22,
    hit: { damagePercent: scaledPercent(180), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 18, knockbackDistance: 24, launchHeight: 112, knockdownTicks: 42 },
    range: { reach: 72, depth: 46, z0: 0, z1: 84 },
    source: '基础圣职者（男）·空斩打（全程霸体挑空）',
  },
  {
    id: PR.smasher,
    name: '虎袭',
    type: 'grab',
    frame: { startup: 6, active: 4, recovery: 16, hits: 2, hitInterval: 6, cancelFrom: 24, cancelInto: ['skill', 'jump'] },
    cooldownTicks: sec(5),
    mpCost: 15,
    dash: { distance: 90, frames: 10 },
    superArmorTicks: 16,
    hit: { damagePercent: perHit(scaledPercent(290), 2), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 20, knockbackDistance: 110, launchHeight: 75, grabTicks: 22, knockdownTicks: 42 },
    range: { reach: 64, depth: 42, z0: 0, z1: 70 },
    source: '基础圣职者（男）·虎袭（冲锋抓取掷飞）',
  },
  {
    id: PR.lucky,
    name: '直拳冲击',
    type: 'multi',
    frame: { startup: 5, active: 3, recovery: 12, hits: 3, hitInterval: 4, cancelFrom: 22, cancelInto: ['skill', 'jump'] },
    cooldownTicks: sec(3),
    mpCost: 15,
    dash: { distance: 48, frames: 18 },
    hit: { damagePercent: perHit(scaledPercent(210), 3), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 16, knockbackDistance: 24 },
    range: { reach: 84, depth: 42, z0: 0, z1: 72 },
    source: '基础圣职者（男）·直拳冲击（三段重拳击退）',
  },
  {
    id: PR.slowheal,
    name: '缓慢愈合',
    type: 'buff',
    frame: { startup: 8, active: 4, recovery: 10, cancelFrom: 14, cancelInto: ['attack', 'skill', 'move', 'jump'] },
    cooldownTicks: sec(10),
    mpCost: 28,
    selfBuffId: PR.slowheal,
    source: '基础圣职者（男）·缓慢愈合（20 秒持续回复）',
  },
];

export const PRIEST_BASE_SLOTS: SkillSlots = (() => {
  const slots = new Array<string | null>(SLOT_COUNT).fill(null);
  slots[0] = PR.basic1;
  slots[1] = PR.launcher;
  slots[2] = PR.smasher;
  slots[3] = PR.lucky;
  slots[4] = PR.slowheal;
  slots[COMMAND_SLOT] = PR.launcher;
  return Object.freeze(slots);
})();
