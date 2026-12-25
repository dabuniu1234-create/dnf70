/**
 * 枪炮师（狂暴者 → 毁灭者）全高清透明 PNG 美术特效编排器（零简陋 Canvas 涂鸦版）。
 *
 * 严格遵循 docs/design/70/vfx-gold-standard.md 与 AGENTS.md §4：
 * - 全部技能特效由 public/assets/fx/ln_*.png 高清透明 PNG 驱动；
 * - 地面瞄准环 / 卫星定位环 / 潜能光环一律采用「外层 Container(scaleY=0.42) + 内层正圆 Image 自转」防翘起结构；
 * - 一觉「卫星射线」/ 二觉「毁灭射线」Cut-in（cutin_launcher.png）统一置于左下角血球上方安全区（x≈14.5%），绝不遮挡中央战斗视野；
 * - 轨道追踪、反坦克穿甲弹飞行/贴附、X-1 压缩量子炮引力黑洞、延迟爆破严格由 LauncherProfile 规则快照 1:1 驱动。
 */

import Phaser from 'phaser';
import { LAUNCHER_NUMBERS, LN } from '../../data/characters/launcher';
import type { CombatWorld } from '../../sim/combat/combat';
import type { LauncherCombatWorld, LauncherFxEvent, LauncherProfile } from '../../sim/skills/launcher';
import { shakeCamera } from '../screen-shake';

export const LN_HD_FX_NAMES = [
  'ln_muzzle_blast',
  'ln_gatling_stream',
  'ln_flame_cone',
  'ln_antitank_shell',
  'ln_explosion_boom',
  'ln_laser_beam',
  'ln_stinger_missile',
  'ln_quantum_marker',
  'ln_quantum_bomb',
  'ln_quantum_nuke',
  'ln_x1_vortex',
  'ln_x1_blast',
  'ln_satellite_ring',
  'ln_satellite_pillar',
  'ln_buster_beam',
  'ln_miracle_aura',
] as const;

export type LauncherHdFxName = (typeof LN_HD_FX_NAMES)[number];

export function lnHdFxKey(name: LauncherHdFxName): string {
  return `lnhd:${name}`;
}

export function lnHdFxPath(name: LauncherHdFxName): string {
  return `./assets/fx/${name}.png`;
}

export const CUTIN_LAUNCHER_KEY = 'fx:cutin_launcher';
export const CUTIN_LAUNCHER_PATH = './assets/fx/cutin_launcher.png';

interface GroundRing {
  container: Phaser.GameObjects.Container;
  disc: Phaser.GameObjects.Image;
}

interface PersistentLauncherVisuals {
  miracleRing?: GroundRing;
  shellSprites: Map<number, Phaser.GameObjects.Image>;
  zoneVisuals: Map<number, { ring?: GroundRing; pillar?: Phaser.GameObjects.Image; vortex?: Phaser.GameObjects.Image }>;
  lastFxSeq: number;
}

