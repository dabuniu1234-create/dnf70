/**
 * 阿修罗（大暗黑天 → 天帝）端游 1:1 全高清透明 PNG 美术特效编排器（零简陋 Canvas 涂鸦版）。
 *
 * 所有技能视觉均严格对齐「不动明王阵」高清美术 PNG 标准，直接由 public/assets/fx/as_*.png
 * 与仓库现有高清特效贴图驱动，严禁使用廉价 Canvas 几何线框替代美术资产：
 * - 平 A / 三段斩：炽金宽剑弧 slash_gold_crescent + 轻盈冰青短波动弧 as_xieguang_crescent；
 * - 杀意波动（常驻）：扩大一倍（310px）2.5D 椭圆贴地暗红细碎放射尖刺高频抖动光环 as_shayi_aura；
 * - 波动刻印（常驻）：身后竖向圆环转圈（火影六道鸣人求道玉）as_budong_orb；
 * - 天雷·降魔杵：升高一个人高度 + 等比扩大一倍的暗蓝雷云 as_jiangmo_cloud；↓+Space 巨型古老雷字符 as_vajra_rune + 鎏金三股金刚降魔杵 as_vajra 贯刺通天巨雷 + 炽金雷暴；
 * - 地裂·波动剑（A）：金黄下劈剑弧 + 贴地明黄橙红火焰裂地波浪与内侧冰蓝电弧 as_dilie_wave；
 * - 冰刃·波动剑（D，0.8 屏）/ 极冰·裂波剑（大冰）：连排晶刺 as_ice_spike + 冰冻多面体大冰雕 + 大冰 18 簇大扇形冰刺与蓬松冷白电光蓝大爆炸 as_jibing_blast；
 * - 爆炎·波动剑（F，0.5 屏）/ 极炎·裂波剑（H，0.5 屏）：地面立体焦黑灼痕 bz_crater_lava + 翻涌斜冲金橙真实烈焰暴柱墙 as_fire_blaze + 旋转烈焰火球 as_fire_orb；
 * - 修罗邪光斩（G，满蓄/柔化 0.8 屏慢推 + ≥2 倍人物高）：纯白内锋 + 冰蓝电弧体 + 炽亮金橙镶边超级新月 as_xieguang_gold；
 * - 鬼印珠（Ctrl）：放大 0.5 倍纯白棉花糖内核 as_guiyin_marshmallow + 高速旋转蓝紫星云气流漩涡环 as_guiyin_vortex + 1.5s 30 段连击 + 金橙纯白大火球爆裂；
 * - 波动爆发（W）：脚底绯红放射冲击环 as_baofa_ring + 3 条高清放大冰白猛龙神龙 dragon_rush 朝时钟 10/0/2 点威严冲出；
 * - 邪光波动阵（扎热 R）：脱手自由移动，无地面圆盘，每只被定身怪物身周套上发光纯白波动束缚环 as_zhare_bind 随每 0.5s 伤害脉冲闪耀；
 * - 旧版不动明王阵（T，标杆原封保留）：2.5D 椭圆洋红大阵 as_budong_ring + 放大一倍 5/7 颗明王珠 as_budong_orb 加速 50% 旋转 2s + 握拳原地同步爆裂 as_budong_boom；
 * - 天雷·波动剑（E，CD 25s）：2.5D 纯白五芒星雷法阵 as_tianlei_star + 5 颗高亮冰蓝雷球 as_tianlei_orb + 5 道通天金橙天雷柱 as_tianlei_beam → 紫白冰蓝雷暴网瞬爆；
 * - 无双波（护石 4 阶段）：冰蓝球形吸怪波罩 as_wushuang_dome → 前方 140px 2.5D 冰蓝→紫白高速大漩涡 as_guiyin_vortex / as_wushuang_vortex → 巨型雷电罩 + 炽白金橙垂直裂空斩爆裂；
 * - 一觉暗天波动眼（←+→+Space）：暗黑领域 + 头顶/满屏 14 只写实黑框白底猩红魔眼 as_antian_redeye + 猩红光翼 / 猩红白芯通天柱天照 as_tianzhao_pillar / 猩红暗纹火焰车轮闪枪；
 * - 二觉雷神降世·裁决（Y）：2.5D 高饱和电光青蓝放射符文大阵 as_leishen_blue_ring + 雷神法身 as_leishen_god + 巨型青白球形审判罩 + 横贯全屏青白审判强光束 + 通天巨雷核爆。
 */

import Phaser from 'phaser';
import { AS, AS_BUFF, ASURA_NUMBERS } from '../../data/characters/asura';
import type { CombatWorld } from '../../sim/combat/combat';
import type { AsuraCombatWorld, AsuraFxEvent, AsuraProfile } from '../../sim/skills/asura';
import { asuraBaseSkillId, currentMarksOf } from '../../sim/skills/asura';
import { asHdFxKey, baseSkillId, bzHdFxKey, combatFxKey, smFxKey, type AsuraHdFxName } from '../assets';
import { shakeCamera } from '../screen-shake';

interface GroundRing {
  container: Phaser.GameObjects.Container;
  disc: Phaser.GameObjects.Image;
}

interface ShayiAuraVisual {
  container: Phaser.GameObjects.Container;
  inner: Phaser.GameObjects.Image;
  outer: Phaser.GameObjects.Image;
}

interface PersistentAsuraVisuals {
  shayi?: ShayiAuraVisual;
  cloud?: Phaser.GameObjects.Image;
  kazan?: GroundRing;
  budongRing?: GroundRing;
  budongOrbs: Phaser.GameObjects.Image[];
  markOrbs: Phaser.GameObjects.Image[];
  chargeGlow?: Phaser.GameObjects.Image;
  antianDim?: Phaser.GameObjects.Rectangle;
  antianHeadEye?: Phaser.GameObjects.Image;
  guiyinSprites: Map<number, Phaser.GameObjects.Image>;
  guiyinSwirls: Map<number, Phaser.GameObjects.Image>;
  zhareBoundRings: Map<number, Phaser.GameObjects.Image>;
  frozenBlocks: Map<number, Phaser.GameObjects.Image>;
  lastFxSeq: number;
}

