/**
 * 穿戴 / 套装 / 技能修改器 · 纯规则层（docs/design/70/equipment.md §1 / §8、formulas §2.3）。
 *
 * - Loadout：13 个部位 → ItemInstance；equip / unequip 返回新的 Loadout（不可变，便于存档快照）；
 * - computeLoadout()：逐件汇总装备层 StatLayer（基础 + 强化无视 + 增幅红字 / 无视 / 非武器物防 + 附魔）→ 套装件数 → 达阈值的套装效果
 *   （数值被动进层；技能修改进 contributions；技能等级进 skillLevels；特效只记录）→ 武器属性；
 * - weaponAmplifyOf()：武器部位实例的增幅等级（最终伤害的增幅乘区只读它，由出生方传给 CombatEntity.weaponAmplify）；
 * - applyLoadout()：把装备层与武器属性写回 StatBlock（基础层不动），面板由 computePanel 重算；
 * - skillModifiersFor()：某技能（含 '*'）的修改 → SkillModifiers；同一技能的攻击 +% 乘算合并（§2.3），
 *   「CD −Ns」与「多段 +N」按技能基础 CD / 段数换算成百分比（先减固定秒再乘百分比）。
 */

import { addLayers, withLayer, withWeaponElement } from '../stats/block';
import type { Element, StatBlock, StatLayer } from '../stats/types';
import { combinePercentRegions } from '../stats/damage';
import { getItem, type EquipmentRegistry } from './registry';
import { AMPLIFY_MAX, AMPLIFY_PDEF_PER_LEVEL, amplifyIgnoreAtk, amplifyRedValue } from './amplify';
import { enchantLayer, weaponElementOf } from './enchant';
import { enhanceIgnoreAtk } from './enhance';
import { RED_STAT_KEY } from './registry';
import { SLOT_FAMILY } from './types';
import type { EquipSlot, ItemDef, ItemInstance, Loadout, SetEffect, SkillModSpec, SlotFamily, SpecialEffect } from './types';

export interface SkillInfo {
  /** 技能基础冷却 tick（60Hz） */
  cooldownTicks: number;
  /** 技能基础段数 */
  hits: number;
}

export interface LoadoutDeps {
  registry: EquipmentRegistry;
  /** 技能基础信息（换算「CD −Ns」「多段 +N」用）；缺省时这两类修改不进 SkillModifiers（仍可在 contributions 里看到） */
  skillInfoOf?: (skillId: string) => SkillInfo | undefined;
}

export interface SkillContribution {
  readonly skillId: string | '*';
  readonly mod: SkillModSpec;
  /** 来源（物品 id / 套装 id@阈值） */
  readonly source: string;
}

export interface EquippedItem {
  readonly slot: EquipSlot;
  readonly instance: ItemInstance;
  readonly def: ItemDef;
}

export interface LoadoutResult {
  /** 装备层（给 StatBlock.equipment） */
  readonly layer: StatLayer;
  readonly weaponElement: Element | undefined;
  readonly items: readonly EquippedItem[];
  readonly setCounts: Readonly<Record<string, number>>;
  readonly activeThresholds: readonly { setId: string; threshold: number }[];
  readonly contributions: readonly SkillContribution[];
  readonly skillLevels: Readonly<Record<string, number>>;
  readonly specials: readonly { source: string; effect: SpecialEffect }[];
}

export interface SkillModifiersLike {
  damagePct: number;
  cooldownPct: number;
  mpPct: number;
  hitsPct: number;
  rangePct: number;
  hitstopPct: number;
}

export const NO_SKILL_MODS: SkillModifiersLike = Object.freeze({ damagePct: 0, cooldownPct: 0, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 });

// ---------- 单件 ----------

/** 一件实例的全部属性：基础 + 强化无视 + 增幅红字 / 无视（非武器部位再加物防）+ 附魔 */
export function itemLayer(instance: ItemInstance, def: ItemDef, registry: EquipmentRegistry): StatLayer {
  const parts: StatLayer[] = [def.layer];
  if (instance.enhance > 0) parts.push({ ignoreAtk: enhanceIgnoreAtk(instance.enhance) });
  if (instance.redStat && instance.amplify > 0) {
    const level = instance.amplify;
    const red: StatLayer = {
      [RED_STAT_KEY[instance.redStat]]: amplifyRedValue(level, def.rarity),
      ignoreAtk: amplifyIgnoreAtk(level),
      // 非武器部位增幅只加防御（每级 +200 物防，※ 设计值）；伤害乘区只看武器（weaponAmplifyOf）
      ...(def.slot !== 'weapon' ? { pdef: AMPLIFY_PDEF_PER_LEVEL * level } : {}),
    };
    parts.push(red);
  }
  const enchant = enchantLayer(instance, registry);
  if (Object.keys(enchant).length > 0) parts.push(enchant);
  return addLayers(...parts);
}

