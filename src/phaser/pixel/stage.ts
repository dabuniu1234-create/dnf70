/**
 * 像素舞台：一个场景的整套装景（天空 / 远景 / 中景 / 地面 / 前景雾 / 暗角）。
 *
 * - 所有层都是屏幕固定（scrollFactor 0）的 TileSprite，用 tilePositionX 做视差：
 *   天空 0.03 · 远景 0.12 · 中景 0.4 · 地面 1.0 · 前景雾 1.25（+ 自漂移）；
 * - 纹理按主题 + 尺寸桶缓存在 TextureManager 里（场景重启 / 切副本不重画），只在首次生成；
 * - 地面后缘（y = 0）的屏幕 y 仍是 groundY，与 StageProjection 的 screenY = groundY + y − z 对齐。
 * 本类只做表现：不读规则状态，由场景每帧把 camera.scrollX 交给 sync()。
 */

import Phaser from 'phaser';
import { DEFAULT_BOUNDS, ROOM } from '../../sim/player';
import { hasStageArt, stageBackdropKey, stageFloorKey, TOWN_SKY_KEY } from '../assets';
import { FLOOR_TEXTURE_HEIGHT, FLOOR_TILE_WIDTH, paintFloor } from './floor';
import { FOG_TILE_HEIGHT, FOG_TILE_WIDTH, paintFog, paintVignette } from './fog';
import { MID_TILE_WIDTH, paintMid } from './mid';
import { Px } from './px';
import { FAR_TILE_WIDTH, paintFar, paintSky, SKY_TILE_WIDTH } from './sky';
import { getTheme, type StageTheme } from './themes';

export interface StageSpec {
  width: number;
  depth: number;
  wallHeight: number;
  bounds: typeof DEFAULT_BOUNDS;
}

export const DEFAULT_STAGE: StageSpec = {
  width: ROOM.width,
  depth: ROOM.depth,
  wallHeight: ROOM.wallHeight,
  bounds: DEFAULT_BOUNDS,
};

/** 视差系数 */
export const PARALLAX = { sky: 0.03, far: 0.12, mid: 0.4, floor: 1, fog: 1.25 } as const;
/** 层深度（实体 depth = round(y) ∈ 0..140，调试框 -500，飘字 10000） */
export const STAGE_DEPTH = { sky: -1000, far: -990, mid: -980, floor: -970, floorFill: -975, fog: 300, vignette: 5000 } as const;

/** 把帧缓冲上传成 Phaser 纹理（已存在则跳过） */
function uploadTexture(scene: Phaser.Scene, key: string, px: Px): void {
  if (scene.textures.exists(key)) return;
  const texture = scene.textures.createCanvas(key, px.width, px.height);
  if (!texture) return;
  const image = new ImageData(px.width, px.height);
  image.data.set(px.data);
  texture.context.putImageData(image, 0, 0);
  texture.refresh();
}

function skyBucket(height: number): number {
  return Math.max(128, Math.ceil(height / 64) * 64);
}

