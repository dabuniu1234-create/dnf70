import { mapBaseProfessions } from '../../data/characters/base-professions';
/**
 * 像素小人绘制器：头 / 躯干 / 双臂 / 双腿 / 武器分件，按「姿势」画进 48×72 的帧缓冲（脚底在 (24, 70)，朝右）。
 *
 * - 姿势用关节角度描述（0° = 正下方，90° = 朝前，180° = 正上方），四肢用 Px.strokedLine 画成带 1px 描边的粗线；
 * - 三职业靠配色 + 武器轮廓 + 饰件区分：剑魂（白蓝、太刀长光、腰带 / 头带）· 狂战士（红黑、巨剑、红眼、肩甲）· 阿修罗（紫白、短剑、眼罩）；
 * - 帧 = (动画, 帧序号)，由 ActorLibrary 生成并缓存成纹理（`pxactor:<look>:<anim>:<frame>`），朝左用 flipX 镜像。
 */

import { Px, shade, mix } from './px';

export type WeaponKind = 'katana' | 'greatsword' | 'shortsword' | 'claw' | 'staff' | 'none';
export type Accessory = 'headband' | 'eyepatch' | 'shoulderpads' | 'sash' | 'scarf' | 'armband' | 'cape' | 'horned';

export interface ActorPalette {
  skin: number;
  hair: number;
  hairLight: number;
  outfit: number;
  outfitDark: number;
  outfitLight: number;
  trim: number;
  pants: number;
  boots: number;
  blade: number;
  bladeEdge: number;
  bladeGlow: number;
  hilt: number;
  eye: number;
  /** 袖子长度 */
  sleeves: 'long' | 'short';
  weapon: WeaponKind;
  accessories: readonly Accessory[];
  /** 体形（怪物用）；缺省 / humanoid 走关节小人 */
  shape?: ActorShape;
}

export type ActorLookId = 'swordmaster' | 'berserker' | 'asura' | string;

/** 非人形怪物的体形（来自 MonsterDef.greybox.shape） */
export type ActorShape = 'humanoid' | 'blob' | 'ghost' | 'pillar';

export const ACTOR_FRAME_WIDTH = 48;
export const ACTOR_FRAME_HEIGHT = 72;
/** 脚底在帧里的位置 */
export const ACTOR_FEET_X = 24;
export const ACTOR_FEET_Y = 70;

/** 三职业配色（剑魂白蓝太刀长光 / 狂战士红黑巨剑红眼 / 阿修罗紫白短剑眼罩） */
export const CLASS_PALETTES: Readonly<Record<import('../../data/characters').CharacterId, ActorPalette>> = {
  ...mapBaseProfessions(({ greybox }) => paletteFromGreybox(greybox.body, greybox.dark, greybox.accent)),
  swordmaster: {
    skin: 0xf2c9a0,
    hair: 0xeef2f6,
    hairLight: 0xffffff,
    outfit: 0xe6ecf4,
    outfitDark: 0xaeb9cc,
    outfitLight: 0xffffff,
    trim: 0x3d6f94,
    pants: 0x3a4a66,
    boots: 0x262a3a,
    blade: 0xdfe9f4,
    bladeEdge: 0xffffff,
    bladeGlow: 0x9ad7ff,
    hilt: 0xd4b46a,
    eye: 0x2a4a66,
    sleeves: 'long',
    weapon: 'katana',
    accessories: ['headband', 'sash'],
  },
  berserker: {
    skin: 0xe8b48c,
    hair: 0x2a1414,
    hairLight: 0x5a2a2a,
    outfit: 0x8f1f26,
    outfitDark: 0x4a1014,
    outfitLight: 0xb8323a,
    trim: 0x1c1416,
    pants: 0x2c2628,
    boots: 0x161214,
    blade: 0x6c6c76,
    bladeEdge: 0xb8b8c2,
    bladeGlow: 0xff3a3a,
    hilt: 0x3a3034,
    eye: 0xff2a2a,
    sleeves: 'short',
    weapon: 'greatsword',
    accessories: ['shoulderpads'],
  },
  asura: {
    skin: 0xf2c9a0,
    hair: 0x3a2a5a,
    hairLight: 0x6a4fa8,
    outfit: 0xece8f7,
    outfitDark: 0xb2a9d8,
    outfitLight: 0xffffff,
    trim: 0x6a4fc2,
    pants: 0x4a3a7a,
    boots: 0x2a2240,
    blade: 0xcbc3ea,
    bladeEdge: 0xffffff,
    bladeGlow: 0xb48cff,
    hilt: 0xd4b46a,
    eye: 0xffffff,
    sleeves: 'long',
    weapon: 'shortsword',
    accessories: ['eyepatch', 'armband'],
  },
  'soul-bender': paletteFromGreybox(0x7b4dff, 0x1e1338, 0xc896ff, 'katana'),
  ghostblade: paletteFromGreybox(0x314965, 0x1b2738, 0x88f0e2, 'katana'),
  launcher: paletteFromGreybox(0xc28a3d, 0x3b2d1b, 0x57d4ff, 'staff'),
  elementalist: paletteFromGreybox(0xb47cff, 0x3b1f6b, 0xffc864, 'staff'),
};

