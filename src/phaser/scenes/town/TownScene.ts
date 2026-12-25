import Phaser from 'phaser';
import { getCharacter, isCharacterId } from '../../../data/characters';
import type { NpcQuestMarker } from '../../../data/quests';
import { setPlaytestTarget } from '../../../playtest';
import {
  createGaitTracker,
  createInputState,
  effectiveMoveX,
  endStep,
  pressAction,
  pressCode,
  readFrame,
  releaseAction,
  releaseAll,
  releaseCode,
  resetGaitTracker,
  stepGait,
} from '../../../sim';
import { flow } from '../../../ui/flow';
import { TOWN_NPCS, townFacilityLabel, type TownNpc } from '../../../ui/flow-data';
import { SCENE_KEYS } from '../../config';
import { GATE_BASE_KEY, TOWN_GATE, TOWN_PORTAL_KEY, hasHeroIdleArt, hasNpcArt } from '../../assets';
import { paletteFromGreybox, skinForCharacter } from '../../pixel/actor';
import { HeroAppearanceOverlay } from '../../pixel/actor-appearance';
import { ActorSprite, IdleActor } from '../../pixel/actor-view';
import { ActorLibrary } from '../../pixel/actor-library';
import { applyGameplayZoom, edgePushScrollX, PixelStage, textResolutionFor, TOWN_STAGE } from '../../pixel/stage';
import { queueTownArt, trackSceneLoading } from '../../scene-assets';
import { StageProjection, type Placed } from '../../ysort';

const UI_FONT_FAMILY = '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';

const LABEL_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: UI_FONT_FAMILY,
  fontSize: '12px',
  fontStyle: 'bold',
  color: '#e9edf3',
  backgroundColor: 'rgba(14,18,26,0.84)',
  padding: { x: 7, y: 3 },
};

/** 站街台词与全局 UI/名牌统一无衬线字体，暖象牙气泡配深色文字与下方深色名牌明显区分。 */
const BARK_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: UI_FONT_FAMILY,
  fontSize: '13px',
  fontStyle: 'bold',
  color: '#2b1c14',
  padding: { x: 12, y: 7 },
  lineSpacing: 3,
  wordWrap: { width: 220, useAdvancedWrap: true },
};
const BARK_BG = 0xfdf5e2;
const BARK_BORDER = 0x3b2618;
const BARK_INNER_GOLD = 0xdcb46c;
/** 站街台词节奏（npc-dialogue-spec §1）：每 6–10 秒随机一句、显示 3.2 秒后渐隐 */
const BARK_MIN_MS = 6000;
const BARK_MAX_MS = 10000;
const BARK_SHOW_MS = 3200;
const BARK_FADE_MS = 600;
/** NPC 离视口左右边缘不到这个距离才算「在视口里」（名牌 / 气泡比 NPC 身位宽） */
const BARK_VIEW_MARGIN = 160;
/** 气泡尖端与名牌之间的留白。 */
const NPC_LABEL_CLEARANCE = 14;
const BARK_TAIL_HEIGHT = 7;

const TOWN_WORLD_WIDTH = 3100;
const NPC_ROW_Y = 16;
const NPC_START_X = 340;
const NPC_SPACING = 280;
const PORTAL_X = 2990;
const PORTAL_Y = 112;
const HERO_SPAWN = { x: 160, y: 112 };
const HERO_MIN_X = 60;
const HERO_MAX_X = TOWN_WORLD_WIDTH - 70;
const HERO_MIN_Y = 18;
const HERO_FALLBACK_MAX_Y = 204;
const WALK_SPEED_X = 165;
const RUN_SPEED_X = 295;
const WALK_SPEED_Y = 120;
const RUN_SPEED_Y = 165;
const NPC_INTERACT_DX = 95;
const NPC_INTERACT_DY = 88;
const PORTAL_INTERACT_DX = 130;
const PORTAL_INTERACT_DY = 92;

type NearbyTarget = { kind: 'npc'; id: string } | { kind: 'portal' };

/** 站街气泡状态（每个 NPC 独立计时；纯视觉随机，不走种子 Rng） */
interface BarkState {
  gfx: Phaser.GameObjects.Graphics;
  text: Phaser.GameObjects.Text;
  /** 距下一句台词的毫秒数（只在 NPC 于视口内、且玩家不在交互范围时递减） */
  countdown: number;
  /** 当前这句还剩多少毫秒开始渐隐 */
  showLeft: number;
  /** 渐隐进度 1 → 0 */
  fade: number;
  /** 上一句（避免连续重复） */
  last: string;
  /** 正在显示的台词（null = 没显示；试玩桥快照用） */
  current: string | null;
}

