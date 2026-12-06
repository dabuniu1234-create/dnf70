/**
 * 附魔 · 纯规则层（docs/design/70/formulas.md §5）。
 *
 * - 唯一性：每个部位最多 1 条附魔，新附魔覆盖旧附魔，不叠加（常识，高）；
 * - 属性攻击（仅武器）：覆盖武器自带属性，普通攻击与无属性技能变为该属性（S02 高）；
 * - 力量 / 智力直接进面板、受 (1 + STR/250) 放大；独立直接进独立（§5）；
 * - 可附魔部位与档位见 §5.1（数据表 src/data/equipment/enchants.ts）；魔法石 70 版本无附魔。
 */

import { lookupEnchant, withInstance, type EquipmentRegistry } from './registry';
import type { StatLayer } from '../stats/types';
import { ENCHANTABLE_SLOTS } from './types';
import type { Element, EnchantDef, ItemDef, ItemInstance } from './types';

/** 能否附魔：装备部位可附魔、卡片适用该部位 */
export function canEnchant(_instance: ItemInstance, def: ItemDef, card: EnchantDef): { ok: boolean; reason?: string } {
  if (def.category !== 'equipment' || !def.slot) return { ok: false, reason: '该物品不能附魔' };
  if (!ENCHANTABLE_SLOTS.includes(def.slot)) return { ok: false, reason: `${def.slot === 'stone' ? '70 版本魔法石无附魔' : '该部位不能附魔'}` };
  if (!card.slots.includes(def.slot)) return { ok: false, reason: `「${card.name}」不能附在${def.slot === 'support' ? '辅助装备' : '该部位'}上` };
  if (card.elementAttack && def.slot !== 'weapon') return { ok: false, reason: '属性攻击只能附在武器上' };
  return { ok: true };
}

/** 附魔（覆盖旧附魔） */
export function applyEnchant(instance: ItemInstance, def: ItemDef, card: EnchantDef): ItemInstance {
  const check = canEnchant(instance, def, card);
  if (!check.ok) throw new Error(check.reason);
  return withInstance(instance, { enchantId: card.id });
}

export function removeEnchant(instance: ItemInstance): ItemInstance {
  return withInstance(instance, { enchantId: undefined });
}

/** 附魔提供的属性层（无附魔 / 卡片不存在 → 空） */
export function enchantLayer(instance: ItemInstance, registry: EquipmentRegistry): StatLayer {
  const card = lookupEnchant(registry, instance.enchantId);
  return card ? card.layer : {};
}

/** 武器的生效属性：附魔属性攻击 > 武器自带（§5） */
export function weaponElementOf(instance: ItemInstance, def: ItemDef, registry: EquipmentRegistry): Element | undefined {
  if (def.slot !== 'weapon') return undefined;
  const card = lookupEnchant(registry, instance.enchantId);
  return card?.elementAttack ?? def.weaponElement;
}
