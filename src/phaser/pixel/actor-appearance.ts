/**
 * 城镇 & 战斗共用的 Phaser 角色外观叠加层：
 * - 离屏精灵表分段换装着色缓存（同骨骼覆盖待机 / 走动 / 奔跑 / 全部战斗招式帧）；
 * - 脚底光环（./assets/aura/*.webp）、背部天空翅膀/披风（Graphics）、头部/脸部配件挂件（./assets/avatar/*.webp）；
 * - 武器 +10/+12/+13 强化流光粒子与 4 帧动态跟随宠物（./assets/pet/*_0..3.webp）。
 */

import Phaser from 'phaser';
import type { MoveGait } from '../../sim/locomotion';
import { drawArmorHelmetOnCanvas2D } from '../../render/armor-helmet';
import { drawWeaponOnCanvas2D } from '../../render/held-weapon';
import { equipmentAtlas } from '../combat-view/loot';
import { equipmentFrame, itemIconFor } from '../../data/icons';
import { weaponArtItem } from '../../data/appearance';
import {
  heroAnchorFor,
  shouldOverlayWeaponArt,
  WEAPON_TYPE_SCALE,
  accessoryForSlot,
  enhanceGlowStyle,
  type BackWingStyle,
  type ResolvedAppearance,
} from '../../data/appearance';
import {
  armorHelmetPaletteOf,
  extractAndEraseHeroBlade,
  recolorSpriteSheetData,
  type BladeSpan,
} from '../../data/appearance-pixels';
import {
  HERO_IDLE_FRAME,
  SWORDMASTER_COSTUME_PAD,
  SWORDMASTER_FRAME,
  SWORDMASTER_SHEET_KEY,
  auraArtKey,
  avatarAccKey,
  hasHeroIdleArt,
  hasHeroMoveArt,
  hasHeroWalkArt,
  heroIdleSheetKey,
  heroMoveSheetKey,
  heroWalkSheetKey,
  petFrameKey,
  weaponArtKey,
} from '../assets';
import type { StageProjection, Placed } from '../ysort';
import type { ActorSprite } from './actor-view';

interface SheetSpec {
  readonly key: string;
  readonly frame: { readonly width: number; readonly height: number };
}

function costumeSheetKey(baseKey: string, bodyKey: string): string {
  return `costume:${baseKey}:${bodyKey}`;
}


