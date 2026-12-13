/**
 * 道具纹理（像素）：训练木桩、后续的掉落物 / 封印柱等。全部代码绘制，按需生成并缓存。
 */

import type Phaser from 'phaser';
import { Px } from './px';

export const DUMMY_WIDTH = 40;
export const DUMMY_HEIGHT = 64;
export const DUMMY_FEET_X = 20;
export const DUMMY_FEET_Y = 62;

/** 赤巾斗笠：以脚底为锚点的 40×64 像素练功草人。 */
export function paintDummy(px: Px): void {
  px.clearTransparent();
  const ink = 0x130f1e, dark = 0x34202b, bark = 0x613229, wood = 0x985030;
  const amber = 0xcb7839, straw = 0xf2ab54, light = 0xffe098, ivory = 0xfff5c6;
  const silk = 0x3d1629, red = 0xca2933, scarlet = 0xff5b40;
  function band(x: number, y: number, w: number): void {
    px.rect(x, y, w, 5, ink);
    px.rect(x + 1, y + 1, w - 2, 3, bark);
    px.rect(x + 1, y + 1, w - 3, 1, straw);
    px.rect(x + 2, y + 2, 3, 1, amber);
    px.rect(x + 3, y + 1, 2, 1, ivory);
    px.set(x + w - 4, y + 2, light);
  }
  function rows(y: number, color: number, spans: [number, number][]): void {
    for (const [left, right] of spans) px.hline(left, right, y++, color);
  }

  // 底座、斜撑和桩身
  px.ellipse(20, 59, 16, 3, ink);
  px.ellipse(20, 58, 15, 3, bark);
  px.ellipse(20, 57, 14, 2, amber);
  px.hline(9, 18, 57, light);
  for (const side of [-1, 1]) {
    px.line(20, 44, 20 + side * 12, 57, 6, ink);
    px.line(20, 45, 20 + side * 12, 57, 4, bark);
    px.line(20, 44, 20 + side * 12, 56, 1, straw);
  }
  px.rect(15, 25, 11, 33, ink);
  px.rect(16, 30, 9, 27, bark);
  px.rect(17, 31, 4, 25, amber);
  px.vline(18, 30, 53, straw);
  px.vline(22, 43, 52, wood);
  band(13, 52, 15);
  band(14, 43, 13);

  // 横木与麻绳
  px.line(3, 26, 36, 23, 7, ink);
  px.line(3, 26, 36, 23, 5, bark);
  px.line(3, 25, 36, 22, 2, straw);
  for (const x of [2, 5, 31, 34]) {
    const y = x > 20 ? 20 : 23;
    px.rect(x, y, 3, 7, dark);
    px.rect(x, y + 1, 2, 4, straw);
    px.rect(x, y + 1, 1, 2, ivory);
  }
  for (let x = 9; x < 32; x += 2) {
    const shoulder = 20 + (x - 20) * 0.6;
    const hem = 40 - x % 4;
    px.line(shoulder, 22, x, hem, 4, dark);
    px.line(shoulder, 22, x, hem, 2, x % 4 === 1 ? straw : wood);
    px.line(shoulder, 23, x, hem - 4, 1, x < 21 ? light : amber);
  }
  for (let y = 29; y <= 33; y += 2) {
    px.line(12, y, 28, y + 2, 2, bark);
    px.line(12, y - 1, 28, y + 1, 1, straw);
  }
  px.line(13, 25, 26, 37, 2, bark);
  px.line(12, 24, 25, 36, 1, ivory);

  // 草人头、赤巾与斗笠
  px.ellipse(20, 15, 8, 8, ink);
  px.ellipse(20, 15, 7, 7, bark);
  px.ellipse(18, 15, 5, 6, amber);
  px.rect(13, 12, 14, 5, dark);
  for (const x of [15, 22]) px.rect(x, 14, 2, 2, ivory);
  rows(13, silk, [[3,3],[0,4],[1,6],[1,7],[2,8],[3,14],[3,14],[4,14],[1,14]]);
  px.line(3, 15, 8, 18, 2, red);
  px.line(8, 18, 14, 19, 2, scarlet);
  rows(17, silk, [[29,29],[25,29],[23,29],[10,29],[10,28],[10,28],[12,28],[13,26],[15,24],[16,23],[18,21]]);
  px.hline(10, 16, 19, silk);
  px.set(10, 18, silk);
  px.line(12, 19, 20, 22, 3, red);
  px.line(20, 22, 27, 19, 2, red);
  px.line(13, 18, 17, 20, 1, scarlet);
  rows(1, ink, [[19,23],[17,24],[16,26],[14,27],[13,29],[11,30],[9,31],[8,33],[6,34],[5,36],[3,37],[5,35],[6,34]]);
  rows(2, wood, [[20,20],[18,22],[17,23],[15,25],[13,27],[12,28],[10,30],[8,32],[7,33],[5,35],[12,27]]);
  rows(2, straw, [[20,20],[18,21],[17,21],[15,22],[13,23],[12,23],[10,24],[8,24],[7,25]]);
  for (let x = 7; x <= 32; x += 4) px.line(20, 3, x, 10, 1, x < 22 ? amber : bark);
  px.line(5, 11, 20, 12, 1, ivory);
  px.line(20, 12, 34, 11, 1, straw);
  px.rect(18, 2, 5, 2, bark);
  px.rect(19, 1, 3, 1, light);
}

function upload(scene: Phaser.Scene, key: string, px: Px): void {
  if (scene.textures.exists(key)) return;
  const texture = scene.textures.createCanvas(key, px.width, px.height);
  if (!texture) return;
  const image = new ImageData(px.width, px.height);
  image.data.set(px.data);
  texture.context.putImageData(image, 0, 0);
  texture.refresh();
}

/** 生成全部道具纹理（幂等） */
export function ensurePropTextures(scene: Phaser.Scene): void {
  const dummy = new Px(DUMMY_WIDTH, DUMMY_HEIGHT, 5);
  paintDummy(dummy);
  upload(scene, 'pxdummy', dummy);
}
