/**
 * 通关评分（纯规则层）：通关时间 / 最大连击 / 被击数 → 积分 → C / B / A / S / SS / SSS。
 *
 * 原版评分公式未公开（dungeons.md 未给），这里是 ※ 设计值，阈值放在 DungeonDef.scoring 里可调：
 *   基础 40 分 + 时间 40 分（≤ 目标时间满分，2 倍目标时间归零）+ 连击 30 分（达到目标连击满分）
 *   − 每被击 1 次 3 分；等级按阈值降序匹配。
 */

import type { Grade, RunResult, ScoreThresholds } from './schema';

export interface ScoreInput {
  readonly ticks: number;
  readonly maxCombo: number;
  readonly hitsTaken: number;
}

export function scorePoints(input: ScoreInput, thresholds: ScoreThresholds): number {
  const timeRatio = thresholds.parTimeTicks > 0 ? input.ticks / thresholds.parTimeTicks : 1;
  const timeScore = 40 * Math.max(0, Math.min(1, 2 - timeRatio));
  const comboScore = thresholds.comboTarget > 0 ? 30 * Math.max(0, Math.min(1, input.maxCombo / thresholds.comboTarget)) : 30;
  const hitScore = Math.max(0, 30 - input.hitsTaken * 3);
  return Math.round(40 + timeScore + comboScore + hitScore);
}

export function gradeFor(points: number, thresholds: ScoreThresholds): Grade {
  let grade: Grade = 'C';
  for (const rank of thresholds.ranks) {
    if (points >= rank.points) {
      grade = rank.grade;
      break;
    }
  }
  return grade;
}

export interface ScoreBreakdown {
  readonly points: number;
  readonly grade: Grade;
  readonly timeScore: number;
  readonly comboScore: number;
  readonly hitScore: number;
}

export function evaluate(input: ScoreInput, thresholds: ScoreThresholds): ScoreBreakdown {
  const timeRatio = thresholds.parTimeTicks > 0 ? input.ticks / thresholds.parTimeTicks : 1;
  const timeScore = 40 * Math.max(0, Math.min(1, 2 - timeRatio));
  const comboScore = thresholds.comboTarget > 0 ? 30 * Math.max(0, Math.min(1, input.maxCombo / thresholds.comboTarget)) : 30;
  const hitScore = Math.max(0, 30 - input.hitsTaken * 3);
  const points = Math.round(40 + timeScore + comboScore + hitScore);
  return { points, grade: gradeFor(points, thresholds), timeScore, comboScore, hitScore };
}

/** 结果里加上等级（通关才有） */
export function withGrade(result: RunResult, thresholds: ScoreThresholds): RunResult {
  if (result.outcome !== 'clear') return result;
  return { ...result, points: scorePoints(result, thresholds), grade: gradeFor(scorePoints(result, thresholds), thresholds) };
}

/** 把 tick 格式化为 mm:ss */
export function formatTicks(ticks: number): string {
  const total = Math.max(0, Math.floor(ticks / 60));
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return `${mm.toString().padStart(2, '0')}:${ss.toString().padStart(2, '0')}`;
}
