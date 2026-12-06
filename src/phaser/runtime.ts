/** Phaser 场景共用的小工具：从 registry 取调参 store。 */

import Phaser from 'phaser';
import type { TuningStore } from '../tuning';

export const REG_TUNING = 'tuning';

export function requireTuning(scene: Phaser.Scene): TuningStore {
  const store = scene.registry.get(REG_TUNING);
  if (!store) throw new Error('registry 缺少 tuning：游戏必须通过 createGameConfig() 创建');
  return store as TuningStore;
}
