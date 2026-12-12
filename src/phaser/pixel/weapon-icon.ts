/**
 * 像素武器图标绘制器（契约 docs/design/weapon-codex-contract.md §3）：把 WeaponIconSpec 画成 64×64 / 128×128 的像素图标，
 * 纯代码、不引入任何图片。武器斜 45° 从左下到右上，剑尖朝右上，背景透明。
 *
 * 怎么做到「硬边不抗锯齿」：不用 canvas 的 rotate / arc / 渐变（边缘会糊），而是把每个像素中心换算到武器的本地坐标再判定归属——
 * - a 沿剑身（护手 → 剑尖，屏幕上朝右上 45°），c 垂直剑身（朝右下）；代码里用 p = 2a、q = 2c（64 档下 (p, q) 恒为整数，
 *   截面边界取整数 / 半整数），斜边天然是干净的阶梯。128 档在同一张 64 逻辑格上作画（每格 2×2 设备像素），轮廓与 64 完全一致。
 * - 五种 shape = 剑身截面 section(p)（宽度 / 收尖 / 微弯）+ 护手 / 柄 / 柄头几个 (p, q) 区域；钝器是八棱锤头 + 短柄。
 * - 刀身按截面位置分三段：刃线高光（1 设备像素）→ 刃面主色 bladeColor → 刀背暗色 bladeColor2（两段色阶）；光剑是剑芯 / 剑鞘 + 多层光晕。
 * - 描边 = 本体掩码的曼哈顿距离场（每行 / 每列恰好 2 像素宽，色 #1a1410）；标志元素按距离场与 (p, q) 噪声块绘制，全部确定性、无随机。
 * - 顺序：本体 → 描边 → 背景层（月牙 / 雾气 / 光晕，只落透明像素）→ 前景层（火舌 / 闪电 / 血滴）。
 * - 调色：每把 ≤ 8 个 RGBA（描边 + 刃身 3 + 柄 2 + 标志元素 2），由 weapon-icon.test.ts 逐把断言。
 *
 * 环境：
 * - 浏览器：renderWeaponIcon 返回真正的 HTMLCanvasElement（putImageData 一次写入），weaponIconDataURL 走原生 canvas.toDataURL。
 * - 无 DOM（vitest 的 node 环境、Node 脚本）：退回内置的最小画布 MemoryCanvas + 无依赖 PNG 编码器（zlib 存储块），
 *   只实现 width / height / getContext('2d') / toDataURL，够测试与预览脚本用。像素绘制在 paintWeaponIcon（Px 帧缓冲），两边共用。
 *
 * 用法：
 *   img.src = weaponIconDataURL(entry.icon, 64);      // 图鉴列表（<img> 放大显示时加 image-rendering: pixelated）
 *   img.src = weaponIconDataURL(entry.icon, 128);     // 详情大图
 *   const px = paintWeaponIcon(entry.icon, 64);       // 只要像素缓冲（Phaser createCanvas + putImageData）
 */

import { Px, mix, shade } from './px';

// ---------------------------------------------------------------- 契约类型（与 contract §2 逐字段一致；src/data 自己声明同构类型，不得 import 本文件）

/** 形状：与武器类型一一对应（太刀 / 光剑 / 巨剑 / 短剑 / 钝器） */
export type WeaponIconShape = 'katana' | 'lightsaber' | 'greatsword' | 'shortsword' | 'blunt';
/** 标志性元素 */
export type WeaponIconAccent = 'flame' | 'lightning' | 'moon' | 'blood' | 'shadow' | 'none';
/** 尺寸档（巨剑默认 large） */
export type WeaponIconBuild = 'normal' | 'large';
/** 固定画布：64 = 图鉴列表，128 = 详情大图 */
export type WeaponIconSize = 64 | 128;

export interface WeaponIconSpec {
  readonly shape: WeaponIconShape;
  /** 主色 0xRRGGBB */
  readonly bladeColor: number;
  /** 副色 / 渐变（比主色暗 → 刀背暗面；比主色亮 → 刃线高光 / 光剑剑芯） */
  readonly bladeColor2?: number;
  /** 发光色（光剑 / 有属性攻击的）：剑身外一圈光晕；有标志元素时兼作元素亮色 */
  readonly glowColor?: number;
  /** 柄色 */
  readonly hiltColor: number;
  /** 标志性元素 */
  readonly accent?: WeaponIconAccent;
  /** 尺寸档 */
  readonly size?: WeaponIconBuild;
}

export const WEAPON_ICON_SHAPES: readonly WeaponIconShape[] = ['katana', 'lightsaber', 'greatsword', 'shortsword', 'blunt'];
export const WEAPON_ICON_ACCENTS: readonly WeaponIconAccent[] = ['flame', 'lightning', 'moon', 'blood', 'shadow', 'none'];
export const WEAPON_ICON_SIZES: readonly WeaponIconSize[] = [64, 128];
/** 描边色（契约：深色 2px 描边） */
export const WEAPON_ICON_OUTLINE = 0x1a1410;
/** 每把图标的 RGBA 色数上限（契约） */
export const WEAPON_ICON_MAX_COLORS = 8;

// ---------------------------------------------------------------- 内部工具

type Part = 'blade' | 'guard' | 'hilt' | 'pommel' | 'none';
/** 剑身截面 [qLo, qHi)（q 单位） */
type Section = readonly [number, number];
type Point = readonly [number, number];
interface Box {
  readonly aMin: number;
  readonly aMax: number;
  readonly cMin: number;
  readonly cMax: number;
}
interface Ink {
  readonly color: number;
  readonly alpha: number;
}
interface Palette {
  readonly outline: number;
  readonly light: number;
  readonly main: number;
  readonly dark: number;
  readonly hilt: number;
  readonly hiltDark: number;
  readonly fx1: Ink;
  readonly fx2: Ink;
}

