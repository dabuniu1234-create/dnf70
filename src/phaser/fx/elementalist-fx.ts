/**
 * 元素师（元素圣灵）全高清透明 PNG 美术特效编排器（零 Canvas 2D 几何涂鸦版）。
 *
 * 严格遵循 docs/design/70/vfx-gold-standard.md 与 AGENTS.md §4：
 * - 所有特效由 public/assets/fx/el_*.png 高清透明 PNG 驱动；
 * - 所有地面法阵（魔法阵、雷旋、元素点燃光环）统一使用外层 Container(scaleY = 0.42) + 内层正圆 Image 自转，防 2.5D 翘起；
 * - 湮灭黑洞使用 NORMAL 实色混合保留纯黑事件视界高对比核心；
 * - 觉醒 Cut-in（cutin_elementalist）统一放置在左下角血条/蓝球正上方安全区（x ≈ 14% 屏宽），绝不遮挡中央主战斗视野。
 */

import Phaser from 'phaser';
import { EL } from '../../data/characters/elementalist';
import type { CombatEntity } from '../../sim/core/entity';
import type { CombatWorld } from '../../sim/combat/combat';
import {
  activeRunesOf,
  elementalistBaseSkillId,
  type ElementalistCombatWorld,
  type ElementalistFxEvent,
  type ElementalistProfile,
} from '../../sim/skills/elementalist';
import type { Element } from '../../sim/stats/types';
import { shakeCamera } from '../screen-shake';

export const ELEMENTALIST_HD_FX_NAMES = [
  'el_orb_fire',
  'el_orb_ice',
  'el_orb_light',
  'el_orb_dark',
  'el_lantern_bomb',
  'el_frosty_head',
  'el_pluto_cat',
  'el_flame_pillar',
  'el_thunder_ring',
  'el_halloween_meteor',
  'el_ice_crystal',
  'el_black_hole',
  'el_void_boom',
  'el_astral_meteor',
  'el_sixth_circle',
  'el_sixth_singularity',
  'el_rune_ring',
] as const;

export type ElementalistHdFxName = (typeof ELEMENTALIST_HD_FX_NAMES)[number];

export const ELEMENTALIST_CUTIN_KEY = 'fx:cutin_elementalist';
export const ELEMENTALIST_CUTIN_PATH = './assets/fx/cutin_elementalist.png';

export function elHdFxKey(name: ElementalistHdFxName): string {
  return `elhd:${name}`;
}

export function elHdFxPath(name: ElementalistHdFxName): string {
  return `./assets/fx/${name}.png`;
}

const ORB_KEY_BY_ELEMENT: Readonly<Record<Element, ElementalistHdFxName>> = {
  fire: 'el_orb_fire',
  ice: 'el_orb_ice',
  light: 'el_orb_light',
  dark: 'el_orb_dark',
};

interface GroundRing {
  container: Phaser.GameObjects.Container;
  disc: Phaser.GameObjects.Image;
}

interface PersistentElVisuals {
  runeOrbs: Partial<Record<Element, Phaser.GameObjects.Image>>;
  projSprites: Map<number, Phaser.GameObjects.Image>;
  zoneRings: Map<number, GroundRing>;
  blackHoleCores: Map<number, Phaser.GameObjects.Image>;
  lastFxSeq: number;
}

export class ElementalistFxController {
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  private readonly transients = new Set<Phaser.GameObjects.GameObject>();
  private readonly visuals = new Map<number, PersistentElVisuals>();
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

  private createGroundRing(name: ElementalistHdFxName, x: number, y: number, scale = 1, blendAdd = true): GroundRing | undefined {
    const key = elHdFxKey(name);
    if (!this.scene.textures.exists(key)) return undefined;
    const disc = this.scene.add.image(0, 0, key);
    if (blendAdd) disc.setBlendMode(Phaser.BlendModes.ADD);
    const container = this.scene.add.container(x, y, [disc]);
    container.setScale(scale, scale * 0.42);
    return { container, disc };
  }

