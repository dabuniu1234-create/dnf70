import { expect, it } from 'vitest';
import { toneDungeonPixels } from './dungeon-tone';

it('近地背景比远景更柔和，保留透明度和色相方向', () => {
  const data = new Uint8ClampedArray(20 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([250, 155, 30, 123], i);
  toneDungeonPixels(data, 1, false);
  expect(data[0]).toBeLessThan(250);
  expect(data[76]).toBeLessThan(data[0]!);
  expect(data[76]! - data[78]!).toBeLessThan(data[0]! - data[2]!);
  expect(data[76]).toBeGreaterThan(data[77]!);
  expect(data[77]).toBeGreaterThan(data[78]!);
  expect(data[79]).toBe(123);
});

it('地面各行调色一致，亮处不过曝，暗处能分辨层次', () => {
  const data = new Uint8ClampedArray([0,0,0,255, 255,255,255,255, 0,0,0,255, 255,255,255,255]);
  toneDungeonPixels(data, 2, true);
  expect(data.slice(0, 8)).toEqual(data.slice(8));
  expect(data[0]).toBeGreaterThan(0);
  expect(data[4]).toBeLessThan(160);
  expect(data[4]! - data[0]!).toBeGreaterThan(90);
});
