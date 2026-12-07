import Phaser from 'phaser';
import { getCharacter, isCharacterId } from '../../../data/characters';
import { setPlaytestTarget } from '../../../playtest';
import { flow } from '../../../ui/flow';
import { TOWN_NPCS, type TownNpc } from '../../../ui/flow-data';
import { SCENE_KEYS } from '../../config';
import { hasNpcArt } from '../../assets';
import { paletteFromGreybox, skinForCharacter } from '../../pixel/actor';
import { IdleActor } from '../../pixel/actor-view';
import { ActorLibrary } from '../../pixel/actor-library';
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
  /** 场景里的像素角色（主角 + NPC），关闭时统一销毁 */
  private readonly actors: { destroy(): void }[] = [];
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
    this.actors.push(new IdleActor(this, new ActorLibrary(this), skinForCharacter(this.characterId), this.projection, 180, 80, 1));
    this.heroLabel = this.add.text(0, 0, this.characterName || def?.name || '', { ...LABEL_STYLE, color: '#d8bf8c' }).setOrigin(0.5, 1).setDepth(1000);
  }

  private placeNpc(npc: TownNpc, x: number, y: number): void {
    if (!this.projection) return;
    // NPC 用各自的三色拼人形（无武器），面朝左看着主角
    this.actors.push(
      new IdleActor(
        this,
        new ActorLibrary(this),
        { id: `npc:${npc.id}`, palette: paletteFromGreybox(npc.palette.body, npc.palette.dark, npc.palette.accent), scale: 1 },
        this.projection,
        x,
        y,
        -1,
      ),
    );
    const label = this.add.text(0, 0, `${npc.name} · ${npc.role}`, LABEL_STYLE).setOrigin(0.5, 1).setDepth(1000);
    const artNpc = hasNpcArt(npc.id);
    const zone = this.add
      .zone(x, 0, artNpc ? 96 : 84, artNpc ? 116 : 96)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => flow.openNpc(npc.id))
      .on('pointerover', () => label.setColor('#d8bf8c'))
      .on('pointerout', () => label.setColor('#e9edf3'));
    this.npcs.push({ npc, x, y, zone, label });
  }

  private layout(): void {
    this.room?.layout();
    const groundY = this.room?.groundY ?? 0;
    for (const entry of this.npcs) {
      const artNpc = hasNpcArt(entry.npc.id);
      entry.zone.setPosition(entry.x, groundY + entry.y - (artNpc ? 52 : 32));
      entry.label.setPosition(entry.x, groundY + entry.y - (artNpc ? 104 : 74));
    }
    const heroLabelOffset = this.characterId === 'swordmaster' ? 104 : 74;
    this.heroLabel?.setPosition(180, groundY + 80 - heroLabelOffset);
    this.projection?.apply();
  }

  private teardown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    for (const actor of this.actors.splice(0)) actor.destroy();
    this.room?.destroy();
    this.room = undefined;
    this.projection = undefined;
    this.heroLabel = undefined;
    this.npcs.length = 0;
    setPlaytestTarget(null);
  }
}
