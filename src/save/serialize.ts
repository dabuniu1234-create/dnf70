/**
 * 存档 ⇄ 游戏模型互转 · 纯规则层。
 *
 * - toSaveData()：角色进度（等级 / 面板快照 / 技能 / 技能槽 / 键位 / 通关记录 / 疲劳）+ 背包（EquipmentBag 的 BagState：
 *   背包物品、身上装备、金币、材料、uid 序列）→ SaveData。items[] 实例表 = 所有角色的「身上装备 + 背包物品」去重；
 *   角色 / 背包只存 uid（main-design §7.1 #3）。
 * - bagStateFromSave() / bagFromSave()：SaveData → BagState / EquipmentBag（uid 引用在 normalize 阶段已经保证存在）。
 * - 往返不变：toSaveData(bagFromSave(toSaveData(x))) 与 x 深相等（serialize.test.ts 守护）。
 * - 通关记录 / 疲劳的更新也是这里的纯函数（recordDungeonClear / spendFatigue），UI 只负责调用与写盘。
 */

import type { BagDeps, BagState } from '../sim/equipment/inventory';
import { EquipmentBag } from '../sim/equipment/inventory';
import type { EquipmentRegistry } from '../sim/equipment/registry';
import { EQUIP_SLOTS, type EquipSlot, type ItemInstance } from '../sim/equipment/types';
import type { Keybinds } from '../sim/keybinds';
import { normalizeKeybinds } from '../sim/keybinds';
import type { DungeonDifficulty } from '../sim/dungeon/schema';
import { LEVEL_CAP } from '../sim/stats/types';
import { MAX_FATIGUE } from './normalize';
import {
  DEFAULT_SETTINGS,
  SAVE_SCHEMA_VERSION,
  emptyStats,
  normalizeSlots,
  type CharacterSave,
  type DungeonRecord,
  type SaveData,
  type SaveMeta,
  type SavedSlots,
  type SavedStats,
  type SaveSettings,
} from './schema';

/** 游戏运行时的角色进度（流程层 / 角色模块按这个形状喂给 toSaveData） */
export interface CharacterRuntime {
  readonly id: string;
  readonly classId?: string;
  readonly gender?: CharacterSave['gender'];
  readonly name: string;
  readonly level: number;
  readonly exp: number;
  readonly sp: number;
  readonly tp: number;
  readonly stats: SavedStats;
  readonly skillLevels: Readonly<Record<string, number>>;
  /** EquipmentBag.state / toJSON() */
  readonly bag: BagState;
  readonly dungeonRecords: Readonly<Record<string, DungeonRecord>>;
  readonly fatigue: number;
  readonly slots: SavedSlots;
  readonly keybinds: Keybinds;
  readonly quests?: CharacterSave['quests'];
  readonly wardrobe?: CharacterSave['wardrobe'];
  readonly commandLocks?: CharacterSave['commandLocks'];
  readonly autoFire?: CharacterSave['autoFire'];
}

export interface ToSaveInput {
  readonly characters: readonly CharacterRuntime[];
  readonly settings?: Partial<SaveSettings>;
  readonly meta?: Partial<SaveMeta>;
  readonly legacy?: Record<string, unknown>;
}

export interface ToSaveResult {
  readonly data: SaveData;
  /** 被丢弃的重复实例 uid（同一个 uid 被两个角色 / 两处引用；保留先出现的） */
  readonly droppedUids: readonly string[];
}

/** 背包 uid 前缀约定（与 src/ui/inventory-data.ts 的 createStarterBag 一致：`bag_<角色 id>_<序号>`） */
export function bagUidPrefix(characterId: string): string {
  return `bag_${characterId}`;
}

/** 实例的存档形态：去掉值为 undefined 的可选字段（与 JSON 往返后的形状一致，便于比对 / 减小体积） */
function cleanInstance(instance: ItemInstance): ItemInstance {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(instance)) if (value !== undefined) out[key] = value;
  return Object.freeze(out) as unknown as ItemInstance;
}

