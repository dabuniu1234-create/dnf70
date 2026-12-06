/**
 * 技能特效 · 像素图形库（纯帧缓冲绘制，不依赖 Phaser）。
 *
 * 每个形状都按规格表的「三层刀光」画：核心 1px 纯白 + 内层主色 + 外层辅色半透明，再加抖动光晕；
 * 形状比例按 fx/*.md §3.2：横斩 = 宽弧（≈3:1），上挑 = 竖弧（≈1:1.5），突刺 = 直线拖尾（≈4:1）。
 * 画布以中心为原点；朝向（左 / 右、上挑方向）由参数控制，调用方按角色 facing 选。
 */

import { Px, mix, shade } from '../pixel/px';

/** 三层色 + 光晕色（0xRRGGBB） */
export interface FxColors {
  core: number;
  main: number;
  outer: number;
  glow: number;
}

export interface ArcOptions {
  /** true = 横斩宽弧（椭圆扁），false = 上挑竖弧（椭圆高） */
  horizontal: boolean;
  /** 弧线扫描起点：1 = 自上而下（左→右），-1 = 自下而上 */
  flip: 1 | -1;
  /** 中段最粗处直径（px） */
  thickness: number;
  /** 弧展开角度（度），缺省 110 */
  sweep?: number;
}

/** 弧线刀光：沿椭圆弧逐点画三层圆帽，两端收细 */
export function paintArc(px: Px, c: FxColors, o: ArcOptions): void {
  const cx = px.width / 2;
  const cy = px.height / 2;
  const rx = Math.max(6, px.width / 2 - 4);
  const ry = Math.max(4, px.height / 2 - 4);
  const sweep = ((o.sweep ?? 110) * Math.PI) / 180;
  const steps = Math.max(24, Math.round((rx + ry) * 0.9));
  const point = (t: number): { x: number; y: number } => {
    const a = -sweep / 2 + sweep * t;
    // 横斩：弧向右鼓（角色面向侧）；竖弧：向上鼓。flip 只交换扫描方向
    const base = o.horizontal ? 0 : -Math.PI / 2;
    return { x: cx + Math.cos(a + base) * rx, y: cy + Math.sin(a + base) * ry * o.flip };
  };
  const radius = (t: number, k: number): number => Math.max(0.6, (o.thickness / 2) * Math.pow(Math.sin(Math.PI * t), 0.75) * k);
  // 光晕：沿弧稀疏撒点
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const p = point(t);
    if (i % 2 === 0) px.glow(p.x, p.y, radius(t, 2.6), c.glow, 0.35);
  }
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = point(t);
    px.circle(p.x, p.y, radius(t, 1.6), c.outer, 0.55);
  }
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = point(t);
    px.circle(p.x, p.y, radius(t, 1.0), c.main);
  }
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = point(t);
    px.circle(p.x, p.y, radius(t, 0.38), c.core);
  }
}

export interface TrailOptions {
  /** 朝向：1 = 向右 */
  dir: 1 | -1;
  thickness: number;
}

/** 突刺直线拖尾（≈4:1）：从握柄（画布靠角色一侧）伸到尖端，尖端亮、根部细 */
export function paintTrail(px: Px, c: FxColors, o: TrailOptions): void {
  const cy = px.height / 2;
  const x0 = o.dir === 1 ? 3 : px.width - 3;
  const x1 = o.dir === 1 ? px.width - 3 : 3;
  const len = Math.abs(x1 - x0);
  const steps = Math.max(12, Math.round(len));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const r = Math.max(0.6, (o.thickness / 2) * (0.25 + 0.75 * t));
    px.circle(x, cy, r * 2.2, c.outer, 0.35 + 0.3 * t);
    px.circle(x, cy, r * 1.2, c.main, 0.6 + 0.4 * t);
    px.circle(x, cy, r * 0.5, c.core, 0.5 + 0.5 * t);
  }
  px.glow(x1, cy, o.thickness * 1.5, c.glow, 0.5);
  // 尖端菱形亮块
  px.circle(x1, cy, Math.max(1.5, o.thickness * 0.6), c.core);
}

export interface RingOptions {
  rx: number;
  ry: number;
  thickness: number;
}

