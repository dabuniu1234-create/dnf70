import { describe, expect, it } from 'vitest';
import { ENCHANT_CARD_PRICE } from '../trade';
import { EquipmentBag } from '../inventory';
import { MATERIAL_LUYAN } from '../enhance';
import { ASSIGN_RED_COST, MATERIAL_MAODUN } from '../amplify';
import { EQUIPMENT_REGISTRY, LOADOUT_PRESETS, heroStatsFor } from '../../../data/equipment';
import { REGISTRY, rigged } from './helpers';

/**
 * 背包模型 · main-design §7.1：物品实例列表 + Loadout + 金币 / 材料；养成操作在这里扣费并替换实例；toJSON 为纯数据（存档直接序列化）。
 */

describe('背包：物品与堆叠', () => {
  it('add 新建实例，uid 单调递增且不重复；材料同 id 自动堆叠', () => {
    const bag = EquipmentBag.create(REGISTRY, {}, { uidPrefix: 't' });
    const a = bag.add('t_weapon_pink60');
    const b = bag.add('t_weapon_pink60');
    expect([a.uid, b.uid]).toEqual(['t_1', 't_2']);
    expect(a).not.toBe(b);
    bag.add('mat_test', { count: 7 });
    const m2 = bag.add('mat_test', { count: 5 });
    expect(bag.list().filter((i) => i.itemId === 'mat_test').map((i) => i.count)).toEqual([10, 2]);
    expect(m2.count).toBe(10);
    expect(bag.countOf('mat_test')).toBe(12);
    expect(() => bag.add('nope')).toThrow('未知物品');
  });

  it('remove 支持部分数量', () => {
    const bag = EquipmentBag.create(REGISTRY);
    const m = bag.add('mat_test', { count: 5 });
    expect(bag.remove(m.uid, 2)?.count).toBe(2);
    expect(bag.countOf('mat_test')).toBe(3);
    expect(bag.remove(m.uid, 10)?.count).toBe(3);
    expect(bag.countOf('mat_test')).toBe(0);
    expect(bag.remove('ghost')).toBeUndefined();
  });
});

describe('背包：穿脱', () => {
  it('equipFromBag 优先空槽（手镯 / 戒指各两个）；已有装备互换回背包；unequipToBag 放回背包', () => {
    const bag = EquipmentBag.create(REGISTRY, {}, { uidPrefix: 't' });
    const w1 = bag.add('t_weapon_pink60');
    const w2 = bag.add('t_weapon_blue60');
    expect(bag.whereIs(w1.uid)).toBe('bag');
    expect(bag.equipFromBag(w1.uid)).toEqual({ slot: 'weapon', replaced: undefined });
    expect(bag.whereIs(w1.uid)).toBe('weapon');
    expect(bag.list().some((i) => i.uid === w1.uid)).toBe(false);
    const swap = bag.equipFromBag(w2.uid, 'weapon');
    expect(swap.replaced?.uid).toBe(w1.uid);
    expect(bag.whereIs(w1.uid)).toBe('bag');
    expect(bag.whereIs(w2.uid)).toBe('weapon');
    const r1 = bag.add('t_ring_blue60');
    const r2 = bag.add('t_ring_blue60');
    expect(bag.freeSlotFor('ring')).toBe('ring1');
    expect(bag.equipFromBag(r1.uid).slot).toBe('ring1');
    expect(bag.freeSlotFor('ring')).toBe('ring2');
    expect(bag.equipFromBag(r2.uid).slot).toBe('ring2');
    expect(bag.freeSlotFor('ring')).toBeUndefined();
    expect(() => bag.equipFromBag(bag.add('t_ring_blue60').uid)).toThrow('没有空槽位');
    expect(bag.unequipToBag('ring1')?.uid).toBe(r1.uid);
    expect(bag.whereIs(r1.uid)).toBe('bag');
    expect(bag.unequipToBag('necklace')).toBeUndefined();
    expect(() => bag.equipFromBag('nope')).toThrow();
  });

  it('等级不够不能穿', () => {
    const bag = EquipmentBag.create(REGISTRY, { characterLevel: 50 });
    const top = bag.add('t_top_purple55');
    expect(() => bag.equipFromBag(top.uid, 'top')).toThrow('需要等级 55');
  });
});