export function toSaveData(input: ToSaveInput): SaveData {
  return toSaveDataDetailed(input).data;
}

export function toSaveDataDetailed(input: ToSaveInput): ToSaveResult {
  const items: ItemInstance[] = [];
  const seen = new Set<string>();
  const dropped: string[] = [];
  const add = (instance: ItemInstance | undefined): string | undefined => {
    if (!instance) return undefined;
    if (seen.has(instance.uid)) {
      if (!dropped.includes(instance.uid)) dropped.push(instance.uid);
    } else {
      seen.add(instance.uid);
      items.push(cleanInstance(instance));
    }
    return instance.uid;
  };
  const characters: CharacterSave[] = input.characters.map((runtime): CharacterSave => {
    const equipment: Partial<Record<EquipSlot, string>> = {};
    for (const slot of EQUIP_SLOTS) {
      const uid = add(runtime.bag.loadout[slot]);
      if (uid) equipment[slot] = uid;
    }
    const inventory: string[] = [];
    for (const item of runtime.bag.items) {
      const uid = add(item);
      if (uid) inventory.push(uid);
    }
    return {
      id: runtime.id,
      ...(runtime.gender ? { gender: runtime.gender } : {}),
      classId: runtime.classId ?? runtime.id,
      name: runtime.name,
      level: clampLevel(runtime.level),
      exp: nonNegInt(runtime.exp),
      sp: nonNegInt(runtime.sp),
      tp: nonNegInt(runtime.tp),
      stats: { ...emptyStats(), ...runtime.stats },
      skillLevels: { ...runtime.skillLevels },
      equipment,
      inventory,
      gold: nonNegInt(runtime.bag.gold),
      materials: { ...runtime.bag.materials },
      dungeonRecords: cloneRecords(runtime.dungeonRecords),
      fatigue: Math.min(MAX_FATIGUE, nonNegInt(runtime.fatigue)),
      slots: normalizeSlots(runtime.slots),
      keybinds: normalizeKeybinds(runtime.keybinds),
      nextUid: Math.max(1, nonNegInt(runtime.bag.nextUid)),
      ...(runtime.quests && { quests: runtime.quests }),
      ...(runtime.wardrobe && { wardrobe: runtime.wardrobe }),
      ...(runtime.commandLocks && { commandLocks: runtime.commandLocks }),
      ...(runtime.autoFire && { autoFire: runtime.autoFire }),
    };
  });
  const meta: SaveMeta = { createdAt: 0, lastSavedAt: 0, playTimeSeconds: 0, ...(input.meta ?? {}) };
  return {
    data: {
      schemaVersion: SAVE_SCHEMA_VERSION,
      characters,
      items,
      settings: { ...DEFAULT_SETTINGS, ...(input.settings ?? {}) },
      meta,
      ...(input.legacy && Object.keys(input.legacy).length > 0 ? { _legacy: { ...input.legacy } } : {}),
    },
    droppedUids: dropped,
  };
}

/** SaveData → 某角色的 BagState（没有这个角色 = undefined；实例引用由 normalize 保证存在，防御性跳过悬空） */
export function bagStateFromSave(data: SaveData, characterId: string): BagState | undefined {
  const character = data.characters.find((entry) => entry.id === characterId);
  if (!character) return undefined;
  const byUid = new Map(data.items.map((item) => [item.uid, item] as const));
  const loadout: Partial<Record<EquipSlot, ItemInstance>> = {};
  for (const slot of EQUIP_SLOTS) {
    const uid = character.equipment[slot];
    const instance = uid ? byUid.get(uid) : undefined;
    if (instance) loadout[slot] = instance;
  }
  return {
    items: character.inventory.flatMap((uid) => {
      const instance = byUid.get(uid);
      return instance ? [instance] : [];
    }),
    loadout,
    gold: character.gold,
    materials: { ...character.materials },
    nextUid: character.nextUid,
  };
}

