/**
 * 像素特效纹理库：按规格键把 painters.ts 的纯帧缓冲图形惰性上传并缓存在 Scene TextureManager 中。
 * 同一规格在整个运行周期内只绘制一次，战斗时零帧缓冲分配。
 */

import Phaser from 'phaser';
import { Px } from '../pixel/px';
import {
  paintArc,
  paintBolt,
  paintCrack,
  paintCrescent,
  paintCross,
  paintDisc,
  paintDust,
  paintField,
  paintPillar,
  paintRing,
  paintSword,
  paintTornado,
  paintTrail,
  type FxColors,
} from './painters';

export class FxTextureLibrary {
  constructor(private readonly scene: Phaser.Scene) {}

  private ensure(key: string, width: number, height: number, seed: number, draw: (px: Px) => void): string {
    if (this.scene.textures.exists(key)) return key;
    const w = Math.max(4, Math.round(width));
    const h = Math.max(4, Math.round(height));
    const px = new Px(w, h, seed);
    px.clearTransparent();
    draw(px);
    const texture = this.scene.textures.createCanvas(key, w, h);
    if (texture) {
      const image = new ImageData(w, h);
      image.data.set(px.data);
      texture.context.putImageData(image, 0, 0);
      texture.refresh();
    }
    return key;
  }

  private tag(c: FxColors): string {
    return `${c.core.toString(16)}_${c.main.toString(16)}_${c.outer.toString(16)}`;
  }

  /** 三层弧线刀光（横斩 3:1 / 上挑 1:1.5；始终画向右侧，由调用方设 flipX / rotation） */
  arc(width: number, height: number, horizontal: boolean, flip: 1 | -1, thickness: number, sweep: number, c: FxColors): string {
    const key = `fx:arc:${Math.round(width)}x${Math.round(height)}:${horizontal ? 'h' : 'v'}:${flip}:${thickness}:${sweep}:${this.tag(c)}`;
    return this.ensure(key, width, height, 11, (px) => paintArc(px, c, { horizontal, flip, thickness, sweep }));
  }

  /** 直线突刺拖尾 */
  trail(width: number, height: number, thickness: number, c: FxColors): string {
    const key = `fx:trail:${Math.round(width)}x${Math.round(height)}:${thickness}:${this.tag(c)}`;
    return this.ensure(key, width, height, 23, (px) => paintTrail(px, c, { dir: 1, thickness }));
  }

  /** 地面环状冲击波 */
  ring(rx: number, ry: number, thickness: number, c: FxColors): string {
    const rxi = Math.max(6, Math.round(rx));
    const ryi = Math.max(4, Math.round(ry));
    const key = `fx:ring:${rxi}x${ryi}:${thickness}:${this.tag(c)}`;
    return this.ensure(key, rxi * 2 + 12, ryi * 2 + 12, 37, (px) => paintRing(px, c, { rx: rxi, ry: ryi, thickness }));
  }

  /** 实心发光爆炸盘 */
  disc(rx: number, ry: number, coreRatio: number, c: FxColors): string {
    const rxi = Math.max(8, Math.round(rx));
    const ryi = Math.max(6, Math.round(ry));
    const key = `fx:disc:${rxi}x${ryi}:${coreRatio}:${this.tag(c)}`;
    return this.ensure(key, rxi * 2 + 10, ryi * 2 + 10, 41, (px) => paintDisc(px, c, { rx: rxi, ry: ryi, coreRatio }));
  }

  /** 地面符文法阵 / 剑阵圆环（按 phase 0..steps-1 预先烘培符文旋转帧，保证 2.5D 透视椭圆不侧翻） */
  field(rx: number, ry: number, runes: number, spokes: number, c: FxColors, phaseIndex = 0, phaseSteps = 8): string {
    const rxi = Math.max(16, Math.round(rx));
    const ryi = Math.max(8, Math.round(ry));
    const p = ((phaseIndex % phaseSteps) + phaseSteps) % phaseSteps;
    const key = `fx:field:${rxi}x${ryi}:${runes}:${spokes}:p${p}/${phaseSteps}:${this.tag(c)}`;
    return this.ensure(key, rxi * 2 + 8, ryi * 2 + 8, 53, (px) =>
      paintField(px, c, { rx: rxi, ry: ryi, runes, phase: p / phaseSteps, spokes, inner: true }),
    );
  }

  /** 能量光柱（破极兵刃 / 流星落末段光柱） */
  pillar(width: number, height: number, c: FxColors): string {
    const wi = Math.max(8, Math.round(width));
    const hi = Math.max(24, Math.round(height));
    const key = `fx:pillar:${wi}x${hi}:${this.tag(c)}`;
    return this.ensure(key, wi + 16, hi, 61, (px) => paintPillar(px, c, wi));
  }

  /** 巴恩旋风 / 飓风 */
  tornado(rx: number, height: number, phaseIndex: number, c: FxColors): string {
    const rxi = Math.max(8, Math.round(rx));
    const hi = Math.max(24, Math.round(height));
    const p = phaseIndex % 4;
    const key = `fx:tornado:${rxi}x${hi}:${p}:${this.tag(c)}`;
    return this.ensure(key, rxi * 3 + 8, hi, 71 + p, (px) => paintTornado(px, c, rxi, p / 4));
  }

  /** 新月剑气（鬼斩 / 破空拔刀斩 / 幻影剑舞终结剑气） */
  crescent(width: number, height: number, vertical: boolean, c: FxColors): string {
    const key = `fx:crescent:${Math.round(width)}x${Math.round(height)}:${vertical ? 'v' : 'h'}:${this.tag(c)}`;
    return this.ensure(key, width, height, 83, (px) => paintCrescent(px, c, { vertical, dir: 1 }));
  }

  /** 像素飞剑（暴风式剑阵 / 流星落 / 万剑归宗） */
  sword(length: number, c: FxColors): string {
    const li = Math.max(16, Math.round(length));
    const key = `fx:sword:${li}:${this.tag(c)}`;
    return this.ensure(key, 18, li + 10, 97, (px) => paintSword(px, c, li));
  }

  /** 交叉命中火花 */
  cross(size: number, c: FxColors): string {
    const si = Math.max(10, Math.round(size));
    const key = `fx:cross:${si}:${this.tag(c)}`;
    return this.ensure(key, si + 12, si + 12, 107, (px) => paintCross(px, c, si));
  }

  /** 锯齿闪电弧（光剑感电 / 雷光火花） */
  bolt(width: number, height: number, variant: number, c: FxColors): string {
    const v = variant % 3;
    const key = `fx:bolt:${Math.round(width)}x${Math.round(height)}:${v}:${this.tag(c)}`;
    return this.ensure(key, width, height, 113 + v * 17, (px) => paintBolt(px, c, 6));
  }

  /** 地面裂纹 */
  crack(length: number, c: FxColors): string {
    const li = Math.max(24, Math.round(length));
    const key = `fx:crack:${li}:${this.tag(c)}`;
    return this.ensure(key, li + 12, 24, 131, (px) => paintCrack(px, c, li));
  }

  /** 起落 / 突进尘土团 */
  dust(width = 28, height = 14, color = 0xcbd4e1): string {
    const key = `fx:dust:${Math.round(width)}x${Math.round(height)}:${color.toString(16)}`;
    return this.ensure(key, width, height, 149, (px) => paintDust(px, color));
  }
}
