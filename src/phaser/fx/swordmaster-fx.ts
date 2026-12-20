/**
 * 剑魂黄金标杆战斗特效编排器（全面对标 docs/design/70/vfx-gold-standard.md）：
 * - 全部 21 招均由 public/assets/fx/sm_*.png（27 张原生纯黑底高清透明 PNG）驱动，彻底零 Canvas 面条棍 / 火柴剑 / 几何涂鸦；
 * - 色彩体系：纯白炽核（Core）+ 霜蓝冰青主体（Mid）+ 炽金/深玄墨/暗紫外锋反衬（Edge），在暖棕木地板上锐利不发虚；
 * - 2.5D 地面法阵与拔刀刀环统一采用「外层 Container(scaleY ≈ 0.42) 透视压扁 + 内层 1:1 正圆 Image 自由自转」防翘起；
 * - 规则与表现 1:1 严格对齐（暴风式 165 帧终结、流星落 145 帧触地爆、万剑二段规则 elapsedTicks 驱动 0ms 顿帧漂移、大拔刀 Linear 533ms、幻影剑舞按武器 hits 动态末斩）。
 * 只读实体的位置 / 朝向 / 帧号做表现，绝不写入规则层。
 */

import Phaser from 'phaser';
import type { Element } from '../../sim/stats/types';
import type { MenglongTornado, WanjianFinisherState } from '../../sim/skills/swordmaster/world';
import { baseSkillId, smFxKey, smHdFxKey, type SwordmasterHdFxName } from '../assets';
import { textResolutionFor } from '../pixel/stage';
import { shakeCamera } from '../screen-shake';
import { FxTextureLibrary } from './library';
import { FX_PALETTES, paletteForWeapon } from './palettes';
import { swordmasterSfx } from './swordmaster-sfx';

const STAGE_BG_DIM_DEPTH = -20;
const SCREEN_FLASH_DEPTH = 9800;
const CUTIN_DEPTH = 9920;
const JIANWU_BEAM_TEX_KEY = 'smfx_jianwu_starlight_beam_v1';

const SACRED_SWORD_KEYS: readonly SwordmasterHdFxName[] = ['sm_sacred_sword_ice', 'sm_sacred_sword_gold'];

interface SpriteOpts {
  flipX?: boolean;
  flipY?: boolean;
  angle?: number;
  targetAngle?: number;
  originX?: number;
  originY?: number;
  alpha?: number;
  targetAlpha?: number;
  tint?: number;
  blendAdd?: boolean;
  scaleX?: number;
  scaleY?: number;
  targetScaleX?: number;
  targetScaleY?: number;
  dx?: number;
  dy?: number;
  holdMs?: number;
  durationMs?: number;
  ease?: string;
}

interface SpinRingOpts {
  startRadius: number;
  endRadius: number;
  texRadius?: number;
  aspect?: number;
  spinDeg?: number;
  startAngle?: number;
  alpha?: number;
  tint?: number;
  blendAdd?: boolean;
  holdMs?: number;
  durationMs: number;
  ease?: string;
}

interface TornadoView {
  body: Phaser.GameObjects.Image;
  baseContainer: Phaser.GameObjects.Container;
  baseRing: Phaser.GameObjects.Image;
}

interface SpinRingHandle {
  container: Phaser.GameObjects.Container;
  ring: Phaser.GameObjects.Image;
}

interface BaofengSwordSlot {
  img: Phaser.GameObjects.Image | null;
  x: number;
  y: number;
  groundSy: number;
  tex: SwordmasterHdFxName;
  taken: boolean;
}

export class SwordmasterFxController {
  private readonly lib: FxTextureLibrary;
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  private readonly objects = new Set<Phaser.GameObjects.GameObject>();
  /** 万剑归宗 30s 背剑浮游态：背后精雕五刃圣灵光剑大羽翼 */
  private readonly wanjianWings = new Map<number, Phaser.GameObjects.Image[]>();
  /** 流星落滞空期：2.5D 平贴自转赤金锁敌大阵 */
  private readonly meteorRings = new Map<number, SpinRingHandle>();
  /** 流星落滞空期：佩恩天道托天古风仙尊圣环 */
  private readonly skyHalos = new Map<number, Phaser.GameObjects.Image>();
  /** 猛龙断空斩追踪龙卷风（NORMAL 立体水墨龙卷 + 2.5D 自转风涡底座） */
  private readonly tornadoViews = new Map<number, TornadoView>();
  /** 暴风式外圈 16 把插地竖剑实例列表（穿梭每斩一次，实时拔走 1 把，外圈竖剑逐把减少 16 → 0） */
  private baofengSwords: BaofengSwordSlot[] = [];
  private baofengCenter: { x: number; y: number } | null = null;
  /** 万剑归宗二段规则层 tick 同步游标（免疫顿帧漂移） */
  private wanjianFinId = 0;
  private wanjianFinTick = 0;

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

  private hasHd(name: SwordmasterHdFxName): boolean {
    return this.scene.textures.exists(smHdFxKey(name));
  }

  private hasLegacyCutin(): boolean {
    return this.scene.textures.exists(smFxKey('sm_cutin'));
  }

  private weaponTint(weapon?: string): number | undefined {
    switch (weapon) {
      case 'katana':
        return 0xffd2de;
      case 'greatsword':
        return 0xffe4a0;
      case 'shortsword':
        return 0xd8c8ff;
      case 'blunt':
        return 0xffdda6;
      default:
        return undefined;
    }
  }

  private spawnSprite(key: string, x: number, y: number, depth: number, opts: SpriteOpts = {}): Phaser.GameObjects.Image | null {
    if (!this.scene.textures.exists(key)) return null;
    const img = this.track(this.scene.add.image(x, y, key))
      .setOrigin(opts.originX ?? 0.5, opts.originY ?? 0.5)
      .setFlipX(Boolean(opts.flipX))
      .setFlipY(Boolean(opts.flipY))
      .setDepth(depth)
      .setAlpha(opts.alpha ?? 0.96);
    const sx = opts.scaleX ?? 1;
    const sy = opts.scaleY ?? 1;
    img.setScale(sx, sy);
    if (opts.angle !== undefined) img.setAngle(opts.angle);
    if (opts.tint !== undefined) img.setTint(opts.tint);
    if (opts.blendAdd) img.setBlendMode(Phaser.BlendModes.ADD);

    const startFade = () => {
      if (!img.scene) return;
      const tweenCfg: Phaser.Types.Tweens.TweenBuilderConfig = {
        targets: img,
        alpha: opts.targetAlpha ?? 0,
        scaleX: opts.targetScaleX ?? sx,
        scaleY: opts.targetScaleY ?? sy,
        x: img.x + (opts.dx ?? 0),
        y: img.y + (opts.dy ?? 0),
        duration: opts.durationMs ?? 240,
        ease: opts.ease ?? 'Cubic.easeOut',
        onComplete: () => this.dispose(img),
      };
      if (opts.targetAngle !== undefined) {
        tweenCfg.angle = opts.targetAngle;
      }
      this.scene.tweens.add(tweenCfg);
    };
    if (opts.holdMs && opts.holdMs > 0) {
      this.after(opts.holdMs, startFade);
    } else {
      startFade();
    }
    return img;
  }

  /**
   * 黄金标杆 2.5D 地面自转法阵/刀环标准容器：
   * 外层 Container 固定按 aspect(≈0.42) 透视压扁并做半径缩放，内层 1:1 正圆 Image 自由高速自转，绝对不会翘起变形！
   */
  private spawnGroundSpinRing(texName: SwordmasterHdFxName, cx: number, cy: number, depth: number, opts: SpinRingOpts): void {
    if (!this.hasHd(texName)) return;
    const aspect = opts.aspect ?? 0.42;
    const texRadius = opts.texRadius ?? 230;
    const startS = opts.startRadius / texRadius;
    const endS = opts.endRadius / texRadius;

    const ring = this.scene.add
      .image(0, 0, smHdFxKey(texName))
      .setOrigin(0.5, 0.5)
      .setAngle(opts.startAngle ?? 0);
    if (opts.tint !== undefined) ring.setTint(opts.tint);
    if (opts.blendAdd !== false) ring.setBlendMode(Phaser.BlendModes.ADD);

    const container = this.track(this.scene.add.container(cx, cy, [ring]))
      .setDepth(depth)
      .setScale(startS, startS * aspect)
      .setAlpha(opts.alpha ?? 0.96);

    const totalMs = (opts.holdMs ?? 0) + opts.durationMs;
    if (opts.spinDeg) {
      this.scene.tweens.add({
        targets: ring,
        angle: (opts.startAngle ?? 0) + opts.spinDeg,
        duration: totalMs,
        ease: 'Linear',
      });
    }

    if (opts.holdMs && opts.holdMs > 0) {
      this.scene.tweens.add({
        targets: container,
        scaleX: endS,
        scaleY: endS * aspect,
        duration: Math.min(280, opts.holdMs),
        ease: 'Cubic.easeOut',
      });
      this.after(opts.holdMs, () => {
        if (!container.scene) return;
        this.scene.tweens.add({
          targets: container,
          alpha: 0,
          duration: opts.durationMs,
          ease: 'Quad.easeIn',
          onComplete: () => this.dispose(container),
        });
      });
    } else {
      this.scene.tweens.add({
        targets: container,
        scaleX: endS,
        scaleY: endS * aspect,
        alpha: 0,
        duration: opts.durationMs,
        ease: opts.ease ?? 'Linear',
        onComplete: () => this.dispose(container),
      });
    }
  }

  /** 觉醒 / Buff 立绘插画（统一放置左下角血球正上方安全区，绝不遮挡血球与中央大招演出视野） */
  playAwakenCutin(title: string, side: 'left' | 'center' = 'left'): void {
    if (!this.hasLegacyCutin()) return;
    this.playJobCutin(smFxKey('sm_cutin'), title, '#e8f8ff', '#0a192f', side, 820);
  }

