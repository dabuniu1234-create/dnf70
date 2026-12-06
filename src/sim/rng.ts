/**
 * 种子随机数（mulberry32）。
 *
 * 规则层的所有随机都必须来自这里并带种子，保证同一种子下可复现
 * （掉落、刷怪位置、AI 抖动等）。表现层的纯视觉随机（粒子）可以不用。
 */

export interface Rng {
  readonly seed: number;
  /** [0, 1) */
  next(): number;
  /** [min, max) */
  range(min: number, max: number): number;
  /** 整数 [min, max]（闭区间） */
  int(min: number, max: number): number;
  /** 概率 p ∈ [0,1] */
  chance(p: number): boolean;
  /** 从非空数组等概率取一个 */
  pick<T>(items: readonly T[]): T;
}

export function createRng(seed: number): Rng {
  const normalized = (Math.floor(Number.isFinite(seed) ? seed : 0) >>> 0) || 0x9e3779b9;
  let state = normalized;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    seed: normalized,
    next,
    range(min, max) {
      if (!(max > min)) return min;
      return min + (max - min) * next();
    },
    int(min, max) {
      if (!(max >= min)) return min;
      const lo = Math.ceil(min);
      const hi = Math.floor(max);
      return lo + Math.floor(next() * (hi - lo + 1));
    },
    chance(p) {
      return next() < p;
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new Error('Rng.pick: 空数组');
      return items[Math.min(items.length - 1, Math.floor(next() * items.length))] as T;
    },
  };
}
