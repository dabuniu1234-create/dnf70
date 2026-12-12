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
import type { Element } from '../../sim/stats/types';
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

const WANJIAN_WHITE_WING_KEY = 'sm_wanjian_white_wing_v1';

/** 背后 5 刃亮白光剑羽翼的扇形几何定义（复刻端游万剑归宗经典单侧高耸亮白剑翼） */
const WHITE_WING_BLADES: readonly { angleDeg: number; len: number; width: number }[] = [
  { angleDeg: -60, len: 164, width: 22 },
  { angleDeg: -31, len: 130, width: 19 },
  { angleDeg: -5, len: 112, width: 17 },
  { angleDeg: 19, len: 82, width: 14 },
  { angleDeg: 45, len: 54, width: 11 },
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

  /** 命中火花（三层交叉闪光，暴击放大金白十字） */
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
  }

  /**
   * 武器 / 技能属性攻击命中光点（复刻 DNF 端游受击属性光点）：
   * - 火：橙色；光：白色；冰：蓝色；暗：深紫色；无属性攻击不调用此方法。
   */
  playElementHitOrb(x: number, y: number, z: number, element: Element): void {
    const palette: Readonly<Record<Element, { core: number; main: number; halo: number }>> = {
      fire: { core: 0xfff5d6, main: 0xff7b1a, halo: 0xff3b00 },
      light: { core: 0xffffff, main: 0xf4fbff, halo: 0xbce6ff },
      ice: { core: 0xeefcff, main: 0x3ac8ff, halo: 0x0f74ff },
      dark: { core: 0xf2d8ff, main: 0x9333ea, halo: 0x4c1099 },
    };
    const p = palette[element];
    const sy = this.screenY(y, z + 30);
    const depth = Math.round(y) + 9;

    // 外层属性柔光晕
    const halo = this.track(this.scene.add.circle(x, sy, 18, p.halo, 0.62))
      .setDepth(depth)
      .setBlendMode(Phaser.BlendModes.ADD);
    // 主色高纯度光点
    const dot = this.track(this.scene.add.circle(x, sy, 10, p.main, 0.96))
      .setDepth(depth + 0.1)
      .setBlendMode(Phaser.BlendModes.ADD);
    // 中心炽白高光核
    const core = this.track(this.scene.add.circle(x, sy, 4.5, p.core, 1))
      .setDepth(depth + 0.2)
      .setBlendMode(Phaser.BlendModes.ADD);
    // 细小属性十字星芒（增强 DNF 属性打击辨识度）
    const crossKey = this.lib.cross(30, { core: p.core, main: p.main, outer: p.halo, glow: p.halo });
    this.spawnSprite(crossKey, x, sy, depth + 0.15, {
      angle: element === 'dark' ? 45 : 0,
      blendAdd: true,
      alpha: 0.96,
      scaleX: 1.0,
      scaleY: 1.0,
      targetScaleX: 1.45,
      targetScaleY: 1.45,
      durationMs: 240,
    });

    this.scene.tweens.add({
      targets: [halo, dot, core],
      scaleX: 1.65,
      scaleY: 1.65,
      alpha: 0,
      duration: 270,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.dispose(halo);
        this.dispose(dot);
        this.dispose(core);
      },
    });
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
    const suspendSy = this.screenY(y, 68);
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

  /** 生成并缓存端游万剑归宗同款「亮白冰蓝辉光五刃巨型光剑羽翼」贴图（只绘制一次） */
  private ensureWanjianWhiteWingTexture(): string {
    if (this.scene.textures.exists(WANJIAN_WHITE_WING_KEY)) return WANJIAN_WHITE_WING_KEY;
    const size = 260;
    const tex = this.scene.textures.createCanvas(WANJIAN_WHITE_WING_KEY, size, size);
    const ctx = tex?.getContext();
    if (!tex || !ctx) return WANJIAN_WHITE_WING_KEY;

    ctx.clearRect(0, 0, size, size);
    const ox = 56;
    const oy = 186;

    // 根部炽白冰蓝柔光光核
    const coreGrad = ctx.createRadialGradient(ox + 8, oy - 8, 4, ox + 12, oy - 12, 68);
    coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    coreGrad.addColorStop(0.38, 'rgba(216, 240, 255, 0.72)');
    coreGrad.addColorStop(0.72, 'rgba(130, 185, 255, 0.28)');
    coreGrad.addColorStop(1, 'rgba(90, 145, 255, 0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(ox + 10, oy - 10, 68, 0, Math.PI * 2);
    ctx.fill();

    // 绘制 5 把由长到短放射展开的亮白色光剑翼刃
    for (const blade of WHITE_WING_BLADES) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate((blade.angleDeg * Math.PI) / 180);
      const L = blade.len;
      const W = blade.width;

      // 外层冰蓝圣光描边与羽翼锯齿护手轮廓
      ctx.shadowColor = 'rgba(128, 196, 255, 0.96)';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(0, -W * 0.28);
      ctx.lineTo(L * 0.14, -W * 0.62);
      ctx.lineTo(L * 0.22, -W * 0.34);
      ctx.lineTo(L * 0.36, -W * 0.56);
      ctx.lineTo(L * 0.44, -W * 0.34);
      ctx.lineTo(L * 0.84, -W * 0.24);
      ctx.lineTo(L, 0);
      ctx.lineTo(L * 0.82, W * 0.26);
      ctx.lineTo(L * 0.4, W * 0.38);
      ctx.lineTo(L * 0.28, W * 0.52);
      ctx.lineTo(L * 0.16, W * 0.32);
      ctx.lineTo(0, W * 0.24);
      ctx.closePath();

      const bladeGrad = ctx.createLinearGradient(0, 0, L, 0);
      bladeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      bladeGrad.addColorStop(0.45, 'rgba(232, 246, 255, 0.96)');
      bladeGrad.addColorStop(0.8, 'rgba(176, 224, 255, 0.92)');
      bladeGrad.addColorStop(1, 'rgba(255, 255, 255, 0.98)');
      ctx.fillStyle = bladeGrad;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(150, 210, 255, 0.92)';
      ctx.stroke();

      // 内层纯白高光剑脊
      ctx.shadowBlur = 6;
      ctx.shadowColor = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(L * 0.04, 0);
      ctx.lineTo(L * 0.78, -W * 0.1);
      ctx.lineTo(L * 0.97, 0);
      ctx.lineTo(L * 0.78, W * 0.1);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    }

    // 剑根十字圣辉星芒
    ctx.save();
    ctx.translate(ox + 6, oy - 4);
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 4, 0, 0, Math.PI * 2);
    ctx.ellipse(0, 0, 4, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    tex.refresh();
    return WANJIAN_WHITE_WING_KEY;
  }

  /** 每帧同步：万剑归宗 30s 背后亮白五刃光剑大羽翼 + 流星落滞空期地面实时锁定准星 */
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
    // 1. 背后高耸亮白光剑羽翼（参考端游万剑归宗经典单侧五刃亮白造型）
    if (hasWanjianAura) {
      let wings = this.wanjianWings.get(casterId);
      if (!wings) {
        const wingKey = this.ensureWanjianWhiteWingTexture();
        const mainWing = this.track(this.scene.add.image(x, this.screenY(y, z + 38), wingKey))
          .setOrigin(56 / 260, 186 / 260)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setAlpha(0.96);
        // 叠加一层柔和亮白外辉光副本增强通透感
        const glowWing = this.track(this.scene.add.image(x, this.screenY(y, z + 38), wingKey))
          .setOrigin(56 / 260, 186 / 260)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setTint(0xd8f0ff)
          .setAlpha(0.55);
        wings = [mainWing, glowWing];
        this.wanjianWings.set(casterId, wings);
      }
      const depthBack = Math.round(y) - 0.55;
      const bob = Math.sin(tick * 0.085) * 3.5;
      const pulse = 1 + Math.sin(tick * 0.11) * 0.035;
      const sway = Math.sin(tick * 0.07) * 2.5;
      // 朝左(facing=-1)时向右上方张开(flipX=false)，朝右(facing=1)时向左上方镜像张开(flipX=true)
      const flip = facing === 1;
      const wx = x - facing * 6;
      const wy = this.screenY(y, z + 34 + bob);
      const baseAlpha = z > 220 ? 0.2 : 0.94;
      const [mainWing, glowWing] = wings;
      if (mainWing?.scene) {
        mainWing
          .setPosition(wx, wy)
          .setFlipX(flip)
          .setOrigin(flip ? 1 - 56 / 260 : 56 / 260, 186 / 260)
          .setScale(0.78 * pulse, 0.78 * pulse)
          .setAngle(flip ? -sway : sway)
          .setDepth(depthBack)
          .setAlpha(baseAlpha);
      }
      if (glowWing?.scene) {
        glowWing
          .setPosition(wx, wy)
          .setFlipX(flip)
          .setOrigin(flip ? 1 - 56 / 260 : 56 / 260, 186 / 260)
          .setScale(0.86 * pulse, 0.86 * pulse)
          .setAngle(flip ? -sway * 1.2 : sway * 1.2)
          .setDepth(depthBack - 0.02)
          .setAlpha(baseAlpha * 0.48);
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
        this.darkenScreen(1950, 0.56);
        this.screenFlash(0.52, 120);
        this.playAwakenCutin('万剑归宗', 'left');
        // 亮白圣光光柱 + 剑翼绽放闪耀
        if (this.hasSmTex('sword_pillar_glow')) {
          this.spawnSprite(smFxKey('sword_pillar_glow'), x, this.screenY(y, 2), depth + 0.4, {
            originY: 0.95,
            scaleX: 1.05,
            scaleY: 1.75,
            tint: 0xffffff,
            blendAdd: true,
            alpha: 0.95,
            durationMs: 480,
          });
        }
        this.spawnSwordMotes(x, sy - 42, depth + 0.5, 22, 160, 120, 0xffffff);
        break;
      default:
        break;
    }
  }

  /** 规则层精确推进帧回调（在 cast.frame 真正步进时调用，完美对齐 HitStop 与真实帧率） */
  playCastFrame(
    skillId: string,
    castFrame: number,
    x: number,
    y: number,
    z: number,
    facing: 1 | -1,
    weapon?: string,
    reach = 64,
    menglongFinal = false,
    tripleStage = 1,
  ): void {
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

      // 剑魂五段斩：还原端游低身前倾疾风贴地突刺（脚底后喷尘风 + 水平破空剑气拖尾 + 奇偶交替锐利剑弧）
      case 'sm_triple': {
        if (castFrame === 8) {
          this.playDust(x - facing * 14, y, facing);
          if (this.hasSmTex('comet_tail')) {
            this.spawnSprite(smFxKey('comet_tail'), x - facing * 26, sy - 24, depth - 0.05, {
              flipX: flip,
              scaleX: 0.85,
              scaleY: 0.34,
              targetScaleX: 1.28,
              targetScaleY: 0.24,
              tint: 0xd8f8ff,
              blendAdd: true,
              alpha: 0.8,
              dx: facing * 88,
              durationMs: 320,
            });
          }
        }
        if (castFrame === 12) {
          const idx = Math.max(0, Math.min(4, tripleStage - 1));
          const isLast = idx === 4;
          swordmasterSfx.slash(isLast);
          this.needleArc(
            x + facing * 46,
            sy - 30,
            depth + 0.1,
            0.58 + idx * 0.05,
            0.38,
            flip,
            idx % 2 === 1,
            (isLast ? -22 : idx % 2 === 0 ? -5 : 14) * facing,
            tint,
            300,
          );
          this.spawnInkCloud(x - facing * 22, y, facing, 0.44, 0.56, 320);
        }
        break;
      }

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

      // 破军升龙击（疾速前冲 200px 全程霸体肩撞 + 终点升龙上挑）
      case 'sm_pojun': {
        if (castFrame === 3 || castFrame === 8) {
          swordmasterSfx.slash(true);
          const saRing = this.lib.ring(36, 46, 3, { core: 0xffe48a, main: 0xff6b2b, outer: 0xff3a1a, glow: 0xff3a1a });
          this.spawnSprite(saRing, x, sy - 32, depth - 0.05, {
            blendAdd: true,
            alpha: 0.82,
            scaleX: 1.05,
            scaleY: 1.05,
            dx: facing * 64,
            durationMs: 180,
          });
          if (this.hasSmTex('comet_tail')) {
            this.spawnSprite(smFxKey('comet_tail'), x - facing * 20, sy - 28, depth, {
              flipX: flip,
              scaleX: 0.96,
              scaleY: 0.72,
              targetScaleX: 1.28,
              targetScaleY: 0.56,
              blendAdd: true,
              dx: facing * 84,
              durationMs: 210,
            });
          }
          if (this.hasSmTex('slash_gold_crescent')) {
            this.spawnSprite(smFxKey('slash_gold_crescent'), x + facing * 42, sy - 32, depth + 0.15, {
              flipX: flip,
              scaleX: 0.62,
              scaleY: 0.64,
              blendAdd: true,
              dx: facing * 46,
              durationMs: 190,
            });
          }
          this.spawnInkCloud(x - facing * 24, y, facing, 0.62, 0.72, 240);
        }
        if (castFrame === 13) {
          swordmasterSfx.badao(false);
          this.needleArc(x + facing * 44, sy - 58, depth + 0.25, 0.86, 0.92, flip, false, -68 * facing, tint, 340);
          this.spawnSwordMotes(x + facing * 54, sy - 68, depth + 0.3, 16, 92, 96);
          this.scene.cameras.main.shake(95, 0.0036);
        }
        break;
      }

      // 破军斩龙击（原版还原：第 1 段去程霸体突进聚怪 → 第 2 段掉头回程折返再聚怪 → 第 3 段终点巨型斩龙重斩）
      case 'sm_zhanlong': {
        // 第 1 段去程突进（frame 6） & 第 2 段回程掉头折返聚怪（frame 20）
        if (castFrame === 6 || castFrame === 20) {
          const isReturn = castFrame === 20;
          swordmasterSfx.slash(true);
          const saRing = this.lib.ring(40, 50, 3, { core: 0xffe99c, main: isReturn ? 0x52dcff : 0xff7b28, outer: isReturn ? 0x1b88ff : 0xff3a1a, glow: 0xff6b2b });
          this.spawnSprite(saRing, x, sy - 34, depth - 0.05, {
            blendAdd: true,
            alpha: 0.84,
            scaleX: 1.12,
            scaleY: 1.12,
            dx: facing * 74,
            durationMs: 250,
          });
          // 聚怪吸扯旋风气环（拖曳沿途怪物）
          const pullKey = this.lib.ring(68, 28, 4, FX_PALETTES.lightsabre);
          this.spawnSprite(pullKey, x + facing * 42, this.screenY(y, 6), depth - 0.1, {
            blendAdd: true,
            alpha: 0.82,
            scaleX: 1.25,
            scaleY: 1.25,
            targetScaleX: 0.55,
            targetScaleY: 0.55,
            dx: facing * 76,
            durationMs: 270,
          });
          if (this.hasSmTex('comet_tail')) {
            this.spawnSprite(smFxKey('comet_tail'), x - facing * 18, sy - 30, depth, {
              flipX: flip,
              scaleX: 1.08,
              scaleY: 0.82,
              targetScaleX: 1.4,
              targetScaleY: 0.62,
              tint: isReturn ? 0xa4ecff : 0xffe49c,
              blendAdd: true,
              dx: facing * 110,
              durationMs: 290,
            });
          }
          if (this.hasSmTex('slash_gold_crescent')) {
            this.spawnSprite(smFxKey('slash_gold_crescent'), x + facing * 52, sy - 32, depth + 0.15, {
              flipX: flip,
              scaleX: 0.72,
              scaleY: 0.72,
              blendAdd: true,
              dx: facing * 56,
              durationMs: 260,
            });
          }
          this.spawnInkCloud(x - facing * 28, y, facing, 0.72, 0.78, 340);
        }
        // 第 3 段终点巨型斩龙重斩（frame 38）
        if (castFrame === 38) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.36, 95);
          // 巨型裂地斩龙刀弧（白金双层大斩）
          this.needleArc(x + facing * 62, sy - 54, depth + 0.35, 1.32, 1.25, flip, false, -34 * facing, 0xfff2c2, 440);
          this.needleArc(x + facing * 58, sy - 50, depth + 0.3, 1.15, 1.08, flip, true, 16 * facing, 0x9cecff, 400);
          if (this.hasSmTex('slash_gold_crescent')) {
            this.spawnSprite(smFxKey('slash_gold_crescent'), x + facing * 66, sy - 44, depth + 0.4, {
              flipX: flip,
              scaleX: 1.18,
              scaleY: 1.28,
              targetScaleX: 1.52,
              targetScaleY: 1.56,
              blendAdd: true,
              durationMs: 380,
            });
          }
          // 地面裂地冲击波
          const shockKey = this.lib.ring(110, 44, 6, FX_PALETTES.lightsabre);
          this.spawnSprite(shockKey, x + facing * 62, this.screenY(y, 4), depth + 0.15, {
            blendAdd: true,
            alpha: 0.92,
            scaleX: 0.7,
            scaleY: 0.7,
            targetScaleX: 1.85,
            targetScaleY: 1.85,
            durationMs: 380,
          });
          this.spawnSwordMotes(x + facing * 66, sy - 54, depth + 0.45, 24, 150, 130, 0xfff0c2);
          this.scene.cameras.main.shake(150, 0.0055);
        }
        break;
      }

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

      // 破空拔刀斩（大拔刀）：拔刀斩超巨型放大版 + 2.5D 透视椭圆自动外扩剑气环（非正圆，彻底告别阿修罗波动波）
      case 'sm_dabadao':
        if (castFrame === 15) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.42, 110);
          const cx = x + facing * 20;
          const cy = sy - 24;
          const groundSy = this.screenY(y, 6);

          // 1) 超巨型居合拔刀满月主刀环（按 2.5D 透视纵横比 scaleY ≈ scaleX × 0.48 扁椭圆外扩）
          if (this.hasSmTex('badao_ring')) {
            this.spawnSprite(smFxKey('badao_ring'), cx, cy, depth + 0.3, {
              flipX: flip,
              scaleX: 1.05,
              scaleY: 0.5,
              targetScaleX: 2.35,
              targetScaleY: 1.12,
              angle: flip ? 4 : -4,
              targetAngle: flip ? -8 : 8,
              tint: tint ?? 0xdcf6ff,
              blendAdd: true,
              alpha: 0.98,
              holdMs: 45,
              durationMs: 440,
              ease: 'Cubic.easeOut',
            });
          }

          // 2) 3 重同心 2.5D 透视椭圆外扩剑气环（由近到远覆盖 440px 横轴 × 210px 纵深）
          for (let wave = 0; wave < 3; wave++) {
            this.after(wave * 90, () => {
              const ringKey = this.lib.ring(150, 72, wave === 0 ? 7 : 5, wave === 0 ? FX_PALETTES.lightsabre : c);
              this.spawnSprite(ringKey, cx, groundSy - 16, depth + 0.25 - wave * 0.05, {
                scaleX: 0.9 + wave * 0.14,
                scaleY: 0.9 + wave * 0.14,
                targetScaleX: 2.95 + wave * 0.18,
                targetScaleY: 2.95 + wave * 0.18,
                blendAdd: true,
                alpha: 0.94 - wave * 0.14,
                durationMs: 430,
                ease: 'Cubic.easeOut',
              });
              if (this.hasSmTex('badao_ring') && wave >= 1) {
                this.spawnSprite(smFxKey('badao_ring'), cx, cy, depth + 0.2, {
                  flipX: wave % 2 === 1 ? !flip : flip,
                  scaleX: 1.2 + wave * 0.22,
                  scaleY: (1.2 + wave * 0.22) * 0.48,
                  targetScaleX: 2.55 + wave * 0.2,
                  targetScaleY: (2.55 + wave * 0.2) * 0.48,
                  tint: wave === 1 ? 0x9cecff : 0xeefaff,
                  blendAdd: true,
                  alpha: 0.84 - wave * 0.15,
                  durationMs: 420,
                  ease: 'Cubic.easeOut',
                });
              }
            });
          }

          this.spawnInkCloud(cx - facing * 48, y, facing, 0.92, 0.78, 480);
          this.spawnInkCloud(cx + facing * 48, y, (facing === 1 ? -1 : 1), 0.92, 0.78, 480);
          this.spawnSwordMotes(cx, cy, depth + 0.45, 24, 340, 120, 0xc8f4ff);
          this.scene.cameras.main.shake(155, 0.0052);
        }
        break;

      // 猛龙断空斩：每段独立 480px 半屏苍蓝电光剑气巨龙霸体穿怪冲击 + 第 3 段巨龙升龙终结
      case 'sm_menglong':
        if (castFrame === 3) {
          swordmasterSfx.slash(true);
          // 金红霸体护体环
          const saKey = this.lib.ring(34, 44, 3, { core: 0xffe48a, main: 0xff6b2b, outer: 0xff3a1a, glow: 0xff3a1a });
          this.spawnSprite(saKey, x, sy - 34, depth + 0.2, {
            blendAdd: true,
            alpha: 0.75,
            dx: facing * 120,
            durationMs: 240,
          });
          // 主体苍蓝电光剑气巨龙高速穿刺半屏
          if (this.hasSmTex('dragon_rush')) {
            this.spawnSprite(smFxKey('dragon_rush'), x + facing * 24, sy - 38, depth + 0.45, {
              flipX: flip,
              scaleX: 0.62,
              scaleY: 0.6,
              targetScaleX: 0.86,
              targetScaleY: 0.68,
              blendAdd: true,
              alpha: 0.98,
              dx: facing * 260,
              holdMs: 90,
              durationMs: 320,
              ease: 'Cubic.easeOut',
            });
            this.spawnSprite(smFxKey('dragon_rush'), x - facing * 12, sy - 38, depth + 0.35, {
              flipX: flip,
              scaleX: 0.48,
              scaleY: 0.48,
              targetScaleX: 0.68,
              targetScaleY: 0.54,
              tint: 0xdff8ff,
              blendAdd: true,
              alpha: 0.72,
              dx: facing * 200,
              durationMs: 270,
              ease: 'Quad.easeOut',
            });
          } else {
            this.needleArc(x + facing * 48, sy - 34, depth + 0.2, 0.76, 0.56, flip, false, 0, tint, 260);
          }
          if (this.hasSmTex('comet_tail')) {
            this.spawnSprite(smFxKey('comet_tail'), x - facing * 34, sy - 34, depth + 0.15, {
              flipX: flip,
              scaleX: 0.92,
              scaleY: 0.6,
              blendAdd: true,
              alpha: 0.82,
              dx: facing * 180,
              durationMs: 280,
            });
          }
          this.spawnInkCloud(x - facing * 44, y, facing, 0.74, 0.78, 380);
          this.spawnSwordMotes(x + facing * 42, sy - 34, depth + 0.5, 14, 180, 56, 0x9fe8ff);
          this.scene.cameras.main.shake(80, 0.0032);
        }
        if (castFrame === 10) {
          this.spawnSwordMotes(x + facing * 30, sy - 34, depth + 0.4, 10, 140, 48, 0xc8f4ff);
          this.spawnInkCloud(x - facing * 32, y, facing, 0.58, 0.64, 300);
        }
        // 第 3 段（终结段）：巨龙昂首冲天升龙上挑爆发
        if (menglongFinal && castFrame === 15) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.32, 85);
          if (this.hasSmTex('dragon_rush')) {
            this.spawnSprite(smFxKey('dragon_rush'), x + facing * 20, sy - 46, depth + 0.55, {
              flipX: flip,
              angle: flip ? 36 : -36,
              scaleX: 0.68,
              scaleY: 0.7,
              targetScaleX: 0.86,
              targetScaleY: 0.78,
              blendAdd: true,
              alpha: 1,
              dx: facing * 110,
              dy: -120,
              holdMs: 110,
              durationMs: 360,
              ease: 'Cubic.easeOut',
            });
          }
          if (this.hasSmTex('sword_pillar_glow')) {
            this.spawnSprite(smFxKey('sword_pillar_glow'), x + facing * 38, this.screenY(y, 2), depth + 0.35, {
              originY: 0.95,
              scaleX: 0.82,
              scaleY: 1.28,
              blendAdd: true,
              durationMs: 380,
            });
          }
          this.needleArc(x + facing * 44, sy - 58, depth + 0.6, 0.82, 0.86, flip, false, -66 * facing, tint, 320);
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
