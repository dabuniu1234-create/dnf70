/**
 * 调参表 · 浏览器侧（OhMyGame Tune 面板契约）。
 *
 * - 用 fetch 读取 public/tuning.json（不能 import：dev server 会在文件变化时整页刷新，丢掉游戏状态）；
 * - 暴露 window.__OHMYGAME_TUNING__.set(id, value)，Tune 面板拖滑块时实时写入；
 * - 规则层通过 store.resolved() 拿具名参数，每次使用时重新读取，所以新值立刻生效；
 * - 读取失败时回退默认值，游戏照常启动。
 */

import { coerceValue, defaultTuningValues, definitionOf, parseTuningFile, resolveTuning, type ParsedTuning, type ResolvedTuning, type TuningValue } from './sim/tuning';

export interface TuningStore {
  /** 当前值（按 id）。只在 set() 中变更；外部只读 */
  readonly values: Readonly<Record<string, TuningValue>>;
  /** 读取 / 解析阶段的问题说明（空数组 = 文件完全合法） */
  readonly errors: readonly string[];
  get(id: string): TuningValue | undefined;
  /** 设置单个调参项：未知 id 或非法值返回 false */
  set(id: string, value: TuningValue): boolean;
  /** 规则层消费的具名参数（每次调用都重新解析） */
  resolved(): ResolvedTuning;
  /** 订阅变更，返回取消函数 */
  onChange(listener: (id: string, value: TuningValue) => void): () => void;
}

export function createTuningStore(initial: ParsedTuning = { values: defaultTuningValues(), errors: [] }): TuningStore {
  const values: Record<string, TuningValue> = { ...initial.values };
  const listeners = new Set<(id: string, value: TuningValue) => void>();
  return {
    values,
    errors: [...initial.errors],
    get(id) {
      return values[id];
    },
    set(id, value) {
      const def = definitionOf(id);
      if (!def) return false;
      const coerced = coerceValue(def, value);
      if (coerced === undefined) return false;
      values[id] = coerced;
      for (const listener of [...listeners]) listener(id, coerced);
      return true;
    },
    resolved() {
      return resolveTuning(values);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** 读取 public/tuning.json 并建立 store。永不抛错：失败则用默认值启动。 */
export async function loadTuning(url: string = 'tuning.json', scope: Pick<Window, 'fetch'> = window): Promise<TuningStore> {
  let parsed: ParsedTuning;
  try {
    const response = await scope.fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    parsed = parseTuningFile(await response.json());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    parsed = { values: defaultTuningValues(), errors: [`读取 ${url} 失败，使用默认调参：${message}`] };
  }
  if (parsed.errors.length > 0) console.warn('[tuning]', parsed.errors.join('；'));
  return createTuningStore(parsed);
}

/** 安装 window.__OHMYGAME_TUNING__ = { set }。返回卸载函数。 */
export function installTuningBridge(store: TuningStore, scope: Pick<Window, '__OHMYGAME_TUNING__'> = window): () => void {
  const bridge = {
    set(id: string, value: TuningValue): void {
      store.set(id, value);
    },
  };
  const previous = scope.__OHMYGAME_TUNING__;
  scope.__OHMYGAME_TUNING__ = bridge;
  return () => {
    if (scope.__OHMYGAME_TUNING__ === bridge) scope.__OHMYGAME_TUNING__ = previous;
  };
}