/** 由灰盒三色（body / dark / accent）拼一个人形配色：怪物 / NPC 用 */
export function paletteFromGreybox(body: number, dark: number, accent: number, weapon: WeaponKind = 'none'): ActorPalette {
  return {
    skin: mix(body, 0xf2c9a0, 0.35),
    hair: shade(dark, 0.9),
    hairLight: shade(dark, 1.35),
    outfit: body,
    outfitDark: dark,
    outfitLight: shade(body, 1.2),
    trim: accent,
    pants: shade(dark, 0.85),
    boots: shade(dark, 0.6),
    blade: accent,
    bladeEdge: shade(accent, 1.4),
    bladeGlow: accent,
    hilt: dark,
    eye: accent,
    sleeves: 'long',
    weapon,
    accessories: [],
  };
}

/** 一个可绘制的「皮肤」：id 决定纹理键，palette 决定颜色，scale 把 64px 基准的小人放大 / 缩小到怪物 / NPC 的体型 */
export interface ActorSkin {
  id: string;
  palette: ActorPalette;
  scale: number;
}

/** 角色皮肤：允许按异性别外观 modelId 加载独立高清图集 */
export function skinForCharacter(characterId: string, modelId?: string): ActorSkin {
  const palette = CLASS_PALETTES[characterId as 'swordmaster'] ?? CLASS_PALETTES.swordmaster;
  return { id: modelId || characterId, palette, scale: 1 };
}

/** 由 MonsterDef.greybox（宽高 + 三色 + 体形）得到怪物皮肤：人形拿爪，其余按体形画 */
export function skinFromGreybox(id: string, look: { width: number; height: number; body: number; dark: number; accent: number; shape?: string }): ActorSkin {
  const shape = (look.shape === 'blob' || look.shape === 'ghost' || look.shape === 'pillar' ? look.shape : 'humanoid') as ActorShape;
  const height = look.height || 64;
  return {
    id: `m:${id}`,
    palette: { ...paletteFromGreybox(look.body, look.dark, look.accent, shape === 'humanoid' ? 'claw' : 'none'), shape },
    scale: shape === 'humanoid' ? Math.max(0.7, Math.min(2.2, height / 64)) : 1,
  };
}

// ———————————————————————————————— 姿势 ————————————————————————————————

/** [上段角度, 下段角度]，单位度：0 = 正下方，90 = 朝前（面向方向），180 = 正上方，负数向后 */
type Limb = readonly [number, number];