export function getOrCreateCostumeSheet(
  scene: Phaser.Scene,
  spec: SheetSpec,
  appearance: ResolvedAppearance,
  facing: 1 | -1 = 1,
): string {
  const { key: baseKey, frame } = spec;
  if (!scene.textures.exists(baseKey)) return baseKey;

  const overlayWeapon = shouldOverlayWeaponArt(appearance);
  const modelId = appearance.modelId || appearance.characterId;
  const isSwordmasterSheet =
    appearance.characterId === 'swordmaster' &&
    (baseKey === SWORDMASTER_SHEET_KEY || baseKey === heroWalkSheetKey('swordmaster'));
  const isSwordOverlaySheet =
    overlayWeapon &&
    (modelId === 'sword' || modelId === 'sword-female') &&
    (baseKey === heroIdleSheetKey(modelId) ||
      baseKey === heroWalkSheetKey(modelId) ||
      baseKey === heroMoveSheetKey(modelId));
  const isBladeOverlaySheet = isSwordmasterSheet || isSwordOverlaySheet;

  const hasRecolor =
    isBladeOverlaySheet ||
    appearance.topSet !== null ||
    appearance.bottomSet !== null ||
    appearance.shoesSet !== null ||
    appearance.armorSlots.shoulder.rarity !== null ||
    appearance.armorSlots.top.rarity !== null ||
    appearance.armorSlots.belt.rarity !== null ||
    appearance.armorSlots.bottom.rarity !== null ||
    appearance.armorSlots.shoes.rarity !== null ||
    appearance.weaponCosmetic !== null ||
    appearance.weaponRarity !== null;
  if (!hasRecolor) return baseKey;

  const cacheKey = costumeSheetKey(baseKey, `${appearance.bodyKey}${isSwordmasterSheet && facing === -1 ? ':L' : ''}`);
  if (scene.textures.exists(cacheKey)) return cacheKey;

  const baseTex = scene.textures.get(baseKey);
  const source = baseTex.getSourceImage() as HTMLImageElement | HTMLCanvasElement | undefined;
  if (!source) return baseKey;
  const width = (source as HTMLImageElement).naturalWidth || source.width;
  const height = (source as HTMLImageElement).naturalHeight || source.height;
  if (!width || !height) return baseKey;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return baseKey;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0);
  const imgData = ctx.getImageData(0, 0, width, height);
  const cols = Math.max(1, Math.floor(width / frame.width));
  const rows = Math.max(1, Math.floor(height / frame.height));

  // 先提取全部姿态帧的握柄→剑尖并擦除原青色光剑（避免内芯白条被防具色板误染），再分段着色护甲
  const bladeSpans: { col: number; row: number; span: BladeSpan }[] = [];
  if (isBladeOverlaySheet) {
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const span = extractAndEraseHeroBlade(modelId, imgData.data, width, {
          x: col * frame.width,
          y: row * frame.height,
          width: frame.width,
          height: frame.height,
        }, baseKey !== SWORDMASTER_SHEET_KEY ? 'walk' : row === 0 ? 'idle' : row === 1 ? 'move' : undefined, facing);
        if (span) bladeSpans.push({ col, row, span });
      }
    }
  }

  recolorSpriteSheetData(imgData.data, width, height, frame.width, frame.height, appearance);
  ctx.putImageData(imgData, 0, 0);

  let outCanvas = canvas;
  let outFrameW = frame.width;
  let outFrameH = frame.height;
  let padX = 0;
  let padTop = 0;

  // 剑魂图集外扩独立单元格边距，防止加长武器剑尖被切头或串入相邻帧
  if (isSwordmasterSheet) {
    padX = SWORDMASTER_COSTUME_PAD.x;
    padTop = SWORDMASTER_COSTUME_PAD.top;
    outFrameW = frame.width + padX * 2;
    outFrameH = frame.height + padTop + SWORDMASTER_COSTUME_PAD.bottom;
    const expanded = document.createElement('canvas');
    expanded.width = cols * outFrameW;
    expanded.height = rows * outFrameH;
    const ectx = expanded.getContext('2d');
    if (ectx) {
      ectx.imageSmoothingEnabled = false;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          ectx.drawImage(
            canvas,
            col * frame.width,
            row * frame.height,
            frame.width,
            frame.height,
            col * outFrameW + padX,
            row * outFrameH + padTop,
            frame.width,
            frame.height,
          );
        }
      }
      outCanvas = expanded;
    } else {
      padX = 0;
      padTop = 0;
      outFrameW = frame.width;
      outFrameH = frame.height;
    }
  }

  const outCtx = outCanvas.getContext('2d');
  if (outCtx && bladeSpans.length > 0 && appearance.weaponArtKey) {
    const item = weaponArtItem(appearance.weaponArtKey);
    const index = equipmentFrame(item?.id);
    const wKey = index !== undefined ? equipmentAtlas : item ? itemIconFor(item) : weaponArtKey(appearance.weaponArtKey);
    if (scene.textures.exists(wKey)) {
      const wSrc = scene.textures.get(wKey).getSourceImage() as HTMLImageElement | HTMLCanvasElement | undefined;
      if (wSrc) {
        const frame = scene.textures.get(wKey).get(index);
        const wW = frame.cutWidth;
        const wH = frame.cutHeight;
        const typeScale = (appearance.weaponType ? WEAPON_TYPE_SCALE[appearance.weaponType] : undefined) ?? 1;
        const enhStyle = enhanceGlowStyle(Math.max(appearance.weaponEnhance, appearance.weaponAmplify));
        for (const entry of bladeSpans) {
          const cellX = entry.col * outFrameW;
          const cellY = entry.row * outFrameH;
          outCtx.save();
          outCtx.beginPath();
          outCtx.rect(cellX, cellY, outFrameW, outFrameH);
          outCtx.clip();
          drawWeaponOnCanvas2D(
            outCtx,
            wSrc,
            wW,
            wH,
            {
              behindHand: entry.span.behindHand,
              hiltX: cellX + padX + entry.span.hiltX,
              hiltY: cellY + padTop + entry.span.hiltY,
              tipX: cellX + padX + entry.span.tipX,
              tipY: cellY + padTop + entry.span.tipY,
            },
            typeScale,
            enhStyle,
            item ? { x: frame.cutX, y: frame.cutY } : undefined,
          );
          outCtx.restore();
        }
      }
    }
  }

  const ct = scene.textures.addCanvas(cacheKey, outCanvas);
  if (!ct) return baseKey;

  let idx = 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      ct.add(idx, 0, col * outFrameW, row * outFrameH, outFrameW, outFrameH);
      idx += 1;
    }
  }
  const isPixelArtSheet =
    baseKey === SWORDMASTER_SHEET_KEY || baseKey === heroWalkSheetKey('swordmaster');
  ct.setFilter(isPixelArtSheet ? Phaser.Textures.FilterMode.NEAREST : Phaser.Textures.FilterMode.LINEAR);
  return cacheKey;
}

