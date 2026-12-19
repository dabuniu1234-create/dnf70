/**
 * 存档修补（normalize）· 纯规则层。读档入口永远先走这里，永不抛错。
 *
 * 规则（docs/COORDINATION.md「max 验收口径 · t19」+ main-design §7.4）：
 * - 逐字段 normalize：缺字段 / 类型不对 → 补默认值并记一条 warning；数值取非负整数；
 * - 引用完整性：装备 / 背包引用的 uid 必须在 items[] 里，悬空引用删掉（warning）；
 *   同一实例被两个角色 / 同时在装备栏与背包里 → 保留先出现的，其余引用删掉；
 *   没有任何角色引用的实例（孤儿）归还到第一个角色的背包（不删除玩家数据）；
 * - 注册表里查不到 itemId 的实例**保留不删**（数据表成员补上后自动可用）；
 * - uid 重复：保留先出现的；并把每个角色的 nextUid 抬到「该角色前缀最大序号 + 1」，重进后新实例不会撞 uid；
 * - 认不出的字段（顶层 / 角色 / 实例上的未知 key）原样放进 `_legacy`，不丢。
 * 修补结果必须能通过 validateSaveData()；通不过的（比如连 schemaVersion 都不对）交给迁移 / 损坏流程，不在这里硬修。
 */

import { SLOT_COUNT } from '../sim/combat/skills';
import { DUNGEON_DIFFICULTIES, type DungeonDifficulty } from '../sim/dungeon/schema';
import { EQUIP_SLOTS, type EquipSlot, type ItemInstance, type RedStat } from '../sim/equipment/types';
import { normalizeKeybinds } from '../sim/keybinds';
import { LEVEL_CAP } from '../sim/stats/types';
import { AVATAR_SET_THEMES, AVATAR_SLOT_LABELS, createInitialWardrobeState, type AvatarSetId, type AvatarSlotKey } from '../data/cash-shop';
import {
  DEFAULT_SETTINGS,
  MAX_ENHANCE_LEVEL,
  MAX_CHARACTERS,
  SAVE_SCHEMA_VERSION,
  SAVED_STAT_KEYS,
  SAVE_QUALITIES,
  emptyStats,
  validateSaveData,
  type CharacterSave,
  type DungeonRecord,
  type SaveData,
  type SaveSettings,
} from './schema';

