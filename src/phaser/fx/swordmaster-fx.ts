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
    this.playJobCutin(smFxKey('sm_cutin'), title, '#e8f8ff', '#0a192f', side);
  }

  /** 三职业通用高清 Cut-in 插画演出（进图自动 Buff / 手动核心 Buff / 觉醒统一入口） */
  playJobCutin(
    texKey: string,
    title: string,
    accentColor = '#e8f8ff',
    strokeColor = '#0a192f',
    side: 'left' | 'center' = 'left',
    holdMs = 680,
  ): void {
    swordmasterSfx.awakenCutin();
    const cam = this.scene.cameras.main;
    const baseScale = Math.min(0.86, Math.max(0.56, (cam.height * 0.68) / 520));
    const targetX = side === 'center' ? cam.width * 0.48 : Math.max(150, cam.width * 0.22);
    const y = cam.height * 0.52;

    if (this.scene.textures.exists(texKey)) {
      const startX = targetX - 96;
      const img = this.track(this.scene.add.image(startX, y, texKey))
        .setScrollFactor(0)
        .setDepth(CUTIN_DEPTH)
        .setScale(baseScale * 0.92)
        .setAlpha(0);
      this.scene.tweens.add({
        targets: img,
        x: targetX,
        alpha: 0.95,
        scale: baseScale,
        duration: 200,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          this.after(holdMs, () => {
            if (!img.scene) return;
            this.scene.tweens.add({
              targets: img,
              x: targetX + 42,
              alpha: 0,
              duration: 260,
              ease: 'Quad.easeIn',
              onComplete: () => this.dispose(img),
            });
          });
        },
      });
    }

    // 飘逸细长技能名印记
    const label = this.track(
      this.scene.add
        .text(targetX - 18, Math.min(cam.height - 54, cam.height * 0.79), title, {
          fontFamily: '"Microsoft YaHei UI", "PingFang SC", serif',
          fontSize: '20px',
          fontStyle: 'bold',
          color: accentColor,
          stroke: strokeColor,
          strokeThickness: 5,
          letterSpacing: 3,
        })
        .setOrigin(0.5, 0.5)
        .setScrollFactor(0)
        .setDepth(CUTIN_DEPTH + 1)
        .setAlpha(0),
    );
    this.scene.tweens.add({
      targets: label,
      alpha: 0.96,
      x: targetX + 10,
      duration: 180,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.after(holdMs + 20, () => {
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
          resolution: this.scene.cameras.main.zoom,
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
        scaleX: 0.48,
        scaleY: 0.48,
        targetScaleX: 1.02,
        targetScaleY: 0.96,
        blendAdd: true,
        alpha: 0.94,
        holdMs: 2550,
        durationMs: 420,
      });
    }

    const total = 16;
    const rx = 195;
    const ry = 64;
    for (let i = 0; i < total; i++) {
      const a = (i / total) * Math.PI * 2;
      const sx = x + Math.cos(a) * rx;
      const syWorld = y + Math.sin(a) * ry;
      const groundScreenY = this.screenY(syWorld, 2);
      const swordTex = SACRED_SWORDS[i % SACRED_SWORDS.length]!;
      // 官方一觉立阵节奏：0 ~ 680ms 期间 16 把神剑依次「咚咚咚」插入地面，插稳后全程留存 2.3 秒直到终结劈爆
      const delay = 35 + i * 40;

      this.after(delay, () => {
        if (i % 2 === 0) swordmasterSfx.swordPlant(i);
        // 垂直冰蓝光柱
        if (this.hasSmTex('sword_pillar_glow')) {
          this.spawnSprite(smFxKey('sword_pillar_glow'), sx, groundScreenY + 8, Math.round(syWorld) + 0.15, {
            originY: 0.95,
            scaleX: 0.38,
            scaleY: 0.62,
            targetScaleX: 0.26,
            targetScaleY: 0.72,
            blendAdd: true,
            alpha: 0.84,
            holdMs: 2200,
            durationMs: 360,
          });
        }
        // 仙剑从上方 190px 凌空垂直插入地面
        if (this.hasSmTex(swordTex)) {
          const swordImg = this.track(this.scene.add.image(sx, groundScreenY - 190, smFxKey(swordTex)))
            .setOrigin(0.5, 0.96)
            .setDepth(Math.round(syWorld) + 0.35)
            .setScale(0.45)
            .setAlpha(0.96);
          this.scene.tweens.add({
            targets: swordImg,
            y: groundScreenY + 4,
            duration: 115,
            ease: 'Cubic.easeIn',
            onComplete: () => {
              this.after(2250, () => {
                if (!swordImg.scene) return;
                this.scene.tweens.add({
                  targets: swordImg,
                  alpha: 0,
                  y: groundScreenY - 26,
                  duration: 280,
                  onComplete: () => this.dispose(swordImg),
                });
              });
            },
          });
        }
      });
    }
  }

  /** 万剑归宗 30s 背剑浮游态：高概率（75%）天降流星仙剑从高空斜坠穿插目标，攻击一次爆火花后消散 */
  playWanjianSkyMeteor(x: number, y: number, z: number, facing: 1 | -1): void {
    const endY = this.screenY(y, z + 26);
    const depth = Math.round(y) + 2.4;
    const count = Math.random() < 0.42 ? 2 : 1;

    for (let k = 0; k < count; k++) {
      this.after(k * 55, () => {
        const swordTex = SACRED_SWORDS[Math.floor(Math.random() * SACRED_SWORDS.length)]!;
        const slant = (k === 0 ? -facing : facing) * (64 + Math.random() * 48);
        const startX = x + slant;
        const startY = endY - 310 - Math.random() * 50;
        const tx = x + (k === 0 ? 0 : (Math.random() - 0.5) * 32);
        const ty = endY + (k === 0 ? 0 : (Math.random() - 0.5) * 18);
        // 仙剑贴图朝下，按入射矢量精确旋转使剑尖直指目标
        const angleDeg = (Math.atan2(ty - startY, tx - startX) * 180) / Math.PI - 90;

        swordmasterSfx.swordPlant(k);
        if (this.hasSmTex(swordTex)) {
          const img = this.track(this.scene.add.image(startX, startY, smFxKey(swordTex)))
            .setOrigin(0.5, 0.85)
            .setDepth(depth + k * 0.1)
            .setScale(0.52, 0.64)
            .setAngle(angleDeg)
            .setAlpha(0.98)
            .setBlendMode(Phaser.BlendModes.ADD);
          this.scene.tweens.add({
            targets: img,
            x: tx,
            y: ty,
            duration: 135,
            ease: 'Quad.easeIn',
            onComplete: () => {
              // 刺中目标一次瞬间绽放冰蓝光柱 + 交叉剑痕 + 星屑，随后立刻消散
              if (this.hasSmTex('sword_pillar_glow')) {
                this.spawnSprite(smFxKey('sword_pillar_glow'), tx, ty + 24, depth - 0.1, {
                  originY: 0.94,
                  scaleX: 0.44,
                  scaleY: 0.78,
                  blendAdd: true,
                  alpha: 0.88,
                  durationMs: 240,
                });
              }
              if (this.hasSmTex('screen_crack_slash')) {
                this.spawnSprite(smFxKey('screen_crack_slash'), tx, ty - 6, depth + 0.25, {
                  angle: angleDeg + 90,
                  scaleX: 0.46,
                  scaleY: 0.62,
                  blendAdd: true,
                  durationMs: 200,
                });
              }
              this.spawnSwordMotes(tx, ty - 8, depth + 0.3, 8, 56, 48, 0xbef2ff);
              this.dispose(img);
            },
          });
        }
      });
    }
  }

  /** 兼容旧调用方的自动飞剑封装 */
  playWanjianAutoSword(x: number, y: number, facing: 1 | -1): void {
    this.playWanjianSkyMeteor(x + facing * 70, y, 0, facing);
  }

  /** 二段按键触发「万剑诀 · 天剑镇魂」（3.3s 完整三段演出：悬空吊起强控 → 28 把高空流星仙剑八方穿插狂轰 → 苍蓝满月终结大爆炸） */
  playWanjianFinisher(x: number, y: number, facing: 1 | -1): void {
    const cam = this.scene.cameras.main;
    const groundSy = this.screenY(y, 2);
    const suspendSy = this.screenY(y, 96);
    const depth = Math.round(y) + 6;

    // —— 阶段 1（0ms ~ 580ms）：全屏压暗 + 剑神插画 + 镇魂法环 + 四道光剑锁链将最高阶级目标悬空吊起 ——
    this.darkenScreen(3200, 0.74);
    this.screenFlash(0.45, 110);
    this.playAwakenCutin('万剑诀 · 天剑镇魂', 'center');

    if (this.hasSmTex('baofeng_circle')) {
      this.spawnSprite(smFxKey('baofeng_circle'), x, groundSy, Math.round(y) - 10, {
        scaleX: 0.42,
        scaleY: 0.42,
        targetScaleX: 0.96,
        targetScaleY: 0.92,
        blendAdd: true,
        alpha: 0.95,
        holdMs: 2550,
        durationMs: 400,
      });
    }
    // 四道冲天光剑柱从目标四周升起形成悬空牢笼
    for (let c = 0; c < 4; c++) {
      const a = (c / 4) * Math.PI * 2 + Math.PI / 4;
      const cx = x + Math.cos(a) * 58;
      const cy = y + Math.sin(a) * 22;
      this.after(40 + c * 55, () => {
        swordmasterSfx.swordPlant(c);
        if (this.hasSmTex('sword_pillar_glow')) {
          this.spawnSprite(smFxKey('sword_pillar_glow'), cx, this.screenY(cy, 2), Math.round(cy) + 1.2, {
            originY: 0.95,
            scaleX: 0.42,
            scaleY: 0.96,
            targetScaleX: 0.3,
            targetScaleY: 1.08,
            blendAdd: true,
            alpha: 0.9,
            holdMs: 2350,
            durationMs: 320,
          });
        }
      });
    }

    // —— 阶段 2（580ms ~ 2380ms）：28 把高空高速流星仙剑从八方源源不断穿插刺击被悬空吊起的目标 ——
    const totalSwords = 28;
    for (let i = 0; i < totalSwords; i++) {
      const delay = 580 + i * 62;
      this.after(delay, () => {
        const swordTex = SACRED_SWORDS[i % SACRED_SWORDS.length]!;
        // 从左上、正上、右上等广角高空向被吊起的目标中心贯刺
        const angleRad = -Math.PI * 0.14 - ((i * 37) % 100) / 100 * Math.PI * 0.72;
        const dist = 330 + (i % 3) * 45;
        const startX = x + Math.cos(angleRad) * dist;
        const startY = suspendSy + Math.sin(angleRad) * dist;
        const hitX = x + (((i * 29) % 44) - 22);
        const hitY = suspendSy + (((i * 19) % 34) - 17);
        const rotDeg = (Math.atan2(hitY - startY, hitX - startX) * 180) / Math.PI - 90;

        if (i % 2 === 0) swordmasterSfx.swordPlant(i);
        if (this.hasSmTex(swordTex)) {
          const img = this.track(this.scene.add.image(startX, startY, smFxKey(swordTex)))
            .setOrigin(0.5, 0.85)
            .setDepth(depth + (i % 4) * 0.1)
            .setScale(0.54, 0.68)
            .setAngle(rotDeg)
            .setAlpha(0.98)
            .setBlendMode(Phaser.BlendModes.ADD);
          this.scene.tweens.add({
            targets: img,
            x: hitX,
            y: hitY,
            duration: 120,
            ease: 'Quad.easeIn',
            onComplete: () => {
              if (this.hasSmTex('screen_crack_slash')) {
                this.spawnSprite(smFxKey('screen_crack_slash'), hitX, hitY, depth + 1, {
                  angle: rotDeg + 90,
                  scaleX: 0.44 + (i % 3) * 0.1,
                  scaleY: 0.66,
                  blendAdd: true,
                  durationMs: 220,
                });
              }
              if (i % 3 === 0) {
                this.spawnSwordMotes(hitX, hitY, depth + 1.2, 6, 70, 56, 0xd8f8ff);
                this.scene.cameras.main.shake(55, 0.0024);
              }
              this.dispose(img);
            },
          });
        }
      });
    }

    // —— 阶段 3（2380ms ~ 2700ms）：苍蓝满月流云幕盛大展开 + 静默凝剑蓄势 ——
    this.after(2320, () => {
      if (this.hasSmTex('wanjian_moon_bg')) {
        const moon = this.track(this.scene.add.image(cam.width * 0.5, cam.height * 0.44, smFxKey('wanjian_moon_bg')))
          .setScrollFactor(0)
          .setDepth(STAGE_BG_DIM_DEPTH + 1)
          .setScale(cam.width / 620)
          .setAlpha(0)
          .setBlendMode(Phaser.BlendModes.ADD);
        this.scene.tweens.add({
          targets: moon,
          alpha: 0.92,
          duration: 240,
          onComplete: () => {
            this.after(720, () => {
              if (!moon.scene) return;
              this.scene.tweens.add({ targets: moon, alpha: 0, duration: 360, onComplete: () => this.dispose(moon) });
            });
          },
        });
      }
      swordmasterSfx.unsheathe();
    });

    // —— 阶段 4（2700ms，精准对齐规则层第 162 tick 终结大爆炸）：万剑归一轰爆全屏 ——
    this.after(2700, () => {
      swordmasterSfx.badao(true);
      swordmasterSfx.meteorImpact(true);
      this.screenFlash(0.76, 150);
      this.playScreenCrackNet(x, suspendSy, depth + 4, 16);
      if (this.hasSmTex('starburst_ray')) {
        this.spawnSprite(smFxKey('starburst_ray'), x, suspendSy, depth + 6, {
          scaleX: 0.45,
          scaleY: 0.45,
          targetScaleX: 1.85,
          targetScaleY: 1.85,
          blendAdd: true,
          holdMs: 120,
          durationMs: 520,
          ease: 'Cubic.easeOut',
        });
      }
      if (this.hasSmTex('sword_pillar_glow')) {
        this.spawnSprite(smFxKey('sword_pillar_glow'), x, groundSy + 8, depth + 5, {
          originY: 0.95,
          scaleX: 1.45,
          scaleY: 1.85,
          blendAdd: true,
          durationMs: 540,
        });
      }
      if (this.hasSmTex('badao_ring')) {
        this.spawnSprite(smFxKey('badao_ring'), x, suspendSy + 20, depth + 5.5, {
          flipX: facing === -1,
          scaleX: 0.8,
          scaleY: 0.72,
          targetScaleX: 1.85,
          targetScaleY: 1.5,
          blendAdd: true,
          durationMs: 480,
        });
      }
      this.spawnSwordMotes(x, suspendSy, depth + 7, 32, 360, 220, 0xffffff);
      this.scene.cameras.main.shake(240, 0.0085);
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
        this.darkenScreen(3200, 0.62);
        this.screenFlash(0.42, 105);
        this.playAwakenCutin('极·鬼剑术 · 暴风式', 'left');
        this.spawnBaofengSwordCircle(x, y);
        break;
      case 'sm_liuxing': {
        this.darkenScreen(2900, 0.58);
        this.screenFlash(0.38, 100);
        swordmasterSfx.awakenCutin();
        // 冲天起跳垂直光柱
        if (this.hasSmTex('sword_pillar_glow')) {
          this.spawnSprite(smFxKey('sword_pillar_glow'), x, this.screenY(y, 2), depth + 0.4, {
            originY: 0.95,
            scaleX: 0.92,
            scaleY: 1.65,
            blendAdd: true,
            durationMs: 420,
          });
        }
        this.spawnInkCloud(x, y, facing, 0.82, 0.82, 420);
        break;
      }
      case 'sm_wanjian':
        this.darkenScreen(1950, 0.6);
        this.screenFlash(0.42, 105);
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
        if (castFrame === (base === 'sm_zhanlong' ? 10 : 8) || (base === 'sm_zhanlong' && castFrame === 21)) {
          swordmasterSfx.slash(true);
          if (this.hasSmTex('comet_tail')) {
            this.spawnSprite(smFxKey('comet_tail'), x - facing * 18, sy - 28, depth, {
              flipX: flip,
              scaleX: base === 'sm_zhanlong' ? 0.92 : 0.76,
              scaleY: base === 'sm_zhanlong' ? 0.8 : 0.65,
              targetScaleX: base === 'sm_zhanlong' ? 1.16 : 0.96,
              targetScaleY: 0.56,
              blendAdd: true,
              dx: facing * 72,
              durationMs: 320,
            });
          }
          if (this.hasSmTex('slash_gold_crescent')) {
            this.spawnSprite(smFxKey('slash_gold_crescent'), x + facing * 44, sy - 32, depth + 0.15, {
              flipX: flip,
              scaleX: 0.56,
              scaleY: 0.6,
              blendAdd: true,
              dx: facing * 38,
              durationMs: 260,
            });
          }
          this.spawnInkCloud(x - facing * 28, y, facing, 0.62, 0.74, 340);
        }
        if (castFrame === (base === 'sm_zhanlong' ? 32 : 28)) {
          swordmasterSfx.badao(false);
          this.needleArc(x + facing * 44, sy - 56, depth + 0.2, 0.78, 0.84, flip, false, -68 * facing, tint, 340);
          this.spawnSwordMotes(x + facing * 54, sy - 66, depth + 0.3, 14, 86, 94);
        }
        break;

      // 拔刀斩：0.5s 利落双段居合斩（第 1 刀 360° 银白水墨满月主刀幕 + 第 2 刀返手追击双环交错）
      case 'sm_badao':
        if (castFrame === 10) {
          swordmasterSfx.badao(false);
          this.screenFlash(0.32, 85);
          if (this.hasSmTex('badao_ring')) {
            this.spawnSprite(smFxKey('badao_ring'), x + facing * 14, sy - 26, depth + 0.25, {
              flipX: flip,
              scaleX: 0.94,
              scaleY: 0.88,
              targetScaleX: 1.44,
              targetScaleY: 1.24,
              angle: flip ? 12 : -12,
              targetAngle: flip ? -18 : 18,
              tint,
              blendAdd: true,
              alpha: 0.98,
              durationMs: 360,
              ease: 'Cubic.easeOut',
            });
          } else {
            this.arcAt(x + facing * 78, sy - 32, depth, 248, 82, true, 1, 11, 140, c, flip, { durationMs: 320 });
          }
          this.spawnInkCloud(x - facing * 42, y, facing, 0.75, 0.72, 400);
          this.spawnSwordMotes(x + facing * 20, sy - 30, depth + 0.4, 14, 240, 90);
          this.scene.cameras.main.shake(80, 0.003);
        }
        // 第 2 段返手拔刀追击：逆向满月剑环 + 冰白残光细裂
        if (castFrame === 16) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.28, 80);
          if (this.hasSmTex('badao_ring')) {
            this.spawnSprite(smFxKey('badao_ring'), x + facing * 18, sy - 28, depth + 0.35, {
              flipX: !flip,
              scaleX: 0.82,
              scaleY: 0.76,
              targetScaleX: 1.38,
              targetScaleY: 1.22,
              angle: flip ? -14 : 14,
              targetAngle: flip ? 20 : -20,
              tint: 0xd8f8ff,
              blendAdd: true,
              alpha: 0.94,
              durationMs: 340,
              ease: 'Cubic.easeOut',
            });
          }
          if (this.hasSmTex('screen_crack_slash')) {
            this.spawnSprite(smFxKey('screen_crack_slash'), x + facing * 24, sy - 30, depth + 0.45, {
              angle: flip ? 12 : -12,
              scaleX: 1.18,
              scaleY: 0.58,
              blendAdd: true,
              durationMs: 240,
            });
          }
          this.spawnInkCloud(x + facing * 64, y, (facing === 1 ? -1 : 1), 0.72, 0.68, 380);
          this.scene.cameras.main.shake(105, 0.004);
        }
        break;

      // 破空拔刀斩（大拔刀）：蓄势居合宽弧大斩 + 全屏碎镜式 14 道高留存纵横剑痕网
      case 'sm_dabadao':
        if (castFrame === 16) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.5, 115);
          if (this.hasSmTex('badao_ring')) {
            this.spawnSprite(smFxKey('badao_ring'), x + facing * 28, sy - 28, depth + 0.25, {
              flipX: flip,
              scaleX: 1.1,
              scaleY: 0.98,
              targetScaleX: 1.66,
              targetScaleY: 1.38,
              tint,
              blendAdd: true,
              holdMs: 65,
              durationMs: 440,
            });
          }
          this.after(60, () => {
            this.playScreenCrackNet(x + facing * 90, sy - 42, depth + 1, 14);
          });
          this.spawnInkCloud(x + facing * 52, y, facing, 0.92, 0.8, 520);
          this.scene.cameras.main.shake(160, 0.0056);
        }
        break;

      // 猛龙断空斩：化作咆哮的苍蓝电光剑气巨龙来回前窜（每段掉头冲刺 + 末段巨龙昂首升龙）
      case 'sm_menglong':
        if (castFrame === 8 || castFrame === 19 || castFrame === 30 || castFrame === 41) {
          const i = Math.floor((castFrame - 8) / 11);
          swordmasterSfx.slash(true);
          // 核心视觉：苍蓝电光剑气巨龙包裹角色高速前窜（随 facing 真实来回掉头！）
          if (this.hasSmTex('dragon_rush')) {
            this.spawnSprite(smFxKey('dragon_rush'), x + facing * 12, sy - 38, depth + 0.4, {
              flipX: flip,
              angle: (i % 2 === 0 ? -4 : 4) * facing,
              scaleX: 0.56,
              scaleY: 0.56,
              targetScaleX: 0.74,
              targetScaleY: 0.64,
              blendAdd: true,
              alpha: 0.98,
              dx: facing * 145,
              holdMs: 95,
              durationMs: 300,
              ease: 'Cubic.easeOut',
            });
            // 内层炽白龙核增强立体纵深感
            this.spawnSprite(smFxKey('dragon_rush'), x - facing * 16, sy - 38, depth + 0.35, {
              flipX: flip,
              scaleX: 0.44,
              scaleY: 0.46,
              targetScaleX: 0.6,
              targetScaleY: 0.5,
              tint: 0xdff8ff,
              blendAdd: true,
              alpha: 0.72,
              dx: facing * 105,
              durationMs: 260,
              ease: 'Quad.easeOut',
            });
          } else {
            this.needleArc(x + facing * 42, sy - 34, depth + 0.2, 0.68, 0.52, flip, i % 2 === 1, 0, tint, 240);
          }
          if (this.hasSmTex('comet_tail')) {
            this.spawnSprite(smFxKey('comet_tail'), x - facing * 28, sy - 34, depth + 0.15, {
              flipX: flip,
              scaleX: 0.74,
              scaleY: 0.56,
              blendAdd: true,
              alpha: 0.76,
              dx: facing * 90,
              durationMs: 280,
            });
          }
          this.spawnInkCloud(x - facing * 44, y, facing, 0.68, 0.76, 400);
          this.spawnSwordMotes(x + facing * 30, sy - 34, depth + 0.5, 10, 120, 48, 0x9fe8ff);
          this.scene.cameras.main.shake(65, 0.0026);
        }
        // 第 5 段终结：苍蓝巨龙昂首冲天咆哮升龙上挑
        if (castFrame === 52) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.32, 85);
          if (this.hasSmTex('dragon_rush')) {
            this.spawnSprite(smFxKey('dragon_rush'), x + facing * 18, sy - 46, depth + 0.5, {
              flipX: flip,
              angle: flip ? 36 : -36,
              scaleX: 0.64,
              scaleY: 0.66,
              targetScaleX: 0.82,
              targetScaleY: 0.76,
              blendAdd: true,
              alpha: 1,
              dx: facing * 96,
              dy: -115,
              holdMs: 110,
              durationMs: 360,
              ease: 'Cubic.easeOut',
            });
          }
          if (this.hasSmTex('sword_pillar_glow')) {
            this.spawnSprite(smFxKey('sword_pillar_glow'), x + facing * 38, this.screenY(y, 2), depth + 0.3, {
              originY: 0.95,
              scaleX: 0.78,
              scaleY: 1.25,
              blendAdd: true,
              durationMs: 380,
            });
          }
          this.needleArc(x + facing * 44, sy - 58, depth + 0.55, 0.78, 0.82, flip, false, -66 * facing, tint, 320);
          this.scene.cameras.main.shake(125, 0.0046);
        }
        break;

      // 幻影剑舞（~2.2s 官方节奏）：20 斩清晰可辨的针尖斜斩剑光风暴 + 蓄力 3 重慢推苍蓝满月剑气浪
      case 'sm_jianwu':
        if (castFrame >= 13 && castFrame <= 89 && (castFrame - 13) % 4 === 0) {
          const i = (castFrame - 13) / 4;
          swordmasterSfx.jianwuTick(i);
          const angle = (((i * 41) % 110) - 55) * facing;
          const oy = ((i % 5) - 2) * 11;
          this.needleArc(x + facing * 58 + ((i % 3) - 1) * 16, sy - 34 + oy, depth + 0.2, 0.68, 0.5, i % 2 === 0 ? flip : !flip, i % 3 === 0, angle, tint, 230);
          if (i % 2 === 0 && this.hasSmTex('screen_crack_slash')) {
            this.spawnSprite(smFxKey('screen_crack_slash'), x + facing * 68, sy - 34 + oy, depth + 0.35, {
              angle: ((i * 53) % 140) - 70,
              scaleX: 0.54,
              scaleY: 0.58,
              blendAdd: true,
              durationMs: 210,
            });
          }
          if (i % 4 === 0) {
            this.spawnSwordMotes(x + facing * 64, sy - 34, depth + 0.4, 5, 76, 52);
          }
        }
        if (castFrame === 92) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.38, 100);
          if (weapon === 'blunt') {
            if (this.hasSmTex('starburst_ray')) {
              this.spawnSprite(smFxKey('starburst_ray'), x + facing * 64, sy - 24, depth + 0.4, {
                scaleX: 0.52,
                scaleY: 0.52,
                targetScaleX: 1.24,
                targetScaleY: 1.24,
                tint: 0xffdc9a,
                blendAdd: true,
                holdMs: 80,
                durationMs: 420,
              });
            }
          } else if (this.hasSmTex('jianwu_wave')) {
            for (let k = 0; k < 3; k++) {
              this.after(k * 90, () => {
                this.spawnSprite(smFxKey('jianwu_wave'), x + facing * (66 + k * 18), sy - 38, depth + 0.45 + k * 0.05, {
                  flipX: flip,
                  scaleX: 0.78 + k * 0.1,
                  scaleY: 0.74 + k * 0.08,
                  targetScaleX: 1.18 + k * 0.12,
                  targetScaleY: 0.96 + k * 0.08,
                  tint,
                  blendAdd: true,
                  dx: facing * 300,
                  holdMs: 70,
                  durationMs: 520,
                  ease: 'Cubic.easeOut',
                });
              });
            }
          }
          this.spawnInkCloud(x + facing * 28, y, facing, 0.82, 0.76, 460);
          this.scene.cameras.main.shake(155, 0.0052);
        }
        break;

      // 极·神剑术（破空斩 · ~2.0s 官方节奏）：6 道大开大合凌厉弧斩 + 停顿蓄势炸出全屏 14 道放射星芒
      case 'sm_shenkong':
        if (castFrame === 14) {
          this.spawnInkCloud(x + facing * 48, y, facing, 0.84, 0.85, 480);
        }
        if (castFrame >= 15 && castFrame <= 65 && (castFrame - 15) % 10 === 0) {
          const i = (castFrame - 15) / 10;
          swordmasterSfx.slash(i >= 4);
          this.needleArc(x + facing * 64 + ((i % 2) * 20 - 10), sy - 36, depth + 0.15, 0.74, 0.56, i % 2 === 1, i % 2 === 0, ((i * 37) % 84) - 42, tint, 280);
          if (this.hasSmTex('screen_crack_slash')) {
            this.spawnSprite(smFxKey('screen_crack_slash'), x + facing * 66, sy - 36, depth + 0.3, {
              angle: ((i * 59) % 150) - 75,
              scaleX: 0.72,
              scaleY: 0.68,
              blendAdd: true,
              durationMs: 260,
            });
          }
          this.scene.cameras.main.shake(65, 0.0028);
        }
        if (castFrame === 69) {
          swordmasterSfx.screenCrack();
          this.screenFlash(0.56, 125);
          if (this.hasSmTex('starburst_ray')) {
            this.spawnSprite(smFxKey('starburst_ray'), x + facing * 68, sy - 34, depth + 0.8, {
              scaleX: 0.38,
              scaleY: 0.38,
              targetScaleX: 1.68,
              targetScaleY: 1.68,
              blendAdd: true,
              alpha: 1,
              holdMs: 140,
              durationMs: 460,
              ease: 'Cubic.easeOut',
            });
          }
          this.spawnSwordMotes(x + facing * 68, sy - 34, depth + 0.9, 24, 260, 180);
          this.scene.cameras.main.shake(175, 0.0064);
        }
        break;

      // 极·鬼剑术（暴风式 · 一觉 3.6s 官方三拍节奏）：42..150 剑阵大幅折线乱舞长光轨 + 160 巨剑破天劈爆
      case 'sm_baofeng':
        if (castFrame >= 42 && castFrame <= 150 && (castFrame - 42) % 9 === 0) {
          const i = Math.floor((castFrame - 42) / 9);
          swordmasterSfx.jianwuTick(i);
          const ox = x + Math.cos(i * 1.9) * 124;
          const oy = sy - 36 + Math.sin(i * 2.3) * 32;
          const angle = ((i * 53) % 150) - 75;
          if (this.hasSmTex('screen_crack_slash')) {
            this.spawnSprite(smFxKey('screen_crack_slash'), ox, oy, depth + 0.6, {
              angle,
              scaleX: 1.02 + (i % 3) * 0.24,
              scaleY: 1.24,
              targetScaleX: 1.32,
              targetScaleY: 0.48,
              blendAdd: true,
              holdMs: 85,
              durationMs: 300,
            });
          }
          if (i % 2 === 0) {
            this.spawnInkCloud(ox, y + Math.sin(i * 1.7) * 26, i % 4 === 0 ? 1 : -1, 0.62, 0.72, 380);
          }
          this.scene.cameras.main.shake(55, 0.0024);
        }
        if (castFrame === 160) {
          swordmasterSfx.badao(true);
          swordmasterSfx.meteorImpact(true);
          this.screenFlash(0.76, 150);
          if (this.hasSmTex('sword_sacred_4')) {
            this.spawnSprite(smFxKey('sword_sacred_4'), x + facing * 24, sy - 160, depth + 0.9, {
              scaleX: 1.22,
              scaleY: 1.36,
              dy: 140,
              blendAdd: true,
              holdMs: 120,
              durationMs: 360,
              ease: 'Cubic.easeIn',
            });
          }
          if (this.hasSmTex('starburst_ray')) {
            this.spawnSprite(smFxKey('starburst_ray'), x + facing * 24, sy - 32, depth + 0.95, {
              scaleX: 0.48,
              scaleY: 0.48,
              targetScaleX: 1.72,
              targetScaleY: 1.72,
              blendAdd: true,
              holdMs: 120,
              durationMs: 480,
            });
          }
          this.playScreenCrackNet(x + facing * 24, sy - 32, depth + 1, 12);
          this.scene.cameras.main.shake(240, 0.0082);
        }
        break;

      // 极·神剑术（流星落 · 二觉 3.1s 官方节奏）：18..146 持续 2.1s 满天斜坠火莲剑雨 + 156 陨星砸地轰爆
      case 'sm_liuxing':
        if (castFrame >= 18 && castFrame <= 146 && (castFrame - 18) % 4 === 0) {
          const i = Math.floor((castFrame - 18) / 4);
          const swordTex = SACRED_SWORDS[i % SACRED_SWORDS.length]!;
          const tx = x + (((i * 73) % 260) - 130);
          const ty = y + (((i * 31) % 78) - 39);
          const startScreenY = this.screenY(ty, 310);
          const endScreenY = this.screenY(ty, 2);
          if (this.hasSmTex(swordTex)) {
            this.spawnSprite(smFxKey(swordTex), tx + 28, startScreenY, Math.round(ty) + 0.7, {
              angle: 8,
              scaleX: 0.5,
              scaleY: 0.6,
              targetScaleX: 0.5,
              targetScaleY: 0.6,
              blendAdd: true,
              dx: -28,
              dy: endScreenY - startScreenY,
              durationMs: 185,
              alpha: 0.98,
              targetAlpha: 0.92,
              ease: 'Quad.easeIn',
            });
          }
          this.after(175, () => {
            if (i % 2 === 0) swordmasterSfx.meteorImpact(false);
            if (this.hasSmTex('meteor_burst')) {
              this.spawnSprite(smFxKey('meteor_burst'), tx, endScreenY + 8, Math.round(ty) + 0.5, {
                originY: 0.72,
                scaleX: 0.56,
                scaleY: 0.62,
                targetScaleX: 0.94,
                targetScaleY: 1.04,
                blendAdd: true,
                durationMs: 320,
              });
            }
          });
        }
        if (castFrame === 156) {
          swordmasterSfx.meteorImpact(true);
          this.screenFlash(0.72, 145);
          if (this.hasSmTex('sword_pillar_glow')) {
            this.spawnSprite(smFxKey('sword_pillar_glow'), x, this.screenY(y, 2), depth + 0.9, {
              originY: 0.95,
              scaleX: 1.38,
              scaleY: 1.72,
              blendAdd: true,
              holdMs: 90,
              durationMs: 520,
            });
          }
          if (this.hasSmTex('meteor_burst')) {
            this.spawnSprite(smFxKey('meteor_burst'), x, this.screenY(y, 2), depth + 0.95, {
              originY: 0.72,
              scaleX: 1.25,
              scaleY: 1.35,
              targetScaleX: 1.72,
              targetScaleY: 1.62,
              blendAdd: true,
              holdMs: 80,
              durationMs: 460,
            });
          }
          const crackKey = this.lib.crack(185, FX_PALETTES.lightsabre);
          this.spawnSprite(crackKey, x, this.screenY(y, 1), depth - 0.5, { durationMs: 860, targetScaleX: 1, targetScaleY: 1 });
          this.scene.cameras.main.shake(220, 0.008);
        }
        break;

      // 万剑归宗一段开启（~2.1s 官方节奏）：17..97 高空流星仙剑持续穿刺齐射 + 101 交错星环剑网
      case 'sm_wanjian':
        if (castFrame >= 17 && castFrame <= 97 && (castFrame - 17) % 8 === 0) {
          const i = Math.floor((castFrame - 17) / 8);
          this.playWanjianSkyMeteor(x + facing * (64 + (i % 3) * 34), y + ((i % 5) - 2) * 16, 18, facing);
        }
        if (castFrame === 101) {
          swordmasterSfx.screenCrack();
          this.screenFlash(0.58, 125);
          this.playScreenCrackNet(x + facing * 96, sy - 42, depth + 0.8, 12);
          this.scene.cameras.main.shake(175, 0.0062);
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
