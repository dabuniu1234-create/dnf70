import type { CharacterId } from '../data/characters';
import { PREVIEW_DESIGNS, hasRosterMotionArt, type PreviewDesign } from '../data/characters/preview-designs';
import { drawCareerRig, type PreviewMotion } from './career-rig';
import { el } from './dom';

const ALT_GENDER_PREVIEW_DESIGNS: Readonly<Record<string, PreviewDesign>> = {
  'sword-female': { outfit: 'coat', weapon: 'sword', detail: 'seal', cloth: '#54354c', trim: '#f0b878', hair: '#e4d9de', hairStyle: 'long', build: 0.82 },
  'gun-male': { outfit: 'coat', weapon: 'pistol', detail: 'scarf', cloth: '#513c38', trim: '#e8936e', hair: '#d2c3b0', hairStyle: 'spikes', build: 1.0 },
  'mage-male': { outfit: 'coat', weapon: 'wand', detail: 'runes', cloth: '#3c436b', trim: '#8cc7ff', hair: '#453e59', hairStyle: 'cropped', build: 0.86 },
  'fighter-female': { outfit: 'wrap', weapon: 'fists', detail: 'wrappings', cloth: '#7d3a3a', trim: '#e6c59c', hair: '#3d2d2a', hairStyle: 'tail', build: 0.84 },
  'priest-female': { outfit: 'robe', weapon: 'cross', detail: 'sash', cloth: '#56596e', trim: '#f2d99b', hair: '#d6bc98', hairStyle: 'long', build: 0.82 },
};

export type { PreviewMotion } from './career-rig';

export interface CharacterMotionPreview {
  readonly canvas: HTMLCanvasElement;
  show(label: string, modelId: string, combatId?: CharacterId): void;
  setMotion(motion: PreviewMotion): void;
  dispose(): void;
}

interface SheetFrame {
  readonly file: string;
  readonly row: number;
  readonly rows: number;
}

const FRAME_COUNT = 4;
const FRAME_MS: Readonly<Record<PreviewMotion, number>> = { idle: 230, walk: 136, run: 90 };
const WIDTH = 440;
const HEIGHT = 420;
const FLOOR = 394;
const HD_PORTRAIT_IDS = new Set([
  'sword',
  'sword-female',
  'gun',
  'gun-male',
  'mage',
  'mage-male',
  'fighter',
  'fighter-female',
  'priest',
  'priest-female',
]);
const sheets = new Map<string, HTMLImageElement>();
const cleanedSheets = new Map<string, HTMLCanvasElement | HTMLImageElement>();
const failedSheets = new Set<string>();
const portraits = new Map<string, HTMLImageElement>();
const failedPortraits = new Set<string>();
const sheetListeners = new Set<() => void>();

function motionSheet(modelId: string, motion: PreviewMotion): SheetFrame {
  if (modelId === 'swordmaster' && motion !== 'walk') {
    return { file: 'swordmaster-c', row: motion === 'idle' ? 0 : 1, rows: 5 };
  }
  return { file: `${modelId}-${motion === 'run' ? 'move' : motion}`, row: 0, rows: 1 };
}

function cleanSheetAlpha(image: HTMLImageElement): HTMLCanvasElement | HTMLImageElement {
  try {
    const offscreen = document.createElement('canvas');
    offscreen.width = image.naturalWidth;
    offscreen.height = image.naturalHeight;
    const octx = offscreen.getContext('2d');
    if (!octx) return image;
    octx.drawImage(image, 0, 0);
    const imgData = octx.getImageData(0, 0, offscreen.width, offscreen.height);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 28) data[i + 3] = 0;
    }
    octx.putImageData(imgData, 0, 0);
    return offscreen;
  } catch {
    return image;
  }
}

function loadSheet(file: string): HTMLImageElement {
  const cached = sheets.get(file);
  if (cached) return cached;
  const image = new Image();
  image.addEventListener('load', () => {
    cleanedSheets.set(file, cleanSheetAlpha(image));
    for (const notify of sheetListeners) notify();
  });
  image.addEventListener('error', () => {
    failedSheets.add(file);
    for (const notify of sheetListeners) notify();
  });
  image.src = new URL(`./assets/actors/${file}.png`, document.baseURI).href;
  sheets.set(file, image);
  return image;
}

function loadPortrait(id: string): HTMLImageElement {
  const cached = portraits.get(id);
  if (cached) return cached;
  const image = new Image();
  image.addEventListener('load', () => {
    for (const notify of sheetListeners) notify();
  });
  image.addEventListener('error', () => {
    failedPortraits.add(id);
    for (const notify of sheetListeners) notify();
  });
  image.src = new URL(`./assets/actors/portraits/${id}.webp`, document.baseURI).href;
  portraits.set(id, image);
  return image;
}

