import { expect, it } from 'vitest';
import { paintVignette } from './fog';
import { Px } from './px';

it('小数视口生成暗角时使用完整像素，缓冲区能写入同尺寸的 RGBA 图像', () => {
  const px = new Px(1000.5, 720.25);
  paintVignette(px);

  expect([px.width, px.height]).toEqual([1001, 721]);
  const rgba = new Uint8ClampedArray(1001 * 721 * 4);
  rgba.set(px.data);
  expect(px.data.length).toBe(rgba.length);
  expect(rgba[3]).toBe(255);
  expect(px.getAlpha(500, 360)).toBe(0);
});
