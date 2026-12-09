import Phaser from 'phaser';
import {
  ART_STAGE_THEMES,
  HERO_IDLE_ART_IDS,
  HERO_IDLE_FRAME,
  HERO_MOVE_ART_IDS,
  NPC_FRAME,
  SWORDMASTER_FRAME,
  SWORDMASTER_SHEET_KEY,
  SWORDMASTER_SHEET_PATH,
  TOWN_NPC_ART_IDS,
  TOWN_PORTAL_KEY,
  TOWN_PORTAL_PATH,
  TOWN_SKY_KEY,
  TOWN_SKY_PATH,
  heroIdleSheetKey,
  heroIdleSheetPath,
  heroMoveSheetKey,
  heroMoveSheetPath,
  npcSheetKey,
  npcSheetPath,
  stageBackdropKey,
  stageBackdropPath,
  stageFloorKey,
  stageFloorPath,
} from '../assets';
import { SCENE_KEYS } from '../config';

/**
 * Preload：集中加载外部高精像素图集（三职业主角 + 城镇 NPC）与场景视差图层，并生成程序化粒子所需白点纹理。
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

    if (!this.textures.exists(SWORDMASTER_SHEET_KEY)) {
      this.load.spritesheet(SWORDMASTER_SHEET_KEY, SWORDMASTER_SHEET_PATH, {
        frameWidth: SWORDMASTER_FRAME.width,
        frameHeight: SWORDMASTER_FRAME.height,
      });
    }

    for (const heroId of HERO_IDLE_ART_IDS) {
      const key = heroIdleSheetKey(heroId);
      if (!this.textures.exists(key)) {
        this.load.spritesheet(key, heroIdleSheetPath(heroId), {
          frameWidth: HERO_IDLE_FRAME.width,
          frameHeight: HERO_IDLE_FRAME.height,
        });
      }
    }

    for (const heroId of HERO_MOVE_ART_IDS) {
      const key = heroMoveSheetKey(heroId);
      if (!this.textures.exists(key)) {
        this.load.spritesheet(key, heroMoveSheetPath(heroId), {
          frameWidth: HERO_IDLE_FRAME.width,
          frameHeight: HERO_IDLE_FRAME.height,
        });
      }
    }

    for (const npcId of TOWN_NPC_ART_IDS) {
      const key = npcSheetKey(npcId);
      if (!this.textures.exists(key)) {
        this.load.spritesheet(key, npcSheetPath(npcId), {
          frameWidth: NPC_FRAME.width,
          frameHeight: NPC_FRAME.height,
        });
      }
    }

    for (const themeId of ART_STAGE_THEMES) {
      const bKey = stageBackdropKey(themeId);
      if (!this.textures.exists(bKey)) {
        this.load.image(bKey, stageBackdropPath(themeId));
      }
      const fKey = stageFloorKey(themeId);
      if (!this.textures.exists(fKey)) {
        this.load.image(fKey, stageFloorPath(themeId));
      }
    }
    if (!this.textures.exists(TOWN_SKY_KEY)) this.load.image(TOWN_SKY_KEY, TOWN_SKY_PATH);
    if (!this.textures.exists(TOWN_PORTAL_KEY)) this.load.image(TOWN_PORTAL_KEY, TOWN_PORTAL_PATH);
  }

  create(): void {
    for (const heroId of HERO_IDLE_ART_IDS) {
      const key = heroIdleSheetKey(heroId);
      if (this.textures.exists(key)) {
        this.textures.get(key).setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
    }
    for (const heroId of HERO_MOVE_ART_IDS) {
      const key = heroMoveSheetKey(heroId);
      if (this.textures.exists(key)) {
        this.textures.get(key).setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
    }
    this.scene.start(SCENE_KEYS.menu);
  }
}
