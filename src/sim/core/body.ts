/**
 * 刚体运动积分（纯规则层）：重力、地面、边界、击退摩擦。
 * 玩家受控移动（stepPlayer）与战斗核心（击退 / 浮空 / 木桩）共用这一份，保证物理一致。
 * 房间尺寸与活动范围也定义在这里（规则层的最底层，不依赖其它 sim 模块）。
 */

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
  /** 纵深与地板原画高度（211~224px）对齐，让整片地板区域均可自由移动与战斗 */
  depth: 206,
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

export interface Body {
  pos: Vec3;
  vel: Vec3;
  onGround: boolean;
}

export interface MotionParams {
  /** 重力 像素/秒² */
  gravity: number;
  /** 每步速度衰减比例（击退用，0.12 ≈ 一帧衰减 12%）；缺省不衰减 */
  frictionPerTick?: number;
  /** 活动范围，缺省整间房 */
  bounds?: Bounds;
}

export interface MotionResult {
  /** 本步是否落地 */
  landed: boolean;
  /** 落地冲击（竖直速度绝对值） */
  impact: number;
}

/** 击退摩擦：每步衰减 12% */
export const KNOCKBACK_FRICTION = 0.12;

/**
 * 想让击退总位移 ≈ distance 像素时所需的初速度（像素/秒）。
 * 每步先按 (1-f) 衰减再积分，总位移 = v0·dt·(1-f)/f，反解得 v0。
 */
export function knockbackVelocityFor(distance: number, dt: number, frictionPerTick: number = KNOCKBACK_FRICTION): number {
  if (!(distance > 0) || !(dt > 0)) return 0;
  const f = Math.min(1, Math.max(1e-6, frictionPerTick));
  return (distance * f) / ((1 - f) * dt);
}

/** 推进一个固定步。就地修改 body。 */
export function integrateBody(body: Body, dt: number, params: MotionParams): MotionResult {
  const bounds = params.bounds ?? DEFAULT_BOUNDS;
  let landed = false;
  let impact = 0;

  if (params.frictionPerTick && params.frictionPerTick > 0) {
    const k = 1 - Math.min(1, params.frictionPerTick);
    body.vel.x *= k;
    body.vel.y *= k;
  }

  if (!body.onGround) {
    body.vel.z -= params.gravity * dt;
    body.pos.z += body.vel.z * dt;
    if (body.pos.z <= 0) {
      impact = Math.abs(body.vel.z);
      body.pos.z = 0;
      body.vel.z = 0;
      body.onGround = true;
      landed = true;
    }
  }

  body.pos.x += body.vel.x * dt;
  body.pos.y += body.vel.y * dt;
  if (body.pos.x < bounds.minX) {
    body.pos.x = bounds.minX;
    if (body.vel.x < 0) body.vel.x = 0;
  } else if (body.pos.x > bounds.maxX) {
    body.pos.x = bounds.maxX;
    if (body.vel.x > 0) body.vel.x = 0;
  }
  if (body.pos.y < bounds.minY) {
    body.pos.y = bounds.minY;
    if (body.vel.y < 0) body.vel.y = 0;
  } else if (body.pos.y > bounds.maxY) {
    body.pos.y = bounds.maxY;
    if (body.vel.y > 0) body.vel.y = 0;
  }
  return { landed, impact };
}

/** 由「跳跃高度 + 重力」反推起跳速度：v = sqrt(2·g·h) */
export function jumpVelocityFor(jumpHeight: number, gravity: number): number {
  return Math.sqrt(2 * Math.max(1, gravity) * Math.max(0, jumpHeight));
}
