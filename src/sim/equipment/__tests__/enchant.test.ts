import { describe, expect, it } from 'vitest';
import { applyEnchant, canEnchant, enchantLayer, removeEnchant, weaponElementOf } from '../enchant';
import { createInstance } from '../registry';
import { EQUIPMENT_REGISTRY } from '../../../data/equipment';
import { ENHANCE_TEST_ITEM, ENHANCE_TEST_RING, ITEMS, MATERIAL_ITEM, REGISTRY, STONE_ITEM, TITLE_ITEM } from './helpers';

/**
 * 附魔 · formulas.md §5：唯一性（覆盖不叠加）、属性攻击（仅武器、覆盖自带）、部位限制（§5.1）、魔法石无附魔。
 */

const weapon = ENHANCE_TEST_ITEM;
const cardA = REGISTRY.enchants.get('ench_a')!; // 力量 +30（武器）
const cardFire = REGISTRY.enchants.get('ench_fire')!; // 火属性攻击（武器）
const cardB = REGISTRY.enchants.get('ench_b')!; // 力量 +38（上衣 / 下装）
const cardRing = REGISTRY.enchants.get('ench_ring')!; // 独立 23（戒指 / 项链）

describe('canEnchant 部位限制', () => {
  it('卡片适用部位才可附', () => {
    expect(canEnchant(createInstance(weapon, 'w'), weapon, cardA).ok).toBe(true);
    expect(canEnchant(createInstance(ENHANCE_TEST_RING, 'r'), ENHANCE_TEST_RING, cardRing).ok).toBe(true);
    expect(canEnchant(createInstance(ENHANCE_TEST_RING, 'r'), ENHANCE_TEST_RING, cardA).ok).toBe(false);
    expect(canEnchant(createInstance(weapon, 'w'), weapon, cardB).reason).toContain('不能附在');
  });

  it('属性攻击只能附在武器上；魔法石 70 版本无附魔；称号不能附魔；材料不是装备', () => {
    expect(canEnchant(createInstance(ITEMS[2]!, 't'), ITEMS[2]!, cardFire).reason).toContain('不能附在');
    // 即使卡片声明了多个部位，属性攻击也只允许武器
    const badCard = { ...cardFire, id: 'ench_bad', slots: ['weapon' as const, 'top' as const] };
    expect(canEnchant(createInstance(ITEMS[2]!, 't'), ITEMS[2]!, badCard).reason).toContain('只能附在武器上');
    expect(canEnchant(createInstance(STONE_ITEM, 's'), STONE_ITEM, cardRing).reason).toContain('魔法石无附魔');
    expect(canEnchant(createInstance(TITLE_ITEM, 's'), TITLE_ITEM, cardA).ok).toBe(false);
    expect(canEnchant(createInstance(MATERIAL_ITEM, 'm'), MATERIAL_ITEM, cardA).ok).toBe(false);
  });

  it('不合法的附魔直接抛错', () => {
    expect(() => applyEnchant(createInstance(ENHANCE_TEST_RING, 'r'), ENHANCE_TEST_RING, cardA)).toThrow();
  });
});

describe('附魔唯一性：覆盖不叠加', () => {
  it('同部位第二次附魔覆盖第一次', () => {
    const first = applyEnchant(createInstance(weapon, 'w'), weapon, cardA);
    expect(first.enchantId).toBe('ench_a');
    expect(enchantLayer(first, REGISTRY)).toEqual({ str: 30 });
    // 再附一张武器卡（火属性攻击）：旧的力量 +30 被覆盖
    const second = applyEnchant(first, weapon, cardFire);
    expect(second.enchantId).toBe('ench_fire');
    expect(enchantLayer(second, REGISTRY)).toEqual({});
  });

  it('无附魔 / 卡片不存在 → 空层；移除附魔清空', () => {
    expect(enchantLayer(createInstance(weapon, 'w'), REGISTRY)).toEqual({});
    expect(enchantLayer(createInstance(weapon, 'w', { enchantId: 'nope' }), REGISTRY)).toEqual({});
    const removed = removeEnchant(createInstance(weapon, 'w', { enchantId: 'ench_a' }));
    expect(removed.enchantId).toBeUndefined();
  });

  it('附魔只改 enchantId，强化等级等字段不变（实例不可变）', () => {
    const base = createInstance(weapon, 'w', { enhance: 12 });
    const next = applyEnchant(base, weapon, cardA);
    expect(next.enhance).toBe(12);
    expect(base.enchantId).toBeUndefined();
  });
});

describe('武器属性：附魔属性攻击 > 武器自带', () => {
  it('光剑自带光；附火属性攻击后变火；无属性武器附魔后获得属性', () => {
    const wanren = EQUIPMENT_REGISTRY.items.get('wp_wanren')!;
    const tulu = EQUIPMENT_REGISTRY.items.get('wp_tulu')!;
    const fire = EQUIPMENT_REGISTRY.enchants.get('ench_weapon_fire')!;
    const ice = EQUIPMENT_REGISTRY.enchants.get('ench_weapon_ice')!;
    expect(weaponElementOf(createInstance(wanren, 'w'), wanren, EQUIPMENT_REGISTRY)).toBe('light');
    expect(weaponElementOf(createInstance(wanren, 'w', { enchantId: fire.id }), wanren, EQUIPMENT_REGISTRY)).toBe('fire');
    expect(weaponElementOf(createInstance(tulu, 'w'), tulu, EQUIPMENT_REGISTRY)).toBeUndefined();
    expect(weaponElementOf(createInstance(tulu, 'w', { enchantId: ice.id }), tulu, EQUIPMENT_REGISTRY)).toBe('ice');
  });

  it('非武器部位永远没有武器属性', () => {
    expect(weaponElementOf(createInstance(ITEMS[2]!, 't'), ITEMS[2]!, REGISTRY)).toBeUndefined();
  });
});
