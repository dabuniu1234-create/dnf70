/**
 * 基础职业：神枪手（女）（gun）技能与 Buff 数据表（纯数据，不碰 Phaser / DOM）。
 *
 * 数值按 BOSS_HP_SCALE（Boss 10,000 血口径）折算，含左轮四连射投射物与 5 个体术/枪械基础技。
 */

import { COMMAND_SLOT, SLOT_COUNT, type SkillDef, type SkillSlots } from '../../../sim/combat/skills';
import type { BuffDef } from '../../../sim/core/buffs';
import { perHit, scaledPercent, sec } from '../../../sim/skills/swordmaster/common';

export const GN = {
  basic1: 'gn_basic_1',
  basic2: 'gn_basic_2',
  basic3: 'gn_basic_3',
  basic4: 'gn_basic_4',
  knee: 'gn_knee',
  launch: 'gn_launch',
  stomp: 'gn_stomp',
  flash: 'gn_flash',
  spin: 'gn_spin',
  stunBuff: 'gn_stun',
} as const;

export const GUN_BASE_BUFFS: readonly BuffDef[] = [
  {
    id: GN.stunBuff,
    name: '眩晕',
    durationTicks: sec(1.5),
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true },
    source: '基础神枪手（女）·刺踢附带眩晕',
  },
];

export const GUN_BASE_SKILLS: readonly SkillDef[] = [
  // —— 左轮四连射 ——
  {
    id: GN.basic1,
    name: '左轮连射·一发',
    type: 'projectile',
    frame: { startup: 4, active: 2, recovery: 8, cancelFrom: 5, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: scaledPercent(75), damageType: 'physical', hitstopTicks: 2, hitstunTicks: 10, knockbackDistance: 12 },
    projectile: { speed: 780, lifetimeTicks: 34, radius: 10 },
    comboNext: GN.basic2,
    airOk: true,
    source: '基础神枪手（女）·普攻一发',
  },
  {
    id: GN.basic2,
    name: '左轮连射·二发',
    type: 'projectile',
    frame: { startup: 4, active: 2, recovery: 8, cancelFrom: 5, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: scaledPercent(75), damageType: 'physical', hitstopTicks: 2, hitstunTicks: 10, knockbackDistance: 12 },
    projectile: { speed: 780, lifetimeTicks: 34, radius: 10 },
    comboNext: GN.basic3,
    airOk: true,
    source: '基础神枪手（女）·普攻二发',
  },
  {
    id: GN.basic3,
    name: '左轮连射·三发',
    type: 'projectile',
    frame: { startup: 4, active: 2, recovery: 8, cancelFrom: 5, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: scaledPercent(80), damageType: 'physical', hitstopTicks: 2, hitstunTicks: 11, knockbackDistance: 14 },
    projectile: { speed: 780, lifetimeTicks: 34, radius: 10 },
    comboNext: GN.basic4,
    airOk: true,
    source: '基础神枪手（女）·普攻三发',
  },
  {
    id: GN.basic4,
    name: '左轮连射·终弹',
    type: 'projectile',
    frame: { startup: 5, active: 2, recovery: 12, cancelFrom: 9, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: scaledPercent(135), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 16, knockbackDistance: 44 },
    projectile: { speed: 820, lifetimeTicks: 36, radius: 11 },
    airOk: true,
    source: '基础神枪手（女）·普攻四发',
  },

  // —— 共通基础技能 ——
  {
    id: GN.knee,
    name: '后撩踢',
    type: 'melee',
    frame: { startup: 5, active: 4, recovery: 12, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: sec(2.1),
    mpCost: 10,
    dash: { distance: 16, frames: 4 },
    superArmorTicks: 8,
    hit: { damagePercent: scaledPercent(170), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 16, knockbackDistance: 20, launchHeight: 108, knockdownTicks: 40 },
    range: { reach: 56, depth: 38, z0: 0, z1: 76 },
    source: '基础神枪手（女）·后撩踢（霸体浮空起手）',
  },
  {
    id: GN.launch,
    name: '浮空弹',
    type: 'projectile',
    frame: { startup: 5, active: 3, recovery: 11, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: sec(3.8),
    mpCost: 12,
    hit: { damagePercent: scaledPercent(180), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 16, knockbackDistance: 26, launchHeight: 140, knockdownTicks: 45 },
    projectile: { speed: 760, lifetimeTicks: 42, radius: 12 },
    source: '基础神枪手（女）·浮空弹（远程高浮空）',
  },
  {
    id: GN.stomp,
    name: '钉刺射',
    type: 'grab',
    frame: { startup: 6, active: 4, recovery: 16, hits: 3, hitInterval: 5, cancelFrom: 30, cancelInto: ['skill', 'jump'] },
    cooldownTicks: sec(6),
    mpCost: 30,
    dash: { distance: 96, frames: 8 },
    superArmorTicks: 18,
    hit: { damagePercent: perHit(scaledPercent(440), 3), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 18, knockbackDistance: 28, grabTicks: 24, knockdownTicks: 40 },
    range: { reach: 64, depth: 42, z0: 0, z1: 60 },
    source: '基础神枪手（女）·钉刺射（滑铲抓取补射）',
  },
  {
    id: GN.flash,
    name: '刺踢',
    type: 'melee',
    frame: { startup: 5, active: 4, recovery: 12, cancelFrom: 11, cancelInto: ['skill', 'jump'] },
    cooldownTicks: sec(4.4),
    mpCost: 18,
    dash: { distance: 26, frames: 4 },
    hit: { damagePercent: scaledPercent(260), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 22, knockbackDistance: 140, debuffId: GN.stunBuff },
    range: { reach: 68, depth: 42, z0: 0, z1: 68 },
    source: '基础神枪手（女）·刺踢（强击退 + 眩晕）',
  },
  {
    id: GN.spin,
    name: '上旋踢',
    type: 'multi',
    frame: { startup: 5, active: 3, recovery: 14, hits: 3, hitInterval: 4, cancelFrom: 24, cancelInto: ['skill', 'jump'] },
    cooldownTicks: sec(4.5),
    mpCost: 20,
    hit: { damagePercent: perHit(scaledPercent(240), 3), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 10, launchHeight: 86, knockdownTicks: 40 },
    range: { reach: 82, depth: 50, z0: 0, z1: 112 },
    source: '基础神枪手（女）·上旋踢（三段旋转浮空踢）',
  },
];

export const GUN_BASE_SLOTS: SkillSlots = (() => {
  const slots = new Array<string | null>(SLOT_COUNT).fill(null);
  slots[0] = GN.basic1;
  slots[1] = GN.knee;
  slots[2] = GN.launch;
  slots[3] = GN.stomp;
  slots[4] = GN.flash;
  slots[5] = GN.spin;
  slots[COMMAND_SLOT] = GN.knee;
  return Object.freeze(slots);
})();
