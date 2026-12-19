/**
 * 事件总线：规则层 → 表现层的唯一单向通道。
 *
 * 规则层只 emit 事实（跳了、落地了、命中了），表现层订阅后播放特效 / 音效 / 飘字。
 * 表现层永远不往规则层写状态。
 */

import type { Element } from './stats/types';

export type Listener<T> = (payload: T) => void;

export interface EventBus<E extends Record<string, unknown>> {
  /** 订阅，返回取消函数 */
  on<K extends keyof E & string>(type: K, listener: (payload: E[K]) => void): () => void;
  once<K extends keyof E & string>(type: K, listener: (payload: E[K]) => void): () => void;
  off<K extends keyof E & string>(type: K, listener: (payload: E[K]) => void): void;
  emit<K extends keyof E & string>(type: K, payload: E[K]): void;
  /** 清空全部订阅（场景销毁时调用） */
  clear(): void;
}

type AnyListener = (payload: never) => void;

export function createEventBus<E extends Record<string, unknown>>(): EventBus<E> {
  const listeners = new Map<keyof E & string, Set<AnyListener>>();

  const add = <K extends keyof E & string>(type: K, listener: (payload: E[K]) => void, once: boolean): (() => void) => {
    let set = listeners.get(type);
    if (!set) {
      set = new Set();
      listeners.set(type, set);
    }
    let wrapped: AnyListener;
    if (once) {
      wrapped = ((payload: E[K]) => {
        set?.delete(wrapped);
        listener(payload);
      }) as AnyListener;
    } else {
      wrapped = listener as AnyListener;
    }
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  };

  return {
    on(type, listener) {
      return add(type, listener, false);
    },
    once(type, listener) {
      return add(type, listener, true);
    },
    off(type, listener) {
      listeners.get(type)?.delete(listener as AnyListener);
    },
    emit(type, payload) {
      const set = listeners.get(type);
      if (!set) return;
      for (const listener of [...set]) {
        (listener as (payload: E[typeof type]) => void)(payload);
      }
    },
    clear() {
      listeners.clear();
    },
  };
}

/** 空间事件载荷：x 横向、y 纵深（0 后 → 前）、z 高度。 */
export interface PositionPayload {
  x: number;
  y: number;
  z: number;
}

export type EntityKind = 'player' | 'enemy' | 'dummy';
export type EntityState = 'idle' | 'move' | 'jump' | 'attack' | 'skill' | 'hit' | 'airborne' | 'down' | 'dead';

export type CastRejectionReason = 'unknown' | 'noSkill' | 'cooldown' | 'mp' | 'state' | 'busy';

/** 武器特效触发视觉类型（规则层发出事实，表现层按 kind 播特效与触发飘字） */
export type WeaponProcKind =
  | 'meteor'
  | 'lightning'
  | 'red_lightning'
  | 'explosion'
  | 'blood_butterfly'
  | 'poison_mist'
  | 'dark_slash'
  | 'ghost_scream'
  | 'dimension_slash'
  | 'holy_swords'
  | 'ice_prison'
  | 'burn_flare'
  | 'rune_burst';

/** 规则层事件目录。新增事件在这里登记，表现层按名字订阅。 */
export interface SimEvents extends Record<string, unknown> {
  /** 玩家起跳 */
  'player:jump': PositionPayload;
  /** 玩家落地，impact = 落地时的竖直速度绝对值（像素/秒） */
  'player:land': PositionPayload & { impact: number };
  /** 玩家按下攻击但未进入施放（保留给旧场景；战斗核心用 skill:cast） */
  'player:attack': PositionPayload & { facing: 1 | -1 };
  /** 每个规则步结束时发出 */
  'sim:tick': { tick: number };

  // —— 战斗核心（src/sim/combat） ——
  /** 实体状态切换 */
  'entity:state': { id: number; from: EntityState; to: EntityState };
  /** 实体死亡 */
  'entity:died': { id: number; kind: EntityKind; x: number; y: number; z: number };
  /** 技能 / 普攻开始施放 */
  'skill:cast': { id: number; skillId: string; slot: number };
  /** 施放被拒绝（冷却 / MP / 状态） */
  'skill:rejected': { id: number; skillId: string; reason: CastRejectionReason };
  /** 命中结算完成（飘字 / 打击停顿表现用） */
  'combat:hit': {
    attackerId: number;
    targetId: number;
    skillId: string | null;
    hitIndex: number;
    /** 世界帧计数 */
    tick: number;
    x: number;
    y: number;
    z: number;
    damage: number;
    crit: boolean;
    killed: boolean;
    hitstopTicks: number;
    targetState: EntityState;
    /** 本次命中实际生效的属性攻击（无属性 = null；表现层据此绘制火/光/冰/暗命中光点） */
    element?: Element | null;
    /** 本次命中包含的附加伤害白字（如屠戮之刃 +30% 对出血附加伤害，已含在 damage 中；表现层独立弹小号白字） */
    whiteDamage?: number;
    whiteCrit?: boolean;
    /** 本次命中是否触发破招（目标正处于攻击/施法前摇或有效帧） */
    counter?: boolean;
    /** 本次命中是否为背击（攻击者位于目标背后一侧） */
    backAttack?: boolean;
  };
  /** 命中被无敌帧挡下（无伤害） */
  'combat:miss': { attackerId: number; targetId: number; skillId: string | null; x: number; y: number; z: number };
  /** 顿帧开始 / 结束 */
  'hitstop:start': { ticks: number };
  'hitstop:end': { ticks: number };
  /** 投射物生成 / 消失 */
  'projectile:spawn': { id: number; ownerId: number; skillId: string; x: number; y: number; z: number; vx: number; vy: number; vz: number; radius: number };
  'projectile:end': { id: number; x: number; y: number; z: number; hit: boolean };
  /** 区域效果生成 / 消失 */
  'area:spawn': { id: number; ownerId: number; skillId: string; x: number; y: number; z0: number; z1: number; radius: number; ticks: number };
  'area:end': { id: number; x: number; y: number };
  /** buff 开始 / 结束 / 叠加 */
  'buff:added': { id: number; buffId: string; stacks: number };
  'buff:ended': { id: number; buffId: string };
  /** 持续伤害跳一次 */
  'buff:tick': { id: number; buffId: string; damage: number; x: number; y: number; z: number };
  /** 持续回复跳一次 */
  'buff:heal': { id: number; buffId: string; amount: number; x: number; y: number; z: number };
  /** 武器特殊效果触发（落雷 / 陨石 / 血蝴蝶 / 怨灵 / 次元斩 / 四象等） */
  'weapon:proc': {
    attackerId: number;
    targetId?: number;
    weaponId: string;
    kind: WeaponProcKind;
    x: number;
    y: number;
    z: number;
    label?: string;
    damage?: number;
  };
}

export type SimEventBus = EventBus<SimEvents>;
