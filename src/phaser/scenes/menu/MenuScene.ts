import { mapBaseProfessions } from '../../../data/characters/base-professions';
import Phaser from 'phaser';
import { CHARACTER_LIST, type CharacterId } from '../../../data/characters';
import { setPlaytestTarget } from '../../../playtest';
import { flow } from '../../../ui/flow';
import { hasHeroIdleArt, heroIdleSheetKey, stageBackdropKey, SWORDMASTER_SHEET_KEY } from '../../assets';
import { SCENE_KEYS } from '../../config';
import { skinForCharacter } from '../../pixel/actor';
import { ActorLibrary } from '../../pixel/actor-library';
import { IdleActor } from '../../pixel/actor-view';
import { PixelStage } from '../../pixel/stage';
import { queueHeroArt, queueStageArt, trackSceneLoading } from '../../scene-assets';
import { StageProjection } from '../../ysort';

/** 暮色道场中央纸门中轴在 backdrop.png 里的像素横坐标 */
const DOJO_CENTER_X = 747;
const HERO_DEPTH_Y = 66;
const DRUM_CENTER_Y = 52;
const DRUM_RADIUS_Y = 22;
const PARTICLE_COUNT = 14;
const PROCEDURAL_PREVIEW_EXTRA_SCALE = 1.48;
const TWO_PI = Math.PI * 2;

const AURA_THEME: Readonly<Record<CharacterId, { core: number; floor: number; spark: number }>> = {
  ...mapBaseProfessions(({ greybox }) => ({ core: greybox.body, floor: greybox.dark, spark: greybox.accent })),
  swordmaster: { core: 0x5ce1ff, floor: 0x9fe8ff, spark: 0x7ae8ff },
  berserker: { core: 0xe63946, floor: 0xff758f, spark: 0xff6b6b },
  asura: { core: 0x9b72ff, floor: 0xc2a8ff, spark: 0xa68cff },
  'soul-bender': { core: 0x7b4dff, floor: 0xb08cff, spark: 0xc896ff },
  ghostblade: { core: 0x4ad8d0, floor: 0x88f0e2, spark: 0x7ae8ff },
  launcher: { core: 0xe4a74c, floor: 0xffcc70, spark: 0x57d4ff },
  elementalist: { core: 0xb47cff, floor: 0xffc864, spark: 0xd8a8ff },
};

interface EmberParticle {
  sprite: Phaser.GameObjects.Image;
  rx: number;
  baseY: number;
  speed: number;
  phase: number;
  amplitude: number;
}

interface DrumSlot {
  id: CharacterId;
  actor: IdleActor;
  slotAngle: number;
}

/**
 * 标题 / 选角菜单场景：
 * - 标题模式（mode = 'title'）：暮色道场（training）+ 居中放大暗夜孤影；
 * - 选角模式（mode = 'select'）：月夜哥特石拱回廊（ghost-train）+ 紧凑 3D 滚筒式三职业同屏旋转展示。
 */
export class MenuScene extends Phaser.Scene {
  private room?: PixelStage;
  private projection?: StageProjection;
  private library?: ActorLibrary;
  private mode: 'title' | 'select' = 'title';
  private stageCenterX = DOJO_CENTER_X;
  private titleHero?: IdleActor;
  private readonly drumSlots: DrumSlot[] = [];
  private stageOverlay?: Phaser.GameObjects.Graphics;
  private previewId: CharacterId = 'swordmaster';
  private drumAngle = 0;
  private targetDrumAngle = 0;
  private titleBaseRatio = 1;
  private selectBaseRatio = 1;
  private elapsedMs = 0;
  private readonly particles: EmberParticle[] = [];
  private readonly coolParticles: Phaser.GameObjects.Image[] = [];

  constructor() {
    super(SCENE_KEYS.menu);
  }

  create(): void {
    this.elapsedMs = 0;
    this.particles.length = 0;
    this.coolParticles.length = 0;
    this.drumSlots.length = 0;
    this.mode = 'title';
    this.previewId = 'swordmaster';
    this.drumAngle = 0;
    this.targetDrumAngle = 0;

    this.library = new ActorLibrary(this);
    this.projection = new StageProjection(() => this.room?.groundY ?? 0);
    this.mountStage('training');

    this.stageOverlay = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD);

