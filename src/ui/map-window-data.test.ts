import { describe, expect, it } from 'vitest';
import { listDungeonEntries, TRAINING_ENTRY } from './flow-data';
import { buildMapWindowData } from './map-window-data';

describe('map-window-data · 状态窗口 / 选图', () => {
  const entries = listDungeonEntries();

  it('城镇里（没有进行中的一局）：全部条目、没有「当前」、可以换图', () => {
    const data = buildMapWindowData({ entries });
    expect(data.current).toBeNull();
    expect(data.canSwitch).toBe(true);
    expect(data.entries.map((view) => view.entry.id)).toEqual(entries.map((entry) => entry.id));
    expect(data.entries.every((view) => !view.current)).toBe(true);
  });

  it('进本中：当前条目高亮、房间进度与目标来自 session、不可换图', () => {
    const ghost = entries.find((entry) => entry.id === 'ghost-train')!;
    const data = buildMapWindowData({ entries, current: { entry: ghost, rooms: ['done', 'done', 'current', 'next'], roomIndex: 2, objective: '清空房间' } });
    expect(data.canSwitch).toBe(false);
    expect(data.current).toMatchObject({ done: 2, total: 4, roomIndex: 2, objective: '清空房间' });
    expect(data.current?.entry.id).toBe('ghost-train');
    expect(data.entries.filter((view) => view.current).map((view) => view.entry.id)).toEqual(['ghost-train']);
  });

  it('房间列表为空时总数回退到条目的房间数', () => {
    const data = buildMapWindowData({ entries, current: { entry: TRAINING_ENTRY, rooms: [], roomIndex: 0, objective: '击倒 10 个木桩' } });
    expect(data.current?.total).toBe(TRAINING_ENTRY.roomCount);
    expect(data.current?.done).toBe(0);
  });
});
