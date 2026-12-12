/**
 * 战斗里的实体视图：英雄（像素小人 + 影子 + 动画 / 白闪）与木桩（像素木桩 + 白闪 / 倒下 / 头顶血条）。
 * 视图只读 CombatEntity；摆放通过 StageProjection（screenY = groundY + y - z，按 y 排序）。
 * 纹理来自 ActorLibrary / props（按需生成、全局缓存），每帧只换纹理键。
 */

import Phaser from 'phaser';
import type { CombatEntity } from '../../sim/core/entity';
import type { MoveGait } from '../../sim/locomotion';
import type { GhostArt } from '../ghost-train-art';
import type { MonsterAiState, MonsterRole } from '../../sim/monster-ai';
import { ActorSprite, type CastPose } from '../pixel/actor-view';
import type { ActorLibrary } from '../pixel/actor-library';
import type { ActorSkin } from '../pixel/actor';
import { DUMMY_FEET_X, DUMMY_FEET_Y, DUMMY_HEIGHT, DUMMY_WIDTH, ensurePropTextures } from '../pixel/props';
import { ensureShadowTextures } from '../pixel/actor-view';
import type { StageProjection, Placed } from '../ysort';

export { skinFromGreybox } from '../pixel/actor';

export class HeroView {
  readonly body: Phaser.GameObjects.Image;
  private readonly sprite: ActorSprite;

  constructor(
    scene: Phaser.Scene,
    library: ActorLibrary,
    skin: ActorSkin,
    projection: StageProjection,
    entity: CombatEntity,
  ) {
    this.sprite = new ActorSprite(scene, library, skin, projection, entity);
    this.body = this.sprite.body;
  }

  get actorSprite(): ActorSprite {
    return this.sprite;
  }

  /** 每帧同步：位置、朝向、动画、施放姿势、白闪 */
  sync(entity: CombatEntity, cast: CastPose | undefined, projection: StageProjection, gait?: MoveGait): void {
    this.sprite.sync(entity, cast, gait);
    void projection;
  }

  destroy(): void {
    this.sprite.destroy();
  }
}

export class DummyView {
  readonly entity: CombatEntity;
  readonly body: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Image;
  private readonly hpBar: Phaser.GameObjects.Graphics;
  private readonly bodyPlaced: Placed;
  private readonly shadowPlaced: Placed;
  private readonly hpPlaced: Placed;
  private flashTicks = 0;
  private flashing = false;
  fallen = false;

  constructor(scene: Phaser.Scene, entity: CombatEntity, projection: StageProjection) {
    this.entity = entity;
    ensurePropTextures(scene);
    ensureShadowTextures(scene);
    this.shadow = scene.add.image(0, 0, 'pxshadow');
    this.body = scene.add.image(entity.pos.x, 0, 'pxdummy').setOrigin(DUMMY_FEET_X / DUMMY_WIDTH, DUMMY_FEET_Y / DUMMY_HEIGHT);
    this.hpBar = scene.add.graphics();
    this.shadowPlaced = { object: this.shadow, y: entity.pos.y, z: 0, depthOffset: -0.5 };
    this.bodyPlaced = { object: this.body, y: entity.pos.y, z: entity.pos.z };
    this.hpPlaced = { object: this.hpBar, y: entity.pos.y, z: DUMMY_HEIGHT + 14, depthOffset: 0.75 };
    projection.add(this.shadowPlaced);
    projection.add(this.bodyPlaced);
    projection.add(this.hpPlaced);
  }

  hitFlash(): void {
    this.flashTicks = 3;
  }

  sync(casting: boolean): void {
    const entity = this.entity;
    this.body.x = entity.pos.x;
    this.shadow.x = entity.pos.x;
    this.hpBar.x = entity.pos.x;
    this.bodyPlaced.y = entity.pos.y;
    this.bodyPlaced.z = entity.pos.z;
    this.shadowPlaced.y = entity.pos.y;
    this.hpPlaced.y = entity.pos.y;
    this.hpPlaced.z = entity.pos.z + DUMMY_HEIGHT + 14;
    const lift = Math.min(1, entity.pos.z / 240);
    this.shadow.setScale(1 - lift * 0.35).setAlpha(1 - lift * 0.5);
    this.body.setAlpha(entity.invulnerableTicks > 0 && entity.state !== 'dead' ? 0.55 : 1);
    this.body.setFlipX(entity.facing === -1);

    const flashing = this.flashTicks > 0;
    if (flashing !== this.flashing) {
      if (flashing) this.body.setTintFill(0xffffff);
      else this.body.clearTint();
      this.flashing = flashing;
    }
    if (this.flashTicks > 0) this.flashTicks--;

    if (entity.state === 'dead' && !this.fallen) {
      this.fallen = true;
      this.body.setAngle(90 * entity.facing * -1);
      this.hpBar.setVisible(false);
    }
    void casting;
    this.drawHpBar();
  }

  private drawHpBar(): void {
    const ratio = this.entity.maxHp > 0 ? Math.max(0, Math.min(1, this.entity.hp / this.entity.maxHp)) : 0;
    const width = 44;
    this.hpBar.clear();
    this.hpBar.fillStyle(0x000000, 0.5).fillRect(-width / 2 - 1, -4, width + 2, 6);
    this.hpBar.fillStyle(ratio > 0.3 ? 0xe5484d : 0xff8a3d, 1).fillRect(-width / 2, -3, width * ratio, 4);
    if (this.entity.superArmor) this.hpBar.lineStyle(1, 0xd4b46a, 1).strokeRect(-width / 2 - 3, -6, width + 6, 10);
  }