  /** 通用三职业立绘插画演出（统一放置左下角血球正上方安全区） */
  playJobCutin(
    texKey: string,
    title: string,
    textColor = '#e8f8ff',
    strokeColor = '#0a192f',
    _side: 'left' | 'center' = 'left',
    holdMs = 820,
  ): void {
    swordmasterSfx.awakenCutin();
    if (!this.scene.textures.exists(texKey)) return;
    const cam = this.scene.cameras.main;
    const texImg = this.scene.textures.get(texKey).getSourceImage() as { width?: number; height?: number } | null;
    const natH = Math.max(120, texImg?.height ?? 520);
    const natW = Math.max(120, texImg?.width ?? 420);
    const targetH = Math.min(cam.height * 0.42, 232);
    const scale = targetH / natH;
    const halfW = (natW * scale) * 0.5;
    const targetX = Math.max(halfW + 30, cam.width * 0.145);
    const bottomY = cam.height - Math.max(108, cam.height * 0.215);

    const img = this.track(this.scene.add.image(targetX - 72, bottomY, texKey))
      .setOrigin(0.5, 1)
      .setScrollFactor(0)
      .setDepth(CUTIN_DEPTH)
      .setScale(scale)
      .setAlpha(0);

    this.scene.tweens.add({
      targets: img,
      alpha: 0.94,
      x: targetX,
      duration: 180,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.after(holdMs, () => {
          if (!img.scene) return;
          this.scene.tweens.add({
            targets: img,
            alpha: 0,
            x: targetX - 36,
            duration: 240,
            ease: 'Quad.easeIn',
            onComplete: () => this.dispose(img),
          });
        });
      },
    });