export interface NormalizeResult {
  readonly data: SaveData;
  /** 修补了什么（给「存档已修复」提示 / 日志用）；空数组 = 原样可用 */
  readonly warnings: readonly string[];
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const RED_STATS: readonly string[] = ['str', 'int', 'vit', 'spr'];
const SLOT_SET: ReadonlySet<string> = new Set(EQUIP_SLOTS);
const DIFFICULTY_SET: ReadonlySet<string> = new Set(DUNGEON_DIFFICULTIES);

/** 一期疲劳上限（与 src/ui/flow-data MAX_FATIGUE 同值；规则层不反向依赖 UI） */
export const MAX_FATIGUE = 156;

const TOP_LEVEL_KEYS: ReadonlySet<string> = new Set(['schemaVersion', 'characters', 'items', 'settings', 'meta', '_legacy']);
const CHARACTER_KEYS: ReadonlySet<string> = new Set(['id', 'classId', 'gender', 'name', 'level', 'exp', 'sp', 'tp', 'stats', 'skillLevels', 'equipment', 'inventory', 'gold', 'materials', 'dungeonRecords', 'fatigue', 'slots', 'keybinds', 'nextUid', 'quests', 'wardrobe', 'commandLocks', 'autoFire']);
const OPTIONAL_CHARACTER_KEYS = new Set(['gender', 'quests', 'wardrobe', 'commandLocks', 'autoFire']);
const ITEM_KEYS: ReadonlySet<string> = new Set(['uid', 'itemId', 'enhance', 'enhanceCharge', 'amplify', 'redStat', 'enchantId', 'durability', 'count', 'bound']);

function intOf(value: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** 非 object / null → 空对象 */
function objOf(value: unknown): Record<string, unknown> {
  return isObject(value) ? value : {};
}

function booleanEntries(value: unknown): Record<string, boolean> {
  return Object.fromEntries(Object.entries(objOf(value)).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'));
}

function normalizeCharacterExtras(entry: Record<string, unknown>): Pick<CharacterSave, 'quests' | 'wardrobe' | 'commandLocks' | 'autoFire'> {
  const extras: Pick<CharacterSave, 'quests' | 'wardrobe' | 'commandLocks' | 'autoFire'> = {};
  if (isObject(entry.commandLocks)) extras.commandLocks = booleanEntries(entry.commandLocks);
  if (isObject(entry.autoFire)) extras.autoFire = booleanEntries(entry.autoFire);
  if (isObject(entry.quests)) {
    const active = Object.fromEntries(Object.entries(objOf(entry.quests.active)).flatMap(([id, progress]) => {
      const values = objOf(progress).progress;
      return Array.isArray(values) ? [[id, { progress: values.map((value: unknown) => intOf(value, 0)) }]] : [];
    }));
    extras.quests = { active, completed: booleanEntries(entry.quests.completed), exp: intOf(entry.quests.exp, 0) };
  }
  if (isObject(entry.wardrobe)) {
    const raw = entry.wardrobe;
    const wardrobe = createInitialWardrobeState();
    const avatarSet = (value: unknown): AvatarSetId | null =>
      typeof value === 'string' && Object.hasOwn(AVATAR_SET_THEMES, value) ? value as AvatarSetId : null;
    wardrobe.cera = intOf(raw.cera, wardrobe.cera);
    if (Array.isArray(raw.ownedIds)) wardrobe.ownedIds = raw.ownedIds.filter((id): id is string => typeof id === 'string');
    wardrobe.equippedAvatarSet = avatarSet(raw.equippedAvatarSet);
    for (const [slot, set] of Object.entries(objOf(raw.equippedSlots))) {
      const id = avatarSet(set);
      if (id && Object.hasOwn(AVATAR_SLOT_LABELS, slot)) wardrobe.equippedSlots[slot as AvatarSlotKey] = id;
    }
    for (const key of ['equippedWeaponCosmetic', 'equippedPetId', 'equippedAuraId'] as const) {
      const value = raw[key];
      if (typeof value === 'string') wardrobe[key] = value;
    }
    wardrobe.selectedOptions = Object.fromEntries(Object.entries(objOf(raw.selectedOptions)).filter((item): item is [string, string] => typeof item[1] === 'string'));
    extras.wardrobe = wardrobe;
  }
  return extras;
}

/** 认不出的字段 → `_legacy` 的一份拷贝 */
function unknownKeys(source: Record<string, unknown>, known: ReadonlySet<string>): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  let found = false;
  for (const [key, value] of Object.entries(source)) {
    if (known.has(key)) continue;
    found = true;
    out[key] = value;
  }
  return found ? out : undefined;
}

function mergeLegacy(legacy: Record<string, unknown> | undefined, key: string, value: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(legacy ?? {}) };
  if (value !== undefined) out[key] = value;
  return out;
}

/** 当前版本文档 → 修补后的完整 SaveData。旧版本先经过迁移。 */
export function normalizeSaveData(raw: unknown): NormalizeResult | null {
  if (!isObject(raw) || raw.schemaVersion !== SAVE_SCHEMA_VERSION) return null;
  if (Array.isArray(raw.characters) && raw.characters.length > MAX_CHARACTERS) return null;
  const warnings: string[] = [];
  const warn = (message: string): void => {
    if (warnings.length < 50) warnings.push(message);
  };
  // 迁移链留下的 _legacy 原样带着（不丢玩家数据），再加上本文档里认不出的顶层字段
  const incomingLegacy = isObject(raw._legacy) ? { ...raw._legacy } : {};
  let legacy: Record<string, unknown> | undefined = { ...incomingLegacy, ...(unknownKeys(raw, TOP_LEVEL_KEYS) ?? {}) };

  // —— 物品实例表（先于角色：引用完整性要查它） ——
  const items: ItemInstance[] = [];
  const byUid = new Map<string, ItemInstance>();
  if (!Array.isArray(raw.items)) {
    warn('items 缺失或不是数组，按空处理');
    legacy = mergeLegacy(legacy, 'items', raw.items);
  } else {
    raw.items.forEach((entry, index) => {
      if (!isObject(entry)) return warn(`items[${index}] 不是对象，已丢弃`);
      if (typeof entry.uid !== 'string' || entry.uid.length === 0 || typeof entry.itemId !== 'string' || entry.itemId.length === 0) return warn(`items[${index}] 缺 uid / itemId，已丢弃`);
      if (byUid.has(entry.uid)) return warn(`items[${index}] uid 重复（${entry.uid}），保留先出现的那件`);
      const unknown = unknownKeys(entry, ITEM_KEYS);
      if (unknown) legacy = mergeLegacy(legacy, `items:${entry.uid}`, unknown);
      const redStat = typeof entry.redStat === 'string' && RED_STATS.includes(entry.redStat) ? (entry.redStat as RedStat) : undefined;
      const isMaterialLike = intOf(entry.count, 1, 1) > 1 || intOf(entry.durability, 0) === 0;
      const item: ItemInstance = {
        uid: entry.uid,
        itemId: entry.itemId,
        enhance: intOf(entry.enhance, 0, 0, MAX_ENHANCE_LEVEL),
        ...(entry.enhanceCharge !== undefined ? { enhanceCharge: intOf(entry.enhanceCharge, 0, 0, 100) } : {}),
        amplify: intOf(entry.amplify, 0, 0, MAX_ENHANCE_LEVEL),
        ...(redStat ? { redStat } : {}),
        ...(typeof entry.enchantId === 'string' && entry.enchantId.length > 0 ? { enchantId: entry.enchantId } : {}),
        durability: intOf(entry.durability, isMaterialLike ? 0 : 100),
        count: Math.max(1, intOf(entry.count, 1, 1)),
        bound: entry.bound === true,
      };
      byUid.set(item.uid, item);
      items.push(item);
    });
  }
  const uidSerial = (uid: string): number => {
    const match = /^(.*)_(\d+)$/.exec(uid);
    return match ? Number(match[2]) : -1;
  };
  const maxSerial = (prefix: string): number => {
    let max = 0;
    for (const item of items) {
      if (!item.uid.startsWith(`${prefix}_`)) continue;
      const serial = uidSerial(item.uid);
      if (serial > max) max = serial;
    }
    return max;
  };

  // —— 角色 ——
  const characters: CharacterSave[] = [];
  const seenIds = new Set<string>();
  const claimed = new Map<string, { owner: string; where: string }>();
  const claim = (uid: string, owner: string, where: string): boolean => {
    const prior = claimed.get(uid);
    if (prior && prior.owner !== owner) {
      warn(`${where} 引用的实例 ${uid} 已被角色 ${prior.owner} 持有（${prior.where}），已移除该引用`);
      return false;
    }
    if (prior && prior.where !== where) {
      warn(`实例 ${uid} 同时出现在 ${prior.where} 与 ${where}，保留 ${prior.where}`);
      return false;
    }
    claimed.set(uid, { owner, where });
    return true;
  };

  if (!Array.isArray(raw.characters)) {
    warn('characters 缺失或不是数组，按空处理');
    legacy = mergeLegacy(legacy, 'characters', raw.characters);
  } else {
    raw.characters.forEach((entry, index) => {
      if (!isObject(entry)) return warn(`characters[${index}] 不是对象，已丢弃`);
      const id = typeof entry.id === 'string' && entry.id.length > 0 ? entry.id : '';
      if (!id) return warn(`characters[${index}] 缺 id，已丢弃`);
      if (seenIds.has(id)) return warn(`characters[${id}] 重复，保留先出现的那条`);
      seenIds.add(id);
      const at = `characters[${id}]`;
      // 缺字段 = 修补（补默认值），记一条让人知道的 warning
      const missing = [...CHARACTER_KEYS].filter((key) => key !== 'id' && !OPTIONAL_CHARACTER_KEYS.has(key) && !(key in entry));
      if (missing.length > 0) warn(`${at} 缺少字段 ${missing.join(' / ')}，已补默认值`);
      const unknown = unknownKeys(entry, CHARACTER_KEYS);
      if (unknown) legacy = mergeLegacy(legacy, `characters:${id}`, unknown);

      // 通关记录
      const dungeonRecords: Record<string, DungeonRecord> = {};
      const rawRecords = objOf(entry.dungeonRecords);
      for (const [dungeonId, record] of Object.entries(rawRecords)) {
        const r = objOf(record);
        const clearedRaw = Array.isArray(r.difficultiesCleared) ? r.difficultiesCleared : [];
        dungeonRecords[dungeonId] = {
          clearCount: intOf(r.clearCount, 0),
          bestTimeTicks: intOf(r.bestTimeTicks, 0),
          difficultiesCleared: [...new Set(clearedRaw.filter((d): d is DungeonDifficulty => typeof d === 'string' && DIFFICULTY_SET.has(d)))],
        };
      }
      // 技能等级
      const skillLevels: Record<string, number> = {};
      for (const [skillId, level] of Object.entries(objOf(entry.skillLevels))) {
        const value = intOf(level, -1);
        if (value >= 0) skillLevels[skillId] = value;
        else warn(`${at}.skillLevels.${skillId} 不是数值，已忽略`);
      }
      // 材料
      const materials: Record<string, number> = {};
      for (const [itemId, count] of Object.entries(objOf(entry.materials))) {
        const value = intOf(count, -1);
        if (value > 0) materials[itemId] = value;
      }
      // 技能槽
      const rawSlots = Array.isArray(entry.slots) ? entry.slots : [];
      const slots: (string | null)[] = rawSlots.slice(0, SLOT_COUNT).map((slot): string | null => (typeof slot === 'string' && slot.length > 0 ? slot : null));
      while (slots.length < SLOT_COUNT) slots.push(null);
      // 面板快照
      const rawStats = objOf(entry.stats);
      const stats = emptyStats();
      for (const key of SAVED_STAT_KEYS) stats[key] = typeof rawStats[key] === 'number' && Number.isFinite(rawStats[key]) ? Math.round(rawStats[key] as number) : 0;
      // 键位（normalizeKeybinds 永远返回合法对象）
      const keybinds = normalizeKeybinds(entry.keybinds);

      const character: CharacterSave = {
        id,
        ...(entry.gender === 'male' || entry.gender === 'female' ? { gender: entry.gender } : {}),
        classId: typeof entry.classId === 'string' && entry.classId ? entry.classId : id,
        name: typeof entry.name === 'string' && entry.name.length > 0 ? entry.name : id,
        level: intOf(entry.level, LEVEL_CAP, 1, LEVEL_CAP),
        exp: intOf(entry.exp, 0),
        sp: intOf(entry.sp, 0),
        tp: intOf(entry.tp, 0),
        stats,
        skillLevels,
        equipment: {},
        inventory: [],
        gold: intOf(entry.gold, 0),
        materials,
        dungeonRecords,
        fatigue: intOf(entry.fatigue, MAX_FATIGUE, 0, MAX_FATIGUE),
        slots,
        keybinds,
        nextUid: Math.max(1, intOf(entry.nextUid, 1, 1)),
        ...normalizeCharacterExtras(entry),
      };

      // 装备栏：只认合法部位 + 存在的实例
      for (const [slot, uid] of Object.entries(objOf(entry.equipment))) {
        if (!SLOT_SET.has(slot)) {
          warn(`${at}.equipment 的部位「${slot}」不认识，已忽略`);
          continue;
        }
        if (typeof uid !== 'string' || !byUid.has(uid)) {
          warn(`${at}.equipment.${slot} 引用的实例 ${String(uid)} 不存在，已清空该部位`);
          continue;
        }
        if (claim(uid, id, `equipment.${slot}`)) character.equipment[slot as EquipSlot] = uid;
      }
      // 背包
      const rawInventory = Array.isArray(entry.inventory) ? entry.inventory : [];
      const inBag = new Set<string>();
      rawInventory.forEach((uid, i) => {
        if (typeof uid !== 'string' || !byUid.has(uid)) return warn(`${at}.inventory[${i}] 引用的实例 ${String(uid)} 不存在，已移除`);
        if (inBag.has(uid)) return warn(`${at}.inventory 重复引用 ${uid}，已去重`);
        if (claim(uid, id, 'inventory')) {
          inBag.add(uid);
          character.inventory.push(uid);
        }
      });
      // uid 序列：至少比该角色前缀下已有的最大序号大 1
      character.nextUid = Math.max(character.nextUid, maxSerial(`bag_${id}`) + 1);
      characters.push(character);
    });
  }

  // —— 孤儿实例归还第一个角色的背包 ——
  const orphans = items.filter((item) => !claimed.has(item.uid));
  if (orphans.length > 0) {
    if (characters.length === 0) warn(`有 ${orphans.length} 件物品没有任何角色持有，且存档里没有角色，物品保留在实例表里`);
    else {
      const first = characters[0]!;
      for (const orphan of orphans) {
        first.inventory.push(orphan.uid);
        claimed.set(orphan.uid, { owner: first.id, where: 'inventory' });
      }
      warn(`有 ${orphans.length} 件物品没有被任何角色引用，已归还到 ${first.id} 的背包`);
    }
  }

  // —— 设置 / 元信息 ——
  const rawSettings = objOf(raw.settings);
  const qualityRaw = rawSettings.quality;
  const settings: SaveSettings = {
    volume: typeof rawSettings.volume === 'number' && Number.isFinite(rawSettings.volume) ? Math.min(1, Math.max(0, rawSettings.volume)) : DEFAULT_SETTINGS.volume,
    quality: typeof qualityRaw === 'string' && (SAVE_QUALITIES as readonly string[]).includes(qualityRaw) ? (qualityRaw as SaveSettings['quality']) : DEFAULT_SETTINGS.quality,
    showDamage: typeof rawSettings.showDamage === 'boolean' ? rawSettings.showDamage : DEFAULT_SETTINGS.showDamage,
    screenShake: typeof rawSettings.screenShake === 'boolean' ? rawSettings.screenShake : Boolean(DEFAULT_SETTINGS.screenShake),
  };
  const rawMeta = objOf(raw.meta);
  const now = 0;
  const meta = {
    createdAt: intOf(rawMeta.createdAt, now),
    lastSavedAt: intOf(rawMeta.lastSavedAt, now),
    playTimeSeconds: intOf(rawMeta.playTimeSeconds, 0),
    ...(rawMeta.legacyKeybindsImported === true ? { legacyKeybindsImported: true } : {}),
  };

  const data: SaveData = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    characters,
    items,
    settings,
    meta,
    ...(legacy && Object.keys(legacy).length > 0 ? { _legacy: legacy } : {}),
  };
  const check = validateSaveData(data);
  if (!check.ok) {
    // 修补后仍不合法（只可能是 normalize 也救不回的字段）：键位兜底成默认值再试一次；
    // 仍不行就退回一份空存档（物品 / 角色都不丢：调用方应把原档按损坏流程备份，不覆盖）
    warn(`修补后仍有问题：${check.reason}（键位已按默认值兜底）`);
    for (const character of data.characters) character.keybinds = normalizeKeybinds({});
    const again = validateSaveData(data);
    if (!again.ok) {
      warn(`无法修补（${again.reason}），退回空存档`);
      return {
        data: { schemaVersion: SAVE_SCHEMA_VERSION, characters: [], items: [], settings: { ...DEFAULT_SETTINGS }, meta: { createdAt: 0, lastSavedAt: 0, playTimeSeconds: 0 }, ...(legacy ? { _legacy: { ...legacy, unrecoverable: raw } } : { _legacy: { unrecoverable: raw } }) },
        warnings,
      };
    }
    return { data: again.data, warnings };
  }
  return { data: check.data, warnings };
}
