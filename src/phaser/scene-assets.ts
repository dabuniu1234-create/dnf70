import Phaser from 'phaser';
import { CITY_ART, KINGDOM_ART, GHOST_FRAME, GHOST_TRAIN_ART, PIRATE_ART, VILLAGE_ART } from './ghost-train-art';
import { WEAPON_ART_KEYS, weaponArtPath } from '../data/appearance';
import { equipmentAtlas } from './combat-view/loot';
import { itemIconFor } from '../data/icons';
import { WEAPON_STEM_BY_TYPE } from '../data/appearance';
import { hideLoading, showLoading } from '../ui/loading';
import {
  AURA_ART_IDS, ASURA_FRAME, ASURA_HD_FX_NAMES, ASURA_SHEET_KEY, ASURA_SHEET_PATH, AVATAR_ACC_KEYS, BERSERKER_FRAME, BERSERKER_HD_FX_NAMES, BERSERKER_SHEET_KEY, BERSERKER_SHEET_PATH, BZ_MOYU_SWORD_KEY, BZ_MOYU_SWORD_PATH, COMBAT_FX_NAMES, SWORDMASTER_FX_NAMES, SWORDMASTER_HD_FX_NAMES,
  HERO_IDLE_FRAME, NPC_FRAME,
  PET_ART_IDS, SWORDMASTER_FRAME, SWORDMASTER_SHEET_KEY, SWORDMASTER_SHEET_PATH,
  TOWN_NPC_ART_IDS, GATE_BASE_KEY, TOWN_PORTAL_KEY, TOWN_PORTAL_PATH, TOWN_SKY_KEY, TOWN_SKY_PATH,
  asHdFxKey, asHdFxPath, auraArtKey, auraArtPath, avatarAccKey, avatarAccPath, bzHdFxKey, bzHdFxPath, combatFxKey, combatFxPath,
  hasHeroIdleArt, hasHeroMoveArt, hasHeroWalkArt, hasStageArt, heroIdleSheetKey, heroIdleSheetPath,
  heroMoveSheetKey, heroMoveSheetPath, heroWalkSheetKey, heroWalkSheetPath, npcSheetKey, npcSheetPath,
  petFrameKey, petFramePath, smFxKey, smFxPath, smHdFxKey, smHdFxPath, stageBackdropKey, stageBackdropPath, stageFloorKey, stageFloorPath,
  weaponArtKey,
} from './assets';

function queueImage(scene: Phaser.Scene, key: string, path: string): void {
  if (!scene.textures.exists(key)) scene.load.image(key, path);
}

export function queueDungeonMonsters(scene: Phaser.Scene, dungeonId: string): void {
  const art = dungeonId === 'creeping-city' ? CITY_ART : dungeonId === 'goblin-kingdom' ? KINGDOM_ART : dungeonId === 'painful-village' ? VILLAGE_ART : dungeonId === 'pirates-train' ? PIRATE_ART : dungeonId === 'ghost-train' ? GHOST_TRAIN_ART : [];
  for (const spec of art) queueSheet(scene, spec.key, spec.path, GHOST_FRAME);
}

function queueSheet(scene: Phaser.Scene, key: string, path: string, frame: { width: number; height: number }): void {
  if (!scene.textures.exists(key)) {
    scene.load.spritesheet(key, path, { frameWidth: frame.width, frameHeight: frame.height });
  }
}

export function queueStageArt(scene: Phaser.Scene, themeId: string): void {
  if (!hasStageArt(themeId)) return;
  queueImage(scene, stageBackdropKey(themeId), stageBackdropPath(themeId));
  queueImage(scene, stageFloorKey(themeId), stageFloorPath(themeId));
}

export function queueHeroArt(scene: Phaser.Scene, characterId: string, moving = false): void {
  if (characterId === 'swordmaster') queueSheet(scene, SWORDMASTER_SHEET_KEY, SWORDMASTER_SHEET_PATH, SWORDMASTER_FRAME);
  if (characterId === 'berserker') queueSheet(scene, BERSERKER_SHEET_KEY, BERSERKER_SHEET_PATH, BERSERKER_FRAME);
  if (characterId === 'asura') queueSheet(scene, ASURA_SHEET_KEY, ASURA_SHEET_PATH, ASURA_FRAME);
  if (hasHeroIdleArt(characterId)) queueSheet(scene, heroIdleSheetKey(characterId), heroIdleSheetPath(characterId), HERO_IDLE_FRAME);
  if (moving && hasHeroMoveArt(characterId)) {
    queueSheet(scene, heroMoveSheetKey(characterId), heroMoveSheetPath(characterId), HERO_IDLE_FRAME);
  }
  if (moving && hasHeroWalkArt(characterId)) {
    const frame = characterId === 'swordmaster' ? SWORDMASTER_FRAME : HERO_IDLE_FRAME;
    queueSheet(scene, heroWalkSheetKey(characterId), heroWalkSheetPath(characterId), frame);
  }
}