/** 地面环状冲击波：椭圆环三层 + 外缘抖动光 */
export function paintRing(px: Px, c: FxColors, o: RingOptions): void {
  const cx = px.width / 2;
  const cy = px.height / 2;
  px.ellipse(cx, cy, o.rx + 3, o.ry + 3, c.glow, 0.3);
  px.ellipse(cx, cy, o.rx + 3, o.ry + 3, 0);
  px.ring(cx, cy, 1, 1, 0);
  // 外层：半透明宽带
  for (let d = -o.thickness; d <= o.thickness; d += 1) ellipseBand(px, cx, cy, o.rx + d, o.ry + Math.max(0, d * (o.ry / Math.max(1, o.rx))), c.outer, 0.55);
  for (let d = -Math.round(o.thickness / 2); d <= Math.round(o.thickness / 2); d++) ellipseBand(px, cx, cy, o.rx + d, o.ry + Math.max(0, d * (o.ry / Math.max(1, o.rx))), c.main, 1);
  ellipseBand(px, cx, cy, o.rx, o.ry, c.core, 1);
}

/** 椭圆的一圈像素（逐行扫描，带斜率补偿避免断点） */
function ellipseBand(px: Px, cx: number, cy: number, rx: number, ry: number, color: number, alpha: number): void {
  const steps = Math.max(48, Math.round((rx + ry) * 3));
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    px.set(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, color, alpha);
    if (Math.abs(Math.cos(a)) > 0.7) px.set(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry + 1, color, alpha);
    else px.set(cx + Math.cos(a) * rx + 1, cy + Math.sin(a) * ry, color, alpha);
  }
}

export interface DiscOptions {
  rx: number;
  ry: number;
  /** 内核占比（0..1），内核纯白，向外主色 → 辅色抖动 */
  coreRatio?: number;
}

/** 实心发光盘（爆炸球 / 领域底）：核心 → 主色 → 辅色抖动过渡 */
export function paintDisc(px: Px, c: FxColors, o: DiscOptions): void {
  const cx = px.width / 2;
  const cy = px.height / 2;
  const coreRatio = o.coreRatio ?? 0.35;
  for (let y = -Math.ceil(o.ry) - 2; y <= o.ry + 2; y++) {
    for (let x = -Math.ceil(o.rx) - 2; x <= o.rx + 2; x++) {
      const d = Math.sqrt((x * x) / (o.rx * o.rx) + (y * y) / (o.ry * o.ry));
      if (d > 1.12) continue;
      const bayer = bayerAt(Math.round(cx + x), Math.round(cy + y));
      if (d < coreRatio) px.set(cx + x, cy + y, c.core);
      else if (d < coreRatio + 0.18) px.set(cx + x, cy + y, bayer < 0.5 ? c.core : c.main);
      else if (d < 0.82) px.set(cx + x, cy + y, c.main);
      else if (d < 1) px.set(cx + x, cy + y, bayer < ((d - 0.82) / 0.18) ? c.outer : c.main);
      else px.set(cx + x, cy + y, c.glow, (1.12 - d) * 1.5);
    }
  }
}

export interface FieldOptions {
  rx: number;
  ry: number;
  /** 符文个数（沿内圈均匀分布） */
  runes: number;
  /** 符文旋转相位（0..1） */
  phase: number;
  /** 辐条数（0 = 无） */
  spokes?: number;
  inner?: boolean;
}

/** 地面法阵：外环（三层）+ 内圈符文 + 辐条 + 半透明底 */
export function paintField(px: Px, c: FxColors, o: FieldOptions): void {
  const cx = px.width / 2;
  const cy = px.height / 2;
  // 底：抖动半透明
  for (let y = -Math.ceil(o.ry); y <= o.ry; y++) {
    const span = o.rx * Math.sqrt(Math.max(0, 1 - (y * y) / (o.ry * o.ry)));
    for (let x = -Math.ceil(span); x <= span; x++) {
      if (bayerAt(Math.round(cx + x), Math.round(cy + y)) < 0.22) px.set(cx + x, cy + y, c.outer, 0.35);
    }
  }
  ellipseBand(px, cx, cy, o.rx, o.ry, c.outer, 0.7);
  ellipseBand(px, cx, cy, o.rx - 1, o.ry - 1, c.main, 1);
  ellipseBand(px, cx, cy, o.rx - 2, o.ry - 2, c.core, 1);
  if (o.inner !== false) {
    ellipseBand(px, cx, cy, o.rx * 0.72, o.ry * 0.72, c.main, 0.9);
    ellipseBand(px, cx, cy, o.rx * 0.4, o.ry * 0.4, c.main, 0.8);
  }
  const spokes = o.spokes ?? 0;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2 + o.phase * Math.PI * 2;
    for (let t = 0.42; t < 0.98; t += 0.02) px.set(cx + Math.cos(a) * o.rx * t, cy + Math.sin(a) * o.ry * t, c.outer, 0.7);
  }
  // 符文：内圈上的小「字」——每个是 2~3 段短线的组合，随 phase 旋转
  for (let i = 0; i < o.runes; i++) {
    const a = ((i / o.runes) * Math.PI * 2) + o.phase * Math.PI * 2;
    const gx = cx + Math.cos(a) * o.rx * 0.56;
    const gy = cy + Math.sin(a) * o.ry * 0.56;
    const glyph = i % 4;
    px.set(gx - 2, gy, c.core);
    px.set(gx - 1, gy, c.core);
    px.set(gx, gy, c.core);
    px.set(gx + 1, gy, c.core);
    px.set(gx + 2, gy, c.core);
    if (glyph === 0) {
      px.set(gx, gy - 2, c.core);
      px.set(gx, gy - 1, c.core);
    } else if (glyph === 1) {
      px.set(gx - 2, gy - 2, c.core);
      px.set(gx + 2, gy + 2, c.core);
    } else if (glyph === 2) {
      px.set(gx - 1, gy - 2, c.core);
      px.set(gx + 1, gy + 2, c.core);
      px.set(gx + 1, gy - 2, c.core);
    } else {
      px.set(gx, gy + 2, c.core);
    }
    px.set(gx, gy, c.glow);
  }
}