const CODE_BLADE = 1;
const CODE_HILT = 2;
/** 描边宽度（设备像素，契约 2px） */
const OUTLINE_PX = 2;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 吸附到 0.5 格：截面边界落在逻辑像素格上，斜边才是干净的阶梯 */
function snap(v: number): number {
  return Math.round(v * 2) / 2;
}

function luma(hex: number): number {
  return 0.299 * ((hex >> 16) & 0xff) + 0.587 * ((hex >> 8) & 0xff) + 0.114 * (hex & 0xff);
}

function colorOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value & 0xffffff : fallback;
}

/** 整数哈希 → [0, 1)：雾气噪声块用，跨引擎结果一致 */
function hash2(i: number, j: number): number {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function inPolygon(x: number, y: number, pts: ReadonlyArray<Point>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segDist(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = clamp(((x - ax) * dx + (y - ay) * dy) / len2, 0, 1);
  return Math.hypot(ax + dx * t - x, ay + dy * t - y);
}

/** 到折线的最小距离（逻辑像素） */
function polyDist(x: number, y: number, line: ReadonlyArray<Point>): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const d = segDist(x, y, line[i - 1]![0], line[i - 1]![1], line[i]![0], line[i]![1]);
    if (d < best) best = d;
  }
  return best;
}

/** 本体掩码的曼哈顿距离场（设备像素；本体 = 0）。两遍倒角：描边、光晕、雾气都从它取「离剑身多远」 */
function distanceField(parts: Uint8Array, code: number, n: number): Int32Array {
  const far = 1 << 20;
  const d = new Int32Array(parts.length);
  for (let i = 0; i < d.length; i++) d[i] = parts[i] === code ? 0 : far;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      let v = d[i]!;
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[i - 1]! + 1);
      if (y > 0) v = Math.min(v, d[i - n]! + 1);
      d[i] = v;
    }
  }
  for (let y = n - 1; y >= 0; y--) {
    for (let x = n - 1; x >= 0; x--) {
      const i = y * n + x;
      let v = d[i]!;
      if (x < n - 1) v = Math.min(v, d[i + 1]! + 1);
      if (y < n - 1) v = Math.min(v, d[i + n]! + 1);
      d[i] = v;
    }
  }
  return d;
}

// ---------------------------------------------------------------- 形状：几何用 a / c 单位描述，build 时乘 2k 换成 (p, q)

interface Shape {
  /** 缩放（large / normal × 形状基准） */
  readonly k: number;
  /** 剑身（钝器 = 锤头）纵向范围（p 单位） */
  readonly pStart: number;
  readonly pEnd: number;
  /** 钝器锤头半宽（q 单位）；剑类为 0 */
  readonly halfWidth: number;
  /** 剑身截面 [qLo, qHi)（q 单位） */
  readonly section: (p: number) => Section | null;
  /** 光剑的剑身是发光体：不描深色边，由光晕包住（护手 / 柄仍描边） */
  readonly outlineBlade: boolean;
  /** 钝器锤头：不按「刃面三段」着色 */
  readonly head: boolean;
  readonly sample: (p: number, q: number) => Part;
  /** 包围盒（a / c 单位）：用来把武器摆在画布中心 */
  readonly box: Box;
}

interface SwordPlan {
  /** 刃长（a 单位） */
  readonly len: number;
  /** 每行像素宽 */
  readonly width: number;
  /** 收尖长度（a 单位；刃线保持笔直，镐线斜切到剑尖） */
  readonly tip: number;
  /** 微弯：剑尖处中线向刃侧偏移（a 单位） */
  readonly curve: number;
  /** 收尖时中线向刀背偏的比例 */
  readonly tipBias: number;
  /** 剑身起点（a 单位，藏进护手） */
  readonly bladeStart: number;
  /** 护手：纵向 p0..p1、半宽 q（a 单位）；round = 圆护手半径；flareQ = 两端加粗的起始半宽；sweep = 前掠斜率；emitter = 光剑前伸双牙夹口长度 */
  readonly guard: {
    readonly p0: number;
    readonly p1: number;
    readonly q: number;
    readonly round?: number;
    readonly flareQ?: number;
    readonly sweep?: number;
    readonly emitter?: number;
  };
  /** 柄：纵向 p0..p1、半宽 q（a 单位） */
  readonly hilt: { readonly p0: number; readonly p1: number; readonly q: number };
  readonly pommel: { readonly p0: number; readonly p1: number; readonly q: number; readonly diamond?: boolean };
}

/**
 * 四种剑的尺寸表（a / c 单位，充分利用 64×64 对角线并保持四周留白）。
 * 太刀：修长微弯窄刃、双手长柄、精致刀镡；
 * 光剑：参考经典奇幻雷剑——前掠棱翼能量发射器剑锷 + 双牙发射夹口 + 纤细修长针锋激光刃 + 菱形剑首；
 * 巨剑：修长宽阔重刃、前掠大剑格、立体双斜面；
 * 短剑：精悍加长双刃刺剑、精致十字弯翼护手（告别圆球护手）。
 */
const SWORD_PLANS: Readonly<Record<Exclude<WeaponIconShape, 'blunt'>, SwordPlan>> = {
  katana: {
    len: 38.2,
    width: 3.6,
    tip: 8.0,
    curve: 2.2,
    tipBias: 0,
    bladeStart: -1,
    guard: { p0: -2.0, p1: 0.6, q: 4.6 },
    hilt: { p0: -11.4, p1: -2.0, q: 1.35 },
    pommel: { p0: -12.8, p1: -11.4, q: 1.65 },
  },
  lightsaber: {
    len: 42.4,
    width: 3.1,
    tip: 12.0,
    curve: 0,
    tipBias: 0.5,
    bladeStart: -0.5,
    guard: { p0: -3.0, p1: 1.0, q: 5.8, sweep: 0.42, emitter: 4.8 },
    hilt: { p0: -9.8, p1: -3.0, q: 1.25 },
    pommel: { p0: -12.6, p1: -9.8, q: 2.3, diamond: true },
  },
  greatsword: {
    len: 38.8,
    width: 8.2,
    tip: 10.0,
    curve: 0,
    tipBias: 0.5,
    bladeStart: -1.5,
    guard: { p0: -2.6, p1: 0.8, q: 7.5, flareQ: 5.0, sweep: 0.2 },
    hilt: { p0: -10.8, p1: -2.6, q: 1.65 },
    pommel: { p0: -12.6, p1: -10.8, q: 2.2, diamond: true },
  },
  shortsword: {
    len: 28.0,
    width: 5.0,
    tip: 8.0,
    curve: 0,
    tipBias: 0.5,
    bladeStart: -1.2,
    guard: { p0: -2.4, p1: 0.6, q: 5.6, flareQ: 3.8, sweep: 0.18 },
    hilt: { p0: -11.6, p1: -2.4, q: 1.45 },
    pommel: { p0: -13.6, p1: -11.6, q: 2.0, diamond: true },
  },
};