export function applyGameplayZoom(scene: Phaser.Scene): void {
  // 左上角作镜头原点，让地面、固定视差层和交互区共用同一套世界坐标。
  const { width, height } = scene.scale;
  const zoom = Math.max(1, Math.min(1.25, width / 520, height / 440));
  const camera = scene.cameras.main;
  camera.setOrigin(0, 0);
  if (camera.zoom === zoom) return;
  camera.setZoom(zoom);
  // 缩放变化时按实际显示尺寸重绘文字，避免放大旧字纹理。Canvas 渲染器还会读取纹理源的倍率。
  for (const child of scene.children.list) {
    if (child instanceof Phaser.GameObjects.Text && child.style.resolution !== zoom) {
      child.frame.source.resolution = zoom;
      child.setResolution(zoom);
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
  private readonly townSky?: Phaser.GameObjects.TileSprite;
  private readonly floorFill: Phaser.GameObjects.Rectangle;
  private readonly fog?: Phaser.GameObjects.TileSprite;
  private readonly vignette?: Phaser.GameObjects.Image;
  private fogDrift = 0;
  private skyBucket = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    themeId: string,
    spec: StageSpec = DEFAULT_STAGE,
  ) {
    this.spec = spec;
    this.theme = getTheme(themeId);
    const theme = this.theme;
    this.skyBucket = skyBucket(this.computeGroundY(this.viewHeight));
    uploadTexture(scene, this.skyKey(), this.paintSky(this.skyBucket));
    uploadTexture(scene, this.farKey, this.paintFar());
    uploadTexture(scene, this.midKey, this.paintMid());
    uploadTexture(scene, this.floorKey, this.paintFloor());
    if (theme.fog) uploadTexture(scene, this.fogKey, this.paintFog());

    const fixed = (key: string, depth: number): Phaser.GameObjects.TileSprite => scene.add.tileSprite(0, 0, 1, 1, key).setOrigin(0, 0).setScrollFactor(0).setDepth(depth);
    this.sky = fixed(this.skyKey(), STAGE_DEPTH.sky);
    this.far = fixed(this.farKey, STAGE_DEPTH.far);
    this.mid = fixed(this.midKey, STAGE_DEPTH.mid);
    this.floor = fixed(this.floorKey, STAGE_DEPTH.floor);

    const bKey = stageBackdropKey(theme.id);
    const fKey = stageFloorKey(theme.id);
    if (hasStageArt(theme.id) && scene.textures.exists(bKey) && scene.textures.exists(fKey)) {
      this.artBackdrop = fixed(bKey, STAGE_DEPTH.mid + 2);
      this.artFloor = fixed(fKey, STAGE_DEPTH.floor + 2);
      if (theme.id === 'town' && scene.textures.exists(TOWN_SKY_KEY)) {
        this.townSky = fixed(TOWN_SKY_KEY, STAGE_DEPTH.mid + 1);
      }
      this.far.setVisible(false);
      this.mid.setVisible(false);
      this.floor.setVisible(false);
    }

    this.floorFill = scene.add.rectangle(0, 0, 1, 1, theme.floor.apron, 1).setOrigin(0, 0).setScrollFactor(0).setDepth(STAGE_DEPTH.floorFill);
    this.fog = theme.fog ? fixed(this.fogKey, STAGE_DEPTH.fog).setAlpha(theme.fog.alpha) : undefined;
    if (theme.id !== 'town') {
      this.ensureVignette();
      this.vignette = scene.add.image(0, 0, this.vignetteKey).setOrigin(0, 0).setScrollFactor(0).setDepth(STAGE_DEPTH.vignette);
    }
    scene.cameras.main.setBackgroundColor(theme.sky.top);
    this.layout();
  }

  private get viewHeight(): number {
    return Math.ceil(this.scene.scale.height / this.scene.cameras.main.zoom);
  }

  /** 地面后缘（y=0）在屏幕上的 y：地面带贴在视口下方，留出后墙高度；小视口也能放下整条地面带 */
  get groundY(): number {
    return this.computeGroundY(this.viewHeight);
  }

  private computeGroundY(viewHeight: number): number {
    const front = this.spec.depth + 60;
    return Math.round(Math.max(this.spec.wallHeight * 0.6, Math.min(viewHeight * 0.72, viewHeight - front - 12)));
  }

  // ---------- 纹理键 ----------

  private skyKey(): string {
    return `pxsky:${this.theme.id}:${this.skyBucket}`;
  }
  private get farKey(): string {
    return `pxfar:${this.theme.id}`;
  }
  private get midKey(): string {
    return `pxmid:${this.theme.id}`;
  }
  private get floorKey(): string {
    return `pxfloor:${this.theme.id}`;
  }
  private get fogKey(): string {
    return `pxfog:${this.theme.id}`;
  }
  private get vignetteKey(): string {
    return `pxvig:${this.scene.scale.width}x${this.scene.scale.height}`;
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

  /** 暗角按视口尺寸生成；尺寸变化时删旧建新并重新绑定 */
  private ensureVignette(): void {
    const key = this.vignetteKey;
    if (this.scene.textures.exists(key)) return;
    // 只保留一个尺寸的暗角，避免反复 resize 堆积纹理
    for (const existing of this.scene.textures.getTextureKeys()) {
      if (existing.startsWith('pxvig:')) this.scene.textures.remove(existing);
    }
    const width = Math.max(1, this.scene.scale.width);
    const height = Math.max(1, this.scene.scale.height);
    const px = new Px(width, height, 99);
    paintVignette(px, 0.6);
    uploadTexture(this.scene, key, px);
  }

  // ---------- 布局与同步 ----------

  /** 视口尺寸变化时重排（Phaser Scale.RESIZE） */
  layout(): void {
    const width = Math.ceil(this.scene.scale.width / this.scene.cameras.main.zoom);
    const height = this.viewHeight;
    const groundY = this.computeGroundY(height);
    const bucket = skyBucket(groundY);
    if (bucket !== this.skyBucket) {
      this.skyBucket = bucket;
      uploadTexture(this.scene, this.skyKey(), this.paintSky(bucket));
      this.sky.setTexture(this.skyKey());
    }
    this.sky.setSize(width, groundY).setPosition(0, 0);
    if (this.artBackdrop && this.artFloor) {
      const backdropH = this.scene.textures.get(stageBackdropKey(this.theme.id)).getSourceImage().height;
      const floorSrcH = this.scene.textures.get(stageFloorKey(this.theme.id)).getSourceImage().height;
      const town = this.theme.id === 'town';
      const backdropTop = groundY - backdropH;
      const visibleFloor = Math.max(0, height - groundY);
      const floorHeight = town ? visibleFloor : Math.min(visibleFloor, floorSrcH);
      this.artBackdrop.setSize(width, backdropH).setPosition(0, backdropTop);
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
        .setTileScale(1, Math.max(1, floorHeight / floorSrcH))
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
    if (this.vignette) {
      this.ensureVignette();
      this.vignette.setTexture(this.vignetteKey).setPosition(0, 0).setDisplaySize(width, height);
    }
  }

  /** 每帧：按镜头横向滚动做视差；deltaMs 用于雾带自漂移 */
  sync(scrollX: number, deltaMs = 0): void {
    this.sky.setTilePosition(Math.round(scrollX * PARALLAX.sky), 0);
    if (this.artBackdrop && this.artFloor) {
      const floorOffset = Math.round(scrollX * PARALLAX.floor);
      const backdropOffset = this.theme.id === 'town' ? floorOffset : Math.round(scrollX * 0.35);
      this.artBackdrop.setTilePosition(backdropOffset, 0);
      this.artFloor.setTilePosition(floorOffset, 0);
      this.townSky?.setTilePosition(backdropOffset, 0);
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
    this.townSky?.destroy();
    this.floorFill.destroy();
    this.fog?.destroy();
    this.vignette?.destroy();
  }
}
