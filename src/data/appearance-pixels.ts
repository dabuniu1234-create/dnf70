/**
 * 像素级分段换装着色 & 武器替换基底提取工具（纯 TS，DOM Canvas 与 Phaser CanvasTexture 共用）。
 *
 * 规则：
 * 1. 保留人物深色轮廓线（luma < 0.13）、肤色区域与银白长发；
 * 2. 按肩胸 / 上衣 / 腰带 / 下装 / 鞋子五段区域，分别应用时装套装或对应装备品级 + 材质色板；未穿装备的部位保留原装暗色服饰；
 * 3. `extractAndEraseSwordmasterBlade` 提取剑魂待机 / 走动 / 奔跑帧中的光剑握柄与剑尖坐标，并干净擦除原光剑光刃以便合成真实装备武器模型（未装备武器时即为空手）。
 */

import {
  ARMOR_MATERIAL_MODS,
  ARMOR_RARITY_PALETTES,
  ARMOR_SET_PALETTES,
  AVATAR_PALETTES,
  heroAnchorFor,
  WEAPON_COSMETIC_STYLES,
  WEAPON_RARITY_TINTS,
  enhanceGlowStyle,
  type ArmorSlotAppearance,
  type AvatarPalette,
  type ResolvedAppearance,
  type Rgb,
} from './appearance';

export interface FrameRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type SwordmasterPose = 'preview' | 'idle' | 'walk' | 'move';
const FAR_PALM_POINTS: Record<SwordmasterPose, readonly (readonly [number, number])[]> = {
  move: [[124, 65], [124, 63], [124, 64], [126, 64]],
  walk: [[118, 75], [118, 70], [119, 68], [118, 70]],
  idle: [[118, 73]],
  preview: [[62, 69]],
};

const RIGHT_HAND_POINTS: Record<SwordmasterPose, readonly (readonly [number, number])[]> = {
  move: [[79, 71], [80, 70], [81, 71], [86, 71]],
  walk: [[91, 87], [88, 83], [83, 82], [88, 83]],
  idle: [[84, 85]],
  preview: [[28, 81]],
};

const ORIG_PALM_POINTS: Record<SwordmasterPose, readonly (readonly [number, number])[]> = {
  move: RIGHT_HAND_POINTS.move,
  walk: FAR_PALM_POINTS.walk,
  idle: FAR_PALM_POINTS.idle,
  preview: FAR_PALM_POINTS.preview,
};

export interface BladeSpan {
  readonly behindHand?: boolean;
  readonly hiltX: number;
  readonly hiltY: number;
  readonly tipX: number;
  readonly tipY: number;
}

const clamp255 = (n: number): number => (n < 0 ? 0 : n > 255 ? 255 : Math.round(n));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function armorPaletteFor(slot: ArmorSlotAppearance, fallback?: ArmorSlotAppearance): AvatarPalette | null {
  const effective = slot.rarity ? slot : fallback?.rarity ? fallback : null;
  if (!effective || !effective.rarity) return null;
  const setId = effective.setId;
  const setPalette = setId
    ? ARMOR_SET_PALETTES[setId] ?? (setId.startsWith('set_inherit_mojie') ? ARMOR_SET_PALETTES.set_inherit_mojie : undefined)
    : undefined;
  const base = setPalette ?? ARMOR_RARITY_PALETTES[effective.rarity];
  if (!base) return null;
  const mod = effective.armorType ? ARMOR_MATERIAL_MODS[effective.armorType] : null;
  if (!mod) return base;
  return {
    primary: [
      clamp255(base.primary[0] * mod.lumaMul),
      clamp255(base.primary[1] * mod.lumaMul),
      clamp255(base.primary[2] * mod.lumaMul),
    ],
    secondary: [
      clamp255(base.secondary[0] * mod.lumaMul),
      clamp255(base.secondary[1] * mod.lumaMul),
      clamp255(base.secondary[2] * mod.lumaMul),
    ],
    trim: base.trim,
    strength: Math.max(0.45, Math.min(0.95, base.strength + mod.strengthBoost)),
  };
}

