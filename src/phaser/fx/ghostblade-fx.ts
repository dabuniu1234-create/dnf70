/**
 * 剑影（夜刀神 → 夜见罗刹）高清透明 PNG 特效编排器（零 Canvas 2D 涂鸦）。
 *
 * 严格遵守 docs/design/70/vfx-gold-standard.md：
 * - 所有特效均由 public/assets/fx/gb_*.png 驱动；
 * - 地面旋转法阵/旋风（gb_whirl_slash / gb_abyss_ring）统一使用外层 Container(scaleY=0.42) + 内层正圆 Image 自转防翘起；
 * - 水墨暗影幻鬼与夜见罗刹法身（gb_phantom_body / gb_liehun_yaksha）使用 NORMAL 混合保留高对比暗部轮廓；
 * - 觉醒 Cut-in（cutin_ghostblade.png）统一放置于左下角血球正上方安全区（x ≈ 14.5%），绝不遮挡中央主视野。
 */

import Phaser from 'phaser';
import { GB, GB_BUFF } from '../../data/characters/ghostblade';
import type { CombatWorld } from '../../sim/combat/combat';
import type { GhostbladeCombatWorld, GhostbladeFxEvent } from '../../sim/skills/ghostblade';
import { shakeCamera } from '../screen-shake';

export const GHOSTBLADE_HD_FX_NAMES = [
  'gb_slash_crescent',
  'gb_guibu_trail',
  'gb_phantom_body',
  'gb_hunpo_wave',
  'gb_whirl_slash',
  'gb_cross_slash',
  'gb_lihun_flash',
  'gb_abyss_ring',
  'gb_mingling_burst',
  'gb_yadaoshen_net',
  'gb_liehun_yaksha',
  'gb_liehun_finisher',
] as const;

export type GhostbladeHdFxName = (typeof GHOSTBLADE_HD_FX_NAMES)[number];

export const GHOSTBLADE_CUTIN_KEY = 'fx:cutin_ghostblade';
export const GHOSTBLADE_CUTIN_PATH = './assets/fx/cutin_ghostblade.png';

export function gbFxKey(name: GhostbladeHdFxName): string {
  return `gbhd:${name}`;
}

export function gbFxPath(name: GhostbladeHdFxName): string {
  return `./assets/fx/${name}.png`;
}

interface GroundRing {
  container: Phaser.GameObjects.Container;
  disc: Phaser.GameObjects.Image;
}

interface PhantomVisual {
  body: Phaser.GameObjects.Image;
  ring?: GroundRing;
}

interface PersistentGhostbladeVisuals {
  shuanghunRing?: GroundRing;
  phantoms: Map<number, PhantomVisual>;
  lastFxSeq: number;
}

