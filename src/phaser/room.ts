/**
 * 灰盒房间视图：负责把房间画在正确的位置并随视口重排。
 * 地面带贴在视口下方，留出后墙高度；小视口（iframe 手机预设）也能完整放下地面带。
 */

import Phaser from 'phaser';
import { DEFAULT_ROOM, drawRoom, type RoomSpec } from './greybox';

export class RoomView {
  readonly graphics: Phaser.GameObjects.Graphics;
  readonly spec: RoomSpec;

  constructor(
    private readonly scene: Phaser.Scene,
    spec: RoomSpec = DEFAULT_ROOM,
  ) {
    this.spec = spec;
    this.graphics = scene.add.graphics().setDepth(-1000);
    this.layout();
  }

  /** 地面后缘（y=0）在屏幕上的 y */
  get groundY(): number {
    const height = this.scene.scale.height;
    const front = this.spec.depth + 60;
    const wall = this.spec.wallHeight;
    return Math.round(Math.max(wall * 0.6, Math.min(height * 0.72, height - front - 12)));
  }

  layout(): void {
    this.graphics.setPosition(0, this.groundY);
    drawRoom(this.graphics, this.spec);
  }

  destroy(): void {
    this.graphics.destroy();
  }
}
