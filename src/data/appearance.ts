/**
 * 统一角色外观解析与锚点配置（纯数据 + 纯函数，供 UI 预览与 Phaser 场景共用）。
 *
 * - 解析规则层 EquipmentBag（5 部位防具品级/材质、5 类武器样式/品级/具名与强化等级）+ CashWardrobeState（时装、武器装扮、光环、宠物）；
 * - 不 import Phaser 或访问 DOM（由 purity.test.ts / layering.test.ts 守护）。
 */

import type { AvatarSetId, AvatarSlotKey, CashWardrobeState } from './cash-shop';
import type { CharacterId } from './characters';
import { EQUIPMENT_REGISTRY } from './equipment';
import { itemIconFor } from './icons';
import type { ArmorType, EquipmentBag, Rarity, WeaponType } from '../sim/equipment';

export type Rgb = readonly [number, number, number];

export interface AvatarPalette {
  readonly primary: Rgb;
  readonly secondary: Rgb;
  readonly trim: Rgb;
  readonly strength: number;
}

export const AVATAR_PALETTES: Readonly<Record<AvatarSetId, AvatarPalette>> = Object.freeze({
  spring: { primary: [192, 42, 46], secondary: [242, 92, 74], trim: [255, 214, 92], strength: 0.92 },
  summer: { primary: [38, 148, 224], secondary: [108, 216, 255], trim: [255, 232, 140], strength: 0.92 },
  academy: { primary: [52, 72, 134], secondary: [106, 130, 198], trim: [228, 78, 108], strength: 0.9 },
  sky1: { primary: [204, 214, 234], secondary: [246, 250, 255], trim: [255, 212, 82], strength: 0.94 },
  sky2: { primary: [98, 46, 148], secondary: [164, 94, 232], trim: [242, 118, 255], strength: 0.94 },
});

/** 普通 / 高级 / 稀有 / 神器 / 远古 / 史诗防具清晰可辨的护甲配色 */
export const ARMOR_RARITY_PALETTES: Readonly<Record<Rarity, AvatarPalette | null>> = Object.freeze({
  white: { primary: [152, 160, 174], secondary: [204, 212, 224], trim: [236, 240, 248], strength: 0.78 },
  blue: { primary: [60, 138, 232], secondary: [122, 194, 255], trim: [208, 238, 255], strength: 0.86 },
  purple: { primary: [132, 74, 214], secondary: [194, 134, 255], trim: [238, 202, 255], strength: 0.88 },
  inherit: { primary: [148, 92, 226], secondary: [212, 158, 255], trim: [248, 222, 255], strength: 0.89 },
  pink: { primary: [212, 68, 148], secondary: [255, 134, 206], trim: [255, 216, 242], strength: 0.9 },
  brave: { primary: [206, 48, 52], secondary: [248, 98, 86], trim: [255, 196, 128], strength: 0.92 },
  ss: { primary: [188, 148, 64], secondary: [250, 214, 114], trim: [255, 246, 192], strength: 0.9 },
});

/** 套装专属护甲配色（还原 65 史诗星辉战甲等具名防具的图标色彩） */
export const ARMOR_SET_PALETTES: Readonly<Record<string, AvatarPalette>> = Object.freeze({
  set_ss_dawn_armor: { primary: [194, 34, 42], secondary: [244, 82, 68], trim: [255, 214, 98], strength: 0.94 },
  set_heisewenyi: { primary: [62, 42, 92], secondary: [112, 76, 156], trim: [138, 232, 146], strength: 0.92 },
  set_inherit_mojie: { primary: [48, 96, 198], secondary: [98, 156, 244], trim: [255, 224, 136], strength: 0.9 },
});

export interface ArmorMaterialMod {
  readonly lumaMul: number;
  readonly strengthBoost: number;
}

export const ARMOR_MATERIAL_MODS: Readonly<Record<ArmorType, ArmorMaterialMod>> = Object.freeze({
  布甲: { lumaMul: 1.08, strengthBoost: -0.06 },
  皮甲: { lumaMul: 0.98, strengthBoost: 0.0 },
  轻甲: { lumaMul: 1.06, strengthBoost: -0.04 },
  重甲: { lumaMul: 0.92, strengthBoost: 0.06 },
  板甲: { lumaMul: 1.12, strengthBoost: 0.08 },
});

