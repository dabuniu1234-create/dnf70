import { bgm, installBgmBridge } from './ui/bgm';
import { mountBgmWidget } from './ui/bgm-widget';
import { flow } from './ui/flow';
import { hideLoading } from './ui/loading';
import Phaser from 'phaser';
import { createGameConfig } from './phaser/config';
import { installDevTools } from './dev-grant';
import { installPlaytestBridge } from './playtest';
import { installTuningBridge, loadTuning } from './tuning';
import { getGameRoot, getUiRoot, showFatal } from './ui/dom';
import './ui/style.css';

/**
 * 入口：
 * 1. fetch public/tuning.json（失败回退默认）→ 安装 window.__OHMYGAME_TUNING__.set
 * 2. 安装 window.__OHMYGAME_PLAYTEST__（snapshot / reset / setSeed / step）；dev 构建另挂 window.__DNF70_DEV__（测试补给）
 * 3. 创建 Phaser 游戏（画布铺满 #game-root，HUD / 菜单挂到 #ui-root）
 */
async function boot(): Promise<void> {
  const gameRoot = getGameRoot();
  const uiRoot = getUiRoot();

  const tuning = await loadTuning();
  installTuningBridge(tuning);
  installPlaytestBridge();
  installBgmBridge();
  bgm.setVolume(flow.save.data.settings.volume);
  void bgm.loadConfig();
  mountBgmWidget(uiRoot);
  // 开发期测试补给：?devgrant=<数量> / ?devplus=<等级>，或控制台 __DNF70_DEV__.grant / maxGear（生产构建里这个分支被整段摇掉）
  if (import.meta.env.DEV) installDevTools({ grant: (amount) => flow.devGrantWallet(amount), maxGear: (level) => flow.devMaxGear(level) });

  // 让 Phaser 实例可被调试工具找到（不参与玩法）
  const game = new Phaser.Game(createGameConfig({ parent: gameRoot.id, tuning }));
  uiRoot.dataset.scene = 'boot';
  game.events.on(Phaser.Core.Events.POST_STEP, () => {
    const active = game.scene.getScenes(true)[0];
    const key = active?.scene.key;
    if (key && uiRoot.dataset.scene !== key) uiRoot.dataset.scene = key;
  });
}

boot().catch((error: unknown) => {
  console.error(error);
  hideLoading();
  try {
    showFatal(getUiRoot(), error);
  } catch {
    // 连 #ui-root 都没有：只能留给控制台
  }
});
