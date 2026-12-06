/**
 * 训练场里的实体视图：英雄（带朝向 / 施放前倾 / 影子）与木桩（白闪 / 倒下 / 头顶血条）。
 * 视图只读 CombatEntity；摆放通过 StageProjection（screenY = groundY + y - z，按 y 排序）。
 */

import Phaser from 'phaser';
import type { CombatEntity } from '../../sim/core/entity';
import { drawActor, drawDummy, drawShadow, type ActorLook } from '../greybox';
import { StageProjection, type Placed } from '../ysort';

const DUMMY_WIDTH = 36;
const DUMMY_HEIGHT = 56;

export class HeroView {
  readonly body: Phaser.GameObjects.Container;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly shadow: Phaser.GameObjects.Graphics;
  private readonly bodyPlaced: Placed;
  private readonly shadowPlaced: Placed;
  private drawnFacing: 1 | -1;

  constructor(
    scene: Phaser.Scene,
    private readonly look: ActorLook,
    projection: StageProjection,
    entity: CombatEntity,
  ) {
    this.shadow = scene.add.graphics();
    drawShadow(this.shadow, 22, 7);
    this.gfx = scene.add.graphics();
    this.drawnFacing = entity.facing;
    drawActor(this.gfx, look, entity.facing);
    this.body = scene.add.container(0, 0, [this.gfx]);
    this.shadowPlaced = { object: this.shadow, y: entity.pos.y, z: 0, depthOffset: -0.5 };
    this.bodyPlaced = { object: this.body, y: entity.pos.y, z: entity.pos.z };
    projection.add(this.shadowPlaced);
    projection.add(this.bodyPlaced);
  }

  /** 每帧同步：位置、朝向重绘、施放时轻微前倾 */
  sync(entity: CombatEntity, casting: boolean, projection: StageProjection): void {
    if (entity.facing !== this.drawnFacing) {
      drawActor(this.gfx, this.look, entity.facing);
      this.drawnFacing = entity.facing;
    }
    const lean = casting ? entity.facing * 3 : 0;
    this.body.x = entity.pos.x + lean;
    this.shadow.x = entity.pos.x;
    this.bodyPlaced.y = entity.pos.y;
    this.bodyPlaced.z = entity.pos.z;
    this.shadowPlaced.y = entity.pos.y;
    const lift = Math.min(1, entity.pos.z / 240);
    this.shadow.setScale(1 - lift * 0.35).setAlpha(1 - lift * 0.5);
    const squash = casting ? 1.04 : 1;
    this.body.setScale(entity.facing === 1 ? squash : squash, squash);
    void projection;
  }

  destroy(): void {
    this.body.destroy();
    this.shadow.destroy();
  }
}

export class DummyView {
  readonly entity: CombatEntity;
  readonly body: Phaser.GameObjects.Container;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly shadow: Phaser.GameObjects.Graphics;
  private readonly hpBar: Phaser.GameObjects.Graphics;
  private readonly bodyPlaced: Placed;
  private readonly shadowPlaced: Placed;
  private readonly hpPlaced: Placed;
  private flashTicks = 0;
  private flashing = false;
  fallen = false;

  constructor(scene: Phaser.Scene, entity: CombatEntity, projection: StageProjection) {
    this.entity = entity;
    this.shadow = scene.add.graphics();
    drawShadow(this.shadow, 20, 6);
    this.gfx = scene.add.graphics();
    drawDummy(this.gfx);
    this.body = scene.add.container(entity.pos.x, 0, [this.gfx]);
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

    const flashing = this.flashTicks > 0;
    if (flashing !== this.flashing) {
      drawDummy(this.gfx, DUMMY_WIDTH, DUMMY_HEIGHT, flashing);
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