/** 形状基准缩放：五系按统一修长比例填满画布安全区 */
const BASE_SCALE: Readonly<Record<WeaponIconShape, number>> = { katana: 1.0, lightsaber: 1.0, greatsword: 1.0, shortsword: 1.0, blunt: 1.05 };

function swordShape(k: number, plan: SwordPlan, outlineBlade: boolean): Shape {
  const A = 2 * k; // a / c 单位 → p / q 单位
  const len = plan.len * A;
  const span = plan.width * k; // 截面在 q 方向的长度 = 每行像素宽
  const tip = plan.tip * A;
  const minTipW = 0.85;
  const section = (p: number): Section | null => {
    if (p < plan.bladeStart * A || p >= len) return null;
    const t = plan.curve > 0 ? clamp((p - 4 * A) / (len - 4 * A), 0, 1) : 0;
    const center = plan.curve > 0 ? -snap(plan.curve * A * t * t) : 0;
    const w = p > len - tip ? Math.max(minTipW, (span * (len - p)) / tip) : span;
    const lo = snap(center - span / 2 + plan.tipBias * (span - w));
    return [lo, snap(lo + w)];
  };
  const g = plan.guard;
  const gq = g.q * A;
  const hq = plan.hilt.q * A;
  const mq = plan.pommel.q * A;
  const round = g.round === undefined ? null : { c: ((g.p0 + g.p1) / 2) * A, r: g.round * A };
  const flareQ = (g.flareQ ?? 0) * A;
  const sweep = g.sweep ?? 0;
  const emitter = (g.emitter ?? 0) * A;
  const pomC = ((plan.pommel.p0 + plan.pommel.p1) / 2) * A;
  const pomHalf = Math.max(0.1, ((plan.pommel.p1 - plan.pommel.p0) / 2) * A);

  const sample = (p: number, q: number): Part => {
    const aq = Math.abs(q);
    // 1. 剑首（支持菱形立体配重剑首）
    if (p >= plan.pommel.p0 * A && p < plan.pommel.p1 * A) {
      const limit = plan.pommel.diamond ? mq * (1 - 0.65 * Math.abs(p - pomC) / pomHalf) : mq;
      if (aq < limit) return 'pommel';
    }
    // 2. 握柄
    if (p >= plan.hilt.p0 * A && p < plan.hilt.p1 * A && aq < hq) return 'hilt';
    // 3. 护手 / 翼状发射器剑锷（支持前掠斜翼 + 护心加厚）
    const pShift = sweep > 0 ? sweep * Math.max(0, aq - 1.2 * A) : 0;
    const gStart = g.p0 * A + pShift;
    const gEnd = g.p1 * A + pShift;
    if (round ? ((p - round.c) / round.r) ** 2 + (q / gq) ** 2 <= 1 : p >= gStart && p < gEnd && aq < gq) return 'guard';
    // 护心底座（加厚连接柄与剑刃）
    if (sweep > 0 && p >= g.p0 * A && p < (g.p1 + 0.6) * A && aq < 2.4 * A) return 'guard';
    // 护手翼尖加强
    if (flareQ > 0 && p >= gStart - 0.55 * A && p < gEnd + 0.55 * A && aq >= flareQ && aq < gq) return 'guard';
    // 光剑前伸双牙能量发射夹口（包住光刃根部两侧，中间露出炽白剑芯）
    if (emitter > 0 && p >= g.p1 * A && p < g.p1 * A + emitter) {
      const t = (p - g.p1 * A) / emitter;
      const outer = (3.3 - 1.95 * t) * A;
      const inner = (1.1 - 0.1 * t) * A;
      if (aq >= inner && aq <= outer) return 'guard';
    }
    const sec = section(p);
    return sec && q >= sec[0] && q < sec[1] ? 'blade' : 'none';
  };
  return {
    k,
    pStart: plan.bladeStart * A,
    pEnd: len,
    halfWidth: 0,
    section,
    outlineBlade,
    head: false,
    sample,
    box: { aMin: plan.pommel.p0 * k, aMax: plan.len * k, cMin: -plan.guard.q * k, cMax: plan.guard.q * k },
  };
}

/** 钝器：加长双手战锤长柄 + 带破甲棱翼与顶刺的重型八棱锤头。a 单位：柄头 −25..−23、柄 −23..−3.5、承托箍 −4.8..−3.0、锤头 −3.0..12.5、顶刺 12.5..15.0 */
function bluntShape(k: number): Shape {
  const A = 2 * k;
  const center = 4.6 * A;
  const thick = 7.4 * A;
  const half = 8.4 * A;
  const section = (p: number): Section | null => {
    // 锤顶破甲尖锥
    if (p > center + thick && p <= center + thick + 2.8 * A) {
      const t = (p - (center + thick)) / (2.8 * A);
      const hq = Math.max(0.5 * A, 2.8 * A * (1 - t));
      return [-hq, hq];
    }
    const d = Math.abs(p - center);
    if (d > thick) return null;
    // 主锤体 + 两侧破甲凸棱
    let hq = Math.min(half, half * (1.35 - 0.85 * (d / thick)));
    if (d < 2.2 * A) hq += (1 - d / (2.2 * A)) * 1.4 * A;
    return [-hq, hq];
  };
  const sample = (p: number, q: number): Part => {
    const aq = Math.abs(q);
    if (p >= -25 * A && p < -22.5 * A && aq < 2.2 * A) return 'pommel';
    if (p >= -22.5 * A && p < -3.2 * A && aq < 1.45 * A) return 'hilt';
    if (p >= -5.0 * A && p < -2.6 * A && aq < 2.8 * A) return 'guard';
    const sec = section(p);
    return sec && q >= sec[0] && q < sec[1] ? 'blade' : 'none';
  };
  return {
    k,
    pStart: -2.8 * A,
    pEnd: 14.8 * A,
    halfWidth: half,
    section,
    outlineBlade: true,
    head: true,
    sample,
    box: { aMin: -25 * k, aMax: 15 * k, cMin: -9.8 * k, cMax: 9.8 * k },
  };
}

