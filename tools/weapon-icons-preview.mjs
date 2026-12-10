#!/usr/bin/env node
/**
 * 像素武器图标预览：把 WEAPON_ICON_PRESETS（以及 src/data/equipment/codex.ts 里的 WEAPON_CODEX，文件在才画）
 * 全部渲染成一张 5 列网格 PNG，不起浏览器就能验收造型 / 配色 / 标志元素。
 *
 * 每格三看：上 = 128×128（详情档，原生像素）；下左 = 64×64 原尺寸（深色底，同图鉴面板）；下右 = 64×64 原尺寸（浅色底，看描边）。
 * 整张图默认再最近邻放大 2 倍（WEAPON_ICON_SCALE=1 可关），方便肉眼逐像素看。
 * 同时在终端逐把打印：形状 / 标志元素 / 用色数（> 8 报警）/ 64 档不透明包围盒（贴边报警）。
 *
 * 用法：node tools/weapon-icons-preview.mjs [输出文件]        默认 out/codex/weapon-icons.png
 * 不需要打包步骤也不装依赖：借 vite 自带的 esbuild 把绘制模块从内存打包成 ESM 再加载
 * （src 的 .ts 里有 Node 内置去类型不支持的语法——px.ts 的构造参数属性——所以不能直接 import）。
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** 取出 WEAPON_ICON_PRESETS / paintWeaponIcon（以及文件存在时的 WEAPON_CODEX） */
async function loadIconModules() {
  const esbuild = createRequire(import.meta.resolve('vite'))('esbuild');
  const entry = [
    "export * from './src/phaser/pixel/weapon-icon.ts';",
    existsSync(join(ROOT, 'src', 'data', 'equipment', 'codex.ts')) ? "export * from './src/data/equipment/codex.ts';" : '',
  ].join('\n');
  const { outputFiles } = await esbuild.build({
    stdin: { contents: entry, resolveDir: ROOT, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'es2022',
    logLevel: 'silent',
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}

const { WEAPON_ICON_PRESETS, WEAPON_ICON_MAX_COLORS, paintWeaponIcon, WEAPON_CODEX } = await loadIconModules();

const outFile = process.argv[2] ?? 'out/codex/weapon-icons.png';
const SCALE = Math.max(1, Number(process.env.WEAPON_ICON_SCALE ?? 2));
const COLS = 5;

// ---------- 最小 PNG 编码器（RGBA8，无过滤） ----------
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(type.split('').map((c) => c.charCodeAt(0)), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
};
function encodePng(width, height, rgba) {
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
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    Buffer.from(chunk('IHDR', header)),
    Buffer.from(chunk('IDAT', deflateSync(raw, { level: 9 }))),
    Buffer.from(chunk('IEND', new Uint8Array(0))),
  ]);
}

// ---------- 画布（逻辑像素 = 图标像素，最后整体最近邻放大 SCALE 倍） ----------
const makeSheet = (width, height) => ({ width, height, rgba: new Uint8Array(width * height * 4) });
const hex = (color) => [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
function fillRect(sheet, x, y, w, h, color) {
  const [r, g, b] = hex(color);
  for (let yy = Math.max(0, y); yy < Math.min(sheet.height, y + h); yy++) {
    for (let xx = Math.max(0, x); xx < Math.min(sheet.width, x + w); xx++) {
      const i = (yy * sheet.width + xx) * 4;
      sheet.rgba[i] = r;
      sheet.rgba[i + 1] = g;
      sheet.rgba[i + 2] = b;
      sheet.rgba[i + 3] = 255;
    }
  }
}
/** 把 Px 帧缓冲（Uint32，ABGR 小端，高位 alpha）source-over 到画布上 */
function blit(sheet, px, ox, oy) {
  for (let y = 0; y < px.height; y++) {
    for (let x = 0; x < px.width; x++) {
      const src = px.buf[y * px.width + x];
      const a = src >>> 24;
      if (a === 0) continue;
      const i = ((oy + y) * sheet.width + ox + x) * 4;
      const t = a / 255;
      sheet.rgba[i] = Math.round((src & 0xff) * t + sheet.rgba[i] * (1 - t));
      sheet.rgba[i + 1] = Math.round(((src >>> 8) & 0xff) * t + sheet.rgba[i + 1] * (1 - t));
      sheet.rgba[i + 2] = Math.round(((src >>> 16) & 0xff) * t + sheet.rgba[i + 2] * (1 - t));
    }
  }
}
/** 最近邻放大 */
function upscale(sheet, scale) {
  const out = new Uint8Array(sheet.width * scale * sheet.height * scale * 4);
  const row = sheet.width * scale * 4;
  for (let y = 0; y < sheet.height * scale; y++) {
    const sy = Math.floor(y / scale);
    for (let x = 0; x < sheet.width * scale; x++) {
      const from = (sy * sheet.width + Math.floor(x / scale)) * 4;
      const to = y * row + x * 4;
      out[to] = sheet.rgba[from];
      out[to + 1] = sheet.rgba[from + 1];
      out[to + 2] = sheet.rgba[from + 2];
      out[to + 3] = sheet.rgba[from + 3];
    }
  }
  return { width: sheet.width * scale, height: sheet.height * scale, rgba: out };
}

// ---------- 3×5 像素字（标签用，只认大写 / 数字 / 少量符号） ----------
const FONT = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111', F: '111100110100100',
  G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100', Q: '010101101110011', R: '110101110101101',
  S: '011100010001110', T: '111010010010010', U: '101101101101111', V: '101101101101010', W: '101101101111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111',
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001011001111', 4: '101101111001001', 5: '111100111001111',
  6: '111100111101111', 7: '111001001010010', 8: '111101111101111', 9: '111101111001111',
  '-': '000000111000000', '_': '000000000000111', '.': '000000000000010', '(': '010100100100010', ')': '010001001001010', ' ': '000000000000000',
};
function drawText(sheet, text, x, y, scale, color) {
  let cx = x;
  for (const raw of text.toUpperCase()) {
    const glyph = FONT[raw] ?? FONT['?'] ?? FONT['.'];
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 3; col++) {
        if (glyph[row * 3 + col] === '1') fillRect(sheet, cx + col * scale, y + row * scale, scale, scale, color);
      }
    }
    cx += 4 * scale;
  }
  return cx - x;
}
const textWidth = (text, scale) => text.length * 4 * scale - scale;