/** 能量柱：自地面向上的三层光柱，顶部火舌状抖动 */
export function paintPillar(px: Px, c: FxColors, width: number): void {
  const cx = px.width / 2;
  const base = px.height - 1;
  const h = px.height - 2;
  for (let y = 0; y < h; y++) {
    const t = 1 - y / h; // 底 1 → 顶 0
    const half = Math.max(1, Math.round((width / 2) * (0.35 + 0.65 * t)));
    const bayer = bayerAt(0, y);
    px.rect(cx - half - 2, base - y, half * 2 + 4, 1, c.outer, 0.35 * t + 0.1);
    px.rect(cx - half, base - y, half * 2, 1, c.main, 0.55 + 0.45 * t);
    if (t > 0.25 || bayer < t * 2) px.rect(cx - Math.max(1, Math.round(half * 0.4)), base - y, Math.max(2, Math.round(half * 0.8)), 1, c.core, 0.6 + 0.4 * t);
    if (t > 0.7 && bayer < 0.4) px.set(cx + (bayer < 0.2 ? -half - 3 : half + 3), base - y, c.glow, 0.8);
  }
  px.glow(cx, base - h * 0.3, width * 1.2, c.glow, 0.4);
}

/** 龙卷 / 飓风：一叠左右摆动的椭圆带，自下而上变窄 */
export function paintTornado(px: Px, c: FxColors, rx: number, phase = 0): void {
  const cx = px.width / 2;
  const base = px.height - 1;
  const h = px.height - 2;
  for (let y = 0; y < h; y += 2) {
    const t = 1 - y / h;
    const w = rx * (0.25 + 0.75 * t);
    const sway = Math.sin((y / 14) * Math.PI + phase * Math.PI * 2) * rx * 0.35 * (1 - t);
    const bayer = bayerAt(0, y);
    px.ellipse(cx + sway, base - y, w + 3, 2, c.outer, 0.35);
    px.ellipse(cx + sway, base - y, w, 1, c.main, 0.75);
    if (bayer < 0.5) px.ellipse(cx + sway - w * 0.3, base - y, w * 0.35, 1, c.core, 0.8);
  }
  px.glow(cx, base - h * 0.5, rx * 1.3, c.glow, 0.3);
}

export interface CrescentOptions {
  /** true = 竖立新月（邪光斩剑气），false = 贴地横月（地裂波动剑） */
  vertical: boolean;
  /** 朝向：1 = 向右 */
  dir: 1 | -1;
}

