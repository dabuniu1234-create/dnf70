/**
 * 剑魂（剑神）技能占位表 · 数据表。
 *
 * ⚠ stub：true 的条目是训练场用的骨架，技能成员按 docs/design/70/characters/swordmaster.md 替换数值 / 帧数据。
 * 已对齐的口径：技能% / CD 取该表「满级」列（S01，高），MP 为该表的 ※ 设计值；
 * 帧数据（起手 / 有效 / 收招 / 取消点，60Hz tick）是 ※ 设计值，原版无公开帧表。
 * 1 秒 = 60 tick。
 */

import type { SkillDef, SkillSlots } from '../../sim/combat/skills';

const S = 60;

export const SWORDMASTER_SKILLS: readonly SkillDef[] = [
  // —— 普攻：里·鬼剑术三段（LV5 +80% → 180% / 180% / 240% ※） ——
  {
    id: 'sm_basic_1',
    name: '里·鬼剑术·一式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: 180, damageType: 'physical', hitstopTicks: 4, hitstunTicks: 14, knockbackDistance: 40 },
    range: { reach: 48, depth: 40, z0: 0, z1: 60 },
    comboNext: 'sm_basic_2',
    airOk: true,
    source: 'S01 里·鬼剑术 LV5 +80%（※帧数据）',
    stub: true,
  },
  {
    id: 'sm_basic_2',
    name: '里·鬼剑术·二式',
    type: 'melee',
    frame: { startup: 5, active: 3, recovery: 9, cancelFrom: 7, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: 180, damageType: 'physical', hitstopTicks: 4, hitstunTicks: 14, knockbackDistance: 50 },
    range: { reach: 50, depth: 40, z0: 0, z1: 60 },
    comboNext: 'sm_basic_3',
    airOk: true,
    source: 'S01（※帧数据）',
    stub: true,
  },
  {
    id: 'sm_basic_3',
    name: '里·鬼剑术·三式',
    type: 'melee',
    frame: { startup: 7, active: 4, recovery: 16, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: 240, damageType: 'physical', hitstopTicks: 6, hitstunTicks: 20 },
    range: { reach: 56, depth: 44, z0: 0, z1: 64 },
    airOk: true,
    source: 'S01（※帧数据）',
    stub: true,
  },

  // —— Z 上挑（cb_uppercut：CD 2s，MP 15，※满级 300% + 浮空） ——
  {
    id: 'sm_uppercut',
    name: '上挑',
    type: 'melee',
    frame: { startup: 5, active: 3, recovery: 14, cancelFrom: 10, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 2 * S,
    mpCost: 15,
    hit: { damagePercent: 300, damageType: 'physical', hitstopTicks: 5, hitstunTicks: 20, knockbackDistance: 20, launchHeight: 90, knockdownTicks: 40 },
    range: { reach: 56, depth: 44, z0: 0, z1: 80 },
    source: 'S01 上挑 300%（※浮空高度 / 帧数据）',
    stub: true,
  },

  // —— A 三段斩（cb_triple：CD 4s，MP 20，3×200%，近战位移） ——
  {
    id: 'sm_triple',
    name: '三段斩',
    type: 'dash',
    frame: { startup: 5, active: 3, recovery: 10, hits: 3, hitInterval: 4, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 4 * S,
    mpCost: 20,
    dash: { distance: 150, frames: 24 },
    hit: { damagePercent: 200, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 30 },
    range: { reach: 60, depth: 44, z0: 0, z1: 60 },
    source: '常识 3×200%（※位移 / 帧数据）',
    stub: true,
  },

  // —— S 流心：刺（sm_lx_ci：CD 5.9s，MP 30，LV33 692% → 2 段各 346% ※） ——
  {
    id: 'sm_lx_ci',
    name: '流心：刺',
    type: 'multi',
    frame: { startup: 6, active: 3, recovery: 12, hits: 2, hitInterval: 5, cancelFrom: 18, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 354,
    mpCost: 30,
    dash: { distance: 110, frames: 20 },
    hit: { damagePercent: 346, damageType: 'physical', hitstopTicks: 5, hitstunTicks: 16, knockbackDistance: 60 },
    range: { reach: 64, depth: 44, z0: 0, z1: 70 },
    source: 'S01 流心：刺 LV33 692%（※段数拆分 / 帧数据）',
    stub: true,
  },

  // —— D 拔刀斩（sm_badao：CD 15s，MP 50，LV26 3874%，范围近战，可蓄力） ——
  {
    id: 'sm_badao',
    name: '拔刀斩',
    type: 'melee',
    frame: { startup: 10, active: 4, recovery: 18, cancelFrom: 16, cancelInto: ['jump'] },
    cooldownTicks: 15 * S,
    mpCost: 50,
    charge: { maxTicks: 40, damageBonusPctPerTick: 1.5 },
    hit: { damagePercent: 3874, damageType: 'physical', hitstopTicks: 8, hitstunTicks: 24, knockbackDistance: 160 },
    range: { reach: 150, depth: 120, z0: 0, z1: 90 },
    source: 'S01 拔刀斩 LV26 3874%（※蓄力 / 帧数据）',
    stub: true,
  },

  // —— F 幻影剑舞（sm_jianwu：CD 45s，MP 100，太刀 20 斩 662%） ——
  {
    id: 'sm_jianwu',
    name: '幻影剑舞',
    type: 'sustained',
    frame: { startup: 10, active: 2, recovery: 24, hits: 20, hitInterval: 1 },
    cooldownTicks: 45 * S,
    mpCost: 100,
    superArmorTicks: 90,
    hit: { damagePercent: 662, damageType: 'physical', hitstopTicks: 2, hitstunTicks: 10, knockbackDistance: 0 },
    range: { reach: 72, depth: 50, z0: 0, z1: 80 },
    source: 'S01/S46 幻影剑舞 太刀 20 斩 662%（※帧数据）',
    stub: true,
  },

  // —— G 破空拔刀斩（sm_dabadao：CD 50s，MP 120，LV8 7097%，范围 + 剑气投射） ——
  {
    id: 'sm_dabadao',
    name: '破空拔刀斩',
    type: 'projectile',
    frame: { startup: 12, active: 4, recovery: 20, cancelFrom: 18, cancelInto: ['jump'] },
    cooldownTicks: 50 * S,
    mpCost: 120,
    hit: { damagePercent: 7097, damageType: 'physical', hitstopTicks: 8, hitstunTicks: 20, knockbackDistance: 120 },
    range: { reach: 130, depth: 90, z0: 0, z1: 90 },
    projectile: { speed: 900, lifetimeTicks: 40, radius: 18, pierce: true },
    source: 'S01 破空拔刀斩 LV8 7097%（※帧数据）',
    stub: true,
  },
];

/** 训练场 / 一期默认技能槽：[普攻, Z, A, S, D, F, G] */
export const SWORDMASTER_SLOTS: SkillSlots = ['sm_basic_1', 'sm_uppercut', 'sm_triple', 'sm_lx_ci', 'sm_badao', 'sm_jianwu', 'sm_dabadao'];

/** 普攻链头（技能成员替换时保持该 id 作为第一段） */
export const SWORDMASTER_BASIC = 'sm_basic_1';
