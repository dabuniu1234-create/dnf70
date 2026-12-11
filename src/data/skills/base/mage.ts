/**
 * 基础职业：魔法师（女）（mage）技能与 Buff 数据表（纯数据，不碰 Phaser / DOM）。
 *
 * 数值按 BOSS_HP_SCALE（Boss 10,000 血口径）折算，含法杖三连、穿透星弹、开关护盾与受击脱身草人。
 */

import { COMMAND_SLOT, SLOT_COUNT, type SkillDef, type SkillSlots } from '../../../sim/combat/skills';
import type { BuffDef } from '../../../sim/core/buffs';
import { scaledPercent, sec } from '../../../sim/skills/swordmaster/common';

export const MG = {
  basic1: 'mg_basic_1',
  basic2: 'mg_basic_2',
  basic3: 'mg_basic_3',
  orb: 'mg_orb',
  sky: 'mg_sky',
  shield: 'mg_shield',
  phase: 'mg_phase',
  phaseHaste: 'mg_phase_haste',
} as const;

export const MAGE_BASE_BUFFS: readonly BuffDef[] = [
  {
    id: MG.shield,
    name: '魔法护盾',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { defensePct: 20 },
    source: '基础魔法师（女）·魔法护盾（开关型常驻 20% 减伤）',
  },
  {
    id: MG.phaseHaste,
    name: '草人加速',
    durationTicks: sec(20),
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: 18 },
    source: '基础魔法师（女）·替身草人脱身加速',
  },
];

export const MAGE_BASE_SKILLS: readonly SkillDef[] = [
  // —— 法杖普攻三段 ——
  {
    id: MG.basic1,
    name: '法杖挥击·一式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 9, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 10, frames: 4 },
    hit: { damagePercent: scaledPercent(95), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 12 },
    range: { reach: 54, depth: 38, z0: 0, z1: 64 },
    comboNext: MG.basic2,
    airOk: true,
    source: '基础魔法师（女）·普攻一段',
  },
  {
    id: MG.basic2,
    name: '法杖挥击·二式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 9, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 10, frames: 4 },
    hit: { damagePercent: scaledPercent(100), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 14 },
    range: { reach: 56, depth: 38, z0: 0, z1: 64 },
    comboNext: MG.basic3,
    airOk: true,
    source: '基础魔法师（女）·普攻二段',
  },
  {
    id: MG.basic3,
    name: '法杖重挥·三式',
    type: 'melee',
    frame: { startup: 6, active: 4, recovery: 13, cancelFrom: 10, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 14, frames: 4 },
    hit: { damagePercent: scaledPercent(135), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 16, knockbackDistance: 58 },
    range: { reach: 64, depth: 42, z0: 0, z1: 68 },
    airOk: true,
    source: '基础魔法师（女）·普攻三段',
  },

  // —— 共通基础技能 ——
  {
    id: MG.orb,
    name: '魔法星弹',
    type: 'projectile',
    frame: { startup: 5, active: 3, recovery: 9, cancelFrom: 9, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: sec(0.5),
    mpCost: 6,
    hit: { damagePercent: scaledPercent(260), damageType: 'magical', element: 'light', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 24 },
    projectile: { speed: 540, lifetimeTicks: 50, radius: 14, pierce: true },
    source: '基础魔法师（女）·魔法星弹（光属性穿透魔法弹）',
  },
  {
    id: MG.sky,
    name: '天击',
    type: 'melee',
    frame: { startup: 5, active: 4, recovery: 11, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: sec(2),
    mpCost: 10,
    dash: { distance: 32, frames: 5 },
    hit: { damagePercent: scaledPercent(180), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 16, knockbackDistance: 20, launchHeight: 112, knockdownTicks: 40 },
    range: { reach: 60, depth: 40, z0: 0, z1: 76 },
    source: '基础魔法师（女）·天击（滑步浮空挑击）',
  },
  {
    id: MG.shield,
    name: '魔法护盾',
    type: 'buff',
    frame: { startup: 4, active: 4, recovery: 8, cancelFrom: 8, cancelInto: ['attack', 'skill', 'move', 'jump'] },
    cooldownTicks: sec(5),
    mpCost: 30,
    selfBuffId: MG.shield,
    toggleSelfBuff: true,
    source: '基础魔法师（女）·魔法护盾（开关减伤 20%）',
  },
  {
    id: MG.phase,
    name: '替身草人',
    type: 'dash',
    frame: { startup: 1, active: 4, recovery: 8, cancelFrom: 8, cancelInto: ['attack', 'skill', 'move', 'jump'] },
    cooldownTicks: sec(30),
    mpCost: 20,
    dash: { distance: -140, frames: 8 },
    invulnerableTicks: 30,
    selfBuffId: MG.phaseHaste,
    castWhileHit: true,
    onlyWhileHit: true,
    airOk: true,
    source: '基础魔法师（女）·替身草人（受击/倒地脱身 + 无敌 + 加速）',
  },
];

export const MAGE_BASE_SLOTS: SkillSlots = (() => {
  const slots = new Array<string | null>(SLOT_COUNT).fill(null);
  slots[0] = MG.basic1;
  slots[1] = MG.orb;
  slots[2] = MG.sky;
  slots[3] = MG.shield;
  slots[4] = MG.phase;
  slots[COMMAND_SLOT] = MG.sky;
  return Object.freeze(slots);
})();
