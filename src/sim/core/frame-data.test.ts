import { describe, expect, it } from 'vitest';
import { activeStartOf, canCancelAt, hitCountOf, isHitFrame, phaseAt, totalFrames, type FrameData } from './frame-data';

const single: FrameData = { startup: 4, active: 3, recovery: 8 };
const multi: FrameData = { startup: 5, active: 3, recovery: 10, hits: 3, hitInterval: 4, cancelFrom: 14 };

describe('帧数据', () => {
  it('单段：起手 4 / 有效 3 / 收招 8，总 15 帧', () => {
    expect(hitCountOf(single)).toBe(1);
    expect(totalFrames(single)).toBe(15);
    expect(phaseAt(single, 0)).toEqual({ phase: 'startup', hitIndex: -1 });
    expect(phaseAt(single, 3)).toEqual({ phase: 'startup', hitIndex: -1 });
    expect(phaseAt(single, 4)).toEqual({ phase: 'active', hitIndex: 0 });
    expect(phaseAt(single, 6)).toEqual({ phase: 'active', hitIndex: 0 });
    expect(phaseAt(single, 7)).toEqual({ phase: 'recovery', hitIndex: -1 });
    expect(phaseAt(single, 14)).toEqual({ phase: 'recovery', hitIndex: -1 });
    expect(phaseAt(single, 15)).toEqual({ phase: 'done', hitIndex: -1 });
    expect(phaseAt(single, -1).phase).toBe('done');
  });

  it('多段：第 i 段起点 = startup + i·(active + interval)', () => {
    expect(hitCountOf(multi)).toBe(3);
    expect(activeStartOf(multi, 0)).toBe(5);
    expect(activeStartOf(multi, 1)).toBe(12);
    expect(activeStartOf(multi, 2)).toBe(19);
    expect(totalFrames(multi)).toBe(32);
    expect(phaseAt(multi, 5).hitIndex).toBe(0);
    expect(phaseAt(multi, 8).phase).toBe('startup'); // 段间隔仍算起手（无判定）
    expect(phaseAt(multi, 12).hitIndex).toBe(1);
    expect(phaseAt(multi, 19).hitIndex).toBe(2);
    expect(phaseAt(multi, 22).phase).toBe('recovery');
    expect(phaseAt(multi, 31).phase).toBe('recovery');
    expect(phaseAt(multi, 32).phase).toBe('done');
    expect(isHitFrame(multi, 12)).toBe(true);
    expect(isHitFrame(multi, 12, 0)).toBe(false);
    expect(isHitFrame(multi, 8)).toBe(false);
  });

  it('hits 参数可覆盖定义段数（修改器段数% 后）', () => {
    expect(totalFrames(multi, 2)).toBe(12 + 3 + 10);
    expect(phaseAt(multi, 19, 2).phase).toBe('recovery');
  });

  it('取消窗口：cancelFrom 之前不可取消；cancelInto 限制目标', () => {
    expect(canCancelAt(multi, 13, 'attack')).toBe(false);
    expect(canCancelAt(multi, 14, 'attack')).toBe(true);
    expect(canCancelAt(multi, 14, 'skill')).toBe(true);
    const limited: FrameData = { startup: 4, active: 2, recovery: 10, cancelFrom: 6, cancelInto: ['jump'] };
    expect(canCancelAt(limited, 6, 'attack')).toBe(false);
    expect(canCancelAt(limited, 6, 'jump')).toBe(true);
  });

  it('缺省 cancelFrom = 最后一段有效帧结束', () => {
    expect(canCancelAt(single, 6)).toBe(false);
    expect(canCancelAt(single, 7)).toBe(true);
  });
});
