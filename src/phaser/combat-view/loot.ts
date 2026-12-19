import Phaser from 'phaser';
import { EQUIPMENT_REGISTRY } from '../../data/equipment';
import { equipmentFrame, EQUIPMENT_ART_BASE, itemIconFor, POTION_ICONS } from '../../data/icons';

import type { GroundDrop } from '../../sim/loot';
import { RARITY_ORDER, type Rarity } from '../../sim/equipment';
import { textResolutionFor } from '../pixel/stage';

export const equipmentAtlas = EQUIPMENT_ART_BASE + 'atlas.webp';
const atlas = equipmentAtlas;

const colors: Record<Rarity, string> = {
  white: '#f3f6ff',
  blue: '#6bbaff',
  purple: '#cd93ff',
  inherit: '#7bf3dc',
  brave: '#ff7373',
  pink: '#ff89d6',
  ss: '#ffdf53',
};

const borderColors: Record<Rarity, number> = {
  white: 0xd0d7e8,
  blue: 0x4ea3ff,
  purple: 0xb773ff,
  inherit: 0x56e0c6,
  brave: 0xff5a5a,
  pink: 0xff62c8,
  ss: 0xffcf33,
};

type FlashTier = 'pink' | 'ss';

interface FlashPalette {
  /** 宽光束外层辉光 RGBA (r,g,b) */
  readonly outer: readonly [number, number, number];
  /** 宽光束中层饱和主色 */
  readonly mid: readonly [number, number, number];
  /** 光束轴心与星芒高光色 */
  readonly core: readonly [number, number, number];
  /** 十六进制色（用于爆发光环与闪烁粒子） */
  readonly hexMain: number;
  readonly hexHot: number;
  /** 整体视觉缩放（SS 更大更耀眼，粉装略紧凑 82% 易于一眼区分） */
  readonly scale: number;
}

const FLASH_PALETTE: Readonly<Record<FlashTier, FlashPalette>> = {
  ss: {
    outer: [255, 168, 18],
    mid: [255, 224, 82],
    core: [255, 252, 224],
    hexMain: 0xffc824,
    hexHot: 0xfff8cc,
    scale: 1,
  },
  pink: {
    outer: [255, 38, 168],
    mid: [255, 118, 224],
    core: [255, 238, 252],
    hexMain: 0xff4ec2,
    hexHot: 0xffe6f9,
    scale: 0.84,
  },
};

function flashTierOf(drop: GroundDrop): FlashTier | undefined {
  if (drop.kind !== 'equipment') return undefined;
  if (drop.rarity === 'ss') return 'ss';
  if (drop.rarity === 'pink') return 'pink';
  return undefined;
}

/** 轻量程序化高品掉落音效（WebAudio 零外部资源，异常或无音频环境静默忽略） */
let lootAudioCtx: AudioContext | null = null;
function playRareDropChime(tier: FlashTier): void {
  if (typeof window === 'undefined') return;
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    if (!lootAudioCtx) lootAudioCtx = new Ctor();
    if (lootAudioCtx.state === 'suspended') void lootAudioCtx.resume().catch(() => {});
    const ctx = lootAudioCtx;
    const now = ctx.currentTime;
    // SS：经典圣光金钟三和弦「叮—铛—嗡」；粉装：清脆水晶高音双音「叮—铃」
    const notes =
      tier === 'ss'
        ? [
            { freq: 1174.66, delay: 0, dur: 0.48, peak: 0.085, type: 'triangle' as OscillatorType },
            { freq: 1567.98, delay: 0.055, dur: 0.56, peak: 0.09, type: 'sine' as OscillatorType },
            { freq: 2349.32, delay: 0.11, dur: 0.72, peak: 0.075, type: 'sine' as OscillatorType },
          ]
        : [
            { freq: 1318.51, delay: 0, dur: 0.36, peak: 0.065, type: 'sine' as OscillatorType },
            { freq: 1975.53, delay: 0.06, dur: 0.48, peak: 0.06, type: 'triangle' as OscillatorType },
          ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, now + n.delay);
      gain.gain.setValueAtTime(0.0001, now + n.delay);
      gain.gain.linearRampToValueAtTime(n.peak, now + n.delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.delay + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.delay);
      osc.stop(now + n.delay + n.dur + 0.02);
    }
  } catch {
    // 忽略无头或被浏览器策略拦截的音频错误
  }
}

