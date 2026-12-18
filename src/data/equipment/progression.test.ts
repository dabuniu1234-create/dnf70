import { expect, it } from 'vitest';
import { createRng } from '../../sim/rng';
import { rollMonsterDrops } from '../../sim/loot';
import { ARMOR_TYPES, WEAPON_TYPES, EquipmentBag, buyPrice, disassembleYield } from '../../sim/equipment';
import { ALL_ITEMS, EQUIPMENT_REGISTRY } from './catalog';
import { PROGRESSION_ITEMS } from './progression';
import { SHOP_LOW_EQUIPMENT } from './shop-low';

it('十级档均有五系武器、五种材质的五部位和三种首饰', () => {
  expect(PROGRESSION_ITEMS).toHaveLength(440);
  for (const level of [10,20,30,40,50,60]) {
    const shelf = SHOP_LOW_EQUIPMENT.filter(d => d.level === level && d.rarity === 'blue');
    for (const type of WEAPON_TYPES) {
      expect(shelf.filter(d => d.weaponType === type)).toHaveLength(1);
      expect(ALL_ITEMS.some(d => d.level === level+5 && d.rarity === 'purple' && d.weaponType === type)).toBe(true);
    }
    for (const type of ARMOR_TYPES) {
      expect(shelf.filter(d => d.armorType === type).map(d => d.slot).sort()).toEqual(['belt','bottom','shoes','shoulder','top']);
    }
    for (const slot of ['necklace','bracelet','ring']) expect(shelf.some(d => d.slot === slot)).toBe(true);
  }
});

it('成长装备按等级穿戴，买价和分解产出随档位提高', () => {
  const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, {characterLevel:19});
  const pieces = SHOP_LOW_EQUIPMENT.filter(d => d.weaponType === '步枪' && d.rarity === 'blue');
  expect(pieces.map(buyPrice)).toEqual([200,400,600,800,1000,1200]);
  expect(pieces.map(disassembleYield)).toEqual([5,10,15,20,25,30]);
  const item = bag.add(pieces[1]!.id);
  expect(() => bag.equipFromBag(item.uid)).toThrow(/需要等级 20/);
  bag.setCharacterLevel(20);
  bag.equipFromBag(item.uid);
  expect(bag.loadout.weapon?.uid).toBe(item.uid);
});

it.each(['ghost-train','pirates-train','painful-village','creeping-city','goblin-kingdom'])('%s 专属三件只在对应领主掉落', dungeon => {
  const rng = createRng(99);
  let id = 0;
  const seen = new Set<string>();
  for (let n=0;n<400;n++) {
    const role = n%2 ? 'boss' : 'elite';
    const map = n%3 ? dungeon : undefined;
    const drops = rollMonsterDrops(rng,role,400,70,EQUIPMENT_REGISTRY,()=>++id,70,map);
    for (const drop of drops) {
      if (drop.kind !== 'equipment') continue;
      const def = EQUIPMENT_REGISTRY.items.get(drop.itemId!)!;
      if (!def.bossDungeon) continue;
      expect(role).toBe('boss');
      expect(def.bossDungeon).toBe(map);
      seen.add(def.id);
    }
  }
  expect(seen.size).toBe(3);
});

it.each([10, 25, 39, 55, 65, 70])('LV%d 掉落不超角色等级，成长散件只在本档出现', level => {
  const rng = createRng(level);
  let id = 0;
  const found = new Set<string>();
  for (let i=0;i<120;i++) {
    const role = (['mob','elite','boss'] as const)[i%3]!;
    for (const drop of rollMonsterDrops(rng, role, 400, 70, EQUIPMENT_REGISTRY, () => ++id, level)) {
      if (drop.kind !== 'equipment') continue;
      const def = EQUIPMENT_REGISTRY.items.get(drop.itemId!)!;
      expect(def.level).toBeLessThanOrEqual(level);
      if (def.progression) {
        expect(def.level).toBeGreaterThanOrEqual(Math.min(60, Math.floor(level/10)*10));
        found.add(def.id);
      }
    }
  }
  expect(found.size).toBeGreaterThan(0);
});
