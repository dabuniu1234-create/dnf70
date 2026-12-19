import Phaser from 'phaser';
import { FLOW_SCENE } from '../ui/flow-data';
import type { TuningStore } from '../tuning';
import { REG_TUNING } from './runtime';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { MenuScene } from './scenes/menu/MenuScene';
import { TownScene } from './scenes/town/TownScene';
import { PreloadScene } from './scenes/PreloadScene';

/** 场景键。Menu / Town / Game 三个键与 UI 流程（src/ui/flow-data.ts FLOW_SCENE）共用同一份常量。 */
export const SCENE_KEYS = {
  boot: 'Boot',
  preload: 'Preload',
  menu: FLOW_SCENE.menu,
  town: FLOW_SCENE.town,
  game: FLOW_SCENE.game,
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
      // 高清硬件抗锯齿模式：WebGL 双线性/三线性滤波（0 CPU 额外开销，放大 2× 仍平滑锐利不卡顿）
      pixelArt: false,
      antialias: true,
      antialiasGL: true,
      roundPixels: false,
      mipmapFilter: 'LINEAR_MIPMAP_LINEAR',
      powerPreference: 'high-performance',
    },
    input: {
      keyboard: true,
      mouse: true,
      touch: true,
      gamepad: false,
    },
    // 启动顺序：Boot → Preload → Menu（标题 / 选角，DOM）→ Town（城镇，DOM）→ Game（战斗）
    scene: [BootScene, PreloadScene, MenuScene, TownScene, GameScene],
    callbacks: {
      // preBoot 在任何场景 create 之前执行（postBoot 晚于首个场景启动，不能用）
      preBoot: (game) => {
        game.registry.set(REG_TUNING, options.tuning);
      },
    },
  };
}
