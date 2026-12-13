import type Phaser from 'phaser';
import type { RoomExit } from '../../sim/dungeon-layout';

const BASE = 'room-gate';
const ARROW = 'room-gate-arrow';

export function queueRoomGate(scene: Phaser.Scene): void {
  for (const key of [BASE, ARROW]) {
    if (!scene.textures.exists(key)) scene.load.image(key, './assets/ui/' + key + '.png');
  }
}

/** 原画 200 × 248，底座中心 (100, 201)。光带背面与正面分开绘制。 */
export class RoomGate {
  private readonly root: Phaser.GameObjects.Container;
  private readonly arrow: Phaser.GameObjects.Image;
  private readonly light: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene, readonly exit: RoomExit) {
    const body = scene.add.image(0, 0, BASE).setDisplaySize(200, 248).setOrigin(.5, 201 / 248);
    // 围绕箭头本身的中心旋转，门框和底座始终直立。
    this.arrow = scene.add.image(0, -96, ARROW).setDisplaySize(200, 248).setOrigin(.5, 105 / 248)
      .setAngle(exit.direction === 'right' ? 0 : exit.direction === 'up' ? -90 : 90);
    if (exit.target !== undefined && exit.color) this.arrow.setTintFill(exit.color);
    this.light = scene.add.graphics();
    this.root = scene.add.container(exit.x, 0, [body, this.light, this.arrow]).setScale(.69).setDepth(exit.y - 1);
  }

  sync(groundY: number, tick: number): void {
    this.root.y = groundY + this.exit.y;
    const pulse = Math.sin(tick * .065) * 5;
    if (this.exit.direction === 'right') this.arrow.x = pulse;
    else this.arrow.y = (this.exit.direction === 'up' ? -96 : -114) + pulse;
    const g = this.light.clear();
    for (let ring = 0; ring < 2; ring++) {
      const y = -48 + ring * 28 + 3 * Math.sin(tick * .042 + ring);
      const phase = tick * .045 + ring * Math.PI;
      for (let i = 0; i < 48; i++) {
        const a = i * Math.PI / 24;
        const b = (i + 1) * Math.PI / 24;
        const front = i < 24;
        const brightness = .5 + .5 * Math.cos(a - phase);
        const x1 = 69 * Math.cos(a);
        const x2 = 69 * Math.cos(b);
        const y1 = y - .23 * x1 + 14 * Math.sin(a);
        const y2 = y - .23 * x2 + 14 * Math.sin(b);
        if (front) g.lineStyle(6, 0xbe58ff, .2).lineBetween(x1, y1, x2, y2);
        g.lineStyle(front ? 2.6 : 1.4, 0xffecff, (front ? .65 : .2) + .35 * brightness)
          .lineBetween(x1, y1, x2, y2);
      }
      const x = 69 * Math.cos(phase);
      g.fillStyle(0xffffff, .95).fillCircle(x, y - .23 * x + 14 * Math.sin(phase), 3);
    }
    for (let i = 0; i < 16; i++) {
      const t = ((tick + i * 31) % 110) / 110;
      const x = (i * 47) % 103 - 51 + Math.sin(i + t * 5) * 4;
      g.fillStyle(0xfffaff, Math.sin(t * Math.PI)).fillCircle(x, -155 * t, 1 + i % 3 * .5);
    }
  }

  destroy(): void {
    this.root.destroy();
  }
}
