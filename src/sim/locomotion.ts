/**
 * 移动步态状态机（纯规则层，零浏览器/Phaser 依赖）。
 *
 * - 单击方向键（A/D 或 W/S）进入 `'walk'`（走动），松开即停；
 * - 在 `DOUBLE_TAP_WINDOW_MS`（280ms）内连续按两次同一横向方向键（如双击 D 或双击 A）锁定自动跑动（`'run'`），松开按键仍自动持续奔跑；
 * - 自动跑动期间，按 W/S 可斜向微调不打断奔跑；再次点按同向键取消自动跑动，按反方向键立即退出并切为反向走动（再按一次即反向自动跑动）。
 */

export type MoveGait = 'idle' | 'walk' | 'run';

export const DOUBLE_TAP_WINDOW_MS = 280;

export interface GaitTracker {
  gait: MoveGait;
  prevMoveX: -1 | 0 | 1;
  lastTapDir: -1 | 0 | 1;
  tapWindowMs: number;
  autoRunDir: -1 | 0 | 1;
}

export function createGaitTracker(): GaitTracker {
  return { gait: 'idle', prevMoveX: 0, lastTapDir: 0, tapWindowMs: 0, autoRunDir: 0 };
}

export function resetGaitTracker(tracker: GaitTracker): void {
  tracker.gait = 'idle';
  tracker.prevMoveX = 0;
  tracker.lastTapDir = 0;
  tracker.tapWindowMs = 0;
  tracker.autoRunDir = 0;
}

/** 获取实际生效的横向移动方向（自动跑动期间保持锁定方向）。 */
export function effectiveMoveX(tracker: Readonly<GaitTracker>, moveX: -1 | 0 | 1): -1 | 0 | 1 {
  return tracker.autoRunDir !== 0 ? tracker.autoRunDir : moveX;
}

export function stepGait(
  tracker: GaitTracker,
  moveX: -1 | 0 | 1,
  moveY: -1 | 0 | 1,
  deltaMs: number,
): MoveGait {
  if (tracker.tapWindowMs > 0) {
    tracker.tapWindowMs = Math.max(0, tracker.tapWindowMs - Math.max(0, deltaMs));
    if (tracker.tapWindowMs === 0) tracker.lastTapDir = 0;
  }

  if (tracker.autoRunDir !== 0) {
    if (moveX !== 0 && moveX !== tracker.prevMoveX) {
      const sameDir = moveX === tracker.autoRunDir;
      tracker.autoRunDir = 0;
      tracker.gait = 'walk';
      if (sameDir) {
        tracker.tapWindowMs = 0;
        tracker.lastTapDir = 0;
      } else {
        tracker.lastTapDir = moveX;
        tracker.tapWindowMs = DOUBLE_TAP_WINDOW_MS;
      }
    } else {
      tracker.gait = 'run';
    }
  } else if (moveX !== 0 && moveX !== tracker.prevMoveX) {
    if (tracker.lastTapDir === moveX && tracker.tapWindowMs > 0) {
      tracker.gait = 'run';
      tracker.autoRunDir = moveX;
      tracker.tapWindowMs = 0;
      tracker.lastTapDir = 0;
    } else {
      tracker.gait = 'walk';
      tracker.lastTapDir = moveX;
      tracker.tapWindowMs = DOUBLE_TAP_WINDOW_MS;
    }
  } else if (moveX === 0) {
    tracker.gait = moveY !== 0 ? 'walk' : 'idle';
  } else {
    tracker.gait = 'walk';
  }

  tracker.prevMoveX = moveX;
  return tracker.gait;
}
