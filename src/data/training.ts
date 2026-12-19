/**
 * 训练场配置 · 数据表。
 *
 * 英雄 = formulas.md §7「一期预设面板 · 剑神」毕业模板（src/data/panels.ts），经 graduationStats() 生成实体出生属性：
 *   面板物攻 = 武器物攻 720 × (1 + 力量 1800 / 250) + 无视 232（+12 强化）= 5904 + 232 = 6136
 *   属强 光 60（光剑）→ 对 0 属抗木桩的属强区 = 1 + 60/220；HP 18000 / MP 9000；物暴 50%。
 * 手算与各技能期望伤害见 docs/design/70/formulas-impl.md §4。
 * 木桩：0 防御、0 属抗、70 级（走与怪物相同的 StatBlock 结算路径），高血量，死亡后由场景重新放置。
 */

import type { SkillSlots } from '../sim/combat/skills';
import { entityStatsFromBlock, type EntityStatsFromBlock } from '../sim/stats/panel';
import { createBlock } from '../sim/stats/block';
import { GRADUATION_STATS } from './panels';
import { SWORDMASTER_SLOTS } from './skills';

export interface TrainingHero {
  name: string;
  slots: SkillSlots;
  stats: EntityStatsFromBlock;
}

export const TRAINING_HERO_ID = 'swordmaster' as const;

export const TRAINING_HERO: TrainingHero = {
  name: '剑魂（灰盒·训练场）',
  slots: SWORDMASTER_SLOTS,
  stats: GRADUATION_STATS[TRAINING_HERO_ID],
};

export const TRAINING_DUMMY_SPAWNS: readonly { pos: { x: number; y: number } }[] = [
  { pos: { x: 520, y: 60 } },
  { pos: { x: 760, y: 106 } },
  { pos: { x: 1000, y: 152 } },
];

/**
 * 木桩属性源：Boss 口径（2026-12-08 平衡方案）——HP 10 000 / 物防 20 000 / 魔防 20 000 / 70 级，与幽灵列车布鲁一致，
 * 训练场打一套 ≈ 40% 血，和真实 Boss 战感受相同；死亡后由场景重新放置
 */
export const TRAINING_DUMMY_BLOCK = createBlock({ level: 70, base: { hp: 10_000, pdef: 20_000, mdef: 20_000 } });
export const TRAINING_DUMMY_STATS = entityStatsFromBlock(TRAINING_DUMMY_BLOCK);

/** 木桩死亡后多少 tick 重生（1.5s） */
export const DUMMY_RESPAWN_TICKS = 90;
