import { isBaseProfessionId } from '../data/characters/base-professions';
import { createInitialWardrobeState } from '../data/cash-shop';
/**
 * 浏览器存储适配器：localStorage 的实际读写只允许发生在 src/ui（规则层 / 存档规则见 src/save， purity 测试守护）。
 *
 * 三部分：
 * 1. 存储实现：StorageLike 接口 + MemoryStorage（测试 / 注入）+ browserStorage()（拿不到持久化存储返回 null，游戏照常可玩）；
 *    keybind-store.ts 的旧键位档（dnf70.keybinds.v2）仍走 readJson / writeJson，接口不变。
 * 2. 版本化存档的读写（main-design §7.3 / §7.4）：
 *    - loadSave(storage)：主档 → migrateSave（迁移前先备份原档）→ 失败时试备份档；首次运行把旧键位档并入主档（只导一次）；
 *      主档损坏 / 来自更新版本 → 返回对应状态，**不会把它当空档覆盖**；
 *    - writeSave(data)：先校验，再把当前主档原文写进备份 key（备份失败 → 不写入），最后写主档；
 *      现有主档损坏 → 原文隔离到 dnf70.save.corrupt（不动已有的好备份）；现有主档来自更新版本 → 拒绝覆盖；
 *    - clearSave(storage)：清主档 / 备份 / 隔离档（「删除存档」由玩家显式触发）。
 * 3. SaveStore：流程层用的内存主档（唯一事实来源）——按角色发背包（EquipmentBag）、键位快照、通关记录、疲劳，
 *    任何改动 markDirty，flush() 把背包同步回 SaveData 并写盘；文档见 docs/api/save.md。
 */

import type { BagDeps } from '../sim/equipment/inventory';
import { EquipmentBag } from '../sim/equipment/inventory';
import type { EquipmentRegistry } from '../sim/equipment/registry';
import type { DungeonDifficulty } from '../sim/dungeon/schema';
import {
  SAVE_BACKUP_KEY,
  MAX_CHARACTERS,
  PREVIOUS_SAVE_STORAGE_KEY,
  SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_KEY,
  bagFromSave,
  createNewSaveData,
  defaultCharacterKeybinds,
  detectSaveVersion,
  migrateSave,
  recordDungeonAttempt,
  upsertCharacter,
  validateSaveData,
  type CharacterKeybindsSnapshot,
  type CharacterSave,
  type DungeonRecord,
  type NewCharacterSpec,
  type SaveData,
  type SaveSettings,
} from '../save';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

let cached: StorageLike | null = null;

/** 可用的持久化存储；拿不到（iframe 禁用 / 隐私模式）返回 null，调用方退回内存 */
export function browserStorage(): StorageLike | null {
  if (cached) return cached;
  try {
    const probe = '__dnf70_probe__';
    globalThis.localStorage.setItem(probe, '1');
    globalThis.localStorage.removeItem(probe);
    cached = globalThis.localStorage;
  } catch {
    cached = null;
  }
  return cached;
}

/** 测试 / 注入用：替换存储实现（null = 永远退回内存） */
export function setBrowserStorage(storage: StorageLike | null): void {
  cached = storage;
}

export function readJson(storage: StorageLike | null, key: string): unknown {
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(key);
    return raw === null ? undefined : (JSON.parse(raw) as unknown);
  } catch {
    // 损坏的 JSON 当作不存在（调用方 normalize 后会得到默认值）
    return undefined;
  }
}

export function writeJson(storage: StorageLike | null, key: string, value: unknown): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // 配额满 / 只读：写不进去不影响本次游玩
    return false;
  }
}

// ---------------------------------------------------------------------------
// 读档 / 写档
// ---------------------------------------------------------------------------

/** 主档损坏时，原文隔离到这里（不丢玩家数据，便于人工找回；下一次成功写档不会动它） */
export const SAVE_CORRUPT_KEY = 'dnf70.save.corrupt';

