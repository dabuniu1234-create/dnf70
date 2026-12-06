/**
 * 道具纹理（像素）：训练木桩、后续的掉落物 / 封印柱等。全部代码绘制，按需生成并缓存。
 */

import Phaser from 'phaser';
import { Px, shade } from './px';

export const DUMMY_WIDTH = 40;
export const DUMMY_HEIGHT = 64;
export const DUMMY_FEET_X = 20;
export const DUMMY_FEET_Y = 62;

/** 训练木桩：木桩 + 稻草头 + 横臂 + 麻绳捆扎 + 红靶心 */
export function paintDummy(px: Px): void {
  px.clearTransparent();
  const O = 0x1a120c;
  const wood = 0x8a6a46;
  const woodLight = 0xa8845a;
  const woodDark = 0x5a4230;
  const rope = 0xd8bf8c;
  const straw = 0xe0c878;
  const strawDark = 0xb89a58;
  const cx = DUMMY_FEET_X;
  const base = DUMMY_FEET_Y;
  // 底座
  px.rect(cx - 14, base - 7, 28, 8, O);
  px.rect(cx - 13, base - 6, 26, 6, woodDark);
  px.hline(cx - 13, cx + 12, base - 6, shade(woodDark, 1.3));
  // 桩身
  px.rect(cx - 6, 16, 12, base - 6 - 16, O);
  px.rect(cx - 5, 17, 10, base - 7 - 17, wood);
  px.rect(cx - 5, 17, 3, base - 7 - 17, woodLight);
  px.rect(cx + 3, 17, 2, base - 7 - 17, woodDark);
  for (let y = 24; y < base - 10; y += 9) px.set(cx - 1 + (y % 3), y, woodDark);
  // 横臂 + 两端麻绳
  px.rect(cx - 19, 20, 38, 6, O);
  px.rect(cx - 18, 21, 36, 4, wood);
  px.hline(cx - 18, cx + 17, 21, woodLight);
  px.rect(cx - 19, 19, 5, 8, O);
  px.rect(cx - 18, 20, 3, 6, rope);
  px.rect(cx + 14, 19, 5, 8, O);
  px.rect(cx + 15, 20, 3, 6, rope);
  // 桩身捆绳
  for (const y of [32, 48]) {
    px.rect(cx - 6, y, 12, 3, O);
    px.rect(cx - 5, y, 10, 2, rope);
    px.hline(cx - 5, cx + 4, y, shade(rope, 1.2));
  }
  // 稻草头
  px.circle(cx, 10, 10, O);
  px.circle(cx, 10, 9, straw);
  px.circle(cx - 2, 8, 5, shade(straw, 1.12));
  for (const [dx, dy] of [[-6, 4], [3, 6], [5, -2], [-3, -5], [0, 8]] as const) px.rect(cx + dx, 10 + dy, 2, 1, strawDark);
  // 头上箍绳
  px.rect(cx - 9, 9, 18, 3, O);
  px.rect(cx - 8, 9, 16, 2, 0xa88840);
  // 靶心
  px.circle(cx, 38, 4, 0x7a1e1e);
  px.circle(cx, 38, 3, 0xd23a3a);
  px.circle(cx, 38, 1, 0xf2e6d8);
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