export interface Pose {
  /** 髋部上下浮动（负数 = 抬起） */
  hipY: number;
  /** 躯干顶部前后偏移（正数前倾） */
  leanX: number;
  headX: number;
  headY: number;
  armFront: Limb;
  armBack: Limb;
  legFront: Limb;
  legBack: Limb;
  /** 武器绝对角度（与四肢同一约定），从持剑手出发 */
  weapon: number;
  grip: 'front' | 'both';
  /** 倒地：整体改成躺姿骨架 */
  lying: boolean;
}

const standing = (over: Partial<Pose>): Pose => ({
  hipY: 0,
  leanX: 0,
  headX: 0,
  headY: 0,
  armFront: [16, 22],
  armBack: [-14, -8],
  legFront: [7, -3],
  legBack: [-7, 3],
  weapon: 40,
  grip: 'front',
  lying: false,
  ...over,
});

export type ActorAnim = 'idle' | 'walk' | 'move' | 'jump' | 'fall' | 'attack' | 'skill' | 'hit' | 'airborne' | 'down' | 'cast';

export const ACTOR_ANIMS: readonly ActorAnim[] = ['idle', 'walk', 'move', 'jump', 'fall', 'attack', 'skill', 'hit', 'airborne', 'down', 'cast'];

/** 每个动画的关键帧（帧数 = 数组长度） */
export const POSES: Readonly<Record<ActorAnim, readonly Pose[]>> = {
  // 待机呼吸：肩起伏 1px，手臂微摆
  idle: [
    standing({ armFront: [10, 16], armBack: [-8, -4], weapon: 38 }),
    standing({ hipY: -1, armFront: [13, 20], armBack: [-10, -6], weapon: 42, headY: -1 }),
    standing({ hipY: -1, armFront: [14, 22], armBack: [-11, -6], weapon: 43 }),
    standing({ armFront: [12, 18], armBack: [-9, -5], weapon: 40 }),
  ],
  // 走动 4 帧：上身挺直迈步 + 轻微摆臂
  walk: [
    standing({ hipY: -1, legFront: [22, 6], legBack: [-20, -28], armFront: [-12, -16], armBack: [14, 10], weapon: 30, leanX: 1 }),
    standing({ hipY: 0, legFront: [6, -2], legBack: [8, 16], armFront: [0, 4], armBack: [-4, 0], weapon: 38 }),
    standing({ hipY: -1, legFront: [-20, -28], legBack: [22, 6], armFront: [14, 10], armBack: [-12, -16], weapon: 42, leanX: 1 }),
    standing({ hipY: 0, legFront: [8, 16], legBack: [6, -2], armFront: [-4, 0], armBack: [0, 4], weapon: 38 }),
  ],
  // 跑动 4 帧：迈腿 + 摆臂
  move: [
    standing({ hipY: -1, legFront: [40, 12], legBack: [-34, -58], armFront: [-28, -36], armBack: [30, 22], weapon: 10, leanX: 2 }),
    standing({ hipY: -3, legFront: [12, -4], legBack: [16, 36], armFront: [-6, -12], armBack: [8, 16], weapon: 24, leanX: 2 }),
    standing({ hipY: -1, legFront: [-34, -58], legBack: [40, 12], armFront: [30, 22], armBack: [-28, -36], weapon: 46, leanX: 2 }),
    standing({ hipY: -3, legFront: [16, 36], legBack: [12, -4], armFront: [8, 16], armBack: [-6, -12], weapon: 36, leanX: 2 }),
  ],
  jump: [standing({ hipY: -2, legFront: [42, 64], legBack: [-22, 34], armFront: [120, 150], armBack: [60, 90], weapon: 150, leanX: -1 })],
  fall: [standing({ hipY: -1, legFront: [22, 10], legBack: [-12, -34], armFront: [72, 100], armBack: [30, 44], weapon: 110, leanX: 1 })],
  // 挥砍 3 帧：蓄力（举刀后仰）→ 斩出（前倾劈下）→ 收势
  attack: [
    standing({ leanX: -3, armFront: [150, 172], armBack: [62, 92], weapon: 205, grip: 'both', legFront: [24, 4], legBack: [-22, -6], headX: -1 }),
    standing({ leanX: 4, armFront: [82, 96], armBack: [40, 62], weapon: 100, grip: 'both', legFront: [40, 14], legBack: [-36, -10], headX: 1 }),
    standing({ leanX: 3, armFront: [50, 72], armBack: [20, 30], weapon: 44, grip: 'front', legFront: [36, 10], legBack: [-30, -8] }),
  ],
  // 技能 2 帧：起手高举 → 前刺 / 释放
  skill: [
    standing({ leanX: -2, armFront: [160, 172], armBack: [150, 164], weapon: 190, grip: 'both', legFront: [16, 0], legBack: [-16, -6], hipY: -1 }),
    standing({ leanX: 5, armFront: [86, 92], armBack: [82, 90], weapon: 96, grip: 'both', legFront: [44, 16], legBack: [-38, -12], headX: 1 }),
  ],
  // 施法（持续 / 区域 / buff 类）：双手举剑蓄势
  cast: [
    standing({ leanX: -2, armFront: [165, 175], armBack: [155, 168], weapon: 185, grip: 'both', legFront: [18, 2], legBack: [-18, -8], hipY: -1 }),
    standing({ leanX: -1, armFront: [170, 178], armBack: [160, 170], weapon: 182, grip: 'both', legFront: [18, 2], legBack: [-18, -8], hipY: -2, headY: -1 }),
  ],
  // 受击后仰
  hit: [standing({ leanX: -6, headX: -3, armFront: [-42, -74], armBack: [-30, -62], weapon: 170, legFront: [-12, -22], legBack: [22, 32], hipY: 1 })],
  // 浮空
  airborne: [standing({ hipY: -4, leanX: -5, headX: -2, armFront: [120, 150], armBack: [100, 124], weapon: 160, legFront: [62, 84], legBack: [30, 62] })],
  // 倒地 / 死亡：躺姿
  down: [
    {
      hipY: 0,
      leanX: 0,
      headX: 0,
      headY: 0,
      armFront: [150, 172],
      armBack: [124, 146],
      legFront: [96, 100],
      legBack: [82, 96],
      weapon: 112,
      grip: 'front',
      lying: true,
    },
  ],
};

