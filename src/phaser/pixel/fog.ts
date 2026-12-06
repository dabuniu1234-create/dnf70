/**
 * 前景雾带与暗角（程序化像素）。
 * - 雾带：横向 512px 无缝，一团团抖动的半透明雾，叠在角色之上缓慢漂移；
 * - 暗角：四角变暗的抖动遮罩，整屏固定，让画面向中心聚焦。
 */

import { Px } from './px';

export const FOG_TILE_WIDTH = 512;
export const FOG_TILE_HEIGHT = 160;

export function paintFog(px: Px, color: number): void {
  px.clearTransparent();
  const W = px.width;
  const H = px.height;
  for (let i = 0; i < 14; i++) {
    const cx = px.rng.range(0, W);
    const cy = px.rng.range(H * 0.35, H * 0.95);
    const rx = px.rng.range(50, 110);
    const ry = px.rng.range(14, 30);
    for (let dy = -Math.ceil(ry); dy <= ry; dy++) {
      for (let dx = -Math.ceil(rx); dx <= rx; dx++) {
        const d = Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
        if (d > 1) continue;
        const density = (1 - d) * 0.75;
        const threshold = (((dy + cy) & 3) << 2) | ((dx + cx) & 3);
        const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5][threshold]! + 0.5;
        if (bayer / 16 < density) px.set(cx + dx, cy + dy, color, 0.5);
      }
    }
  }
}

/** 暗角遮罩：全屏尺寸，透明中心 → 四角抖动的黑 */
export function paintVignette(px: Px, strength = 0.55): void {
  px.clearTransparent();
  const W = px.width;
  const H = px.height;
  const cx = W / 2;
  const cy = H / 2;
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < H; y++) {
    const ny = (y - cy) / cy;
    for (let x = 0; x < W; x++) {
      const nx = (x - cx) / cx;
      const d = Math.sqrt(nx * nx * 0.9 + ny * ny);
      if (d < 0.6) continue;
      const density = Math.min(1, ((d - 0.6) / 0.5) * strength);
      if ((bayer[((y & 3) << 2) | (x & 3)]! + 0.5) / 16 < density) px.buf[y * W + x] = 0xff000000;
    }
  }
}
