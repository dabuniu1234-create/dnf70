import { expect, it } from 'vitest';
import { equipmentEdgeStyle } from './equipment-edge';

it('强化边框从 +10 起发光，+13 变红，+15 闪金', () => {
  expect(equipmentEdgeStyle(9)).toBeNull();
  expect(equipmentEdgeStyle(10)?.color).toBe('#9ecfff');
  expect(equipmentEdgeStyle(12)?.color).toBe('#48aaff');
  for (const level of [13, 14]) expect(equipmentEdgeStyle(level)?.color).toBe('#ff3948');
  for (const level of [15, 18, 25]) expect(equipmentEdgeStyle(level)?.color).toBe('#ffb617');
});

it('升级后星芒加快、变大，亮度不回退', () => {
  for (let n = 11; n <= 25; n++) {
    const a = equipmentEdgeStyle(n - 1)!;
    const b = equipmentEdgeStyle(n)!;
    expect(b.duration).toBeLessThan(a.duration);
    expect(b.size).toBeGreaterThan(a.size);
    expect(b.opacity).toBeGreaterThanOrEqual(a.opacity);
    expect(b.opacity).toBeLessThanOrEqual(1);
  }
});