function buildShape(spec: WeaponIconSpec): Shape {
  const shape = WEAPON_ICON_SHAPES.includes(spec.shape) ? spec.shape : 'katana';
  const large = (spec.size ?? (shape === 'greatsword' ? 'large' : 'normal')) === 'large';
  const k = BASE_SCALE[shape] * (large ? 1 : 0.94);
  if (shape === 'blunt') return bluntShape(k);
  return swordShape(k, SWORD_PLANS[shape], shape !== 'lightsaber');
}

// ---------------------------------------------------------------- 调色：描边 1 + 刃身 3 + 柄 2 + 标志元素 2 = 8

function buildPalette(spec: WeaponIconSpec, saber: boolean, plainBlunt: boolean): Palette {
  const blade = colorOr(spec.bladeColor, 0x9aa4b8);
  const second = spec.bladeColor2 === undefined ? null : colorOr(spec.bladeColor2, blade);
  const glow = spec.glowColor === undefined ? null : colorOr(spec.glowColor, 0xffffff);
  const hilt = colorOr(spec.hiltColor, 0x3a3038);
  const ink = (color: number, alpha = 1): Ink => ({ color, alpha });

  // 刃身三段：light / main / dark。bladeColor2 比主色暗 → 刀背暗面；比主色亮 → 刃线高光
  let light = mix(blade, 0xffffff, 0.5);
  let main = blade;
  let dark = shade(blade, 0.62);
  if (second !== null) {
    const delta = luma(second) - luma(blade);
    if (delta < -12) dark = second;
    else if (delta > 12) light = second;
  }
  if (saber) {
    // 光剑：剑芯取亮的那只颜色（数据里白色可能写在 bladeColor2），剑鞘取暗的
    const core = second !== null && luma(second) > luma(blade) ? second : blade;
    light = mix(core, 0xffffff, 0.6);
    main = core;
    dark = core === blade ? (second ?? shade(blade, 0.78)) : blade;
  }

  // 标志元素两色；没有标志元素时这两色给光晕（钝器且不发光时给打击面钢箍）
  const accent: WeaponIconAccent = spec.accent ?? 'none';
  let fx1: Ink;
  let fx2: Ink;
  if (accent === 'flame') {
    fx1 = ink(glow ?? 0xffb13b); // 外焰取发光色（没有就用暖橙）
    fx2 = ink(0xd8281c); // 焰心红
  } else if (accent === 'lightning') {
    fx1 = ink(glow === null ? 0xaef0ff : mix(glow, 0xffffff, 0.55)); // 亮蓝（有发光色时提亮）
    fx2 = ink(0x8a5cff); // 亮紫
  } else if (accent === 'moon') {
    fx1 = ink(glow ?? 0xfff4c2); // 月牙淡黄（取发光色）
    fx2 = ink(mix(glow ?? 0xfff4c2, 0xffffff, 0.35), 0.45); // 更淡的外缘
  } else if (accent === 'blood') {
    fx1 = ink(glow ?? 0xd82a2a); // 血滴高光（有发光色时以它为亮红）
    fx2 = ink(shade(glow ?? 0xd82a2a, 0.42)); // 血滴暗红
  } else if (accent === 'shadow') {
    const fog = glow === null ? 0x2a1040 : mix(glow, 0x14081c, 0.74); // 暗紫黑雾：两档半透明
    fx1 = ink(fog, 0.62);
    fx2 = ink(fog, 0.34);
  } else if (glow === null && plainBlunt) {
    fx1 = ink(0xc4cad4); // 钢箍亮面
    fx2 = ink(0x6a7280); // 钢箍暗面
  } else {
    fx1 = ink(glow ?? mix(blade, 0xffffff, 0.35)); // 光晕：实心一档
    fx2 = ink(fx1.color, 0.5); // 半透明一档
  }
  return { outline: WEAPON_ICON_OUTLINE, light, main, dark, hilt, hiltDark: shade(hilt, 0.62), fx1, fx2 };
}

// ---------------------------------------------------------------- 标志元素的形状数据

/** 火舌轮廓：(沿剑身朝剑尖, 向外)，a / c 单位 */
const FLAME_LICK: ReadonlyArray<Point> = [
  [-1.6, 0],
  [1.6, 0],
  [2.0, 1.5],
  [2.8, 5.2],
  [1.5, 2.9],
  [0.9, 2.1],
  [0.3, 3.5],
  [-0.5, 3.9],
  [-1.1, 2.0],
];
/** 火舌位置：[占刃长比例, 一侧（−1 刃侧 / +1 刀背侧）] */
const FLAME_ANCHORS: ReadonlyArray<Point> = [
  [0.36, -1],
  [0.58, -1],
  [0.78, 1],
];
/** 火纹：斜跨刃面的三道锯齿带（占刃长比例） */
const FLAME_MARKS: readonly number[] = [0.26, 0.48, 0.7];
/** 血滴形状：每行 [起始列偏移, 宽]（逻辑像素） */
const BLOOD_BIG: ReadonlyArray<Point> = [
  [0, 1],
  [-1, 2],
  [-1, 2],
  [0, 1],
];
const BLOOD_SMALL: ReadonlyArray<Point> = [
  [0, 1],
  [0, 2],
  [0, 1],
];
/** 血滴位置：[占刃长比例, 形状]；第一滴挂在剑尖 */
const BLOOD_DROPS: ReadonlyArray<readonly [number, ReadonlyArray<Point>]> = [
  [1, BLOOD_BIG],
  [0.84, BLOOD_SMALL],
  [0.7, BLOOD_SMALL],
];