interface NpcPlacement {
  npc: TownNpc;
  actor: IdleActor;
  x: number;
  y: number;
  zone: Phaser.GameObjects.Zone;
  label: Phaser.GameObjects.Text;
  artNpc: boolean;
  bark: BarkState;
  questBadge: {
    gfx: Phaser.GameObjects.Graphics;
    text: Phaser.GameObjects.Text;
    kind: NpcQuestMarker;
  };
}

interface PortalView {
  groundGfx: Phaser.GameObjects.Graphics;
  groundPlaced: Placed;
  base?: Phaser.GameObjects.Image;
  sprite?: Phaser.GameObjects.Image;
  spritePlaced?: Placed;
  fxGfx: Phaser.GameObjects.Graphics;
  fxPlaced: Placed;
  zone: Phaser.GameObjects.Zone;
  hovered: boolean;
}

/** 城镇启动参数（MenuScene 选角后传入） */
interface TownLaunch {
  characterId?: unknown;
  modelId?: unknown;
  characterName?: unknown;
}

/**
 * 城镇场景：可横向卷轴滚动的铁匠街和集市街（3100px）+ 8 位 NPC 沿街排开 +
 * 右侧地下城传送阵 + 玩家 WASD 行走与 Space 交互 + NPC 站街气泡（每 6–10 秒随机一句 barks）。
 * 面板（角色 / 疲劳 / NPC 对话 / 选图）走 DOM 覆盖层 src/ui/screens/TownScreen.ts；
 * Space 走近 NPC → flow.openNpcDialog(id)，对话和手动面板锁定移动，传送阵自动选图时允许走出。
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
  private readonly heroGait = createGaitTracker();
  private heroSprite?: ActorSprite;
  private heroAppearance?: HeroAppearanceOverlay;
  private heroPos = { ...HERO_SPAWN };
  private heroFacing: 1 | -1 = 1;
  private heroAnimMs = 0;
  private heroLabel?: Phaser.GameObjects.Text;
  private npcPrompt?: Phaser.GameObjects.Graphics;
  private nearbyTarget: NearbyTarget | null = null;
  private portalTimeMs = 0;
  private characterId = 'swordmaster';
  private modelId = 'swordmaster';
  private characterName = '';

  constructor() {
    super(SCENE_KEYS.town);
  }

  preload(): void {
    const data = (this.scene.settings.data ?? {}) as TownLaunch;
    this.characterId = isCharacterId(data.characterId) ? data.characterId : 'swordmaster';
    this.modelId = typeof data.modelId === 'string' && data.modelId ? data.modelId : this.characterId;
    this.characterName = typeof data.characterName === 'string' && data.characterName ? data.characterName : (getCharacter(this.characterId)?.name ?? '');
    queueTownArt(this, this.modelId);
    trackSceneLoading(this, '正在加载城镇…');
  }

  create(): void {
    this.npcs.length = 0;
    this.cleanups.length = 0;
    this.portal = undefined;
    this.nearbyTarget = null;
    this.portalTimeMs = 0;
    releaseAll(this.keys);
    resetGaitTracker(this.heroGait);
    this.heroPos = { ...HERO_SPAWN };
    this.heroFacing = 1;
    this.heroAnimMs = 0;

    applyGameplayZoom(this);
    this.room = new PixelStage(this, 'town', TOWN_STAGE);
    this.projection = new StageProjection(() => this.room?.groundY ?? 0);
    this.library = new ActorLibrary(this);

    this.placeHero();
    TOWN_NPCS.forEach((npc, index) => this.placeNpc(npc, index));
    this.placePortal();
    this.npcPrompt = this.createNpcPrompt();
    this.bindKeyboard();

    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);

    flow.attach({
      start: (key, data) => this.scene.start(key, data),
      townMovement: {
        press: (action) => pressAction(this.keys, action),
        release: (action) => releaseAction(this.keys, action),
      },
    });
    flow.showTown();

    setPlaytestTarget({
      snapshot: () => ({
        scene: 'town',
        screen: flow.currentScreen,
        characterId: this.characterId,
        characterName: this.characterName,
        heroPos: { ...this.heroPos },
        gait: this.heroGait.gait,
        scrollX: Math.round(this.cameras.main.scrollX),
        worldWidth: TOWN_WORLD_WIDTH,
        portal: { x: PORTAL_X, y: PORTAL_Y },
        nearbyTarget: this.nearbyTarget,
        fatigue: flow.state.fatigue,
        appearanceKey: flow.appearanceFor(this.characterId as never).cacheKey,
        /** bark = 该 NPC 此刻正在显示的站街台词（null = 没显示） */
        npcs: this.npcs.map((entry) => ({ id: entry.npc.id, x: entry.x, y: entry.y, bark: entry.bark.current, questMarker: entry.questBadge.kind })),
        view: { width: this.scale.width, height: this.scale.height, zoom: this.cameras.main.zoom, groundY: this.room?.groundY ?? 0 },
      }),
      reset: () => this.scene.restart(),
      // 城镇里的规则随机只有 NPC 强化 / 增幅（在流程层）：种子交给 flow，同种子可复现
      setSeed: (seed: number) => flow.seedRng(seed),
      step: () => {},
    });

    this.layout();
  }

  private placeHero(): void {
    if (!this.projection || !this.library) return;
    const def = getCharacter(this.characterId);
    this.heroSprite = new ActorSprite(this, this.library, skinForCharacter(this.characterId, this.modelId), this.projection, {
      pos: { x: this.heroPos.x, y: this.heroPos.y, z: 0 },
      facing: this.heroFacing,
    });
    this.actors.push(this.heroSprite);
    this.heroAppearance = new HeroAppearanceOverlay(this, this.heroSprite, this.projection, this.heroPos);
    this.heroLabel = this.add.text(0, 0, this.characterName || def?.name || '', {
      resolution: textResolutionFor(this),
      fontFamily: UI_FONT_FAMILY,
      fontSize: '13px',
      fontStyle: 'bold',
      color: '#ffe8a8',
      stroke: '#160d08',
      strokeThickness: 4,
      padding: { x: 4, y: 2 },
      shadow: { offsetX: 0, offsetY: 2, color: '#000000', blur: 4, fill: true, stroke: true },
    }).setOrigin(0.5, 1).setDepth(1000);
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
    // 城镇的暖色环境光从上方落下，脚底影子贴近石板。
    actor.body.setTint(0xfff5e8, 0xfff5e8, 0xebe0d4, 0xebe0d4);
    actor.shadow
      .setScale(actor.shadow.scaleX * 0.88, actor.shadow.scaleY * 0.7)
      .setAlpha(0.55);
    this.actors.push(actor);
    const facilityLabel = townFacilityLabel(npc);
    const resolution = textResolutionFor(this);
    const label = this.add.text(0, 0, facilityLabel ?? `${npc.name} · ${npc.role}`, { ...LABEL_STYLE, resolution }).setOrigin(0.5, 1).setDepth(1000);
    const artNpc = hasNpcArt(npc.id);
    const zone = this.add
      .zone(x, 0, artNpc ? 96 : 84, artNpc ? 116 : 96)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => flow.openNpcDialog(npc.id))
      .on('pointerover', () => label.setColor('#ffe2a8'))
      .on('pointerout', () => this.refreshTargetLabels());
    // 站街气泡：文字 + 圆角底（Graphics），压在名牌上方；初始倒计时按 NPC 错开（6–10 秒内均匀散开）
    const gfx = this.add.graphics().setDepth(1001).setVisible(false);
    const text = this.add.text(0, 0, '', { ...BARK_STYLE, resolution }).setOrigin(0.5, 1).setDepth(1002).setVisible(false);
    // 头顶任务角标（黄色 ! / 黄色 ? / 进行中银灰 ?）
    const qGfx = this.add.graphics().setDepth(1004).setVisible(false);
    const qText = this.add
      .text(0, 0, '', {
        resolution,
        fontFamily: UI_FONT_FAMILY,
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#231606',
      })
      .setOrigin(0.5, 0.5)
      .setDepth(1005)
      .setVisible(false);
    const countdown = BARK_MIN_MS + ((index * 437) % (BARK_MAX_MS - BARK_MIN_MS)) + Math.random() * 600;
    this.npcs.push({
      npc,
      actor,
      x,
      y: NPC_ROW_Y,
      zone,
      label,
      artNpc,
      bark: { gfx, text, countdown, showLeft: 0, fade: 0, last: '', current: null },
      questBadge: { gfx: qGfx, text: qText, kind: null },
    });
  }

  private placePortal(): void {
    if (!this.projection) return;
    const groundGfx = this.add.graphics({ x: PORTAL_X, y: 0 });
    const groundPlaced: Placed = { object: groundGfx, y: PORTAL_Y, z: 0, depthOffset: -150 };
    this.projection.add(groundPlaced);

    const base = this.textures.exists(GATE_BASE_KEY)
      ? this.add.image(PORTAL_X, 0, GATE_BASE_KEY).setOrigin(0.5, 0.52).setDisplaySize(162, 80)
      : undefined;
    if (base) this.projection.add({ object: base, y: PORTAL_Y, z: 0, depthOffset: -149.5 });
    let sprite: Phaser.GameObjects.Image | undefined;
    let spritePlaced: Placed | undefined;
    if (this.textures.exists(TOWN_PORTAL_KEY)) {
      sprite = this.add.image(PORTAL_X, 0, TOWN_PORTAL_KEY).setOrigin(0.5).setDisplaySize(129, 33);
      spritePlaced = { object: sprite, y: PORTAL_Y, z: 0, depthOffset: -149 };
      this.projection.add(spritePlaced);
    }

    const fxGfx = this.add.graphics({ x: PORTAL_X, y: 0 });
    const fxPlaced: Placed = { object: fxGfx, y: PORTAL_Y, z: 0, depthOffset: 0.15 };
    this.projection.add(fxPlaced);

    const zone = this.add
      .zone(PORTAL_X, 0, 164, 198)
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
    this.portal = { groundGfx, groundPlaced, sprite, spritePlaced, fxGfx, fxPlaced, zone, base, hovered: false };
    this.drawPortal(0, false);
  }

  private createNpcPrompt(): Phaser.GameObjects.Graphics {
    const prompt = this.add.graphics().setDepth(5100).setVisible(false);
    const outline = [
      { x: -16, y: -20 }, { x: -12, y: -24 }, { x: 12, y: -24 }, { x: 16, y: -20 },
      { x: 16, y: -9 }, { x: 12, y: -5 }, { x: 2, y: -5 }, { x: -5, y: 1 },
      { x: -5, y: -5 }, { x: -12, y: -5 }, { x: -16, y: -9 },
    ];
    prompt.fillStyle(0x29212a, 0.98).fillPoints(outline, true);
    prompt.lineStyle(2, 0xf0cd8f).strokePoints(outline, true);
    prompt.fillStyle(0xfff0c8);
    for (const x of [-7, 0, 7]) prompt.fillRect(x - 1, -16, 3, 3);
    prompt
      .setInteractive({
        hitArea: new Phaser.Geom.Rectangle(-18, -26, 36, 29),
        hitAreaCallback: Phaser.Geom.Rectangle.Contains,
        useHandCursor: true,
      })
      .on('pointerdown', () => {
        if (this.nearbyTarget?.kind === 'npc') flow.openNpcDialog(this.nearbyTarget.id);
      });
    return prompt;
  }

  private drawPortal(timeMs: number, active: boolean): void {
    const portal = this.portal;
    if (!portal || !this.room) return;
    const g = portal.groundGfx;
    const fx = portal.fxGfx;
    const t = timeMs * 0.003;
    portal.groundPlaced.y = PORTAL_Y;
    if (portal.spritePlaced) portal.spritePlaced.y = PORTAL_Y;
    portal.fxPlaced.y = PORTAL_Y;
    g.clear();
    fx.clear();

    const lit = active || portal.hovered;
    const pulse = (1 + Math.sin(t * 0.9)) / 2;
    const glow = TOWN_GATE.glow;
    g.fillStyle(0x0d101c, 0.55).fillEllipse(0, 21, 162, 42);
    if (portal.sprite) portal.sprite.setAlpha(lit ? 1 : 0.81 + pulse * 0.16);
    else {
      for (const width of [106, 90, 60]) g.lineStyle(2, glow, 0.85).strokeEllipse(0, 0, width, width * 0.34);
    }
    const sweep = (timeMs % 2400) / 2400;
    const radius = 30 + sweep * 24;
    g.lineStyle(1, glow, 1 - sweep).strokeEllipse(0, 0, radius * 2, radius * 0.5);
    // 阵面向上收束的光幕，旋转光带沿椭圆轨迹升起后逐渐消散。
    const height = (lit ? 192 : 168) + pulse * 8;
    const bands = 64;
    for (let i = 0; i < bands; i++) {
      const u = i / bands;
      const width = 91 - u * 26;
      fx.fillStyle(glow, (1 - u) ** 1.15 * (lit ? 0.64 : 0.48))
        .fillRect(-width / 2, -(i + 1) * height / bands, width, height / bands);
    }
    for (let strand = 0; strand < 3; strand++) {
      const offset = timeMs * 0.002 + strand * Math.PI * 2 / 3;
      let x = 47 * Math.cos(offset);
      let y = 11 * Math.sin(offset);
      for (let i = 1; i <= 36; i++) {
        const u = i / 36;
        const angle = offset + u * 4.5;
        const nextX = (47 - u * 19) * Math.cos(angle);
        const nextY = 11 * Math.sin(angle) - height * u;
        const alpha = (1 - u * u) * (lit ? 0.85 : 0.58);
        fx.lineStyle(8, glow, alpha * 0.26).lineBetween(x, y, nextX, nextY);
        fx.lineStyle(2.2, 0xf6e6ff, alpha).lineBetween(x, y, nextX, nextY);
        x = nextX;
        y = nextY;
      }
    }
    for (let i = 0; i < 12; i++) {
      const width = 18 + i * 4;
      fx.fillStyle(glow, (1 - i / 12) * (lit ? 0.08 : 0.045)).fillEllipse(0, -height * 0.32, width, height * 0.75);
    }
    for (let i = 0; i < 18; i++) {
      const angle = i * 2.4 + t * 0.23;
      const phase = (timeMs / (lit ? 1400 : 2200) + i / 18) % 1;
      const x = Math.round(Math.cos(angle) * (i % 3 ? 48 : 26));
      const y = Math.round(Math.sin(angle) * 12 - phase * height * 0.82);
      const alpha = Math.sin(phase * Math.PI);
      fx.fillStyle(glow, alpha * 0.18).fillRect(x - 2, y - 3, 5, 7);
      fx.fillStyle(i % 3 ? glow : 0xfff7df, alpha).fillRect(x - 1, y - 1, 2, 3);
    }
  }

  // ———————————————————————— 站街气泡（npc-dialogue-spec §1） ————————————————————————

  /** 每帧推进站街台词。玩家进入交互范围时改为显示对话图标。 */
  private updateBarks(delta: number): void {
    if (this.npcs.length === 0) return;
    const cam = this.cameras.main;
    const viewLeft = cam.scrollX;
    const viewRight = cam.scrollX + cam.displayWidth;
    const nearId = this.nearbyTarget?.kind === 'npc' ? this.nearbyTarget.id : '';
    for (const entry of this.npcs) {
      const bark = entry.bark;
      const onScreen = entry.x + BARK_VIEW_MARGIN > viewLeft && entry.x - BARK_VIEW_MARGIN < viewRight;
      if (!onScreen) {
        // 离开视口：收起气泡并冻结计时（回来后从剩余倒计时继续）
        this.hideBark(entry);
        continue;
      }
      if (entry.npc.id === nearId) {
        // 玩家走近：隐藏气泡，走开后至少再等 BARK_MIN_MS 才说下一句
        this.hideBark(entry);
        bark.countdown = Math.max(bark.countdown, BARK_MIN_MS);
        continue;
      }
      if (bark.current) {
        if (bark.showLeft > 0) {
          bark.showLeft -= delta;
        } else {
          bark.fade -= delta / BARK_FADE_MS;
          if (bark.fade <= 0) this.hideBark(entry);
          else this.setBarkAlpha(entry, bark.fade);
        }
        continue;
      }
      bark.countdown -= delta;
      if (bark.countdown <= 0) {
        this.speak(entry);
        bark.countdown = BARK_MIN_MS + Math.random() * (BARK_MAX_MS - BARK_MIN_MS);
      }
    }
  }

  /** 随机说一句 barks（不与上一句重复），画圆角底 + 小尾巴 */
  private speak(entry: NpcPlacement): void {
    const barks = entry.npc.barks;
    if (barks.length === 0) return;
    const pool = barks.length > 1 ? barks.filter((line) => line !== entry.bark.last) : barks;
    const line = pool[Math.min(pool.length - 1, Math.floor(Math.random() * pool.length))] ?? barks[0]!;
    entry.bark.last = line;
    entry.bark.current = line;
    entry.bark.showLeft = BARK_SHOW_MS;
    entry.bark.fade = 1;
    entry.bark.text.setText(line);
    this.positionBark(entry);
    this.setBarkAlpha(entry, 1);
    entry.bark.gfx.setVisible(true);
    entry.bark.text.setVisible(true);
  }

  /** 按名牌位置摆放气泡（名牌与任务角标上方），暖象牙羊皮纸底 + 双层金褐描边 + 指向小尾巴 */
  private positionBark(entry: NpcPlacement): void {
    const bark = entry.bark;
    if (!bark.current) return;
    const labelTop = entry.label.getBounds().top;
    const badgeGap = entry.questBadge.kind ? 32 : 0;
    const bottom = Math.round(labelTop - NPC_LABEL_CLEARANCE - BARK_TAIL_HEIGHT - badgeGap);
    bark.text.setPosition(entry.x, bottom);
    const w = Math.ceil(bark.text.width);
    const h = Math.ceil(bark.text.height);
    const left = Math.round(entry.x - w / 2);
    const top = bottom - h;
    const g = bark.gfx;
    g.clear();
    // 底部柔和投影，把亮色气泡从背景建筑中托起
    g.fillStyle(0x0c080c, 0.42).fillRoundedRect(left, top + 3, w, h, 9);
    // 暖象牙/羊皮纸气泡主体 + 外层深焦糖褐像素边框
    g.fillStyle(BARK_BG, 0.98).fillRoundedRect(left, top, w, h, 9);
    g.lineStyle(2, BARK_BORDER, 0.96).strokeRoundedRect(left, top, w, h, 9);
    // 内层香槟金细线框 + 顶部高光条
    if (w > 12 && h > 10) {
      g.lineStyle(1, BARK_INNER_GOLD, 0.85).strokeRoundedRect(left + 2.5, top + 2.5, w - 5, h - 5, 6.5);
      g.lineStyle(1, 0xffffff, 0.65).lineBetween(left + 8, top + 2, left + w - 8, top + 2);
    }
    // 底部居中指向小三角尾巴（覆盖底边线接缝后重描 V 字外沿）
    const tail = Math.min(7, Math.round(w / 6));
    const tip = bottom + BARK_TAIL_HEIGHT;
    g.fillStyle(BARK_BG, 0.98).fillTriangle(entry.x - tail, bottom - 2, entry.x + tail, bottom - 2, entry.x, tip);
    g.lineStyle(2, BARK_BORDER, 0.96).lineBetween(entry.x - tail, bottom, entry.x, tip).lineBetween(entry.x, tip, entry.x + tail, bottom);
  }

  private setBarkAlpha(entry: NpcPlacement, alpha: number): void {
    entry.bark.gfx.setAlpha(alpha);
    entry.bark.text.setAlpha(alpha);
  }

  private hideBark(entry: NpcPlacement): void {
    const bark = entry.bark;
    if (!bark.current) return;
    bark.current = null;
    bark.showLeft = 0;
    bark.fade = 0;
    bark.gfx.setVisible(false).setAlpha(1);
    bark.text.setVisible(false).setAlpha(1);
  }

  private bindKeyboard(): void {
    const keyboard = this.input.keyboard;
    if (keyboard) {
      keyboard.addCapture('UP,DOWN,LEFT,RIGHT');
      const onKeyDown = (event: KeyboardEvent): void => {
        if (!flow.canMoveInTown) return;
        if (!flow.isTownModalOpen && event.code === 'Space' && !event.repeat && this.nearbyTarget) {
          event.preventDefault();
          releaseAll(this.keys);
          resetGaitTracker(this.heroGait);
          if (this.nearbyTarget.kind === 'npc') flow.openNpcDialog(this.nearbyTarget.id);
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
    const onBlur = (): void => {
      releaseAll(this.keys);
      resetGaitTracker(this.heroGait);
    };
    this.game.events.on(Phaser.Core.Events.BLUR, onBlur);
    this.cleanups.push(() => {
      this.game.events.off(Phaser.Core.Events.BLUR, onBlur);
    });
  }

  override update(_time: number, delta: number): void {
    if (!this.heroSprite || !this.room) return;
    if (!flow.canMoveInTown) {
      releaseAll(this.keys);
      resetGaitTracker(this.heroGait);
    }

    const frame = readFrame(this.keys);
    const dt = Math.min(delta, 50) / 1000;
    const gait = stepGait(this.heroGait, frame.moveX, frame.moveY, Math.min(delta, 50));
    const moveX = effectiveMoveX(this.heroGait, frame.moveX);
    const moving = gait !== 'idle';

    if (moving) {
      const sx = gait === 'run' ? RUN_SPEED_X : WALK_SPEED_X;
      const sy = gait === 'run' ? RUN_SPEED_Y : WALK_SPEED_Y;
      this.heroPos.x = Phaser.Math.Clamp(this.heroPos.x + moveX * sx * dt, HERO_MIN_X, HERO_MAX_X);
      this.heroPos.y = Phaser.Math.Clamp(this.heroPos.y + frame.moveY * sy * dt, HERO_MIN_Y, this.heroMaxY());
      if (moveX !== 0) this.heroFacing = moveX;
      if (
        (this.heroGait.autoRunDir === -1 && this.heroPos.x <= HERO_MIN_X + 0.5) ||
        (this.heroGait.autoRunDir === 1 && this.heroPos.x >= HERO_MAX_X - 0.5)
      ) {
        resetGaitTracker(this.heroGait);
      }
    }
    endStep(this.keys);

    this.heroAnimMs += delta;
    this.portalTimeMs += delta;
    this.heroSprite.body.setFlipX(this.heroFacing === -1);
    if (gait === 'run') {
      this.heroSprite.setFrame('move', Math.floor(this.heroAnimMs / 90) % 4);
    } else if (gait === 'walk') {
      this.heroSprite.setFrame('walk', Math.floor(this.heroAnimMs / 155) % 4);
    } else {
      this.heroSprite.setFrame('idle', Math.floor(this.heroAnimMs / 240) % 4);
    }
    this.syncHeroPlacement();

    const cam = this.cameras.main;
    // 边缘触发推屏：城镇逛街不强制居中，仅走到视口左右边缘继续移动时按移动距离 1:1 填充新场景
    cam.scrollX = this.targetScrollXFor(this.heroPos.x);
    this.room.sync(cam.scrollX, delta);

    // 角色脚点进入台面时触发，边界处留少量余量，避免反复开关。
    if (flow.canMoveInTown) {
      const dx = (this.heroPos.x - PORTAL_X) / 78;
      const dy = (this.heroPos.y - PORTAL_Y) / 33;
      const radius = flow.isTownModalOpen ? 1.12 : 1;
      flow.setTownPortalInside(dx * dx + dy * dy <= radius * radius);
    }
    this.updateNearbyTarget();
    this.updateQuestMarkers(this.portalTimeMs);
    this.updateBarks(delta);
    this.drawPortal(this.portalTimeMs, this.nearbyTarget?.kind === 'portal');
  }

  /** 更新城镇每位 NPC 头顶的浮动任务标记（可接 ! / 可交 ? / 进行中 ?） */
  private updateQuestMarkers(timeMs: number): void {
    for (const entry of this.npcs) {
      const kind = flow.npcQuestMarkerFor(entry.npc.id);
      const badge = entry.questBadge;
      badge.kind = kind;
      if (!kind) {
        badge.gfx.setVisible(false);
        badge.text.setVisible(false);
        continue;
      }
      const labelTop = entry.label.getBounds().top;
      const bob = Math.round(Math.sin(timeMs * 0.005 + entry.x * 0.01) * 3);
      const cy = Math.round(labelTop - 19 + bob);
      const cx = Math.round(entry.x);
      const isGold = kind === 'avail' || kind === 'ready';
      const fill = isGold ? 0xffcb3c : 0x6b7280;
      const rim = isGold ? 0x3b2408 : 0x1e293b;
      const inner = isGold ? 0xfff3b0 : 0xcbd5e1;

      badge.gfx.clear();
      badge.gfx.fillStyle(0x0a0a10, 0.55).fillCircle(cx, cy + 2, 13);
      badge.gfx.fillStyle(fill, 0.98).fillCircle(cx, cy, 12);
      badge.gfx.lineStyle(2, rim, 0.98).strokeCircle(cx, cy, 12);
      badge.gfx.lineStyle(1, inner, 0.88).strokeCircle(cx, cy, 9.5);
      badge.gfx.setVisible(true);

      badge.text.setText(kind === 'avail' ? '!' : '?');
      badge.text.setColor(isGold ? '#231606' : '#f1f5f9');
      badge.text.setPosition(cx, cy);
      badge.text.setVisible(true);
    }
  }

  private targetScrollXFor(heroX: number): number {
    const cam = this.cameras.main;
    return edgePushScrollX(cam.scrollX, heroX, cam.displayWidth, TOWN_WORLD_WIDTH);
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

    if (!this.npcPrompt || !this.room) return;
    const target = flow.isTownModalOpen ? null : next;
    this.npcPrompt.setVisible(target?.kind === 'npc');
    if (target?.kind !== 'npc') return;
    const bob = Math.round(Math.sin(this.portalTimeMs * 0.006) * 2);
    const npcEntry = this.npcs.find((n) => n.npc.id === target.id);
    if (npcEntry) {
      const labelTop = npcEntry.label.getBounds().top;
      const badgeGap = npcEntry.questBadge.kind ? 32 : 0;
      this.npcPrompt.setPosition(npcEntry.x, Math.round(labelTop - NPC_LABEL_CLEARANCE - badgeGap + bob));
    }
  }

  private refreshTargetLabels(): void {
    const activeNpcId = this.nearbyTarget?.kind === 'npc' ? this.nearbyTarget.id : '';
    for (const entry of this.npcs) {
      entry.label.setColor(entry.npc.id === activeNpcId ? '#ffe2a8' : '#e9edf3');
    }

  }

  private syncHeroPlacement(): void {
    if (!this.heroSprite || !this.room) return;
    const hx = Math.round(this.heroPos.x);
    const hy = Math.round(this.heroPos.y);
    this.heroSprite.placeAt(hx, hy, 0);
    this.heroAppearance?.sync(
      flow.appearanceFor(this.characterId as never),
      hx,
      hy,
      0,
      this.heroFacing,
      this.portalTimeMs,
      false,
      this.heroGait.gait,
    );
    if (!this.heroLabel) return;
    const heroLabelOffset = this.characterId === 'swordmaster' || hasHeroIdleArt(this.modelId) ? 104 : 74;
    this.heroLabel.setPosition(hx, this.room.groundY + hy - heroLabelOffset);
    const heroLabelBounds = this.heroLabel.getBounds();
    const overlapsNpc = this.npcs.some(({ label }) =>
      Phaser.Geom.Intersects.RectangleToRectangle(heroLabelBounds, label.getBounds()),
    );
    this.heroLabel.setVisible(!overlapsNpc);
  }

  /** 动态对齐城镇可见实战地板底缘（位于底部栏正上方），既整片可视地板可走又不被底栏遮挡 */
  private heroMaxY(): number {
    if (!this.room) return HERO_FALLBACK_MAX_Y;
    const viewH = Math.ceil(this.scale.height / this.cameras.main.zoom);
    const usableFloor = viewH - this.room.groundY - Math.max(10, this.room.hudLogicalHeight);
    return Math.max(HERO_MIN_Y + 80, Math.round(usableFloor));
  }

  private layout(): void {
    applyGameplayZoom(this);
    this.room?.layout();
    const groundY = this.room?.groundY ?? 0;

    this.npcs.forEach((entry, index) => {
      entry.x = NPC_START_X + index * NPC_SPACING;
      entry.y = NPC_ROW_Y;
      entry.actor.placeAt(entry.x, entry.y, 0);
      entry.zone.setPosition(entry.x, groundY + entry.y - (entry.artNpc ? 52 : 32));
      entry.label.setPosition(entry.x, groundY + entry.y - (entry.artNpc ? 104 : 74));
      if (entry.bark.current) this.positionBark(entry);
    });

    if (this.portal) {
      this.portal.zone.setPosition(PORTAL_X, groundY + PORTAL_Y - 59);
      this.drawPortal(this.portalTimeMs, this.nearbyTarget?.kind === 'portal');
    }

    this.heroPos.x = Phaser.Math.Clamp(this.heroPos.x, HERO_MIN_X, HERO_MAX_X);
    this.heroPos.y = Phaser.Math.Clamp(this.heroPos.y, HERO_MIN_Y, this.heroMaxY());
    this.syncHeroPlacement();

    const cam = this.cameras.main;
    cam.scrollX = this.targetScrollXFor(this.heroPos.x);
    this.room?.sync(cam.scrollX, 0);

    this.updateNearbyTarget();
    this.updateQuestMarkers(this.portalTimeMs);
    this.projection?.apply();
  }

  private teardown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    releaseAll(this.keys);
    resetGaitTracker(this.heroGait);
    for (const actor of this.actors.splice(0)) actor.destroy();
    this.heroAppearance?.destroy();
    this.heroAppearance = undefined;
    this.heroSprite = undefined;
    this.library = undefined;
    this.portal?.groundGfx.destroy();
    this.portal?.sprite?.destroy();
    this.portal?.fxGfx.destroy();
    this.portal?.zone.destroy();
    this.portal?.base?.destroy();
    this.portal = undefined;
    this.npcPrompt?.destroy();
    this.npcPrompt = undefined;
    for (const entry of this.npcs) {
      entry.bark.gfx.destroy();
      entry.bark.text.destroy();
      entry.questBadge.gfx.destroy();
      entry.questBadge.text.destroy();
    }
    this.room?.destroy();
    this.room = undefined;
    this.projection = undefined;
    this.heroLabel = undefined;
    this.npcs.length = 0;
    setPlaytestTarget(null);
  }
}
