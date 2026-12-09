import { describe, expect, it } from 'vitest';
import { DOUBLE_TAP_WINDOW_MS, createGaitTracker, effectiveMoveX, resetGaitTracker, stepGait } from './locomotion';

describe('移动步态（单击走 / 双击自动跑）', () => {
  it('单击 D 并持续按住保持 walk，不锁定自动跑动', () => {
    const t = createGaitTracker();
    expect(stepGait(t, 0, 0, 16)).toBe('idle');
    expect(stepGait(t, 1, 0, 16)).toBe('walk');
    expect(t.autoRunDir).toBe(0);
    expect(effectiveMoveX(t, 1)).toBe(1);
    expect(stepGait(t, 1, 0, 120)).toBe('walk');
    expect(stepGait(t, 1, 1, 120)).toBe('walk');
    expect(stepGait(t, 0, 0, 16)).toBe('idle');
    expect(effectiveMoveX(t, 0)).toBe(0);
  });

  it('280ms 内双击 D 触发自动跑动，松开后仍继续 run 且可斜向调整', () => {
    const t = createGaitTracker();
    expect(stepGait(t, 1, 0, 16)).toBe('walk');
    expect(stepGait(t, 0, 0, 80)).toBe('idle');
    expect(stepGait(t, 1, 0, 80)).toBe('run');
    expect(t.autoRunDir).toBe(1);
    // 松开所有方向键：自动跑动保持生效
    expect(stepGait(t, 0, 0, 16)).toBe('run');
    expect(effectiveMoveX(t, 0)).toBe(1);
    expect(stepGait(t, 0, 1, 200)).toBe('run');
    expect(effectiveMoveX(t, 0)).toBe(1);
    expect(stepGait(t, 0, -1, 200)).toBe('run');
    expect(effectiveMoveX(t, 0)).toBe(1);
  });

  it('自动跑动中再次点按同向键取消自动跑动，松开停下', () => {
    const t = createGaitTracker();
    stepGait(t, 1, 0, 16);
    stepGait(t, 0, 0, 80);
    stepGait(t, 1, 0, 80);
    expect(stepGait(t, 0, 0, 16)).toBe('run');

    // 再次按下 D：退出自动跑动回落 walk，松开归 idle
    expect(stepGait(t, 1, 0, 16)).toBe('walk');
    expect(t.autoRunDir).toBe(0);
    expect(stepGait(t, 0, 0, 16)).toBe('idle');
    expect(effectiveMoveX(t, 0)).toBe(0);
  });

  it('自动跑动中按反方向取消并允许双击反向自动跑动', () => {
    const t = createGaitTracker();
    stepGait(t, 1, 0, 16);
    stepGait(t, 0, 0, 80);
    stepGait(t, 1, 0, 80);
    stepGait(t, 0, 0, 50);

    // 按一次 A：取消向右自动跑动，变为向左走
    expect(stepGait(t, -1, 0, 16)).toBe('walk');
    expect(t.autoRunDir).toBe(0);
    expect(effectiveMoveX(t, -1)).toBe(-1);

    // 松开后再按一次 A（窗口内）：进入向左自动跑动
    expect(stepGait(t, 0, 0, 80)).toBe('idle');
    expect(stepGait(t, -1, 0, 80)).toBe('run');
    expect(stepGait(t, 0, 0, 16)).toBe('run');
    expect(effectiveMoveX(t, 0)).toBe(-1);
  });

  it('双击间隔超过窗口时间则不触发自动跑动，仍为 walk', () => {
    const t = createGaitTracker();
    expect(stepGait(t, 1, 0, 16)).toBe('walk');
    expect(stepGait(t, 0, 0, 100)).toBe('idle');
    expect(stepGait(t, 0, 0, DOUBLE_TAP_WINDOW_MS + 10)).toBe('idle');
    expect(stepGait(t, 1, 0, 16)).toBe('walk');
    expect(t.autoRunDir).toBe(0);
  });

  it('resetGaitTracker 清除步态、自动跑动方向与双击计时', () => {
    const t = createGaitTracker();
    stepGait(t, 1, 0, 16);
    stepGait(t, 0, 0, 60);
    stepGait(t, 1, 0, 60);
    resetGaitTracker(t);
    expect(t.gait).toBe('idle');
    expect(t.autoRunDir).toBe(0);
    expect(effectiveMoveX(t, 0)).toBe(0);
    expect(stepGait(t, 1, 0, 16)).toBe('walk');
  });
});