describe('背包：养成扣费 + 替换实例', () => {
  const rich = () => ({ gold: 1_000_000_000, materials: { [MATERIAL_LUYAN]: 999, [MATERIAL_MAODUN]: 999 } });

  it('强化成功：扣炉岩碳与金币，背包里实例的 enhance +1（uid 不变）', () => {
    const bag = EquipmentBag.create(REGISTRY, {}, { gold: 1_000_000_000, materials: { [MATERIAL_LUYAN]: 10 } });
    const w = bag.add('t_weapon_pink60');
    const r = bag.enhance(w.uid, rigged(true));
    expect(r.outcome).toBe('success');
    expect(bag.find(w.uid)?.enhance).toBe(1);
    expect(bag.wallet.materials[MATERIAL_LUYAN]).toBe(9);
    // 金币 = 60 × 2.0 × 1² × 1000 × ENHANCE_GOLD_SCALE（÷ 100，用户 2026-12-11 定）
    expect(bag.wallet.gold).toBe(1_000_000_000 - 1_200);
  });

  it('强化失败 +11：只降到 +10，装备还在身上（永不破碎，用户 2026-12-11 定）', () => {
    const bag = EquipmentBag.create(REGISTRY, {}, rich());
    const w = bag.add('t_weapon_pink60', { enhance: 11 });
    bag.equipFromBag(w.uid);
    const r = bag.enhance(w.uid, rigged(false));
    expect(r.outcome).toBe('drop');
    expect(bag.find(w.uid)?.enhance).toBe(10);
    expect(bag.loadout.weapon?.uid).toBe(w.uid);
  });

  it('强化被拒绝：不扣费', () => {
    const bag = EquipmentBag.create(REGISTRY);
    const w = bag.add('t_weapon_pink60');
    expect(bag.enhance(w.uid, rigged(true)).outcome).toBe('rejected');
    expect(bag.wallet.gold).toBe(0);
    expect(bag.wallet.materials[MATERIAL_LUYAN]).toBeUndefined();
  });

  it('增幅：赋予红字（扣 20 万金币 + 2 矛盾）→ 增幅到 +10，扣矛盾的结晶体；红字数值进面板', () => {
    const bag = EquipmentBag.create(REGISTRY, {}, rich());
    const w = bag.add('t_weapon_pink60');
    expect(bag.assignRed(w.uid, 'str')).toMatchObject({ ok: true, instance: { redStat: 'str', amplify: 0 } });
    expect(bag.wallet.gold).toBe(1_000_000_000 - ASSIGN_RED_COST.gold);
    for (let i = 0; i < 10; i++) expect(bag.amplify(w.uid, rigged(true)).outcome).toBe('success');
    expect(bag.find(w.uid)).toMatchObject({ redStat: 'str', amplify: 10 });
    // 矛盾 = 赋予红字 2 个 + Σ 1..10 = 55
    expect(bag.wallet.materials[MATERIAL_MAODUN]).toBe(999 - ASSIGN_RED_COST.maodun - 55);
    // 还在背包里：不算进装备层
    expect(bag.loadoutResult().layer.str).toBeUndefined();
    bag.equipFromBag(w.uid);
    expect(bag.loadoutResult().layer).toMatchObject({ str: 20 + 28, ignoreAtk: 146 });
    // 红字装备不能再强化
    expect(bag.enhance(w.uid, rigged(true)).outcome).toBe('rejected');
  });

  it('购卡扣金币并堆叠，余额不足不扣款，读档后成功附魔消耗一张', () => {
    const bag = EquipmentBag.create(REGISTRY, {}, { gold: 2 * ENCHANT_CARD_PRICE });
    const w = bag.add('t_weapon_pink60');
    expect(() => bag.enchant(w.uid, 'ench_a')).toThrow('附魔卡不足');
    expect(bag.buyEnchantCard('ench_a')).toBe(true);
    expect(bag.buyEnchantCard('ench_a')).toBe(true);
    expect(bag.buyEnchantCard('ench_a')).toBe(false);
    expect(bag.wallet).toEqual({ gold: 0, materials: { ench_a: 2 } });
    const saved = EquipmentBag.fromJSON(bag.toJSON(), REGISTRY);
    saved.enchant(w.uid, 'ench_a');
    expect(() => saved.enchant(w.uid, 'ench_a')).toThrow('已附魔');
    expect(saved.wallet.materials.ench_a).toBe(1);
  });

  it('附魔：覆盖旧附魔，面板随附魔变化', () => {
    const bag = EquipmentBag.create(REGISTRY);
    const w = bag.add('t_weapon_pink60');
    bag.equipFromBag(w.uid);
    bag.addMaterial('ench_a', 1);
    bag.addMaterial('ench_fire', 1);
    bag.enchant(w.uid, 'ench_a');
    expect(bag.loadoutResult().layer.str).toBe(50);
    bag.enchant(w.uid, 'ench_fire');
    expect(bag.loadoutResult().layer.str).toBe(20);
    expect(bag.loadoutResult().weaponElement).toBe('fire');
    bag.removeEnchant(w.uid);
    expect(bag.loadoutResult().weaponElement).toBeUndefined();
  });

  it('loadoutResult 按 loadout 身份缓存，穿脱后重新汇总', () => {
    const bag = EquipmentBag.create(REGISTRY);
    const r0 = bag.loadoutResult();
    expect(bag.loadoutResult()).toBe(r0);
    bag.equipFromBag(bag.add('t_weapon_pink60').uid);
    expect(bag.loadoutResult()).not.toBe(r0);
  });

  it('setEquippedPlus：测试补给一身 +N，区分强化 / 增幅，跳过称号与背包，夹紧范围且不扣费', () => {
    const bag = EquipmentBag.create(REGISTRY, {}, rich());
    const walletBefore = { gold: bag.wallet.gold, materials: { ...bag.wallet.materials } };
    const weapon = bag.add('t_weapon_pink60', { enhance: 11 });
    const top = bag.add('t_top_purple55', { redStat: 'str', amplify: 3 });
    const title = bag.add('t_title');
    const spare = bag.add('t_weapon_blue60');
    bag.equipFromBag(weapon.uid);
    bag.equipFromBag(top.uid);
    bag.equipFromBag(title.uid);

    expect(bag.setEquippedPlus(15)).toEqual([
      { slot: 'weapon', uid: weapon.uid, field: 'enhance', from: 11, to: 15 },
      { slot: 'top', uid: top.uid, field: 'amplify', from: 3, to: 15 },
    ]);
    expect(bag.loadout.weapon).toMatchObject({ uid: weapon.uid, enhance: 15, amplify: 0 });
    expect(bag.loadout.top).toMatchObject({ uid: top.uid, redStat: 'str', amplify: 15, enhance: 0 });
    expect(bag.loadout.title).toBe(title);
    expect(bag.find(spare.uid)).toBe(spare);
    expect(bag.wallet).toEqual(walletBefore);

    expect(bag.setEquippedPlus(15)).toEqual([]);
    expect(bag.setEquippedPlus(99)).toEqual([
      { slot: 'weapon', uid: weapon.uid, field: 'enhance', from: 15, to: 25 },
      { slot: 'top', uid: top.uid, field: 'amplify', from: 15, to: 25 },
    ]);
    expect(bag.loadout.weapon).toMatchObject({ uid: weapon.uid, enhance: 25, amplify: 0 });
    expect(bag.loadout.top).toMatchObject({ uid: top.uid, redStat: 'str', amplify: 25, enhance: 0 });
    expect(bag.setEquippedPlus(99)).toEqual([]);
    expect(bag.setEquippedPlus(-4)).toEqual([
      { slot: 'weapon', uid: weapon.uid, field: 'enhance', from: 25, to: 0 },
      { slot: 'top', uid: top.uid, field: 'amplify', from: 25, to: 0 },
    ]);
    expect(bag.loadout.weapon?.enhance).toBe(0);
    expect(bag.loadout.top).toMatchObject({ redStat: 'str', amplify: 0 });
  });
});

