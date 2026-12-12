/**
 * 剑魂「飘逸水墨剑圣」高清技能特效编排器：
 * - 优先使用 public/assets/fx/swordmaster/*.webp 18 张高清抗锯齿水墨剑气 / 神剑 / 碎镜剑痕 / 剑神 Cut-in 贴图；
 * - 若在极简/无贴图环境下自动优雅降级至程序化 FxTextureLibrary，绝不抛错；
 * - 完整编排：拔刀360°水墨满月刀幕、大拔刀全屏碎镜剑网、猛龙双色流光与水墨流云、破军彗星长尾、
 *   剑舞巨型苍蓝剑气浪、破空斩14道全屏星芒、暴风式16把插地神剑阵与折线瞬闪、流星落实时准星与火莲剑雨、
 *   万剑归宗30s背后8把悬浮仙剑翼 + 普攻联动飞剑 + 二段「万剑诀」苍蓝满月贯日终结；
 * - 配套 Web Audio 程序化打击音效（swordmasterSfx）。
 */

import Phaser from 'phaser';
import { baseSkillId, smFxKey, type SwordmasterFxName } from '../assets';
import { FxTextureLibrary } from './library';
import { FX_PALETTES, paletteForWeapon } from './palettes';
import type { FxColors } from './painters';
import { swordmasterSfx } from './swordmaster-sfx';

const STAGE_BG_DIM_DEPTH = -20;
const SCREEN_FLASH_DEPTH = 9500;
const CUTIN_DEPTH = 9200;

const SACRED_SWORDS: readonly SwordmasterFxName[] = [
  'sword_sacred_1',
  'sword_sacred_2',
  'sword_sacred_3',
  'sword_sacred_4',
];

/** 背后 8 把悬浮仙剑翼的扇形排布（复刻剑神万剑归宗孔雀开屏飘逸感） */
const BACK_WING_LAYOUT: readonly {
  readonly sword: SwordmasterFxName;
  readonly ox: number;
  readonly oz: number;
  readonly angleDeg: number;
  readonly scale: number;
  readonly phase: number;
}[] = [
  { sword: 'sword_sacred_1', ox: -36, oz: 72, angleDeg: -56, scale: 0.34, phase: 0.0 },
  { sword: 'sword_sacred_3', ox: -28, oz: 86, angleDeg: -36, scale: 0.38, phase: 0.9 },
  { sword: 'sword_sacred_2', ox: -18, oz: 96, angleDeg: -18, scale: 0.36, phase: 1.8 },
  { sword: 'sword_sacred_4', ox: -4, oz: 102, angleDeg: -4, scale: 0.4, phase: 2.7 },
  { sword: 'sword_sacred_1', ox: 12, oz: 98, angleDeg: 14, scale: 0.37, phase: 3.6 },
  { sword: 'sword_sacred_3', ox: 24, oz: 88, angleDeg: 32, scale: 0.38, phase: 4.5 },
  { sword: 'sword_sacred_2', ox: 34, oz: 74, angleDeg: 50, scale: 0.34, phase: 5.4 },
];

