/**
 * 像素小人预览：把三职业全部动画帧画成精灵表 PNG（放大 3 倍），不起浏览器就能核对造型 / 姿势。
 *
 * 用法：pnpm exec esbuild tools/pixel-preview.ts --bundle --platform=node --format=esm --outfile=out/pixel-preview.mjs && node out/pixel-preview.mjs [输出目录]
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACTOR_ANIMS, CLASS_PALETTES, paintActorFrame, POSES } from '../src/phaser/pixel/actor';
import { Px } from '../src/phaser/pixel/px';

const OUT = process.argv[2] ?? 'out/art';
const SCALE = 3;
mkdirSync(OUT, { recursive: true });

// ---------- 最小 PNG 编码器（RGBA8，无过滤） ----------
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
const crc32 = (buf: Uint8Array): number => {
  let c = -1;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type: string, data: Uint8Array): Uint8Array => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(type.split('').map((c) => c.charCodeAt(0)), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
};
function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  }
  const header = new Uint8Array(13);
  const hv = new DataView(header.buffer);
  hv.setUint32(0, width);
  hv.setUint32(4, height);
  header[8] = 8;
  header[9] = 6;
  const ihdr = chunk('IHDR', header);
  const idat = chunk('IDAT', deflateSync(raw, { level: 9 }));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ihdr, idat, chunk('IEND', new Uint8Array(0))]) as unknown as Uint8Array;
}

// ---------- 精灵表 ----------
interface Sheet {
  width: number;
  height: number;
  rgba: Uint8Array;
}
const makeSheet = (width: number, height: number, bg: [number, number, number]): Sheet => {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = bg[0]!;
    rgba[i * 4 + 1] = bg[1]!;
    rgba[i * 4 + 2] = bg[2]!;
    rgba[i * 4 + 3] = 255;
  }
  return { width, height, rgba };
};
const blit = (sheet: Sheet, px: Px, ox: number, oy: number): void => {
  for (let y = 0; y < px.height; y++) {
    for (let x = 0; x < px.width; x++) {
      const src = px.buf[y * px.width + x]!;
      const a = (src >>> 24) / 255;
      if (a <= 0) continue;
      for (let sy = 0; sy < SCALE; sy++) {
        for (let sx = 0; sx < SCALE; sx++) {
          const tx = (ox + x) * SCALE + sx;
          const ty = (oy + y) * SCALE + sy;
          const index = (ty * sheet.width + tx) * 4;
          const r = src & 0xff;
          const g = (src >>> 8) & 0xff;
          const b = (src >>> 16) & 0xff;
          sheet.rgba[index] = Math.round(r * a + sheet.rgba[index]! * (1 - a));
          sheet.rgba[index + 1] = Math.round(g * a + sheet.rgba[index + 1]! * (1 - a));
          sheet.rgba[index + 2] = Math.round(b * a + sheet.rgba[index + 2]! * (1 - a));
        }
      }
    }
  }
};
// 1px 网格线（放大后每格一条）
const grid = (sheet: Sheet, x: number, y: number, w: number, h: number): void => {
  for (let i = 0; i <= w; i++) {
    for (let yy = y * SCALE; yy < (y + h) * SCALE; yy++) {
      const index = (yy * sheet.width + (x + i) * SCALE) * 4;
      if (i % 8 === 0) {
        sheet.rgba[index] = 90;
        sheet.rgba[index + 1] = 90;
        sheet.rgba[index + 2] = 110;
      }
    }
  }
};

const anims = ACTOR_ANIMS.filter((a) => a !== 'cast');
const maxFrames = Math.max(...anims.map((a) => POSES[a].length));
const cellW = 48 + 2;
const cellH = 72 + 2;
// 每行放 3 组动画（每组最多 4 帧），避免精灵表太长看不清
const GROUPS_PER_ROW = 3;
const groupW = cellW * maxFrames;
for (const [id, palette] of Object.entries(CLASS_PALETTES)) {
  const rows = Math.ceil(anims.length / GROUPS_PER_ROW);
  // 帧缓冲直接按放大后的尺寸分配，blit / grid 都用放大后的坐标写
  const sheet = makeSheet(groupW * GROUPS_PER_ROW * SCALE, cellH * rows * SCALE, [0x2a, 0x2f, 0x3a]);
  anims.forEach((anim, index) => {
    const gx = (index % GROUPS_PER_ROW) * groupW;
    const gy = Math.floor(index / GROUPS_PER_ROW) * cellH;
    POSES[anim].forEach((_, frame) => {
      const px = new Px(48, 72, 7);
      paintActorFrame(px, palette, POSES[anim][frame]!, frame);
      blit(sheet, px, gx + frame * cellW, gy);
      grid(sheet, gx + frame * cellW, gy, 48, 72);
    });
  });
  const file = join(OUT, `actor-preview-${id}.png`);
  writeFileSync(file, encodePng(sheet.width, sheet.height, sheet.rgba));
  console.log(`📷 ${file}  (${anims.join(' / ')})`);
}
