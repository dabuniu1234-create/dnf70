/**
 * 装备规则层测试共用夹具：独立于 src/data 的小注册表（纯规则测试不依赖数值表）+ 可控 rng。
 */

import { createRegistry, type EquipmentRegistry } from '../registry';
import type { EnchantDef, ItemDef, SetDef } from '../types';
import { createRng, type Rng } from '../../rng';

export const ITEMS: readonly ItemDef[] = [
  { id: 't_weapon_pink60', name: '测试粉武', category: 'equipment', slot: 'weapon', rarity: 'pink', level: 60, layer: { weaponPhys: 500, weaponMag: 450, independent: 300, str: 20 }, source: 'test', confidence: 'design' },
  { id: 't_weapon_blue60', name: '测试蓝武', category: 'equipment', slot: 'weapon', rarity: 'blue', level: 60, layer: { weaponPhys: 400 }, source: 'test', confidence: 'design' },
  { id: 't_top_purple55', name: '测试紫上衣 55', category: 'equipment', slot: 'top', rarity: 'purple', level: 55, layer: { str: 25, hp: 200 }, source: 'test', confidence: 'design' },
  { id: 't_top_purple50', name: '测试紫上衣 50', category: 'equipment', slot: 'top', rarity: 'purple', level: 50, layer: { str: 20 }, source: 'test', confidence: 'design' },
  { id: 't_top_blue60', name: '测试蓝上衣 60', category: 'equipment', slot: 'top', rarity: 'blue', level: 60, layer: { str: 15 }, source: 'test', confidence: 'design' },
  { id: 't_set_top', name: '套·上衣', category: 'equipment', slot: 'top', rarity: 'brave', level: 70, layer: { str: 10 }, setId: 't_set', source: 'test', confidence: 'design' },
  { id: 't_set_shoulder', name: '套·头肩', category: 'equipment', slot: 'shoulder', rarity: 'brave', level: 70, layer: { str: 8 }, setId: 't_set', source: 'test', confidence: 'design' },
  { id: 't_set_bottom', name: '套·下装', category: 'equipment', slot: 'bottom', rarity: 'brave', level: 70, layer: { str: 9 }, setId: 't_set', source: 'test', confidence: 'design' },
  { id: 't_ring_blue60', name: '测试蓝戒指', category: 'equipment', slot: 'ring', rarity: 'blue', level: 60, layer: { hp: 100 }, source: 'test', confidence: 'design' },
  { id: 't_stone_purple65', name: '测试紫魔法石', category: 'equipment', slot: 'stone', rarity: 'purple', level: 65, layer: { independent: 30 }, source: 'test', confidence: 'design' },
  { id: 't_title', name: '测试称号', category: 'equipment', slot: 'title', rarity: 'purple', level: 60, layer: { str: 5 }, source: 'test', confidence: 'design' },
  { id: 'mat_test', name: '测试材料', category: 'material', slot: undefined, rarity: 'white', level: 0, layer: {}, maxStack: 10, source: 'test', confidence: 'design' },
];

export const SETS: readonly SetDef[] = [
  {
    id: 't_set',
    name: '测试套',
    slots: ['top', 'shoulder', 'bottom'],
    effects: {
      2: [
        { kind: 'stat', layer: { str: 10 } },
        { kind: 'skill', skillId: 'sk_a', mod: { damagePct: 20 } },
      ],
      3: [
        { kind: 'skill', skillId: 'sk_a', mod: { cooldownPct: -30 } },
        { kind: 'skill', skillId: 'sk_b', mod: { hitsAdd: 1, requiresBuff: 'buff_x' } },
        { kind: 'skillLevel', skillId: 'sk_a', add: 1 },
      ],
    },
    source: 'test',
    confidence: 'design',
  },
];

export const ENCHANTS: readonly EnchantDef[] = [
  { id: 'ench_a', name: '力量 +30', slots: ['weapon'], tier: 30, layer: { str: 30 }, source: 'test', confidence: 'design' },
  { id: 'ench_b', name: '力量 +38', slots: ['top', 'bottom'], tier: 38, layer: { str: 38 }, source: 'test', confidence: 'design' },
  { id: 'ench_fire', name: '火属性攻击', slots: ['weapon'], tier: 1, layer: {}, elementAttack: 'fire', source: 'test', confidence: 'design' },
  { id: 'ench_ring', name: '戒指独立', slots: ['ring', 'necklace'], tier: 23, layer: { independent: 23 }, source: 'test', confidence: 'design' },
];

export const REGISTRY: EquipmentRegistry = createRegistry(ITEMS, SETS, ENCHANTS);

/** 强化 / 增幅规则测试用的模板：60 粉武器（ITEMS[0]）、60 蓝戒指（ITEMS[8]） */
export const ENHANCE_TEST_ITEM: ItemDef = ITEMS[0]!;
export const ENHANCE_TEST_RING: ItemDef = ITEMS[8]!;
/** 紫魔法石 / 紫称号 / 材料（不可附魔、不可带红字等反例） */
export const STONE_ITEM: ItemDef = ITEMS[9]!;
export const TITLE_ITEM: ItemDef = ITEMS[10]!;
export const MATERIAL_ITEM: ItemDef = ITEMS[11]!;

export const SKILL_INFO = {
  sk_a: { cooldownTicks: 600, hits: 5 },
  sk_b: { cooldownTicks: 300, hits: 2 },
};

/** 必成 / 必败的 rng */
export function rigged(success: boolean): Rng {
  const base = createRng(1);
  return { ...base, chance: () => success };
}

/** 可记录 chance 调用次数的 rng（校验成功率参数） */
function tracingRng(values: readonly boolean[]): { rng: Rng; seen: number[] } {
  const base = createRng(1);
  const seen: number[] = [];
  let i = 0;
  return {
    seen,
    rng: { ...base, chance: (p) => { seen.push(p); const v = values[Math.min(i++, values.length - 1)]; return v ?? false; } },
  };
}

export { tracingRng };
