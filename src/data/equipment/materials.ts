/**
 * 材料与杂项物品 · 数据表（main-design §7.1.9：无色小晶块 / 炉岩碳 / 矛盾的结晶体）。
 * 炉岩碳用于强化（formulas §3.4），矛盾的结晶体用于增幅（§4.1）；材料 id 被存档引用，永不改。
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）。
 */

import type { ItemDef } from '../../sim/equipment/types';

export const MATERIAL = Object.freeze({
  /** 无色小晶块（技能消耗 ※ 一期未建模） */
  wuse: 'mat_wuse',
  /** 炉岩碳（凯丽强化） */
  luyan: 'mat_luyan',
  /** 矛盾的结晶体（克伦特增幅；分解红字装备获得） */
  maodun: 'mat_maodun',
  luck: 'mat_enhance_luck',
  /** 在强化失败会降级时消耗。 */
  enhanceGuard: 'mat_enhance_guard',
});

export const MATERIALS: readonly ItemDef[] = [
  { id: MATERIAL.luck, name: '强化幸运符', category: 'material', slot: undefined, rarity: 'purple', level: 0, layer: {}, maxStack: 999, source: '冒险家启程免费礼包', confidence: 'design' },
  ...(['hp_potion', 'mp_potion'] as const).map((id): ItemDef => ({
    id, name: id === 'hp_potion' ? '生命药剂' : '魔力药剂', category: 'material', rarity: 'white',
    level: 1, slot: undefined, layer: {}, maxStack: 99, source: '新手补给', confidence: 'design',
  })),
  { id: MATERIAL.wuse, name: '无色小晶块', category: 'material', slot: undefined, rarity: 'white', level: 0, layer: {}, maxStack: 999, source: 'main-design §7.1', confidence: 'high' },
  { id: MATERIAL.luyan, name: '炉岩碳', category: 'material', slot: undefined, rarity: 'white', level: 0, layer: {}, maxStack: 999, source: 'formulas §3.4（S22 中）', confidence: 'mid' },
  { id: MATERIAL.maodun, name: '矛盾的结晶体', category: 'material', slot: undefined, rarity: 'blue', level: 0, layer: {}, maxStack: 999, source: 'formulas §4.1（S22 中）', confidence: 'mid' },
  { id: MATERIAL.enhanceGuard, name: '装备强化保护券', category: 'material', slot: undefined, rarity: 'pink', level: 0, layer: {}, maxStack: 99, source: '商城 / 强化保护设计', confidence: 'design' },
];
