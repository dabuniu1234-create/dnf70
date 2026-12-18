/**
 * 狂战士（狱血魔神 → 帝血弑天）实色浓烈纯血红全技能特效编排器（GPU 预热 60FPS 零卡顿版）。
 *
 * 核心设计原则：
 * 1. 全套 GPU 预热纹理（constructor 一次性烘焙 Canvas 2D 纹理，战斗中 0 次 createCanvas / putImageData / 逐帧 Graphics 重绘），
 *    杜绝大范围或高频技能卡顿掉帧；
 * 2. 实色浓烈表现：主层全部使用 NORMAL 正常叠加（绝不用 ADD + 暗红 tint 把鲜血洗成透明雾气），
 *    暗血黑描边压底 + 鲜血红主体 + 亮绯红内核高光，并给足 holdMs 驻留帧，刀光与血柱清晰厚重；
 * 3. 精准高频节奏同步：
 *    - 怒气爆发：1 秒高速喷发 15 根浓烈血柱；
 *    - 血气爆发：1 秒 4 次持续 5 秒（20 波高大血柱 + 终结大血爆）；
 *    - 崩山裂地斩：拍地后 1 秒高频喷完 12 波暗红血浆岩浆柱，喷完人物起身；
 *    - 浴血之怒：以自身为中心全屏级（半径 460px）遮天巨型血球核爆 + 多层血浪冲击波；
 *    - 魔煞血陨：高空巨型暗血陨石砸落前方 + 高频血涌 + 三段递进陨爆；
 *    - 魔狱血刹二段：巨剑垂直砸地 + 暗红熔岩喷发；
 * 4. 防头晕克制震屏：移除多段/普攻命中震屏，全局 320ms 震屏节流，仅大招重砸/核爆给 1 次低幅短促微震。
 */

import Phaser from 'phaser';
import { baseSkillId, combatFxKey, type CombatFxName } from '../assets';

const BLOOD_CORE = 0xff4d5a;
const BLOOD_MAIN = 0xd8202a;
const BLOOD_BLACK = 0x1f0507;

/** 魔狱血刹二段 & 大崩岩浆暗红熔岩色板 */
const LAVA_CORE = 0xff5a2c;
const LAVA_MAIN = 0xc8241c;

const STAGE_DIM_DEPTH = -18;
const SCREEN_FLASH_DEPTH = 9500;

/** 预烘焙 GPU 纹理键（全场景共享、零运行时创建开销） */
const TEX = {
  ringBlood: 'bz_gpu_ring_blood_v1',
  ringLava: 'bz_gpu_ring_lava_v1',
  crackBlood: 'bz_gpu_crack_blood_v1',
  crackLava: 'bz_gpu_crack_lava_v1',
  slashArc: 'bz_gpu_slash_arc_v1',
  bloodOrb: 'bz_gpu_blood_orb_v1',
  pillarBlood: 'bz_gpu_pillar_blood_v1',
  pillarLava: 'bz_gpu_pillar_lava_v1',
  bloodDrop: 'bz_gpu_blood_drop_v1',
  moyuSword: 'bz_gpu_moyu_sword_v1',
  vortexBlood: 'bz_gpu_vortex_blood_v1',
  hitCross: 'bz_gpu_hit_cross_v1',
  dustBlood: 'bz_gpu_dust_blood_v1',
} as const;

interface ImageOpts {
  flipX?: boolean;
  flipY?: boolean;
  angle?: number;
  targetAngle?: number;
  originX?: number;
  originY?: number;
  alpha?: number;
  targetAlpha?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  targetScale?: number;
  targetScaleX?: number;
  targetScaleY?: number;
  tint?: number;
  /** 默认 false（NORMAL 实色浓烈混合）；仅纯高光层显式传 true */
  blendAdd?: boolean;
  dx?: number;
  dy?: number;
  durationMs?: number;
  holdMs?: number;
  ease?: string;
}

/** 技能打击感档位（用于命中火花规模与克制震屏判定） */
export type BloodShakeTier = 1 | 2 | 3 | 4;

export function shakeTierForBerserkerSkill(skillId?: string): BloodShakeTier {
  if (!skillId) return 1;
  const raw = baseSkillId(skillId);
  const id = raw.endsWith('_kb') ? raw.slice(0, -3) : raw;
  switch (id) {
    case 'bz_dabeng':
    case 'bz_xuejian':
    case 'bz_daxi':
    case 'bz_yuxue_zhinu':
    case 'bz_mosha_xueyun':
    case 'bz_moyu_xuesha':
    case 'bz_xuemo_shitian':
      return 4;
    case 'bz_bengshan':
    case 'bz_nuqi':
    case 'bz_xueqi_baofa':
    case 'bz_shihun_zhishou':
    case 'bz_miehun_zhishou':
      return 3;
    case 'bz_basic_4':
    case 'bz_uppercut':
    case 'bz_silver':
    case 'bz_shizijian':
      return 2;
    default:
      return 1;
  }
}

