/**
 * 存档结构（纯规则层）。
 *
 * 依据 docs/design/70/main-design.md §7.1（必须持久化的数据清单）/ §7.2（ItemInstance）/ §7.4（迁移原则）。
 * - 一份存档最多五个独立角色（等级 / 经验 / 面板快照 / SP·TP / 技能等级 / 装备 / 背包 / 金币 / 材料 / 通关记录 / 疲劳 / 技能槽 / 键位）
 *   + 全局物品实例表 items[]（角色与背包只存实例 uid）+ 全局设置 + 元信息 + `_legacy`（迁移时无法映射的字段）。
 * - 本文件只有类型与「结构校验」validateSaveData()（不做修补）。
 *   修补（缺字段补默认、引用完整性）在 normalize.ts，版本迁移在 migrations.ts，与游戏模型互转在 serialize.ts。
 * - 读档永不抛错：任何入口都先 validate / normalize，失败按「损坏」处理而不是让游戏崩掉。
 *
 * purity 守护：本目录不得 import phaser，也不得出现浏览器 API（存储读写只在 src/ui/storage.ts）。
 */

import { SLOT_COUNT } from '../sim/combat/skills';
import { DUNGEON_DIFFICULTIES, type DungeonDifficulty } from '../sim/dungeon/schema';
import { AMPLIFY_MAX } from '../sim/equipment/amplify';
import { ENHANCE_MAX } from '../sim/equipment/enhance';
import type { ItemInstance, RedStat } from '../sim/equipment/types';
import { EQUIP_SLOTS, type EquipSlot } from '../sim/equipment/types';
import { validateKeybinds, type Keybinds } from '../sim/keybinds';
import { LEVEL_CAP, type StatPanel } from '../sim/stats/types';
import type { CashWardrobeState } from '../data/cash-shop';
import type { QuestState } from '../data/quests';

// ---------------------------------------------------------------------------
// 角色进度
// ---------------------------------------------------------------------------

/** 面板属性快照（main-design §7.1 2.2：基础 + 装备 + Buff；重进后按装备重算校验，不一致以重算为准） */
export interface SavedStats {
  str: number;
  int: number;
  vit: number;
  spr: number;
  hp: number;
  mp: number;
  physAtk: number;
  magAtk: number;
  independent: number;
  /** 物理暴击（百分点，35 = 35%） */
  pCrit: number;
  /** 魔法暴击（百分点） */
  mCrit: number;
}

export const SAVED_STAT_KEYS: readonly (keyof SavedStats)[] = ['str', 'int', 'vit', 'spr', 'hp', 'mp', 'physAtk', 'magAtk', 'independent', 'pCrit', 'mCrit'];

export function emptyStats(): SavedStats {
  return { str: 0, int: 0, vit: 0, spr: 0, hp: 0, mp: 0, physAtk: 0, magAtk: 0, independent: 0, pCrit: 0, mCrit: 0 };
}

/** 属性面板 → 快照（暴击率 0..1 → 百分点；其余取整） */
export function statsFromPanel(panel: StatPanel): SavedStats {
  return {
    str: Math.round(panel.str),
    int: Math.round(panel.int),
    vit: Math.round(panel.vit),
    spr: Math.round(panel.spr),
    hp: panel.hp,
    mp: panel.mp,
    physAtk: panel.physicalAtk,
    magAtk: panel.magicalAtk,
    independent: panel.independent,
    pCrit: Math.round(panel.pcrit * 1000) / 10,
    mCrit: Math.round(panel.mcrit * 1000) / 10,
  };
}

/**
 * 读档校验（main-design §7.4 第 4 条）：把存档里的快照与「按装备 + 技能重算」的面板比对。
 * 返回不一致的字段名；数值取重算结果（防篡改 / 防旧 bug）。容差：相对 2% 或绝对 1（取整噪声）。
 */