  private spawnImg(
    name: ElementalistHdFxName,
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
    const key = elHdFxKey(name);
    if (!this.scene.textures.exists(key)) return undefined;
    const sx = opts.scaleX ?? 1;
    const sy = opts.scaleY ?? sx;
    const img = this.scene.add
      .image(x, y, key)
      .setFlipX(Boolean(opts.flipX))
      .setDepth(depth)
      .setScale(sx, sy)
      .setAlpha(opts.alpha ?? 0.96);
    if (opts.angle !== undefined) img.setAngle(opts.angle);
    if (opts.blendAdd !== false) img.setBlendMode(Phaser.BlendModes.ADD);
    this.transients.add(img);

    const dur = opts.durationMs ?? 280;
    const hold = opts.holdMs ?? 0;
    const tweenProps: Record<string, unknown> = {
      alpha: opts.targetAlpha ?? 0,
      scaleX: opts.targetScaleX ?? sx,
      scaleY: opts.targetScaleY ?? sy,
    };
    if (opts.dx) tweenProps.x = x + opts.dx;
    if (opts.dy) tweenProps.y = y + opts.dy;
    if (opts.targetAngle !== undefined) tweenProps.angle = opts.targetAngle;

    this.scene.tweens.add({
      targets: img,
      ...tweenProps,
      duration: dur,
      delay: hold,
      ease: opts.ease ?? 'Cubic.easeOut',
      onComplete: () => {
        this.transients.delete(img);
        img.destroy();
      },
    });
    return img;
  }

  /** 觉醒 Cut-in：严格置于左下角 HP/MP 球正上方安全区域（x ≈ 14%） */
  private showCutin(label: string): void {
    if (!this.scene.textures.exists(ELEMENTALIST_CUTIN_KEY)) return;
    const cam = this.scene.cameras.main;
    const x = Math.round(cam.width * 0.14);
    const y = Math.round(cam.height * 0.66);
    const img = this.scene.add
      .image(x - 40, y, ELEMENTALIST_CUTIN_KEY)
      .setScrollFactor(0)
      .setDepth(900)
      .setScale(0.46)
      .setAlpha(0);
    this.transients.add(img);

    this.scene.tweens.add({
      targets: img,
      x,
      alpha: 0.95,
      duration: 180,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.after(900, () => {
          if (!img.scene) return;
          this.scene.tweens.add({
            targets: img,
            alpha: 0,
            x: x - 30,
            duration: 240,
            onComplete: () => {
              this.transients.delete(img);
              img.destroy();
            },
          });
        });
      },
    });

