/** 按原图亮度压缩高光。近地面降低色彩和明暗反差，略抬暗部，保留深色角色轮廓。 */
export function toneDungeonPixels(data: Uint8ClampedArray, width: number, floor: boolean): void {
  const height = data.length / (width * 4);
  for (let y = 0; y < height; y++) {
    const t = Math.max(0, Math.min(1, (y / height - .43) / .52));
    const focus = floor ? 1 : t * t * (3 - 2 * t);
    const saturation = .72 - .24 * focus;
    const contrast = .86 - .22 * focus;
    const black = 5 + 10 * focus;
    for (let i = y * width * 4, end = i + width * 4; i < end; i += 4) {
      const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
      const luma = .213 * r + .715 * g + .072 * b;
      const gain = contrast - .19 * luma / 255;
      const gray = black + gain * luma * (1 - saturation);
      const color = gain * saturation;
      data[i] = gray + r * color;
      data[i + 1] = gray + g * color + 1;
      data[i + 2] = gray + b * color + 5;
    }
  }
}
