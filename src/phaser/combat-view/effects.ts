/**
 * 战斗特效视图：订阅规则层事件播放飘字、攻击弧光、镜头震动、投射物与区域。
 * 只读事件与世界里的投射物 / 区域位置，不碰规则状态。
 */

import Phaser from 'phaser';
import type { SimEventBus, SimEvents } from '../../sim/events';
import type { CombatWorld } from '../../sim/combat/combat';
import { SLOT_KEYS } from '../../sim/combat/skills';

export interface EffectHooks {
  onHit(targetId: number): void;
  onDied(id: number, kind: string): void;
}

export class CombatEffects {
  private readonly unsub: (() => void)[] = [];
  private readonly projectiles = new Map<number, Phaser.GameObjects.Graphics>();
  private readonly areas = new Map<number, Phaser.GameObjects.Graphics>();
  private readonly slashes: Phaser.GameObjects.Graphics[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly groundY: () => number,
    events: SimEventBus,
    hooks: EffectHooks,
  ) {
    this.unsub.push(
      events.on('combat:hit', (hit) => {
        hooks.onHit(hit.targetId);
        this.damageText(hit);
        const camera = this.scene.cameras.main;
        camera.shake(60, hit.crit ? 0.003 : 0.0015);
      }),
    );
    this.unsub.push(events.on('entity:died', (died) => hooks.onDied(died.id, died.kind)));
    this.unsub.push(
      events.on('projectile:spawn', (spawn) => {
        const g = this.scene.add.graphics().setDepth(Math.round(spawn.y) + 0.9);
        g.lineStyle(3, 0xffffff, 0.9).beginPath().arc(0, 0, spawn.radius, -Math.PI / 2.2, Math.PI / 2.2, spawn.vx < 0).strokePath();
        g.lineStyle(1, 0xd4b46a, 0.8).beginPath().arc(0, 0, spawn.radius + 4, -Math.PI / 3, Math.PI / 3, spawn.vx < 0).strokePath();
        this.projectiles.set(spawn.id, g);
      }),
    );
    this.unsub.push(
      events.on('projectile:end', (end) => {
        const g = this.projectiles.get(end.id);
        if (!g) return;
        this.projectiles.delete(end.id);
        this.scene.tweens.add({ targets: g, alpha: 0, scaleX: 1.6, scaleY: 1.6, duration: 120, onComplete: () => g.destroy() });
      }),
    );
    this.unsub.push(
      events.on('area:spawn', (spawn) => {
        const g = this.scene.add.graphics().setDepth(spawn.y - 0.25);
        g.lineStyle(2, 0x9ad7ff, 0.7).strokeCircle(0, 0, spawn.radius);
        g.lineStyle(1, 0x9ad7ff, 0.35).strokeCircle(0, 0, spawn.radius * 0.7);
        this.areas.set(spawn.id, g);
      }),
    );
    this.unsub.push(
      events.on('area:end', (end) => {
        const g = this.areas.get(end.id);
        if (!g) return;
        this.areas.delete(end.id);
        this.scene.tweens.add({ targets: g, alpha: 0, duration: 200, onComplete: () => g.destroy() });
      }),
    );
  }

  /** 攻击弧光（每次施放起手时由场景调用） */
  slash(x: number, y: number, z: number, facing: 1 | -1, reach: number, color = 0xffffff): void {
    const g = this.scene.add.graphics().setPosition(x, this.groundY() + y - z - 34).setDepth(Math.round(y) + 0.75);
    const base = facing === 1 ? -Math.PI / 3 : (2 * Math.PI) / 3;
    g.lineStyle(3, color, 0.9).beginPath().arc(0, 0, Math.max(24, reach * 0.6), base, base + Math.PI / 3).strokePath();
    this.scene.tweens.add({ targets: g, alpha: 0, duration: 160, onComplete: () => g.destroy() });
    this.slashes.push(g);
  }

  /** 每帧：把投射物 / 区域图形摆到规则层位置 */
  sync(world: CombatWorld): void {
    const gy = this.groundY();
    for (const projectile of world.projectiles) {
      const g = this.projectiles.get(projectile.id);
      if (!g) continue;
      g.setPosition(projectile.pos.x, gy + projectile.pos.y - projectile.pos.z);
    }
    for (const area of world.areas) {
      const g = this.areas.get(area.id);
      if (!g) continue;
      g.setPosition(area.pos.x, gy + area.pos.y);
      g.setAlpha(0.5 + 0.3 * Math.sin(world.tick * 0.3));
    }
  }

  private damageText(hit: SimEvents['combat:hit']): void {
    const crit = hit.crit;
    const style: Phaser.Types.GameObjects.Text.TextStyle = {
      fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: crit ? '22px' : '16px',
      fontStyle: crit ? 'bold' : 'normal',
      color: crit ? '#ffd27a' : '#ffffff',
      stroke: '#000000',
      strokeThickness: 3,
    };
    const text = this.scene.add
      .text(hit.x, this.groundY() + hit.y - hit.z - 6, crit ? `${hit.damage.toLocaleString('en-US')}!` : hit.damage.toLocaleString('en-US'), style)
      .setOrigin(0.5, 1)
      .setDepth(10000);
    const drift = hit.attackerId < hit.targetId ? 1 : -1;
    this.scene.tweens.add({
      targets: text,
      y: text.y - (crit ? 56 : 40),
      x: text.x + drift * 12,
      alpha: 0,
      duration: crit ? 800 : 600,
      ease: 'Cubic.easeOut',
      onComplete: () => text.destroy(),
    });
  }

  destroy(): void {
    for (const unsubscribe of this.unsub) unsubscribe();
    for (const g of this.projectiles.values()) g.destroy();
    for (const g of this.areas.values()) g.destroy();
    for (const g of this.slashes) g.destroy();
    this.projectiles.clear();
    this.areas.clear();
    this.slashes.length = 0;
  }
}

export { SLOT_KEYS };