// ———————————————————————————————— 非人形怪物 ————————————————————————————————

/** blob（食灵者 / 巨灵布鲁一类的大家伙）/ ghost（恶灵）/ pillar（封印柱） */
function paintShape(px: Px, palette: ActorPalette, pose: Pose, frame: number, anim: ActorAnim): void {
  const O = 0x14121a;
  const cx = ACTOR_FEET_X;
  const base = ACTOR_FEET_Y;
  const down = anim === 'down';
  const hit = anim === 'hit' || anim === 'airborne';
  const moving = anim === 'move';
  const bob = pose.hipY + (moving ? (frame % 2 ? -1 : 0) : 0);
  switch (palette.shape) {
    case 'blob': {
      const squash = moving ? (frame % 2 ? 2 : -1) : 0;
      const rx = 20 - squash;
      const ry = (down ? 10 : 22 + squash);
      const cy = base - ry - Math.max(0, -bob);
      px.ellipse(cx, cy, rx + 1, ry + 1, O);
      px.ellipse(cx, cy, rx, ry, palette.outfit);
      px.ellipse(cx - 3, cy - 4, rx * 0.65, ry * 0.55, palette.outfitLight);
      px.ellipse(cx + 4, cy + ry * 0.45, rx * 0.7, ry * 0.3, palette.outfitDark);
      // 背刺
      for (const [dx, h] of [[-10, 6], [-2, 9], [7, 7]] as const) {
        for (let i = 0; i < h; i++) px.rect(cx + dx - (h - i) / 2, cy - ry - i, h - i, 1, palette.outfitDark);
      }
      // 眼睛 + 嘴
      const ex = hit ? -3 : 0;
      px.rect(cx - 8 + ex, cy - 6, 4, 4, O);
      px.rect(cx + 5 + ex, cy - 6, 4, 4, O);
      px.rect(cx - 7 + ex, cy - 5, 2, 2, palette.eye);
      px.rect(cx + 6 + ex, cy - 5, 2, 2, palette.eye);
      px.glow(cx - 6 + ex, cy - 4, 4, palette.eye, 0.4);
      px.glow(cx + 7 + ex, cy - 4, 4, palette.eye, 0.4);
      px.rect(cx - 5 + ex, cy + 5, 11, 2, O);
      for (let i = 0; i < 3; i++) px.rect(cx - 4 + i * 4 + ex, cy + 5, 2, 2, 0xffffff);
      // 小脚
      if (!down) {
        px.rect(cx - 12, base - 4, 8, 4, O);
        px.rect(cx + 5, base - 4, 8, 4, O);
        px.rect(cx - 11, base - 4, 6, 3, palette.boots);
        px.rect(cx + 6, base - 4, 6, 3, palette.boots);
      }
      break;
    }
    case 'ghost': {
      const alpha = down ? 0.35 : 0.88;
      const cy = base - 40 + bob + (down ? 14 : 0);
      px.circle(cx, cy, 11, O, alpha);
      px.circle(cx, cy, 10, palette.outfit, alpha);
      // 下摆：逐行变窄并随帧左右摆
      for (let i = 0; i < 18; i++) {
        const w = 20 - Math.floor(i * 0.6);
        const sway = Math.round(Math.sin((i + frame * 2) * 0.7) * 2);
        px.rect(cx - w / 2 + sway, cy + 9 + i, w, 1, i % 4 === 3 ? palette.outfitDark : palette.outfit, alpha);
      }
      px.circle(cx - 3, cy - 3, 5, palette.outfitLight, alpha);
      const ex = hit ? -2 : 0;
      px.rect(cx - 6 + ex, cy - 2, 3, 4, palette.eye);
      px.rect(cx + 3 + ex, cy - 2, 3, 4, palette.eye);
      px.glow(cx - 5 + ex, cy, 5, palette.eye, 0.5);
      px.glow(cx + 4 + ex, cy, 5, palette.eye, 0.5);
      px.rect(cx - 2 + ex, cy + 5, 5, 2, O, alpha);
      break;
    }
    case 'pillar': {
      const top = down ? base - 40 : base - 66 + Math.min(0, bob);
      const w = 28;
      px.rect(cx - w / 2 - 1, top - 1, w + 2, base - top + 1, O);
      px.rect(cx - w / 2, top, w, base - top, palette.outfit);
      px.rect(cx - w / 2, top, 5, base - top, palette.outfitLight);
      px.rect(cx + w / 2 - 6, top, 6, base - top, palette.outfitDark);
      for (let y = top + 10; y < base - 6; y += 16) {
        px.rect(cx - w / 2, y, w, 3, palette.trim);
        px.hline(cx - w / 2, cx + w / 2 - 1, y, shade(palette.trim, 1.3));
      }
      if (!down) {
        // 顶饰 + 发光符文
        px.circle(cx, top - 4, 7, O);
        px.circle(cx, top - 4, 6, palette.trim);
        px.circle(cx, top - 4, 3, palette.eye);
        px.glow(cx, top - 4, 14, palette.eye, 0.5);
      }
      for (const ry of [top + 24, top + 44, top + 60]) {
        if (ry > base - 8) continue;
        px.rect(cx - 3, ry, 6, 6, palette.eye);
        px.rect(cx - 1, ry + 2, 2, 2, palette.outfitDark);
        px.glow(cx, ry + 3, 8, palette.eye, 0.4);
      }
      px.rect(cx - w / 2 - 4, base - 6, w + 8, 6, O);
      px.rect(cx - w / 2 - 3, base - 6, w + 6, 4, palette.trim);
      break;
    }
    default:
      break;
  }
}

