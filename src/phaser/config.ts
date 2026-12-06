import Phaser from 'phaser';
import type { TuningStore } from '../tuning';
import { REG_TUNING } from './runtime';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { MenuScene } from './scenes/MenuScene';
import { PreloadScene } from './scenes/PreloadScene';

export const SCENE_KEYS = {
  boot: 'Boot',
  preload: 'Preload',
  menu: 'Menu',
  game: 'Game',
} as const;

export interface GameConfigOptions {
  /** 挂载容器 id（#game-root，fixed 铺满视口） */
  parent: string;
  tuning: TuningStore;
}

/**
 * Phaser 配置。
 * - Scale.RESIZE：画布跟随容器尺寸（iframe 任意大小都铺满，不横向溢出）；
 * - AUTO：优先 WebGL，不可用时回退 Canvas；
 * - 调参 store 放进 registry，各场景用 requireTuning() 取。
 */
export function createGameConfig(options: GameConfigOptions): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    parent: options.parent,
    backgroundColor: '#0b0d12',
    banner: false,
    disableContextMenu: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      width: '100%',
      height: '100%',
      autoCenter: Phaser.Scale.NO_CENTER,
    },
    render: {
      antialias: true,
      roundPixels: false,
      powerPreference: 'high-performance',
    },
    input: {
      keyboard: true,
      mouse: true,
      touch: true,
      gamepad: false,
    },
    scene: [BootScene, PreloadScene, MenuScene, GameScene],
    callbacks: {
      // preBoot 在任何场景 create 之前执行（postBoot 晚于首个场景启动，不能用）
      preBoot: (game) => {
        game.registry.set(REG_TUNING, options.tuning);
      },
    },
  };
}
