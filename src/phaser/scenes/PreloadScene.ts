import Phaser from 'phaser';
import { hideLoading } from '../../ui/loading';
import { SCENE_KEYS } from '../config';
import { queueCombatFx, queueHeroArt, queueStageArt, trackSceneLoading } from '../scene-assets';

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
    queueStageArt(this, 'training');
    queueHeroArt(this, 'swordmaster');
    queueCombatFx(this);
    trackSceneLoading(this, '正在加载标题画面…');
  }

  create(): void {
    hideLoading();
    this.scene.start(SCENE_KEYS.menu);
  }
}