export const WEAPON_STEM_BY_TYPE: Readonly<Partial<Record<WeaponType, string>>> = Object.freeze({
  光剑: 'lightsaber',
  太刀: 'katana',
  巨剑: 'greatsword',
  短剑: 'shortsword',
  钝器: 'club',
});

export const WEAPON_TYPE_SCALE: Readonly<Partial<Record<WeaponType, number>>> = Object.freeze({
  巨剑: 1.68,
  太刀: 1.43,
  光剑: 1.33,
  钝器: 1.12,
  短剑: 1.02,
});

const WEAPON_COSMETIC_PREFIX: Readonly<Record<string, string>> = Object.freeze({
  圣翼苍穹: 'holywing',
  炎龙啸天: 'flamedragon',
  祥瑞金龙: 'spring',
  碧海冲浪: 'summer',
  星辉学院: 'academy',
  暗夜哥特: 'gothic',
});

const WEAPON_STEMS = ['lightsaber', 'greatsword', 'katana', 'shortsword', 'club'] as const;
const WEAPON_VARIANTS = ['', '_r2', '_r3', '_r4'] as const;
const WEAPON_PREFIXES = ['ep_', 'spring_', 'summer_', 'academy_', 'holywing_', 'flamedragon_', 'gothic_'] as const;

export const WEAPON_ART_KEYS: readonly string[] = Object.freeze([
  ...WEAPON_STEMS.flatMap((stem) => [
    ...WEAPON_VARIANTS.map((v) => `${stem}${v}`),
    ...WEAPON_PREFIXES.map((p) => `${p}${stem}`),
  ]),
  'ep_katana2',
]);

export function weaponArtPath(key: string): string {
  const item = weaponArtItem(key);
  if (item) return itemIconFor(item);
  return `./assets/weapon/${key}.webp`;
}

export function weaponArtItem(key: string) {
  return key.startsWith('item:') ? EQUIPMENT_REGISTRY.items.get(key.slice(5)) : undefined;
}

export function resolveWeaponArtKey(
  weaponType: WeaponType | null,
  weaponRarity: Rarity | null,
  weaponItemId: string | null,
  weaponCosmetic: string | null,
): string | null {
  if (!weaponType) return null;
  const stem = WEAPON_STEM_BY_TYPE[weaponType];
  if (!stem) return null;

  const cosmeticPrefix = weaponCosmetic ? WEAPON_COSMETIC_PREFIX[weaponCosmetic] : undefined;
  if (cosmeticPrefix) return `${cosmeticPrefix}_${stem}`;

  // 同品级换装也要更新角色贴图。
  if (weaponItemId && EQUIPMENT_REGISTRY.items.get(weaponItemId)?.weaponType === weaponType) {
    return 'item:' + weaponItemId;
  }

  if (weaponItemId === 'wp_tulu') return 'ep_katana2';
  if (weaponRarity === 'ss') return `ep_${stem}`;
  if (weaponRarity === 'brave') return `${stem}_r4`;
  if (weaponRarity === 'pink') return `${stem}_r3`;
  if (weaponRarity === 'purple' || weaponRarity === 'inherit') return `${stem}_r2`;
  return stem;
}

export interface WeaponCosmeticStyle {
  readonly name: string;
  readonly previewSrc: string;
  readonly bladePrimary: Rgb;
  readonly bladeGlow: Rgb;
}

export const WEAPON_COSMETIC_STYLES: Readonly<Record<string, WeaponCosmeticStyle>> = Object.freeze({
  圣翼苍穹: { name: '圣翼苍穹', previewSrc: './assets/weapon/holywing_lightsaber.webp', bladePrimary: [255, 248, 214], bladeGlow: [255, 210, 74] },
  炎龙啸天: { name: '炎龙啸天', previewSrc: './assets/weapon/flamedragon_lightsaber.webp', bladePrimary: [255, 176, 98], bladeGlow: [255, 72, 48] },
  祥瑞金龙: { name: '祥瑞金龙', previewSrc: './assets/weapon/spring_lightsaber.webp', bladePrimary: [255, 236, 138], bladeGlow: [245, 78, 56] },
  碧海冲浪: { name: '碧海冲浪', previewSrc: './assets/weapon/summer_lightsaber.webp', bladePrimary: [164, 244, 255], bladeGlow: [56, 189, 248] },
  星辉学院: { name: '星辉学院', previewSrc: './assets/weapon/academy_lightsaber.webp', bladePrimary: [212, 206, 255], bladeGlow: [167, 139, 250] },
  暗夜哥特: { name: '暗夜哥特', previewSrc: './assets/weapon/gothic_lightsaber.webp', bladePrimary: [240, 170, 255], bladeGlow: [192, 68, 248] },
});

