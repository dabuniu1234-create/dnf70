/**
 * 训练场配置 · 数据表（占位，※）。
 * 英雄面板按 docs/design/70/formulas.md §7「一期预设面板 · 剑神」换算：
 *   面板物攻 = 武器物攻 720 × (1 + 力量 1800 / 250) = 5904
 */

import type { SkillSlots } from '../sim/combat/skills';
import { SWORDMASTER_SLOTS } from './skills';

export interface TrainingHero {
  name: string;
  slots: SkillSlots;
  stats: { hp: number; maxHp: number; mp: number; maxMp: number; level: number; physicalAtk: number; critChance: number; defense: number };
}

export const TRAINING_HERO: TrainingHero = {
  name: '剑魂（灰盒·训练场）',
  slots: SWORDMASTER_SLOTS,
  stats: { hp: 18000, maxHp: 18000, mp: 9000, maxMp: 9000, level: 70, physicalAtk: 5904, critChance: 0.5, defense: 0 },
};

/** 木桩：高血量、低防御，死亡后由场景重新放置 */
export const TRAINING_DUMMY_SPAWNS: readonly { pos: { x: number; y: number } }[] = [
  { pos: { x: 520, y: 40 } },
  { pos: { x: 760, y: 70 } },
  { pos: { x: 1000, y: 105 } },
];

export const TRAINING_DUMMY_STATS = { hp: 500_000, maxHp: 500_000, defense: 0, level: 70 } as const;

/** 木桩死亡后多少 tick 重生（1.5s） */
export const DUMMY_RESPAWN_TICKS = 90;
