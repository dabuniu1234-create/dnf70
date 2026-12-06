/**
 * 中景建筑层（程序化像素，按主题结构绘制，横向 384px 无缝平铺）。
 *
 * 底边（y = H）贴在地面后缘：下面 120px 左右是「后墙」，上面是屋檐 / 栏杆 / 树冠 / 尖塔，
 * 透出远景与天空。每个结构（柱 / 拱 / 窗 / 灯笼 / 摊位棚…）都落在周期位置上，
 * 跨过 x = W 边界的用 Px.wrapX 在两端各画一次，保证平铺无缝。
 */

import { Px, shade, mix } from './px';
import type { MidSpec } from './themes';

export const MID_TILE_WIDTH = 384;

export function paintMid(px: Px, spec: MidSpec, fogColor?: number): void {
  px.clearTransparent();
  switch (spec.kind) {
    case 'station':
      paintStation(px, spec, fogColor);
      break;
    case 'train':
      paintTrain(px, spec);
      break;
    case 'dojo':
      paintDojo(px, spec);
      break;
    case 'village':
      paintVillage(px, spec);
      break;
    case 'ruins':
      paintRuins(px, spec);
      break;
    case 'forest':
      paintForest(px, spec);
      break;
    case 'shops':
      paintShops(px, spec);
      break;
    case 'gate':
      paintGate(px, spec);
      break;
  }
}

// ———————————————————————————————— 通用笔刷 ————————————————————————————————

/** 石砌：先铺深色缝，再逐块画砖（每块随机明暗 + 顶高光 / 底阴影）。bw 必须整除 2W 才无缝 */
function masonry(px: Px, x: number, y: number, w: number, h: number, base: number, dark: number, light: number, bw: number, bh: number): void {
  px.rect(x, y, w, h, dark);
  const rows = Math.ceil(h / bh);
  for (let r = 0; r < rows; r++) {
    const ry = y + r * bh;
    const offset = (r % 2) * (bw / 2);
    for (let bx = x - bw + offset; bx < x + w; bx += bw) {
      const variant = px.rng.chance(0.5) ? mix(base, light, px.rng.range(0.1, 0.55)) : mix(base, dark, px.rng.range(0.05, 0.45));
      px.rect(bx, ry, bw - 1, Math.min(bh - 1, y + h - ry), variant);
      px.hline(bx, bx + bw - 2, ry, shade(variant, 1.14));
      px.hline(bx, bx + bw - 2, ry + bh - 2, shade(variant, 0.84));
    }
  }
}

/** 竖木板墙：每块板随机明暗、板缝深色、偶有木节与钉子 */
function planks(px: Px, x: number, y: number, w: number, h: number, base: number, dark: number, light: number, pw: number): void {
  for (let bx = x; bx < x + w; bx += pw) {
    const variant = px.rng.chance(0.5) ? mix(base, light, px.rng.range(0.05, 0.5)) : mix(base, dark, px.rng.range(0.05, 0.4));
    px.rect(bx, y, pw, h, variant);
    px.vline(bx, y, y + h - 1, dark);
    px.vline(bx + 1, y, y + h - 1, shade(variant, 1.1));
    if (px.rng.chance(0.3)) {
      const ky = y + px.rng.int(10, Math.max(11, h - 10));
      px.circle(bx + pw / 2, ky, 2, shade(variant, 0.75));
      px.set(bx + pw / 2, ky, shade(variant, 0.55));
    }
    if (px.rng.chance(0.5)) px.set(bx + pw / 2, y + 4, light);
    if (px.rng.chance(0.5)) px.set(bx + pw / 2, y + h - 5, light);
  }
}

/** 圆拱门洞：矩形 + 上半圆，开口色 color */
function archOpening(px: Px, cx: number, bottom: number, w: number, h: number, color: number): void {
  const r = w / 2;
  px.rect(cx - r, bottom - h + r, w, h - r, color);
  for (let dy = 0; dy <= r; dy++) {
    const half = Math.round(Math.sqrt(r * r - dy * dy));
    px.rect(cx - half, bottom - h + r - dy, half * 2 + 1, 1, color);
  }
}

