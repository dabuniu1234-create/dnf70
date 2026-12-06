/**
 * 固定步长循环（60Hz 累加器）。
 *
 * 表现层每帧把真实经过的时间交给 advance()，拿到本帧应执行的规则步数；
 * 规则层永远以 stepMs 的固定步长推进，与渲染帧率无关。
 *
 * - 最大补帧 maxCatchUp（默认 5）：卡顿后只补有限步，多余的时间直接丢弃，避免死亡螺旋；
 * - 单帧最大计时 maxFrameMs（默认 250）：切后台再回来不会一次补几百步；
 * - alpha：剩余不足一步的时间占比，供渲染插值使用（当前渲染取最新状态，预留）。
 */

export interface FixedStepOptions {
  /** 每秒规则步数，默认 60 */
  hz?: number;
  /** 单帧最多补的步数，默认 5 */
  maxCatchUp?: number;
  /** 单帧计入的最大真实时间（毫秒），默认 250 */
  maxFrameMs?: number;
}

export interface FixedStepper {
  readonly hz: number;
  readonly stepMs: number;
  readonly maxCatchUp: number;
  readonly maxFrameMs: number;
  /** 已执行的规则步总数 */
  tick: number;
  /** 累加器中不足一步的剩余（毫秒） */
  accumulatorMs: number;
  /** accumulatorMs / stepMs，∈ [0, 1) */
  readonly alpha: number;
  /** 推进真实时间，返回本帧应执行的步数（已更新 tick / accumulatorMs） */
  advance(deltaMs: number): number;
  reset(): void;
}

export const DEFAULT_FIXED_STEP: Required<FixedStepOptions> = {
  hz: 60,
  maxCatchUp: 5,
  maxFrameMs: 250,
};

/** 容差：吸收 1000/60 这类无限小数在浮点累加时的误差。 */
const EPSILON_MS = 1e-6;

export function createFixedStepper(options: FixedStepOptions = {}): FixedStepper {
  const hz = options.hz ?? DEFAULT_FIXED_STEP.hz;
  if (!Number.isFinite(hz) || hz <= 0) throw new Error(`FixedStepper: 非法的 hz ${String(hz)}`);
  const maxCatchUp = options.maxCatchUp ?? DEFAULT_FIXED_STEP.maxCatchUp;
  if (!Number.isInteger(maxCatchUp) || maxCatchUp < 1) throw new Error(`FixedStepper: 非法的 maxCatchUp ${String(maxCatchUp)}`);
  const maxFrameMs = options.maxFrameMs ?? DEFAULT_FIXED_STEP.maxFrameMs;
  if (!Number.isFinite(maxFrameMs) || maxFrameMs <= 0) throw new Error(`FixedStepper: 非法的 maxFrameMs ${String(maxFrameMs)}`);

  const stepMs = 1000 / hz;
  let tick = 0;
  let accumulatorMs = 0;

  return {
    hz,
    stepMs,
    maxCatchUp,
    maxFrameMs,
    get tick() {
      return tick;
    },
    get accumulatorMs() {
      return accumulatorMs;
    },
    get alpha() {
      return accumulatorMs / stepMs;
    },
    advance(deltaMs: number): number {
      if (!Number.isFinite(deltaMs) || deltaMs <= 0) return 0;
      accumulatorMs += Math.min(deltaMs, maxFrameMs);
      let steps = Math.floor((accumulatorMs + EPSILON_MS) / stepMs);
      if (steps > maxCatchUp) {
        // 丢弃超出补帧上限的时间，保持累加器在一帧的量级
        accumulatorMs -= (steps - maxCatchUp) * stepMs;
        steps = maxCatchUp;
      }
      accumulatorMs -= steps * stepMs;
      if (accumulatorMs < 0) accumulatorMs = 0;
      tick += steps;
      return steps;
    },
    reset(): void {
      tick = 0;
      accumulatorMs = 0;
    },
  };
}
