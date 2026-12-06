/**
 * 怪物注册表 · 数据表（本任务新建；与 src/data/dungeons/index.ts 的存档注册表相互独立）。
 *
 * 副本框架（src/sim/dungeon）通过 MonsterRegistry（id → MonsterDef）取怪物定义；
 * 各副本的怪物表在这里登记。id 永不改、永不复用。
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）。
 */

import type { BuffDef } from '../../sim/core/buffs';
import type { MonsterDef } from '../../sim/dungeon/schema';
import type { SkillDef } from '../../sim/combat/skills';
import { GHOST_TRAIN_MONSTERS, GHOST_TRAIN_SKILLS } from './ghost-train';
import { MONSTER_BUFFS, MONSTER_SKILLS } from './monster-skills';
import { STATUS_BUFFS } from './statuses';

export type MonsterRegistry = ReadonlyMap<string, MonsterDef>;

export const ALL_MONSTERS: readonly MonsterDef[] = [...GHOST_TRAIN_MONSTERS];

export const MONSTER_REGISTRY: MonsterRegistry = new Map(ALL_MONSTERS.map((monster) => [monster.id, monster] as const));

/** 怪物技能（通用 + 各副本）——建 CombatWorld 时与角色技能表合并 */
export const ALL_MONSTER_SKILLS: readonly SkillDef[] = [...MONSTER_SKILLS, ...GHOST_TRAIN_SKILLS];

export const MONSTER_SKILL_IDS: ReadonlySet<string> = new Set(ALL_MONSTER_SKILLS.map((skill) => skill.id));

/** 怪物 buff + 异常状态 buff——建 CombatWorld 时与角色 buff 表合并 */
export const ALL_MONSTER_BUFFS: readonly BuffDef[] = [...MONSTER_BUFFS, ...STATUS_BUFFS];

export function getMonster(id: string): MonsterDef | undefined {
  return MONSTER_REGISTRY.get(id);
}

export { GHOST_TRAIN_MONSTERS, GHOST_TRAIN_SKILLS } from './ghost-train';
export { MONSTER_SKILLS } from './monster-skills';
export { STATUS_BUFFS } from './statuses';