describe('金币 / 材料', () => {
  it('addGold / spendGold / addMaterial / spendMaterial', () => {
    const bag = EquipmentBag.create(REGISTRY, {}, { gold: 100, materials: { mat_test: 5 } });
    bag.addGold(50.6);
    expect(bag.wallet.gold).toBe(151);
    expect(bag.spendGold(200)).toBe(false);
    expect(bag.spendGold(51)).toBe(true);
    expect(bag.wallet.gold).toBe(100);
    bag.addMaterial('mat_test', 3);
    expect(bag.wallet.materials.mat_test).toBe(8);
    expect(bag.spendMaterial('mat_test', 10)).toBe(false);
    expect(bag.spendMaterial('mat_test', 8)).toBe(true);
    expect('mat_test' in bag.wallet.materials).toBe(false);
  });
});

describe('存档往返', () => {
  it('toJSON 是纯数据；fromJSON 恢复后行为一致（uid 继续递增、养成结果保留）', () => {
    const bag = EquipmentBag.create(REGISTRY, {}, { gold: 123, materials: { [MATERIAL_LUYAN]: 5 }, uidPrefix: 'c' });
    const w = bag.add('t_weapon_pink60', { enhance: 7 });
    bag.equipFromBag(w.uid);
    bag.add('mat_test', { count: 3 });
    const json = JSON.parse(JSON.stringify(bag.toJSON()));
    expect(json.items[0]).toMatchObject({ itemId: 'mat_test', count: 3 });
    expect(json.loadout.weapon).toMatchObject({ uid: 'c_1', enhance: 7 });
    expect(json).toMatchObject({ gold: 123, materials: { mat_luyan: 5 }, nextUid: 3 });
    const restored = EquipmentBag.fromJSON(json, REGISTRY, {}, 'c');
    expect(restored.find('c_1')).toMatchObject({ itemId: 't_weapon_pink60', enhance: 7 });
    expect(restored.whereIs('c_1')).toBe('weapon');
    expect(restored.add('t_top_blue60').uid).toBe('c_3');
    expect(restored.wallet).toEqual(bag.wallet);
    expect(restored.loadoutResult().layer).toEqual(bag.loadoutResult().layer);
  });
});

