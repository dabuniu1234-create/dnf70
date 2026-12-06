/**
 * 浏览器存储适配器：localStorage 的实际读写只允许发生在 src/ui（规则层 / 存档规则见 src/save）。
 *
 * 一期先只承接「键位按角色存档」（src/ui/keybind-store.ts）；完整 SaveData（角色 / 装备 / 背包…）的
 * 读写与迁移链由存档任务在本文件继续实现，接口保持 StorageLike 不变。
 * 隐私模式 / 禁用存储时 localStorage 会抛异常：退回内存，游戏照常可玩（只是重启后改键丢失）。
 */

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
