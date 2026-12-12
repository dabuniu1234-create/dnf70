/** 横向循环的半透明前景雾，不在角色上叠加网点。 */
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
        const alpha = (1 - d) ** 2 * 0.42;
        px.set((Math.floor(cx) + dx + W) % W, cy + dy, color, alpha);
      }
    }
  }
}