/** 尖拱门洞：矩形 + 上面逐行收窄的尖顶 */
function pointedArch(px: Px, cx: number, bottom: number, w: number, h: number, color: number): void {
  const r = w / 2;
  px.rect(cx - r, bottom - h + r * 2, w, h - r * 2, color);
  for (let i = 0; i < r * 2; i++) {
    const half = r - Math.floor(i / 2);
    px.rect(cx - half, bottom - h + r * 2 - i - 1, half * 2 + 1, 1, color);
  }
}

function pillar(px: Px, cx: number, bottom: number, w: number, h: number, color: number, dark: number, light: number): void {
  const x = cx - w / 2;
  px.rect(x, bottom - h, w, h, color);
  px.rect(x, bottom - h, 2, h, light);
  px.rect(x + w - 2, bottom - h, 2, h, dark);
  px.rect(x - 3, bottom - h, w + 6, 6, dark);
  px.hline(x - 3, x + w + 2, bottom - h, light);
  px.rect(x - 3, bottom - 8, w + 6, 8, dark);
  px.hline(x - 3, x + w + 2, bottom - 8, light);
}

/** 吊灯笼：光晕 → 吊链 → 灯身（上下盖 + 亮芯） */
function lantern(px: Px, cx: number, cy: number, color: number, glow: number, hangFrom?: number): void {
  px.glow(cx, cy, 40, glow, 0.5);
  px.glow(cx, cy, 20, color, 0.55);
  if (hangFrom !== undefined) px.vline(cx, hangFrom, cy - 8, 0x0a0a10);
  px.rect(cx - 5, cy - 7, 10, 14, color);
  px.rect(cx - 3, cy - 4, 6, 8, shade(color, 1.3));
  px.rect(cx - 6, cy - 9, 12, 3, 0x1a1410);
  px.rect(cx - 6, cy + 6, 12, 3, 0x1a1410);
  px.rect(cx - 1, cy + 9, 2, 3, 0x1a1410);
}

/** 障子窗（纸窗 + 木格） */
function shoji(px: Px, x: number, y: number, w: number, h: number, paper: number, lattice: number, lit: boolean, litColor: number): void {
  const fill = lit ? litColor : paper;
  px.rect(x - 3, y - 3, w + 6, h + 6, lattice);
  px.rect(x, y, w, h, fill);
  if (lit) px.glow(x + w / 2, y + h / 2, w * 0.6, litColor, 0.14);
  for (let lx = x + 12; lx < x + w; lx += 12) px.vline(lx, y, y + h - 1, lattice);
  for (let ly = y + 16; ly < y + h; ly += 16) px.hline(x, x + w - 1, ly, lattice);
  px.hline(x, x + w - 1, y + h - 1, shade(fill, 0.85));
}

/** 挂旗：上宽下窄的 V 形底边 */
function banner(px: Px, x: number, y: number, w: number, h: number, color: number, light: number): void {
  for (let r = 0; r < h; r++) {
    const inset = r < h - 14 ? 0 : Math.round(((r - (h - 14)) / 14) * (w / 2));
    px.rect(x + inset, y + r, w - inset * 2, 1, color);
  }
  px.rect(x + 4, y + 6, 3, h - 20, light);
  px.rect(x + w - 8, y + 6, 3, h - 20, light);
  px.rect(x - 2, y - 2, w + 4, 4, 0x2a2018);
}