// ---------------------------------------------------------------- 绘制

/**
 * 把 WeaponIconSpec 画进帧缓冲（纯像素运算，浏览器 / Node 都能跑）。背景透明；返回的 Px 可直接 putImageData。
 */
export function paintWeaponIcon(spec: WeaponIconSpec, size: WeaponIconSize = 64): Px {
  const n = assertSize(size);
  const saber = spec.shape === 'lightsaber';
  const shape = buildShape(spec);
  const accent: WeaponIconAccent = WEAPON_ICON_ACCENTS.includes(spec.accent as WeaponIconAccent) ? (spec.accent as WeaponIconAccent) : 'none';
  const hasGlow = spec.glowColor !== undefined;
  const plainHead = shape.head && accent === 'none' && !hasGlow; // 素锤：标志元素的两色让给打击面钢箍
  const pal = buildPalette(spec, saber, plainHead);
  const hasAccent = accent !== 'none';
  const k = shape.k;
  const u = n / 64; // 每个逻辑像素的设备像素数
  const dp = 1 / u; // 一个设备像素折合的逻辑像素
  const { pStart, pEnd, section } = shape;
  const bladeLength = pEnd - pStart;

  // 武器包围盒中心落在 (31, 33)：右上方多留 2px 给剑尖附近的标志元素
  const { aMin, aMax, cMin, cMax } = shape.box;
  const gx = Math.round(31 - (aMin + aMax + cMin + cMax) / 2);
  const gy = Math.round(33 - (cMin + cMax - aMin - aMax) / 2);

  const px = new Px(n, n, 1);
  const total = n * n;
  const parts = new Uint8Array(total);
  const ps = new Float32Array(total);
  const qs = new Float32Array(total);

  /** 火纹：三道向剑尖倾斜的锯齿带，热芯 fx1、外焰 fx2；不在带上返回 0 */
  const flameMark = (p: number, q: number, center: number): number => {
    const jag = (Math.floor(q + 64) & 1) === 0 ? 0.4 * k : -0.4 * k; // 奇偶行锯齿
    for (const mark of FLAME_MARKS) {
      const s = p - pStart - mark * bladeLength - 0.55 * (q - center);
      const span = 1.5 * k + jag;
      if (Math.abs(s) < span) return Math.abs(s) < span - 1.1 * k ? pal.fx1.color : pal.fx2.color;
    }
    return 0;
  };

  // ———— 刃身着色：刃线高光 1 设备像素 → 刃面主色 → 刀背暗色（宽刃中间加一道刀樋线）
  const bladeTone = (p: number, q: number): number => {
    const sec = section(p);
    if (!sec) return pal.main;
    const w = sec[1] - sec[0];
    const t = q - sec[0];
    if (shape.head) {
      // 锤头：左上半亮面 / 中间主色 / 右下暗面；两端打击面是箍带（素锤 = 钢色，带元素 = 随锤头明暗）
      const band = p < pStart + 1.25 * k || p > pEnd - 1.25 * k;
      if (band) return q < 0 ? (plainHead ? pal.fx1.color : pal.light) : plainHead ? pal.fx2.color : pal.dark;
      return q < -shape.halfWidth / 3 ? pal.light : q > shape.halfWidth / 3 ? pal.dark : pal.main;
    }
    if (accent === 'flame') {
      const mark = flameMark(p, q, (sec[0] + sec[1]) / 2);
      if (mark !== 0) return mark;
    }
    let tone: number;
    if (saber) {
      // 光剑：中心炽白能量芯 + 高饱和锐利能量刃体 + 极窄外缘能量暗边（绝不糊成圆头奶油棒）
      const center = (sec[0] + sec[1]) / 2;
      const distCenter = Math.abs(q - center);
      if (distCenter < 0.62 * k + 0.15 * dp) tone = pal.light;
      else if (t < 0.65 * k || t >= w - 0.65 * k) tone = pal.dark;
      else tone = pal.main;
    } else if (w >= 7) {
      // 巨剑：明显立体双斜面劈面 + 中脊分界高光
      const mid = w * 0.5;
      if (t < 1.1 * dp || Math.abs(t - mid) < 0.55) tone = pal.light;
      else if (t > mid) tone = pal.dark;
      else tone = pal.main;
    } else {
      const darkWidth = Math.max(1, Math.floor(w / 3.2));
      tone = t < dp ? pal.light : t >= w - darkWidth ? pal.dark : pal.main;
    }
    // 血：刃尖一段的刃线高光换成亮红
    if (accent === 'blood' && tone === pal.light && p > pEnd - 0.24 * bladeLength) tone = pal.fx1.color;
    return tone;
  };

  // ———— 1. 本体
  for (let y = 0; y < n; y++) {
    const dy = (y + 0.5) / u - gy;
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / u - gx;
      const p = dx - dy;
      const q = dx + dy;
      const i = y * n + x;
      ps[i] = p;
      qs[i] = q;
      const part = shape.sample(p, q);
      if (part === 'none') continue;
      parts[i] = part === 'blade' ? CODE_BLADE : CODE_HILT;
      // 缠柄 = 垂直于剑身的斜条纹；护手 / 柄头朝光（左上）的一半亮
      const color =
        part === 'blade' ? bladeTone(p, q) : part === 'hilt' ? ((Math.floor(p / (1.5 * k)) & 1) === 0 ? pal.hilt : pal.hiltDark) : q < 0 ? pal.hilt : pal.hiltDark;
      px.set(x, y, color);
    }
  }

  const dBlade = distanceField(parts, CODE_BLADE, n);
  const dHilt = distanceField(parts, CODE_HILT, n);
  const setInk = (x: number, y: number, ink: Ink): void => px.set(x, y, ink.color, ink.alpha);

  // ———— 2. 描边：离本体 2 设备像素内（光剑只给护手 / 柄描边）
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      if (parts[i] !== 0) continue;
      const d = shape.outlineBlade ? Math.min(dBlade[i]!, dHilt[i]!) : dHilt[i]!;
      if (d <= OUTLINE_PX) px.set(x, y, pal.outline);
    }
  }

  // ———— 3. 背景层（只落透明像素且保留最外 1 逻辑像素留白）：月牙 → 雾气 → 光晕
  const moon = accent === 'moon' ? new Uint8Array(total) : null;
  for (let y = u; y < n - u; y++) {
    for (let x = u; x < n - u; x++) {
      const i = y * n + x;
      if (px.getAlpha(x, y) !== 0) continue;
      const p = ps[i]!;
      const q = qs[i]!;
      const lx = Math.floor(x / u);
      const ly = Math.floor(y / u);
      const checker = ((lx + ly) & 1) === 0;
      const quarter = (lx & 1) === 0 && (ly & 1) === 0;
      const d = dBlade[i]!;

      if (moon) {
        // 月牙：两个等圆相减，鼓腹朝刃侧、月牙尖没入剑身后面
        const along = (p - (pStart + pEnd) / 2) / 2;
        const cross = q / 2;
        const r = 11 * k;
        const e = 3.5 * k;
        if (along * along + (cross + e) ** 2 <= r * r && along * along + (cross - e) ** 2 > r * r) {
          moon[i] = 1;
          setInk(x, y, pal.fx1);
          continue;
        }
      }
      if (accent === 'shadow' && d > OUTLINE_PX && d <= OUTLINE_PX + 3.5 * u) {
        // 暗影雾气：剑身两侧的分块半透明紫黑雾，越近越浓、越靠剑尖越密
        const depth = (d - OUTLINE_PX) / u;
        const noise = hash2(Math.floor(p / (5 * k)), Math.floor(q / (3 * k)));
        const density = (0.82 - depth * 0.14) * (0.55 + 0.45 * clamp(p / pEnd, 0, 1));
        if (noise < density) setInk(x, y, depth <= 2.2 ? pal.fx1 : pal.fx2);
        continue;
      }
      if (hasGlow && d > 0) {
        // 光晕：光剑紧贴光刃 1px 的丝滑清透能量边（无杂乱外缘毛刺，剑尖收束保持针尖锐度）；发射口根部带微弱聚能辉光
        if (saber) {
          const nearTip = p > pEnd - 2.4 * k;
          const nearEmitter = p < pStart + 0.35 * bladeLength;
          if (!nearTip && d <= 1 * u) {
            if (hasAccent) {
              if (checker) setInk(x, y, pal.fx1);
            } else setInk(x, y, pal.fx2);
          } else if (nearEmitter && d <= 2 * u && checker) {
            setInk(x, y, hasAccent ? pal.fx1 : pal.fx2);
          }
        } else if (d <= OUTLINE_PX + 2 * u) {
          if (checker) setInk(x, y, pal.fx1);
        } else if (d <= OUTLINE_PX + 4 * u && quarter) setInk(x, y, pal.fx1);
      }
    }
  }
  if (moon) {
    // 月牙外缘再抖一圈更淡的光（与月牙相邻的棋盘格）
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = y * n + x;
        if (moon[i] !== 0 || px.getAlpha(x, y) !== 0 || ((Math.floor(x / u) + Math.floor(y / u)) & 1) !== 0) continue;
        if ((x > 0 && moon[i - 1] !== 0) || (x < n - 1 && moon[i + 1] !== 0) || (y > 0 && moon[i - n] !== 0) || (y < n - 1 && moon[i + n] !== 0)) {
          setInk(x, y, pal.fx2);
        }
      }
    }
  }

  // ———— 4. 前景层：火舌 / 闪电 / 血滴（画在描边之上）
  const toScreen = (pts: ReadonlyArray<Point>): Array<Point> =>
    pts.map(([p, q]): Point => [gx + (p + q) / 2, gy + (q - p) / 2]);

  if (accent === 'flame') {
    const lick = FLAME_LICK.map(([x, y]): Point => [x * k, y * k]);
    const anchors = FLAME_ANCHORS.map(([t, side]) => {
      const pA = pStart + t * bladeLength;
      const sec = section(pA) ?? [-k, k];
      return { pA, qA: side < 0 ? sec[0] : sec[1], side };
    });
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = y * n + x;
        for (const { pA, qA, side } of anchors) {
          const ax = (ps[i]! - pA) / 2; // 沿剑身（a 单位）
          const ay = (side * (qs[i]! - qA)) / 2; // 向外（c 单位）
          if (ay < -0.5 * k || ay > 5.5 * k || ax < -2 * k || ax > 3.5 * k) continue; // 包围盒粗筛
          if (!inPolygon(ax, ay, lick)) continue;
          px.set(x, y, segDist(ax, ay, 0, 0, 1.5 * k, 3 * k) <= 0.8 * k ? pal.fx1.color : pal.fx2.color); // 舌心热焰
          break;
        }
      }
    }
  }

  if (accent === 'lightning') {
    // 主电弧沿剑身之字穿行、冲出剑尖后分叉（亮色，右下垫一层紫影）；副电弧紫色，沿刀背外侧走
    const step = 3 * k;
    const main: Point[] = [];
    for (let p = 0.1 * pEnd, flip = 0; p < pEnd - 1; p += step, flip ^= 1) {
      const sec = section(p) ?? [-k, k];
      main.push([p, flip === 0 ? sec[0] + 0.6 * k : sec[1] - 0.6 * k]);
    }
    const tipSec = section(pEnd - 0.75 * k) ?? [0, 0];
    const tip: Point = [pEnd - 1, (tipSec[0] + tipSec[1]) / 2];
    const boltMain = toScreen([...main, tip]);
    const forkA = toScreen([tip, [pEnd + 2.8 * k, tip[1] - 4.2 * k]]);
    const forkB = toScreen([tip, [pEnd + 1.8 * k, tip[1] + 4.2 * k]]);
    const side: Point[] = [];
    for (let p = 0.08 * pEnd, flip = 0; p < 0.72 * pEnd; p += step, flip ^= 1) {
      const sec = section(p) ?? [-k, k];
      side.push([p, sec[1] + (flip === 0 ? 2.3 : 0.9) * k]);
    }
    const boltSide = toScreen(side);
    for (let y = u; y < n - u; y++) {
      const Y = (y + 0.5) / u;
      for (let x = u; x < n - u; x++) {
        const X = (x + 0.5) / u;
        if (polyDist(X, Y, boltMain) <= 0.6 || polyDist(X, Y, forkA) <= 0.6) px.set(x, y, pal.fx1.color);
        else if (
          polyDist(X - 0.5, Y - 0.5, boltMain) <= 0.6 ||
          polyDist(X - 0.5, Y - 0.5, forkA) <= 0.6 ||
          polyDist(X, Y, boltSide) <= 0.6 ||
          polyDist(X, Y, forkB) <= 0.6
        ) {
          px.set(x, y, pal.fx2.color);
        }
      }
    }
  }

  if (accent === 'blood') {
    // 血滴从刀背一侧垂直往下滴（屏幕竖直），第一滴挂在剑尖
    for (const [t, rows] of BLOOD_DROPS) {
      const at = pStart + t * bladeLength - (t >= 1 ? 1 : 0);
      const sec = section(at) ?? [-k, k];
      const hang = t >= 1 ? (sec[0] + sec[1]) / 2 : sec[1];
      const col = Math.floor(gx + (at + hang) / 2);
      const top = Math.floor(gy + (hang - at) / 2) + Math.ceil(OUTLINE_PX / u);
      rows.forEach(([dx, w], row) => {
        for (let i = 0; i < w; i++) {
          px.rect((col + dx + i) * u, (top + row) * u, u, u, row === 1 && i === 0 ? pal.fx1.color : pal.fx2.color);
        }
      });
    }
  }

  return px;
}

