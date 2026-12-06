import { describe, expect, it } from 'vitest';
import { createFixedStepper } from './loop';

const FRAME_60 = 1000 / 60;

describe('createFixedStepper · 固定步长循环', () => {
  it('默认 60Hz，一帧 16.67ms 推进一步', () => {
    const stepper = createFixedStepper();
    expect(stepper.hz).toBe(60);
    expect(stepper.stepMs).toBeCloseTo(FRAME_60);
    expect(stepper.maxCatchUp).toBe(5);
    expect(stepper.advance(FRAME_60)).toBe(1);
    expect(stepper.tick).toBe(1);
    expect(stepper.accumulatorMs).toBeLessThan(1e-6);
  });

  it('不足一步的时间会累加到下一步', () => {
    const stepper = createFixedStepper();
    expect(stepper.advance(8)).toBe(0);
    expect(stepper.advance(FRAME_60 - 8)).toBe(1);
    expect(stepper.alpha).toBeGreaterThanOrEqual(0);
    expect(stepper.alpha).toBeLessThan(1);
  });

  it('连续 60 帧共推进 60 步（允许 ±1 的舍入误差后精确定格）', () => {
    const stepper = createFixedStepper();
    let total = 0;
    for (let i = 0; i < 60; i++) total += stepper.advance(16.7);
    expect(total).toBe(60);
    expect(stepper.tick).toBe(60);
  });

  it('卡顿后最多补 5 步，多余时间丢弃，不会死亡螺旋', () => {
    const stepper = createFixedStepper();
    expect(stepper.advance(1000)).toBe(5);
    expect(stepper.tick).toBe(5);
    expect(stepper.accumulatorMs).toBeLessThan(stepper.stepMs);
    // 之后恢复普通帧率：每帧只走一步
    expect(stepper.advance(FRAME_60)).toBe(1);
  });

  it('单帧计入的真实时间有上限（切后台再回来不会一次补几百步）', () => {
    const stepper = createFixedStepper({ maxFrameMs: 100 });
    expect(stepper.advance(10_000)).toBe(5);
    expect(stepper.accumulatorMs).toBeLessThan(stepper.stepMs);
  });

  it('非法或非正的时间不推进', () => {
    const stepper = createFixedStepper();
    expect(stepper.advance(0)).toBe(0);
    expect(stepper.advance(-16)).toBe(0);
    expect(stepper.advance(Number.NaN)).toBe(0);
    expect(stepper.advance(Number.POSITIVE_INFINITY)).toBe(0);
    expect(stepper.tick).toBe(0);
  });

  it('reset 清零 tick 与累加器', () => {
    const stepper = createFixedStepper();
    stepper.advance(40);
    expect(stepper.tick).toBe(2);
    stepper.reset();
    expect(stepper.tick).toBe(0);
    expect(stepper.accumulatorMs).toBe(0);
  });

  it('支持其它频率与补帧上限', () => {
    const slow = createFixedStepper({ hz: 30, maxCatchUp: 2 });
    expect(slow.stepMs).toBeCloseTo(1000 / 30);
    expect(slow.advance(1000 / 30)).toBe(1);
    expect(slow.advance(500)).toBe(2);
  });

  it('拒绝非法配置', () => {
    expect(() => createFixedStepper({ hz: 0 })).toThrow();
    expect(() => createFixedStepper({ maxCatchUp: 0 })).toThrow();
    expect(() => createFixedStepper({ maxFrameMs: -1 })).toThrow();
  });
});
