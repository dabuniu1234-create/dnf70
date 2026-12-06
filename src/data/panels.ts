/**
 * 一期预设面板 · 数据表（docs/design/70/formulas.md §7「70 级毕业模板 ※，设计值，用于无加点的一期」）。
 *
 * 每个角色一条 GraduationTemplate：四维 / HP / MP / 武器攻击 / 无视 / 独立 / 暴击 / 属强 / 速度。
 * GRADUATION_BLOCKS 把模板拆成 base（70 级成长）+ equipment（模板 − 成长）两层，供实体出生与存档重算校验；
 * computePanel(GRADUATION_BLOCKS[id]) 与模板逐项相等（panels.test.ts 守护）。
 *
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）。
 * 装备系统（t5）落地后，equipment 层应由真实装备表逐件汇总替换；模板仍是「毕业基准」。
 */

import { entityStatsFromBlock, type EntityStatsFromBlock } from '../sim/stats/panel';
import type { StatBlock } from '../sim/stats/types';
import { graduationBlock, type GraduationTemplate } from '../sim/stats/growth';

/**
 * 角色 id（与 src/data/characters/index.ts 的 CharacterId 同步；这里独立声明以避免
 * characters/index → panels → characters/index 的循环引用：角色数据文件要在模块顶层读 GRADUATION_*）。
 */
export type CharacterId = 'swordmaster' | 'berserker' | 'asura';
const CHARACTER_IDS: readonly CharacterId[] = ['swordmaster', 'berserker', 'asura'];

function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === 'string' && (CHARACTER_IDS as readonly string[]).includes(value);
}

/** 1 级成长种子（= 各角色数据文件的 *_SEED 常量；str/int/vit/spr + hp/mp 为体力/精神加成前基础值，formulas-impl.md §5） */
const SEEDS: Readonly<Record<CharacterId, { str: number; int: number; vit: number; spr: number; hp: number; mp: number }>> = Object.freeze({
  swordmaster: { str: 70, int: 40, vit: 60, spr: 45, hp: 1050, mp: 420 },
  berserker: { str: 78, int: 35, vit: 68, spr: 40, hp: 1250, mp: 380 },
  asura: { str: 50, int: 75, vit: 55, spr: 60, hp: 1000, mp: 520 },
});

/** 武器属性口径（※）：模板「属强（单一）」即角色主属性 → 光剑自带光 / 火属性攻击附魔 / 雷神之息 */
export const GRADUATION_TEMPLATES: Readonly<Record<CharacterId, GraduationTemplate>> = Object.freeze({
  swordmaster: {
    id: 'swordmaster',
    name: '剑神',
    level: 70,
    str: 1800,
    int: 700,
    vit: 450,
    spr: 350,
    hp: 18000,
    mp: 9000,
    weaponPhys: 720,
    weaponMag: 540,
    independent: 1200,
    // §7「无视（+12 强化）232」= formulas §3.3 ※ 表 +12
    ignoreAtk: 232,
    pcrit: 50,
    mcrit: 10,
    elStrong: { light: 60 },
    aspd: 30,
    cast: 10,
    mspd: 10,
    weaponElement: 'light',
    source: 'formulas.md §7 剑神（※ 设计值）',
  },
  berserker: {
    id: 'berserker',
    name: '帝血弑天',
    level: 70,
    str: 2300,
    int: 700,
    vit: 550,
    spr: 350,
    hp: 26000,
    mp: 8000,
    weaponPhys: 680,
    weaponMag: 500,
    independent: 1500,
    // §7「无视 0（固伤）」
    ignoreAtk: 0,
    pcrit: 35,
    mcrit: 5,
    elStrong: { fire: 60 },
    aspd: 20,
    cast: 10,
    mspd: 8,
    weaponElement: 'fire',
    source: 'formulas.md §7 帝血弑天（※ 设计值）',
  },
  asura: {
    id: 'asura',
    name: '天帝',
    level: 70,
    str: 900,
    int: 2300,
    vit: 450,
    spr: 600,
    hp: 17000,
    mp: 16000,
    weaponPhys: 560,
    weaponMag: 760,
    independent: 1450,
    // §7「无视 0（固伤）」
    ignoreAtk: 0,
    pcrit: 10,
    mcrit: 45,
    elStrong: { light: 60 },
    aspd: 5,
    cast: 30,
    mspd: 8,
    weaponElement: 'light',
    source: 'formulas.md §7 天帝（※ 设计值）',
  },
});

function buildAll(): { blocks: Readonly<Record<CharacterId, StatBlock>>; stats: Readonly<Record<CharacterId, EntityStatsFromBlock>> } {
  const blocks = {} as Record<CharacterId, StatBlock>;
  const stats = {} as Record<CharacterId, EntityStatsFromBlock>;
  for (const id of CHARACTER_IDS) {
    blocks[id] = graduationBlock(SEEDS[id], GRADUATION_TEMPLATES[id]);
    stats[id] = entityStatsFromBlock(blocks[id]); // 与 blocks 共用同一个对象
  }
  return { blocks: Object.freeze(blocks), stats: Object.freeze(stats) };
}

const ALL = buildAll();

/** 毕业模板的分层属性源（可直接 entityStatsFromBlock 生成英雄） */
export const GRADUATION_BLOCKS: Readonly<Record<CharacterId, StatBlock>> = ALL.blocks;

/** 毕业模板的实体出生属性（满血满蓝，带 block）：训练场 / 副本英雄生成直接用 */
export const GRADUATION_STATS: Readonly<Record<CharacterId, EntityStatsFromBlock>> = ALL.stats;

export function getGraduationTemplate(id: string): GraduationTemplate | undefined {
  return isCharacterId(id) ? GRADUATION_TEMPLATES[id] : undefined;
}

export function getGraduationBlock(id: string): StatBlock | undefined {
  return isCharacterId(id) ? GRADUATION_BLOCKS[id] : undefined;
}