export function queueCombatFx(scene: Phaser.Scene): void {
  queueImage(scene, BZ_MOYU_SWORD_KEY, BZ_MOYU_SWORD_PATH);
  for (const name of BERSERKER_HD_FX_NAMES) {
    queueImage(scene, bzHdFxKey(name), bzHdFxPath(name));
  }
  for (const name of ASURA_HD_FX_NAMES) {
    queueImage(scene, asHdFxKey(name), asHdFxPath(name));
  }
  for (const name of COMBAT_FX_NAMES) {
    queueImage(scene, combatFxKey(name), combatFxPath(name));
  }
  for (const name of SWORDMASTER_FX_NAMES) {
    queueImage(scene, smFxKey(name), smFxPath(name));
  }
  for (const name of SWORDMASTER_HD_FX_NAMES) {
    queueImage(scene, smHdFxKey(name), smHdFxPath(name));
  }
}

export function queueAppearanceArt(scene: Phaser.Scene): void {
  for (const acc of AVATAR_ACC_KEYS) {
    queueImage(scene, avatarAccKey(acc), avatarAccPath(acc));
  }
  for (const aura of AURA_ART_IDS) {
    queueImage(scene, auraArtKey(aura), auraArtPath(aura));
  }
  for (const pet of PET_ART_IDS) {
    for (let f = 0; f < 4; f++) {
      queueImage(scene, petFrameKey(pet, f), petFramePath(pet, f));
    }
  }
  for (const wKey of WEAPON_ART_KEYS) {
    queueImage(scene, weaponArtKey(wKey), weaponArtPath(wKey));
  }
}

export function queueTownArt(scene: Phaser.Scene, characterId: string): void {
  queueStageArt(scene, 'town');
  queueImage(scene, TOWN_SKY_KEY, TOWN_SKY_PATH);
  queueImage(scene, GATE_BASE_KEY, './assets/stages/town/gate-base.png');
  queueImage(scene, TOWN_PORTAL_KEY, TOWN_PORTAL_PATH);
  queueHeroArt(scene, characterId, true);
  queueAppearanceArt(scene);
  // 战斗通过 queueLootIcons 加载相同的装备图集和通用武器。
  if (!scene.textures.exists(equipmentAtlas)) scene.load.spritesheet(equipmentAtlas, equipmentAtlas, { frameWidth: 64, frameHeight: 64 });
  for (const weaponType of Object.keys(WEAPON_STEM_BY_TYPE) as (keyof typeof WEAPON_STEM_BY_TYPE)[]) {
    const url = itemIconFor({ slot: 'weapon', weaponType });
    queueImage(scene, url, url);
  }
  for (const npc of TOWN_NPC_ART_IDS) queueSheet(scene, npcSheetKey(npc), npcSheetPath(npc), NPC_FRAME);
}

/** Phaser 在 preload 后自动开始队列；同场景的选角切换自行 start。 */
export function trackSceneLoading(scene: Phaser.Scene, label: string, ready?: () => void): boolean {
  const { load, events, textures } = scene;
  if (load.list.size === 0) return false;
  const { PROGRESS, COMPLETE } = Phaser.Loader.Events;
  const { SHUTDOWN } = Phaser.Scenes.Events;
  const progress = showLoading(label);
  const cleanup = (): void => {
    load.off(PROGRESS, progress);
    load.off(COMPLETE, complete);
    events.off(SHUTDOWN, cleanup);
    hideLoading();
  };
  const complete = (): void => {
    // 全部已加载纹理统一启用 WebGL 硬件双线性抗锯齿（涵盖人物 / 怪物 / NPC / 场景 / 技能 / 宠物 / 光环）
    for (const key of textures.getTextureKeys()) {
      if (key.startsWith('__')) continue;
      textures.get(key).setFilter(Phaser.Textures.FilterMode.LINEAR);
    }
    cleanup();
    ready?.();
  };
  load.on(PROGRESS, progress);
  load.once(COMPLETE, complete);
  events.once(SHUTDOWN, cleanup);
  return true;
}
