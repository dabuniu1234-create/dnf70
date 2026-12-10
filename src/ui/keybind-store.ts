/**
 * 键位（按角色）存取：UI 唯一读写键位表的入口。
 *
 * - 数据结构复用存档层的 CharacterKeybindsSnapshot（角色 → keybinds + slots），读入一律经过 normalize；
 * - 改键冲突由规则层 rebind() 处理（与占用者交换），这里只负责持久化与通知；
 * - 持久化两种 backing（二选一，接口不变）：
 *   · backing（t19 起推荐）：键位 / 技能槽进版本化存档 SaveData.characters[].keybinds / slots（src/ui/storage.ts 的 SaveStore），
 *     与背包 / 通关记录同一个档，一起迁移；
 *   · 旧 key（KEYBIND_STORAGE_KEY）：没有传 backing 时沿用，兼容仍在单独读写键位的调用方；
 *     首次进入主档时由 loadSave 把它并入主档（只导一次，见 docs/api/save.md）。
 * 本文件不碰 DOM：存储通过 StorageLike 注入，可在 node 里用 MemoryStorage 单测。
 */

import { defaultCharacterKeybinds, normalizeCharacterKeybinds, type CharacterKeybindsSnapshot } from '../save';
import type { Action } from '../sim/input';
import { rebind, type RebindResult } from '../sim/keybinds';
import type { StorageLike } from './storage';
import { readJson, writeJson } from './storage';

export const KEYBIND_STORAGE_KEY = 'dnf70.keybinds.v2';

export interface RebindOutcome extends RebindResult {
  snapshot: CharacterKeybindsSnapshot;
}

export interface KeybindStore {
  /** 某角色的键位快照（永远合法；没有记录 = 默认键位 + defaultSlots） */
  get(characterId: string): CharacterKeybindsSnapshot;
  /** 把 action 改绑到 code（冲突自动交换），立即持久化并通知订阅者 */
  rebind(characterId: string, action: Action, code: string): RebindOutcome;
  /** 技能槽摆放（技能窗口任务用）：长度补齐 / 截断到 SLOT_COUNT */
  setSlots(characterId: string, slots: readonly (string | null)[]): CharacterKeybindsSnapshot;
  /** 恢复默认键位（技能槽摆放不动） */
  resetKeybinds(characterId: string): CharacterKeybindsSnapshot;
  /** 订阅变更；返回取消函数 */
  subscribe(listener: (characterId: string, snapshot: CharacterKeybindsSnapshot) => void): () => void;
}

/** 键位的替身存储（版本化存档 SaveStore 实现它）：有记录才返回，没有 = 让存储按默认值建 */
export interface KeybindBacking {
  get(characterId: string): CharacterKeybindsSnapshot | undefined;
  set(characterId: string, snapshot: CharacterKeybindsSnapshot): void;
}

export interface KeybindStoreOptions {
  /** 旧 key 的存储（null = 只在内存里，本局有效）；传了 backing 时不再使用 */
  storage: StorageLike | null;
  /** 新建角色 / 无记录时的默认技能槽（缺省全空） */
  defaultSlots?: (characterId: string) => readonly (string | null)[];
  /** 版本化存档（t19）：有它时键位 / 技能槽进主档而不是旧 key */
  backing?: KeybindBacking;
}

interface StoredFile {
  schemaVersion: 1;
  characters: Record<string, unknown>;
}

export function createKeybindStore(options: KeybindStoreOptions): KeybindStore {
  const storage = options.storage;
  const backing = options.backing;
  const file: StoredFile = backing ? { schemaVersion: 1, characters: {} } : loadFile(storage);
  const listeners = new Set<(characterId: string, snapshot: CharacterKeybindsSnapshot) => void>();

  const defaultsFor = (characterId: string): CharacterKeybindsSnapshot =>
    defaultCharacterKeybinds(characterId, options.defaultSlots?.(characterId) ?? []);

  const persist = (): void => {
    if (backing) return;
    writeJson(storage, KEYBIND_STORAGE_KEY, { schemaVersion: 1, characters: file.characters } satisfies StoredFile);
  };

  const commit = (characterId: string, snapshot: CharacterKeybindsSnapshot): CharacterKeybindsSnapshot => {
    if (backing) backing.set(characterId, snapshot);
    else file.characters[characterId] = { characterId, keybinds: snapshot.keybinds, slots: snapshot.slots };
    persist();
    for (const listener of [...listeners]) listener(characterId, snapshot);
    return snapshot;
  };

  const get = (characterId: string): CharacterKeybindsSnapshot => {
    const raw = backing ? backing.get(characterId) : file.characters[characterId];
    if (raw === undefined) return defaultsFor(characterId);
    const snapshot = normalizeCharacterKeybinds(raw);
    // 旧记录没有 slots（全空）：补默认技能槽
    return snapshot.slots.every((slot) => slot === null) ? { ...snapshot, slots: [...defaultsFor(characterId).slots] } : snapshot;
  };

  return {
    get,
    rebind(characterId, action, code) {
      const current = get(characterId);
      const result = rebind(current.keybinds, action, code);
      return { ...result, snapshot: commit(characterId, { ...current, keybinds: result.next }) };
    },
    setSlots(characterId, slots) {
      const current = get(characterId);
      const next = normalizeCharacterKeybinds({ characterId, keybinds: current.keybinds, slots });
      return commit(characterId, { ...current, slots: next.slots });
    },
    resetKeybinds(characterId) {
      const current = get(characterId);
      return commit(characterId, { ...current, keybinds: defaultCharacterKeybinds(characterId).keybinds });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function loadFile(storage: StorageLike | null): StoredFile {
  const raw = readJson(storage, KEYBIND_STORAGE_KEY);
  if (typeof raw === 'object' && raw !== null) {
    const source = raw as Partial<StoredFile>;
    if (source.schemaVersion === 1 && typeof source.characters === 'object' && source.characters !== null) {
      return { schemaVersion: 1, characters: { ...source.characters } };
    }
  }
  return { schemaVersion: 1, characters: {} };
}
