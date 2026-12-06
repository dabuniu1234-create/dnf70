/**
 * 怪物通用技能 · 数据表（所有副本的怪都能引用；副本专属技能写在各自文件里）。
 *
 * 1 秒 = 60 tick。帧数据 / 伤害% 均为 ※ 设计值（原版怪物无公开帧表），
 * 伤害按「怪物面板 × %」走 CombatWorld 默认伤害函数，对面板 18000 HP 的玩家校准。
 * 近战技能带 range（有效帧判定）；投射物 / 区域技能不填 range（避免被当成近战判定）。
 */

import type { SkillDef } from '../../sim/combat/skills';

export const MONSTER_SKILLS: readonly SkillDef[] = [
  {
    id: 'ms_slash',
    name: '挥击',
    type: 'melee',
    frame: { startup: 24, active: 3, recovery: 16 },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: 100, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 16, knockbackDistance: 60 },
    range: { reach: 46, depth: 28, z0: 0, z1: 70 },
    source: '※ 怪物普攻',
  },
  {
    id: 'ms_lunge',
    name: '突刺',
    type: 'dash',
    frame: { startup: 22, active: 4, recovery: 20 },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 90, frames: 12 },
    hit: { damagePercent: 130, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 20, knockbackDistance: 90 },
    range: { reach: 52, depth: 30, z0: 0, z1: 70 },
    source: '※ 怪物突进',
  },
  {
    id: 'ms_heavy_slam',
    name: '重击',
    type: 'melee',
    frame: { startup: 30, active: 4, recovery: 22 },
    cooldownTicks: 240,
    mpCost: 0,
    hit: { damagePercent: 180, damageType: 'physical', hitstopTicks: 4, hitstunTicks: 20, knockbackDistance: 40, knockdownTicks: 40 },
    range: { reach: 60, depth: 34, z0: 0, z1: 80 },
    source: '※ 精英击倒技',
  },
  {
    id: 'ms_spit',
    name: '吐息',
    type: 'projectile',
    frame: { startup: 24, active: 3, recovery: 16 },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: 80, damageType: 'magical', hitstopTicks: 2, hitstunTicks: 12, knockbackDistance: 50 },
    projectile: { speed: 420, lifetimeTicks: 90, radius: 10 },
    source: '※ 远程投射（起手 24 tick = 预警）',
  },
  {
    id: 'ms_nen_guard',
    name: '气功罩',
    type: 'buff',
    frame: { startup: 20, active: 1, recovery: 10 },
    cooldownTicks: 900,
    mpCost: 0,
    selfBuffId: 'ms_nen_guard_buff',
    source: '※ 石棺·气功「罩子」',
  },
  {
    id: 'ms_bomb_burst',
    name: '自爆',
    type: 'melee',
    frame: { startup: 1, active: 1, recovery: 1 },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: 100, damageType: 'physical', hitstopTicks: 0, hitstunTicks: 10 },
    range: { reach: 1, depth: 1, z0: 999, z1: 1000 },
    source: '占位：自爆由 explode 行为的爆炸区域结算，此技能不会被用到',
  },
];

export const MONSTER_BUFFS = [
  {
    id: 'ms_nen_guard_buff',
    name: '气功罩',
    durationTicks: 600,
    maxStacks: 1,
    stackMode: 'refresh' as const,
    effects: { defensePct: 40 },
    source: '※ 石棺·气功罩子：10s 受伤 −40%',
  },
];

export const MONSTER_SKILL_REGISTRY: ReadonlyMap<string, SkillDef> = new Map(MONSTER_SKILLS.map((skill) => [skill.id, skill] as const));
