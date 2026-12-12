import type { EnhanceGlowStyle } from '../data/appearance';
import type { BladeSpan } from '../data/appearance-pixels';

export function drawWeaponOnCanvas2D(
  ctx: CanvasRenderingContext2D,
  weaponImg: CanvasImageSource,
  imgW: number,
  imgH: number,
  span: BladeSpan,
  typeScale: number,
  enhStyle: EnhanceGlowStyle | null,
): void {
  const dx = span.tipX - span.hiltX;
  const dy = span.tipY - span.hiltY;
  const len = Math.hypot(dx, dy);
  if (len < 6 || imgW <= 0 || imgH <= 0) return;

  const angle = Math.atan2(dy, dx);
  // 剑魂的剑尖已接近帧边界，避免长武器越界写进相邻帧。
  const drawLen = len * typeScale;
  const grip = span.behindHand ? 0.135 : 0.24;
  const scaleX = drawLen / (imgW * (0.98 - grip));
  const scaleY = scaleX * (span.behindHand ? 1.05 : 1.42);

  ctx.save();
  if (span.behindHand) ctx.globalCompositeOperation = 'destination-over';
  ctx.translate(span.hiltX, span.hiltY);
  ctx.rotate(angle);
  if (dx < 0) ctx.scale(1, -1);
  ctx.imageSmoothingEnabled = true;
  const draw = () => ctx.drawImage(weaponImg, -imgW * grip * scaleX, -imgH * 0.5 * scaleY, imgW * scaleX, imgH * scaleY);
  if (enhStyle && enhStyle.level >= 10) {
    // destination-over 会先把阴影绘到手后，再把原图压到阴影后。先铺原图保留剑身细节。
    if (span.behindHand) draw();
    ctx.shadowColor = enhStyle.colorCss;
    ctx.shadowBlur = enhStyle.level >= 13 ? 3.5 : enhStyle.level >= 12 ? 2.2 : 1.4;
  }
  draw();
  ctx.restore();
}
