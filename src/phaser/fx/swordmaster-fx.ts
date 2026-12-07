/**
 * 剑魂专属像素技能特效编排器：严格对照 docs/design/70/fx/swordmaster.md 规格表，
 * 由规则层 ActiveCast 的 start / frame 精确驱动 24 招表现，消除任何帧率或顿帧下的异步漂移。
 * 只读位置 / 朝向 / 帧号 / 武器做表现，不写规则状态；所有节点随 destroy() 清理。
 */

import Phaser from 'phaser';
import { baseSkillId } from '../assets';
import { FxTextureLibrary } from './library';
import { FX_PALETTES, paletteForWeapon } from './palettes';
import type { FxColors } from './painters';

const STAGE_BG_DIM_DEPTH = -20;
const SCREEN_FLASH_DEPTH = 9500;

export class SwordmasterFxController {
  private readonly lib: FxTextureLibrary;
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  private readonly objects = new Set<Phaser.GameObjects.GameObject>();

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

  private spawnSprite(
    key: string,
    x: number,
    screenY: number,
    depth: number,
    options: {
      flipX?: boolean;
      angle?: number;
      originX?: number;
      originY?: number;
      alpha?: number;
      scaleX?: number;
      scaleY?: number;
      blendAdd?: boolean;
      durationMs?: number;
      targetAlpha?: number;
      targetScaleX?: number;
      targetScaleY?: number;
      dx?: number;
      dy?: number;
      ease?: string;
    } = {},
  ): Phaser.GameObjects.Image {
    const img = this.track(this.scene.add.image(x, screenY, key))
      .setOrigin(options.originX ?? 0.5, options.originY ?? 0.5)
      .setFlipX(Boolean(options.flipX))
      .setDepth(depth)
      .setAlpha(options.alpha ?? 1)
      .setScale(options.scaleX ?? 1, options.scaleY ?? 1);
    if (options.angle !== undefined) img.setAngle(options.angle);
    if (options.blendAdd) img.setBlendMode(Phaser.BlendModes.ADD);
    const dur = options.durationMs ?? 200;
    this.scene.tweens.add({
      targets: img,
      alpha: options.targetAlpha ?? 0,
      scaleX: options.targetScaleX ?? img.scaleX * 1.08,
      scaleY: options.targetScaleY ?? img.scaleY * 1.08,
      x: img.x + (options.dx ?? 0),
      y: img.y + (options.dy ?? 0),
      duration: dur,
      ease: options.ease ?? 'Quad.easeIn',
      onComplete: () => this.dispose(img),
    });
    return img;
  }

