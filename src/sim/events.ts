/**
 * 事件总线：规则层 → 表现层的唯一单向通道。
 *
 * 规则层只 emit 事实（跳了、落地了、命中了），表现层订阅后播放特效 / 音效 / 飘字。
 * 表现层永远不往规则层写状态。
 */

export type Listener<T> = (payload: T) => void;

export interface EventBus<E extends Record<string, unknown>> {
  /** 订阅，返回取消函数 */
  on<K extends keyof E & string>(type: K, listener: Listener<E[K]>): () => void;
  once<K extends keyof E & string>(type: K, listener: Listener<E[K]>): () => void;
  off<K extends keyof E & string>(type: K, listener: Listener<E[K]>): void;
  emit<K extends keyof E & string>(type: K, payload: E[K]): void;
  /** 清空全部订阅（场景销毁时调用） */
  clear(): void;
}

export function createEventBus<E extends Record<string, unknown>>(): EventBus<E> {
  const listeners = new Map<keyof E & string, Set<Listener<never>>>();

  const add = <K extends keyof E & string>(type: K, listener: Listener<E[K]>, once: boolean): (() => void) => {
    let set = listeners.get(type);
    if (!set) {
      set = new Set();
      listeners.set(type, set);
    }
    const wrapped = once
      ? ((payload: E[K]) => {
          remove();
          listener(payload);
        }) as Listener<never>
      : (listener as Listener<never>);
    set.add(wrapped);
    const remove = (): void => {
      set?.delete(wrapped);
    };
    return remove;
  };

  return {
    on(type, listener) {
      return add(type, listener, false);
    },
    once(type, listener) {
      return add(type, listener, true);
    },
    off(type, listener) {
      listeners.get(type)?.delete(listener as Listener<never>);
    },
    emit(type, payload) {
      const set = listeners.get(type);
      if (!set) return;
      for (const listener of [...set]) {
        (listener as Listener<E[typeof type]>)(payload);
      }
    },
    clear() {
      listeners.clear();
    },
  };
}

/** 玩家空间事件载荷：x 横向、y 纵深（0 后 → 前）、z 高度。 */
export interface PositionPayload {
  x: number;
  y: number;
  z: number;
}

/** 规则层事件目录。新增事件在这里登记，表现层按名字订阅。 */
export interface SimEvents extends Record<string, unknown> {
  /** 玩家起跳 */
  'player:jump': PositionPayload;
  /** 玩家落地，impact = 落地时的竖直速度绝对值（像素/秒） */
  'player:land': PositionPayload & { impact: number };
  /** 玩家按下攻击（帧数据与命中由战斗模块扩展） */
  'player:attack': PositionPayload & { facing: 1 | -1 };
  /** 每个规则步结束时发出 */
  'sim:tick': { tick: number };
}

export type SimEventBus = EventBus<SimEvents>;
