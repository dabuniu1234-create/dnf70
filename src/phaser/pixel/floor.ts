/**
 * 地面层（程序化像素）：140px 纵深的地面带 + 前方裙边，横向 384px 无缝平铺。
 *
 * - 伪透视：7 行砖石从后到前逐行变高（14 → 26px）、砖宽变大；
 * - 光影：后排更暗（光从前上方来），每块砖石有顶高光 / 底阴影 / 圆角切角；
 * - 后缘（贴墙处）有一道抖动的环境遮蔽暗带，前沿一条高光线，裙边向下渐暗。
 */

import { Px, shade, mix } from './px';
import type { FloorSpec } from './themes';

export const FLOOR_TILE_WIDTH = 384;
export const FLOOR_DEPTH_ROWS: readonly number[] = [14, 16, 18, 20, 22, 24, 26, 30, 36];
export const FLOOR_DEPTH = FLOOR_DEPTH_ROWS.reduce((a, b) => a + b, 0); // 206
export const FLOOR_APRON_HEIGHT = 260;
export const FLOOR_TEXTURE_HEIGHT = FLOOR_DEPTH + FLOOR_APRON_HEIGHT;

/** 后排 → 前排的亮度系数 */
const rowLight = (row: number): number => 0.66 + (0.4 * row) / (FLOOR_DEPTH_ROWS.length - 1);

/** 从一组宽度里随机拼满一行（最后一块补齐到 width），返回每块 [x, w] */
function tileRow(px: Px, width: number, widths: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  let x = 0;
  while (x < width) {
    let w = px.rng.pick(widths);
    if (x + w > width - Math.min(...widths) / 2) w = width - x;
    out.push([x, w]);
    x += w;
  }
  return out;
}

export function paintFloor(px: Px, spec: FloorSpec): void {
  px.clear(spec.grout);
  let y = 0;
  for (let row = 0; row < FLOOR_DEPTH_ROWS.length; row++) {
    const rh = FLOOR_DEPTH_ROWS[row]!;
    const light = rowLight(row);
    switch (spec.kind) {
      case 'stones':
        paintStoneRow(px, y, rh, spec, light, row);
        break;
      case 'bricks':
        paintBrickRow(px, y, rh, spec, light, row);
        break;
      case 'planks':
        paintPlankRow(px, y, rh, spec, light, row);
        break;
      case 'metal':
        paintMetalRow(px, y, rh, spec, light, row);
        break;
      case 'dirt':
        paintDirtRow(px, y, rh, spec, light, row);
        break;
    }
    y += rh;
  }
  // 后缘环境遮蔽（贴墙处最暗，向前抖动渐亮）
  px.rect(0, 0, px.width, 4, shade(spec.grout, 0.6));
  for (let dy = 0; dy < 14; dy++) px.dither(0, 4 + dy, px.width, 1, shade(spec.grout, 0.55), (1 - dy / 14) * 0.75);
  // 前沿高光 + 阴影
  px.hline(0, px.width - 1, FLOOR_DEPTH - 1, spec.edge);
  px.hline(0, px.width - 1, FLOOR_DEPTH - 2, shade(spec.edge, 0.8));
  // 裙边：向下渐暗 + 轻微纹理
  px.rect(0, FLOOR_DEPTH, px.width, FLOOR_APRON_HEIGHT, spec.apron);
  for (let dy = 0; dy < 48; dy++) px.dither(0, FLOOR_DEPTH + dy, px.width, 1, shade(spec.apron, 0.72), (1 - dy / 48) * 0.7);
  px.speckle(0, FLOOR_DEPTH + 8, px.width, FLOOR_APRON_HEIGHT - 8, [shade(spec.apron, 1.25), shade(spec.apron, 0.8)], 0.012);
  px.hline(0, px.width - 1, FLOOR_DEPTH, shade(spec.edge, 0.5));
}

function paintStoneRow(px: Px, y: number, rh: number, spec: FloorSpec, light: number, row: number): void {
  const widths = [32, 32, 48, 48, 64, 64, 96].map((w) => Math.round((w * (0.7 + row * 0.08)) / 4) * 4);
  const stones = tileRow(px, px.width, widths);
  for (const [x, w] of stones) {
    const variant = px.rng.pick(spec.variants);
    const base = shade(variant, light);
    px.rect(x + 1, y + 1, w - 2, rh - 2, base);
    // 枕面：上 / 左受光，下 / 右背光
    px.hline(x + 2, x + w - 3, y + 1, shade(base, 1.2));
    px.vline(x + 1, y + 2, y + rh - 3, shade(base, 1.1));
    px.hline(x + 2, x + w - 3, y + rh - 2, shade(base, 0.76));
    px.vline(x + w - 2, y + 2, y + rh - 3, shade(base, 0.86));
    // 圆角切角
    px.set(x + 1, y + 1, spec.grout);
    px.set(x + w - 2, y + 1, spec.grout);
    px.set(x + 1, y + rh - 2, spec.grout);
    px.set(x + w - 2, y + rh - 2, spec.grout);
    if (px.rng.chance(0.3) && w > 24) {
      const cx = x + px.rng.int(6, w - 8);
      px.line(cx, y + 3, cx + px.rng.int(-6, 6), y + rh - 4, 1, shade(base, 0.72));
    }
    if (px.rng.chance(0.35)) px.speckle(x + 3, y + 3, w - 6, rh - 6, [shade(base, 1.12), shade(base, 0.9)], 0.05);
  }
}