/**
 * 武器部位进伤害乘区的等级（给 weaponAmplify 用）：读 slot 'weapon' 的实例，取「强化等级」与「红字增幅等级」里较大的一个，
 * 夹在 0..AMPLIFY_MAX。强化与增幅同口径（用户 2026-12-11「把强化做得和增幅一样」；此前只有带红字的增幅进乘区，
 * 强化只加无视防御，在写死的 70 级模板面板下对伤害没有任何影响）。没有武器 / 武器槽里不是武器模板 = 0；
 * 没红字的增幅等级不认。非武器部位的强化 / 增幅不进伤害。
 */
export function weaponAmplifyOf(loadout: Loadout, registry: EquipmentRegistry): number {
  const weapon = loadout.weapon;
  if (!weapon) return 0;
  const def = getItem(registry, weapon.itemId);
  if (def.slot !== 'weapon') return 0;
  const amplify = weapon.redStat ? weapon.amplify : 0;
  return Math.max(0, Math.min(AMPLIFY_MAX, Math.floor(Math.max(weapon.enhance, amplify))));
}

/** 能否穿到该部位 */
export function canEquip(_instance: ItemInstance, def: ItemDef, slot: EquipSlot, characterLevel = 70): { ok: boolean; reason?: string } {
  if (def.category !== 'equipment' || !def.slot) return { ok: false, reason: '该物品不是装备' };
  if (SLOT_FAMILY[slot] !== def.slot) return { ok: false, reason: `「${def.name}」不能穿在${slot}部位` };
  if (def.level > characterLevel) return { ok: false, reason: `需要等级 ${def.level}` };
  return { ok: true };
}

export function equip(loadout: Loadout, instance: ItemInstance, def: ItemDef, slot: EquipSlot, characterLevel = 70): { loadout: Loadout; replaced: ItemInstance | undefined } {
  const check = canEquip(instance, def, slot, characterLevel);
  if (!check.ok) throw new Error(check.reason);
  return { loadout: Object.freeze({ ...loadout, [slot]: instance }), replaced: loadout[slot] };
}

export function unequip(loadout: Loadout, slot: EquipSlot): { loadout: Loadout; removed: ItemInstance | undefined } {
  const removed = loadout[slot];
  if (!removed) return { loadout, removed: undefined };
  const next: Partial<Record<EquipSlot, ItemInstance>> = { ...loadout };
  delete next[slot];
  return { loadout: Object.freeze(next), removed };
}

// ---------- 套装 ----------

/** 各套装件数（同部位只算一件；按 SetDef.slots 计数） */
export function countSets(items: readonly EquippedItem[], registry: EquipmentRegistry): Record<string, number> {
  const bySet = new Map<string, Set<SlotFamily>>();
  for (const { def, slot } of items) {
    if (!def.setId) continue;
    const set = registry.sets.get(def.setId);
    if (!set) continue;
    const family = SLOT_FAMILY[slot];
    if (!set.slots.includes(family)) continue;
    const slots = bySet.get(def.setId) ?? new Set<SlotFamily>();
    slots.add(family);
    bySet.set(def.setId, slots);
  }
  const out: Record<string, number> = {};
  for (const [setId, slots] of bySet) out[setId] = slots.size;
  return out;
}

/** 已达阈值的套装效果（按阈值升序） */
export function activeSetEffects(setId: string, count: number, registry: EquipmentRegistry): { threshold: number; effects: readonly SetEffect[] }[] {
  const set = registry.sets.get(setId);
  if (!set) return [];
  const thresholds = Object.keys(set.effects)
    .map(Number)
    .filter((threshold) => threshold > 0 && count >= threshold)
    .sort((a, b) => a - b);
  return thresholds.map((threshold) => ({ threshold, effects: set.effects[threshold] ?? [] }));
}

// ---------- 汇总 ----------

