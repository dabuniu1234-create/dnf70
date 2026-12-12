/**
 * 天空层与远景剪影层（程序化像素，按种子生成，横向无缝可平铺）。
 *
 * - 天空：竖向渐变 + 星星 / 月亮 / 云；高度随视口（地面后缘以上全部是天空）。
 * - 远景：山脊 / 城市轮廓 / 森林 / 桅杆 / 丘陵废墟 / 尖塔，底边贴地面后缘，以上透出天空。
 * 所有周期函数都用 2π·k·x/W（k 为整数），保证纹理在 x = W 处无缝。
 */

import { Px, shade, mix } from './px';
import type { FarSpec, SkySpec } from './themes';

export const SKY_TILE_WIDTH = 768;
export const FAR_TILE_WIDTH = 512;

const TAU = Math.PI * 2;

// ———————————————————————————————— 天空 ————————————————————————————————

export function paintSky(px: Px, spec: SkySpec): void {
  if (spec.levels === undefined) {
    for (let y = 0; y < px.height; y++) {
      px.rect(0, y, px.width, 1, mix(spec.top, spec.bottom, y / Math.max(1, px.height - 1)));
    }
  } else {
    px.gradientV(0, 0, px.width, px.height, spec.top, spec.bottom, spec.levels);
  }
  if (spec.stars) paintStars(px, spec.stars, spec.top);
  if (spec.moon) paintMoon(px, spec.moon);
  if (spec.clouds) paintClouds(px, spec.clouds);
}

interface StarSpec {
  density: number;
  color: number;
  bright: number;
}

function paintStars(px: Px, spec: StarSpec, skyTop: number): void {
  const count = Math.round(px.width * px.height * spec.density);
  // 星星只在上半段（靠近地平线被霞光淹没）；绝大多数很暗，只有少数亮星带十字光芒
  for (let i = 0; i < count; i++) {
    const x = Math.floor(px.rng.next() * px.width);
    const y = Math.floor(px.rng.next() * px.height * 0.58);
    const bright = px.rng.chance(0.06);
    const color = bright ? spec.bright : mix(mix(spec.color, skyTop, 0.55), spec.color, px.rng.range(0, 0.45));
    px.set(x, y, color);
    if (bright) {
      px.set(x - 1, y, spec.color, 0.6);
      px.set(x + 1, y, spec.color, 0.6);
      px.set(x, y - 1, spec.color, 0.6);
      px.set(x, y + 1, spec.color, 0.6);
    }
  }
}

function paintMoon(px: Px, moon: NonNullable<SkySpec['moon']>): void {
  const cx = ((moon.x % px.width) + px.width) % px.width;
  const cy = moon.y;
  const r = moon.radius;
  px.glow(cx, cy, r * 3.4, moon.glow, 0.32);
  px.glow(cx, cy, r * 1.8, moon.glow, 0.3);
  // 月盘：先画偏移的暗面，再画亮面，右下留一圈暗边
  px.circle(cx + 1, cy + 1, r, shade(moon.color, 0.82));
  px.circle(cx - 1, cy - 1, r - 1, moon.color);
  // 环形山
  const craters = [
    [-r * 0.35, -r * 0.2, r * 0.22],
    [r * 0.25, r * 0.3, r * 0.18],
    [r * 0.1, -r * 0.5, r * 0.14],
    [-r * 0.1, r * 0.55, r * 0.1],
  ] as const;
  for (const [dx, dy, cr] of craters) px.circle(cx - 1 + dx, cy - 1 + dy, cr, shade(moon.color, 0.9));
}

function paintClouds(px: Px, spec: NonNullable<SkySpec['clouds']>): void {
  for (let i = 0; i < spec.count; i++) {
    const x = px.rng.range(0, px.width);
    const y = px.rng.range(spec.yMin, spec.yMax);
    const s = spec.scale * px.rng.range(0.6, 1.15);
    px.wrapX(x, (at) => paintCloud(px, at, y, s, spec.color, spec.alpha));
  }
}

