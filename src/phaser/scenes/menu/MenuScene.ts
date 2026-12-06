import Phaser from 'phaser';
import { CHARACTER_LIST } from '../../../data/characters';
import { setPlaytestTarget } from '../../../playtest';
import { flow } from '../../../ui/flow';
import { SCENE_KEYS } from '../../config';
import { GREY, actorLookFrom, drawActor, drawDummy, drawShadow } from '../../greybox';
import { RoomView } from '../../room';
import { StageProjection, type Placed } from '../../ysort';

/**
 * 标题 / 主菜单场景：Phaser 只画灰盒背景（角色与木桩站在房间里），标题 / 选角面板走 DOM 覆盖层
 * （src/ui/flow.ts：标题 → 选角 → 切到 Town）。
 */
export class MenuScene extends Phaser.Scene {
  private room?: RoomView;
  private projection?: StageProjection;

  constructor() {
    super(SCENE_KEYS.menu);
  }

  create(): void {
    this.cameras.main.setBackgroundColor(GREY.bg);

    this.room = new RoomView(this);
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
    const spacing = Math.min(72, Math.max(56, width / 14));
    const rightX = Math.max(width - spacing * 2.6, width * 0.72);
    CHARACTER_LIST.forEach((character, index) => {
      const look = actorLookFrom(character.greybox);
      const y = 50 + (index % 2) * 34;
      this.addPlaced(rightX + index * spacing, y, (g) => drawActor(g, look, -1), 22, 7);
    });
    this.addPlaced(spacing * 1.1, 60, (g) => drawDummy(g), 20, 6);
    this.addPlaced(spacing * 2.1, 100, (g) => drawDummy(g), 20, 6);
  }

  private addPlaced(x: number, y: number, draw: (g: Phaser.GameObjects.Graphics) => void, shadowRx: number, shadowRy: number): void {
    if (!this.projection) return;
    const shadow = this.add.graphics();
    drawShadow(shadow, shadowRx, shadowRy);
    const body = this.add.container(x, 0);
    const bodyGraphics = this.add.graphics();
    draw(bodyGraphics);
    body.add(bodyGraphics);
    const shadowPlaced: Placed = { object: shadow, y, z: 0, depthOffset: -0.5 };
    const placed: Placed = { object: body, y, z: 0 };
    this.projection.add(shadowPlaced);
    this.projection.add(placed);
  }

  private layout(): void {
    this.room?.layout();
    this.projection?.apply();
  }

  private teardown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.room?.destroy();
    this.room = undefined;
    this.projection = undefined;
    setPlaytestTarget(null);
  }
}