    const label = this.track(
      this.scene.add
        .text(targetX - 44, bottomY + 4, title, {
          resolution: textResolutionFor(this.scene),
          fontFamily: '"STKaiti", "KaiTi", "Microsoft YaHei", serif',
          fontSize: '20px',
          fontStyle: 'bold',
          color: textColor,
          stroke: strokeColor,
          strokeThickness: 4,
        })
        .setOrigin(0.5, 0)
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

  /** 觉醒背景压暗（depth -20：压暗舞台背景，保持角色、剑阵与刀光高对比纯亮） */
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
  screenFlash(alpha = 0.38, durationMs = 95): void {
    const cam = this.scene.cameras.main;
    const flash = this.track(this.scene.add.rectangle(0, 0, cam.width + 64, cam.height + 64, 0xeefaff, 1))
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

  /** 斩后飘散的细碎剑气星屑 */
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
        targetScaleX: 0.35,
        targetScaleY: 0.35,
        dx: ox * 0.4 + (Math.random() - 0.5) * 32,
        dy: -16 - Math.random() * 26,
        alpha: 0.9,
        durationMs: 320 + Math.random() * 240,
        ease: 'Quad.easeOut',
      });
    }
  }

  /** 起跳 / 落地 / 突进灰白尘土 */
  playDust(x: number, y: number, facing: 1 | -1 = 1): void {
    const key = this.lib.dust(30, 14, FX_PALETTES.dust.main);
    this.spawnSprite(key, x - facing * 8, this.screenY(y, 2), Math.round(y) - 0.2, {
      alpha: 0.78,
      dx: -facing * 16,
      targetScaleX: 1.28,
      targetScaleY: 0.85,
      durationMs: 220,
    });
  }

  /** 命中火花 */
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

  /** 武器 / 技能属性攻击命中光点（火橙 / 光白 / 冰蓝 / 暗深紫） */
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
    const halo = this.track(this.scene.add.circle(x, sy, 18, p.halo, 0.62)).setDepth(depth).setBlendMode(Phaser.BlendModes.ADD);
    const dot = this.track(this.scene.add.circle(x, sy, 10, p.main, 0.96)).setDepth(depth + 0.1).setBlendMode(Phaser.BlendModes.ADD);
    const core = this.track(this.scene.add.circle(x, sy, 4.5, p.core, 1)).setDepth(depth + 0.2).setBlendMode(Phaser.BlendModes.ADD);
    const crossKey = this.lib.cross(30, { core: p.core, main: p.main, outer: p.halo, glow: p.halo });
    this.spawnSprite(crossKey, x, sy, depth + 0.15, {
      angle: element === 'dark' ? 45 : 0,
      blendAdd: true,
      alpha: 0.96,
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
    this.spawnGroundSpinRing('sm_badao_ring_hd', x, this.screenY(y, z + 22), Math.round(y) + 1.1, {
      startRadius: 24,
      endRadius: 68,
      aspect: 0.42,
      spinDeg: 110,
      durationMs: 200,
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

  /** 高清碎镜裂空交错爆裂（取代旧菱形面条网，0 根程序细棍） */
  private playShatterBurst(cx: number, cy: number, depth: number, scale = 1.0, tint?: number): void {
    swordmasterSfx.screenCrack();
    if (this.hasHd('sm_slash_crack_boom')) {
      this.spawnSprite(smHdFxKey('sm_slash_crack_boom'), cx, cy, depth + 1, {
        scaleX: 0.36 * scale,
        scaleY: 0.36 * scale,
        targetScaleX: 1.18 * scale,
        targetScaleY: 1.18 * scale,
        angle: -12,
        targetAngle: 14,
        tint,
        blendAdd: true,
        holdMs: 90,
        durationMs: 420,
        ease: 'Cubic.easeOut',
      });
    }
    if (this.hasHd('sm_slash_cross_burst')) {
      for (let i = 0; i < 3; i++) {
        this.after(i * 45, () => {
          this.spawnSprite(smHdFxKey('sm_slash_cross_burst'), cx + (i - 1) * 42, cy + (i % 2 === 0 ? -14 : 14), depth + 1.2 + i * 0.05, {
            angle: i * 38 - 24,
            scaleX: (0.48 + i * 0.14) * scale,
            scaleY: (0.48 + i * 0.14) * scale,
            targetScaleX: (0.92 + i * 0.16) * scale,
            targetScaleY: (0.92 + i * 0.16) * scale,
            tint,
            blendAdd: true,
            durationMs: 280,
          });
        });
      }
    }
    this.spawnSwordMotes(cx, cy, depth + 2, 24, 340 * scale, 180 * scale, tint ?? 0xebf8ff);
  }

  /** 高清锋利柳叶斩弧（取代平滑单色弯月） */
  private slashArc(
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
    texName: SwordmasterHdFxName = 'sm_slash_arc_light',
    blendAdd = true,
  ): void {
    if (this.hasHd(texName)) {
      this.spawnSprite(smHdFxKey(texName), x, screenY, depth, {
        flipX,
        flipY,
        angle,
        scaleX: scaleX * 0.78,
        scaleY: scaleY * 0.78,
        targetScaleX: scaleX * 1.06,
        targetScaleY: scaleY * 0.98,
        tint,
        blendAdd,
        durationMs,
        ease: 'Cubic.easeOut',
      });
      return;
    }
    const key = this.lib.arc(Math.round(220 * scaleX), Math.round(92 * scaleY), true, flipY ? -1 : 1, 7, 125, FX_PALETTES.lightsabre);
    this.spawnSprite(key, x, screenY, depth, { flipX, angle, blendAdd: true, durationMs });
  }

  /**
   * 75 级破空斩 / 80 级瞬斩专属受击反馈（1:1 绑定每次 combat:hit 伤害跳数）：
   * - 彻底替代怪物身上原有圆光球爆炸；
   * - 以被击中怪物自身实时坐标 (x, y, z) 为中心爆发锐利棱形交叉斩爆，第 30 跳轰出终结裂空大星爆！
   */
  playDiamondHitBurst(
    skillBase: 'sm_shenkong' | 'sm_shunzhan',
    x: number,
    y: number,
    z: number,
    crit: boolean,
    hitSeq: number,
    isFinal: boolean,
  ): void {
    const sy = this.screenY(y, z + 30);
    const depth = Math.round(y) + 5.6;
    const isShenkong = skillBase === 'sm_shenkong';

    if (hitSeq % 3 === 1) swordmasterSfx.slash(isFinal);

    // 1) 每跳一次伤害 → 在被击中怪物自身中心爆 1 次锐利棱形交叉斩爆（30 跳 = 30 次棱形多段连爆，零圆光球！）
    const jitterX = (((hitSeq * 23) % 24) - 12);
    const jitterY = (((hitSeq * 17) % 20) - 10);
    const angle = ((hitSeq * 47) % 180) - 90;
    const tint = isShenkong
      ? hitSeq % 2 === 0
        ? 0xf4a8ff
        : 0xa6ecff
      : hitSeq % 2 === 0
        ? 0xffd97a
        : 0x7ce6ff;

    if (this.hasHd('sm_slash_cross_burst')) {
      const baseSc = (crit ? 0.34 : 0.28) + (hitSeq % 3) * 0.04;
      this.spawnSprite(smHdFxKey('sm_slash_cross_burst'), x + jitterX, sy + jitterY, depth + (hitSeq % 5) * 0.02, {
        angle,
        scaleX: baseSc * 0.72,
        scaleY: baseSc * 0.72,
        targetScaleX: baseSc * 1.48,
        targetScaleY: baseSc * 1.48,
        tint,
        blendAdd: true,
        alpha: 0.96,
        durationMs: 165,
        ease: 'Cubic.easeOut',
      });
    }

    // 2) 第 30 跳终结段：在该受击怪物中心轰出大型紫白/炽金棱形裂空星爆 + 强震屏
    if (isFinal) {
      swordmasterSfx.screenCrack();
      this.screenFlash(isShenkong ? 0.36 : 0.38, 100);
      const boomTex: SwordmasterHdFxName = isShenkong ? 'sm_rift_detonate' : 'sm_slash_crack_boom';
      if (this.hasHd(boomTex)) {
        this.spawnSprite(smHdFxKey(boomTex), x, sy, depth + 0.8, {
          scaleX: 0.34,
          scaleY: 0.34,
          targetScaleX: 0.98,
          targetScaleY: 0.98,
          angle: -16,
          targetAngle: 18,
          tint: isShenkong ? undefined : 0xffe49c,
          blendAdd: true,
          holdMs: 75,
          durationMs: 360,
          ease: 'Cubic.easeOut',
        });
      }
      this.spawnSwordMotes(x, sy, depth + 1, 18, 180, 120, isShenkong ? 0xf6c8ff : 0xfff3c8);
      shakeCamera(this.scene, 155, 0.0056);
    } else if (hitSeq % 6 === 0) {
      shakeCamera(this.scene, 42, 0.002);
    }
  }

  /** 暴风式一觉：2.5D 平贴高速自转古风剑阵 + 16 把精雕龙首圣剑插地入列（供穿梭阶段逐把拔起减一！） */
  private spawnBaofengSwordCircle(x: number, y: number): void {
    // 清理上一轮残留句柄
    for (const s of this.baofengSwords) {
      if (s.img) this.dispose(s.img);
    }
    this.baofengSwords = [];
    this.baofengCenter = { x, y };

    const depthBase = Math.round(y);
    const groundSy = this.screenY(y, 2);

    this.spawnGroundSpinRing('sm_baofeng_ring', x, groundSy, depthBase - 11, {
      startRadius: 120,
      endRadius: 238,
      texRadius: 224,
      aspect: 0.42,
      spinDeg: 240,
      alpha: 0.96,
      holdMs: 2580,
      durationMs: 360,
    });

    const total = 16;
    const rx = 204;
    const ry = 76;
    for (let i = 0; i < total; i++) {
      const a = (i / total) * Math.PI * 2;
      const sx = x + Math.cos(a) * rx;
      const syWorld = y + Math.sin(a) * ry;
      const groundScreenY = this.screenY(syWorld, 2);
      const swordTex = SACRED_SWORD_KEYS[i % SACRED_SWORD_KEYS.length]!;
      const slot: BaofengSwordSlot = { img: null, x: sx, y: syWorld, groundSy: groundScreenY, tex: swordTex, taken: false };
      this.baofengSwords.push(slot);

      // 0..290ms 依次急速插地，90ms 落地 → 第 24 帧前 16 把全部插稳，等待第 36 帧起人物飞天逐把拔剑穿梭！
      const delay = 14 + i * 17;
      this.after(delay, () => {
        if (slot.taken || !this.hasHd(swordTex)) return;
        if (i % 2 === 0) swordmasterSfx.swordPlant(i);
        const swordDepth = Math.round(syWorld) + 0.35;
        const swordImg = this.track(this.scene.add.image(sx, groundScreenY - 210, smHdFxKey(swordTex)))
          .setOrigin(0.5, 0.94)
          .setDepth(swordDepth)
          .setScale(0.32, 0.34)
          .setAlpha(0.98);
        slot.img = swordImg;
        this.scene.tweens.add({
          targets: swordImg,
          y: groundScreenY + 4,
          duration: 90,
          ease: 'Cubic.easeIn',
          onComplete: () => {
            if (slot.taken || !swordImg.scene) return;
            if (this.hasHd('sm_slash_cross_burst')) {
              this.spawnSprite(smHdFxKey('sm_slash_cross_burst'), sx, groundScreenY - 12, swordDepth + 0.1, {
                scaleX: 0.16,
                scaleY: 0.16,
                targetScaleX: 0.3,
                targetScaleY: 0.3,
                blendAdd: true,
                durationMs: 160,
              });
            }
          },
        });
      });
    }
  }

  /** 暴风式穿梭取剑：实时拔走第 swordIdx 把外圈竖剑（外圈少一把！），化作飞掠剑光横切阵心后消散 */
  private consumeBaofengSword(swordIdx: number, step: number): void {
    const slot = this.baofengSwords[swordIdx];
    const center = this.baofengCenter;
    if (!slot || slot.taken || !center) return;
    slot.taken = true;

    const oppAng = (swordIdx / 16) * Math.PI * 2 + Math.PI * 0.92;
    const targetX = center.x + Math.cos(oppAng) * 148;
    const targetSy = this.screenY(center.y + Math.sin(oppAng) * 48, 56);
    const startX = slot.x;
    const startSy = slot.groundSy - 48;
    const rotDeg = (Math.atan2(targetSy - startSy, targetX - startX) * 180) / Math.PI - 90;
    const depth = Math.round(center.y) + 1.8;

    // 1) 地上那把竖剑立刻腾空拔出并随人物横掠过阵心后消散（外圈肉眼可见少 1 把！）
    if (slot.img && slot.img.scene) {
      const img = slot.img;
      slot.img = null;
      this.scene.tweens.killTweensOf(img);
      img.setOrigin(0.5, 0.5).setDepth(depth + 0.4).setAngle(rotDeg).setBlendMode(Phaser.BlendModes.ADD);
      this.scene.tweens.add({
        targets: img,
        x: targetX,
        y: targetSy,
        scaleX: 0.38,
        scaleY: 0.48,
        alpha: 0,
        duration: 155,
        ease: 'Quad.easeOut',
        onComplete: () => this.dispose(img),
      });
    }

    // 2) 原插地位置留下一闪拔剑光痕 + 贯穿阵心的凌厉弧刃与剑芒
    if (this.hasHd('sm_slash_cross_burst')) {
      this.spawnSprite(smHdFxKey('sm_slash_cross_burst'), startX, slot.groundSy - 24, depth, {
        angle: step * 35,
        scaleX: 0.22,
        scaleY: 0.22,
        targetScaleX: 0.44,
        targetScaleY: 0.44,
        blendAdd: true,
        durationMs: 170,
      });
    }
    const midX = (startX + targetX) * 0.5;
    const midSy = (startSy + targetSy) * 0.5;
    const flip = targetX < startX;
    this.slashArc(midX, midSy, depth + 0.2, 0.58, 0.42, flip, step % 2 === 1, rotDeg * 0.35, undefined, 210, 'sm_jianwu_wave');
    this.spawnSwordMotes(midX, midSy, depth + 0.3, 6, 90, 54, 0xd8f8ff);
  }

  /** 万剑归宗 30s 背剑浮游态：精雕实体圣剑高空斜坠穿插目标，135ms 精确对齐规则 8 tick（133ms）伤害 */
  playWanjianSkyMeteor(x: number, y: number, z: number, facing: 1 | -1): void {
    const endY = this.screenY(y, z + 26);
    const depth = Math.round(y) + 2.4;
    const count = Math.random() < 0.42 ? 2 : 1;

    for (let k = 0; k < count; k++) {
      this.after(k * 52, () => {
        const swordTex = SACRED_SWORD_KEYS[(Math.floor(Math.random() * 2) + k) % SACRED_SWORD_KEYS.length]!;
        const slant = (k === 0 ? -facing : facing) * (66 + Math.random() * 48);
        const startX = x + slant;
        const startY = endY - 310 - Math.random() * 48;
        const tx = x + (k === 0 ? 0 : (Math.random() - 0.5) * 32);
        const ty = endY + (k === 0 ? 0 : (Math.random() - 0.5) * 18);
        const angleDeg = (Math.atan2(ty - startY, tx - startX) * 180) / Math.PI - 90;

        swordmasterSfx.swordPlant(k);
        if (this.hasHd(swordTex)) {
          const img = this.track(this.scene.add.image(startX, startY, smHdFxKey(swordTex)))
            .setOrigin(0.5, 0.88)
            .setDepth(depth + k * 0.1)
            .setScale(0.32, 0.38)
            .setAngle(angleDeg)
            .setAlpha(0.98);
          this.scene.tweens.add({
            targets: img,
            x: tx,
            y: ty,
            duration: 133,
            ease: 'Quad.easeIn',
            onComplete: () => {
              if (this.hasHd('sm_slash_cross_burst')) {
                this.spawnSprite(smHdFxKey('sm_slash_cross_burst'), tx, ty - 6, depth + 0.25, {
                  angle: angleDeg + 45,
                  scaleX: 0.28,
                  scaleY: 0.28,
                  targetScaleX: 0.46,
                  targetScaleY: 0.46,
                  blendAdd: true,
                  durationMs: 210,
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

  playWanjianAutoSword(x: number, y: number, facing: 1 | -1): void {
    this.playWanjianSkyMeteor(x + facing * 70, y, 0, facing);
  }

  /**
   * 万剑归宗二段「万剑诀·天剑镇魂」规则 tick 1:1 驱动器（彻底根治 450ms 顿帧漂移 Bug！）：
   * - 1 tick：压暗 + Cut-in + 2.5D 平贴自转镇魂大阵；
   * - 8..32 tick：高空 7 把精雕圣剑一字排开；
   * - 36..144 tick：28 把精雕圣剑八方穿心（严格覆盖 48..144 的 9 段伤害）；
   * - 145 tick：苍蓝满月水墨流云幕盛大降临静默蓄势；
   * - 162 tick：0ms 误差同步规则终结大爆炸！
   */
  syncWanjianFinisher(fin: WanjianFinisherState | null): void {
    if (!fin) {
      this.wanjianFinTick = 0;
      return;
    }
    if (fin.id !== this.wanjianFinId) {
      this.wanjianFinId = fin.id;
      this.wanjianFinTick = 0;
    }
    if (fin.elapsedTicks <= this.wanjianFinTick) return;

    const prevTick = this.wanjianFinTick;
    this.wanjianFinTick = fin.elapsedTicks;
    const x = fin.x;
    const y = fin.y;
    const groundSy = this.screenY(y, 2);
    const suspendSy = this.screenY(y, 68);
    const depth = Math.round(y) + 6;
    const cam = this.scene.cameras.main;

    for (let t = prevTick + 1; t <= fin.elapsedTicks; t++) {
      // 阶段 1（tick 1）：压暗 + Cut-in + 2.5D 自转镇魂大阵 + 四道精雕光剑锁链立阵
      if (t === 1) {
        this.darkenScreen(3400, 0.74);
        this.screenFlash(0.45, 110);
        this.playAwakenCutin('万剑诀 · 天剑镇魂', 'left');
        this.spawnGroundSpinRing('sm_baofeng_ring', x, groundSy, Math.round(y) - 10, {
          startRadius: 110,
          endRadius: 230,
          texRadius: 224,
          aspect: 0.42,
          spinDeg: 280,
          tint: 0xdcf6ff,
          holdMs: 2850,
          durationMs: 380,
        });
        for (let c = 0; c < 4; c++) {
          const a = (c / 4) * Math.PI * 2 + Math.PI / 4;
          const cx = x + Math.cos(a) * 68;
          const cy = y + Math.sin(a) * 26;
          const sTex = SACRED_SWORD_KEYS[c % 2]!;
          if (this.hasHd(sTex)) {
            this.spawnSprite(smHdFxKey(sTex), cx, this.screenY(cy, 2) + 12, Math.round(cy) + 1.2, {
              originY: 0.94,
              scaleX: 0.34,
              scaleY: 0.42,
              targetScaleX: 0.34,
              targetScaleY: 0.42,
              holdMs: 2650,
              durationMs: 300,
            });
          }
        }
      }

      // 阶段 1.5（tick 8..32 每 4 tick 1 把）：高空一字排开 7 把精雕圣剑，随后齐射俯冲
      if (t >= 8 && t <= 32 && (t - 8) % 4 === 0) {
        const s = (t - 8) / 4;
        const sx = x + (s - 3) * 46;
        const topSy = suspendSy - 168 - (s % 2) * 14;
        const sTex = SACRED_SWORD_KEYS[s % 2]!;
        swordmasterSfx.swordPlant(s);
        if (this.hasHd(sTex)) {
          const skySword = this.track(this.scene.add.image(sx, topSy - 34, smHdFxKey(sTex)))
            .setOrigin(0.5, 0.5)
            .setDepth(depth + 3)
            .setScale(0.36, 0.44)
            .setAlpha(0);
          this.scene.tweens.add({
            targets: skySword,
            y: topSy,
            alpha: 0.98,
            duration: 160,
            ease: 'Cubic.easeOut',
            onComplete: () => {
              this.after(340, () => {
                if (!skySword.scene) return;
                this.scene.tweens.add({
                  targets: skySword,
                  x,
                  y: suspendSy,
                  alpha: 0,
                  scaleX: 0.22,
                  scaleY: 0.56,
                  duration: 150,
                  ease: 'Quad.easeIn',
                  onComplete: () => this.dispose(skySword),
                });
              });
            },
          });
        }
      }

      // 阶段 2（tick 36..144 每 4 tick 1 把，共 28 把）：八方精雕实体圣剑高频穿心 + 高清交错剑芒
      if (t >= 36 && t <= 144 && (t - 36) % 4 === 0) {
        const i = (t - 36) / 4;
        const sTex = SACRED_SWORD_KEYS[i % 2]!;
        const angleRad = ((i * 137.5) % 360) * (Math.PI / 180);
        const dist = 280 + (i % 3) * 42;
        const startX = x + Math.cos(angleRad) * dist;
        const startY = suspendSy + Math.sin(angleRad) * dist * 0.65 - 36;
        const hitX = x + (((i * 29) % 44) - 22);
        const hitY = suspendSy + (((i * 19) % 34) - 17);
        const rotDeg = (Math.atan2(hitY - startY, hitX - startX) * 180) / Math.PI - 90;
        if (i % 2 === 0) swordmasterSfx.swordPlant(i);
        if (this.hasHd(sTex)) {
          const img = this.track(this.scene.add.image(startX, startY, smHdFxKey(sTex)))
            .setOrigin(0.5, 0.88)
            .setDepth(depth + (i % 4) * 0.1)
            .setScale(0.32, 0.4)
            .setAngle(rotDeg)
            .setAlpha(0.98);
          this.scene.tweens.add({
            targets: img,
            x: hitX,
            y: hitY,
            duration: 115,
            ease: 'Quad.easeIn',
            onComplete: () => {
              if (this.hasHd('sm_slash_cross_burst')) {
                this.spawnSprite(smHdFxKey('sm_slash_cross_burst'), hitX, hitY, depth + 1, {
                  angle: rotDeg + 45,
                  scaleX: 0.28 + (i % 3) * 0.06,
                  scaleY: 0.28 + (i % 3) * 0.06,
                  targetScaleX: 0.48 + (i % 3) * 0.08,
                  targetScaleY: 0.48 + (i % 3) * 0.08,
                  blendAdd: true,
                  durationMs: 200,
                });
              }
              if (i % 3 === 0) {
                this.spawnSwordMotes(hitX, hitY, depth + 1.2, 6, 72, 54, 0xd8f8ff);
                shakeCamera(this.scene, 55, 0.0024);
              }
              this.dispose(img);
            },
          });
        }
      }

      // 阶段 3（tick 145）：苍蓝满月水墨流云幕盛大展开 + 静默凝剑蓄势（145..161 tick = 280ms）
      if (t === 145) {
        if (this.hasHd('sm_wanjian_moon')) {
          const moon = this.track(this.scene.add.image(cam.width * 0.5, cam.height * 0.44, smHdFxKey('sm_wanjian_moon')))
            .setScrollFactor(0)
            .setDepth(STAGE_BG_DIM_DEPTH + 1)
            .setScale(Math.max(cam.width / 920, cam.height / 520))
            .setAlpha(0)
            .setBlendMode(Phaser.BlendModes.ADD);
          this.scene.tweens.add({
            targets: moon,
            alpha: 0.94,
            duration: 240,
            onComplete: () => {
              this.after(780, () => {
                if (!moon.scene) return;
                this.scene.tweens.add({ targets: moon, alpha: 0, duration: 360, onComplete: () => this.dispose(moon) });
              });
            },
          });
        }
        swordmasterSfx.unsheathe();
      }

      // 阶段 4（tick 162，与规则层第 162 tick 终结大爆炸 0ms 精确同步！）：万剑归一苍蓝满月裂空大爆
      if (t === fin.explodeTick) {
        swordmasterSfx.badao(true);
        swordmasterSfx.meteorImpact(true);
        this.screenFlash(0.74, 150);
        this.playShatterBurst(x, suspendSy, depth + 4, 1.38);
        this.spawnGroundSpinRing('sm_dabadao_ring_hd', x, groundSy, depth + 3.5, {
          startRadius: 110,
          endRadius: 430,
          texRadius: 295,
          aspect: 0.42,
          spinDeg: 180,
          durationMs: 460,
          ease: 'Cubic.easeOut',
        });
        if (this.hasHd('sm_ground_shock_gold')) {
          this.spawnSprite(smHdFxKey('sm_ground_shock_gold'), x, groundSy, depth + 3, {
            scaleX: 0.72,
            scaleY: 0.65,
            targetScaleX: 1.48,
            targetScaleY: 1.15,
            tint: 0xa8ecff,
            blendAdd: true,
            durationMs: 460,
          });
        }
        shakeCamera(this.scene, 240, 0.0085);
      }
    }
  }

  /** 兼容旧调用方的二段入口（正常战斗已由 syncWanjianFinisher 规则 tick 驱动） */
  playWanjianFinisher(_x: number, _y: number, _facing: 1 | -1): void {
    // no-op: handled in syncWanjianFinisher() with zero hitstop drift
  }

  /** 每帧同步：万剑归宗精雕五刃圣灵光剑大羽翼 + 流星落 2.5D 自转赤金大阵与仙尊托天圣环 */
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
    // 1. 背后高耸亮白五刃精雕光剑羽翼（sm_wanjian_wing，彻底告别 Canvas 矢量白片）
    if (hasWanjianAura && this.hasHd('sm_wanjian_wing')) {
      let wings = this.wanjianWings.get(casterId);
      if (!wings) {
        const key = smHdFxKey('sm_wanjian_wing');
        const mainWing = this.track(this.scene.add.image(x, this.screenY(y, z + 38), key))
          .setBlendMode(Phaser.BlendModes.ADD)
          .setAlpha(0.96);
        const glowWing = this.track(this.scene.add.image(x, this.screenY(y, z + 38), key))
          .setBlendMode(Phaser.BlendModes.ADD)
          .setTint(0xc8ecff)
          .setAlpha(0.46);
        wings = [mainWing, glowWing];
        this.wanjianWings.set(casterId, wings);
      }
      const depthBack = Math.round(y) - 0.55;
      const bob = Math.sin(tick * 0.085) * 3.5;
      const pulse = 1 + Math.sin(tick * 0.11) * 0.032;
      const sway = Math.sin(tick * 0.07) * 2.5;
      const flip = facing === 1;
      const wx = x - facing * 8;
      const wy = this.screenY(y, z + 34 + bob);
      const baseAlpha = z > 220 ? 0.22 : 0.96;
      const ox = flip ? 1 - 82 / 512 : 82 / 512;
      const oy = 426 / 512;
      const [mainWing, glowWing] = wings;
      if (mainWing?.scene) {
        mainWing
          .setPosition(wx, wy)
          .setFlipX(flip)
          .setOrigin(ox, oy)
          .setScale(0.44 * pulse, 0.44 * pulse)
          .setAngle(flip ? -sway : sway)
          .setDepth(depthBack)
          .setAlpha(baseAlpha);
      }
      if (glowWing?.scene) {
        glowWing
          .setPosition(wx, wy)
          .setFlipX(flip)
          .setOrigin(ox, oy)
          .setScale(0.49 * pulse, 0.49 * pulse)
          .setAngle(flip ? -sway * 1.15 : sway * 1.15)
          .setDepth(depthBack - 0.02)
          .setAlpha(baseAlpha * 0.45);
      }
    } else if (this.wanjianWings.has(casterId)) {
      for (const img of this.wanjianWings.get(casterId)!) this.dispose(img);
      this.wanjianWings.delete(casterId);
    }

    // 2. 流星落滞空期：2.5D 外层 Container(scaleY=0.42) 自转赤金锁敌大阵 + 佩恩托天古风圣环
    if (isLiuxingAirborne) {
      if (this.hasHd('sm_meteor_ring')) {
        let handle = this.meteorRings.get(casterId);
        if (!handle || !handle.container.scene || !handle.ring.scene) {
          const ring = this.scene.add.image(0, 0, smHdFxKey('sm_meteor_ring')).setBlendMode(Phaser.BlendModes.ADD);
          const container = this.track(this.scene.add.container(x, this.screenY(y, 2), [ring])).setAlpha(0.92);
          handle = { container, ring };
          this.meteorRings.set(casterId, handle);
        }
        const s = 1.48 + 0.06 * Math.sin(tick * 0.16);
        handle.container
          .setPosition(x, this.screenY(y, 2))
          .setDepth(Math.round(y) - 0.35)
          .setScale(s, s * 0.42);
        handle.ring.setAngle((tick * 2.2) % 360);
      }

      if (this.hasHd('sm_sky_halo')) {
        let halo = this.skyHalos.get(casterId);
        if (!halo || !halo.scene) {
          halo = this.track(this.scene.add.image(x, this.screenY(y, z + 36), smHdFxKey('sm_sky_halo')))
            .setOrigin(0.5, 0.54)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setAlpha(0.92);
          this.skyHalos.set(casterId, halo);
        }
        const pulse = 0.66 + Math.sin(tick * 0.12) * 0.035;
        halo
          .setPosition(x, this.screenY(y, z + 36))
          .setDepth(Math.round(y) - 0.15)
          .setScale(pulse, pulse)
          .setAlpha(0.92);
      }
    } else {
      if (this.meteorRings.has(casterId)) {
        this.dispose(this.meteorRings.get(casterId)!.container);
        this.meteorRings.delete(casterId);
      }
      if (this.skyHalos.has(casterId)) {
        this.dispose(this.skyHalos.get(casterId)!);
        this.skyHalos.delete(casterId);
      }
    }
  }

  /** 每帧同步猛龙追踪龙卷风（立体水墨 NORMAL 渲染绝不过曝 + 2.5D 平贴高速自转风涡底座） */
  syncTornadoes(tornadoes: readonly MenglongTornado[], tick: number): void {
    const aliveIds = new Set<number>();
    if (!this.hasHd('sm_menglong_tornado')) return;

    for (const t of tornadoes) {
      aliveIds.add(t.id);
      let view = this.tornadoViews.get(t.id);
      if (!view || !view.body.scene || !view.baseContainer.scene) {
        const body = this.track(this.scene.add.image(t.x, this.screenY(t.y, 4), smHdFxKey('sm_menglong_tornado')))
          .setOrigin(0.5, 0.92);
        const baseRing = this.scene.add
          .image(0, 0, smHdFxKey('sm_tornado_base_ring'))
          .setOrigin(0.5, 0.5)
          .setBlendMode(Phaser.BlendModes.ADD);
        const baseContainer = this.track(this.scene.add.container(t.x, this.screenY(t.y, 2), [baseRing]));
        view = { body, baseContainer, baseRing };
        this.tornadoViews.set(t.id, view);
      }

      const progress = t.elapsedTicks / Math.max(1, t.maxTicks);
      const intro = Math.min(1, t.elapsedTicks / 10);
      const outro = progress > 0.78 ? Math.max(0, 1 - (progress - 0.78) / 0.22) : 1;
      const alpha = intro * outro;
      const gx = t.x;
      const gy = this.screenY(t.y, 2);
      const depth = Math.round(t.y) + 1.5;

      const breathX = 0.88 + Math.sin(tick * 0.28 + t.id) * 0.05;
      const breathY = (0.72 + 0.16 * intro) * (0.98 + Math.cos(tick * 0.22 + t.id) * 0.03);
      const tilt = Math.sin(tick * 0.18 + t.id) * 3.5;

      view.body
        .setPosition(gx, gy)
        .setDepth(depth)
        .setScale(breathX, breathY)
        .setAngle(tilt)
        .setAlpha(0.92 * alpha);

      const baseScale = 0.86 * (0.85 + 0.15 * intro);
      view.baseContainer
        .setPosition(gx, gy + 2)
        .setDepth(depth - 0.2)
        .setScale(baseScale, baseScale * 0.42)
        .setAlpha(0.88 * alpha);
      view.baseRing.setAngle((tick * 11 + t.id * 45) % 360);
    }

    for (const [id, view] of [...this.tornadoViews]) {
      if (!aliveIds.has(id)) {
        this.dispose(view.body);
        this.dispose(view.baseContainer);
        this.tornadoViews.delete(id);
      }
    }
  }

  /** 起手瞬间（skill:cast） */
  playCastStart(skillId: string, x: number, y: number, z: number, facing: 1 | -1, _weapon?: string): void {
    const base = baseSkillId(skillId);
    const sy = this.screenY(y, z);
    const depth = Math.round(y) + 0.85;

    switch (base) {
      case 'sm_uppercut':
      case 'sm_pojun':
      case 'sm_zhanlong':
        this.armorPulse(x, sy, depth - 0.1);
        this.playDust(x - facing * 12, y, facing);
        swordmasterSfx.slash(false);
        break;
      case 'sm_backstep':
        this.playDust(x, y, facing);
        break;
      case 'sm_badao':
      case 'sm_dabadao':
        this.armorPulse(x, sy, depth - 0.1);
        swordmasterSfx.unsheathe();
        this.spawnSwordMotes(x + facing * 10, sy - 32, depth + 0.2, 10, 48, 36, 0xd4f4ff);
        break;
      case 'sm_shenkong':
        this.armorPulse(x, sy, depth - 0.1);
        swordmasterSfx.unsheathe();
        this.spawnSwordMotes(x + facing * 14, sy - 36, depth + 0.2, 14, 62, 48, 0xf2b8ff);
        break;
      case 'sm_shunzhan':
        this.armorPulse(x, sy, depth - 0.1);
        swordmasterSfx.unsheathe();
        if (this.hasHd('sm_slash_cross_burst')) {
          this.spawnSprite(smHdFxKey('sm_slash_cross_burst'), x, sy - 34, depth + 0.5, {
            scaleX: 0.22,
            scaleY: 0.22,
            targetScaleX: 0.42,
            targetScaleY: 0.42,
            tint: 0xffe49c,
            blendAdd: true,
            durationMs: 140,
          });
        }
        break;
      case 'sm_kazan':
        this.spawnGroundSpinRing('sm_meteor_ring', x, this.screenY(y, 2), depth - 0.4, {
          startRadius: 56,
          endRadius: 138,
          texRadius: 224,
          aspect: 0.42,
          spinDeg: 110,
          durationMs: 420,
        });
        break;
      case 'sm_poji':
        this.playAwakenCutin('破极兵刃', 'left');
        this.spawnGroundSpinRing('sm_baofeng_ring', x, this.screenY(y, 2), depth - 0.3, {
          startRadius: 48,
          endRadius: 128,
          texRadius: 224,
          aspect: 0.42,
          spinDeg: 135,
          durationMs: 440,
        });
        this.spawnSwordMotes(x, sy - 34, depth + 0.3, 16, 84, 72, 0xbef2ff);
        break;
      case 'sm_baofeng':
        this.darkenScreen(3200, 0.62);
        this.screenFlash(0.42, 105);
        this.playAwakenCutin('极·鬼剑术 · 暴风式', 'left');
        this.spawnBaofengSwordCircle(x, y);
        break;
      case 'sm_liuxing':
        this.darkenScreen(2900, 0.58);
        this.screenFlash(0.38, 100);
        swordmasterSfx.awakenCutin();
        if (this.hasHd('sm_meteor_flame_pillar')) {
          this.spawnSprite(smHdFxKey('sm_meteor_flame_pillar'), x, this.screenY(y, 2), depth + 0.4, {
            originY: 0.95,
            scaleX: 0.58,
            scaleY: 0.72,
            targetScaleX: 0.42,
            targetScaleY: 0.96,
            tint: 0xbef0ff,
            blendAdd: true,
            durationMs: 360,
          });
        }
        this.playDust(x, y, facing);
        break;
      case 'sm_wanjian':
        this.darkenScreen(1950, 0.56);
        this.screenFlash(0.5, 120);
        this.playAwakenCutin('万剑归宗', 'left');
        this.spawnGroundSpinRing('sm_baofeng_ring', x, this.screenY(y, 2), depth - 0.3, {
          startRadius: 64,
          endRadius: 185,
          texRadius: 224,
          aspect: 0.42,
          spinDeg: 180,
          tint: 0xdff8ff,
          durationMs: 520,
        });
        this.spawnSwordMotes(x, sy - 42, depth + 0.5, 24, 160, 120, 0xffffff);
        break;
      default:
        break;
    }
  }

  /** 规则层精确推进帧回调（全 21 招与规则判定帧 1:1 严格同步） */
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
    totalHits?: number,
  ): void {
    const base = baseSkillId(skillId);
    const tint = this.weaponTint(weapon);
    const flip = facing === -1;
    const sy = this.screenY(y, z);
    const depth = Math.round(y) + 0.95;

    switch (base) {
      // 里·鬼剑术四式：严格对齐规则 startup = 4 / 5 / 7 / 8 帧！
      case 'sm_basic_1':
        if (castFrame === 4) {
          swordmasterSfx.slash(false);
          this.slashArc(x + facing * 42, sy - 34, depth, 0.34, 0.32, flip, false, -8 * facing, tint, 165);
          this.spawnSwordMotes(x + facing * 56, sy - 34, depth, 4, 34, 24);
        }
        break;
      case 'sm_basic_2':
        if (castFrame === 5) {
          swordmasterSfx.slash(false);
          this.slashArc(x + facing * 44, sy - 34, depth, 0.36, 0.34, flip, true, 12 * facing, tint, 165);
        }
        break;
      case 'sm_basic_3':
        if (castFrame === 7) {
          swordmasterSfx.slash(false);
          this.slashArc(x + facing * 52, sy - 32, depth, 0.44, 0.3, flip, false, 0, tint, 180, 'sm_shunzhan_flash_arc');
          this.sparkArc(x + facing * 64, sy - 32, depth + 0.1, weapon);
        }
        break;
      case 'sm_basic_4':
        if (castFrame === 8) {
          swordmasterSfx.slash(true);
          this.slashArc(x + facing * 50, sy - 36, depth, 0.48, 0.46, flip, false, -14 * facing, tint, 210);
          this.spawnSwordMotes(x + facing * 68, sy - 36, depth, 8, 52, 36);
        }
        break;

      case 'sm_uppercut':
        if (castFrame === 5) {
          this.slashArc(x + facing * 34, sy - 48, depth, 0.38, 0.44, flip, false, -68 * facing, tint, 210);
          this.sparkArc(x + facing * 38, sy - 62, depth + 0.1, weapon);
        }
        break;

      // 五段斩：12 帧主弧 + 24 帧追风尾弧消除滑行空窗
      case 'sm_triple': {
        if (castFrame === 8) {
          this.playDust(x - facing * 14, y, facing);
        }
        if (castFrame === 12 || castFrame === 24) {
          const idx = Math.max(0, Math.min(4, tripleStage - 1));
          const isLast = idx === 4;
          const isFollow = castFrame === 24;
          if (!isFollow) swordmasterSfx.slash(isLast);
          this.slashArc(
            x + facing * (isFollow ? 32 : 52),
            sy - 30,
            depth + 0.1,
            (isFollow ? 0.36 : 0.48) + idx * 0.03,
            isFollow ? 0.26 : 0.34,
            flip,
            (idx + (isFollow ? 1 : 0)) % 2 === 1,
            (isLast ? -22 : idx % 2 === 0 ? -6 : 12) * facing,
            tint,
            isFollow ? 210 : 280,
          );
        }
        break;
      }

      // 银光落刃：严格对齐规则第 8 帧出伤，同步炸出裂地碎石冲击环！
      case 'sm_silver':
        if (castFrame === 5) {
          this.slashArc(x + facing * 14, sy - 46, depth, 0.38, 0.36, flip, false, 78 * facing, tint, 175);
        }
        if (castFrame === 8) {
          swordmasterSfx.meteorImpact(false);
          if (this.hasHd('sm_ground_shock_gold')) {
            this.spawnSprite(smHdFxKey('sm_ground_shock_gold'), x + facing * 12, this.screenY(y, 2), depth - 0.15, {
              scaleX: 0.42,
              scaleY: 0.42,
              targetScaleX: 0.78,
              targetScaleY: 0.68,
              blendAdd: true,
              durationMs: 320,
            });
          }
          const crackKey = this.lib.crack(110, FX_PALETTES.dust);
          this.spawnSprite(crackKey, x + facing * 12, this.screenY(y, 1), depth - 0.4, { durationMs: 520 });
          shakeCamera(this.scene, 80, 0.003);
        }
        break;

      // 鬼斩：专属深暗紫黑邪气+猩红鬼焰月牙（NORMAL 实色暗部 + ADD 亮芯）
      case 'sm_ghostslash':
        if (castFrame === 6) {
          swordmasterSfx.slash(true);
          this.slashArc(x + facing * 48, sy - 38, depth, 0.44, 0.44, flip, false, -14 * facing, undefined, 280, 'sm_ghost_slash', false);
          this.slashArc(x + facing * 52, sy - 38, depth + 0.1, 0.42, 0.42, flip, false, -14 * facing, undefined, 220, 'sm_ghost_slash', true);
        }
        break;

      // 裂波斩：严格对齐规则第 6 / 11 / 16 帧，释放 2.5D 高速自转蓝紫波动轮！
      case 'sm_wave':
        if (castFrame === 5) {
          this.slashArc(x + facing * 28, sy - 42, depth, 0.38, 0.38, flip, false, -64 * facing, 0xc8b4ff, 185);
        }
        if (castFrame === 6 || castFrame === 11 || castFrame === 16) {
          const stepIdx = (castFrame - 6) / 5;
          swordmasterSfx.slash(stepIdx === 2);
          this.spawnGroundSpinRing('sm_wave_vortex', x + facing * 42, this.screenY(y, 12), depth + 0.1, {
            startRadius: 48 + stepIdx * 14,
            endRadius: 112 + stepIdx * 24,
            texRadius: 230,
            aspect: 0.46,
            spinDeg: 190,
            durationMs: 240,
            ease: 'Cubic.easeOut',
          });
          if (stepIdx === 2) shakeCamera(this.scene, 80, 0.003);
        }
        break;

      // 格挡：专属剑气符文弧盾
      case 'sm_block':
        if (castFrame === 2 && this.hasHd('sm_block_shield')) {
          this.spawnSprite(smHdFxKey('sm_block_shield'), x + facing * 26, sy - 36, depth + 0.2, {
            flipX: flip,
            scaleX: 0.34,
            scaleY: 0.34,
            targetScaleX: 0.42,
            targetScaleY: 0.42,
            blendAdd: true,
            holdMs: 120,
            durationMs: 200,
          });
        }
        break;

      // 后跳斩：弧光 + 极限境界迷你前推剑气
      case 'sm_backstep_slash':
        if (castFrame === 4) {
          swordmasterSfx.slash(false);
          this.slashArc(x + facing * 36, sy - 34, depth, 0.42, 0.36, flip, true, 8 * facing, tint, 195);
          if (this.hasHd('sm_jianwu_wave')) {
            this.spawnSprite(smHdFxKey('sm_jianwu_wave'), x + facing * 42, sy - 34, depth + 0.1, {
              flipX: flip,
              scaleX: 0.24,
              scaleY: 0.24,
              targetScaleX: 0.32,
              targetScaleY: 0.28,
              tint,
              blendAdd: true,
              dx: facing * 135,
              durationMs: 220,
              ease: 'Linear',
            });
          }
        }
        break;

      // 破军升龙击（3/8/13 帧精准对齐）：0..12 帧收刀硬朗前冲气盾 + 13 帧冲至最大距离挥剑向 2 点钟方向帅气斩击！
      case 'sm_pojun':
        if (castFrame === 3 || castFrame === 8) {
          swordmasterSfx.slash(true);
          if (this.hasHd('sm_charge_shield')) {
            this.spawnSprite(smHdFxKey('sm_charge_shield'), x + facing * 18, sy - 34, depth + 0.15, {
              flipX: flip,
              scaleX: 0.46,
              scaleY: 0.44,
              targetScaleX: 0.62,
              targetScaleY: 0.48,
              blendAdd: true,
              dx: facing * 76,
              durationMs: 200,
            });
          }
          this.playDust(x - facing * 18, y, facing);
        }
        if (castFrame === 13) {
          swordmasterSfx.badao(false);
          // 精准向 2 点钟方向（-32° * facing）帅气斜上斩出，与角色帧 10 剑尖完全合一！
          this.slashArc(x + facing * 56, sy - 58, depth + 0.25, 0.66, 0.62, flip, false, -32 * facing, undefined, 320, 'sm_jianwu_wave');
          this.spawnSwordMotes(x + facing * 66, sy - 74, depth + 0.3, 16, 98, 96, 0xfff0d0);
          shakeCamera(this.scene, 95, 0.0038);
        }
        break;

      // 破军斩龙击（6 / 22 / 38 帧严格对齐 3 段规则出伤！）：去程/回程冲锋气盾 + 38 帧炽金巨月裂地重斩
      case 'sm_zhanlong':
        if (castFrame === 6 || castFrame === 22) {
          const isReturn = castFrame === 22;
          swordmasterSfx.slash(true);
          if (this.hasHd('sm_charge_shield')) {
            this.spawnSprite(smHdFxKey('sm_charge_shield'), x + facing * 24, sy - 36, depth + 0.2, {
              flipX: flip,
              scaleX: 0.68,
              scaleY: 0.56,
              targetScaleX: 0.88,
              targetScaleY: 0.58,
              tint: isReturn ? 0xbef2ff : undefined,
              blendAdd: true,
              dx: facing * 115,
              durationMs: 260,
            });
          }
          this.playDust(x - facing * 24, y, facing);
        }
        if (castFrame === 38) {
          swordmasterSfx.badao(true);
          swordmasterSfx.screenCrack();
          this.screenFlash(0.4, 105);
          const hx = x + facing * 74;
          const hy = sy - 46;
          const groundSy = this.screenY(y, 2);
          // 炽金巨月斩龙重劈
          this.slashArc(hx, hy - 8, depth + 0.5, 0.78, 0.84, flip, false, -38 * facing, undefined, 380, 'sm_shunzhan_flash_arc');
          this.slashArc(hx + facing * 12, hy - 14, depth + 0.55, 0.64, 0.62, flip, true, 16 * facing, undefined, 320, 'sm_jianwu_wave');
          if (this.hasHd('sm_ground_shock_gold')) {
            this.spawnSprite(smHdFxKey('sm_ground_shock_gold'), hx + facing * 14, groundSy, depth + 0.35, {
              scaleX: 0.52,
              scaleY: 0.52,
              targetScaleX: 1.08,
              targetScaleY: 0.92,
              blendAdd: true,
              durationMs: 420,
            });
          }
          if (this.hasHd('sm_slash_crack_boom')) {
            this.spawnSprite(smHdFxKey('sm_slash_crack_boom'), hx + facing * 18, hy, depth + 0.6, {
              scaleX: 0.34,
              scaleY: 0.34,
              targetScaleX: 0.74,
              targetScaleY: 0.74,
              tint: 0xffe49c,
              blendAdd: true,
              durationMs: 320,
            });
          }
          const crackKey = this.lib.crack(150, FX_PALETTES.lightsabre);
          this.spawnSprite(crackKey, hx + facing * 14, groundSy, depth - 0.4, { durationMs: 680 });
          this.spawnSwordMotes(hx + facing * 16, hy - 18, depth + 0.65, 24, 180, 140, 0xfff3c8);
          shakeCamera(this.scene, 175, 0.0062);
        }
        break;

      // 拔刀斩（小拔刀）：纤锋剑气环（刃宽 ≈ 光剑剑刃 1.5x），严格对齐第 9 / 15 帧出伤，2.5D 平贴高速自转！
      case 'sm_badao':
        if (castFrame === 9) {
          swordmasterSfx.badao(false);
          this.screenFlash(0.2, 70);
          const cx = x + facing * 10;
          const cy = sy - 18;
          this.spawnGroundSpinRing('sm_badao_ring_hd', cx, cy, depth + 0.32, {
            startRadius: 175,
            endRadius: 300,
            texRadius: 234,
            aspect: 0.42,
            spinDeg: 175 * facing,
            tint,
            durationMs: 230,
            ease: 'Linear',
          });
          this.spawnSwordMotes(cx, cy, depth + 0.4, 16, 280, 96, 0xebf8ff);
          shakeCamera(this.scene, 80, 0.0032);
        }
        if (castFrame === 15) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.18, 70);
          const cx = x + facing * 14;
          const cy = sy - 20;
          this.spawnGroundSpinRing('sm_badao_ring_hd', cx, cy, depth + 0.38, {
            startRadius: 205,
            endRadius: 335,
            texRadius: 234,
            aspect: 0.42,
            startAngle: 90,
            spinDeg: -185 * facing,
            durationMs: 250,
            ease: 'Linear',
          });
          shakeCamera(this.scene, 100, 0.004);
        }
        break;

      // 破空拔刀斩（大拔刀）：纤锋剑气环（刃宽 ≈ 光剑剑刃 1.5x），Linear 1200ms 仙气飘飘缓展全屏（与规则 ticks:72 1:1 咬合！）
      case 'sm_dabadao':
        if (castFrame === 15) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.28, 95);
          const cx = x + facing * 20;
          const cy = sy - 20;
          // 1) 主波前：仙气飘飘纤锋剑气环 120 → 780px 匀速缓展 1200ms，优雅慢旋 +140°
          this.spawnGroundSpinRing('sm_dabadao_ring_hd', cx, cy, depth + 0.38, {
            startRadius: 120,
            endRadius: 780,
            texRadius: 358,
            aspect: 0.43,
            spinDeg: 140 * facing,
            tint,
            alpha: 0.96,
            durationMs: 1200,
            ease: 'Linear',
          });
          // 2) 滞后 180ms 轻透淡蓝余风丝环（烘托古风飘逸余韵）
          this.after(180, () => {
            this.spawnGroundSpinRing('sm_badao_ring_hd', cx, cy, depth + 0.3, {
              startRadius: 110,
              endRadius: 720,
              texRadius: 234,
              aspect: 0.43,
              startAngle: 55,
              spinDeg: -125 * facing,
              tint: 0x9ce8ff,
              alpha: 0.54,
              durationMs: 1080,
              ease: 'Linear',
            });
          });
          // 3) 缓缓飘散的剑气月白星屑
          this.spawnSwordMotes(cx, cy, depth + 0.45, 28, 560, 180, 0xebf8ff);
          this.after(420, () => {
            this.spawnSwordMotes(cx, cy, depth + 0.45, 24, 780, 210, 0xc8f4ff);
          });
          shakeCamera(this.scene, 145, 0.0046);
        }
        break;

      // 猛龙断空斩：S+ 级苍蓝巨龙霸体穿刺；第 3 段第 6 帧即昂首冲天拉升同步浮空，第 14 帧冲顶爆裂
      case 'sm_menglong':
        if (castFrame === 3) {
          swordmasterSfx.slash(true);
          if (this.hasHd('sm_menglong_dragon')) {
            this.spawnSprite(smHdFxKey('sm_menglong_dragon'), x + facing * 28, sy - 38, depth + 0.45, {
              flipX: flip,
              angle: menglongFinal ? (flip ? 22 : -22) : 0,
              targetAngle: menglongFinal ? (flip ? 42 : -42) : 0,
              scaleX: 0.64,
              scaleY: 0.62,
              targetScaleX: 0.9,
              targetScaleY: 0.72,
              blendAdd: true,
              alpha: 0.98,
              dx: facing * 270,
              dy: menglongFinal ? -95 : 0,
              holdMs: 85,
              durationMs: 310,
              ease: 'Cubic.easeOut',
            });
          }
          this.spawnSwordMotes(x + facing * 44, sy - 34, depth + 0.5, 16, 190, 56, 0x9fe8ff);
          shakeCamera(this.scene, 80, 0.0034);
        }
        if (menglongFinal && castFrame === 14) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.32, 90);
          this.slashArc(x + facing * 48, sy - 64, depth + 0.6, 0.64, 0.66, flip, false, -64 * facing, undefined, 320, 'sm_jianwu_wave');
          if (this.hasHd('sm_slash_crack_boom')) {
            this.spawnSprite(smHdFxKey('sm_slash_crack_boom'), x + facing * 40, sy - 58, depth + 0.55, {
              scaleX: 0.3,
              scaleY: 0.3,
              targetScaleX: 0.72,
              targetScaleY: 0.72,
              blendAdd: true,
              durationMs: 300,
            });
          }
          if (this.hasHd('sm_ground_shock_gold')) {
            this.spawnSprite(smHdFxKey('sm_ground_shock_gold'), x + facing * 34, this.screenY(y, 2), depth + 0.3, {
              scaleX: 0.44,
              scaleY: 0.44,
              targetScaleX: 0.88,
              targetScaleY: 0.78,
              tint: 0x9fe8ff,
              blendAdd: true,
              durationMs: 340,
            });
          }
          shakeCamera(this.scene, 130, 0.0048);
        }
        break;

      // 幻影剑舞：多段斩击恢复原版 360° 放射针尖蓝白连斩 + 柳叶细弧；仅最后一击用新版 S+ 级 3 重满月剑气浪！
      case 'sm_jianwu': {
        const hitsCount = totalHits ?? (weapon === 'light' ? 24 : weapon === 'shortsword' ? 10 : weapon === 'blunt' ? 1 : 20);
        const lastHitFrame = 12 + Math.max(0, hitsCount - 1) * 4;
        if (weapon !== 'blunt' && castFrame >= 12 && castFrame <= lastHitFrame && (castFrame - 12) % 4 === 0) {
          const i = (castFrame - 12) / 4;
          swordmasterSfx.jianwuTick(i);
          const cx = x + facing * 64;
          const cy = sy - 34;
          const angRad = (((i * 47) % 180) - 90) * (Math.PI / 180);
          const len = 108 + (i % 3) * 32;
          // 原版 360° 放射高速针尖蓝白连斩光束
          this.spawnJianwuBeam(
            cx - Math.cos(angRad) * len,
            cy - Math.sin(angRad) * len * 0.72,
            cx + Math.cos(angRad) * len,
            cy + Math.sin(angRad) * len * 0.72,
            depth + 0.35,
            i % 2 === 0 ? 7.5 : 5,
            tint ?? 0x7ce0ff,
            190,
          );
          const angle = (((i * 41) % 110) - 55) * facing;
          const oy = ((i % 5) - 2) * 11;
          if (this.scene.textures.exists(smFxKey('slash_needle_arc'))) {
            this.spawnSprite(smFxKey('slash_needle_arc'), cx + ((i % 3) - 1) * 16, cy + oy, depth + 0.2, {
              flipX: i % 2 === 0 ? flip : !flip,
              flipY: i % 3 === 0,
              angle,
              scaleX: 0.72,
              scaleY: 0.54,
              targetScaleX: 0.84,
              targetScaleY: 0.58,
              tint,
              blendAdd: true,
              durationMs: 220,
            });
          }
          if (i % 4 === 0) {
            this.spawnSwordMotes(cx, cy, depth + 0.4, 6, 92, 64, 0xebf8ff);
          }
        }
        if (castFrame === lastHitFrame) {
          swordmasterSfx.badao(true);
          this.screenFlash(0.38, 100);
          if (weapon === 'blunt') {
            this.playShatterBurst(x + facing * 64, sy - 24, depth + 0.5, 0.95, 0xffd27a);
            if (this.hasHd('sm_ground_shock_gold')) {
              this.spawnSprite(smHdFxKey('sm_ground_shock_gold'), x + facing * 64, this.screenY(y, 2), depth + 0.35, {
                scaleX: 0.64,
                scaleY: 0.64,
                targetScaleX: 1.42,
                targetScaleY: 1.18,
                blendAdd: true,
                durationMs: 420,
              });
            }
          } else if (this.hasHd('sm_jianwu_wave')) {
            // 最后一击保留新版 S+ 标杆级 3 重满月剑气浪（与规则层 jianwuWaves 520ms Linear 前推 320px 1:1 同步！）
            for (let k = 0; k < 3; k++) {
              this.after(k * 83, () => {
                this.spawnSprite(smHdFxKey('sm_jianwu_wave'), x + facing * (66 + k * 18), sy - 42, depth + 0.48 + k * 0.05, {
                  flipX: flip,
                  scaleX: 0.54 + k * 0.06,
                  scaleY: 0.56 + k * 0.06,
                  targetScaleX: 0.72 + k * 0.07,
                  targetScaleY: 0.68 + k * 0.06,
                  tint,
                  blendAdd: true,
                  dx: facing * 320,
                  durationMs: 520,
                  ease: 'Linear',
                });
              });
            }
          }
          shakeCamera(this.scene, 160, 0.0054);
        }
        break;
      }

      // 75 级极·神剑术（破空斩 · 护石）：双残像 + 三道深紫空间裂痕起手；后续 30 斩棱形多段爆炸全部由 combat:hit 以被击中怪物为中心 1:1 驱动！
      case 'sm_shenkong':
        if (castFrame === 12) {
          swordmasterSfx.badao(true);
          this.darkenScreen(960, 0.44);
          const origins = [
            { ox: x + facing * 16, oy: sy - 74 },
            { ox: x, oy: sy - 34 },
            { ox: x - facing * 12, oy: sy + 8 },
          ];
          const tearXs = [x + facing * 210, x + facing * 285, x + facing * 225];
          const tearYs = [sy - 78, sy - 34, sy + 12];
          for (let i = 0; i < origins.length; i++) {
            const orig = origins[i]!;
            if (i !== 1 && this.scene.textures.exists('actor:swordmaster-c')) {
              const ghost = this.track(this.scene.add.image(orig.ox - facing * 16, orig.oy + 28, 'actor:swordmaster-c', 14))
                .setOrigin(0.5, 0.88)
                .setFlipX(flip)
                .setScale(0.76)
                .setTint(i === 0 ? 0xa8ecff : 0xf2b8ff)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setAlpha(0.86)
                .setDepth(depth + (i === 0 ? -0.1 : 0.35));
              this.scene.tweens.add({
                targets: ghost,
                x: orig.ox + facing * 36,
                alpha: 0,
                duration: 460,
                ease: 'Cubic.easeOut',
                onComplete: () => this.dispose(ghost),
              });
            }
            if (this.hasHd('sm_rift_slash_tear')) {
              this.spawnSprite(smHdFxKey('sm_rift_slash_tear'), tearXs[i]!, tearYs[i]!, depth + 0.55, {
                flipX: flip,
                scaleX: 0.24,
                scaleY: 0.4,
                targetScaleX: i === 1 ? 0.86 : 0.72,
                targetScaleY: i === 1 ? 0.54 : 0.46,
                alpha: 0.94,
                holdMs: 120,
                durationMs: 280,
                ease: 'Cubic.easeOut',
              });
            }
          }
        }
        break;

      // 80 级极·神剑术（瞬斩 · 护石）：炽金巨弧穿背 348px 起手；后续 30 斩棱形多段爆炸全部由 combat:hit 以被击中怪物为中心 1:1 驱动！
      case 'sm_shunzhan':
        if (castFrame === 8) {
          swordmasterSfx.badao(true);
          this.darkenScreen(1080, 0.52);
          const midX = x + facing * 174;
          const endX = x + facing * 348;
          const centerY = sy - 36;
          if (this.hasHd('sm_shunzhan_flash_arc')) {
            this.spawnSprite(smHdFxKey('sm_shunzhan_flash_arc'), midX, centerY, depth + 0.72, {
              flipX: flip,
              scaleX: 0.52,
              scaleY: 0.68,
              targetScaleX: 1.05,
              targetScaleY: 0.86,
              blendAdd: true,
              holdMs: 70,
              durationMs: 340,
              ease: 'Cubic.easeOut',
            });
          }
          if (this.hasHd('sm_slash_cross_burst')) {
            this.spawnSprite(smHdFxKey('sm_slash_cross_burst'), endX, centerY, depth + 0.85, {
              scaleX: 0.34,
              scaleY: 0.34,
              targetScaleX: 0.64,
              targetScaleY: 0.64,
              blendAdd: true,
              durationMs: 240,
            });
          }
        }
        break;

      // 极·鬼剑术（暴风式）：16 把外圈竖剑插地 → 第 36..156 帧人物腾空每 8 帧拔走 1 把竖剑穿梭斩击（少一把！）→ 157 帧聚巨剑 → 165 帧劈爆！
      case 'sm_baofeng':
        if (castFrame === 25) {
          swordmasterSfx.slash(true);
          this.spawnGroundSpinRing('sm_badao_ring_hd', x, this.screenY(y, 2), depth + 0.3, {
            startRadius: 110,
            endRadius: 245,
            texRadius: 234,
            aspect: 0.42,
            spinDeg: 135,
            durationMs: 220,
          });
          shakeCamera(this.scene, 60, 0.0026);
        }
        if (castFrame >= 36 && castFrame <= 156 && (castFrame - 36) % 8 === 0) {
          const step = (castFrame - 36) / 8;
          const swordIdx = (step * 5) % 16;
          swordmasterSfx.jianwuTick(step);
          this.consumeBaofengSword(swordIdx, step);
          if (step % 2 === 0) shakeCamera(this.scene, 50, 0.0024);
        }
        // 第 157 帧：16 把外圈竖剑全部斩完消失，万剑归一凝聚成终结巨剑极速下劈（135ms ≈ 8 帧 → 第 165 帧精准触地！）
        if (castFrame === 157 && this.hasHd('sm_baofeng_finisher_sword')) {
          swordmasterSfx.unsheathe();
          const giant = this.track(this.scene.add.image(x + facing * 20, this.screenY(y, 2) - 240, smHdFxKey('sm_baofeng_finisher_sword')))
            .setOrigin(0.5, 0.92)
            .setDepth(depth + 1.1)
            .setScale(0.68, 0.74)
            .setAlpha(0.98);
          this.scene.tweens.add({
            targets: giant,
            y: this.screenY(y, 2) + 8,
            duration: 135,
            ease: 'Cubic.easeIn',
            onComplete: () => {
              this.after(260, () => {
                if (!giant.scene) return;
                this.scene.tweens.add({ targets: giant, alpha: 0, duration: 220, onComplete: () => this.dispose(giant) });
              });
            },
          });
        }
        // 第 165 帧：1:1 严格对齐规则层第 11 段终结大伤（985% + 浮空 110）同步裂爆！
        if (castFrame === 165) {
          swordmasterSfx.badao(true);
          swordmasterSfx.meteorImpact(true);
          this.screenFlash(0.62, 140);
          const hx = x + facing * 20;
          const groundSy = this.screenY(y, 2);
          this.playShatterBurst(hx, sy - 34, depth + 1.2, 1.32);
          if (this.hasHd('sm_ground_shock_gold')) {
            this.spawnSprite(smHdFxKey('sm_ground_shock_gold'), hx, groundSy, depth + 0.9, {
              scaleX: 0.65,
              scaleY: 0.65,
              targetScaleX: 1.48,
              targetScaleY: 1.18,
              blendAdd: true,
              durationMs: 460,
            });
          }
          this.spawnGroundSpinRing('sm_dabadao_ring_hd', hx, groundSy, depth + 0.8, {
            startRadius: 96,
            endRadius: 340,
            texRadius: 358,
            aspect: 0.42,
            spinDeg: 165,
            durationMs: 420,
          });
          shakeCamera(this.scene, 240, 0.0085);
        }
        break;

      // 极·神剑术（流星落）：12..135 帧高空斜射精雕圣剑雨（165ms 落地对齐第 22 帧起伤）→ 145 帧触地 1:1 同步终结炎爆！
      case 'sm_liuxing':
        if (castFrame >= 12 && castFrame <= 135 && (castFrame - 12) % 3 === 0) {
          const i = Math.floor((castFrame - 12) / 3);
          const swordTex = SACRED_SWORD_KEYS[i % SACRED_SWORD_KEYS.length]!;
          const tx = x + (((i * 97) % 520) - 260);
          const ty = y + (((i * 41) % 116) - 58);
          const slantX = (i % 2 === 0 ? 1 : -1) * (135 + (i % 4) * 35);
          const startScreenY = this.screenY(ty, 420);
          const endScreenY = this.screenY(ty, 2);
          const startX = tx + slantX;
          const rotDeg = (Math.atan2(endScreenY - startScreenY, tx - startX) * 180) / Math.PI - 90;

          if (this.hasHd(swordTex)) {
            this.spawnSprite(smHdFxKey(swordTex), startX, startScreenY, Math.round(ty) + 0.72, {
              angle: rotDeg,
              scaleX: 0.34,
              scaleY: 0.42,
              targetScaleX: 0.34,
              targetScaleY: 0.42,
              dx: tx - startX,
              dy: endScreenY - startScreenY,
              durationMs: 165,
              alpha: 0.98,
              targetAlpha: 0.94,
              ease: 'Quad.easeIn',
            });
          }
          this.after(160, () => {
            if (i % 2 === 0) swordmasterSfx.meteorImpact(false);
            if (this.hasHd('sm_meteor_flame_pillar')) {
              this.spawnSprite(smHdFxKey('sm_meteor_flame_pillar'), tx, endScreenY + 10, Math.round(ty) + 0.45, {
                originY: 0.96,
                scaleX: 0.34,
                scaleY: 0.52,
                targetScaleX: 0.24,
                targetScaleY: 0.72,
                tint: i % 3 === 0 ? 0xa6e8ff : undefined,
                blendAdd: true,
                alpha: 0.92,
                durationMs: 300,
              });
            }
            if (this.hasHd('sm_meteor_impact_boom')) {
              this.spawnSprite(smHdFxKey('sm_meteor_impact_boom'), tx, endScreenY - 10, Math.round(ty) + 0.55, {
                scaleX: 0.22,
                scaleY: 0.22,
                targetScaleX: 0.48,
                targetScaleY: 0.48,
                blendAdd: true,
                durationMs: 280,
              });
            }
          });
        }
        // 第 145 帧：1:1 严格对齐人物触地 z=0 与规则第 42 跳下坠大固伤 + 浮空 80！
        if (castFrame === 145) {
          swordmasterSfx.meteorImpact(true);
          this.screenFlash(0.32, 110);
          const groundSy = this.screenY(y, 2);
          this.spawnGroundSpinRing('sm_meteor_ring', x, groundSy, depth + 0.85, {
            startRadius: 110,
            endRadius: 380,
            texRadius: 224,
            aspect: 0.42,
            spinDeg: 180,
            durationMs: 420,
          });
          if (this.hasHd('sm_meteor_flame_pillar')) {
            this.spawnSprite(smHdFxKey('sm_meteor_flame_pillar'), x, groundSy + 6, depth + 0.9, {
              originY: 0.95,
              scaleX: 0.92,
              scaleY: 0.98,
              targetScaleX: 0.65,
              targetScaleY: 1.25,
              blendAdd: true,
              holdMs: 80,
              durationMs: 460,
            });
          }
          if (this.hasHd('sm_meteor_impact_boom')) {
            this.spawnSprite(smHdFxKey('sm_meteor_impact_boom'), x, groundSy - 28, depth + 0.95, {
              scaleX: 0.46,
              scaleY: 0.46,
              targetScaleX: 1.18,
              targetScaleY: 1.18,
              blendAdd: true,
              holdMs: 60,
              durationMs: 420,
            });
          }
          if (this.hasHd('sm_ground_shock_gold')) {
            this.spawnSprite(smHdFxKey('sm_ground_shock_gold'), x, groundSy, depth + 0.88, {
              scaleX: 0.62,
              scaleY: 0.62,
              targetScaleX: 1.48,
              targetScaleY: 1.2,
              blendAdd: true,
              durationMs: 460,
            });
          }
          const crackKey = this.lib.crack(210, FX_PALETTES.lightsabre);
          this.spawnSprite(crackKey, x, groundSy, depth - 0.5, { durationMs: 820 });
          shakeCamera(this.scene, 220, 0.0082);
        }
        break;

      // 万剑归宗一段开启：8..44 帧天降实体圣剑 → 53 帧严格对齐规则第 10 跳万剑诀 802% + 浮空 110！
      case 'sm_wanjian':
        if (castFrame >= 8 && castFrame <= 44 && (castFrame - 8) % 6 === 0) {
          const i = Math.floor((castFrame - 8) / 6);
          this.playWanjianSkyMeteor(x + facing * (64 + (i % 3) * 34), y + ((i % 5) - 2) * 16, 18, facing);
        }
        if (castFrame === 53) {
          this.screenFlash(0.52, 110);
          this.playShatterBurst(x + facing * 96, sy - 42, depth + 0.85, 1.12);
          shakeCamera(this.scene, 165, 0.0058);
        }
        break;

      default:
        if (castFrame === 5) {
          swordmasterSfx.slash(false);
          this.slashArc(x + facing * Math.max(24, reach * 0.5), sy - 34, depth, 0.36, 0.34, flip, false, 0, tint, 180);
        }
        break;
    }
  }

  /** 专供原版幻影剑舞多段斩击的高速 360° 放射针尖蓝白光束 */
  private ensureJianwuBeamTexture(): string {
    if (this.scene.textures.exists(JIANWU_BEAM_TEX_KEY)) return JIANWU_BEAM_TEX_KEY;
    const W = 256;
    const H = 36;
    const tex = this.scene.textures.createCanvas(JIANWU_BEAM_TEX_KEY, W, H);
    if (!tex) return JIANWU_BEAM_TEX_KEY;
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
    return JIANWU_BEAM_TEX_KEY;
  }

  private spawnJianwuBeam(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    depth: number,
    halfWidth: number,
    glowColor: number,
    durationMs: number,
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return;
    const key = this.ensureJianwuBeamTexture();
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
    if (glowColor && glowColor !== 0xffffff) img.setTint(glowColor);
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
    this.meteorRings.clear();
    this.skyHalos.clear();
    this.tornadoViews.clear();
    this.baofengSwords = [];
    this.baofengCenter = null;
    for (const obj of this.objects) {
      if (obj.scene) obj.destroy();
    }
    this.objects.clear();
  }
}