export function reconcileStats(saved: SavedStats, recomputed: SavedStats, tolerancePct = 2): { stats: SavedStats; mismatched: readonly (keyof SavedStats)[] } {
  const mismatched: (keyof SavedStats)[] = [];
  for (const key of SAVED_STAT_KEYS) {
    const a = saved[key];
    const b = recomputed[key];
    const tolerance = Math.max(1, (Math.abs(b) * tolerancePct) / 100);
    if (Math.abs(a - b) > tolerance) mismatched.push(key);
  }
  return { stats: { ...recomputed }, mismatched };
}

/** 通关记录（main-design §7.1 2.10） */
export interface DungeonRecord {
  clearCount: number;
  /** 最快通关用时（tick）；没通关过 = 0 */
  bestTimeTicks: number;
  /** 通关过的难度档 */
  difficultiesCleared: DungeonDifficulty[];
}

/** 技能槽摆放（长度 = SLOT_COUNT：0 普攻 / 1–6 快捷栏 1 / 7–12 快捷栏 2 / 13 指令槽） */
export type SavedSlots = readonly (string | null)[];

/** 技能槽归一：截断 / 补空到 SLOT_COUNT，非字符串 → null */
export function normalizeSlots(slots: readonly unknown[]): SavedSlots {
  const out: (string | null)[] = (Array.isArray(slots) ? slots : []).slice(0, SLOT_COUNT).map((slot): string | null => (typeof slot === 'string' && slot.length > 0 ? slot : null));
  while (out.length < SLOT_COUNT) out.push(null);
  return out;
}

/** 一个角色的全部进度（main-design §7.1 2.x） */
export interface CharacterSave {
  /** 存档角色实例 ID；旧档沿用原 ID。 */
  id: string;
  /** 职业数据表 ID（src/data/characters）。 */
  classId: string;
  gender?: 'male' | 'female';
  /** 角色名（选角时随机 / 玩家可改） */
  name: string;
  level: number;
  exp: number;
  sp: number;
  tp: number;
  stats: SavedStats;
  /** 技能等级表 {skillId: level}（一期预设后全部按预设，存下来供技能窗口 / 后续加点用） */
  skillLevels: Record<string, number>;
  /** 13 个部位：slot → 物品实例 uid（main-design §7.1 2.5；没有 = 空槽） */
  equipment: Partial<Record<EquipSlot, string>>;
  /** 背包里的实例 uid（顺序 = 背包格顺序） */
  inventory: string[];
  gold: number;
  /** 材料 {itemId: count}（无色小晶块 / 炉岩碳 / 矛盾的结晶体 …） */
  materials: Record<string, number>;
  dungeonRecords: Record<string, DungeonRecord>;
  /** 剩余疲劳（※ 一期扩展字段：flow 的疲劳原为全局值，按角色存） */
  fatigue: number;
  slots: SavedSlots;
  /** 键位绑定（按角色保存，main-design §2.12） */
  keybinds: Keybinds;
  /** 该角色背包的实例 uid 序列（`${prefix}_${n}` 的 n；落盘防重进后 uid 重复） */
  nextUid: number;
  quests?: QuestState;
  wardrobe?: CashWardrobeState;
  commandLocks?: Record<string, boolean>;
  /** 技能窗口（K）勾选的图内连发开关 {skillId: true}（全职业通用，按住 = 每秒敲击 4 次） */
  autoFire?: Record<string, boolean>;
}

// ---------------------------------------------------------------------------
// 全局
// ---------------------------------------------------------------------------

export interface SaveSettings {
  /** 主音量 0..1 */
  volume: number;
  quality: 'low' | 'medium' | 'high';
  showDamage: boolean;
  /** 屏幕抖动开关（默认关闭 false，可于游戏设置中手动开启） */
  screenShake?: boolean;
}

export interface SaveMeta {
  createdAt: number;
  lastSavedAt: number;
  playTimeSeconds: number;
  /** 已把旧键位档（dnf70.keybinds.v2）并入主档（只导一次） */
  legacyKeybindsImported?: boolean;
}

