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
import type { MenglongTornado } from '../../sim/skills/swordmaster/world';
import type { Element } from '../../sim/stats/types';
import { baseSkillId, smFxKey, type SwordmasterFxName } from '../assets';
import { textResolutionFor } from '../pixel/stage';
import { shakeCamera } from '../screen-shake';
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
const PAIN_SKY_AURA_KEY = 'sm_pain_sky_aura_v3';
const MENGLONG_TORNADO_INK_KEY = 'sm_menglong_tornado_ink_v2';
const MENGLONG_TORNADO_WIND_KEY = 'sm_menglong_tornado_wind_v2';
const BADAO_RING_TEX_KEY = 'sm_badao_ring_gpu_v1';
const STARLIGHT_BEAM_TEX_KEY = 'sm_starlight_beam_gpu_v1';
const CHARGE_BEAM_TEX_KEY = 'sm_charge_beam_gpu_v1';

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
  /** 流星落佩恩天道神罗天征高空双手托天仙尊气场（按 casterId 管理） */
  private readonly painAuras = new Map<number, { aura: Phaser.GameObjects.Image; winds: Phaser.GameObjects.Graphics }>();
  /** 猛龙断空斩场上同步渲染的巨型银白仙雾龙卷风（按 tornado.id 管理） */
  private readonly tornadoViews = new Map<number, { body: Phaser.GameObjects.Image; swirl: Phaser.GameObjects.Image; mist: Phaser.GameObjects.Graphics }>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly groundY: () => number,
  ) {
    this.lib = new FxTextureLibrary(scene);
    // 场景初始化时一次性预热 GPU 纹理，确保战斗中首次释放大拔刀 / 猛龙 / 破空斩 / 流星落 0ms 瞬发绝不掉帧
    this.ensureBadaoRingTexture();
    this.ensureStarlightBeamTexture();
    this.ensureChargeBeamTexture();
    this.ensureMenglongTornadoTextures();
    this.ensurePainSkyAuraTexture();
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

  /** 三职业通用高清 Cut-in 插画演出（统一遵循 AGENTS.md 左下血条/血球正上方安全区铁律，不贴边、不挡技能） */
  playJobCutin(
    texKey: string,
    title: string,
    accentColor = '#e8f8ff',
    strokeColor = '#0a192f',
    side: 'left' | 'center' = 'left',
    holdMs = 680,
  ): void {
    void side;
    swordmasterSfx.awakenCutin();
    const cam = this.scene.cameras.main;
    const baseScale = Math.min(0.46, Math.max(0.34, (cam.height * 0.34) / 520));
    const targetX = Math.max(138, cam.width * 0.145);
    const y = Math.max(165, cam.height - Math.max(288, cam.height * 0.405));

    if (this.scene.textures.exists(texKey)) {
      const startX = targetX - 64;
      const img = this.track(this.scene.add.image(startX, y, texKey))
        .setScrollFactor(0)
        .setDepth(CUTIN_DEPTH)
        .setScale(baseScale * 0.92)
        .setAlpha(0);
      this.scene.tweens.add({
        targets: img,
        x: targetX,
        alpha: 0.94,
        scale: baseScale,
        duration: 190,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          this.after(holdMs, () => {
            if (!img.scene) return;
            this.scene.tweens.add({
              targets: img,
              x: targetX - 26,
              alpha: 0,
              duration: 240,
              ease: 'Quad.easeIn',
              onComplete: () => this.dispose(img),
            });
          });
        },
      });
    }

    // 紧随立绘底部、清清楚楚悬于左下血球顶框之上的技能名印记（零重叠）
    const labelY = Math.min(cam.height - 184, y + Math.round(215 * baseScale) + 10);
    const label = this.track(
      this.scene.add
        .text(targetX - 18, labelY, title, {
          fontFamily: '"Microsoft YaHei UI", "PingFang SC", serif',
          fontSize: '18px',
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
      x: targetX,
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
          resolution: textResolutionFor(this.scene),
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

  /** 全屏碎镜式水墨月白剑痕网（纯 GPU 精灵驱动，零 CPU 重绘，丝滑 60FPS） */
  private playScreenCrackNet(centerX: number, centerY: number, depth: number, count = 16): void {
    swordmasterSfx.screenCrack();
    const cam = this.scene.cameras.main;
    const left = cam.scrollX;
    const top = cam.scrollY;
    const w = cam.width;
    const h = cam.height;
    const cx = Math.max(left + 120, Math.min(left + w - 120, centerX));
    const cy = Math.max(top + 80, Math.min(top + h - 80, centerY));

    for (let i = 0; i < count; i++) {
      const ang = ((i * 53 + 17) % 180) * (Math.PI / 180);
      const len = 360 + (i % 4) * 160;
      const ox = ((i % 5) - 2) * (w * 0.16) + Math.sin(i * 3.1) * 45;
      const oy = ((i % 3) - 1) * (h * 0.18) + Math.cos(i * 2.7) * 32;
      const mx = cx + ox;
      const my = cy + oy;
      const dx = Math.cos(ang) * len * 0.5;
      const dy = Math.sin(ang) * len * 0.5;
      const delayMs = i < 8 ? i * 14 : 90 + (i - 8) * 12;
      this.after(delayMs, () => {
        this.spawnStarlightBeam(
          mx - dx,
          my - dy,
          mx + dx,
          my + dy,
          Math.max(depth + 20, 8200 + i),
          i % 3 === 0 ? 11.5 : 6.5,
          0xffffff,
          0x92dcff,
          340,
        );
      });
    }
    this.spawnSwordMotes(cx, cy, depth + 5, 22, 420, 220, 0xf2fbff);
  }

  /** 暴风式一觉：地面天青古风双环剑阵 + 16 把修长神剑从天垂直插地 + 玉白光柱（复刻视频 00:39） */
  private spawnBaofengSwordCircle(x: number, y: number): void {
    const depthBase = Math.round(y);
    const groundSy = this.screenY(y, 2);
    const ringGfx = this.track(this.scene.add.graphics()).setDepth(depthBase - 11).setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 2950,
      onUpdate: (tw) => {
        if (!ringGfx.scene) return;
        const p = tw.getValue() ?? 1;
        const intro = Math.min(1, p / 0.1);
        const outro = p > 0.88 ? Math.max(0, 1 - (p - 0.88) / 0.12) : 1;
        const a = intro * outro;
        const rx = 205 * (0.75 + 0.25 * intro);
        const ry = 70 * (0.75 + 0.25 * intro);
        ringGfx.clear();
        if (a <= 0.01) return;
        ringGfx.fillStyle(0x42b8ff, 0.09 * a);
        ringGfx.fillEllipse(x, groundSy, rx * 2, ry * 2);
        ringGfx.lineStyle(12, 0x5ccaff, 0.28 * a);
        ringGfx.strokeEllipse(x, groundSy, rx * 2, ry * 2);
        ringGfx.lineStyle(3.2, 0xe6f8ff, 0.92 * a);
        ringGfx.strokeEllipse(x, groundSy, rx * 2, ry * 2);
        ringGfx.lineStyle(2, 0x8ce2ff, 0.62 * a);
        ringGfx.strokeEllipse(x, groundSy, rx * 1.52, ry * 1.52);
      },
      onComplete: () => this.dispose(ringGfx),
    });
    if (this.hasSmTex('baofeng_circle')) {
      this.spawnSprite(smFxKey('baofeng_circle'), x, groundSy, depthBase - 12, {
        scaleX: 0.48,
        scaleY: 0.48,
        targetScaleX: 1.06,
        targetScaleY: 0.98,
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

    // —— 阶段 1.5（140ms ~ 680ms）：高空一字排开 7 把垂直悬浮的月白神剑阵（复刻视频 01:04） ——
    for (let s = 0; s < 7; s++) {
      const sx = x + (s - 3) * 44;
      const topSy = suspendSy - 165 - (s % 2) * 14;
      const swordTex = SACRED_SWORDS[s % SACRED_SWORDS.length]!;
      this.after(140 + s * 35, () => {
        if (this.hasSmTex(swordTex)) {
          const skySword = this.track(this.scene.add.image(sx, topSy - 34, smFxKey(swordTex)))
            .setOrigin(0.5, 0.5)
            .setDepth(depth + 3)
            .setScale(0.62, 0.78)
            .setAlpha(0)
            .setBlendMode(Phaser.BlendModes.ADD);
          this.scene.tweens.add({
            targets: skySword,
            y: topSy,
            alpha: 0.98,
            duration: 180,
            ease: 'Cubic.easeOut',
            onComplete: () => {
              this.after(420, () => {
                if (!skySword.scene) return;
                this.scene.tweens.add({
                  targets: skySword,
                  x,
                  y: suspendSy,
                  alpha: 0,
                  scaleX: 0.32,
                  scaleY: 1.1,
                  duration: 170,
                  ease: 'Quad.easeIn',
                  onComplete: () => this.dispose(skySword),
                });
              });
            },
          });
        }
      });
    }

    // —— 阶段 2（580ms ~ 2380ms）：28 道高空纯白星芒飞剑 + 球形穿刺切割网（复刻视频 01:05） ——
    const totalSwords = 28;
    for (let i = 0; i < totalSwords; i++) {
      const delay = 580 + i * 62;
      this.after(delay, () => {
        const swordTex = SACRED_SWORDS[i % SACRED_SWORDS.length]!;
        const angleRad = ((i * 137.5) % 360) * (Math.PI / 180);
        const dist = 290 + (i % 3) * 40;
        const startX = x + Math.cos(angleRad) * dist;
        const startY = suspendSy + Math.sin(angleRad) * dist * 0.65 - 40;
        const hitX = x + (((i * 29) % 44) - 22);
        const hitY = suspendSy + (((i * 19) % 34) - 17);
        const rotDeg = (Math.atan2(hitY - startY, hitX - startX) * 180) / Math.PI - 90;
        this.spawnStarlightBeam(startX, startY, hitX + (hitX - startX) * 0.35, hitY + (hitY - startY) * 0.35, depth + 2.5, 5.5, 0xf6fcff, 0x8be2ff, 210);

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
                shakeCamera(this.scene, 55, 0.0024);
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
      shakeCamera(this.scene, 240, 0.0085);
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

    // 2. 流星落高空悬停：佩恩天道神罗天征「双手托举苍穹」古风仙尊气场 + 地面赤金剑阵
    if (isLiuxingAirborne) {
      if (this.hasSmTex('meteor_reticle')) {
        let ret = this.meteorReticles.get(casterId);
        if (!ret || !ret.scene) {
          ret = this.track(this.scene.add.image(x, this.screenY(y, 2), smFxKey('meteor_reticle')))
            .setOrigin(0.5, 0.5)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setTint(0xffb86b)
            .setScale(1.65)
            .setAlpha(0.88);
          this.meteorReticles.set(casterId, ret);
        }
        ret.setPosition(x, this.screenY(y, 2));
        ret.setDepth(Math.round(y) - 0.3);
        ret.setScale(1.62 + 0.1 * Math.sin(tick * 0.18), 1.48 + 0.08 * Math.sin(tick * 0.18));
      }

      let pain = this.painAuras.get(casterId);
      if (!pain || !pain.aura.scene || !pain.winds.scene) {
        const key = this.ensurePainSkyAuraTexture();
        const aura = this.track(this.scene.add.image(x, this.screenY(y, z + 38), key))
          .setOrigin(0.5, 0.56)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setAlpha(0.95);
        const winds = this.track(this.scene.add.graphics()).setBlendMode(Phaser.BlendModes.ADD);
        pain = { aura, winds };
        this.painAuras.set(casterId, pain);
      }
      const skySy = this.screenY(y, z + 34);
      const pulse = 1 + Math.sin(tick * 0.12) * 0.05;
      pain.aura.setPosition(x, skySy).setDepth(Math.round(y) - 0.15).setScale(pulse, pulse).setAlpha(0.92);
      const wg = pain.winds;
      wg.clear();
      wg.setDepth(Math.round(y) + 0.45);
      for (let i = 0; i < 6; i++) {
        const phase = (tick * 0.07 + i * 0.17) % 1;
        const ox = Math.sin(i * 2.1 + tick * 0.06) * 56;
        const startY = skySy + 56 - phase * 110;
        const len = 34 + (i % 3) * 14;
        const alpha = Math.sin(phase * Math.PI) * 0.52;
        wg.lineStyle(2.2, i % 2 === 0 ? 0xf2fbff : 0x8ce0ff, alpha);
        wg.beginPath();
        wg.moveTo(x + ox, startY);
        wg.lineTo(x + ox * 1.18, startY - len);
        wg.strokePath();
      }
    } else {
      if (this.meteorReticles.has(casterId)) {
        this.dispose(this.meteorReticles.get(casterId)!);
        this.meteorReticles.delete(casterId);
      }
      if (this.painAuras.has(casterId)) {
        const pain = this.painAuras.get(casterId)!;
        this.dispose(pain.aura);
        this.dispose(pain.winds);
        this.painAuras.delete(casterId);
      }
    }
  }

  /** 绘制佩恩天道神罗天征风格的「双手托举苍穹」古风仙尊柔雾背光纹理（纯渐变零 filter，瞬时生成） */
  private ensurePainSkyAuraTexture(): string {
    if (this.scene.textures.exists(PAIN_SKY_AURA_KEY)) return PAIN_SKY_AURA_KEY;
    const W = 320;
    const H = 240;
    const tex = this.scene.textures.createCanvas(PAIN_SKY_AURA_KEY, W, H);
    if (!tex) return PAIN_SKY_AURA_KEY;
    const ctx = tex.context;
    const cx = W / 2;
    const cy = H * 0.54;

    const rad = ctx.createRadialGradient(cx, cy - 6, 10, cx, cy - 6, 128);
    rad.addColorStop(0, 'rgba(248, 253, 255, 0.68)');
    rad.addColorStop(0.32, 'rgba(170, 224, 255, 0.38)');
    rad.addColorStop(0.68, 'rgba(110, 182, 240, 0.12)');
    rad.addColorStop(1, 'rgba(110, 182, 240, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, W, H);

    // 多层柔和渐变模拟舒展的古风托天仙袖流光（0 ctx.filter）
    for (const dir of [-1, 1] as const) {
      for (const layer of [
        { expand: 12, alpha: 0.22 },
        { expand: 4, alpha: 0.38 },
        { expand: 0, alpha: 0.55 },
      ]) {
        const grad = ctx.createLinearGradient(cx, cy, cx + dir * 135, cy - 68);
        grad.addColorStop(0, `rgba(255, 255, 255, ${layer.alpha})`);
        grad.addColorStop(0.55, `rgba(190, 234, 255, ${layer.alpha * 0.55})`);
        grad.addColorStop(1, 'rgba(190, 234, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(cx + dir * 10, cy - 4 - layer.expand * 0.4);
        ctx.bezierCurveTo(cx + dir * 48, cy - 28 - layer.expand, cx + dir * 92, cy - 46 - layer.expand, cx + dir * 132, cy - 66);
        ctx.bezierCurveTo(cx + dir * 102, cy - 16 + layer.expand * 0.6, cx + dir * 68, cy + 10 + layer.expand, cx + dir * 14, cy + 18 + layer.expand * 0.4);
        ctx.closePath();
        ctx.fill();
      }
      const skirtGrad = ctx.createLinearGradient(cx, cy + 18, cx + dir * 112, cy + 36);
      skirtGrad.addColorStop(0, 'rgba(182, 228, 255, 0.28)');
      skirtGrad.addColorStop(1, 'rgba(182, 228, 255, 0)');
      ctx.fillStyle = skirtGrad;
      ctx.beginPath();
      ctx.moveTo(cx + dir * 8, cy + 16);
      ctx.bezierCurveTo(cx + dir * 45, cy + 38, cx + dir * 82, cy + 44, cx + dir * 112, cy + 28);
      ctx.bezierCurveTo(cx + dir * 74, cy + 56, cx + dir * 36, cy + 52, cx + dir * 8, cy + 34);
      ctx.closePath();
      ctx.fill();
    }

    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(240, 250, 255, 0.62)';
    ctx.beginPath();
    ctx.arc(cx, cy - 10, 56, 0, Math.PI * 2);
    ctx.stroke();

    tex.refresh();
    return PAIN_SKY_AURA_KEY;
  }

  /**
   * 重新设计的古风仙侠大龙卷风（双层分色纹理：NORMAL 水墨烟青云躯 + ADD 精致银白气旋风丝）：
   * - 宽度 +50%（360×340），层次分明、S 形升腾立体感强，绝不再过曝成一团死白柱子！
   */
  private ensureMenglongTornadoTextures(): { inkKey: string; windKey: string } {
    const W = 360;
    const H = 340;
    const cx = W / 2;

    if (!this.scene.textures.exists(MENGLONG_TORNADO_INK_KEY)) {
      const tex = this.scene.textures.createCanvas(MENGLONG_TORNADO_INK_KEY, W, H);
      if (tex) {
        const ctx = tex.context;
        // 1) 底部宽幅水墨烟尘气涡底座（稳住龙卷落地根基）
        const baseG = ctx.createRadialGradient(cx, H - 26, 8, cx, H - 26, 118);
        baseG.addColorStop(0, 'rgba(18, 28, 42, 0.48)');
        baseG.addColorStop(0.55, 'rgba(42, 64, 88, 0.24)');
        baseG.addColorStop(1, 'rgba(42, 64, 88, 0)');
        ctx.fillStyle = baseG;
        ctx.beginPath();
        ctx.ellipse(cx, H - 26, 118, 30, 0, 0, Math.PI * 2);
        ctx.fill();

        // 2) S 形优雅盘旋上升的漏斗水墨云躯（下细上阔、冷玉灰青带层次暗影）
        for (let i = 0; i < 30; i++) {
          const r = i / 29;
          const y = H - 30 - r * (H - 64);
          const sway = Math.sin(r * Math.PI * 2.1) * (10 + r * 14);
          const rx = 34 + Math.pow(r, 1.08) * 124;
          const ry = rx * 0.26;
          const env = Math.sin(Math.min(1, r * 1.12 + 0.08) * Math.PI * 0.9);

          // 左侧明、右侧水墨暗影，瞬间勾勒出真实 3D 体积感
          const cloudG = ctx.createLinearGradient(cx + sway - rx, y, cx + sway + rx, y);
          cloudG.addColorStop(0, `rgba(218, 236, 248, ${0.06 * env})`);
          cloudG.addColorStop(0.28, `rgba(196, 224, 242, ${0.24 * env})`);
          cloudG.addColorStop(0.62, `rgba(118, 156, 186, ${0.22 * env})`);
          cloudG.addColorStop(0.86, `rgba(28, 44, 66, ${0.26 * env})`);
          cloudG.addColorStop(1, 'rgba(28, 44, 66, 0)');
          ctx.fillStyle = cloudG;
          ctx.beginPath();
          ctx.ellipse(cx + sway, y, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // 3) 背侧隐约淡墨旋带（增强立体穿插层次）
        ctx.lineCap = 'round';
        for (let band = 0; band < 7; band++) {
          const r = (band + 0.5) / 7;
          const y = H - 34 - r * (H - 72);
          const sway = Math.sin(r * Math.PI * 2.1) * (10 + r * 14);
          const rx = 38 + Math.pow(r, 1.08) * 120;
          const ry = rx * 0.25;
          ctx.strokeStyle = `rgba(34, 54, 78, ${0.24 * Math.sin(r * Math.PI)})`;
          ctx.lineWidth = 4.5 + r * 3;
          ctx.beginPath();
          ctx.ellipse(cx + sway, y, rx, ry, 0, Math.PI * 1.08, Math.PI * 1.92);
          ctx.stroke();
        }
        tex.refresh();
      }
    }

    if (!this.scene.textures.exists(MENGLONG_TORNADO_WIND_KEY)) {
      const tex = this.scene.textures.createCanvas(MENGLONG_TORNADO_WIND_KEY, W, H);
      if (tex) {
        const ctx = tex.context;
        ctx.lineCap = 'round';
        // 1) 6 条飘逸锐利、两端收尖的古风银白/寒玉流风丝带（只画前侧形成错落气旋，不过曝！）
        for (let strand = 0; strand < 6; strand++) {
          const phase = (strand / 6) * Math.PI * 2;
          const isHighlight = strand % 2 === 0;
          for (let step = 0; step < 52; step++) {
            const u0 = step / 52;
            const u1 = (step + 1) / 52;
            const y0 = H - 28 - u0 * (H - 58);
            const y1 = H - 28 - u1 * (H - 58);
            const sway0 = Math.sin(u0 * Math.PI * 2.1) * (10 + u0 * 14);
            const sway1 = Math.sin(u1 * Math.PI * 2.1) * (10 + u1 * 14);
            const r0 = 32 + Math.pow(u0, 1.08) * 124;
            const r1 = 32 + Math.pow(u1, 1.08) * 124;
            const a0 = phase + u0 * Math.PI * 4.4;
            const a1 = phase + u1 * Math.PI * 4.4;
            const front = Math.sin((a0 + a1) * 0.5);
            if (front < -0.05) continue;
            const fNorm = Math.max(0, (front + 0.05) / 1.05);
            const env = Math.sin(u0 * Math.PI);
            const x0 = cx + sway0 + Math.cos(a0) * r0;
            const py0 = y0 + Math.sin(a0) * r0 * 0.25;
            const x1 = cx + sway1 + Math.cos(a1) * r1;
            const py1 = y1 + Math.sin(a1) * r1 * 0.25;

            // 外层寒玉柔风带
            ctx.strokeStyle = `rgba(130, 214, 255, ${0.26 * fNorm * env})`;
            ctx.lineWidth = (isHighlight ? 10 : 7) * fNorm * env + 1.5;
            ctx.beginPath();
            ctx.moveTo(x0, py0);
            ctx.lineTo(x1, py1);
            ctx.stroke();

            // 内芯锐利月白笔锋风刃
            ctx.strokeStyle = `rgba(248, 253, 255, ${(isHighlight ? 0.82 : 0.52) * fNorm * env})`;
            ctx.lineWidth = (isHighlight ? 3.2 : 1.8) * fNorm * env + 0.8;
            ctx.beginPath();
            ctx.moveTo(x0, py0);
            ctx.lineTo(x1, py1);
            ctx.stroke();
          }
        }

        // 2) 底部清透卷风银白光环（不刺眼、有层次）
        ctx.strokeStyle = 'rgba(220, 245, 255, 0.52)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(cx, H - 24, 92, 23, 0, 0.1, Math.PI * 0.92);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(cx, H - 24, 72, 18, 0, Math.PI * 0.18, Math.PI * 0.85);
        ctx.stroke();

        tex.refresh();
      }
    }
    return { inkKey: MENGLONG_TORNADO_INK_KEY, windKey: MENGLONG_TORNADO_WIND_KEY };
  }

  /** 每帧同步渲染猛龙断空斩的宽幅古风仙雾追踪龙卷风（NORMAL 水墨云躯 + ADD 银白气旋，绝不过曝） */
  syncTornadoes(tornadoes: readonly MenglongTornado[], tick: number): void {
    const aliveIds = new Set<number>();
    const { inkKey, windKey } = this.ensureMenglongTornadoTextures();
    for (const t of tornadoes) {
      aliveIds.add(t.id);
      let view = this.tornadoViews.get(t.id);
      if (!view || !view.body.scene || !view.swirl.scene || !view.mist.scene) {
        const body = this.track(this.scene.add.image(t.x, this.screenY(t.y, 4), inkKey)).setOrigin(0.5, 0.92);
        const swirl = this.track(this.scene.add.image(t.x, this.screenY(t.y, 4), windKey))
          .setOrigin(0.5, 0.92)
          .setBlendMode(Phaser.BlendModes.ADD);
        const mist = this.track(this.scene.add.graphics()).setBlendMode(Phaser.BlendModes.ADD);
        view = { body, swirl, mist };
        this.tornadoViews.set(t.id, view);
      }
      const progress = t.elapsedTicks / Math.max(1, t.maxTicks);
      const intro = Math.min(1, t.elapsedTicks / 10);
      const outro = progress > 0.78 ? Math.max(0, 1 - (progress - 0.78) / 0.22) : 1;
      const alpha = intro * outro;
      const gx = t.x;
      const gy = this.screenY(t.y, 2);
      const depth = Math.round(t.y) + 1.5;

      // 宽度 1.5 倍气势 + 高速旋转摇曳动感
      const breathX = 1.08 + Math.sin(tick * 0.34 + t.id) * 0.08;
      const breathY = (0.78 + 0.26 * intro) * (0.98 + Math.cos(tick * 0.24 + t.id) * 0.04);
      const tilt = Math.sin(tick * 0.22 + t.id) * 4.5;
      const flipWind = Math.floor((tick + t.id * 3) / 4) % 2 === 0;

      view.body
        .setPosition(gx, gy)
        .setDepth(depth)
        .setFlipX(Math.floor((tick + t.id * 5) / 8) % 2 === 0)
        .setScale(breathX, breathY)
        .setAngle(tilt * 0.7)
        .setAlpha(0.88 * alpha);

      view.swirl
        .setPosition(gx + Math.sin(tick * 0.28 + t.id) * 5, gy - 2)
        .setDepth(depth + 0.06)
        .setFlipX(flipWind)
        .setScale(breathX * 1.02, breathY * 1.02)
        .setAngle(-tilt * 0.5)
        .setAlpha(0.85 * alpha);

      // 飞舞上升的细锐风刃剑屑（轻量化 6 颗粒子）
      const mg = view.mist;
      mg.clear().setDepth(depth + 0.12);
      if (alpha > 0.04) {
        for (let m = 0; m < 6; m++) {
          const mh = (tick * 0.068 + m / 6 + t.id * 0.17) % 1;
          const ang = tick * 0.42 + m * 1.9;
          const mr = 38 + mh * 125;
          const mx = gx + Math.cos(ang) * mr;
          const my = gy - 16 - mh * 265;
          const ma = Math.sin(mh * Math.PI) * 0.82 * alpha;
          mg.fillStyle(m % 2 === 0 ? 0xffffff : 0x9ce4ff, ma);
          mg.fillCircle(mx, my, 2 + (m % 2));
        }
      }
    }

    for (const [id, view] of [...this.tornadoViews]) {
      if (!aliveIds.has(id)) {
        this.dispose(view.body);
        this.dispose(view.swirl);
        this.dispose(view.mist);
        this.tornadoViews.delete(id);
      }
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
        // 大小拔刀起手均赋予霸体金红护体脉冲 + 收刀蓄力寒光
        this.armorPulse(x, sy, depth - 0.1);
        swordmasterSfx.unsheathe();
        this.spawnSwordMotes(x + facing * 10, sy - 32, depth + 0.2, 8, 42, 34, 0xd4f4ff);
        break;
      case 'sm_shenkong':
        // 75 级破空斩（护石）：霸体聚剑气 + 双残像蓄势
        this.armorPulse(x, sy, depth - 0.1);
        swordmasterSfx.unsheathe();
        this.spawnSwordMotes(x + facing * 14, sy - 36, depth + 0.2, 12, 58, 46, 0xffe4a3);
        break;
      case 'sm_shunzhan':
        // 80 级瞬斩（护石准备时间 -40%）：极速纳刀爆出凝练金白闪光
        this.armorPulse(x, sy, depth - 0.1);
        swordmasterSfx.unsheathe();
        this.spawnStarlightBeam(x - 28, sy - 36, x + 28, sy - 36, depth + 0.5, 6, 0xffffff, 0xffd670, 140);
        this.spawnStarlightBeam(x, sy - 64, x, sy - 8, depth + 0.5, 6, 0xffffff, 0xffd670, 140);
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

      // 破军升龙击（复刻视频 00:15 / 00:26：身前月白寒玉弧形护盾 + 身后炽金淡墨流光长尾 + 寒玉挑空弯月）
      case 'sm_pojun': {
        if (castFrame === 3 || castFrame === 8) {
          swordmasterSfx.slash(true);
          // 前端月白寒玉霸体弧形冲击盾 + 尾部炽金流光拖尾
          this.spawnChargeBeam(x, sy - 32, facing, depth + 0.1, {
            length: 145,
            height: 44,
            frontColor: 0xe6faff,
            tailColor: 0xffb347,
            durationMs: 210,
          });
          if (this.hasSmTex('comet_tail')) {
            this.spawnSprite(smFxKey('comet_tail'), x - facing * 24, sy - 28, depth, {
              flipX: flip,
              scaleX: 1.04,
              scaleY: 0.72,
              targetScaleX: 1.38,
              targetScaleY: 0.56,
              tint: 0xffd28a,
              blendAdd: true,
              dx: facing * 88,
              durationMs: 220,
            });
          }
          this.spawnInkCloud(x - facing * 26, y, facing, 0.65, 0.72, 260);
        }
        if (castFrame === 13) {
          swordmasterSfx.badao(false);
          this.needleArc(x + facing * 46, sy - 58, depth + 0.25, 0.94, 0.98, flip, false, -68 * facing, 0xdff8ff, 340);
          this.spawnSwordMotes(x + facing * 54, sy - 68, depth + 0.3, 16, 98, 96, 0xfff0d0);
          shakeCamera(this.scene, 95, 0.0036);
        }
        break;
      }

      // 破军斩龙击（复刻视频 00:27 / 01:09：炽金月白横贯长虹光柱来回聚怪 + 第 3 段终点墨金裂地斩龙巨斩）
      case 'sm_zhanlong': {
        if (castFrame === 6 || castFrame === 20) {
          const isReturn = castFrame === 20;
          swordmasterSfx.slash(true);
          this.spawnChargeBeam(x, sy - 34, facing, depth + 0.18, {
            length: 250,
            height: 62,
            frontColor: isReturn ? 0xdcf7ff : 0xfff5d4,
            tailColor: isReturn ? 0x62caff : 0xffae42,
            durationMs: 270,
          });
          const pullKey = this.lib.ring(74, 30, 4, FX_PALETTES.lightsabre);
          this.spawnSprite(pullKey, x + facing * 42, this.screenY(y, 6), depth - 0.1, {
            blendAdd: true,
            alpha: 0.82,
            scaleX: 1.3,
            scaleY: 1.3,
            targetScaleX: 0.52,
            targetScaleY: 0.52,
            dx: facing * 82,
            durationMs: 270,
          });
          this.spawnInkCloud(x - facing * 28, y, facing, 0.76, 0.8, 340);
        }
        // 第 3 段终点重斩（重新设计）：贴地升天斩龙十字破空裂刃 + 高清炽金弧光 + 冲天剑气柱 + 裂地纹
        if (castFrame === 38) {
          swordmasterSfx.badao(true);
          swordmasterSfx.screenCrack();
          this.screenFlash(0.42, 105);
          const hx = x + facing * 66;
          const hy = sy - 42;
          const groundSy = this.screenY(y, 2);

          // 1) 主斩：自下而上撕裂苍穹的炽金月白巨型斜劈长虹（斩龙升天一刀）
          this.spawnStarlightBeam(
            hx - facing * 88,
            groundSy + 12,
            hx + facing * 170,
            hy - 155,
            depth + 0.55,
            15,
            0xfffdf2,
            0xffbe55,
            380,
          );
          // 2) 副斩：反手交叉斩落的寒玉冰白裂空副刃，构成凌厉十字斩龙印记
          this.after(45, () => {
            this.spawnStarlightBeam(
              hx - facing * 56,
              hy - 115,
              hx + facing * 145,
              groundSy + 6,
              depth + 0.5,
              10,
              0xffffff,
              0x8ce2ff,
              320,
            );
          });
          // 3) 高清炽金弯月 + 修长针尖斜斩贴图（抗锯齿古风笔锋，绝不用呆板几何半圆）
          if (this.hasSmTex('slash_gold_crescent')) {
            this.spawnSprite(smFxKey('slash_gold_crescent'), hx + facing * 8, hy - 14, depth + 0.42, {
              flipX: flip,
              angle: flip ? 28 : -28,
              scaleX: 1.15,
              scaleY: 1.12,
              targetScaleX: 1.48,
              targetScaleY: 1.38,
              blendAdd: true,
              holdMs: 55,
              durationMs: 360,
              ease: 'Cubic.easeOut',
            });
          }
          this.needleArc(hx, hy - 16, depth + 0.46, 1.24, 1.02, flip, false, -46 * facing, 0xfff0be, 360);
          // 4) 落刀点冲天白金剑柱 + 地面裂纹 + 淡墨烟云
          if (this.hasSmTex('sword_pillar_glow')) {
            this.spawnSprite(smFxKey('sword_pillar_glow'), hx + facing * 18, groundSy + 6, depth + 0.3, {
              originY: 0.96,
              scaleX: 0.92,
              scaleY: 1.55,
              targetScaleX: 0.54,
              targetScaleY: 1.85,
              tint: 0xffd88a,
              blendAdd: true,
              alpha: 0.92,
              durationMs: 420,
            });
          }
          const crackKey = this.lib.crack(150, FX_PALETTES.lightsabre);
          this.spawnSprite(crackKey, hx + facing * 14, groundSy, depth - 0.4, { durationMs: 680, targetScaleX: 1, targetScaleY: 1 });
          this.spawnInkCloud(hx - facing * 10, y, facing, 0.84, 0.78, 420);
          this.spawnSwordMotes(hx + facing * 16, hy - 22, depth + 0.6, 26, 175, 145, 0xfff3c8);
          shakeCamera(this.scene, 165, 0.006);
        }
        break;
      }

      // 拔刀斩（小拔刀，范围 +50%）：古风水墨月白旋风圆环居合双段斩（复刻视频 00:08）
      case 'sm_badao':
        if (castFrame === 10) {
          swordmasterSfx.badao(false);
          this.screenFlash(0.24, 75);
          const cx = x + facing * 10;
          const cy = sy - 22;
          // 第 1 刀：范围 +50%（115→280px）古风月白旋转风刃刀圈
          this.spawnBadaoCircle(cx, cy, depth + 0.3, {
            startRx: 115,
            endRx: 280,
            aspect: 0.42,
            ringWidth: 12,
            glowWidth: 32,
            fillAlpha: 0.14,
            swirlArcs: 3,
            coreColor: 0xffffff,
            outerColor: tint ?? 0x92e2ff,
            durationMs: 320,
          });
          this.spawnInkCloud(x - facing * 48, y, facing, 0.72, 0.65, 360);
          this.spawnSwordMotes(cx, cy, depth + 0.4, 14, 260, 96, 0xebf8ff);
          shakeCamera(this.scene, 80, 0.003);
        }
        if (castFrame === 16) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.2, 70);
          const cx = x + facing * 14;
          const cy = sy - 24;
          this.spawnBadaoCircle(cx, cy, depth + 0.36, {
            startRx: 138,
            endRx: 315,
            aspect: 0.42,
            ringWidth: 8,
            glowWidth: 24,
            fillAlpha: 0.08,
            swirlArcs: 2,
            coreColor: 0xf7fcff,
            outerColor: 0xb6ecff,
            durationMs: 280,
          });
          shakeCamera(this.scene, 95, 0.0036);
        }
        break;

      // 破空拔刀斩（大拔刀）：古风水墨月白满月大圆圈自然扩散全屏（复刻视频 00:34 / 00:50）
      case 'sm_dabadao':
        if (castFrame === 15) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.38, 105);
          const cx = x + facing * 14;
          const cy = sy - 24;

          this.spawnBadaoCircle(cx, cy, depth + 0.38, {
            startRx: 120,
            endRx: 310,
            aspect: 0.42,
            ringWidth: 16,
            glowWidth: 38,
            fillAlpha: 0.18,
            swirlArcs: 4,
            coreColor: 0xffffff,
            outerColor: tint ?? 0xa6e8ff,
            durationMs: 260,
          });

          this.spawnBadaoCircle(cx, cy, depth + 0.34, {
            startRx: 145,
            endRx: 780,
            aspect: 0.42,
            ringWidth: 18,
            glowWidth: 52,
            fillAlpha: 0.12,
            trailOffset: 48,
            swirlArcs: 5,
            coreColor: 0xffffff,
            outerColor: tint ?? 0x8ce2ff,
            durationMs: 580,
          });

          this.after(95, () => {
            this.spawnBadaoCircle(cx, cy, depth + 0.28, {
              startRx: 120,
              endRx: 710,
              aspect: 0.42,
              ringWidth: 9,
              glowWidth: 28,
              fillAlpha: 0.06,
              trailOffset: 30,
              swirlArcs: 3,
              coreColor: 0xf2fbff,
              outerColor: 0x76d6ff,
              durationMs: 500,
            });
          });

          this.spawnInkCloud(cx - facing * 56, y, facing, 0.88, 0.72, 460);
          this.spawnInkCloud(cx + facing * 56, y, facing === 1 ? -1 : 1, 0.88, 0.72, 460);
          this.spawnSwordMotes(cx, cy, depth + 0.45, 28, 480, 160, 0xebf8ff);
          shakeCamera(this.scene, 155, 0.0052);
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
          shakeCamera(this.scene, 80, 0.0032);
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
          shakeCamera(this.scene, 125, 0.0046);
        }
        break;

      // 幻影剑舞（复刻视频 00:28~00:31 / 01:10）：360° 放射状高速蓝白连斩光束 + 终结巨型水墨黑边月白半月剑气浪
      case 'sm_jianwu':
        if (castFrame >= 13 && castFrame <= 89 && (castFrame - 13) % 4 === 0) {
          const i = (castFrame - 13) / 4;
          swordmasterSfx.jianwuTick(i);
          const cx = x + facing * 64;
          const cy = sy - 34;
          const angRad = (((i * 47) % 180) - 90) * (Math.PI / 180);
          const len = 105 + (i % 3) * 32;
          // 360° 高速针尖蓝白放射剑芒（视频 01:10 极具张力的放射连斩线）
          this.spawnStarlightBeam(
            cx - Math.cos(angRad) * len,
            cy - Math.sin(angRad) * len * 0.72,
            cx + Math.cos(angRad) * len,
            cy + Math.sin(angRad) * len * 0.72,
            depth + 0.35,
            i % 2 === 0 ? 7.5 : 5,
            0xffffff,
            tint ?? 0x7ce0ff,
            190,
          );
          const angle = (((i * 41) % 110) - 55) * facing;
          const oy = ((i % 5) - 2) * 11;
          this.needleArc(cx + ((i % 3) - 1) * 16, cy + oy, depth + 0.2, 0.72, 0.54, i % 2 === 0 ? flip : !flip, i % 3 === 0, angle, tint, 220);
          if (i % 4 === 0) {
            this.spawnSwordMotes(cx, cy, depth + 0.4, 6, 92, 64, 0xebf8ff);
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
            // 恢复原版广受好评的 3 重慢推苍蓝/月白高清满月剑气浪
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
          this.spawnInkCloud(x + facing * 28, y, facing, 0.88, 0.78, 460);
          shakeCamera(this.scene, 155, 0.0052);
        }
        break;

      // 75 级极·神剑术（破空斩 · 护石形态）：本体 + 2 剑神残像三剑齐出（X 轴 +25%）→ 脱手前方 3 处空间星芒裂隙齐爆
      case 'sm_shenkong':
        if (castFrame === 12) {
          swordmasterSfx.badao(true);
          this.darkenScreen(760, 0.44);
          this.spawnInkCloud(x + facing * 56, y, facing, 0.92, 0.84, 460);

          // 1) 生成 2 个同步挥剑的剑神残像光影 + 本体共三路超长炽金/月白穿透斩痕（X 轴覆盖 +25% 达 490px）
          const origins = [
            { ox: x + facing * 16, oy: sy - 72, mainColor: 0xffe08a, arcColor: 0x9ce8ff },
            { ox: x, oy: sy - 34, mainColor: 0xffffff, arcColor: 0xffc864 },
            { ox: x - facing * 12, oy: sy + 6, mainColor: 0xaef0ff, arcColor: 0xffe08a },
          ];
          const riftNodes = [
            { rx: x + facing * 225, ry: sy - 82 },
            { rx: x + facing * 315, ry: sy - 34 },
            { rx: x + facing * 245, ry: sy + 14 },
          ];
          for (let i = 0; i < origins.length; i++) {
            const orig = origins[i]!;
            const node = riftNodes[i]!;
            // 护石核心视觉：上下 2 个真实挥剑剑神残像（半透明银蓝剑神重影同步挥斩）+ 剑气弧光
            if (i !== 1) {
              if (this.scene.textures.exists('actor:swordmaster-c')) {
                const ghost = this.track(
                  this.scene.add.image(orig.ox - facing * 16, orig.oy + 28, 'actor:swordmaster-c', 14),
                )
                  .setOrigin(0.5, 0.88)
                  .setFlipX(flip)
                  .setScale(0.76)
                  .setTint(i === 0 ? 0xa8ecff : 0xffe49c)
                  .setBlendMode(Phaser.BlendModes.ADD)
                  .setAlpha(0.86)
                  .setDepth(depth + (i === 0 ? -0.1 : 0.35));
                this.scene.tweens.add({
                  targets: ghost,
                  x: orig.ox + facing * 34,
                  alpha: 0,
                  duration: 460,
                  ease: 'Cubic.easeOut',
                  onComplete: () => this.dispose(ghost),
                });
              }
              this.needleArc(orig.ox + facing * 42, orig.oy, depth + 0.35, 0.88, 0.58, flip, i === 2, (i === 0 ? -16 : 16) * facing, 0xa8ecff, 280);
            }
            // 三道超长炽金+月白穿透斩痕（横扫前方 490px）
            const endX = orig.ox + facing * 490;
            const endY = node.ry + (i - 1) * 14;
            this.spawnStarlightBeam(orig.ox - facing * 18, orig.oy, endX, endY, depth + 0.55, i === 1 ? 11 : 8.5, 0xffffff, orig.mainColor, 260);
            this.spawnStarlightBeam(orig.ox, orig.oy + 6, endX, endY - 10, depth + 0.5, 5, 0xfff8dc, orig.arcColor, 220);
          }
          this.needleArc(x + facing * 64, sy - 34, depth + 0.48, 1.15, 0.72, flip, false, -6 * facing, 0xfff0c4, 280);

          // 2) 前方 3 处空间裂隙 1.0 秒内脱手高频连爆（10 波 × 3 裂隙 = 呼应 1 秒 30 次狂暴斩击，全 GPU 光束零卡顿）
          for (let wave = 0; wave < 10; wave++) {
            this.after(95 + wave * 82, () => {
              if (wave % 2 === 0) swordmasterSfx.slash(wave === 8);
              for (let n = 0; n < riftNodes.length; n++) {
                const { rx, ry } = riftNodes[n]!;
                const ang = ((wave * 37 + n * 41) % 150 - 75) * (Math.PI / 180);
                const len = 105 + (wave % 3) * 22;
                this.spawnStarlightBeam(
                  rx - Math.cos(ang) * len,
                  ry - Math.sin(ang) * len * 0.68,
                  rx + Math.cos(ang) * len,
                  ry + Math.sin(ang) * len * 0.68,
                  depth + 0.7,
                  wave >= 8 ? 9.5 : 6.5,
                  0xffffff,
                  (wave + n) % 2 === 0 ? 0x8be6ff : 0xffd268,
                  160,
                );
              }
              if (wave % 3 === 0) shakeCamera(this.scene, 48, 0.0022);
            });
          }

          // 3) 第 1 秒终结时刻 3 处裂隙齐爆成炽亮月白+淡紫红十字空间爆裂冲击波（复刻护石动图三点紫白爆裂）
          this.after(940, () => {
            swordmasterSfx.screenCrack();
            this.screenFlash(0.46, 115);
            for (const { rx, ry } of riftNodes) {
              // 横向空间裂纹强光 + 垂直冲击光刃
              this.spawnStarlightBeam(rx - 220, ry, rx + 220, ry, depth + 0.95, 11, 0xffffff, 0xff8ce8, 320);
              this.spawnStarlightBeam(rx, ry - 92, rx, ry + 92, depth + 0.9, 8, 0xffffff, 0x8ce2ff, 280);
              if (this.hasSmTex('starburst_ray')) {
                this.spawnSprite(smFxKey('starburst_ray'), rx, ry, depth + 1, {
                  scaleX: 0.34,
                  scaleY: 0.34,
                  targetScaleX: 1.28,
                  targetScaleY: 1.28,
                  tint: 0xf4c8ff,
                  blendAdd: true,
                  alpha: 0.96,
                  holdMs: 90,
                  durationMs: 360,
                  ease: 'Cubic.easeOut',
                });
              }
            }
            this.spawnSwordMotes(x + facing * 265, sy - 34, depth + 1.1, 26, 360, 180, 0xf2fbff);
            shakeCamera(this.scene, 165, 0.0058);
          });
        }
        break;

      // 80 级极·神剑术（瞬斩 · 护石形态）：准备 -40% → X 轴 +1/3 超长穿背（348px）+ 全 Y 轴纵深 1 秒 30 连斩光瀑
      case 'sm_shunzhan':
        if (castFrame === 8) {
          swordmasterSfx.badao(true);
          this.darkenScreen(1050, 0.54);
          const cam = this.scene.cameras.main;
          const midX = x + facing * 174;
          const endX = x + facing * 348;
          const centerY = sy - 36;
          // Y 轴全覆盖 3 纵深带（走廊上 / 中 / 下全覆盖）
          const laneYs = [this.screenY(24, 24), this.screenY(103, 24), this.screenY(182, 24)];

          // 1) 全屏高速冰蓝速度流线（覆盖全 Y 轴，复刻端游瞬斩超音速背景线）
          const viewLeft = cam.scrollX - 40;
          const viewRight = cam.scrollX + cam.width + 40;
          for (let line = 0; line < 10; line++) {
            const ly = cam.scrollY + 55 + ((cam.height - 110) * line) / 9;
            this.spawnStarlightBeam(
              viewLeft,
              ly,
              viewRight,
              ly,
              depth - 0.6,
              line % 3 === 0 ? 5.5 : 3.2,
              0xd8f6ff,
              0x2da8ff,
              280,
            );
          }
          // 穿刺路径主体纯白+冰蓝长虹（X 轴加长 1/3）
          this.spawnStarlightBeam(x - facing * 28, centerY, endX + facing * 34, centerY, depth + 0.6, 18, 0xffffff, 0x62d8ff, 260);
          this.spawnInkCloud(x, y, facing, 0.92, 0.82, 340);

          // 2) 1.0 秒内高频爆发 10 波覆盖全 Y 轴的 30 斩级金白+冰蓝交叉一闪光瀑（挂世界坐标，中断后摇转身也不打断演出）
          this.after(80, () => {
            // 穿背终点剑身双蓝十字闪光
            this.spawnStarlightBeam(endX - 46, centerY - 62, endX + 46, centerY + 62, depth + 0.85, 7, 0xffffff, 0x6cd8ff, 280);
            this.spawnStarlightBeam(endX - 46, centerY + 62, endX + 46, centerY - 62, depth + 0.85, 7, 0xffffff, 0x6cd8ff, 280);
            if (this.hasSmTex('slash_gold_crescent')) {
              this.spawnSprite(smFxKey('slash_gold_crescent'), midX, centerY, depth + 0.78, {
                flipX: flip,
                scaleX: 1.48,
                scaleY: 1.24,
                targetScaleX: 1.88,
                targetScaleY: 1.52,
                blendAdd: true,
                holdMs: 60,
                durationMs: 360,
                ease: 'Cubic.easeOut',
              });
            }
          });
          for (let wave = 0; wave < 10; wave++) {
            this.after(85 + wave * 82, () => {
              if (wave % 2 === 0) swordmasterSfx.slash(wave === 8);
              if (wave === 0) this.screenFlash(0.38, 85);
              for (let l = 0; l < laneYs.length; l++) {
                const rad = ((((wave * 43 + l * 53) % 150) - 75) * Math.PI) / 180;
                const len = 165 + ((wave + l) % 2) * 58;
                const ox = midX + (((wave + l) % 3) - 1) * 76;
                const oy = laneYs[l]!;
                this.spawnStarlightBeam(
                  ox - Math.cos(rad) * len,
                  oy - Math.sin(rad) * len * 0.7,
                  ox + Math.cos(rad) * len,
                  oy + Math.sin(rad) * len * 0.7,
                  depth + 0.88 + l * 0.02,
                  (wave + l) % 2 === 0 ? 11 : 7.5,
                  0xfffef5,
                  (wave + l) % 2 === 0 ? 0xffc652 : 0x6cd8ff,
                  185,
                );
              }
              if (wave % 3 === 0) shakeCamera(this.scene, 55, 0.0026);
            });
          }

          // 3) 第 1 秒终结裂空星爆冲击波 + 金白剑屑飘散
          this.after(920, () => {
            swordmasterSfx.screenCrack();
            this.screenFlash(0.42, 100);
            if (this.hasSmTex('starburst_ray')) {
              this.spawnSprite(smFxKey('starburst_ray'), midX, laneYs[1]!, depth + 1.05, {
                scaleX: 0.48,
                scaleY: 0.48,
                targetScaleX: 1.92,
                targetScaleY: 1.92,
                tint: 0xffe4a0,
                blendAdd: true,
                alpha: 1,
                holdMs: 90,
                durationMs: 380,
                ease: 'Cubic.easeOut',
              });
            }
            this.spawnSwordMotes(midX, laneYs[1]!, depth + 1.15, 28, 360, 210, 0xfff3c8);
            shakeCamera(this.scene, 155, 0.0058);
          });
        }
        break;

      // 极·鬼剑术（暴风式 · 复刻视频 00:38~00:44）：地面冰蓝古风剑阵 16 剑立阵 + 阵内超粗月白长虹交叉瞬斩
      case 'sm_baofeng':
        if (castFrame >= 42 && castFrame <= 150 && (castFrame - 42) % 9 === 0) {
          const i = Math.floor((castFrame - 42) / 9);
          swordmasterSfx.jianwuTick(i);
          const a1 = i * 1.9;
          const a2 = a1 + Math.PI * 0.88;
          const x1 = x + Math.cos(a1) * 188;
          const y1 = sy - 34 + Math.sin(a1) * 62;
          const x2 = x + Math.cos(a2) * 188;
          const y2 = sy - 34 + Math.sin(a2) * 62;
          // 贯穿整个剑阵的超粗月白冰蓝长虹瞬斩光束（视频 00:42~00:43 同款）
          this.spawnStarlightBeam(x1, y1, x2, y2, depth + 0.65, 13.5, 0xffffff, 0x6cd8ff, 280);
          if (i % 2 === 0) {
            this.spawnInkCloud((x1 + x2) * 0.5, y + Math.sin(i * 1.7) * 26, i % 4 === 0 ? 1 : -1, 0.64, 0.72, 380);
          }
          shakeCamera(this.scene, 55, 0.0024);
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
          this.playScreenCrackNet(x + facing * 24, sy - 32, depth + 1, 14);
          shakeCamera(this.scene, 240, 0.0082);
        }
        break;

      // 极·神剑术（流星落）：佩恩天道飞天双手托天悬停 + 远空斜射铺天盖地古风流星剑 + 赤橙冲天火焰剑柱 + 极速瞬落
      case 'sm_liuxing':
        if (castFrame >= 12 && castFrame <= 134 && (castFrame - 12) % 3 === 0) {
          const i = Math.floor((castFrame - 12) / 3);
          const swordTex = SACRED_SWORDS[i % SACRED_SWORDS.length]!;
          // 铺满 340px 范围的广阔落剑区，从远空斜向高速射入地面
          const tx = x + (((i * 97) % 520) - 260);
          const ty = y + (((i * 41) % 116) - 58);
          const slantX = (i % 2 === 0 ? 1 : -1) * (130 + (i % 4) * 35);
          const startScreenY = this.screenY(ty, 420);
          const endScreenY = this.screenY(ty, 2);
          const startX = tx + slantX;
          const rotDeg = (Math.atan2(endScreenY - startScreenY, tx - startX) * 180) / Math.PI - 90;

          // 远空飞剑尾焰光束
          this.spawnStarlightBeam(startX, startScreenY, tx, endScreenY, Math.round(ty) + 0.65, 5, 0xfff5e0, i % 3 === 0 ? 0x8ce2ff : 0xff8a3d, 195);

          if (this.hasSmTex(swordTex)) {
            this.spawnSprite(smFxKey(swordTex), startX, startScreenY, Math.round(ty) + 0.72, {
              angle: rotDeg,
              scaleX: 0.54,
              scaleY: 0.68,
              targetScaleX: 0.54,
              targetScaleY: 0.68,
              blendAdd: true,
              dx: tx - startX,
              dy: endScreenY - startScreenY,
              durationMs: 165,
              alpha: 0.98,
              targetAlpha: 0.94,
              ease: 'Quad.easeIn',
            });
          }
          this.after(158, () => {
            if (i % 2 === 0) swordmasterSfx.meteorImpact(false);
            // 每剑落地燃起视频 00:48 同款赤橙+冰蓝冲天火焰剑柱
            if (this.hasSmTex('sword_pillar_glow')) {
              this.spawnSprite(smFxKey('sword_pillar_glow'), tx, endScreenY + 10, Math.round(ty) + 0.45, {
                originY: 0.96,
                scaleX: 0.46,
                scaleY: 0.95,
                targetScaleX: 0.28,
                targetScaleY: 1.24,
                tint: i % 3 === 0 ? 0xa6e8ff : 0xff9248,
                blendAdd: true,
                alpha: 0.88,
                durationMs: 320,
              });
            }
            if (this.hasSmTex('meteor_burst')) {
              this.spawnSprite(smFxKey('meteor_burst'), tx, endScreenY + 8, Math.round(ty) + 0.55, {
                originY: 0.72,
                scaleX: 0.62,
                scaleY: 0.68,
                targetScaleX: 1.02,
                targetScaleY: 1.12,
                blendAdd: true,
                durationMs: 320,
              });
            }
          });
        }
        // 第 140 帧极速瞬落回地轰爆收尾
        if (castFrame === 140) {
          swordmasterSfx.meteorImpact(true);
          this.screenFlash(0.68, 135);
          this.spawnBadaoCircle(x, this.screenY(y, 8), depth + 0.85, {
            startRx: 100,
            endRx: 420,
            aspect: 0.4,
            ringWidth: 14,
            glowWidth: 40,
            fillAlpha: 0.14,
            swirlArcs: 3,
            coreColor: 0xfff8e6,
            outerColor: 0xff9e52,
            durationMs: 420,
          });
          if (this.hasSmTex('sword_pillar_glow')) {
            this.spawnSprite(smFxKey('sword_pillar_glow'), x, this.screenY(y, 2), depth + 0.9, {
              originY: 0.95,
              scaleX: 1.4,
              scaleY: 1.75,
              tint: 0xffb366,
              blendAdd: true,
              holdMs: 80,
              durationMs: 480,
            });
          }
          const crackKey = this.lib.crack(210, FX_PALETTES.lightsabre);
          this.spawnSprite(crackKey, x, this.screenY(y, 1), depth - 0.5, { durationMs: 820, targetScaleX: 1, targetScaleY: 1 });
          shakeCamera(this.scene, 210, 0.0078);
        }
        break;

      // 万剑归宗一段开启（释放时间减半 50%，仅 0.85s 极速展翅）：9..45 天降流星仙剑齐射 + 47 碎屏交错剑网
      case 'sm_wanjian':
        if (castFrame >= 9 && castFrame <= 45 && (castFrame - 9) % 6 === 0) {
          const i = Math.floor((castFrame - 9) / 6);
          this.playWanjianSkyMeteor(x + facing * (64 + (i % 3) * 34), y + ((i % 5) - 2) * 16, 18, facing);
        }
        if (castFrame === 47) {
          swordmasterSfx.screenCrack();
          this.screenFlash(0.52, 110);
          this.playScreenCrackNet(x + facing * 96, sy - 42, depth + 0.8, 12);
          shakeCamera(this.scene, 155, 0.0056);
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

  /** 预烘焙 512×512 高清古风水墨月白拔刀旋风刀环纹理（GPU 缩放 60FPS 零卡顿） */
  private ensureBadaoRingTexture(): string {
    if (this.scene.textures.exists(BADAO_RING_TEX_KEY)) return BADAO_RING_TEX_KEY;
    const S = 512;
    const tex = this.scene.textures.createCanvas(BADAO_RING_TEX_KEY, S, S);
    if (!tex) return BADAO_RING_TEX_KEY;
    const ctx = tex.context;
    const c = S / 2;
    const R = 216;

    // 1) 柔和月华径向扫面 + 外环宽幅寒玉柔光带
    const ringGrad = ctx.createRadialGradient(c, c, R * 0.55, c, c, R * 1.12);
    ringGrad.addColorStop(0, 'rgba(155, 224, 255, 0)');
    ringGrad.addColorStop(0.58, 'rgba(140, 218, 255, 0.09)');
    ringGrad.addColorStop(0.82, 'rgba(150, 226, 255, 0.36)');
    ringGrad.addColorStop(0.91, 'rgba(255, 255, 255, 0.96)');
    ringGrad.addColorStop(0.95, 'rgba(170, 232, 255, 0.42)');
    ringGrad.addColorStop(1, 'rgba(150, 224, 255, 0)');
    ctx.fillStyle = ringGrad;
    ctx.beginPath();
    ctx.arc(c, c, R * 1.12, 0, Math.PI * 2);
    ctx.fill();

    // 2) 内侧紧随拖尾气浪细环
    ctx.strokeStyle = 'rgba(176, 234, 255, 0.42)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, R * 0.84, 0, Math.PI * 2);
    ctx.stroke();

    // 3) 3 条丝滑渐细的古风笔锋月华旋风拖尾弧
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const baseA = (k / 3) * Math.PI * 2;
      const span = Math.PI * 0.58;
      const segs = 36;
      const arcR = R * (1.01 + (k % 2) * 0.025);
      for (let s = 0; s < segs; s++) {
        const u0 = s / segs;
        const u1 = (s + 1) / segs;
        const a0 = baseA + span * u0;
        const a1 = baseA + span * u1;
        const taper = Math.sin(u1 * Math.PI * 0.88);
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * Math.pow(u1, 1.3)})`;
        ctx.lineWidth = Math.max(1.5, 9 * taper);
        ctx.beginPath();
        ctx.arc(c, c, arcR, a0, a1);
        ctx.stroke();
      }
    }

    tex.refresh();
    return BADAO_RING_TEX_KEY;
  }

  /** 预烘焙 256×36 高清墨边月白针尖长虹剑芒纹理（GPU 旋转拉伸，彻底消灭多 Graphics 重绘掉帧） */
  private ensureStarlightBeamTexture(): string {
    if (this.scene.textures.exists(STARLIGHT_BEAM_TEX_KEY)) return STARLIGHT_BEAM_TEX_KEY;
    const W = 256;
    const H = 36;
    const tex = this.scene.textures.createCanvas(STARLIGHT_BEAM_TEX_KEY, W, H);
    if (!tex) return STARLIGHT_BEAM_TEX_KEY;
    const ctx = tex.context;
    const cy = H / 2;

    const drawDiamond = (hw: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(2, cy);
      ctx.lineTo(W * 0.5, cy - hw);
      ctx.lineTo(W - 2, cy);
      ctx.lineTo(W * 0.5, cy + hw);
      ctx.closePath();
      ctx.fill();
    };
    drawDiamond(16, 'rgba(130, 218, 255, 0.28)');
    drawDiamond(11, 'rgba(180, 236, 255, 0.62)');
    drawDiamond(5.2, 'rgba(255, 255, 255, 0.98)');

    tex.refresh();
    return STARLIGHT_BEAM_TEX_KEY;
  }

  /** 预烘焙 256×96 高清蓝白弧盾+炽金长虹冲击波纹理（破军 / 斩龙 60FPS GPU 精灵） */
  private ensureChargeBeamTexture(): string {
    if (this.scene.textures.exists(CHARGE_BEAM_TEX_KEY)) return CHARGE_BEAM_TEX_KEY;
    const W = 256;
    const H = 96;
    const tex = this.scene.textures.createCanvas(CHARGE_BEAM_TEX_KEY, W, H);
    if (!tex) return CHARGE_BEAM_TEX_KEY;
    const ctx = tex.context;
    const cy = H / 2;

    // 尾部炽金流光长虹
    const tailGrad = ctx.createLinearGradient(8, cy, W - 22, cy);
    tailGrad.addColorStop(0, 'rgba(255, 190, 90, 0)');
    tailGrad.addColorStop(0.55, 'rgba(255, 190, 90, 0.55)');
    tailGrad.addColorStop(1, 'rgba(255, 245, 215, 0.92)');
    ctx.fillStyle = tailGrad;
    ctx.beginPath();
    ctx.moveTo(W - 30, cy - 30);
    ctx.lineTo(W - 8, cy);
    ctx.lineTo(W - 30, cy + 30);
    ctx.lineTo(8, cy);
    ctx.closePath();
    ctx.fill();

    // 中心炽白剑气芯
    const coreGrad = ctx.createLinearGradient(54, cy, W - 4, cy);
    coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    coreGrad.addColorStop(0.6, 'rgba(255, 255, 255, 0.85)');
    coreGrad.addColorStop(1, 'rgba(255, 255, 255, 1)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.moveTo(W - 26, cy - 12);
    ctx.lineTo(W - 4, cy);
    ctx.lineTo(W - 26, cy + 12);
    ctx.lineTo(54, cy);
    ctx.closePath();
    ctx.fill();

    // 前端月白弧形霸体气盾
    ctx.strokeStyle = 'rgba(230, 250, 255, 0.96)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(W - 48, cy, 38, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();

    tex.refresh();
    return CHARGE_BEAM_TEX_KEY;
  }

  /**
   * 古风仙侠水墨月白拔刀圆圈（纯 GPU 预烘焙高清纹理缩放，0 帧 CPU 重绘，大拔刀全屏扩散满帧 60FPS！）
   */
  private spawnBadaoCircle(
    cx: number,
    cy: number,
    depth: number,
    opts: {
      startRx: number;
      endRx: number;
      aspect: number;
      ringWidth: number;
      glowWidth: number;
      fillAlpha: number;
      trailOffset?: number;
      swirlArcs?: number;
      coreColor: number;
      outerColor: number;
      durationMs: number;
    },
  ): void {
    const key = this.ensureBadaoRingTexture();
    const baseR = 216;
    const startSx = opts.startRx / baseR;
    const endSx = opts.endRx / baseR;
    const startSy = startSx * opts.aspect;
    const endSy = endSx * opts.aspect;

    const img = this.track(this.scene.add.image(cx, cy, key))
      .setDepth(depth)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(startSx, startSy)
      .setAlpha(0.96);
    if (opts.outerColor && opts.outerColor !== 0xffffff) {
      img.setTint(opts.outerColor);
    }

    // 仅 1 次 GPU 硬件变换 Tween：极速扩张并自然淡出，彻底消灭 400+ 次 CPU strokePath 卡顿
    this.scene.tweens.add({
      targets: img,
      scaleX: endSx,
      scaleY: endSy,
      alpha: 0,
      duration: opts.durationMs,
      ease: 'Cubic.easeOut',
      onComplete: () => this.dispose(img),
    });
  }

  /** 两端极尖锐的水墨月白针尖长虹剑芒（纯 GPU 精灵拉伸，幻影剑舞/破空斩/暴风式/万剑零掉帧） */
  private spawnStarlightBeam(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    depth: number,
    halfWidth: number,
    _coreColor: number,
    glowColor: number,
    durationMs: number,
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return;
    const key = this.ensureStarlightBeamTexture();
    const angle = Math.atan2(dy, dx);
    const scaleX = dist / 252;
    const scaleY = Math.max(0.25, halfWidth / 12);

    const img = this.track(this.scene.add.image(x1, y1, key))
      .setOrigin(0, 0.5)
      .setRotation(angle)
      .setDepth(depth)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(scaleX * 0.25, scaleY)
      .setAlpha(0.98);
    if (glowColor && glowColor !== 0xffffff) {
      img.setTint(glowColor);
    }

    this.scene.tweens.add({
      targets: img,
      scaleX,
      duration: Math.max(45, Math.round(durationMs * 0.22)),
      ease: 'Quad.easeOut',
      onComplete: () => {
        if (!img.scene) return;
        this.scene.tweens.add({
          targets: img,
          scaleY: scaleY * 0.18,
          alpha: 0,
          duration: Math.max(80, Math.round(durationMs * 0.78)),
          ease: 'Quad.easeIn',
          onComplete: () => this.dispose(img),
        });
      },
    });
  }

  /** 复刻视频 00:15 / 00:27 / 01:09 破军升龙 / 斩龙击的前端蓝白弧盾 + 尾部炽金流光长虹（纯 GPU 精灵） */
  private spawnChargeBeam(
    startX: number,
    cy: number,
    facing: 1 | -1,
    depth: number,
    opts: { length: number; height: number; frontColor: number; tailColor: number; durationMs: number },
  ): void {
    const key = this.ensureChargeBeamTexture();
    const sx = opts.length / 240;
    const sy = opts.height / 64;
    const img = this.track(this.scene.add.image(startX + facing * 12, cy, key))
      .setOrigin(facing === 1 ? 0.85 : 0.15, 0.5)
      .setFlipX(facing === -1)
      .setDepth(depth)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(sx * 0.72, sy)
      .setAlpha(0.95);
    if (opts.tailColor && opts.tailColor !== 0xffb347 && opts.tailColor !== 0xffae42) {
      img.setTint(opts.tailColor);
    }

    this.scene.tweens.add({
      targets: img,
      x: startX + facing * opts.length * 0.62,
      scaleX: sx * 1.12,
      scaleY: sy * 0.72,
      alpha: 0,
      duration: opts.durationMs,
      ease: 'Cubic.easeOut',
      onComplete: () => this.dispose(img),
    });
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
    this.painAuras.clear();
    this.tornadoViews.clear();
    for (const obj of this.objects) {
      if (obj.scene) obj.destroy();
    }
    this.objects.clear();
  }
}