function heroSheetSpecsFor(characterId: string): SheetSpec[] {
  const list: SheetSpec[] = [];
  if (characterId === 'swordmaster') {
    list.push({ key: SWORDMASTER_SHEET_KEY, frame: SWORDMASTER_FRAME });
  }
  if (hasHeroIdleArt(characterId)) {
    list.push({ key: heroIdleSheetKey(characterId), frame: HERO_IDLE_FRAME });
  }
  if (hasHeroWalkArt(characterId)) {
    list.push({
      key: heroWalkSheetKey(characterId),
      frame: characterId === 'swordmaster' ? SWORDMASTER_FRAME : HERO_IDLE_FRAME,
    });
  }
  if (hasHeroMoveArt(characterId)) {
    list.push({ key: heroMoveSheetKey(characterId), frame: HERO_IDLE_FRAME });
  }
  return list;
}

export class HeroAppearanceOverlay {
  private readonly scene: Phaser.Scene;
  private readonly sprite: ActorSprite;
  private readonly projection: StageProjection;

  private readonly auraImg: Phaser.GameObjects.Image;
  private readonly auraPlaced: Placed;
  private readonly wingsGfx: Phaser.GameObjects.Graphics;
  private readonly wingsPlaced: Placed;
  private readonly hairImg: Phaser.GameObjects.Image;
  private readonly hairPlaced: Placed;
  private readonly faceImg: Phaser.GameObjects.Image;
  private readonly facePlaced: Placed;
  private readonly hatImg: Phaser.GameObjects.Image;
  private readonly hatPlaced: Placed;
  private readonly glowGfx: Phaser.GameObjects.Graphics;
  private readonly glowPlaced: Placed;
  private readonly petImg: Phaser.GameObjects.Image;
  private readonly petPlaced: Placed;

  private lastBodyKey = '';
  private lastBodyFacing: 1 | -1 = 1;
  private petPos: { x: number; y: number } | null = null;
  private petFrameIndex = -1;
  private petLastId = '';

  constructor(scene: Phaser.Scene, sprite: ActorSprite, projection: StageProjection, initialPos: { x: number; y: number }) {
    this.scene = scene;
    this.sprite = sprite;
    this.projection = projection;

    this.auraImg = scene.add.image(initialPos.x, 0, '__DEFAULT').setOrigin(0.5, 0.55).setVisible(false);
    this.auraPlaced = { object: this.auraImg, y: initialPos.y, z: 0, depthOffset: -0.35 };

    this.wingsGfx = scene.add.graphics({ x: initialPos.x, y: 0 }).setVisible(false);
    this.wingsPlaced = { object: this.wingsGfx, y: initialPos.y, z: 0, depthOffset: -0.15 };

    this.hairImg = scene.add.image(initialPos.x, 0, '__DEFAULT').setOrigin(0.5, 0.5).setVisible(false);
    this.hairPlaced = { object: this.hairImg, y: initialPos.y, z: 0, depthOffset: 0.12 };

    this.faceImg = scene.add.image(initialPos.x, 0, '__DEFAULT').setOrigin(0.5, 0.5).setVisible(false);
    this.facePlaced = { object: this.faceImg, y: initialPos.y, z: 0, depthOffset: 0.14 };

    this.hatImg = scene.add.image(initialPos.x, 0, '__DEFAULT').setOrigin(0.5, 0.5).setVisible(false);
    this.hatPlaced = { object: this.hatImg, y: initialPos.y, z: 0, depthOffset: 0.16 };

    this.glowGfx = scene.add.graphics({ x: initialPos.x, y: 0 }).setVisible(false);
    this.glowPlaced = { object: this.glowGfx, y: initialPos.y, z: 0, depthOffset: 0.18 };

    this.petImg = scene.add.image(initialPos.x - 44, 0, '__DEFAULT').setOrigin(0.5, 0.9).setVisible(false);
    this.petPlaced = { object: this.petImg, y: initialPos.y - 6, z: 0, depthOffset: -0.05 };

    projection.add(this.auraPlaced);
    projection.add(this.wingsPlaced);
    projection.add(this.hairPlaced);
    projection.add(this.facePlaced);
    projection.add(this.hatPlaced);
    projection.add(this.glowPlaced);
    projection.add(this.petPlaced);
  }

