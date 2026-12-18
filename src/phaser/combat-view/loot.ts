import type Phaser from 'phaser';
import { EQUIPMENT_REGISTRY } from '../../data/equipment';
import { equipmentFrame, EQUIPMENT_ART_BASE, itemIconFor, POTION_ICONS } from '../../data/icons';

import type { GroundDrop } from '../../sim/loot';
import { RARITY_ORDER, type Rarity } from '../../sim/equipment';

export const equipmentAtlas = EQUIPMENT_ART_BASE + 'atlas.webp';
const atlas = equipmentAtlas;
const colors: Record<Rarity, string> = {
  white: '#f3f6ff', blue: '#6bbaff', purple: '#cd93ff', inherit: '#7bf3dc',
  brave: '#ff7373', pink: '#ff89d6', ss: '#ffdf53',
};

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

function epic(drop: GroundDrop): boolean {
  return drop.kind === 'equipment' && drop.rarity === 'ss';
}

function beam(scene: Phaser.Scene): Phaser.GameObjects.Graphics {
  const light = scene.add.graphics().setDepth(510);
  for (const width of [48, 28, 12, 4]) {
    light.fillStyle(width < 10 ? 0xfffddd : 0xffbc19, 2.6 / width);
    light.fillTriangle(-width, -148, width, -148, 0, 0);
    light.fillRect(-width / 2, -135, width, 135);
    light.fillEllipse(0, 0, width * 2, width / 2);
  }
  light.lineStyle(2, 0xffea84, .9).strokeEllipse(0, 0, 56, 13);
  for (let i = 0; i < 11; i++) {
    const x = (i * 17) % 50 - 25;
    const y = -12 - i * 12;
    light.fillStyle(0xfff7ad, .95).fillRect(x - 3, y, 7, 1).fillRect(x, y - 4, 1, 9);
  }
  return light;
}

interface Entry {
  drop: GroundDrop;
  tag: Phaser.GameObjects.Container;
  light?: Phaser.GameObjects.Graphics;
}

/** 地面锚点跟随抛物线，名牌以稀有度优先错开，拾取范围仍由规则层决定。 */
export class LootView {
  private readonly entries: Entry[] = [];
  private readonly flashes = new Set<Phaser.GameObjects.Graphics>();

  private preview?: { id: number; close: () => void };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly inspect: (itemId: string, x: number, y: number) => (() => void) | undefined,
  ) {}

  hidePreview(): void {
    this.preview?.close();
    this.preview = undefined;
  }

  add(drop: GroundDrop): void {
    const scene = this.scene;
    const { text, color, gold } = lootCaption(drop);
    const equipment = drop.kind === 'equipment';
    const label = scene.add.text(0, 0, text, {
      resolution: Math.max(2, scene.cameras.main.zoom),
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '11px', fontStyle: 'normal',
      color, shadow: { offsetX: 0, offsetY: 1, color: '#090c1d', blur: 2, fill: true },
    }).setOrigin(.5);
    const size = equipment ? 36 : gold ? 16 : 14;
    const gap = equipment ? 2 : 4;
    const width = equipment ? Math.max(label.width, size) : size + gap + label.width;
    const height = equipment ? label.height + gap + size : Math.max(size, label.height);
    const tag = scene.add.container().setSize(width, height).setDepth(540 + RARITY_ORDER.indexOf(drop.rarity));
    const itemId = drop.itemId;
    if (equipment && itemId) {
      tag.setInteractive({ useHandCursor: true });
      tag.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        if (!tag.visible || drop.collected) return;
        this.hidePreview();
        const rect = scene.scale.canvasBounds;
        const close = this.inspect(itemId, rect.left + pointer.x * rect.width / scene.scale.width,
          rect.top + pointer.y * rect.height / scene.scale.height);
        if (close) this.preview = { id: drop.id, close };
      });
    }
    const iconX = equipment ? 0 : (size - width) / 2;
    const iconY = equipment ? (height - size) / 2 : 0;
    if (equipment && drop.rarity === 'pink') {
      const aura = scene.add.graphics();
      for (const radius of [29, 22, 15, 9]) {
        aura.fillStyle(0xff69ce, .14).fillEllipse(0, height / 2 - 2, radius * 2, radius * .4);
      }
      tag.add(aura);
    }
    const frame = equipmentFrame(itemId);
    const key = frame === undefined ? texture(drop) : atlas;
    if (scene.textures.exists(key)) tag.add(scene.add.image(iconX, iconY, key, frame).setDisplaySize(size, size));
    tag.add(label.setPosition(equipment ? 0 : (size + gap) / 2, equipment ? (label.height - height) / 2 : 0));
    this.entries.push({ drop, tag, light: epic(drop) ? beam(scene) : undefined });
    this.entries.sort((a, b) => b.tag.depth - a.tag.depth);
  }

  sync(groundY: number): void {
    const view = this.scene.cameras.main.worldView;
    const visible: Phaser.GameObjects.Container[] = [];
    for (const { drop, tag, light } of this.entries) {
      const x = drop.x;
      const y = groundY + drop.y - drop.z;
      tag.setVisible(x >= view.left && x <= view.right);
      light?.setVisible(tag.visible);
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
        light?.setVisible(false);
      } else {
        if (light) {
          const pulse = Math.sin(drop.ageTicks * .12);
          light.setPosition(tag.x, tag.y + tag.height / 2).setAlpha(.83 + pulse * .16).setScale(1, 1 + pulse * .07);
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
    const light = entry.light;
    if (light) {
      this.flashes.add(light);
      light.setPosition(x, y);
      this.scene.tweens.add({
        targets: light, scaleX: 1.6, scaleY: 1.5, alpha: 0, duration: 650,
        onComplete: () => { this.flashes.delete(light); light.destroy(); },
      });
    }
  }

  clear(): void {
    this.hidePreview();
    for (const { tag, light } of this.entries) {
      tag.destroy();
      light?.destroy();
    }
    this.entries.length = 0;
    for (const light of this.flashes) {
      this.scene.tweens.killTweensOf(light);
      light.destroy();
    }
    this.flashes.clear();
  }
}