/** 带框窗（横竖中梃），lit 时亮灯 + 光晕；亮窗下半部抖动压暗，做出室内纵深 */
function windowBox(px: Px, x: number, y: number, w: number, h: number, frame: number, inner: number, lit: boolean, litColor: number, mullions = true): void {
  px.rect(x - 2, y - 2, w + 4, h + 4, frame);
  px.rect(x, y, w, h, lit ? litColor : inner);
  if (lit) {
    px.glow(x + w / 2, y + h / 2, Math.max(w, h) * 0.7, litColor, 0.16);
    px.rect(x + 2, y + 2, Math.max(2, w / 3), h - 4, shade(litColor, 1.1));
    for (let dy = 0; dy < h * 0.45; dy++) px.dither(x, y + h - 1 - dy, w, 1, shade(litColor, 0.78), (1 - dy / (h * 0.45)) * 0.6);
  }
  if (mullions) {
    px.vline(x + Math.floor(w / 2), y, y + h - 1, frame);
    px.hline(x, x + w - 1, y + Math.floor(h / 2), frame);
  }
  px.hline(x, x + w - 1, y + h - 1, shade(lit ? litColor : inner, 0.8));
}

/** 条纹雨棚（下沿扇贝形） */
function awning(px: Px, x: number, y: number, w: number, colors: readonly [number, number], h = 14): void {
  for (let sx = 0; sx < w; sx += 8) {
    const color = (sx / 8) % 2 ? colors[1] : colors[0];
    px.rect(x + sx, y, 8, h, color);
    px.circle(x + sx + 4, y + h, 4, color);
    px.hline(x + sx, x + sx + 7, y, shade(color, 1.2));
  }
  for (let sx = 4; sx < w; sx += 8) px.set(x + sx, y + h + 4, shade(colors[0], 0.7));
  px.rect(x - 2, y - 3, w + 4, 3, 0x2a2018);
}

/** 招牌：框 + 两行「文字」亮线 */
function signBoard(px: Px, x: number, y: number, w: number, h: number, frame: number, text: number): void {
  px.rect(x, y, w, h, frame);
  px.rect(x + 1, y + 1, w - 2, h - 2, shade(frame, 1.35));
  px.rect(x + 2, y + 2, w - 4, h - 4, frame);
  const line1 = Math.max(8, w - 16);
  px.hline(x + 8, x + 8 + line1, y + Math.floor(h / 2) - 2, text);
  px.hline(x + 8, x + 8 + Math.floor(line1 * 0.6), y + Math.floor(h / 2) + 2, text);
}

/** 发光脉络：从底边向上随机游走，带分叉 */
function vein(px: Px, x0: number, y0: number, color: number, length: number): void {
  let x = x0;
  let y = y0;
  for (let i = 0; i < length; i++) {
    const nx = x + px.rng.range(-9, 9);
    const ny = y - px.rng.range(6, 14);
    px.line(x, y, nx, ny, 2, color, 0.9);
    if (px.rng.chance(0.25)) px.glow(nx, ny, 7, color, 0.4);
    if (px.rng.chance(0.22)) {
      const bx = nx + px.rng.range(-18, 18);
      const by = ny - px.rng.range(4, 10);
      px.line(nx, ny, bx, by, 1, color, 0.75);
    }
    x = nx;
    y = ny;
  }
}

function mushroom(px: Px, x: number, bottom: number, cap: number, stem: number): void {
  const h = px.rng.int(6, 12);
  px.rect(x - 2, bottom - h, 4, h, stem);
  px.glow(x, bottom - h, 14, cap, 0.35);
  px.ellipse(x, bottom - h - 2, px.rng.int(6, 10), 4, cap);
  px.hline(x - 4, x + 4, bottom - h - 5, shade(cap, 1.25));
}

// ———————————————————————————————— 各主题 ————————————————————————————————