  private drawWings(style: BackWingStyle, facing: 1 | -1, timeMs: number): void {
    const g = this.wingsGfx;
    g.clear();
    if (!style) {
      g.setVisible(false);
      return;
    }
    g.setVisible(true);
    const flap = Math.sin(timeMs * 0.0045) * 0.08;

    if (style === 'sky1') {
      for (const dir of [-1, 1]) {
        const s = dir * (1 + (dir === -facing ? 0.08 : -0.05));
        g.fillStyle(0xfef3c7, 0.92);
        g.lineStyle(1.4, 0xffd24a, 0.96);
        for (let i = 0; i < 3; i++) {
          const oy = -10 + i * 9;
          const reach = (36 - i * 6) * s;
          const tipY = oy - 22 + i * 10 - flap * 24;
          const pts = [
            new Phaser.Math.Vector2(2 * s, oy),
            new Phaser.Math.Vector2(reach * 0.6, tipY - 5),
            new Phaser.Math.Vector2(reach, tipY),
            new Phaser.Math.Vector2(reach * 0.55, oy + 7),
            new Phaser.Math.Vector2(3 * s, oy + 7),
          ];
          g.fillPoints(pts, true);
          g.strokePoints(pts, true);
        }
      }
      return;
    }

    if (style === 'sky2') {
      for (const dir of [-1, 1]) {
        const s = dir;
        g.fillStyle(0x4c1d95, 0.92);
        g.lineStyle(1.5, 0xe879f9, 0.95);
        const fy = flap * 20;
        const pts = [
          new Phaser.Math.Vector2(2 * s, 0),
          new Phaser.Math.Vector2(18 * s, -24 - fy),
          new Phaser.Math.Vector2(38 * s, -28 - fy),
          new Phaser.Math.Vector2(30 * s, -10),
          new Phaser.Math.Vector2(36 * s, -2),
          new Phaser.Math.Vector2(22 * s, 8),
          new Phaser.Math.Vector2(24 * s, 16),
          new Phaser.Math.Vector2(3 * s, 9),
        ];
        g.fillPoints(pts, true);
        g.strokePoints(pts, true);
      }
      return;
    }

    const fill = style === 'spring' ? 0xdc2626 : style === 'summer' ? 0x38bdf8 : 0x314586;
    const stroke = style === 'spring' ? 0xfacc15 : style === 'summer' ? 0xe0f2fe : 0xf472b6;
    for (const dir of [-1, 1]) {
      const s = dir;
      g.fillStyle(fill, 0.84);
      g.lineStyle(1.4, stroke, 0.9);
      const pts = [
        new Phaser.Math.Vector2(2 * s, -6),
        new Phaser.Math.Vector2(20 * s, 2),
        new Phaser.Math.Vector2(24 * s + Math.sin(timeMs * 0.005) * 3, 24),
        new Phaser.Math.Vector2(11 * s, 28),
        new Phaser.Math.Vector2(2 * s, 6),
      ];
      g.fillPoints(pts, true);
      g.strokePoints(pts, true);
    }
  }

