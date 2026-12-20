/**
 * 狂战士（狱血魔神 → 帝血弑天）实色浓烈纯血红全技能特效编排器（刀锋残影 + GPU 预热 60FPS 版）。
 *
 * 核心设计原则：
 * 1. 全套 GPU 预热纹理（constructor 一次性烘焙 Canvas 2D 纹理，战斗中 0 次 createCanvas / putImageData / 逐帧 Graphics 重绘），
 *    杜绝大范围或高频技能卡顿掉帧；
 * 2. 挥砍去扇形波、改用「刀锋残影」：
 *    彻底移除胖月牙 slashArc 与向前推送的 bloodwave 扇面冲击波；
 *    普攻四式、上挑、三段斩、十字斩、大吸终结斩、血魔弑天连斩全部改为紧贴挥刀轨迹的
 *    多层细长尖锐刀锋光带 + 原地错位渐隐残影拖尾（配合 ActorSprite 人物重影残影）；
 * 3. 实色浓烈表现：主层全部使用 NORMAL 正常叠加（暗血黑描边压底 + 鲜血红主体 + 亮绯红锋刃芯）；
 * 4. 精准高频节奏与防晕震屏：
 *    - 怒气爆发：1 秒高速喷发 15 根浓烈血柱；
 *    - 血气爆发：1 秒 4 次持续 5 秒（20 波高大血柱 + 终结大血爆）；
 *    - 崩山裂地斩：拍地后 1 秒高频喷完 12 波暗红血浆岩浆柱，喷完人物起身；
 *    - 浴血之怒：以自身为中心全屏级（半径 460px）遮天巨型血球核爆 + 多层血环 + 放射血刃；
 *    - 魔煞血陨：高空巨型暗血陨石砸落前方 + 高频血涌 + 三段递进陨爆；
 *    - 魔狱血刹二段：巨剑垂直砸地 + 暗红熔岩喷发；
 *    - 移除多段/普攻命中震屏，全局 320ms 震屏节流，仅大招重砸/核爆给 1 次低幅短促微震。
 */

import Phaser from 'phaser';
import { BZ_MOYU_SWORD_KEY, baseSkillId, bzHdFxKey, combatFxKey, type BerserkerHdFxName, type CombatFxName } from '../assets';
import { isScreenShakeEnabled } from '../screen-shake';

const BLOOD_CORE = 0xff4d5a;
const BLOOD_MAIN = 0xd8202a;
const BLOOD_BLACK = 0x1f0507;

const STAGE_DIM_DEPTH = -18;
const SCREEN_FLASH_DEPTH = 9500;