/** SaveData → 某角色的 EquipmentBag（uid 前缀 = bag_<角色 id>，之后新增的实例不会与已有 uid 撞号） */
export function bagFromSave(data: SaveData, characterId: string, registry: EquipmentRegistry, deps: BagDeps = {}): EquipmentBag | undefined {
  const state = bagStateFromSave(data, characterId);
  return state ? EquipmentBag.fromJSON(state, registry, deps, bagUidPrefix(characterId)) : undefined;
}

/** SaveData → 角色进度（不含背包：背包用 bagFromSave 另取，面板由装备重算） */
export function characterProgressFromSave(data: SaveData, characterId: string): Omit<CharacterSave, 'equipment' | 'inventory' | 'gold' | 'materials' | 'nextUid'> | undefined {
  const character = data.characters.find((entry) => entry.id === characterId);
  if (!character) return undefined;
  const { equipment: _equipment, inventory: _inventory, gold: _gold, materials: _materials, nextUid: _nextUid, ...progress } = character;
  return { ...progress, stats: { ...character.stats }, skillLevels: { ...character.skillLevels }, dungeonRecords: cloneRecords(character.dungeonRecords), slots: [...character.slots], keybinds: character.keybinds };
}

/** SaveData → CharacterRuntime（给 toSaveData 的输入形状；配合 bagStateFromSave） */
export function characterRuntimeFromSave(data: SaveData, characterId: string): CharacterRuntime | undefined {
  const progress = characterProgressFromSave(data, characterId);
  const bag = bagStateFromSave(data, characterId);
  if (!progress || !bag) return undefined;
  return { ...progress, bag };
}

// ---------------------------------------------------------------------------
// 新建
// ---------------------------------------------------------------------------

export interface NewCharacterSpec {
  readonly id: string;
  readonly classId?: string;
  readonly gender?: CharacterSave['gender'];
  readonly name?: string;
  /** 初始背包（缺省空背包：0 金币 / 无物品）；给演示配装时传 createStarterBag 的 state */
  readonly bag?: BagState;
  readonly slots?: SavedSlots;
  readonly keybinds?: Keybinds;
  readonly stats?: Partial<SavedStats>;
  readonly skillLevels?: Readonly<Record<string, number>>;
  readonly level?: number;
  readonly fatigue?: number;
}

export function createNewSaveData(specs: readonly NewCharacterSpec[], now = 0, settings?: Partial<SaveSettings>): SaveData {
  return toSaveData({
    characters: specs.map((spec) => ({
      id: spec.id,
      gender: spec.gender,
      classId: spec.classId,
      name: spec.name ?? spec.id,
      level: spec.level ?? LEVEL_CAP,
      exp: 0,
      sp: 0,
      tp: 0,
      stats: { ...emptyStats(), ...(spec.stats ?? {}) },
      skillLevels: spec.skillLevels ?? {},
      bag: spec.bag ?? { items: [], loadout: {}, gold: 0, materials: {}, nextUid: 1 },
      dungeonRecords: {},
      fatigue: spec.fatigue ?? MAX_FATIGUE,
      slots: spec.slots ?? [],
      keybinds: spec.keybinds ?? normalizeKeybinds({}),
    })),
    settings,
    meta: { createdAt: now, lastSavedAt: now, playTimeSeconds: 0 },
  });
}