export class LauncherFxController {
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  private readonly transients = new Set<Phaser.GameObjects.GameObject>();
  private readonly visuals = new Map<number, PersistentLauncherVisuals>();
  private lastShakeAt = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly groundY: () => number,
  ) {}

  private screenY(y: number, z = 0): number {
    return this.groundY() + y - z;
  }

  private hasTex(key: string): boolean {
    return this.scene.textures?.exists(key) ?? false;
  }

  private after(delayMs: number, fn: () => void): void {
    if (!this.scene.sys?.isActive()) return;
    if (delayMs <= 0) {
      fn();
      return;
    }
    const t = this.scene.time.delayedCall(delayMs, () => {
      this.timers.delete(t);
      if (this.scene.sys?.isActive()) fn();
    });
    this.timers.add(t);
  }

  private shake(durationMs: number, intensity: number): void {
    const now = this.scene.time?.now ?? 0;
    if (now - this.lastShakeAt < 240) return;
    this.lastShakeAt = now;
    shakeCamera(this.scene, durationMs, intensity);
  }

  private createGroundRing(name: LauncherHdFxName, x: number, y: number, scale = 1, blendAdd = true): GroundRing | undefined {
    const key = lnHdFxKey(name);
    if (!this.hasTex(key)) return undefined;
    const disc = this.scene.add.image(0, 0, key);
    disc.setScale(scale);
    if (blendAdd) disc.setBlendMode(Phaser.BlendModes.ADD);
    const container = this.scene.add.container(x, y, [disc]);
    container.setScale(1, 0.42);
    return { container, disc };
  }

  private spawnImg(
    name: LauncherHdFxName,
    x: number,
    y: number,
    depth: number,
    opts: {
      scaleX?: number;
      scaleY?: number;
      targetScaleX?: number;
      targetScaleY?: number;
      alpha?: number;
      targetAlpha?: number;
      angle?: number;
      originX?: number;
      originY?: number;
      durationMs?: number;
      blendAdd?: boolean;
      flipX?: boolean;
      ease?: string;
    } = {},
  ): Phaser.GameObjects.Image | undefined {
    const key = lnHdFxKey(name);
    if (!this.hasTex(key)) return undefined;
    const img = this.scene.add.image(x, y, key);
    img.setDepth(depth);
    img.setOrigin(opts.originX ?? 0.5, opts.originY ?? 0.5);
    if (opts.flipX) img.setFlipX(true);
    if (opts.angle !== undefined) img.setAngle(opts.angle);
    if (opts.blendAdd !== false) img.setBlendMode(Phaser.BlendModes.ADD);
    img.setScale(opts.scaleX ?? 1, opts.scaleY ?? opts.scaleX ?? 1);
    img.setAlpha(opts.alpha ?? 1);
    this.transients.add(img);

    const dur = opts.durationMs ?? 320;
    this.scene.tweens.add({
      targets: img,
      scaleX: opts.targetScaleX ?? opts.scaleX ?? 1,
      scaleY: opts.targetScaleY ?? opts.scaleY ?? opts.targetScaleX ?? opts.scaleX ?? 1,
      alpha: opts.targetAlpha ?? 0,
      duration: dur,
      ease: opts.ease ?? 'Cubic.easeOut',
      onComplete: () => {
        this.transients.delete(img);
        img.destroy();
      },
    });
    return img;
  }

  /** 觉醒立绘 Cut-in：严格置于左下角血球正上方安全区（x ≈ 14.5%），不遮挡中央主战斗视野 */
  private playAwakeningCutin(label: string): void {
    if (!this.hasTex(CUTIN_LAUNCHER_KEY)) return;
    const cam = this.scene.cameras.main;
    const cx = Math.round(cam.width * 0.145);
    const cy = Math.round(cam.height - 185);
    const img = this.scene.add.image(cx - 40, cy, CUTIN_LAUNCHER_KEY);
    img.setScrollFactor(0);
    img.setDepth(920);
    img.setScale(0.68);
    img.setAlpha(0);
    this.transients.add(img);

    this.scene.tweens.add({
      targets: img,
      x: cx,
      alpha: 0.96,
      duration: 180,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.after(950, () => {
          if (!img.scene) return;
          this.scene.tweens.add({
            targets: img,
            x: cx - 30,
            alpha: 0,
            duration: 240,
            ease: 'Cubic.easeIn',
            onComplete: () => {
              this.transients.delete(img);
              img.destroy();
            },
          });
        });
      },
    });

    const txt = this.scene.add.text(cx, cy + 92, label, {
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffd97d',
      stroke: '#1b140d',
      strokeThickness: 4,
    });
    txt.setOrigin(0.5);
    txt.setScrollFactor(0);
    txt.setDepth(921);
    txt.setAlpha(0);
    this.transients.add(txt);
    this.scene.tweens.add({
      targets: txt,
      alpha: 1,
      duration: 180,
      onComplete: () => {
        this.after(950, () => {
          if (!txt.scene) return;
          this.scene.tweens.add({
            targets: txt,
            alpha: 0,
            duration: 240,
            onComplete: () => {
              this.transients.delete(txt);
              txt.destroy();
            },
          });
        });
      },
    });
  }

  private getOrCreateVisuals(entityId: number): PersistentLauncherVisuals {
    let v = this.visuals.get(entityId);
    if (!v) {
      v = { shellSprites: new Map(), zoneVisuals: new Map(), lastFxSeq: 0 };
      this.visuals.set(entityId, v);
    }
    return v;
  }

  sync(world: CombatWorld): void {
    const lnWorld = world as Partial<LauncherCombatWorld>;
    if (typeof lnWorld.profileOf !== 'function') return;

    const seenIds = new Set<number>();
    for (const entity of world.entities) {
      const profile = lnWorld.profileOf(entity);
      if (!profile) continue;
      seenIds.add(entity.id);
      const vis = this.getOrCreateVisuals(entity.id);

      // 1. 同步潜能爆发常驻脚底战术环（2.5D 透视防翘起）
      const gy = this.screenY(entity.pos.y, 0);
      if (entity.buffs.has('ln_miracle_vision')) {
        if (!vis.miracleRing) {
          vis.miracleRing = this.createGroundRing('ln_miracle_aura', entity.pos.x, gy, 0.56, true);
        }
        if (vis.miracleRing) {
          vis.miracleRing.container.setPosition(entity.pos.x, gy);
          vis.miracleRing.container.setDepth(Math.round(entity.pos.y) - 2);
          vis.miracleRing.disc.angle += 0.9;
        }
      } else if (vis.miracleRing) {
        vis.miracleRing.container.destroy();
        vis.miracleRing = undefined;
      }

      // 2. 同步反坦克穿甲弹飞行贴图
      this.syncShells(profile, vis);

      // 3. 同步持续区域（X-1 黑洞漩涡 / 一觉卫星射线轨道追踪柱）
      this.syncZones(profile, vis);

      // 4. 消费一次性特效事件队列
      for (const ev of profile.fxQueue) {
        if (ev.seq <= vis.lastFxSeq) continue;
        vis.lastFxSeq = ev.seq;
        this.handleFxEvent(ev);
      }
    }

    for (const [id, vis] of this.visuals.entries()) {
      if (!seenIds.has(id)) {
        this.destroyVisuals(vis);
        this.visuals.delete(id);
      }
    }
  }

  private syncShells(profile: LauncherProfile, vis: PersistentLauncherVisuals): void {
    const activeShellIds = new Set<number>();
    const key = lnHdFxKey('ln_antitank_shell');
    for (const shell of profile.shells) {
      activeShellIds.add(shell.id);
      let sprite = vis.shellSprites.get(shell.id);
      if (!sprite && this.hasTex(key)) {
        sprite = this.scene.add.image(shell.x, this.screenY(shell.y, shell.z), key);
        sprite.setBlendMode(Phaser.BlendModes.ADD);
        sprite.setScale(0.75);
        vis.shellSprites.set(shell.id, sprite);
      }
      if (sprite) {
        sprite.setPosition(shell.x, this.screenY(shell.y, shell.z));
        sprite.setFlipX(shell.facing < 0);
        sprite.setDepth(Math.round(shell.y) + 6);
        if (shell.phase === 'stick') {
          sprite.setScale(0.6 + 0.12 * Math.sin(shell.remainingTicks * 0.8));
        }
      }
    }
    for (const [id, sprite] of vis.shellSprites.entries()) {
      if (!activeShellIds.has(id)) {
        sprite.destroy();
        vis.shellSprites.delete(id);
      }
    }
  }

  private syncZones(profile: LauncherProfile, vis: PersistentLauncherVisuals): void {
    const activeZoneIds = new Set<number>();
    for (const zone of profile.zones) {
      if (zone.mode !== 'vacuum' && zone.mode !== 'orbital') continue;
      activeZoneIds.add(zone.id);
      let zv = vis.zoneVisuals.get(zone.id);
      if (!zv) {
        zv = {};
        if (zone.mode === 'vacuum') {
          zv.ring = this.createGroundRing('ln_quantum_marker', zone.trackX, this.screenY(zone.trackY, 0), 1.05, true);
          const vKey = lnHdFxKey('ln_x1_vortex');
          if (this.hasTex(vKey)) {
            zv.vortex = this.scene.add.image(zone.trackX, this.screenY(zone.trackY, 44), vKey);
            zv.vortex.setBlendMode(Phaser.BlendModes.ADD);
            zv.vortex.setScale(0.72);
          }
        } else if (zone.mode === 'orbital') {
          zv.ring = this.createGroundRing('ln_satellite_ring', zone.trackX, this.screenY(zone.trackY, 0), 0.96, true);
          const pKey = lnHdFxKey('ln_satellite_pillar');
          if (this.hasTex(pKey)) {
            zv.pillar = this.scene.add.image(zone.trackX, this.screenY(zone.trackY, 0), pKey);
            zv.pillar.setOrigin(0.5, 0.96);
            zv.pillar.setBlendMode(Phaser.BlendModes.ADD);
            zv.pillar.setScale(1.05, 1.15);
          }
        }
        vis.zoneVisuals.set(zone.id, zv);
      }

      const gy = this.screenY(zone.trackY, 0);
      if (zv.ring) {
        zv.ring.container.setPosition(zone.trackX, gy);
        zv.ring.container.setDepth(Math.round(zone.trackY) - 1);
        zv.ring.disc.angle += zone.mode === 'orbital' ? 2.4 : 3.6;
      }
      if (zv.vortex) {
        zv.vortex.setPosition(zone.trackX, this.screenY(zone.trackY, 44));
        zv.vortex.setDepth(Math.round(zone.trackY) + 8);
        zv.vortex.angle += 7.5;
      }
      if (zv.pillar) {
        zv.pillar.setPosition(zone.trackX, gy);
        zv.pillar.setDepth(Math.round(zone.trackY) + 12);
        zv.pillar.setScale(0.95 + 0.14 * Math.sin(zone.elapsedTicks * 0.45), 1.18);
      }
    }

    for (const [id, zv] of vis.zoneVisuals.entries()) {
      if (!activeZoneIds.has(id)) {
        zv.ring?.container.destroy();
        zv.vortex?.destroy();
        zv.pillar?.destroy();
        vis.zoneVisuals.delete(id);
      }
    }
  }

  private handleFxEvent(ev: LauncherFxEvent): void {
    const sy = this.screenY(ev.y, ev.z ?? 0);
    const groundSy = this.screenY(ev.y, 0);
    const depth = Math.round(ev.y) + 8;
    const flipX = ev.facing < 0;

    switch (ev.kind) {
      case 'basic_blast':
      case 'bbq_launch':
        this.spawnImg('ln_muzzle_blast', ev.x, sy - 24, depth, {
          scaleX: 0.65 * (ev.scale ?? 1),
          targetScaleX: 0.95 * (ev.scale ?? 1),
          flipX,
          durationMs: 210,
        });
        break;

      case 'anti_tank_fire':
        this.spawnImg('ln_muzzle_blast', ev.x, sy, depth, {
          scaleX: 0.72,
          targetScaleX: 1.0,
          flipX,
          durationMs: 200,
        });
        break;

      case 'anti_tank_boom':
        this.spawnImg('ln_explosion_boom', ev.x, groundSy - 32, depth + 4, {
          scaleX: 0.45,
          targetScaleX: 0.95,
          durationMs: 360,
        });
        this.shake(140, 0.005);
        break;

      case 'gatling_start': {
        const xOff = ev.facing * 20;
        this.spawnImg('ln_gatling_stream', ev.x + xOff, sy, depth, {
          originX: ev.facing > 0 ? 0.04 : 0.96,
          scaleX: 1.28,
          scaleY: 0.85,
          targetScaleX: 1.32,
          targetScaleY: 0.92,
          flipX,
          durationMs: Math.round((LAUNCHER_NUMBERS.gatling.totalTicks / 60) * 1000),
        });
        break;
      }

      case 'flamethrower_start':
        this.spawnImg('ln_flame_cone', ev.x, sy, depth, {
          originX: ev.facing > 0 ? 0.05 : 0.95,
          scaleX: 0.78,
          scaleY: 0.85,
          targetScaleX: 0.84,
          targetScaleY: 0.95,
          flipX,
          durationMs: Math.round((LAUNCHER_NUMBERS.flamethrower.totalTicks / 60) * 1000),
        });
        break;

      case 'focused_flame_start':
        this.spawnImg('ln_flame_cone', ev.x, sy, depth, {
          originX: ev.facing > 0 ? 0.04 : 0.96,
          scaleX: 1.1,
          scaleY: 0.95,
          targetScaleX: 1.16,
          targetScaleY: 1.05,
          flipX,
          durationMs: Math.round((LAUNCHER_NUMBERS.focusedFlame.totalTicks / 60) * 1000),
        });
        break;

      case 'laser_fire': {
        const ratio = ev.chargeRatio ?? 0;
        const syScale = 0.85 + ratio * 0.65;
        this.spawnImg('ln_laser_beam', ev.x, sy, depth + 5, {
          originX: ev.facing > 0 ? 0.02 : 0.98,
          scaleX: 1.12,
          scaleY: syScale,
          targetScaleX: 1.15,
          targetScaleY: syScale * 1.15,
          flipX,
          durationMs: 360 + Math.round(ratio * 140),
        });
        this.shake(180, 0.006 + ratio * 0.004);
        break;
      }

      case 'grenade_launch':
        this.spawnImg('ln_muzzle_blast', ev.x, sy, depth, {
          scaleX: 0.6,
          targetScaleX: 0.9,
          flipX,
          durationMs: 220,
        });
        break;

      case 'grenade_boom':
        this.spawnImg('ln_explosion_boom', ev.x, groundSy - 28, depth + 2, {
          scaleX: 0.42,
          targetScaleX: 0.86,
          durationMs: 320,
        });
        this.shake(110, 0.004);
        break;

      case 'stinger_launch': {
        this.spawnImg('ln_muzzle_blast', ev.x, sy, depth, {
          scaleX: 0.7,
          targetScaleX: 1.0,
          angle: -65 * ev.facing,
          durationMs: 260,
        });
        for (let i = 0; i < LAUNCHER_NUMBERS.stinger.warheadCount; i++) {
          const dropX = ev.x + ev.facing * (LAUNCHER_NUMBERS.stinger.baseOffset + i * LAUNCHER_NUMBERS.stinger.stepOffset);
          this.after(i * 120, () => {
            const missile = this.spawnImg('ln_stinger_missile', dropX, groundSy - 260, depth + 4, {
              scaleX: 0.68,
              durationMs: 240,
            });
            if (missile) {
              this.scene.tweens.add({
                targets: missile,
                y: groundSy - 16,
                duration: 220,
                ease: 'Quad.easeIn',
              });
            }
          });
        }
        break;
      }

      case 'stinger_boom':
        this.spawnImg('ln_explosion_boom', ev.x, groundSy - 34, depth + 4, {
          scaleX: 0.5,
          targetScaleX: 1.0,
          durationMs: 360,
        });
        this.shake(140, 0.005);
        break;

      case 'quantum_drop': {
        const ring = this.createGroundRing('ln_quantum_marker', ev.x, groundSy, 1.15, true);
        if (ring) {
          ring.container.setDepth(Math.round(ev.y) - 2);
          this.transients.add(ring.container);
          this.scene.tweens.add({
            targets: ring.disc,
            angle: 180,
            duration: 380,
            onComplete: () => {
              this.transients.delete(ring.container);
              ring.container.destroy();
            },
          });
        }
        const bomb = this.spawnImg('ln_quantum_bomb', ev.x, groundSy - 340, depth + 6, {
          scaleX: 0.9,
          alpha: 0.95,
          targetAlpha: 0.95,
          durationMs: 360,
        });
        if (bomb) {
          this.scene.tweens.add({
            targets: bomb,
            y: groundSy - 20,
            duration: 350,
            ease: 'Cubic.easeIn',
          });
        }
        break;
      }

      case 'quantum_boom':
        this.spawnImg('ln_quantum_nuke', ev.x, groundSy - 48, depth + 8, {
          scaleX: 0.45,
          targetScaleX: 1.25,
          durationMs: 560,
        });
        this.shake(240, 0.009);
        break;

      case 'x1_pull':
        this.spawnImg('ln_muzzle_blast', ev.x - ev.facing * 180, sy, depth, {
          scaleX: 0.75,
          targetScaleX: 1.05,
          flipX,
          durationMs: 260,
        });
        break;

      case 'x1_blast':
        this.spawnImg('ln_x1_blast', ev.x, sy, depth + 8, {
          originX: ev.facing > 0 ? 0.03 : 0.97,
          scaleX: 1.05,
          scaleY: 1.15,
          targetScaleX: 1.1,
          targetScaleY: 1.28,
          flipX,
          durationMs: 480,
        });
        this.shake(260, 0.01);
        break;

      case 'satellite_start':
        this.playAwakeningCutin('一觉 · 卫星射线');
        this.shake(200, 0.007);
        break;

      case 'satellite_finisher':
        this.spawnImg('ln_quantum_nuke', ev.x, groundSy - 44, depth + 10, {
          scaleX: 0.5,
          targetScaleX: 1.18,
          durationMs: 520,
        });
        this.shake(240, 0.009);
        break;

      case 'buster_start':
        this.playAwakeningCutin('二觉 · 毁灭射线');
        this.spawnImg('ln_buster_beam', ev.x, sy, depth + 12, {
          originX: ev.facing > 0 ? 0.02 : 0.98,
          scaleX: 1.08,
          scaleY: 1.08,
          targetScaleX: 1.12,
          targetScaleY: 1.24,
          flipX,
          durationMs: 1950,
        });
        this.shake(300, 0.01);
        break;

      case 'buster_finisher':
        this.spawnImg('ln_explosion_boom', ev.x, groundSy - 40, depth + 14, {
          scaleX: 0.65,
          targetScaleX: 1.45,
          durationMs: 560,
        });
        this.shake(280, 0.011);
        break;

      case 'miracle_vision':
        this.spawnImg('ln_miracle_aura', ev.x, groundSy, depth - 1, {
          scaleX: 0.4,
          scaleY: 0.4 * 0.42,
          targetScaleX: 0.9,
          targetScaleY: 0.9 * 0.42,
          durationMs: 360,
        });
        break;
    }
  }

  private destroyVisuals(vis: PersistentLauncherVisuals): void {
    vis.miracleRing?.container.destroy();
    for (const s of vis.shellSprites.values()) s.destroy();
    for (const zv of vis.zoneVisuals.values()) {
      zv.ring?.container.destroy();
      zv.vortex?.destroy();
      zv.pillar?.destroy();
    }
  }

  destroy(): void {
    for (const t of this.timers) t.destroy();
    this.timers.clear();
    for (const obj of this.transients) {
      if ((obj as { scene?: unknown }).scene) obj.destroy();
    }
    this.transients.clear();
    for (const vis of this.visuals.values()) this.destroyVisuals(vis);
    this.visuals.clear();
  }
}

export { LN };
