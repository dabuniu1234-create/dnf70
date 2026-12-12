import { mapBaseProfessions } from '../data/characters/base-professions';
/**
 * 统一 DOM 角色换装预览组件（商城试穿 & 个人信息面板共用）：
 * 1. 脚底光环（./assets/aura/<id>.webp）
 * 2. 背部天空翅膀 / 披风层（Canvas 矢量绘制）
 * 3. 分段重着色角色主体（支持上衣/下装/鞋子三段混搭、装备品级着色、武器外观与 +10/+12/+13 流光）
 * 4. 头部帽子 / 发饰 / 脸部墨镜等锚点挂件（./assets/avatar/<set>_<slot>.webp）
 * 5. 4 帧动态跟随宠物（./assets/pet/<id>_0..3.webp）
 */

import {
  AVATAR_SET_THEMES,
} from '../data/cash-shop';
import type { CharacterId } from '../data/characters';
import {
  accessoryForSlot,
  enhanceGlowStyle,
  WEAPON_TYPE_SCALE,
  weaponArtPath,
  type BackWingStyle,
  type EnhanceGlowStyle,
  type ResolvedAppearance,
} from '../data/appearance';
import { extractAndEraseSwordmasterBlade, recolorHeroFramePixels, type BladeSpan } from '../data/appearance-pixels';
import { el } from './dom';

interface HeroCropSpec {
  readonly file: string;
  readonly crop: readonly [number, number, number, number];
  /** 离屏合成额外留白 [left, top, right, bottom]，防止加长武器剑尖被裁切 */
  readonly pad?: readonly [number, number, number, number];
  /** 脸部中心在合成画布内的归一化百分比坐标，确保不同职业配件对齐 */
  readonly facePct: readonly [number, number];
  readonly backPct: readonly [number, number];
}

const HERO_CROPS: Readonly<Record<CharacterId, HeroCropSpec>> = {
  ...mapBaseProfessions<HeroCropSpec>(({ id }) => ({ file: `${id}-idle`, crop: [0, 0, 384, 288], facePct: [0.5, 0.28], backPct: [0.46, 0.45] })),
  swordmaster: {
    file: 'swordmaster-c',
    crop: [56, 4, 102, 134],
    pad: [10, 46, 52, 6],
    facePct: [0.335, 0.453],
    backPct: [0.279, 0.572],
  },
  berserker: {
    file: 'berserker-idle',
    crop: [92, 48, 194, 224],
    facePct: [0.58, 0.22],
    backPct: [0.44, 0.42],
  },
  asura: {
    file: 'asura-idle',
    crop: [83, 38, 220, 236],
    facePct: [0.45, 0.24],
    backPct: [0.38, 0.43],
  },
};

const imageCache = new Map<string, Promise<HTMLImageElement>>();

function loadCachedImage(src: string): Promise<HTMLImageElement> {
  let cached = imageCache.get(src);
  if (!cached) {
    cached = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (err) => reject(err);
      img.src = src;
    });
    imageCache.set(src, cached);
  }
  return cached;
}