    this.buildTitleHero();
    this.createParticles();

    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);

    flow.attach({
      start: (key, data) => this.scene.start(key, data),
      prepareSelect: (ready) => this.prepareSelect(ready),
      setMenuMode: (mode, id) => this.setMenuMode(mode, id),
      previewCharacter: (id) => this.previewCharacter(id),
    });
    const launch = this.scene.settings.data as { openRoster?: boolean } | undefined;
    if (launch?.openRoster) flow.showSelect();
    else flow.showTitle();

    setPlaytestTarget({
      snapshot: () => ({
        scene: 'menu',
        mode: this.mode,
        screen: flow.currentScreen,
        characterId: flow.state.characterId,
        characterName: flow.state.characterName,
      }),
      reset: () => this.scene.restart(),
      setSeed: () => {},
      step: () => {},
    });

    this.layout();
  }

  private titleScaleForViewport(): number {
    return Math.min(2.15, Math.max(1.35, this.scale.height / 335));
  }

  private prepareSelect(ready: () => void): void {
    queueStageArt(this, 'ghost-train');
    for (const entry of CHARACTER_LIST) queueHeroArt(this, entry.id);
    if (trackSceneLoading(this, '正在加载角色选择…', ready)) this.load.start();
    else ready();
  }

  private selectScaleForViewport(): number {
    return Math.min(1.62, Math.max(1.12, this.scale.height / 450));
  }

  private mountStage(themeId: 'training' | 'ghost-train'): void {
    this.room?.destroy();
    this.room = new PixelStage(this, themeId);
    if (themeId === 'training') {
      this.stageCenterX = DOJO_CENTER_X;
    } else {
      const bKey = stageBackdropKey('ghost-train');
      const srcWidth = this.textures.exists(bKey) ? this.textures.get(bKey).getSourceImage().width : 0;
      this.stageCenterX = srcWidth > 0 ? Math.round(srcWidth / 2) : DOJO_CENTER_X;
    }
  }

  private clearActors(): void {
    this.titleHero?.destroy();
    this.titleHero = undefined;
    for (const slot of this.drumSlots.splice(0)) slot.actor.destroy();
  }

  private setMenuMode(mode: 'title' | 'select', id: CharacterId = this.previewId): void {
    this.previewId = id;
    if (this.mode !== mode) {
      this.mode = mode;
      this.mountStage(mode === 'select' ? 'ghost-train' : 'training');
      this.clearActors();
      if (mode === 'select') this.buildDrumCarousel(id);
      else this.buildTitleHero();
    } else if (mode === 'select') {
      this.targetDrumAngle = this.angleForCharacter(id);
    }
    this.syncSparkTint();
    this.layout();
  }

  private previewCharacter(id: CharacterId): void {
    this.previewId = id;
    if (this.mode === 'select') {
      this.targetDrumAngle = this.angleForCharacter(id);
    } else {
      this.setMenuMode('select', id);
      return;
    }
    this.syncSparkTint();
    this.redrawOverlay();
  }

  private angleForCharacter(id: CharacterId): number {
    const idx = Math.max(0, CHARACTER_LIST.findIndex((c) => c.id === id));
    return (idx * TWO_PI) / Math.max(1, CHARACTER_LIST.length);
  }

  private buildHeroActor(id: CharacterId, baseRatio: number, x: number, y: number): IdleActor {
    const baseSkin = skinForCharacter(id);
    const hasSheet =
      (id === 'swordmaster' && this.textures.exists(SWORDMASTER_SHEET_KEY)) ||
      (hasHeroIdleArt(id) && this.textures.exists(heroIdleSheetKey(id)));
    const extraScale = hasSheet ? 1 : PROCEDURAL_PREVIEW_EXTRA_SCALE;
    const scaledSkin = { ...baseSkin, scale: baseSkin.scale * baseRatio * extraScale };
    return new IdleActor(this, this.library!, scaledSkin, this.projection!, x, y, 1);
  }

  private buildTitleHero(): void {
    if (!this.projection || !this.library) return;
    this.titleBaseRatio = this.titleScaleForViewport();
    const cx = Math.round(this.scale.width / 2);
    this.titleHero = this.buildHeroActor('swordmaster', this.titleBaseRatio, cx, HERO_DEPTH_Y);
  }

  private buildDrumCarousel(initialId: CharacterId): void {
    if (!this.projection || !this.library) return;
    this.selectBaseRatio = this.selectScaleForViewport();
    const angle = this.angleForCharacter(initialId);
    this.drumAngle = angle;
    this.targetDrumAngle = angle;
    const n = Math.max(1, CHARACTER_LIST.length);
    const cx = Math.round(this.scale.width / 2);
    for (let i = 0; i < CHARACTER_LIST.length; i++) {
      const char = CHARACTER_LIST[i]!;
      const actor = this.buildHeroActor(char.id, this.selectBaseRatio, cx, DRUM_CENTER_Y);
      this.drumSlots.push({ id: char.id, actor, slotAngle: (i * TWO_PI) / n });
    }
    this.updateDrumPositions(0);
  }

  private syncSparkTint(): void {
    const sparkTint = this.mode === 'title' ? AURA_THEME.swordmaster.spark : AURA_THEME[this.previewId].spark;
    for (const sprite of this.coolParticles) sprite.setTint(sparkTint);
  }

  private createParticles(): void {
    if (!this.textures.exists('px')) return;
    const sparkTint = AURA_THEME[this.previewId].spark;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const warm = i % 2 === 0;
      const sprite = this.add
        .image(0, 0, 'px')
        .setTint(warm ? 0xffd17a : sparkTint)
        .setScale(i % 3 === 0 ? 2 : 1.5)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(220);
      if (!warm) this.coolParticles.push(sprite);
      this.particles.push({
        sprite,
        rx: 0.14 + ((i * 37) % 72) / 100,
        baseY: (i * 53) % 420,
        speed: 14 + (i % 5) * 4,
        phase: i * 0.9,
        amplitude: 8 + (i % 4) * 5,
      });
    }
  }

  override update(_time: number, delta: number): void {
    this.elapsedMs += delta;
    const baseScrollX = (this.stageCenterX - this.scale.width / 2) / 0.35;
    const sway = Math.sin(this.elapsedMs * 0.0005) * (this.mode === 'select' ? 4 : 8);
    this.room?.sync(baseScrollX + sway, delta);

    if (this.mode === 'select') this.updateDrumPositions(delta);
    this.redrawOverlay();
    this.updateParticles();
  }

  private drumRadiusX(): number {
    return Math.min(200, Math.max(115, this.scale.width * 0.16));
  }

  private updateDrumPositions(deltaMs: number): void {
    if (this.drumSlots.length === 0) return;
    if (deltaMs > 0) {
      let diff = (this.targetDrumAngle - this.drumAngle) % TWO_PI;
      if (diff > Math.PI) diff -= TWO_PI;
      if (diff < -Math.PI) diff += TWO_PI;
      this.drumAngle += diff * (1 - Math.exp(-deltaMs * 0.011));
    }

    const cx = Math.round(this.scale.width / 2);
    const rx = this.drumRadiusX();
    const scaleRatio = this.selectScaleForViewport() / Math.max(0.1, this.selectBaseRatio);

    for (const slot of this.drumSlots) {
      const theta = slot.slotAngle - this.drumAngle;
      const sin = Math.sin(theta);
      const cos = Math.cos(theta);
      const frontness = (cos + 1) * 0.5;
      const x = Math.round(cx + sin * rx);
      const y = DRUM_CENTER_Y + cos * DRUM_RADIUS_Y;
      const perspScale = 0.68 + 0.32 * frontness;
      const alpha = 0.7 + 0.3 * frontness;

      slot.actor.setPreviewScale(scaleRatio * perspScale);
      slot.actor.body.setAlpha(alpha);
      slot.actor.shadow.setAlpha(alpha * 0.72);
      if (frontness < 0.72) slot.actor.body.setTint(0xbecae0);
      else slot.actor.body.clearTint();
      slot.actor.placeAt(x, y, 0);
    }
  }

  private redrawOverlay(): void {
    const g = this.stageOverlay;
    if (!g || !this.room) return;
    const cx = Math.round(this.scale.width / 2);
    const pulse = 0.85 + 0.15 * Math.sin(this.elapsedMs * 0.003);
    g.clear();

    if (this.mode === 'title') {
      const feetY = this.room.groundY + HERO_DEPTH_Y;
      const ratio = this.titleScaleForViewport() / Math.max(0.1, this.titleBaseRatio);
      g.setPosition(cx, feetY);
      g.setDepth(HERO_DEPTH_Y - 1);
      for (let i = 0; i < 5; i++) {
        const k = 1 - i * 0.16;
        const a = 0.032 * pulse * (1 + i * 0.15);
        g.fillStyle(AURA_THEME.swordmaster.core, a).fillEllipse(0, -88 * ratio, 220 * ratio * k, 230 * ratio * k);
        g.fillStyle(AURA_THEME.swordmaster.floor, a * 0.85).fillEllipse(0, -4 * ratio, 150 * ratio * k, 28 * ratio * k);
      }
      return;
    }

    // 选角滚筒底座：位于所有角色脚下（depth 低于最小纵深）
    const rx = this.drumRadiusX();
    const ry = DRUM_RADIUS_Y * 1.45;
    const ringCenterY = this.room.groundY + DRUM_CENTER_Y;
    g.setPosition(cx, ringCenterY);
    g.setDepth(DRUM_CENTER_Y - DRUM_RADIUS_Y - 4);

    g.lineStyle(1.5, 0xe5cb95, 0.24).strokeEllipse(0, 0, rx * 2.24, ry * 2.1);
    g.lineStyle(1, 0x9fb8df, 0.14).strokeEllipse(0, 0, rx * 1.72, ry * 1.55);

    // 旋转轨道刻度与轮辐线
    for (let i = 0; i < 6; i++) {
      const a = (i * TWO_PI) / 6 - this.drumAngle;
      const px = Math.sin(a) * rx * 1.1;
      const py = Math.cos(a) * ry * 1.03;
      g.lineStyle(1, 0xd8bf8c, 0.08).lineBetween(0, 0, px, py);
      g.fillStyle(0xf5dfb0, 0.35).fillCircle(px, py, 2.2);
    }

    // 前排选中位职业光环聚光
    const theme = AURA_THEME[this.previewId];
    for (let i = 0; i < 4; i++) {
      const k = 1 - i * 0.18;
      const a = 0.045 * pulse * (1 + i * 0.18);
      g.fillStyle(theme.core, a).fillEllipse(0, DRUM_RADIUS_Y - 48, 155 * k, 165 * k);
      g.fillStyle(theme.floor, a * 0.95).fillEllipse(0, DRUM_RADIUS_Y, 128 * k, 26 * k);
    }
  }

  private updateParticles(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const span = Math.max(240, height - 110);
    const t = this.elapsedMs / 1000;
    for (const p of this.particles) {
      const progress = ((p.baseY + t * p.speed) % span) / span;
      p.sprite.x = width * p.rx + Math.sin(t * 1.1 + p.phase) * p.amplitude;
      p.sprite.y = height - 60 - progress * span;
      p.sprite.setAlpha(Math.sin(Math.PI * progress) * 0.68);
    }
  }

  private layout(): void {
    this.room?.layout();
    const cx = Math.round(this.scale.width / 2);
    if (this.mode === 'title' && this.titleHero) {
      const ratio = this.titleScaleForViewport() / Math.max(0.1, this.titleBaseRatio);
      this.titleHero.setPreviewScale(ratio);
      this.titleHero.placeAt(cx, HERO_DEPTH_Y, 0);
    } else if (this.mode === 'select') {
      this.updateDrumPositions(0);
    }
    this.projection?.apply();
    const baseScrollX = (this.stageCenterX - this.scale.width / 2) / 0.35;
    this.room?.sync(baseScrollX, 0);
    this.redrawOverlay();
    this.updateParticles();
  }

  private teardown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.clearActors();
    this.stageOverlay?.destroy();
    this.stageOverlay = undefined;
    for (const p of this.particles.splice(0)) p.sprite.destroy();
    this.coolParticles.length = 0;
    this.library = undefined;
    this.room?.destroy();
    this.room = undefined;
    this.projection = undefined;
    setPlaytestTarget(null);
  }
}