function assertSize(size: number): WeaponIconSize {
  if (size !== 64 && size !== 128) throw new RangeError(`weapon-icon: 尺寸只支持 64 / 128，收到 ${String(size)}`);
  return size;
}

// ---------------------------------------------------------------- 输出：canvas / dataURL

/** 画到固定尺寸的 canvas 上（浏览器返回真正的 HTMLCanvasElement；无 DOM 时返回内置最小画布，见文件头） */
export function renderWeaponIcon(spec: WeaponIconSpec, size: WeaponIconSize = 64): HTMLCanvasElement {
  const n = assertSize(size);
  const frame = paintWeaponIcon(spec, n);
  const canvas = createCanvas(n);
  canvas.width = n;
  canvas.height = n;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const image = ctx.createImageData(n, n);
    image.data.set(frame.data);
    ctx.putImageData(image, 0, 0);
  }
  return canvas;
}

/** PNG dataURL（size 缺省 64 = 图鉴列表；128 = 详情大图） */
export function weaponIconDataURL(spec: WeaponIconSpec, size: WeaponIconSize = 64): string {
  return renderWeaponIcon(spec, size).toDataURL('image/png');
}

function createCanvas(size: number): HTMLCanvasElement {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') return document.createElement('canvas');
  return new MemoryCanvas(size, size) as unknown as HTMLCanvasElement;
}

