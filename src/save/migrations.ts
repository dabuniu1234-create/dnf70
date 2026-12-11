/**
 * 存档迁移链 · 纯规则层（main-design §7.4）。
 *
 * - 只升不降：读到 schemaVersion < 当前版本时按 MIGRATIONS[v] 依次执行 v → v+1 … → 当前；每个迁移函数是纯函数、可单测；
 * - 迁移只补默认值 / 改字段名，不删除玩家数据：无法映射的字段放进 `_legacy`；
 * - 迁移前先备份原档（备份这件事发生在存储层，这里通过 hooks.backup 注入；返回 false = 备份失败 → 中止，不改动原档）；
 * - 迁移失败不覆盖原档（返回 ok=false 且 overwriteAllowed=false，由调用方提示玩家）；
 * - 高于当前版本的档原样保留（返回 ok=false，overwriteAllowed=false）；
 * - 损坏（不是 JSON / 不是对象 / 版本号不认识）→ 拒绝：不把它当成空档去覆盖。
 *
 * v0 → v1：v0 = 存档系统上线前的「键位档」（src/ui/keybind-store.ts 的 dnf70.keybinds.v2：characters 是 Record 而不是数组、
 * 没有 items / meta）。迁移成 v1 骨架（每个出现过的角色一条记录，键位 / 技能槽并入），物品 / 金币等由新建角色流程补齐。
 */

import { normalizeSaveData } from './normalize';
import { MAX_CHARACTERS, SAVE_SCHEMA_VERSION, validateSaveData, type SaveData } from './schema';

export type MigrationFn = (raw: Record<string, unknown>) => unknown;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * vN → vN+1 的迁移表（键 = 起始版本号）。以后每升一版：SAVE_SCHEMA_VERSION + 1，并在这里追加一个纯函数。
 * 约定：迁移函数拿到的一定是对象；返回下一版本的未知结构（最后会经 normalize + validate 变成合法 SaveData）。
 */
export const MIGRATIONS: Readonly<Record<number, MigrationFn>> = Object.freeze({
  0: migrateV0ToV1,
  1: migrateV1ToV2,
});

/** 原来以职业 ID 存档，保留它作为旧角色的实例 ID 与物品归属。 */
export function migrateV1ToV2(raw: Record<string, unknown>): unknown {
  return {
    ...raw,
    schemaVersion: 2,
    characters: Array.isArray(raw.characters)
      ? raw.characters.map((entry: unknown) => isObject(entry) ? { ...entry, classId: entry.id } : entry)
      : raw.characters,
  };
}

/** v0（旧键位档）→ v1 骨架：characters: Record<id, {keybinds, slots}> → characters[]；认不出的顶层字段进 _legacy */
export function migrateV0ToV1(raw: Record<string, unknown>): unknown {
  const legacy: Record<string, unknown> = {};
  const characters: Record<string, unknown>[] = [];
  const rawCharacters = isObject(raw.characters) ? raw.characters : {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'schemaVersion' || key === 'characters') continue;
    legacy[key] = value;
  }
  for (const [id, entry] of Object.entries(rawCharacters)) {
    if (!isObject(entry)) {
      legacy[`character:${id}`] = entry;
      continue;
    }
    const unknown: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(entry)) {
      if (key === 'characterId' || key === 'keybinds' || key === 'slots') continue;
      unknown[key] = value;
    }
    if (Object.keys(unknown).length > 0) legacy[`character:${id}`] = unknown;
    characters.push({
      id,
      name: id,
      level: 1,
      exp: 0,
      sp: 0,
      tp: 0,
      stats: {},
      skillLevels: {},
      equipment: {},
      inventory: [],
      gold: 0,
      materials: {},
      dungeonRecords: {},
      // fatigue 缺省 → normalize 补满（新角色）
      slots: Array.isArray(entry.slots) ? entry.slots : [],
      keybinds: isObject(entry.keybinds) ? entry.keybinds : {},
      nextUid: 1,
    });
  }
  return {
    schemaVersion: 1,
    characters,
    items: [],
    settings: {},
    meta: {},
    ...(Object.keys(legacy).length > 0 ? { _legacy: { v0: legacy } } : {}),
  };
}

/**
 * 识别文档版本：旧键位档（characters 是 Record、没有 items；它自己的 schemaVersion 也是 1，所以先按形状认）= 0；
 * 其余看数字 schemaVersion；认不出 = null。
 */
export function detectSaveVersion(raw: unknown): number | null {
  if (!isObject(raw)) return null;
  if (isObject(raw.characters) && !Array.isArray(raw.characters) && !('items' in raw)) return 0;
  const version = raw.schemaVersion;
  if (typeof version === 'number' && Number.isInteger(version) && version >= 0) return version;
  return null;
}

