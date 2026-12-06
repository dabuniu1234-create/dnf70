import Phaser from 'phaser';
import { CHARACTER_LIST } from '../../data/characters';
import { setPlaytestTarget } from '../../playtest';
import { DEFAULT_HINTS } from '../../ui/overlay';
import { showMenu } from '../../ui/menu';
import { getUiRoot } from '../../ui/dom';
import { SCENE_KEYS } from '../config';
import { GREY, drawActor, drawDummy, drawShadow, actorLookFrom } from '../greybox';
import { RoomView } from '../room';
import { StageProjection, type Placed } from '../ysort';

/**
 * 主菜单：Phaser 只画灰盒背景（角色站在房间里），文字面板走 DOM 覆盖层。
 */
export class MenuScene extends Phaser.Scene {
  private room?: RoomView;
  private projection?: StageProjection;
  private disposeMenu?: () => void;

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

    setPlaytestTarget({
      snapshot: () => ({ scene: 'menu' }),
      reset: () => this.scene.restart(),
      setSeed: () => {},
      step: () => {},
    });

    this.disposeMenu = showMenu(getUiRoot(), {
      kicker: '灰盒原型 · 第一期',
      title: 'DNF70 风格横版动作',
      subtitle: 'Phaser 3 + TypeScript · 原创灰盒占位 · 不含任何官方素材',
      startLabel: '进入地下城',
      controls: DEFAULT_HINTS.map((hint) => ({ keys: hint.keys, label: hint.label })),
      onStart: () => this.scene.start(SCENE_KEYS.game),
    });
    this.layout();
  }

  /** 三个职业并排站在房间里，展示 2.5D 排序与配色 */
  private placeActors(): void {
    if (!this.projection) return;
    const centerY = 70;
    CHARACTER_LIST.forEach((character, index) => {
      const look = actorLookFrom(character.greybox);
      const x = 620 + index * 140;
      const y = centerY + (index - 1) * 18;
      this.addPlaced(x, y, 0, (g) => drawActor(g, look, 1), 22, 7);
    });
    this.addPlaced(1100, 40, 0, (g) => drawDummy(g), 20, 6);
    this.addPlaced(1180, 110, 0, (g) => drawDummy(g), 20, 6);
  }

  private addPlaced(x: number, y: number, z: number, draw: (g: Phaser.GameObjects.Graphics) => void, shadowRx: number, shadowRy: number): void {
    if (!this.projection) return;
    const shadow = this.add.graphics();
    drawShadow(shadow, shadowRx, shadowRy);
    const body = this.add.container(x, 0);
    const bodyGraphics = this.add.graphics();
    draw(bodyGraphics);
    body.add(bodyGraphics);
    const placed: Placed = { object: body, y, z };
    const shadowPlaced: Placed = { object: shadow, y, z: 0, depthOffset: -0.5 };
    this.projection.add(shadowPlaced);
    this.projection.add(placed);
  }

  private layout(): void {
    this.room?.layout();
    this.projection?.apply();
  }

  private teardown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.disposeMenu?.();
    this.disposeMenu = undefined;
    this.room?.destroy();
    this.room = undefined;
    this.projection = undefined;
    setPlaytestTarget(null);
  }
}