function paintCloud(px: Px, x: number, y: number, s: number, color: number, alpha: number): void {
  const dark = shade(color, 0.8);
  const light = shade(color, 1.14);
  px.ellipse(x, y + 4 * s, 40 * s, 8 * s, dark, alpha);
  px.ellipse(x - 20 * s, y, 22 * s, 9 * s, color, alpha);
  px.ellipse(x + 22 * s, y + 1 * s, 20 * s, 8 * s, color, alpha);
  px.ellipse(x, y - 3 * s, 28 * s, 12 * s, color, alpha);
  px.ellipse(x, y + 2 * s, 44 * s, 8 * s, color, alpha);
  px.ellipse(x - 4 * s, y - 9 * s, 14 * s, 4 * s, light, alpha);
}

// ———————————————————————————————— 远景 ————————————————————————————————

export function paintFar(px: Px, spec: FarSpec): void {
  px.clearTransparent();
  // 剪影高度尺度：纹理比中景高出一截（由 stage 决定），剪影按 S 画、底边贴纹理底
  const S = Math.max(spec.height, px.height - 24);
  switch (spec.kind) {
    case 'ridges':
      paintRidges(px, spec, S);
      break;
    case 'city':
      paintCity(px, spec, S);
      break;
    case 'forest':
      paintForest(px, spec, S);
      break;
    case 'masts':
      paintMasts(px, spec, S);
      break;
    case 'hills':
      paintHills(px, spec, S);
      break;
    case 'spires':
      paintSpires(px, spec, S);
      break;
  }
}

/** 按列填充剪影：profile(x) 返回该列顶部 y */
function fillColumns(px: Px, profile: (x: number) => number, color: number, edgeColor?: number): void {
  const W = px.width;
  const H = px.height;
  for (let x = 0; x < W; x++) {
    const top = Math.max(0, Math.round(profile(x)));
    px.rect(x, top, 1, H - top, color);
    if (edgeColor) px.set(x, top, edgeColor);
  }
}

function paintRidges(px: Px, spec: FarSpec, S: number): void {
  const W = px.width;
  const H = px.height;
  const p1 = px.rng.range(0, TAU);
  const p2 = px.rng.range(0, TAU);
  const p3 = px.rng.range(0, TAU);
  const p4 = px.rng.range(0, TAU);
  const p5 = px.rng.range(0, TAU);
  const back = (x: number): number =>
    H - S * (0.46 + 0.2 * Math.sin((TAU * 2 * x) / W + p1) + 0.12 * Math.sin((TAU * 5 * x) / W + p2) + 0.06 * Math.sin((TAU * 11 * x) / W + p3));
  const front = (x: number): number => {
    const a = 0.5 + 0.5 * Math.sin((TAU * 3 * x) / W + p4);
    const b = 0.5 + 0.5 * Math.sin((TAU * 7 * x) / W + p5);
    return H - S * (0.2 + 0.34 * a + 0.22 * b * b * b);
  };
  fillColumns(px, back, spec.color2);
  fillColumns(px, front, spec.color, shade(spec.color, 1.45));
  if (spec.detail !== undefined) {
    const count = Math.round(W * 0.9);
    for (let i = 0; i < count; i++) {
      const x = Math.floor(px.rng.next() * W);
      const top = front(x);
      const y = Math.round(top + px.rng.next() * (H - top));
      px.set(x, y, spec.detail, 0.8);
    }
  }
}

function paintCity(px: Px, spec: FarSpec, S: number): void {
  const W = px.width;
  const H = px.height;
  // 后排
  let x = 0;
  while (x < W) {
    const w = px.rng.int(24, 64);
    const h = px.rng.int(Math.round(S * 0.3), Math.round(S * 0.72));
    px.rect(x, H - h, w, h, spec.color2);
    x += w + px.rng.int(2, 10);
  }
  // 前排 + 亮窗
  x = 0;
  while (x < W) {
    const w = px.rng.int(40, 96);
    const h = px.rng.int(Math.round(S * 0.5), Math.round(S * 0.95));
    const top = H - h;
    px.rect(x, top, w, h, spec.color);
    px.hline(x, x + w - 1, top, shade(spec.color, 1.4));
    if (px.rng.chance(0.5)) px.rect(x + px.rng.int(4, Math.max(4, w - 14)), top - 6, 8, 6, spec.color); // 水塔
    if (px.rng.chance(0.4)) {
      const ax = x + px.rng.int(4, Math.max(4, w - 4));
      px.vline(ax, top - px.rng.int(10, 22), top - 1, spec.color);
    }
    if (spec.detail !== undefined) {
      for (let wy = top + 8; wy < H - 6; wy += 7) {
        for (let wx = x + 5; wx < x + w - 4; wx += 6) {
          if (px.rng.chance(0.16)) px.rect(wx, wy, 2, 2, spec.detail, 0.9);
        }
      }
    }
    x += w + px.rng.int(0, 6);
  }
}

