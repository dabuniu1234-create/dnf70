/**
 * 副本测试的小工具（只给测试用）：输入帧、推进、事件收集；并转出夹具（testing/fixtures.ts）。
 */

import { createEventBus, type EventBus } from '../../events';
import type { Action, InputFrame } from '../../input';
import type { DungeonRun } from '../dungeon-run';
import type { DungeonEvents } from '../events';
import type { DungeonDef } from '../schema';
import { DT, MINI_DUNGEON } from './fixtures';

export { DT, GHOST_TRAIN, MINI_DUNGEON, TEST_HERO, TEST_SKILL_REGISTRY, TEST_SKILL_SCALE, TEST_SKILLS, TEST_TUNING, makeRun } from './fixtures';

/** 一帧输入：移动方向 + 本步按下（边沿）的动作 */
export function frame(moveX: -1 | 0 | 1 = 0, moveY: -1 | 0 | 1 = 0, ...pressed: Action[]): InputFrame {
  return { moveX, moveY, held: new Set<Action>(), pressed: new Set<Action>(pressed) };
}

/** 站着不动 */
export function idleFrame(): InputFrame {
  return frame();
}

/** 推进 ticks 步（缺省不输入） */
export function drive(run: DungeonRun, ticks: number, input: () => InputFrame = idleFrame): void {
  for (let i = 0; i < ticks; i++) run.step(DT, input());
}

/** 收集某种副本事件（返回的数组会随事件追加） */
export function collect<T>(events: EventBus<DungeonEvents>, type: keyof DungeonEvents & string): T[] {
  const out: T[] = [];
  events.on(type, (payload) => {
    out.push(payload as T);
  });
  return out;
}

/** 订阅某种 SimEvents（combat:hit / entity:died / buff:added …），返回的数组会随事件追加 */
export function collectSim<T>(run: DungeonRun, type: Parameters<typeof run.simEvents.on>[0] & string): T[] {
  const out: T[] = [];
  run.simEvents.on(type, (payload) => {
    out.push(payload as T);
  });
  return out;
}

export function bus(): EventBus<DungeonEvents> {
  return createEventBus<DungeonEvents>();
}

/**
 * 一房竞技场（副本定义）：波次刷 1 只指定怪，没有门。
 * blockers = 同一波里再加几只「不参战的挡板怪」（如封印柱）：让房间清空判定一直不成立——
 * 房间一清就会给英雄回 30% 血并结算，测伤害 / 区域 / 行为时会被干扰。
 */
export function arenaDungeon(
  monsterId: string,
  spawn: { x: number; y: number; elite?: boolean },
  blockers: readonly { monsterId: string; x: number; y: number }[] = [],
): DungeonDef {
  return {
    ...MINI_DUNGEON,
    id: 'arena',
    name: '竞技场',
    rooms: [
      {
        id: 'arena_r1',
        name: '竞技场',
        kind: 'normal',
        grid: { col: 0, row: 0 },
        doors: [],
        waves: [
          {
            spawns: [
              { monsterId, x: spawn.x, y: spawn.y, elite: spawn.elite },
              ...blockers.map((blocker) => ({ monsterId: blocker.monsterId, x: blocker.x, y: blocker.y })),
            ],
          },
        ],
      },
    ],
  };
}

/** 常用挡板：房间最右边一根封印柱（站桩、不攻击、noLoot） */
export const PILLAR_BLOCKER: { monsterId: string; x: number; y: number } = { monsterId: 'gt_seal_pillar', x: 1500, y: 20 };