export type SaveLoadStatus = 'loaded' | 'empty' | 'corrupt' | 'newer-version' | 'unavailable';

export interface SaveLoadResult {
  readonly status: SaveLoadStatus;
  /** status = loaded 时有值 */
  readonly data: SaveData | null;
  readonly reason?: string;
  /** 原档的版本（发生过迁移时 < 当前版本） */
  readonly fromVersion: number | null;
  readonly migrated: boolean;
  /** 读档时修补了什么（normalize 的 warning） */
  readonly repaired: readonly string[];
  /** 主档不可用，从备份档恢复 */
  readonly recoveredFromBackup: boolean;
  /** 首次运行并入了旧键位档里的哪些角色 */
  readonly importedLegacyKeybinds: readonly string[];
}

export interface LoadSaveOptions {
  /** 旧键位档的 key（keybind-store.ts 的 KEYBIND_STORAGE_KEY）；主档不存在时把它并进新主档（只导一次） */
  readonly legacyKeybindsKey?: string;
  readonly now?: () => number;
}

export interface SaveWriteResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly backupWritten: boolean;
  /** 实际写盘的数据（已盖 lastSavedAt）；失败时 = 传入的数据 */
  readonly data: SaveData;
}

function safeGet(storage: StorageLike, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: StorageLike, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(storage: StorageLike, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // 删不掉不影响游戏
  }
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

const emptyLoad = (status: SaveLoadStatus, reason?: string): SaveLoadResult => ({
  status,
  data: null,
  reason,
  fromVersion: null,
  migrated: false,
  repaired: [],
  recoveredFromBackup: false,
  importedLegacyKeybinds: [],
});

/**
 * 读档。永不抛错；损坏 / 更新版本的档不会被当成空档（status 告诉调用方，由调用方决定是否 startNewGame）。
 * - loaded：data 可直接用（已迁移、已修补）；repaired / migrated / recoveredFromBackup 给「存档已修复」提示用；
 * - empty：第一次玩（或玩家删过档）；
 * - unavailable：浏览器不给持久化存储 → 本局进度只在内存里。
 */
export function loadSave(storage: StorageLike | null = browserStorage(), options: LoadSaveOptions = {}): SaveLoadResult {
  if (!storage) return emptyLoad('unavailable', '浏览器禁用了本地存储：本局进度只在内存里，关闭页面会丢失');
  const current = safeGet(storage, SAVE_STORAGE_KEY);
  const text = current?.trim() ? current : safeGet(storage, PREVIOUS_SAVE_STORAGE_KEY);
  if (text === null || text.trim().length === 0) {
    // 首次运行：把旧键位档（v0）迁移并进主档；迁移前先把它原文备份
    const legacyText = options.legacyKeybindsKey ? safeGet(storage, options.legacyKeybindsKey) : null;
    if (legacyText !== null && legacyText.trim().length > 0) {
      const legacy = migrateSave(legacyText);
      if (legacy.ok) {
        if (!safeSet(storage, SAVE_BACKUP_KEY, legacyText)) return emptyLoad('corrupt', '旧键位档迁移前备份失败，没有生成主档（旧键位档原样保留）');
        const data: SaveData = { ...legacy.data, meta: { ...legacy.data.meta, legacyKeybindsImported: true } };
        const written = writeSave(data, storage, options.now?.() ?? Date.now());
        return {
          status: 'loaded',
          data: written.data,
          fromVersion: legacy.fromVersion,
          migrated: true,
          repaired: legacy.warnings,
          recoveredFromBackup: false,
          importedLegacyKeybinds: legacy.data.characters.map((character) => character.id),
          ...(written.ok ? {} : { reason: '已并入旧键位，但新主档写入失败（下次启动会再导一次）' }),
        };
      }
    }
    return emptyLoad('empty');
  }
  const outcome = migrateSave(text, { backup: (raw) => safeSet(storage, SAVE_BACKUP_KEY, raw) });
  if (outcome.ok) {
    if (outcome.migrated) {
      // 原档已备份，把迁移后的新版本写回主档 key（失败也不影响本次游玩）
      writeSave(outcome.data, storage, options.now?.() ?? Date.now());
    }
    return { status: 'loaded', data: outcome.data, fromVersion: outcome.fromVersion, migrated: outcome.migrated, repaired: outcome.warnings, recoveredFromBackup: false, importedLegacyKeybinds: [] };
  }
  // 主档不可用：从更新版本来的 → 原样保留；损坏 → 试备份档
  if (outcome.fromVersion !== null && outcome.fromVersion > SAVE_SCHEMA_VERSION) {
    return emptyLoad('newer-version', outcome.reason);
  }
  const backupText = safeGet(storage, SAVE_BACKUP_KEY);
  if (backupText !== null && backupText.trim().length > 0) {
    const recovered = migrateSave(backupText);
    if (recovered.ok) {
      return {
        status: 'loaded',
        data: recovered.data,
        reason: `主档不可用（${outcome.reason}），已从上一次的备份恢复`,
        fromVersion: recovered.fromVersion,
        migrated: recovered.migrated,
        repaired: recovered.warnings,
        recoveredFromBackup: true,
        importedLegacyKeybinds: [],
      };
    }
  }
  return emptyLoad('corrupt', outcome.reason);
}

/**
 * 写档（全量 JSON + schemaVersion）：
 * 1. 先校验（不合法的数据不写）；2. 现有主档原文 → 备份 key（备份失败 → 不写，原档不变）；
 * 3. 现有主档损坏 → 原文隔离到 dnf70.save.corrupt（已有的好备份不动）；来自更新版本 → 拒绝覆盖；
 * 4. 写主档（失败 → 原档不变）。
 */
export function writeSave(data: SaveData, storage: StorageLike | null = browserStorage(), now: number = Date.now(), expected?: string | null): SaveWriteResult {
  if (!storage) return { ok: false, reason: '浏览器禁用了本地存储：进度只在内存里', backupWritten: false, data };
  // 写盘不做修补；修补只用于读外来或旧数据。
  const check = validateSaveData(data);
  if (!check.ok) return { ok: false, reason: `存档内容不合法，未写入：${check.reason}`, backupWritten: false, data };
  const toWrite: SaveData = { ...check.data, meta: { ...check.data.meta, lastSavedAt: Math.max(0, Math.floor(now)) } };
  const existing = safeGet(storage, SAVE_STORAGE_KEY);
  if (expected !== undefined && existing !== expected) {
    return { ok: false, reason: '另一个游戏页面已更新存档，请刷新后重试。', backupWritten: false, data };
  }
  let backupWritten = false;
  if (existing !== null && existing.trim().length > 0) {
    const parsed = tryParse(existing);
    const version = parsed.ok ? detectSaveVersion(parsed.value) : null;
    if (version !== null && version > SAVE_SCHEMA_VERSION) return { ok: false, reason: `现有存档来自更新的版本（v${version}），未覆盖`, backupWritten: false, data: toWrite };
    if (version === null) {
      // 损坏的主档：隔离原文，不拿它覆盖好备份
      safeSet(storage, SAVE_CORRUPT_KEY, existing);
    } else {
      if (!safeSet(storage, SAVE_BACKUP_KEY, existing)) return { ok: false, reason: '备份当前存档失败，未写入（原档保持不变）', backupWritten: false, data: toWrite };
      backupWritten = true;
    }
  }
  if (!safeSet(storage, SAVE_STORAGE_KEY, JSON.stringify(toWrite))) return { ok: false, reason: '写入存档失败（存储配额满或只读），原档保持不变', backupWritten, data: toWrite };
  return { ok: true, backupWritten, data: toWrite };
}

/** 删除存档（玩家显式操作）：主档 + 备份 + 隔离档一起清；旧键位档不动（keybind-store.ts 仍在用） */
export function clearSave(storage: StorageLike | null = browserStorage()): void {
  if (!storage) return;
  safeRemove(storage, SAVE_STORAGE_KEY);
  safeRemove(storage, PREVIOUS_SAVE_STORAGE_KEY);
  safeRemove(storage, SAVE_BACKUP_KEY);
  safeRemove(storage, SAVE_CORRUPT_KEY);
}

// ---------------------------------------------------------------------------
// SaveStore：流程层用的内存主档
// ---------------------------------------------------------------------------

/** 键位存储（keybind-store.ts）的替身接口：有它时键位不再写旧 key，而是进主档 */
export interface KeybindBacking {
  get(characterId: string): CharacterKeybindsSnapshot | undefined;
  set(characterId: string, snapshot: CharacterKeybindsSnapshot): void;
}

export interface SaveStoreOptions {
  /** 缺省 browserStorage()；null = 只在内存里 */
  readonly storage?: StorageLike | null;
  readonly registry: EquipmentRegistry;
  readonly bagDeps?: BagDeps;
  /** 存档里没有的角色第一次取用时怎么建（初始背包 / 技能槽 / 面板快照）；缺省 = 空背包 + 默认键位 */
  readonly newCharacter?: (characterId: string) => NewCharacterSpec | undefined;
  /** 新角色 / 无记录角色的默认技能槽（键位快照全空时补） */
  readonly defaultSlots?: (characterId: string) => readonly (string | null)[];
  /** 旧键位档的 key（首次运行并入主档） */
  readonly legacyKeybindsKey?: string;
  readonly now?: () => number;
}

export type CharacterProgress = Omit<CharacterSave, 'equipment' | 'inventory' | 'gold' | 'materials' | 'nextUid'>;

const defaultNow = (): number => Date.now();

/**
 * 内存主档：流程层只跟它打交道。
 * - 启动：openSaveStore() → loadSave；empty 时是一份没有任何角色的空档（角色在第一次 bagFor 时按 newCharacter 建）；
 * - persistent = false（主档来自更新版本 / 损坏，玩家还没选择重开）：flush() 不写盘，避免覆盖；
 *   玩家在标题页确认后调 startNewGame() 才会清盘重建。
 */
export class SaveStore implements KeybindBacking {
  readonly storage: StorageLike | null;
  readonly load: SaveLoadResult;
  private value: SaveData;
  private readonly registry: EquipmentRegistry;
  private readonly bagDeps: BagDeps;
  private readonly newCharacter: (characterId: string) => NewCharacterSpec | undefined;
  private readonly defaultSlots: (characterId: string) => readonly (string | null)[];
  private readonly bags = new Map<string, EquipmentBag>();
  private readonly listeners = new Set<(characterId: string) => void>();
  private dirty = false;
  /** 上次写盘（或读档）时角色 / 物品 / 设置的序列化，用来发现没经过 markDirty 的改动 */
  private lastWritten: string;
  private lastStorageText: string | null;
  private readonly clock: () => number;
  private lastFlushAt: number;
  private _persistent: boolean;

  constructor(options: SaveStoreOptions) {
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.registry = options.registry;
    this.bagDeps = options.bagDeps ?? {};
    this.newCharacter = options.newCharacter ?? (() => undefined);
    this.defaultSlots = options.defaultSlots ?? (() => []);
    this.clock = options.now ?? defaultNow;
    this.load = loadSave(this.storage, { legacyKeybindsKey: options.legacyKeybindsKey, now: this.clock });
    this.value = this.load.data ?? { ...createNewSaveData([], this.clock()) };
    this._persistent = this.storage !== null && this.load.status !== 'newer-version' && this.load.status !== 'corrupt';
    this.lastFlushAt = this.clock();
    this.lastWritten = SaveStore.snapshotOf(this.value);
    this.lastStorageText = this.storage ? safeGet(this.storage, SAVE_STORAGE_KEY) : null;
  }

  /** 当前主档（只读视图；改动走下面的方法） */
  get data(): SaveData {
    return this.value;
  }

  /** 是否会写盘（false = 主档来自更新版本 / 损坏且玩家未选择重开，或浏览器不给存储） */
  get persistent(): boolean {
    return this._persistent;
  }

  get isDirty(): boolean {
    return this.dirty;
  }

  has(characterId: string): boolean {
    return this.value.characters.some((character) => character.id === characterId);
  }

  characterIds(): readonly string[] {
    return this.value.characters.map((character) => character.id);
  }

  /** 角色位只有在完整存档写入成功后才占用。 */
  createProfile(createSpec: (id: string) => NewCharacterSpec): { ok: true; character: CharacterSave } | { ok: false; reason: string } {
    if (this.value.characters.length >= MAX_CHARACTERS) return { ok: false, reason: `角色位已满，最多可创建 ${MAX_CHARACTERS} 个角色。` };
    if (!this._persistent) return { ok: false, reason: this.load.reason ?? '当前浏览器存档不可写，无法保存新角色。' };

    let serial = 1;
    while (this.has(`role-${serial}`)) serial++;
    const id = `role-${serial}`;
    const spec = createSpec(id);
    const created = createNewSaveData([{ ...spec, id }], this.clock());
    const character = created.characters[0]!;
    if (this.value.characters.some((entry) => entry.name.normalize('NFKC').toLowerCase() === character.name.normalize('NFKC').toLowerCase())) {
      return { ok: false, reason: '已存在同名角色，请换个名字。' };
    }

    this.sync();
    const result = writeSave({
      ...this.value,
      characters: [...this.value.characters, character],
      items: [...this.value.items, ...created.items],
    }, this.storage, this.clock(), this.lastStorageText);
    if (!result.ok) return { ok: false, reason: result.reason ?? '创建角色时写入存档失败。' };
    this.acceptWrite(result.data);
    return { ok: true, character };
  }

  /** 确保存档里有这个角色（没有就按 newCharacter 建）；返回角色记录 */
  ensureCharacter(characterId: string, name?: string): CharacterSave {
    let character = this.value.characters.find((entry) => entry.id === characterId);
    if (!character) {
      if (this.value.characters.length >= MAX_CHARACTERS) throw new Error('角色位已满');
      const spec = this.newCharacter(characterId) ?? { id: characterId };
      const created = createNewSaveData(
        [{ ...spec, id: characterId, name: name ?? spec.name, slots: spec.slots?.length ? spec.slots : this.defaultSlots(characterId), keybinds: spec.keybinds ?? defaultCharacterKeybinds(characterId, this.defaultSlots(characterId)).keybinds }],
        this.clock(),
      );
      this.value = { ...this.value, characters: [...this.value.characters, created.characters[0]!], items: [...this.value.items, ...created.items] };
      character = this.value.characters[this.value.characters.length - 1]!;
      this.markDirty();
    } else if (name !== undefined && name !== character.name) {
      this.patch(characterId, { name });
      character = this.value.characters.find((entry) => entry.id === characterId)!;
    }
    return character;
  }

  /** 某角色的背包（存档里没有就新建并标记待写）；之后穿脱 / 交易直接改它，改完由 flush() 同步回存档 */
  bagFor(characterId: string): EquipmentBag {
    let bag = this.bags.get(characterId);
    if (bag) return bag;
    const profile = this.ensureCharacter(characterId);
    const deps = isBaseProfessionId(profile.classId) ? { ...this.bagDeps, characterLevel: profile.level } : this.bagDeps;
    bag = bagFromSave(this.value, characterId, this.registry, deps)!;
    this.bags.set(characterId, bag);
    return bag;
  }

  /** 角色进度（等级 / 经验 / 面板快照 / 技能 / 通关记录 / 疲劳 / 技能槽）；存档里没有 = undefined */
  progressOf(characterId: string): CharacterProgress | undefined {
    const character = this.value.characters.find((entry) => entry.id === characterId);
    if (!character) return undefined;
    const { equipment: _equipment, inventory: _inventory, gold: _gold, materials: _materials, nextUid: _nextUid, ...progress } = character;
    return { ...progress, stats: { ...character.stats }, skillLevels: { ...character.skillLevels }, dungeonRecords: { ...character.dungeonRecords }, slots: [...character.slots], keybinds: character.keybinds };
  }

  /** 改角色进度（浅合并；dungeonRecords / skillLevels 整体替换，要追加先用 recordDungeonRun / 自己合并） */
  patch(characterId: string, changes: Partial<Omit<CharacterProgress, 'id'>>): void {
    this.ensureCharacter(characterId);
    this.value = { ...this.value, characters: this.value.characters.map((entry) => (entry.id === characterId ? { ...entry, ...changes, id: entry.id } : entry)) };
    this.markDirty();
  }

  // ---------- 键位（KeybindBacking） ----------

  getKeybinds(characterId: string): CharacterKeybindsSnapshot | undefined {
    const progress = this.progressOf(characterId);
    if (!progress) return undefined;
    return { characterId, keybinds: progress.keybinds, slots: progress.slots.every((slot) => slot === null) ? [...this.defaultSlots(progress.classId)] : [...progress.slots] };
  }

  setKeybinds(characterId: string, snapshot: CharacterKeybindsSnapshot): void {
    this.patch(characterId, { keybinds: snapshot.keybinds, slots: [...snapshot.slots] });
    for (const listener of [...this.listeners]) listener(characterId);
  }

  /** KeybindBacking 接口（keybind-store.ts 的 backing）：有记录才返回，没有 = 让存储按默认值建 */
  get(characterId: string): CharacterKeybindsSnapshot | undefined {
    return this.has(characterId) ? this.getKeybinds(characterId) : undefined;
  }

  set(characterId: string, snapshot: CharacterKeybindsSnapshot): void {
    this.setKeybinds(characterId, snapshot);
  }

  /** 订阅键位变更（流程层用它清缓存）；返回取消函数 */
  subscribe(listener: (characterId: string) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // ---------- 疲劳 / 副本 ----------

  setFatigue(characterId: string, value: number): void {
    this.patch(characterId, { fatigue: Math.max(0, Math.floor(value)) });
  }

  /** 一次地下城尝试写进通关记录（通关 → clearCount +1 / 最快用时 / 难度档；失败或退出不改记录） */
  recordDungeonRun(characterId: string, run: { readonly dungeonId: string; readonly difficulty: DungeonDifficulty; readonly ticks: number; readonly cleared: boolean }): DungeonRecord {
    this.ensureCharacter(characterId);
    const progress = this.progressOf(characterId)!;
    const record = recordDungeonAttempt(progress.dungeonRecords[run.dungeonId], run);
    this.patch(characterId, { dungeonRecords: { ...progress.dungeonRecords, [run.dungeonId]: record } });
    return record;
  }

  // ---------- 测试补给（仅 dev 入口调用，见 src/dev-grant.ts） ----------

  /**
   * 把一个角色的金币 / 点券 / 指定材料直接**设为**给定数量（不是「加」）并立即写盘；没给的字段不动。
   * 点券在角色的商城衣柜里。返回写盘后的钱包摘要（saved = 是否已落盘）。
   */
  setWallet(characterId: string, wallet: { readonly gold?: number; readonly cera?: number; readonly materials?: Readonly<Record<string, number>> }): { gold: number; cera: number; materials: Record<string, number>; saved: boolean } {
    const bag = this.bagFor(characterId);
    if (wallet.gold !== undefined) bag.state.gold = Math.max(0, Math.round(wallet.gold));
    for (const [itemId, count] of Object.entries(wallet.materials ?? {})) bag.state.materials[itemId] = Math.max(0, Math.round(count));
    if (wallet.cera !== undefined) {
      const current = this.progressOf(characterId)?.wardrobe ?? createInitialWardrobeState();
      this.patch(characterId, { wardrobe: { ...current, cera: Math.max(0, Math.round(wallet.cera)) } });
    }
    this.markDirty();
    const result = this.flush();
    return { gold: bag.state.gold, cera: this.progressOf(characterId)?.wardrobe?.cera ?? 0, materials: { ...bag.state.materials }, saved: result.ok };
  }

  // ---------- 设置 / 元信息 ----------

  patchSettings(changes: Partial<SaveSettings>): void {
    this.value = { ...this.value, settings: { ...this.value.settings, ...changes } };
    this.markDirty();
  }

  /** 改了主档里的东西之后调一下（flush 只在有改动时写盘） */
  markDirty(): void {
    this.dirty = true;
  }

  /** 把内存里的背包状态同步回主档（角色记录原位替换，实例表增删） */
  sync(): void {
    for (const [characterId, bag] of this.bags) {
      const progress = this.progressOf(characterId);
      if (!progress) continue;
      this.value = upsertCharacter(this.value, { ...progress, skillLevels: progress.skillLevels, bag: bag.toJSON() });
    }
  }

  /** 写盘：同步背包 → 累计游戏时长 → writeSave。不持久化（见 persistent）时只同步内存并返回原因。 */
  flush(): SaveWriteResult {
    this.sync();
    const now = this.clock();
    const played = Math.max(0, (now - this.lastFlushAt) / 1000);
    this.lastFlushAt = now;
    this.value = { ...this.value, meta: { ...this.value.meta, playTimeSeconds: this.value.meta.playTimeSeconds + played } };
    if (!this._persistent) {
      this.dirty = false;
      this.lastWritten = SaveStore.snapshotOf(this.value);
      return { ok: false, reason: this.load.reason ?? '当前存档不可写（来自更新版本或已损坏）', backupWritten: false, data: this.value };
    }
    const result = writeSave(this.value, this.storage, now, this.lastStorageText);
    if (result.ok) this.acceptWrite(result.data);
    return result;
  }

  private acceptWrite(data: SaveData): void {
    this.value = data;
    this.dirty = false;
    this.lastWritten = SaveStore.snapshotOf(data);
    this.lastStorageText = JSON.stringify(data);
  }

  /** 有改动才写（改动 = 调过 markDirty，或内存里的角色 / 物品 / 设置与上次写盘时不同——面板是直接改 EquipmentBag 的） */
  flushIfDirty(): SaveWriteResult | undefined {
    this.sync();
    if (!this.dirty && SaveStore.snapshotOf(this.value) === this.lastWritten) return undefined;
    return this.flush();
  }

  /** 角色记录 + 实例表 + 设置的序列化（不含每次写盘都会变的 meta），用来发现「面板直接改了背包」这类改动 */
  private static snapshotOf(data: SaveData): string {
    return JSON.stringify({ characters: data.characters, items: data.items, settings: data.settings });
  }

  /**
   * 显式重开（玩家在标题页确认「存档损坏 / 来自更新版本，仍然开始新游戏」）：
   * 清掉主档 / 备份 / 隔离档，给一份空档并立即写盘；之后 persistent = true。
   */
  startNewGame(): SaveLoadResult {
    clearSave(this.storage);
    this.lastStorageText = null;
    this.bags.clear();
    this.value = { ...createNewSaveData([], this.clock()) };
    this._persistent = this.storage !== null;
    this.dirty = true;
    const result = this.flush();
    const status: SaveLoadStatus = result.ok ? 'empty' : 'unavailable';
    return { status, data: this.value, fromVersion: null, migrated: false, repaired: [], recoveredFromBackup: false, importedLegacyKeybinds: [], ...(result.ok ? {} : { reason: result.reason }) };
  }
}