export class BerserkerFxController {
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  private readonly objects = new Set<Phaser.GameObjects.GameObject>();
  /** 魔狱血刹 65s 血域期间背后悬浮的巨型血红魔剑（按 casterId） */
  private readonly moyuSwords = new Map<number, Phaser.GameObjects.Image>();
  /** 全局震屏节流时间戳（至少间隔 320ms，防止屏幕连环晃动头晕） */
  private lastShakeAt = -9999;
  /** 高频命中火花轻量节流（防止 1 秒 15 段 × 10 怪同时堆叠过多对象导致掉帧） */
  private lastHitFxAt = -9999;
  private hitFxBurstCount = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly groundY: () => number,
  ) {
    // 一次性预热全套 GPU 纹理，确保战斗中首次与高频释放全部 0ms 卡顿
    this.ensureAllTextures();
  }

  private screenY(y: number, z = 0): number {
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

  private spawnKey(key: string, x: number, screenY: number, depth: number, opts: ImageOpts = {}): Phaser.GameObjects.Image | null {
    if (!this.scene.textures.exists(key)) return null;
    const sx = opts.scaleX ?? opts.scale ?? 1;
    const sy = opts.scaleY ?? opts.scale ?? 1;
    const img = this.track(this.scene.add.image(x, screenY, key))
      .setOrigin(opts.originX ?? 0.5, opts.originY ?? 0.5)
      .setFlipX(Boolean(opts.flipX))
      .setFlipY(Boolean(opts.flipY))
      .setDepth(depth)
      .setAlpha(opts.alpha ?? 1)
      .setScale(sx, sy);
    if (opts.angle !== undefined) img.setAngle(opts.angle);
    if (opts.tint !== undefined) img.setTint(opts.tint);
    if (opts.blendAdd === true) img.setBlendMode(Phaser.BlendModes.ADD);

    const mul = opts.targetScale ?? 1.1;
    const runTween = (): void => {
      if (!img.scene) return;
      const cfg: Phaser.Types.Tweens.TweenBuilderConfig = {
        targets: img,
        alpha: opts.targetAlpha ?? 0,
        scaleX: opts.targetScaleX ?? sx * mul,
        scaleY: opts.targetScaleY ?? sy * mul,
        x: img.x + (opts.dx ?? 0),
        y: img.y + (opts.dy ?? 0),
        duration: opts.durationMs ?? 200,
        ease: opts.ease ?? 'Cubic.easeOut',
        onComplete: () => this.dispose(img),
      };
      if (opts.targetAngle !== undefined) cfg.angle = opts.targetAngle;
      this.scene.tweens.add(cfg);
    };
    if (opts.holdMs && opts.holdMs > 0) this.after(opts.holdMs, runTween);
    else runTween();
    return img;
  }

  /** 使用已有高清 webp 贴图：默认 NORMAL 实色混合且不叠暗红 tint 避免把鲜红原图乘黑变透明 */
  private spawnFx(name: CombatFxName, x: number, screenY: number, depth: number, opts: ImageOpts = {}): Phaser.GameObjects.Image | null {
    return this.spawnKey(combatFxKey(name), x, screenY, depth, opts);
  }

  /** 克制型防晕震屏（全局 320ms 节流 + 低振幅微震，只在大招拍地/核爆触发，绝不晃晕玩家） */
  shake(tier: BloodShakeTier, _crit = false): void {
    if (tier <= 1) return;
    const cam = this.scene.cameras?.main;
    if (!cam) return;
    const now = this.scene.time?.now ?? 0;
    if (now - this.lastShakeAt < 320) return;
    this.lastShakeAt = now;
    if (tier === 4) cam.shake(115, 0.0024);
    else if (tier === 3) cam.shake(85, 0.0015);
    else cam.shake(55, 0.0009);
  }

  /** 觉醒 / 全屏大招背景暗红压暗 + 短促轻闪 */
  private playAwakenScreenDim(durationMs = 680, dimAlpha = 0.5): void {
    const cam = this.scene.cameras?.main;
    if (!cam) return;
    const w = cam.width + 64;
    const h = cam.height + 64;
    const dim = this.track(this.scene.add.rectangle(cam.width / 2, cam.height / 2, w, h, BLOOD_BLACK, dimAlpha))
      .setScrollFactor(0)
      .setDepth(STAGE_DIM_DEPTH);
    this.scene.tweens.add({
      targets: dim,
      alpha: 0,
      duration: durationMs,
      ease: 'Cubic.easeIn',
      onComplete: () => this.dispose(dim),
    });
    const flash = this.track(this.scene.add.rectangle(cam.width / 2, cam.height / 2, w, h, BLOOD_MAIN, 0.22))
      .setScrollFactor(0)
      .setDepth(SCREEN_FLASH_DEPTH);
    this.scene.tweens.add({
      targets: flash,
      alpha: 0,
      duration: 120,
      onComplete: () => this.dispose(flash),
    });
  }

  /** 地面实色蛛网血裂纹 + 浓烈血环冲击波（纯 GPU 缩放，零卡顿） */
  private spawnGroundCrackAndRing(x: number, y: number, radius: number, durationMs = 420, lava = false): void {
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) - 0.3;
    const crackScale = Math.max(0.45, radius / 150);
    this.spawnKey(lava ? TEX.crackLava : TEX.crackBlood, x, ground + 2, depth - 0.1, {
      alpha: 0.98,
      scaleX: crackScale * 0.92,
      scaleY: crackScale * 0.92,
      targetScaleX: crackScale * 1.04,
      targetScaleY: crackScale * 1.04,
      holdMs: Math.round(durationMs * 0.55),
      durationMs: Math.round(durationMs * 0.45),
    });
    const ringScale = Math.max(0.35, radius / 215);
    this.spawnKey(lava ? TEX.ringLava : TEX.ringBlood, x, ground, depth, {
      alpha: 1,
      scaleX: ringScale * 0.28,
      scaleY: ringScale * 0.28,
      targetScaleX: ringScale * 1.18,
      targetScaleY: ringScale * 1.18,
      holdMs: 45,
      durationMs: Math.min(340, durationMs),
    });
  }

  /** 飙血飞溅粒子（复用预烘焙血滴贴图，轻量高效） */
  private spawnBloodDroplets(x: number, y: number, z: number, facing: 1 | -1, count: number, spread = 1): void {
    const capped = Math.min(10, count);
    const sy = this.screenY(y, z + 26);
    const depth = Math.round(y) + 5;
    for (let i = 0; i < capped; i++) {
      const drop = this.track(this.scene.add.image(x, sy, TEX.bloodDrop))
        .setDepth(depth)
        .setScale(0.75 + (i % 3) * 0.25)
        .setAngle((i * 41) % 360)
        .setAlpha(0.98);
      const angle = (i / Math.max(1, capped) - 0.5) * 1.6;
      const dist = (28 + ((i * 23) % 48)) * spread;
      const dx = facing * Math.cos(angle) * dist + (i % 2 === 0 ? 8 : -8);
      const dy = -20 - ((i * 15) % 38) * spread + Math.sin(angle) * 20;
      this.scene.tweens.add({
        targets: drop,
        x: x + dx,
        y: sy + dy + 28,
        alpha: 0,
        scale: 0.35,
        duration: 210 + (i % 4) * 45,
        ease: 'Quad.easeOut',
        onComplete: () => this.dispose(drop),
      });
    }
  }

  /** 浓烈实色冲天血柱 / 暗红熔岩柱（纯 GPU 缩放 + 原生高清 bloodpillar 叠加，绝不透明发虚） */
  private spawnBloodPillar(x: number, y: number, width: number, height: number, durationMs = 280, lava = false): void {
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 1.8;
    const sx = Math.max(0.45, width / 56);
    const sy = Math.max(0.5, height / 215);
    this.spawnKey(lava ? TEX.pillarLava : TEX.pillarBlood, x, ground + 4, depth, {
      originY: 0.96,
      alpha: 0.98,
      scaleX: sx * 0.72,
      scaleY: sy * 0.25,
      targetScaleX: sx * 1.08,
      targetScaleY: sy * 1.08,
      holdMs: Math.round(durationMs * 0.32),
      durationMs: Math.round(durationMs * 0.68),
    });
    if (!lava) {
      this.spawnFx('bloodpillar', x, ground + 4, depth + 0.1, {
        originY: 0.95,
        alpha: 0.95,
        scaleX: Math.max(0.42, width / 62),
        scaleY: Math.max(0.46, height / 230),
        targetScaleX: Math.max(0.5, width / 54),
        targetScaleY: Math.max(0.52, height / 205),
        holdMs: Math.round(durationMs * 0.28),
        durationMs: Math.round(durationMs * 0.72),
      });
    }
  }

  // -------------------------------------------------------------------------
  // 命中反馈（由 CombatEffects combat:hit 调用：去震屏、保飙血与刀花）
  // -------------------------------------------------------------------------

  playBloodHit(x: number, y: number, z: number, facing: 1 | -1, crit: boolean, skillId?: string): void {
    const now = this.scene.time?.now ?? 0;
    if (now - this.lastHitFxAt < 38) {
      if (++this.hitFxBurstCount > 3) return;
    } else {
      this.lastHitFxAt = now;
      this.hitFxBurstCount = 0;
    }
    const tier = shakeTierForBerserkerSkill(skillId);
    const sy = this.screenY(y, z + 26);
    const depth = Math.round(y) + 4.5;

    // 1. 实色鲜红交叉重击刀花（清晰可见）
    const crossScale = crit ? 1.15 : 0.72 + tier * 0.12;
    this.spawnKey(TEX.hitCross, x, sy, depth, {
      angle: ((x + y) * 13) % 45,
      alpha: 1,
      scale: crossScale,
      targetScale: crossScale * 1.28,
      holdMs: 35,
      durationMs: crit ? 170 : 125,
    });

    // 2. 抛物线飙血粒子（轻量且浓烈）
    this.spawnBloodDroplets(x, y, z, facing, crit ? 6 : tier >= 3 ? 5 : 3, crit ? 1.2 : 0.9);

    // 3. 重击/暴击追加一层高亮冲击小爆环（绝不触发震屏，避免多段眩晕）
    if (crit || tier >= 4) {
      this.spawnFx('burst', x, sy, depth + 0.1, {
        alpha: 0.88,
        scale: crit ? 0.5 : 0.4,
        targetScale: crit ? 0.85 : 0.7,
        tint: BLOOD_CORE,
        durationMs: 170,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 起手瞬间（skill:cast）
  // -------------------------------------------------------------------------

  playCastStart(skillId: string, x: number, y: number, z: number, facing: 1 | -1): void {
    const raw = baseSkillId(skillId);
    const id = raw.endsWith('_kb') ? raw.slice(0, -3) : raw;
    const sy = this.screenY(y, z + 28);
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 2.5;

    switch (id) {
      case 'bz_backstep': {
        this.spawnKey(TEX.dustBlood, x + facing * 6, ground, depth - 0.2, {
          flipX: facing === -1,
          alpha: 0.92,
          scale: 0.9,
          dx: facing * 24,
          durationMs: 240,
        });
        this.spawnKey(TEX.ringBlood, x, ground, depth - 0.3, {
          alpha: 0.72,
          scale: 0.18,
          targetScale: 0.34,
          durationMs: 200,
        });
        break;
      }
      case 'bz_block': {
        this.spawnKey(TEX.slashArc, x + facing * 26, sy, depth, {
          flipX: facing === -1,
          angle: facing * 85,
          scaleX: 0.55,
          scaleY: 0.9,
          alpha: 0.95,
          holdMs: 220,
          durationMs: 180,
        });
        break;
      }
      case 'bz_shihun_zhishou':
      case 'bz_miehun_zhishou': {
        const big = id === 'bz_miehun_zhishou';
        this.spawnFx('bloodhand', x + facing * 54, sy - 6, depth + 0.2, {
          flipX: facing === -1,
          alpha: 1,
          scale: big ? 0.72 : 0.58,
          targetScale: big ? 0.84 : 0.68,
          dx: facing * 28,
          holdMs: big ? 260 : 180,
          durationMs: 220,
        });
        this.spawnKey(TEX.ringBlood, x, ground, depth - 0.2, {
          alpha: 0.85,
          scale: 0.24,
          targetScale: 0.42,
          holdMs: 520,
          durationMs: 240,
        });
        break;
      }
      case 'bz_daxi': {
        this.spawnKey(TEX.vortexBlood, x + facing * 96, sy - 10, depth + 0.1, {
          alpha: 0.95,
          scaleX: 0.85,
          scaleY: 0.95,
          angle: 0,
          targetAngle: facing * 240,
          holdMs: 180,
          durationMs: 360,
        });
        this.spawnFx('vortex', x + facing * 96, sy - 6, depth + 0.2, {
          flipX: facing === -1,
          alpha: 0.9,
          scale: 0.88,
          tint: BLOOD_CORE,
          holdMs: 180,
          durationMs: 360,
        });
        break;
      }
      case 'bz_xuejian': {
        this.spawnFx('bz_bloodsword', x + facing * 64, sy - 4, depth + 0.3, {
          angle: facing === 1 ? 90 : -90,
          alpha: 1,
          scale: 0.56,
          targetScale: 0.68,
          dx: facing * 62,
          holdMs: 130,
          durationMs: 180,
        });
        break;
      }
      case 'bz_yuxue_zhinu': {
        // 浴血之怒起手：瞬间暗红压暗 + 全屏血气向自身极速聚拢蓄势
        this.playAwakenScreenDim(720, 0.46);
        this.spawnKey(TEX.ringBlood, x, ground, depth - 0.2, {
          alpha: 0.95,
          scale: 1.4,
          targetScale: 0.3,
          durationMs: 160,
          ease: 'Quad.easeIn',
        });
        break;
      }
      case 'bz_moyu_xuesha': {
        this.playAwakenScreenDim(680, 0.48);
        this.spawnGroundCrackAndRing(x, y, 165, 460);
        this.spawnBloodPillar(x, y, 56, 210, 380);
        this.shake(3);
        break;
      }
      case 'bz_xuemo_shitian': {
        this.playAwakenScreenDim(920, 0.56);
        this.spawnFx('bz_demon', x + facing * 24, ground - 38, depth + 0.4, {
          originY: 0.88,
          flipX: facing === -1,
          alpha: 1,
          scale: 0.72,
          targetScale: 0.92,
          dx: facing * 150,
          holdMs: 280,
          durationMs: 360,
        });
        this.shake(3);
        break;
      }
      case 'bz_siwang_kangju': {
        for (let i = 0; i < 8; i++) {
          const ang = (Math.PI * 2 * i) / 8;
          const sx = x + Math.cos(ang) * 74;
          const py = sy + Math.sin(ang) * 32;
          const dot = this.track(this.scene.add.image(sx, py, TEX.bloodDrop)).setDepth(depth + 1).setScale(1.1);
          this.scene.tweens.add({
            targets: dot,
            x,
            y: sy,
            alpha: 0,
            duration: 320,
            ease: 'Cubic.easeIn',
            onComplete: () => this.dispose(dot),
          });
        }
        this.spawnFx('aura', x, ground, depth, { originY: 0.88, alpha: 0.95, scale: 0.72, tint: BLOOD_CORE, holdMs: 140, durationMs: 320 });
        break;
      }
      case 'bz_baozou':
      case 'bz_xuezhi_kuangbao':
      case 'bz_shixue': {
        this.spawnFx('aura', x, ground, depth, { originY: 0.88, alpha: 0.95, scale: 0.68, tint: BLOOD_CORE, holdMs: 120, durationMs: 300 });
        this.spawnGroundCrackAndRing(x, y, 90, 300);
        break;
      }
      default:
        break;
    }
  }

  // -------------------------------------------------------------------------
  // 按 ActiveCast.frame 精确同步的逐帧特效（与 60Hz 规则层帧严格对齐）
  // -------------------------------------------------------------------------

  playCastFrame(skillId: string, frame: number, x: number, y: number, z: number, facing: 1 | -1): void {
    const raw = baseSkillId(skillId);
    const id = raw.endsWith('_kb') ? raw.slice(0, -3) : raw;
    const sy = this.screenY(y, z + 28);
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 2.8;

    // 1. 双刀普攻四式：宽厚浓烈实色血红双刃弧光，挥砍轨迹清晰醒目
    if (id === 'bz_basic_1' && frame === 4) {
      this.spawnDualSlash(x + facing * 42, sy - 2, depth, facing, 1, 0.76);
    } else if (id === 'bz_basic_2' && frame === 4) {
      this.spawnDualSlash(x + facing * 44, sy - 4, depth, facing, -1, 0.82);
    } else if (id === 'bz_basic_3' && frame === 5) {
      this.spawnDualSlash(x + facing * 48, sy - 4, depth, facing, 1, 0.92);
    } else if (id === 'bz_basic_4' && frame === 7) {
      this.spawnDualSlash(x + facing * 54, sy - 6, depth, facing, -1, 1.12);
      this.spawnFx('bloodwave', x + facing * 56, sy - 4, depth + 0.15, {
        flipX: facing === -1,
        alpha: 0.95,
        scale: 0.42,
        targetScale: 0.56,
        dx: facing * 22,
        holdMs: 65,
        durationMs: 140,
      });
    }

    // 2. 后跳落地稳身踩尘 + 上挑（Z）浓烈竖弧
    if (id === 'bz_backstep' && frame === 29) {
      this.spawnKey(TEX.dustBlood, x, ground, depth - 0.2, {
        flipX: facing === 1,
        alpha: 0.88,
        scale: 0.85,
        dx: -facing * 14,
        durationMs: 220,
      });
      this.spawnKey(TEX.ringBlood, x, ground, depth - 0.3, { alpha: 0.68, scale: 0.18, targetScale: 0.32, durationMs: 180 });
    }
    if (id === 'bz_uppercut' && frame === 5) {
      this.spawnFx('bloodwave', x + facing * 44, sy - 14, depth, {
        flipX: facing === -1,
        angle: facing * -25,
        alpha: 1,
        scale: 0.48,
        targetScale: 0.62,
        holdMs: 70,
        durationMs: 150,
      });
      this.spawnBloodDroplets(x + facing * 42, y, z + 10, facing, 6, 0.9);
    }

    // 3. 三段斩（每段独立逐段冲刺，最多 3 次前冲）
    if (id === 'bz_triple' && frame === 4) {
      this.spawnDualSlash(x + facing * 50, sy - 4, depth, facing, 1, 1.02);
      this.spawnFx('bloodwave', x + facing * 52, sy - 4, depth + 0.1, {
        flipX: facing === -1,
        alpha: 0.95,
        scale: 0.44,
        dx: facing * 28,
        holdMs: 65,
        durationMs: 150,
      });
      this.spawnBloodDroplets(x + facing * 38, y, 4, facing, 5, 1.0);
    }

    // 4. 银光落刃：下刺血光 + 落地浓血冲击波
    if (id === 'bz_silver' && frame === 7) {
      this.spawnBloodPillar(x + facing * 24, y, 40, 130, 220);
      this.spawnGroundCrackAndRing(x + facing * 24, y, 110, 340);
      this.shake(2);
    }

    // 5. 崩山击：第 10 帧落地炸开狂战士标志性大范围血红血气冲击波与 5 簇喷溅血柱
    if (id === 'bz_bengshan' && frame === 10) {
      const cx = x + facing * 26;
      this.spawnGroundCrackAndRing(cx, y, 175, 420);
      this.spawnFx('bloodwave', cx + facing * 26, ground - 24, depth + 0.2, {
        flipX: facing === -1,
        alpha: 1,
        scale: 0.62,
        targetScale: 0.84,
        holdMs: 90,
        durationMs: 220,
      });
      for (const ox of [-66, -33, 0, 33, 66]) {
        const h = ox === 0 ? 148 : Math.abs(ox) === 33 ? 116 : 86;
        this.spawnBloodPillar(cx + ox, y, ox === 0 ? 44 : 30, h, 260);
      }
      this.spawnBloodDroplets(cx, y, 0, facing, 9, 1.45);
      this.shake(3);
    }

    // 6. 十字斩：竖横交叉血十字 + 第 3 段大范围鲜血横浪
    if (id === 'bz_shizijian') {
      if (frame === 6) {
        this.spawnKey(TEX.slashArc, x + facing * 48, sy - 6, depth, {
          flipX: facing === -1,
          angle: facing * -72,
          scaleX: 0.78,
          scaleY: 0.9,
          alpha: 1,
          holdMs: 80,
          durationMs: 160,
        });
      } else if (frame === 12) {
        this.spawnKey(TEX.slashArc, x + facing * 54, sy - 4, depth, {
          flipX: facing === -1,
          scaleX: 0.98,
          scaleY: 0.72,
          alpha: 1,
          holdMs: 85,
          durationMs: 180,
        });
        this.spawnFx('crossx', x + facing * 58, sy - 4, depth + 0.25, {
          flipX: facing === -1,
          alpha: 1,
          scale: 0.62,
          targetScale: 0.82,
          tint: BLOOD_CORE,
          holdMs: 90,
          durationMs: 210,
        });
      } else if (frame === 18) {
        this.spawnFx('bloodwave', x + facing * 66, sy - 6, depth + 0.3, {
          flipX: facing === -1,
          alpha: 1,
          scale: 0.68,
          targetScale: 0.9,
          dx: facing * 38,
          holdMs: 90,
          durationMs: 200,
        });
      }
    }

    // 7. 噬魂之手 / 灭魂之手：喷发帧必然爆发浓烈血柱与血爆
    if (id === 'bz_shihun_zhishou' && frame === 23) {
      const bx = x + facing * 62;
      this.spawnGroundCrackAndRing(bx, y, 115, 320);
      this.spawnBloodPillar(bx, y, 58, 175, 280);
      this.spawnKey(TEX.bloodOrb, bx, sy - 6, depth + 0.25, {
        alpha: 0.96,
        scale: 0.26,
        targetScale: 0.56,
        holdMs: 70,
        durationMs: 200,
      });
      this.spawnBloodDroplets(bx, y, 10, facing, 9, 1.3);
      this.shake(3);
    }
    if (id === 'bz_miehun_zhishou' && (frame === 40 || frame === 47 || frame === 54)) {
      const bx = x + facing * 68;
      this.spawnBloodPillar(bx + (frame - 47) * 5, y, 64, 200, 280);
      this.spawnKey(TEX.bloodOrb, bx, sy - 8, depth + 0.25, {
        alpha: 0.98,
        scale: 0.34,
        targetScale: 0.68,
        holdMs: 65,
        durationMs: 200,
      });
      if (frame === 40) this.shake(3);
    }

    // 8. 怒气爆发（F）：1 秒内高速连续喷发 15 根浓烈鲜血柱（每 66ms 喷 1 根，极度狂暴爽快）
    if (id === 'bz_nuqi' && frame === 8) {
      this.spawnGroundCrackAndRing(x, y, 180, 950);
      this.shake(3);
      const offsets = [
        [-92, -16], [92, 14], [0, -24], [-58, 22], [58, -18],
        [-115, 8], [115, -10], [-28, -28], [28, 24], [0, 0],
        [-84, 18], [84, -20], [-42, -12], [42, 16], [0, -8],
      ] as const;
      for (let i = 0; i < 15; i++) {
        this.after(i * 66, () => {
          const [ox, oy] = offsets[i]!;
          const h = i % 3 === 0 ? 182 : 156;
          this.spawnBloodPillar(x + ox, y + oy, i % 3 === 0 ? 48 : 38, h, 240);
          if (i % 4 === 0) {
            this.spawnKey(TEX.ringBlood, x, ground, Math.round(y) - 0.25, {
              alpha: 0.85,
              scale: 0.36,
              targetScale: 0.88,
              durationMs: 240,
            });
          }
        });
      }
    }

    // 9. 血气爆发（G，大怒气）：1 秒 4 次持续 5 秒（每 250ms 1 波 × 20 波浓烈高大血柱）+ 末段终结血爆
    if (id === 'bz_xueqi_baofa' && frame === 8) {
      this.spawnGroundCrackAndRing(x, y, 215, 1600);
      this.shake(3);
      const ringPts = [
        [-120, -18], [120, 16], [-62, 22], [62, -20], [0, -8],
      ] as const;
      for (let wave = 0; wave < 20; wave++) {
        this.after(wave * 250, () => {
          const p1 = ringPts[wave % ringPts.length]!;
          const p2 = ringPts[(wave + 2) % ringPts.length]!;
          const jitter = (wave % 2 === 0 ? 14 : -14);
          this.spawnBloodPillar(x + p1[0] + jitter, y + p1[1], 56, 210, 320);
          this.spawnBloodPillar(x + p2[0] - jitter, y + p2[1], 46, 185, 300);
          if (wave % 4 === 0) {
            this.spawnKey(TEX.ringBlood, x, ground, Math.round(y) - 0.25, {
              alpha: 0.9,
              scale: 0.4,
              targetScale: 1.0,
              durationMs: 300,
            });
          }
        });
      }
      // 第 5 秒末段终结冲击大血爆
      this.after(5000, () => {
        this.spawnGroundCrackAndRing(x, y, 250, 480);
        this.spawnKey(TEX.bloodOrb, x, sy - 10, depth + 0.3, {
          alpha: 0.98,
          scale: 0.38,
          targetScale: 1.05,
          holdMs: 90,
          durationMs: 280,
        });
        this.spawnBloodPillar(x, y, 92, 260, 380);
        this.shake(4);
      });
    }

    // 10. 嗜魂封魔斩（大吸）：吸附期浓烈暗红血风持续旋转，第 260 帧爆出巨幅浓血大横斩
    if (id === 'bz_daxi') {
      if (frame > 10 && frame < 260 && frame % 18 === 0) {
        this.spawnKey(TEX.vortexBlood, x + facing * 96, sy - 8, depth + 0.1, {
          alpha: 0.9,
          scaleX: 0.92,
          scaleY: 1.02,
          angle: (frame * 12) % 360,
          targetAngle: ((frame * 12) % 360) + facing * 190,
          durationMs: 320,
        });
      } else if (frame === 260) {
        this.spawnKey(TEX.slashArc, x + facing * 105, sy - 8, depth + 0.4, {
          flipX: facing === -1,
          alpha: 1,
          scaleX: 1.75,
          scaleY: 1.45,
          targetScaleX: 2.05,
          targetScaleY: 1.55,
          dx: facing * 54,
          holdMs: 110,
          durationMs: 240,
        });
        this.spawnFx('bloodwave', x + facing * 108, sy - 8, depth + 0.45, {
          flipX: facing === -1,
          alpha: 1,
          scale: 0.92,
          targetScale: 1.15,
          dx: facing * 48,
          holdMs: 100,
          durationMs: 230,
        });
        this.spawnBloodDroplets(x + facing * 98, y, 10, facing, 10, 1.6);
        this.shake(4);
      }
    }

    // 11. 崩山裂地斩（H，大蹦）：第 14 帧拍地板 → 1 秒内高速狂喷 12 波暗红血浆岩浆柱（每 80ms 1 波），喷完人物站起！
    if (id === 'bz_dabeng' && frame === 14) {
      const cx = x + facing * 28;
      this.spawnGroundCrackAndRing(cx, y, 235, 1100, true);
      this.spawnKey(TEX.bloodOrb, cx, ground - 16, depth + 0.25, {
        alpha: 0.96,
        scale: 0.36,
        targetScale: 0.95,
        holdMs: 90,
        durationMs: 260,
      });
      this.spawnBloodDroplets(cx, y, 0, facing, 10, 1.7);
      this.shake(4);
      // 1 秒内 12 波密集喷发暗红熔岩血柱（0ms ~ 880ms），与规则层 60 帧 / 12 段完美同步
      const laneSets = [
        [-110, 0, 110],
        [-65, 55, 140],
        [-140, -35, 75],
        [-90, 25, 120],
      ] as const;
      for (let wave = 0; wave < 12; wave++) {
        this.after(wave * 80, () => {
          const lanes = laneSets[wave % laneSets.length]!;
          for (let k = 0; k < lanes.length; k++) {
            const ox = lanes[k]!;
            const oy = ((wave + k) % 3 - 1) * 14;
            this.spawnBloodPillar(cx + ox, y + oy, 46, 185 + (k === 1 ? 30 : 0), 260, true);
          }
          if (wave % 4 === 0) {
            this.spawnKey(TEX.ringLava, cx, ground, Math.round(y) - 0.22, {
              alpha: 0.92,
              scale: 0.42,
              targetScale: 1.15,
              durationMs: 260,
            });
          }
        });
      }
    }

    // 12. 浴血之怒（E，75二觉）：一比一还原端游全屏级巨型血气核爆（自身中心半径 460px，特效完全拉满、0卡顿！）
    if (id === 'bz_yuxue_zhinu' && frame === 10) {
      // 1) 超大蛛网血裂地（覆盖半径 ~460px）
      this.spawnGroundCrackAndRing(x, y, 450, 760);
      // 2) 自身中心遮天巨型浓红血球核爆（直径瞬间胀开至 ~700px！）
      this.spawnKey(TEX.bloodOrb, x, sy - 30, depth + 0.5, {
        alpha: 1,
        scale: 0.45,
        targetScale: 2.15,
        holdMs: 140,
        durationMs: 420,
        ease: 'Cubic.easeOut',
      });
      // 3) 内核炽红二次爆心叠层（增强立体爆炸厚度）
      this.spawnKey(TEX.bloodOrb, x, sy - 26, depth + 0.6, {
        alpha: 0.92,
        scale: 0.3,
        targetScale: 1.5,
        tint: BLOOD_CORE,
        blendAdd: true,
        holdMs: 110,
        durationMs: 360,
      });
      // 4) 三层交错席卷全屏的浓烈血浪冲击波
      for (let r = 0; r < 3; r++) {
        this.after(r * 75, () => {
          this.spawnKey(TEX.ringBlood, x, ground, Math.round(y) - 0.15 + r * 0.05, {
            alpha: 1,
            scale: 0.55 + r * 0.2,
            targetScale: 2.1 + r * 0.25,
            holdMs: 65,
            durationMs: 380,
          });
        });
      }
      // 5) 全屏环绕 8 根粗壮冲天血柱同步炸开
      for (const ox of [-360, -240, -130, -45, 45, 130, 240, 360]) {
        const distRatio = 1 - Math.abs(ox) / 480;
        this.spawnBloodPillar(x + ox, y + (ox % 2 === 0 ? 12 : -12), 54 + distRatio * 34, 185 + distRatio * 95, 420);
      }
      // 6) 左右两股巨幅血浪拍散
      this.spawnFx('bloodwave', x + 150, sy - 18, depth + 0.4, { alpha: 1, scale: 1.15, targetScale: 1.55, dx: 120, holdMs: 110, durationMs: 320 });
      this.spawnFx('bloodwave', x - 150, sy - 18, depth + 0.4, { flipX: true, alpha: 1, scale: 1.15, targetScale: 1.55, dx: -120, holdMs: 110, durationMs: 320 });
      this.spawnBloodDroplets(x, y, 24, 1, 10, 2.4);
      this.spawnBloodDroplets(x, y, 24, -1, 10, 2.4);
      this.shake(4);
    }

    // 13. 魔煞血陨（T，80二觉）：高空召唤巨型暗血陨石猛砸前方 240px → 高频血涌压制 + 三段递进超大陨爆
    if (id === 'bz_mosha_xueyun' && frame === 8) {
      const cx = x + facing * 240;
      // 巨型血陨石自高空斜坠砸向地面
      this.spawnKey(TEX.bloodOrb, cx - facing * 120, this.screenY(y, 260), depth + 0.45, {
        alpha: 1,
        scale: 0.55,
        targetScale: 0.92,
        dx: facing * 120,
        dy: 220,
        targetAlpha: 0.95,
        durationMs: 260,
        ease: 'Quad.easeIn',
      });
      // 砸地瞬间裂坑 + 持续压制血涌
      this.after(240, () => {
        this.spawnGroundCrackAndRing(cx, y, 210, 960);
        this.shake(3);
        for (let k = 0; k < 5; k++) {
          this.after(k * 130, () => {
            const ox = ((k % 3) - 1) * 58;
            this.spawnBloodPillar(cx + ox, y + (k % 2 === 0 ? 10 : -10), 48, 175, 250);
          });
        }
      });
      // 三段递进血红陨爆
      for (let stage = 0; stage < 3; stage++) {
        this.after(520 + stage * 180, () => {
          const r = 155 + stage * 52;
          this.spawnGroundCrackAndRing(cx, y, r, 420);
          this.spawnKey(TEX.bloodOrb, cx, this.screenY(y, 34), depth + 0.45, {
            alpha: 1,
            scale: 0.35 + stage * 0.14,
            targetScale: 0.85 + stage * 0.28,
            holdMs: 85,
            durationMs: 260,
          });
          this.spawnBloodPillar(cx, y, 56 + stage * 16, 195 + stage * 35, 320);
          if (stage === 2) this.shake(4);
        });
      }
    }

    // 14. 血魔·弑天（Y，85二觉）：突进 5 段巨型双血刃撕裂 → 第 55 帧全屏血红核爆
    if (id === 'bz_xuemo_shitian') {
      if (frame >= 10 && frame <= 46 && frame % 9 === 1) {
        this.spawnDualSlash(x + facing * 48, sy - 6, depth, facing, frame % 2 === 0 ? 1 : -1, 1.32);
        this.spawnBloodDroplets(x + facing * 34, y, 12, facing, 7, 1.4);
      } else if (frame === 55) {
        const cx = x + facing * 28;
        this.spawnGroundCrackAndRing(cx, y, 310, 700);
        this.spawnKey(TEX.bloodOrb, cx, sy - 20, depth + 0.5, {
          alpha: 1,
          scale: 0.45,
          targetScale: 1.65,
          holdMs: 130,
          durationMs: 380,
        });
        this.spawnBloodPillar(cx, y, 96, 280, 440);
        this.spawnBloodDroplets(cx, y, 20, facing, 10, 2.0);
        this.shake(4);
      }
    }
  }

  /** 血气之刃（W）无条件必爆演出（由规则层 profile.lastXuejianExplosion 驱动） */
  playXuejianExplosion(x: number, y: number, facing: 1 | -1): void {
    const sy = this.screenY(y, 34);
    const depth = Math.round(y) + 3.4;
    this.spawnGroundCrackAndRing(x, y, 175, 440);
    this.spawnKey(TEX.bloodOrb, x, sy, depth + 0.25, {
      alpha: 1,
      scale: 0.34,
      targetScale: 0.96,
      holdMs: 95,
      durationMs: 260,
    });
    this.spawnBloodPillar(x, y, 68, 210, 340);
    this.spawnFx('bloodwave', x + facing * 20, sy, depth + 0.3, {
      flipX: facing === -1,
      alpha: 1,
      scale: 0.72,
      targetScale: 0.98,
      holdMs: 85,
      durationMs: 220,
    });
    this.spawnBloodDroplets(x, y, 14, facing, 10, 1.6);
    this.shake(4);
  }

  /** 魔狱血刹二段脱手砸剑演出（暗红熔岩感：巨剑垂直狠砸 + 暗红熔岩池 + 8 波熔岩柱 + 火山血爆） */
  playMoyuFinisher(x: number, y: number, facing: 1 | -1): void {
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 3.5;
    this.playAwakenScreenDim(820, 0.48);
    // 1. 巨型暗红魔剑自高空垂直砸插地面
    this.spawnKey(TEX.moyuSword, x, ground - 230, depth + 0.5, {
      alpha: 1,
      scaleX: 1.55,
      scaleY: 1.3,
      dy: 185,
      durationMs: 155,
      ease: 'Cubic.easeIn',
      targetAlpha: 0.95,
      targetScaleX: 1.55,
      targetScaleY: 1.3,
    });
    // 2. 砸地裂开巨大暗红熔岩池
    this.after(145, () => {
      this.spawnGroundCrackAndRing(x, y, 240, 920, true);
      this.spawnFx('lava', x, ground - 16, Math.round(y) - 0.1, {
        alpha: 0.95,
        scaleX: 1.15,
        scaleY: 0.72,
        tint: LAVA_MAIN,
        holdMs: 560,
        durationMs: 320,
      });
      this.shake(4);
    });
    // 3. 连续 8 波暗红熔岩柱冲天喷发
    for (let i = 0; i < 8; i++) {
      this.after(170 + i * 70, () => {
        const ox = ((i % 4) - 1.5) * 56 + (i % 2 === 0 ? 10 : -10);
        const oy = (i % 2) * 16 - 8;
        this.spawnBloodPillar(x + ox, y + oy, 50, 210, 290, true);
      });
    }
    // 4. 终结暗红熔岩火山大爆发
    this.after(730, () => {
      this.spawnGroundCrackAndRing(x, y, 275, 460, true);
      this.spawnKey(TEX.bloodOrb, x, this.screenY(y, 40), depth + 0.45, {
        alpha: 1,
        scale: 0.42,
        targetScale: 1.38,
        tint: LAVA_CORE,
        holdMs: 110,
        durationMs: 340,
      });
      this.spawnBloodPillar(x, y, 92, 275, 420, true);
      this.spawnBloodDroplets(x, y, 22, facing, 10, 1.9);
      this.shake(4);
    });
  }

  /** 同步狂战士常驻视觉：魔狱血刹 65s 血域期间背后悬浮的巨型血红魔剑 */
  syncPersistentVisuals(casterId: number, x: number, y: number, z: number, facing: 1 | -1, tick: number, hasMoyuAura: boolean): void {
    const existing = this.moyuSwords.get(casterId);
    if (!hasMoyuAura) {
      if (existing) {
        this.moyuSwords.delete(casterId);
        this.dispose(existing);
      }
      return;
    }
    let sword = existing;
    if (!sword || !sword.scene) {
      sword = this.track(this.scene.add.image(x, this.screenY(y, z + 56), TEX.moyuSword))
        .setOrigin(0.5, 0.5)
        .setScale(0.75, 0.72)
        .setAlpha(0.96);
      this.moyuSwords.set(casterId, sword);
    }
    const hover = Math.sin(tick * 0.1) * 5;
    sword
      .setPosition(x - facing * 26, this.screenY(y, z + 60 + hover))
      .setAngle(facing * -26)
      .setDepth(Math.round(y) - 0.15)
      .setAlpha(0.9 + 0.1 * Math.sin(tick * 0.2));
  }

  /** 双刀流浓烈实色血红交叉斩击弧光（清晰厚重、带短暂驻留，绝不发虚） */
  private spawnDualSlash(x: number, sy: number, depth: number, facing: 1 | -1, flip: 1 | -1, scale: number): void {
    this.spawnKey(TEX.slashArc, x, sy, depth + 0.1, {
      flipX: facing === -1,
      flipY: flip === -1,
      alpha: 1,
      scaleX: scale,
      scaleY: scale * 0.9,
      targetScaleX: scale * 1.16,
      targetScaleY: scale * 0.98,
      dx: facing * 16,
      holdMs: 70,
      durationMs: 130,
    });
    // 副手血刃交叉补刀弧
    this.spawnKey(TEX.slashArc, x - facing * 8, sy + 6 * flip, depth, {
      flipX: facing === -1,
      flipY: flip === 1,
      angle: facing * 12 * flip,
      alpha: 0.9,
      scaleX: scale * 0.84,
      scaleY: scale * 0.72,
      targetScaleX: scale * 1.0,
      targetScaleY: scale * 0.8,
      dx: facing * 12,
      holdMs: 55,
      durationMs: 120,
    });
  }

  // -------------------------------------------------------------------------
  // GPU 预热纹理烘焙（全部在构造函数一次性生成，战斗中零 CPU 像素光栅化）
  // -------------------------------------------------------------------------

  private ensureAllTextures(): void {
    this.ensureRingTexture(TEX.ringBlood, '#1f0507', '#9e0f18', '#e6222e', '#ff6470');
    this.ensureRingTexture(TEX.ringLava, '#1f0507', '#780b10', '#d4261c', '#ff6b35');
    this.ensureCrackTexture(TEX.crackBlood, '#1a0406', '#d8202a', '#ff5864');
    this.ensureCrackTexture(TEX.crackLava, '#1a0505', '#c8241c', '#ff6a30');
    this.ensureSlashArcTexture();
    this.ensureBloodOrbTexture();
    this.ensurePillarTexture(TEX.pillarBlood, '#220407', '#a8111a', '#e62430', '#ff6b76');
    this.ensurePillarTexture(TEX.pillarLava, '#1d0405', '#7c0d10', '#d4281c', '#ff6a30');
    this.ensureBloodDropTexture();
    this.ensureMoyuSwordTexture();
    this.ensureVortexTexture();
    this.ensureHitCrossTexture();
    this.ensureDustTexture();
  }

  private ensureRingTexture(key: string, edge: string, outer: string, main: string, core: string): void {
    if (this.scene.textures.exists(key)) return;
    const W = 512;
    const H = 256;
    const tex = this.scene.textures.createCanvas(key, W, H);
    if (!tex) return;
    const ctx = tex.context;
    const cx = W / 2;
    const cy = H / 2;
    const rx = 216;
    const ry = 98;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    // 暗血外压边
    ctx.strokeStyle = edge;
    ctx.lineWidth = 28;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.stroke();
    // 深猩红主宽环
    ctx.strokeStyle = outer;
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.stroke();
    // 鲜血红实心内环
    ctx.strokeStyle = main;
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.arc(0, 0, rx - 1, 0, Math.PI * 2);
    ctx.stroke();
    // 亮绯红锋锐芯线
    ctx.strokeStyle = core;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, rx - 2, 0, Math.PI * 2);
    ctx.stroke();
    // 内部微血雾底面
    const fill = ctx.createRadialGradient(0, 0, rx * 0.2, 0, 0, rx);
    fill.addColorStop(0, 'rgba(138, 14, 22, 0.08)');
    fill.addColorStop(0.75, 'rgba(216, 32, 42, 0.28)');
    fill.addColorStop(1, 'rgba(216, 32, 42, 0)');
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    tex.refresh();
  }

  private ensureCrackTexture(key: string, dark: string, mid: string, core: string): void {
    if (this.scene.textures.exists(key)) return;
    const W = 384;
    const H = 144;
    const tex = this.scene.textures.createCanvas(key, W, H);
    if (!tex) return;
    const ctx = tex.context;
    const cx = W / 2;
    const cy = H / 2;
    // 中心焦裂血潭
    const pool = ctx.createRadialGradient(cx, cy, 6, cx, cy, 150);
    pool.addColorStop(0, 'rgba(26, 4, 6, 0.88)');
    pool.addColorStop(0.55, 'rgba(120, 12, 18, 0.52)');
    pool.addColorStop(1, 'rgba(120, 12, 18, 0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 165, 58, 0, 0, Math.PI * 2);
    ctx.fill();

    // 10 条放射状锯齿地裂纹（黑裂底 + 鲜红发光缝）
    const drawRay = (color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.18;
        const len = 115 + (i % 3) * 28;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        for (let s = 1; s <= 4; s++) {
          const u = s / 4;
          const jitter = ((i * 7 + s * 13) % 2 === 0 ? 1 : -1) * (10 * u);
          const px = cx + Math.cos(a) * len * u + Math.sin(a) * jitter;
          const py = cy + Math.sin(a) * (len * 0.36) * u - Math.cos(a) * jitter * 0.35;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    };
    drawRay(dark, 7);
    drawRay(mid, 3.6);
    drawRay(core, 1.6);
    tex.refresh();
  }

  private ensureSlashArcTexture(): void {
    if (this.scene.textures.exists(TEX.slashArc)) return;
    const W = 220;
    const H = 128;
    const tex = this.scene.textures.createCanvas(TEX.slashArc, W, H);
    if (!tex) return;
    const ctx = tex.context;
    const drawCrescent = (color: string, outerR: number, innerOffset: number, innerR: number) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(W * 0.42, H * 0.5, outerR, -Math.PI * 0.48, Math.PI * 0.48);
      ctx.arc(W * 0.42 - innerOffset, H * 0.5, innerR, Math.PI * 0.44, -Math.PI * 0.44, true);
      ctx.closePath();
      ctx.fill();
    };
    // 四层浓烈实色血弧（暗血黑描边 → 深猩红 → 鲜血红主体 → 亮绯红锋刃）
    drawCrescent('#1f0507', 88, 22, 74);
    drawCrescent('#8f0e16', 84, 24, 72);
    drawCrescent('#e0202c', 80, 22, 71);
    drawCrescent('#ff636e', 75, 16, 69);
    // 刀尖拖尾血滴
    ctx.fillStyle = '#e0202c';
    for (const [bx, by, r] of [[156, 22, 4], [174, 42, 3.5], [166, 98, 4], [140, 110, 3]] as const) {
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();
    }
    tex.refresh();
  }

  private ensureBloodOrbTexture(): void {
    if (this.scene.textures.exists(TEX.bloodOrb)) return;
    const S = 384;
    const tex = this.scene.textures.createCanvas(TEX.bloodOrb, S, S);
    if (!tex) return;
    const ctx = tex.context;
    const c = S / 2;
    const R = 168;
    // 外圈浓烈暗血爆云
    const outer = ctx.createRadialGradient(c, c, R * 0.15, c, c, R);
    outer.addColorStop(0, '#ff8088');
    outer.addColorStop(0.28, '#f02634');
    outer.addColorStop(0.62, '#b8121c');
    outer.addColorStop(0.84, '#5e080e');
    outer.addColorStop(0.95, 'rgba(31, 5, 7, 0.82)');
    outer.addColorStop(1, 'rgba(31, 5, 7, 0)');
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.fill();

    // 内部放射血气狂暴纹路（模仿 DNF 浴血之怒/血陨爆炸撕裂感）
    ctx.save();
    ctx.translate(c, c);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const len = R * (0.72 + (i % 3) * 0.1);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 115, 125, 0.85)' : 'rgba(42, 5, 8, 0.65)';
      ctx.lineWidth = i % 2 === 0 ? 5 : 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 28, Math.sin(a) * 28);
      ctx.quadraticCurveTo(Math.cos(a + 0.14) * (len * 0.55), Math.sin(a + 0.14) * (len * 0.55), Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    }
    ctx.restore();
    tex.refresh();
  }

  private ensurePillarTexture(key: string, edge: string, outer: string, main: string, core: string): void {
    if (this.scene.textures.exists(key)) return;
    const W = 112;
    const H = 240;
    const tex = this.scene.textures.createCanvas(key, W, H);
    if (!tex) return;
    const ctx = tex.context;
    const cx = W / 2;

    const drawCol = (color: string, halfW: number, topY: number) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(cx - halfW * 1.18, H - 10);
      ctx.quadraticCurveTo(cx - halfW * 0.85, H * 0.45, cx - halfW * 0.45, topY + 20);
      ctx.lineTo(cx, topY);
      ctx.lineTo(cx + halfW * 0.45, topY + 20);
      ctx.quadraticCurveTo(cx + halfW * 0.85, H * 0.45, cx + halfW * 1.18, H - 10);
      ctx.closePath();
      ctx.fill();
    };
    drawCol(edge, 38, 12);
    drawCol(outer, 33, 18);
    drawCol(main, 24, 28);
    drawCol(core, 11, 44);

    // 底部喷涌血浪底座
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.ellipse(cx, H - 12, 46, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.ellipse(cx, H - 13, 34, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    tex.refresh();
  }

  private ensureBloodDropTexture(): void {
    if (this.scene.textures.exists(TEX.bloodDrop)) return;
    const S = 16;
    const tex = this.scene.textures.createCanvas(TEX.bloodDrop, S, S);
    if (!tex) return;
    const ctx = tex.context;
    ctx.fillStyle = '#1f0507';
    ctx.beginPath();
    ctx.ellipse(8, 8, 6, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e0202c';
    ctx.beginPath();
    ctx.ellipse(8, 8, 4.8, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff6b76';
    ctx.beginPath();
    ctx.arc(6.8, 7.2, 1.5, 0, Math.PI * 2);
    ctx.fill();
    tex.refresh();
  }

  private ensureMoyuSwordTexture(): void {
    if (this.scene.textures.exists(TEX.moyuSword)) return;
    const W = 72;
    const H = 240;
    const tex = this.scene.textures.createCanvas(TEX.moyuSword, W, H);
    if (!tex) return;
    const ctx = tex.context;
    const cx = W / 2;
    // 剑柄与血魔护手
    ctx.fillStyle = '#1f0507';
    ctx.fillRect(cx - 5, 10, 10, 38);
    ctx.fillStyle = '#9e1018';
    ctx.beginPath();
    ctx.moveTo(cx - 28, 48);
    ctx.lineTo(cx, 38);
    ctx.lineTo(cx + 28, 48);
    ctx.lineTo(cx + 18, 60);
    ctx.lineTo(cx - 18, 60);
    ctx.closePath();
    ctx.fill();
    // 巨型暗血剑身（黑红边缘 + 鲜红主体 + 炽红血槽）
    ctx.fillStyle = '#1f0507';
    ctx.beginPath();
    ctx.moveTo(cx - 18, 56);
    ctx.lineTo(cx + 18, 56);
    ctx.lineTo(cx + 12, 198);
    ctx.lineTo(cx, 234);
    ctx.lineTo(cx - 12, 198);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c81c26';
    ctx.beginPath();
    ctx.moveTo(cx - 13, 58);
    ctx.lineTo(cx + 13, 58);
    ctx.lineTo(cx + 8, 196);
    ctx.lineTo(cx, 226);
    ctx.lineTo(cx - 8, 196);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff606a';
    ctx.fillRect(cx - 3, 64, 6, 134);
    tex.refresh();
  }

  private ensureVortexTexture(): void {
    if (this.scene.textures.exists(TEX.vortexBlood)) return;
    const S = 240;
    const tex = this.scene.textures.createCanvas(TEX.vortexBlood, S, S);
    if (!tex) return;
    const ctx = tex.context;
    const c = S / 2;
    const bg = ctx.createRadialGradient(c, c, 8, c, c, 108);
    bg.addColorStop(0, 'rgba(31, 5, 7, 0.92)');
    bg.addColorStop(0.45, 'rgba(155, 16, 24, 0.72)');
    bg.addColorStop(0.82, 'rgba(216, 32, 42, 0.35)');
    bg.addColorStop(1, 'rgba(216, 32, 42, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(c, c, 108, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineCap = 'round';
    for (let k = 0; k < 5; k++) {
      const base = (k / 5) * Math.PI * 2;
      ctx.strokeStyle = k % 2 === 0 ? '#e6222e' : '#ff5e6a';
      ctx.lineWidth = k % 2 === 0 ? 7 : 4;
      ctx.beginPath();
      for (let s = 0; s <= 24; s++) {
        const u = s / 24;
        const r = 16 + u * 88;
        const a = base + u * Math.PI * 1.45;
        const px = c + Math.cos(a) * r;
        const py = c + Math.sin(a) * r;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    tex.refresh();
  }

  private ensureHitCrossTexture(): void {
    if (this.scene.textures.exists(TEX.hitCross)) return;
    const S = 72;
    const tex = this.scene.textures.createCanvas(TEX.hitCross, S, S);
    if (!tex) return;
    const ctx = tex.context;
    const c = S / 2;
    const drawStar = (color: string, rLong: number, rWide: number) => {
      ctx.fillStyle = color;
      for (const rot of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
        ctx.save();
        ctx.translate(c, c);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.moveTo(-rLong, 0);
        ctx.lineTo(0, -rWide);
        ctx.lineTo(rLong, 0);
        ctx.lineTo(0, rWide);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    };
    drawStar('#1f0507', 32, 7.5);
    drawStar('#d8202a', 29, 5.5);
    drawStar('#ff6470', 20, 3);
    tex.refresh();
  }

  private ensureDustTexture(): void {
    if (this.scene.textures.exists(TEX.dustBlood)) return;
    const W = 72;
    const H = 36;
    const tex = this.scene.textures.createCanvas(TEX.dustBlood, W, H);
    if (!tex) return;
    const ctx = tex.context;
    for (const [cx, cy, r, col] of [
      [20, 22, 12, 'rgba(92, 12, 18, 0.8)'],
      [36, 18, 15, 'rgba(138, 14, 22, 0.85)'],
      [52, 23, 10, 'rgba(180, 24, 34, 0.78)'],
    ] as const) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    tex.refresh();
  }

  destroy(): void {
    for (const timer of this.timers) timer.remove(false);
    this.timers.clear();
    for (const obj of this.objects) {
      if (obj.scene) obj.destroy();
    }
    this.objects.clear();
    this.moyuSwords.clear();
  }
}