export function computeLoadout(loadout: Loadout, deps: LoadoutDeps): LoadoutResult {
  const { registry } = deps;
  const items: EquippedItem[] = [];
  for (const slot of Object.keys(loadout) as EquipSlot[]) {
    const instance = loadout[slot];
    if (!instance) continue;
    items.push({ slot, instance, def: getItem(registry, instance.itemId) });
  }

  const layerParts: StatLayer[] = [];
  let weaponElement: Element | undefined;
  const itemMods: SkillContribution[] = [];
  const specials: { source: string; effect: SpecialEffect }[] = [];
  for (const item of items) {
    layerParts.push(itemLayer(item.instance, item.def, registry));
    if (item.def.slot === 'weapon') weaponElement = weaponElementOf(item.instance, item.def, registry);
    if (item.def.mods) {
      for (const [skillId, mod] of Object.entries(item.def.mods)) itemMods.push({ skillId, mod, source: item.def.id });
    }
    for (const effect of item.def.specials ?? []) specials.push({ source: item.def.id, effect });
  }

  const setCounts = countSets(items, registry);
  const activeThresholds: { setId: string; threshold: number }[] = [];
  const setMods: SkillContribution[] = [];
  const skillLevels: Record<string, number> = {};
  for (const [setId, count] of Object.entries(setCounts)) {
    for (const { threshold, effects } of activeSetEffects(setId, count, registry)) {
      activeThresholds.push({ setId, threshold });
      for (const effect of effects) {
        if (effect.kind === 'stat') layerParts.push(effect.layer);
        else if (effect.kind === 'skill') setMods.push({ skillId: effect.skillId, mod: effect.mod, source: `${setId}@${threshold}` });
        else if (effect.kind === 'skillLevel') skillLevels[effect.skillId] = (skillLevels[effect.skillId] ?? 0) + effect.add;
        else specials.push({ source: `${setId}@${threshold}`, effect: { id: effect.id, text: effect.text } });
      }
    }
  }

  return Object.freeze({
    layer: addLayers(...layerParts),
    weaponElement,
    items: Object.freeze(items),
    setCounts: Object.freeze(setCounts),
    activeThresholds: Object.freeze(activeThresholds),
    contributions: Object.freeze([...itemMods, ...setMods]),
    skillLevels: Object.freeze(skillLevels),
    specials: Object.freeze(specials),
  });
}

/** 把装备层与武器属性写回 StatBlock（基础层与 buff 层不动） */
export function applyLoadout(block: StatBlock, result: LoadoutResult): StatBlock {
  return withWeaponElement(withLayer(block, 'equipment', result.layer), result.weaponElement);
}

/** 某技能的修改（含 '*'），按需按持有 buff 过滤；需要技能基础信息时用 deps.skillInfoOf 换算 */
export function skillModifiersFor(result: LoadoutResult, skillId: string, deps?: Pick<LoadoutDeps, 'skillInfoOf'>, activeBuffIds?: ReadonlySet<string>): SkillModifiersLike {
  const damageRegions: number[] = [];
  let cooldownPct = 0;
  let cooldownFixedSec = 0;
  let mpPct = 0;
  let hitsAdd = 0;
  let rangePct = 0;
  for (const contribution of result.contributions) {
    if (contribution.skillId !== '*' && contribution.skillId !== skillId) continue;
    const mod = contribution.mod;
    if (mod.requiresBuff && activeBuffIds && !activeBuffIds.has(mod.requiresBuff)) continue;
    if (mod.damagePct) damageRegions.push(mod.damagePct);
    if (mod.cooldownPct) cooldownPct += mod.cooldownPct;
    if (mod.cooldownFixedSec) cooldownFixedSec += mod.cooldownFixedSec;
    if (mod.mpPct) mpPct += mod.mpPct;
    if (mod.hitsAdd) hitsAdd += mod.hitsAdd;
    if (mod.rangePct) rangePct += mod.rangePct;
  }
  if (cooldownFixedSec && deps?.skillInfoOf) {
    // 先减固定秒数再乘百分比（formulas §2.3）→ 折算成一个等效百分比
    const info = deps.skillInfoOf(skillId);
    if (info && info.cooldownTicks > 0) {
      const eff = Math.max(0, info.cooldownTicks - cooldownFixedSec * 60) * (1 + cooldownPct / 100);
      cooldownPct = (eff / info.cooldownTicks - 1) * 100;
      cooldownFixedSec = 0;
    }
  }
  let hitsPct = 0;
  if (hitsAdd && deps?.skillInfoOf) {
    const info = deps.skillInfoOf(skillId);
    if (info && info.hits > 0) hitsPct = (hitsAdd / info.hits) * 100;
  }
  return Object.freeze({
    damagePct: combinePercentRegions(...damageRegions),
    cooldownPct,
    mpPct,
    hitsPct,
    rangePct,
    hitstopPct: 0,
  });
}

/** CombatWorld 的 ModifierProvider：读当前 buff 决定「双刀下 …」类条件效果 */
export function createModifierProvider(result: LoadoutResult, deps?: Pick<LoadoutDeps, 'skillInfoOf'>, activeBuffIds?: () => ReadonlySet<string> | undefined): (skillId: string) => SkillModifiersLike {
  return (skillId) => skillModifiersFor(result, skillId, deps, activeBuffIds?.());
}
