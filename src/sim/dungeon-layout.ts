import { VILLAGE_ROUTE, VILLAGE } from './village-route';
import { PIRATE_ROUTE } from './pirate-route';
import { DEFAULT_BOUNDS, ROOM } from './core/body';
import { isAlive, type CombatEntity } from './core/entity';
import type { DungeonRunState } from './dungeon-run';

/** 右端为领主的站位留出半个身位，避免宽模型碰到墙边。 */
export const BOSS_SPAWN_X = DEFAULT_BOUNDS.maxX - 90;

/** 路线每三步换一行，上下交替。 */
export function roomGrid(index: number, dungeonId?: string): { col: number; row: number } {
  if (dungeonId === VILLAGE) return VILLAGE_ROUTE[index]!;
  if (dungeonId === 'pirates-train') return PIRATE_ROUTE[index]!;
  const turns = Math.floor((index + 1) / 3);
  return { col: index - turns, row: 1 - turns % 2 };
}

export type ExitDirection = 'right' | 'up' | 'down';
export interface RoomExit {
  readonly target?: number;
  readonly color?: number;
  readonly direction: ExitDirection;
  readonly x: number;
  readonly y: number;
}

export function exitDirection(index: number): ExitDirection {
  const here = roomGrid(index);
  const next = roomGrid(index + 1);
  return next.row === here.row ? 'right' : next.row < here.row ? 'up' : 'down';
}

/** 传送阵和触发范围共用同一个地面中心。 */
export function roomExits(run: DungeonRunState): (RoomExit & { target: number })[] {
  if (run.cleared || run.rooms[run.roomIndex]?.isBoss) return [];
  const route = run.dungeonId === VILLAGE ? VILLAGE_ROUTE : run.dungeonId === 'pirates-train' ? PIRATE_ROUTE : null;
  if (!route) {
    return [{ ...exitPosition(exitDirection(run.roomIndex)), target: run.roomIndex + 1 }];
  }
  const here = route[run.roomIndex]!;
  return here.next.filter(i => i < run.roomIndex || !run.completed.has(i)).map(target => {
    const row = route[target]!.row;
    return { ...exitPosition(row === here.row ? 'right' : row < here.row ? 'up' : 'down'), target, color: row === here.row ? 0xffda73 : 0x77ffee };
  });
}

export function roomExit(run: DungeonRunState): RoomExit | undefined {
  return roomExits(run)[0];
}

export function exitPosition(direction: ExitDirection): RoomExit {
  if (direction === 'right') return { direction, x: DEFAULT_BOUNDS.maxX - 16, y: ROOM.depth / 2 };
  return { direction, x: ROOM.width / 2, y: direction === 'up' ? DEFAULT_BOUNDS.minY + 14 : DEFAULT_BOUNDS.maxY - 14 };
}

export function roomIsEmpty(remainingMonsters: number, entities: readonly CombatEntity[]): boolean {
  return remainingMonsters === 0 && !entities.some(e => e.team === 'enemy' && isAlive(e));
}

export function atRoomExit(exit: RoomExit, pos: { x: number; y: number; z: number }): boolean {
  return pos.z <= 0 && Math.abs(pos.x - exit.x) <= 46 && Math.abs(pos.y - exit.y) <= 22;
}
