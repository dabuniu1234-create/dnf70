import Phaser from 'phaser';
import { SCENE_KEYS } from '../config';
import { requireTuning } from '../runtime';

/** Boot：确认调参 store 已就位（有问题的 tuning.json 已在加载时回退默认并 warn），然后进入 Preload。 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super(SCENE_KEYS.boot);
  }

  create(): void {
    requireTuning(this);
    this.scene.start(SCENE_KEYS.preload);
  }
}