export const WEAPON_RARITY_TINTS: Readonly<Record<Rarity, readonly [Rgb, Rgb] | null>> = Object.freeze({
  white: [[210, 216, 226], [160, 168, 180]],
  blue: [[138, 210, 255], [77, 163, 255]],
  purple: [[212, 162, 255], [168, 92, 248]],
  inherit: [[224, 182, 255], [186, 118, 255]],
  pink: [[255, 170, 224], [255, 92, 188]],
  brave: [[255, 132, 118], [238, 54, 48]],
  ss: [[255, 238, 148], [255, 188, 42]],
});

export interface EnhanceGlowStyle {
  readonly level: number;
  readonly colorHex: number;
  readonly colorCss: string;
  readonly intensity: number;
}

export function enhanceGlowStyle(level: number): EnhanceGlowStyle | null {
  if (level >= 13) return { level, colorHex: 0xffc83d, colorCss: '#ffc83d', intensity: 1 };
  if (level >= 12) return { level, colorHex: 0xffdc6b, colorCss: '#ffdc6b', intensity: 0.78 };
  if (level >= 10) return { level, colorHex: 0xf472b6, colorCss: '#f472b6', intensity: 0.56 };
  if (level >= 7) return { level, colorHex: 0x93c5fd, colorCss: '#93c5fd', intensity: 0.34 };
  return null;
}

export interface AvatarAccessorySpec {
  readonly key: string;
  readonly src: string;
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
  readonly angleRad: number;
}

const ACC_SPEC_TABLE: Partial<Record<AvatarSetId, Partial<Record<'hat' | 'hair' | 'face', Omit<AvatarAccessorySpec, 'key' | 'src'>>>>> = {
  spring: {
    hat: { dx: 0, dy: -18, scale: 0.28, angleRad: -0.06 },
    hair: { dx: -12, dy: -4, scale: 0.28, angleRad: 0.05 },
    face: { dx: 4, dy: 0, scale: 0.34, angleRad: 0 },
  },
  summer: {
    hat: { dx: -1, dy: -13, scale: 0.28, angleRad: 0.08 },
    hair: { dx: -11, dy: -6, scale: 0.28, angleRad: 0 },
    face: { dx: 4, dy: 0, scale: 0.34, angleRad: 0 },
  },
  academy: {
    hat: { dx: -2, dy: -15, scale: 0.28, angleRad: -0.08 },
    hair: { dx: -11, dy: -4, scale: 0.26, angleRad: 0 },
    face: { dx: 4, dy: 0, scale: 0.34, angleRad: 0 },
  },
  sky1: {
    hat: { dx: -1, dy: -20, scale: 0.34, angleRad: -0.04 },
    hair: { dx: -11, dy: -7, scale: 0.3, angleRad: 0 },
  },
  sky2: {
    hat: { dx: -1, dy: -17, scale: 0.34, angleRad: -0.04 },
    hair: { dx: -11, dy: -7, scale: 0.3, angleRad: 0 },
  },
};

export interface HeroAnchorSpec {
  /** 站姿头部中心相对脚底锚点 (px, 已乘显示 scale) */
  readonly headDx: number;
  readonly headDy: number;
  /** 背部翅膀锚点相对脚底 (px, 已乘显示 scale) */
  readonly backDx: number;
  readonly backDy: number;
  /** 奔跑前倾姿态相对站姿的头饰 / 背部偏移与前倾角 */
  readonly runHeadDx: number;
  readonly runHeadDy: number;
  readonly runBackDx: number;
  readonly runBackDy: number;
  readonly runHeadTiltRad: number;
  /** 占帧高比例分割：肩胸 / 上衣 / 腰带 / 下装 / 鞋子 */
  readonly cutTop: number;
  readonly cutChest: number;
  readonly cutBelt: number;
  readonly cutBottom: number;
  readonly cutShoes: number;
}