export class SwordmasterFxController {
  private readonly lib: FxTextureLibrary;
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  private readonly objects = new Set<Phaser.GameObjects.GameObject>();
  /** 角色背后常驻的万剑归宗悬浮仙剑翼（按 casterId 管理） */
  private readonly wanjianWings = new Map<number, Phaser.GameObjects.Image[]>();
  /** 流星落滞空期地面实时锁定准星（按 casterId 管理） */
  private readonly meteorReticles = new Map<number, Phaser.GameObjects.Image>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly groundY: () => number,
  ) {
    this.lib = new FxTextureLibrary(scene);
  }

  private screenY(y: number, z: number): number {
    return this.groundY() + y - z;
  }

  private track<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.objects.add(obj);
    return obj;
  }

  private dispose(obj: Phaser.GameObjects.GameObject): void {
    this.objects.delete(obj);
    if (obj.scene) obj.destroy();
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

  private hasSmTex(name: SwordmasterFxName): boolean {
    return this.scene.textures.exists(smFxKey(name));
  }

  private weaponTint(weapon?: string): number | undefined {
    if (weapon === 'katana') return 0xffe4ec;
    if (weapon === 'greatsword') return 0xd2e8ff;
    if (weapon === 'blunt') return 0xffe8b8;
    if (weapon === 'shortsword') return 0xd8f6ff;
    return undefined;
  }

  private spawnSprite(
    key: string,
    x: number,
    screenY: number,
    depth: number,
    options: {
      flipX?: boolean;
      flipY?: boolean;
      angle?: number;
      targetAngle?: number;
      originX?: number;
      originY?: number;
      alpha?: number;
      scaleX?: number;
      scaleY?: number;
      tint?: number;
      blendAdd?: boolean;
      durationMs?: number;
      holdMs?: number;
      targetAlpha?: number;
      targetScaleX?: number;
      targetScaleY?: number;
      dx?: number;
      dy?: number;
      ease?: string;
      scrollFactor?: number;
    } = {},
  ): Phaser.GameObjects.Image {
    const img = this.track(this.scene.add.image(x, screenY, key))
      .setOrigin(options.originX ?? 0.5, options.originY ?? 0.5)
      .setFlipX(Boolean(options.flipX))
      .setFlipY(Boolean(options.flipY))
      .setDepth(depth)
      .setAlpha(options.alpha ?? 1)
      .setScale(options.scaleX ?? 1, options.scaleY ?? 1);
    if (options.scrollFactor !== undefined) img.setScrollFactor(options.scrollFactor);
    if (options.angle !== undefined) img.setAngle(options.angle);
    if (options.tint !== undefined) img.setTint(options.tint);
    if (options.blendAdd) img.setBlendMode(Phaser.BlendModes.ADD);

    const startFade = (): void => {
      if (!img.scene) return;
      const dur = options.durationMs ?? 200;
      const tweenCfg: Phaser.Types.Tweens.TweenBuilderConfig = {
        targets: img,
        alpha: options.targetAlpha ?? 0,
        scaleX: options.targetScaleX ?? img.scaleX * 1.08,
        scaleY: options.targetScaleY ?? img.scaleY * 1.08,
        x: img.x + (options.dx ?? 0),
        y: img.y + (options.dy ?? 0),
        duration: dur,
        ease: options.ease ?? 'Cubic.easeOut',
        onComplete: () => this.dispose(img),
      };
      if (options.targetAngle !== undefined) tweenCfg.angle = options.targetAngle;
      this.scene.tweens.add(tweenCfg);
    };

    if (options.holdMs && options.holdMs > 0) {
      this.after(options.holdMs, startFade);
    } else {
      startFade();
    }
    return img;
  }

  /** 觉醒 / 破极兵刃：柔和羽化原创银发水墨剑神 Cut-in 横幅（不挡操作视野） */
  playAwakenCutin(title: string, side: 'left' | 'center' = 'left'): void {
    swordmasterSfx.awakenCutin();
    const cam = this.scene.cameras.main;
    if (this.hasSmTex('sm_cutin')) {
      const targetX = side === 'center' ? cam.width * 0.48 : cam.width * 0.24;
      const startX = targetX - 90;
      const y = cam.height * 0.54;
      const img = this.track(this.scene.add.image(startX, y, smFxKey('sm_cutin')))
        .setScrollFactor(0)
        .setDepth(CUTIN_DEPTH)
        .setScale(0.78)
        .setAlpha(0);
      this.scene.tweens.add({
        targets: img,
        x: targetX,
        alpha: 0.92,
        scale: 0.84,
        duration: 180,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          this.after(420, () => {
            if (!img.scene) return;
            this.scene.tweens.add({
              targets: img,
              x: targetX + 36,
              alpha: 0,
              duration: 240,
              ease: 'Quad.easeIn',
              onComplete: () => this.dispose(img),
            });
          });
        },
      });
    }
    // 飘逸细长技能名水墨印记
    const label = this.track(
      this.scene.add
        .text(cam.width * 0.24, cam.height * 0.78, title, {
          fontFamily: '"Microsoft YaHei UI", "PingFang SC", serif',
          fontSize: '20px',
          fontStyle: 'bold',
          color: '#e8f8ff',
          stroke: '#0a192f',
          strokeThickness: 5,
          letterSpacing: 4,
        })
        .setOrigin(0.5, 0.5)
        .setScrollFactor(0)
        .setDepth(CUTIN_DEPTH + 1)
        .setAlpha(0),
    );
    this.scene.tweens.add({
      targets: label,
      alpha: 0.95,
      x: cam.width * 0.27,
      duration: 160,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.after(440, () => {
          if (!label.scene) return;
          this.scene.tweens.add({
            targets: label,
            alpha: 0,
            duration: 240,
            onComplete: () => this.dispose(label),
          });
        });
      },
    });
  }

  /** 觉醒背景压暗（depth -20：压暗舞台背景与地面，保持角色、剑阵与刀光纯亮） */
  darkenScreen(holdMs: number, targetAlpha = 0.56): void {
    const cam = this.scene.cameras.main;
    const dim = this.track(this.scene.add.rectangle(0, 0, cam.width + 64, cam.height + 64, 0x050b18, 1))
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(STAGE_BG_DIM_DEPTH)
      .setAlpha(0);
    this.scene.tweens.add({
      targets: dim,
      alpha: targetAlpha,
      duration: 140,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.after(holdMs, () => {
          if (!dim.scene) return;
          this.scene.tweens.add({
            targets: dim,
            alpha: 0,
            duration: 300,
            ease: 'Quad.easeIn',
            onComplete: () => this.dispose(dim),
          });
        });
      },
    });
  }

  /** 瞬时冰白闪光 */
  screenFlash(alpha = 0.4, durationMs = 95): void {
    const cam = this.scene.cameras.main;
    const flash = this.track(this.scene.add.rectangle(0, 0, cam.width + 64, cam.height + 64, 0xe8f8ff, 1))
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(SCREEN_FLASH_DEPTH)
      .setAlpha(alpha)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({
      targets: flash,
      alpha: 0,
      duration: durationMs,
      onComplete: () => this.dispose(flash),
    });
  }

  /** 斩后飘散的细碎剑气星屑（赋予画面轻灵留白与余韵） */
  private spawnSwordMotes(x: number, screenY: number, depth: number, count: number, spreadX: number, spreadY: number, color = 0xbef2ff): void {
    if (!this.scene.textures.exists('px')) return;
    for (let i = 0; i < count; i++) {
      const ox = (Math.random() - 0.5) * spreadX;
      const oy = (Math.random() - 0.5) * spreadY;
      const sz = 1.6 + Math.random() * 2.2;
      this.spawnSprite('px', x + ox, screenY + oy, depth + 0.5, {
        tint: i % 3 === 0 ? 0xffffff : color,
        blendAdd: true,
        scaleX: sz,
        scaleY: sz,
        targetScaleX: 0.4,
        targetScaleY: 0.4,
        dx: ox * 0.4 + (Math.random() - 0.5) * 32,
        dy: -16 - Math.random() * 26,
        alpha: 0.9,
        durationMs: 320 + Math.random() * 260,
        ease: 'Quad.easeOut',
      });
    }
  }

  /** 水墨流云气弧（落地风压/拔刀余风/猛龙旋风） */
  private spawnInkCloud(x: number, y: number, facing: 1 | -1, scale = 0.52, alpha = 0.72, durationMs = 340): void {
    if (!this.hasSmTex('ink_cloud_arc')) {
      this.playDust(x, y, facing);
      return;
    }
    this.spawnSprite(smFxKey('ink_cloud_arc'), x, this.screenY(y, 8), Math.round(y) - 0.15, {
      flipX: facing === -1,
      scaleX: scale,
      scaleY: scale * 0.85,
      targetScaleX: scale * 1.32,
      targetScaleY: scale * 1.02,
      alpha,
      dx: -facing * 26,
      durationMs,
      ease: 'Cubic.easeOut',
    });
  }

  /** 起跳 / 落地 / 突进灰白尘土 */
  playDust(x: number, y: number, facing: 1 | -1 = 1): void {
    const key = this.lib.dust(30, 14, FX_PALETTES.dust.main);
    this.spawnSprite(key, x - facing * 8, this.screenY(y, 2), Math.round(y) - 0.2, {
      alpha: 0.8,
      dx: -facing * 16,
      targetScaleX: 1.28,
      targetScaleY: 0.85,
      durationMs: 220,
    });
  }

  /** 命中火花（三层交叉闪光，暴击放大金白十字，光剑随机电弧） */
  playHitSpark(x: number, y: number, z: number, crit: boolean, weapon?: string): void {
    const c = crit ? FX_PALETTES.crit : paletteForWeapon(weapon);
    const key = this.lib.cross(crit ? 36 : 24, c);
    const sy = this.screenY(y, z + 24);
    this.spawnSprite(key, x, sy, Math.round(y) + 1.2, {
      angle: ((x + z) % 45) - 22,
      blendAdd: true,
      durationMs: crit ? 220 : 150,
      scaleX: crit ? 1.22 : 0.95,
      scaleY: crit ? 1.22 : 0.95,
      targetScaleX: crit ? 1.48 : 1.12,
      targetScaleY: crit ? 1.48 : 1.12,
    });
    if ((weapon === 'light' || weapon === undefined) && (crit || Math.round(x + z) % 3 === 0)) {
      const boltKey = this.lib.bolt(18, 40, Math.round(x + z), FX_PALETTES.lightsabre);
      this.spawnSprite(boltKey, x, sy - 4, Math.round(y) + 1.3, {
        blendAdd: true,
        alpha: 0.88,
        durationMs: 140,
      });
    }
  }

  /** 切武器瞬闪与文字提示（疾影手） */
  playWeaponSwitch(x: number, y: number, z: number, weaponName: string, proc: boolean): void {
    swordmasterSfx.unsheathe();
    const key = this.lib.ring(28, 10, 2, FX_PALETTES.lightsabre);
    this.spawnSprite(key, x, this.screenY(y, z + 28), Math.round(y) + 1.1, {
      blendAdd: true,
      durationMs: 180,
      targetScaleX: 1.5,
      targetScaleY: 1.5,
    });
    const label = proc ? `${weaponName} · 疾影手` : weaponName;
    const text = this.track(
      this.scene.add
        .text(x, this.screenY(y, z + 72), label, {
          fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: proc ? '#9fe8ff' : '#e2e8f0',
          stroke: '#0b0e14',
          strokeThickness: 3,
        })
        .setOrigin(0.5, 1)
        .setDepth(10000),
    );
    this.scene.tweens.add({
      targets: text,
      y: text.y - 24,
      alpha: 0,
      duration: 620,
      ease: 'Cubic.easeOut',
      onComplete: () => this.dispose(text),
    });
  }

  /** 全屏碎镜式纵横纯白剑痕网（大拔刀 / 万剑诀复刻视频 00:24 / 00:53 / 01:14） */
  private playScreenCrackNet(centerX: number, centerY: number, depth: number, count = 13): void {
    swordmasterSfx.screenCrack();
    if (!this.hasSmTex('screen_crack_slash')) return;
    const cam = this.scene.cameras.main;
    const baseX = Math.max(cam.scrollX + 160, Math.min(cam.scrollX + cam.width - 160, centerX));
    for (let i = 0; i < count; i++) {
      const delay = i < 6 ? i * 16 : 60 + (i - 6) * 20;
      const angle = ((i * 47 + 19) % 180) - 90;
      const ox = ((i % 5) - 2) * 115 + (Math.random() - 0.5) * 60;
      const oy = ((i % 3) - 1) * 72 + (Math.random() - 0.5) * 44;
      const sx = 1.05 + (i % 4) * 0.32;
      const sy = i % 3 === 0 ? 1.15 : 0.62;
      this.after(delay, () => {
        this.spawnSprite(smFxKey('screen_crack_slash'), baseX + ox, centerY + oy, Math.max(depth + 20, 8200 + i), {
          angle,
          scaleX: sx,
          scaleY: sy,
          targetScaleX: sx * 1.12,
          targetScaleY: sy * 0.35,
          blendAdd: true,
          alpha: 0.96,
          holdMs: 95,
          durationMs: 240,
          ease: 'Quad.easeIn',
        });
      });
    }
    this.spawnSwordMotes(centerX, centerY, depth + 5, 22, 340, 180, 0xe8f9ff);
  }

  /** 暴风式一觉：地面冰蓝法环 + 16 把修长神剑从天垂直插地 + 每把专属垂直冰蓝光柱（复刻视频 00:39） */
  private spawnBaofengSwordCircle(x: number, y: number): void {
    const depthBase = Math.round(y);
    if (this.hasSmTex('baofeng_circle')) {
      this.spawnSprite(smFxKey('baofeng_circle'), x, this.screenY(y, 2), depthBase - 12, {
        scaleX: 0.45,
        scaleY: 0.45,
        targetScaleX: 0.92,
        targetScaleY: 0.88,
        blendAdd: true,
        alpha: 0.92,
        holdMs: 880,
        durationMs: 320,
      });
    }

    const total = 16;
    const rx = 175;
    const ry = 58;
    for (let i = 0; i < total; i++) {
      const a = (i / total) * Math.PI * 2;
      const sx = x + Math.cos(a) * rx;
      const syWorld = y + Math.sin(a) * ry;
      const groundScreenY = this.screenY(syWorld, 2);
      const swordTex = SACRED_SWORDS[i % SACRED_SWORDS.length]!;
      const delay = 25 + (i % 8) * 26;

      this.after(delay, () => {
        if (i % 2 === 0) swordmasterSfx.swordPlant(i);
        // 垂直冰蓝光柱
        if (this.hasSmTex('sword_pillar_glow')) {
          this.spawnSprite(smFxKey('sword_pillar_glow'), sx, groundScreenY + 8, Math.round(syWorld) + 0.15, {
            originY: 0.95,
            scaleX: 0.36,
            scaleY: 0.56,
            targetScaleX: 0.24,
            targetScaleY: 0.64,
            blendAdd: true,
            alpha: 0.82,
            holdMs: 740,
            durationMs: 260,
          });
        }
        // 仙剑从上方 140px 凌空垂直插入地面
        if (this.hasSmTex(swordTex)) {
          const swordImg = this.track(this.scene.add.image(sx, groundScreenY - 140, smFxKey(swordTex)))
            .setOrigin(0.5, 0.96)
            .setDepth(Math.round(syWorld) + 0.35)
            .setScale(0.42)
            .setAlpha(0.95);
          this.scene.tweens.add({
            targets: swordImg,
            y: groundScreenY + 4,
            duration: 95,
            ease: 'Cubic.easeIn',
            onComplete: () => {
              this.after(780, () => {
                if (!swordImg.scene) return;
                this.scene.tweens.add({
                  targets: swordImg,
                  alpha: 0,
                  y: groundScreenY - 18,
                  duration: 220,
                  onComplete: () => this.dispose(swordImg),
                });
              });
            },
          });
        }
      });
    }
  }

  /** 万剑归宗剑域联动：普攻/技能时在目标区域上方自动降下 1~2 把悬浮飞剑穿刺 + 纯白星环剑网（复刻视频 01:04–01:07） */
  playWanjianAutoSword(x: number, y: number, facing: 1 | -1): void {
    const sy = this.screenY(y, 4);
    const depth = Math.round(y) + 1.4;
    const tx = x + facing * (60 + Math.random() * 70);
    const swordTex = SACRED_SWORDS[Math.floor(Math.random() * SACRED_SWORDS.length)]!;

    if (this.hasSmTex(swordTex)) {
      const img = this.track(this.scene.add.image(tx - facing * 14, sy - 160, smFxKey(swordTex)))
        .setOrigin(0.5, 0.9)
        .setDepth(depth)
        .setScale(0.42)
        .setAngle(facing * -8)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.scene.tweens.add({
        targets: img,
        x: tx,
        y: sy,
        duration: 120,
        ease: 'Cubic.easeIn',
        onComplete: () => {
          if (this.hasSmTex('sword_pillar_glow')) {
            this.spawnSprite(smFxKey('sword_pillar_glow'), tx, sy + 6, depth - 0.1, {
              originY: 0.94,
              scaleX: 0.42,
              scaleY: 0.72,
              blendAdd: true,
              alpha: 0.85,
              durationMs: 260,
            });
          }
          if (this.hasSmTex('screen_crack_slash')) {
            for (let k = 0; k < 2; k++) {
              this.spawnSprite(smFxKey('screen_crack_slash'), tx, sy - 26, depth + 0.2, {
                angle: k === 0 ? 28 : -34,
                scaleX: 0.36,
                scaleY: 0.55,
                blendAdd: true,
                durationMs: 200,
              });
            }
          }
          this.dispose(img);
        },
      });
    }
  }

  /** 二段按键触发「万剑诀·百步飞剑苍蓝满月贯日终结」（致敬视频 00:56 / 01:17） */
  playWanjianFinisher(x: number, y: number, facing: 1 | -1): void {
    this.darkenScreen(860, 0.72);
    this.screenFlash(0.55, 110);
    this.playAwakenCutin('万剑诀 · 百步飞剑', 'center');
    const cam = this.scene.cameras.main;

    // 苍蓝水墨满月流云意境幕
    if (this.hasSmTex('wanjian_moon_bg')) {
      const moon = this.track(this.scene.add.image(cam.width * 0.5, cam.height * 0.44, smFxKey('wanjian_moon_bg')))
        .setScrollFactor(0)
        .setDepth(STAGE_BG_DIM_DEPTH + 1)
        .setScale(cam.width / 620)
        .setAlpha(0)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.scene.tweens.add({
        targets: moon,
        alpha: 0.88,
        duration: 180,
        onComplete: () => {
          this.after(620, () => {
            if (!moon.scene) return;
            this.scene.tweens.add({ targets: moon, alpha: 0, duration: 320, onComplete: () => this.dispose(moon) });
          });
        },
      });
    }

    // 8 把悬浮仙剑汇聚横扫贯日
    const sy = this.screenY(y, 44);
    for (let i = 0; i < 8; i++) {
      const swordTex = SACRED_SWORDS[i % SACRED_SWORDS.length]!;
      const dy = (i - 3.5) * 20;
      this.after(60 + i * 28, () => {
        if (this.hasSmTex(swordTex)) {
          this.spawnSprite(smFxKey(swordTex), x - facing * 40, sy + dy, Math.round(y) + 4, {
            angle: facing === 1 ? -90 : 90,
            scaleX: 0.58,
            scaleY: 0.76,
            targetScaleX: 0.65,
            targetScaleY: 0.9,
            blendAdd: true,
            dx: facing * 360,
            durationMs: 260,
            ease: 'Cubic.easeIn',
          });
        }
      });
    }

    this.after(180, () => {
      this.playScreenCrackNet(x + facing * 120, sy, Math.round(y) + 8, 15);
      if (this.hasSmTex('starburst_ray')) {
        this.spawnSprite(smFxKey('starburst_ray'), x + facing * 140, sy, Math.round(y) + 9, {
          scaleX: 0.45,
          scaleY: 0.45,
          targetScaleX: 1.48,
          targetScaleY: 1.48,
          blendAdd: true,
          durationMs: 360,
        });
      }
      this.scene.cameras.main.shake(180, 0.007);
    });
  }

  /** 每帧同步：万剑归宗 30s 背后悬浮仙剑羽翼 + 流星落滞空期地面实时锁定准星 */
  syncPersistentVisuals(
    casterId: number,
    x: number,
    y: number,
    z: number,
    facing: 1 | -1,
    tick: number,
    hasWanjianAura: boolean,
    isLiuxingAirborne: boolean,
  ): void {
    // 1. 背后 7 把悬浮仙剑翼（复刻视频 00:37 / 01:03）
    if (hasWanjianAura) {
      let wings = this.wanjianWings.get(casterId);
      if (!wings) {
        wings = [];
        for (const slot of BACK_WING_LAYOUT) {
          if (!this.hasSmTex(slot.sword)) continue;
          const img = this.track(this.scene.add.image(x, this.screenY(y, z + slot.oz), smFxKey(slot.sword)))
            .setOrigin(0.5, 0.5)
            .setScale(slot.scale)
            .setAlpha(0.92);
          wings.push(img);
        }
        this.wanjianWings.set(casterId, wings);
      }
      const depthBack = Math.round(y) - 0.6;
      for (let i = 0; i < wings.length; i++) {
        const img = wings[i]!;
        const slot = BACK_WING_LAYOUT[i]!;
        if (!img.scene) continue;
        const bob = Math.sin(tick * 0.09 + slot.phase) * 4.5;
        const wx = x + slot.ox * facing - facing * 8;
        const wz = z + slot.oz + bob;
        img.setPosition(wx, this.screenY(y, wz));
        img.setAngle(slot.angleDeg * facing + Math.sin(tick * 0.07 + slot.phase) * 3);
        img.setDepth(depthBack - i * 0.01);
        img.setAlpha(z > 220 ? 0.15 : 0.88 + 0.1 * Math.sin(tick * 0.12 + slot.phase));
      }
    } else if (this.wanjianWings.has(casterId)) {
      const wings = this.wanjianWings.get(casterId)!;
      for (const img of wings) this.dispose(img);
      this.wanjianWings.delete(casterId);
    }

    // 2. 流星落冲天滞空期间：地面可随方向键移动的青金风压环 + 冰蓝锁定准星（复刻视频 00:46）
    if (isLiuxingAirborne && this.hasSmTex('meteor_reticle')) {
      let ret = this.meteorReticles.get(casterId);
      if (!ret || !ret.scene) {
        ret = this.track(this.scene.add.image(x, this.screenY(y, 2), smFxKey('meteor_reticle')))
          .setOrigin(0.5, 0.5)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setScale(1.18)
          .setAlpha(0.92);
        this.meteorReticles.set(casterId, ret);
      }
      ret.setPosition(x, this.screenY(y, 2));
      ret.setDepth(Math.round(y) - 0.3);
      ret.setScale(1.14 + 0.08 * Math.sin(tick * 0.22), 1.08 + 0.06 * Math.sin(tick * 0.22));
    } else if (this.meteorReticles.has(casterId)) {
      this.dispose(this.meteorReticles.get(casterId)!);
      this.meteorReticles.delete(casterId);
    }
  }

  /** 起手瞬间（skill:cast）：处理瞬发增益 / 觉醒 Cut-in / 剑阵 / 冲天起跳 */
  playCastStart(skillId: string, x: number, y: number, z: number, facing: 1 | -1, _weapon?: string): void {
    const base = baseSkillId(skillId);
    const sy = this.screenY(y, z);
    const depth = Math.round(y) + 0.85;

    switch (base) {
      case 'sm_uppercut':
      case 'sm_pojun':
      case 'sm_zhanlong':
        this.armorPulse(x, sy, depth - 0.1);
        this.spawnInkCloud(x - facing * 14, y, facing, 0.42, 0.65, 240);
        swordmasterSfx.slash(false);
        break;
      case 'sm_backstep':
        this.spawnInkCloud(x, y, facing, 0.36, 0.58, 220);
        break;
      case 'sm_badao':
      case 'sm_dabadao':
        // 收刀蓄力寒光闪 + 淡青聚气风丝
        swordmasterSfx.unsheathe();
        this.spawnSwordMotes(x + facing * 10, sy - 32, depth + 0.2, 8, 42, 34, 0xd4f4ff);
        break;
      case 'sm_kazan': {
        const key = this.lib.ring(52, 20, 3, FX_PALETTES.kazan);
        this.spawnSprite(key, x, this.screenY(y, 2), depth - 0.4, { blendAdd: true, durationMs: 280, targetScaleX: 1.5, targetScaleY: 1.5 });
        break;
      }
      case 'sm_poji': {
        this.playAwakenCutin('破极兵刃', 'left');
        if (this.hasSmTex('sword_pillar_glow')) {
          this.spawnSprite(smFxKey('sword_pillar_glow'), x, sy + 6, depth + 0.3, {
            originY: 0.95,
            scaleX: 0.72,
            scaleY: 0.95,
            blendAdd: true,
            durationMs: 400,
          });
        }
        break;
      }
      case 'sm_baofeng':
        this.darkenScreen(1180, 0.58);
        this.screenFlash(0.42, 95);
        this.playAwakenCutin('极·鬼剑术 · 暴风式', 'left');
        this.spawnBaofengSwordCircle(x, y);
        break;
      case 'sm_liuxing': {
        this.darkenScreen(1460, 0.56);
        this.screenFlash(0.38, 90);
        swordmasterSfx.awakenCutin();
        // 冲天起跳垂直光柱
        if (this.hasSmTex('sword_pillar_glow')) {
          this.spawnSprite(smFxKey('sword_pillar_glow'), x, this.screenY(y, 2), depth + 0.4, {
            originY: 0.95,
            scaleX: 0.85,
            scaleY: 1.5,
            blendAdd: true,
            durationMs: 320,
          });
        }
        this.spawnInkCloud(x, y, facing, 0.78, 0.8, 360);
        break;
      }
      case 'sm_wanjian':
        this.darkenScreen(960, 0.56);
        this.screenFlash(0.4, 95);
        this.playAwakenCutin('万剑归宗', 'left');
        break;
      default:
        break;
    }
  }

  /** 规则层精确推进帧回调（在 cast.frame 真正步进时调用，完美对齐 HitStop 与真实帧率） */
  playCastFrame(skillId: string, castFrame: number, x: number, y: number, z: number, facing: 1 | -1, weapon?: string, reach = 64): void {
    const base = baseSkillId(skillId);
    const c = paletteForWeapon(weapon);
    const tint = this.weaponTint(weapon);
    const flip = facing === -1;
    const sy = this.screenY(y, z);
    const depth = Math.round(y) + 0.95;

    switch (base) {
      case 'sm_basic_1':
        if (castFrame === 4) {
          swordmasterSfx.slash(false);
          this.needleArc(x + facing * 34, sy - 34, depth, 0.46, 0.4, flip, false, -8 * facing, tint, 175);
          this.spawnSwordMotes(x + facing * 56, sy - 34, depth, 4, 34, 24);
        }
        break;
      case 'sm_basic_2':
        if (castFrame === 4) {
          swordmasterSfx.slash(false);
          this.needleArc(x + facing * 36, sy - 34, depth, 0.48, 0.42, flip, true, 12 * facing, tint, 175);
        }
        break;
      case 'sm_basic_3':
        if (castFrame === 4) {
          swordmasterSfx.slash(false);
          if (this.hasSmTex('comet_tail')) {
            this.spawnSprite(smFxKey('comet_tail'), x + facing * 48, sy - 32, depth, {
              flipX: flip,
              scaleX: 0.42,
              scaleY: 0.34,
              tint,
              blendAdd: true,
              dx: facing * 28,
              durationMs: 170,
            });
          } else {
            this.trailAt(x + facing * 34, sy - 32, depth, 92, 18, 6, c, flip, { durationMs: 170 });
          }
          this.sparkArc(x + facing * 60, sy - 32, depth + 0.1, weapon);
        }
        break;
      case 'sm_basic_4':
        if (castFrame === 5) {
          swordmasterSfx.slash(true);
          this.needleArc(x + facing * 42, sy - 34, depth, 0.62, 0.52, flip, false, -6 * facing, tint, 210);
          this.spawnInkCloud(x + facing * 22, y, facing, 0.42, 0.55, 240);
          this.spawnSwordMotes(x + facing * 66, sy - 34, depth, 7, 48, 34);
        }
        break;

      case 'sm_uppercut':
        if (castFrame === 5) {
          this.needleArc(x + facing * 30, sy - 46, depth, 0.5, 0.48, flip, false, -74 * facing, tint, 210);
          this.sparkArc(x + facing * 34, sy - 60, depth + 0.1, weapon);
        }
        break;

      case 'sm_triple':
        if (castFrame === 5 || castFrame === 11 || castFrame === 17) {
          const idx = castFrame === 5 ? 0 : castFrame === 11 ? 1 : 2;
          swordmasterSfx.slash(idx === 2);
          this.needleArc(x + facing * 36, sy - 34, depth, 0.54 + idx * 0.06, 0.44, flip, idx % 2 === 1, (idx === 2 ? -24 : 0) * facing, tint, 200);
          this.spawnInkCloud(x - facing * 12, y, facing, 0.45, 0.62, 260);
          if (idx === 2 && this.hasSmTex('jianwu_wave')) {
            this.spawnSprite(smFxKey('jianwu_wave'), x + facing * 42, sy - 36, depth + 0.15, {
              flipX: flip,
              scaleX: 0.34,
              scaleY: 0.34,
              blendAdd: true,
              dx: facing * 88,
              durationMs: 240,
            });
          }
        }
        break;

      case 'sm_silver':
        if (castFrame === 6) {
          this.needleArc(x + facing * 12, sy - 44, depth, 0.48, 0.4, flip, false, 82 * facing, tint, 190);
        }
        if (castFrame === 13) {
          swordmasterSfx.meteorImpact(false);
          if (this.hasSmTex('badao_ring')) {
            this.spawnSprite(smFxKey('badao_ring'), x + facing * 10, this.screenY(y, 4), depth - 0.2, {
              scaleX: 0.42,
              scaleY: 0.38,
              targetScaleX: 0.72,
              targetScaleY: 0.62,
              blendAdd: true,
              durationMs: 280,
            });
          }
          const crackKey = this.lib.crack(90, FX_PALETTES.dust);
          this.spawnSprite(crackKey, x + facing * 10, this.screenY(y, 1), depth - 0.5, { durationMs: 520, targetScaleX: 1, targetScaleY: 1 });
        }
        break;

      case 'sm_ghostslash':
        if (castFrame === 6) {
          swordmasterSfx.slash(true);
          this.needleArc(x + facing * 44, sy - 36, depth, 0.62, 0.58, flip, false, -14 * facing, 0xc996ff, 260);
        }
        break;

      case 'sm_wave':
        if (castFrame === 5) this.needleArc(x + facing * 26, sy - 40, depth, 0.48, 0.44, flip, false, -66 * facing, tint, 195);
        if (castFrame === 9 || castFrame === 14 || castFrame === 19) {
          if (this.hasSmTex('badao_ring')) {
            const sc = 0.28 + (castFrame - 9) * 0.025;
            this.spawnSprite(smFxKey('badao_ring'), x + facing * 34, this.screenY(y, 6), depth, {
              scaleX: sc,
              scaleY: sc * 0.8,
              targetScaleX: sc * 1.45,
              targetScaleY: sc * 1.2,
              blendAdd: true,
              durationMs: 220,
            });
          }
        }
        break;

      case 'sm_block':
        if (castFrame === 2) {
          this.needleArc(x + facing * 22, sy - 32, depth, 0.36, 0.42, flip, false, 0, 0x9cecff, 240);
        }
        break;

      case 'sm_backstep_slash':
        if (castFrame === 4) {
          swordmasterSfx.slash(false);
          this.needleArc(x + facing * 34, sy - 34, depth, 0.56, 0.44, flip, true, 8 * facing, tint, 195);
        }
        break;

      // 破军升龙击 / 破军斩龙击：淡金青白彗星长尾气浪 + 苍蓝月牙升龙弧（复刻视频 00:26 / 01:09）
      case 'sm_pojun':
      case 'sm_zhanlong':
        if (castFrame === 7 || (base === 'sm_zhanlong' && castFrame === 13)) {
          swordmasterSfx.slash(true);
          if (this.hasSmTex('comet_tail')) {
            this.spawnSprite(smFxKey('comet_tail'), x - facing * 18, sy - 28, depth, {
              flipX: flip,
              scaleX: base === 'sm_zhanlong' ? 0.88 : 0.72,
              scaleY: base === 'sm_zhanlong' ? 0.76 : 0.62,
              targetScaleX: base === 'sm_zhanlong' ? 1.1 : 0.92,
              targetScaleY: 0.52,
              blendAdd: true,
              dx: facing * 64,
              durationMs: 260,
            });
          }
          if (this.hasSmTex('slash_gold_crescent')) {
            this.spawnSprite(smFxKey('slash_gold_crescent'), x + facing * 42, sy - 32, depth + 0.15, {
              flipX: flip,
              scaleX: 0.52,
              scaleY: 0.56,
              blendAdd: true,
              dx: facing * 34,
              durationMs: 210,
            });
          }
          this.spawnInkCloud(x - facing * 28, y, facing, 0.58, 0.7, 290);
        }
        if (castFrame === (base === 'sm_zhanlong' ? 20 : 17)) {
          swordmasterSfx.badao(false);
          this.needleArc(x + facing * 42, sy - 54, depth + 0.2, 0.72, 0.78, flip, false, -68 * facing, tint, 280);
          this.spawnSwordMotes(x + facing * 52, sy - 64, depth + 0.3, 12, 80, 90);
        }
        break;

      // 拔刀斩：360° 银白水墨丝绸环形满月刀幕 + 地面流云气弧（复刻视频 00:08 / 00:34）
      case 'sm_badao':
        if (castFrame === 11) {
          swordmasterSfx.badao(false);
          this.screenFlash(0.34, 90);
          if (this.hasSmTex('badao_ring')) {
            this.spawnSprite(smFxKey('badao_ring'), x + facing * 14, sy - 26, depth + 0.25, {
              flipX: flip,
              scaleX: 0.92,
              scaleY: 0.86,
              targetScaleX: 1.42,
              targetScaleY: 1.24,
              angle: flip ? 12 : -12,
              targetAngle: flip ? -18 : 18,
              tint,
              blendAdd: true,
              alpha: 0.98,
              durationMs: 360,
              ease: 'Cubic.easeOut',
            });
            // 内圈极速白锋残环增强飘逸层叠感
            this.spawnSprite(smFxKey('badao_ring'), x + facing * 14, sy - 24, depth + 0.3, {
              flipX: !flip,
              scaleX: 0.72,
              scaleY: 0.68,
              targetScaleX: 1.18,
              targetScaleY: 1.05,
              blendAdd: true,
              alpha: 0.82,
              durationMs: 260,
            });
          } else {
            this.arcAt(x + facing * 78, sy - 32, depth, 248, 82, true, 1, 11, 140, c, flip, { durationMs: 320 });
          }
          this.spawnInkCloud(x - facing * 42, y, facing, 0.75, 0.72, 420);
          this.spawnInkCloud(x + facing * 64, y, (facing === 1 ? -1 : 1), 0.68, 0.66, 390);
          this.spawnSwordMotes(x + facing * 20, sy - 30, depth + 0.4, 16, 240, 90);
          this.scene.cameras.main.shake(95, 0.0034);
        }
        break;

      // 破空拔刀斩（大拔刀）：苍蓝宽弧居合大斩 + 全屏碎镜式 14 道纵横纯白剑痕网（复刻视频 00:24 / 00:53 / 01:14）
      case 'sm_dabadao':
        if (castFrame === 13) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.46, 105);
          if (this.hasSmTex('badao_ring')) {
            this.spawnSprite(smFxKey('badao_ring'), x + facing * 28, sy - 28, depth + 0.25, {
              flipX: flip,
              scaleX: 1.06,
              scaleY: 0.96,
              targetScaleX: 1.56,
              targetScaleY: 1.32,
              tint,
              blendAdd: true,
              durationMs: 360,
            });
          }
          this.after(45, () => {
            this.playScreenCrackNet(x + facing * 90, sy - 42, depth + 1, 14);
          });
          this.spawnInkCloud(x + facing * 52, y, facing, 0.88, 0.78, 440);
          this.scene.cameras.main.shake(135, 0.0048);
        }
        break;

      // 猛龙断空斩：双色冰蓝暖金流光弧 + 翻滚水墨流云气弧（复刻视频 00:15–00:18 / 00:32）
      case 'sm_menglong':
        if (castFrame >= 7 && castFrame <= 29 && (castFrame - 7) % 5 === 0) {
          const i = (castFrame - 7) / 5;
          swordmasterSfx.slash(i === 3);
          if (this.hasSmTex('slash_gold_crescent')) {
            this.spawnSprite(smFxKey('slash_gold_crescent'), x + facing * 34, sy - 34, depth + 0.15, {
              flipX: flip,
              flipY: i % 2 === 1,
              angle: (i % 2 === 0 ? -12 : 12) * facing,
              scaleX: 0.66,
              scaleY: 0.56,
              targetScaleX: 0.86,
              targetScaleY: 0.62,
              blendAdd: true,
              dx: facing * 42,
              durationMs: 210,
            });
          }
          this.needleArc(x + facing * 42, sy - 34, depth + 0.2, 0.58, 0.44, flip, i % 2 === 1, 0, tint, 185);
          this.spawnInkCloud(x - facing * 36, y, facing, 0.62, 0.74, 340);
          this.spawnSwordMotes(x, sy - 30, depth + 0.25, 6, 65, 36);
        }
        if (castFrame === 32) {
          swordmasterSfx.slash(true);
          this.needleArc(x + facing * 42, sy - 50, depth + 0.25, 0.7, 0.72, flip, false, -66 * facing, tint, 260);
        }
        break;

      // 幻影剑舞：超高密度针状斜斩剑光风暴 + 终结巨型苍蓝满月剑气浪（复刻视频 00:28–00:31）
      case 'sm_jianwu':
        if (castFrame >= 11 && castFrame <= 31 && castFrame % 2 === 1) {
          const i = (castFrame - 11) / 2;
          swordmasterSfx.jianwuTick(i);
          const angle = (((i * 41) % 110) - 55) * facing;
          const oy = ((i % 5) - 2) * 10;
          this.needleArc(x + facing * 56 + ((i % 3) - 1) * 14, sy - 34 + oy, depth + 0.2, 0.62, 0.46, i % 2 === 0 ? flip : !flip, i % 3 === 0, angle, tint, 165);
          if (i % 2 === 0 && this.hasSmTex('screen_crack_slash')) {
            this.spawnSprite(smFxKey('screen_crack_slash'), x + facing * 66, sy - 34 + oy, depth + 0.35, {
              angle: ((i * 53) % 140) - 70,
              scaleX: 0.48,
              scaleY: 0.52,
              blendAdd: true,
              durationMs: 145,
            });
          }
        }
        if (castFrame === 33) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.32, 85);
          if (weapon === 'blunt') {
            if (this.hasSmTex('starburst_ray')) {
              this.spawnSprite(smFxKey('starburst_ray'), x + facing * 64, sy - 24, depth + 0.4, {
                scaleX: 0.48,
                scaleY: 0.48,
                targetScaleX: 1.02,
                targetScaleY: 1.02,
                tint: 0xffdc9a,
                blendAdd: true,
                durationMs: 320,
              });
            }
          } else if (this.hasSmTex('jianwu_wave')) {
            for (let k = 0; k < 3; k++) {
              this.after(k * 52, () => {
                this.spawnSprite(smFxKey('jianwu_wave'), x + facing * (64 + k * 14), sy - 38, depth + 0.45 + k * 0.05, {
                  flipX: flip,
                  scaleX: 0.72 + k * 0.08,
                  scaleY: 0.68 + k * 0.06,
                  targetScaleX: 1.02 + k * 0.1,
                  targetScaleY: 0.88 + k * 0.08,
                  tint,
                  blendAdd: true,
                  dx: facing * 240,
                  durationMs: 360,
                  ease: 'Cubic.easeOut',
                });
              });
            }
          }
          this.spawnInkCloud(x + facing * 28, y, facing, 0.74, 0.72, 340);
          this.scene.cameras.main.shake(115, 0.0042);
        }
        break;

      // 极·神剑术（破空斩）：水墨白烟气旋 + 高速细刃斜斩 + 14 道全屏放射冰蓝炽白星芒（复刻视频 00:09–00:11 & 00:20）
      case 'sm_shenkong':
        if (castFrame === 8) {
          this.spawnInkCloud(x + facing * 48, y, facing, 0.78, 0.82, 380);
        }
        if (castFrame >= 8 && castFrame <= 23 && (castFrame - 8) % 3 === 0) {
          const i = (castFrame - 8) / 3;
          swordmasterSfx.jianwuTick(i + 2);
          this.needleArc(x + facing * 58 + ((i % 2) * 16 - 8), sy - 36, depth + 0.15, 0.64, 0.48, i % 2 === 1, i % 2 === 0, ((i * 37) % 80) - 40, tint, 180);
        }
        if (castFrame === 26) {
          swordmasterSfx.screenCrack();
          this.screenFlash(0.48, 100);
          if (this.hasSmTex('starburst_ray')) {
            this.spawnSprite(smFxKey('starburst_ray'), x + facing * 64, sy - 34, depth + 0.8, {
              scaleX: 0.35,
              scaleY: 0.35,
              targetScaleX: 1.52,
              targetScaleY: 1.52,
              blendAdd: true,
              alpha: 1,
              holdMs: 65,
              durationMs: 340,
              ease: 'Cubic.easeOut',
            });
          }
          this.spawnSwordMotes(x + facing * 64, sy - 34, depth + 0.9, 18, 220, 160);
          this.scene.cameras.main.shake(130, 0.0052);
        }
        break;

      // 极·鬼剑术（暴风式 · 一觉）：剑阵内高速折线白蓝长光轨 + 水墨旋风 + 终结巨剑垂直劈爆（复刻视频 00:40–00:44）
      case 'sm_baofeng':
        if (castFrame >= 16 && castFrame <= 56 && castFrame % 3 === 1) {
          const i = Math.floor((castFrame - 16) / 3);
          swordmasterSfx.jianwuTick(i);
          const ox = x + Math.cos(i * 1.9) * 115;
          const oy = sy - 36 + Math.sin(i * 2.3) * 28;
          const angle = ((i * 53) % 150) - 75;
          if (this.hasSmTex('screen_crack_slash')) {
            this.spawnSprite(smFxKey('screen_crack_slash'), ox, oy, depth + 0.6, {
              angle,
              scaleX: 0.88 + (i % 3) * 0.22,
              scaleY: 1.15,
              targetScaleX: 1.18,
              targetScaleY: 0.45,
              blendAdd: true,
              durationMs: 210,
            });
          }
          if (i % 2 === 0) {
            this.spawnInkCloud(ox, y + Math.sin(i * 1.7) * 24, i % 4 === 0 ? 1 : -1, 0.54, 0.65, 290);
          }
        }
        if (castFrame === 58) {
          swordmasterSfx.badao(true);
          swordmasterSfx.meteorImpact(true);
          this.screenFlash(0.68, 120);
          if (this.hasSmTex('sword_sacred_4')) {
            this.spawnSprite(smFxKey('sword_sacred_4'), x + facing * 24, sy - 110, depth + 0.9, {
              scaleX: 1.05,
              scaleY: 1.18,
              dy: 95,
              blendAdd: true,
              durationMs: 260,
              ease: 'Cubic.easeIn',
            });
          }
          if (this.hasSmTex('starburst_ray')) {
            this.spawnSprite(smFxKey('starburst_ray'), x + facing * 24, sy - 32, depth + 0.95, {
              scaleX: 0.45,
              scaleY: 0.45,
              targetScaleX: 1.48,
              targetScaleY: 1.48,
              blendAdd: true,
              durationMs: 360,
            });
          }
          this.scene.cameras.main.shake(175, 0.0068);
        }
        break;

      // 极·神剑术（流星落 · 二觉）：数十把流光长剑暴雨斜扎 + 橘金炽白火莲爆裂 + 末段陨星直坠（复刻视频 00:46–00:50）
      case 'sm_liuxing':
        if (castFrame >= 12 && castFrame <= 78 && castFrame % 3 === 0) {
          const i = Math.floor((castFrame - 12) / 3);
          const swordTex = SACRED_SWORDS[i % SACRED_SWORDS.length]!;
          const tx = x + (((i * 73) % 240) - 120);
          const ty = y + (((i * 31) % 72) - 36);
          const startScreenY = this.screenY(ty, 290);
          const endScreenY = this.screenY(ty, 2);
          if (this.hasSmTex(swordTex)) {
            this.spawnSprite(smFxKey(swordTex), tx + 24, startScreenY, Math.round(ty) + 0.7, {
              angle: 8,
              scaleX: 0.46,
              scaleY: 0.56,
              targetScaleX: 0.46,
              targetScaleY: 0.56,
              blendAdd: true,
              dx: -24,
              dy: endScreenY - startScreenY,
              durationMs: 165,
              alpha: 0.98,
              targetAlpha: 0.9,
              ease: 'Quad.easeIn',
            });
          }
          this.after(155, () => {
            if (i % 2 === 0) swordmasterSfx.meteorImpact(false);
            if (this.hasSmTex('meteor_burst')) {
              this.spawnSprite(smFxKey('meteor_burst'), tx, endScreenY + 8, Math.round(ty) + 0.5, {
                originY: 0.72,
                scaleX: 0.52,
                scaleY: 0.58,
                targetScaleX: 0.86,
                targetScaleY: 0.96,
                blendAdd: true,
                durationMs: 260,
              });
            }
          });
        }
        if (castFrame === 82) {
          swordmasterSfx.meteorImpact(true);
          this.screenFlash(0.66, 120);
          if (this.hasSmTex('sword_pillar_glow')) {
            this.spawnSprite(smFxKey('sword_pillar_glow'), x, this.screenY(y, 2), depth + 0.9, {
              originY: 0.95,
              scaleX: 1.25,
              scaleY: 1.55,
              blendAdd: true,
              durationMs: 420,
            });
          }
          if (this.hasSmTex('meteor_burst')) {
            this.spawnSprite(smFxKey('meteor_burst'), x, this.screenY(y, 2), depth + 0.95, {
              originY: 0.72,
              scaleX: 1.15,
              scaleY: 1.25,
              targetScaleX: 1.55,
              targetScaleY: 1.48,
              blendAdd: true,
              durationMs: 360,
            });
          }
          const crackKey = this.lib.crack(165, FX_PALETTES.lightsabre);
          this.spawnSprite(crackKey, x, this.screenY(y, 1), depth - 0.5, { durationMs: 680, targetScaleX: 1, targetScaleY: 1 });
          this.scene.cameras.main.shake(175, 0.0068);
        }
        break;

      // 万剑归宗：开启穿云刺飞剑密集齐射 + 纯白交错星环剑网（复刻视频 01:04–01:07）
      case 'sm_wanjian':
        if (castFrame >= 10 && castFrame <= 54 && castFrame % 4 === 2) {
          const i = Math.floor((castFrame - 10) / 4);
          swordmasterSfx.swordPlant(i);
          this.playWanjianAutoSword(x + facing * (i % 3) * 28, y + ((i % 5) - 2) * 14, facing);
        }
        if (castFrame === 58) {
          swordmasterSfx.screenCrack();
          this.screenFlash(0.54, 105);
          this.playScreenCrackNet(x + facing * 90, sy - 40, depth + 0.8, 10);
          this.scene.cameras.main.shake(145, 0.0054);
        }
        break;

      default:
        if (castFrame === 5) {
          swordmasterSfx.slash(false);
          this.needleArc(x + facing * Math.max(24, reach * 0.5), sy - 34, depth, 0.48, 0.42, flip, false, 0, tint, 180);
        }
        break;
    }
  }

  /** 高清柳叶针尖月牙斩光（自动回退程序化弧光） */
  private needleArc(
    x: number,
    screenY: number,
    depth: number,
    scaleX: number,
    scaleY: number,
    flipX: boolean,
    flipY: boolean,
    angle: number,
    tint: number | undefined,
    durationMs: number,
  ): void {
    if (this.hasSmTex('slash_needle_arc')) {
      this.spawnSprite(smFxKey('slash_needle_arc'), x, screenY, depth, {
        flipX,
        flipY,
        angle,
        scaleX,
        scaleY,
        targetScaleX: scaleX * 1.16,
        targetScaleY: scaleY * 1.06,
        tint,
        blendAdd: true,
        durationMs,
        ease: 'Cubic.easeOut',
      });
      return;
    }
    this.arcAt(x, screenY, depth, Math.round(220 * scaleX), Math.round(92 * scaleY), true, flipY ? -1 : 1, 7, 125, FX_PALETTES.lightsabre, flipX, {
      angle,
      durationMs,
    });
  }

  private arcAt(
    x: number,
    screenY: number,
    depth: number,
    width: number,
    height: number,
    horizontal: boolean,
    flip: 1 | -1,
    thickness: number,
    sweep: number,
    c: FxColors,
    flipX: boolean,
    opts: { angle?: number; durationMs?: number; targetScaleX?: number; targetScaleY?: number } = {},
  ): void {
    const key = this.lib.arc(width, height, horizontal, flip, thickness, sweep, c);
    this.spawnSprite(key, x, screenY, depth, {
      flipX,
      angle: opts.angle,
      blendAdd: true,
      durationMs: opts.durationMs ?? 180,
      targetScaleX: opts.targetScaleX ?? 1.08,
      targetScaleY: opts.targetScaleY ?? 1.08,
    });
  }

  private trailAt(
    x: number,
    screenY: number,
    depth: number,
    width: number,
    height: number,
    thickness: number,
    c: FxColors,
    flipX: boolean,
    opts: { durationMs?: number } = {},
  ): void {
    const key = this.lib.trail(width, height, thickness, c);
    this.spawnSprite(key, x, screenY, depth, {
      flipX,
      blendAdd: true,
      dx: (flipX ? -1 : 1) * 18,
      durationMs: opts.durationMs ?? 170,
    });
  }

  private sparkArc(x: number, screenY: number, depth: number, weapon?: string): void {
    if (weapon !== 'light' && weapon !== undefined) return;
    const boltKey = this.lib.bolt(22, 34, Math.round(x), FX_PALETTES.lightsabre);
    this.spawnSprite(boltKey, x, screenY, depth, { blendAdd: true, durationMs: 140 });
  }

  private armorPulse(x: number, screenY: number, depth: number): void {
    const key = this.lib.ring(32, 12, 3, FX_PALETTES.superArmor);
    this.spawnSprite(key, x, screenY - 2, depth, { blendAdd: true, durationMs: 220, targetScaleX: 1.4, targetScaleY: 1.4 });
  }

  destroy(): void {
    for (const timer of this.timers) timer.remove(false);
    this.timers.clear();
    this.wanjianWings.clear();
    this.meteorReticles.clear();
    for (const obj of this.objects) {
      if (obj.scene) obj.destroy();
    }
    this.objects.clear();
  }
}
