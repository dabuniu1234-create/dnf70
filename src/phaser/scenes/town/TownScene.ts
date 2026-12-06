import Phaser from 'phaser';
import { getCharacter, isCharacterId } from '../../../data/characters';
import { setPlaytestTarget } from '../../../playtest';
import { flow } from '../../../ui/flow';
import { TOWN_NPCS, type TownNpc } from '../../../ui/flow-data';
import { SCENE_KEYS } from '../../config';
import { actorLookFrom, drawActor, drawShadow, type ActorLook } from '../../greybox';
import { PixelStage } from '../../pixel/stage';
import { StageProjection } from '../../ysort';

const LABEL_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  fontSize: '12px',
  color: '#e9edf3',
  backgroundColor: 'rgba(16,20,28,0.72)',
  padding: { x: 6, y: 3 },
};

interface NpcPlacement {
  npc: TownNpc;
  x: number;
  y: number;
  zone: Phaser.GameObjects.Zone;
  label: Phaser.GameObjects.Text;
}

/** 城镇启动参数（MenuScene 选角后传入） */
interface TownLaunch {
  characterId?: unknown;
  characterName?: unknown;
}

/**
 * 城镇场景：像素街道（店面 / 雨棚 / 灯笼）+ 三个 NPC（赛丽亚 / 凯丽 / 克伦特）+ 玩家角色。
 * 面板（角色 / 疲劳 / NPC 入口 / 选图）走 DOM 覆盖层 src/ui/screens/TownScreen.ts；
 * 这里只画世界、给 NPC 挂可点击区域（点到方块 = 点到 dock 按钮）。
 */
export class TownScene extends Phaser.Scene {
  private room?: PixelStage;
  private projection?: StageProjection;
  private readonly npcs: NpcPlacement[] = [];
  private heroLabel?: Phaser.GameObjects.Text;
  private characterId = 'swordmaster';
  private characterName = '';

  constructor() {
    super(SCENE_KEYS.town);
  }

  create(): void {
    this.npcs.length = 0;
    const data = (this.scene.settings.data ?? {}) as TownLaunch;
    this.characterId = isCharacterId(data.characterId) ? data.characterId : 'swordmaster';
    this.characterName = typeof data.characterName === 'string' && data.characterName ? data.characterName : (getCharacter(this.characterId)?.name ?? '');

    this.room = new PixelStage(this, 'town');
    this.projection = new StageProjection(() => this.room?.groundY ?? 0);

    this.placeHero();
    TOWN_NPCS.forEach((npc, index) => this.placeNpc(npc, 400 + index * 240, 60 + (index % 2) * 40));

    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);

    flow.attach({ start: (key, data) => this.scene.start(key, data) });
    flow.showTown();

    setPlaytestTarget({
      snapshot: () => ({
        scene: 'town',
        screen: flow.currentScreen,
        characterId: this.characterId,
        characterName: this.characterName,
        fatigue: flow.state.fatigue,
        npcs: TOWN_NPCS.map((npc) => npc.id),
        view: { width: this.scale.width, height: this.scale.height, groundY: this.room?.groundY ?? 0 },
      }),
      reset: () => this.scene.restart(),
      setSeed: () => {},
      step: () => {},
    });

    this.layout();
  }

  private placeHero(): void {
    if (!this.projection) return;
    const def = getCharacter(this.characterId);
    const look: ActorLook = def ? actorLookFrom(def.greybox) : { width: 32, height: 64, body: 0x9ad7ff, dark: 0x3d6f94, accent: 0xd8bf8c };
    this.addPlaced(180, 80, (g) => drawActor(g, look, 1), 22, 7);
    this.heroLabel = this.add.text(0, 0, this.characterName || def?.name || '', { ...LABEL_STYLE, color: '#d8bf8c' }).setOrigin(0.5, 1).setDepth(1000);
  }

  private placeNpc(npc: TownNpc, x: number, y: number): void {
    if (!this.projection) return;
    const look: ActorLook = { width: 32, height: 64, body: npc.palette.body, dark: npc.palette.dark, accent: npc.palette.accent };
    this.addPlaced(x, y, (g) => drawActor(g, look, -1), 22, 7);
    const label = this.add.text(0, 0, `${npc.name} · ${npc.role}`, LABEL_STYLE).setOrigin(0.5, 1).setDepth(1000);
    const zone = this.add
      .zone(x, 0, 84, 96)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => flow.openNpc(npc.id))
      .on('pointerover', () => label.setColor('#d8bf8c'))
      .on('pointerout', () => label.setColor('#e9edf3'));
    this.npcs.push({ npc, x, y, zone, label });
  }

  private addPlaced(x: number, y: number, draw: (g: Phaser.GameObjects.Graphics) => void, shadowRx: number, shadowRy: number): void {
    if (!this.projection) return;
    const shadow = this.add.graphics();
    drawShadow(shadow, shadowRx, shadowRy);
    const body = this.add.container(x, 0);
    const bodyGraphics = this.add.graphics();
    draw(bodyGraphics);
    body.add(bodyGraphics);
    this.projection.add({ object: shadow, y, z: 0, depthOffset: -0.5 });
    this.projection.add({ object: body, y, z: 0 });
  }

  private layout(): void {
    this.room?.layout();
    const groundY = this.room?.groundY ?? 0;
    for (const entry of this.npcs) {
      entry.zone.setPosition(entry.x, groundY + entry.y - 32);
      entry.label.setPosition(entry.x, groundY + entry.y - 74);
    }
    this.heroLabel?.setPosition(180, groundY + 80 - 74);
    this.projection?.apply();
  }

  private teardown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.room?.destroy();
    this.room = undefined;
    this.projection = undefined;
    this.heroLabel = undefined;
    this.npcs.length = 0;
    setPlaytestTarget(null);
  }
}