export const HERO_ANCHOR_SPECS: Readonly<Record<CharacterId, HeroAnchorSpec>> = Object.freeze({
  sword: {
    headDx: 4,
    headDy: -81,
    backDx: -8,
    backDy: -56,
    runHeadDx: 18,
    runHeadDy: 4,
    runBackDx: -4,
    runBackDy: 4,
    runHeadTiltRad: 0.16,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  gun: {
    headDx: -2,
    headDy: -83,
    backDx: -8,
    backDy: -57,
    runHeadDx: 7,
    runHeadDy: 4,
    runBackDx: -2,
    runBackDy: 5,
    runHeadTiltRad: 0.14,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  mage: {
    headDx: 3,
    headDy: -79,
    backDx: -8,
    backDy: -54,
    runHeadDx: 8,
    runHeadDy: 3,
    runBackDx: -2,
    runBackDy: 2,
    runHeadTiltRad: 0.14,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  'fighter-female': {
    headDx: 6,
    headDy: -80,
    backDx: -6,
    backDy: -56,
    runHeadDx: 6,
    runHeadDy: 9,
    runBackDx: -3,
    runBackDy: 7,
    runHeadTiltRad: 0.16,
    cutTop: 0.24,
    cutChest: 0.38,
    cutBelt: 0.46,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  fighter: {
    headDx: 4,
    headDy: -76,
    backDx: -8,
    backDy: -52,
    runHeadDx: 9,
    runHeadDy: 11,
    runBackDx: -3,
    runBackDy: 7,
    runHeadTiltRad: 0.18,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  priest: {
    headDx: 7,
    headDy: -87,
    backDx: -6,
    backDy: -62,
    runHeadDx: 14,
    runHeadDy: 6,
    runBackDx: -6,
    runBackDy: 2,
    runHeadTiltRad: 0.14,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  swordmaster: {
    headDx: 5,
    headDy: -86,
    backDx: -8,
    backDy: -58,
    runHeadDx: 23,
    runHeadDy: 7,
    runBackDx: 14,
    runBackDy: 9,
    runHeadTiltRad: 0.22,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  berserker: {
    headDx: 6,
    headDy: -80,
    backDx: -8,
    backDy: -54,
    runHeadDx: 19,
    runHeadDy: 3,
    runBackDx: -8,
    runBackDy: 2,
    runHeadTiltRad: 0.16,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  asura: {
    headDx: 3,
    headDy: -80,
    backDx: -8,
    backDy: -55,
    runHeadDx: 19,
    runHeadDy: 4,
    runBackDx: -5,
    runBackDy: 5,
    runHeadTiltRad: 0.16,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  'soul-bender': {
    headDx: 3,
    headDy: -81,
    backDx: -8,
    backDy: -56,
    runHeadDx: 16,
    runHeadDy: 4,
    runBackDx: -5,
    runBackDy: 4,
    runHeadTiltRad: 0.16,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  ghostblade: {
    headDx: 4,
    headDy: -81,
    backDx: -8,
    backDy: -56,
    runHeadDx: 18,
    runHeadDy: 4,
    runBackDx: -5,
    runBackDy: 4,
    runHeadTiltRad: 0.16,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  launcher: {
    headDx: 0,
    headDy: -83,
    backDx: -8,
    backDy: -57,
    runHeadDx: 10,
    runHeadDy: 4,
    runBackDx: -3,
    runBackDy: 5,
    runHeadTiltRad: 0.14,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  elementalist: {
    headDx: 3,
    headDy: -79,
    backDx: -8,
    backDy: -54,
    runHeadDx: 9,
    runHeadDy: 3,
    runBackDx: -3,
    runBackDy: 3,
    runHeadTiltRad: 0.14,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
});

export const ALT_HERO_ANCHOR_SPECS: Readonly<Record<string, HeroAnchorSpec>> = Object.freeze({
  'sword-female': {
    headDx: -1,
    headDy: -84,
    backDx: -9,
    backDy: -58,
    runHeadDx: 16,
    runHeadDy: 6,
    runBackDx: -2,
    runBackDy: 5,
    runHeadTiltRad: 0.16,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  'gun-male': {
    headDx: 1,
    headDy: -85,
    backDx: -8,
    backDy: -60,
    runHeadDx: 15,
    runHeadDy: 8,
    runBackDx: -2,
    runBackDy: 6,
    runHeadTiltRad: 0.16,
    cutTop: 0.26,
    cutChest: 0.37,
    cutBelt: 0.51,
    cutBottom: 0.60,
    cutShoes: 0.82,
  },
  'mage-male': {
    headDx: 0,
    headDy: -87,
    backDx: -8,
    backDy: -62,
    runHeadDx: 16,
    runHeadDy: 6,
    runBackDx: 0,
    runBackDy: 3,
    runHeadTiltRad: 0.15,
    cutTop: 0.28,
    cutChest: 0.38,
    cutBelt: 0.52,
    cutBottom: 0.62,
    cutShoes: 0.84,
  },
  'priest-female': {
    headDx: -1,
    headDy: -88,
    backDx: -9,
    backDy: -62,
    runHeadDx: 15,
    runHeadDy: 6,
    runBackDx: -1,
    runBackDy: 3,
    runHeadTiltRad: 0.14,
    cutTop: 0.28,
    cutChest: 0.38,
    cutBelt: 0.52,
    cutBottom: 0.64,
    cutShoes: 0.84,
  },
});

export function heroAnchorFor(modelId: string, fallbackCharacterId: CharacterId): HeroAnchorSpec {
  return ALT_HERO_ANCHOR_SPECS[modelId] ?? HERO_ANCHOR_SPECS[fallbackCharacterId];
}

/** 判断该外观配置是否启用真实武器贴图叠层替换（剑魂全武器替换；男女基础鬼剑士在穿戴武器装扮或非白装武器时替换） */
export function shouldOverlayWeaponArt(
  appearance: Pick<ResolvedAppearance, 'characterId' | 'modelId' | 'weaponArtKey' | 'weaponCosmetic' | 'weaponRarity'>,
): boolean {
  if (appearance.characterId === 'swordmaster') return true;
  if (appearance.characterId === 'sword' || appearance.modelId === 'sword-female') {
    return Boolean(
      appearance.weaponArtKey &&
      (appearance.weaponCosmetic !== null || (appearance.weaponRarity !== null && appearance.weaponRarity !== 'white')),
    );
  }
  return false;
}

export type BackWingStyle = 'sky1' | 'sky2' | 'spring' | 'summer' | 'academy' | null;

export interface ArmorSlotAppearance {
  readonly rarity: Rarity | null;
  readonly armorType: ArmorType | null;
  readonly setId?: string | null;
  readonly itemId?: string | null;
}

export interface ResolvedAppearance {
  readonly characterId: CharacterId;
  readonly modelId: string;
  readonly hatSet: AvatarSetId | null;
  readonly hairSet: AvatarSetId | null;
  readonly faceSet: AvatarSetId | null;
  readonly topSet: AvatarSetId | null;
  readonly bottomSet: AvatarSetId | null;
  readonly shoesSet: AvatarSetId | null;
  readonly wingStyle: BackWingStyle;
  readonly armorRarities: {
    readonly top: Rarity | null;
    readonly bottom: Rarity | null;
    readonly shoes: Rarity | null;
  };
  readonly armorSlots: {
    readonly shoulder: ArmorSlotAppearance;
    readonly top: ArmorSlotAppearance;
    readonly belt: ArmorSlotAppearance;
    readonly bottom: ArmorSlotAppearance;
    readonly shoes: ArmorSlotAppearance;
  };
  readonly weaponItemId: string | null;
  readonly weaponType: WeaponType | null;
  readonly weaponRarity: Rarity | null;
  readonly weaponEnhance: number;
  readonly weaponAmplify: number;
  readonly weaponCosmetic: string | null;
  readonly weaponArtKey: string | null;
  readonly auraId: string | null;
  readonly petId: string | null;
  /** 仅包含身体像素着色与手持武器决定因素，用作离屏重着色 spritesheet 缓存键 */
  readonly bodyKey: string;
  /** 全外观签名键 */
  readonly cacheKey: string;
}

export function accessoryForSlot(slot: 'hat' | 'hair' | 'face', setId: AvatarSetId | null): AvatarAccessorySpec | null {
  if (!setId) return null;
  const spec = ACC_SPEC_TABLE[setId]?.[slot];
  if (!spec) return null;
  const key = `${setId}_${slot}`;
  return {
    key,
    src: `./assets/avatar/${key}.webp`,
    ...spec,
  };
}

export function resolveAppearance(
  characterId: CharacterId,
  bag: EquipmentBag | undefined,
  wardrobe: CashWardrobeState | undefined,
  slotsOverride?: Partial<Record<AvatarSlotKey, AvatarSetId>>,
  cosmeticsOverride?: { weaponCosmetic?: string | null; auraId?: string | null; petId?: string | null },
  modelId?: string,
): ResolvedAppearance {
  const effectiveModelId = modelId || characterId;
  const slots = slotsOverride ?? wardrobe?.equippedSlots ?? {};
  const hasSlotEntries = Object.keys(slots).length > 0;
  const fallbackSet = slotsOverride || hasSlotEntries ? null : (wardrobe?.equippedAvatarSet ?? null);

  const slotOf = (key: AvatarSlotKey): AvatarSetId | null => slots[key] ?? fallbackSet;

  const hatSet = slotOf('hat');
  const hairSet = slotOf('hair');
  const faceSet = slotOf('face');
  const topSet = slotOf('top');
  const bottomSet = slotOf('bottom');
  const shoesSet = slotOf('shoes');
  const wingStyle: BackWingStyle = slotOf('chest') ?? (topSet === 'sky1' || topSet === 'sky2' ? topSet : null);

  const armorSlotOf = (slot: 'shoulder' | 'top' | 'belt' | 'bottom' | 'shoes'): ArmorSlotAppearance => {
    const inst = bag?.loadout[slot];
    if (!inst) return { rarity: null, armorType: null, setId: null, itemId: null };
    const def = EQUIPMENT_REGISTRY.items.get(inst.itemId);
    return {
      rarity: def?.rarity ?? null,
      armorType: def?.armorType ?? null,
      setId: def?.setId ?? null,
      itemId: inst.itemId,
    };
  };

  const armorSlots = {
    shoulder: armorSlotOf('shoulder'),
    top: armorSlotOf('top'),
    belt: armorSlotOf('belt'),
    bottom: armorSlotOf('bottom'),
    shoes: armorSlotOf('shoes'),
  };
  const armorRarities = {
    top: armorSlots.top.rarity,
    bottom: armorSlots.bottom.rarity,
    shoes: armorSlots.shoes.rarity,
  };

  const weaponInst = bag?.loadout.weapon;
  const weaponDef = weaponInst ? EQUIPMENT_REGISTRY.items.get(weaponInst.itemId) : undefined;
  const weaponItemId = weaponInst?.itemId ?? null;
  const weaponType = weaponDef?.weaponType ?? null;
  const weaponRarity = weaponDef?.rarity ?? null;
  const weaponEnhance = weaponInst?.enhance ?? 0;
  const weaponAmplify = weaponInst?.amplify ?? 0;

  const weaponCosmetic =
    cosmeticsOverride?.weaponCosmetic !== undefined
      ? cosmeticsOverride.weaponCosmetic
      : (wardrobe?.equippedWeaponCosmetic ?? null);
  const auraId =
    cosmeticsOverride?.auraId !== undefined ? cosmeticsOverride.auraId : (wardrobe?.equippedAuraId ?? null);
  const petId =
    cosmeticsOverride?.petId !== undefined ? cosmeticsOverride.petId : (wardrobe?.equippedPetId ?? null);

  const weaponArtKey = resolveWeaponArtKey(weaponType, weaponRarity, weaponItemId, weaponCosmetic);

  const armorKey = (s: ArmorSlotAppearance): string =>
    s.rarity ? `${s.rarity}${s.armorType ? `@${s.armorType}` : ''}${s.setId ? `#${s.setId}` : ''}` : 'none';
  const enhTier = Math.max(weaponEnhance, weaponAmplify);
  const bodyKey = [
    effectiveModelId,
    topSet ?? armorKey(armorSlots.top),
    armorKey(armorSlots.shoulder),
    armorKey(armorSlots.belt),
    bottomSet ?? armorKey(armorSlots.bottom),
    shoesSet ?? armorKey(armorSlots.shoes),
    weaponArtKey ?? 'unarmed',
    weaponCosmetic ?? '-',
    enhTier >= 13 ? 'e13' : enhTier >= 12 ? 'e12' : enhTier >= 10 ? 'e10' : enhTier >= 7 ? 'e7' : 'e0',
  ].join('|');

  const cacheKey = [
    bodyKey,
    hatSet ?? '-',
    hairSet ?? '-',
    faceSet ?? '-',
    wingStyle ?? '-',
    auraId ?? '-',
    petId ?? '-',
  ].join('|');

  return {
    characterId,
    modelId: effectiveModelId,
    hatSet,
    hairSet,
    faceSet,
    topSet,
    bottomSet,
    shoesSet,
    wingStyle,
    armorRarities,
    armorSlots,
    weaponItemId,
    weaponType,
    weaponRarity,
    weaponEnhance,
    weaponAmplify,
    weaponCosmetic,
    weaponArtKey,
    auraId,
    petId,
    bodyKey,
    cacheKey,
  };
}
