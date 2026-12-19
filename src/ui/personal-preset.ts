/**
 * 个人键位配置与技能加点方案的独立持久化备份 / 导出 / 导入（纯 UI 存储层，不依赖 Phaser）。
 *
 * 设计目标：
 * - 独立于主存档（dnf70.save.v2），存在专属 key（dnf70.personal-preset.v1）中，删档 / 重开 / 建新角不会清空；
 * - 支持一键导出为 `personal-preset.local.json`（已被 .gitignore 排除，绝不入 Git、绝不影响协作者设置）；
 * - 若用户把导出的文件放入本机 `public/personal-preset.local.json`，即使清浏览器缓存或换端口也能一键/自动恢复。
 */

import { SLOT_COUNT } from '../sim/combat/skills';
import { normalizeKeybinds, type Keybinds } from '../sim/keybinds';
import { readJson, writeJson, type StorageLike } from './storage';

export const PERSONAL_PRESET_STORAGE_KEY = 'dnf70.personal-preset.v1';
export const LOCAL_PRESET_URL = './personal-preset.local.json';

export interface CharacterPresetEntry {
  readonly classId: string;
  readonly keybinds: Keybinds;
  readonly slots: readonly (string | null)[];
  readonly skillLevels: Readonly<Record<string, number>>;
  readonly commandLocks: Readonly<Record<string, boolean>>;
  readonly autoFire?: Readonly<Record<string, boolean>>;
  readonly savedAt: number;
}

export interface PersonalPresetFile {
  readonly schemaVersion: 1;
  readonly presets: Readonly<Record<string, CharacterPresetEntry>>;
}

function normalizeSlots(raw: unknown): (string | null)[] {
  const out: (string | null)[] = Array.from({ length: SLOT_COUNT }, () => null);
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < SLOT_COUNT && i < raw.length; i++) {
    const v = raw[i];
    out[i] = typeof v === 'string' && v.trim().length > 0 ? v : null;
  }
  return out;
}

function normalizeLevels(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      out[k] = Math.floor(v);
    }
  }
  return out;
}

function normalizeLocks(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function normalizeEntry(classIdHint: string, raw: unknown): CharacterPresetEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const classId = typeof obj.classId === 'string' && obj.classId.trim() ? obj.classId.trim() : classIdHint;
  if (!classId) return null;
  return {
    classId,
    keybinds: normalizeKeybinds(obj.keybinds),
    slots: normalizeSlots(obj.slots),
    skillLevels: normalizeLevels(obj.skillLevels),
    commandLocks: normalizeLocks(obj.commandLocks),
    ...(obj.autoFire !== undefined ? { autoFire: normalizeLocks(obj.autoFire) } : {}),
    savedAt: typeof obj.savedAt === 'number' && Number.isFinite(obj.savedAt) ? Math.floor(obj.savedAt) : Date.now(),
  };
}

export function normalizePersonalPresetFile(raw: unknown): PersonalPresetFile {
  const presets: Record<string, CharacterPresetEntry> = {};
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.presets === 'object' && obj.presets !== null) {
      for (const [key, value] of Object.entries(obj.presets as Record<string, unknown>)) {
        const entry = normalizeEntry(key, value);
        if (entry) presets[entry.classId] = entry;
      }
    } else if (typeof obj.classId === 'string') {
      const single = normalizeEntry(obj.classId, obj);
      if (single) presets[single.classId] = single;
    }
  }
  return { schemaVersion: 1, presets };
}

export function loadPersonalPresetFile(storage: StorageLike | null): PersonalPresetFile {
  return normalizePersonalPresetFile(readJson(storage, PERSONAL_PRESET_STORAGE_KEY));
}

export function savePersonalPresetEntry(storage: StorageLike | null, entry: CharacterPresetEntry): PersonalPresetFile {
  const current = loadPersonalPresetFile(storage);
  const normalized = normalizeEntry(entry.classId, entry) ?? entry;
  const next: PersonalPresetFile = {
    schemaVersion: 1,
    presets: { ...current.presets, [normalized.classId]: normalized },
  };
  writeJson(storage, PERSONAL_PRESET_STORAGE_KEY, next);
  return next;
}

export function mergePersonalPresetFile(storage: StorageLike | null, incoming: PersonalPresetFile): PersonalPresetFile {
  const current = loadPersonalPresetFile(storage);
  const next: PersonalPresetFile = {
    schemaVersion: 1,
    presets: { ...current.presets, ...incoming.presets },
  };
  writeJson(storage, PERSONAL_PRESET_STORAGE_KEY, next);
  return next;
}

export function getPersonalPresetEntry(
  storage: StorageLike | null,
  classId: string,
  localFallback?: PersonalPresetFile | null,
): CharacterPresetEntry | undefined {
  const local = loadPersonalPresetFile(storage).presets[classId];
  const fallback = localFallback?.presets[classId];
  if (local && fallback) {
    return fallback.savedAt > local.savedAt ? fallback : local;
  }
  return local ?? fallback;
}

export function parsePersonalPresetJson(text: string): { ok: true; file: PersonalPresetFile } | { ok: false; reason: string } {
  try {
    const parsed = JSON.parse(text) as unknown;
    const file = normalizePersonalPresetFile(parsed);
    if (Object.keys(file.presets).length === 0) {
      return { ok: false, reason: 'JSON 中未找到有效的键位或加点预设。' };
    }
    return { ok: true, file };
  } catch {
    return { ok: false, reason: '配置文件不是合法的 JSON 格式。' };
  }
}

export function serializePersonalPresetFile(file: PersonalPresetFile): string {
  return JSON.stringify(file, null, 2);
}

/** 静默读取本机私有兜底文件 public/personal-preset.local.json（不存在时返回 null，不产生报错） */
export async function fetchLocalPersonalPreset(): Promise<PersonalPresetFile | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(`${LOCAL_PRESET_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const text = await res.text();
    const parsed = parsePersonalPresetJson(text);
    return parsed.ok ? parsed.file : null;
  } catch {
    return null;
  }
}

/** 触发浏览器下载个人配置 JSON（放入 public/personal-preset.local.json 即可永久防清缓存丢失） */
export function downloadPersonalPresetJson(file: PersonalPresetFile, filename = 'personal-preset.local.json'): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([serializePersonalPresetFile(file)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 弹出文件选择器读取本地 JSON 备份 */
export function pickPersonalPresetFile(): Promise<string | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      file.text().then(resolve, () => resolve(null));
    });
    input.click();
  });
}
