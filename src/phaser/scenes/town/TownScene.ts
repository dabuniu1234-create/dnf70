import Phaser from 'phaser';
import { getCharacter, isCharacterId } from '../../../data/characters';
import { setPlaytestTarget } from '../../../playtest';
import { createInputState, endStep, pressCode, readFrame, releaseAll, releaseCode } from '../../../sim';
import { flow } from '../../../ui/flow';
import { TOWN_NPCS, type TownNpc } from '../../../ui/flow-data';
import { SCENE_KEYS } from '../../config';
import { hasHeroIdleArt, hasNpcArt } from '../../assets';
import { paletteFromGreybox, skinForCharacter } from '../../pixel/actor';
import { ActorSprite, IdleActor } from '../../pixel/actor-view';
import { ActorLibrary } from '../../pixel/actor-library';
import { PixelStage } from '../../pixel/stage';
import { StageProjection, type Placed } from '../../ysort';

const LABEL_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  fontSize: '12px',
  color: '#e9edf3',
  backgroundColor: 'rgba(16,20,28,0.74)',
  padding: { x: 6, y: 3 },
};

const PROMPT_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  fontSize: '12px',
  fontStyle: 'bold',
  color: '#fff4d6',
  backgroundColor: 'rgba(26,32,46,0.92)',
  padding: { x: 8, y: 4 },
};

const TOWN_WORLD_WIDTH = 2800;
const NPC_ROW_Y = 16;
const NPC_START_X = 340;
const NPC_SPACING = 280;
const PORTAL_X = 2630;
const PORTAL_Y = 74;
const HERO_SPAWN = { x: 160, y: 84 };
const HERO_MIN_X = 60;
const HERO_MAX_X = TOWN_WORLD_WIDTH - 70;
const HERO_MIN_Y = 26;
const HERO_MAX_Y = 126;
const WALK_SPEED_X = 240;
const WALK_SPEED_Y = 135;
const NPC_INTERACT_DX = 95;
const NPC_INTERACT_DY = 88;
const PORTAL_INTERACT_DX = 115;
const PORTAL_INTERACT_DY = 90;

type NearbyTarget = { kind: 'npc'; id: string } | { kind: 'portal' };

interface NpcPlacement {
  npc: TownNpc;
  actor: IdleActor;
  x: number;
  y: number;
  zone: Phaser.GameObjects.Zone;
  label: Phaser.GameObjects.Text;
  artNpc: boolean;
}

interface PortalView {
  gfx: Phaser.GameObjects.Graphics;
  placed: Placed;
  zone: Phaser.GameObjects.Zone;
  label: Phaser.GameObjects.Text;
  hovered: boolean;
}

/** 城镇启动参数（MenuScene 选角后传入） */
interface TownLaunch {
  characterId?: unknown;
  characterName?: unknown;
}

/**
 * 城镇场景：可横向卷轴滚动的格兰之森/赫顿玛尔街道（2800px）+ 8 位 NPC 靠后墙一字排开 +
 * 右侧地下城传送阵 + 玩家 WASD 行走与 Space 交互。
 * 面板（角色 / 疲劳 / NPC 对话 / 选图）走 DOM 覆盖层 src/ui/screens/TownScreen.ts。
 */
export class TownScene extends Phaser.Scene {
  private room?: PixelStage;
  private projection?: StageProjection;
  private library?: ActorLibrary;
  private readonly npcs: NpcPlacement[] = [];
  private portal?: PortalView;
  /** 场景里的像素角色（主角 + NPC），关闭时统一销毁 */
  private readonly actors: { destroy(): void }[] = [];
  private readonly cleanups: (() => void)[] = [];
  private readonly keys = createInputState();
  private heroSprite?: ActorSprite;
  private heroPos = { ...HERO_SPAWN };
  private heroFacing: 1 | -1 = 1;
  private heroAnimMs = 0;
  private heroLabel?: Phaser.GameObjects.Text;
  private interactPrompt?: Phaser.GameObjects.Text;
  private nearbyTarget: NearbyTarget | null = null;
  private portalTimeMs = 0;
  private characterId = 'swordmaster';
  private characterName = '';

  constructor() {
    super(SCENE_KEYS.town);
  }