/** 新月形剑气：外凸弧三层 + 内凹暗边 + 拖尾 */
export function paintCrescent(px: Px, c: FxColors, o: CrescentOptions): void {
  const cx = px.width / 2;
  const cy = px.height / 2;
  const rx = o.vertical ? px.width * 0.3 : px.width / 2 - 3;
  const ry = o.vertical ? px.height / 2 - 3 : px.height * 0.35;
  const steps = 90;
  const point = (t: number, k: number): { x: number; y: number } => {
    const a = (-Math.PI * 0.55) + Math.PI * 1.1 * t;
    const base = o.dir === 1 ? 0 : Math.PI;
    return { x: cx + Math.cos(a + base) * rx * k, y: cy + Math.sin(a + base) * ry * k };
  };
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = point(t, 1.12);
    px.glow(p.x, p.y, 6, c.glow, 0.35);
  }
  for (let k = 1.08; k >= 0.78; k -= 0.06) {
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = point(t, k);
      px.set(p.x, p.y, k > 0.96 ? c.outer : c.main, k > 0.96 ? 0.55 : 1);
    }
  }
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = point(t, 0.86);
    px.set(p.x, p.y, c.core);
    px.set(p.x + (o.dir === 1 ? 0 : 0), p.y + 1, c.core);
  }
  // 内凹暗边（弧背一侧压黑，让新月更立）
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = point(t, 0.72);
    px.set(p.x, p.y, 0x0a0610, 0.7);
  }
  // 拖尾：向后方撒的短线
  for (let i = 0; i < 14; i++) {
    const t = 0.2 + (i / 14) * 0.6;
    const p = point(t, 0.9);
    const back = o.vertical ? { x: p.x - o.dir * 10, y: p.y } : { x: p.x - o.dir * 10, y: p.y };
    px.line(p.x, p.y, back.x, back.y, 1, c.main, 0.5);
  }
}

/** 小剑（剑阵 / 飞剑）：竖直朝上的像素短剑，刃三层 */
export function paintSword(px: Px, c: FxColors, length: number): void {
  const cx = Math.round(px.width / 2);
  const tip = 1;
  const hilt = tip + length;
  px.line(cx, hilt, cx, tip, 3, 0x14121a);
  px.line(cx, hilt, cx, tip + 1, 1, c.main);
  px.set(cx, tip, c.core);
  px.set(cx, tip + 1, c.core);
  px.line(cx - 3, hilt - 1, cx + 3, hilt - 1, 1, c.outer);
  px.line(cx, hilt, cx, hilt + 4, 1, 0x3a2a1a);
  px.set(cx, hilt + 4, c.outer);
  px.glow(cx, tip + length * 0.4, 5, c.glow, 0.4);
}

/** 光球（鬼印珠 / 波动珠 / 焰珠）：核心白 → 主色 → 辅色边 + 光晕 */
export function paintOrb(px: Px, c: FxColors, r: number): void {
  const cx = px.width / 2;
  const cy = px.height / 2;
  px.glow(cx, cy, r * 2.2, c.glow, 0.5);
  px.circle(cx, cy, r + 1, c.outer);
  px.circle(cx, cy, r, c.main);
  px.circle(cx - r * 0.2, cy - r * 0.2, r * 0.55, c.core);
}

/** 闪电折线：自顶向下的锯齿主干 + 分叉，三层色 */
export function paintBolt(px: Px, c: FxColors, jag: number): void {
  const rng = px.rng;
  const cx = px.width / 2;
  let x = cx;
  const points: { x: number; y: number }[] = [];
  for (let y = 1; y < px.height - 1; y += 6) {
    x += rng.range(-jag, jag);
    x = Math.max(3, Math.min(px.width - 4, x));
    points.push({ x, y });
  }
  const draw = (pts: { x: number; y: number }[], w: number, color: number, alpha: number): void => {
    for (let i = 1; i < pts.length; i++) px.line(pts[i - 1]!.x, pts[i - 1]!.y, pts[i]!.x, pts[i]!.y, w, color, alpha);
  };
  for (const p of points) px.glow(p.x, p.y, 8, c.glow, 0.35);
  draw(points, 4, c.outer, 0.5);
  draw(points, 2, c.main, 1);
  draw(points, 1, c.core, 1);
  // 分叉
  for (let i = 4; i < points.length - 4; i += 9) {
    const p = points[i]!;
    const branch = [
      p,
      { x: p.x + rng.range(-12, 12), y: p.y + 8 },
      { x: p.x + rng.range(-18, 18), y: p.y + 16 },
    ];
    draw(branch, 1, c.main, 0.9);
  }
}

/** 血十字：竖弧 + 横弧交叉，交叉处亮块 */
export function paintCross(px: Px, c: FxColors, size: number): void {
  const cx = px.width / 2;
  const cy = px.height / 2;
  for (const vertical of [true, false]) {
    for (let d = -size / 2; d <= size / 2; d++) {
      const taper = 1 - Math.pow(Math.abs(d) / (size / 2), 3);
      const t = Math.max(0.5, 3 * taper);
      const x = vertical ? cx + d : cx;
      const y = vertical ? cy : cy + d;
      px.circle(x, y, t * 2, c.outer, 0.45);
      px.circle(x, y, t, c.main);
      px.circle(x, y, t * 0.4, c.core);
    }
  }
  px.glow(cx, cy, size * 0.4, c.glow, 0.6);
  px.circle(cx, cy, 3, c.core);
}

