import { describe, expect, it } from 'vitest';
import { createRng, resolveTuning } from './index';
import { createWorld } from './combat/combat';
import { createMonsterAi, stepMonsterAi } from './monster-ai';
import {
  advanceDungeonRoom,
  BOSS_ROOM_MONSTER_COUNT,
  createDungeonRun,
  currentRoomPlan,
  NORMAL_ROOM_MONSTER_COUNT,
  roomStatesOf,
} from './dungeon-run';
import { collectNearbyDrops, MAX_EQUIP_DROPS_PER_KILL, rollMonsterDrops, stepGroundDrops } from './loot';
import { createRegistry } from './equipment/registry';
import { EQUIPMENT_REGISTRY } from '../data/equipment/catalog';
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

  it('五个地下城均可顺序推进多房间直至 Boss 房通关，且非 Boss 房 15 只怪、Boss 房 5 只怪', () => {
    for (const id of ['ghost-train', 'pirates-train', 'painful-village', 'creeping-city', 'goblin-kingdom']) {
      const run = createDungeonRun(id);
      expect(run.rooms.length).toBeGreaterThanOrEqual(id === 'ghost-train' ? 6 : 3);
      for (const [index, room] of run.rooms.entries()) {
        expect(room.isBoss).toBe(index === run.rooms.length - 1);
        expect(room.spawns.some(s => s.role === 'elite'), room.name).toBe(index > 0);
        expect(room.spawns.some(s => s.role === 'boss'), room.name).toBe(room.isBoss || !!room.isSubBoss);
        if (room.isSubBoss) {
          expect(room.spawns).toHaveLength(3);
        } else if (room.isBoss) {
          expect(room.spawns.length, `${id}:${room.name}`).toBe(BOSS_ROOM_MONSTER_COUNT);
          expect(room.spawns.filter((s) => s.role === 'boss').length).toBe(1);
        } else {
          expect(room.spawns.length, `${id}:${room.name}`).toBe(NORMAL_ROOM_MONSTER_COUNT);
        }
      }
      expect(currentRoomPlan(run).isBoss).toBe(false);
      expect(roomStatesOf(run)[0]).toBe('current');
      while (advanceDungeonRoom(run)) {
        // 推进至最后一间
      }
      expect(run.cleared).toBe(true);
      expect(currentRoomPlan(run).isBoss).toBe(true);
      expect(roomStatesOf(run).filter(s => s === 'done')).toHaveLength(id === 'pirates-train' ? 4 : id === 'painful-village' ? 5 : run.rooms.length);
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

  it('武器图谱随机掉落：单次击杀最高同时掉落 3 件（三连爆为低几率）、同怪不重名且种类丰富不固定', () => {
    const rng = createRng(20261212);
    let seq = 1;
    let maxEquip = 0;
    let doubleHits = 0;
    let tripleHits = 0;
    const seenCodexWeaponIds = new Set<string>();
    const runs = 2000;

    for (let i = 0; i < runs; i++) {
      const drops = rollMonsterDrops(rng, 'boss', 800, 70, EQUIPMENT_REGISTRY, () => seq++);
      const equips = drops.filter((d) => d.kind === 'equipment');
      expect(equips.length).toBeGreaterThanOrEqual(1);
      expect(equips.length).toBeLessThanOrEqual(MAX_EQUIP_DROPS_PER_KILL);
      if (equips.length > maxEquip) maxEquip = equips.length;
      if (equips.length === 2) doubleHits++;
      if (equips.length === 3) tripleHits++;
      // 同怪单次多件掉落不允许出现重复 itemId
      const ids = equips.map((d) => d.itemId);
      expect(new Set(ids).size).toBe(ids.length);
      for (const eq of equips) {
        if (eq.itemId?.startsWith('codex_')) seenCodexWeaponIds.add(eq.itemId);
      }
    }

    expect(maxEquip).toBe(3);
    expect(doubleHits).toBeGreaterThan(200);
    // 三连爆触发但保持较低几率（约 4.3%，断言 1% ~ 10%）
    const tripleRate = tripleHits / runs;
    expect(tripleRate).toBeGreaterThan(0.01);
    expect(tripleRate).toBeLessThan(0.1);
    // 覆盖大量图鉴武器（65 把新增图谱武器基本都能随机出货）
    expect(seenCodexWeaponIds.size).toBeGreaterThanOrEqual(55);
  });
});
