/**
 * 鬼泣（黑暗君主）端游 1:1 全高清透明 PNG 美术特效编排器（零简陋 Canvas 涂鸦版）。
 *
 * 严格遵守 docs/design/70/vfx-gold-standard.md 与 AGENTS.md §4：
 * - 全部使用 public/assets/fx/sb_*.png 与 cutin_soul_bender.png 驱动，严禁廉价 Canvas 几何线框；
 * - 地面鬼阵（卡赞/普戾蒙/萨亚/罗刹/怖拉修沼泽/吉格法阵）一律使用外层 Container(scaleY ≈ 0.44) + 内层正圆 Image 自转防翘起；
 * - 怖拉修巨颚（sb_blache_jaw）与吉格法身（sb_zig_avatar）使用 NORMAL 实色混合保留玄墨暗部高对比轮廓；
 * - 觉醒/主动 Cut-in 立绘统一放置在左下角血球正上方安全区域（x ≈ 14.5%），绝不遮挡中央战斗视野。
 */

import Phaser from 'phaser';
import { SB, SB_BUFF, SOUL_BENDER_NUMBERS } from '../../data/characters/soul-bender';
import type { CombatWorld } from '../../sim/combat/combat';
import {
  SoulBenderCombatWorld,
  soulBenderBaseSkillId,
  type SoulBenderCircleKind,
  type SoulBenderFxEvent,
  type SoulBenderProfile,
} from '../../sim/skills/soul-bender';
import { shakeCamera } from '../screen-shake';

export const SOUL_BENDER_HD_FX_NAMES = [
  'sb_kazan_ring',
  'sb_bremen_ring',
  'sb_saya_ring',
  'sb_rasa_ring',
  'sb_ghost_slash',
  'sb_moonlight_slash',
  'sb_ghost_whip',
  'sb_keiga_aura',
  'sb_ghost_flash_slash',
  'sb_tombstone',
  'sb_tombstone_impact',
  'sb_kalla_flame',
  'sb_kalla_aura',
  'sb_blache_swamp',
  'sb_blache_jaw',
  'sb_zig_portal',
  'sb_zig_avatar',
  'sb_zig_scream',
] as const;

export type SoulBenderHdFxName = (typeof SOUL_BENDER_HD_FX_NAMES)[number];

export const SB_CUTIN_KEY = 'cutin:soul-bender';
export const SB_CUTIN_PATH = './assets/fx/cutin_soul_bender.png';

export function sbHdFxKey(name: SoulBenderHdFxName): string {
  return `sbhd:${name}`;
}

export function sbHdFxPath(name: SoulBenderHdFxName): string {
  return `./assets/fx/${name}.png`;
}

interface GroundRing {
  container: Phaser.GameObjects.Container;
  disc: Phaser.GameObjects.Image;
}

interface PersistentSoulBenderVisuals {
  circles: Map<number, GroundRing>;
  keigaAura?: Phaser.GameObjects.Image;
  kallaAura?: Phaser.GameObjects.Image;
  kallaWaves: Map<number, Phaser.GameObjects.Image>;
  lastFxSeq: number;
}

const CIRCLE_ASSET: Record<SoulBenderCircleKind, SoulBenderHdFxName> = {
  kazan: 'sb_kazan_ring',
  bremen: 'sb_bremen_ring',
  saya: 'sb_saya_ring',
  rasa: 'sb_rasa_ring',
};

