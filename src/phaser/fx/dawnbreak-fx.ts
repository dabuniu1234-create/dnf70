/**
 * Dawnbreak 风格战斗特效编排器：基于 dawnbreak/art/final/fx（public/assets/fx/*.webp）的叠加发光精灵系统。
 * 只读实体的位置 / 朝向 / 技能 id 做表现，不写入规则层。
 */

import { BASE_PROFESSION_SKILLS } from '../../data/skills/base';
import type { SkillType } from '../../sim/combat/skills';
import type { SimEvents } from '../../sim/events';
import Phaser from 'phaser';
import { baseSkillId, combatFxKey, type CombatFxName } from '../assets';

const baseSkillTypes = new Map(BASE_PROFESSION_SKILLS.map(skill => [skill.id, skill.type]));
const baseCastFx: Record<SkillType, CombatFxName> = {
  melee: 'slash', multi: 'slashx', projectile: 'spark', area: 'shock',
  sustained: 'aura', dash: 'dust', grab: 'burst', buff: 'aura',
};

interface SprOpts {
  flipX?: boolean;
  angle?: number;
  originX?: number;
  originY?: number;
  alpha?: number;
  tint?: number;
  blendAdd?: boolean;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  targetScale?: number;
  targetAlpha?: number;
  dx?: number;
  dy?: number;
  durationMs?: number;
  ease?: string;
}