// ---------------------------------------------------------------- 无 DOM 的最小画布 + PNG 编码（vitest / Node 脚本；浏览器不会走到）

/** 只实现 renderWeaponIcon / weaponIconDataURL 用到的接口：width / height / getContext('2d') / toDataURL */
class MemoryCanvas {
  width: number;
  height: number;
  readonly pixels: Uint8ClampedArray;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8ClampedArray(width * height * 4);
  }

  getContext(kind: string): MemoryContext | null {
    return kind === '2d' ? new MemoryContext(this) : null;
  }

  toDataURL(type = 'image/png'): string {
    if (type !== 'image/png') return 'data:,';
    return `data:image/png;base64,${encodeBase64(encodePng(this.pixels, this.width, this.height))}`;
  }
}

class MemoryContext {
  private readonly canvas: MemoryCanvas;

  constructor(canvas: MemoryCanvas) {
    this.canvas = canvas;
  }

  createImageData(width: number, height: number): ImageData {
    return { width, height, data: new Uint8ClampedArray(width * height * 4) } as ImageData;
  }

  putImageData(image: ImageData, dx = 0, dy = 0): void {
    const { width: cw, height: ch } = this.canvas;
    for (let y = 0; y < Math.min(image.height, ch - dy); y++) {
      for (let x = 0; x < Math.min(image.width, cw - dx); x++) {
        const from = (y * image.width + x) * 4;
        const to = ((y + dy) * cw + x + dx) * 4;
        for (let c = 0; c < 4; c++) this.canvas.pixels[to + c] = image.data[from + c]!;
      }
    }
  }