export interface MigrateHooks {
  /** 迁移 / 覆盖之前把原档原文备份；返回 false = 备份失败（迁移中止，不改动原档） */
  readonly backup?: (rawText: string) => boolean;
  /** 替换迁移表（缺省 MIGRATIONS；单测用它注入会失败的步骤） */
  readonly migrations?: Readonly<Record<number, MigrationFn>>;
}

export type MigrateOutcome =
  | { readonly ok: true; readonly data: SaveData; readonly fromVersion: number; readonly migrated: boolean; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly reason: string; readonly fromVersion: number | null; readonly overwriteAllowed: boolean };

/**
 * 原档文本 → 当前版本 SaveData。纯函数：备份等副作用全部通过 hooks 注入。
 * overwriteAllowed：false = 调用方不得覆盖原档（损坏 / 更新版本 / 迁移失败）；true = 可以放心写新档（目前只会在「空文本」时出现）。
 */
export function migrateSave(rawText: string, hooks: MigrateHooks = {}): MigrateOutcome {
  const refuse = (reason: string, fromVersion: number | null, overwriteAllowed = false): MigrateOutcome => ({ ok: false, reason, fromVersion, overwriteAllowed });
  if (typeof rawText !== 'string' || rawText.trim().length === 0) return refuse('存档为空', null, true);
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return refuse('存档不是合法的 JSON', null);
  }
  const fromVersion = detectSaveVersion(parsed);
  if (fromVersion === null) return refuse('存档结构无法识别（缺少版本号）', null);
  if (fromVersion > SAVE_SCHEMA_VERSION) return refuse(`存档版本 ${fromVersion} 高于当前程序支持的 ${SAVE_SCHEMA_VERSION}（请更新游戏）`, fromVersion);
  let current: unknown = parsed;
  if (fromVersion < SAVE_SCHEMA_VERSION) {
    if (hooks.backup && hooks.backup(rawText) === false) return refuse('迁移前备份失败，未改动原档', fromVersion);
    try {
      const chain = hooks.migrations ?? MIGRATIONS;
      for (let version = fromVersion; version < SAVE_SCHEMA_VERSION; version++) {
        const step = chain[version];
        if (!step) return refuse(`缺少 v${version} → v${version + 1} 的迁移函数`, fromVersion);
        current = step(isObject(current) ? current : {});
      }
    } catch (error) {
      return refuse(`迁移 v${fromVersion} → v${SAVE_SCHEMA_VERSION} 失败：${error instanceof Error ? error.message : String(error)}`, fromVersion);
    }
  }
  const normalized = normalizeSaveData(current);
  if (!normalized) return refuse('迁移后的存档结构不合法', fromVersion);
  const check = validateSaveData(normalized.data);
  if (!check.ok) return refuse(`存档内容不合法：${check.reason}`, fromVersion);
  return { ok: true, data: check.data, fromVersion, migrated: fromVersion < SAVE_SCHEMA_VERSION, warnings: normalized.warnings };
}

/**
 * 把旧键位档并入一份已有的存档（由 meta.legacyKeybindsImported 记录是否已导入）：
 * 存档里已有的角色 → 键位 / 技能槽以旧档为准（旧档技能槽全空时保留存档里的）；没有的角色 → 建一条空记录（物品由新建角色流程补）。
 */
export function importLegacyKeybinds(data: SaveData, legacyRaw: unknown): { data: SaveData; imported: readonly string[] } {
  const isLegacy = isObject(legacyRaw) && isObject(legacyRaw.characters);
  if (!isLegacy || data.meta.legacyKeybindsImported) return { data, imported: [] };
  const imported: string[] = [];
  const characters = data.characters.map((character) => ({ ...character }));
  const migrated = migrateSave(JSON.stringify(legacyRaw));
  if (!migrated.ok) return { data, imported };
  for (const legacy of migrated.data.characters) {
    const target = characters.find((character) => character.id === legacy.id);
    if (target) {
      target.keybinds = legacy.keybinds;
      if (legacy.slots.some((slot) => slot !== null)) target.slots = legacy.slots;
      // 旧档的 uid 序列没有记录：至少不要和已有实例撞号
      target.nextUid = Math.max(target.nextUid, legacy.nextUid);
    } else if (characters.length < MAX_CHARACTERS) {
      // 旧档里只有键位记录、存档里还没有的角色：建一条空进度（等级 1 / 空背包），第一次进游戏时由新建角色流程补初始装备
      characters.push({ ...legacy, level: 1, stats: legacy.stats });
    } else continue;
    imported.push(legacy.id);
  }
  return {
    data: { ...data, characters, meta: { ...data.meta, legacyKeybindsImported: true } },
    imported,
  };
}