export interface SaveData {
  schemaVersion: typeof SAVE_SCHEMA_VERSION;
  characters: CharacterSave[];
  /** 全局物品实例表：角色与背包只存 uid；所有实例（含已装备 / 仓库）都在这里 */
  items: ItemInstance[];
  settings: SaveSettings;
  meta: SaveMeta;
  /** 迁移时无法映射的字段原样保留（main-design §7.4 第 2 条：不删除玩家数据） */
  _legacy?: Record<string, unknown>;
}

/** 存档格式版本（迁移依据；升版本时在这里 +1 并在 migrations.ts 追加 vN → vN+1） */
export const SAVE_SCHEMA_VERSION = 2;
export const MAX_CHARACTERS = 5;

export const SAVE_QUALITIES: readonly SaveSettings['quality'][] = ['low', 'medium', 'high'];

export const DEFAULT_SETTINGS: SaveSettings = Object.freeze({ volume: 0.8, quality: 'high', showDamage: true, screenShake: false });

/** 装备实例的等级上限（强化 / 增幅 0..25；跟随规则层 ENHANCE_MAX / AMPLIFY_MAX，2026-12-11 上限由 +15 扩到 +25） */
export const MAX_ENHANCE_LEVEL = Math.max(ENHANCE_MAX, AMPLIFY_MAX);
const RED_STATS: readonly RedStat[] = ['str', 'int', 'vit', 'spr'];
const EQUIP_SLOT_SET: ReadonlySet<string> = new Set(EQUIP_SLOTS);
const DIFFICULTY_SET: ReadonlySet<string> = new Set(DUNGEON_DIFFICULTIES);
const QUALITY_SET: ReadonlySet<string> = new Set(SAVE_QUALITIES);

// ---------------------------------------------------------------------------
// 校验
// ---------------------------------------------------------------------------