// ———————————————————————————————— 绘制 ————————————————————————————————

const LIMB = { upperArm: 9, foreArm: 9, thigh: 13, shin: 13 } as const;
const WEAPON_LENGTH: Record<WeaponKind, number> = { katana: 34, greatsword: 38, shortsword: 20, claw: 9, staff: 36, none: 0 };
const WEAPON_WIDTH: Record<WeaponKind, number> = { katana: 2, greatsword: 6, shortsword: 3, claw: 2, staff: 2, none: 0 };

interface Point {
  x: number;
  y: number;
}

const deg = (a: number): number => (a * Math.PI) / 180;

/** 从关节沿角度走 length（屏幕坐标：y 向下） */
function along(from: Point, angle: number, length: number): Point {
  return { x: from.x + Math.sin(deg(angle)) * length, y: from.y + Math.cos(deg(angle)) * length };
}

/** 把姿势里的某帧画进帧缓冲（朝右）；非人形怪物按 palette.shape 走各自的画法 */
export function paintActorFrame(px: Px, palette: ActorPalette, pose: Pose, frameIndex = 0, anim: ActorAnim = 'idle'): void {
  px.clearTransparent();
  if (palette.shape && palette.shape !== 'humanoid') {
    paintShape(px, palette, pose, frameIndex, anim);
    return;
  }
  const O = 0x14121a; // 描边
  const ox = ACTOR_FEET_X;
  const oy = ACTOR_FEET_Y;
  const P = (p: Point): Point => ({ x: ox + p.x, y: oy + p.y });

  // —— 骨架关键点（脚底原点，y 向上为负）——
  let hip: Point = { x: 0, y: -28 + pose.hipY };
  let shoulder: Point = { x: pose.leanX, y: -46 + pose.hipY };
  let head: Point = { x: pose.leanX + pose.headX, y: -58 + pose.hipY + pose.headY };
  if (pose.lying) {
    hip = { x: -2, y: -7 };
    shoulder = { x: -19, y: -9 };
    head = { x: -27, y: -10 };
  }
  const hipF: Point = { x: hip.x + 3, y: hip.y };
  const hipB: Point = { x: hip.x - 3, y: hip.y };
  const shF: Point = { x: shoulder.x + 3, y: shoulder.y + 1 };
  const shB: Point = { x: shoulder.x - 3, y: shoulder.y + 1 };

  const kneeB = along(hipB, pose.legBack[0], LIMB.thigh);
  const ankleB = along(kneeB, pose.legBack[1], LIMB.shin);
  const elbowB = along(shB, pose.armBack[0], LIMB.upperArm);
  const handB = along(elbowB, pose.armBack[1], LIMB.foreArm);
  const kneeF = along(hipF, pose.legFront[0], LIMB.thigh);
  const ankleF = along(kneeF, pose.legFront[1], LIMB.shin);
  const elbowF = along(shF, pose.armFront[0], LIMB.upperArm);
  const handF = along(elbowF, pose.armFront[1], LIMB.foreArm);

  const line = (a: Point, b: Point, t: number, color: number): void => px.strokedLine(P(a).x, P(a).y, P(b).x, P(b).y, t, color, O);
  const dot = (p: Point, size: number, color: number): void => px.rect(P(p).x - size / 2, P(p).y - size / 2, size, size, color);

  // —— 后侧肢体（在躯干后面，用暗一档的颜色）——
  line(hipB, kneeB, 5, shade(palette.pants, 0.78));
  line(kneeB, ankleB, 5, shade(palette.pants, 0.78));
  px.rect(P(ankleB).x - 2, P(ankleB).y - 1, 6, 3, shade(palette.boots, 0.8));
  const sleeveB = palette.sleeves === 'long' ? shade(palette.outfit, 0.72) : shade(palette.skin, 0.82);
  line(shB, elbowB, 4, sleeveB);
  line(elbowB, handB, 4, palette.sleeves === 'long' ? shade(palette.outfit, 0.66) : shade(palette.skin, 0.82));
  dot(handB, 3, shade(palette.skin, 0.85));

  // —— 躯干（髋 → 肩的胶囊）——
  line(hip, shoulder, 13, palette.outfit);
  // 前胸亮面 + 背侧暗面
  px.line(P(hip).x + 3, P(hip).y - 1, P(shoulder).x + 3, P(shoulder).y + 3, 3, palette.outfitLight);
  px.line(P(hip).x - 6, P(hip).y - 1, P(shoulder).x - 6, P(shoulder).y + 3, 2, palette.outfitDark);
  // 领口
  px.rect(P(shoulder).x - 3, P(shoulder).y - 2, 7, 3, palette.trim);
  // 腰带：垂直于躯干方向
  const beltA: Point = { x: hip.x - 6, y: hip.y - 1 };
  const beltB: Point = { x: hip.x + 6, y: hip.y - 1 };
  if (pose.lying) {
    px.rect(P(hip).x - 1, P(hip).y - 6, 3, 13, palette.trim);
  } else {
    px.line(P(beltA).x, P(beltA).y, P(beltB).x, P(beltB).y, 2, palette.trim);
  }

  // —— 头：描边圆 → 肤色脸 → 后上方的头发 → 刘海 → 眼睛 ——
  const hp = P(head);
  px.circle(hp.x, hp.y, 8, O);
  px.circle(hp.x, hp.y, 7, palette.skin);
  px.circle(hp.x - 2, hp.y - 2, 7, palette.hair);
  px.rect(hp.x - 7, hp.y - 7, 15, 4, palette.hair);
  // 刘海：额前几绺
  px.rect(hp.x + 2, hp.y - 4, 2, 3, palette.hair);
  px.rect(hp.x + 5, hp.y - 4, 2, 2, palette.hair);
  px.rect(hp.x - 5, hp.y - 6, 3, 2, palette.hairLight);
  px.rect(hp.x + 1, hp.y - 6, 2, 1, palette.hairLight);
  // 后颈的发尾（随帧微摆）
  px.rect(hp.x - 9, hp.y + 1 + (frameIndex % 2), 2, 5, palette.hair);
  // 眼睛（朝向前方）
  if (palette.accessories.includes('eyepatch')) {
    px.rect(hp.x - 6, hp.y - 1, 13, 3, palette.outfitDark);
    px.rect(hp.x - 6, hp.y, 13, 1, 0xf4f0ff);
    px.rect(hp.x + 5, hp.y - 1, 2, 3, palette.outfitDark);
  } else {
    px.rect(hp.x + 2, hp.y, 2, 3, palette.eye);
    px.rect(hp.x + 5, hp.y, 1, 3, palette.eye);
    if (palette.accessories.includes('shoulderpads')) px.glow(hp.x + 4, hp.y + 1, 5, palette.eye, 0.55);
  }
  if (palette.accessories.includes('headband')) {
    px.rect(hp.x - 7, hp.y - 4, 14, 2, palette.trim);
    px.rect(hp.x - 10, hp.y - 3 + (frameIndex % 2), 3, 4, palette.trim);
    px.rect(hp.x - 9, hp.y - 3 + (frameIndex % 2), 1, 2, shade(palette.trim, 1.4));
  }

  // —— 前侧肢体 ——
  line(hipF, kneeF, 5, palette.pants);
  line(kneeF, ankleF, 5, palette.pants);
  px.rect(P(ankleF).x - 2, P(ankleF).y - 1, 7, 3, palette.boots);
  const sleeveF = palette.sleeves === 'long' ? shade(palette.outfit, 0.88) : palette.skin;
  line(shF, elbowF, 4, sleeveF);
  line(elbowF, handF, 4, palette.sleeves === 'long' ? shade(palette.outfit, 0.82) : palette.skin);
  if (palette.accessories.includes('armband')) px.rect(P(elbowF).x - 1, P(elbowF).y - 1, 3, 3, palette.trim);
  dot(handF, 3, palette.skin);

  // —— 肩甲 / 披风 / 腰带飘带 ——
  if (palette.accessories.includes('shoulderpads')) {
    const sp = P(shF);
    px.rect(sp.x - 5, sp.y - 4, 10, 5, O);
    px.rect(sp.x - 4, sp.y - 3, 8, 4, palette.outfitDark);
    px.rect(sp.x - 4, sp.y - 3, 8, 1, shade(palette.outfitDark, 1.5));
  }
  if (palette.accessories.includes('sash') && !pose.lying) {
    const sx = P(hip).x - 5;
    const flutter = frameIndex % 2;
    px.line(sx, P(hip).y, sx - 3 - flutter, P(hip).y + 12, 3, palette.trim);
    px.line(sx - 1, P(hip).y + 1, sx - 4 - flutter, P(hip).y + 11, 1, shade(palette.trim, 1.3));
  }

  // —— 武器（从前手出发；双手握时取两手中点）——
  if (palette.weapon !== 'none') {
    let grip: Point = handF;
    if (pose.grip === 'both') grip = { x: (handF.x + handB.x) / 2, y: (handF.y + handB.y) / 2 };
    drawWeapon(px, P(grip), pose.weapon, palette, frameIndex);
    // 后手补画在武器之上（双手握）
    if (pose.grip === 'both') dot(handB, 3, palette.skin);
  }
}

