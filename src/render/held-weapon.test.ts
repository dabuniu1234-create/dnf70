import { expect, it } from 'vitest';
import { enhanceGlowStyle } from '../data/appearance';
import { drawWeaponOnCanvas2D } from './held-weapon';

it.each([0, 10, 12, 13])('剑魂 +%i 先在手后绘制原图，再叠加强化外光', level => {
  const layers: [string, number][] = [];
  const ctx = {
    globalCompositeOperation: 'source-over',
    shadowBlur: 0,
    save() {}, restore() {}, translate() {}, rotate() {},
    drawImage() { layers.push([this.globalCompositeOperation, this.shadowBlur]); },
  };
  drawWeaponOnCanvas2D(ctx as unknown as CanvasRenderingContext2D, {} as CanvasImageSource, 453, 104,
    { hiltX: 62, hiltY: 69, tipX: 94, tipY: 5, behindHand: true }, 1.06, enhanceGlowStyle(level));
  expect(layers[0]).toEqual(['destination-over', 0]);
  if (level >= 10) expect(layers[1]).toEqual(['destination-over', expect.any(Number)]);
  else expect(layers).toHaveLength(1);
  if (level >= 10) expect(layers[1]![1]).toBeGreaterThan(0);
});

it('64×64 像素武器图集关闭平滑以保持锐利，高清武器原画启用 high 质量降采样', () => {
  const pixelCtx = {
    globalCompositeOperation: 'source-over',
    shadowBlur: 0,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    drawImage() {},
  };
  drawWeaponOnCanvas2D(
    pixelCtx as unknown as CanvasRenderingContext2D,
    {} as CanvasImageSource,
    64,
    64,
    { hiltX: 62, hiltY: 69, tipX: 94, tipY: 5, behindHand: true },
    1.0,
    null,
    { x: 0, y: 0 },
  );
  expect(pixelCtx.imageSmoothingEnabled).toBe(false);

  const hdCtx = { ...pixelCtx, imageSmoothingEnabled: false, imageSmoothingQuality: 'low' };
  drawWeaponOnCanvas2D(
    hdCtx as unknown as CanvasRenderingContext2D,
    {} as CanvasImageSource,
    453,
    104,
    { hiltX: 62, hiltY: 69, tipX: 94, tipY: 5, behindHand: true },
    1.0,
    null,
  );
  expect(hdCtx.imageSmoothingEnabled).toBe(true);
  expect(hdCtx.imageSmoothingQuality).toBe('high');
});
