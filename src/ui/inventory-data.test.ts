import { describe, expect, it } from 'vitest';
import { EQUIPMENT_REGISTRY, LOADOUT_PRESETS, MATERIAL } from '../data/equipment';
import { createInstance, EquipmentBag, getItem, type EquipSlot } from '../sim/equipment';
import { sortBagEquipment, buildInventoryView, compareCandidateWithEquipped, compareItemWithEquipped, createStarterBag, describeLayer, describeSkillMod, equipFromBagSafely, formatNumber, itemViewOf, STARTER_BAG_ITEMS, STARTER_GOLD, unequipSafely } from './inventory-data';

describe('inventory-data · 背包 / 装备栏视图', () => {
  it('商店可对比未购买的武器，不改背包、已穿戴装备或钱包', () => {
    const bag = createStarterBag('swordmaster');
    const snapshot = structuredClone([bag.state, bag.wallet]);
    const item = createInstance(getItem(EQUIPMENT_REGISTRY, 'wp_blue60_katana'), 'preview:katana');
    expect(compareItemWithEquipped(item, bag).verdict).toBe('none');
    const preview = compareCandidateWithEquipped(item, bag);
    expect(preview.equippedName).toBeTruthy();
    expect(preview.score).toBeGreaterThan(0);
    const same = compareCandidateWithEquipped(bag.loadout.weapon!, bag);
    expect(same.scoreDelta).toBe(0);
    expect(same.score).toBeGreaterThan(0);
    expect(preview.diffs.length).toBeGreaterThan(0);
    expect([bag.state, bag.wallet]).toEqual(snapshot);
  });

  it('describeLayer：按 STAT_KEYS 顺序只列非 0 项，百分比 key 带 %', () => {
    expect(describeLayer({ str: 30, weaponPhys: 520, pcrit: 10 })).toEqual(['力量 +30', '武器物攻 +520', '物理暴击 +10%']);
    expect(describeLayer({})).toEqual([]);
    expect(describeLayer({ aspd: -5 })).toEqual(['攻击速度 -5%']);
    expect(formatNumber(1234567)).toBe('1,234,567');
  });

  it('describeSkillMod：伤害 / 冷却 / MP / 多段 / 范围', () => {
    expect(describeSkillMod({ damagePct: 10, cooldownPct: -20, mpPct: 0, hitsAdd: 2, rangePct: 15 })).toEqual(['伤害 +10%', '冷却 -20%', '多段 +2', '范围 +15%']);
    expect(describeSkillMod({})).toEqual([]);
  });

  it('createStarterBag：演示配装 = 数据表 blue60 预设全部穿上 + 背包物品 + 材料 + 金币（全部来自数据表）', () => {
    const bag = createStarterBag('swordmaster');
    const view = buildInventoryView(bag);
    expect(view.gold).toBe(STARTER_GOLD);
    for (const [slot, instance] of Object.entries(LOADOUT_PRESETS.blue60)) {
      expect(bag.loadout[slot as keyof typeof bag.loadout]?.itemId, slot).toBe(instance.itemId);
    }
    expect(view.bag.map((item) => item.itemId).sort()).toEqual([...STARTER_BAG_ITEMS].sort());
    for (const id of STARTER_BAG_ITEMS) expect(() => getItem(EQUIPMENT_REGISTRY, id), id).not.toThrow();
    expect(view.materials.find((material) => material.id === MATERIAL.luyan)?.count).toBe(120);
    expect(view.materials.find((material) => material.id === MATERIAL.maodun)?.name).toBe('矛盾的结晶体');
    expect(view.totals.length).toBeGreaterThan(0);
    // blue60 预设武器 = 万仞圣光剑（光剑 → 光属性攻击）
    expect(view.weaponElement).toBe('光属性攻击');
    expect(view.capacity).toEqual({ used: STARTER_BAG_ITEMS.length, max: 168 });
    // 14 个部位都有格子，手镯 / 戒指带序号
    expect(view.equipment).toHaveLength(14);
    expect(view.equipment.find((entry) => entry.slot === 'ring2')?.label).toBe('戒指 2');
    expect(view.equipment.find((entry) => entry.slot === 'weapon')?.enhanceable).toBe(true);
    expect(view.equipment.find((entry) => entry.slot === 'necklace')?.enhanceable).toBe(false);
  });

  it('穿脱走 EquipmentBag 公开 API：穿上 → 装备栏出现、原武器互换回背包；脱下 → 回背包；等级不够给原因', () => {
    const bag = createStarterBag('berserker');
    const tulu = bag.list().find((item) => item.itemId === 'wp_tulu');
    if (!tulu) throw new Error('演示背包缺少 wp_tulu');
    // 规则层 equipFromBag 不指定槽位且该部位没空槽时会拒绝；面板用的安全版会落到第一个槽位并互换
    expect(() => bag.equipFromBag(tulu.uid)).toThrow(/没有空槽位/);
    const result = equipFromBagSafely(bag, tulu.uid);
    expect(result).toMatchObject({ ok: true, slot: 'weapon' });
    expect(result.message).toContain('万仞圣光剑');
    let view = buildInventoryView(bag);
    expect(view.equipment.find((entry) => entry.slot === 'weapon')?.item?.itemId).toBe('wp_tulu');
    expect(view.bag.some((item) => item.itemId === 'wp_wanren')).toBe(true);
    // 屠戮之刃的特效文字来自数据表 specials
    expect(view.equipment.find((entry) => entry.slot === 'weapon')?.item?.specials.join()).toContain('出血');
    const unequipped = unequipSafely(bag, 'weapon');
    expect(unequipped.ok).toBe(true);
    view = buildInventoryView(bag);
    expect(view.equipment.find((entry) => entry.slot === 'weapon')?.item).toBeNull();
    expect(view.bag.some((item) => item.uid === tulu.uid)).toBe(true);
    expect(unequipSafely(bag, 'weapon')).toMatchObject({ ok: false, message: '该部位没有装备' });
    // 每个角色的背包互相独立
    expect(createStarterBag('asura').loadout.weapon?.itemId).toBe('wp_wanren');
  });

  it('itemViewOf：品级 / 部位 / 增幅红字 / 附魔 / 套装名 / 属性文字全部来自数据表与规则层', () => {
    const weapon = itemViewOf(LOADOUT_PRESETS.purple60.weapon!);
    expect(weapon.name).toBe('克莱尔之颤光剑 +10'); // 装备名带增幅角标（itemDisplayName）
    expect(weapon.rarityLabel).toBe('稀有');
    expect(weapon.slotLabel).toBe('武器');
    expect(weapon.level).toBe(60);
    // 强化已下线：预设武器改为红字 +10 增幅（紫 60：红字 28 × 0.8 = 22），无视与强化同表（+10 = 146）
    expect(weapon.enhance).toBe(0);
    expect(weapon.amplify).toBe(10);
    expect(weapon.redStatLabel).toBe('异次元力量');
    expect(weapon.enchantName).toBeTruthy();
    expect(weapon.lines).toContain('无视防御攻击力 +146');
    // 基础力量 46（统一曲线 60 紫光剑）+ 武器力量附魔 30 + 红字 22 = 98（itemLayer 已含附魔 / 增幅）
    expect(weapon.lines).toContain('力量 +98');
    expect(weapon.lines).toContain('体力 +12');
    expect(weapon.elementLabel).toBe('光属性攻击');
    expect(weapon.stub).toBe(true);
    const top = itemViewOf(LOADOUT_PRESETS.inherit65.top!);
    expect(top.setName).toBeTruthy();
    expect(top.slotLabel).toBe('上衣');
    expect(top.enchantName).toBeTruthy();
  });

  it('套装：穿满 Mr.根之源 9 件 → 套装件数 / 已激活阈值 / 套装效果文字', () => {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 });
    for (const [slot, instance] of Object.entries(LOADOUT_PRESETS.otherverse)) {
      bag.state.items.push(instance);
      bag.equipFromBag(instance.uid, slot as EquipSlot);
    }
    const view = buildInventoryView(bag);
    const setDef = EQUIPMENT_REGISTRY.sets.get('set_sm_genzhiyuan')!;
    const set = view.sets.find((entry) => entry.id === setDef.id);
    expect(set?.count).toBe(9);
    expect(set?.active.length).toBeGreaterThan(0);
    expect(set?.next).toBeNull();
    expect(view.effects.some((line) => line.startsWith(setDef.name))).toBe(true);
    const weaponDef = EQUIPMENT_REGISTRY.items.get('ss_qiannian')!;
    for (const special of weaponDef.specials ?? []) expect(view.effects).toContain(special.text);
    // 9 件套之外还有一件魔法石，不影响套装计数
    expect(view.equipment.filter((entry) => entry.item?.setId === setDef.id)).toHaveLength(9);
  });

  it('等级不够穿不上：错误原因来自规则层（UI 只负责显示）', () => {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 1 });
    const instance = bag.add('wp_tulu');
    expect(equipFromBagSafely(bag, instance.uid)).toMatchObject({ ok: false, message: expect.stringMatching(/需要等级/) });
    expect(bag.loadout.weapon).toBeUndefined();
  });
});

it('整理将不同强化等级的同名装备归组，组内高等级优先', () => {
  const make = (id: string, enhance: number) => createInstance(getItem(EQUIPMENT_REGISTRY, id), id + enhance, { enhance });
  const items = [make('wp_blue60_katana', 1), make('wp_blue60_club', 8), make('wp_blue60_katana', 10)];
  sortBagEquipment(items);
  expect(items.map(i => i.enhance)).toEqual([10, 1, 8]);
});