/** 预烘焙 GPU 纹理键（全场景共享、零运行时创建开销） */
const TEX = {
  ringBlood: 'bz_gpu_ring_blood_v1',
  ringLava: 'bz_gpu_ring_lava_v1',
  /** 锐利流线型挥刀刀锋带（细长尖锐、非扇形波） */
  bladeStreak: 'bz_gpu_blade_streak_v2',
  /** 暗红滞留刀影残痕（紧随主刀锋后方错位渐隐） */
  bladeGhost: 'bz_gpu_blade_ghost_v2',
  /** 疾刺直线枪芒残影 */
  thrustLance: 'bz_gpu_thrust_lance_v2',
  bloodOrb: 'bz_gpu_blood_orb_v1',
  pillarBlood: 'bz_gpu_pillar_blood_v1',
  pillarLava: 'bz_gpu_pillar_lava_v1',
  bloodDrop: 'bz_gpu_blood_drop_v1',
  moyuSword: 'bz_gpu_moyu_sword_v1',
  vortexBlood: 'bz_gpu_vortex_blood_v1',
  hitCross: 'bz_gpu_hit_cross_v1',
  dustBlood: 'bz_gpu_dust_blood_v1',
  /** 小抓头（噬魂之手）前方鲜血高压喷流 */
  bloodJet: 'bz_gpu_blood_jet_v1',
  /** 灭魂之手醒目雪白发光大粒子 */
  soulParticle: 'bz_gpu_soul_particle_v1',
  /** 魔狱血刹血气回流光珠 */
  bloodReturnOrb: 'bz_gpu_blood_return_orb_v1',
  /** 魔狱血刹一段经典悬浮血红「殺」字印记 */
  moyuShaSeal: 'bz_gpu_moyu_sha_seal_v1',
  /** 怒气爆发端游经典地面几何符文血红法阵 */
  nuqiCircle: 'bz_gpu_nuqi_circle_v1',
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

interface BladeTrailOpts {
  /** 挥砍主方向角度（度，面向右时：0=水平横劈，-28=右上挑挥，+28=右上→左下重劈，-78=垂直上挑） */
  angleDeg: number;
  /** 残影回拖扫过的角偏移（度，符号决定顺/逆时针拖尾方向） */
  sweepFromOffsetDeg: number;
  /** 长度倍率（基于 260px 基准刀锋） */
  lenScale: number;
  /** 粗细倍率（基于 40px 基准刀锋） */
  thickScale?: number;
  /** 滞留残影道数（默认 3 道） */
  ghostCount?: number;
  /** 主刀锋驻留时长（ms） */
  holdMs?: number;
  /** 主刀锋消散时长（ms） */
  durationMs?: number;
  /** 血滴甩出数量 */
  droplets?: number;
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
  /** 魔狱血刹 65s 血域期间背后悬浮的高清巨剑（按 casterId） */
  private readonly moyuSwords = new Map<number, Phaser.GameObjects.Image>();
  /** 魔狱血刹一段身后同步悬浮的经典血红「殺」字印记（按 casterId） */
  private readonly moyuShaSeals = new Map<number, Phaser.GameObjects.Image>();
  /** 魔狱巨剑实时核心屏幕坐标（供任意技能命中时血气回流飞向巨剑） */
  private readonly moyuSwordPos = new Map<number, { x: number; y: number }>();
  /** 血气回流并发轻量节流时间戳（按 casterId 防高频技能群怪卡顿） */
  private readonly lastBloodReturnAt = new Map<number, number>();
  /** 全局震屏节流时间戳（至少间隔 320ms，防止屏幕连环晃动头晕） */
  private lastShakeAt = -9999;
  /** 高频命中火花轻量节流（防止 1 秒 15 段 × 10 怪同时堆叠过多对象导致掉帧） */
  private lastHitFxAt = -9999;
  private hitFxBurstCount = 0;
  /** 防漏帧一次性触发锁：确保大吸终结斩（frame >= 260）与魔煞血陨砸地爆裂（frame >= 8）绝不因补帧跳过 */
  private daxiSlashed = false;
  private xueyunTriggered = false;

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

    const mul = opts.targetScale ?? 1.06;
    const runTween = (): void => {
      if (!img.scene) return;
      const cfg: Phaser.Types.Tweens.TweenBuilderConfig = {
        targets: img,
        alpha: opts.targetAlpha ?? 0,
        scaleX: opts.targetScaleX ?? sx * mul,
        scaleY: opts.targetScaleY ?? sy * mul,
        x: img.x + (opts.dx ?? 0),
        y: img.y + (opts.dy ?? 0),
        duration: opts.durationMs ?? 190,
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

  /** 使用 1:1 复刻端游的狂战士高清 PNG 特效贴图（裂地大坑 / 尖刺血气 / 岩浆喷流 / 碎岩 / 灭魂黑墨白浪） */
  private spawnHd(name: BerserkerHdFxName, x: number, screenY: number, depth: number, opts: ImageOpts = {}): Phaser.GameObjects.Image | null {
    return this.spawnKey(bzHdFxKey(name), x, screenY, depth, opts);
  }

  /** 端游崩山裂地斩 / 魔狱二段：立体焦黑龟裂岩浆大坑（1:1 还原附图一，替代旧版简陋折线） */
  private spawnLavaCrater(x: number, y: number, radius: number, holdMs: number, fadeMs = 420): void {
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) - 0.35;
    const scale = Math.max(0.42, (radius * 2.08) / 540);
    const spawned = this.spawnHd('bz_crater_lava', x, ground + 6, depth, {
      alpha: 1,
      scaleX: scale * 0.42,
      scaleY: scale * 0.38,
      targetScaleX: scale,
      targetScaleY: scale,
      targetAlpha: 1,
      durationMs: 90,
      ease: 'Cubic.easeOut',
    });
    if (spawned) {
      // 90ms 炸开定型后持续留在地面，直到 holdMs 结束再柔和淡出
      this.after(90, () => {
        if (!spawned.scene) return;
        this.spawnHd('bz_crater_lava', x, ground + 6, depth, {
          alpha: 1,
          scaleX: scale,
          scaleY: scale,
          targetScaleX: scale * 1.02,
          targetScaleY: scale * 1.02,
          holdMs,
          durationMs: fadeMs,
        });
      });
    } else {
      this.spawnGroundCrackAndRing(x, y, radius, holdMs + fadeMs, true);
    }
  }

  /** 端游崩山裂地斩 / 魔狱二段：焦黑炽红立体火山碎岩块抛物线四溅翻飞（1:1 还原附图一） */
  private spawnFlyingLavaRocks(cx: number, y: number, radius: number, count: number): void {
    const rockNames: readonly BerserkerHdFxName[] = ['bz_lava_rock_0', 'bz_lava_rock_1', 'bz_lava_rock_2', 'bz_lava_rock_3'];
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 3.6;
    const capped = Math.min(16, count);
    for (let i = 0; i < capped; i++) {
      const key = bzHdFxKey(rockNames[i % rockNames.length]!);
      if (!this.scene.textures.exists(key)) continue;
      const spreadAngle = ((i + 0.5) / capped) * Math.PI * 2 + (i % 2) * 0.18;
      const startX = cx + Math.cos(spreadAngle) * (radius * 0.22);
      const startY = ground + Math.sin(spreadAngle) * (radius * 0.1);
      const landX = cx + Math.cos(spreadAngle) * (radius * (0.48 + (i % 4) * 0.14));
      const landY = ground + Math.sin(spreadAngle) * (radius * 0.24) + ((i % 3) - 1) * 6;
      const peakH = 52 + (i % 5) * 26;
      const sc = 0.26 + (i % 4) * 0.08;
      const spinDir = i % 2 === 0 ? 1 : -1;

      const rock = this.track(this.scene.add.image(startX, startY, key))
        .setDepth(depth + (landY > ground ? 0.4 : -0.4))
        .setScale(sc)
        .setAngle((i * 47) % 360)
        .setAlpha(1);
      const prog = { t: 0 };
      const flightMs = 340 + (i % 4) * 75;
      this.scene.tweens.add({
        targets: prog,
        t: 1,
        duration: flightMs,
        ease: 'Linear',
        onUpdate: () => {
          if (!rock.scene) return;
          const u = prog.t;
          rock.x = startX + (landX - startX) * u;
          rock.y = startY + (landY - startY) * u - 4 * peakH * u * (1 - u);
          rock.angle += spinDir * 7;
        },
        onComplete: () => {
          if (!rock.scene) return;
          // 落地后在裂坑旁短暂停留再淡出，还原碎石散落地面质感
          this.scene.tweens.add({
            targets: rock,
            alpha: 0,
            delay: 420 + (i % 3) * 120,
            duration: 280,
            onComplete: () => this.dispose(rock),
          });
        },
      });
    }
  }

  /** 端游崩山裂地斩 / 魔狱二段：狂暴锐利暗红岩浆喷发焰流（替代圆钝柱子） */
  private spawnMagmaEruption(x: number, y: number, scaleX: number, scaleY: number, durationMs = 240, flipX = false): void {
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 2.2;
    if (!this.scene.textures.exists(bzHdFxKey('bz_magma_eruption'))) {
      this.spawnBloodPillar(x, y, 52 * scaleX, 200 * scaleY, durationMs, true);
      return;
    }
    this.spawnHd('bz_magma_eruption', x, ground + 10, depth, {
      originY: 0.92,
      flipX,
      alpha: 1,
      scaleX: scaleX * 0.72,
      scaleY: scaleY * 0.24,
      targetScaleX: scaleX * 1.08,
      targetScaleY: scaleY * 1.06,
      holdMs: Math.round(durationMs * 0.34),
      durationMs: Math.round(durationMs * 0.66),
      ease: 'Cubic.easeOut',
    });
  }

  /** 端游血气爆发：1:1 复刻通天尖刺猩红血焰火山柱 */
  private spawnBloodGeyser(x: number, y: number, scaleX: number, scaleY: number, durationMs = 240, flipX = false): void {
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 2.2;
    if (!this.scene.textures.exists(bzHdFxKey('bz_blood_geyser'))) {
      this.spawnBloodPillar(x, y, 64 * scaleX, 240 * scaleY, durationMs, false);
      return;
    }
    this.spawnHd('bz_blood_geyser', x, ground + 14, depth, {
      originY: 0.89,
      flipX,
      alpha: 1,
      scaleX: scaleX * 0.82,
      scaleY: scaleY * 0.32,
      targetScaleX: scaleX * 1.06,
      targetScaleY: scaleY * 1.08,
      holdMs: Math.round(durationMs * 0.38),
      durationMs: Math.round(durationMs * 0.62),
      ease: 'Cubic.easeOut',
    });
  }

  /** 端游怒气爆发：环形多簇尖刺猩红血焰炸裂 */
  private spawnNuqiBurst(x: number, y: number, scaleX: number, scaleY: number, durationMs = 200, flipX = false): void {
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 2.0;
    if (!this.scene.textures.exists(bzHdFxKey('bz_nuqi_burst'))) {
      this.spawnBloodPillar(x, y, 56 * scaleX, 180 * scaleY, durationMs, false);
      return;
    }
    this.spawnHd('bz_nuqi_burst', x, ground + 12, depth, {
      originY: 0.85,
      flipX,
      alpha: 1,
      scaleX: scaleX * 0.72,
      scaleY: scaleY * 0.28,
      targetScaleX: scaleX * 1.08,
      targetScaleY: scaleY * 1.06,
      holdMs: Math.round(durationMs * 0.34),
      durationMs: Math.round(durationMs * 0.66),
      ease: 'Cubic.easeOut',
    });
  }

  /** 克制型防晕震屏（受游戏设置「屏幕抖动」总开关控制，默认关闭；开启后 320ms 节流微震） */
  shake(tier: BloodShakeTier, _crit = false): void {
    if (!isScreenShakeEnabled()) return;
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

  /** 地面浓烈血环冲击波（纯 GPU 缩放，已彻底移除旧版红面条裂纹线） */
  private spawnGroundCrackAndRing(x: number, y: number, radius: number, durationMs = 420, lava = false): void {
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) - 0.3;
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

  /**
   * 挥刀后带残影系统（彻底取代旧版胖月牙 / 扇形冲击波）：
   * - 原地留痕，顺挥剑角度拉出一道极锐利的鲜血刀锋丝带；
   * - 在挥刀扫过的反方向上，错位滞留 2~4 道逐层变暗/变细/渐隐的残影刀痕，
   *   还原端游狂战士高攻速猛挥巨剑的利落拖影感，绝不向身前推送蠢重扇面！
   */
  private spawnBladeAfterimage(x: number, sy: number, depth: number, facing: 1 | -1, opts: BladeTrailOpts): void {
    const ghostCount = opts.ghostCount ?? 3;
    const thick = opts.thickScale ?? 1;
    const holdMs = opts.holdMs ?? 45;
    const durationMs = opts.durationMs ?? 175;
    const mainAngle = facing === 1 ? opts.angleDeg : -opts.angleDeg;

    // 1) 主挥刀锋线（锐利窄长、原地微震收束，不往前飞成冲击波）
    this.spawnKey(TEX.bladeStreak, x, sy, depth + 0.25, {
      flipX: facing === -1,
      angle: mainAngle,
      alpha: 0.98,
      scaleX: opts.lenScale * 0.88,
      scaleY: thick * 1.05,
      targetScaleX: opts.lenScale * 1.06,
      targetScaleY: thick * 0.22,
      dx: facing * 6,
      holdMs,
      durationMs,
      ease: 'Quad.easeOut',
    });

    // 2) 错位滞留残影刀痕（沿着刚才刀刃扫过的反角度逐步回拖渐隐）
    for (let i = 1; i <= ghostCount; i++) {
      const ratio = i / ghostCount;
      const ghostAngleDeg = opts.angleDeg + opts.sweepFromOffsetDeg * ratio;
      const gAngle = facing === 1 ? ghostAngleDeg : -ghostAngleDeg;
      const rad = (ghostAngleDeg * Math.PI) / 180;
      // 残影相对于主刀锋略微退后并按挥剑法线偏移，形成清晰的扇摆运动残影而不是叠成一根死线
      const offX = -facing * (i * 5 + Math.abs(Math.sin(rad)) * i * 4);
      const offY = (opts.sweepFromOffsetDeg >= 0 ? 1 : -1) * i * 6.5;
      const alpha = Math.max(0.24, 0.78 - ratio * 0.44);
      const len = opts.lenScale * (0.96 - ratio * 0.14);
      const gThick = thick * (0.92 - ratio * 0.26);

      this.after(i * 18, () => {
        this.spawnKey(TEX.bladeGhost, x + offX, sy + offY, depth + 0.2 - i * 0.05, {
          flipX: facing === -1,
          angle: gAngle,
          alpha,
          scaleX: len,
          scaleY: gThick,
          targetScaleX: len * 0.92,
          targetScaleY: gThick * 0.16,
          tint: i === ghostCount ? 0x6c0a12 : undefined,
          holdMs: Math.max(20, holdMs - i * 8),
          durationMs: durationMs + i * 45,
          ease: 'Cubic.easeOut',
        });
      });
    }
  }

  /** 疾刺直线枪芒残影（普攻三式 / 血剑前刺：锐利穿透 + 两道滞后拖影，无扇形波） */
  private spawnThrustAfterimage(x: number, sy: number, depth: number, facing: 1 | -1, lenScale: number, thickScale = 1): void {
    this.spawnKey(TEX.thrustLance, x, sy, depth + 0.25, {
      flipX: facing === -1,
      alpha: 1,
      scaleX: lenScale * 0.85,
      scaleY: thickScale * 1.05,
      targetScaleX: lenScale * 1.12,
      targetScaleY: thickScale * 0.18,
      dx: facing * 14,
      holdMs: 42,
      durationMs: 165,
      ease: 'Quad.easeOut',
    });
    for (let i = 1; i <= 2; i++) {
      this.after(i * 20, () => {
        this.spawnKey(TEX.bladeGhost, x - facing * (12 * i), sy + (i === 1 ? -4 : 5), depth + 0.15 - i * 0.04, {
          flipX: facing === -1,
          alpha: 0.72 - i * 0.2,
          scaleX: lenScale * (0.82 - i * 0.12),
          scaleY: thickScale * (0.72 - i * 0.18),
          targetScaleX: lenScale * 0.7,
          targetScaleY: 0.12,
          tint: i === 2 ? 0x6c0a12 : undefined,
          durationMs: 185 + i * 35,
          ease: 'Cubic.easeOut',
        });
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

  /** 怪物逐秒流血视觉特效（持续 5 秒、再次被击刷新；不弹干扰小数字，但在怪物身上喷出明显鲜红飙血丝与下落血滴） */
  playBleedTick(x: number, y: number, z: number): void {
    const sy = this.screenY(y, Math.max(0, z - 24));
    const depth = Math.round(y) + 4.8;
    // 1) 怪物身体中心炸开一圈小而醒目的纯血红受血光晕
    this.spawnKey(TEX.bloodReturnOrb, x, sy, depth, {
      alpha: 0.92,
      scale: 0.95,
      targetScale: 1.85,
      durationMs: 260,
    });
    // 2) 左右斜上喷射再下坠的 6 颗明显鲜红血滴（一眼看出每秒正在持续流血）
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const ox = side * (6 + (i % 3) * 6);
      const drop = this.track(this.scene.add.image(x + ox, sy - 4 + (i % 3) * 5, TEX.bloodDrop))
        .setDepth(depth + 0.1)
        .setScale(0.95 + (i % 3) * 0.28)
        .setAngle((i * 57) % 360)
        .setAlpha(1);
      const dx = side * (16 + (i % 3) * 14);
      const peakY = sy - 18 - (i % 3) * 10;
      const endY = sy + 26 + (i % 2) * 10;
      const startX = drop.x;
      const startY = drop.y;
      const prog = { t: 0 };
      this.scene.tweens.add({
        targets: prog,
        t: 1,
        duration: 340 + (i % 3) * 55,
        ease: 'Linear',
        onUpdate: () => {
          if (!drop.scene) return;
          const u = prog.t;
          drop.x = startX + dx * u;
          drop.y = startY + (endY - startY) * u - 4 * (startY - peakY) * u * (1 - u);
          drop.alpha = u < 0.72 ? 1 : (1 - u) / 0.28;
        },
        onComplete: () => this.dispose(drop),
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
        // 格挡：垂直利落剑锋架挡残光（不再使用胖扇形月牙）
        this.spawnKey(TEX.bladeStreak, x + facing * 28, sy - 18, depth, {
          angle: 88,
          scaleX: 0.36,
          scaleY: 0.82,
          targetScaleX: 0.42,
          targetScaleY: 0.22,
          alpha: 0.98,
          holdMs: 180,
          durationMs: 160,
        });
        this.spawnKey(TEX.ringBlood, x + facing * 12, ground, depth - 0.2, {
          alpha: 0.65,
          scale: 0.16,
          targetScale: 0.28,
          durationMs: 180,
        });
        break;
      }
      case 'bz_shihun_zhishou': {
        if (this.scene.textures.exists(bzHdFxKey('bz_grab_claw'))) {
          this.spawnHd('bz_grab_claw', x + facing * 48, sy - 10, depth + 0.25, {
            originX: facing === 1 ? 0.35 : 0.65,
            flipX: facing === -1,
            alpha: 1,
            scale: 0.48,
            targetScale: 0.6,
            dx: facing * 32,
            holdMs: 185,
            durationMs: 210,
          });
        } else {
          this.spawnFx('bloodhand', x + facing * 54, sy - 6, depth + 0.2, {
            flipX: facing === -1,
            alpha: 1,
            scale: 0.58,
            targetScale: 0.68,
            dx: facing * 28,
            holdMs: 180,
            durationMs: 220,
          });
        }
        this.spawnKey(TEX.ringBlood, x, ground, depth - 0.2, {
          alpha: 0.85,
          scale: 0.24,
          targetScale: 0.42,
          holdMs: 520,
          durationMs: 240,
        });
        break;
      }
      case 'bz_miehun_zhishou': {
        this.spawnFx('bloodhand', x + facing * 54, sy - 6, depth + 0.2, {
          flipX: facing === -1,
          alpha: 1,
          scale: 0.72,
          targetScale: 0.84,
          dx: facing * 28,
          holdMs: 260,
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
        this.daxiSlashed = false;
        // 1:1 复刻端游嗜魂封魔斩起手（00:01）：掌心凝聚高亮血红能量球 → 展开横向螺旋风洞
        const palmX = x + facing * 42;
        const palmY = sy - 14;
        this.spawnKey(TEX.bloodOrb, palmX, palmY, depth + 0.3, {
          alpha: 1,
          scale: 0.14,
          targetScale: 0.34,
          holdMs: 70,
          durationMs: 140,
        });
        this.spawnKey(TEX.bloodOrb, palmX, palmY, depth + 0.35, {
          alpha: 0.85,
          scale: 0.08,
          targetScale: 0.22,
          tint: BLOOD_CORE,
          blendAdd: true,
          durationMs: 160,
        });
        break;
      }
      case 'bz_xuejian': {
        // 1:1 复刻端游血气之刃起手：人物瞬闪血红气罩 + 水平凝结细长纯血红光剑直刺前方贯穿
        const bladeX = x + facing * 26;
        const bladeY = sy - 16;
        this.spawnFx('aura', x, ground, depth - 0.1, {
          originY: 0.88,
          alpha: 0.85,
          scale: 0.62,
          tint: BLOOD_CORE,
          durationMs: 170,
        });
        if (this.scene.textures.exists(bzHdFxKey('bz_xuejian_blade'))) {
          this.spawnHd('bz_xuejian_blade', bladeX, bladeY, depth + 0.35, {
            originX: facing === 1 ? 0.14 : 0.86,
            originY: 0.5,
            flipX: facing === -1,
            alpha: 1,
            scaleX: 0.35,
            scaleY: 0.72,
            targetScaleX: 0.78,
            targetScaleY: 0.86,
            dx: facing * 38,
            holdMs: 110,
            durationMs: 145,
            ease: 'Cubic.easeOut',
          });
        } else {
          this.spawnThrustAfterimage(x + facing * 48, sy - 4, depth + 0.2, facing, 0.85, 0.95);
        }
        this.spawnBloodDroplets(x + facing * 64, y, z + 16, facing, 5, 0.95);
        break;
      }
      case 'bz_yuxue_zhinu': {
        // 1:1 复刻浴血之怒 GIF 帧 1~6（纯血红配色）：瞬间压暗 + 血气聚拢 + 头顶沸腾血气泡蓄势
        this.playAwakenScreenDim(760, 0.48);
        this.spawnFx('aura', x, ground, depth + 0.1, {
          originY: 0.88,
          alpha: 0.96,
          scale: 0.78,
          tint: BLOOD_CORE,
          durationMs: 175,
        });
        for (let i = 0; i < 6; i++) {
          const ox = (i - 2.5) * 14;
          this.spawnKey(TEX.bloodReturnOrb, x + ox, sy - 42 - (i % 3) * 10, depth + 0.4, {
            alpha: 0.96,
            scale: 0.68 + (i % 2) * 0.25,
            targetScale: 1.05,
            dy: -16 - (i % 3) * 8,
            durationMs: 155,
          });
        }
        break;
      }
      case 'bz_moyu_xuesha': {
        this.playAwakenScreenDim(680, 0.48);
        this.spawnGroundCrackAndRing(x, y, 165, 460);
        this.spawnBloodGeyser(x, y, 0.72, 0.78, 360, facing === -1);
        this.shake(3);
        break;
      }
      case 'bz_mosha_xueyun': {
        this.xueyunTriggered = false;
        this.playAwakenScreenDim(1050, 0.34);
        // 落点血红法阵预警，预示巨型魔煞血陨轰然坠落
        const cx = x + facing * 240;
        this.spawnKey(TEX.ringBlood, cx, ground, depth - 0.12, {
          alpha: 0.9,
          scaleX: 0.25,
          scaleY: 0.16,
          targetScaleX: 1.05,
          targetScaleY: 0.66,
          durationMs: 240,
        });
        break;
      }
      case 'bz_xuemo_shitian': {
        this.playAwakenScreenDim(1950, 0.54);
        this.spawnKey(TEX.ringBlood, x, ground, depth - 0.15, {
          alpha: 0.95,
          scale: 0.28,
          targetScale: 0.88,
          durationMs: 220,
        });
        this.spawnBloodDroplets(x, y, 20, facing, 8, 1.4);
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

    // 1. 双刀普攻四式：挥刀后带多层刀锋残影（精准贴合 256×144 新图集巨剑刃高度，绝无扇形冲击波！）
    if (id === 'bz_basic_1' && frame === 4) {
      // 一式：右上→左下重劈斜斩 + 3 道角摆滞留残影
      this.spawnBladeAfterimage(x + facing * 48, sy - 20, depth, facing, {
        angleDeg: 18,
        sweepFromOffsetDeg: -42,
        lenScale: 0.6,
        thickScale: 0.92,
        ghostCount: 3,
      });
      this.spawnBloodDroplets(x + facing * 56, y, z + 18, facing, 4, 0.75);
    } else if (id === 'bz_basic_2' && frame === 4) {
      // 二式：左下→右上反手撩斩 + 3 道反向拖尾残影
      this.spawnBladeAfterimage(x + facing * 48, sy - 16, depth, facing, {
        angleDeg: -22,
        sweepFromOffsetDeg: 44,
        lenScale: 0.62,
        thickScale: 0.95,
        ghostCount: 3,
      });
      this.spawnBloodDroplets(x + facing * 56, y, z + 20, facing, 4, 0.8);
    } else if (id === 'bz_basic_3' && frame === 5) {
      // 三式：疾速水平直刺残影枪芒（贴合 [3,1] 水平弓步刺剑，不发扇形波）
      this.spawnThrustAfterimage(x + facing * 66, sy - 19, depth, facing, 0.68, 0.96);
      this.spawnBloodDroplets(x + facing * 74, y, z + 18, facing, 5, 0.9);
    } else if (id === 'bz_basic_4' && frame === 7) {
      // 四式：大开大合转腰平扫重斩 + 4 道宽幅错位黑红残影 + 蹬地血尘（不扔扇面冲击波！）
      this.spawnBladeAfterimage(x + facing * 60, sy - 20, depth + 0.1, facing, {
        angleDeg: -4,
        sweepFromOffsetDeg: -36,
        lenScale: 0.86,
        thickScale: 1.25,
        ghostCount: 4,
        holdMs: 65,
        durationMs: 220,
      });
      this.spawnKey(TEX.dustBlood, x - facing * 10, ground, depth - 0.2, {
        flipX: facing === -1,
        alpha: 0.72,
        scale: 0.72,
        dx: -facing * 16,
        durationMs: 210,
      });
      this.spawnBloodDroplets(x + facing * 76, y, z + 18, facing, 7, 1.15);
    }

    // 2. 后跳落地稳身踩尘（提速 1/4 后第 23 帧落地）+ 上挑（Z）垂直锐利斜挑刀锋残影
    if (id === 'bz_backstep' && frame === 23) {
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
      this.spawnBladeAfterimage(x + facing * 40, sy - 28, depth, facing, {
        angleDeg: -68,
        sweepFromOffsetDeg: 54,
        lenScale: 0.56,
        thickScale: 1.0,
        ghostCount: 3,
        holdMs: 55,
        durationMs: 185,
      });
      this.spawnBloodDroplets(x + facing * 48, y, z + 22, facing, 6, 0.9);
    }

    // 3. 三段斩（每段独立逐段冲刺，最多 3 次前冲：细长拉丝刀影 + 密集残影分身）
    if (id === 'bz_triple' && frame === 4) {
      this.spawnBladeAfterimage(x + facing * 34, sy - 18, depth, facing, {
        angleDeg: -8,
        sweepFromOffsetDeg: 28,
        lenScale: 0.74,
        thickScale: 0.96,
        ghostCount: 3,
        holdMs: 40,
        durationMs: 165,
      });
      this.spawnThrustAfterimage(x + facing * 40, sy - 16, depth - 0.05, facing, 0.6, 0.72);
      this.spawnBloodDroplets(x + facing * 46, y, 16, facing, 5, 1.0);
    }

    // 4. 银光落刃：垂直下刺刀锋残影 + 落地浓血冲击环
    if (id === 'bz_silver' && frame === 7) {
      this.spawnBladeAfterimage(x + facing * 22, sy - 16, depth + 0.1, facing, {
        angleDeg: 86,
        sweepFromOffsetDeg: -22,
        lenScale: 0.62,
        thickScale: 1.05,
        ghostCount: 2,
      });
      this.spawnNuqiBurst(x + facing * 24, y, 0.56, 0.56, 220, facing === -1);
      this.spawnGroundCrackAndRing(x + facing * 24, y, 110, 340);
      this.shake(2);
    }

    // 5. 崩山击：下砸刀影残痕 + 落地龟裂岩浆坑 + 碎石飞溅 + 猩红血棘炸裂（彻底替换旧版稀饭红柱）
    if (id === 'bz_bengshan' && frame === 10) {
      const cx = x + facing * 34;
      this.spawnBladeAfterimage(x + facing * 18, sy - 18, depth + 0.2, facing, {
        angleDeg: 62,
        sweepFromOffsetDeg: -65,
        lenScale: 0.68,
        thickScale: 1.18,
        ghostCount: 3,
      });
      this.spawnLavaCrater(cx, y, 160, 420, 320);
      this.spawnFlyingLavaRocks(cx, y, 145, 7);
      this.spawnNuqiBurst(cx, y, 0.76, 0.72, 270, facing === -1);
      this.spawnBloodDroplets(cx, y, 0, facing, 8, 1.4);
      this.shake(3);
    }

    // 6. 十字斩：干净锐利的一竖一横血刃残影交错成十字 + 第 3 段宽幅重斩残影（零扇形波）
    if (id === 'bz_shizijian') {
      if (frame === 6) {
        this.spawnBladeAfterimage(x + facing * 48, sy - 22, depth, facing, {
          angleDeg: -78,
          sweepFromOffsetDeg: 40,
          lenScale: 0.56,
          thickScale: 0.96,
          ghostCount: 2,
          holdMs: 65,
        });
      } else if (frame === 12) {
        this.spawnBladeAfterimage(x + facing * 56, sy - 18, depth + 0.1, facing, {
          angleDeg: 0,
          sweepFromOffsetDeg: -32,
          lenScale: 0.66,
          thickScale: 1.0,
          ghostCount: 2,
          holdMs: 70,
        });
        this.spawnFx('crossx', x + facing * 58, sy - 18, depth + 0.25, {
          flipX: facing === -1,
          alpha: 1,
          scale: 0.56,
          targetScale: 0.72,
          tint: BLOOD_CORE,
          holdMs: 85,
          durationMs: 200,
        });
      } else if (frame === 18) {
        this.spawnBladeAfterimage(x + facing * 64, sy - 18, depth + 0.25, facing, {
          angleDeg: 4,
          sweepFromOffsetDeg: -42,
          lenScale: 0.94,
          thickScale: 1.28,
          ghostCount: 4,
          holdMs: 80,
          durationMs: 230,
        });
        this.spawnBloodDroplets(x + facing * 72, y, z + 18, facing, 7, 1.2);
      }
    }

    // 7. 噬魂之手（小抓头）：第 23 帧高清高压鲜血喷束（bz_shihun_jet）+ 飙血粒子群 + 尖刺血爆
    if (id === 'bz_shihun_zhishou' && frame === 23) {
      const nozzleX = x + facing * 38;
      const nozzleY = sy - 14;
      const bx = x + facing * 66;
      this.spawnGroundCrackAndRing(bx, y, 128, 340);
      this.spawnNuqiBurst(bx, y, 0.62, 0.68, 260, facing === -1);
      if (this.scene.textures.exists(bzHdFxKey('bz_shihun_jet'))) {
        // 主层：纯白高压爆口向右狂暴轰出鲜血暗红撕裂焰流
        this.spawnHd('bz_shihun_jet', nozzleX, nozzleY, depth + 0.38, {
          originX: facing === 1 ? 0.16 : 0.84,
          originY: 0.5,
          flipX: facing === -1,
          alpha: 1,
          scaleX: 0.45,
          scaleY: 0.56,
          targetScaleX: 0.96,
          targetScaleY: 0.82,
          dx: facing * 28,
          holdMs: 95,
          durationMs: 230,
          ease: 'Cubic.easeOut',
        });
        // 次层：错位翻转加亮高压鲜血余冲，强化炸裂冲击感
        this.after(55, () => {
          this.spawnHd('bz_shihun_jet', nozzleX + facing * 12, nozzleY - 2, depth + 0.42, {
            originX: facing === 1 ? 0.16 : 0.84,
            originY: 0.5,
            flipX: facing === -1,
            flipY: true,
            alpha: 0.86,
            scaleX: 0.58,
            scaleY: 0.52,
            targetScaleX: 1.06,
            targetScaleY: 0.72,
            dx: facing * 36,
            holdMs: 55,
            durationMs: 200,
          });
        });
      } else {
        this.spawnKey(TEX.bloodJet, x + facing * 42, sy - 10, depth + 0.35, {
          originX: facing === 1 ? 0.08 : 0.92,
          flipX: facing === -1,
          alpha: 1,
          scaleX: 0.48,
          scaleY: 0.85,
          targetScaleX: 1.15,
          targetScaleY: 1.08,
          dx: facing * 34,
          holdMs: 95,
          durationMs: 240,
        });
      }
      // 14 颗高速前喷血气颗粒
      for (let i = 0; i < 14; i++) {
        const py = sy - 12 + ((i % 5) - 2) * 9;
        const dist = 70 + (i % 4) * 32;
        this.spawnKey(TEX.bloodDrop, x + facing * 36, py, depth + 0.45, {
          alpha: 1,
          scale: 0.95 + (i % 3) * 0.28,
          targetScale: 0.3,
          dx: facing * dist,
          dy: ((i % 3) - 1) * 18,
          durationMs: 210 + (i % 4) * 40,
        });
      }
      this.shake(3);
    }

    // 7b. 灭魂之手（60EX）：1:1 复刻端游截图——掌心竖直橙金冲击光盘 + 炽白爆心 + 持续 1.3 秒翻滚黑墨白浪爆焰喷流！
    if (id === 'bz_miehun_zhishou' && frame === 26) {
      const nozzleX = x + facing * 36;
      const nozzleY = sy - 16;
      this.shake(3);
      // 持续 1.3 秒（1300ms）共 16 波高频脉动喷涌（每 80ms 1 波，同屏轻量零卡顿）
      for (let wave = 0; wave < 16; wave++) {
        this.after(wave * 80, () => {
          const isFinal = wave === 15;
          const jitterY = ((wave % 3) - 1) * 3;
          // 1) 翻滚浓黑水墨撕裂束 + 乳白外气浪 + 根部炽橙火焰（原点精准对准左侧喷口 ox=86/480=0.18）
          this.spawnHd('bz_miehun_ink', nozzleX, nozzleY + jitterY, depth + 0.38, {
            originX: facing === 1 ? 0.18 : 0.82,
            originY: 0.5,
            flipX: facing === -1,
            flipY: wave % 2 === 1,
            alpha: 1,
            scaleX: isFinal ? 0.92 : 0.68 + (wave % 3) * 0.08,
            scaleY: isFinal ? 1.05 : 0.72 + (wave % 2) * 0.1,
            targetScaleX: isFinal ? 1.18 : 0.92,
            targetScaleY: isFinal ? 1.12 : 0.86,
            dx: facing * (isFinal ? 26 : 12),
            holdMs: 55,
            durationMs: isFinal ? 240 : 155,
          });
          // 2) 掌心竖直橙金冲击光盘 + 炽白爆心（紧贴喷口脉动闪烁）
          if (wave % 2 === 0 || isFinal) {
            this.spawnHd('bz_miehun_aura', nozzleX, nozzleY, depth + 0.45, {
              originX: 0.5,
              originY: 0.5,
              flipX: facing === -1,
              alpha: 0.96,
              scaleX: isFinal ? 0.84 : 0.66 + (wave % 4 === 0 ? 0.08 : 0),
              scaleY: isFinal ? 0.92 : 0.72 + (wave % 4 === 0 ? 0.08 : 0),
              targetScaleX: isFinal ? 1.08 : 0.78,
              targetScaleY: isFinal ? 1.06 : 0.82,
              holdMs: 85,
              durationMs: 140,
            });
          }
          // 3) 高速喷出的亮白与金橙爆发粒子加强速度感
          for (let p = 0; p < 2; p++) {
            this.spawnKey(TEX.soulParticle, nozzleX + facing * 18, nozzleY + (p === 0 ? -16 : 16), depth + 0.5, {
              alpha: 0.92,
              tint: p === 0 ? 0xffe48a : 0xffffff,
              scale: 0.55 + (wave % 3) * 0.18,
              targetScale: 0.18,
              dx: facing * (150 + ((wave * 29 + p * 47) % 120)),
              dy: (p === 0 ? -1 : 1) * (18 + (wave % 4) * 14),
              durationMs: 190 + p * 45,
            });
          }
          if (isFinal) this.shake(4);
        });
      }
    }

    // 8. 怒气爆发（F）：1:1 复刻端游地面几何符文血红法阵 + 0.75 秒 9 波狂暴放射血焰炸裂（高度增加 0.8 倍 = ×1.8，彻底去除地面红面条）
    if (id === 'bz_nuqi' && frame === 6) {
      this.spawnKey(TEX.nuqiCircle, x, ground + 2, Math.round(y) - 0.28, {
        alpha: 0.96,
        scale: 0.42,
        targetScale: 1.15,
        holdMs: 620,
        durationMs: 260,
        ease: 'Cubic.easeOut',
      });
      this.spawnGroundCrackAndRing(x, y, 225, 760);
      this.shake(3);
      // 0.75 秒内 9 波高速脉冲炸开（每 80ms 1 波）：高度 ×1.8，宽幅环形血棘 + 中心冲天血刺交替炸裂
      for (let i = 0; i < 9; i++) {
        this.after(i * 80, () => {
          const isFinal = i === 8;
          const jitterX = ((i % 3) - 1) * 14;
          const jitterY = (i % 2 === 0 ? 1 : -1) * 6;
          this.spawnNuqiBurst(
            x + jitterX,
            y + jitterY,
            isFinal ? 1.18 : 0.9 + (i % 3) * 0.08,
            (isFinal ? 1.14 : 0.78 + (i % 2) * 0.12) * 1.8,
            isFinal ? 290 : 185,
            i % 2 === 1,
          );
          if (i % 3 === 1 || isFinal) {
            this.spawnBloodGeyser(x - jitterX * 0.5, y, 0.58, (isFinal ? 0.88 : 0.68) * 1.8, 190, i % 2 === 0);
          }
          if (i % 3 === 0) {
            this.spawnBloodDroplets(x, y, 20, i % 2 === 0 ? 1 : -1, 5, 1.35);
          }
        });
      }
    }

    // 9. 血气爆发（G，大怒气）：1:1 完美还原端游附图二——通天密集尖刺猩红血柱持续 5 秒每秒 6 次狂啸喷涌（高度增加 0.8 倍 = ×1.8，彻底去除地面红面条）
    if (id === 'bz_xueqi_baofa' && frame === 8) {
      this.spawnGroundCrackAndRing(x, y, 255, 5150);
      this.shake(3);
      // 5 秒内每秒 6 次脉冲（每 166ms × 30 波）：高度 ×1.8 巍峨通天尖刺血柱主峰 + 底部炸裂血棘环高频共振
      for (let wave = 0; wave < 30; wave++) {
        this.after(wave * 166, () => {
          const isFinal = wave === 29;
          const swayX = ((wave % 3) - 1) * 8;
          // 1:1 端游核心通天尖刺血柱（高度 ×1.8 直冲画面顶部）
          this.spawnBloodGeyser(
            x + swayX,
            y,
            isFinal ? 1.38 : 1.02 + (wave % 3) * 0.06,
            (isFinal ? 1.42 : 0.98 + (wave % 2) * 0.12) * 1.8,
            isFinal ? 420 : 255,
            wave % 2 === 1,
          );
          // 每 3 波在底座叠加一圈向外炸开的尖刺怒气血焰增强底部冲击感
          if (wave % 3 === 0 || isFinal) {
            this.spawnNuqiBurst(x - swayX, y + 4, isFinal ? 1.28 : 0.94, (isFinal ? 0.95 : 0.66) * 1.5, 260, wave % 2 === 0);
          }
          if (wave % 6 === 0) {
            this.spawnKey(TEX.ringBlood, x, ground, Math.round(y) - 0.25, {
              alpha: 0.9,
              scale: 0.45,
              targetScale: 1.18,
              durationMs: 260,
            });
          }
          if (isFinal) {
            this.spawnFlyingLavaRocks(x, y, 185, 8);
            this.shake(4);
          }
        });
      }
    }

    // 10. 嗜魂封魔斩（大吸）：1:1 复刻端游横向圆锥多层螺旋吸入风洞 + 掌心暗血球 → 第 260 帧端游霸气血红上挑斩击
    if (id === 'bz_daxi') {
      if (frame >= 10 && frame < 260 && frame % 14 === 10) {
        const palmX = x + facing * 42;
        const palmY = sy - 16;
        const stepIdx = Math.floor((frame - 10) / 14);
        if (this.scene.textures.exists(bzHdFxKey('bz_daxi_vortex'))) {
          this.spawnHd('bz_daxi_vortex', palmX, palmY, depth + 0.22, {
            originX: facing === 1 ? 0.17 : 0.83,
            originY: 0.5,
            flipX: facing === -1,
            flipY: stepIdx % 2 === 1,
            alpha: 0.96,
            scaleX: 0.88 + (stepIdx % 3) * 0.06,
            scaleY: 0.84 + (stepIdx % 2) * 0.1,
            targetScaleX: 0.72,
            targetScaleY: 0.76,
            dx: -facing * 10,
            holdMs: 90,
            durationMs: 185,
          });
        } else {
          this.spawnKey(TEX.vortexBlood, x + facing * 96, sy - 8, depth + 0.1, {
            alpha: 0.9,
            scaleX: 0.92,
            scaleY: 1.02,
            angle: (frame * 12) % 360,
            targetAngle: ((frame * 12) % 360) + facing * 190,
            durationMs: 320,
          });
        }
      } else if (frame >= 260 && !this.daxiSlashed) {
        this.daxiSlashed = true;
        // 1:1 复刻端游嗜魂封魔斩终结巨斩：掌心聚气瞬爆 + 覆盖前方 300px 全区域的巨型纯血红厚涂斩月巨刃 + 横扫血浪与高密斩风火星！
        const slashX = x + facing * 124;
        const slashY = sy - 24;
        const cam = this.scene.cameras?.main;
        if (cam) {
          const flash = this.track(this.scene.add.rectangle(cam.width / 2, cam.height / 2, cam.width + 64, cam.height + 64, 0xffe8e0, 0.22))
            .setScrollFactor(0)
            .setDepth(SCREEN_FLASH_DEPTH);
          this.scene.tweens.add({
            targets: flash,
            alpha: 0,
            duration: 130,
            ease: 'Cubic.easeOut',
            onComplete: () => this.dispose(flash),
          });
        }
        // 主层：超清巨型血月重斩（bz_daxi_slash 860x720）由下至上狂暴挥斩劈开全屏！
        if (this.scene.textures.exists(bzHdFxKey('bz_daxi_slash'))) {
          this.spawnHd('bz_daxi_slash', slashX, slashY, depth + 0.55, {
            originX: facing === 1 ? 0.34 : 0.66,
            originY: 0.54,
            flipX: facing === -1,
            alpha: 1,
            scaleX: 0.42,
            scaleY: 0.52,
            targetScaleX: 0.68,
            targetScaleY: 0.72,
            angle: facing * 24,
            targetAngle: facing * -18,
            dx: facing * 46,
            holdMs: 115,
            durationMs: 240,
            ease: 'Cubic.easeOut',
          });
          // 炽亮加亮残影刃锋：瞬间强化一刀劈裂空间的凌厉斩击感
          this.spawnHd('bz_daxi_slash', slashX + facing * 14, slashY - 6, depth + 0.62, {
            originX: facing === 1 ? 0.34 : 0.66,
            originY: 0.54,
            flipX: facing === -1,
            alpha: 0.78,
            scaleX: 0.46,
            scaleY: 0.56,
            targetScaleX: 0.76,
            targetScaleY: 0.80,
            angle: facing * 16,
            targetAngle: facing * -24,
            dx: facing * 64,
            blendAdd: true,
            holdMs: 65,
            durationMs: 190,
            ease: 'Cubic.easeOut',
          });
        } else {
          this.spawnBladeAfterimage(slashX, slashY, depth + 0.5, facing, {
            angleDeg: -52,
            sweepFromOffsetDeg: 72,
            lenScale: 1.55,
            thickScale: 1.85,
            ghostCount: 5,
            holdMs: 110,
            durationMs: 260,
          });
        }
        // 刀锋前方血焰冲击爆破 + 贴地横扫气浪
        if (this.scene.textures.exists(bzHdFxKey('bz_xuejian_boom'))) {
          this.spawnHd('bz_xuejian_boom', x + facing * 165, sy - 20, depth + 0.42, {
            flipX: facing === -1,
            alpha: 0.94,
            scale: 0.62,
            targetScale: 1.08,
            dx: facing * 34,
            holdMs: 65,
            durationMs: 260,
          });
        }
        if (this.scene.textures.exists(bzHdFxKey('bz_nuke_wave'))) {
          this.spawnHd('bz_nuke_wave', x + facing * 140, ground + 6, depth + 0.38, {
            flipX: facing === -1,
            alpha: 0.85,
            scaleX: 0.24,
            scaleY: 0.22,
            targetScaleX: 0.62,
            targetScaleY: 0.40,
            dx: facing * 55,
            holdMs: 50,
            durationMs: 230,
          });
        }
        // 14 颗高速沿斩向爆射的米白/血红斩风火星
        for (let p = 0; p < 14; p++) {
          const spreadY = ((p % 7) - 3) * 34;
          const distX = 140 + (p % 4) * 58;
          this.spawnKey(TEX.soulParticle, x + facing * 76, sy - 16 + spreadY * 0.45, depth + 0.66, {
            alpha: 1,
            tint: p % 2 === 0 ? 0xfff4d8 : 0xff2634,
            scale: 0.46 + (p % 3) * 0.16,
            targetScale: 0.1,
            dx: facing * distX,
            dy: spreadY - 40 - (p % 3) * 28,
            durationMs: 260 + (p % 3) * 70,
          });
        }
        this.spawnBloodDroplets(x + facing * 145, y, 22, facing, 14, 1.9);
        this.shake(4);
      }
    }

    // 11. 崩山裂地斩（H，大蹦）：1:1 还原端游附图一——把前方地面拍成焦黑龟裂岩浆大坑 + 碎岩四溅翻飞 + 1 秒 12 波炽红岩浆喷涌！
    if (id === 'bz_dabeng' && frame === 14) {
      const cx = x + facing * 140;
      this.spawnBladeAfterimage(x + facing * 34, sy - 16, depth + 0.2, facing, {
        angleDeg: 68,
        sweepFromOffsetDeg: -60,
        lenScale: 0.92,
        thickScale: 1.4,
        ghostCount: 3,
      });
      // 1) 超大立体龟裂焦黑岩浆大坑（半径 280px，覆盖整个拍击圆形区域）
      this.spawnLavaCrater(cx, y, 285, 1180, 450);
      // 2) 拍地瞬间 14 块焦黑烧红火山碎石向四周抛物线炸飞翻滚
      this.spawnFlyingLavaRocks(cx, y, 270, 14);
      this.spawnKey(TEX.ringLava, cx, ground, Math.round(y) - 0.22, {
        alpha: 0.95,
        scale: 0.45,
        targetScale: 1.52,
        durationMs: 320,
      });
      this.shake(4);
      // 3) 1 秒内 12 波狂暴暗红岩浆焰流冲天喷涌（彻底告别圆钝红柱！）
      const spots = [
        [0, -4, 0.95],
        [-130, 12, 0.78],
        [135, -10, 0.82],
        [-65, -16, 0.86],
        [75, 14, 0.84],
        [-180, 4, 0.72],
        [185, -6, 0.75],
      ] as const;
      for (let wave = 0; wave < 12; wave++) {
        this.after(wave * 80, () => {
          const a = spots[wave % spots.length]!;
          const b = spots[(wave + 3) % spots.length]!;
          this.spawnMagmaEruption(cx + a[0], y + a[1], a[2] * 0.92, a[2] * 0.98, 240, wave % 2 === 1);
          this.spawnMagmaEruption(cx + b[0], y + b[1], b[2] * 0.78, b[2] * 0.84, 220, wave % 2 === 0);
          if (wave === 5) {
            this.spawnFlyingLavaRocks(cx, y, 240, 6);
          }
        });
      }
    }

    // 12. 浴血之怒（E，75二觉）：1:1 复刻端游动态 GIF 三阶段结构（全纯正血红配色，范围再加大 50% 至 690px 半径！）
    //     ① 贴地全屏椭圆放射血红大光环瞬间爆扩；② 中心紧实血焰爆团 + 喷溅血浪舌炸开；③ 满屏血雾与密集血红火星漫天弥散！
    if (id === 'bz_yuxue_zhinu' && frame === 10) {
      // ① 贴地全屏级放射大光环（范围加大 50%，严格对齐 690px 判定半径）
      if (this.scene.textures.exists(bzHdFxKey('bz_yuxue_ring'))) {
        this.spawnHd('bz_yuxue_ring', x, ground + 4, Math.round(y) - 0.12, {
          alpha: 1,
          scaleX: 0.56,
          scaleY: 0.56,
          targetScaleX: 2.35,
          targetScaleY: 2.2,
          holdMs: 120,
          durationMs: 260,
          ease: 'Cubic.easeOut',
        });
        this.after(65, () => {
          this.spawnHd('bz_yuxue_ring', x, ground + 4, Math.round(y) - 0.1, {
            flipX: true,
            alpha: 0.88,
            scaleX: 1.25,
            scaleY: 1.2,
            targetScaleX: 2.55,
            targetScaleY: 2.32,
            holdMs: 60,
            durationMs: 230,
          });
        });
      } else {
        this.spawnGroundCrackAndRing(x, y, 690, 760);
      }

      // ② 中心骤然升腾的巨型纯血红血焰大爆团 + 四射液态血舌（同步放大 50%）
      if (this.scene.textures.exists(bzHdFxKey('bz_yuxue_blast'))) {
        this.spawnHd('bz_yuxue_blast', x, sy - 34, depth + 0.55, {
          alpha: 1,
          scale: 0.65,
          targetScale: 2.12,
          holdMs: 110,
          durationMs: 295,
          ease: 'Cubic.easeOut',
        });
        this.after(75, () => {
          this.spawnHd('bz_yuxue_blast', x, sy - 40, depth + 0.6, {
            flipX: true,
            alpha: 0.92,
            scale: 1.22,
            targetScale: 2.32,
            holdMs: 75,
            durationMs: 300,
          });
        });
      } else {
        this.spawnKey(TEX.bloodOrb, x, sy - 30, depth + 0.5, {
          alpha: 1,
          scale: 0.68,
          targetScale: 3.1,
          holdMs: 140,
          durationMs: 420,
        });
      }

      // ③ 爆发后铺满全屏的浓烈血红爆雾 + 漫天飞散的血红火星粒子（同步放大 50%）
      this.after(120, () => {
        if (this.scene.textures.exists(bzHdFxKey('bz_yuxue_mist'))) {
          this.spawnHd('bz_yuxue_mist', x, sy - 28, depth + 0.5, {
            alpha: 0.94,
            scale: 1.28,
            targetScale: 2.42,
            holdMs: 145,
            durationMs: 480,
            ease: 'Quad.easeOut',
          });
          this.spawnHd('bz_yuxue_mist', x, sy - 20, depth + 0.48, {
            flipX: true,
            flipY: true,
            alpha: 0.78,
            scale: 1.56,
            targetScale: 2.65,
            holdMs: 125,
            durationMs: 540,
            ease: 'Quad.easeOut',
          });
        }
      });

      this.spawnBloodDroplets(x, y, 24, 1, 10, 3.2);
      this.spawnBloodDroplets(x, y, 24, -1, 10, 3.2);
      this.shake(4);
    }

    // 13. 魔煞血陨（T，80二觉）：高清巨型龟裂暗红血陨球轰然坠落前方 240px → 剧烈脉动压制 + 三段递进毁灭大陨爆！
    if (id === 'bz_mosha_xueyun' && frame >= 8 && !this.xueyunTriggered) {
      this.xueyunTriggered = true;
      const cx = x + facing * 240;
      const hasMeteor = this.scene.textures.exists(bzHdFxKey('bz_xueyun_meteor'));
      const hasBurst = this.scene.textures.exists(bzHdFxKey('bz_xueyun_burst'));

      // 阶段 A（0..240ms）：巨型龟裂暗血陨石 + 沸腾血红巨球光晕从高空 330px 旋转俯冲压顶砸地
      if (hasMeteor) {
        // 外层沸腾暗红巨型血球光晕（还原 90 端魔煞血陨悬顶巨球压迫感）
        this.spawnKey(TEX.bloodOrb, cx - facing * 130, this.screenY(y, 330), depth + 0.5, {
          alpha: 0.78,
          scale: 0.56,
          targetScale: 1.06,
          dx: facing * 130,
          dy: 266,
          durationMs: 245,
          ease: 'Quad.easeIn',
        });
        this.spawnHd('bz_xueyun_meteor', cx - facing * 130, this.screenY(y, 330), depth + 0.56, {
          alpha: 1,
          scale: 0.5,
          targetScale: 0.92,
          angle: 0,
          targetAngle: facing * 190,
          dx: facing * 130,
          dy: 264,
          durationMs: 245,
          ease: 'Quad.easeIn',
        });
      } else {
        this.spawnKey(TEX.bloodOrb, cx - facing * 120, this.screenY(y, 260), depth + 0.45, {
          alpha: 1,
          scale: 0.72,
          targetScale: 1.24,
          dx: facing * 120,
          dy: 220,
          durationMs: 245,
          ease: 'Quad.easeIn',
        });
      }
      // 陨落沿途 4 波血焰流星尾迹与火星
      for (let t = 0; t < 4; t++) {
        this.after(t * 50, () => {
          const frac = (t + 1) / 4;
          const tx = cx - facing * 140 * (1 - frac);
          const ty = this.screenY(y, 320 * (1 - frac) + 40);
          this.spawnKey(TEX.soulParticle, tx, ty, depth + 0.5, {
            alpha: 0.95,
            tint: t % 2 === 0 ? 0xff2836 : 0xfff2d6,
            scale: 0.65,
            targetScale: 0.14,
            dx: -facing * 45,
            dy: -55,
            durationMs: 220,
          });
        });
      }

      // 阶段 B（240ms 砸地瞬间）：巨大焦黑裂坑 + 燃烧碎石 + 血球嵌入坑心剧烈胀缩脉动压制
      this.after(240, () => {
        this.spawnLavaCrater(cx, y, 250, 1280, 420);
        this.spawnFlyingLavaRocks(cx, y, 230, 12);
        this.shake(3);
        if (hasMeteor) {
          // 砸地嵌入坑心的巨型血陨球 + 沸腾外晕：320ms 高压胀缩积蓄，上下呼应碎裂熔岩坑
          this.spawnKey(TEX.bloodOrb, cx, ground - 72, depth + 0.44, {
            alpha: 0.72,
            scale: 0.94,
            targetScale: 1.26,
            holdMs: 210,
            durationMs: 170,
            ease: 'Cubic.easeIn',
          });
          this.spawnHd('bz_xueyun_meteor', cx, ground - 70, depth + 0.49, {
            alpha: 1,
            scale: 0.84,
            targetScale: 1.12,
            angle: facing * 190,
            targetAngle: facing * 340,
            holdMs: 220,
            durationMs: 160,
            ease: 'Cubic.easeIn',
          });
        }
        if (this.scene.textures.exists(bzHdFxKey('bz_nuke_wave'))) {
          this.spawnHd('bz_nuke_wave', cx, ground + 10, depth + 0.36, {
            alpha: 0.9,
            scaleX: 0.34,
            scaleY: 0.28,
            targetScaleX: 0.72,
            targetScaleY: 0.46,
            holdMs: 55,
            durationMs: 240,
          });
        }
        for (let k = 0; k < 4; k++) {
          this.after(k * 75, () => {
            const ox = ((k % 3) - 1) * 64;
            this.spawnMagmaEruption(cx + ox, y + (k % 2 === 0 ? 12 : -12), 0.82, 0.92, 260, k % 2 === 1);
          });
        }
      });

      // 阶段 C（560ms / 770ms / 980ms）：三段递进毁灭血陨大爆（一段比一段更大更烈，终段屏闪+全幅冲击波+漫天火星血雾！）
      const burstSpecs: readonly { delay: number; s0: number; s1: number; wave0: number; wave1: number; rocks: number; sparks: number; shake: 2 | 3 | 4; flashAlpha: number }[] = [
        { delay: 560, s0: 0.44, s1: 0.78, wave0: 0.46, wave1: 0.80, rocks: 7, sparks: 8, shake: 3, flashAlpha: 0.14 },
        { delay: 770, s0: 0.56, s1: 0.98, wave0: 0.56, wave1: 0.96, rocks: 9, sparks: 11, shake: 3, flashAlpha: 0.20 },
        { delay: 980, s0: 0.72, s1: 1.22, wave0: 0.68, wave1: 1.14, rocks: 14, sparks: 16, shake: 4, flashAlpha: 0.32 },
      ];
      for (let stage = 0; stage < burstSpecs.length; stage++) {
        const cfg = burstSpecs[stage]!;
        this.after(cfg.delay, () => {
          const isFinal = stage === 2;
          const cam = this.scene.cameras?.main;
          if (cam) {
            const flash = this.track(this.scene.add.rectangle(cam.width / 2, cam.height / 2, cam.width + 64, cam.height + 64, 0xfff0dc, cfg.flashAlpha))
              .setScrollFactor(0)
              .setDepth(SCREEN_FLASH_DEPTH);
            this.scene.tweens.add({
              targets: flash,
              alpha: 0,
              duration: isFinal ? 190 : 120,
              ease: 'Cubic.easeOut',
              onComplete: () => this.dispose(flash),
            });
          }
          // 高清放射状毁灭血陨爆裂（bz_xueyun_burst 960x720）
          if (hasBurst) {
            this.spawnHd('bz_xueyun_burst', cx, ground + 24, depth + 0.52 + stage * 0.04, {
              originY: 0.74,
              flipX: stage % 2 === 1,
              alpha: 1,
              scaleX: cfg.s0,
              scaleY: cfg.s0 * 0.92,
              targetScaleX: cfg.s1,
              targetScaleY: cfg.s1 * 1.04,
              holdMs: isFinal ? 130 : 85,
              durationMs: isFinal ? 360 : 250,
              ease: 'Cubic.easeOut',
            });
          }
          // 爆心炽亮闪爆球 + 贴地血红冲击波
          if (this.scene.textures.exists(bzHdFxKey('bz_yuxue_blast'))) {
            this.spawnHd('bz_yuxue_blast', cx, ground - 36, depth + 0.58, {
              flipX: stage % 2 === 0,
              alpha: 0.94,
              scale: 0.36 + stage * 0.14,
              targetScale: 0.68 + stage * 0.22,
              holdMs: 70,
              durationMs: 240,
            });
          }
          if (this.scene.textures.exists(bzHdFxKey('bz_nuke_wave'))) {
            this.spawnHd('bz_nuke_wave', cx, ground + 12, depth + 0.46, {
              flipX: stage % 2 === 1,
              alpha: 0.95,
              scaleX: cfg.wave0,
              scaleY: cfg.wave0 * 0.66,
              targetScaleX: cfg.wave1,
              targetScaleY: cfg.wave1 * 0.62,
              holdMs: 70,
              durationMs: isFinal ? 340 : 250,
            });
          }
          // 高密放射状米白/血红爆射火星
          for (let p = 0; p < cfg.sparks; p++) {
            const ang = (p / cfg.sparks) * Math.PI * 2 + stage * 0.35;
            const dist = 140 + stage * 55 + ((p * 41) % 140);
            this.spawnKey(TEX.soulParticle, cx + Math.cos(ang) * 24, ground - 40 + Math.sin(ang) * 14, depth + 0.66, {
              alpha: 1,
              tint: p % 2 === 0 ? 0xfff4d8 : 0xff2432,
              scale: 0.46 + (p % 3) * 0.16,
              targetScale: 0.1,
              dx: Math.cos(ang) * dist,
              dy: Math.sin(ang) * dist * 0.42 - 90 - (p % 3) * 45,
              durationMs: 300 + (p % 3) * 80,
            });
          }
          this.spawnFlyingLavaRocks(cx, y, 220 + stage * 35, cfg.rocks);
          this.spawnBloodDroplets(cx, y, 28, stage % 2 === 0 ? 1 : -1, 10 + stage * 2, 2.2);
          this.shake(cfg.shake);
          if (isFinal && this.scene.textures.exists(bzHdFxKey('bz_yuxue_mist'))) {
            this.spawnHd('bz_yuxue_mist', cx, ground - 70, depth + 0.56, {
              alpha: 0.9,
              scale: 0.78,
              targetScale: 1.55,
              holdMs: 90,
              durationMs: 420,
            });
          }
        });
      }
    }

    // 14. 血魔·弑天（Y，85二觉）：化身 6 帧原版端游黑红血魔巨兽向前飞扑卷怪（frame 3..32，落地凝成血球立即引爆 1.5s 核爆！）
    if (id === 'bz_xuemo_shitian') {
      const xuemoFrames: readonly { f: number; tex: BerserkerHdFxName; liftY: number; scale: number; holdMs: number; fadeMs: number }[] = [
        { f: 3, tex: 'bz_xuemo_0', liftY: 54, scale: 0.46, holdMs: 80, fadeMs: 75 },
        { f: 8, tex: 'bz_xuemo_1', liftY: 66, scale: 0.56, holdMs: 85, fadeMs: 75 },
        { f: 14, tex: 'bz_xuemo_2', liftY: 62, scale: 0.62, holdMs: 90, fadeMs: 75 },
        { f: 20, tex: 'bz_xuemo_3', liftY: 46, scale: 0.58, holdMs: 85, fadeMs: 75 },
        { f: 26, tex: 'bz_xuemo_4', liftY: 32, scale: 0.54, holdMs: 80, fadeMs: 75 },
        { f: 30, tex: 'bz_xuemo_5', liftY: 18, scale: 0.52, holdMs: 75, fadeMs: 110 },
      ];
      for (const step of xuemoFrames) {
        if (frame === step.f) {
          const cx = x + facing * (step.tex === 'bz_xuemo_5' ? 42 : 24);
          const cy = ground - step.liftY;
          if (this.scene.textures.exists(bzHdFxKey(step.tex))) {
            this.spawnHd(step.tex, cx, cy, depth + 0.6, {
              flipX: facing === -1,
              alpha: 1,
              scale: step.scale,
              targetScale: step.scale * 1.06,
              dx: facing * (step.tex === 'bz_xuemo_5' ? 4 : 36),
              holdMs: step.holdMs,
              durationMs: step.fadeMs,
              ease: 'Linear',
            });
          }
          this.spawnBloodDroplets(cx, y, step.liftY * 0.5, facing, 6, 1.35);
          break;
        }
      }
    }
  }

  /**
   * 血魔·弑天（85 二觉）落地 1.5 秒四要素血红米白核爆交响（范围对齐浴血之怒 680px 半径）：
   * 1) 爆炸中心耀眼米白→血红半圆球体（bz_nuke_dome）；
   * 2) 顶部高耸沸腾巨型血红蘑菇云（bz_nuke_mushroom）；
   * 3) 环绕中腰的超宽锐利行星环带（bz_nuke_ring）；
   * 4) 底部贴地狂暴横扫全屏的地面冲击波（bz_nuke_wave）+ 碎岩与余波血雾！
   */
  playXuemoNuke(x: number, y: number, facing: 1 | -1): void {
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 3.8;
    const cam = this.scene.cameras?.main;

    // 0) 核爆引爆瞬间：全屏米白炽热闪光 + 焦黑裂坑 + 漫天碎石 + 震屏
    if (cam) {
      const flash = this.track(this.scene.add.rectangle(cam.width / 2, cam.height / 2, cam.width + 64, cam.height + 64, 0xfff4e0, 0.42))
        .setScrollFactor(0)
        .setDepth(SCREEN_FLASH_DEPTH);
      this.scene.tweens.add({
        targets: flash,
        alpha: 0,
        duration: 210,
        ease: 'Cubic.easeOut',
        onComplete: () => this.dispose(flash),
      });
    }
    this.spawnLavaCrater(x, y, 288, 1550, 520);
    this.spawnFlyingLavaRocks(x, y, 272, 16);
    this.shake(4);

    // 1) 爆炸中心半圆球体（720x480 超清版：高度降 1/3、宽度缩小 1/5（×0.8），紧凑厚实不溢出屏幕）
    const spawnDome = (scaleFrom: number, scaleTo: number, holdMs: number, fadeMs: number, flip = false) => {
      this.spawnHd('bz_nuke_dome', x, ground + 18, depth + 0.22, {
        originY: 0.9,
        flipX: flip,
        alpha: 0.95,
        scaleX: scaleFrom * 0.77,
        scaleY: scaleFrom * 0.64,
        targetScaleX: scaleTo * 0.80,
        targetScaleY: scaleTo * 0.66,
        holdMs,
        durationMs: fadeMs,
        ease: 'Cubic.easeOut',
      });
    };
    spawnDome(0.42, 0.96, 280, 260, false);
    this.after(340, () => spawnDome(0.76, 1.02, 360, 280, true));
    this.after(780, () => spawnDome(0.82, 1.08, 360, 320, false));
    this.after(1220, () => spawnDome(0.86, 1.14, 140, 340, true));

    // 2) 顶部高耸沸腾巨型蘑菇云（1024x720 超清版：宽度同步缩小 1/5（×0.8），置于圆球之上清晰可见）
    const spawnMushroom = (s0: number, s1: number, holdMs: number, fadeMs: number, flip = false) => {
      this.spawnHd('bz_nuke_mushroom', x, ground + 6, depth + 0.32, {
        originY: 0.94,
        flipX: flip,
        alpha: 0.96,
        scaleX: s0 * 0.69,
        scaleY: s0 * 0.68,
        targetScaleX: s1 * 0.86,
        targetScaleY: s1 * 0.88,
        holdMs,
        durationMs: fadeMs,
        ease: 'Cubic.easeOut',
      });
    };
    this.after(40, () => spawnMushroom(0.56, 0.88, 360, 300, false));
    this.after(440, () => spawnMushroom(0.76, 0.96, 380, 320, true));
    this.after(900, () => spawnMushroom(0.82, 1.04, 360, 360, false));

    // 3) 环绕中腰的超宽锐利「行星环带」（1280x260 超清版：宽度同步缩小 1/5（×0.8），依然利落宽出圆球外缘）
    const spawnPlanetRing = (sx0: number, sx1: number, holdMs: number, fadeMs: number, flip = false) => {
      this.spawnHd('bz_nuke_ring', x, ground - 205, depth + 0.46, {
        flipX: flip,
        alpha: 0.98,
        scaleX: sx0 * 0.8,
        scaleY: 0.36,
        targetScaleX: sx1 * 0.8,
        targetScaleY: 0.50,
        holdMs,
        durationMs: fadeMs,
        ease: 'Cubic.easeOut',
      });
    };
    this.after(70, () => spawnPlanetRing(0.78, 1.28, 280, 260, false));
    this.after(470, () => spawnPlanetRing(0.88, 1.36, 280, 280, true));
    this.after(880, () => spawnPlanetRing(0.94, 1.44, 280, 320, false));

    // 4) 底部贴地狂暴扩散的「地面冲击波」（1280x320 超清版：宽度同步缩小 1/5（×0.8），贴地强劲横扫）
    for (let w = 0; w < 5; w++) {
      this.after(w * 300, () => {
        const isFinal = w === 4;
        this.spawnHd('bz_nuke_wave', x, ground + 12, depth + 0.42, {
          flipX: w % 2 === 1,
          alpha: 0.96,
          scaleX: (isFinal ? 0.82 : 0.68) * 0.8,
          scaleY: isFinal ? 0.46 : 0.38,
          targetScaleX: (isFinal ? 1.44 : 1.28) * 0.8,
          targetScaleY: isFinal ? 0.68 : 0.58,
          holdMs: 85,
          durationMs: isFinal ? 380 : 290,
          ease: 'Cubic.easeOut',
        });
        // 每波同步向四周与斜上方喷射 8 颗高速动态米白/血红核爆火星粒子
        for (let p = 0; p < 8; p++) {
          const ang = ((p + (w % 2) * 0.5) / 8) * Math.PI * 2;
          const dist = (220 + ((w * 53 + p * 37) % 260)) * 0.8;
          this.spawnKey(TEX.soulParticle, x + Math.cos(ang) * 26, ground - 48 + Math.sin(ang) * 20, depth + 0.52, {
            alpha: 1,
            tint: p % 2 === 0 ? 0xfff4d8 : 0xff2634,
            scale: 0.48 + (p % 3) * 0.16,
            targetScale: 0.12,
            dx: Math.cos(ang) * dist,
            dy: Math.sin(ang) * dist * 0.42 - 90 - (p % 3) * 45,
            durationMs: 360 + (p % 3) * 80,
          });
        }
        if (w === 2 || isFinal) {
          this.spawnFlyingLavaRocks(x, y, 288, isFinal ? 12 : 7);
          this.shake(4);
        }
      });
    }

    // 5) 1.5 秒终结余波：浓郁血红爆雾与火星缓缓散逸（宽度同步缩紧 1/5）
    this.after(1320, () => {
      if (this.scene.textures.exists(bzHdFxKey('bz_yuxue_mist'))) {
        this.spawnHd('bz_yuxue_mist', x, ground - 90, depth + 0.5, {
          alpha: 0.9,
          scaleX: 1.15 * 0.8,
          scaleY: 1.15,
          targetScaleX: 2.35 * 0.8,
          targetScaleY: 2.15,
          holdMs: 120,
          durationMs: 460,
        });
      }
      this.spawnBloodDroplets(x, y, 32, facing, 10, 3.0);
      this.spawnBloodDroplets(x, y, 32, facing === 1 ? -1 : 1, 10, 3.0);
    });
  }

  /** 血气之刃（W）无条件必爆演出：1:1 复刻端游多芒星刺穿刺爆心 + 翻滚升腾的巨型纯血红血焰云团（无大崩裂地坑！） */
  playXuejianExplosion(x: number, y: number, facing: 1 | -1): void {
    const sy = this.screenY(y, 34);
    const depth = Math.round(y) + 3.4;
    if (this.scene.textures.exists(bzHdFxKey('bz_xuejian_boom'))) {
      // 主层：剑尖刺入处炸开刺眼多芒星刺闪光 + 前方冲天翻滚的浓烈纯血红爆炎团
      this.spawnHd('bz_xuejian_boom', x + facing * 16, sy - 10, depth + 0.35, {
        flipX: facing === -1,
        alpha: 1,
        scale: 0.48,
        targetScale: 1.12,
        dx: facing * 14,
        holdMs: 85,
        durationMs: 290,
        ease: 'Cubic.easeOut',
      });
      // 二次翻涌浓血爆焰余浪（增强爆炸层次与收尾血烟）
      this.after(70, () => {
        this.spawnHd('bz_xuejian_boom', x + facing * 28, sy - 16, depth + 0.3, {
          flipX: facing === -1,
          flipY: true,
          alpha: 0.85,
          scale: 0.72,
          targetScale: 1.26,
          dx: facing * 22,
          holdMs: 55,
          durationMs: 300,
        });
      });
    } else {
      this.spawnNuqiBurst(x, y, 0.92, 0.96, 320, facing === -1);
    }
    this.spawnKey(TEX.ringBlood, x, this.screenY(y, 0), Math.round(y) - 0.2, {
      alpha: 0.85,
      scale: 0.25,
      targetScale: 0.92,
      durationMs: 240,
    });
    this.spawnBloodDroplets(x, y, 16, facing, 10, 1.75);
    this.shake(4);
  }

  /** 魔狱血刹血域期间：1:1 复刻端游长弧线血气拖尾丝带（头珠 + 4 节渐缩亮尾以大弧线飞回身后巨剑核心） */
  playMoyuBloodReturn(casterId: number, targetX: number, targetY: number, targetZ: number): void {
    const swordPos = this.moyuSwordPos.get(casterId);
    if (!swordPos || !this.scene.sys?.isActive()) return;
    const now = this.scene.time?.now ?? 0;
    const last = this.lastBloodReturnAt.get(casterId) ?? -9999;
    if (now - last < 75) return;
    this.lastBloodReturnAt.set(casterId, now);

    const startSy = this.screenY(targetY, targetZ + 28);
    const depth = Math.round(targetY) + 5.2;
    // 2 道大弧线长尾血气（每道由头珠 + 3 节紧随渐缩光尾组成，还原端游满屏优雅弧线血气回流）
    for (let strand = 0; strand < 2; strand++) {
      const arcLift = strand === 0 ? 52 : -36;
      const sx0 = targetX + (strand === 0 ? 8 : -8);
      const sy0 = startSy + (strand === 0 ? -8 : 10);
      const flightMs = 310 + strand * 55;
      for (let seg = 0; seg < 4; seg++) {
        const isHead = seg === 0;
        const baseScale = isHead ? 0.95 : 0.72 - seg * 0.14;
        const baseAlpha = isHead ? 1 : 0.82 - seg * 0.16;
        this.after(seg * 26, () => {
          if (!this.scene.sys?.isActive()) return;
          const orb = this.track(this.scene.add.image(sx0, sy0, TEX.bloodReturnOrb))
            .setDepth(depth - seg * 0.02)
            .setScale(baseScale)
            .setAlpha(baseAlpha);
          const prog = { t: 0 };
          this.scene.tweens.add({
            targets: prog,
            t: 1,
            duration: flightMs,
            ease: 'Cubic.easeIn',
            onUpdate: () => {
              if (!orb.scene) return;
              const dest = this.moyuSwordPos.get(casterId) ?? swordPos;
              const u = prog.t;
              orb.x = sx0 + (dest.x - sx0) * u;
              orb.y = sy0 + (dest.y - sy0) * u - Math.sin(u * Math.PI) * arcLift;
              orb.setScale(baseScale * (1 - u * 0.42));
            },
            onComplete: () => {
              this.dispose(orb);
              if (strand === 0 && isHead) {
                const dest = this.moyuSwordPos.get(casterId);
                if (dest) {
                  this.spawnKey(TEX.bloodOrb, dest.x, dest.y, depth, {
                    alpha: 0.78,
                    scale: 0.08,
                    targetScale: 0.24,
                    blendAdd: true,
                    durationMs: 140,
                  });
                }
              }
            },
          });
        });
      }
    }
  }

  /**
   * 魔狱血刹二段脱手砸剑演出（1:1 复刻端游通天巨柱形态 + 纯血红未和谐配色）：
   * 高清巨剑垂直狠砸前方圆心 → 裂地岩浆大坑 + 巨岩掀飞 → 拔地而起贯穿整个屏幕的超粗【通天血红岩浆巨柱】
   * 持续 5 秒（每秒 10 次高频脉冲冲刷）+ 柱底向四周疯狂卷起的血红环形冲击气浪，同屏轻量零卡顿！
   */
  playMoyuFinisher(x: number, y: number, facing: 1 | -1): void {
    const ground = this.screenY(y, 0);
    const depth = Math.round(y) + 3.5;
    const swordTexKey = this.scene.textures.exists(BZ_MOYU_SWORD_KEY) ? BZ_MOYU_SWORD_KEY : TEX.moyuSword;
    const isHd = swordTexKey === BZ_MOYU_SWORD_KEY;
    const hasPillar = this.scene.textures.exists(bzHdFxKey('bz_moyu_pillar'));
    const hasBaseWave = this.scene.textures.exists(bzHdFxKey('bz_moyu_basewave'));

    this.playAwakenScreenDim(960, 0.5);
    // 1) 高清巨剑严格垂直朝下俯冲狠砸前方圆心
    this.spawnKey(swordTexKey, x, ground - 270, depth + 0.65, {
      angle: 0,
      alpha: 1,
      scaleX: isHd ? 0.66 : 1.55,
      scaleY: isHd ? 0.66 : 1.3,
      dy: 185,
      durationMs: 160,
      ease: 'Cubic.easeIn',
      targetAlpha: 0.98,
      targetScaleX: isHd ? 0.66 : 1.55,
      targetScaleY: isHd ? 0.66 : 1.3,
      holdMs: 0,
    });

    // 2) 落地瞬间拍出超大龟裂岩浆大坑 + 巨石掀飞 + 贴地冲击波纹（配合 1.5× 通天光柱协调放大底座）
    this.after(155, () => {
      this.spawnLavaCrater(x, y, 360, 5050, 480);
      this.spawnFlyingLavaRocks(x, y, 330, 14);
      if (hasBaseWave) {
        this.spawnHd('bz_moyu_basewave', x, ground + 8, Math.round(y) + 1.8, {
          alpha: 1,
          scaleX: 0.62,
          scaleY: 0.56,
          targetScaleX: 1.68,
          targetScaleY: 1.52,
          holdMs: 70,
          durationMs: 240,
        });
      }
      this.shake(4);
    });

    // 3) 5 秒内贯穿全屏的【通天纯血红岩浆巨柱】持续冲刷（光柱整体大小提升 50%：1.5× 宽与高，每 100ms 1 次脉冲 × 50 波）
    const pillarSizeMul = 1.5;
    for (let wave = 0; wave < 50; wave++) {
      this.after(165 + wave * 100, () => {
        const isFirst = wave === 0;
        const isFinal = wave === 49;
        const pulseW = (isFinal ? 1.42 : 1.04 + (wave % 3) * 0.08) * pillarSizeMul;
        const pulseH = (isFinal ? 1.42 : 1.22 + (wave % 2) * 0.08) * pillarSizeMul;
        const swayX = ((wave % 3) - 1) * 8;

        if (hasPillar) {
          this.spawnHd('bz_moyu_pillar', x + swayX, ground + 24, depth + 0.25, {
            originY: 0.94,
            flipX: wave % 2 === 1,
            alpha: 0.98,
            scaleX: isFirst ? 0.52 * pillarSizeMul : pulseW * 0.92,
            scaleY: isFirst ? 0.28 * pillarSizeMul : pulseH,
            targetScaleX: pulseW * 1.08,
            targetScaleY: pulseH * 1.04,
            holdMs: 85,
            durationMs: isFinal ? 360 : 125,
            ease: 'Quad.easeOut',
          });
        } else {
          this.spawnMagmaEruption(x + swayX, y, 1.15 * pillarSizeMul, 1.35 * pillarSizeMul, 200, wave % 2 === 1);
        }

        // 每 2 波（0.2s）在柱底向四周狂暴卷起一圈血红环形爆发气浪
        if (wave % 2 === 0 && hasBaseWave) {
          this.spawnHd('bz_moyu_basewave', x, ground + 10, depth + 0.35, {
            flipX: wave % 4 === 2,
            alpha: 0.94,
            scaleX: 0.88,
            scaleY: 0.8,
            targetScaleX: 1.68,
            targetScaleY: 1.54,
            holdMs: 55,
            durationMs: 210,
          });
        }

        // 间歇从柱底向上掀飞焦黑火山碎石块
        if (wave % 10 === 5) {
          this.spawnFlyingLavaRocks(x, y, 320, 6);
        }
      });
    }

    // 4) 第 5 秒末段终结：通天巨柱剧烈膨胀爆散 + 全屏血浪收尾
    this.after(5160, () => {
      if (hasBaseWave) {
        this.spawnHd('bz_moyu_basewave', x, ground + 10, depth + 0.4, {
          alpha: 1,
          scaleX: 0.96,
          scaleY: 0.88,
          targetScaleX: 2.08,
          targetScaleY: 1.82,
          holdMs: 90,
          durationMs: 360,
        });
      }
      this.spawnFlyingLavaRocks(x, y, 350, 12);
      this.spawnBloodDroplets(x, y, 24, facing, 10, 2.2);
      this.shake(4);
    });
  }

  /** 同步狂战士常驻视觉：魔狱血刹 65s 血域期间高清巨剑跟在身后 1 个身位（60px）、严格垂直朝下、转向同步换侧，并附端游血红「殺」字印记 */
  syncPersistentVisuals(casterId: number, x: number, y: number, z: number, facing: 1 | -1, tick: number, hasMoyuAura: boolean): void {
    const existing = this.moyuSwords.get(casterId);
    const existingSeal = this.moyuShaSeals.get(casterId);
    if (!hasMoyuAura) {
      if (existing) {
        this.moyuSwords.delete(casterId);
        this.dispose(existing);
      }
      if (existingSeal) {
        this.moyuShaSeals.delete(casterId);
        this.dispose(existingSeal);
      }
      this.moyuSwordPos.delete(casterId);
      return;
    }
    const useHd = this.scene.textures.exists(BZ_MOYU_SWORD_KEY);
    const desiredKey = useHd ? BZ_MOYU_SWORD_KEY : TEX.moyuSword;
    let sword = existing;
    if (!sword || !sword.scene || sword.texture.key !== desiredKey) {
      if (sword) this.dispose(sword);
      sword = this.track(this.scene.add.image(x, this.screenY(y, z + 78), desiredKey))
        .setOrigin(0.5, 0.5)
        .setScale(useHd ? 0.42 : 0.78)
        .setAlpha(1);
      this.moyuSwords.set(casterId, sword);
    }
    let seal = existingSeal;
    if ((!seal || !seal.scene) && this.scene.textures.exists(TEX.moyuShaSeal)) {
      seal = this.track(this.scene.add.image(x, this.screenY(y, z + 110), TEX.moyuShaSeal))
        .setOrigin(0.5, 0.5)
        .setScale(0.76)
        .setAlpha(0.95);
      this.moyuShaSeals.set(casterId, seal);
    }
    const hover = Math.sin(tick * 0.09) * 4;
    const sx = x - facing * 60; // 严格跟在人物身后 1 个身位（60px），人物反转方向立即同步调整位置
    const sy = this.screenY(y, z + 82 + hover);
    sword
      .setPosition(sx, sy)
      .setAngle(0) // 严格垂直剑尖朝下
      .setFlipX(facing === -1)
      .setDepth(Math.round(y) - 0.15)
      .setAlpha(1);
    if (seal) {
      const pulse = 0.74 + Math.sin(tick * 0.14) * 0.07;
      seal
        .setPosition(x - facing * 26, this.screenY(y, z + 116 + hover * 0.7))
        .setScale(pulse)
        .setDepth(Math.round(y) + 0.1)
        .setAlpha(0.92);
    }
    // 记录剑身核心能量球坐标（约在剑图上部 32% 处），供血气回流精准汇入
    this.moyuSwordPos.set(casterId, { x: sx, y: sy - (useHd ? 28 : 16) });
  }

  // -------------------------------------------------------------------------
  // GPU 预热纹理烘焙（全部在构造函数一次性生成，战斗中零 CPU 像素光栅化）
  // -------------------------------------------------------------------------

  private ensureAllTextures(): void {
    this.ensureRingTexture(TEX.ringBlood, '#1f0507', '#9e0f18', '#e6222e', '#ff6470');
    this.ensureRingTexture(TEX.ringLava, '#1f0507', '#780b10', '#d4261c', '#ff6b35');
    this.ensureBladeStreakTexture();
    this.ensureBladeGhostTexture();
    this.ensureThrustLanceTexture();
    this.ensureBloodOrbTexture();
    this.ensurePillarTexture(TEX.pillarBlood, '#220407', '#a8111a', '#e62430', '#ff6b76');
    this.ensurePillarTexture(TEX.pillarLava, '#1d0405', '#7c0d10', '#d4281c', '#ff6a30');
    this.ensureBloodDropTexture();
    this.ensureMoyuSwordTexture();
    this.ensureVortexTexture();
    this.ensureHitCrossTexture();
    this.ensureDustTexture();
    this.ensureJetTexture(TEX.bloodJet, '#240407', '#b8121c', '#f02634', '#ff7b85');
    this.ensureSoulParticleTexture();
    this.ensureBloodReturnOrbTexture();
    this.ensureMoyuShaSealTexture();
    this.ensureNuqiCircleTexture();
  }

  /**
   * 黑红夹心厚刀弧（280×68）：
   * 复刻高燃微改端血弧层次：炽红发亮外焰 → 厚重漆黑血墨夹心 → 鲜红血刃主体 → 炽白锋刃高光 + 尾部甩血残丝。
   */
  private ensureBladeStreakTexture(): void {
    if (this.scene.textures.exists(TEX.bladeStreak)) return;
    const W = 280;
    const H = 68;
    const tex = this.scene.textures.createCanvas(TEX.bladeStreak, W, H);
    if (!tex) return;
    const ctx = tex.context;
    const cy = H / 2 + 2;

    const drawTaperBlade = (
      fill: string | CanvasGradient,
      peakX: number,
      halfThick: number,
      leftX: number,
      rightX: number,
      curveY: number,
    ) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(leftX, cy + curveY * 0.48);
      ctx.quadraticCurveTo(peakX, cy - halfThick - curveY, rightX, cy - 1);
      ctx.quadraticCurveTo(peakX, cy + halfThick - curveY * 0.22, leftX, cy + curveY * 0.48);
      ctx.closePath();
      ctx.fill();
    };

    // 1. 宽幅鲜红发亮外焰层（带柔化边缘）
    const outerFlame = ctx.createLinearGradient(10, cy, W - 8, cy);
    outerFlame.addColorStop(0, 'rgba(176, 10, 20, 0)');
    outerFlame.addColorStop(0.24, 'rgba(218, 18, 30, 0.88)');
    outerFlame.addColorStop(0.76, 'rgba(255, 42, 54, 0.96)');
    outerFlame.addColorStop(1, 'rgba(255, 110, 118, 0.25)');
    drawTaperBlade(outerFlame, W * 0.62, 22, 10, W - 8, 5.5);

    // 2. 厚重漆黑血墨夹心层（强反差立体血腥质感）
    const inkCore = ctx.createLinearGradient(22, cy, W - 14, cy);
    inkCore.addColorStop(0, 'rgba(18, 2, 4, 0)');
    inkCore.addColorStop(0.22, 'rgba(22, 3, 6, 0.96)');
    inkCore.addColorStop(0.78, 'rgba(34, 4, 9, 0.94)');
    inkCore.addColorStop(1, 'rgba(72, 6, 12, 0.2)');
    drawTaperBlade(inkCore, W * 0.64, 15.5, 20, W - 12, 4.4);

    // 3. 前缘鲜血红亮刃层
    drawTaperBlade('#ef2030', W * 0.68, 8.2, 38, W - 10, 3.0);

    // 4. 锋刃炽白粉高光线
    const hotEdge = ctx.createLinearGradient(68, cy, W - 12, cy);
    hotEdge.addColorStop(0, 'rgba(255, 150, 158, 0)');
    hotEdge.addColorStop(0.35, 'rgba(255, 198, 204, 0.92)');
    hotEdge.addColorStop(0.85, 'rgba(255, 246, 246, 1)');
    hotEdge.addColorStop(1, 'rgba(255, 246, 246, 0)');
    drawTaperBlade(hotEdge, W * 0.74, 3.2, 66, W - 12, 1.8);

    // 尾部丝状甩血残丝（强化黑红疾速拖尾）
    ctx.lineCap = 'round';
    for (const [x0, y0, x1, y1, lw, col] of [
      [16, cy - 11, 108, cy - 7, 2.8, 'rgba(232, 24, 38, 0.9)'],
      [10, cy + 8, 92, cy + 4, 2.2, 'rgba(24, 3, 6, 0.85)'],
      [34, cy - 17, 134, cy - 11, 1.7, 'rgba(255, 84, 96, 0.8)'],
    ] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  }

  /** 黑红滞留刀影残痕（260×44）：漆黑血墨夹心 + 鲜红亮边，错位排布成厚实挥刀残影带 */
  private ensureBladeGhostTexture(): void {
    if (this.scene.textures.exists(TEX.bladeGhost)) return;
    const W = 260;
    const H = 44;
    const tex = this.scene.textures.createCanvas(TEX.bladeGhost, W, H);
    if (!tex) return;
    const ctx = tex.context;
    const cy = H / 2 + 1;

    const grad = ctx.createLinearGradient(10, cy, W - 8, cy);
    grad.addColorStop(0, 'rgba(68, 7, 12, 0)');
    grad.addColorStop(0.24, 'rgba(182, 16, 26, 0.78)');
    grad.addColorStop(0.7, 'rgba(236, 30, 44, 0.9)');
    grad.addColorStop(0.92, 'rgba(255, 136, 144, 0.94)');
    grad.addColorStop(1, 'rgba(255, 136, 144, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(10, cy + 2);
    ctx.quadraticCurveTo(W * 0.65, cy - 13.5, W - 8, cy);
    ctx.quadraticCurveTo(W * 0.65, cy + 12, 10, cy + 2);
    ctx.closePath();
    ctx.fill();

    // 内部暗黑血墨芯
    ctx.fillStyle = 'rgba(22, 3, 6, 0.82)';
    ctx.beginPath();
    ctx.moveTo(28, cy + 1.5);
    ctx.quadraticCurveTo(W * 0.66, cy - 7.5, W - 18, cy);
    ctx.quadraticCurveTo(W * 0.66, cy + 6.5, 28, cy + 1.5);
    ctx.closePath();
    ctx.fill();

    // 残影上沿细丝裂光
    ctx.strokeStyle = 'rgba(255, 124, 134, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(48, cy - 3);
    ctx.quadraticCurveTo(W * 0.72, cy - 7, W - 16, cy - 0.5);
    ctx.stroke();
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  }

  /** 疾刺直线枪芒残影（240×38）：尖锐穿透，无扇形波 */
  private ensureThrustLanceTexture(): void {
    if (this.scene.textures.exists(TEX.thrustLance)) return;
    const W = 240;
    const H = 38;
    const tex = this.scene.textures.createCanvas(TEX.thrustLance, W, H);
    if (!tex) return;
    const ctx = tex.context;
    const cy = H / 2;

    const drawLance = (color: string, leftX: number, shoulderX: number, hw: number, tipX: number) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(leftX, cy);
      ctx.lineTo(shoulderX, cy - hw);
      ctx.lineTo(tipX, cy);
      ctx.lineTo(shoulderX, cy + hw);
      ctx.closePath();
      ctx.fill();
    };
    drawLance('#1f0507', 8, W * 0.74, 13, W - 2);
    drawLance('#9e0f18', 16, W * 0.74, 10, W - 5);
    drawLance('#e62430', 30, W * 0.76, 6.2, W - 8);
    drawLance('#ff7882', 64, W * 0.8, 2.4, W - 12);
    tex.refresh();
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
    ctx.strokeStyle = edge;
    ctx.lineWidth = 28;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = outer;
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = main;
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.arc(0, 0, rx - 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = core;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, rx - 2, 0, Math.PI * 2);
    ctx.stroke();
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

  private ensureBloodOrbTexture(): void {
    if (this.scene.textures.exists(TEX.bloodOrb)) return;
    const S = 384;
    const tex = this.scene.textures.createCanvas(TEX.bloodOrb, S, S);
    if (!tex) return;
    const ctx = tex.context;
    const c = S / 2;
    const R = 168;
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

  /** 高压向前喷射流（用于小抓头血气喷发 & 灭魂之手 2 秒白色物质喷发） */
  private ensureJetTexture(key: string, edge: string, outer: string, main: string, core: string): void {
    if (this.scene.textures.exists(key)) return;
    const W = 256;
    const H = 80;
    const tex = this.scene.textures.createCanvas(key, W, H);
    if (!tex) return;
    const ctx = tex.context;
    const cy = H / 2;

    const drawCone = (color: string, startH: number, endH: number, x0: number, x1: number) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x0, cy - startH);
      ctx.quadraticCurveTo((x0 + x1) * 0.55, cy - endH * 0.95, x1, cy - endH * 0.35);
      ctx.lineTo(x1 + 10, cy);
      ctx.lineTo(x1, cy + endH * 0.35);
      ctx.quadraticCurveTo((x0 + x1) * 0.55, cy + endH * 0.95, x0, cy + startH);
      ctx.closePath();
      ctx.fill();
    };
    drawCone(edge, 10, 34, 6, W - 18);
    drawCone(outer, 8, 28, 10, W - 20);
    drawCone(main, 5, 19, 14, W - 24);
    drawCone(core, 3, 9, 18, W - 34);

    // 前冲拉丝喷流纹路
    ctx.strokeStyle = core;
    ctx.lineCap = 'round';
    for (const [y0, y1, lw] of [
      [-10, -22, 2.2],
      [10, 22, 2.2],
      [-3, -8, 1.8],
      [3, 8, 1.8],
    ] as const) {
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(22, cy + y0);
      ctx.lineTo(W - 26, cy + y1);
      ctx.stroke();
    }
    tex.refresh();
  }

  /** 灭魂之手醒目雪白发光大粒子球（强对比、一眼可见） */
  private ensureSoulParticleTexture(): void {
    if (this.scene.textures.exists(TEX.soulParticle)) return;
    const S = 32;
    const tex = this.scene.textures.createCanvas(TEX.soulParticle, S, S);
    if (!tex) return;
    const ctx = tex.context;
    const c = S / 2;
    const g = ctx.createRadialGradient(c, c, 2, c, c, 15);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.45, '#f2f9ff');
    g.addColorStop(0.75, 'rgba(182, 226, 255, 0.85)');
    g.addColorStop(1, 'rgba(140, 200, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(c, c, 6.2, 0, Math.PI * 2);
    ctx.fill();
    tex.refresh();
  }

  /** 魔狱血刹血气回流光珠（鲜红实心 + 暗血边 + 亮粉芯） */
  private ensureBloodReturnOrbTexture(): void {
    if (this.scene.textures.exists(TEX.bloodReturnOrb)) return;
    const S = 28;
    const tex = this.scene.textures.createCanvas(TEX.bloodReturnOrb, S, S);
    if (!tex) return;
    const ctx = tex.context;
    const c = S / 2;
    const g = ctx.createRadialGradient(c, c, 2, c, c, 13);
    g.addColorStop(0, '#ff9aa2');
    g.addColorStop(0.4, '#f02634');
    g.addColorStop(0.78, 'rgba(165, 16, 24, 0.85)');
    g.addColorStop(1, 'rgba(100, 8, 14, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, 13, 0, Math.PI * 2);
    ctx.fill();
    tex.refresh();
  }

  /** 魔狱血刹一段经典悬浮血红「殺」字印记（暗血光晕 + 鲜红发光古篆风文字） */
  private ensureMoyuShaSealTexture(): void {
    if (this.scene.textures.exists(TEX.moyuShaSeal)) return;
    const S = 64;
    const tex = this.scene.textures.createCanvas(TEX.moyuShaSeal, S, S);
    if (!tex) return;
    const ctx = tex.context;
    const c = S / 2;
    const g = ctx.createRadialGradient(c, c, 3, c, c, 28);
    g.addColorStop(0, 'rgba(255, 50, 56, 0.72)');
    g.addColorStop(0.55, 'rgba(180, 12, 20, 0.32)');
    g.addColorStop(1, 'rgba(120, 6, 12, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = 'bold 34px "KaiTi", "STKaiti", "SimSun", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#240305';
    ctx.strokeText('殺', c, c + 1);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#d9121e';
    ctx.strokeText('殺', c, c + 1);
    ctx.fillStyle = '#ff6e75';
    ctx.fillText('殺', c, c + 1);
    tex.refresh();
  }

  /** 怒气爆发端游经典双环几何血红魔法阵（1:1 复刻 nuqi_pc.mp4 地面法阵，全纯正血红配色） */
  private ensureNuqiCircleTexture(): void {
    if (this.scene.textures.exists(TEX.nuqiCircle)) return;
    const W = 440;
    const H = 192;
    const tex = this.scene.textures.createCanvas(TEX.nuqiCircle, W, H);
    if (!tex) return;
    const ctx = tex.context;
    const cx = W / 2;
    const cy = H / 2;
    const R = 190;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 0.42);

    const drawCircle = (r: number, lw: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    };
    // 暗血发光底晕
    const glow = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.05);
    glow.addColorStop(0, 'rgba(160, 10, 18, 0.25)');
    glow.addColorStop(0.75, 'rgba(210, 18, 28, 0.28)');
    glow.addColorStop(1, 'rgba(180, 12, 20, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.05, 0, Math.PI * 2);
    ctx.fill();

    // 外双环 + 内双环
    drawCircle(R, 9, '#240305');
    drawCircle(R, 5, '#e01622');
    drawCircle(R, 2, '#ff7880');
    drawCircle(R * 0.84, 3.5, '#c8121d');
    drawCircle(R * 0.46, 5, '#e01622');
    drawCircle(R * 0.46, 2, '#ff858c');

    // 内接六芒星双正三角（端游怒气地面标志性几何阵纹）
    ctx.strokeStyle = '#e81c28';
    ctx.lineWidth = 4;
    for (let s = 0; s < 2; s++) {
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const a = (i * Math.PI * 2) / 3 + (s === 0 ? -Math.PI / 2 : Math.PI / 2);
        const px = Math.cos(a) * R * 0.84;
        const py = Math.sin(a) * R * 0.84;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    // 环间 12 处符文刻度线
    ctx.strokeStyle = '#ff6b74';
    ctx.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86);
      ctx.lineTo(Math.cos(a) * R * 0.98, Math.sin(a) * R * 0.98);
      ctx.stroke();
    }
    ctx.restore();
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
    this.moyuShaSeals.clear();
    this.moyuSwordPos.clear();
    this.lastBloodReturnAt.clear();
  }
}