  getImageData(sx: number, sy: number, sw: number, sh: number): ImageData {
    const data = new Uint8ClampedArray(sw * sh * 4);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const from = ((y + sy) * this.canvas.width + x + sx) * 4;
        const to = (y * sw + x) * 4;
        for (let c = 0; c < 4; c++) data[to + c] = this.canvas.pixels[from + c]!;
      }
    }
    return { width: sw, height: sh, data } as ImageData;
  }
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = -1;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** RGBA8 → PNG（过滤类型全 0；zlib 用存储块，不压缩也无依赖——只服务无 DOM 的兜底路径，浏览器走原生 toDataURL） */
function encodePng(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const stride = width * 4 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1);
  }
  let a = 1;
  let b = 0;
  for (let i = 0; i < raw.length; i++) {
    a = (a + raw[i]!) % 65521; // Adler-32
    b = (b + a) % 65521;
  }
  const blockCount = Math.max(1, Math.ceil(raw.length / 65535));
  const zlib = new Uint8Array(raw.length + blockCount * 5 + 6);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  let at = 2;
  for (let offset = 0; offset < raw.length; offset += 65535) {
    const len = Math.min(65535, raw.length - offset);
    zlib[at++] = offset + len >= raw.length ? 1 : 0; // BFINAL
    zlib[at++] = len & 0xff; // LEN
    zlib[at++] = len >> 8;
    zlib[at++] = ~len & 0xff; // NLEN
    zlib[at++] = (~len >> 8) & 0xff;
    zlib.set(raw.subarray(offset, offset + len), at);
    at += len;
  }
  zlib[at++] = b >>> 8;
  zlib[at++] = b & 0xff;
  zlib[at++] = a >>> 8;
  zlib[at] = a & 0xff;
  const ihdr = new Uint8Array(13);
  const header = new DataView(ihdr.buffer);
  header.setUint32(0, width);
  header.setUint32(4, height);
  ihdr[8] = 8; // 位深
  ihdr[9] = 6; // 颜色类型 RGBA
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = [pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib), pngChunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(signature.length + chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  out.set(signature, 0);
  let cursor = signature.length;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const triple = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    parts.push(
      BASE64[(triple >> 18) & 63]!,
      BASE64[(triple >> 12) & 63]!,
      i + 1 < bytes.length ? BASE64[(triple >> 6) & 63]! : '=',
      i + 2 < bytes.length ? BASE64[triple & 63]! : '=',
    );
  }
  return parts.join('');
}

// ---------------------------------------------------------------- 示例 spec（自测与预览；图鉴实际用的参数在 src/data/equipment/codex.ts 的 entry.icon）

/**
 * 预设图标参数：前 10 把是 55–70 级代表武器（键 = codex 条目 id 去掉前缀），后 5 把是补全形状 / 标志元素组合的样例。
 * 仅供 weapon-icon.test.ts 与 tools/weapon-icons-preview.mjs 使用，不是数值数据。
 */
export const WEAPON_ICON_PRESETS: Readonly<Record<string, WeaponIconSpec>> = Object.freeze({
  // ———— 太刀 ————
  tulu: { shape: 'katana', bladeColor: 0xb0202a, bladeColor2: 0x6a0f16, hiltColor: 0x2a2530, accent: 'blood' }, // 屠戮之刃
  moonlight: { shape: 'katana', bladeColor: 0xe8e4f8, bladeColor2: 0x9f98d8, glowColor: 0xfff4c2, hiltColor: 0x1c2340, accent: 'moon' }, // 月之光芒
  'blood-dance': { shape: 'katana', bladeColor: 0xd8304a, bladeColor2: 0x801020, hiltColor: 0x1a1218, accent: 'blood' }, // 血舞旋月刀
  'sample-katana': { shape: 'katana', bladeColor: 0xc8ccd8, bladeColor2: 0x8a90a0, hiltColor: 0x3a2a20, accent: 'none' }, // 样例：素钢太刀
  // ———— 光剑 ————
  'millennium-light': { shape: 'lightsaber', bladeColor: 0xfff6d8, bladeColor2: 0xffd86b, glowColor: 0xffe9a8, hiltColor: 0x3a3f55 }, // 千年之光
  'blazing-sun': { shape: 'lightsaber', bladeColor: 0xffd070, bladeColor2: 0xff7a2a, glowColor: 0xffb347, hiltColor: 0x5a2a1a, accent: 'flame' }, // 光炎剑 - 烈日裁决
  'sample-saber-ice': { shape: 'lightsaber', bladeColor: 0xe8f8ff, bladeColor2: 0x60c8f0, glowColor: 0x9ee8ff, hiltColor: 0x2a3a4a }, // 样例：冰蓝光剑
  // ———— 巨剑 ————
  apophis: { shape: 'greatsword', bladeColor: 0x5a1a2a, bladeColor2: 0x2a0a12, hiltColor: 0x1e1620, accent: 'shadow' }, // 魔剑阿波菲斯
  'western-flame': { shape: 'greatsword', bladeColor: 0xffa040, bladeColor2: 0xc03818, hiltColor: 0x4a2218, accent: 'flame' }, // 万剑之王 - 西方之炎
  'sample-gs-steel': { shape: 'greatsword', bladeColor: 0x9aa4b8, bladeColor2: 0x5a6478, hiltColor: 0x2a2230, accent: 'lightning', size: 'normal' }, // 样例：钢巨剑（normal 档）
  // ———— 短剑 ————
  wuying: { shape: 'shortsword', bladeColor: 0x8aa8ff, bladeColor2: 0x4b5fb8, glowColor: 0xa0b8ff, hiltColor: 0x2a3050 }, // 无影剑 - 艾雷诺
  'thunder-kanya': { shape: 'shortsword', bladeColor: 0xb8c8ff, bladeColor2: 0x6a7fd8, hiltColor: 0x2a3a5a, accent: 'lightning' }, // 雷鸣剑 - 坎亚
  'sample-ss-moon': { shape: 'shortsword', bladeColor: 0xd8d0f0, bladeColor2: 0x8a7ab8, glowColor: 0xfff4c2, hiltColor: 0x2a2238, accent: 'moon' }, // 样例：月影短剑
  // ———— 钝器 ————
  liehun: { shape: 'blunt', bladeColor: 0x8a6a4a, bladeColor2: 0x5a4030, hiltColor: 0x3a2a1a }, // 裂魂（钝器样例）
  'sample-blunt': { shape: 'blunt', bladeColor: 0x6a7080, bladeColor2: 0x3a4050, hiltColor: 0x2a2020, accent: 'blood' }, // 样例：染血战锤
});