function paletteColor(palette: AvatarPalette, luma: number, isWarmTrim: boolean): Rgb {
  const shade = Math.max(0, Math.min(1, (luma - 0.11) / 0.62));
  if (isWarmTrim || shade > 0.72) {
    const k = isWarmTrim ? 0.6 + shade * 0.4 : 0.5 + ((shade - 0.72) / 0.28) * 0.5;
    return [
      clamp255(palette.trim[0] * k),
      clamp255(palette.trim[1] * k),
      clamp255(palette.trim[2] * k),
    ];
  }
  const low: Rgb = [palette.primary[0] * 0.5, palette.primary[1] * 0.5, palette.primary[2] * 0.5];
  if (shade < 0.48) {
    const t = shade / 0.48;
    return [clamp255(lerp(low[0], palette.primary[0], t)), clamp255(lerp(low[1], palette.primary[1], t)), clamp255(lerp(low[2], palette.primary[2], t))];
  }
  const t = (shade - 0.48) / 0.52;
  return [
    clamp255(lerp(palette.primary[0], palette.secondary[0], t)),
    clamp255(lerp(palette.primary[1], palette.secondary[1], t)),
    clamp255(lerp(palette.primary[2], palette.secondary[2], t)),
  ];
}

function isSkinPixel(r: number, g: number, b: number, ry: number): boolean {
  return ry < 0.68 && r > 152 && g > 92 && b > 62 && r > g && g >= b - 4 && r - b >= 20 && r - g <= 78;
}

function isCyanSwordPixel(r: number, g: number, b: number): boolean {
  return b > 125 && g > 105 && b - r > 25 && g - r > 15;
}

function isSwordSteelPixel(r: number, g: number, b: number, luma: number, sat: number): boolean {
  if (Math.abs(r - g) > 18 || Math.abs(g - b) > 20 || Math.abs(r - b) > 24) return false;
  return sat < 0.24 && luma >= 0.32 && luma <= 0.96;
}

function isWeaponPixel(
  modelId: string,
  r: number,
  g: number,
  b: number,
  luma: number,
  sat: number,
  rx: number,
  ry: number,
): boolean {
  if (modelId === 'swordmaster') {
    return isCyanSwordPixel(r, g, b);
  }
  if (modelId === 'berserker') {
    return r > 152 && r - g > 68 && r - b > 48;
  }
  if (modelId === 'sword' || modelId === 'sword-female') {
    return isSwordSteelPixel(r, g, b, luma, sat) && ry > 0.48 && (rx > 0.48 || rx < 0.36);
  }
  if (modelId === 'gun' || modelId === 'gun-male') {
    return ry > 0.22 && ry < 0.62 && rx > 0.56 && (luma > 0.34 || (r > g + 8 && sat > 0.16));
  }
  if (modelId === 'mage' || modelId === 'mage-male') {
    return ry > 0.05 && ry < 0.68 && rx > 0.56 && luma > 0.24;
  }
  if (modelId === 'fighter') {
    return sat < 0.28 && luma > 0.50 && ry > 0.30 && ry < 0.56 && (rx > 0.46 || rx < 0.42);
  }
  if (modelId === 'priest' || modelId === 'priest-female') {
    return rx > 0.55 && ry < 0.65 && luma > 0.22;
  }
  return modelId === 'asura' && sat < 0.25 && luma > 0.62 && ry > 0.12 && ry < 0.66 && rx > 0.52;
}

/**
 * 在剑魂单帧中查找青色光剑剑刃，返回局部 (hiltX, hiltY) → (tipX, tipY)，
 * 并干净擦除光剑外焰与紧邻高亮剑芯像素以便绘制真实装备武器。
 *
 * 方向判别：存在角色身体像素时，通过主轴投影两端到身体质心的距离识别握柄（近身体）与剑尖（远身体），
 * 完整支持待机、走动、奔跑拖刀、横斩、突刺、上挑、高举施法、跳跃与受击倒地全部姿态；
 * 若帧内无身体像素（如纯剑刃测试数据），回退为上方=剑尖、下方=握柄。
 */
