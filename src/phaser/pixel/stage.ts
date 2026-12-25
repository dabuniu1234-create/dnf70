/**
 * 像素舞台：一个场景的整套装景（天空 / 远景 / 中景 / 地面 / 前景雾）。
 *
 * - 横向用 tilePositionX 做视差，纵向跟随镜头，保持地板与人物脚点一致：
 *   天空 0.03 · 远景 0.12 · 中景 0.4 · 地面 1.0 · 前景雾 1.25（+ 自漂移）；
 * - 纹理按主题 + 尺寸桶缓存在 TextureManager 里（场景重启 / 切副本不重画），只在首次生成；
 * - 地面后缘（y = 0）的屏幕 y 仍是 groundY，与 StageProjection 的 screenY = groundY + y − z 对齐。
 * 本类只做表现：不读规则状态，由场景每帧把 camera.scrollX 交给 sync()。
 */

import Phaser from 'phaser';
import { toneDungeonPixels } from './dungeon-tone';
import { DEFAULT_BOUNDS, ROOM } from '../../sim/player';
import { hasStageArt, stageBackdropKey, stageFloorKey, TOWN_SKY_KEY } from '../assets';
import { FLOOR_TEXTURE_HEIGHT, FLOOR_TILE_WIDTH, paintFloor } from './floor';
import { FOG_TILE_HEIGHT, FOG_TILE_WIDTH, paintFog } from './fog';
import { MID_TILE_WIDTH, paintMid } from './mid';
import { Px } from './px';
import { FAR_TILE_WIDTH, paintFar, paintSky, SKY_TILE_WIDTH } from './sky';
import { getTheme, type StageTheme } from './themes';

export interface StageSpec {
  dungeon?: boolean;
  width: number;
  depth: number;
  wallHeight: number;
  bounds: typeof DEFAULT_BOUNDS;
  /** 底部 DOM HUD 预留的屏幕像素高度（如血球/技能栏 ~108px），让可行走地板底缘正好落在 HUD 上沿不遮挡实战 */
  hudBottomPx?: number;
}

export const DEFAULT_STAGE: StageSpec = {
  width: ROOM.width,
  depth: ROOM.depth,
  wallHeight: ROOM.wallHeight,
  bounds: DEFAULT_BOUNDS,
};

export const TOWN_STAGE: StageSpec = { ...DEFAULT_STAGE, hudBottomPx: 96 };
export const TRAINING_STAGE: StageSpec = { ...DEFAULT_STAGE, hudBottomPx: 108 };
export const DUNGEON_STAGE: StageSpec = { ...DEFAULT_STAGE, dungeon: true, hudBottomPx: 108 };

/** 视差系数 */
export const PARALLAX = { sky: 0.03, far: 0.12, mid: 0.4, floor: 1, fog: 1.25 } as const;
/** 层深度（实体 depth = round(y) ∈ 0..140，调试框 -500，飘字 10000） */
export const STAGE_DEPTH = { sky: -1000, far: -990, mid: -980, floor: -970, floorFill: -975, fog: 300 } as const;

/** 把帧缓冲上传成 Phaser 纹理（已存在则跳过） */
function uploadTexture(scene: Phaser.Scene, key: string, px: Px, tone?: 'background' | 'floor'): void {
  if (scene.textures.exists(key)) return;
  const texture = scene.textures.createCanvas(key, px.width, px.height);
  if (!texture) return;
  const image = new ImageData(px.width, px.height);
  image.data.set(px.data);
  if (tone) toneDungeonPixels(image.data, px.width, tone === 'floor');
  texture.context.putImageData(image, 0, 0);
  texture.refresh();
}

function skyBucket(height: number): number {
  return Math.max(128, Math.ceil(height / 64) * 64);
}

/** 游戏逻辑参考视口（1280×720 下 1:1 像素锐利呈现，高分屏按比例整数/适度缩放，不虚糊、不遮挡战斗视野） */
const GAMEPLAY_TARGET_WIDTH = 1280;
const GAMEPLAY_TARGET_HEIGHT = 720;

/**
 * 边缘触发推屏镜头（告别强制居中防头晕）：
 * - 人物在视口中央安全区自由左右走位、连招、后跳时，镜头完全静止不晃动；
 * - 仅当人物走到靠近视口左/右边缘（edgeMarginRatio，默认 18%）继续移动时，按移动距离 1:1 推出新场景。
 */
