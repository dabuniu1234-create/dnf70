/**
 * OhMyGame 试玩桥（game_use 契约）。
 *
 * globalThis.__OHMYGAME_PLAYTEST__ 可提供 snapshot() / reset() / setSeed(seed) / step(ms)，
 * game_use 会报告它找到了哪些并按需调用。snapshot() 必须返回可 JSON 序列化的纯数据。
 * 正常游玩不得依赖这个桥；它只是给自动化试玩用的后门。
 *
 * 多人 SDK 也可能往同一个对象上挂 snapshot，所以这里是「合并」而不是「替换」。
 */

export interface PlaytestBridge {
  snapshot?: () => unknown;
  reset?: () => void;
  setSeed?: (seed: number) => void;
  step?: (milliseconds: number) => void;
  [method: string]: unknown;
}

/** 当前场景需要实现的试玩接口 */
export interface PlaytestTarget {
  snapshot(): unknown;
  reset(): void;
  setSeed(seed: number): void;
  step(milliseconds: number): void;
}

let current: PlaytestTarget | null = null;

/** 场景 create() 时设置，shutdown 时置 null */
export function setPlaytestTarget(target: PlaytestTarget | null): void {
  current = target;
}

export function getPlaytestTarget(): PlaytestTarget | null {
  return current;
}

type PlaytestScope = { __OHMYGAME_PLAYTEST__?: unknown };

export function installPlaytestBridge(scope: PlaytestScope = globalThis as PlaytestScope): () => void {
  const existing = scope.__OHMYGAME_PLAYTEST__;
  if (existing !== undefined && (typeof existing !== 'object' || existing === null)) return () => {};
  const bridge = (existing ?? {}) as PlaytestBridge;
  // 别人已经提供的方法不覆盖
  bridge.snapshot ??= (): unknown => current?.snapshot() ?? { scene: 'boot' };
  bridge.reset ??= (): void => {
    current?.reset();
  };
  bridge.setSeed ??= (seed: number): void => {
    current?.setSeed(seed);
  };
  bridge.step ??= (milliseconds: number): void => {
    current?.step(milliseconds);
  };
  scope.__OHMYGAME_PLAYTEST__ = bridge;
  return () => {
    if (scope.__OHMYGAME_PLAYTEST__ !== bridge) return;
    if (existing === undefined) delete scope.__OHMYGAME_PLAYTEST__;
    else scope.__OHMYGAME_PLAYTEST__ = existing;
  };
}

declare global {
  interface Window {
    __OHMYGAME_TUNING__?: { set(id: string, value: number | boolean): void };
    __OHMYGAME_PLAYTEST__?: PlaytestBridge;
  }
}
