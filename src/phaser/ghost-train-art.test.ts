import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDungeonRun } from '../sim/dungeon-run';
import { createMonsterAi } from '../sim/monster-ai';
import { GHOST_FRAME, VILLAGE_ART, GHOST_TRAIN_ART, PIRATE_ART, ghostArtFor, ghostFrameFor } from './ghost-train-art';

it('海贼六房九种怪物均命中透明动作图集', () => {
  const names = new Set(createDungeonRun('pirates-train').rooms.flatMap(r => r.spawns.map(s => s.name)));
  expect(names.size).toBe(9);
  expect(new Set(PIRATE_ART.map(a => a.name))).toEqual(names);
  for (const name of names) {
    const data = readFileSync('public/' + ghostArtFor('pirates-train', name)!.path);
    expect([data.readUInt32BE(16), data.readUInt32BE(20), data[25]]).toEqual([1536, 960, 6]);
  }
});

describe('幽灵列车怪物表现', () => {
  it('全程刷怪计划都匹配独立透明图集，其他副本不使用', () => {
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

it('痛苦之村九个角色均提供四列三行透明图集', () => {
  const names = new Set(createDungeonRun('painful-village').rooms.flatMap(r => r.spawns.map(s => s.name)));
  expect(names.size).toBe(9);
  expect(new Set(VILLAGE_ART.map(a => a.name))).toEqual(names);
  for (const name of names) {
    const data = readFileSync('public/' + ghostArtFor('painful-village', name)!.path);
    expect([data.readUInt32BE(16), data.readUInt32BE(20), data[25]]).toEqual([1536, 960, 6]);
  }
});
