import { expect, it } from 'vitest';
import { paintFog } from './fog';
import { Px } from './px';
import { paintSky } from './sky';
import { getTheme } from './themes';

it('小数视口创建纹理时使用完整像素，缓冲区能写入同尺寸的 RGBA 图像', () => {
  const px = new Px(1000.5, 720.25);
  px.clearTransparent();
  px.set(0, 0, 0x000000);

  expect([px.width, px.height]).toEqual([1001, 721]);
  const rgba = new Uint8ClampedArray(1001 * 721 * 4);
  rgba.set(px.data);
  expect(px.data.length).toBe(rgba.length);
  expect(rgba[3]).toBe(255);
  expect(px.getAlpha(500, 360)).toBe(0);
});

it('前景雾使用渐变透明度，不在角色上叠加硬边网点', () => {
  const px = new Px(512, 160);
  paintFog(px, 0x6a8aa8);
  const levels = new Set(px.data.filter((_, i) => i % 4 === 3));
  expect(levels.size).toBeGreaterThan(32);
  expect(levels.has(255)).toBe(false);
});

it('幽灵列车站台上方只有星空，渐变不产生交替黑点', () => {
  const sky = getTheme('ghost-train').sky;
  expect(sky.moon).toBeUndefined();
  const px = new Px(32, 160);
  paintSky(px, { ...sky, stars: undefined });
  for (let y = 0; y < px.height; y++) {
    expect(new Set(px.buf.subarray(y * px.width, (y + 1) * px.width)).size).toBe(1);
  }
});

it('透明底上的阴影保留半透明度，多层叠加按源覆盖混合', () => {
  const px = new Px(1, 1);
  px.set(0, 0, 0x000000, 0.5);
  expect(px.getAlpha(0, 0)).toBeCloseTo(0.5, 2);
  px.set(0, 0, 0xffffff, 0.5);
  expect(px.getAlpha(0, 0)).toBeCloseTo(0.75, 2);
  expect(px.get(0, 0)).toBe(0xaaaaaa);
});
