import { describe, expect, it } from 'vitest';
import { DUNGEON_LIST } from '../../data/dungeons';
import { BOSS_SPAWN_X } from '../../sim/dungeon-layout';
import { createDungeonRun } from '../../sim/dungeon-run';
import { BOSS_INTRO_TICKS, bossIntroScrollX } from './boss-intro';

describe('领主入场镜头', () => {
  it('所有领主固定出生在最深处，护卫位于前方', () => {
    for (const { id } of DUNGEON_LIST) {
      const spawns = createDungeonRun(id).rooms.at(-1)!.spawns;
      expect(spawns.find(m => m.role === 'boss')?.x).toBe(BOSS_SPAWN_X);
      expect(spawns.filter(m => m.role !== 'boss').every(m => m.x < BOSS_SPAWN_X)).toBe(true);
    }
  });

  it.each([640, 1024, 1536, 2048])('视口宽 %i 时平移至领主、停留，再原路返回', width => {
    const frame = (tick: number) => bossIntroScrollX(tick, width, 130, BOSS_SPAWN_X);
    expect(frame(0)).toBe(0);
    const peak = frame(BOSS_INTRO_TICKS / 2);
    expect(peak).toBeGreaterThan(0);
    expect(BOSS_SPAWN_X - peak).toBe(width / 2);
    for (let t = 48; t <= BOSS_INTRO_TICKS - 48; t++) expect(frame(t)).toBe(peak);
    for (let t = 1; t <= 48; t++) {
      expect(frame(t)).toBeGreaterThan(frame(t - 1));
      expect(frame(BOSS_INTRO_TICKS - t)).toBe(frame(t));
    }
    expect(frame(1)).toBeLessThan(frame(24) - frame(23));
    expect(frame(BOSS_INTRO_TICKS)).toBe(frame(0));
  });
});
