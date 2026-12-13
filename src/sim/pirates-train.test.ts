import { describe, expect, it } from 'vitest';
import { createWorld } from './combat/combat';
import { createRng, resolveTuning } from './index';
import { advanceDungeonRoom, createDungeonRun, roomStatesOf } from './dungeon-run';
import { roomExits, roomGrid } from './dungeon-layout';
import { createMonsterAi, stepMonsterAi } from './monster-ai';
import { initPirate, enterCaptainPhase, pirateHit } from './pirate-combat';

function setup(name = '黑鳞莫贝尼', role: 'boss' | 'mob' | 'elite' = 'boss') {
  const world = createWorld({ tuning: resolveTuning({}), rng: createRng(8), skills: new Map() });
  const player = world.spawn({ kind: 'player', name: '英雄', pos: { x: 200, y: 70 }, stats: { hp: 5000, maxHp: 5000 } });
  const enemy = world.spawn({ kind: 'enemy', name, team: 'enemy', motion: 'world', pos: { x: 380, y: 70 }, stats: { hp: 2000, maxHp: 2000 } });
  const ai = createMonsterAi(role);
  initPirate(enemy, ai);
  ai.cooldownTicks = 0;
  const tick = () => stepMonsterAi(world, enemy, player, ai, 1 / 60);
  return { world, player, enemy, ai, tick };
}

describe('列车上的海贼', () => {
  it('主线四间，支线可选且只清一次', () => {
    const run = createDungeonRun('pirates-train');
    expect(run.rooms.map((_, i) => {
      const { col, row } = roomGrid(i, run.dungeonId);
      return [col, row];
    })).toEqual([[0,1],[1,1],[1,0],[2,1],[2,2],[3,1]]);
    expect(advanceDungeonRoom(run, 5)).toBe(false);
    for (const [i, directions] of ['right','right,up','down','right','right,down','up','right'].entries()) {
      expect(roomExits(run).map(e => e.direction).join(',')).toBe(directions);
      expect(advanceDungeonRoom(run, [1,2,1,3,4,3,5][i])).toBe(true);
      expect(roomStatesOf(run)[run.roomIndex]).toBe('current');
    }
    expect(roomExits(run)).toEqual([]);
    advanceDungeonRoom(run);
    expect(run.completed.size).toBe(6);
  });

  it.each([[], [2], [4], [2,4]].map(rooms => ({ rooms })))('半血只结算一次，已清支线 $rooms', ({ rooms }) => {
    const { world, enemy, player, ai } = setup();
    world.dealWeaponProcDamage(player, enemy, 9999);
    expect(enemy.hp).toBe(1000);
    expect(enterCaptainPhase(enemy, ai, new Set(rooms))).toEqual({ summon: !rooms.includes(2), shield: !rooms.includes(4) });
    expect(enterCaptainPhase(enemy, ai, new Set(rooms))).toBeUndefined();
    world.dealWeaponProcDamage(player, enemy, 500);
    expect(enemy.hp).toBe(rooms.includes(4) ? 500 : 900);
    if (rooms.length === 2) expect(ai.recoveryTicks).toBe(100);
  });

  it('起跳可避锚链，离开预警带可避牵引', () => {
    expect(pirateHit('sweep', 100, 0, 30)).toBe(false);
    expect(pirateHit('sweep', 100, 0, 0)).toBe(true);
    expect(pirateHit('hook', 100, 24, 0)).toBe(false);
    const { tick, player } = setup('银钩菲力', 'elite');
    for (let i = 0; i < 45; i++) tick();
    expect(player.pos.x).toBe(340);
  });

  it.each([false, true])('标枪脱手后才飞行，纵向躲避 %s', dodge => {
    const { tick, player, world, enemy } = setup('鱼人枪手', 'mob');
    for (let i = 0; i < 36; i++) tick();
    expect(world.projectiles).toHaveLength(0);
    expect(tick().hitPlayer).toBe(false);
    expect(world.projectiles).toHaveLength(1);
    const spear = world.projectiles[0]!;
    const start = spear.pos.z;
    if (dodge) player.pos.y += 40;
    for (let i = 0; i < 10; i++) world.step(1 / 60);
    expect(spear.pos.z).toBeGreaterThan(start);
    expect(spear.pos.x).toBeLessThan(enemy.pos.x);
    expect(player.hp).toBe(5000);
    for (let i = 0; i < 32; i++) world.step(1 / 60);
    expect(world.projectiles).toHaveLength(0);
    expect(player.hp < 5000).toBe(!dodge);
  });

  it('打断蓄力不会留下标枪，反向投掷不会追踪玩家', () => {
    const { tick, player, enemy, world, ai } = setup('鱼人枪手', 'mob');
    tick();
    enemy.hitstunTicks = 3;
    tick();
    expect(ai.windupTicks).toBe(0);
    expect(world.projectiles).toHaveLength(0);
    enemy.hitstunTicks = 0;
    player.pos.x = 560;
    tick();
    player.pos.x = 200;
    for (let i = 0; i < 36; i++) tick();
    expect(world.projectiles[0]!.vel.x).toBeGreaterThan(0);
    for (let i = 0; i < 42; i++) world.step(1 / 60);
    expect(player.hp).toBe(5000);
  });

  it('寄居蟹引爆后退场，歌者咏唱可中断', () => {
    const crab = setup('火药寄居蟹', 'mob');
    crab.enemy.pos.x = 240;
    for (let i = 0; i < 51; i++) crab.tick();
    expect(crab.enemy.state).toBe('dead');
    expect(crab.player.hp).toBeLessThan(5000);
    const singer = setup('珊瑚歌者', 'elite');
    singer.tick();
    singer.enemy.hitstunTicks = 5;
    singer.tick();
    expect(singer.ai.windupTicks).toBe(0);
    expect(singer.enemy.barrier).toBeUndefined();
  });
});