// ---------- 版面 ----------
const PAD = 16;
const LABEL_H = 16;
const GAP = 10;
const CELL_W = PAD + 64 + 8 + 64 + PAD; // 168：下面并排两个 64
const CELL_H = LABEL_H + 128 + GAP + 64 + PAD;
const MARGIN = 20;
const HEADER_H = 24;
const GOLD = 0xd8bf8c; // 图鉴面板的香槟金
const LABEL = 0x9aa3b5;
const PAGE = 0x14171f;
const CELL = 0x1c2029;
const CELL_LINE = 0x343a48;
const DARK = 0x262b36;
const LIGHT = 0xa9aebb;

const sections = [{ title: 'WEAPON_ICON_PRESETS', items: Object.entries(WEAPON_ICON_PRESETS).map(([id, spec]) => ({ label: id, spec })) }];
if (Array.isArray(WEAPON_CODEX)) {
  sections.push({ title: 'WEAPON_CODEX (SRC/DATA/EQUIPMENT/CODEX.TS)', items: WEAPON_CODEX.map((entry) => ({ label: entry.id, spec: entry.icon })) });
}

let warnings = 0;
const render = (spec) => {
  const large = paintWeaponIcon(spec, 128);
  const small = paintWeaponIcon(spec, 64);
  // 用色数（非透明 RGBA）与 64 档不透明包围盒
  const colors = new Set();
  let x0 = 64;
  let y0 = 64;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const src = small.buf[y * 64 + x];
      if (src >>> 24 === 0) continue;
      colors.add(src);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return { large, small, colorCount: colors.size, box: [x0, y0, x1, y1] };
};

const rowsOf = (count) => Math.ceil(count / COLS);
const height = MARGIN + sections.reduce((sum, s) => sum + HEADER_H + rowsOf(s.items.length) * CELL_H, 0) + MARGIN;
const width = MARGIN * 2 + COLS * CELL_W;
const sheet = makeSheet(width, height);
fillRect(sheet, 0, 0, width, height, PAGE);

console.log(`像素武器图标预览 → ${outFile}（${width * SCALE}×${height * SCALE}，${SCALE}× 最近邻放大）`);
for (const section of sections) {
  let cursorY = MARGIN;
  // 段标题依次往下排：先算本段起点
  for (const before of sections.slice(0, sections.indexOf(section))) cursorY += HEADER_H + rowsOf(before.items.length) * CELL_H;
  drawText(sheet, section.title, MARGIN, cursorY + 4, 2, GOLD);
  cursorY += HEADER_H;
  console.log(`\n[${section.title}] ${section.items.length} 把`);
  console.log('  '.padEnd(20) + '形状'.padEnd(11) + '元素'.padEnd(10) + '用色  包围盒(64 档)');
  section.items.forEach((item, index) => {
    const cx = MARGIN + (index % COLS) * CELL_W;
    const cy = cursorY + Math.floor(index / COLS) * CELL_H;
    fillRect(sheet, cx, cy, CELL_W - 4, CELL_H - 4, CELL);
    fillRect(sheet, cx, cy + CELL_H - 5, CELL_W - 4, 1, CELL_LINE);
    drawText(sheet, item.label, cx + PAD, cy + 6, item.label.length > 16 ? 1 : 2, LABEL);
    const { large, small, colorCount, box } = render(item.spec);
    const artX = cx + (CELL_W - 128) / 2;
    const artY = cy + LABEL_H;
    fillRect(sheet, artX, artY, 128, 128, DARK);
    blit(sheet, large, artX, artY);
    fillRect(sheet, cx + PAD, artY + 128 + GAP, 64, 64, DARK);
    blit(sheet, small, cx + PAD, artY + 128 + GAP);
    fillRect(sheet, cx + PAD + 64 + 8, artY + 128 + GAP, 64, 64, LIGHT);
    blit(sheet, small, cx + PAD + 64 + 8, artY + 128 + GAP);

    const spec = item.spec;
    const tooMany = colorCount > WEAPON_ICON_MAX_COLORS;
    const clipped = box[0] <= 0 || box[1] <= 0 || box[2] >= 63 || box[3] >= 63;
    if (tooMany || clipped) warnings += 1;
    const flag = `${tooMany ? ' ⚠ 超 8 色' : ''}${clipped ? ' ⚠ 贴边' : ''}`;
    console.log(
      `  ${item.label.padEnd(18)} ${String(spec.shape).padEnd(10)} ${String(spec.accent ?? '-').padEnd(9)} ${String(colorCount).padEnd(5)} (${box.join(', ')})${flag}`,
    );
  });
}

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, encodePng(width * SCALE, height * SCALE, upscale(sheet, SCALE).rgba));
console.log(`\n📷 ${outFile}${warnings ? `  ⚠ ${warnings} 处报警见上` : ''}`);
process.exit(warnings ? 1 : 0);
