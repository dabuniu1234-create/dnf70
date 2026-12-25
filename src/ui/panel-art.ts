import type { CharacterId } from '../data/characters';
import type { SlotFamily } from '../sim/equipment';
import { el } from './dom';

// Draw at 4× the logical size so curves and fine lines stay crisp at HUD scale.
const icons = {
  weapon: ['M14 13l6-6 1-4-4 1-6 6 M5 18l4-4 2 2-4 4H5z M8 11l5 5 2-2-5-5z', 'M12 11l6-6'],
  top: ['M9 4 3 8l2 5 3-1v8h8v-8l3 1 2-5-6-4c-.5 3-5.5 3-6 0z', 'M9 11l3 2 3-2 M12 13v4'],
  shoulder: ['M4 10c2-6 7-8 13-6l3 5-2 7-6 4-2-6-6 1z', 'M4 10l6-1 2 3 8-3 M12 16l5-3'],
  bottom: ['M7 4h10l2 16h-5l-2-9-2 9H5z', 'M7 7h10 M7 11l3-1 M14 10l3 1'],
  shoes: ['M7 4h7v7l2 2 5 2v5H4v-5l3-3z', 'M4 17h17 M8 8h5 M8 11h5'],
  belt: ['M3 9h18v6H3z M9 8h6v8H9z', 'M11 11h2v2h-2z M5 12h2 M17 12h2'],
  necklace: ['M5 4c0 7 2.5 11 7 13 4.5-2 7-6 7-13 M12 13l4 4-4 4-4-4z', 'M12 16v2'],
  bracelet: ['M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0z', 'M7 8l3 2 M14 10l3-2 M9 17h6'],
  ring: ['M17 14a5 5 0 1 1-10 0 5 5 0 1 1 10 0z M8 6l4-3 4 3-4 5z', 'M12 4v5'],
  support: ['M5 4h14v16l-3-2-4 2-4-2-3 2z', 'M12 7l1.5 3 3.5.5-2.5 2.5.5 3.5-3-1.6-3 1.6.5-3.5L7 10.5l3.5-.5z'],
  stone: ['M12 3l8 6v7l-8 5-8-5V9z', 'M4 9l8 3 8-3 M12 12v9 M8 6l4 6 4-6'],
  title: ['M3 6l5 4 4-6 4 6 5-4-2 11H5z M6 20h12', 'M10 14h4 M12 12v4'],
  crystal: ['M3 12l4-6 5 4v7l-5 3-4-3z M12 10l4-6 5 4v8l-5 4-4-3', 'M3 12l4 2 5-4 M7 14v6 M12 10l4 2 5-4 M16 12v8'],
  ore: ['M4 16l2-7 4-1 4-4 5 4 2 8-5 4H8z', 'M6 9l4 4 4-9 M10 13l6 7 M10 13l9-5'],
} satisfies Record<SlotFamily | 'crystal' | 'ore', readonly [string, string]>;

type Icon = keyof typeof icons;

const EQUIP_ICON_FILES: Partial<Record<Icon, string>> = {
  weapon: 'weapon',
  shoulder: 'helmet',
  top: 'top',
  belt: 'belt',
  bottom: 'bottom',
  shoes: 'shoes',
  necklace: 'necklace',
  bracelet: 'bracelet',
  ring: 'ring',
};

export function panelIcon(kind: Icon, tone = 0xe7c58b): HTMLElement {
  const file = EQUIP_ICON_FILES[kind];
  if (file) {
    const img = el('img', 'panel-icon panel-icon-img');
    img.src = `./assets/ui/equip/${file}.png`;
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.setAttribute('aria-hidden', 'true');
    return img;
  }
  const node = el('canvas', 'panel-icon');
  node.width = 96;
  node.height = 96;
  node.setAttribute('aria-hidden', 'true');
  const ctx = node.getContext('2d');
  if (!ctx) return node;
  const [outline, detail] = icons[kind];
  const silhouette = new Path2D(outline);
  const highlights = new Path2D(detail);
  const color = '#' + tone.toString(16).padStart(6, '0');
  ctx.scale(4, 4);
  const fill = ctx.createLinearGradient(0, 0, 0, 24);
  fill.addColorStop(0, color + '66');
  fill.addColorStop(1, color + '22');
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = fill;
  ctx.fill(silhouette);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.stroke(silhouette);
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 1.15;
  ctx.stroke(highlights);
  return node;
}

// Source rectangles refer to the idle frame in the existing character sheets.
const art: Readonly<Record<string, readonly [string, readonly [number, number, number, number], readonly [number, number, number, number]]>> = {
  sword: ['portraits/sword.webp', [0, 0, 512, 600], [198, 25, 120, 120]],
  'sword-female': ['portraits/sword-female.webp', [0, 0, 512, 600], [182, 10, 120, 120]],
  gun: ['portraits/gun.webp', [0, 0, 512, 600], [218, 76, 120, 120]],
  'gun-male': ['portraits/gun-male.webp', [0, 0, 512, 600], [207, 14, 120, 120]],
  mage: ['portraits/mage.webp', [0, 0, 512, 600], [218, 91, 120, 120]],
  'mage-male': ['portraits/mage-male.webp', [0, 0, 512, 600], [210, 52, 120, 120]],
  fighter: ['portraits/fighter.webp', [0, 0, 512, 600], [202, 91, 120, 120]],
  'fighter-female': ['portraits/fighter-female.webp', [0, 0, 512, 600], [205, 80, 120, 120]],
  priest: ['portraits/priest.webp', [0, 0, 512, 600], [213, 130, 120, 120]],
  'priest-female': ['portraits/priest-female.webp', [0, 0, 512, 600], [195, 0, 120, 120]],
  swordmaster: ['swordmaster-c.png', [56, 4, 102, 134], [78, 19, 35, 35]],
  berserker: ['berserker-idle.png', [92, 48, 194, 224], [176, 54, 68, 68]],
  asura: ['asura-idle.png', [83, 38, 220, 236], [169, 51, 68, 68]],
  'soul-bender': ['soul-bender-idle.png', [96, 44, 196, 228], [160, 52, 68, 68]],
  ghostblade: ['ghostblade-idle.png', [96, 44, 196, 228], [160, 52, 68, 68]],
  launcher: ['launcher-idle.png', [92, 44, 204, 228], [160, 52, 68, 68]],
  elementalist: ['elementalist-idle.png', [96, 48, 192, 224], [160, 54, 68, 68]],
};

export function characterArt(id: CharacterId | string, portrait = false): HTMLCanvasElement {
  const [file, body, head] = art[id] ?? art.sword!;
  const [x, y, width, height] = portrait ? head : body;
  const canvas = el('canvas', 'character-art');
  canvas.width = width;
  canvas.height = height;
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('2d');
  const image = new Image();
  image.onload = () => context?.drawImage(image, x, y, width, height, 0, 0, width, height);
  image.src = `./assets/actors/${file}`;
  return canvas;
}

/** 裁剪城镇 NPC 4 帧精灵表（512×144）首帧用于对话立绘展示（2× 高清平滑缓冲） */
export function npcArt(npcId: string): HTMLCanvasElement {
  const canvas = el('canvas', 'npcdlg-portrait-canvas');
  canvas.width = 256;
  canvas.height = 288;
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('2d');
  const image = new Image();
  image.onload = () => {
    if (!context) return;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.clearRect(0, 0, 256, 288);
    context.drawImage(image, 0, 0, 128, 144, 0, 0, 256, 288);
  };
  image.src = `./assets/actors/npc-${npcId}.png`;
  return canvas;
}
