import { riftAttack } from './rift-fx';
import { villageAttack } from './village-fx';
import { pirateAttack } from './pirate-fx';
/**
 * 战斗里的实体视图：英雄（像素小人 + 影子 + 动画 / 白闪）与木桩（像素木桩 + 白闪 / 倒下 / 头顶血条）。
 * 视图只读 CombatEntity；摆放通过 StageProjection（screenY = groundY + y - z，按 y 排序）。
 * 纹理来自 ActorLibrary / props（按需生成、全局缓存），每帧只换纹理键。
 */

import Phaser from 'phaser';
import { isTargetBleeding } from '../../sim/combat/weapon-effects';
import type { CombatEntity } from '../../sim/core/entity';
import type { MoveGait } from '../../sim/locomotion';
import type { GhostArt } from '../ghost-train-art';
import type { MonsterAiState, MonsterRole } from '../../sim/monster-ai';
import { ActorSprite, type CastPose } from '../pixel/actor-view';
import type { ActorLibrary } from '../pixel/actor-library';
import type { ActorSkin } from '../pixel/actor';
import { DUMMY_FEET_X, DUMMY_FEET_Y, DUMMY_HEIGHT, DUMMY_WIDTH, ensurePropTextures } from '../pixel/props';
import { ensureShadowTextures } from '../pixel/actor-view';
import { textResolutionFor } from '../pixel/stage';
import type { StageProjection, Placed } from '../ysort';

export { skinFromGreybox } from '../pixel/actor';

export class HeroView {
  readonly body: Phaser.GameObjects.Image;
  private readonly sprite: ActorSprite;
  private readonly afterimages: Phaser.GameObjects.Image[] = [];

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

  /** 在当前人物姿态位置留下一道半透明高速残影（同屏上限 6 道，零卡顿） */
  spawnAfterimage(tint = 0xe82834, alpha = 0.52, durationMs = 210, scaleMul = 1.02): void {
    const body = this.body;
    const scene = body.scene;
    if (!scene || !body.visible || !body.texture) return;
    while (this.afterimages.length >= 6) {
      const oldest = this.afterimages.shift();
      if (oldest) {
        scene.tweens.killTweensOf(oldest);
        if (oldest.scene) oldest.destroy();
      }
    }
    const ghost = scene.add
      .image(body.x, body.y, body.texture.key, body.frame?.name)
      .setOrigin(body.originX, body.originY)
      .setScale(body.scaleX * scaleMul, body.scaleY * scaleMul)
      .setFlipX(body.flipX)
      .setAngle(body.angle)
      .setDepth(body.depth - 0.18)
      .setTintFill(tint)
      .setAlpha(alpha);
    this.afterimages.push(ghost);
    scene.tweens.add({
      targets: ghost,
      alpha: 0,
      scaleX: ghost.scaleX * 1.04,
      scaleY: ghost.scaleY * 1.04,
      duration: durationMs,
      ease: 'Quad.easeOut',
      onComplete: () => {
        const idx = this.afterimages.indexOf(ghost);
        if (idx >= 0) this.afterimages.splice(idx, 1);
        if (ghost.scene) ghost.destroy();
      },
    });
  }

  /** 每帧同步：位置、朝向、动画、施放姿势、白闪 */
  sync(entity: CombatEntity, cast: CastPose | undefined, projection: StageProjection, gait?: MoveGait): void {
    this.sprite.sync(entity, cast, gait);
    void projection;
  }