export function lootCaption(drop: GroundDrop) {
  const gold = drop.kind === 'gold';
  return {
    gold,
    text: gold ? drop.amount.toLocaleString('en-US') : drop.label,
    color: gold ? '#ffe285' : colors[drop.rarity],
  };
}

export function queueLootIcons(scene: Phaser.Scene): void {
  if (!scene.textures.exists(atlas)) scene.load.spritesheet(atlas, atlas, { frameWidth: 64, frameHeight: 64 });
  const files = new Set<string>([POTION_ICONS.hp, POTION_ICONS.mp, POTION_ICONS.gold]);
  for (const item of EQUIPMENT_REGISTRY.items.values()) {
    if (equipmentFrame(item.id) === undefined) files.add(itemIconFor(item));
  }
  for (const url of files) {
    if (!scene.textures.exists(url)) scene.load.image(url, url);
  }
}

function texture(drop: GroundDrop): string {
  if (drop.kind === 'gold') return POTION_ICONS.gold;
  if (drop.kind === 'hp_potion') return POTION_ICONS.hp;
  if (drop.kind === 'mp_potion') return POTION_ICONS.mp;
  const def = EQUIPMENT_REGISTRY.items.get(drop.itemId ?? '');
  return itemIconFor(def ?? { id: drop.itemId, category: drop.kind, slot: drop.slot });
}

// ---------------------------------------------------------------------------
// 1:1 还原 DNF 端游 SS 金光 / 粉装粉光：预烘焙高清放射光束 + 中心星芒纹理
// （只生成一次，全部走 WebGL ADD 硬件合批，零每帧重绘开销、绝对不卡顿）
// ---------------------------------------------------------------------------

interface RaySpec {
  /** 角度（度，0 = 正右，-90 = 正上） */
  readonly deg: number;
  /** 扇形半张角（度） */
  readonly halfSpan: number;
  /** 相对最大半径的长度（0..1） */
  readonly length: number;
  /** 亮度系数 */
  readonly intensity: number;
}

/**
 * A 层主光束：参考原版 DNF 史诗掉落 GIF（向右上/正上/左上强烈迸发 5 道宽束 + 2 道下方细锐穿透射线）
 */
const RAYS_PRIMARY: readonly RaySpec[] = [
  { deg: -116, halfSpan: 7.2, length: 0.94, intensity: 0.95 },
  { deg: -74, halfSpan: 8.8, length: 1.0, intensity: 1.0 },
  { deg: -44, halfSpan: 10.5, length: 0.98, intensity: 1.0 },
  { deg: -18, halfSpan: 7.5, length: 0.88, intensity: 0.9 },
  { deg: -152, halfSpan: 6.2, length: 0.78, intensity: 0.76 },
  { deg: 76, halfSpan: 1.5, length: 0.86, intensity: 0.82 },
  { deg: 132, halfSpan: 1.7, length: 0.78, intensity: 0.74 },
];

/**
 * B 层错位光束：与主光束交错角度、延迟半拍呼吸扫射，营造端游“金光/粉光一闪一闪”层次感
 */
const RAYS_SECONDARY: readonly RaySpec[] = [
  { deg: -94, halfSpan: 8.5, length: 0.96, intensity: 0.95 },
  { deg: -58, halfSpan: 9.2, length: 0.94, intensity: 0.98 },
  { deg: -30, halfSpan: 8.0, length: 0.92, intensity: 0.92 },
  { deg: -136, halfSpan: 6.8, length: 0.82, intensity: 0.8 },
  { deg: 36, halfSpan: 1.4, length: 0.68, intensity: 0.65 },
  { deg: 104, halfSpan: 1.6, length: 0.76, intensity: 0.72 },
  { deg: -172, halfSpan: 1.8, length: 0.65, intensity: 0.62 },
];

