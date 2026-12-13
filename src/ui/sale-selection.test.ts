import { describe, expect, it } from 'vitest';
import { sweptSlots } from './sale-selection';

describe('出售横拖', () => {
  it('左右快速拖过整排时补足中间格子', () => {
    expect(sweptSlots(5, 9, 5)).toEqual([5, 6, 7, 8, 9]);
    expect(sweptSlots(4, 0, 5)).toEqual([4, 3, 2, 1, 0]);
    expect(sweptSlots(3, 5, 3)).toEqual([3, 4, 5]);
  });

  it('换行时不会连带勾选两行之间没碰过的格子', () => {
    expect(sweptSlots(1, 6, 5)).toEqual([6]);
  });
});