  destroy(): void {
    for (const ghost of this.afterimages) {
      if (ghost.scene) {
        ghost.scene.tweens.killTweensOf(ghost);
        ghost.destroy();
      }
    }
    this.afterimages.length = 0;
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
  private swayTicks = 0;
  private swayAmp = 9;
  private shakeAmp = 2;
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

  hitFlash(heavy = false): void {
    this.flashTicks = heavy ? 4 : 3;
    this.swayTicks = heavy ? 16 : 12;
    this.swayAmp = heavy ? 14 : 9;
    this.shakeAmp = heavy ? 4 : 2;
  }

  sync(casting: boolean): void {
    const entity = this.entity;
    const shakeX = this.swayTicks > 6 ? (this.swayTicks % 2 === 0 ? this.shakeAmp : -this.shakeAmp) : 0;
    this.body.x = entity.pos.x + shakeX;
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

    if (!this.fallen && this.swayTicks > 0) {
      const t = (16 - --this.swayTicks) / 16;
      this.body.setAngle(-entity.facing * this.swayAmp * Math.sin(t * Math.PI * 2) * (1 - t));
    }
    if (entity.state === 'dead' && !this.fallen) {
      this.fallen = true;
      this.body.setAngle(90 * entity.facing * -1);
      this.hpBar.setVisible(false);
      const scene = this.body.scene;
      for (let i = 0; i < 10; i++) {
        const straw = scene.add.rectangle(this.body.x, this.body.y - 26, 5, 1, i % 2 ? 0xffe098 : 0xcb7839)
          .setDepth(this.body.depth + 1);
        scene.tweens.add({
          targets: straw, x: straw.x + (i - 4.5) * 8, y: this.body.y - 4 - (i % 3) * 15,
          angle: i * 61, alpha: 0, duration: 360 + (i % 4) * 60,
          onComplete: () => straw.destroy(),
        });
      }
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
  private readonly attackLayer?: Placed & { object: Phaser.GameObjects.Graphics };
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
      .text(0, 0, role === 'elite' ? '精英·' + entity.name : entity.name, {
        resolution: textResolutionFor(scene),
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
    if (art && !art.key.startsWith('ghost-train:')) {
      this.attackLayer = { object: scene.add.graphics(), y: entity.pos.y, z: 0, depthOffset: .5 };
      projection.add(this.attackLayer);
    }
    projection.add(this.ringPlaced);
    projection.add(this.hpPlaced);
    projection.add(this.namePlaced);
  }

  hitFlash(heavy = false): void {
    this.sprite.hitFlash(heavy);
  }

  sync(ai: MonsterAiState, corpseAlpha = 1, corpseAge = 0): void {
    const { isWindingUp } = ai;
    this.sprite.sync(this.entity, undefined, undefined, ai);
    const e = this.entity;
    const alive = e.state !== 'dead';
    const zTop = e.pos.z + this.labelHeight;
    if (ai.village && e.mirrorGuard) {
      this.nameText.setText(e.name + (e.mirrorGuard === 'near' ? ' · 近身' : ' · 远距')).setColor(e.mirrorGuard === 'near' ? '#85ffb7' : '#e2a2ff');
    }
    if (ai.village && e.name === '蚀风灾兽') {
      const v = ai.village;
      this.nameText.setText((v.wind > 0 ? '顺风 →' : '← 顺风') + '  瘟疫 ' + Math.floor(v.exposure / 30) + '/6');
    }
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
    if (this.attackLayer) {
      this.attackLayer.object.x = e.pos.x;
      this.attackLayer.y = e.pos.y;
      if (ai.rift) {
        const v = ai.rift;
        const label = v.move === 'dance' && ai.isWindingUp ? '打断治疗' : v.label;
        this.nameText.setText(e.name + (label ? ' · ' + label : '')).setColor(label || ai.role === 'boss' ? '#ffda77' : ai.role === 'elite' && e.name !== '蜥蜴之魂' ? '#c89cff' : '#e9edf3');
        riftAttack(this.attackLayer.object, this.windupRing, e, ai);
      }
      if (ai.village) villageAttack(this.attackLayer.object, this.windupRing, e, ai);
      if (ai.pirate) pirateAttack(this.attackLayer.object, this.windupRing, e, ai, corpseAge);
    }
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
    // 流血状态可视化角标（持续 5 秒、再次被击刷新）：血条右侧显示醒目鲜红血滴徽记
    if (isTargetBleeding(e)) {
      const bx = width / 2 + 7;
      const by = -1;
      this.hpBar.fillStyle(0x280406, 0.95).fillCircle(bx, by, 4.4);
      this.hpBar.fillStyle(0xf01c28, 1).fillCircle(bx, by, 3.2);
      this.hpBar.fillStyle(0xf01c28, 1).fillTriangle(bx - 2.6, by - 1, bx + 2.6, by - 1, bx, by - 6.5);
      this.hpBar.fillStyle(0xff9aa2, 0.95).fillCircle(bx - 1, by - 0.8, 1.1);
    }

    if (e.barrier) {
      this.hpBar.fillStyle(0x65efff).fillRect(-width / 2, -8, width * Math.min(1, e.barrier * 5 / e.maxHp), 3);
      this.windupRing.lineStyle(2, 0x60f6ff, .88).strokeEllipse(0, -zTop / 2, zTop, zTop);
      this.windupRing.fillStyle(0x19cfff, .18).fillEllipse(0, -zTop / 2, zTop, zTop);
    }
    if (!this.attackLayer && isWindingUp) {
      const rx = 38 * Math.min(1.4, this.scaleFactor);
      const ry = 14 * Math.min(1.4, this.scaleFactor);
      this.windupRing.lineStyle(2, 0xff3b52, 0.85).strokeEllipse(0, 0, rx * 2, ry * 2);
      this.windupRing.fillStyle(0xff3b52, 0.16).fillEllipse(0, 0, rx * 2, ry * 2);
    }
  }

  destroy(): void {
    if (this.attackLayer) {
      this.projection.remove(this.attackLayer);
      this.attackLayer.object.destroy();
    }
    this.projection.remove(this.ringPlaced);
    this.projection.remove(this.hpPlaced);
    this.projection.remove(this.namePlaced);
    this.sprite.destroy();
    this.hpBar.destroy();
    this.nameText.destroy();
    this.windupRing.destroy();
  }
}
