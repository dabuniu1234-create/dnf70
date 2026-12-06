/**
 * 帧数据（纯规则层）。所有「帧」= 60Hz 规则步（tick），不是渲染帧。
 *
 * 时间轴（从动作开始计 0 帧）：
 *   [0, startup)                    起手（无判定，可被打断）
 *   第 i 段有效帧起点 = startup + i·(active + hitInterval)，持续 active 帧
 *   最后一段有效帧之后             收招 recovery 帧
 * 取消窗口：frame ≥ cancelFrom 时可按 cancelInto 取消到其它动作（普攻连段 / 技能 / 跳跃）。
 */

export type CancelTarget = 'attack' | 'skill' | 'jump' | 'move';

export interface FrameData {
  /** 起手帧 */
  startup: number;
  /** 每段有效帧 */
  active: number;
  /** 收招帧 */
  recovery: number;
  /** 段数（默认 1） */
  hits?: number;
  /** 多段间隔：前一段有效帧结束到下一段有效帧开始的帧数（默认 0） */
  hitInterval?: number;
  /** 从第几帧起可取消（相对动作开始）；缺省 = 收招开始 */
  cancelFrom?: number;
  /** 可取消到的目标（缺省全部） */
  cancelInto?: readonly CancelTarget[];
}

export type ActionPhase = 'startup' | 'active' | 'recovery' | 'done';

export interface PhaseInfo {
  phase: ActionPhase;
  /** 处于第几段有效帧（0 起），非有效帧为 -1 */
  hitIndex: number;
}

export function hitCountOf(frame: FrameData): number {
  return Math.max(1, Math.floor(frame.hits ?? 1));
}

/** 第 i 段有效帧的起始帧 */
export function activeStartOf(frame: FrameData, hitIndex: number): number {
  return frame.startup + hitIndex * (frame.active + Math.max(0, frame.hitInterval ?? 0));
}

/** 动作总帧数 */
export function totalFrames(frame: FrameData, hits: number = hitCountOf(frame)): number {
  const n = Math.max(1, hits);
  if (n === 1) return frame.startup + frame.active + frame.recovery;
  return activeStartOf(frame, n - 1) + frame.active + frame.recovery;
}

/** 某帧处于哪个阶段 / 第几段 */
export function phaseAt(frame: FrameData, tick: number, hits: number = hitCountOf(frame)): PhaseInfo {
  if (tick < 0) return { phase: 'done', hitIndex: -1 };
  const n = Math.max(1, hits);
  for (let i = 0; i < n; i++) {
    const start = activeStartOf(frame, i);
    if (tick < start) return { phase: 'startup', hitIndex: -1 };
    if (tick < start + frame.active) return { phase: 'active', hitIndex: i };
  }
  if (tick < totalFrames(frame, n)) return { phase: 'recovery', hitIndex: -1 };
  return { phase: 'done', hitIndex: -1 };
}

export function isHitFrame(frame: FrameData, tick: number, hitIndex?: number, hits?: number): boolean {
  const info = phaseAt(frame, tick, hits);
  return info.phase === 'active' && (hitIndex === undefined || info.hitIndex === hitIndex);
}

/** 该帧是否允许取消到 target */
export function canCancelAt(frame: FrameData, tick: number, target: CancelTarget = 'attack'): boolean {
  const from = frame.cancelFrom ?? frame.startup + frame.active * hitCountOf(frame) + (frame.hits && frame.hits > 1 ? (frame.hits - 1) * (frame.hitInterval ?? 0) : 0);
  if (tick < from) return false;
  if (frame.cancelInto && !frame.cancelInto.includes(target)) return false;
  return true;
}