function drawWeapon(px: Px, grip: Point, angle: number, palette: ActorPalette, frame: number): void {
  const O = 0x14121a;
  const length = WEAPON_LENGTH[palette.weapon];
  const width = WEAPON_WIDTH[palette.weapon];
  if (length <= 0) return;
  const dir: Point = { x: Math.sin(deg(angle)), y: Math.cos(deg(angle)) };
  const tip: Point = { x: grip.x + dir.x * length, y: grip.y + dir.y * length };
  if (palette.weapon === 'claw') {
    for (const spread of [-14, 0, 14]) {
      const end = along(grip, angle + spread, length);
      px.strokedLine(grip.x, grip.y, end.x, end.y, 2, palette.bladeEdge, O);
    }
    return;
  }
  // 刀身：描边 → 刃色 → 刃口高光
  px.line(grip.x, grip.y, tip.x, tip.y, width + 2, O);
  px.line(grip.x, grip.y, tip.x, tip.y, width, palette.blade);
  const nx = -dir.y;
  const ny = dir.x;
  px.line(grip.x + nx * (width / 2), grip.y + ny * (width / 2), tip.x + nx * (width / 2), tip.y + ny * (width / 2), 1, palette.bladeEdge);
  // 剑尖
  px.rect(Math.round(tip.x) - 1, Math.round(tip.y) - 1, 2, 2, palette.bladeEdge);
  // 刀柄 + 护手
  const pommel: Point = { x: grip.x - dir.x * 7, y: grip.y - dir.y * 7 };
  px.strokedLine(grip.x, grip.y, pommel.x, pommel.y, 3, palette.hilt, O);
  px.line(grip.x + nx * 4, grip.y + ny * 4, grip.x - nx * 4, grip.y - ny * 4, 2, palette.hilt);
  // 刀光：沿刃口的抖动光晕（太刀 = 长光剑气；巨剑 = 血气；短剑 = 波动）
  const glowStrength = palette.weapon === 'katana' ? 0.42 : 0.3;
  const glowCount = palette.weapon === 'katana' ? 2 : 1;
  for (let i = 1; i <= glowCount; i++) {
    const t = i / (glowCount + 1);
    px.glow(grip.x + dir.x * length * t + nx * 2, grip.y + dir.y * length * t + ny * 2, 4 + (frame % 2), palette.bladeGlow, glowStrength);
  }
}
