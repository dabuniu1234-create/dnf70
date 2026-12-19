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
import {
  collectNearbyDrops,
  findNearestEquipmentDrop,
  MAX_EQUIP_DROPS_PER_KILL,
  pickupNearbyEquipment,
  rollMonsterDrops,
  stepGroundDrops,
} from './loot';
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

  it('Boss 掉落金币 / 药水 / 材料 / 装备：非装备靠近自动拾取，装备需手动拾取', () => {
    const registry = createRegistry([...MATERIALS, ...WEAPONS], [], []);
    let seq = 1;
    let drops = rollMonsterDrops(createRng(42), 'boss', 800, 70, registry, () => seq++);
    // Boss 85% 概率掉装备，确保至少有一批带装备样本用于验证弹跳与手动拾取
    for (let seed = 43; !drops.some((d) => d.kind === 'equipment') && seed < 60; seed++) {
      drops = rollMonsterDrops(createRng(seed), 'boss', 800, 70, registry, () => seq++);
    }
    expect(drops.some((d) => d.kind === 'gold')).toBe(true);
    const equipDrop = drops.find((d) => d.kind === 'equipment')!;
    expect(equipDrop).toBeDefined();
    for (let t = 0; t < 90; t++) stepGroundDrops(drops, 1 / 60);
    expect(equipDrop.z).toBe(0);

    // 1. 自动拾取只收金币/药水/材料，绝不自动收走装备
    const autoPicked = collectNearbyDrops(drops, equipDrop.x, equipDrop.y, 260);
    expect(autoPicked.length).toBeGreaterThan(0);
    expect(autoPicked.every((d) => d.kind !== 'equipment')).toBe(true);
    expect(equipDrop.collected).toBe(false);

    // 2. 手动靠近查找与拾取装备
    const nearest = findNearestEquipmentDrop(drops, equipDrop.x, equipDrop.y, 80);
    expect(nearest?.id).toBe(equipDrop.id);
    const manualPicked = pickupNearbyEquipment(drops, equipDrop.x, equipDrop.y, 80);
    expect(manualPicked?.id).toBe(equipDrop.id);
    expect(equipDrop.collected).toBe(true);
  });

  it('掉落平衡与异界防具侧重：单把不爆仓、武器占比受控、普通图粉/SS 低掉率、异界图高异界防具掉率且同怪不重名', () => {
    const rng = createRng(20261219);
    let seq = 1;
    const runs = 300;
    const normalRun = createDungeonRun('ghost-train');
    const ovRun = createDungeonRun('goblin-kingdom');

    let normalTotal = 0;
    let normalWeapons = 0;
    let normalPink = 0;
    let normalSs = 0;
    for (let i = 0; i < runs; i++) {
      for (const room of normalRun.rooms) {
        for (const spawn of room.spawns) {
          const drops = rollMonsterDrops(rng, spawn.role, 400, 70, EQUIPMENT_REGISTRY, () => seq++, 70, room.isBoss ? 'ghost-train' : undefined, {
            dungeonCategory: 'normal',
            characterId: 'berserker',
          });
          const equips = drops.filter((d) => d.kind === 'equipment');
          expect(equips.length).toBeLessThanOrEqual(MAX_EQUIP_DROPS_PER_KILL);
          expect(new Set(equips.map((d) => d.itemId)).size).toBe(equips.length);
          for (const eq of equips) {
            normalTotal++;
            const def = EQUIPMENT_REGISTRY.items.get(eq.itemId!)!;
            if (def.slot === 'weapon') normalWeapons++;
            if (def.rarity === 'pink') normalPink++;
            if (def.rarity === 'ss') normalSs++;
          }
        }
      }
    }
    // 普通图：单把场均 3~7 件装备（不再 30+ 件爆仓），武器占比 < 40%，粉/SS 保持低爆率且 SS 更低于粉
    const normalAvg = normalTotal / runs;
    expect(normalAvg).toBeGreaterThan(2.5);
    expect(normalAvg).toBeLessThan(7);
    expect(normalWeapons / normalTotal).toBeLessThan(0.4);
    expect(normalPink / runs).toBeLessThan(0.6);
    expect(normalSs / runs).toBeLessThan(0.15);
    expect(normalSs).toBeLessThan(normalPink);

    // 异界图：异界勇者装大幅提高，且绝大多数为防具与本职业套装
    let ovBrave = 0;
    let ovBraveArmor = 0;
    let ovBraveOwnClass = 0;
    const armorSlots = new Set(['top', 'shoulder', 'bottom', 'shoes', 'belt']);
    for (let i = 0; i < runs; i++) {
      for (const room of ovRun.rooms) {
        for (const spawn of room.spawns) {
          const drops = rollMonsterDrops(rng, spawn.role, 400, 70, EQUIPMENT_REGISTRY, () => seq++, 70, room.isBoss ? 'goblin-kingdom' : undefined, {
            dungeonCategory: 'otherworld',
            characterId: 'berserker',
          });
          for (const eq of drops.filter((d) => d.kind === 'equipment')) {
            const def = EQUIPMENT_REGISTRY.items.get(eq.itemId!)!;
            if (def.rarity !== 'brave') continue;
            ovBrave++;
            if (def.slot && armorSlots.has(def.slot)) ovBraveArmor++;
            if (def.setId && EQUIPMENT_REGISTRY.sets.get(def.setId)?.character === 'berserker') ovBraveOwnClass++;
          }
        }
      }
    }
    expect(ovBrave / runs).toBeGreaterThan(0.8);
    expect(ovBraveArmor / ovBrave).toBeGreaterThan(0.65);
    expect(ovBraveOwnClass / ovBrave).toBeGreaterThan(0.65);
  });
});