  private syncAccSlot(
    img: Phaser.GameObjects.Image,
    placed: Placed,
    slot: 'hair' | 'face' | 'hat',
    setId: ResolvedAppearance['hatSet'],
    x: number,
    y: number,
    z: number,
    facing: 1 | -1,
    anchor: { readonly headDx: number; readonly headDy: number },
    tiltRad: number,
    hidden: boolean,
  ): void {
    const spec = !hidden ? accessoryForSlot(slot, setId) : null;
    if (!spec) {
      img.setVisible(false);
      return;
    }
    const key = avatarAccKey(spec.key);
    if (!this.scene.textures.exists(key)) {
      img.setVisible(false);
      return;
    }
    if (img.texture.key !== key) img.setTexture(key);
    img.setVisible(true);
    img.setScale(spec.scale);
    img.setFlipX(facing === -1);
    img.setRotation(facing * (spec.angleRad + tiltRad));
    img.x = x + facing * (anchor.headDx + spec.dx);
    placed.y = y;
    placed.z = z - (anchor.headDy + spec.dy);
  }

  sync(
    appearance: ResolvedAppearance,
    x: number,
    y: number,
    z: number,
    facing: 1 | -1,
    timeMs: number,
    isDead = false,
    gait: MoveGait = 'idle',
  ): void {
    const effModelId = appearance.modelId || appearance.characterId;
    if (appearance.bodyKey !== this.lastBodyKey || (effModelId === 'swordmaster' && facing !== this.lastBodyFacing)) {
      this.lastBodyKey = appearance.bodyKey;
      this.lastBodyFacing = facing;
      const overrides: Record<string, string> = {};
      for (const spec of heroSheetSpecsFor(effModelId)) {
        overrides[spec.key] = getOrCreateCostumeSheet(this.scene, spec, appearance, facing);
      }
      this.sprite.setSheetOverrides(overrides);
    }

    const anchor = heroAnchorFor(appearance.modelId || appearance.characterId, appearance.characterId);
    const running = !isDead && gait === 'run';
    const walking = !isDead && gait === 'walk';
    const walkOffset = walking ? this.sprite.walkOverlayOffset() : { bobZ: 0, tiltRad: 0 };
    const effZ = z + walkOffset.bobZ;
    const effHead = running
      ? { headDx: anchor.headDx + anchor.runHeadDx, headDy: anchor.headDy + anchor.runHeadDy }
      : anchor;
    const effBackDx = running ? anchor.backDx + anchor.runBackDx : anchor.backDx;
    const effBackDy = running ? anchor.backDy + anchor.runBackDy : anchor.backDy;
    const effTilt = running ? anchor.runHeadTiltRad : walkOffset.tiltRad;

    // 1. 脚底光环
    if (!isDead && appearance.auraId && this.scene.textures.exists(auraArtKey(appearance.auraId))) {
      const aKey = auraArtKey(appearance.auraId);
      if (this.auraImg.texture.key !== aKey) this.auraImg.setTexture(aKey);
      const pulse = 0.54 + Math.sin(timeMs * 0.005) * 0.025;
      this.auraImg.setVisible(true).setScale(pulse, pulse * 0.56).setAlpha(0.92);
      this.auraImg.x = x;
      this.auraPlaced.y = y;
      this.auraPlaced.z = 0;
    } else {
      this.auraImg.setVisible(false);
    }

    // 2. 背部翅膀
    this.wingsGfx.x = x + facing * effBackDx;
    this.wingsPlaced.y = y;
    this.wingsPlaced.z = effZ - effBackDy;
    this.drawWings(isDead ? null : appearance.wingStyle, facing, timeMs);

    // 3. 头/发/脸挂件
    this.syncAccSlot(this.hairImg, this.hairPlaced, 'hair', appearance.hairSet, x, y, effZ, facing, effHead, effTilt, isDead);
    this.syncAccSlot(this.faceImg, this.facePlaced, 'face', appearance.faceSet, x, y, effZ, facing, effHead, effTilt, isDead);
    if (appearance.hatSet) {
      this.syncAccSlot(this.hatImg, this.hatPlaced, 'hat', appearance.hatSet, x, y, effZ, facing, effHead, effTilt, isDead);
    } else {
      this.syncArmorHelmet(appearance, x, y, effZ, facing, effHead, effTilt, isDead);
    }

    // 4. 高强流光火花
    const enh = !isDead ? enhanceGlowStyle(Math.max(appearance.weaponEnhance, appearance.weaponAmplify)) : null;
    this.glowGfx.clear();
    if (enh && enh.level >= 10) {
      this.glowGfx.setVisible(true);
      this.glowGfx.x = x;
      this.glowPlaced.y = y;
      this.glowPlaced.z = effZ;
      const count = enh.level >= 13 ? 5 : enh.level >= 12 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const phase = ((timeMs * 0.0018 + i / count) % 1 + 1) % 1;
        const sx = facing * (14 + Math.sin(timeMs * 0.005 + i * 2.1) * 14);
        const sy = -36 - phase * 42;
        this.glowGfx.fillStyle(enh.colorHex, (1 - phase) * 0.85 * enh.intensity).fillCircle(sx, sy, enh.level >= 13 ? 2.2 : 1.6);
      }
    } else {
      this.glowGfx.setVisible(false);
    }