/** 幽灵列车 · 站台：石砌墙 + 柱 + 拱门（内有幽光）+ 顶梁 + 吊灯笼 + 管线 + 站牌 */
function paintStation(px: Px, spec: MidSpec, fogColor?: number): void {
  const W = px.width;
  const b = px.height;
  masonry(px, 0, b - 120, W, 120, spec.wall, spec.wallDark, spec.wallLight, 32, 12);
  px.rect(0, b - 128, W, 8, spec.wallLight);
  px.hline(0, W - 1, b - 128, shade(spec.wallLight, 1.18));
  px.hline(0, W - 1, b - 121, spec.wallDark);
  for (let k = 0; k < W / 96; k++) px.wrapX(k * 96, (x) => pillar(px, x, b, 14, 160, spec.wallLight, spec.wallDark, shade(spec.wallLight, 1.2)));
  for (let k = 0; k < W / 192; k++) {
    px.wrapX(96 + k * 192, (cx) => {
      px.rect(cx - 40, b - 96, 80, 96, spec.wallDark);
      archOpening(px, cx, b - 8, 72, 92, spec.window);
      for (let dy = 0; dy < 40; dy++) px.dither(cx - 32, b - 10 - dy, 64, 1, spec.windowLit, (1 - dy / 40) * 0.5);
      px.wrapX(cx - 24, (sx) => signBoard(px, sx, b - 150, 48, 14, spec.trim, spec.windowLit));
    });
  }
  // 顶梁
  px.rect(0, b - 170, W, 10, spec.trim);
  px.hline(0, W - 1, b - 170, spec.wallLight);
  px.hline(0, W - 1, b - 161, shade(spec.trim, 1.5));
  if (spec.lantern) {
    for (let k = 0; k < W / spec.lantern.spacing; k++) px.wrapX(150 + k * spec.lantern.spacing, (x) => lantern(px, x, b - spec.lantern!.y, spec.lantern!.color, spec.lantern!.glow, b - 160));
  }
  // 管线 + 铆钉 + 接头
  const pipe = shade(spec.wallLight, 0.95);
  px.rect(0, b - 30, W, 4, pipe);
  px.hline(0, W - 1, b - 30, shade(pipe, 1.25));
  for (let x = 12; x < W; x += 24) px.set(x, b - 28, shade(pipe, 1.35));
  for (let k = 0; k < W / 96; k++) px.rect(k * 96 + 44, b - 32, 5, 8, spec.wallDark);
  // 墙脚
  px.rect(0, b - 8, W, 8, spec.wallDark);
  px.hline(0, W - 1, b - 1, spec.trim);
  px.speckle(0, b - 120, W, 118, [spec.wallDark, shade(spec.wall, 0.78)], 0.02);
  if (fogColor !== undefined) {
    px.dither(0, b - 20, W, 20, fogColor, 0.22);
    px.dither(0, b - 10, W, 10, fogColor, 0.42);
  }
}

/** 列车上的海贼 · 车厢：钢板 + 铆钉 + 圆角窗 + 金饰条 + 上层栏杆 */
function paintTrain(px: Px, spec: MidSpec): void {
  const W = px.width;
  const b = px.height;
  px.rect(0, b - 128, W, 128, spec.wall);
  for (let y = b - 96; y < b; y += 32) {
    px.hline(0, W - 1, y, spec.wallDark);
    for (let x = 8; x < W; x += 16) px.set(x, y - 2, shade(spec.accent, 1.2));
  }
  for (let x = 0; x < W; x += 96) {
    px.vline(x, b - 128, b - 1, spec.wallDark);
    for (let y = b - 124; y < b; y += 16) px.set(x + 2, y, shade(spec.accent, 1.2));
  }
  for (let k = 0; k < W / 96; k++) {
    const x = 28 + k * 96;
    px.wrapX(x, (at) => windowBox(px, at, b - 108, 40, 28, spec.trim, spec.window, px.rng.chance(spec.litChance), spec.windowLit));
  }
  for (let k = 0; k < W / 192; k++) {
    px.wrapX(78 + k * 192, (x) => {
      px.rect(x - 2, b - 92, 40, 92, spec.trim);
      px.rect(x, b - 90, 36, 90, spec.wallDark);
      px.circle(x + 18, b - 70, 6, spec.windowLit);
      px.circle(x + 18, b - 70, 4, shade(spec.windowLit, 1.15));
      px.set(x + 28, b - 40, spec.trim);
    });
  }
  px.rect(0, b - 64, W, 3, spec.trim);
  px.hline(0, W - 1, b - 60, shade(spec.trim, 1.2));
  // 上层栏杆
  px.rect(0, b - 156, W, 3, spec.wallLight);
  px.rect(0, b - 142, W, 1, spec.wallLight);
  for (let x = 16; x < W; x += 32) px.rect(x - 1, b - 153, 3, 25, spec.wallDark);
  px.rect(0, b - 6, W, 6, spec.trim);
  px.speckle(0, b - 128, W, 126, [shade(spec.wall, 0.82), 0x5a3a2a], 0.012);
}