export function extractAndEraseSwordmasterBlade(
  data: Uint8ClampedArray,
  imageWidth: number,
  rect: FrameRect,
  pose?: SwordmasterPose,
  facing: 1 | -1 = 1,
): BladeSpan | null {
  const cyanPts: { x: number; y: number }[] = [];
  const cyanSet = new Set<number>();
  let bodySumX = 0;
  let bodySumY = 0;
  let bodyCount = 0;

  for (let ly = 0; ly < rect.height; ly++) {
    const rowOff = (rect.y + ly) * imageWidth;
    for (let lx = 0; lx < rect.width; lx++) {
      const idx = (rowOff + rect.x + lx) * 4;
      const a = data[idx + 3]!;
      if (a < 25) continue;
      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      if (isCyanSwordPixel(r, g, b)) {
        cyanPts.push({ x: lx, y: ly });
        cyanSet.add(ly * rect.width + lx);
      } else {
        const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (luma < 0.78 || r > b + 12) {
          bodySumX += lx;
          bodySumY += ly;
          bodyCount += 1;
        }
      }
    }
  }
  if (cyanPts.length < 12) return null;

  let hiltX = 0;
  let hiltY = 0;
  let tipX = 0;
  let tipY = 0;

  if (bodyCount < 20) {
    let minY = rect.height;
    let maxY = -1;
    for (const p of cyanPts) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    let tipN = 0;
    let hiltN = 0;
    for (const p of cyanPts) {
      if (p.y <= minY + 4) {
        tipX += p.x;
        tipY += p.y;
        tipN += 1;
      }
      if (p.y >= maxY - 4) {
        hiltX += p.x;
        hiltY += p.y;
        hiltN += 1;
      }
    }
    hiltX = hiltN > 0 ? hiltX / hiltN : cyanPts[0]!.x;
    hiltY = hiltN > 0 ? hiltY / hiltN : maxY;
    tipX = tipN > 0 ? tipX / tipN : cyanPts[0]!.x;
    tipY = tipN > 0 ? tipY / tipN : minY;
  } else {
    const bodyCx = bodySumX / bodyCount;
    const bodyCy = bodySumY / bodyCount;

    let meanX = 0;
    let meanY = 0;
    for (const p of cyanPts) {
      meanX += p.x;
      meanY += p.y;
    }
    meanX /= cyanPts.length;
    meanY /= cyanPts.length;

    let cxx = 0;
    let cxy = 0;
    let cyy = 0;
    for (const p of cyanPts) {
      const dx = p.x - meanX;
      const dy = p.y - meanY;
      cxx += dx * dx;
      cxy += dx * dy;
      cyy += dy * dy;
    }
    const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    const ux = Math.cos(theta);
    const uy = Math.sin(theta);

    const projs = new Float64Array(cyanPts.length);
    for (let i = 0; i < cyanPts.length; i++) {
      const p = cyanPts[i]!;
      projs[i] = (p.x - meanX) * ux + (p.y - meanY) * uy;
    }
    const sorted = Float64Array.from(projs).sort();
    const loCut = sorted[Math.max(0, Math.floor(sorted.length * 0.06))]!;
    const hiCut = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.94))]!;

    let ax = 0;
    let ay = 0;
    let an = 0;
    let bx = 0;
    let by = 0;
    let bn = 0;
    for (let i = 0; i < cyanPts.length; i++) {
      const p = cyanPts[i]!;
      const pr = projs[i]!;
      if (pr <= loCut) {
        ax += p.x;
        ay += p.y;
        an += 1;
      }
      if (pr >= hiCut) {
        bx += p.x;
        by += p.y;
        bn += 1;
      }
    }
    const endAx = an > 0 ? ax / an : meanX;
    const endAy = an > 0 ? ay / an : meanY;
    const endBx = bn > 0 ? bx / bn : meanX;
    const endBy = bn > 0 ? by / bn : meanY;

    const distA = Math.hypot(endAx - bodyCx, endAy - bodyCy);
    const distB = Math.hypot(endBx - bodyCx, endBy - bodyCy);
    if (distA <= distB) {
      hiltX = endAx;
      hiltY = endAy;
      tipX = endBx;
      tipY = endBy;
    } else {
      hiltX = endBx;
      hiltY = endBy;
      tipX = endAx;
      tipY = endAy;
    }

    // 统一各动作帧（高举透视缩短 / 挥砍大刀光拉长）的基准剑长在 [52, 62] 区间，保证全身动作下武器尺寸恒定
    const rawDx = tipX - hiltX;
    const rawDy = tipY - hiltY;
    const rawLen = Math.hypot(rawDx, rawDy);
    if (rawLen > 4) {
      const clampedLen = Math.max(52, Math.min(62, rawLen));
      if (clampedLen !== rawLen) {
        const k = clampedLen / rawLen;
        tipX = hiltX + rawDx * k;
        tipY = hiltY + rawDy * k;
      }
    }
  }

  // 1) 擦除全部青色光刃与原青色刀光像素
  for (const p of cyanPts) {
    const idx = ((rect.y + p.y) * imageWidth + rect.x + p.x) * 4;
    data[idx + 3] = 0;
  }

  // 2) 擦除紧贴青色边沿 3px 内的高亮/抗锯齿剑芯像素（同时保护握柄后方的手部像素）
  const bdx = tipX - hiltX;
  const bdy = tipY - hiltY;
  const blen = Math.max(1, Math.hypot(bdx, bdy));
  const dirX = bdx / blen;
  const dirY = bdy / blen;

  for (const p of cyanPts) {
    for (let dy = -3; dy <= 3; dy++) {
      const ny = p.y + dy;
      if (ny < 0 || ny >= rect.height) continue;
      for (let dx = -3; dx <= 3; dx++) {
        const nx = p.x + dx;
        if (nx < 0 || nx >= rect.width) continue;
        if (Math.hypot(nx - hiltX, ny - hiltY) <= 4.5) continue;
        const key = ny * rect.width + nx;
        if (cyanSet.has(key)) continue;
        // 保护握柄后方及紧贴握柄处的手掌轮廓
        const along = (nx - hiltX) * dirX + (ny - hiltY) * dirY;
        if (along < 1.5 && Math.hypot(nx - hiltX, ny - hiltY) < 6) continue;
        const idx = ((rect.y + ny) * imageWidth + rect.x + nx) * 4;
        const a = data[idx + 3]!;
        if (a < 20) continue;
        const r = data[idx]!;
        const g = data[idx + 1]!;
        const b = data[idx + 2]!;
        const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (luma > 0.42 && b >= r - 18) {
          data[idx + 3] = 0;
        }
      }
    }
  }

  if (pose) {
    // 擦除原图集持剑手上的护手、柄尾及剑芯，保留手指与袖口。
    const col = Math.floor(rect.x / rect.width) % 4;
    const origPoints = ORIG_PALM_POINTS[pose];
    const [origX, origY] = origPoints[col % origPoints.length]!;
    for (let y = -14; y <= 11; y++) {
      for (let x = -15; x <= 12; x++) {
        const lx = origX + x;
        const ly = origY + y;
        if (lx < 0 || ly < 0 || lx >= rect.width || ly >= rect.height) continue;
        const i = ((rect.y + ly) * imageWidth + rect.x + lx) * 4;
        if (data[i]! > data[i + 2]! + 15) continue;
        const erase = pose === 'move'
          ? x <= -3 && y >= -1 && y <= 8 && x + y < 2
          : (x >= 0 && y <= -4) || (x >= 2 && y <= -1) ||
            (y >= 4 && x >= (pose === 'walk' && col === 0 ? -6 : -4) && x <= 3);
        if (erase) data[i + 3] = 0;
      }
    }

    // 奔跑姿态无论朝右（flipX=false）还是朝左（flipX=true）均以近侧后手拖刀向后下方（朝左跑 flipX 后即剑锋朝右）。
    // 其余姿态（preview / idle / walk）在朝左时切换到远侧右手，保持右手持剑。
    if (pose === 'move') {
      const [moveHiltX, moveHiltY] = RIGHT_HAND_POINTS.move[col % RIGHT_HAND_POINTS.move.length]!;
      const moveDeg = [148, 150, 152, 148][col % 4]!;
      const rad = (moveDeg * Math.PI) / 180;
      const bladeLen = 54;
      return {
        hiltX: moveHiltX,
        hiltY: moveHiltY,
        tipX: moveHiltX + Math.cos(rad) * bladeLen,
        tipY: moveHiltY + Math.sin(rad) * bladeLen,
        behindHand: false,
      };
    }

    const targetPoints = facing === -1 ? FAR_PALM_POINTS[pose] : RIGHT_HAND_POINTS[pose];
    const [hiltX, hiltY] = targetPoints[col % targetPoints.length]!;
    const behindHand = facing === -1;

    const walkDeg = [36, 42, 46, 40][col % 4]!;
    const downRad = ((pose === 'walk' ? walkDeg : 42) * Math.PI) / 180;
    const bladeLen = 56;
    return {
      hiltX,
      hiltY,
      tipX: hiltX + Math.cos(downRad) * bladeLen,
      tipY: hiltY + Math.sin(downRad) * bladeLen,
      behindHand,
    };
  }
  return { hiltX, hiltY, tipX, tipY };
}

