import { describe, expect, it } from 'vitest';
import { GHOST_TRAIN } from '../../data/dungeons/ghost-train';
import { evaluate, formatTicks, gradeFor, scorePoints, withGrade } from './score';
import type { Grade, RunResult, ScoreThresholds } from './schema';
import { DT, MINI_DUNGEON, makeRun } from './testing/fixtures';
import type { InputFrame } from '../input';

const T: ScoreThresholds = GHOST_TRAIN.scoring;

function idle(): InputFrame {
  return { moveX: 0, moveY: 0, held: new Set(), pressed: new Set() };
}

describe('通关评分 · 积分', () => {
  it('满分 140：≤ 目标时间（40）+ 达标连击（30）+ 0 被击（30）+ 基础 40；更快 / 更多连击不再加分', () => {
    expect(scorePoints({ ticks: T.parTimeTicks, maxCombo: T.comboTarget, hitsTaken: 0 }, T)).toBe(140);
    expect(scorePoints({ ticks: 0, maxCombo: 9999, hitsTaken: 0 }, T)).toBe(140);
  });

  it('时间项线性：目标时间的 1.5 倍 = 20 分，≥ 2 倍 = 0 分', () => {
    expect(evaluate({ ticks: T.parTimeTicks * 1.5, maxCombo: T.comboTarget, hitsTaken: 0 }, T).timeScore).toBeCloseTo(20, 9);
    expect(evaluate({ ticks: T.parTimeTicks * 1.25, maxCombo: T.comboTarget, hitsTaken: 0 }, T).timeScore).toBeCloseTo(30, 9);
    const slow = evaluate({ ticks: T.parTimeTicks * 2, maxCombo: T.comboTarget, hitsTaken: 0 }, T);
    expect(slow.timeScore).toBe(0);
    expect(scorePoints({ ticks: T.parTimeTicks * 10, maxCombo: T.comboTarget, hitsTaken: 0 }, T)).toBe(100);
  });

  it('连击项线性：目标连击的一半 = 15 分', () => {
    expect(evaluate({ ticks: 0, maxCombo: T.comboTarget / 2, hitsTaken: 0 }, T).comboScore).toBeCloseTo(15, 9);
    expect(evaluate({ ticks: 0, maxCombo: 0, hitsTaken: 0 }, T).comboScore).toBe(0);
  });

  it('被击：每次 −3，被击项最低 0（10 次归零，之后不再扣）', () => {
    expect(evaluate({ ticks: 0, maxCombo: T.comboTarget, hitsTaken: 3 }, T).hitScore).toBe(21);
    expect(evaluate({ ticks: 0, maxCombo: T.comboTarget, hitsTaken: 5 }, T).hitScore).toBe(15);
    expect(evaluate({ ticks: 0, maxCombo: T.comboTarget, hitsTaken: 10 }, T).hitScore).toBe(0);
    expect(scorePoints({ ticks: 0, maxCombo: T.comboTarget, hitsTaken: 10 }, T)).toBe(110);
    expect(scorePoints({ ticks: 0, maxCombo: T.comboTarget, hitsTaken: 99 }, T)).toBe(110);
  });

  it('evaluate = scorePoints + gradeFor（同一份输入结果一致）', () => {
    const input = { ticks: 7392, maxCombo: 58, hitsTaken: 10 };
    const result = evaluate(input, T);
    expect(result.points).toBe(scorePoints(input, T));
    expect(result.grade).toBe(gradeFor(result.points, T));
    expect(result).toMatchObject({ timeScore: 40, comboScore: 30, hitScore: 0, points: 110 });
  });
});

describe('通关评分 · 等级', () => {
  it('按阈值降序匹配：幽灵列车 125 SSS / 110 SS / 90 S / 70 A / 50 B，其余 C', () => {
    const cases: readonly [number, Grade][] = [
      [140, 'SSS'],
      [125, 'SSS'],
      [124, 'SS'],
      [110, 'SS'],
      [109, 'S'],
      [90, 'S'],
      [89, 'A'],
      [70, 'A'],
      [69, 'B'],
      [50, 'B'],
      [49, 'C'],
      [40, 'C'],
      [0, 'C'],
    ];
    for (const [points, grade] of cases) expect(gradeFor(points, T), `${points} 分`).toBe(grade);
  });

  it('阈值可达：最高档 ≤ 积分上限 140，且降序、无重复', () => {
    const points = T.ranks.map((rank) => rank.points);
    expect(points[0]).toBeLessThanOrEqual(140);
    expect(points).toEqual([...points].sort((a, b) => b - a));
    expect(gradeFor(140, T)).toBe('SSS');
    expect(T.ranks.map((rank) => rank.grade)).toEqual(['SSS', 'SS', 'S', 'A', 'B']);
  });

  it('withGrade：只有通关才给等级，失败 / 放弃原样返回（同一引用）', () => {
    const base = { dungeonId: 'x', dungeonName: 'x', difficulty: 'normal', roomsCleared: 0, roomsTotal: 1, kills: 0, ticks: 0, maxCombo: 999, hitsTaken: 0, deaths: 1, revives: 0, points: 0, grade: null, loot: [], reviveCoinsUsed: 0, seed: 1 } as const;
    const failed: RunResult = { ...base, outcome: 'fail' };
    expect(withGrade(failed, T)).toBe(failed);
    const aborted: RunResult = { ...base, outcome: 'abort' };
    expect(withGrade(aborted, T)).toBe(aborted);
    const graded = withGrade({ ...base, outcome: 'clear' }, T);
    expect(graded.points).toBe(140);
    expect(graded.grade).toBe('SSS');
  });
});

describe('通关评分 · formatTicks 与结算接线', () => {
  it('formatTicks：mm:ss（向下取整到秒）', () => {
    expect(formatTicks(0)).toBe('00:00');
    expect(formatTicks(59)).toBe('00:00');
    expect(formatTicks(60)).toBe('00:01');
    expect(formatTicks(7392)).toBe('02:03');
    expect(formatTicks(60 * 60 * 12 + 5)).toBe('12:00');
  });

  it('DungeonRun 结算：通关写 points / grade（与 evaluate 一致）；失败 / 放弃 grade = null、points = 0', () => {
    const run = makeRun(MINI_DUNGEON);
    run.start();
    run.step(DT, idle());
    for (const record of run.monsters) run.killEntity(record.entity.id);
    for (let i = 0; i < 2; i++) run.step(DT, idle());
    run.hero.pos.x = 1539;
    const right = { ...idle(), moveX: 1 as const };
    for (let i = 0; i < 20; i++) run.step(DT, right);
    run.step(DT, idle());
    for (const record of run.monsters) run.killEntity(record.entity.id);
    for (let i = 0; i < 2; i++) run.step(DT, idle());
    expect(run.phase).toBe('cleared');
    const result = run.result;
    if (!result) throw new Error('应有结算');
    const expected = evaluate({ ticks: run.tick, maxCombo: run.maxCombo, hitsTaken: run.hitsTaken }, MINI_DUNGEON.scoring);
    expect(result.points).toBe(expected.points);
    expect(result.grade).toBe(expected.grade);
    expect(result.points).toBeGreaterThan(0);
    expect(run.snapshot().time).toBe(formatTicks(run.tick));

    const aborted = makeRun(MINI_DUNGEON);
    aborted.start();
    const abortResult = aborted.abort();
    expect(abortResult.outcome).toBe('abort');
    expect(abortResult.grade).toBeNull();
    expect(abortResult.points).toBe(0);
  });
});