export type ValidationResult = { readonly ok: true; readonly data: SaveData } | { readonly ok: false; readonly reason: string; readonly errors: readonly string[] };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonNegInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** 结构校验：数据必须完整、自洽。最多收集 20 条问题，第一条作为 reason。 */
export function validateSaveData(raw: unknown): ValidationResult {
  const errors: string[] = [];
  const fail = (message: string): void => {
    if (errors.length < 20) errors.push(message);
  };

  if (!isObject(raw)) return { ok: false, reason: '存档不是对象', errors: ['存档不是对象'] };
  if (raw.schemaVersion !== SAVE_SCHEMA_VERSION) return { ok: false, reason: `存档版本不是 ${SAVE_SCHEMA_VERSION}（实际 ${String(raw.schemaVersion)}）`, errors: [`schemaVersion=${String(raw.schemaVersion)}`] };

  // —— 物品实例表 ——
  const items: ItemInstance[] = [];
  const uids = new Set<string>();
  if (!Array.isArray(raw.items)) fail('items 不是数组');
  else {
    raw.items.forEach((entry, index) => {
      const at = `items[${index}]`;
      if (!isObject(entry)) return fail(`${at} 不是对象`);
      if (typeof entry.uid !== 'string' || entry.uid.length === 0) return fail(`${at}.uid 不是非空字符串`);
      if (uids.has(entry.uid)) return fail(`${at}.uid 重复：${entry.uid}`);
      if (typeof entry.itemId !== 'string' || entry.itemId.length === 0) return fail(`${at}.itemId 不是非空字符串`);
      if (!isNonNegInt(entry.enhance) || entry.enhance > MAX_ENHANCE_LEVEL) return fail(`${at}.enhance 越界`);
      if (entry.enhanceCharge !== undefined && (!isNonNegInt(entry.enhanceCharge) || entry.enhanceCharge > 100)) return fail(`${at}.enhanceCharge 越界`);
      if (!isNonNegInt(entry.amplify) || entry.amplify > MAX_ENHANCE_LEVEL) return fail(`${at}.amplify 越界`);
      if (entry.redStat !== undefined && !(RED_STATS as readonly unknown[]).includes(entry.redStat)) return fail(`${at}.redStat 非法`);
      if (entry.enchantId !== undefined && typeof entry.enchantId !== 'string') return fail(`${at}.enchantId 非法`);
      if (!isNonNegInt(entry.durability)) return fail(`${at}.durability 非法`);
      if (!isNonNegInt(entry.count) || entry.count < 1) return fail(`${at}.count 非法`);
      if (typeof entry.bound !== 'boolean') return fail(`${at}.bound 非法`);
      uids.add(entry.uid);
      items.push(entry as unknown as ItemInstance);
    });
  }

  // —— 角色 ——
  const characters: CharacterSave[] = [];
  const ids = new Set<string>();
  const owners = new Map<string, string>();
  const claim = (uid: string, who: string, at: string): void => {
    const owner = owners.get(uid);
    if (owner !== undefined && owner !== who) fail(`${at} 引用的实例 ${uid} 已被角色 ${owner} 持有`);
    else owners.set(uid, who);
  };
  if (!Array.isArray(raw.characters)) fail('characters 不是数组');
  else {
    if (raw.characters.length > MAX_CHARACTERS) fail(`存档最多允许 ${MAX_CHARACTERS} 个角色`);
    raw.characters.forEach((entry, index) => {
      const at = `characters[${index}]`;
      if (!isObject(entry)) return fail(`${at} 不是对象`);
      if (typeof entry.id !== 'string' || entry.id.length === 0) return fail(`${at}.id 不是非空字符串`);
      const id: string = entry.id;
      const atId = `characters[${id}]`;
      if (entry.gender !== undefined && entry.gender !== 'male' && entry.gender !== 'female') fail(`${atId}.gender 无效`);
      if (typeof entry.classId !== 'string' || !entry.classId) fail(`${atId}.classId 不是非空字符串`);
      if (typeof entry.name !== 'string' || !entry.name) fail(`${atId}.name 不是非空字符串`);
      if (ids.has(entry.id)) return fail(`${atId}: id 重复`);
      ids.add(entry.id);
      for (const key of ['level', 'exp', 'sp', 'tp', 'gold', 'fatigue', 'nextUid'] as const) {
        if (!isNonNegInt(entry[key])) fail(`${atId}.${key} 不是非负整数`);
      }
      if (isNonNegInt(entry.level) && (entry.level < 1 || entry.level > LEVEL_CAP)) fail(`${atId}.level 越界（1..${LEVEL_CAP}）`);
      if (isNonNegInt(entry.nextUid) && entry.nextUid < 1) fail(`${atId}.nextUid 应 ≥ 1`);
      if (!isObject(entry.stats)) fail(`${atId}.stats 不是对象`);
      else for (const key of SAVED_STAT_KEYS) if (typeof entry.stats[key] !== 'number' || !Number.isFinite(entry.stats[key])) fail(`${atId}.stats.${key} 不是有限数值`);
      if (!isObject(entry.skillLevels)) fail(`${atId}.skillLevels 不是对象`);
      else {
        for (const [skillId, level] of Object.entries(entry.skillLevels)) {
          if (!isNonNegInt(level)) fail(`${atId}.skillLevels.${skillId} 不是非负整数`);
        }
      }
      if (!isObject(entry.equipment)) fail(`${atId}.equipment 不是对象`);
      else {
        for (const [slot, uid] of Object.entries(entry.equipment)) {
          if (!EQUIP_SLOT_SET.has(slot)) fail(`${atId}.equipment 的部位非法：${slot}`);
          if (typeof uid !== 'string' || !uids.has(uid)) fail(`${atId}.equipment.${slot} 引用了不存在的实例 ${String(uid)}`);
          else claim(uid, id, `${atId}.equipment.${slot}`);
        }
      }
      if (!Array.isArray(entry.inventory)) fail(`${atId}.inventory 不是数组`);
      else {
        const seen = new Set<string>();
        entry.inventory.forEach((uid, i) => {
          if (typeof uid !== 'string' || !uids.has(uid)) fail(`${atId}.inventory[${i}] 引用了不存在的实例 ${String(uid)}`);
          else if (seen.has(uid)) fail(`${atId}.inventory[${i}] 重复引用 ${uid}`);
          else {
            seen.add(uid);
            claim(uid, id, `${atId}.inventory[${i}]`);
          }
        });
      }
      if (!isObject(entry.materials)) fail(`${atId}.materials 不是对象`);
      else for (const [itemId, count] of Object.entries(entry.materials)) if (!isNonNegInt(count)) fail(`${atId}.materials.${itemId} 不是非负整数`);
      if (!isObject(entry.dungeonRecords)) fail(`${atId}.dungeonRecords 不是对象`);
      else {
        for (const [dungeonId, record] of Object.entries(entry.dungeonRecords)) {
          if (!isObject(record)) {
            fail(`${atId}.dungeonRecords.${dungeonId} 不是对象`);
            continue;
          }
          if (!isNonNegInt(record.clearCount) || !isNonNegInt(record.bestTimeTicks)) fail(`${atId}.dungeonRecords.${dungeonId} 计数非法`);
          if (!Array.isArray(record.difficultiesCleared) || record.difficultiesCleared.some((d) => typeof d !== 'string' || !DIFFICULTY_SET.has(d))) fail(`${atId}.dungeonRecords.${dungeonId}.difficultiesCleared 非法`);
        }
      }
      if (!Array.isArray(entry.slots) || entry.slots.length !== SLOT_COUNT || entry.slots.some((slot) => slot !== null && typeof slot !== 'string')) fail(`${atId}.slots 应为 ${SLOT_COUNT} 格`);
      if (!isObject(entry.keybinds)) fail(`${atId}.keybinds 不是对象`);
      else {
        const problems = validateKeybinds(entry.keybinds as unknown as Keybinds);
        if (problems.length > 0) fail(`${atId}.keybinds 非法：${problems[0]}`);
      }
      if (errors.length === 0) characters.push(entry as unknown as CharacterSave);
    });
  }
  // 实例表里有、但没有任何角色引用的实例：读档时由 normalize 归还到背包，不算错误

  // —— 设置 / 元信息 ——
  const settings: Record<string, unknown> = isObject(raw.settings) ? raw.settings : {};
  if (!isObject(raw.settings)) fail('settings 不是对象');
  else {
    if (typeof settings.volume !== 'number' || settings.volume < 0 || settings.volume > 1) fail('settings.volume 应在 0..1');
    if (typeof settings.quality !== 'string' || !QUALITY_SET.has(settings.quality)) fail('settings.quality 非法');
    if (typeof settings.showDamage !== 'boolean') fail('settings.showDamage 非法');
    if (settings.screenShake !== undefined && typeof settings.screenShake !== 'boolean') fail('settings.screenShake 非法');
  }
  const meta: Record<string, unknown> = isObject(raw.meta) ? raw.meta : {};
  if (!isObject(raw.meta)) fail('meta 不是对象');
  else {
    for (const key of ['createdAt', 'lastSavedAt', 'playTimeSeconds'] as const) {
      const value = meta[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) fail(`meta.${key} 非法`);
    }
  }
  if (raw._legacy !== undefined && !isObject(raw._legacy)) fail('_legacy 不是对象');

  if (errors.length > 0) return { ok: false, reason: errors[0]!, errors };
  return {
    ok: true,
    data: {
      schemaVersion: SAVE_SCHEMA_VERSION,
      characters,
      items,
      settings: {
        volume: settings.volume as number,
        quality: settings.quality as SaveSettings['quality'],
        showDamage: settings.showDamage as boolean,
        ...(typeof settings.screenShake === 'boolean' ? { screenShake: settings.screenShake } : {}),
      },
      meta: { createdAt: meta.createdAt as number, lastSavedAt: meta.lastSavedAt as number, playTimeSeconds: meta.playTimeSeconds as number, ...(typeof meta.legacyKeybindsImported === 'boolean' ? { legacyKeybindsImported: meta.legacyKeybindsImported } : {}) },
      ...(isObject(raw._legacy) ? { _legacy: { ...raw._legacy } } : {}),
    },
  };
}