export function edgePushScrollX(
  currentScrollX: number,
  heroX: number,
  viewWidth: number,
  worldWidth: number,
  edgeMarginRatio = 0.18,
): number {
  const maxScroll = Math.max(0, worldWidth - viewWidth);
  if (maxScroll <= 0) return 0;
  const clamped = Phaser.Math.Clamp(currentScrollX, 0, maxScroll);
  const margin = Math.min(viewWidth * edgeMarginRatio, viewWidth * 0.35);
  const leftEdge = clamped + margin;
  const rightEdge = clamped + viewWidth - margin;
  if (heroX < leftEdge) return Phaser.Math.Clamp(heroX - margin, 0, maxScroll);
  if (heroX > rightEdge) return Phaser.Math.Clamp(heroX - (viewWidth - margin), 0, maxScroll);
  return clamped;
}

/** 计算场景内 Phaser.Text 的高清光栅化倍率（结合镜头 zoom 与屏幕 DPR，上限 3 兼顾锐利与显存开销） */
export function textResolutionFor(scene: Phaser.Scene): number {
  const dpr = typeof window !== 'undefined' ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : 1;
  const zoom = Math.max(1, scene.cameras?.main?.zoom ?? 1);
  return Math.min(3, Math.max(1.5, Math.round(zoom * dpr * 4) / 4));
}

export function applyGameplayZoom(scene: Phaser.Scene): void {
  // 左上角作镜头原点，让地面、固定视差层和交互区共用同一套世界坐标。
  const { width, height } = scene.scale;
  const zoom = Math.max(1, Math.min(2, width / GAMEPLAY_TARGET_WIDTH, height / GAMEPLAY_TARGET_HEIGHT));
  const camera = scene.cameras.main;
  camera.setOrigin(0, 0);
  const changed = camera.zoom !== zoom;
  if (changed) camera.setZoom(zoom);
  const textRes = textResolutionFor(scene);
  // 缩放或高分屏倍率变化时按实际物理像素重绘文字，避免放大旧字纹理发毛
  for (const child of scene.children.list) {
    if (child instanceof Phaser.GameObjects.Text && child.style.resolution !== textRes) {
      child.frame.source.resolution = textRes;
      child.setResolution(textRes);
    }
  }
}