function paintBrickRow(px: Px, y: number, rh: number, spec: FloorSpec, light: number, row: number): void {
  const bw = [32, 32, 48, 48, 64, 64, 96][row]!;
  const offset = (row % 2) * (bw / 2);
  for (let x = -bw + offset; x < px.width; x += bw) {
    const variant = px.rng.pick(spec.variants);
    const base = shade(variant, light * px.rng.range(0.94, 1.06));
    px.rect(x + 1, y + 1, bw - 2, rh - 2, base);
    px.hline(x + 1, x + bw - 2, y + 1, shade(base, 1.18));
    px.hline(x + 1, x + bw - 2, y + rh - 2, shade(base, 0.78));
    px.vline(x + 1, y + 2, y + rh - 3, shade(base, 1.08));
    px.vline(x + bw - 2, y + 2, y + rh - 3, shade(base, 0.86));
    if (px.rng.chance(0.2)) px.speckle(x + 3, y + 3, bw - 6, rh - 6, [shade(base, 0.85), shade(base, 1.1)], 0.06);
  }
}

function paintPlankRow(px: Px, y: number, rh: number, spec: FloorSpec, light: number, _row: number): void {
  const lengths = [96, 128, 192];
  const boards = tileRow(px, px.width, lengths);
  for (const [x, w] of boards) {
    const variant = px.rng.pick(spec.variants);
    const base = shade(variant, light * px.rng.range(0.95, 1.05));
    px.rect(x + 1, y + 1, w - 2, rh - 2, base);
    px.hline(x + 1, x + w - 2, y + 1, shade(base, 1.16));
    px.hline(x + 1, x + w - 2, y + rh - 2, shade(base, 0.74));
    // 木纹：两条略带起伏的深线
    for (let g = 0; g < 2; g++) {
      let gy = y + px.rng.int(4, Math.max(5, rh - 5));
      for (let gx = x + 3; gx < x + w - 3; gx += 6) {
        if (px.rng.chance(0.25)) gy += px.rng.chance(0.5) ? 1 : -1;
        if (gy > y + 2 && gy < y + rh - 3) px.hline(gx, gx + 4, gy, shade(base, 0.84));
      }
    }
    if (px.rng.chance(0.4)) px.circle(x + px.rng.int(8, Math.max(9, w - 8)), y + Math.round(rh / 2), 1, shade(base, 0.7));
    px.set(x + 2, y + 3, shade(base, 1.35));
    px.set(x + w - 3, y + rh - 4, shade(base, 1.35));
  }
}

function paintMetalRow(px: Px, y: number, rh: number, spec: FloorSpec, light: number, row: number): void {
  const bw = row < 3 ? 96 : 128;
  const offset = (row % 2) * (bw / 2);
  for (let x = -bw + offset; x < px.width; x += bw) {
    const variant = px.rng.pick(spec.variants);
    const base = shade(variant, light * px.rng.range(0.96, 1.04));
    px.rect(x + 1, y + 1, bw - 2, rh - 2, base);
    px.hline(x + 1, x + bw - 2, y + 1, shade(base, 1.2));
    px.hline(x + 1, x + bw - 2, y + rh - 2, shade(base, 0.75));
    for (let rx = x + 6; rx < x + bw - 4; rx += 16) {
      px.set(rx, y + 3, shade(base, 1.4));
      px.set(rx, y + rh - 4, shade(base, 1.4));
    }
    if (px.rng.chance(0.35)) {
      const sx = x + px.rng.int(6, bw - 20);
      const sy = y + px.rng.int(4, Math.max(5, rh - 5));
      px.hline(sx, sx + px.rng.int(6, 14), sy, shade(base, 1.3));
    }
  }
}

function paintDirtRow(px: Px, y: number, rh: number, spec: FloorSpec, light: number, _row: number): void {
  // 4×4 色块噪声打底
  for (let by = y; by < y + rh; by += 4) {
    for (let bx = 0; bx < px.width; bx += 4) {
      const base = shade(px.rng.pick(spec.variants), light * px.rng.range(0.92, 1.08));
      px.rect(bx, by, 4, 4, base);
    }
  }
  // 碎石与土块
  const count = Math.round((px.width / 16) * (rh / 6));
  for (let i = 0; i < count; i++) {
    const sx = px.rng.int(0, px.width - 1);
    const sy = y + px.rng.int(1, rh - 3);
    const base = shade(spec.variants[0]!, light * 1.25);
    px.ellipse(sx, sy, px.rng.int(1, 3), 1, base);
    px.set(sx, sy - 1, shade(base, 1.15));
  }
  for (let i = 0; i < count / 2; i++) {
    const sx = px.rng.int(0, px.width - 1);
    const sy = y + px.rng.int(1, rh - 2);
    px.hline(sx, sx + px.rng.int(2, 6), sy, shade(spec.grout, 1.1));
  }
  // 草簇（只在少数主题的 dirt 上出现，颜色取 edge 的偏绿）
  if (px.rng.chance(0.5)) {
    for (let i = 0; i < 4; i++) {
      const gx = px.rng.int(0, px.width - 1);
      const gy = y + px.rng.int(2, rh - 2);
      px.vline(gx, gy - 3, gy, mix(spec.edge, 0x4a6a2a, 0.6));
      px.set(gx - 1, gy - 1, mix(spec.edge, 0x4a6a2a, 0.6));
      px.set(gx + 1, gy - 2, mix(spec.edge, 0x4a6a2a, 0.6));
    }
  }
}

/** 供场景 / 文档读取的地面几何 */
export const FLOOR_GEOMETRY = { depth: FLOOR_DEPTH, rows: FLOOR_DEPTH_ROWS, apron: FLOOR_APRON_HEIGHT } as const;