  /** 觉醒背景压暗（depth -20：压暗舞台背景与地面，保持角色、剑阵与刀光纯亮） */
  darkenScreen(holdMs: number): void {
    const cam = this.scene.cameras.main;
    const dim = this.track(this.scene.add.rectangle(0, 0, cam.width + 64, cam.height + 64, 0x040712, 1))
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(STAGE_BG_DIM_DEPTH)
      .setAlpha(0);
    this.scene.tweens.add({
      targets: dim,
      alpha: 0.62,
      duration: 140,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.after(holdMs, () => {
          if (!dim.scene) return;
          this.scene.tweens.add({
            targets: dim,
            alpha: 0,
            duration: 280,
            ease: 'Quad.easeIn',
            onComplete: () => this.dispose(dim),
          });
        });
      },
    });
  }

  /** 瞬时白闪（拔刀闪光 / 觉醒起手与终结） */
  screenFlash(alpha = 0.42, durationMs = 95): void {
    const cam = this.scene.cameras.main;
    const flash = this.track(this.scene.add.rectangle(0, 0, cam.width + 64, cam.height + 64, 0xeef8ff, 1))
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

  /** 起跳 / 落地 / 突进灰白尘土 */
  playDust(x: number, y: number, facing: 1 | -1 = 1): void {
    const key = this.lib.dust(30, 14, FX_PALETTES.dust.main);
    this.spawnSprite(key, x - facing * 8, this.screenY(y, 2), Math.round(y) - 0.2, {
      alpha: 0.85,
      dx: -facing * 14,
      targetScaleX: 1.25,
      targetScaleY: 0.85,
      durationMs: 220,
    });
  }

  /** 命中火花（三层交叉闪光，暴击放大金白十字，光剑随机偶发电弧） */
  playHitSpark(x: number, y: number, z: number, crit: boolean, weapon?: string): void {
    const c = crit ? FX_PALETTES.crit : paletteForWeapon(weapon);
    const key = this.lib.cross(crit ? 36 : 24, c);
    this.spawnSprite(key, x, this.screenY(y, z + 24), Math.round(y) + 1.2, {
      angle: ((x + z) % 45) - 22,
      blendAdd: true,
      durationMs: crit ? 220 : 150,
      scaleX: crit ? 1.22 : 0.95,
      scaleY: crit ? 1.22 : 0.95,
      targetScaleX: crit ? 1.45 : 1.12,
      targetScaleY: crit ? 1.45 : 1.12,
    });
    if ((weapon === 'light' || weapon === undefined) && (crit || Math.round(x + z) % 3 === 0)) {
      const boltKey = this.lib.bolt(18, 40, Math.round(x + z), FX_PALETTES.lightsabre);
      this.spawnSprite(boltKey, x, this.screenY(y, z + 28), Math.round(y) + 1.3, {
        blendAdd: true,
        alpha: 0.9,
        durationMs: 140,
      });
    }
  }

  /** 切武器瞬闪与文字提示（疾影手） */
  playWeaponSwitch(x: number, y: number, z: number, weaponName: string, proc: boolean): void {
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

  /** 起手瞬间（skill:cast）：只处理瞬发增益/起手预警/觉醒压暗 */
  playCastStart(skillId: string, x: number, y: number, z: number, facing: 1 | -1, weapon?: string): void {
    const base = baseSkillId(skillId);
    const c = paletteForWeapon(weapon);
    const sy = this.screenY(y, z);
    const depth = Math.round(y) + 0.85;

    switch (base) {
      case 'sm_uppercut':
      case 'sm_pojun':
      case 'sm_zhanlong':
        this.armorPulse(x, sy, depth - 0.1);
        this.playDust(x, y, facing);
        break;
      case 'sm_backstep':
        this.playDust(x, y, facing);
        break;
      case 'sm_liuxin':
      case 'sm_lx_kuang': {
        const ringKey = this.lib.ring(base === 'sm_lx_kuang' ? 44 : 30, 14, 3, c);
        this.spawnSprite(ringKey, x, sy - 2, depth - 0.2, { blendAdd: true, durationMs: 260, targetScaleX: 1.45, targetScaleY: 1.45 });
        break;
      }
      case 'sm_kazan': {
        const key = this.lib.ring(52, 20, 3, FX_PALETTES.kazan);
        this.spawnSprite(key, x, this.screenY(y, 2), depth - 0.4, { blendAdd: true, durationMs: 280, targetScaleX: 1.5, targetScaleY: 1.5 });
        break;
      }
      case 'sm_poji': {
        const pillarKey = this.lib.pillar(34, 114, FX_PALETTES.lightsabre);
        this.spawnSprite(pillarKey, x, sy - 4, depth + 0.2, { originY: 1, blendAdd: true, durationMs: 340, targetScaleX: 1.15, targetScaleY: 1.2 });
        const ringKey = this.lib.ring(42, 14, 3, FX_PALETTES.lightsabre);
        this.spawnSprite(ringKey, x, sy - 2, depth - 0.2, { blendAdd: true, durationMs: 280, targetScaleX: 1.5, targetScaleY: 1.5 });
        break;
      }
      case 'sm_baofeng':
        this.darkenScreen(1160);
        this.screenFlash(0.45, 95);
        this.spawnSwordCircle(x, y, c);
        break;
      case 'sm_liuxing': {
        this.darkenScreen(1420);
        this.screenFlash(0.42, 95);
        const shockKey = this.lib.ring(68, 26, 4, c);
        this.spawnSprite(shockKey, x, this.screenY(y, 4), depth, { blendAdd: true, durationMs: 280, targetScaleX: 1.55, targetScaleY: 1.55 });
        break;
      }
      case 'sm_wanjian':
        this.darkenScreen(960);
        this.screenFlash(0.38, 90);
        break;
      default:
        break;
    }
  }

  /** 规则层精确推进帧回调（在 cast.frame 真正步进时调用，完美对齐 HitStop 与真实帧率） */
  playCastFrame(skillId: string, castFrame: number, x: number, y: number, z: number, facing: 1 | -1, weapon?: string, reach = 64): void {
    const base = baseSkillId(skillId);
    const c = paletteForWeapon(weapon);
    const flip = facing === -1;
    const sy = this.screenY(y, z);
    const depth = Math.round(y) + 0.85;

    switch (base) {
      case 'sm_basic_1':
        if (castFrame === 4) this.arcAt(x + facing * 26, sy - 34, depth, 96, 36, true, 1, 6, 115, c, flip, { durationMs: 170 });
        break;
      case 'sm_basic_2':
        if (castFrame === 4) this.arcAt(x + facing * 28, sy - 34, depth, 100, 38, true, -1, 6, 115, c, flip, { durationMs: 170 });
        break;
      case 'sm_basic_3':
        if (castFrame === 4) {
          this.trailAt(x + facing * 34, sy - 32, depth, 92, 18, 6, c, flip, { durationMs: 170 });
          this.sparkArc(x + facing * 52, sy - 32, depth + 0.1, weapon);
        }
        break;
      case 'sm_basic_4':
        if (castFrame === 5) {
          this.arcAt(x + facing * 32, sy - 34, depth, 122, 46, true, 1, 7, 125, c, flip, { durationMs: 190 });
          this.sparkArc(x + facing * 56, sy - 34, depth + 0.1, weapon);
        }
        break;

      case 'sm_uppercut':
        if (castFrame === 5) {
          this.arcAt(x + facing * 26, sy - 44, depth, 56, 88, false, 1, 7, 130, c, flip, { durationMs: 210 });
          this.sparkArc(x + facing * 34, sy - 58, depth + 0.1, weapon);
        }
        break;

      case 'sm_triple':
        if (castFrame === 5 || castFrame === 11 || castFrame === 17) {
          const idx = castFrame === 5 ? 0 : castFrame === 11 ? 1 : 2;
          this.arcAt(x + facing * 26, sy - 34, depth, 112, 42, true, idx % 2 === 0 ? 1 : -1, 6, 120, c, flip, { durationMs: 190 });
          this.playDust(x, y, facing);
          if (idx === 2 && (weapon === 'light' || weapon === undefined)) {
            const qKey = this.lib.crescent(46, 54, true, FX_PALETTES.lightsabre);
            this.spawnSprite(qKey, x + facing * 36, sy - 34, depth + 0.1, { flipX: flip, blendAdd: true, dx: facing * 76, durationMs: 240 });
          }
        }
        break;

      case 'sm_silver':
        if (castFrame === 6) {
          const trailKey = this.lib.trail(68, 20, 6, c);
          this.spawnSprite(trailKey, x + facing * 8, sy - 44, depth, { angle: 90, blendAdd: true, dy: 28, durationMs: 200 });
        }
        if (castFrame === 13) {
          const ringKey = this.lib.ring(50, 20, 4, c);
          this.spawnSprite(ringKey, x + facing * 10, this.screenY(y, 2), depth - 0.3, { blendAdd: true, durationMs: 260, targetScaleX: 1.45, targetScaleY: 1.45 });
          const crackKey = this.lib.crack(84, FX_PALETTES.dust);
          this.spawnSprite(crackKey, x + facing * 10, this.screenY(y, 1), depth - 0.5, { durationMs: 520, targetScaleX: 1, targetScaleY: 1 });
        }
        break;

      case 'sm_ghostslash':
        if (castFrame === 6) {
          const key = this.lib.crescent(92, 80, true, FX_PALETTES.ghost);
          this.spawnSprite(key, x + facing * 42, sy - 36, depth, { flipX: flip, blendAdd: true, dx: facing * 28, durationMs: 260, targetScaleX: 1.18, targetScaleY: 1.18 });
        }
        break;

      case 'sm_wave':
        if (castFrame === 5) this.arcAt(x + facing * 24, sy - 40, depth, 50, 78, false, 1, 6, 120, c, flip, { durationMs: 190 });
        if (castFrame === 9 || castFrame === 14 || castFrame === 19) {
          const r = 34 + (castFrame - 9) * 3;
          const ringKey = this.lib.ring(r, Math.round(r * 0.42), 3, c);
          this.spawnSprite(ringKey, x + facing * 34, this.screenY(y, 6), depth, { blendAdd: true, durationMs: 220, targetScaleX: 1.38, targetScaleY: 1.38 });
        }
        break;

      case 'sm_block':
        if (castFrame === 2) {
          const key = this.lib.arc(46, 66, false, 1, 5, 130, c);
          this.spawnSprite(key, x + facing * 22, sy - 32, depth, { flipX: flip, angle: flip ? -90 : 90, blendAdd: true, alpha: 0.78, durationMs: 250 });
        }
        break;

      case 'sm_backstep_slash':
        if (castFrame === 4) this.arcAt(x + facing * 30, sy - 34, depth, 110, 42, true, -1, 6, 115, FX_PALETTES.lightsabre, flip, { durationMs: 190 });
        break;

      case 'sm_lx_ci':
        if (castFrame === 5 || castFrame === 9 || castFrame === 13 || castFrame === 17) {
          const stepIdx = (castFrame - 5) / 4;
          this.trailAt(x + facing * (34 + stepIdx * 8), sy - 30 + ((stepIdx % 2) * 8 - 4), depth, 108, 20, 6, c, flip, { durationMs: 170 });
        }
        break;

      case 'sm_lx_yue':
        if (castFrame === 8) {
          this.arcAt(x + facing * 42, sy - 42, depth, 136, 56, true, 1, 7, 130, c, flip, { durationMs: 220 });
          if (weapon === 'blunt') {
            const ringKey = this.lib.ring(68, 24, 4, FX_PALETTES.dust);
            this.spawnSprite(ringKey, x + facing * 36, this.screenY(y, 2), depth - 0.2, { blendAdd: true, durationMs: 260, targetScaleX: 1.35, targetScaleY: 1.35 });
          }
        }
        break;

      case 'sm_lx_sheng':
        if (castFrame === 5) this.arcAt(x + facing * 26, sy - 44, depth, 56, 94, false, 1, 7, 125, c, flip, { durationMs: 190 });
        if (castFrame === 10) this.arcAt(x + facing * 34, sy - 54, depth, 60, 98, false, -1, 7, 125, c, flip, { durationMs: 190 });
        break;

      case 'sm_pojun':
      case 'sm_zhanlong':
        if (castFrame === 7) {
          this.trailAt(x + facing * 40, sy - 30, depth, 116, 22, 7, c, flip, { durationMs: 200 });
          this.playDust(x, y, facing);
        }
        if (base === 'sm_zhanlong' && castFrame === 13) {
          this.trailAt(x + facing * 46, sy - 34, depth, 128, 24, 7, c, flip, { durationMs: 190 });
        }
        if (castFrame === (base === 'sm_zhanlong' ? 20 : 17)) {
          this.arcAt(x + facing * 36, sy - 46, depth, 66, 108, false, 1, 8, 130, c, flip, { durationMs: 240 });
        }
        break;

      case 'sm_badao':
        if (castFrame === 11) {
          this.screenFlash(0.34, 95);
          this.arcAt(x + facing * 78, sy - 32, depth, 248, 82, true, 1, 11, 140, c, flip, { durationMs: 320, targetScaleX: 1.12, targetScaleY: 1.12 });
          this.sparkArc(x + facing * 130, sy - 34, depth + 0.1, weapon);
          this.scene.cameras.main.shake(95, 0.0032);
        }
        break;

      case 'sm_dabadao':
        if (castFrame === 13) {
          this.screenFlash(0.42, 105);
          this.arcAt(x + facing * 86, sy - 32, depth, 276, 90, true, 1, 12, 145, c, flip, { durationMs: 340, targetScaleX: 1.16, targetScaleY: 1.16 });
          const crackKey = this.lib.crack(116, FX_PALETTES.dust);
          this.spawnSprite(crackKey, x + facing * 64, this.screenY(y, 1), depth - 0.5, { durationMs: 580, targetScaleX: 1, targetScaleY: 1 });
          this.scene.cameras.main.shake(125, 0.0045);
        }
        break;

      case 'sm_menglong':
        if (castFrame >= 7 && castFrame <= 29 && (castFrame - 7) % 5 === 0) {
          const i = (castFrame - 7) / 5;
          this.arcAt(x + facing * 34, sy - 34, depth, 120, 48, true, i % 2 === 0 ? 1 : -1, 7, 125, c, flip, { durationMs: 185 });
          this.playDust(x - facing * 12, y, facing);
          if (i % 2 === 1) {
            const tKey = this.lib.tornado(18, 72, i, FX_PALETTES.dust);
            this.spawnSprite(tKey, x, this.screenY(y, 0), depth - 0.2, { originY: 1, alpha: 0.72, durationMs: 240 });
          }
        }
        if (castFrame === 32) {
          this.arcAt(x + facing * 36, sy - 48, depth, 72, 112, false, 1, 8, 130, c, flip, { durationMs: 240 });
        }
        break;

      case 'sm_jianwu':
        if (castFrame >= 11 && castFrame <= 31 && castFrame % 2 === 1) {
          const i = (castFrame - 11) / 2;
          const angle = ((i * 37) % 90) - 45;
          const oy = ((i % 5) - 2) * 8;
          this.arcAt(x + facing * 46 + ((i % 3) - 1) * 10, sy - 34 + oy, depth, 140, 46, true, i % 2 === 0 ? 1 : -1, 8, 125, c, flip, {
            angle,
            durationMs: 175,
          });
        }
        if (castFrame === 33) {
          if (weapon === 'blunt') {
            const ringKey = this.lib.ring(84, 30, 5, FX_PALETTES.crit);
            this.spawnSprite(ringKey, x + facing * 54, this.screenY(y, 2), depth, { blendAdd: true, durationMs: 280, targetScaleX: 1.35, targetScaleY: 1.35 });
          } else {
            for (let k = -1; k <= 1; k++) {
              const qKey = this.lib.crescent(68, 78, true, c);
              this.spawnSprite(qKey, x + facing * 64, sy - 34 + k * 14, depth + 0.2, {
                flipX: flip,
                blendAdd: true,
                dx: facing * 170,
                dy: k * 14,
                durationMs: 310,
              });
            }
          }
          this.scene.cameras.main.shake(110, 0.004);
        }
        break;

      case 'sm_baofeng':
        if (castFrame >= 16 && castFrame <= 56 && castFrame % 3 === 1) {
          const i = Math.floor((castFrame - 16) / 3);
          const ox = x + ((i % 3) - 1) * 46;
          const angle = ((i * 53) % 100) - 50;
          this.arcAt(ox, sy - 34 - (i % 4) * 6, depth + 0.4, 158, 50, true, i % 2 === 0 ? 1 : -1, 8, 130, c, i % 2 === 1, {
            angle,
            durationMs: 180,
          });
        }
        if (castFrame === 58) {
          this.screenFlash(0.65, 110);
          this.arcAt(x + facing * 34, sy - 64, depth + 0.8, 124, 200, false, 1, 12, 145, c, flip, { durationMs: 320, targetScaleX: 1.18, targetScaleY: 1.18 });
          this.scene.cameras.main.shake(150, 0.006);
        }
        break;

      case 'sm_shenkong':
        if (castFrame >= 8 && castFrame <= 23 && (castFrame - 8) % 3 === 0) {
          const i = (castFrame - 8) / 3;
          this.arcAt(x + facing * 54 + ((i % 2) * 14 - 7), sy - 34, depth, 144, 54, true, i % 2 === 0 ? 1 : -1, 8, 130, c, i % 2 === 1, {
            angle: ((i * 31) % 70) - 35,
            durationMs: 185,
          });
        }
        if (castFrame === 26) {
          this.screenFlash(0.38, 90);
          const discKey = this.lib.disc(86, 54, 0.35, FX_PALETTES.explosion);
          this.spawnSprite(discKey, x + facing * 54, sy - 32, depth + 0.6, {
            blendAdd: true,
            durationMs: 310,
            scaleX: 0.72,
            scaleY: 0.72,
            targetScaleX: 1.28,
            targetScaleY: 1.28,
          });
          const ringKey = this.lib.ring(90, 34, 5, FX_PALETTES.explosion);
          this.spawnSprite(ringKey, x + facing * 54, this.screenY(y, 2), depth + 0.2, { blendAdd: true, durationMs: 320, targetScaleX: 1.35, targetScaleY: 1.35 });
          this.scene.cameras.main.shake(125, 0.005);
        }
        break;

      case 'sm_liuxing':
        if (castFrame >= 12 && castFrame <= 78 && castFrame % 3 === 0) {
          const i = Math.floor((castFrame - 12) / 3);
          const meteorKey = this.lib.sword(44, FX_PALETTES.lightsabre);
          const burstKey = this.lib.ring(28, 12, 3, FX_PALETTES.lightsabre);
          const tx = x + (((i * 67) % 260) - 130);
          const ty = y + (((i * 29) % 80) - 40);
          const startY = this.screenY(ty, 235);
          const endY = this.screenY(ty, 4);
          this.spawnSprite(meteorKey, tx + 34, startY, Math.round(ty) + 0.6, {
            angle: 162,
            scaleX: 1.35,
            scaleY: 1.35,
            targetScaleX: 1.35,
            targetScaleY: 1.35,
            blendAdd: true,
            dx: -34,
            dy: endY - startY,
            durationMs: 200,
            alpha: 1,
            targetAlpha: 0.92,
          });
          this.after(185, () => {
            this.spawnSprite(burstKey, tx, endY, Math.round(ty) - 0.1, { blendAdd: true, durationMs: 200, targetScaleX: 1.4, targetScaleY: 1.4 });
          });
        }
        if (castFrame === 82) {
          this.screenFlash(0.65, 110);
          const pillarKey = this.lib.pillar(64, 184, FX_PALETTES.lightsabre);
          this.spawnSprite(pillarKey, x + facing * 24, this.screenY(y, 2), depth + 0.9, { originY: 1, blendAdd: true, durationMs: 380 });
          const crackKey = this.lib.crack(140, FX_PALETTES.lightsabre);
          this.spawnSprite(crackKey, x + facing * 24, this.screenY(y, 1), depth - 0.5, { durationMs: 650, targetScaleX: 1, targetScaleY: 1 });
          this.scene.cameras.main.shake(160, 0.0065);
        }
        break;

      case 'sm_wanjian':
        if (castFrame >= 10 && castFrame <= 54 && castFrame % 4 === 2) {
          const i = Math.floor((castFrame - 10) / 4);
          const spread = (i - 5.5) * 14;
          const sKey = this.lib.sword(40, FX_PALETTES.crit);
          this.spawnSprite(sKey, x - facing * 24 + ((i % 3) - 1) * 10, sy - 46 + spread * 0.4, depth + 0.3, {
            angle: facing === 1 ? 82 + spread * 0.25 : -82 - spread * 0.25,
            scaleX: 1.25,
            scaleY: 1.25,
            targetScaleX: 1.25,
            targetScaleY: 1.25,
            blendAdd: true,
            dx: facing * 185,
            dy: spread * 0.3,
            durationMs: 280,
          });
        }
        if (castFrame === 58) {
          this.screenFlash(0.55, 100);
          this.arcAt(x + facing * 72, sy - 44, depth + 0.8, 128, 168, false, 1, 10, 140, FX_PALETTES.crit, flip, { durationMs: 280 });
          this.scene.cameras.main.shake(140, 0.005);
        }
        break;

      default:
        if (castFrame === 5) {
          this.arcAt(x + facing * Math.max(24, reach * 0.5), sy - 34, depth, Math.max(88, reach * 1.3), 40, true, 1, 6, 110, c, flip, { durationMs: 180 });
        }
        break;
    }
  }

  private spawnSwordCircle(x: number, y: number, c: FxColors): void {
    const sKey = this.lib.sword(42, c);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const sx = x + Math.cos(a) * 128;
      const sy = y + Math.sin(a) * 44;
      const sY = this.screenY(sy, i % 2 === 0 ? 4 : 74);
      this.after(40 + (i % 8) * 28, () => {
        this.spawnSprite(sKey, sx, sY, Math.round(sy) + 0.5, {
          originY: 0.5,
          scaleX: 1.28,
          scaleY: 1.28,
          targetScaleX: 1.28,
          targetScaleY: 1.28,
          blendAdd: true,
          angle: i % 2 === 0 ? (Math.cos(a) > 0 ? -12 : 12) : 180,
          durationMs: 900,
          alpha: 0.95,
          targetAlpha: 0.25,
        });
      });
    }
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
    for (const obj of this.objects) {
      if (obj.scene) obj.destroy();
    }
    this.objects.clear();
  }
}