/** 地面裂纹：从中心向两侧的折线裂缝（暗底 + 亮边） */
export function paintCrack(px: Px, c: FxColors, length: number): void {
  const cy = Math.round(px.height / 2);
  for (const dir of [-1, 1]) {
    let x = px.width / 2;
    let y = cy;
    for (let i = 0; i < length / 6; i++) {
      const nx = x + dir * 6;
      const ny = y + px.rng.int(-2, 2);
      px.line(x, y, nx, ny, 3, 0x0a0608);
      px.line(x, y, nx, ny, 1, c.main);
      if (px.rng.chance(0.3)) px.line(nx, ny, nx + dir * 4, ny + px.rng.int(-5, 5), 1, c.outer, 0.8);
      x = nx;
      y = ny;
    }
  }
  px.glow(px.width / 2, cy, 10, c.glow, 0.4);
}

/** 尘土团：中心密、边缘抖动的灰白团 */
export function paintDust(px: Px, color: number): void {
  const cx = px.width / 2;
  const cy = px.height / 2;
  for (let i = 0; i < 9; i++) {
    const x = cx + px.rng.range(-px.width * 0.25, px.width * 0.25);
    const y = cy + px.rng.range(-px.height * 0.2, px.height * 0.2);
    px.dither(x - px.width * 0.22, y - px.height * 0.18, px.width * 0.44, px.height * 0.36, color, 0.6, 'bayer4');
  }
}

/** 冰晶 / 碎片：尖头的菱形晶体 */
export function paintShard(px: Px, c: FxColors): void {
  const cx = Math.round(px.width / 2);
  const h = px.height - 1;
  for (let y = 0; y <= h; y++) {
    const t = y / h;
    const half = Math.max(0, Math.round((px.width / 2 - 1) * Math.sin(Math.PI * t) * (1 - t * 0.4)));
    px.rect(cx - half, y, half * 2 + 1, 1, c.main);
  }
  px.line(cx, 1, cx, h - 1, 1, c.core);
  px.glow(cx, h / 2, px.width * 0.8, c.glow, 0.35);
}

/** 火舌：底宽顶尖的抖动橙红三角 */
export function paintFlame(px: Px, c: FxColors): void {
  const cx = px.width / 2;
  const base = px.height - 1;
  for (let y = 0; y < px.height - 1; y++) {
    const t = y / (px.height - 1);
    const half = Math.max(0, Math.round((px.width / 2 - 1) * t * (1 - (1 - t) * 0.2)));
    const sway = Math.round(Math.sin(y * 0.8) * 1.5 * (1 - t));
    px.rect(cx - half + sway, base - y, half * 2 + 1, 1, c.outer, 0.8);
    if (half > 2) px.rect(cx - Math.round(half * 0.5) + sway, base - y, half, 1, c.main);
    if (half > 3 && t > 0.5) px.rect(cx - Math.round(half * 0.2) + sway, base - y, Math.round(half * 0.4), 1, c.core);
  }
  px.glow(cx, base - px.height * 0.4, px.width * 0.9, c.glow, 0.4);
}

/** 能量巨剑（血气之刃 / 魔狱血刹）：宽刃三层 + 柄 */
export function paintGreatsword(px: Px, c: FxColors, length: number): void {
  const cx = Math.round(px.width / 2);
  const tip = 1;
  const hilt = tip + length;
  for (let y = tip; y < hilt; y++) {
    const t = (y - tip) / length;
    const half = Math.max(1, Math.round(4 * Math.min(1, t * 4) * (1 - t * 0.15)));
    px.rect(cx - half - 1, y, half * 2 + 2, 1, c.outer, 0.6);
    px.rect(cx - half, y, half * 2, 1, c.main);
    px.rect(cx - 1, y, 2, 1, c.core);
  }
  px.rect(cx - 5, hilt, 11, 2, 0x2a0a0a);
  px.rect(cx - 1, hilt + 2, 2, 6, 0x3a1010);
  px.glow(cx, tip + length * 0.4, 10, c.glow, 0.5);
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function bayerAt(x: number, y: number): number {
  return (BAYER4[((y & 3) << 2) | (x & 3)]! + 0.5) / 16;
}

export { mix, shade };