export class SoulBenderFxController {
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  private readonly transients = new Set<Phaser.GameObjects.GameObject>();
  private readonly visuals = new Map<number, PersistentSoulBenderVisuals>();
  private lastShakeAt = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly groundY: () => number,
  ) {}

  private screenY(y: number, z = 0): number {
    return this.groundY() + y - z;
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
    if (now - this.lastShakeAt < 260) return;
    this.lastShakeAt = now;
    shakeCamera(this.scene, durationMs, intensity);
  }

  private createGroundRing(key: string, x: number, y: number, scale: number, depthRatio: number, blendAdd = true): GroundRing | undefined {
    if (!this.scene.textures.exists(key)) return undefined;
    const disc = this.scene.add.image(0, 0, key).setScale(scale);
    if (blendAdd) disc.setBlendMode(Phaser.BlendModes.ADD);
    const container = this.scene.add.container(x, y, [disc]).setScale(1, depthRatio);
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
      flipY?: boolean;
      originX?: number;
      originY?: number;
      tint?: number;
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
      .setOrigin(opts.originX ?? 0.5, opts.originY ?? 0.5)
      .setFlipX(Boolean(opts.flipX))
      .setFlipY(Boolean(opts.flipY))
      .setDepth(depth)
      .setScale(sx, sy)
      .setAlpha(opts.alpha ?? 0.96);
    if (opts.angle !== undefined) img.setAngle(opts.angle);
    if (opts.tint !== undefined) img.setTint(opts.tint);
    if (opts.blendAdd) img.setBlendMode(Phaser.BlendModes.ADD);
    this.transients.add(img);

    const runFade = () => {
      if (!img.scene) return;
      this.scene.tweens.add({
        targets: img,
        scaleX: opts.targetScaleX ?? sx * 1.08,
        scaleY: opts.targetScaleY ?? sy * 1.08,
        alpha: opts.targetAlpha ?? 0,
        x: img.x + (opts.dx ?? 0),
        y: img.y + (opts.dy ?? 0),
        angle: opts.targetAngle ?? img.angle,
        duration: opts.durationMs ?? 240,
        ease: opts.ease ?? 'Cubic.easeOut',
        onComplete: () => {
          this.transients.delete(img);
          if (img.scene) img.destroy();
        },
      });
    };
    if (opts.holdMs && opts.holdMs > 0) this.after(opts.holdMs, runFade);
    else runFade();
    return img;
  }

  /**
   * 觉醒/大招 Cut-in 立绘：统一置于左下角血球正上方安全区域（x ≈ 14.5%，不遮挡中央战斗视野）。
   */
  private showCutIn(label?: string): void {
    if (!this.scene.textures.exists(SB_CUTIN_KEY)) return;
    const cam = this.scene.cameras.main;
    const viewW = cam?.width ?? 960;
    const viewH = cam?.height ?? 540;
    const cx = Math.round(viewW * 0.145);
    const cy = Math.round(viewH - 168);
    const img = this.scene.add
      .image(cx - 40, cy, SB_CUTIN_KEY)
      .setScrollFactor(0)
      .setDepth(900)
      .setScale(0.32)
      .setAlpha(0);
    this.transients.add(img);
    this.scene.tweens.add({
      targets: img,
      x: cx,
      alpha: 0.96,
      duration: 180,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.after(680, () => {
          if (!img.scene) return;
          this.scene.tweens.add({
            targets: img,
            x: cx - 24,
            alpha: 0,
            duration: 240,
            ease: 'Quad.easeOut',
            onComplete: () => {
              this.transients.delete(img);
              if (img.scene) img.destroy();
            },
          });
        });
      },
    });
    if (label) {
      // 保留参数扩展位（印记交由 HUD 或贴图统一绘制，不额外污染场景）
      void label;
    }
  }

  playCastStart(skillId: string, x: number, y: number, z: number, facing: 1 | -1): void {
    const id = soulBenderBaseSkillId(skillId);
    const sy = this.screenY(y, z + 34);
    const depth = Math.round(y) + 2.6;

    if (id.startsWith('sb_basic_') || id === SB.triple || id === SB.uppercut) {
      const ang = id === SB.basic2 ? -18 : id === SB.basic4 ? 12 : id === SB.uppercut ? -38 : 14;
      const sx = id === SB.basic4 ? 0.34 : 0.26;
      this.spawnImg(sbHdFxKey('sb_moonlight_slash'), x + facing * 38, sy - 4, depth + 0.1, {
        flipX: facing === -1,
        angle: facing * ang,
        scaleX: sx,
        scaleY: sx * 0.88,
        tint: 0xb08cff,
        blendAdd: true,
        dx: facing * 14,
        durationMs: 165,
      });
    }
  }

  sync(world: CombatWorld): void {
    if (!(world instanceof SoulBenderCombatWorld)) return;
    const seen = new Set<number>();
    for (const entity of world.entities) {
      const profile = world.profileOf(entity);
      if (!profile) continue;
      seen.add(entity.id);
      let vis = this.visuals.get(entity.id);
      if (!vis) {
        vis = { circles: new Map(), kallaWaves: new Map(), lastFxSeq: 0 };
        this.visuals.set(entity.id, vis);
      }

      this.syncAuras(entity, vis);
      this.syncCircles(profile, vis);
      this.syncKallaWaves(profile, vis);
      this.consumeFxEvents(profile, vis);
    }

    for (const [id, vis] of this.visuals) {
      if (!seen.has(id)) {
        this.destroyVisuals(vis);
        this.visuals.delete(id);
      }
    }
  }

  private syncAuras(entity: { pos: { x: number; y: number; z: number }; buffs: { has(id: string): boolean } }, vis: PersistentSoulBenderVisuals): void {
    const sy = this.screenY(entity.pos.y, entity.pos.z + 28);
    const depth = Math.round(entity.pos.y) + 0.8;

    if (entity.buffs.has(SB_BUFF.keiGa)) {
      if (!vis.keigaAura && this.scene.textures.exists(sbHdFxKey('sb_keiga_aura'))) {
        vis.keigaAura = this.scene.add.image(entity.pos.x, sy, sbHdFxKey('sb_keiga_aura')).setScale(0.32).setAlpha(0.62).setBlendMode(Phaser.BlendModes.ADD);
      }
      if (vis.keigaAura) {
        vis.keigaAura.setPosition(entity.pos.x, sy).setDepth(depth);
        vis.keigaAura.angle -= 1.4;
      }
    } else if (vis.keigaAura) {
      vis.keigaAura.destroy();
      vis.keigaAura = undefined;
    }

    if (entity.buffs.has(SB_BUFF.kalla)) {
      if (!vis.kallaAura && this.scene.textures.exists(sbHdFxKey('sb_kalla_aura'))) {
        vis.kallaAura = this.scene.add.image(entity.pos.x, sy - 6, sbHdFxKey('sb_kalla_aura')).setScale(0.38).setAlpha(0.84).setBlendMode(Phaser.BlendModes.ADD);
      }
      if (vis.kallaAura) {
        vis.kallaAura.setPosition(entity.pos.x, sy - 6).setDepth(depth + 0.2);
        vis.kallaAura.angle += 2.2;
      }
    } else if (vis.kallaAura) {
      vis.kallaAura.destroy();
      vis.kallaAura = undefined;
    }
  }

  private syncCircles(profile: SoulBenderProfile, vis: PersistentSoulBenderVisuals): void {
    const activeIds = new Set<number>();
    for (const c of profile.circles) {
      activeIds.add(c.id);
      let ring = vis.circles.get(c.id);
      if (!ring) {
        const key = sbHdFxKey(CIRCLE_ASSET[c.kind]);
        const scale = (c.radius * 2) / 512;
        ring = this.createGroundRing(key, c.x, this.screenY(c.y, 0), scale, c.depthRatio, true);
        if (ring) {
          ring.container.setDepth(Math.round(c.y) - 2);
          vis.circles.set(c.id, ring);
        }
      }
      if (ring) {
        ring.container.setPosition(c.x, this.screenY(c.y, 0));
        ring.disc.angle += c.kind === 'bremen' || c.kind === 'rasa' ? -0.65 : 0.65;
      }
    }
    for (const [id, ring] of vis.circles) {
      if (!activeIds.has(id)) {
        ring.container.destroy();
        vis.circles.delete(id);
      }
    }
  }

  private syncKallaWaves(profile: SoulBenderProfile, vis: PersistentSoulBenderVisuals): void {
    const activeIds = new Set<number>();
    for (const w of profile.kallaWaves) {
      activeIds.add(w.id);
      let img = vis.kallaWaves.get(w.id);
      if (!img && this.scene.textures.exists(sbHdFxKey('sb_kalla_flame'))) {
        img = this.scene.add
          .image(w.x, this.screenY(w.y, w.z), sbHdFxKey('sb_kalla_flame'))
          .setFlipX(w.facing === -1)
          .setScale(0.32)
          .setBlendMode(Phaser.BlendModes.ADD);
        vis.kallaWaves.set(w.id, img);
      }
      if (img) {
        img.setPosition(w.x, this.screenY(w.y, w.z)).setDepth(Math.round(w.y) + 2.4);
      }
    }
    for (const [id, img] of vis.kallaWaves) {
      if (!activeIds.has(id)) {
        img.destroy();
        vis.kallaWaves.delete(id);
      }
    }
  }

  private consumeFxEvents(profile: SoulBenderProfile, vis: PersistentSoulBenderVisuals): void {
    for (const ev of profile.fxEvents) {
      if (ev.seq <= vis.lastFxSeq) continue;
      vis.lastFxSeq = ev.seq;
      this.handleEvent(ev);
    }
  }

  private handleEvent(ev: SoulBenderFxEvent): void {
    const sy = this.screenY(ev.y, ev.z);
    const gy = this.screenY(ev.y, 0);
    const depth = Math.round(ev.y) + 2.8;

    switch (ev.kind) {
      case 'ghost_slash':
        this.spawnImg(sbHdFxKey('sb_ghost_slash'), ev.x, sy, depth, {
          flipX: ev.facing === -1,
          scaleX: ev.keigaEmpowered ? 0.48 : 0.38,
          scaleY: ev.keigaEmpowered ? 0.48 : 0.38,
          blendAdd: true,
          dx: ev.facing * 32,
          durationMs: 260,
        });
        this.shake(110, 0.0025);
        break;

      case 'moonlight':
        this.spawnImg(sbHdFxKey('sb_moonlight_slash'), ev.x, sy, depth, {
          flipX: ev.facing === -1,
          angle: ev.facing * -24,
          scaleX: 0.38,
          scaleY: 0.38,
          blendAdd: true,
          durationMs: 210,
        });
        this.after(95, () => {
          this.spawnImg(sbHdFxKey('sb_moonlight_slash'), ev.x + ev.facing * 18, sy - 6, depth + 0.1, {
            flipX: ev.facing === -1,
            angle: ev.facing * 26,
            scaleX: 0.44,
            scaleY: 0.44,
            blendAdd: true,
            durationMs: 230,
          });
        });
        break;

      case 'ghost_whip':
        this.spawnImg(sbHdFxKey('sb_ghost_whip'), ev.x, sy, depth, {
          flipX: ev.facing === -1,
          scaleX: 0.54,
          scaleY: 0.44,
          blendAdd: true,
          durationMs: 260,
        });
        break;

      case 'ghost_flash':
        this.spawnImg(sbHdFxKey('sb_ghost_flash_slash'), ev.x, sy, depth + 0.5, {
          flipX: ev.facing === -1,
          scaleX: (ev.reach ?? 380) / 620,
          scaleY: 0.52,
          blendAdd: true,
          holdMs: 140,
          durationMs: 240,
        });
        this.shake(120, 0.003);
        break;

      case 'ghost_flash_detonate':
        this.spawnImg(sbHdFxKey('sb_tombstone_impact'), ev.x, sy, depth + 0.6, {
          scaleX: 0.62,
          scaleY: 0.62,
          targetScaleX: 1.05,
          targetScaleY: 1.05,
          blendAdd: true,
          durationMs: 260,
        });
        this.shake(180, 0.005);
        break;

      case 'tombstone_drop': {
        const dropStartY = gy - 220;
        const stone = this.spawnImg(sbHdFxKey('sb_tombstone'), ev.x, dropStartY, depth, {
          scaleX: 0.36,
          scaleY: 0.36,
          dy: 205,
          durationMs: 150,
          targetAlpha: 0.95,
          ease: 'Quad.easeIn',
        });
        void stone;
        this.after(145, () => {
          this.spawnImg(sbHdFxKey('sb_tombstone_impact'), ev.x, gy, depth - 0.1, {
            scaleX: 0.36,
            scaleY: 0.18,
            targetScaleX: 0.56,
            targetScaleY: 0.28,
            blendAdd: true,
            durationMs: 240,
          });
        });
        break;
      }

      case 'kalla_finisher':
        this.showCutIn('冥炎剑');
        this.spawnImg(sbHdFxKey('sb_ghost_slash'), ev.x, sy, depth + 0.4, {
          flipX: ev.facing === -1,
          scaleX: 0.68,
          scaleY: 0.64,
          tint: 0xd060ff,
          blendAdd: true,
          dx: ev.facing * 48,
          durationMs: 320,
        });
        this.shake(200, 0.0055);
        break;

      case 'blache_open': {
        this.showCutIn('第七鬼神：邪神之怖拉修');
        const ring = this.createGroundRing(sbHdFxKey('sb_blache_swamp'), ev.x, gy, ((ev.radius ?? 270) * 2) / 640, SOUL_BENDER_NUMBERS.blache.depthRatio, true);
        if (ring) {
          ring.container.setDepth(Math.round(ev.y) - 1.5);
          this.scene.tweens.add({
            targets: ring.disc,
            angle: 180,
            duration: 1200,
            onComplete: () => ring.container.destroy(),
          });
        }
        break;
      }

      case 'blache_devour':
        this.spawnImg(sbHdFxKey('sb_blache_jaw'), ev.x, gy - 88, depth + 1.2, {
          scaleX: 0.72,
          scaleY: 0.72,
          targetScaleX: 0.92,
          targetScaleY: 0.92,
          blendAdd: false,
          holdMs: 260,
          durationMs: 280,
        });
        this.spawnImg(sbHdFxKey('sb_zig_scream'), ev.x, gy - 40, depth + 1.0, {
          scaleX: 0.55,
          scaleY: 0.55,
          targetScaleX: 1.05,
          targetScaleY: 1.05,
          blendAdd: true,
          durationMs: 340,
        });
        this.shake(240, 0.007);
        break;

      case 'zig_summon': {
        this.showCutIn('降临：吉格');
        const ring = this.createGroundRing(sbHdFxKey('sb_zig_portal'), ev.x, gy, ((ev.radius ?? 340) * 2) / 640, SOUL_BENDER_NUMBERS.zig.depthRatio, true);
        if (ring) {
          ring.container.setDepth(Math.round(ev.y) - 1.5);
          this.scene.tweens.add({
            targets: ring.disc,
            angle: -220,
            duration: 2100,
            onComplete: () => ring.container.destroy(),
          });
        }
        this.spawnImg(sbHdFxKey('sb_zig_avatar'), ev.x, gy - 110, depth + 1.4, {
          scaleX: 0.78,
          scaleY: 0.78,
          targetScaleX: 0.86,
          targetScaleY: 0.86,
          blendAdd: false,
          holdMs: 1400,
          durationMs: 420,
        });
        break;
      }

      case 'zig_pulse':
        this.spawnImg(sbHdFxKey('sb_tombstone_impact'), ev.x, gy, depth, {
          scaleX: 0.72,
          scaleY: 0.32,
          targetScaleX: 1.15,
          targetScaleY: 0.52,
          blendAdd: true,
          durationMs: 280,
        });
        this.shake(120, 0.003);
        break;

      case 'zig_scream':
        this.spawnImg(sbHdFxKey('sb_zig_scream'), ev.x, gy - 45, depth + 1.6, {
          scaleX: 0.75,
          scaleY: 0.75,
          targetScaleX: 1.35,
          targetScaleY: 1.35,
          blendAdd: true,
          durationMs: 420,
        });
        this.shake(260, 0.008);
        break;

      default:
        break;
    }
  }

  private destroyVisuals(vis: PersistentSoulBenderVisuals): void {
    for (const r of vis.circles.values()) r.container.destroy();
    vis.circles.clear();
    for (const w of vis.kallaWaves.values()) w.destroy();
    vis.kallaWaves.clear();
    vis.keigaAura?.destroy();
    vis.kallaAura?.destroy();
  }

  destroy(): void {
    for (const t of this.timers) t.remove(false);
    this.timers.clear();
    for (const obj of this.transients) {
      if (obj.scene) obj.destroy();
    }
    this.transients.clear();
    for (const vis of this.visuals.values()) this.destroyVisuals(vis);
    this.visuals.clear();
  }
}
