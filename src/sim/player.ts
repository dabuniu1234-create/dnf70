/**
 * 玩家移动规则 · 纯规则层（固定步长）。
 *
 * 坐标约定：x 横向（右为正）、y 纵深（0 后 → DEPTH 前，靠近镜头为正）、z 高度（地面 0）。
 * 跳跃只在 z 轴；地面是一条有纵深的带子（bounds）。
 * 刚体积分（重力 / 地面 / 边界）在 core/body.ts，与战斗核心共用。
 */

import { integrateBody, jumpVelocityFor, DEFAULT_BOUNDS, ROOM, type Bounds, type Vec3 } from './core/body';
import type { SimEventBus } from './events';
import type { InputFrame } from './input';
import type { ResolvedTuning } from './tuning';

export { ROOM, DEFAULT_BOUNDS, jumpVelocityFor } from './core/body';
export type { Vec3, Bounds } from './core/body';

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

/** 推进一个固定步（dt 秒）。就地修改 state。 */
export function stepPlayer(
  state: PlayerState,
  frame: InputFrame,
  tuning: ResolvedTuning,
  dt: number,
  bounds: Bounds = DEFAULT_BOUNDS,
  events?: SimEventBus,
  speedScale = 1,
): void {
  if (!(dt > 0)) return;
  const control = state.onGround ? 1 : AIR_CONTROL;

  // —— 横向 / 纵深：朝目标速度加速，无输入时刹车 ——
  const depthScale = speedScale > 1 ? 1 + (speedScale - 1) * 0.5 : speedScale;
  const targetVx = frame.moveX * tuning.moveSpeed * speedScale;
  const targetVy = frame.moveY * tuning.depthSpeed * depthScale;
  const accelX = (frame.moveX === 0 ? tuning.accel * BRAKE_FACTOR : tuning.accel) * control;
  const accelY = (frame.moveY === 0 ? tuning.accel * BRAKE_FACTOR : tuning.accel * DEPTH_ACCEL_FACTOR) * control;
  state.vel.x = approach(state.vel.x, targetVx, accelX * dt);
  state.vel.y = approach(state.vel.y, targetVy, accelY * dt);

  // —— 跳跃 ——
  if (frame.pressed.has('jump') && state.onGround) {
    state.vel.z = jumpVelocityFor(tuning.jumpHeight, tuning.gravity);
    state.onGround = false;
    events?.emit('player:jump', { ...state.pos });
  }

  // —— 重力 / 位移 / 边界 ——
  const { landed, impact } = integrateBody(state, dt, { gravity: tuning.gravity, bounds });
  if (landed) events?.emit('player:land', { ...state.pos, impact });

  // —— 朝向与攻击（命中由战斗核心处理） ——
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
