import { describe, expect, it } from 'vitest';
import { BASE_PROFESSION_LIST } from '../data/characters';
import { NEW_CHARACTER_GOLD } from '../data/characters/creation';
import { EQUIPMENT_REGISTRY } from '../data/equipment/catalog';
import { normalizeSaveData } from '../save/normalize';
import { bagFromSave, createNewSaveData } from '../save/serialize';
import { launchFor, listDungeonEntries, readGameLaunch } from './flow-data';
import { createEpic12Bag, createStarterBag } from './inventory-data';
import { skillCatalogFor } from './skill-tree-data';
import { buildSkillWindowData, defaultSlotsFor } from './skill-window-data';

describe.each(BASE_PROFESSION_LIST)('$name 建角与战斗入口', (def) => {
  it('新手装备、药剂、性别和技能栏可随角色存档往返', () => {
    const id = 'role_1';
    const slots = defaultSlotsFor(def.id);
    expect(slots).toEqual(def.defaultSlots);
    const bag = createStarterBag(def.id, id);
    for (const gender of ['male', 'female'] as const) {
      const save = createNewSaveData([{ id, classId: def.id, gender, level: 1, bag: bag.toJSON(), slots }]);
      const loaded = normalizeSaveData(JSON.parse(JSON.stringify(save)))!;
      expect(loaded.warnings).toEqual([]);
      expect(loaded.data.characters[0]).toMatchObject({ id, classId: def.id, gender, level: 1, gold: NEW_CHARACTER_GOLD });
      const restored = bagFromSave(loaded.data, id, EQUIPMENT_REGISTRY)!;
      expect(restored.toJSON()).toEqual(bag.toJSON());
      for (const slot of ['weapon', 'top', 'shoulder', 'bottom', 'belt', 'shoes'] as const) {
        const item = EQUIPMENT_REGISTRY.items.get(restored.loadout[slot]!.itemId);
        expect(item).toMatchObject({ level: 1, rarity: 'white', slot,
          ...(slot === 'weapon' ? { weaponType: def.weapons[0] } : { armorType: def.armorType }) });
      }
      for (const itemId of ['hp_potion', 'mp_potion']) expect(restored.state.items).toContainEqual(expect.objectContaining({ itemId, count: 5 }));
    }
  });

  it('技能窗口、技能树与每个战斗入口使用所选职业', () => {
    const { bar, others } = buildSkillWindowData(def.id, defaultSlotsFor(def.id));
    expect([...bar, ...others].map(row => row.id).sort()).toEqual([...def.skillIds].sort());
    const nodes = skillCatalogFor(def.id);
    expect(nodes.map(node => node.id).sort()).toEqual(def.skillIds.filter(id => !/_basic_[234]$/.test(id)).sort());
    expect(nodes.every(node => node.learnLv === 1)).toBe(true);
    for (const entry of listDungeonEntries()) expect(readGameLaunch(launchFor(entry, def.id, '灰烬')).characterId).toBe(def.id);
  });
});

describe.each(['swordmaster', 'berserker', 'asura'] as const)('转职职业直建：%s', (classId) => {
  it('创建转职职业直接带 Lv.70、毕业背包与默认技能槽且可存档往返', () => {
    const id = `career_${classId}`;
    const bag = createEpic12Bag(classId, id);
    const slots = defaultSlotsFor(classId);
    const save = createNewSaveData([{ id, classId, gender: 'male', level: 70, bag: bag.toJSON(), slots }]);
    const loaded = normalizeSaveData(JSON.parse(JSON.stringify(save)))!;
    expect(loaded.warnings).toEqual([]);
    expect(loaded.data.characters[0]).toMatchObject({ id, classId, level: 70 });
    expect(bagFromSave(loaded.data, id, EQUIPMENT_REGISTRY)!.loadout.weapon?.enhance).toBe(12);
  });
});