function rgba(rgb: readonly [number, number, number], a: number): string {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a.toFixed(3)})`;
}

function drawRadialRaysTexture(
  scene: Phaser.Scene,
  key: string,
  palette: FlashPalette,
  rays: readonly RaySpec[],
): void {
  if (scene.textures.exists(key)) return;
  const size = 512;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.48;
  const tex = scene.textures.createCanvas(key, size, size);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';

  // 绘制每道锥形光束（3 层同轴叠加：宽外柔辉 → 饱和主束 → 炽白内芯）
  const layers = [
    { spanMul: 1.45, rgb: palette.outer, alphaMul: 0.42 },
    { spanMul: 0.88, rgb: palette.mid, alphaMul: 0.74 },
    { spanMul: 0.34, rgb: palette.core, alphaMul: 0.92 },
  ] as const;

  for (const ray of rays) {
    const rad = (ray.deg * Math.PI) / 180;
    const len = maxR * ray.length;
    for (const layer of layers) {
      const half = ((ray.halfSpan * layer.spanMul) * Math.PI) / 180;
      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, len);
      const peak = Math.min(1, ray.intensity * layer.alphaMul);
      grad.addColorStop(0, rgba(layer.rgb, peak));
      grad.addColorStop(0.28, rgba(layer.rgb, peak * 0.86));
      grad.addColorStop(0.66, rgba(layer.rgb, peak * 0.34));
      grad.addColorStop(1, rgba(layer.rgb, 0));

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, len, rad - half, rad + half);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }

  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
}

function drawCoreStarTexture(scene: Phaser.Scene, key: string, palette: FlashPalette): void {
  if (scene.textures.exists(key)) return;
  const size = 256;
  const cx = size / 2;
  const cy = size / 2;
  const tex = scene.textures.createCanvas(key, size, size);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';

  // 1. 地面圣光椭圆映辉
  ctx.save();
  ctx.translate(cx, cy + 12);
  ctx.scale(1.6, 0.42);
  const floorGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 62);
  floorGrad.addColorStop(0, rgba(palette.core, 0.85));
  floorGrad.addColorStop(0.35, rgba(palette.mid, 0.58));
  floorGrad.addColorStop(0.75, rgba(palette.outer, 0.22));
  floorGrad.addColorStop(1, rgba(palette.outer, 0));
  ctx.fillStyle = floorGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. 中心炽亮多层光球
  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, 98);
  halo.addColorStop(0, rgba(palette.core, 1));
  halo.addColorStop(0.18, rgba(palette.mid, 0.86));
  halo.addColorStop(0.48, rgba(palette.outer, 0.38));
  halo.addColorStop(1, rgba(palette.outer, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 98, 0, Math.PI * 2);
  ctx.fill();

  // 3. 锐利十字 + 斜向八芒高光星芒
  const drawSpike = (angle: number, len: number, width: number, rgb: readonly [number, number, number], a: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0, rgba(rgb, 0));
    g.addColorStop(0.38, rgba(rgb, a * 0.6));
    g.addColorStop(0.5, rgba(palette.core, a));
    g.addColorStop(0.62, rgba(rgb, a * 0.6));
    g.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.quadraticCurveTo(0, -width, len, 0);
    ctx.quadraticCurveTo(0, width, -len, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  drawSpike(0, 108, 7.5, palette.mid, 0.92);
  drawSpike(Math.PI / 2, 102, 7.5, palette.mid, 0.92);
  drawSpike(Math.PI / 4, 64, 4.5, palette.outer, 0.72);
  drawSpike(-Math.PI / 4, 64, 4.5, palette.outer, 0.72);

  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
}

function drawSparkleTexture(scene: Phaser.Scene, key: string, palette: FlashPalette): void {
  if (scene.textures.exists(key)) return;
  const size = 48;
  const c = size / 2;
  const tex = scene.textures.createCanvas(key, size, size);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(c, c, 1, c, c, 20);
  g.addColorStop(0, rgba(palette.core, 1));
  g.addColorStop(0.35, rgba(palette.mid, 0.7));
  g.addColorStop(1, rgba(palette.outer, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(c, c, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = rgba(palette.core, 0.95);
  ctx.fillRect(c - 11, c - 1, 22, 2);
  ctx.fillRect(c - 1, c - 11, 2, 22);
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
}

function ensureFlashTextures(scene: Phaser.Scene, tier: FlashTier): {
  raysA: string;
  raysB: string;
  core: string;
  sparkle: string;
} {
  const raysA = `loot_flash_${tier}_rays_a`;
  const raysB = `loot_flash_${tier}_rays_b`;
  const core = `loot_flash_${tier}_core`;
  const sparkle = `loot_flash_${tier}_sparkle`;
  const pal = FLASH_PALETTE[tier];
  drawRadialRaysTexture(scene, raysA, pal, RAYS_PRIMARY);
  drawRadialRaysTexture(scene, raysB, pal, RAYS_SECONDARY);
  drawCoreStarTexture(scene, core, pal);
  drawSparkleTexture(scene, sparkle, pal);
  return { raysA, raysB, core, sparkle };
}

interface SparkleNode {
  readonly sprite: Phaser.GameObjects.Image;
  readonly seed: number;
  readonly ox: number;
  readonly oy: number;
  readonly speed: number;
}

interface FlashRig {
  readonly tier: FlashTier;
  readonly container: Phaser.GameObjects.Container;
  readonly raysA: Phaser.GameObjects.Image;
  readonly raysB: Phaser.GameObjects.Image;
  readonly core: Phaser.GameObjects.Image;
  readonly sparkles: readonly SparkleNode[];
  readonly phaseOffset: number;
  landedBurstDone: boolean;
}

function createFlashRig(scene: Phaser.Scene, tier: FlashTier, seed: number): FlashRig {
  const keys = ensureFlashTextures(scene, tier);
  const pal = FLASH_PALETTE[tier];
  const container = scene.add.container(0, 0).setDepth(515);

  const raysA = scene.add
    .image(0, 0, keys.raysA)
    .setDisplaySize(310 * pal.scale, 310 * pal.scale)
    .setBlendMode(Phaser.BlendModes.ADD);
  const raysB = scene.add
    .image(0, 0, keys.raysB)
    .setDisplaySize(296 * pal.scale, 296 * pal.scale)
    .setBlendMode(Phaser.BlendModes.ADD);
  const core = scene.add
    .image(0, 0, keys.core)
    .setDisplaySize(106 * pal.scale, 106 * pal.scale)
    .setBlendMode(Phaser.BlendModes.ADD);
  container.add([raysA, raysB, core]);

  const sparkles: SparkleNode[] = [];
  for (let i = 0; i < 4; i++) {
    const s = scene.add
      .image(0, 0, keys.sparkle)
      .setDisplaySize(18 * pal.scale, 18 * pal.scale)
      .setBlendMode(Phaser.BlendModes.ADD);
    container.add(s);
    const angle = ((seed * 37 + i * 91) % 360) * (Math.PI / 180);
    sparkles.push({
      sprite: s,
      seed: (seed * 0.73 + i * 1.61) % 6.28,
      ox: Math.cos(angle) * (16 + (i % 3) * 14) * pal.scale,
      oy: -10 - i * 14 * pal.scale,
      speed: 0.045 + (i % 3) * 0.014,
    });
  }

  return {
    tier,
    container,
    raysA,
    raysB,
    core,
    sparkles,
    phaseOffset: (seed * 1.17) % (Math.PI * 2),
    landedBurstDone: false,
  };
}

interface Entry {
  drop: GroundDrop;
  tag: Phaser.GameObjects.Container;
  labelBg?: Phaser.GameObjects.Graphics;
  labelBox?: { w: number; h: number; y: number };
  pickupHint?: Phaser.GameObjects.Text;
  flash?: FlashRig;
  highlighted: boolean;
}

/**
 * 地面掉落视图：
 * - 地面锚点跟随抛物线，名牌按稀有度错开，装备名牌带端游深底高亮框；
 * - 粉色神器 / SS 史诗装备还原端游放射光束呼吸闪烁 + 落地高光爆发；
 * - 玩家靠近可手动拾取装备时，显示醒目 `[X] 拾取` 提示；支持左键看属性、右键直接手动拾取。
 */
export class LootView {
  private readonly entries: Entry[] = [];
  private readonly bursts = new Set<Phaser.GameObjects.GameObject>();

  private preview?: { id: number; close: () => void };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly inspect: (itemId: string, x: number, y: number) => (() => void) | undefined,
    private readonly onManualPickup?: (drop: GroundDrop) => void,
  ) {}

  hidePreview(): void {
    this.preview?.close();
    this.preview = undefined;
  }

  private spawnImpactBurst(tier: FlashTier, x: number, y: number, strength = 1): void {
    const scene = this.scene;
    const pal = FLASH_PALETTE[tier];
    const keys = ensureFlashTextures(scene, tier);

    // 1. 瞬时扩散圣光环
    const ring = scene.add.graphics().setDepth(528).setPosition(x, y).setBlendMode(Phaser.BlendModes.ADD);
    ring.lineStyle(3.5, pal.hexHot, 0.95).strokeCircle(0, 0, 16);
    ring.lineStyle(7, pal.hexMain, 0.55).strokeCircle(0, 0, 20);
    this.bursts.add(ring);
    scene.tweens.add({
      targets: ring,
      scaleX: 4.4 * pal.scale * strength,
      scaleY: 2.2 * pal.scale * strength,
      alpha: 0,
      duration: 420,
      ease: 'Cubic.Out',
      onComplete: () => {
        this.bursts.delete(ring);
        ring.destroy();
      },
    });

    // 2. 瞬间拉满的爆闪星芒与放射束
    const flare = scene.add
      .image(x, y, keys.raysA)
      .setDepth(529)
      .setDisplaySize(260 * pal.scale * strength, 260 * pal.scale * strength)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.95);
    this.bursts.add(flare);
    scene.tweens.add({
      targets: flare,
      scaleX: flare.scaleX * 1.48,
      scaleY: flare.scaleY * 1.48,
      angle: 18,
      alpha: 0,
      duration: 520,
      ease: 'Quart.Out',
      onComplete: () => {
        this.bursts.delete(flare);
        flare.destroy();
      },
    });
  }

  private drawLabelPlate(g: Phaser.GameObjects.Graphics, w: number, h: number, y: number, rarity: Rarity, highlighted: boolean): void {
    g.clear();
    const border = highlighted ? 0xfff2a6 : borderColors[rarity];
    const bgAlpha = highlighted ? 0.92 : 0.78;
    const lineW = highlighted ? 1.6 : 1;
    g.fillStyle(0x0b0d18, bgAlpha);
    g.fillRoundedRect(-w / 2, y - h / 2, w, h, 3);
    g.lineStyle(lineW, border, highlighted ? 1 : 0.85);
    g.strokeRoundedRect(-w / 2, y - h / 2, w, h, 3);
  }

  add(drop: GroundDrop): void {
    const scene = this.scene;
    const { text, color, gold } = lootCaption(drop);
    const equipment = drop.kind === 'equipment';
    const tier = flashTierOf(drop);
    const label = scene.add
      .text(0, 0, text, {
        resolution: textResolutionFor(scene),
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: equipment && tier ? '12px' : '11px',
        fontStyle: equipment && tier ? 'bold' : 'normal',
        color,
        shadow: { offsetX: 0, offsetY: 1, color: '#070914', blur: 3, fill: true },
      })
      .setOrigin(0.5);
    const size = equipment ? 36 : gold ? 16 : 14;
    const gap = equipment ? 4 : 4;
    const padX = equipment ? 10 : 0;
    const padY = equipment ? 4 : 0;
    const plateW = label.width + padX;
    const plateH = label.height + padY;
    const width = equipment ? Math.max(plateW, size) : size + gap + label.width;
    const height = equipment ? plateH + gap + size : Math.max(size, label.height);
    const tag = scene.add.container().setSize(width, height).setDepth(540 + RARITY_ORDER.indexOf(drop.rarity));
    const itemId = drop.itemId;
    if (equipment && itemId) {
      tag.setInteractive({ useHandCursor: true });
      tag.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        if (!tag.visible || drop.collected) return;
        if (pointer.rightButtonDown() && this.onManualPickup) {
          this.onManualPickup(drop);
          return;
        }
        this.hidePreview();
        const rect = scene.scale.canvasBounds;
        const close = this.inspect(
          itemId,
          rect.left + (pointer.x * rect.width) / scene.scale.width,
          rect.top + (pointer.y * rect.height) / scene.scale.height,
        );
        if (close) this.preview = { id: drop.id, close };
      });
    }
    const iconX = equipment ? 0 : (size - width) / 2;
    const iconY = equipment ? (height - size) / 2 : 0;
    const labelY = equipment ? (plateH - height) / 2 : 0;

    let labelBg: Phaser.GameObjects.Graphics | undefined;
    let labelBox: { w: number; h: number; y: number } | undefined;
    let pickupHint: Phaser.GameObjects.Text | undefined;

    if (equipment) {
      labelBg = scene.add.graphics();
      labelBox = { w: plateW, h: plateH, y: labelY };
      this.drawLabelPlate(labelBg, plateW, plateH, labelY, drop.rarity, false);
      tag.add(labelBg);

      pickupHint = scene.add
        .text(0, labelY - plateH / 2 - 9, '[X] 拾取', {
          resolution: textResolutionFor(scene),
          fontFamily: 'Microsoft YaHei, sans-serif',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#fff4a8',
          backgroundColor: 'rgba(14, 16, 28, 0.85)',
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0.5)
        .setVisible(false);
      tag.add(pickupHint);
    }

    const frame = equipmentFrame(itemId);
    const key = frame === undefined ? texture(drop) : atlas;
    if (scene.textures.exists(key)) tag.add(scene.add.image(iconX, iconY, key, frame).setDisplaySize(size, size));
    tag.add(label.setPosition(equipment ? 0 : (size + gap) / 2, labelY));

    const flash = tier ? createFlashRig(scene, tier, drop.id) : undefined;
    if (tier && drop.ageTicks <= 2) {
      playRareDropChime(tier);
    }

    this.entries.push({ drop, tag, labelBg, labelBox, pickupHint, flash, highlighted: false });
    this.entries.sort((a, b) => b.tag.depth - a.tag.depth);
  }

  sync(groundY: number, highlightDropId?: number): void {
    const view = this.scene.cameras.main.worldView;
    const visible: Phaser.GameObjects.Container[] = [];
    for (const entry of this.entries) {
      const { drop, tag, flash, labelBg, labelBox, pickupHint } = entry;
      const x = drop.x;
      const y = groundY + drop.y - drop.z;
      tag.setVisible(x >= view.left - 24 && x <= view.right + 24);
      flash?.container.setVisible(tag.visible);
      if (!tag.visible) continue;

      const margin = tag.width / 2 + 4;
      tag.x = Math.max(view.left + margin, Math.min(view.right - margin, x));
      tag.y = y - tag.height / 2;
      for (const other of visible) {
        const spacing = (tag.height + other.height) / 2 + 3;
        if (Math.abs(tag.x - other.x) < (tag.width + other.width) / 2 + 3 && Math.abs(tag.y - other.y) < spacing) {
          tag.y = other.y - spacing;
        }
      }

      if (tag.y < view.top + tag.height / 2 + 4) {
        tag.setVisible(false);
        flash?.container.setVisible(false);
      } else {
        // 更新靠近装备时的 [X] 拾取高亮提示
        const shouldHighlight = highlightDropId !== undefined && drop.id === highlightDropId;
        if (shouldHighlight !== entry.highlighted) {
          entry.highlighted = shouldHighlight;
          if (labelBg && labelBox) {
            this.drawLabelPlate(labelBg, labelBox.w, labelBox.h, labelBox.y, drop.rarity, shouldHighlight);
          }
          pickupHint?.setVisible(shouldHighlight);
        }
        if (shouldHighlight && pickupHint) {
          pickupHint.setAlpha(0.78 + 0.22 * Math.sin(drop.ageTicks * 0.22));
        }

        // 更新粉装粉光 / SS 金光：精准还原端游放射光束骤放骤收呼吸闪耀
        if (flash) {
          const anchorX = x;
          const anchorY = groundY + drop.y - drop.z - 14;
          flash.container.setPosition(anchorX, anchorY);

          // 首次落地瞬间触发一次大爆闪，强化出货惊喜感
          if (!flash.landedBurstDone && drop.z <= 1 && drop.ageTicks >= 8) {
            flash.landedBurstDone = true;
            this.spawnImpactBurst(flash.tier, anchorX, anchorY, 1.05);
          }

          // ~1.35s 呼吸周期，模拟 GIF F0→F6 骤然绽放 → F7→F13 收敛 → F14→F20 再绽放
          const t = drop.ageTicks * 0.078 + flash.phaseOffset;
          const burstA = Math.pow(0.5 + 0.5 * Math.sin(t), 1.45);
          const burstB = Math.pow(0.5 + 0.5 * Math.sin(t + 0.92), 1.65);

          flash.raysA
            .setRotation(Math.sin(t * 0.45) * 0.14)
            .setScale((0.52 + burstA * 0.56) * (310 / 512) * FLASH_PALETTE[flash.tier].scale)
            .setAlpha(0.18 + burstA * 0.82);

          flash.raysB
            .setRotation(-Math.sin(t * 0.45 + 0.65) * 0.16)
            .setScale((0.46 + burstB * 0.58) * (296 / 512) * FLASH_PALETTE[flash.tier].scale)
            .setAlpha(0.14 + burstB * 0.76);

          const corePulse = 0.72 + burstA * 0.38 + 0.1 * Math.sin(drop.ageTicks * 0.36);
          flash.core
            .setScale(corePulse * (106 / 256) * FLASH_PALETTE[flash.tier].scale)
            .setAlpha(0.68 + burstA * 0.32);

          for (const sp of flash.sparkles) {
            const cyc = (drop.ageTicks * sp.speed + sp.seed) % 1;
            const fade = Math.sin(cyc * Math.PI);
            sp.sprite
              .setPosition(sp.ox + Math.sin(cyc * Math.PI * 2 + sp.seed) * 6, sp.oy - cyc * 38)
              .setAlpha(fade * 0.92)
              .setScale((0.45 + fade * 0.65) * (18 / 48) * FLASH_PALETTE[flash.tier].scale);
          }
        }

        const index = visible.findIndex((other) => other.y < tag.y);
        visible.splice(index < 0 ? visible.length : index, 0, tag);
      }
    }
  }

  pick(drop: GroundDrop, x: number, y: number): void {
    if (this.preview?.id === drop.id) this.hidePreview();
    const i = this.entries.findIndex((entry) => entry.drop.id === drop.id);
    if (i < 0) return;
    const [entry] = this.entries.splice(i, 1);
    if (!entry) return;
    entry.tag.destroy();

    const flash = entry.flash;
    if (flash) {
      // 拾取粉/SS 时在人物位置收束绽放一次圣光
      this.spawnImpactBurst(flash.tier, x, y - 16, 0.9);
      this.bursts.add(flash.container);
      flash.container.setPosition(x, y - 14);
      this.scene.tweens.add({
        targets: flash.container,
        scaleX: 1.55,
        scaleY: 1.55,
        alpha: 0,
        duration: 480,
        ease: 'Cubic.Out',
        onComplete: () => {
          this.bursts.delete(flash.container);
          flash.container.destroy();
        },
      });
    }
  }

  clear(): void {
    this.hidePreview();
    for (const { tag, flash } of this.entries) {
      tag.destroy();
      flash?.container.destroy();
    }
    this.entries.length = 0;
    for (const obj of this.bursts) {
      this.scene.tweens.killTweensOf(obj);
      obj.destroy();
    }
    this.bursts.clear();
  }
}
