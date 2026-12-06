import Phaser from 'phaser';
import { SCENE_KEYS } from '../config';

/**
 * Preload：一期全部是代码绘制的灰盒，没有外部资源要加载。
 * 这里只生成一张 2x2 白点纹理（粒子 / 后续 HUD 条用），以后真正的资源清单也在这里集中加载。
 */
export class PreloadScene extends Phaser.Scene {
  constructor() {
    super(SCENE_KEYS.preload);
  }

  preload(): void {
    if (!this.textures.exists('px')) {
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      g.fillStyle(0xffffff, 1).fillRect(0, 0, 2, 2);
      g.generateTexture('px', 2, 2);
      g.destroy();
    }
  }

  create(): void {
    this.scene.start(SCENE_KEYS.menu);
  }
}