  create(): void {
    this.npcs.length = 0;
    this.cleanups.length = 0;
    this.portal = undefined;
    this.nearbyTarget = null;
    this.portalTimeMs = 0;
    releaseAll(this.keys);
    this.heroPos = { ...HERO_SPAWN };
    this.heroFacing = 1;
    this.heroAnimMs = 0;

    const data = (this.scene.settings.data ?? {}) as TownLaunch;
    this.characterId = isCharacterId(data.characterId) ? data.characterId : 'swordmaster';
    this.characterName = typeof data.characterName === 'string' && data.characterName ? data.characterName : (getCharacter(this.characterId)?.name ?? '');

    this.room = new PixelStage(this, 'town');
    this.projection = new StageProjection(() => this.room?.groundY ?? 0);
    this.library = new ActorLibrary(this);

    this.placeHero();
    TOWN_NPCS.forEach((npc, index) => this.placeNpc(npc, index));
    this.placePortal();
    this.interactPrompt = this.add.text(0, 0, '', PROMPT_STYLE).setOrigin(0.5, 1).setDepth(1100).setVisible(false);
    this.bindKeyboard();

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
        heroPos: { ...this.heroPos },
        scrollX: Math.round(this.cameras.main.scrollX),
        worldWidth: TOWN_WORLD_WIDTH,
        portal: { x: PORTAL_X, y: PORTAL_Y },
        nearbyTarget: this.nearbyTarget,
        fatigue: flow.state.fatigue,
        npcs: this.npcs.map((entry) => ({ id: entry.npc.id, x: entry.x, y: entry.y })),
        view: { width: this.scale.width, height: this.scale.height, groundY: this.room?.groundY ?? 0 },
      }),
      reset: () => this.scene.restart(),
      setSeed: () => {},
      step: () => {},
    });

    this.layout();
  }

  private placeHero(): void {
    if (!this.projection || !this.library) return;
    const def = getCharacter(this.characterId);
    this.heroSprite = new ActorSprite(this, this.library, skinForCharacter(this.characterId), this.projection, {
      pos: { x: this.heroPos.x, y: this.heroPos.y, z: 0 },
      facing: this.heroFacing,
    });
    this.actors.push(this.heroSprite);
    this.heroLabel = this.add.text(0, 0, this.characterName || def?.name || '', { ...LABEL_STYLE, color: '#d8bf8c' }).setOrigin(0.5, 1).setDepth(1000);
  }

  private placeNpc(npc: TownNpc, index: number): void {
    if (!this.projection || !this.library) return;
    const x = NPC_START_X + index * NPC_SPACING;
    const actor = new IdleActor(
      this,
      this.library,
      { id: `npc:${npc.id}`, palette: paletteFromGreybox(npc.palette.body, npc.palette.dark, npc.palette.accent), scale: 1 },
      this.projection,
      x,
      NPC_ROW_Y,
      -1,
    );
    this.actors.push(actor);
    const label = this.add.text(0, 0, `${npc.name} · ${npc.role}`, LABEL_STYLE).setOrigin(0.5, 1).setDepth(1000);
    const artNpc = hasNpcArt(npc.id);
    const zone = this.add
      .zone(x, 0, artNpc ? 96 : 84, artNpc ? 116 : 96)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => flow.openNpc(npc.id))
      .on('pointerover', () => label.setColor('#ffe2a8'))
      .on('pointerout', () => this.refreshTargetLabels());
    this.npcs.push({ npc, actor, x, y: NPC_ROW_Y, zone, label, artNpc });
  }

  private placePortal(): void {
    if (!this.projection) return;
    const gfx = this.add.graphics({ x: PORTAL_X, y: 0 });
    const placed: Placed = { object: gfx, y: PORTAL_Y, z: 0, depthOffset: -0.1 };
    this.projection.add(placed);
    const label = this.add.text(0, 0, '传送阵 · 地下城入口', { ...LABEL_STYLE, color: '#9fe8ff' }).setOrigin(0.5, 1).setDepth(1000);
    const zone = this.add
      .zone(PORTAL_X, 0, 120, 150)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => flow.openDungeonList())
      .on('pointerover', () => {
        if (this.portal) this.portal.hovered = true;
        this.refreshTargetLabels();
      })
      .on('pointerout', () => {
        if (this.portal) this.portal.hovered = false;
        this.refreshTargetLabels();
      });
    this.portal = { gfx, placed, zone, label, hovered: false };
    this.drawPortal(0, false);
  }

  private drawPortal(timeMs: number, active: boolean): void {
    const portal = this.portal;
    if (!portal || !this.room) return;
    const g = portal.gfx;
    const t = timeMs * 0.003;
    // gfx 的世界位置由 StageProjection.apply() 固定到 (PORTAL_X, groundY + PORTAL_Y)，内部以脚底 (0, 0) 为原点绘制
    portal.placed.y = PORTAL_Y;
    g.clear();

    const pulse = 0.78 + 0.22 * Math.sin(t * 1.4);
    const boost = active || portal.hovered ? 1.18 : 1;

    // 地面魔法阵椭圆 + 外环符文点
    g.fillStyle(0x162442, 0.72).fillEllipse(0, 2, 118, 34);
    g.lineStyle(2, 0x5ce1ff, 0.65 * pulse * Math.min(1.2, boost)).strokeEllipse(0, 2, 114, 32);
    g.lineStyle(1.5, 0xa87cff, 0.72 * pulse).strokeEllipse(0, 2, 84, 22);
    for (let i = 0; i < 8; i++) {
      const angle = t * 0.75 + (i * Math.PI) / 4;
      const rx = Math.cos(angle) * 48;
      const ry = 2 + Math.sin(angle) * 12;
      g.fillStyle(i % 2 === 0 ? 0x9fe8ff : 0xf4d896, 0.85 * pulse).fillRect(Math.round(rx) - 2, Math.round(ry) - 2, 4, 4);
    }

    // 石质拱门底座与两侧符文石柱
    g.fillStyle(0x283044, 0.96).fillRect(-44, -18, 12, 20).fillRect(32, -18, 12, 20);
    g.lineStyle(1.5, 0xd8bf8c, 0.7).strokeRect(-44, -18, 12, 20).strokeRect(32, -18, 12, 20);

    // 竖直时空漩涡光柱与双层能量环
    const centerY = -56;
    g.fillStyle(0x22467a, 0.42 * pulse).fillEllipse(0, centerY, 64 * boost, 102);
    g.fillStyle(0x52c4ff, 0.28 * pulse * boost).fillEllipse(0, centerY, 44, 82);
    g.fillStyle(0xd8b4ff, 0.24 * pulse).fillEllipse(Math.sin(t * 1.8) * 3, centerY, 22, 60);
    g.lineStyle(2, 0x9fe8ff, 0.78 * pulse).strokeEllipse(0, centerY, 54, 92);
    g.lineStyle(1.5, 0xffe2a8, active || portal.hovered ? 0.9 : 0.45).strokeEllipse(0, centerY, 62 * boost, 100);

    // 上升光点
    for (let i = 0; i < 6; i++) {
      const phase = ((timeMs * 0.00055 + i / 6) % 1);
      const mx = Math.sin(t * 1.3 + i * 1.9) * 20;
      const my = -10 - phase * 92;
      const alpha = (1 - Math.abs(phase - 0.5) * 2) * 0.9;
      g.fillStyle(i % 2 === 0 ? 0xcff6ff : 0xffe2a8, alpha).fillRect(Math.round(mx) - 1, Math.round(my) - 2, 3, 4);
    }
  }

  private bindKeyboard(): void {
    const keyboard = this.input.keyboard;
    if (keyboard) {
      const onKeyDown = (event: KeyboardEvent): void => {
        if (flow.currentScreen !== 'town' || flow.currentPanel !== null || flow.isTownModalOpen) return;
        if (event.code === 'Space' && !event.repeat && this.nearbyTarget) {
          event.preventDefault();
          releaseAll(this.keys);
          if (this.nearbyTarget.kind === 'npc') flow.openNpc(this.nearbyTarget.id);
          else flow.openDungeonList();
          return;
        }
        pressCode(this.keys, event.code, flow.keybindsFor(this.characterId));
      };
      const onKeyUp = (event: KeyboardEvent): void => {
        releaseCode(this.keys, event.code);
      };
      keyboard.on('keydown', onKeyDown);
      keyboard.on('keyup', onKeyUp);
      this.cleanups.push(() => {
        keyboard.off('keydown', onKeyDown);
        keyboard.off('keyup', onKeyUp);
      });
    }
    const onBlur = (): void => releaseAll(this.keys);
    this.game.events.on(Phaser.Core.Events.BLUR, onBlur);
    this.cleanups.push(() => {
      this.game.events.off(Phaser.Core.Events.BLUR, onBlur);
    });
  }

  override update(_time: number, delta: number): void {
    if (!this.heroSprite || !this.room) return;
    if (flow.currentScreen !== 'town' || flow.currentPanel !== null || flow.isTownModalOpen) {
      releaseAll(this.keys);
    }

    const frame = readFrame(this.keys);
    const dt = Math.min(delta, 50) / 1000;
    const moving = frame.moveX !== 0 || frame.moveY !== 0;

    if (moving) {
      this.heroPos.x = Phaser.Math.Clamp(this.heroPos.x + frame.moveX * WALK_SPEED_X * dt, HERO_MIN_X, HERO_MAX_X);
      this.heroPos.y = Phaser.Math.Clamp(this.heroPos.y + frame.moveY * WALK_SPEED_Y * dt, HERO_MIN_Y, HERO_MAX_Y);
      if (frame.moveX !== 0) this.heroFacing = frame.moveX;
    }
    endStep(this.keys);

    this.heroAnimMs += delta;
    this.portalTimeMs += delta;
    this.heroSprite.body.setFlipX(this.heroFacing === -1);
    if (moving) {
      this.heroSprite.setFrame('move', Math.floor(this.heroAnimMs / 100) % 4);
    } else {
      this.heroSprite.setFrame('idle', Math.floor(this.heroAnimMs / 180) % 4);
    }
    this.syncHeroPlacement();

    const cam = this.cameras.main;
    const targetScrollX = this.targetScrollXFor(this.heroPos.x);
    cam.scrollX += (targetScrollX - cam.scrollX) * (1 - Math.exp(-10 * dt));
    if (Math.abs(targetScrollX - cam.scrollX) < 0.5) cam.scrollX = targetScrollX;
    this.room.sync(cam.scrollX, delta);

    this.updateNearbyTarget();
    this.drawPortal(this.portalTimeMs, this.nearbyTarget?.kind === 'portal');
  }

  private targetScrollXFor(heroX: number): number {
    const maxScroll = Math.max(0, TOWN_WORLD_WIDTH - this.scale.width);
    return Phaser.Math.Clamp(heroX - this.scale.width * 0.45, 0, maxScroll);
  }

  private findNearbyTarget(): NearbyTarget | null {
    const portalDx = Math.abs(this.heroPos.x - PORTAL_X);
    const portalDy = Math.abs(this.heroPos.y - PORTAL_Y);
    let bestNpc: { entry: NpcPlacement; dist: number } | null = null;
    for (const entry of this.npcs) {
      const dx = Math.abs(this.heroPos.x - entry.x);
      const dy = Math.abs(this.heroPos.y - entry.y);
      if (dx <= NPC_INTERACT_DX && dy <= NPC_INTERACT_DY) {
        const dist = dx + dy * 0.5;
        if (!bestNpc || dist < bestNpc.dist) bestNpc = { entry, dist };
      }
    }
    if (portalDx <= PORTAL_INTERACT_DX && portalDy <= PORTAL_INTERACT_DY) {
      const portalDist = portalDx + portalDy * 0.5;
      if (!bestNpc || portalDist <= bestNpc.dist) return { kind: 'portal' };
    }
    return bestNpc ? { kind: 'npc', id: bestNpc.entry.npc.id } : null;
  }

  private updateNearbyTarget(): void {
    const next = this.findNearbyTarget();
    const prevKey = this.nearbyTarget ? (this.nearbyTarget.kind === 'portal' ? 'portal' : this.nearbyTarget.id) : '';
    const nextKey = next ? (next.kind === 'portal' ? 'portal' : next.id) : '';
    this.nearbyTarget = next;
    if (prevKey !== nextKey) this.refreshTargetLabels();

    if (!this.interactPrompt || !this.room) return;
    if (!next || flow.isTownModalOpen || flow.currentPanel !== null) {
      this.interactPrompt.setVisible(false);
      return;
    }
    const bob = Math.round(Math.sin(this.portalTimeMs * 0.006) * 2);
    if (next.kind === 'portal') {
      this.interactPrompt
        .setText('[Space] 进入地下城')
        .setPosition(PORTAL_X, this.room.groundY + PORTAL_Y - 144 + bob)
        .setVisible(true);
      return;
    }
    const npcEntry = this.npcs.find((n) => n.npc.id === next.id);
    if (npcEntry) {
      this.interactPrompt
        .setText(`[Space] 与 ${npcEntry.npc.name} 对话`)
        .setPosition(npcEntry.x, this.room.groundY + npcEntry.y - (npcEntry.artNpc ? 130 : 100) + bob)
        .setVisible(true);
    }
  }

  private refreshTargetLabels(): void {
    const activeNpcId = this.nearbyTarget?.kind === 'npc' ? this.nearbyTarget.id : '';
    for (const entry of this.npcs) {
      entry.label.setColor(entry.npc.id === activeNpcId ? '#ffe2a8' : '#e9edf3');
    }
    if (this.portal) {
      const portalActive = this.portal.hovered || this.nearbyTarget?.kind === 'portal';
      this.portal.label.setColor(portalActive ? '#fff4d6' : '#9fe8ff');
    }
  }

  private syncHeroPlacement(): void {
    if (!this.heroSprite || !this.room) return;
    const hx = Math.round(this.heroPos.x);
    const hy = Math.round(this.heroPos.y);
    this.heroSprite.placeAt(hx, hy, 0);
    const heroLabelOffset = this.characterId === 'swordmaster' || hasHeroIdleArt(this.characterId) ? 104 : 74;
    this.heroLabel?.setPosition(hx, this.room.groundY + hy - heroLabelOffset);
  }

  private layout(): void {
    this.room?.layout();
    const height = this.scale.height;
    const groundY = this.room?.groundY ?? 0;

    this.npcs.forEach((entry, index) => {
      entry.x = NPC_START_X + index * NPC_SPACING;
      entry.y = NPC_ROW_Y;
      entry.actor.placeAt(entry.x, entry.y, 0);
      entry.zone.setPosition(entry.x, groundY + entry.y - (entry.artNpc ? 52 : 32));
      entry.label.setPosition(entry.x, groundY + entry.y - (entry.artNpc ? 104 : 74));
    });

    if (this.portal) {
      this.portal.zone.setPosition(PORTAL_X, groundY + PORTAL_Y - 56);
      this.portal.label.setPosition(PORTAL_X, groundY + PORTAL_Y - 118);
      this.drawPortal(this.portalTimeMs, this.nearbyTarget?.kind === 'portal');
    }

    this.heroPos.x = Phaser.Math.Clamp(this.heroPos.x, HERO_MIN_X, HERO_MAX_X);
    this.heroPos.y = Phaser.Math.Clamp(this.heroPos.y, HERO_MIN_Y, HERO_MAX_Y);
    this.syncHeroPlacement();

    const cam = this.cameras.main;
    cam.setBounds(0, 0, TOWN_WORLD_WIDTH, height);
    cam.scrollX = this.targetScrollXFor(this.heroPos.x);
    this.room?.sync(cam.scrollX, 0);

    this.updateNearbyTarget();
    this.projection?.apply();
  }

  private teardown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    releaseAll(this.keys);
    for (const actor of this.actors.splice(0)) actor.destroy();
    this.heroSprite = undefined;
    this.library = undefined;
    this.portal?.gfx.destroy();
    this.portal?.zone.destroy();
    this.portal?.label.destroy();
    this.portal = undefined;
    this.interactPrompt?.destroy();
    this.interactPrompt = undefined;
    this.room?.destroy();
    this.room = undefined;
    this.projection = undefined;
    this.heroLabel = undefined;
    this.npcs.length = 0;
    setPlaytestTarget(null);
  }
}
