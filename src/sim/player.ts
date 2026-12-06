/**
 * 玩家移动规则 · 纯规则层（固定步长）。
 *
 * 坐标约定：x 横向（右为正）、y 纵深（0 后 → DEPTH 前，靠近镜头为正）、z 高度（地面 0）。
 * 跳跃只在 z 轴；地面是一条有纵深的带子（bounds）。
 */

import type { SimEventBus } from './events';
import type { InputFrame } from './input';
import type { ResolvedTuning } from './tuning';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** 房间尺寸（像素）：表现层用它画灰盒房间，规则层用它夹住可活动范围。 */
export const ROOM = {
  width: 1600,
  depth: 140,
  wallHeight: 120,
  /** 可活动范围相对房间边缘的内缩 */
  margin: 60,
} as const;

export const DEFAULT_BOUNDS: Bounds = {
  minX: ROOM.margin,
  maxX: ROOM.width - ROOM.margin,
  minY: 0,
  maxY: ROOM.depth,
};

export interface PlayerState {
  pos: Vec3;
  vel: Vec3;
  facing: 1 | -1;
  onGround: boolean;
  hp: number;
  maxHp: number;
}

export function createPlayer(x = 200, y = Math.round(ROOM.depth / 2), maxHp = 1000): PlayerState {
  return {
    pos: { x, y, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    facing: 1,
    onGround: true,
    hp: maxHp,
    maxHp,
  };
}

/** 空中操控系数：空中加速 / 减速都比地面弱 */
const AIR_CONTROL = 0.6;
/** 停步（无输入）时的减速度倍率 */
const BRAKE_FACTOR = 1.6;
/** 纵深方向加速度倍率（相对 accel） */
const DEPTH_ACCEL_FACTOR = 0.8;

/** 由「跳跃高度 + 重力」反推起跳速度：v = sqrt(2·g·h) */
export function jumpVelocityFor(jumpHeight: number, gravity: number): number {
  return Math.sqrt(2 * Math.max(1, gravity) * Math.max(0, jumpHeight));
}

/** 推进一个固定步（dt 秒）。就地修改 state。 */
export function stepPlayer(
  state: PlayerState,
  frame: InputFrame,
  tuning: ResolvedTuning,
  dt: number,
  bounds: Bounds = DEFAULT_BOUNDS,
  events?: SimEventBus,
): void {
  if (!(dt > 0)) return;
  const control = state.onGround ? 1 : AIR_CONTROL;

  // —— 横向 / 纵深：朝目标速度加速，无输入时刹车 ——
  const targetVx = frame.moveX * tuning.moveSpeed;
  const targetVy = frame.moveY * tuning.depthSpeed;
  const accelX = (frame.moveX === 0 ? tuning.accel * BRAKE_FACTOR : tuning.accel) * control;
  const accelY = (frame.moveY === 0 ? tuning.accel * BRAKE_FACTOR : tuning.accel * DEPTH_ACCEL_FACTOR) * control;
  state.vel.x = approach(state.vel.x, targetVx, accelX * dt);
  state.vel.y = approach(state.vel.y, targetVy, accelY * dt);

  // —— 跳跃与重力 ——
  if (frame.pressed.has('jump') && state.onGround) {
    state.vel.z = jumpVelocityFor(tuning.jumpHeight, tuning.gravity);
    state.onGround = false;
    events?.emit('player:jump', { ...state.pos });
  }
  if (!state.onGround) {
    state.vel.z -= tuning.gravity * dt;
    state.pos.z += state.vel.z * dt;
    if (state.pos.z <= 0) {
      const impact = Math.abs(state.vel.z);
      state.pos.z = 0;
      state.vel.z = 0;
      state.onGround = true;
      events?.emit('player:land', { ...state.pos, impact });
    }
  }

  // —— 位移与边界 ——
  state.pos.x += state.vel.x * dt;
  state.pos.y += state.vel.y * dt;
  if (state.pos.x < bounds.minX) {
    state.pos.x = bounds.minX;
    if (state.vel.x < 0) state.vel.x = 0;
  } else if (state.pos.x > bounds.maxX) {
    state.pos.x = bounds.maxX;
    if (state.vel.x > 0) state.vel.x = 0;
  }
  if (state.pos.y < bounds.minY) {
    state.pos.y = bounds.minY;
    if (state.vel.y < 0) state.vel.y = 0;
  } else if (state.pos.y > bounds.maxY) {
    state.pos.y = bounds.maxY;
    if (state.vel.y > 0) state.vel.y = 0;
  }

  // —— 朝向与攻击（命中由战斗模块扩展） ——
  if (frame.moveX !== 0) state.facing = frame.moveX;
  if (frame.pressed.has('attack')) {
    events?.emit('player:attack', { ...state.pos, facing: state.facing });
  }
}

function approach(current: number, target: number, maxDelta: number): number {
  const diff = target - current;
  if (Math.abs(diff) <= maxDelta) return target;
  return current + Math.sign(diff) * maxDelta;
}