export class AsuraFxController {
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  private readonly transients = new Set<Phaser.GameObjects.GameObject>();
  private readonly visuals = new Map<number, PersistentAsuraVisuals>();
  private lastShakeAt = 0;
  /** 实时记录玩家是否处于一觉暗天波动眼变身期（供普攻三段倒钩特效判断） */
  private antianActive = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly groundY: () => number,
  ) {}

  private screenY(y: number, z = 0): number {
    return this.groundY() + y - z;
  }

  private hdKey(name: AsuraHdFxName): string {
    return asHdFxKey(name);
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
    if (now - this.lastShakeAt < 280) return;
    this.lastShakeAt = now;
    shakeCamera(this.scene, durationMs, intensity);
  }

  private createGroundRing(key: string, x: number, y: number, blendAdd = true): GroundRing {
    const disc = this.scene.add.image(0, 0, key);
    if (blendAdd) disc.setBlendMode(Phaser.BlendModes.ADD);
    const container = this.scene.add.container(x, y, [disc]);
    return { container, disc };
  }

  private spawnImg(
    key: string,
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
      flipY?: boolean;
      originX?: number;
      originY?: number;
      tint?: number;
      blendAdd?: boolean;
      dx?: number;
      dy?: number;
      durationMs?: number;
      holdMs?: number;
      ease?: string;
    } = {},
  ): Phaser.GameObjects.Image | undefined {
    if (!this.scene.textures.exists(key)) return undefined;
    const sx = opts.scaleX ?? 1;
    const sy = opts.scaleY ?? sx;
    const img = this.scene.add
      .image(x, y, key)
      .setOrigin(opts.originX ?? 0.5, opts.originY ?? 0.5)
      .setFlipX(Boolean(opts.flipX))
      .setFlipY(Boolean(opts.flipY))
      .setDepth(depth)
      .setScale(sx, sy)
      .setAlpha(opts.alpha ?? 0.96);
    if (opts.angle !== undefined) img.setAngle(opts.angle);
    if (opts.tint !== undefined) img.setTint(opts.tint);
    if (opts.blendAdd) img.setBlendMode(Phaser.BlendModes.ADD);
    this.transients.add(img);

    const runFade = () => {
      if (!img.scene) return;
      this.scene.tweens.add({
        targets: img,
        scaleX: opts.targetScaleX ?? sx * 1.1,
        scaleY: opts.targetScaleY ?? sy * 1.1,
        alpha: opts.targetAlpha ?? 0,
        x: img.x + (opts.dx ?? 0),
        y: img.y + (opts.dy ?? 0),
        angle: opts.targetAngle ?? img.angle,
        duration: opts.durationMs ?? 240,
        ease: opts.ease ?? 'Cubic.easeOut',
        onComplete: () => {
          this.transients.delete(img);
          if (img.scene) img.destroy();
        },
      });
    };
    if (opts.holdMs && opts.holdMs > 0) this.after(opts.holdMs, runFade);
    else runFade();
    return img;
  }

  // ---------- 技能起手高清美术演出 ----------

  playCastStart(skillId: string, x: number, y: number, z: number, facing: 1 | -1): void {
    const id = baseSkillId(skillId);
    const base = asuraBaseSkillId(id);
    const sy = this.screenY(y, z + 34);
    const gy = this.screenY(y, 0);
    const depth = Math.round(y) + 2.6;

    // 1. 普攻三段 / 三段斩：
    //    常态：高清炽金宽剑弧 + 冰青短波动弧；
    //    一觉暗天波动眼期间（原视频雷神之息光属性美学）：1/2 段为纯白电光冰蓝斩弧，第 3 段由规则层 antian_wheel 推出高速旋转「波动眼·滚轮」！
    if (id.startsWith('as_basic_') || id === AS.triple) {
      const ang = id === AS.basic2 ? -20 : id === AS.basic3 ? 4 : 18;
      const sx = id === AS.basic3 ? 0.56 : 0.44;
      const inAntian = this.antianActive && id.startsWith('as_basic_');
      this.spawnImg(smFxKey('slash_gold_crescent'), x + facing * 42, sy - 6, depth + 0.1, {
        flipX: facing === -1,
        angle: facing * ang,
        scaleX: sx,
        scaleY: sx * 0.9,
        tint: inAntian ? 0x7ce8ff : undefined,
        blendAdd: true,
        dx: facing * 18,
        durationMs: 175,
      });
      this.spawnImg(this.hdKey('as_xieguang_crescent'), x + facing * 66, sy - 4, depth + 0.2, {
        flipX: facing === -1,
        angle: facing * (ang * 0.4),
        scaleX: sx * 0.54,
        scaleY: sx * 0.58,
        tint: inAntian ? 0xd8f8ff : undefined,
        alpha: inAntian ? 0.92 : 0.78,
        blendAdd: true,
        dx: facing * 58,
        durationMs: 205,
      });
      return;
    }

    // 2. 地裂·波动剑（A）：短 CD 起手，1:1 图标同款「贴地扇形锯齿金色波动剑气 + 外缘冰蓝电弧」as_dilie_fan（X 2.5 身位 155px / Y 1.5 身位 95px）
    if (id === AS.dilie && !this.antianActive) {
      this.spawnImg(smFxKey('slash_gold_crescent'), x + facing * 28, sy + 4, depth + 0.15, {
        flipX: facing === -1,
        angle: facing * 34,
        scaleX: 0.46,
        scaleY: 0.46,
        blendAdd: true,
        durationMs: 170,
      });
      // 主角资产：110ms 极速张开推满 2.5 身位扇面 → 满尺寸高潮定格 140ms 清晰可读 → 160ms 干脆淡出！
      const fanKey = this.hdKey('as_dilie_fan');
      if (this.scene.textures.exists(fanKey)) {
        const fan = this.scene.add
          .image(x + facing * 14, gy - 16, fanKey)
          .setOrigin(facing === 1 ? 0.1 : 0.9, 0.54)
          .setFlipX(facing === -1)
          .setDepth(depth + 0.34)
          .setScale(0.18, 0.22)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setAlpha(1);
        this.transients.add(fan);
        this.scene.tweens.add({
          targets: fan,
          x: x + facing * 26,
          scaleX: 0.44,
          scaleY: 0.38,
          duration: 110,
          ease: 'Cubic.easeOut',
          onComplete: () => {
            this.after(140, () => {
              if (!fan.scene) return;
              this.scene.tweens.add({
                targets: fan,
                x: fan.x + facing * 16,
                scaleX: 0.48,
                scaleY: 0.34,
                alpha: 0,
                duration: 160,
                ease: 'Quad.easeOut',
                onComplete: () => {
                  this.transients.delete(fan);
                  if (fan.scene) fan.destroy();
                },
              });
            });
          },
        });
      }
      this.shake(110, 0.0022);
      return;
    }

    // 3. 一觉变身「波动眼·光翼（地裂演变）」：原视频纯白极亮弧刃 + 高饱和电光冰蓝交叉双光翼 as_antian_wing_hd 高速横扫！
    if (id === AS.dilieEye || (id === AS.dilie && this.antianActive)) {
      const wingKey = this.hdKey('as_antian_wing_hd');
      if (this.scene.textures.exists(wingKey)) {
        for (let i = 0; i < 2; i++) {
          this.after(i * 75, () => {
            const wing = this.scene.add
              .image(x + facing * (46 + i * 32), sy - 8, wingKey)
              .setFlipX(facing === -1)
              .setAngle(facing * (i === 0 ? -7 : 9))
              .setDepth(depth + 0.42 + i * 0.05)
              .setScale(0.56, 0.52)
              .setBlendMode(Phaser.BlendModes.ADD)
              .setAlpha(1);
            this.transients.add(wing);
            // 前 220ms 全亮高速横扫放大，随后 170ms 利落收束淡出，空中双翼清晰耀眼！
            this.scene.tweens.add({
              targets: wing,
              x: wing.x + facing * (180 + i * 35),
              scaleX: 0.94,
              scaleY: 0.86,
              duration: 220,
              ease: 'Cubic.easeOut',
              onComplete: () => {
                if (!wing.scene) return;
                this.scene.tweens.add({
                  targets: wing,
                  x: wing.x + facing * 45,
                  alpha: 0,
                  duration: 170,
                  ease: 'Quad.easeOut',
                  onComplete: () => {
                    this.transients.delete(wing);
                    if (wing.scene) wing.destroy();
                  },
                });
              },
            });
          });
        }
      }
      this.spawnImg(this.hdKey('as_zhare_bind'), x + facing * 42, gy + 2, depth + 0.15, {
        scaleX: 0.34,
        scaleY: 0.15,
        targetScaleX: 0.76,
        targetScaleY: 0.32,
        tint: 0x8ceeff,
        blendAdd: true,
        durationMs: 260,
      });
      return;
    }

    // 4. 波动爆发（W）：由规则层 bodong_baofa 事件稳定驱动（脚底绯红环 + 3 条放大高清冰白神龙）
    if (id === AS.bodongBaofa) {
      return;
    }

    // 5. 冰刃·波动剑（D，总长精准屏幕 3/4 = 720px）：1/3 紧凑无缝冰柱，24 根每 52ms 逐根破土（总推进 1.25s 与规则层 wavefront 1:1 严密同步！）
    if (id === AS.bingren && !this.antianActive) {
      const count = 24;
      const startOff = 34;
      const span = ASURA_NUMBERS.ice.smallLength - startOff; // 686px，精准到 720px (3/4 屏) 止
      const stepX = span / (count - 1); // ≈ 29.8px < 单柱底宽 (~52px)，紧密无缝咬合
      const stepMs = Math.round((ASURA_NUMBERS.ice.smallTravelTicks * (1000 / 60)) / Math.max(1, count - 1)); // ≈ 54ms
      for (let i = 0; i < count; i++) {
        this.after(i * stepMs, () => {
          const px = x + facing * (startOff + i * stepX);
          const sc = 0.145 + (i % 3) * 0.016;
          if (i % 2 === 0) {
            this.spawnImg(combatFxKey('frost'), px, gy + 3, depth - 0.15, {
              scaleX: 0.28,
              scaleY: 0.13,
              targetScaleX: 0.42,
              targetScaleY: 0.18,
              blendAdd: true,
              alpha: 0.68,
              holdMs: 460,
              durationMs: 420,
            });
          }
          const spikeKey = this.hdKey('as_ice_spike');
          if (this.scene.textures.exists(spikeKey)) {
            const spike = this.scene.add
              .image(px, gy + 8, spikeKey)
              .setOrigin(0.5, 0.9)
              .setFlipX(facing === -1 || i % 2 === 1)
              .setDepth(depth + 0.16 + i * 0.002)
              .setScale(sc * 0.9, sc * 0.15)
              .setTint(0xa4e6ff)
              .setAlpha(0.98);
            this.transients.add(spike);
            this.scene.tweens.add({
              targets: spike,
              scaleX: sc * 1.18,
              scaleY: sc * 1.16,
              duration: 130,
              ease: 'Back.easeOut',
              onComplete: () => {
                this.after(460, () => {
                  if (!spike.scene) return;
                  this.scene.tweens.add({
                    targets: spike,
                    scaleX: sc * 1.22,
                    scaleY: sc * 0.9,
                    alpha: 0,
                    duration: 360,
                    ease: 'Quad.easeOut',
                    onComplete: () => {
                      this.transients.delete(spike);
                      if (spike.scene) spike.destroy();
                    },
                  });
                });
              },
            });
          }
        });
      }
      return;
    }

    // 5b. 极冰·裂波剑（大冰）：前窄后宽楔形 18 簇冰刺群 → 整片蓬松冷白电光蓝冰霜大爆炸 as_jibing_blast！
    if (id === AS.jibing) {
      const cols = 6;
      const colCounts = [1, 2, 3, 4, 4, 4];
      const stepX = (ASURA_NUMBERS.ice.length * 0.84) / cols;
      for (let c = 0; c < cols; c++) {
        const rows = colCounts[c]!;
        const spanY = 26 + c * 28;
        this.after(c * 45, () => {
          const px = x + facing * (64 + c * stepX);
          for (let r = 0; r < rows; r++) {
            const offsetY = rows === 1 ? 0 : ((r / (rows - 1)) - 0.5) * spanY * 2;
            const py = gy + offsetY;
            const sc = 0.42 + c * 0.04 + ((c + r) % 2) * 0.05;
            this.spawnImg(this.hdKey('as_ice_spike'), px + ((r % 2) * 18 - 9), py + 8, Math.round(y + offsetY) + 2.6, {
              originY: 0.9,
              flipX: facing === -1 || (c + r) % 2 === 1,
              scaleX: sc * 0.88,
              scaleY: sc * 0.52,
              targetScaleX: sc * 1.08,
              targetScaleY: sc * 1.18,
              tint: 0x76c8ff,
              blendAdd: false,
              holdMs: 360 - c * 25,
              durationMs: 220,
            });
            this.spawnImg(combatFxKey('frost'), px, py + 4, Math.round(y + offsetY) + 1.2, {
              scaleX: 0.62 + c * 0.06,
              scaleY: 0.28 + c * 0.02,
              tint: 0x9ce8ff,
              blendAdd: true,
              alpha: 0.62,
              holdMs: 240,
              durationMs: 260,
            });
          }
        });
      }

      // 阶段 2（370ms，1:1 复刻知乎大冰冷白—电光蓝整片蓬松冰霜大爆炸！）
      this.after(370, () => {
        const blastX = x + facing * (ASURA_NUMBERS.ice.length * 0.44);
        this.spawnImg(this.hdKey('as_jibing_blast'), blastX, gy - 12, depth + 1.2, {
          flipX: facing === -1,
          scaleX: 0.95,
          scaleY: 0.78,
          targetScaleX: 1.56,
          targetScaleY: 1.24,
          blendAdd: true,
          alpha: 0.98,
          holdMs: 160,
          durationMs: 340,
        });
        this.spawnImg(this.hdKey('as_jibing_blast'), blastX + facing * 48, gy - 6, depth + 1.25, {
          flipX: facing === -1,
          scaleX: 0.76,
          scaleY: 0.62,
          targetScaleX: 1.38,
          targetScaleY: 1.08,
          tint: 0xd8f8ff,
          blendAdd: true,
          alpha: 0.85,
          holdMs: 120,
          durationMs: 300,
        });
        this.spawnImg(this.hdKey('as_tianlei_blast'), blastX + facing * 36, gy - 4, depth + 1.12, {
          scaleX: 0.72,
          scaleY: 0.42,
          targetScaleX: 1.48,
          targetScaleY: 0.82,
          tint: 0x8ce8ff,
          blendAdd: true,
          durationMs: 320,
        });
        this.shake(200, 0.0036);
      });
      return;
    }

    // 6. 一觉变身「波动眼·闪击（小冰刃演变，1:1 复刻原视频 00:46~00:47）」：
    //    沿前方 0.8 屏地面先后亮起 4 处青白阵斑 → 由近及远破土直冲天际刺出 4 道极锐锯齿纯白—电光冰蓝光刃柱 as_antian_shanji！
    if (id === AS.bingrenEye || (id === AS.bingren && this.antianActive)) {
      const count = 4;
      const startOff = 78;
      const span = ASURA_NUMBERS.ice.length - 120;
      const stepX = span / (count - 1);
      for (let i = 0; i < count; i++) {
        const px = x + facing * (startOff + i * stepX);
        const pyOff = (i % 2 === 0 ? -1 : 1) * 14;
        const py = gy + pyOff;
        // 提前 60ms 在地面亮起青白阵点预兆
        this.after(i * 110, () => {
          this.spawnImg(this.hdKey('as_zhare_bind'), px, py + 4, depth + 0.18, {
            scaleX: 0.34,
            scaleY: 0.15,
            targetScaleX: 0.72,
            targetScaleY: 0.31,
            tint: 0x9ef8ff,
            blendAdd: true,
            holdMs: 260,
            durationMs: 260,
          });
        });
        // 冲天破土刺出极锐锯齿纯白电光冰蓝光刃柱（顶部尖矛直穿高空！）
        this.after(55 + i * 110, () => {
          const sc = 0.62 + (i % 2) * 0.08;
          const bladeKey = this.hdKey('as_antian_shanji');
          if (this.scene.textures.exists(bladeKey)) {
            const blade = this.scene.add
              .image(px, py + 24, bladeKey)
              .setOrigin(0.5, 0.88)
              .setFlipX(facing === -1 || i % 2 === 1)
              .setDepth(depth + 0.44 + i * 0.02)
              .setScale(sc * 0.85, sc * 0.16)
              .setBlendMode(Phaser.BlendModes.ADD)
              .setAlpha(1);
            this.transients.add(blade);
            this.scene.tweens.add({
              targets: blade,
              scaleX: sc * 1.06,
              scaleY: sc * 1.18,
              duration: 115,
              ease: 'Back.easeOut',
              onComplete: () => {
                this.after(260, () => {
                  if (!blade.scene) return;
                  this.scene.tweens.add({
                    targets: blade,
                    scaleX: sc * 1.24,
                    scaleY: sc * 0.96,
                    alpha: 0,
                    duration: 280,
                    ease: 'Quad.easeOut',
                    onComplete: () => {
                      this.transients.delete(blade);
                      if (blade.scene) blade.destroy();
                    },
                  });
                });
              },
            });
          }
          // 顶部星芒与收束白蓝电光余焰
          this.spawnImg(this.hdKey('as_tianlei_blast'), px, py - 42, depth + 0.5, {
            scaleX: 0.28,
            scaleY: 0.42,
            targetScaleX: 0.68,
            targetScaleY: 0.92,
            tint: 0x9cf0ff,
            blendAdd: true,
            alpha: 0.68,
            durationMs: 280,
          });
        });
      }
      this.shake(170, 0.003);
      return;
    }

    // 7. 爆炎·波动剑（F，0.5 屏 480px）：1:1 复刻端游 GIF (1747964848336.jpg) 600ms 沉稳推进厚重烈焰爆柱 + 持续焦黑红炭余火！
    //    一觉变身「波动眼·刺枪（爆炎演变，1:1 复刻视频 01:28）」：身前交错召唤 5 根纯白电光神兵光枪 as_antian_spear_hd 水平极速贯射！
    if (id === AS.baoyan || id === AS.baoyanEye) {
      const isEye = id === AS.baoyanEye || this.antianActive;
      this.spawnImg(smFxKey('slash_gold_crescent'), x + facing * 38, sy - 6, depth + 0.2, {
        flipX: facing === -1,
        angle: facing * (isEye ? 0 : 12),
        scaleX: isEye ? 0.6 : 0.48,
        scaleY: isEye ? 0.34 : 0.46,
        tint: isEye ? 0x8ceeff : 0xff5428,
        blendAdd: true,
        dx: facing * (isEye ? 110 : 22),
        durationMs: 185,
      });
      if (isEye) {
        // 一觉「波动眼·刺枪」：5 根纯白极亮核心 + 电光冰蓝螺旋光枪上下交错全亮疾射贯穿前方 0.5 屏！
        const spearKey = this.hdKey('as_antian_spear_hd');
        const yOffsets = [-36, 10, -14, 26, -4];
        if (this.scene.textures.exists(spearKey)) {
          for (let i = 0; i < yOffsets.length; i++) {
            this.after(i * 46, () => {
              const oy = yOffsets[i]!;
              const spear = this.scene.add
                .image(x + facing * 64, sy + oy, spearKey)
                .setFlipX(facing === -1)
                .setDepth(depth + 0.46 + i * 0.02)
                .setScale(0.56, 0.54)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setAlpha(1);
              this.transients.add(spear);
              // 前 240ms 满亮度极速贯穿，随后 160ms 收束淡出，每一根神兵光枪都清晰锐利！
              this.scene.tweens.add({
                targets: spear,
                x: spear.x + facing * (ASURA_NUMBERS.fire.length * 0.74),
                scaleX: 0.8,
                scaleY: 0.62,
                duration: 240,
                ease: 'Cubic.easeOut',
                onComplete: () => {
                  if (!spear.scene) return;
                  this.scene.tweens.add({
                    targets: spear,
                    x: spear.x + facing * 55,
                    alpha: 0,
                    duration: 160,
                    ease: 'Quad.easeOut',
                    onComplete: () => {
                      this.transients.delete(spear);
                      if (spear.scene) spear.destroy();
                    },
                  });
                },
              });
            });
          }
        }
        this.after(260, () => {
          this.spawnImg(this.hdKey('as_tianlei_blast'), x + facing * (ASURA_NUMBERS.fire.length * 0.68), sy - 6, depth + 0.58, {
            scaleX: 0.46,
            scaleY: 0.34,
            targetScaleX: 1.08,
            targetScaleY: 0.72,
            tint: 0x9cf0ff,
            blendAdd: true,
            durationMs: 280,
          });
        });
        this.shake(160, 0.003);
        return;
      }
      // 常态小爆炎：6 浪 × 100ms = ~600ms 沉稳推进（与规则层 36 tick wavefront 1:1 严格同步），高大白芯金橙厚焰 + 地面持久焦黑红炭残火！
      const count = 6;
      const startOff = 48;
      const stepX = (ASURA_NUMBERS.fire.length - startOff) / (count - 1);
      const waveIntervalMs = Math.round((ASURA_NUMBERS.fire.smallTravelTicks * (1000 / 60)) / (count - 1)); // ≈ 120ms，首到末 600ms
      for (let i = 0; i < count; i++) {
        this.after(i * waveIntervalMs, () => {
          const px = x + facing * (startOff + i * stepX);
          const sc = 0.44 + i * 0.065;
          // 随火浪推进逐段在地面留下持久焦黑灼烧红炭带（留存 ~1.1s，复刻原版 GIF 残火！）
          if (i % 2 === 0 || i === count - 1) {
            this.spawnImg(bzHdFxKey('bz_crater_lava'), px, gy + 7, depth - 0.36, {
              flipX: facing === -1,
              scaleX: 0.46 + i * 0.03,
              scaleY: 0.22,
              targetScaleX: 0.52 + i * 0.03,
              targetScaleY: 0.24,
              blendAdd: false,
              alpha: 0.9,
              holdMs: 920,
              durationMs: 420,
            });
          }
          // 高耸厚重主烈焰柱（白芯金黄橙边斜冲喷发）
          this.spawnImg(this.hdKey('as_fire_blaze'), px, gy + 18, depth + 0.25 + i * 0.02, {
            originX: facing === 1 ? 0.34 : 0.66,
            originY: 0.88,
            flipX: facing === -1,
            scaleX: sc * 0.94,
            scaleY: sc * 0.84,
            targetScaleX: sc * 1.24,
            targetScaleY: sc * 1.28,
            blendAdd: true,
            alpha: 0.98,
            holdMs: 220,
            durationMs: 420,
          });
          // 底层高亮度白炽核焰增强对比感
          this.spawnImg(this.hdKey('as_fire_pillar'), px + facing * 8, gy + 12, depth + 0.32 + i * 0.02, {
            originY: 0.9,
            scaleX: sc * 0.58,
            scaleY: sc * 0.72,
            targetScaleX: sc * 0.76,
            targetScaleY: sc * 1.08,
            tint: 0xffe9a6,
            blendAdd: true,
            alpha: 0.76,
            holdMs: 160,
            durationMs: 360,
          });
        });
      }
      this.shake(150, 0.0028);
      return;
    }

    // 8. 极炎·裂波剑（H 大火，1:1 复刻端游 1637133373_571511.gif 超高黑白橙对比三幕核爆大招！）：
    //    幕 1（0~220ms）：霸体蓄力重挥炽红弧形焰斩（对应规则第 6 tick = 100ms）；
    //    幕 2（200~1460ms）：前方轰然裂开极深炭黑焦土龟裂 + 极亮白橙岩浆脉络大阵 as_jiyan_fissure（NORMAL 实色强黑白橙反差！）持续 5 段熔岩灼烧；
    //    幕 3（1460~2450ms）：整片裂地猛然爆发铺满屏幕高度的纯白炽核 + 金黄炽红 + 翻卷漆黑浓烟通天核爆火柱 as_jiyan_eruption（精准对齐第 88 tick = 1467ms），散去后留下深邃焦黑裂地坑 as_jiyan_crater！
    if (base === AS.jiyan) {
      const cx = x + facing * (ASURA_NUMBERS.fire.length * 0.52);

      // 幕 1（0~220ms）：霸体蓄力重挥巨大炽红火焰弧斩
      this.spawnImg(smFxKey('slash_gold_crescent'), x + facing * 48, sy - 10, depth + 0.45, {
        flipX: facing === -1,
        angle: facing * 18,
        scaleX: 0.88,
        scaleY: 0.96,
        tint: 0xff4c1a,
        blendAdd: true,
        dx: facing * 54,
        durationMs: 220,
      });

      // 幕 2（200~1480ms）：广域 2.5D 椭圆极深炭黑焦土岩浆裂地网（NORMAL 实色渲染，保留强烈黑白橙反差！）
      this.after(180, () => {
        const fissureKey = this.hdKey('as_jiyan_fissure');
        if (this.scene.textures.exists(fissureKey)) {
          const fissure = this.createGroundRing(fissureKey, cx, gy + 6, false);
          fissure.container.setDepth(depth - 0.34).setScale(1, 0.44);
          fissure.disc.setScale(0.32, 0.32).setAlpha(0.25);
          this.transients.add(fissure.container);
          this.scene.tweens.add({
            targets: fissure.disc,
            scaleX: 1.06,
            scaleY: 1.06,
            alpha: 0.98,
            duration: 240,
            ease: 'Back.easeOut',
            onComplete: () => {
              if (!fissure.container.scene) return;
              // 熔岩脉络呼吸蓄能 1.0s 后交棒给核爆与陨石坑
              this.scene.tweens.add({
                targets: fissure.disc,
                scaleX: 1.14,
                scaleY: 1.14,
                duration: 1020,
                ease: 'Sine.easeIn',
                onComplete: () => {
                  if (!fissure.container.scene) return;
                  this.scene.tweens.add({
                    targets: fissure.disc,
                    alpha: 0,
                    duration: 220,
                    onComplete: () => {
                      this.transients.delete(fissure.container);
                      if (fissure.container.scene) fissure.container.destroy();
                    },
                  });
                },
              });
            },
          });
        }
        // 裂地灼烧期：阵内翻涌 5 波滚烫熔岩喷焰 + 轻震屏（对齐 18~74 tick 5 段熔岩跳字）
        for (let i = 0; i < 5; i++) {
          this.after(80 + i * 220, () => {
            const ang = (Math.PI * 2 * i) / 5 + 0.35;
            const px = cx + Math.cos(ang) * (92 + (i % 2) * 44);
            const py = gy + Math.sin(ang) * 42;
            this.spawnImg(this.hdKey('as_fire_pillar'), px, py + 12, Math.round(y + Math.sin(ang) * 42) + 2.7, {
              originY: 0.9,
              scaleX: 0.42,
              scaleY: 0.48,
              targetScaleX: 0.62,
              targetScaleY: 0.88,
              blendAdd: true,
              alpha: 0.9,
              holdMs: 120,
              durationMs: 260,
            });
            this.shake(90, 0.0018);
          });
        }
      });

      // 幕 3（1460ms，精准对齐规则层第 88 tick = 1467ms 终结核爆！）：120ms 极速冲天喷发 → 全尺寸高潮定格 380ms → 380ms 淡出！
      this.after(1460, () => {
        const erKey = this.hdKey('as_jiyan_eruption');
        if (this.scene.textures.exists(erKey)) {
          const er = this.scene.add
            .image(cx, gy + 28, erKey)
            .setOrigin(0.5, 0.92)
            .setDepth(depth + 0.96)
            .setScale(0.84, 0.38)
            .setAlpha(1);
          this.transients.add(er);
          this.scene.tweens.add({
            targets: er,
            scaleX: 1.32,
            scaleY: 1.38,
            duration: 120,
            ease: 'Back.easeOut',
            onComplete: () => {
              this.after(380, () => {
                if (!er.scene) return;
                this.scene.tweens.add({
                  targets: er,
                  scaleX: 1.44,
                  scaleY: 1.48,
                  alpha: 0,
                  duration: 380,
                  ease: 'Quad.easeOut',
                  onComplete: () => {
                    this.transients.delete(er);
                    if (er.scene) er.destroy();
                  },
                });
              });
            },
          });
        }
        // 叠加中心强光爆冲增强瞬间炸裂冲击力（置底于火柱之下避免遮住黑烟对比）
        this.spawnImg(this.hdKey('as_tianlei_blast'), cx, gy - 46, depth + 0.88, {
          scaleX: 0.68,
          scaleY: 0.52,
          targetScaleX: 1.78,
          targetScaleY: 1.22,
          tint: 0xffb44c,
          blendAdd: true,
          alpha: 0.82,
          durationMs: 360,
        });
        // 核爆底部瞬间烙下深邃焦黑裂地陨石坑 as_jiyan_crater（NORMAL 实色 2.5D 椭圆，余烬渐散）
        const craterKey = this.hdKey('as_jiyan_crater');
        if (this.scene.textures.exists(craterKey)) {
          const crater = this.createGroundRing(craterKey, cx, gy + 8, false);
          crater.container.setDepth(depth - 0.38).setScale(1, 0.44);
          crater.disc.setScale(1.16, 1.16).setAlpha(0.95);
          this.transients.add(crater.container);
          this.after(950, () => {
            if (!crater.container.scene) return;
            this.scene.tweens.add({
              targets: crater.disc,
              alpha: 0,
              duration: 520,
              onComplete: () => {
                this.transients.delete(crater.container);
                if (crater.container.scene) crater.container.destroy();
              },
            });
          });
        }
        this.shake(320, 0.0052);
      });
      return;
    }

    // 9. 无双波：由规则层 wushuang_vortex 事件稳定驱动 4 阶段端游护石演出
    if (base === AS.wushuang) {
      return;
    }
  }

  playAsuraHit(x: number, y: number, z: number, crit: boolean, element?: string | null): void {
    const sy = this.screenY(y, z + 26);
    const depth = Math.round(y) + 4;
    const tint = element === 'ice' ? 0x7ce8ff : element === 'fire' ? 0xff9238 : crit ? 0xdcf8ff : 0x9edbff;
    this.spawnImg(combatFxKey(crit ? 'crit' : 'spark'), x, sy, depth, {
      scaleX: crit ? 0.72 : 0.48,
      scaleY: crit ? 0.72 : 0.48,
      angle: ((x + z) % 70) - 35,
      tint,
      blendAdd: true,
      durationMs: crit ? 180 : 130,
    });
  }

  playStatusTick(kind: 'shock' | 'freeze' | 'burn', x: number, y: number, z: number): void {
    const sy = this.screenY(y, z + 24);
    const depth = Math.round(y) + 3.8;
    if (kind === 'shock') {
      this.spawnImg(this.hdKey('as_lightning_bolt'), x, this.screenY(y, 0) + 6, depth, {
        originY: 0.94,
        scaleX: 0.2,
        scaleY: 0.28,
        blendAdd: true,
        alpha: 0.88,
        durationMs: 170,
      });
      return;
    }
    const tint = kind === 'freeze' ? 0x62dcff : 0xff7b29;
    this.spawnImg(combatFxKey('spark'), x, sy, depth, {
      scaleX: 0.46,
      scaleY: 0.46,
      tint,
      blendAdd: true,
      alpha: 0.88,
      durationMs: 180,
    });
  }

  // ---------- 每帧与 AsuraCombatWorld 状态 1:1 同步 ----------

  sync(world: CombatWorld): void {
    const asWorld = world as Partial<AsuraCombatWorld>;
    if (typeof asWorld.isAsura !== 'function' || typeof asWorld.profileOf !== 'function') return;

    for (const entity of world.entities) {
      if (entity.kind !== 'player' || !asWorld.isAsura(entity)) continue;
      const profile = asWorld.profileOf(entity);
      if (!profile || !Array.isArray(profile.guiyinOrbs)) continue;
      let vis = this.visuals.get(entity.id);
      if (!vis) {
        vis = {
          budongOrbs: [],
          markOrbs: [],
          guiyinSprites: new Map(),
          guiyinSwirls: new Map(),
          zhareBoundRings: new Map(),
          frozenBlocks: new Map(),
          lastFxSeq: 0,
        };
        this.visuals.set(entity.id, vis);
      }

      const gy = this.screenY(entity.pos.y, 0);
      const sy = this.screenY(entity.pos.y, entity.pos.z);
      const depth = Math.round(entity.pos.y);

      // 1. 杀意波动：全新高清暗红细碎放射尖刺高频抖动光环（2.5D 椭圆贴地，范围扩大一倍 → 310px，细腻不挡视野）
      if (entity.buffs.has(AS_BUFF.shayi) && this.scene.textures.exists(this.hdKey('as_shayi_aura'))) {
        if (!vis.shayi) {
          const inner = this.scene.add.image(0, 0, this.hdKey('as_shayi_aura')).setBlendMode(Phaser.BlendModes.ADD);
          const outer = this.scene.add.image(0, 0, this.hdKey('as_shayi_aura')).setBlendMode(Phaser.BlendModes.ADD);
          const container = this.scene.add.container(entity.pos.x, gy, [inner, outer]);
          vis.shayi = { container, inner, outer };
        }
        // as_shayi_aura 有效尖刺外径约为 512px 画布的 76%（~390px），精确匹配 310px 半径
        const baseScale = (ASURA_NUMBERS.shayi.auraRadius * 2) / 390;
        const j1 = 0.97 + Math.sin(world.tick * 1.55) * 0.032 + Math.cos(world.tick * 3.1) * 0.018;
        const j2 = 1.01 + Math.sin(world.tick * 2.25 + 1.2) * 0.04;
        const microRotA = Math.sin(world.tick * 1.8) * 3.6 + (world.tick % 2 === 0 ? 1.2 : -1.2);
        const microRotB = -Math.cos(world.tick * 2.1) * 4.2 + (world.tick % 3 === 0 ? -1.5 : 1.5);
        vis.shayi.container
          .setVisible(true)
          .setPosition(entity.pos.x, gy + 2)
          .setDepth(depth - 0.65)
          .setScale(1, 0.44);
        vis.shayi.inner
          .setScale(baseScale * 0.94 * j1, baseScale * 0.94 * j1)
          .setAngle((world.tick * 0.25 + microRotA) % 360)
          .setAlpha(0.34 + Math.sin(world.tick * 1.9) * 0.06);
        vis.shayi.outer
          .setScale(baseScale * 1.03 * j2, baseScale * 1.03 * j2)
          .setAngle((-world.tick * 0.35 + microRotB + 17) % 360)
          .setAlpha(0.28 + Math.cos(world.tick * 2.6) * 0.07);
      } else if (vis.shayi) {
        vis.shayi.container.setVisible(false);
      }

      // 2. 天雷·降魔杵：高悬头顶（上移一个人高度 + 等比扩大一倍）的暗蓝雷云
      if (entity.buffs.has(AS_BUFF.jiangmoCloud) && this.scene.textures.exists(this.hdKey('as_jiangmo_cloud'))) {
        if (!vis.cloud) {
          vis.cloud = this.scene.add.image(entity.pos.x, sy - 236, this.hdKey('as_jiangmo_cloud'));
        }
        const bob = Math.sin(world.tick * 0.055) * 6;
        vis.cloud
          .setVisible(true)
          .setPosition(entity.pos.x - entity.facing * 10, sy - 236 + bob)
          .setDepth(depth + 6)
          .setScale(0.76, 0.76)
          .setAlpha(0.94);
      } else if (vis.cloud) {
        vis.cloud.setVisible(false);
      }

      // 3. 波动刻印：身后竖向圆环转圈（类似火影六道鸣人求道玉，默认 5 颗 / 大地 9 为 7 颗，高清立体灵珠）
      const marks = currentMarksOf(entity);
      while (vis.markOrbs.length < marks) {
        const orb = this.scene.add
          .image(entity.pos.x, sy - 58, this.hdKey('as_budong_orb'))
          .setBlendMode(Phaser.BlendModes.ADD);
        vis.markOrbs.push(orb);
      }
      const ringCenterX = entity.pos.x - entity.facing * 24;
      const ringCenterY = sy - 58;
      for (let i = 0; i < vis.markOrbs.length; i++) {
        const orb = vis.markOrbs[i]!;
        if (i >= marks) {
          orb.setVisible(false);
          continue;
        }
        const ang = world.tick * 0.048 + (Math.PI * 2 * i) / Math.max(1, marks) - Math.PI / 2;
        orb
          .setVisible(true)
          .setPosition(ringCenterX + Math.cos(ang) * 26, ringCenterY + Math.sin(ang) * 30)
          .setDepth(depth - 0.15)
          .setScale(0.115)
          .setAngle((world.tick * 3 + i * 60) % 360)
          .setAlpha(0.96);
      }

      // 4. 刀魂之卡赞（→+Space）：高清浓郁绯红古文字红阵（2.5D 明显扁椭圆透视自转）
      const kz = profile.kazanZone;
      if (kz && this.scene.textures.exists(this.hdKey('as_kazan_ring'))) {
        if (!vis.kazan) {
          vis.kazan = this.createGroundRing(this.hdKey('as_kazan_ring'), kz.x, this.screenY(kz.y, 0), true);
        }
        const fade = kz.remainingTicks < 60 ? kz.remainingTicks / 60 : 1;
        const s = (kz.radius * 2.15) / 512;
        vis.kazan.container
          .setVisible(true)
          .setPosition(kz.x, this.screenY(kz.y, 0) + 2)
          .setDepth(Math.round(kz.y) - 0.8)
          .setScale(1, 0.42);
        vis.kazan.disc
          .setScale(s, s)
          .setAngle((world.tick * 0.45) % 360)
          .setAlpha(0.88 * fade);
      } else if (vis.kazan) {
        vis.kazan.container.setVisible(false);
      }

      // 5. 修罗邪光斩已取消蓄力直接满大小发射，隐藏旧蓄力聚气环
      if (vis.chargeGlow) vis.chargeGlow.setVisible(false);

      // 6. 一觉暗天波动眼：暗黑天幕领域 + 头顶高清写实黑框白底猩红竖瞳魔眼 as_antian_redeye
      const hasAntian = entity.buffs.has(AS_BUFF.antian);
      this.antianActive = hasAntian;
      if (hasAntian) {
        if (!vis.antianDim) {
          vis.antianDim = this.scene.add
            .rectangle(0, 0, 2600, 1400, 0x05030a, 0.48)
            .setOrigin(0, 0)
            .setScrollFactor(0)
            .setDepth(-22);
        }
        vis.antianDim.setVisible(true);
        if (!vis.antianHeadEye && this.scene.textures.exists(this.hdKey('as_antian_redeye'))) {
          vis.antianHeadEye = this.scene.add.image(entity.pos.x, sy - 122, this.hdKey('as_antian_redeye'));
        }
        if (vis.antianHeadEye) {
          const eyePulse = 0.25 + Math.sin(world.tick * 0.1) * 0.018;
          vis.antianHeadEye
            .setVisible(true)
            .setPosition(entity.pos.x, sy - 122)
            .setDepth(depth + 4)
            .setScale(eyePulse)
            .setAlpha(0.95);
        }
      } else {
        if (vis.antianDim) vis.antianDim.setVisible(false);
        if (vis.antianHeadEye) vis.antianHeadEye.setVisible(false);
      }

      // 7. 鬼印珠：放大 0.5 倍纯白棉花糖核心 + 全新高清蓝紫星云螺旋气流外环 as_guiyin_vortex！
      const aliveGuiyin = new Set<number>();
      for (const orb of profile.guiyinOrbs) {
        aliveGuiyin.add(orb.id);
        let spr = vis.guiyinSprites.get(orb.id);
        if (!spr && this.scene.textures.exists(this.hdKey('as_guiyin_marshmallow'))) {
          spr = this.scene.add.image(orb.x, this.screenY(orb.y, orb.z), this.hdKey('as_guiyin_marshmallow'));
          vis.guiyinSprites.set(orb.id, spr);
        }
        let swirl = vis.guiyinSwirls.get(orb.id);
        if (!swirl && this.scene.textures.exists(this.hdKey('as_guiyin_vortex'))) {
          swirl = this.scene.add
            .image(orb.x, this.screenY(orb.y, orb.z), this.hdKey('as_guiyin_vortex'))
            .setBlendMode(Phaser.BlendModes.ADD);
          vis.guiyinSwirls.set(orb.id, swirl);
        }
        const pulse = orb.phase === 'stick' ? 1.04 + Math.sin(world.tick * 0.85) * 0.09 : 0.98;
        const sizeScale = ((orb.radius * 2.8) / 384) * pulse;
        const orbScreenY = this.screenY(orb.y, orb.z);
        if (spr) {
          spr
            .setPosition(orb.x, orbScreenY)
            .setDepth(Math.round(orb.y) + 2.8)
            .setScale(sizeScale * 0.64)
            .setAngle((world.tick * (orb.phase === 'stick' ? 22 : 7)) % 360)
            .setAlpha(0.98);
        }
        if (swirl) {
          swirl
            .setPosition(orb.x, orbScreenY)
            .setDepth(Math.round(orb.y) + 2.95)
            .setScale(sizeScale * 1.15)
            .setAngle((-world.tick * (orb.phase === 'stick' ? 20 : 12)) % 360)
            .setAlpha(0.94);
        }
      }
      for (const [id, spr] of vis.guiyinSprites) {
        if (!aliveGuiyin.has(id)) {
          vis.guiyinSprites.delete(id);
          if (spr.scene) spr.destroy();
        }
      }
      for (const [id, swirl] of vis.guiyinSwirls) {
        if (!aliveGuiyin.has(id)) {
          vis.guiyinSwirls.delete(id);
          if (swirl.scene) swirl.destroy();
        }
      }

      // 7b. 端游冰冻实体视觉：处于冰冻状态的敌人身上罩上高清多面体湛蓝晶体大冰雕 as_ice_spike
      const aliveFrozen = new Set<number>();
      for (const target of world.entities) {
        if (target.team === entity.team || target.state === 'dead' || !target.buffs.has(AS_BUFF.freeze)) continue;
        aliveFrozen.add(target.id);
        let blk = vis.frozenBlocks.get(target.id);
        if (!blk && this.scene.textures.exists(this.hdKey('as_ice_spike'))) {
          blk = this.scene.add
            .image(target.pos.x, this.screenY(target.pos.y, target.pos.z), this.hdKey('as_ice_spike'))
            .setOrigin(0.5, 0.92);
          vis.frozenBlocks.set(target.id, blk);
        }
        if (blk) {
          blk
            .setVisible(true)
            .setPosition(target.pos.x, this.screenY(target.pos.y, target.pos.z) + 10)
            .setDepth(Math.round(target.pos.y) + 3.05)
            .setScale(0.36, 0.42)
            .setTint(0x70ceff)
            .setAlpha(0.76);
        }
      }
      for (const [tid, blk] of vis.frozenBlocks) {
        if (!aliveFrozen.has(tid)) {
          vis.frozenBlocks.delete(tid);
          if (blk.scene) blk.destroy();
        }
      }

      // 8. 脱手「邪光波动阵（扎热）」：去掉地面圆盘！为每只被固定怪物身周套上全新高清纯白发光束缚圆环 as_zhare_bind
      const activeBoundTargets = new Map<number, { target: CombatWorld['entities'][number]; pulseFlash: number }>();
      for (const zone of profile.pulseZones) {
        if (asuraBaseSkillId(zone.skillId) !== AS.xieguangBodong || !zone.boundTargetIds) continue;
        const sincePulse = zone.counter;
        const pulseFlash = sincePulse < 7 ? 1 - sincePulse / 7 : 0;
        for (const tid of zone.boundTargetIds) {
          const target = world.get(tid);
          if (!target || target.state === 'dead') continue;
          activeBoundTargets.set(tid, { target, pulseFlash });
        }
      }
      for (const [tid, { target, pulseFlash }] of activeBoundTargets) {
        let ring = vis.zhareBoundRings.get(tid);
        if (!ring && this.scene.textures.exists(this.hdKey('as_zhare_bind'))) {
          ring = this.scene.add
            .image(target.pos.x, this.screenY(target.pos.y, target.pos.z + 34), this.hdKey('as_zhare_bind'))
            .setBlendMode(Phaser.BlendModes.ADD);
          vis.zhareBoundRings.set(tid, ring);
        }
        if (ring) {
          const breath = 0.96 + Math.sin(world.tick * 0.25) * 0.04 + pulseFlash * 0.22;
          ring
            .setVisible(true)
            .setPosition(target.pos.x, this.screenY(target.pos.y, target.pos.z + 34))
            .setDepth(Math.round(target.pos.y) + 3.2)
            .setScale(0.34 * breath, 0.34 * breath)
            .setAngle((world.tick * 3.2) % 360)
            .setAlpha(0.88 + pulseFlash * 0.12);
        }
      }
      for (const [tid, ring] of vis.zhareBoundRings) {
        if (!activeBoundTargets.has(tid)) {
          vis.zhareBoundRings.delete(tid);
          if (ring.scene) ring.destroy();
        }
      }

      // 9. 旧版「不动明王阵」（标杆原封保留！）：人物立于 2.5D 扁椭圆洋红大阵正中央 + 放大一倍的 5/7 颗暗紫炽核明王珠高速旋转
      const bd = profile.activeBudong;
      if (bd && this.scene.textures.exists(this.hdKey('as_budong_ring'))) {
        const visualSquash = 0.42;
        if (!vis.budongRing) {
          vis.budongRing = this.createGroundRing(this.hdKey('as_budong_ring'), bd.cx, this.screenY(bd.cy, 0), true);
        }
        const ringPulse = bd.phase === 'spin' ? 1.0 + Math.sin(bd.elapsedTicks * 0.32) * 0.04 : 0.92;
        const s = ((bd.radius * 2.15) / 512) * ringPulse;
        vis.budongRing.container
          .setVisible(true)
          .setPosition(bd.cx, this.screenY(bd.cy, 0) + 2)
          .setDepth(Math.round(bd.cy) - 0.5)
          .setScale(1, visualSquash);
        vis.budongRing.disc
          .setScale(s, s)
          .setAngle((bd.elapsedTicks * (bd.phase === 'spin' ? 3.2 : 1.0)) % 360)
          .setAlpha(0.95);

        while (vis.budongOrbs.length < bd.orbs.length) {
          const orb = this.scene.add
            .image(bd.cx, this.screenY(bd.cy, 54), this.hdKey('as_budong_orb'))
            .setBlendMode(Phaser.BlendModes.ADD);
          vis.budongOrbs.push(orb);
        }
        // 明王珠与被浮空怪物在规则层已统一按 orbitDepthRatio = 0.42 计算，直接使用 data.y 实现 1:1 像素级共轨！
        for (let i = 0; i < vis.budongOrbs.length; i++) {
          const spr = vis.budongOrbs[i]!;
          const data = bd.orbs[i];
          if (!data) {
            spr.setVisible(false);
            continue;
          }
          spr
            .setVisible(true)
            .setPosition(data.x, this.screenY(data.y, data.z))
            .setDepth(Math.round(data.y) + 2.9)
            .setScale(bd.phase === 'spin' ? 0.68 : 0.52)
            .setAngle((bd.elapsedTicks * 16 + i * 45) % 360)
            .setAlpha(0.98);
        }
      } else {
        if (vis.budongRing) vis.budongRing.container.setVisible(false);
        for (const orb of vis.budongOrbs) orb.setVisible(false);
      }

      // 10. 消费规则层一次性高清事件
      this.consumeFxEvents(profile, vis);
    }
  }

  private consumeFxEvents(profile: AsuraProfile, vis: PersistentAsuraVisuals): void {
    for (const ev of profile.fxEvents) {
      if (ev.seq <= vis.lastFxSeq) continue;
      vis.lastFxSeq = ev.seq;
      this.dispatchFxEvent(ev);
    }
  }

  private dispatchFxEvent(ev: AsuraFxEvent): void {
    const gy = this.screenY(ev.y, 0);
    const sy = this.screenY(ev.y, ev.z);
    const depth = Math.round(ev.y) + 3.2;

    switch (ev.kind) {
      case 'soft_cancel':
        this.spawnImg(this.hdKey('as_zhare_bind'), ev.x, sy - 34, depth + 0.6, {
          scaleX: 0.16,
          scaleY: 0.16,
          targetScaleX: 0.44,
          targetScaleY: 0.44,
          blendAdd: true,
          durationMs: 220,
        });
        break;

      case 'bodong_baofa': {
        // 波动爆发（W）：脚底全新高清绯红放射冲击环 as_baofa_ring + 3 条大幅放大的高清冰白猛龙神龙朝时钟 10/0/2 点冲出！
        this.spawnImg(this.hdKey('as_baofa_ring'), ev.x, gy + 2, depth - 0.15, {
          scaleX: 0.42,
          scaleY: 0.19,
          targetScaleX: 1.28,
          targetScaleY: 0.56,
          blendAdd: true,
          durationMs: 340,
        });
        const dragonKey = smFxKey('dragon_rush');
        const dirs: readonly { angle: number; flipY: boolean; dx: number; dy: number }[] = [
          { angle: -145, flipY: true, dx: -255, dy: -175 }, // 时钟 10 点方向
          { angle: -90, flipY: false, dx: 0, dy: -295 }, // 时钟 0 点（正上方）方向
          { angle: -35, flipY: false, dx: 255, dy: -175 }, // 时钟 2 点方向
        ];
        for (const d of dirs) {
          this.spawnImg(dragonKey, ev.x, sy - 34, depth + 0.88, {
            angle: d.angle,
            flipY: d.flipY,
            scaleX: 0.56,
            scaleY: 0.52,
            targetScaleX: 0.94,
            targetScaleY: 0.84,
            tint: 0xdcf8ff,
            blendAdd: true,
            dx: d.dx,
            dy: d.dy,
            durationMs: 440,
            ease: 'Quad.easeOut',
          });
        }
        this.shake(140, 0.0028);
        break;
      }

      case 'zhare_pulse':
        // 扎热每 0.5s 伤害脉冲已同步到每只怪物身周的高清白色束缚圆环闪耀，不画地面圆盘
        break;

      case 'wushuang_vortex': {
        // 无双波（护石 4 阶段全高清 PNG）：
        //   阶段 1：冰蓝球形吸怪波罩 as_wushuang_dome
        //   阶段 2~3：前方 140px 地面 2.5D 椭圆高清漩涡（冰蓝 as_guiyin_vortex → 紫白高速大漩涡 as_wushuang_vortex）
        //   阶段 4：终结巨型冰蓝球形雷电罩 + 正中炽白金橙垂直裂空斩柱 as_tianlei_beam + 蓝紫电爆！
        const vx = ev.x + ev.facing * 140;
        this.spawnImg(this.hdKey('as_wushuang_dome'), ev.x, sy - 24, depth + 0.35, {
          scaleX: 0.54,
          scaleY: 0.48,
          targetScaleX: 0.96,
          targetScaleY: 0.82,
          alpha: 0.88,
          blendAdd: true,
          durationMs: 240,
        });

        this.after(65, () => {
          const blueRing = this.createGroundRing(this.hdKey('as_guiyin_vortex'), vx, gy + 2, true);
          blueRing.container.setDepth(depth - 0.14).setScale(1, 0.42);
          blueRing.disc.setScale(0.56, 0.56).setAlpha(0.94);
          this.transients.add(blueRing.container);
          this.scene.tweens.add({
            targets: blueRing.disc,
            scaleX: 1.05,
            scaleY: 1.05,
            angle: 220,
            alpha: 0,
            duration: 210,
            onComplete: () => {
              this.transients.delete(blueRing.container);
              if (blueRing.container.scene) blueRing.container.destroy();
            },
          });

          const violetRing = this.createGroundRing(this.hdKey('as_wushuang_vortex'), vx, gy + 2, true);
          violetRing.container.setDepth(depth - 0.1).setScale(1, 0.42);
          violetRing.disc.setScale(0.62, 0.62).setAlpha(0.15);
          this.transients.add(violetRing.container);
          this.scene.tweens.add({
            targets: violetRing.disc,
            scaleX: 1.24,
            scaleY: 1.24,
            angle: 560,
            alpha: 0.98,
            duration: 360,
            onComplete: () => {
              if (!violetRing.container.scene) return;
              this.scene.tweens.add({
                targets: violetRing.disc,
                scaleX: 0.36,
                scaleY: 0.36,
                alpha: 0,
                duration: 120,
                onComplete: () => {
                  this.transients.delete(violetRing.container);
                  if (violetRing.container.scene) violetRing.container.destroy();
                },
              });
            },
          });
        });

        this.after(450, () => {
          this.spawnImg(this.hdKey('as_wushuang_dome'), vx, gy - 54, depth + 0.72, {
            scaleX: 0.64,
            scaleY: 0.64,
            targetScaleX: 1.26,
            targetScaleY: 1.26,
            blendAdd: true,
            durationMs: 320,
          });
          // 正中炽白金橙垂直裂空斩大爆裂
          this.spawnImg(this.hdKey('as_tianlei_beam'), vx, gy + 24, depth + 0.9, {
            originY: 0.88,
            scaleX: 1.25,
            scaleY: 0.92,
            targetScaleX: 1.65,
            targetScaleY: 1.12,
            blendAdd: true,
            holdMs: 90,
            durationMs: 260,
          });
          this.spawnImg(this.hdKey('as_lightning_bolt'), vx, gy + 12, depth + 0.85, {
            originY: 0.94,
            scaleX: 0.78,
            scaleY: 0.92,
            tint: 0x9ce6ff,
            blendAdd: true,
            durationMs: 260,
          });
          this.spawnImg(this.hdKey('as_tianlei_blast'), vx, gy - 16, depth + 0.68, {
            scaleX: 0.48,
            scaleY: 0.32,
            targetScaleX: 1.22,
            targetScaleY: 0.74,
            tint: 0xd0dcff,
            blendAdd: true,
            durationMs: 320,
          });
          this.shake(200, 0.0034);
        });
        break;
      }

      case 'xieguang_wave': {
        // 修罗邪光斩（G）：全新高清「纯白内锋 + 冰蓝电弧体 + 炽亮金橙镶边」超级新月 as_xieguang_gold！
        // 速度降至 0.5×：满蓄/柔化 = ≥2 倍人物高度、1840ms 沉稳慢推 0.8 屏 (768px)；未蓄力 760ms
        const full = Boolean(ev.fullCharged);
        const travel = full ? ASURA_NUMBERS.xieguang.fullReach : (ev.reach ?? ASURA_NUMBERS.xieguang.unChargedReach) * 0.92;
        const startX = ev.x + ev.facing * 56;
        const waveY = gy - (full ? 74 : 42);
        const flyMs = full ? 1840 : 760;
        // 主体：全新高清金边超级新月 PNG
        this.spawnImg(this.hdKey('as_xieguang_gold'), startX, waveY, depth + 0.45, {
          flipX: ev.facing === -1,
          scaleX: full ? 0.82 : 0.36,
          scaleY: full ? 0.96 : 0.42,
          targetScaleX: full ? 0.96 : 0.44,
          targetScaleY: full ? 1.12 : 0.48,
          blendAdd: true,
          alpha: 1,
          dx: ev.facing * travel,
          durationMs: flyMs,
          ease: 'Linear',
        });
        // 满蓄加一层柔和蓝紫电弧拖尾增强厚重感
        if (full) {
          this.spawnImg(this.hdKey('as_xieguang_crescent'), startX - ev.facing * 14, waveY, depth + 0.38, {
            flipX: ev.facing === -1,
            scaleX: 0.76,
            scaleY: 0.88,
            targetScaleX: 0.88,
            targetScaleY: 1.02,
            blendAdd: true,
            alpha: 0.48,
            dx: ev.facing * travel,
            durationMs: flyMs,
            ease: 'Linear',
          });
          this.shake(160, 0.003);
        }
        break;
      }

      case 'guiyin_explode':
        // 鬼印珠终结：炽亮金橙纯白大火球干净利落爆裂
        this.spawnImg(this.hdKey('as_fire_orb'), ev.x, sy, depth + 0.55, {
          scaleX: 0.48,
          scaleY: 0.48,
          targetScaleX: 1.15,
          targetScaleY: 1.15,
          blendAdd: true,
          durationMs: 280,
        });
        this.spawnImg(this.hdKey('as_tianlei_blast'), ev.x, sy, depth + 0.65, {
          scaleX: 0.44,
          scaleY: 0.44,
          targetScaleX: 1.0,
          targetScaleY: 1.0,
          tint: 0xffd27a,
          blendAdd: true,
          durationMs: 260,
        });
        this.shake(150, 0.0028);
        break;

      case 'budong_explode': {
        // 旧版不动明王阵握拳终结：5/7 颗明王珠直接在各自当前轨道坐标原地同步炸裂（与怪物共轨）
        const points = ev.orbPoints ?? [{ x: ev.x, y: ev.y, z: ev.z }];
        for (const p of points) {
          const psy = this.screenY(p.y, p.z);
          this.spawnImg(this.hdKey('as_budong_boom'), p.x, psy, Math.round(p.y) + 3.8, {
            scaleX: 0.62,
            scaleY: 0.62,
            targetScaleX: 1.18,
            targetScaleY: 1.18,
            blendAdd: true,
            durationMs: 340,
          });
        }
        this.spawnImg(this.hdKey('as_budong_ring'), ev.x, gy, depth, {
          scaleX: 0.96,
          scaleY: 0.42,
          targetScaleX: 1.28,
          targetScaleY: 0.56,
          blendAdd: true,
          durationMs: 340,
        });
        this.shake(220, 0.0038);
        break;
      }

      case 'tianlei_nuke': {
        // E 天雷·波动剑（范围 +60% 至 768px，演出精准 1.0 秒）：
        //   阶段 1（0~680ms）：在广阔范围内 4 个不规则高低立体位置召唤 4 颗「螺旋丸」风格 3 层狂转电光球体 + 2.5D 大阵；
        //   阶段 2（680~1000ms）：4 颗螺旋丸球体瞬间同时引爆，垂直天雷 + 狂暴雷网席卷全域！
        const reach = ev.reach ?? ASURA_NUMBERS.tianlei.reach;
        const rx = reach * 0.46;

        // 地面 2.5D 椭圆范围阵（按扩大 60% 后的范围等比放大）
        const starRing = this.createGroundRing(this.hdKey('as_tianlei_star'), ev.x, gy + 4, true);
        const s0 = (rx * 2.1) / 512;
        starRing.container.setDepth(depth - 0.25).setScale(1, 0.42);
        starRing.disc.setScale(s0 * 0.72, s0 * 0.72).setAlpha(0.85);
        this.transients.add(starRing.container);
        this.scene.tweens.add({
          targets: starRing.disc,
          scaleX: s0 * 1.06,
          scaleY: s0 * 1.06,
          angle: 34,
          duration: 680,
          ease: 'Quad.easeOut',
          onComplete: () => {
            if (!starRing.container.scene) return;
            this.scene.tweens.add({
              targets: starRing.disc,
              alpha: 0,
              duration: 320,
              onComplete: () => {
                this.transients.delete(starRing.container);
                if (starRing.container.scene) starRing.container.destroy();
              },
            });
          },
        });

        // 4 颗「螺旋丸」立体不规则分布坐标（不同 X、不同纵深 Y、不同悬空高度 Z，立体层次拉满！）
        const rasengans: readonly { x: number; y: number; scale: number }[] = [
          { x: ev.x - rx * 0.68, y: gy - 118, scale: 1.06 }, // 左后高空大球
          { x: ev.x - rx * 0.16, y: gy - 42, scale: 0.94 }, // 中左低空近球
          { x: ev.x + rx * 0.28, y: gy - 148, scale: 1.12 }, // 中右最高主球
          { x: ev.x + rx * 0.72, y: gy - 70, scale: 1.0 }, // 右前中空球
        ];

        for (let i = 0; i < rasengans.length; i++) {
          const rg = rasengans[i]!;
          const dBase = depth + 0.55 + i * 0.04;
          // 螺旋丸外层：高速逆向狂转电光天蓝查克拉气流漩涡
          this.spawnImg(this.hdKey('as_guiyin_vortex'), rg.x, rg.y, dBase + 0.02, {
            scaleX: 0.22 * rg.scale,
            scaleY: 0.22 * rg.scale,
            targetScaleX: 0.56 * rg.scale,
            targetScaleY: 0.56 * rg.scale,
            tint: 0x72e8ff,
            angle: i * 45,
            targetAngle: i * 45 - 640,
            blendAdd: true,
            alpha: 0.96,
            holdMs: 0,
            durationMs: 680,
            targetAlpha: 0.96,
            ease: 'Cubic.easeOut',
          });
          // 螺旋丸中层：高速正向狂转电光冰蓝雷球
          this.spawnImg(this.hdKey('as_tianlei_orb'), rg.x, rg.y, dBase + 0.01, {
            scaleX: 0.18 * rg.scale,
            scaleY: 0.18 * rg.scale,
            targetScaleX: 0.46 * rg.scale,
            targetScaleY: 0.46 * rg.scale,
            angle: 0,
            targetAngle: 520,
            blendAdd: true,
            alpha: 0.98,
            durationMs: 680,
            targetAlpha: 0.98,
            ease: 'Cubic.easeOut',
          });
          // 螺旋丸炽白高密核
          this.spawnImg(this.hdKey('as_guiyin_marshmallow'), rg.x, rg.y, dBase, {
            scaleX: 0.12 * rg.scale,
            scaleY: 0.12 * rg.scale,
            targetScaleX: 0.28 * rg.scale,
            targetScaleY: 0.28 * rg.scale,
            blendAdd: true,
            alpha: 0.98,
            durationMs: 680,
            targetAlpha: 0.98,
            ease: 'Cubic.easeOut',
          });
          // 每颗球顶部微弱落雷充能牵引
          this.after(140 + i * 70, () => {
            this.spawnImg(this.hdKey('as_lightning_bolt'), rg.x, rg.y + 24, dBase + 0.05, {
              originY: 0.94,
              scaleX: 0.36,
              scaleY: 0.64,
              tint: 0x9ceeff,
              blendAdd: true,
              durationMs: 240,
            });
          });
        }

        // 阶段 2（680ms ~ 1000ms）：4 颗螺旋丸球体瞬间同时大爆炸！
        this.after(680, () => {
          for (let i = 0; i < rasengans.length; i++) {
            const rg = rasengans[i]!;
            this.spawnImg(this.hdKey('as_budong_boom'), rg.x, rg.y, depth + 0.88, {
              scaleX: 0.54 * rg.scale,
              scaleY: 0.54 * rg.scale,
              targetScaleX: 1.38 * rg.scale,
              targetScaleY: 1.38 * rg.scale,
              tint: 0x8ee6ff,
              blendAdd: true,
              durationMs: 320,
            });
            this.spawnImg(this.hdKey('as_tianlei_blast'), rg.x, rg.y, depth + 0.92, {
              scaleX: 0.42 * rg.scale,
              scaleY: 0.42 * rg.scale,
              targetScaleX: 1.15 * rg.scale,
              targetScaleY: 1.15 * rg.scale,
              tint: 0xc8f4ff,
              blendAdd: true,
              durationMs: 320,
            });
            this.spawnImg(this.hdKey('as_lightning_bolt'), rg.x, gy + 12, depth + 0.86, {
              originY: 0.94,
              angle: (i - 1.5) * 12,
              scaleX: 0.82,
              scaleY: 1.08,
              tint: i % 2 === 0 ? 0xaee8ff : 0xd4c2ff,
              blendAdd: true,
              durationMs: 300,
            });
          }
          // 覆盖 768px 全域的中心雷暴总核爆（320ms 干净收束，整套精准 1.0 秒！）
          this.spawnImg(this.hdKey('as_tianlei_blast'), ev.x, gy - 26, depth + 0.96, {
            scaleX: 0.86,
            scaleY: 0.46,
            targetScaleX: 2.05,
            targetScaleY: 1.06,
            tint: 0xcce8ff,
            blendAdd: true,
            durationMs: 320,
          });
          this.shake(260, 0.0044);
        });
        break;
      }

      case 'jiangmo_auto_bolt':
        this.spawnImg(this.hdKey('as_lightning_bolt'), ev.x, gy + 8, depth + 0.35, {
          originY: 0.94,
          scaleX: 0.42,
          scaleY: 0.92,
          blendAdd: true,
          durationMs: 210,
        });
        break;

      case 'leishen_bolt':
        this.spawnImg(this.hdKey('as_lightning_bolt'), ev.x, gy + 8, depth + 0.35, {
          originY: 0.94,
          scaleX: 0.3,
          scaleY: 0.58,
          blendAdd: true,
          durationMs: 180,
        });
        break;

      case 'jiangmo_slam': {
        // ↓+Space 天雷·降魔杵主动一击（全高清 PNG 1:1 复刻端游 F30~F45）：
        //   阶段 1：高空深蓝雷云 as_jiangmo_cloud + 巨大发光冰白古老雷字符印 as_vajra_rune + 地面 2.5D 聚能环
        //   阶段 2：冰白圆环炸开 + 巨型鎏金三股金刚降魔杵 as_vajra 垂直贯刺大地！
        //   阶段 3：蓝白通天巨雷贯通天地 + 两侧电蛇
        //   阶段 4：终结炽金纯白雷暴大爆炸！
        this.spawnImg(this.hdKey('as_jiangmo_cloud'), ev.x, gy - 265, depth + 0.65, {
          scaleX: 0.72,
          scaleY: 0.64,
          targetScaleX: 0.96,
          targetScaleY: 0.82,
          blendAdd: false,
          alpha: 0.92,
          holdMs: 280,
          durationMs: 260,
        });
        this.spawnImg(this.hdKey('as_vajra_rune'), ev.x, gy - 285, depth + 0.74, {
          scaleX: 0.46,
          scaleY: 0.46,
          targetScaleX: 0.78,
          targetScaleY: 0.78,
          blendAdd: true,
          holdMs: 160,
          durationMs: 200,
        });
        this.spawnImg(this.hdKey('as_zhare_bind'), ev.x, gy + 2, depth - 0.1, {
          scaleX: 0.64,
          scaleY: 0.27,
          targetScaleX: 1.12,
          targetScaleY: 0.48,
          tint: 0x9ce8ff,
          blendAdd: true,
          durationMs: 250,
        });

        this.after(95, () => {
          this.spawnImg(this.hdKey('as_zhare_bind'), ev.x, gy - 210, depth + 0.78, {
            scaleX: 0.28,
            scaleY: 0.28,
            targetScaleX: 1.05,
            targetScaleY: 1.05,
            tint: 0xb8f4ff,
            blendAdd: true,
            durationMs: 220,
          });
          // 巨型鎏金三股金刚降魔杵垂直刺地
          this.spawnImg(combatFxKey('as_vajra'), ev.x, gy - 135, depth + 0.88, {
            originY: 0.94,
            scaleX: 1.48,
            scaleY: 1.38,
            targetScaleX: 1.76,
            targetScaleY: 1.66,
            blendAdd: false,
            alpha: 1,
            dy: 148,
            holdMs: 240,
            durationMs: 220,
            ease: 'Cubic.easeIn',
          });
          // 叠加一层炽金光晕让金刚杵更加耀眼
          this.spawnImg(this.hdKey('as_tianlei_beam'), ev.x, gy - 90, depth + 0.84, {
            originY: 0.94,
            scaleX: 0.85,
            scaleY: 0.95,
            blendAdd: true,
            alpha: 0.65,
            dy: 100,
            holdMs: 140,
            durationMs: 220,
            ease: 'Cubic.easeIn',
          });
        });

        this.after(230, () => {
          this.spawnImg(this.hdKey('as_lightning_bolt'), ev.x, gy + 14, depth + 0.94, {
            originY: 0.94,
            scaleX: 1.12,
            scaleY: 1.15,
            blendAdd: true,
            holdMs: 120,
            durationMs: 260,
          });
          this.spawnImg(this.hdKey('as_lightning_bolt'), ev.x - 95, gy + 10, depth + 0.9, {
            originY: 0.94,
            angle: -18,
            scaleX: 0.56,
            scaleY: 0.84,
            blendAdd: true,
            durationMs: 230,
          });
          this.spawnImg(this.hdKey('as_lightning_bolt'), ev.x + 95, gy + 10, depth + 0.9, {
            originY: 0.94,
            angle: 18,
            scaleX: 0.56,
            scaleY: 0.84,
            blendAdd: true,
            durationMs: 230,
          });
          this.shake(240, 0.0042);
        });

        this.after(310, () => {
          this.spawnImg(this.hdKey('as_tianlei_blast'), ev.x, gy - 10, depth + 1.0, {
            scaleX: 0.62,
            scaleY: 0.34,
            targetScaleX: 1.56,
            targetScaleY: 0.78,
            tint: 0xffe49e,
            blendAdd: true,
            durationMs: 380,
          });
          this.spawnImg(this.hdKey('as_fire_orb'), ev.x, gy - 16, depth + 0.96, {
            scaleX: 0.44,
            scaleY: 0.25,
            targetScaleX: 1.38,
            targetScaleY: 0.62,
            tint: 0xfff0b8,
            blendAdd: true,
            durationMs: 320,
          });
        });
        break;
      }

      case 'antian_open':
        this.spawnImg(this.hdKey('as_baofa_ring'), ev.x, gy, depth + 0.2, {
          scaleX: 0.36,
          scaleY: 0.16,
          targetScaleX: 1.38,
          targetScaleY: 0.6,
          blendAdd: true,
          durationMs: 360,
        });
        this.spawnImg(this.hdKey('as_antian_redeye'), ev.x, sy - 96, depth + 0.9, {
          scaleX: 0.36,
          scaleY: 0.36,
          targetScaleX: 0.56,
          targetScaleY: 0.56,
          blendAdd: false,
          holdMs: 280,
          durationMs: 320,
        });
        this.shake(180, 0.003);
        break;

      case 'antian_wheel': {
        // 一觉平 X 第 3 段「波动眼·滚轮（1:1 复刻视频 00:37~00:42）」：前 500ms 满亮度高速旋转滚压，末尾 200ms 利落收束！
        const travel = ev.reach ?? 380;
        const startX = ev.x + ev.facing * 56;
        const wheelY = gy - 50;
        const wKey = this.hdKey('as_antian_wheel_hd');
        if (this.scene.textures.exists(wKey)) {
          const core = this.scene.add
            .image(startX, wheelY, wKey)
            .setDepth(depth + 0.52)
            .setScale(0.52, 0.52)
            .setAlpha(1);
          const glow = this.scene.add
            .image(startX, wheelY, wKey)
            .setDepth(depth + 0.54)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setScale(0.54, 0.54)
            .setAlpha(0.58);
          this.transients.add(core);
          this.transients.add(glow);
          for (const spr of [core, glow]) {
            this.scene.tweens.add({
              targets: spr,
              x: startX + ev.facing * (travel * 0.78),
              scaleX: 0.68,
              scaleY: 0.68,
              angle: ev.facing * 560,
              duration: 500,
              ease: 'Linear',
              onComplete: () => {
                if (!spr.scene) return;
                this.scene.tweens.add({
                  targets: spr,
                  x: startX + ev.facing * travel,
                  angle: ev.facing * 760,
                  alpha: 0,
                  duration: 200,
                  ease: 'Quad.easeOut',
                  onComplete: () => {
                    this.transients.delete(spr);
                    if (spr.scene) spr.destroy();
                  },
                });
              },
            });
          }
        }
        break;
      }

      case 'antian_finisher': {
        // 一觉二次释放开眼终结（~2.1s 震撼三幕 + 真实立体玻璃碎屏，彻底杜绝面条细线与细柱！）：
        //   幕 1（0~750ms）：暗黑压幕 + 14 只写实魔眼逐波怒睁凝视 + 中心紫蓝空间引力漩涡高速收缩蓄压；
        //   幕 2（750~1320ms，精准对齐第 46 tick）：冷白强闪 → 全屏真实立体裂镜碎屏 as_shatter_glass 轰然炸裂并高频震颤定格；
        //   幕 3（1320~2150ms，精准对齐第 80 tick 终爆高伤）：几十块立体棱镜玻璃碎片 as_shatter_shards 向四周高速崩飞 + 中心纯白炽核电光金蓝大核爆！
        const cam = this.scene.cameras.main;
        const eyeKey = this.hdKey('as_antian_redeye');
        const eyeCoords: readonly [number, number][] = [
          [-310, -210], [-180, -240], [-45, -205], [90, -238], [220, -208], [330, -225],
          [-265, -130], [-130, -148], [10, -126], [145, -146], [280, -128],
          [-195, -52], [20, -48], [215, -54],
        ];
        // 终结期独立暗黑压幕（确保暗黑底色衬出极致璀璨的真实裂镜反光！）
        const finDim = this.scene.add
          .rectangle(0, 0, cam.width + 200, cam.height + 200, 0x04030c, 0.62)
          .setOrigin(0, 0)
          .setScrollFactor(0)
          .setDepth(9050);
        this.transients.add(finDim);
        this.after(1520, () => {
          if (!finDim.scene) return;
          this.scene.tweens.add({
            targets: finDim,
            alpha: 0,
            duration: 540,
            onComplete: () => {
              this.transients.delete(finDim);
              if (finDim.scene) finDim.destroy();
            },
          });
        });

        // 幕 1（0~750ms）：14 只写实魔眼怒睁 + 中心空间引力漩涡收缩蓄压
        const pullRing = this.createGroundRing(this.hdKey('as_guiyin_vortex'), ev.x, gy - 40, true);
        pullRing.container.setDepth(9080).setScale(1, 0.85);
        pullRing.disc.setScale(1.85, 1.85).setTint(0x88dcff).setAlpha(0.75);
        this.transients.add(pullRing.container);
        this.scene.tweens.add({
          targets: pullRing.disc,
          scaleX: 0.24,
          scaleY: 0.24,
          angle: -540,
          alpha: 0.96,
          duration: 740,
          ease: 'Cubic.easeIn',
          onComplete: () => {
            this.transients.delete(pullRing.container);
            if (pullRing.container.scene) pullRing.container.destroy();
          },
        });

        if (this.scene.textures.exists(eyeKey)) {
          for (let i = 0; i < eyeCoords.length; i++) {
            const [ox, oy] = eyeCoords[i]!;
            this.after((i % 5) * 75, () => {
              const sc = 0.28 + (i % 3) * 0.08;
              const eye = this.scene.add
                .image(ev.x + ox, gy + oy, eyeKey)
                .setDepth(9100 + i * 0.1)
                .setScale(sc * 0.82, sc * 0.06)
                .setAlpha(0.95);
              this.transients.add(eye);
              this.scene.tweens.add({
                targets: eye,
                scaleX: sc * 1.08,
                scaleY: sc * 1.08,
                duration: 185,
                ease: 'Back.easeOut',
                onComplete: () => {
                  this.after(680, () => {
                    if (!eye.scene) return;
                    this.scene.tweens.add({
                      targets: eye,
                      scaleX: sc * 1.32,
                      scaleY: sc * 1.32,
                      alpha: 0,
                      duration: 300,
                      ease: 'Quad.easeOut',
                      onComplete: () => {
                        this.transients.delete(eye);
                        if (eye.scene) eye.destroy();
                      },
                    });
                  });
                },
              });
            });
          }
        }

        // 幕 2（750~1320ms）：冷白破镜瞬闪 + 真实立体全屏镜面碎屏 as_shatter_glass 轰然炸开并定格震颤！
        this.after(750, () => {
          const flash = this.scene.add
            .rectangle(0, 0, cam.width + 100, cam.height + 100, 0xe8f8ff, 0.58)
            .setOrigin(0, 0)
            .setScrollFactor(0)
            .setDepth(9380);
          this.transients.add(flash);
          this.scene.tweens.add({
            targets: flash,
            alpha: 0,
            duration: 180,
            onComplete: () => {
              this.transients.delete(flash);
              if (flash.scene) flash.destroy();
            },
          });

          const glassKey = this.hdKey('as_shatter_glass');
          if (this.scene.textures.exists(glassKey)) {
            const sx = cam.width / 1280;
            const sy2 = cam.height / 720;
            const glass = this.scene.add
              .image(cam.width * 0.5, cam.height * 0.5, glassKey)
              .setScrollFactor(0)
              .setDepth(9340)
              .setScale(sx * 0.88, sy2 * 0.88)
              .setAlpha(0.98);
            const glassGlow = this.scene.add
              .image(cam.width * 0.5, cam.height * 0.5, glassKey)
              .setScrollFactor(0)
              .setDepth(9345)
              .setBlendMode(Phaser.BlendModes.ADD)
              .setScale(sx * 0.88, sy2 * 0.88)
              .setAlpha(0.68);
            this.transients.add(glass);
            this.transients.add(glassGlow);
            for (const layer of [glass, glassGlow]) {
              this.scene.tweens.add({
                targets: layer,
                scaleX: sx * 1.02,
                scaleY: sy2 * 1.02,
                duration: 95,
                ease: 'Back.easeOut',
                onComplete: () => {
                  this.after(475, () => {
                    if (!layer.scene) return;
                    this.scene.tweens.add({
                      targets: layer,
                      scaleX: sx * 1.18,
                      scaleY: sy2 * 1.18,
                      alpha: 0,
                      duration: 240,
                      ease: 'Cubic.easeIn',
                      onComplete: () => {
                        this.transients.delete(layer);
                        if (layer.scene) layer.destroy();
                      },
                    });
                  });
                },
              });
            }
          }
          this.shake(300, 0.0048);
        });

        // 幕 3（1320~2150ms，精准对齐第 80 tick 终结核爆！）：立体棱镜玻璃碎片高速崩飞 + 纯白炽核电光空间大核爆！
        this.after(1320, () => {
          const sx = cam.width / 1280;
          const sy2 = cam.height / 720;
          const shardsKey = this.hdKey('as_shatter_shards');
          if (this.scene.textures.exists(shardsKey)) {
            const shards = this.scene.add
              .image(cam.width * 0.5, cam.height * 0.5, shardsKey)
              .setScrollFactor(0)
              .setDepth(9360)
              .setScale(sx * 0.78, sy2 * 0.78)
              .setAlpha(1);
            const shardsAdd = this.scene.add
              .image(cam.width * 0.5, cam.height * 0.5, shardsKey)
              .setScrollFactor(0)
              .setDepth(9365)
              .setBlendMode(Phaser.BlendModes.ADD)
              .setScale(sx * 0.82, sy2 * 0.82)
              .setAlpha(0.75);
            this.transients.add(shards);
            this.transients.add(shardsAdd);
            for (const layer of [shards, shardsAdd]) {
              this.scene.tweens.add({
                targets: layer,
                scaleX: sx * 1.42,
                scaleY: sy2 * 1.42,
                alpha: 0,
                duration: 680,
                ease: 'Cubic.easeOut',
                onComplete: () => {
                  this.transients.delete(layer);
                  if (layer.scene) layer.destroy();
                },
              });
            }
          }
          // 全屏爆发瞬间强白蓝闪光 + 中心震撼星芒冲击波（零细柱面条感！）
          const nukeFlash = this.scene.add
            .rectangle(0, 0, cam.width + 100, cam.height + 100, 0xf2fbff, 0.52)
            .setOrigin(0, 0)
            .setScrollFactor(0)
            .setDepth(9390);
          this.transients.add(nukeFlash);
          this.scene.tweens.add({
            targets: nukeFlash,
            alpha: 0,
            duration: 280,
            onComplete: () => {
              this.transients.delete(nukeFlash);
              if (nukeFlash.scene) nukeFlash.destroy();
            },
          });
          this.spawnImg(this.hdKey('as_budong_boom'), ev.x, gy - 46, 9260, {
            scaleX: 0.78,
            scaleY: 0.78,
            targetScaleX: 2.25,
            targetScaleY: 2.25,
            tint: 0x9ceeff,
            blendAdd: true,
            holdMs: 90,
            durationMs: 560,
          });
          this.spawnImg(this.hdKey('as_tianlei_blast'), ev.x, gy - 32, 9280, {
            scaleX: 0.86,
            scaleY: 0.58,
            targetScaleX: 2.3,
            targetScaleY: 1.48,
            tint: 0xdcf6ff,
            blendAdd: true,
            holdMs: 110,
            durationMs: 580,
          });
          this.shake(380, 0.0058);
        });
        break;
      }

      case 'leishen_verdict': {
        // 二觉雷神降世·裁决（脱手 5.0s 水墨雷神 2D 骨骼双臂完整演出，躯干与双臂 100% 拟人等比零形变！）：
        //   阶段 1（0~2100ms）：水墨雷神降临并绕肩关节大幅张开双臂（-56°/+56°）→ 有力向内挥拢（-8°/+8°），配合聚怪弧把怪物拢向正中间；
        //   阶段 2（2100~3350ms）：双臂绕肩高举过顶至 +48°/-48°，两只水墨巨拳稳稳合拢抱拳，掌间凝聚玄墨电光雷霆巨球定格蓄势；
        //   阶段 3（3350~5000ms）：巨人躯干下压发力、合抱双拳暴力下砸至 +148°/-148° 狠砸正中心（3560ms 触地）→ 全屏审判大爆炸，5.0s 干净收尾！
        const r = ev.radius ?? ASURA_NUMBERS.leishenSkill.radius;
        const ring = this.createGroundRing(this.hdKey('as_leishen_blue_ring'), ev.x, gy + 4, true);
        const s0 = (r * 2.02) / 460;
        const s1 = (r * 2.42) / 460;
        ring.container.setDepth(depth - 0.3).setScale(1, 0.4);
        ring.disc.setScale(s0 * 0.65, s0 * 0.65).setAlpha(0.2);
        this.transients.add(ring.container);
        this.scene.tweens.add({
          targets: ring.disc,
          scaleX: s0,
          scaleY: s0,
          alpha: 0.94,
          angle: 28,
          duration: 620,
          ease: 'Quad.easeOut',
          onComplete: () => {
            if (!ring.container.scene) return;
            this.scene.tweens.add({
              targets: ring.disc,
              scaleX: s1,
              scaleY: s1,
              angle: 185,
              duration: 3820,
              ease: 'Sine.easeInOut',
              onComplete: () => {
                if (!ring.container.scene) return;
                this.scene.tweens.add({
                  targets: ring.disc,
                  alpha: 0,
                  duration: 560,
                  onComplete: () => {
                    this.transients.delete(ring.container);
                    if (ring.container.scene) ring.container.destroy();
                  },
                });
              },
            });
          },
        });

        // 阶段 1 聚怪向心青蓝引力漩涡（0~2150ms，配合规则层把全阵怪物聚拢至中心）
        const pullVortex = this.createGroundRing(this.hdKey('as_guiyin_vortex'), ev.x, gy + 4, true);
        pullVortex.container.setDepth(depth - 0.18).setScale(1, 0.4);
        pullVortex.disc.setScale(1.66, 1.66).setTint(0x7eeeff).setAlpha(0.72);
        this.transients.add(pullVortex.container);
        this.scene.tweens.add({
          targets: pullVortex.disc,
          scaleX: 0.36,
          scaleY: 0.36,
          angle: -580,
          alpha: 0.16,
          duration: 2150,
          ease: 'Sine.easeIn',
          onComplete: () => {
            this.transients.delete(pullVortex.container);
            if (pullVortex.container.scene) pullVortex.container.destroy();
          },
        });

        // 水墨雷神 3 件式真实 2D 骨骼（躯干 + 独立左臂 + 独立右臂，绕左右肩关节真实旋转，全程严格等比零变形！）
        const bodyKey = this.hdKey('as_leishen_body');
        const armLKey = this.hdKey('as_leishen_arm_l');
        const armRKey = this.hdKey('as_leishen_arm_r');
        const inkOrbKey = this.scene.textures.exists(this.hdKey('as_leishen_ink_orb'))
          ? this.hdKey('as_leishen_ink_orb')
          : this.hdKey('as_tianlei_orb');

        if (
          this.scene.textures.exists(bodyKey) &&
          this.scene.textures.exists(armLKey) &&
          this.scene.textures.exists(armRKey)
        ) {
          const body = this.scene.add.image(0, 0, bodyKey);
          const armL = this.scene.add
            .image(-58, -4, armLKey)
            .setOrigin(212 / 540, 266 / 540)
            .setAngle(-18);
          const armR = this.scene.add
            .image(58, -4, armRKey)
            .setOrigin(328 / 540, 266 / 540)
            .setAngle(18);
          const rig = this.scene.add
            .container(ev.x, gy - 260, [body, armL, armR])
            .setDepth(depth + 0.72)
            .setScale(0.64, 0.64)
            .setAlpha(0);
          this.transients.add(rig);

          // 阶段 1A（0~700ms）：水墨巨人威严降临，同时左右双臂绕肩大幅张开平展（-56° / +56°）！
          this.scene.tweens.add({
            targets: rig,
            y: gy - 172,
            scaleX: 0.94,
            scaleY: 0.94,
            alpha: 0.98,
            duration: 700,
            ease: 'Cubic.easeOut',
          });
          this.scene.tweens.add({
            targets: armL,
            angle: -56,
            duration: 700,
            ease: 'Cubic.easeOut',
          });
          this.scene.tweens.add({
            targets: armR,
            angle: 56,
            duration: 700,
            ease: 'Cubic.easeOut',
          });

          // 阶段 1B（700~2100ms）：双臂从大张姿势缓缓有力地向内挥拢聚怪（-56°→-8° / +56°→+8°），伴随 3 波向心聚怪雷弧！
          this.after(700, () => {
            if (!rig.scene) return;
            this.scene.tweens.add({
              targets: armL,
              angle: -8,
              duration: 1360,
              ease: 'Sine.easeInOut',
            });
            this.scene.tweens.add({
              targets: armR,
              angle: 8,
              duration: 1360,
              ease: 'Sine.easeInOut',
            });
            for (let wave = 0; wave < 3; wave++) {
              this.after(wave * 430, () => {
                this.spawnImg(this.hdKey('as_xieguang_crescent'), ev.x - 275, gy - 72, depth + 0.86, {
                  flipX: false,
                  scaleX: 0.84,
                  scaleY: 0.66,
                  targetScaleX: 0.42,
                  targetScaleY: 0.5,
                  tint: 0x7ef2ff,
                  blendAdd: true,
                  dx: 235,
                  durationMs: 420,
                  ease: 'Quad.easeIn',
                });
                this.spawnImg(this.hdKey('as_xieguang_crescent'), ev.x + 275, gy - 72, depth + 0.86, {
                  flipX: true,
                  scaleX: 0.84,
                  scaleY: 0.66,
                  targetScaleX: 0.42,
                  targetScaleY: 0.5,
                  tint: 0x7ef2ff,
                  blendAdd: true,
                  dx: -235,
                  durationMs: 420,
                  ease: 'Quad.easeIn',
                });
                this.spawnImg(this.hdKey('as_lightning_bolt'), ev.x + (wave - 1) * 145, gy + 12, depth + 0.82, {
                  originY: 0.94,
                  scaleX: 0.58,
                  scaleY: 0.92,
                  tint: 0x8ce8ff,
                  blendAdd: true,
                  holdMs: 110,
                  durationMs: 260,
                });
                this.shake(130, 0.0024);
              });
            }
          });

          // 阶段 2（2100~3350ms）：双臂绕肩高举过顶（+48° / -48°）精准合拢抱拳，定格蓄满雷霆巨球！
          this.after(2100, () => {
            if (!rig.scene) return;
            this.scene.tweens.add({
              targets: rig,
              y: gy - 196,
              scaleX: 0.98,
              scaleY: 0.98,
              duration: 580,
              ease: 'Cubic.easeInOut',
            });
            this.scene.tweens.add({
              targets: armL,
              angle: 48,
              duration: 580,
              ease: 'Cubic.easeInOut',
            });
            this.scene.tweens.add({
              targets: armR,
              angle: -48,
              duration: 580,
              ease: 'Cubic.easeInOut',
            });
            // 双拳在头顶合拢瞬间（2620ms）凝聚玄墨电光雷霆巨球 + 聚能环，定格展示抱拳威压
            this.after(520, () => {
              this.spawnImg(inkOrbKey, ev.x, gy - 318, depth + 0.92, {
                scaleX: 0.36,
                scaleY: 0.36,
                targetScaleX: 0.68,
                targetScaleY: 0.68,
                blendAdd: false,
                alpha: 0.96,
                holdMs: 480,
                durationMs: 260,
              });
              this.spawnImg(this.hdKey('as_tianlei_orb'), ev.x, gy - 318, depth + 0.94, {
                scaleX: 0.32,
                scaleY: 0.32,
                targetScaleX: 0.78,
                targetScaleY: 0.78,
                blendAdd: true,
                holdMs: 460,
                durationMs: 260,
              });
              this.spawnImg(this.hdKey('as_zhare_bind'), ev.x, gy - 318, depth + 0.9, {
                scaleX: 0.64,
                scaleY: 0.64,
                targetScaleX: 0.22,
                targetScaleY: 0.22,
                tint: 0x9cf6ff,
                angle: 0,
                targetAngle: 240,
                blendAdd: true,
                durationMs: 680,
              });
            });
          });

          // 阶段 3（3350ms）：巨人躯干发力下压，合抱双拳从头顶暴力向下砸至 +148° / -148° 狠砸正中心！
          this.after(3350, () => {
            if (!rig.scene) return;
            this.scene.tweens.add({
              targets: rig,
              y: gy - 126,
              scaleX: 1.04,
              scaleY: 1.04,
              duration: 210,
              ease: 'Cubic.easeIn',
              onComplete: () => {
                if (!rig.scene) return;
                this.after(720, () => {
                  if (!rig.scene) return;
                  this.scene.tweens.add({
                    targets: rig,
                    y: gy - 148,
                    scaleX: 1.08,
                    scaleY: 1.08,
                    alpha: 0,
                    duration: 700,
                    onComplete: () => {
                      this.transients.delete(rig);
                      if (rig.scene) rig.destroy();
                    },
                  });
                });
              },
            });
            this.scene.tweens.add({
              targets: armL,
              angle: 148,
              duration: 210,
              ease: 'Cubic.easeIn',
            });
            this.scene.tweens.add({
              targets: armR,
              angle: -148,
              duration: 210,
              ease: 'Cubic.easeIn',
            });
            // 抱拳玄墨雷锤随双拳垂直贯落中心
            this.spawnImg(inkOrbKey, ev.x, gy - 300, depth + 0.98, {
              scaleX: 0.64,
              scaleY: 0.64,
              targetScaleX: 0.92,
              targetScaleY: 0.92,
              blendAdd: false,
              alpha: 1,
              dy: 270,
              durationMs: 210,
              ease: 'Cubic.easeIn',
            });
          });
        }

        // 阶段 3 终结大爆炸（3560ms，精准对齐抱拳砸中正中心瞬间，余晖在 5000ms 完整收尾！）
        this.after(3560, () => {
          this.spawnImg(this.hdKey('as_wushuang_dome'), ev.x, gy - 62, depth + 0.92, {
            scaleX: 0.86,
            scaleY: 0.8,
            targetScaleX: 1.72,
            targetScaleY: 1.52,
            tint: 0x7ceeff,
            blendAdd: true,
            holdMs: 480,
            durationMs: 920,
          });
          // 横贯全屏纯粹电光青白审判强光束
          this.spawnImg(this.hdKey('as_leishen_beam'), ev.x, gy - 66, depth + 0.96, {
            angle: 90,
            scaleX: 1.38,
            scaleY: 2.75,
            targetScaleX: 1.78,
            targetScaleY: 3.25,
            blendAdd: true,
            holdMs: 460,
            durationMs: 880,
          });
          this.spawnImg(this.hdKey('as_lightning_bolt'), ev.x, gy + 14, depth + 1.0, {
            originY: 0.94,
            scaleX: 1.24,
            scaleY: 1.2,
            tint: 0xc2f6ff,
            blendAdd: true,
            holdMs: 420,
            durationMs: 780,
          });
          this.spawnImg(this.hdKey('as_tianlei_blast'), ev.x, gy - 14, depth + 1.02, {
            scaleX: 0.72,
            scaleY: 0.4,
            targetScaleX: 1.8,
            targetScaleY: 0.92,
            tint: 0x90eeff,
            blendAdd: true,
            holdMs: 360,
            durationMs: 820,
          });
          this.shake(360, 0.0046);
        });
        break;
      }
    }
  }

  destroy(): void {
    for (const t of this.timers) t.remove(false);
    this.timers.clear();
    for (const obj of this.transients) {
      if (obj.scene) obj.destroy();
    }
    this.transients.clear();
    for (const vis of this.visuals.values()) {
      vis.shayi?.container.destroy();
      vis.cloud?.destroy();
      vis.kazan?.container.destroy();
      vis.budongRing?.container.destroy();
      for (const orb of vis.budongOrbs) orb.destroy();
      for (const orb of vis.markOrbs) orb.destroy();
      vis.chargeGlow?.destroy();
      vis.antianDim?.destroy();
      vis.antianHeadEye?.destroy();
      for (const spr of vis.guiyinSprites.values()) spr.destroy();
      for (const swirl of vis.guiyinSwirls.values()) swirl.destroy();
      for (const ring of vis.zhareBoundRings.values()) ring.destroy();
      for (const blk of vis.frozenBlocks.values()) blk.destroy();
    }
    this.visuals.clear();
  }
}
