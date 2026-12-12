import type { ItemDef } from '../../sim/equipment';

// 沿用现有辅助装备与首饰槽，商店价格统一由 buyPrice 按品级计算。
function specialty(id: string, name: string, slot: 'support' | 'ring' | 'bracelet' | 'necklace', layer: ItemDef['layer']): ItemDef {
  return {
    id, name, slot, layer, category: 'equipment', rarity: 'purple', level: 60,
    confidence: 'design', source: '城镇专卖装备，参照 60 级蓝辅助装备与首饰', stub: true,
  };
}

export const EMBLEMS = [
  specialty('badge_ember', '赤焰徽章', 'support', { str: 25, independent: 30 }),
  specialty('badge_tide', '潮汐徽章', 'support', { int: 25, independent: 30 }),
  specialty('badge_oak', '青藤徽章', 'support', { vit: 25, hp: 300 }),
  specialty('badge_moon', '月辉徽章', 'support', { spr: 25, mp: 300 }),
  specialty('badge_sun', '旭日徽章', 'support', { str: 15, int: 15, independent: 40 }),
  specialty('badge_dusk', '暮光徽章', 'support', { vit: 15, spr: 15, hp: 150, mp: 150 }),
] as const;

export const MAGIC_JEWELRY = [
  specialty('jewel_flame_ring', '焰心指环', 'ring', { str: 18, fireStrong: 6 }),
  specialty('jewel_frost_ring', '霜花指环', 'ring', { int: 18, iceStrong: 6 }),
  specialty('jewel_sun_neck', '晨曦吊坠', 'necklace', { int: 15, lightStrong: 6 }),
  specialty('jewel_dusk_neck', '夜幕吊坠', 'necklace', { str: 15, darkStrong: 6 }),
  specialty('jewel_oak_band', '森语手镯', 'bracelet', { vit: 18, hp: 300 }),
  specialty('jewel_tide_band', '澄海手镯', 'bracelet', { spr: 18, mp: 300 }),
] as const;
