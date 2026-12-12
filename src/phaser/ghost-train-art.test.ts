import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDungeonRun } from '../sim/dungeon-run';
import { createMonsterAi } from '../sim/monster-ai';
import { GHOST_FRAME, GHOST_TRAIN_ART, ghostArtFor, ghostFrameFor } from './ghost-train-art';

describe('幽灵列车怪物表现', () => {
  it('三节车厢的刷怪计划都匹配独立透明图集，其他副本不使用', () => {
    const names = new Set(createDungeonRun('ghost-train').rooms.flatMap(room => room.spawns.map(s => s.name)));
    expect(new Set(GHOST_TRAIN_ART.map(art => art.name))).toEqual(names);
    expect(new Set(GHOST_TRAIN_ART.map(art => art.key)).size).toBe(names.size);
    for (const art of GHOST_TRAIN_ART) {
      expect(ghostArtFor('ghost-train', art.name)).toBe(art);
      expect(ghostArtFor('pirates-train', art.name)).toBeUndefined();
      const data = readFileSync('public/' + art.path);
      expect(data.toString('ascii', 1, 4)).toBe('PNG');
      expect(data.readUInt32BE(16)).toBe(GHOST_FRAME.width * 4);
      expect(data.readUInt32BE(20)).toBe(GHOST_FRAME.height * 3);
      expect(data[25]).toBe(6); // RGBA
    }
  });

  it('待机和移动循环，前摇、命中、收招与 AI 同步，受击和倒地优先', () => {
    for (const role of ['mob', 'elite', 'boss'] as const) {
      const ai = createMonsterAi(role);
      const pose = (state: Parameters<typeof ghostFrameFor>[0]['state'], stateTicks = 0) =>
        ghostFrameFor({ state, stateTicks, hitstunTicks: 0 }, ai);
      expect([0, 22, 44].map(t => pose('idle', t))).toEqual([0, 1, 0]);
      expect([0, 7, 14, 21, 28].map(t => pose('move', t))).toEqual([2, 3, 4, 5, 2]);
      ai.windupTicks = ai.windupMaxTicks;
      expect(pose('attack')).toBe(6);
      ai.windupTicks = 1;
      expect(pose('attack')).toBe(7);
      expect(pose('hit')).toBe(10);
      ai.windupTicks = 0;
      ai.recoveryTicks = 12;
      expect(pose('attack')).toBe(8);
      ai.recoveryTicks = 6;
      expect(pose('attack')).toBe(9);
      expect(pose('airborne')).toBe(10);
      expect(pose('down')).toBe(11);
      expect(pose('dead')).toBe(11);
    }
  });
});