function drawGroundShadow(ctx: CanvasRenderingContext2D): void {
  const cx = WIDTH / 2;
  const cy = FLOOR - 2;
  const rx = 68;
  const ry = 13;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  grad.addColorStop(0, 'rgba(6, 4, 12, 0.58)');
  grad.addColorStop(1, 'rgba(6, 4, 12, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPortrait(ctx: CanvasRenderingContext2D, id: string, elapsed: number, reduced: boolean): void {
  const image = loadPortrait(id);
  if (!image.complete || !image.naturalWidth) return;
  const targetH = 396;
  const targetW = (image.naturalWidth / image.naturalHeight) * targetH;
  const dx = Math.round((WIDTH - targetW) / 2);
  const breath = reduced ? 0 : Math.sin(elapsed / 950) * 1.5;
  const dy = Math.round(FLOOR - (572 / 600) * targetH + breath);
  drawGroundShadow(ctx);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, dx, dy, targetW, targetH);
}

function drawSheet(ctx: CanvasRenderingContext2D, spec: SheetFrame, motion: PreviewMotion, elapsed: number): void {
  const image = loadSheet(spec.file);
  if (!image.complete || !image.naturalWidth) return;
  const source = cleanedSheets.get(spec.file) ?? image;
  const frameWidth = image.naturalWidth / FRAME_COUNT;
  const frameHeight = image.naturalHeight / spec.rows;
  const column = Math.floor(elapsed / FRAME_MS[motion]) % FRAME_COUNT;
  const height = 408;
  const width = (frameWidth / frameHeight) * height;
  const dx = Math.round((WIDTH - width) / 2);
  const dy = Math.round(FLOOR - (134 / 144) * height);
  drawGroundShadow(ctx);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    source,
    column * frameWidth, spec.row * frameHeight, frameWidth, frameHeight,
    dx, dy, width, height,
  );
}

export function createCharacterMotionPreview(): CharacterMotionPreview {
  const canvas = el('canvas', 'character-art character-motion-canvas');
  const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
  canvas.width = Math.round(WIDTH * dpr);
  canvas.height = Math.round(HEIGHT * dpr);
  canvas.setAttribute('role', 'img');
  const ctx = canvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let motion: PreviewMotion = 'idle';
  let sheet: SheetFrame | undefined;
  let portraitId: string | undefined;
  let activeModelId: string | undefined;
  let design: PreviewDesign | undefined;
  let sheetModelId: string | undefined;
  let request = 0;
  let startTime = 0;
  let lastPaint = -Infinity;
  const onSheetReady = (): void => {
    lastPaint = -Infinity;
  };

  function paint(now: number): void {
    request = requestAnimationFrame(paint);
    if (!ctx || now - lastPaint < 31) return;
    lastPaint = now;
    const elapsed = motion === 'idle' && reducedMotion.matches ? 0 : now - startTime;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    if (portraitId && motion === 'idle' && !failedPortraits.has(portraitId)) {
      drawPortrait(ctx, portraitId, elapsed, reducedMotion.matches);
    } else if (sheet && !failedSheets.has(sheet.file)) {
      drawSheet(ctx, sheet, motion, elapsed);
    } else if (design) {
      ctx.save();
      ctx.scale(WIDTH / 288, HEIGHT / 250);
      drawCareerRig(ctx, design, motion, elapsed);
      ctx.restore();
    }
  }

  function setMotion(next: PreviewMotion): void {
    motion = next;
    portraitId = next === 'idle' && activeModelId && HD_PORTRAIT_IDS.has(activeModelId) ? activeModelId : undefined;
    sheet = sheetModelId ? motionSheet(sheetModelId, next) : undefined;
    if (portraitId) loadPortrait(portraitId);
    if (sheet && (next !== 'idle' || !portraitId)) loadSheet(sheet.file);
    canvas.dataset.motion = next;
    startTime = performance.now();
    lastPaint = -Infinity;
  }

  return {
    canvas,
    show(label, modelId, combatId) {
      canvas.setAttribute('aria-label', `${label}站立形象预览`);
      canvas.dataset.model = modelId;
      activeModelId = combatId ? undefined : modelId;
      sheetModelId = combatId ?? (hasRosterMotionArt(modelId) ? modelId : undefined);
      design = PREVIEW_DESIGNS[modelId] ?? ALT_GENDER_PREVIEW_DESIGNS[modelId];
      if (activeModelId && HD_PORTRAIT_IDS.has(activeModelId)) {
        loadPortrait(activeModelId);
      } else if (sheetModelId) {
        loadSheet(motionSheet(sheetModelId, 'idle').file);
      }
      setMotion('idle');
      sheetListeners.add(onSheetReady);
      if (ctx && !request) request = requestAnimationFrame(paint);
    },
    setMotion,
    dispose() {
      sheetListeners.delete(onSheetReady);
      if (request) cancelAnimationFrame(request);
      request = 0;
    },
  };
}