    // 5. 跟随宠物（平滑尾随 + 4帧动画）
    if (appearance.petId) {
      const targetX = x - facing * 46;
      const targetY = y - 8;
      if (!this.petPos) this.petPos = { x: targetX, y: targetY };
      this.petPos.x += (targetX - this.petPos.x) * 0.14;
      this.petPos.y += (targetY - this.petPos.y) * 0.14;

      const fIdx = Math.floor(timeMs / 200) % 4;
      const pKey = petFrameKey(appearance.petId, fIdx);
      if (this.scene.textures.exists(pKey)) {
        if (this.petLastId !== appearance.petId || this.petFrameIndex !== fIdx) {
          this.petLastId = appearance.petId;
          this.petFrameIndex = fIdx;
          this.petImg.setTexture(pKey);
        }
        const bob = Math.sin(timeMs * 0.006) * 4 + 8;
        this.petImg.setVisible(true).setScale(0.42).setFlipX(facing === -1);
        this.petImg.x = Math.round(this.petPos.x);
        this.petPlaced.y = this.petPos.y;
        this.petPlaced.z = bob;
      } else {
        this.petImg.setVisible(false);
      }
    } else {
      this.petImg.setVisible(false);
      this.petPos = null;
    }

    this.projection.apply();
  }

  private syncArmorHelmet(
    appearance: ResolvedAppearance,
    x: number,
    y: number,
    z: number,
    facing: 1 | -1,
    anchor: { readonly headDx: number; readonly headDy: number },
    tiltRad: number,
    isDead: boolean,
  ): void {
    const helmPal = !isDead ? armorHelmetPaletteOf(appearance) : null;
    if (!helmPal) {
      this.hatImg.setVisible(false);
      return;
    }
    const texKey = `armor-helm:${helmPal.primary.join(',')}:${helmPal.trim.join(',')}`;
    if (!this.scene.textures.exists(texKey)) {
      const c = document.createElement('canvas');
      c.width = 48;
      c.height = 36;
      const ctx = c.getContext('2d');
      if (ctx) drawArmorHelmetOnCanvas2D(ctx, 48, 36, helmPal);
      const tex = this.scene.textures.addCanvas(texKey, c);
      tex?.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    if (this.hatImg.texture.key !== texKey) this.hatImg.setTexture(texKey);
    this.hatImg
      .setVisible(true)
      .setScale(0.46)
      .setFlipX(facing === -1)
      .setRotation(facing * tiltRad);
    this.hatImg.x = x + facing * anchor.headDx;
    this.hatPlaced.y = y;
    this.hatPlaced.z = z - anchor.headDy + 12;
  }

  destroy(): void {
    this.projection.remove(this.auraPlaced);
    this.projection.remove(this.wingsPlaced);
    this.projection.remove(this.hairPlaced);
    this.projection.remove(this.facePlaced);
    this.projection.remove(this.hatPlaced);
    this.projection.remove(this.glowPlaced);
    this.projection.remove(this.petPlaced);
    this.auraImg.destroy();
    this.wingsGfx.destroy();
    this.hairImg.destroy();
    this.faceImg.destroy();
    this.hatImg.destroy();
    this.glowGfx.destroy();
    this.petImg.destroy();
  }
}