function paintForest(px: Px, spec: FarSpec, S: number): void {
  const W = px.width;
  const H = px.height;
  // 后排：圆冠树团
  for (let cx = 0; cx < W + 40; cx += 22) {
    const r = px.rng.int(22, 38);
    px.circle(cx, H - 54 + px.rng.int(-10, 10), r, spec.color2);
  }
  px.rect(0, H - 40, W, 40, spec.color2);
  // 前排：针叶树（阶梯金字塔）+ 少量圆冠树
  let x = px.rng.int(0, 20);
  while (x < W) {
    const w = px.rng.int(36, 60);
    const h = px.rng.int(70, Math.min(170, S - 10));
    const top = H - h;
    const base = H - 4;
    if (px.rng.chance(0.7)) {
      for (let y = top; y < base; y += 4) {
        const t = (y - top) / (base - top);
        const half = Math.round((w / 2) * t);
        px.rect(x - half, y, half * 2 + 1, 4, spec.color);
      }
      px.rect(x - 2, base - 6, 5, 8, spec.color);
    } else {
      px.rect(x - 2, H - 70, 5, 66, spec.color);
      px.circle(x, H - 84, Math.round(w * 0.42), spec.color);
      px.circle(x - w * 0.25, H - 74, Math.round(w * 0.3), spec.color);
      px.circle(x + w * 0.25, H - 76, Math.round(w * 0.28), spec.color);
    }
    x += w + px.rng.int(6, 20);
  }
  px.rect(0, H - 4, W, 4, spec.color);
  if (spec.detail !== undefined) {
    for (let i = 0; i < W * 1.2; i++) {
      const dx = Math.floor(px.rng.next() * W);
      const dy = H - px.rng.int(60, 150);
      px.set(dx, dy, spec.detail, 0.8);
    }
  }
}

function paintMasts(px: Px, spec: FarSpec, _S: number): void {
  const W = px.width;
  const H = px.height;
  const seaTop = H - 46;
  const sea = spec.horizon ?? spec.color2;
  // 远处岛屿 / 灯塔
  px.ellipse(W * 0.82, seaTop + 2, 70, 9, spec.color2);
  px.rect(W * 0.82 - 5, seaTop - 28, 10, 30, spec.color2);
  if (spec.detail !== undefined) {
    px.rect(W * 0.82 - 3, seaTop - 26, 6, 4, spec.detail);
    px.glow(W * 0.82, seaTop - 24, 14, spec.detail, 0.5);
  }
  // 远处帆船
  for (const sx of [W * 0.18, W * 0.55]) {
    px.rect(sx - 20, seaTop - 8, 40, 8, spec.color2);
    px.vline(sx, seaTop - 50, seaTop - 9, spec.color2);
    px.line(sx + 1, seaTop - 48, sx + 18, seaTop - 10, 1, spec.color2);
    px.vline(sx - 10, seaTop - 34, seaTop - 9, spec.color2);
  }
  // 海面
  px.rect(0, seaTop, W, H - seaTop, sea);
  px.hline(0, W - 1, seaTop, shade(sea, 1.35));
  const wave = shade(sea, 1.22);
  for (let y = seaTop + 4; y < H; y += 6) {
    for (let x = ((y / 6) | 0) % 2 ? 0 : 3; x < W; x += 7) {
      if (px.rng.chance(0.55)) px.rect(x, y, 3, 1, wave);
    }
  }
  // 本船桅杆（前景）
  const masts = [
    { x: Math.round(W * 0.28), top: seaTop - 150, yards: [96, 72, 48] },
    { x: Math.round(W * 0.74), top: seaTop - 120, yards: [72, 52] },
  ];
  for (const mast of masts) {
    px.rect(mast.x - 1, mast.top, 3, H - mast.top, spec.color);
    let yi = 0;
    for (const yw of mast.yards) {
      const y = mast.top + 22 + yi * 36;
      px.rect(mast.x - yw / 2, y, yw, 3, spec.color);
      px.rect(mast.x - yw / 2 + 6, y + 3, yw - 12, 6, shade(spec.color, 1.18)); // 收起的帆
      px.line(mast.x, mast.top + 4, mast.x - yw / 2, y, 1, spec.color); // 支索
      px.line(mast.x, mast.top + 4, mast.x + yw / 2, y, 1, spec.color);
      yi++;
    }
    px.rect(mast.x - 2, mast.top - 6, 5, 6, shade(spec.color, 1.3)); // 桅顶
    if (spec.detail !== undefined) px.set(mast.x, mast.top - 8, spec.detail);
  }
}