/** 修炼道场 · 木墙 + 障子窗 + 挂旗 + 灯笼（层高 170，屋脊以上透出远山） */
function paintDojo(px: Px, spec: MidSpec): void {
  const W = px.width;
  const b = px.height;
  planks(px, 0, b - 140, W, 140, spec.wall, spec.wallDark, spec.wallLight, 16);
  for (let k = 0; k < W / 192; k++) px.wrapX(k * 192, (x) => pillar(px, x, b, 12, 150, spec.trim, shade(spec.trim, 0.7), shade(spec.trim, 1.5)));
  for (let k = 0; k < W / 192; k++) {
    px.wrapX(54 + k * 192, (x) => shoji(px, x, b - 118, 84, 64, spec.window, spec.trim, px.rng.chance(spec.litChance), spec.windowLit));
  }
  px.rect(0, b - 150, W, 10, spec.trim);
  px.hline(0, W - 1, b - 150, spec.wallLight);
  px.rect(0, b - 160, W, 10, spec.wallDark);
  px.hline(0, W - 1, b - 160, shade(spec.wallDark, 1.3));
  px.rect(0, b - 164, W, 4, shade(spec.trim, 0.8));
  px.hline(0, W - 1, b - 164, shade(spec.trim, 1.2));
  for (let k = 0; k < W / 192; k++) px.wrapX(156 + k * 192, (x) => banner(px, x, b - 140, 24, 56, spec.accent, shade(spec.accent, 1.35)));
  if (spec.lantern) {
    for (let k = 0; k < W / spec.lantern.spacing; k++) px.wrapX(32 + k * spec.lantern.spacing, (x) => lantern(px, x, b - spec.lantern!.y, spec.lantern!.color, spec.lantern!.glow, b - 140));
  }
  px.rect(0, b - 6, W, 6, spec.trim);
}

/** 痛苦之村 · 残破木屋：灰泥墙 + 木框架 + 斜撑 + 歪屋顶 + 破窗 + 黑巷 */
function paintVillage(px: Px, spec: MidSpec): void {
  const W = px.width;
  const b = px.height;
  const seg = 192;
  for (let k = 0; k < W / seg; k++) {
    const x0 = k * seg;
    const h = px.rng.int(96, 118);
    // 屋顶（阶梯山墙，带出檐）
    for (let i = 0; i < 22; i++) {
      const half = 84 - i * 4;
      if (half <= 0) break;
      px.rect(x0 + 80 - half, b - h - 4 - i * 2, half * 2, 2, i % 4 === 3 ? shade(spec.wallDark, 1.25) : spec.wallDark);
    }
    px.hline(x0 - 4, x0 + 164, b - h - 4, shade(spec.wallDark, 1.4));
    if (px.rng.chance(0.6)) {
      px.rect(x0 + 120, b - h - 30, 12, 26, spec.trim);
      px.rect(x0 + 118, b - h - 32, 16, 3, spec.wallDark);
    }
    // 灰泥墙
    px.rect(x0, b - h, 160, h, spec.wall);
    px.speckle(x0, b - h, 160, h, [shade(spec.wall, 0.85), spec.wallLight], 0.06);
    // 木框架：边柱 / 横梁 / 斜撑
    px.rect(x0, b - h, 5, h, spec.trim);
    px.rect(x0 + 155, b - h, 5, h, spec.trim);
    px.rect(x0, b - h, 160, 5, spec.trim);
    px.rect(x0, b - 56, 160, 4, spec.trim);
    px.line(x0 + 5, b - 6, x0 + 40, b - h + 5, 2, spec.trim);
    px.line(x0 + 155, b - 6, x0 + 120, b - h + 5, 2, spec.trim);
    // 窗 / 门
    const lit1 = px.rng.chance(spec.litChance);
    windowBox(px, x0 + 26, b - h + 18, 20, 24, spec.trim, spec.window, lit1, spec.windowLit, false);
    windowBox(px, x0 + 104, b - h + 18, 20, 24, spec.trim, spec.window, px.rng.chance(spec.litChance * 0.5), spec.windowLit, false);
    // 破窗：未亮窗里补几格墙色
    if (!lit1) {
      px.rect(x0 + 30, b - h + 22, 5, 5, spec.wall);
      px.rect(x0 + 38, b - h + 32, 6, 4, spec.wall);
    }
    px.rect(x0 + 64, b - 54, 32, 54, spec.trim);
    px.rect(x0 + 67, b - 51, 26, 51, spec.wallDark);
    px.set(x0 + 88, b - 26, spec.accent);
    // 黑巷 + 栅栏
    px.rect(x0 + 160, b - h, 32, h, spec.wallDark);
    for (let fx = x0 + 164; fx < x0 + 192; fx += 8) px.rect(fx, b - 30, 2, 30, spec.trim);
    px.hline(x0 + 162, x0 + 191, b - 18, spec.trim);
    if (spec.lantern) px.wrapX(x0 + 176, (x) => lantern(px, x, b - spec.lantern!.y, spec.lantern!.color, spec.lantern!.glow, b - h));
  }
  px.rect(0, b - 6, W, 6, spec.trim);
  px.speckle(0, b - 20, W, 14, [spec.wallDark, 0x3a4a1e], 0.08);
}