/**
 * 在基础鬼剑士（`sword`）待机 / 走动 / 奔跑单帧中提取长剑握柄→剑尖，
 * 擦除悬空金属剑身与外轮廓（同时保留 leg/衣摆重叠处的身体完整性），以便叠绘真实武器与武器装扮。
 */
export function extractAndEraseSwordBlade(
  data: Uint8ClampedArray,
  imageWidth: number,
  rect: FrameRect,
): BladeSpan | null {
  let minY = rect.height;
  let maxY = -1;
  for (let ly = 0; ly < rect.height; ly++) {
    const rowOff = (rect.y + ly) * imageWidth;
    for (let lx = 0; lx < rect.width; lx++) {
      if (data[(rowOff + rect.x + lx) * 4 + 3]! >= 25) {
        if (ly < minY) minY = ly;
        if (ly > maxY) maxY = ly;
      }
    }
  }
  if (maxY < minY) return null;
  const bh = Math.max(1, maxY - minY + 1);

  // 用胸腰段（25%..44% 身高）重心作为躯干参考 X，避免剑刃与披风偏置
  let torsoSumX = 0;
  let torsoN = 0;
  const tStartY = Math.max(0, Math.floor(minY + bh * 0.25));
  const tEndY = Math.min(rect.height - 1, Math.ceil(minY + bh * 0.44));
  for (let ly = tStartY; ly <= tEndY; ly++) {
    const rowOff = (rect.y + ly) * imageWidth;
    for (let lx = 0; lx < rect.width; lx++) {
      if (data[(rowOff + rect.x + lx) * 4 + 3]! >= 40) {
        torsoSumX += lx;
        torsoN += 1;
      }
    }
  }
  const torsoCx = torsoN > 0 ? torsoSumX / torsoN : rect.width * 0.5;
  const waistY = minY + bh * 0.50;
  const marginX = bh * 0.135;

  const rightPts: { x: number; y: number }[] = [];
  const leftPts: { x: number; y: number }[] = [];
  const handPts: { x: number; y: number }[] = [];

  for (let ly = Math.floor(minY + bh * 0.40); ly < rect.height; ly++) {
    const ry = (ly - minY) / bh;
    const rowOff = (rect.y + ly) * imageWidth;
    for (let lx = 0; lx < rect.width; lx++) {
      const idx = (rowOff + rect.x + lx) * 4;
      if (data[idx + 3]! < 25) continue;
      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const maxc = Math.max(r, g, b);
      const minc = Math.min(r, g, b);
      const sat = maxc > 0 ? (maxc - minc) / maxc : 0;

      // 鬼手握柄区域（暗红/深红手套）
      if (ry >= 0.40 && ry <= 0.64 && Math.abs(lx - torsoCx) <= bh * 0.24 && r > 102 && r - g > 26 && r - b > 20) {
        handPts.push({ x: lx, y: ly });
      }
      if (ry < 0.45) continue;
      if (!isSwordSteelPixel(r, g, b, luma, sat)) continue;

      if (lx > torsoCx + marginX) rightPts.push({ x: lx, y: ly });
      else if (lx < torsoCx - marginX && ry >= 0.52) leftPts.push({ x: lx, y: ly });
    }
  }

  const pts = rightPts.length >= leftPts.length ? rightPts : leftPts;
  if (pts.length < 18) return null;

  const dirSign = pts === rightPts ? 1 : -1;
  // 按相对 (torsoCx, waistY) 的距离降序，取最外端 10% 平均作为剑尖
  const sortedByDist = [...pts].sort(
    (a, b) => Math.hypot(b.x - torsoCx, b.y - waistY) - Math.hypot(a.x - torsoCx, a.y - waistY),
  );
  const tipCount = Math.max(4, Math.min(18, Math.floor(sortedByDist.length * 0.08)));
  let tipX = 0;
  let tipY = 0;
  for (let i = 0; i < tipCount; i++) {
    tipX += sortedByDist[i]!.x;
    tipY += sortedByDist[i]!.y;
  }
  tipX /= tipCount;
  tipY /= tipCount;

  // 握柄优先取鬼手下缘（持剑手心），否则沿内侧剑根兜底
  let hiltX = torsoCx - dirSign * bh * 0.04;
  let hiltY = minY + bh * 0.53;
  if (handPts.length >= 6) {
    const sortedHand = [...handPts].sort((a, b) => b.y - a.y);
    const takeN = Math.max(4, Math.floor(sortedHand.length * 0.28));
    let hx = 0;
    let hy = 0;
    for (let i = 0; i < takeN; i++) {
      hx += sortedHand[i]!.x;
      hy += sortedHand[i]!.y;
    }
    hiltX = hx / takeN + dirSign * 2;
    hiltY = hy / takeN + 2;
  } else {
    const inward = sortedByDist.slice(-tipCount);
    let hx = 0;
    let hy = 0;
    for (const p of inward) {
      hx += p.x;
      hy += p.y;
    }
    const baseHx = hx / inward.length;
    const baseHy = hy / inward.length;
    const dLen = Math.hypot(tipX - baseHx, tipY - baseHy);
    if (dLen >= 16) {
      const pull = Math.min(10, dLen * 0.18);
      hiltX = baseHx - ((tipX - baseHx) / dLen) * pull;
      hiltY = baseHy - ((tipY - baseHy) / dLen) * pull;
    } else {
      hiltX = baseHx;
      hiltY = baseHy;
    }
  }

  const vx = tipX - hiltX;
  const vy = tipY - hiltY;
  const bladeLen = Math.hypot(vx, vy);
  if (bladeLen < 12) return null;
  const ux = vx / bladeLen;
  const uy = vy / bladeLen;

  const isOpaque = (x: number, y: number): boolean => {
    if (x < 0 || x >= rect.width || y < 0 || y >= rect.height) return false;
    return data[((rect.y + y) * imageWidth + rect.x + x) * 4 + 3]! >= 25;
  };

  // 清除剑身走廊（悬空像素直接擦除 alpha=0，与腿部交叉段压暗以免镂空穿帮）
  const pad = 8;
  const bx0 = Math.max(0, Math.floor(Math.min(hiltX, tipX) - pad));
  const bx1 = Math.min(rect.width - 1, Math.ceil(Math.max(hiltX, tipX) + pad));
  const by0 = Math.max(0, Math.floor(Math.min(hiltY, tipY) - pad));
  const by1 = Math.min(rect.height - 1, Math.ceil(Math.max(hiltY, tipY) + pad));

  for (let ly = by0; ly <= by1; ly++) {
    const rowOff = (rect.y + ly) * imageWidth;
    for (let lx = bx0; lx <= bx1; lx++) {
      const idx = (rowOff + rect.x + lx) * 4;
      if (data[idx + 3]! < 20) continue;
      const dx = lx - hiltX;
      const dy = ly - hiltY;
      const proj = dx * ux + dy * uy;
      if (proj < 4 || proj > bladeLen + 5) continue;
      const perp = Math.abs(dx * -uy + dy * ux);
      if (perp > 7.5) continue;

      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const maxc = Math.max(r, g, b);
      const minc = Math.min(r, g, b);
      const sat = maxc > 0 ? (maxc - minc) / maxc : 0;
      const steelOrOutline = isSwordSteelPixel(r, g, b, luma, sat) || (luma < 0.28 && sat < 0.26);
      if (!steelOrOutline) continue;

      const outsideCore = dirSign > 0 ? lx > torsoCx + marginX : lx < torsoCx - marginX;
      const isolatedFromBody = !isOpaque(lx, ly - 12) || !isOpaque(lx, ly + 12);
      if (outsideCore || isolatedFromBody) {
        data[idx + 3] = 0;
      } else if (luma > 0.28) {
        // 与前景腿/衣摆相交的一小段压暗成裤装阴影，防止露白边且不挖洞
        data[idx] = clamp255(r * 0.42);
        data[idx + 1] = clamp255(g * 0.4);
        data[idx + 2] = clamp255(b * 0.45);
      }
    }
  }

  return { hiltX, hiltY, tipX, tipY };
}