    const txt = this.scene.add
      .text(x, y + 78, label, {
        fontFamily: 'sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffe6ff',
        stroke: '#2d0d4a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(901)
      .setAlpha(0);
    this.transients.add(txt);
    this.scene.tweens.add({
      targets: txt,
      alpha: 1,
      duration: 180,
      onComplete: () => {
        this.after(900, () => {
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

  private getOrCreateVisuals(entityId: number): PersistentElVisuals {
    let v = this.visuals.get(entityId);
    if (!v) {
      v = {
        runeOrbs: {},
        projSprites: new Map(),
        zoneRings: new Map(),
        blackHoleCores: new Map(),
        lastFxSeq: 0,
      };
      this.visuals.set(entityId, v);
    }
    return v;
  }

  /** 普攻四段与瞬时施法视觉同步 */
  playCast(entity: CombatEntity, skillId: string): void {
    const base = elementalistBaseSkillId(skillId);
    const sx = entity.pos.x + entity.facing * 26;
    const sy = this.screenY(entity.pos.y, entity.pos.z + 34);
    const depth = Math.round(entity.pos.y) + 5;

    if (base === EL.basic1) {
      this.spawnImg('el_orb_fire', sx, sy, depth, { scaleX: 0.42, targetScaleX: 0.56, dx: entity.facing * 95, durationMs: 220 });
    } else if (base === EL.basic2) {
      this.spawnImg('el_orb_ice', sx, sy, depth, { scaleX: 0.44, targetScaleX: 0.58, dx: entity.facing * 105, durationMs: 220 });
    } else if (base === EL.basic3) {
      this.spawnImg('el_orb_light', sx, sy, depth, { scaleX: 0.48, targetScaleX: 0.64, dx: entity.facing * 120, durationMs: 240 });
    } else if (base === EL.basic4) {
      this.spawnImg('el_orb_dark', sx, sy, depth, { scaleX: 0.62, targetScaleX: 0.85, dx: entity.facing * 150, durationMs: 280 });
    }
  }

  sync(world: CombatWorld): void {
    const elWorld = world as Partial<ElementalistCombatWorld>;
    if (typeof elWorld.isElementalist !== 'function' || typeof elWorld.profileOf !== 'function') return;

    const seen = new Set<number>();
    for (const entity of world.entities) {
      if (!elWorld.isElementalist(entity)) continue;
      const profile = elWorld.profileOf(entity);
      if (!profile) continue;
      seen.add(entity.id);
      const vis = this.getOrCreateVisuals(entity.id);

      this.syncRuneHalo(entity, vis);
      this.syncProjectiles(profile, vis);
      this.syncZones(profile, vis);

      const events = elWorld.drainFxEvents ? elWorld.drainFxEvents(entity) : [];
      for (const ev of events) {
        if (ev.seq <= vis.lastFxSeq) continue;
        vis.lastFxSeq = ev.seq;
        this.playFxEvent(ev);
      }
    }

    for (const [id, vis] of this.visuals) {
      if (!seen.has(id)) {
        this.cleanupVisuals(vis);
        this.visuals.delete(id);
      }
    }
  }

  private syncRuneHalo(entity: CombatEntity, vis: PersistentElVisuals): void {
    const runes = activeRunesOf(entity);
    const activeMap: Record<Element, boolean> = {
      fire: runes.fire,
      ice: runes.ice,
      light: runes.light,
      dark: runes.dark,
    };
    const now = (this.scene.time?.now ?? 0) * 0.0028;
    const elems: readonly Element[] = ['fire', 'ice', 'light', 'dark'];

    elems.forEach((el, idx) => {
      const has = activeMap[el];
      const existing = vis.runeOrbs[el];
      if (!has) {
        if (existing) {
          existing.destroy();
          delete vis.runeOrbs[el];
        }
        return;
      }
      const key = elHdFxKey(ORB_KEY_BY_ELEMENT[el]);
      if (!this.scene.textures.exists(key)) return;
      const img = existing ?? this.scene.add.image(0, 0, key).setBlendMode(Phaser.BlendModes.ADD).setScale(0.24);
      vis.runeOrbs[el] = img;
      const angle = now + (idx * Math.PI) / 2;
      const ox = entity.pos.x + Math.cos(angle) * 28;
      const oy = this.screenY(entity.pos.y, entity.pos.z + 64 + Math.sin(angle) * 8);
      img.setPosition(ox, oy).setDepth(Math.round(entity.pos.y) + 3);
    });
  }

  private syncProjectiles(profile: ElementalistProfile, vis: PersistentElVisuals): void {
    const liveIds = new Set<number>();
    for (const p of profile.projectiles) {
      liveIds.add(p.id);
      let sprite = vis.projSprites.get(p.id);
      const fxName: ElementalistHdFxName =
        p.skillId === EL.jackOLantern
          ? 'el_lantern_bomb'
          : p.skillId === EL.frostyHead
            ? 'el_frosty_head'
            : p.skillId === EL.pluto
              ? 'el_pluto_cat'
              : 'el_orb_light';
      const key = elHdFxKey(fxName);
      if (!this.scene.textures.exists(key)) continue;

      if (!sprite) {
        sprite = this.scene.add
          .image(p.x, this.screenY(p.y, p.z), key)
          .setScale(p.skillId === EL.sunBurst ? 0.44 : 0.56)
          .setFlipX(p.facing < 0);
        if (p.skillId === EL.sunBurst) sprite.setBlendMode(Phaser.BlendModes.ADD);
        vis.projSprites.set(p.id, sprite);
      } else {
        sprite.setPosition(p.x, this.screenY(p.y, p.z)).setDepth(Math.round(p.y) + 4);
        if (p.skillId === EL.jackOLantern) sprite.angle += p.facing * 6;
      }
    }
    for (const [id, sprite] of vis.projSprites) {
      if (!liveIds.has(id)) {
        sprite.destroy();
        vis.projSprites.delete(id);
      }
    }
  }

  private syncZones(profile: ElementalistProfile, vis: PersistentElVisuals): void {
    const liveIds = new Set<number>();
    for (const z of profile.zones) {
      liveIds.add(z.id);
      const sy = this.screenY(z.cy, 0);

      if (z.skillId === EL.sixthElement || z.skillId === EL.astralStorm || z.skillId === EL.arcticFeast || z.skillId === EL.thunderVortex) {
        let ring = vis.zoneRings.get(z.id);
        if (!ring) {
          const ringName: ElementalistHdFxName = z.skillId === EL.thunderVortex ? 'el_thunder_ring' : 'el_sixth_circle';
          const scale = z.radius / 210;
          ring = this.createGroundRing(ringName, z.cx, sy, scale, true);
          if (ring) {
            ring.container.setDepth(Math.round(z.cy) - 2);
            vis.zoneRings.set(z.id, ring);
          }
        } else {
          ring.disc.angle += 2.4;
        }
      }

      if (z.skillId === EL.blackHole) {
        let bh = vis.blackHoleCores.get(z.id);
        const key = elHdFxKey('el_black_hole');
        if (!bh && this.scene.textures.exists(key)) {
          bh = this.scene.add
            .image(z.cx, this.screenY(z.cy, 44), key)
            .setBlendMode(Phaser.BlendModes.NORMAL)
            .setScale(0.75)
            .setDepth(Math.round(z.cy) + 6);
          vis.blackHoleCores.set(z.id, bh);
        } else if (bh) {
          bh.angle -= 4.2;
          const pulse = 0.75 + Math.sin(z.elapsedTicks * 0.25) * 0.08;
          bh.setScale(pulse);
        }
      }
    }

    for (const [id, ring] of vis.zoneRings) {
      if (!liveIds.has(id)) {
        ring.container.destroy();
        vis.zoneRings.delete(id);
      }
    }
    for (const [id, bh] of vis.blackHoleCores) {
      if (!liveIds.has(id)) {
        bh.destroy();
        vis.blackHoleCores.delete(id);
      }
    }
  }

  private playFxEvent(ev: ElementalistFxEvent): void {
    const sy = this.screenY(ev.y, ev.z);
    const depth = Math.round(ev.y) + 8;

    switch (ev.kind) {
      case 'lantern_explode':
        this.spawnImg('el_orb_fire', ev.x, sy, depth, { scaleX: 0.9, targetScaleX: 1.7, durationMs: 300 });
        this.shake(120, 0.004);
        break;
      case 'flame_strike':
        this.spawnImg('el_flame_pillar', ev.x, sy - 70, depth, { scaleX: 0.85, scaleY: 0.4, targetScaleX: 1.05, targetScaleY: 1.15, durationMs: 380, holdMs: 120 });
        this.shake(140, 0.005);
        break;
      case 'thunder_vortex':
        this.spawnImg('el_orb_light', ev.x, sy - 20, depth, { scaleX: 1.1, targetScaleX: 1.8, durationMs: 360 });
        this.shake(120, 0.004);
        break;
      case 'halloween_cast':
        this.spawnImg('el_halloween_meteor', ev.x - ev.facing * 90, sy - 220, depth + 2, {
          scaleX: 0.72,
          targetScaleX: 0.92,
          dx: ev.facing * 90,
          dy: 200,
          alpha: 0.95,
          targetAlpha: 0.95,
          durationMs: 380,
          ease: 'Quad.easeIn',
        });
        break;
      case 'halloween_impact':
        this.spawnImg('el_orb_fire', ev.x, sy - 20, depth + 1, { scaleX: 1.2, targetScaleX: 2.3, durationMs: 420 });
        this.shake(220, 0.008);
        break;
      case 'arctic_feast_wave': {
        const ox = ((ev.index ?? 0) - 2) * 52;
        this.spawnImg('el_ice_crystal', ev.x + ox, sy - 46, depth, {
          scaleX: 0.65,
          scaleY: 0.7,
          targetScaleX: 0.82,
          targetScaleY: 0.95,
          durationMs: 360,
          holdMs: 80,
        });
        break;
      }
      case 'black_hole_open':
        this.shake(120, 0.003);
        break;
      case 'black_hole_explode':
        this.spawnImg('el_void_boom', ev.x, sy - 30, depth + 4, { scaleX: 0.8, targetScaleX: 1.9, durationMs: 420 });
        this.shake(240, 0.009);
        break;
      case 'astral_storm_start':
        this.showCutin('一觉 · 陨星幻灭');
        break;
      case 'astral_meteor':
        this.spawnImg('el_astral_meteor', ev.x - 45, sy - 180, depth + 2, {
          scaleX: 0.75,
          dx: 45,
          dy: 170,
          durationMs: 260,
          ease: 'Quad.easeIn',
        });
        this.after(230, () => {
          const orb = ev.element ? ORB_KEY_BY_ELEMENT[ev.element] : 'el_orb_fire';
          this.spawnImg(orb, ev.x, sy - 10, depth + 3, { scaleX: 0.9, targetScaleX: 1.5, durationMs: 280 });
        });
        break;
      case 'astral_final':
        this.spawnImg('el_astral_meteor', ev.x - 70, sy - 240, depth + 4, {
          scaleX: 1.35,
          dx: 70,
          dy: 220,
          durationMs: 320,
          ease: 'Quad.easeIn',
        });
        this.after(300, () => {
          this.spawnImg('el_sixth_singularity', ev.x, sy - 20, depth + 5, { scaleX: 1.0, targetScaleX: 2.0, durationMs: 440 });
          this.shake(260, 0.01);
        });
        break;
      case 'sixth_element_start':
        this.showCutin('二觉 · 第六元素');
        break;
      case 'sixth_element_converge': {
        const orb = ev.element ? ORB_KEY_BY_ELEMENT[ev.element] : 'el_orb_light';
        const idx = ev.index ?? 0;
        const angles = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];
        const a = angles[idx % 4] ?? 0;
        this.spawnImg(orb, ev.x + Math.cos(a) * 140, sy - 60 + Math.sin(a) * 55, depth + 3, {
          scaleX: 0.85,
          targetScaleX: 0.4,
          dx: -Math.cos(a) * 140,
          dy: -Math.sin(a) * 55,
          durationMs: 340,
        });
        break;
      }
      case 'sixth_element_cataclysm':
        this.spawnImg('el_sixth_singularity', ev.x, sy - 40, depth + 6, { scaleX: 1.1, targetScaleX: 2.6, durationMs: 520 });
        this.spawnImg('el_void_boom', ev.x, sy - 30, depth + 5, { scaleX: 1.0, targetScaleX: 2.2, durationMs: 480 });
        this.shake(300, 0.012);
        break;
      case 'rune_lit':
        break;
    }
  }

  private cleanupVisuals(vis: PersistentElVisuals): void {
    for (const orb of Object.values(vis.runeOrbs)) orb?.destroy();
    for (const s of vis.projSprites.values()) s.destroy();
    for (const r of vis.zoneRings.values()) r.container.destroy();
    for (const b of vis.blackHoleCores.values()) b.destroy();
  }

  destroy(): void {
    for (const t of this.timers) t.destroy();
    this.timers.clear();
    for (const o of this.transients) o.destroy();
    this.transients.clear();
    for (const vis of this.visuals.values()) this.cleanupVisuals(vis);
    this.visuals.clear();
  }
}