/** 蠕动之城 · 异界石壁：石砌 + 发光脉络 + 尖拱 + 参差顶 + 石刺 + 发光孢囊 */
function paintRuins(px: Px, spec: MidSpec): void {
  const W = px.width;
  const b = px.height;
  masonry(px, 0, b - 140, W, 140, spec.wall, spec.wallDark, spec.wallLight, 32, 10);
  // 参差的顶 + 石刺
  for (let x = 0; x < W; x += 32) {
    const extra = px.rng.int(0, 16);
    if (extra > 0) masonry(px, x, b - 140 - extra, 32, extra, spec.wall, spec.wallDark, spec.wallLight, 32, 10);
  }
  for (let k = 0; k < W / 192; k++) {
    px.wrapX(48 + k * 192, (x) => {
      const h = px.rng.int(38, 54);
      for (let i = 0; i < h; i += 2) {
        const half = Math.max(0, Math.round(10 * (1 - i / h)));
        px.rect(x - half, b - 150 - i, half * 2 + 1, 2, i % 6 < 2 ? spec.wallLight : spec.wall);
      }
    });
  }
  for (let k = 0; k < W / 192; k++) {
    px.wrapX(96 + k * 192, (cx) => {
      px.rect(cx - 30, b - 92, 60, 92, spec.wallDark);
      pointedArch(px, cx, b - 8, 48, 112, spec.window);
      for (let dy = 0; dy < 36; dy++) px.dither(cx - 22, b - 10 - dy, 44, 1, spec.windowLit, (1 - dy / 36) * 0.55);
    });
  }
  for (let i = 0; i < 7; i++) vein(px, px.rng.range(0, W), b - 4, spec.accent, px.rng.int(8, 14));
  if (spec.lantern) {
    for (let k = 0; k < W / spec.lantern.spacing; k++) {
      px.wrapX(150 + k * spec.lantern.spacing, (x) => {
        px.vline(x, b - 140, b - spec.lantern!.y - 6, spec.trim);
        px.glow(x, b - spec.lantern!.y, 30, spec.lantern!.glow, 0.5);
        px.circle(x, b - spec.lantern!.y, 6, spec.lantern!.color);
        px.circle(x - 1, b - spec.lantern!.y - 1, 3, shade(spec.lantern!.color, 1.3));
      });
    }
  }
  px.rect(0, b - 8, W, 8, spec.trim);
  px.hline(0, W - 1, b - 1, spec.wallLight);
  px.speckle(0, b - 30, W, 22, [spec.accent], 0.03, 0.7);
}