function drawWeaponOnCanvas2D(
  ctx: CanvasRenderingContext2D,
  weaponImg: CanvasImageSource,
  imgW: number,
  imgH: number,
  span: BladeSpan,
  typeScale: number,
  enhStyle: EnhanceGlowStyle | null,
): void {
  const dx = span.tipX - span.hiltX;
  const dy = span.tipY - span.hiltY;
  const len = Math.hypot(dx, dy);
  if (len < 6 || imgW <= 0 || imgH <= 0) return;

  const angle = Math.atan2(dy, dx);
  const drawLen = len * typeScale;
  const scaleX = drawLen / (imgW * 0.74);
  const scaleY = scaleX;

  ctx.save();
  ctx.translate(span.hiltX, span.hiltY);
  ctx.rotate(angle);
  if (enhStyle && enhStyle.level >= 10) {
    ctx.shadowColor = enhStyle.colorCss;
    ctx.shadowBlur = enhStyle.level >= 13 ? 3.5 : enhStyle.level >= 12 ? 2.2 : 1.4;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(weaponImg, -imgW * 0.22 * scaleX, -imgH * 0.5 * scaleY, imgW * scaleX, imgH * scaleY);
  ctx.restore();
}

function drawBackWingsOnCanvas(canvas: HTMLCanvasElement, style: BackWingStyle): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!style) return;

  const cx = w * 0.5;
  const cy = h * 0.56;

  if (style === 'sky1') {
    // 苍穹之翼（天1）：圣洁白金六翼光羽
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(dir, 1);
      const grad = ctx.createLinearGradient(0, -40, 62, 26);
      grad.addColorStop(0, 'rgba(255, 244, 194, 0.96)');
      grad.addColorStop(0.55, 'rgba(255, 214, 92, 0.88)');
      grad.addColorStop(1, 'rgba(255, 248, 220, 0.3)');
      ctx.fillStyle = grad;
      ctx.strokeStyle = '#ffd24a';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        const oy = -14 + i * 13;
        const reach = 58 - i * 10;
        const tipY = oy - 32 + i * 16;
        ctx.moveTo(4, oy);
        ctx.quadraticCurveTo(reach * 0.55, tipY - 12, reach, tipY);
        ctx.quadraticCurveTo(reach * 0.65, oy + 12, 6, oy + 11);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    return;
  }

  if (style === 'sky2') {
    // 冥域天空（天2）：暗紫苍炎恶魔龙翼
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(dir, 1);
      const grad = ctx.createLinearGradient(0, -40, 64, 24);
      grad.addColorStop(0, 'rgba(92, 34, 138, 0.96)');
      grad.addColorStop(0.65, 'rgba(182, 74, 248, 0.82)');
      grad.addColorStop(1, 'rgba(46, 16, 78, 0.45)');
      ctx.fillStyle = grad;
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(4, 2);
      ctx.lineTo(26, -34);
      ctx.lineTo(60, -42);
      ctx.lineTo(48, -14);
      ctx.lineTo(58, -4);
      ctx.lineTo(34, 12);
      ctx.lineTo(40, 26);
      ctx.lineTo(6, 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    return;
  }

  // 新春 / 学院 / 夏日背部飘带与披风
  const colors =
    style === 'spring'
      ? { fill: 'rgba(198, 42, 46, 0.82)', stroke: '#facc15' }
      : style === 'summer'
        ? { fill: 'rgba(56, 189, 248, 0.62)', stroke: '#bae6fd' }
        : { fill: 'rgba(48, 66, 126, 0.85)', stroke: '#f472b6' };
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(dir, 1);
    ctx.fillStyle = colors.fill;
    ctx.strokeStyle = colors.stroke;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(4, -8);
    ctx.quadraticCurveTo(32, -2, 38, 34);
    ctx.lineTo(20, 42);
    ctx.quadraticCurveTo(14, 14, 4, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

export interface HeroPreviewHandle {
  readonly root: HTMLElement;
  setPetFrame(frame: number): void;
}

export interface HeroPreviewOptions {
  characterId: CharacterId;
  appearance: ResolvedAppearance;
  compact?: boolean;
}

export function renderHeroPreview(options: HeroPreviewOptions): HeroPreviewHandle {
  const { characterId, appearance, compact } = options;
  const spec = HERO_CROPS[characterId];
  const [, , cw, ch] = spec.crop;
  const [padL, padT, padR, padB] = spec.pad ?? [0, 0, 0, 0];
  const canvasW = cw + padL + padR;
  const canvasH = ch + padT + padB;

  const root = el('div', `hero-preview${compact ? ' is-compact' : ''}`);
  const accentSet = appearance.topSet ?? appearance.bottomSet;
  if (accentSet) {
    root.style.setProperty('--hero-glow', AVATAR_SET_THEMES[accentSet].glowColor);
  }

  // 1. 脚底光环
  if (appearance.auraId) {
    const auraImg = el('img', 'hero-preview-aura');
    auraImg.src = `./assets/aura/${appearance.auraId}.webp`;
    auraImg.alt = '';
    auraImg.draggable = false;
    root.appendChild(auraImg);
  }

  // 2. 身体与背部翅膀容器
  const bodyWrap = el('div', 'hero-preview-body-wrap');
  bodyWrap.style.aspectRatio = `${canvasW} / ${canvasH}`;

  if (appearance.wingStyle) {
    const wingsCanvas = el('canvas', 'hero-preview-wings');
    wingsCanvas.width = 160;
    wingsCanvas.height = 140;
    wingsCanvas.style.left = `${spec.backPct[0] * 100}%`;
    wingsCanvas.style.top = `${spec.backPct[1] * 100}%`;
    drawBackWingsOnCanvas(wingsCanvas, appearance.wingStyle);
    bodyWrap.appendChild(wingsCanvas);
  }

  const heroCanvas = el('canvas', 'hero-preview-canvas character-art');
  heroCanvas.width = canvasW;
  heroCanvas.height = canvasH;
  heroCanvas.setAttribute('aria-hidden', 'true');

  const enhStyle = enhanceGlowStyle(Math.max(appearance.weaponEnhance, appearance.weaponAmplify));
  if (enhStyle && enhStyle.level >= 10) {
    heroCanvas.style.filter = `drop-shadow(0 0 ${enhStyle.level >= 13 ? 8 : 5}px ${enhStyle.colorCss}88)`;
  }
  bodyWrap.appendChild(heroCanvas);

  let cancelled = false;
  const weaponPromise =
    characterId === 'swordmaster' && appearance.weaponArtKey
      ? loadCachedImage(weaponArtPath(appearance.weaponArtKey)).catch(() => null)
      : Promise.resolve(null);

  void Promise.all([loadCachedImage(`./assets/actors/${spec.file}.png`), weaponPromise]).then(([img, weaponImg]) => {
    if (cancelled || !heroCanvas.isConnected) return;
    const ctx = heroCanvas.getContext('2d');
    if (!ctx) return;
    const [sx, sy, sw, sh] = spec.crop;
    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, sx, sy, sw, sh, padL, padT, sw, sh);
    const imgData = ctx.getImageData(0, 0, canvasW, canvasH);
    let bladeSpan: BladeSpan | null = null;
    if (characterId === 'swordmaster') {
      bladeSpan = extractAndEraseSwordmasterBlade(imgData.data, canvasW, { x: padL, y: padT, width: sw, height: sh });
    }
    recolorHeroFramePixels(imgData.data, canvasW, { x: padL, y: padT, width: sw, height: sh }, appearance);
    ctx.putImageData(imgData, 0, 0);

    if (bladeSpan && weaponImg) {
      const typeScale = (appearance.weaponType ? WEAPON_TYPE_SCALE[appearance.weaponType] : undefined) ?? 1;
      drawWeaponOnCanvas2D(
        ctx,
        weaponImg,
        weaponImg.naturalWidth,
        weaponImg.naturalHeight,
        {
          hiltX: padL + bladeSpan.hiltX,
          hiltY: padT + bladeSpan.hiltY,
          tipX: padL + bladeSpan.tipX,
          tipY: padT + bladeSpan.tipY,
        },
        typeScale,
        enhStyle,
      );
    }
  });

  // 3. 头 / 发 / 脸配件挂件层
  const accLayer = el('div', 'hero-preview-acc-layer');
  accLayer.style.left = `${spec.facePct[0] * 100}%`;
  accLayer.style.top = `${spec.facePct[1] * 100}%`;
  for (const slot of ['hair', 'face', 'hat'] as const) {
    const setId = slot === 'hat' ? appearance.hatSet : slot === 'hair' ? appearance.hairSet : appearance.faceSet;
    const acc = accessoryForSlot(slot, setId);
    if (!acc) continue;
    const img = el('img', `hero-preview-acc is-${slot}`);
    img.src = acc.src;
    img.alt = '';
    img.draggable = false;
    img.style.transform = `translate(calc(-50% + ${acc.dx}px), calc(-50% + ${acc.dy}px)) scale(${acc.scale}) rotate(${acc.angleRad}rad)`;
    accLayer.appendChild(img);
  }
  bodyWrap.appendChild(accLayer);
  root.appendChild(bodyWrap);

  // 4. 跟随宠物
  let petImg: HTMLImageElement | null = null;
  if (appearance.petId) {
    petImg = el('img', 'hero-preview-pet');
    petImg.src = `./assets/pet/${appearance.petId}_0.webp`;
    petImg.dataset.petAnim = appearance.petId;
    petImg.alt = '';
    petImg.draggable = false;
    root.appendChild(petImg);
  }

  return {
    root,
    setPetFrame(frame: number): void {
      if (petImg && appearance.petId) {
        petImg.src = `./assets/pet/${appearance.petId}_${frame % 4}.webp`;
      }
    },
  };
}
