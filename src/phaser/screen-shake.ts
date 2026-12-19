/**
 * 全局屏幕抖动开关（默认关闭，可在「系统与按键设置」中手动开启并随存档持久化）。
 * 全游戏所有镜头震动（剑魂 / 狂战士 / 通用命中震屏）均统一经由本模块门控，确保关闭时 0 抖动。
 */

interface ShakeableScene {
  cameras?: {
    main?: {
      shake(duration?: number, intensity?: number): unknown;
    };
  };
}

let screenShakeEnabled = false;

export function isScreenShakeEnabled(): boolean {
  return screenShakeEnabled;
}

export function setScreenShakeEnabled(enabled: boolean): void {
  screenShakeEnabled = Boolean(enabled);
}

export function shakeCamera(scene: ShakeableScene, durationMs: number, intensity: number): void {
  if (!screenShakeEnabled) return;
  scene.cameras?.main?.shake(durationMs, intensity);
}
