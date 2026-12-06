import Phaser from 'phaser';
import { CHARACTER_LIST } from '../../../data/characters';
import { setPlaytestTarget } from '../../../playtest';
import { flow } from '../../../ui/flow';
import { SCENE_KEYS } from '../../config';
import { skinForCharacter } from '../../pixel/actor';
import { IdleActor } from '../../pixel/actor-view';
import { ActorLibrary } from '../../pixel/actor-library';
import { DUMMY_FEET_X, DUMMY_FEET_Y, DUMMY_HEIGHT, DUMMY_WIDTH, ensurePropTextures } from '../../pixel/props';
import { PixelStage } from '../../pixel/stage';
import { StageProjection } from '../../ysort';

/**
 * 标题 / 主菜单场景：Phaser 画像素舞台（黄昏城门 + 三职业像素小人并排站在房间里），标题 / 选角面板走 DOM 覆盖层
 * （src/ui/flow.ts：标题 → 选角 → 切到 Town）。
 */
export class MenuScene extends Phaser.Scene {
  private room?: PixelStage;
  private projection?: StageProjection;
  private readonly placed: { destroy(): void }[] = [];

  constructor() {
    super(SCENE_KEYS.menu);
  }

  create(): void {
    this.room = new PixelStage(this, 'menu');
    this.projection = new StageProjection(() => this.room?.groundY ?? 0);
    this.placeActors();

    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);

    flow.attach({ start: (key, data) => this.scene.start(key, data) });
    flow.showTitle();

    setPlaytestTarget({
      snapshot: () => ({ scene: 'menu', screen: flow.currentScreen, characterId: flow.state.characterId, characterName: flow.state.characterName }),
      reset: () => this.scene.restart(),
      setSeed: () => {},
      step: () => {},
    });

    this.layout();
  }

  /** 左侧两个木桩、右侧三个职业并排站在房间里（按视口宽度摆放，面板不挡人） */
  private placeActors(): void {
    if (!this.projection) return;
    const width = this.scale.width;
    const spacing = Math.min(84, Math.max(64, width / 14));
    const rightX = Math.max(width - spacing * 2.6, width * 0.72);
    const library = new ActorLibrary(this);
    CHARACTER_LIST.forEach((character, index) => {
      const y = 50 + (index % 2) * 34;
      const actor = new IdleActor(this, library, skinForCharacter(character.id), this.projection!, rightX + index * spacing, y, -1);
      this.placed.push(actor);
    });
    this.addDummy(spacing * 1.1, 60);
    this.addDummy(spacing * 2.1, 100);
  }

  private addDummy(x: number, y: number): void {
    if (!this.projection) return;
    ensurePropTextures(this);
    const shadow = this.add.image(x, 0, 'pxshadow');
    const body = this.add.image(x, 0, 'pxdummy').setOrigin(DUMMY_FEET_X / DUMMY_WIDTH, DUMMY_FEET_Y / DUMMY_HEIGHT);
    this.projection.add({ object: shadow, y, z: 0, depthOffset: -0.5 });
    this.projection.add({ object: body, y, z: 0 });
    this.placed.push(shadow, body);
  }

  private layout(): void {
    this.room?.layout();
    this.projection?.apply();
  }

  private teardown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    for (const item of this.placed.splice(0)) item.destroy();
    this.room?.destroy();
    this.room = undefined;
    this.projection = undefined;
    setPlaytestTarget(null);
  }
}