  destroy(): void {
    this.body.destroy();
    this.shadow.destroy();
    this.hpBar.destroy();
  }
}

const UI_FONT = '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif';

export class MonsterView {
  readonly entity: CombatEntity;
  readonly role: MonsterRole;
  private readonly projection: StageProjection;
  private readonly sprite: ActorSprite;
  private readonly hpBar: Phaser.GameObjects.Graphics;
  private readonly nameText: Phaser.GameObjects.Text;
  private readonly windupRing: Phaser.GameObjects.Graphics;
  private readonly hpPlaced: Placed;
  private readonly namePlaced: Placed;
  private readonly ringPlaced: Placed;
  private readonly scaleFactor: number;
  private readonly labelHeight: number;

  constructor(
    scene: Phaser.Scene,
    library: ActorLibrary,
    skin: ActorSkin,
    projection: StageProjection,
    entity: CombatEntity,
    role: MonsterRole,
    art?: GhostArt,
  ) {
    this.entity = entity;
    this.role = role;
    this.projection = projection;
    this.scaleFactor = skin.scale;
    const sheet = art && scene.textures.exists(art.key) ? art : undefined;
    if (!sheet) library.preload(skin.id, skin.palette);
    this.labelHeight = sheet ? sheet.height + sheet.hover + 10 : Math.round(68 * skin.scale) + 8;
    this.sprite = new ActorSprite(scene, library, skin, projection, entity, role === 'boss' ? 'pxshadow-lg' : 'pxshadow', sheet);
    this.hpBar = scene.add.graphics();
    const color = role === 'boss' ? '#ffd27a' : role === 'elite' ? '#c89cff' : '#e9edf3';
    this.nameText = scene.add
      .text(0, 0, entity.name, {
        resolution: scene.cameras.main.zoom,
        fontFamily: UI_FONT,
        fontSize: role === 'boss' ? '12px' : '11px',
        fontStyle: 'bold',
        color,
        stroke: '#000000',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 1);
    this.windupRing = scene.add.graphics();

    const zTop = this.labelHeight;
    this.ringPlaced = { object: this.windupRing, y: entity.pos.y, z: 0, depthOffset: -0.35 };
    this.hpPlaced = { object: this.hpBar, y: entity.pos.y, z: zTop, depthOffset: 0.75 };
    this.namePlaced = { object: this.nameText, y: entity.pos.y, z: zTop + 10, depthOffset: 0.8 };
    projection.add(this.ringPlaced);
    projection.add(this.hpPlaced);
    projection.add(this.namePlaced);
  }

  sync(ai: MonsterAiState, corpseAlpha = 1): void {
    const { isWindingUp } = ai;
    this.sprite.sync(this.entity, undefined, undefined, ai);
    const e = this.entity;
    const alive = e.state !== 'dead';
    const zTop = e.pos.z + this.labelHeight;
    this.hpBar.x = e.pos.x;
    this.nameText.x = e.pos.x;
    this.windupRing.x = e.pos.x;
    this.hpPlaced.y = e.pos.y;
    this.hpPlaced.z = zTop;
    this.namePlaced.y = e.pos.y;
    this.namePlaced.z = zTop + 8;
    this.ringPlaced.y = e.pos.y;

    this.hpBar.setVisible(alive);
    this.nameText.setVisible(alive);
    this.windupRing.clear();
    if (!alive) {
      this.sprite.body.setAlpha(.75 * corpseAlpha);
      this.sprite.shadow.setAlpha(corpseAlpha);
      return;
    }

    const width = Math.round(46 * Math.min(1.5, this.scaleFactor));
    const ratio = e.maxHp > 0 ? Math.max(0, Math.min(1, e.hp / e.maxHp)) : 0;
    this.hpBar.clear();
    this.hpBar.fillStyle(0x000000, 0.55).fillRect(-width / 2 - 1, -4, width + 2, 6);
    const barCol = this.role === 'boss' ? 0xff4655 : this.role === 'elite' ? 0xc06bff : 0xe5484d;
    this.hpBar.fillStyle(barCol, 1).fillRect(-width / 2, -3, width * ratio, 4);
    if (e.superArmor) this.hpBar.lineStyle(1, 0xffd27a, 1).strokeRect(-width / 2 - 2, -5, width + 4, 8);

    if (isWindingUp) {
      const rx = 38 * Math.min(1.4, this.scaleFactor);
      const ry = 14 * Math.min(1.4, this.scaleFactor);
      this.windupRing.lineStyle(2, 0xff3b52, 0.85).strokeEllipse(0, 0, rx * 2, ry * 2);
      this.windupRing.fillStyle(0xff3b52, 0.16).fillEllipse(0, 0, rx * 2, ry * 2);
    }
  }

  destroy(): void {
    this.projection.remove(this.ringPlaced);
    this.projection.remove(this.hpPlaced);
    this.projection.remove(this.namePlaced);
    this.sprite.destroy();
    this.hpBar.destroy();
    this.nameText.destroy();
    this.windupRing.destroy();
  }
}