/** 把一个角色的最新进度写回存档（替换该角色记录；实例表里只被它旧记录引用的实例移除、新引用的实例加入） */
export function upsertCharacter(data: SaveData, runtime: CharacterRuntime): SaveData {
  const next = toSaveDataDetailed({ characters: [runtime], meta: data.meta, settings: data.settings, legacy: data._legacy }).data;
  const incoming = new Map(next.items.map((item) => [item.uid, item] as const));
  const others = data.characters.filter((character) => character.id !== runtime.id);
  const stillReferenced = new Set<string>();
  for (const character of others) {
    for (const uid of Object.values(character.equipment)) if (uid) stillReferenced.add(uid);
    for (const uid of character.inventory) stillReferenced.add(uid);
  }
  const previous = data.characters.find((character) => character.id === runtime.id);
  const previouslyReferenced = new Set<string>();
  if (previous) {
    for (const uid of Object.values(previous.equipment)) if (uid) previouslyReferenced.add(uid);
    for (const uid of previous.inventory) previouslyReferenced.add(uid);
  }
  // 物品实例表：保留「别的角色引用的」与「没人引用的孤儿」，换成本角色的新实例集合
  const items = data.items.filter((item) => !previouslyReferenced.has(item.uid) || stillReferenced.has(item.uid));
  for (const item of next.items) {
    const index = items.findIndex((entry) => entry.uid === item.uid);
    if (index >= 0) items[index] = incoming.get(item.uid)!;
    else items.push(incoming.get(item.uid)!);
  }
  const character = next.characters[0]!;
  // 已有的角色原位替换，新角色追加到末尾（保持选角顺序）
  const index = data.characters.findIndex((entry) => entry.id === runtime.id);
  const characters = [...data.characters];
  if (index >= 0) characters[index] = character;
  else characters.push(character);
  return { ...data, characters, items };
}

// ---------------------------------------------------------------------------
// 通关记录 / 疲劳
// ---------------------------------------------------------------------------

export function emptyDungeonRecord(): DungeonRecord {
  return { clearCount: 0, bestTimeTicks: 0, difficultiesCleared: [] };
}

/** 一次地下城尝试写进通关记录：通关 → clearCount +1、刷新最快用时、记下难度档；失败 / 中途退出只保留原记录 */
export function recordDungeonAttempt(record: DungeonRecord | undefined, input: { readonly difficulty: DungeonDifficulty; readonly ticks: number; readonly cleared: boolean }): DungeonRecord {
  const base: DungeonRecord = record ? cloneRecord(record) : emptyDungeonRecord();
  if (!input.cleared) return base;
  const ticks = nonNegInt(input.ticks);
  return {
    clearCount: base.clearCount + 1,
    bestTimeTicks: base.bestTimeTicks > 0 ? Math.min(base.bestTimeTicks, ticks) : ticks,
    difficultiesCleared: base.difficultiesCleared.includes(input.difficulty) ? [...base.difficultiesCleared] : [...base.difficultiesCleared, input.difficulty],
  };
}

/** 通关（recordDungeonAttempt 的快捷方式） */
export function recordDungeonClear(record: DungeonRecord | undefined, input: { readonly difficulty: DungeonDifficulty; readonly ticks: number }): DungeonRecord {
  return recordDungeonAttempt(record, { ...input, cleared: true });
}

/** 进本扣疲劳（不低于 0）；返回新值 */
export function spendFatigue(fatigue: number, cost: number): number {
  return Math.max(0, nonNegInt(fatigue) - Math.max(0, nonNegInt(cost)));
}

// ---------------------------------------------------------------------------
// 内部
// ---------------------------------------------------------------------------

function nonNegInt(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function clampLevel(value: number): number {
  return Math.min(LEVEL_CAP, Math.max(1, nonNegInt(value)));
}

function cloneRecord(record: DungeonRecord): DungeonRecord {
  return { clearCount: record.clearCount, bestTimeTicks: record.bestTimeTicks, difficultiesCleared: [...record.difficultiesCleared] };
}

function cloneRecords(records: Readonly<Record<string, DungeonRecord>>): Record<string, DungeonRecord> {
  const out: Record<string, DungeonRecord> = {};
  for (const [dungeonId, record] of Object.entries(records)) out[dungeonId] = cloneRecord(record);
  return out;
}
