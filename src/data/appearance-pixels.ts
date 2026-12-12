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
  AVATAR_PALETTES,
  HERO_ANCHOR_SPECS,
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

export interface BladeSpan {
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
  const base = ARMOR_RARITY_PALETTES[effective.rarity];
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
    strength: Math.max(0.45, Math.min(0.92, base.strength + mod.strengthBoost)),
  };
}

function paletteColor(palette: AvatarPalette, luma: number, isWarmTrim: boolean): Rgb {
  const shade = Math.max(0, Math.min(1, (luma - 0.11) / 0.68));
  if (isWarmTrim || shade > 0.74) {
    const k = isWarmTrim ? 0.55 + shade * 0.45 : 0.45 + ((shade - 0.74) / 0.26) * 0.55;
    return [
      clamp255(palette.trim[0] * k),
      clamp255(palette.trim[1] * k),
      clamp255(palette.trim[2] * k),
    ];
  }
  const low: Rgb = [palette.primary[0] * 0.44, palette.primary[1] * 0.44, palette.primary[2] * 0.44];
  if (shade < 0.5) {
    const t = shade / 0.5;
    return [clamp255(lerp(low[0], palette.primary[0], t)), clamp255(lerp(low[1], palette.primary[1], t)), clamp255(lerp(low[2], palette.primary[2], t))];
  }
  const t = (shade - 0.5) / 0.5;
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

function isWeaponPixel(
  characterId: ResolvedAppearance['characterId'],
  r: number,
  g: number,
  b: number,
  luma: number,
  sat: number,
  rx: number,
  ry: number,
): boolean {
  if (characterId === 'swordmaster') {
    return isCyanSwordPixel(r, g, b);
  }
  if (characterId === 'berserker') {
    return r > 152 && r - g > 68 && r - b > 48;
  }
  return characterId === 'asura' && sat < 0.25 && luma > 0.62 && ry > 0.12 && ry < 0.66 && rx > 0.52;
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

  return { hiltX, hiltY, tipX, tipY };
}

export function recolorHeroFramePixels(
  data: Uint8ClampedArray,
  imageWidth: number,
  rect: FrameRect,
  appearance: ResolvedAppearance,
): void {
  const anchor = HERO_ANCHOR_SPECS[appearance.characterId];
  const shoulderPalette = appearance.topSet
    ? AVATAR_PALETTES[appearance.topSet]
    : armorPaletteFor(appearance.armorSlots.shoulder, appearance.armorSlots.top);
  const topPalette = appearance.topSet
    ? AVATAR_PALETTES[appearance.topSet]
    : armorPaletteFor(appearance.armorSlots.top);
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

      if (isWeaponPixel(appearance.characterId, r, g, b, luma, sat, rx, ry)) {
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
          const k = weaponCosmetic ? 0.88 : 0.62;
          data[idx] = clamp255(lerp(r, tr, k));
          data[idx + 1] = clamp255(lerp(g, tg, k));
          data[idx + 2] = clamp255(lerp(b, tb, k));
        }
        continue;
      }

      if (isSkinPixel(r, g, b, ry)) continue;
      if (ry < 0.3 && luma > 0.42 && sat < 0.28) continue;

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
