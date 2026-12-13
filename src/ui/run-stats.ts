/**
 * 一次进本的统计（连击 / 击倒 / 伤害 / 用时），只订阅规则层事件、不碰 DOM。
 *
 * - 连击：玩家每次命中 +1；两次命中间隔超过 COMBO_WINDOW_TICKS 则重新从 1 计；
 * - 击倒：非玩家实体死亡 +1；达到 clearKills 触发 onClear；
 * - 死亡：玩家实体死亡触发 onDeath；
 * - 用时：由场景每次 HUD 刷新告知当前世界 tick（规则层时间一律用 tick）。
 * 结算面板 / HUD 连击数都读这里，避免 UI 自己再维护一份游戏状态。
 */

import type { SimEventBus } from '../sim/events';

export const COMBO_WINDOW_TICKS = 120;

export interface RunStats {
  kills: number;
  hits: number;
  damageDealt: number;
  damageTaken: number;
  hitsTaken: number;
  combo: number;
  comboDamage: number;
  maxCombo: number;
  /** 距上一次命中的 tick 数（≥ 窗口即视为连击结束） */
  comboIdleTicks: number;
  elapsedTicks: number;
  cleared: boolean;
  dead: boolean;
}

export interface RunTrackerOptions {
  clearKills: number;
  onClear: () => void;
  onDeath: () => void;
}

export interface RunTracker {
  readonly stats: RunStats;
  /** 场景每次 HUD 刷新调用，传入世界当前 tick */
  setTick(tick: number): void;
  dispose(): void;
}

export function createRunTracker(events: SimEventBus, heroId: number, options: RunTrackerOptions): RunTracker {
  const stats: RunStats = {
    kills: 0,
    hits: 0,
    damageDealt: 0,
    damageTaken: 0,
    hitsTaken: 0,
    combo: 0,
    comboDamage: 0,
    maxCombo: 0,
    comboIdleTicks: COMBO_WINDOW_TICKS,
    elapsedTicks: 0,
    cleared: false,
    dead: false,
  };
  let startTick: number | null = null;
  let lastHitTick: number | null = null;
  let finished = false;

  const offs = [
    events.on('combat:hit', (hit) => {
      if (hit.attackerId === heroId) {
        stats.hits++;
        stats.damageDealt += hit.damage;
        if (lastHitTick !== null && hit.tick - lastHitTick <= COMBO_WINDOW_TICKS && stats.combo > 0) stats.combo++;
        else stats.combo = 1;
        stats.comboDamage = stats.combo === 1 ? hit.damage : stats.comboDamage + hit.damage;
        lastHitTick = hit.tick;
        stats.comboIdleTicks = 0;
        stats.maxCombo = Math.max(stats.maxCombo, stats.combo);
      }
      if (hit.targetId === heroId) {
        stats.hitsTaken++;
        stats.damageTaken += hit.damage;
      }
    }),
    events.on('entity:died', (died) => {
      if (died.kind === 'player') {
        if (died.id !== heroId) return;
        stats.dead = true;
        if (!finished) {
          finished = true;
          options.onDeath();
        }
        return;
      }
      stats.kills++;
      if (!finished && stats.kills >= options.clearKills) {
        finished = true;
        stats.cleared = true;
        options.onClear();
      }
    }),
  ];

  return {
    stats,
    setTick(tick: number): void {
      if (startTick === null) startTick = tick;
      stats.elapsedTicks = Math.max(0, tick - startTick);
      stats.comboIdleTicks = lastHitTick === null ? COMBO_WINDOW_TICKS : Math.min(COMBO_WINDOW_TICKS, tick - lastHitTick);
    },
    dispose(): void {
      for (const off of offs) off();
    },
  };
}