export class DawnbreakFxController {
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  private readonly objects = new Set<Phaser.GameObjects.GameObject>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly groundY: () => number,
  ) {}

  private screenY(y: number, z: number): number {
    return this.groundY() + y - z;
  }

  private after(delayMs: number, fn: () => void): void {
    if (!this.scene.sys?.isActive()) return;
    if (delayMs <= 0) {
      fn();
      return;
    }
    const timer = this.scene.time.delayedCall(delayMs, () => {
      this.timers.delete(timer);
      if (this.scene.sys?.isActive()) fn();
    });
    this.timers.add(timer);
  }

  private spawn(fx: CombatFxName, x: number, screenY: number, depth: number, opts: SprOpts = {}): void {
    const key = combatFxKey(fx);
    if (!this.scene.textures.exists(key)) return;
    const img = this.scene.add
      .image(x, screenY, key)
      .setOrigin(opts.originX ?? 0.5, opts.originY ?? 0.5)
      .setFlipX(Boolean(opts.flipX))
      .setDepth(depth)
      .setAlpha(opts.alpha ?? 0.92);
    this.objects.add(img);
    const sx = opts.scaleX ?? opts.scale ?? 0.45;
    const sy = opts.scaleY ?? opts.scale ?? 0.45;
    img.setScale(sx, sy);
    if (opts.angle !== undefined) img.setAngle(opts.angle);
    if (opts.tint !== undefined) img.setTint(opts.tint);
    if (opts.blendAdd !== false) img.setBlendMode(Phaser.BlendModes.ADD);

    const mul = opts.targetScale ?? 1.18;
    this.scene.tweens.add({
      targets: img,
      alpha: opts.targetAlpha ?? 0,
      scaleX: sx * mul,
      scaleY: sy * mul,
      x: img.x + (opts.dx ?? 0),
      y: img.y + (opts.dy ?? 0),
      duration: opts.durationMs ?? 240,
      ease: opts.ease ?? 'Cubic.easeOut',
      onComplete: () => {
        this.objects.delete(img);
        if (img.scene) img.destroy();
      },
    });
  }

  playHitSpark(x: number, y: number, z: number, facing: 1 | -1, crit: boolean, tint = 0xffe49e): void {
    const sy = this.screenY(y, z + 26);
    const depth = Math.round(y) + 4;
    this.spawn(crit ? 'crit' : 'spark', x, sy, depth, {
      scale: crit ? 0.52 : 0.34,
      tint: crit ? 0xffd27a : tint,
      angle: ((x + z) % 60) - 30,
      durationMs: crit ? 220 : 160,
    });
    this.spawn('thrust', x, sy, depth + 0.1, {
      flipX: facing === -1,
      scaleX: crit ? 0.65 : 0.42,
      scaleY: crit ? 0.36 : 0.24,
      tint: crit ? 0xfff0b8 : tint,
      durationMs: 150,
    });
    if (crit) {
      this.spawn('shock', x, this.screenY(y, 2), depth - 0.5, {
        scaleX: 0.48,
        scaleY: 0.22,
        tint: 0xff8a3c,
        durationMs: 220,
      });
    }
  }

  playHealEffect(x: number, y: number, z: number, isHp: boolean): void {
    const tint = isHp ? 0x5cff9a : 0x64c6ff;
    const sy = this.screenY(y, z + 18);
    const depth = Math.round(y) + 2;
    this.spawn('aura', x, this.screenY(y, 0), depth, {
      originY: 0.85,
      scaleX: 0.42,
      scaleY: 0.55,
      tint,
      dy: -16,
      durationMs: 360,
    });
    this.spawn('spark', x, sy - 14, depth + 0.2, {
      scale: 0.36,
      tint,
      dy: -24,
      durationMs: 280,
    });
  }

  playSkillStart(skillId: string, x: number, y: number, z: number, facing: 1 | -1): void {
    const raw = baseSkillId(skillId);
    const id = raw.endsWith('_kb') ? raw.slice(0, -3) : raw;
    const sy = this.screenY(y, z + 28);
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 2.5;
    const front = x + facing * 54;

    const type = baseSkillTypes.get(id);
    if (type) {
      const effectX = type === 'buff' || type === 'dash' ? x : front;
      this.spawn(baseCastFx[type], effectX, sy, depth, { flipX: facing === -1, scale: 0.38, durationMs: 190 });
      return;
    }
    if (id.startsWith('sm_')) {
      // 剑魂全部技能已由 SwordmasterFxController 高清飘逸水墨特效体系独立编排，不再叠加旧通用贴图
      return;
    }
    if (id.startsWith('bz_')) {
      this.playBerserkerFx(id, x, y, sy, ground, depth, facing, front);
      return;
    }
    if (id.startsWith('as_')) {
      this.playAsuraFx(id, x, y, sy, ground, depth, facing, front);
    }
  }

  private playBerserkerFx(id: string, x: number, _y: number, sy: number, ground: number, depth: number, facing: 1 | -1, front: number): void {
    const crimson = 0xff4655;
    if (id.startsWith('bz_basic_')) {
      this.spawn('slash', front, sy, depth, { flipX: facing === -1, scale: 0.36, tint: crimson, dx: facing * 12, durationMs: 160 });
      return;
    }
    if (id === 'bz_shizijian') {
      this.after(60, () => this.spawn('crossx', x + facing * 64, sy, depth, { flipX: facing === -1, scale: 0.52, tint: crimson, durationMs: 240 }));
      return;
    }
    if (id === 'bz_bengshan') {
      this.after(140, () => {
        this.spawn('bloodwave', x + facing * 72, ground, depth, { originY: 0.9, flipX: facing === -1, scale: 0.62, tint: 0xff626c, durationMs: 300 });
        this.spawn('shock', x + facing * 72, ground, depth - 0.4, { scaleX: 0.78, scaleY: 0.32, tint: crimson, durationMs: 300 });
      });
      return;
    }
    if (id === 'bz_shihun_zhishou' || id === 'bz_miehun_zhishou') {
      this.spawn('bloodhand', front + facing * 12, sy - 6, depth, { flipX: facing === -1, scale: id === 'bz_miehun_zhishou' ? 0.64 : 0.5, tint: crimson, dx: facing * 18, durationMs: 320 });
      this.after(180, () => this.spawn('explosion', front + facing * 20, sy, depth + 0.1, { scale: 0.55, tint: 0xff6b52, durationMs: 260 }));
      return;
    }
    if (id === 'bz_nuqi' || id === 'bz_xueqi_baofa') {
      this.spawn('lava', x, ground, depth - 0.4, { scaleX: 0.85, scaleY: 0.36, tint: crimson, durationMs: 520 });
      for (let i = 0; i < 3; i++) {
        this.after(i * 110, () => {
          this.spawn('bloodpillar', x + (i - 1) * 48, ground, depth, { originY: 0.95, scale: 0.62, tint: 0xff5a64, durationMs: 360 });
        });
      }
      return;
    }
    if (id === 'bz_xuejian') {
      this.after(90, () => {
        this.spawn('bz_bloodsword', x + facing * 82, sy, depth, { flipX: facing === -1, scale: 0.72, tint: 0xff6677, dx: facing * 36, durationMs: 300 });
      });
      return;
    }
    if (id === 'bz_dabeng' || id === 'bz_yuxue_zhinu' || id === 'bz_mosha_xueyun') {
      this.after(120, () => {
        this.spawn('lava', front + facing * 30, ground, depth - 0.3, { scaleX: 0.98, scaleY: 0.42, tint: crimson, durationMs: 650 });
        this.spawn('bloodpillar', front + facing * 30, ground, depth, { originY: 0.96, scale: 0.84, tint: 0xff4458, durationMs: 480 });
        this.spawn('explosion', front + facing * 30, sy, depth + 0.2, { scale: 0.82, tint: 0xff8060, durationMs: 380 });
      });
      return;
    }
    if (id === 'bz_daxi') {
      this.spawn('vortex', front + facing * 24, sy, depth, { flipX: facing === -1, scale: 0.72, tint: crimson, durationMs: 460 });
      this.after(260, () => this.spawn('slashx', front + facing * 36, sy, depth + 0.1, { flipX: facing === -1, scale: 0.78, tint: 0xff707a, durationMs: 260 }));
      return;
    }
    if (id === 'bz_moyu_xuesha' || id === 'bz_xuemo_shitian') {
      this.spawn('bz_demon', x, ground - 26, depth, { originY: 0.88, flipX: facing === -1, scale: 0.88, tint: 0xff3b52, durationMs: 620 });
      this.spawn('bloodpillar', x + facing * 64, ground, depth + 0.2, { originY: 0.95, scale: 0.9, tint: crimson, durationMs: 560 });
      return;
    }
    if (id === 'bz_baozou' || id === 'bz_xuezhi_kuangbao' || id === 'bz_shixue' || id === 'bz_siwang_kangju') {
      this.spawn('aura', x, ground, depth, { originY: 0.88, scale: 0.56, tint: crimson, durationMs: 440 });
      this.spawn('shock', x, ground, depth - 0.2, { scaleX: 0.62, scaleY: 0.26, tint: 0xff707a, durationMs: 320 });
    }
  }

  private playAsuraFx(id: string, x: number, _y: number, sy: number, ground: number, depth: number, facing: 1 | -1, front: number): void {
    const waveCol = 0xa892ff;
    const iceCol = 0x7ae2ff;
    const fireCol = 0xff7d38;
    const thunderCol = 0x9ceeff;

    if (id.startsWith('as_basic_')) {
      this.spawn('slash', front, sy, depth, { flipX: facing === -1, scale: 0.34, tint: waveCol, dx: facing * 14, durationMs: 160 });
      return;
    }
    if (id === 'as_wave') {
      this.spawn('wave', front + facing * 12, ground, depth, { originY: 0.92, flipX: facing === -1, scale: 0.54, tint: waveCol, dx: facing * 96, durationMs: 340 });
      return;
    }
    if (id === 'as_orb') {
      this.spawn('darkorb', front, sy, depth, { scale: 0.42, tint: 0xc29cff, durationMs: 280 });
      this.spawn('rune', front, sy, depth - 0.1, { scale: 0.48, tint: waveCol, durationMs: 300 });
      return;
    }
    if (id === 'as_evil') {
      this.after(90, () => {
        this.spawn('wave', front + facing * 18, ground, depth, { originY: 0.92, flipX: facing === -1, scale: 0.78, tint: 0xc4a6ff, dx: facing * 120, durationMs: 380 });
        this.spawn('slash', front + facing * 10, sy, depth + 0.1, { flipX: facing === -1, scale: 0.68, tint: thunderCol, durationMs: 280 });
      });
      return;
    }
    if (id === 'as_burst' || id === 'as_musou') {
      this.spawn('shock', x, ground, depth - 0.2, { scaleX: 0.96, scaleY: 0.4, tint: waveCol, durationMs: 360 });
      this.spawn('burst', x, sy, depth + 0.1, { scale: id === 'as_musou' ? 0.78 : 0.6, tint: thunderCol, durationMs: 320 });
      return;
    }
    if (id === 'as_ice' || id === 'as_ice2') {
      const count = id === 'as_ice2' ? 4 : 3;
      for (let i = 0; i < count; i++) {
        this.after(i * 110, () => {
          this.spawn(i % 2 === 0 ? 'icespike' : 'icewall', front + facing * (i * 44), ground, depth, {
            originY: 0.92,
            flipX: facing === -1,
            scale: id === 'as_ice2' ? 0.64 : 0.48,
            tint: iceCol,
            durationMs: 380,
          });
        });
      }
      this.spawn('frost', front + facing * 40, ground, depth - 0.2, { scaleX: 0.76, scaleY: 0.34, tint: iceCol, durationMs: 460 });
      return;
    }
    if (id === 'as_fire') {
      for (let i = 0; i < 3; i++) {
        this.after(i * 120, () => {
          this.spawn('flame', front + facing * (i * 48), ground, depth, { originY: 0.9, scale: 0.56 + i * 0.08, tint: fireCol, durationMs: 360 });
          this.spawn('explosion', front + facing * (i * 48), sy, depth + 0.1, { scale: 0.52, tint: 0xffb347, durationMs: 280 });
        });
      }
      return;
    }
    if (id === 'as_array' || id === 'as_fudo') {
      const cx = front + facing * 28;
      this.spawn('hexagram', cx, ground, depth - 0.4, { scaleX: 0.92, scaleY: 0.4, tint: waveCol, durationMs: 780 });
      this.spawn('fudo', cx, sy - 10, depth, { scale: id === 'as_fudo' ? 0.72 : 0.56, tint: 0xd0b8ff, durationMs: 720 });
      return;
    }
    if (id === 'as_thunder' || id === 'as_awaken') {
      const cx = front + facing * 34;
      this.spawn('as_vajra', x, sy - 64, depth + 0.3, { scale: 0.6, tint: thunderCol, durationMs: 640 });
      this.spawn('as_raijin', cx, ground, depth - 0.2, { scaleX: 0.95, scaleY: 0.42, tint: waveCol, durationMs: 680 });
      this.after(140, () => {
        this.spawn('thunderbolt', cx, ground, depth + 0.2, { originY: 0.96, scale: 0.78, tint: thunderCol, durationMs: 420 });
        this.spawn('lightning', cx + facing * 32, ground, depth + 0.2, { originY: 0.96, scale: 0.68, tint: 0xffffff, durationMs: 360 });
      });
      return;
    }
    if (id === 'as_mark') {
      this.spawn('aura', x, ground, depth, { originY: 0.88, scale: 0.54, tint: waveCol, durationMs: 420 });
      this.spawn('orb', x, sy - 16, depth + 0.2, { scale: 0.44, tint: thunderCol, durationMs: 360 });
    }
  }

  /** 武器特殊效果触发视觉演出（13 种神兵触发 + 琥珀金触发飘字） */
  playWeaponProc(ev: SimEvents['weapon:proc']): void {
    const { x, y, z, kind, label } = ev;
    const sy = this.screenY(y, z);
    const ground = this.screenY(y, 2);
    const depth = Math.round(y) + 6;

    switch (kind) {
      case 'meteor': {
        this.spawn('fireball', x + 90, sy - 160, depth + 0.3, {
          scale: 0.68,
          tint: 0xff8a2a,
          angle: 135,
          dx: -90,
          dy: 155,
          durationMs: 170,
          ease: 'Cubic.easeIn',
          targetScale: 1.05,
        });
        this.after(145, () => {
          this.spawn('explosion', x, sy, depth + 0.2, { scale: 0.78, tint: 0xff7b29, durationMs: 360 });
          this.spawn('flame', x, ground, depth + 0.1, { originY: 0.9, scale: 0.64, tint: 0xffb347, durationMs: 400 });
          this.spawn('shock', x, ground, depth - 0.1, { scaleX: 0.85, scaleY: 0.36, tint: 0xff6a2a, durationMs: 320 });
        });
        break;
      }
      case 'lightning': {
        this.spawn('thunderbolt', x, ground, depth + 0.2, { originY: 0.96, scale: 0.72, tint: 0x8ad8ff, durationMs: 340 });
        this.spawn('lightning', x + 10, ground, depth + 0.3, { originY: 0.96, scale: 0.58, tint: 0xeefaff, durationMs: 280 });
        this.spawn('spark', x, sy, depth + 0.4, { scale: 0.52, tint: 0xa8e6ff, durationMs: 240 });
        break;
      }
      case 'red_lightning': {
        this.spawn('thunderbolt', x, ground, depth + 0.2, { originY: 0.96, scale: 0.86, tint: 0xff3a2a, durationMs: 420 });
        this.spawn('lightning', x - 14, ground, depth + 0.3, { originY: 0.96, scale: 0.72, tint: 0xff8a6a, durationMs: 360 });
        this.spawn('explosion', x, sy, depth + 0.4, { scale: 0.66, tint: 0xff3a3a, durationMs: 300 });
        break;
      }
      case 'explosion': {
        this.spawn('explosion', x, sy, depth + 0.2, { scale: 0.76, tint: 0xff7a2a, durationMs: 340 });
        this.spawn('flame', x, ground, depth + 0.1, { originY: 0.9, scale: 0.58, tint: 0xffc04a, durationMs: 320 });
        this.spawn('shock', x, ground, depth - 0.1, { scaleX: 0.78, scaleY: 0.34, tint: 0xff6a2a, durationMs: 280 });
        break;
      }
      case 'blood_butterfly': {
        this.spawn('bloodwave', x, sy, depth + 0.1, { scale: 0.62, tint: 0xff3a5a, durationMs: 360 });
        for (let i = 0; i < 6; i++) {
          const ang = (Math.PI * 2 * i) / 6;
          this.spawn('spark', x + Math.cos(ang) * 18, sy + Math.sin(ang) * 10, depth + 0.3, {
            scale: 0.34,
            tint: i % 2 === 0 ? 0xff4060 : 0xff9ab0,
            dx: Math.cos(ang) * 62,
            dy: Math.sin(ang) * 30 - 18,
            durationMs: 420,
          });
        }
        break;
      }
      case 'poison_mist': {
        this.spawn('frost', x, ground, depth - 0.1, { scaleX: 0.88, scaleY: 0.4, tint: 0x52e88a, durationMs: 520 });
        this.spawn('vortex', x, sy, depth + 0.1, { scale: 0.62, tint: 0x4ad87a, durationMs: 460 });
        break;
      }
      case 'dark_slash': {
        this.spawn('crossx', x, sy, depth + 0.2, { scale: 0.66, tint: 0xc05aff, durationMs: 300 });
        this.spawn('darkorb', x, sy, depth + 0.1, { scale: 0.48, tint: 0x8a30d8, durationMs: 340 });
        break;
      }
      case 'ghost_scream': {
        this.spawn('darkorb', x, sy - 8, depth + 0.2, { scale: 0.72, tint: 0x7ce6ff, durationMs: 420 });
        this.spawn('vortex', x, sy, depth + 0.1, { scale: 0.78, tint: 0x58a8ff, durationMs: 380 });
        this.spawn('shock', x, ground, depth - 0.1, { scaleX: 0.86, scaleY: 0.38, tint: 0x98e4ff, durationMs: 340 });
        break;
      }
      case 'dimension_slash': {
        this.spawn('slashx', x, sy, depth + 0.3, { scale: 0.84, tint: 0xd08aff, durationMs: 340 });
        this.spawn('crossx', x, sy, depth + 0.4, { scale: 0.74, tint: 0xffffff, durationMs: 280 });
        this.spawn('hexagram', x, ground, depth - 0.1, { scaleX: 0.76, scaleY: 0.34, tint: 0xa04aff, durationMs: 420 });
        break;
      }
      case 'holy_swords': {
        this.spawn('hexagram', x, ground, depth - 0.1, { scaleX: 0.96, scaleY: 0.42, tint: 0xffe89a, durationMs: 620 });
        this.spawn('pillar', x, ground, depth + 0.1, { originY: 0.92, scale: 0.78, tint: 0xfff4c8, durationMs: 520 });
        this.spawn('swordrain', x, sy - 36, depth + 0.3, { scale: 0.72, tint: 0xffe89a, dy: 34, durationMs: 460 });
        break;
      }
      case 'ice_prison': {
        this.spawn('icespike', x, ground, depth + 0.2, { originY: 0.92, scale: 0.64, tint: 0x8be4ff, durationMs: 460 });
        this.spawn('frost', x, ground, depth - 0.1, { scaleX: 0.82, scaleY: 0.36, tint: 0xa8f0ff, durationMs: 520 });
        break;
      }
      case 'burn_flare': {
        this.spawn('flame', x, ground, depth + 0.2, { originY: 0.9, scale: 0.62, tint: 0xff7a2a, durationMs: 380 });
        this.spawn('burst', x, sy, depth + 0.3, { scale: 0.54, tint: 0xffc25c, durationMs: 280 });
        break;
      }
      case 'rune_burst': {
        this.spawn('rune', x, sy, depth + 0.2, { scale: 0.62, tint: 0xffd86b, durationMs: 460 });
        this.spawn('pillar', x, ground, depth + 0.1, { originY: 0.92, scale: 0.56, tint: 0xffe69a, durationMs: 380 });
        break;
      }
    }

    if (label && this.scene.sys?.isActive()) {
      const text = this.scene.add
        .text(x, sy - 46, label, {
          resolution: this.scene.cameras.main.zoom,
          fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
          fontSize: '14px',
          fontStyle: 'bold',
          color: '#ffe07d',
          stroke: '#1b1106',
          strokeThickness: 3,
        })
        .setOrigin(0.5, 1)
        .setDepth(10005);
      this.objects.add(text);
      this.scene.tweens.add({
        targets: text,
        y: text.y - 36,
        alpha: 0,
        duration: 780,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          this.objects.delete(text);
          if (text.scene) text.destroy();
        },
      });
    }
  }

  destroy(): void {
    for (const timer of this.timers) timer.remove(false);
    this.timers.clear();
    for (const obj of this.objects) {
      if (obj.scene) obj.destroy();
    }
    this.objects.clear();
  }
}
