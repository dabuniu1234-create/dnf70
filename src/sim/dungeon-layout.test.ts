import { describe, expect, it } from 'vitest';
import { atRoomExit, roomExit, roomGrid, roomIsEmpty } from './dungeon-layout';
import { createEntity } from './core/entity';
import { ROOM } from './core/body';
import { createDungeonRun } from './dungeon-run';
import { DUNGEON_LIST } from '../data/dungeons';

describe('地下城路线', () => {
  it('最后一只怪淡出后才允许开门，额外存活敌人也会阻止开门', () => {
    const hero = createEntity(1, { kind: 'player', name: '玩家', pos: { x: 100, y: 70 } });
    const enemy = createEntity(2, { kind: 'enemy', name: '护卫', pos: { x: 200, y: 70 } });
    expect(roomIsEmpty(1, [hero, enemy])).toBe(false);
    expect(roomIsEmpty(0, [hero, enemy])).toBe(false);
    enemy.state = 'dead';
    expect(roomIsEmpty(1, [hero, enemy])).toBe(false);
    expect(roomIsEmpty(0, [hero])).toBe(true);
  });

  it('门的位置与折线一致，不能在错误边缘或空中触发，末房无门', () => {
    const run = createDungeonRun('ghost-train');
    for (const [i, direction] of ['right', 'up', 'right', 'right', 'down', 'right'].entries()) {
      run.roomIndex = i;
      const gate = roomExit(run)!;
      expect(gate.direction).toBe(direction);
      expect(atRoomExit(gate, { ...gate, z: 0 })).toBe(true);
      expect(atRoomExit(gate, { ...gate, z: 80 })).toBe(false);
      expect(atRoomExit(gate, { x: ROOM.width - 60, y: 0, z: 0 })).toBe(false);
      if (direction !== 'right') {
        expect(gate.x).toBe(ROOM.width / 2);
        expect(atRoomExit(gate, { x: gate.x, y: direction === 'up' ? 0 : ROOM.depth, z: 0 })).toBe(true);
        expect(atRoomExit(gate, { x: ROOM.width - 60, y: 70, z: 0 })).toBe(false);
      }
    }
    run.roomIndex = 6;
    expect(roomExit(run)).toBeUndefined();
  });

  it('幽灵列车从左下向上折返，右下为车头', () => {
    const rooms = createDungeonRun('ghost-train').rooms;
    expect(rooms.map((_, i) => roomGrid(i))).toEqual([
      { col: 0, row: 1 }, { col: 1, row: 1 }, { col: 1, row: 0 },
      { col: 2, row: 0 }, { col: 3, row: 0 }, { col: 3, row: 1 }, { col: 4, row: 1 },
    ]);
  });

  it.each(DUNGEON_LIST)('$name 路线有转弯，房间不重叠且相邻房间共边', ({ id }) => {
    const cells = createDungeonRun(id).rooms.map((_, i) => roomGrid(i));
    expect(new Set(cells.map(c => c.row)).size).toBeGreaterThan(1);
    expect(new Set(cells.map(c => c.col)).size).toBeGreaterThan(1);
    expect(new Set(cells.map(c => [c.col, c.row].join(','))).size).toBe(cells.length);
    cells.forEach(({ col, row }, i) => {
      const prev = cells[i - 1];
      if (prev) expect(Math.abs(col - prev.col) + Math.abs(row - prev.row)).toBe(1);
    });
  });
});
