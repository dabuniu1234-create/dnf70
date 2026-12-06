/**
 * 房间环境危害（纯规则层）。目前只有幽灵列车的恶灵迷雾；后续副本在此扩展（真野猪黑水 / 狄瑞吉风向…）。
 *
 * 恶灵迷雾（dungeons.md §6）：非 Boss 房从左侧向右推进；玩家处于雾中（x < fog.x）时呼吸条下降，
 * 归零后窒息快速掉血（直接扣 HP，不算被击）；离开雾呼吸条回复。神圣水晶 / NPC 道具一期不做（TODO）。
 */

import type { CombatEntity } from '../core/entity';
import { ROOM } from '../core/body';
import type { FogHazardDef } from './schema';

export interface FogState {
  readonly type: 'fog';
  /** 雾前沿 x（< x 的区域都是雾） */
  x: number;
  started: boolean;
  /** 已推完 */
  done: boolean;
  /** 呼吸条剩余 tick */
  breath: number;
  readonly breathMax: number;
  inFog: boolean;
  /** 本周期窒息累计伤害（表现层飘字用，每 15 tick 结算一次） */
  pendingDamage: number;
}

const FOG_START_X = -80;
const FOG_END_X = ROOM.width + 80;
/** 每 15 tick 报一次窒息伤害 */
export const SUFFOCATE_REPORT_TICKS = 15;
/** 离雾后每 tick 回复的呼吸 tick */
const BREATH_REGEN_PER_TICK = 2;

export function createFog(def: FogHazardDef): FogState {
  return { type: 'fog', x: FOG_START_X, started: false, done: false, breath: def.breathTicks, breathMax: def.breathTicks, inFog: false, pendingDamage: 0 };
}

export interface FogHooks {
  /** 窒息伤害结算（直接扣 HP；由 DungeonRun 处理死亡） */
  onSuffocate(damage: number): void;
  /** 进入 / 离开雾 */
  onFogChange?(inFog: boolean): void;
}

/** 推进一步。roomTick = 进房后的 tick */
export function tickFog(state: FogState, def: FogHazardDef, hero: CombatEntity, roomTick: number, hooks: FogHooks): void {
  if (state.done) {
    // 雾推完房间后：整间房都是雾
    state.inFog = true;
  } else {
    const startAfter = def.startAfterTicks ?? 0;
    if (!state.started && roomTick >= startAfter) state.started = true;
    if (state.started) {
      const progress = Math.min(1, Math.max(0, (roomTick - startAfter) / Math.max(1, def.pushTicks)));
      state.x = FOG_START_X + (FOG_END_X - FOG_START_X) * progress;
      if (progress >= 1) state.done = true;
    }
    const inFog = hero.pos.x < state.x;
    if (inFog !== state.inFog) hooks.onFogChange?.(inFog);
    state.inFog = inFog;
  }

  if (state.inFog) {
    if (state.breath > 0) state.breath = Math.max(0, state.breath - 1);
    if (state.breath <= 0) {
      state.pendingDamage += (hero.maxHp * def.suffocateHpPctPerSec / 100) / 60;
    }
  } else if (state.breath < state.breathMax) {
    state.breath = Math.min(state.breathMax, state.breath + BREATH_REGEN_PER_TICK);
  }

  if (state.pendingDamage > 0 && roomTick % SUFFOCATE_REPORT_TICKS === 0) {
    const damage = Math.max(1, Math.round(state.pendingDamage));
    state.pendingDamage = 0;
    hooks.onSuffocate(damage);
  }
}

/** 呼吸条比例 0..1 */
export function breathRatio(state: FogState): number {
  return state.breathMax > 0 ? Math.max(0, Math.min(1, state.breath / state.breathMax)) : 1;
}