/** 哥布林王国 · 森林：树冠 + 巨树干 + 木栅栏 + 发光蘑菇 */
function paintForest(px: Px, spec: MidSpec): void {
  const W = px.width;
  const b = px.height;
  const canopyDark = 0x1a2a14;
  const canopyMid = 0x243a1a;
  const canopyLight = 0x34512a;
  px.clear(canopyDark);
  for (let i = 0; i < 26; i++) {
    const x = px.rng.range(0, W);
    const y = px.rng.range(14, 70);
    px.wrapX(x, (at) => px.circle(at, y, px.rng.int(22, 44), px.rng.chance(0.5) ? canopyMid : canopyDark));
  }
  for (let i = 0; i < 16; i++) {
    const x = px.rng.range(0, W);
    px.wrapX(x, (at) => px.circle(at, px.rng.range(20, 60), px.rng.int(10, 20), canopyLight));
  }
  px.rect(0, 70, W, b - 70, canopyDark);
  // 巨树干 + 栅栏
  for (let k = 0; k < W / 128; k++) {
    px.wrapX(64 + k * 128, (x) => {
      const top = 40;
      px.rect(x - 18, top, 36, b - top, spec.wall);
      for (let bx = x - 14; bx <= x + 14; bx += 6) {
        for (let y = top + 4; y < b - 16; y += 10) px.vline(bx + px.rng.int(-1, 1), y, y + px.rng.int(4, 9), px.rng.chance(0.5) ? spec.wallDark : spec.wallLight);
      }
      px.rect(x - 12, top, 4, b - top, spec.wallLight);
      px.rect(x + 10, top, 6, b - top, spec.wallDark);
      px.rect(x - 26, b - 16, 52, 16, spec.wall);
      px.rect(x - 32, b - 6, 64, 6, spec.wallDark);
    });
    // 两棵树之间的栅栏
    const sx = k * 128 + 82;
    px.wrapX(sx, (x0) => {
      for (let lx = 0; lx < 92; lx += 10) {
        const h = 64 + (lx % 20 === 0 ? 8 : 0);
        px.rect(x0 + lx, b - h, 9, h, lx % 20 === 0 ? spec.wallLight : spec.wall);
        px.vline(x0 + lx, b - h, b - 1, spec.wallDark);
        px.vline(x0 + lx + 2, b - h + 2, b - 2, shade(spec.wallLight, 1.1));
        for (let i = 0; i < 6; i++) px.hline(x0 + lx + 4 - i, x0 + lx + 5 + i, b - h - 1 - i, spec.wallLight);
      }
      px.hline(x0 - 2, x0 + 94, b - 42, spec.trim);
      px.hline(x0 - 2, x0 + 94, b - 44, shade(spec.trim, 1.4));
      px.hline(x0 - 2, x0 + 94, b - 20, spec.trim);
    });
  }
  for (let i = 0; i < 6; i++) px.wrapX(px.rng.range(0, W), (x) => mushroom(px, x, b - 4, spec.accent, spec.wallLight));
  if (spec.lantern) {
    for (let k = 0; k < W / spec.lantern.spacing; k++) {
      px.wrapX(k * spec.lantern.spacing, (x) => {
        px.vline(x, 70, b - spec.lantern!.y - 8, spec.trim);
        px.glow(x, b - spec.lantern!.y, 26, spec.lantern!.glow, 0.45);
        px.rect(x - 5, b - spec.lantern!.y - 7, 10, 14, shade(spec.lantern!.color, 0.7));
        px.rect(x - 3, b - spec.lantern!.y - 4, 6, 8, spec.lantern!.color);
        px.rect(x - 6, b - spec.lantern!.y - 9, 12, 2, spec.trim);
      });
    }
  }
  px.rect(0, b - 4, W, 4, spec.trim);
}

