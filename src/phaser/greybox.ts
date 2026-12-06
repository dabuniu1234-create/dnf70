/**
 * 灰盒渲染工具：用 Graphics 画房间 / 角色 / 木桩 / 影子。
 *
 * 一期全部是代码绘制的占位（不使用任何 DNF 官方素材）。
 * 坐标约定见 docs/architecture.md：x 横向、y 纵深（0 后 → 前）、z 高度；screenY = y - z。
 * 所有角色图形都以「脚底中心」为原点 (0, 0) 绘制，便于按 2.5D 投影摆放。
 */

import Phaser from 'phaser';
import { DEFAULT_BOUNDS, ROOM, type Bounds } from '../sim/player';
import type { GreyboxPalette } from '../data/characters';

export const GREY = {
  bg: 0x0b0d12,
  wall: 0x171b24,
  wallTop: 0x232936,
  wallTrim: 0x2f3745,
  floor: 0x232833,
  floorLine: 0x2c3240,
  floorEdge: 0x3a4252,
  apron: 0x10131a,
  bounds: 0xd4b46a,
  shadow: 0x000000,
  dummy: 0xb08968,
  dummyDark: 0x5c4033,
} as const;

export interface RoomSpec {
  width: number;
  depth: number;
  wallHeight: number;
  bounds: Bounds;
}

export const DEFAULT_ROOM: RoomSpec = {
  width: ROOM.width,
  depth: ROOM.depth,
  wallHeight: ROOM.wallHeight,
  bounds: DEFAULT_BOUNDS,
};

export interface ActorLook {
  width: number;
  height: number;
  body: number;
  dark: number;
  accent: number;
}

export function actorLookFrom(palette: GreyboxPalette, width = 32, height = 64): ActorLook {
  return { width, height, body: palette.body, dark: palette.dark, accent: palette.accent };
}

/** 房间外沿向左右 / 前方多画的边距 */
const ROOM_MARGIN = 80;

/** 画房间：后墙 + 地面带（含网格）+ 可活动范围虚线框 + 前沿。原点在地面后缘（y=0）的左端。 */
export function drawRoom(g: Phaser.GameObjects.Graphics, spec: RoomSpec, palette: Partial<typeof GREY> = {}): void {
  const color = { ...GREY, ...palette };
  const left = -ROOM_MARGIN;
  const width = spec.width + ROOM_MARGIN * 2;
  g.clear();

  // 后墙
  g.fillStyle(color.wall).fillRect(left, -spec.wallHeight, width, spec.wallHeight);
  // 墙脚线
  g.fillStyle(color.wallTrim).fillRect(left, -6, width, 6);
  // 墙面砖缝（稀疏，灰盒）
  g.lineStyle(1, color.wallTop, 0.6);
  for (let x = left + 40; x < left + width; x += 80) g.lineBetween(x, -spec.wallHeight, x, -6);
  g.lineBetween(left, -spec.wallHeight * 0.55, left + width, -spec.wallHeight * 0.55);

  // 地面带
  g.fillStyle(color.floor).fillRect(left, 0, width, spec.depth);
  // 前方裙边（不可走）
  g.fillStyle(color.apron).fillRect(left, spec.depth, width, ROOM_MARGIN);

  // 网格
  g.lineStyle(1, color.floorLine, 0.8);
  for (let y = 35; y < spec.depth; y += 35) g.lineBetween(left, y, left + width, y);
  for (let x = 0; x <= spec.width; x += 100) g.lineBetween(x, 0, x, spec.depth);

  // 可活动范围
  strokeDashedRect(g, spec.bounds.minX, spec.bounds.minY, spec.bounds.maxX - spec.bounds.minX, spec.bounds.maxY - spec.bounds.minY, color.bounds, 0.25, 14, 10);

  // 前沿
  g.lineStyle(2, color.floorEdge, 1).lineBetween(left, spec.depth, left + width, spec.depth);
}

/** 椭圆影子，原点在中心 */
export function drawShadow(g: Phaser.GameObjects.Graphics, radiusX: number, radiusY: number, alpha = 0.35): void {
  g.clear();
  g.fillStyle(GREY.shadow, alpha).fillEllipse(0, 0, radiusX * 2, radiusY * 2);
}

/**
 * 画人形方块：脚底在 (0,0)，头在 -height 附近。
 * 头 / 躯干 / 腿三块 + 腰带强调色 + 朝向侧的「武器」短线。
 */
export function drawActor(g: Phaser.GameObjects.Graphics, look: ActorLook, facing: 1 | -1): void {
  g.clear();
  const { width: w, height: h } = look;
  // 腿
  g.fillStyle(look.dark).fillRect(-w * 0.45, -h * 0.4, w * 0.38, h * 0.4).fillRect(w * 0.07, -h * 0.4, w * 0.38, h * 0.4);
  // 躯干
  g.fillStyle(look.body).fillRect(-w * 0.5, -h * 0.84, w, h * 0.45);
  // 腰带
  g.fillStyle(look.accent).fillRect(-w * 0.5, -h * 0.44, w, 3);
  // 肩线
  g.fillStyle(look.dark).fillRect(-w * 0.5, -h * 0.84, w, 4);
  // 头
  g.fillStyle(look.body).fillCircle(0, -h * 0.93, w * 0.28);
  // 眼睛（朝向侧两个点）
  g.fillStyle(GREY.bg).fillCircle(facing * w * 0.08, -h * 0.95, 1.6).fillCircle(facing * w * 0.22, -h * 0.94, 1.6);
  // 武器：从肩向前下方的短线
  g.lineStyle(3, look.accent, 1).lineBetween(facing * w * 0.35, -h * 0.72, facing * (w * 0.35 + 16), -h * 0.5);
}

/** 木桩：脚底在 (0,0)。flash = 受击白闪 */
export function drawDummy(g: Phaser.GameObjects.Graphics, width = 36, height = 56, flash = false): void {
  g.clear();
  const body = flash ? 0xffffff : GREY.dummy;
  const dark = flash ? 0xf2f2f2 : GREY.dummyDark;
  g.fillStyle(dark).fillRect(-width * 0.5, -8, width, 8);
  g.fillStyle(body).fillRect(-width * 0.3, -height, width * 0.6, height - 8);
  g.fillStyle(dark).fillRect(-width * 0.55, -height * 0.72, width * 1.1, 6);
  g.fillStyle(flash ? 0xffffff : 0xe8d9b8).fillCircle(0, -height * 0.98, width * 0.26);
}

function strokeDashedRect(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, color: number, alpha: number, dash: number, gap: number): void {
  g.lineStyle(1, color, alpha);
  dashedLine(g, x, y, x + w, y, dash, gap);
  dashedLine(g, x, y + h, x + w, y + h, dash, gap);
  dashedLine(g, x, y, x, y + h, dash, gap);
  dashedLine(g, x + w, y, x + w, y + h, dash, gap);
}

function dashedLine(g: Phaser.GameObjects.Graphics, x1: number, y1: number, x2: number, y2: number, dash: number, gap: number): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  if (length <= 0) return;
  const ux = dx / length;
  const uy = dy / length;
  let t = 0;
  while (t < length) {
    const end = Math.min(length, t + dash);
    g.lineBetween(x1 + ux * t, y1 + uy * t, x1 + ux * end, y1 + uy * end);
    t = end + gap;
  }
}