function paintHills(px: Px, spec: FarSpec, S: number): void {
  const W = px.width;
  const H = px.height;
  const p1 = px.rng.range(0, TAU);
  const p2 = px.rng.range(0, TAU);
  const p3 = px.rng.range(0, TAU);
  const p4 = px.rng.range(0, TAU);
  const k = S / 100;
  const back = (x: number): number => H - (44 * k + 20 * k * Math.sin((TAU * 2 * x) / W + p1) + 10 * k * Math.sin((TAU * 5 * x) / W + p2));
  const front = (x: number): number => H - (26 * k + 16 * k * Math.sin((TAU * 3 * x) / W + p3) + 8 * k * Math.sin((TAU * 7 * x) / W + p4));
  fillColumns(px, back, spec.color2);
  // 废墟柱与枯树（后排）
  for (let i = 0; i < 4; i++) {
    const x = Math.round((W / 4) * i + W / 8 + px.rng.range(-20, 20));
    const h = px.rng.int(40, 80);
    const top = H - 44 * k - h;
    px.rect(x - 5, top + 6, 10, h, spec.color2);
    px.rect(x - 7, top, 14, 6, spec.color2);
    if (px.rng.chance(0.5)) px.rect(x - 3, top - 6, 6, 6, spec.color2);
    px.rect(x - 8, H - 46, 16, 6, spec.color2);
  }
  for (let i = 0; i < 3; i++) {
    const x = Math.round(px.rng.range(0, W));
    const base = H - 50;
    px.rect(x - 1, base - 44, 3, 44, spec.color2);
    px.line(x, base - 40, x - 16, base - 60, 1, spec.color2);
    px.line(x, base - 30, x + 18, base - 54, 1, spec.color2);
    px.line(x - 16, base - 60, x - 22, base - 70, 1, spec.color2);
  }
  fillColumns(px, front, spec.color, shade(spec.color, 1.3));
  if (spec.detail !== undefined) {
    for (let i = 0; i < W * 0.8; i++) {
      const x = Math.floor(px.rng.next() * W);
      const top = front(x);
      px.set(x, Math.round(top + px.rng.next() * (H - top)), spec.detail, 0.85);
    }
  }
}

function paintSpires(px: Px, spec: FarSpec, S: number): void {
  const W = px.width;
  const H = px.height;
  // 后排细针
  for (let i = 0; i < 14; i++) {
    const x = px.rng.int(0, W - 1);
    const base = px.rng.int(14, 26);
    const h = px.rng.int(90, S - 6);
    for (let y = 0; y < h; y += 3) {
      const t = y / h;
      const half = Math.max(0, Math.round((base / 2) * (1 - t)));
      px.rect(x - half, H - y - 3, half * 2 + 1, 3, spec.color2);
    }
  }
  px.rect(0, H - 10, W, 10, spec.color2);
  // 前排宽塔 + 亮窗
  for (let i = 0; i < 6; i++) {
    const x = Math.round((W / 6) * i + px.rng.range(-10, 10));
    const base = px.rng.int(34, 56);
    const h = px.rng.int(120, S - 4);
    for (let y = 0; y < h; y += 2) {
      const t = y / h;
      const half = Math.max(1, Math.round((base / 2) * (1 - t * t)));
      px.rect(x - half, H - y - 2, half * 2 + 1, 2, spec.color);
      if (y % 24 === 0 && half > 4) px.hline(x - half, x + half, H - y - 2, shade(spec.color, 0.82));
    }
    if (spec.detail !== undefined) {
      for (let y = H - 20; y > H - h + 20; y -= 9) {
        if (px.rng.chance(0.55)) px.set(x, y, spec.detail);
        if (px.rng.chance(0.3)) px.set(x + 6, y + 4, spec.detail, 0.8);
        if (px.rng.chance(0.3)) px.set(x - 6, y + 4, spec.detail, 0.8);
      }
    }
  }
  px.rect(0, H - 6, W, 6, spec.color);
}