describe('真实数据表 + 预设配装', () => {
  it('预设配装都能装配，且换装后面板变化（heroStatsFor）', () => {
    const panels = (Object.keys(LOADOUT_PRESETS) as (keyof typeof LOADOUT_PRESETS)[]).map((name) => heroStatsFor('swordmaster', LOADOUT_PRESETS[name]).physicalAtk);
    expect(panels[0]).toBe(0);
    expect(new Set(panels).size).toBe(panels.length);
    const inherit = heroStatsFor('swordmaster', LOADOUT_PRESETS.inherit65);
    expect(inherit.block.weaponElement).toBe('light');
    expect(inherit.block.equipment.lightStrong).toBe(60);
    const otherverse = heroStatsFor('swordmaster', LOADOUT_PRESETS.otherverse, { skillInfoOf: () => undefined });
    expect(otherverse.block.equipment.antiMagic).toBe(115);
  });

  it('用真实注册表建背包：加一件 65 传承上衣 + 55 紫武 → 穿上后面板变化', () => {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, {}, { uidPrefix: 'real' });
    const bare = heroStatsFor('swordmaster', bag.loadout);
    const top = bag.add('inh_mojie_light_top');
    const weapon = bag.add('wp_wanren');
    bag.equipFromBag(top.uid);
    bag.equipFromBag(weapon.uid);
    const dressed = heroStatsFor('swordmaster', bag.loadout);
    expect(dressed.physicalAtk).toBeGreaterThan(bare.physicalAtk);
    expect(dressed.maxHp).toBeGreaterThan(bare.maxHp);
    expect(dressed.block.weaponElement).toBe('light');
  });
});