export class PixelStage {
  readonly theme: StageTheme;
  readonly spec: StageSpec;
  private readonly sky: Phaser.GameObjects.TileSprite;
  private readonly far: Phaser.GameObjects.TileSprite;
  private readonly mid: Phaser.GameObjects.TileSprite;
  private readonly floor: Phaser.GameObjects.TileSprite;
  private readonly artBackdrop?: Phaser.GameObjects.TileSprite;
  private readonly artFloor?: Phaser.GameObjects.TileSprite;
  private readonly tonedKeys: string[] = [];
  private readonly toneGenerated: boolean;
  private readonly townSky?: Phaser.GameObjects.TileSprite;
  private readonly floorFill: Phaser.GameObjects.Rectangle;
  private readonly fog?: Phaser.GameObjects.TileSprite;
  private fogDrift = 0;
  private backdropTravel = 0;
  private floorTravel = 0;
  private focusX = 0;
  private cameraTravel = 0;
  private skyBucket = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    themeId: string,
    spec: StageSpec = DEFAULT_STAGE,
  ) {
    this.spec = spec;
    this.theme = getTheme(themeId);
    const theme = this.theme;
    const bKey = stageBackdropKey(theme.id);
    const fKey = stageFloorKey(theme.id);
    const useArt = hasStageArt(theme.id) && scene.textures.exists(bKey) && scene.textures.exists(fKey);
    this.toneGenerated = !!spec.dungeon && !useArt;
    const tone = this.toneGenerated ? 'background' : undefined;
    this.skyBucket = skyBucket(this.computeGroundY(this.viewHeight));
    uploadTexture(scene, this.skyKey(), this.paintSky(this.skyBucket), tone);
    uploadTexture(scene, this.farKey, this.paintFar(), tone);
    uploadTexture(scene, this.midKey, this.paintMid(), tone);
    uploadTexture(scene, this.floorKey, this.paintFloor(), this.toneGenerated ? 'floor' : undefined);
    if (theme.fog) uploadTexture(scene, this.fogKey, this.paintFog());

    const fixed = (key: string, depth: number): Phaser.GameObjects.TileSprite => scene.add.tileSprite(0, 0, 1, 1, key).setOrigin(0, 0).setScrollFactor(0, 1).setDepth(depth);
    this.sky = fixed(this.skyKey(), STAGE_DEPTH.sky);
    this.far = fixed(this.farKey, STAGE_DEPTH.far);
    this.mid = fixed(this.midKey, STAGE_DEPTH.mid);
    this.floor = fixed(this.floorKey, STAGE_DEPTH.floor);

    if (useArt) {
      this.artBackdrop = fixed(this.stageTexture(bKey, false), STAGE_DEPTH.mid + 2);
      this.artFloor = fixed(this.stageTexture(fKey, true), STAGE_DEPTH.floor + 2);
      if (theme.id === 'painful-village-cistern') this.artBackdrop.setTint(0xbaff78);
      if (theme.id === 'town' && scene.textures.exists(TOWN_SKY_KEY)) {
        this.townSky = fixed(TOWN_SKY_KEY, STAGE_DEPTH.mid + 1);
      }
      this.far.setVisible(false);
      this.mid.setVisible(false);
      this.floor.setVisible(false);
    }

    this.floorFill = scene.add.rectangle(0, 0, 1, 1, theme.floor.apron, 1).setOrigin(0, 0).setScrollFactor(0, 1).setDepth(STAGE_DEPTH.floorFill);
    this.fog = theme.fog ? fixed(this.fogKey, spec.dungeon ? STAGE_DEPTH.floor + 3 : STAGE_DEPTH.fog).setAlpha(theme.fog.alpha) : undefined;
    scene.cameras.main.setBackgroundColor(theme.sky.top);
    this.layout();
  }

  /** 只在进房时处理一次，保持原纹理可供选角等场景使用。 */
  private stageTexture(key: string, floor: boolean): string {
    if (!this.spec.dungeon) return key;
    const textures = this.scene.textures;
    const source = textures.get(key).getSourceImage();
    const toned = 'battle:' + key;
    const texture = textures.createCanvas(toned, source.width, source.height);
    if (!texture) return key;
    this.tonedKeys.push(toned);
    const ctx = texture.context;
    ctx.drawImage(source as CanvasImageSource, 0, 0);
    const image = ctx.getImageData(0, 0, source.width, source.height);
    toneDungeonPixels(image.data, source.width, floor);
    ctx.putImageData(image, 0, 0);
    texture.refresh();
    return toned;
  }

  private get viewHeight(): number {
    return Math.ceil(this.scene.scale.height / this.scene.cameras.main.zoom);
  }

  /** 地面后缘（y=0）在屏幕上的 y：地面带贴在视口下方，留出后墙高度；小视口也能放下整条地面带 */
  get groundY(): number {
    // 舞台只在 layout 时重新排版，镜头临时拉近时不移动地面。
    return (this.artFloor ?? this.floor).y;
  }

  /** 底部 HUD 在当前逻辑坐标系下占用的高度（用于让可走地板底缘自然落在 HUD 上沿） */
  get hudLogicalHeight(): number {
    const px = this.spec.hudBottomPx ?? 0;
    if (px <= 0) return 0;
    const zoom = Math.max(1, this.scene.cameras.main.zoom);
    return Math.round(px / zoom);
  }

  private computeGroundY(viewHeight: number): number {
    // 为底部 HUD 留出专属垫底地板带，让人物走到 maxY 时脚底刚好落在 HUD 上沿，既全地板可走又不被血条技能栏遮挡
    const front = this.spec.depth + Math.max(8, this.hudLogicalHeight);
    return Math.round(Math.max(this.spec.wallHeight * 0.6, Math.min(viewHeight * 0.72, viewHeight - front)));
  }

  // ---------- 纹理键 ----------

  private get paletteKey(): string {
    return this.toneGenerated ? 'battle:' + this.theme.id : this.theme.id;
  }

  private skyKey(): string {
    return `pxsky:${this.paletteKey}:${this.skyBucket}`;
  }
  private get farKey(): string {
    return `pxfar:${this.paletteKey}`;
  }
  private get midKey(): string {
    return `pxmid:${this.paletteKey}`;
  }
  private get floorKey(): string {
    return `pxfloor:${this.paletteKey}`;
  }
  private get fogKey(): string {
    return `pxfog:${this.theme.id}`;
  }

  // ---------- 生成 ----------

  private paintSky(height: number): Px {
    const px = new Px(SKY_TILE_WIDTH, height, this.theme.seed);
    paintSky(px, this.theme.sky);
    return px;
  }

  private paintFar(): Px {
    // 远景纹理比中景高出一截，剪影才能从中景上方露出来
    const height = Math.max(this.theme.far.height, this.theme.mid.height + 70) + 24;
    const px = new Px(FAR_TILE_WIDTH, height, this.theme.seed + 11);
    paintFar(px, this.theme.far);
    return px;
  }

  private paintMid(): Px {
    const px = new Px(MID_TILE_WIDTH, this.theme.mid.height, this.theme.seed + 23);
    paintMid(px, this.theme.mid, this.theme.fog?.color);
    return px;
  }

  private paintFloor(): Px {
    const px = new Px(FLOOR_TILE_WIDTH, FLOOR_TEXTURE_HEIGHT, this.theme.seed + 37);
    paintFloor(px, this.theme.floor);
    return px;
  }

  private paintFog(): Px {
    const px = new Px(FOG_TILE_WIDTH, FOG_TILE_HEIGHT, this.theme.seed + 41);
    paintFog(px, this.theme.fog?.color ?? 0xffffff);
    return px;
  }

  // ---------- 布局与同步 ----------

  purifyCistern(): void {
    if (this.theme.id === 'painful-village-cistern') this.artBackdrop?.clearTint();
  }

  /** 视口尺寸变化时重排（Phaser Scale.RESIZE） */
  layout(focusX = this.focusX): void {
    this.focusX = focusX;
    const width = Math.ceil(this.scene.scale.width / this.scene.cameras.main.zoom);
    this.cameraTravel = Math.max(0, this.spec.width - width, Math.ceil(focusX - width / 2));
    const height = this.viewHeight;
    const groundY = this.computeGroundY(height);
    const bucket = skyBucket(groundY);
    if (bucket !== this.skyBucket) {
      this.skyBucket = bucket;
      uploadTexture(this.scene, this.skyKey(), this.paintSky(bucket), this.toneGenerated ? 'background' : undefined);
      this.sky.setTexture(this.skyKey());
    }
    this.sky.setSize(width, groundY).setPosition(0, 0);
    if (this.artBackdrop && this.artFloor) {
      const backdrop = this.scene.textures.get(stageBackdropKey(this.theme.id)).getSourceImage();
      const floor = this.scene.textures.get(stageFloorKey(this.theme.id)).getSourceImage();
      const floorSrcH = floor.height;
      const train = /^((ghost|pirates)-train|painful-village|creeping-city|goblin-kingdom)/.test(this.theme.id);
      const town = this.theme.id === 'town';
      // 列车每间只有一幅全景。铺满可视区域，视差移动只使用画面两侧的余量。
      // 领主镜头横移时，地板跟随人物，远景按视差移动，避免露出重复的贴图边缘。
      const extra = focusX > 0 ? this.cameraTravel : 0;
      // 城镇 3100×512 与世界宽度 1:1 对齐以保证 NPC 门面锁定；其余非列车背景墙按比例贴合 groundY
      const backdropScale = train
        ? Math.max((width + extra * .35) / backdrop.width, groundY / backdrop.height)
        : !town && backdrop.height > groundY * 1.12
          ? Math.max(0.58, (groundY + 16) / backdrop.height)
          : 1;
      const backdropH = Math.ceil(backdrop.height * backdropScale);
      const floorScale = train ? Math.max(1, (width + extra) / floor.width) : 1;
      this.backdropTravel = Math.max(0, Math.floor(backdrop.width - width / backdropScale));
      this.floorTravel = Math.max(0, Math.floor(floor.width - width / floorScale));
      const backdropTop = groundY - backdropH;
      const visibleFloor = Math.max(0, height - groundY);
      const floorHeight = town || train || visibleFloor <= floorSrcH + 80 ? visibleFloor : Math.min(visibleFloor, floorSrcH);
      this.artBackdrop.setTileScale(backdropScale, backdropH / backdrop.height).setSize(width, backdropH).setPosition(0, backdropTop);
      if (this.townSky) {
        const sourceHeight = this.scene.textures.get(TOWN_SKY_KEY).getSourceImage().height;
        const skyHeight = Math.max(backdropTop, sourceHeight);
        this.townSky
          .setTileScale(1, skyHeight / sourceHeight)
          .setSize(width, skyHeight)
          .setPosition(0, backdropTop - skyHeight)
          .setVisible(backdropTop > 0);
      }
      this.artFloor
        .setTileScale(floorScale, Math.max(1, floorHeight / floorSrcH))
        .setSize(width, floorHeight)
        .setPosition(0, groundY);
      const fillHeight = visibleFloor - floorHeight;
      this.floorFill.setSize(width, fillHeight).setPosition(0, groundY + floorHeight).setVisible(fillHeight > 0);
    } else {
      const farTextureHeight = this.scene.textures.get(this.farKey).getSourceImage().height;
      this.far.setSize(width, farTextureHeight).setPosition(0, groundY - farTextureHeight);
      const midHeight = this.theme.mid.height;
      this.mid.setSize(width, midHeight).setPosition(0, groundY - midHeight);
      const floorHeight = Math.min(height - groundY, FLOOR_TEXTURE_HEIGHT);
      this.floor.setSize(width, floorHeight).setPosition(0, groundY);
      const fillHeight = height - groundY - floorHeight;
      this.floorFill.setSize(width, fillHeight).setPosition(0, groundY + floorHeight).setVisible(fillHeight > 0);
    }
    this.fog?.setSize(width, 150).setPosition(0, groundY + 46);
  }

  /** 每帧：按镜头横向滚动做视差；deltaMs 用于雾带自漂移 */
  sync(scrollX: number, deltaMs = 0): void {
    this.sky.setTilePosition(Math.round(scrollX * PARALLAX.sky), 0);
    if (this.artBackdrop && this.artFloor) {
      const floorOffset = Math.round(scrollX * PARALLAX.floor);
      const backdropOffset = this.theme.id === 'town' ? floorOffset : Math.round(scrollX * 0.35);
      if (/^((ghost|pirates)-train|painful-village|creeping-city|goblin-kingdom)/.test(this.theme.id)) {
        const maxScroll = this.cameraTravel;
        const progress = maxScroll ? Phaser.Math.Clamp(scrollX / maxScroll, 0, 1) : .5;
        const pan = Math.min(this.backdropTravel, maxScroll * .35 / this.artBackdrop.tileScaleX);
        this.artBackdrop.setTilePosition(Math.round(this.backdropTravel / 2 + (progress - .5) * pan), 0);
        this.artFloor.setTilePosition(Math.min(this.floorTravel, Math.max(0, floorOffset / this.artFloor.tileScaleX)), 0);
      } else {
        const backdropScaleX = this.artBackdrop.tileScaleX || 1;
        const floorScaleX = this.artFloor.tileScaleX || 1;
        this.artBackdrop.setTilePosition(Math.round(backdropOffset / backdropScaleX), 0);
        this.artFloor.setTilePosition(Math.round(floorOffset / floorScaleX), 0);
      }
      if (this.townSky) {
        const skyScaleX = this.townSky.tileScaleX || 1;
        this.townSky.setTilePosition(Math.round(backdropOffset / skyScaleX), 0);
      }
    } else {
      this.far.setTilePosition(Math.round(scrollX * PARALLAX.far), 0);
      this.mid.setTilePosition(Math.round(scrollX * PARALLAX.mid), 0);
      this.floor.setTilePosition(Math.round(scrollX * PARALLAX.floor), 0);
    }
    const fog = this.fog;
    if (fog && this.theme.fog) {
      this.fogDrift += this.theme.fog.speed * (deltaMs / 1000);
      fog.setTilePosition(Math.round(scrollX * PARALLAX.fog + this.fogDrift), 0);
    }
  }

  destroy(): void {
    this.sky.destroy();
    this.far.destroy();
    this.mid.destroy();
    this.floor.destroy();
    this.artBackdrop?.destroy();
    this.artFloor?.destroy();
    for (const key of this.tonedKeys) this.scene.textures.remove(key);
    this.tonedKeys.length = 0;
    this.townSky?.destroy();
    this.floorFill.destroy();
    this.fog?.destroy();
  }
}