export class GhostbladeFxController {
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  private readonly transients = new Set<Phaser.GameObjects.GameObject>();
  private readonly visuals = new Map<number, PersistentGhostbladeVisuals>();
  private lastShakeAt = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly groundY: () => number,
  ) {}

  private screenY(y: number, z = 0): number {
    return this.groundY() + y - z;
  }

  private shake(durationMs: number, intensity: number): void {
    const now = this.scene.time?.now ?? 0;
    if (now - this.lastShakeAt < 240) return;
    this.lastShakeAt = now;
    shakeCamera(this.scene, durationMs, intensity);
  }

  private createGroundRing(name: GhostbladeHdFxName, x: number, y: number, blendAdd = true): GroundRing {
    const disc = this.scene.add.image(0, 0, gbFxKey(name));
    if (blendAdd) disc.setBlendMode(Phaser.BlendModes.ADD);
    const container = this.scene.add.container(x, y, [disc]);
    container.setScale(1, 0.42);
    return { container, disc };
  }

  private spawnImg(
    key: string,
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
      targetAngle?: number;
      flipX?: boolean;
      blendAdd?: boolean;
      dx?: number;
      dy?: number;
      durationMs?: number;
      holdMs?: number;
      ease?: string;
    } = {},
  ): Phaser.GameObjects.Image | undefined {
    if (!this.scene.textures.exists(key)) return undefined;
    const sx = opts.scaleX ?? 1;
    const sy = opts.scaleY ?? sx;
    const img = this.scene.add
      .image(x, y, key)
      .setDepth(depth)
      .setScale(sx, sy)
      .setFlipX(Boolean(opts.flipX))
      .setAlpha(opts.alpha ?? 0.96);
    if (opts.angle !== undefined) img.setAngle(opts.angle);
    if (opts.blendAdd) img.setBlendMode(Phaser.BlendModes.ADD);
    this.transients.add(img);

    const dur = opts.durationMs ?? 240;
    this.scene.tweens.add({
      targets: img,
      x: x + (opts.dx ?? 0),
      y: y + (opts.dy ?? 0),
      scaleX: opts.targetScaleX ?? sx,
      scaleY: opts.targetScaleY ?? sy,
      alpha: opts.targetAlpha ?? 0,
      angle: opts.targetAngle ?? img.angle,
      delay: opts.holdMs ?? 0,
      duration: dur,
      ease: opts.ease ?? 'Cubic.easeOut',
      onComplete: () => {
        this.transients.delete(img);
        img.destroy();
      },
    });
    return img;
  }

  private spawnGroundRingTransient(
    name: GhostbladeHdFxName,
    x: number,
    y: number,
    depth: number,
    opts: {
      scale?: number;
      targetScale?: number;
      spinDeg?: number;
      durationMs?: number;
      alpha?: number;
      blendAdd?: boolean;
    } = {},
  ): void {
    const key = gbFxKey(name);
    if (!this.scene.textures.exists(key)) return;
    const ring = this.createGroundRing(name, x, y, opts.blendAdd ?? true);
    const s0 = opts.scale ?? 0.6;
    const s1 = opts.targetScale ?? s0 * 1.15;
    ring.container.setDepth(depth).setScale(s0, s0 * 0.42).setAlpha(opts.alpha ?? 0.92);
    this.transients.add(ring.container);

    const dur = opts.durationMs ?? 420;
    this.scene.tweens.add({
      targets: ring.disc,
      angle: opts.spinDeg ?? 180,
      duration: dur,
      ease: 'Linear',
    });
    this.scene.tweens.add({
      targets: ring.container,
      scaleX: s1,
      scaleY: s1 * 0.42,
      alpha: 0,
      duration: dur,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.transients.delete(ring.container);
        ring.container.destroy();
      },
    });
  }

  /** 在左下角血球正上方安全区展示剑影觉醒 Cut-in（绝不遮挡画面中央战斗视野） */
  playCutin(): void {
    if (!this.scene.textures.exists(GHOSTBLADE_CUTIN_KEY)) return;
    const cam = this.scene.cameras.main;
    const w = cam?.width ?? 960;
    const h = cam?.height ?? 540;
    const cx = Math.round(w * 0.145);
    const cy = Math.round(h - 175);
    const img = this.scene.add
      .image(cx - 40, cy, GHOSTBLADE_CUTIN_KEY)
      .setScrollFactor(0)
      .setDepth(950)
      .setScale(0.38)
      .setAlpha(0);
    this.transients.add(img);

    this.scene.tweens.add({
      targets: img,
      x: cx,
      alpha: 0.96,
      duration: 180,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.scene.tweens.add({
          targets: img,
          alpha: 0,
          y: cy - 12,
          delay: 680,
          duration: 240,
          ease: 'Cubic.easeIn',
          onComplete: () => {
            this.transients.delete(img);
            img.destroy();
          },
        });
      },
    });
  }

  private ensureVisuals(entityId: number): PersistentGhostbladeVisuals {
    let v = this.visuals.get(entityId);
    if (!v) {
      v = { phantoms: new Map(), lastFxSeq: 0 };
      this.visuals.set(entityId, v);
    }
    return v;
  }

  sync(world: CombatWorld, _dtMs: number): void {
    const gbWorld = world as Partial<GhostbladeCombatWorld>;
    if (typeof gbWorld.phantomsOf !== 'function' || typeof gbWorld.fxEventsOf !== 'function') return;

    for (const entity of world.entities) {
      if (entity.kind !== 'player') continue;
      const v = this.ensureVisuals(entity.id);

      // 常驻双魂共鸣脚底微光环
      if (entity.buffs.has(GB_BUFF.shuanghun)) {
        const sy = this.screenY(entity.pos.y, 0);
        if (!v.shuanghunRing && this.scene.textures.exists(gbFxKey('gb_abyss_ring'))) {
          v.shuanghunRing = this.createGroundRing('gb_abyss_ring', entity.pos.x, sy, true);
          v.shuanghunRing.container.setScale(0.28, 0.28 * 0.42).setAlpha(0.32).setDepth(Math.round(entity.pos.y) - 2);
        }
        if (v.shuanghunRing) {
          v.shuanghunRing.container.setPosition(entity.pos.x, sy).setDepth(Math.round(entity.pos.y) - 2);
          v.shuanghunRing.disc.angle += 0.9;
        }
      } else if (v.shuanghunRing) {
        v.shuanghunRing.container.destroy();
        v.shuanghunRing = undefined;
      }

      // 同步场上独立脱手幻鬼
      const activePhantoms = gbWorld.phantomsOf(entity.id);
      const activeIds = new Set(activePhantoms.map((p) => p.id));
      for (const [id, pv] of v.phantoms) {
        if (!activeIds.has(id)) {
          pv.body.destroy();
          pv.ring?.container.destroy();
          v.phantoms.delete(id);
        }
      }
      for (const ph of activePhantoms) {
        const sy = this.screenY(ph.y, 0);
        let pv = v.phantoms.get(ph.id);
        if (!pv && this.scene.textures.exists(gbFxKey('gb_phantom_body'))) {
          const body = this.scene.add
            .image(ph.x, sy - 58, gbFxKey('gb_phantom_body'))
            .setFlipX(ph.facing < 0)
            .setScale(0.34)
            .setAlpha(0.9)
            .setDepth(Math.round(ph.y) + 2);
          let ring: GroundRing | undefined;
          if (ph.isWhirl && this.scene.textures.exists(gbFxKey('gb_whirl_slash'))) {
            const s = (ph.radius * 2) / 512;
            ring = this.createGroundRing('gb_whirl_slash', ph.x, sy, true);
            ring.container.setScale(s, s * 0.42).setAlpha(0.88).setDepth(Math.round(ph.y) + 1);
          }
          pv = { body, ring };
          v.phantoms.set(ph.id, pv);
        }
        if (pv?.ring) {
          pv.ring.disc.angle += ph.facing * 11;
        }
      }

      // 消费规则层事件流
      const events = gbWorld.fxEventsOf(entity.id);
      for (const ev of events) {
        if (ev.seq <= v.lastFxSeq) continue;
        v.lastFxSeq = ev.seq;
        this.handleEvent(ev);
      }
    }
  }

  private handleEvent(ev: GhostbladeFxEvent): void {
    if (ev.kind === 'guibu_dash') {
      const depth = Math.round(ev.y0) + 4;
      const midX = (ev.x0 + ev.x1) * 0.5;
      this.spawnImg(gbFxKey('gb_guibu_trail'), midX, this.screenY(ev.y0, 34), depth, {
        flipX: ev.facing < 0,
        scaleX: 0.65,
        scaleY: 0.55,
        targetScaleX: 0.85,
        blendAdd: true,
        durationMs: 240,
      });
      this.spawnImg(gbFxKey('gb_phantom_body'), ev.x0, this.screenY(ev.y0, 56), depth - 1, {
        flipX: ev.facing < 0,
        scaleX: 0.3,
        alpha: 0.72,
        durationMs: 260,
      });
      return;
    }

    if (ev.kind === 'resonance_teleport') {
      const depth = Math.round(ev.toY) + 4;
      const midX = (ev.fromX + ev.toX) * 0.5;
      const toSy = this.screenY(ev.toY, 0);
      this.spawnImg(gbFxKey('gb_guibu_trail'), midX, this.screenY(ev.fromY, 36), depth, {
        flipX: ev.toX < ev.fromX,
        scaleX: Math.max(0.45, Math.abs(ev.toX - ev.fromX) / 420),
        scaleY: 0.5,
        blendAdd: true,
        durationMs: 220,
      });
      this.spawnImg(gbFxKey('gb_phantom_body'), ev.toX - ev.facing * 26, toSy - 58, depth - 1, {
        flipX: ev.facing < 0,
        scaleX: 0.34,
        alpha: 0.85,
        durationMs: 360,
      });
      if (ev.skillId === GB.gongmingJuyuan) {
        this.spawnGroundRingTransient('gb_abyss_ring', ev.toX, toSy, depth - 2, {
          scale: 0.78,
          targetScale: 0.92,
          spinDeg: 180,
          durationMs: 620,
        });
      }
      return;
    }

    if (ev.kind === 'skill_cast') {
      const sy = this.screenY(ev.y, 0);
      const depth = Math.round(ev.y) + 4;
      this.handleSkillCast(ev.skillId, ev.x, sy, depth, ev.facing);
      return;
    }

    if (ev.kind === 'zone_pulse') {
      this.handleZonePulse(ev);
    }
  }

  private handleSkillCast(skillId: string, x: number, sy: number, depth: number, facing: 1 | -1): void {
    if (skillId === GB.basic1 || skillId === GB.basic2 || skillId === GB.basic3 || skillId === GB.basic4 || skillId === GB.uppercut) {
      const angle = skillId === GB.basic2 ? -18 : skillId === GB.basic3 ? 14 : skillId === GB.uppercut ? -48 : 4;
      this.spawnImg(gbFxKey('gb_slash_crescent'), x + facing * 42, sy - 38, depth, {
        flipX: facing < 0,
        angle: angle * facing,
        scaleX: skillId === GB.basic4 ? 0.42 : 0.32,
        scaleY: 0.34,
        blendAdd: true,
        durationMs: 180,
      });
      return;
    }

    if (skillId === GB.lianzhuan || skillId === GB.shuangren) {
      this.spawnImg(gbFxKey('gb_cross_slash'), x + facing * 56, sy - 42, depth, {
        flipX: facing < 0,
        scaleX: skillId === GB.shuangren ? 0.48 : 0.38,
        targetScaleX: 0.56,
        targetScaleY: 0.56,
        blendAdd: true,
        durationMs: 220,
      });
      return;
    }

    if (skillId === GB.yadaoshen) {
      this.playCutin();
      this.spawnGroundRingTransient('gb_abyss_ring', x, sy, depth - 2, {
        scale: 1.05,
        targetScale: 1.18,
        spinDeg: 240,
        durationMs: 1350,
      });
      return;
    }

    if (skillId === GB.liehun) {
      this.playCutin();
      this.spawnGroundRingTransient('gb_abyss_ring', x, sy, depth - 2, {
        scale: 1.28,
        targetScale: 1.42,
        spinDeg: -300,
        durationMs: 1700,
      });
      this.spawnImg(gbFxKey('gb_liehun_yaksha'), x, sy - 108, depth + 2, {
        flipX: facing < 0,
        scaleX: 0.62,
        targetScaleX: 0.68,
        targetScaleY: 0.68,
        alpha: 0.94,
        holdMs: 900,
        durationMs: 550,
      });
    }
  }

  private handleZonePulse(ev: Extract<GhostbladeFxEvent, { kind: 'zone_pulse' }>): void {
    const sy = this.screenY(ev.y, 0);
    const depth = Math.round(ev.y) + 5;
    const isLast = ev.pulseIndex === ev.totalPulses - 1;

    if (ev.skillId === GB.hunpo) {
      this.spawnImg(gbFxKey('gb_hunpo_wave'), ev.x + ev.facing * (70 + ev.pulseIndex * 34), sy - 44, depth, {
        flipX: ev.facing < 0,
        scaleX: 0.42 + ev.pulseIndex * 0.08,
        scaleY: 0.46 + ev.pulseIndex * 0.08,
        dx: ev.facing * 44,
        blendAdd: true,
        durationMs: 220,
      });
      if (isLast) this.shake(140, 0.008);
      return;
    }

    if (ev.skillId === GB.huanguiLianzhan) {
      this.spawnImg(gbFxKey('gb_slash_crescent'), ev.x + ev.facing * 24, sy - 44, depth, {
        flipX: ev.facing < 0,
        angle: (ev.pulseIndex % 2 === 0 ? 18 : -22) * ev.facing,
        scaleX: 0.42,
        scaleY: 0.42,
        blendAdd: true,
        durationMs: 170,
      });
      return;
    }

    if (ev.skillId === GB.huanguiHuitian || ev.skillId === GB.huanguiDahuitian) {
      if (isLast && ev.skillId === GB.huanguiDahuitian) {
        this.spawnImg(gbFxKey('gb_mingling_burst'), ev.x, sy - 42, depth, {
          scaleX: 0.72,
          targetScaleX: 0.96,
          targetScaleY: 0.96,
          blendAdd: true,
          durationMs: 280,
        });
        this.shake(160, 0.009);
      }
      return;
    }

    if (ev.skillId === GB.gongmingLihun) {
      this.spawnImg(gbFxKey('gb_lihun_flash'), ev.x, sy - 44, depth, {
        flipX: ev.facing < 0,
        scaleX: isLast ? 0.95 : 0.72,
        scaleY: isLast ? 0.72 : 0.5,
        blendAdd: true,
        durationMs: 240,
      });
      if (isLast) this.shake(160, 0.01);
      return;
    }

    if (ev.skillId === GB.gongmingJuyuan) {
      this.spawnImg(gbFxKey('gb_cross_slash'), ev.x, sy - 46, depth, {
        scaleX: isLast ? 0.84 : 0.46,
        targetScaleX: isLast ? 1.05 : 0.58,
        targetScaleY: isLast ? 1.05 : 0.58,
        angle: ev.pulseIndex * 28,
        blendAdd: true,
        durationMs: isLast ? 300 : 180,
      });
      if (isLast) this.shake(180, 0.011);
      return;
    }

    if (ev.skillId === GB.mingling) {
      if (isLast) {
        this.spawnImg(gbFxKey('gb_mingling_burst'), ev.x, sy - 48, depth, {
          scaleX: 0.82,
          targetScaleX: 1.08,
          targetScaleY: 1.08,
          blendAdd: true,
          durationMs: 320,
        });
        this.shake(200, 0.012);
      } else {
        this.spawnImg(gbFxKey('gb_cross_slash'), ev.x + (ev.pulseIndex - 1) * 32 * ev.facing, sy - 46, depth, {
          scaleX: 0.52,
          angle: ev.pulseIndex * 35,
          blendAdd: true,
          durationMs: 180,
        });
      }
      return;
    }

    if (ev.skillId === GB.yadaoshen) {
      if (isLast) {
        this.spawnImg(gbFxKey('gb_mingling_burst'), ev.x, sy - 54, depth, {
          scaleX: 1.0,
          targetScaleX: 1.24,
          targetScaleY: 1.24,
          blendAdd: true,
          durationMs: 360,
        });
        this.shake(220, 0.013);
      } else {
        this.spawnImg(gbFxKey('gb_yadaoshen_net'), ev.x, sy - 52, depth, {
          scaleX: 0.66,
          scaleY: 0.62,
          angle: ev.pulseIndex * 22,
          blendAdd: true,
          durationMs: 210,
        });
      }
      return;
    }

    if (ev.skillId === GB.liehun) {
      if (isLast) {
        this.spawnImg(gbFxKey('gb_liehun_finisher'), ev.x, sy - 64, depth + 2, {
          scaleX: 0.96,
          targetScaleX: 1.28,
          targetScaleY: 1.28,
          blendAdd: true,
          durationMs: 420,
        });
        this.shake(260, 0.016);
      } else {
        this.spawnImg(gbFxKey('gb_yadaoshen_net'), ev.x, sy - 58, depth, {
          scaleX: 0.82,
          scaleY: 0.76,
          angle: ev.pulseIndex * 31,
          blendAdd: true,
          durationMs: 200,
        });
      }
    }
  }

  destroy(): void {
    for (const t of this.timers) t.remove(false);
    this.timers.clear();
    for (const o of this.transients) o.destroy();
    this.transients.clear();
    for (const v of this.visuals.values()) {
      v.shuanghunRing?.container.destroy();
      for (const pv of v.phantoms.values()) {
        pv.body.destroy();
        pv.ring?.container.destroy();
      }
    }
    this.visuals.clear();
  }
}
