import { describe, expect, it } from 'vitest';
import { createRng, resolveTuning } from './index';
import { createWorld } from './combat/combat';
import { createMonsterAi, stepMonsterAi } from './monster-ai';
import { advanceDungeonRoom, createDungeonRun, currentRoomPlan, roomStatesOf } from './dungeon-run';
import { collectNearbyDrops, rollMonsterDrops, stepGroundDrops } from './loot';
import { createRegistry } from './equipment/registry';
import { WEAPONS } from '../data/equipment/weapons';
import { MATERIALS } from '../data/equipment/materials';

describe('dungeon-gameplay · 怪物 AI / 多房间地下城 / 地面掉落', () => {
  it('怪物 AI 索敌追击、预警前摇并在近身时对玩家造成伤害', () => {
    const world = createWorld({ tuning: resolveTuning({}), rng: createRng(1), skills: new Map() });
    const player = world.spawn({ kind: 'player', name: '英雄', pos: { x: 200, y: 70 }, stats: { hp: 5000, maxHp: 5000 } });
    const mob = world.spawn({ kind: 'enemy', name: '水手', pos: { x: 420, y: 70 }, team: 'enemy', motion: 'world', stats: { hp: 1200, maxHp: 1200 } });
    const ai = createMonsterAi('mob', { attackRange: 64, cooldownMaxTicks: 10, windupMaxTicks: 4 });
    ai.cooldownTicks = 0;

    // 1. 远离时追向玩家
    stepMonsterAi(world, mob, player, ai, 1 / 60);
    expect(mob.state).toBe('move');
    expect(mob.vel.x).toBeLessThan(0);

    // 2. 拉近到攻击距离后进入预警并出手命中
    mob.pos.x = 240;
    let attacked = false;
    let hitPlayer = false;
    for (let i = 0; i < 8; i++) {
      const res = stepMonsterAi(world, mob, player, ai, 1 / 60);
      if (res.attacked) attacked = true;
      if (res.hitPlayer) hitPlayer = true;
    }
    expect(attacked).toBe(true);
    expect(hitPlayer).toBe(true);
    expect(player.hp).toBeLessThan(5000);
  });

  it('五个地下城均可顺序推进多房间直至 Boss 房通关', () => {
    for (const id of ['ghost-train', 'pirates-train', 'painful-village', 'creeping-city', 'goblin-kingdom']) {
      const run = createDungeonRun(id);
      expect(run.rooms.length).toBeGreaterThanOrEqual(3);
      expect(currentRoomPlan(run).isBoss).toBe(false);
      expect(roomStatesOf(run)[0]).toBe('current');
      while (advanceDungeonRoom(run)) {
        // 推进至最后一间
      }
      expect(run.cleared).toBe(true);
      expect(currentRoomPlan(run).isBoss).toBe(true);
      expect(roomStatesOf(run).every((s) => s === 'done')).toBe(true);
    }
  });

  it('Boss 掉落金币 / 药水 / 材料 / 粉以上装备，经抛物线弹跳落地后可被玩家自动拾取', () => {
    const registry = createRegistry([...MATERIALS, ...WEAPONS], [], []);
    let seq = 1;
    const drops = rollMonsterDrops(createRng(42), 'boss', 800, 70, registry, () => seq++);
    expect(drops.some((d) => d.kind === 'gold')).toBe(true);
    expect(drops.some((d) => d.kind === 'equipment')).toBe(true);
    for (let t = 0; t < 90; t++) stepGroundDrops(drops, 1 / 60);
    const first = drops[0]!;
    expect(first.z).toBe(0);
    const picked = collectNearbyDrops(drops, first.x, first.y, 180);
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.every((d) => d.collected)).toBe(true);
  });
});