/** 城镇 · 店面：立面 + 檐口 + 楼上窗 + 大橱窗 + 条纹雨棚 + 招牌 + 门 + 灯笼 */
function paintShops(px: Px, spec: MidSpec): void {
  const W = px.width;
  const b = px.height;
  const seg = 192;
  const awnings = spec.awnings ?? [[0x8a2a2a, 0xe0d0b0] as const];
  for (let k = 0; k < W / seg; k++) {
    const x0 = k * seg;
    px.rect(x0, b - 170, seg, 170, spec.wall);
    px.speckle(x0, b - 170, seg, 170, [shade(spec.wall, 0.92), spec.wallLight], 0.05);
    px.rect(x0 - 4, b - 176, seg + 8, 8, spec.trim);
    px.hline(x0 - 4, x0 + seg + 3, b - 176, spec.wallLight);
    px.rect(x0, b - 166, seg, 3, spec.wallDark);
    windowBox(px, x0 + 26, b - 160, 30, 40, spec.trim, spec.window, px.rng.chance(spec.litChance), spec.windowLit);
    windowBox(px, x0 + 134, b - 160, 30, 40, spec.trim, spec.window, px.rng.chance(spec.litChance), spec.windowLit);
    // 底层
    px.rect(x0, b - 96, seg, 96, spec.wallDark);
    px.rect(x0, b - 98, seg, 2, spec.trim);
    const lit = px.rng.chance(spec.litChance);
    windowBox(px, x0 + 14, b - 84, 100, 50, spec.trim, spec.window, lit, spec.windowLit);
    if (lit) px.dither(x0 + 10, b - 36, 108, 10, spec.windowLit, 0.25);
    px.rect(x0 + 130, b - 86, 46, 86, spec.trim);
    px.rect(x0 + 134, b - 82, 38, 82, spec.wallDark);
    px.circle(x0 + 164, b - 44, 2, spec.accent);
    px.wrapX(x0 + 8, (x) => awning(px, x, b - 104, 112, awnings[k % awnings.length]!));
    px.wrapX(x0 + 28, (x) => signBoard(px, x, b - 124, 64, 14, spec.trim, spec.accent));
    if (spec.lantern) px.wrapX(x0 + 122, (x) => lantern(px, x, b - spec.lantern!.y, spec.lantern!.color, spec.lantern!.glow, b - 170));
  }
  px.rect(0, b - 6, W, 6, spec.trim);
  px.hline(0, W - 1, b - 6, shade(spec.trim, 1.5));
}

/** 标题 · 城门：石墙 + 城垛 + 扶壁 + 挂旗 + 拱窗 + 灯笼 */
function paintGate(px: Px, spec: MidSpec): void {
  const W = px.width;
  const b = px.height;
  masonry(px, 0, b - 150, W, 150, spec.wall, spec.wallDark, spec.wallLight, 32, 12);
  for (let x = 0; x < W; x += 48) {
    px.rect(x, b - 164, 24, 14, spec.wall);
    px.hline(x, x + 23, b - 164, spec.wallLight);
    px.vline(x, b - 164, b - 151, spec.wallLight);
  }
  px.hline(0, W - 1, b - 150, spec.wallDark);
  for (let k = 0; k < W / 192; k++) {
    const x0 = k * 192;
    px.wrapX(x0, (x) => pillar(px, x, b, 20, 150, spec.wallLight, spec.wallDark, shade(spec.wallLight, 1.2)));
    px.wrapX(x0 + 82, (x) => banner(px, x, b - 150, 28, 72, spec.accent, shade(spec.accent, 1.3)));
    windowBox(px, x0 + 32, b - 110, 24, 44, spec.trim, spec.window, px.rng.chance(spec.litChance), spec.windowLit, false);
    windowBox(px, x0 + 134, b - 110, 24, 44, spec.trim, spec.window, px.rng.chance(spec.litChance), spec.windowLit, false);
    if (spec.lantern) px.wrapX(x0 + 168, (x) => lantern(px, x, b - spec.lantern!.y, spec.lantern!.color, spec.lantern!.glow, b - 150));
  }
  px.rect(0, b - 8, W, 8, spec.wallDark);
  px.hline(0, W - 1, b - 1, spec.trim);
}