export function extractAndEraseHeroBlade(
  modelId: string,
  data: Uint8ClampedArray,
  imageWidth: number,
  rect: FrameRect,
  pose?: SwordmasterPose,
  facing: 1 | -1 = 1,
): BladeSpan | null {
  if (modelId === 'swordmaster') return extractAndEraseSwordmasterBlade(data, imageWidth, rect, pose, facing);
  if (modelId === 'sword' || modelId === 'sword-female') return extractAndEraseSwordBlade(data, imageWidth, rect);
  return null;
}

export function armorHelmetPaletteOf(appearance: ResolvedAppearance): AvatarPalette | null {
  if (appearance.hatSet !== null) return null;
  return armorPaletteFor(appearance.armorSlots.shoulder);
}

export function recolorHeroFramePixels(
  data: Uint8ClampedArray,
  imageWidth: number,
  rect: FrameRect,
  appearance: ResolvedAppearance,
): void {
  const effectiveModelId = appearance.modelId || appearance.characterId;
  const anchor = heroAnchorFor(effectiveModelId, appearance.characterId);
  const topPalette = appearance.topSet
    ? AVATAR_PALETTES[appearance.topSet]
    : armorPaletteFor(appearance.armorSlots.top);
  const shoulderPalette = topPalette;
  const beltPalette = appearance.topSet
    ? AVATAR_PALETTES[appearance.topSet]
    : armorPaletteFor(appearance.armorSlots.belt, appearance.armorSlots.top);
  const bottomPalette = appearance.bottomSet
    ? AVATAR_PALETTES[appearance.bottomSet]
    : armorPaletteFor(appearance.armorSlots.bottom);
  const shoesPalette = appearance.shoesSet
    ? AVATAR_PALETTES[appearance.shoesSet]
    : armorPaletteFor(appearance.armorSlots.shoes);

  const weaponCosmetic = appearance.weaponCosmetic ? WEAPON_COSMETIC_STYLES[appearance.weaponCosmetic] : undefined;
  const weaponRarityTint = appearance.weaponRarity ? WEAPON_RARITY_TINTS[appearance.weaponRarity] : null;
  const enhStyle = enhanceGlowStyle(Math.max(appearance.weaponEnhance, appearance.weaponAmplify));

  if (!shoulderPalette && !topPalette && !beltPalette && !bottomPalette && !shoesPalette && !weaponCosmetic && !weaponRarityTint && !enhStyle) {
    return;
  }

  let minY = rect.y + rect.height;
  let maxY = rect.y - 1;
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    const rowOff = y * imageWidth;
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      if (data[(rowOff + x) * 4 + 3]! >= 20) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxY < minY) return;
  const bodyH = Math.max(1, maxY - minY + 1);

  for (let y = minY; y <= maxY; y++) {
    const ry = (y - minY) / bodyH;
    const rowOff = y * imageWidth;
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const idx = (rowOff + x) * 4;
      const a = data[idx + 3]!;
      if (a < 20) continue;

      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (luma < 0.13) continue; // 保留深色像素描边

      const maxc = Math.max(r, g, b);
      const minc = Math.min(r, g, b);
      const sat = maxc > 0 ? (maxc - minc) / maxc : 0;
      const rx = (x - rect.x) / Math.max(1, rect.width);

      if (isWeaponPixel(effectiveModelId, r, g, b, luma, sat, rx, ry)) {
        const pair: readonly [Rgb, Rgb] | null = weaponCosmetic
          ? [weaponCosmetic.bladePrimary, weaponCosmetic.bladeGlow]
          : weaponRarityTint;
        if (pair) {
          const core = luma > 0.72 || sat < 0.42;
          let tr = core ? pair[0][0] : pair[1][0];
          let tg = core ? pair[0][1] : pair[1][1];
          let tb = core ? pair[0][2] : pair[1][2];
          if (enhStyle && enhStyle.level >= 12) {
            const boost = enhStyle.level >= 13 ? 0.34 : 0.22;
            const er = (enhStyle.colorHex >> 16) & 0xff;
            const eg = (enhStyle.colorHex >> 8) & 0xff;
            const eb = enhStyle.colorHex & 0xff;
            tr = clamp255(lerp(tr, er, boost));
            tg = clamp255(lerp(tg, eg, boost));
            tb = clamp255(lerp(tb, eb, boost));
          }
          const k = weaponCosmetic ? 0.92 : 0.65;
          data[idx] = clamp255(lerp(r, tr, k));
          data[idx + 1] = clamp255(lerp(g, tg, k));
          data[idx + 2] = clamp255(lerp(b, tb, k));
        }
        continue;
      }

      if (isSkinPixel(r, g, b, ry)) continue;
      if (ry < anchor.cutTop && luma > 0.42 && sat < 0.28) continue;

      if (ry < anchor.cutTop - 0.02) continue;

      const palette =
        ry < anchor.cutChest
          ? shoulderPalette
          : ry < anchor.cutBelt
            ? topPalette
            : ry < anchor.cutBottom
              ? beltPalette
              : ry < anchor.cutShoes
                ? bottomPalette
                : shoesPalette;
      if (!palette) continue;

      const isWarmTrim = r > g + 14 && g > b + 12 && luma > 0.36;
      const mapped = paletteColor(palette, luma, isWarmTrim);
      data[idx] = clamp255(lerp(r, mapped[0], palette.strength));
      data[idx + 1] = clamp255(lerp(g, mapped[1], palette.strength));
      data[idx + 2] = clamp255(lerp(b, mapped[2], palette.strength));
    }
  }
}

export function recolorSpriteSheetData(
  data: Uint8ClampedArray,
  imageWidth: number,
  imageHeight: number,
  frameWidth: number,
  frameHeight: number,
  appearance: ResolvedAppearance,
): void {
  const cols = Math.max(1, Math.floor(imageWidth / frameWidth));
  const rows = Math.max(1, Math.floor(imageHeight / frameHeight));
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      recolorHeroFramePixels(
        data,
        imageWidth,
        {
          x: col * frameWidth,
          y: row * frameHeight,
          width: frameWidth,
          height: frameHeight,
        },
        appearance,
      );
    }
  }
}
