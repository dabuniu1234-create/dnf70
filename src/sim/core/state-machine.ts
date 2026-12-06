/**
 * 实体状态机（纯规则层）。
 *
 * idle → move / jump / attack / skill
 * 受击：hit（硬直）→ idle；浮空：airborne → 落地 → down → 起身（无敌）→ idle
 * 霸体 / 无敌不是状态，是实体上的标记（见 entity.ts），由 buff 或技能施放赋予。
 */

import type { EntityState } from '../events';
import type { CombatEntity } from './entity';

export const ENTITY_STATES: readonly EntityState[] = ['idle', 'move', 'jump', 'attack', 'skill', 'hit', 'airborne', 'down', 'dead'];

/** 允许的状态迁移表。受击类（hit / airborne / down）之间允许互相刷新（连击 / 追打）。 */
export const STATE_TRANSITIONS: Readonly<Record<EntityState, readonly EntityState[]>> = {
  idle: ['move', 'jump', 'attack', 'skill', 'hit', 'airborne', 'down', 'dead'],
  move: ['idle', 'jump', 'attack', 'skill', 'hit', 'airborne', 'down', 'dead'],
  jump: ['idle', 'move', 'attack', 'skill', 'hit', 'airborne', 'down', 'dead'],
  attack: ['idle', 'jump', 'attack', 'skill', 'hit', 'airborne', 'down', 'dead'],
  skill: ['idle', 'jump', 'skill', 'hit', 'airborne', 'down', 'dead'],
  hit: ['idle', 'move', 'hit', 'airborne', 'down', 'dead'],
  airborne: ['airborne', 'hit', 'down', 'dead'],
  down: ['idle', 'hit', 'airborne', 'dead'],
  dead: [],
};

export function canTransition(from: EntityState, to: EntityState): boolean {
  if (from === to) return true;
  return STATE_TRANSITIONS[from].includes(to);
}

/** 受控状态（可以接受移动 / 跳跃 / 起手输入） */
export const CONTROLLABLE_STATES: readonly EntityState[] = ['idle', 'move', 'jump'];

/** 被击打控制的状态（不能操作） */
export const STUNNED_STATES: readonly EntityState[] = ['hit', 'airborne', 'down', 'dead'];

export function isControllable(state: EntityState): boolean {
  return CONTROLLABLE_STATES.includes(state);
}

export function isStunned(state: EntityState): boolean {
  return STUNNED_STATES.includes(state);
}

export interface StateChange {
  id: number;
  from: EntityState;
  to: EntityState;
}

/** 切换状态并重置计时。非法迁移返回 false（不改变任何东西）。 */
export function setState(entity: CombatEntity, to: EntityState): StateChange | false {
  const from = entity.state;
  if (from === to) return false;
  if (!canTransition(from, to)) return false;
  entity.state = to;
  entity.stateTicks = 0;
  return { id: entity.id, from, to };
}
