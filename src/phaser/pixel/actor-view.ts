/**
 * 像素角色视图：把规则层实体（CombatEntity）的状态映射到纹理帧，并按 2.5D 投影摆放。
 *
 * - 动画选择（只读实体状态）：idle 呼吸 · move 4 帧 · jump / fall · attack 3 帧（按施放 phase：起手 / 有效 / 收招）·
 *   skill / cast 2 帧 · hit 后仰 · airborne · down / dead 躺姿；
 * - 受击前 3 tick 整体白闪（tintFill），无敌帧期间闪烁；
 * - 纹理只换键不重画（ActorLibrary 缓存）。
 */

import Phaser from 'phaser';
import type { MonsterAiState } from '../../sim/monster-ai';
import { GHOST_FRAME, ghostFrameFor, type GhostArt } from '../ghost-train-art';
import type { CombatEntity } from '../../sim/core/entity';
import type { MoveGait } from '../../sim/locomotion';
import {
  ASURA_FRAME,
  ASURA_SHEET_KEY,
  BERSERKER_FRAME,
  BERSERKER_SHEET_KEY,
  HERO_IDLE_FRAME,
  NPC_FRAME,
  SWORDMASTER_COSTUME_PAD,
  SWORDMASTER_FRAME,
  SWORDMASTER_SHEET_KEY,
  asuraFrameFor,
  asuraIndexFor,
  baseSkillId,
  berserkerFrameFor,
  berserkerIndexFor,
  hasHeroIdleArt,
  hasHeroMoveArt,
  hasHeroWalkArt,
  hasNpcArt,
  heroIdleSheetKey,
  heroMoveSheetKey,
  heroWalkSheetKey,
  npcSheetKey,
  swordmasterFrameFor,
  swordmasterPoseScale,
  swordmasterIndexFor,
  walkFrameIndex,
} from '../assets';
import { ACTOR_FEET_X, ACTOR_FEET_Y, ACTOR_FRAME_HEIGHT, ACTOR_FRAME_WIDTH, POSES, type ActorAnim, type ActorSkin } from './actor';
import type { ActorLibrary } from './actor-library';
import { Px } from './px';
import type { Placed, StageProjection } from '../ysort';

export type CastPhase = 'startup' | 'active' | 'recovery' | 'done';
/** melee = 挥砍类（用 attack 帧）；cast = 施法 / 区域 / buff 类（双手举刀蓄势） */
export type CastStyle = 'melee' | 'cast';

export interface CastPose {
  phase: CastPhase;
  style: CastStyle;
  skillId?: string;
  frame?: number;
  chargedTicks?: number;
  hits?: number;
  weapon?: string;
}

/** 影子纹理：'pxshadow'（44×14，角色）与 'pxshadow-lg'（96×26，大体型怪） */
export function ensureShadowTextures(scene: Phaser.Scene): void {
  const make = (key: string, rx: number, ry: number): void => {
    if (scene.textures.exists(key)) return;
    const px = new Px(rx * 2 + 2, ry * 2 + 2, 3);
    px.clearTransparent();
    const cx = rx;
    const cy = ry;
    for (let y = -ry; y <= ry; y++) {
      for (let x = -rx; x <= rx; x++) {
        const d = Math.sqrt((x * x) / (rx * rx) + (y * y) / (ry * ry));
        if (d > 1) continue;
        const edge = 0.55 * (1 - d * d) ** 2;
        px.set(cx + x, cy + y, 0x000000, edge);
      }
    }
    const texture = scene.textures.createCanvas(key, px.width, px.height);
    if (texture) {
      const image = new ImageData(px.width, px.height);
      image.data.set(px.data);
      texture.context.putImageData(image, 0, 0);
      texture.refresh();
    }
  };
  make('pxshadow', 22, 7);
  make('pxshadow-lg', 48, 13);
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;

export interface WalkKinematics {
  /** 2.5D 垂直抬升（passing 帧抬脚离地感，contact 帧落地稳踏） */
  readonly bobZ: number;
  /** 角色前倾角（度） */
  readonly angleDeg: number;
  /** 角色前倾角（弧度，供头部挂件同步） */
  readonly tiltRad: number;
  /** 脚底影子缩放倍率 */
  readonly shadowFactor: number;
}

/**
 * 4 帧走动步态微动效（0/2 为跨步着地帧，1/3 为收腿过步帧）：
 * 消除「贴图平移」僵硬感，同时保持脚底锚点与挂件严格同步。
 */
export function walkKinematicsFor(frame: number, facing: 1 | -1): WalkKinematics {
  const f = mod(frame, 4);
  const passing = f === 1 || f === 3;
  const angleDeg = facing * (passing ? 2.2 : 1.3);
  return {
    bobZ: passing ? 2.5 : 0,
    angleDeg,
    tiltRad: (angleDeg * Math.PI) / 180,
    shadowFactor: passing ? 0.95 : 1,
  };
}

/** 规则状态 + 施放阶段 → 动画与帧 */
export function poseFor(entity: CombatEntity, cast?: CastPose): { anim: ActorAnim; frame: number } {
  const t = entity.stateTicks;
  switch (entity.state) {
    case 'move':
      return { anim: 'move', frame: mod(Math.floor(t / 6), POSES.move.length) };
    case 'jump':
      return entity.vel.z > 40 ? { anim: 'jump', frame: 0 } : { anim: 'fall', frame: 0 };
    case 'attack':
    case 'skill': {
      if (cast?.skillId && baseSkillId(cast.skillId).endsWith('_backstep') && !entity.onGround) {
        return entity.vel.z > 40 ? { anim: 'jump', frame: 0 } : { anim: 'fall', frame: 0 };
      }
      if (cast) {
        if (cast.style === 'cast') return { anim: 'cast', frame: cast.phase === 'startup' ? 0 : 1 };
        if (cast.phase === 'startup') return { anim: 'attack', frame: 0 };
        if (cast.phase === 'active') return { anim: 'attack', frame: 1 };
        return { anim: 'attack', frame: 2 };
      }
      // 没有施放信息：按状态 tick 粗分起手 / 有效 / 收招
      return { anim: 'attack', frame: t < 8 ? 0 : t < 20 ? 1 : 2 };
    }
    case 'hit':
      return { anim: 'hit', frame: 0 };
    case 'airborne':
      return { anim: 'airborne', frame: 0 };
    case 'down':
    case 'dead':
      return { anim: 'down', frame: 0 };
    default:
      return { anim: 'idle', frame: mod(Math.floor(t / 12), POSES.idle.length) };
  }
}

export class ActorSprite {
  readonly body: Phaser.GameObjects.Image;
  readonly shadow: Phaser.GameObjects.Image;
  protected readonly shadowScale: number;
  private readonly scene: Phaser.Scene;
  private readonly projection: StageProjection;
  private readonly bodyPlaced: Placed;
  private readonly shadowPlaced: Placed;
  private readonly aura: Phaser.GameObjects.Graphics;
  private readonly auraPlaced: Placed;
  private readonly baseScale: number;
  private currentKey = '';
  private currentSheetFrame = 0;
  private lastAfterimageTick = -999;
  private readonly afterimages = new Set<Phaser.GameObjects.Image>();
  /** 受击高频抖动与闪白计时（加强狂战士/全职业重击打击感） */
  private hitFlashTicks = 0;
  private hitShakeTicks = 0;
  private hitShakeAmp = 3;
  private readonly sheetMode: boolean;
  private readonly berserkerSheetMode: boolean;
  private readonly asuraSheetMode: boolean;
  private readonly idleSheetKey?: string;
  private readonly walkSheetKey?: string;
  private readonly moveSheetKey?: string;
  private currentSheetKey = '';
  private currentBaseSheetKey = '';
  private currentAnim: ActorAnim = 'idle';
  private currentAnimFrame = 0;
  private walkBobZ = 0;
  private walkTiltRad = 0;
  private sheetOverrides: Record<string, string> = {};
  private readonly library: ActorLibrary;
  private readonly skin: ActorSkin;

  constructor(
    scene: Phaser.Scene,
    library: ActorLibrary,
    skin: ActorSkin,
    projection: StageProjection,
    entity: Pick<CombatEntity, 'pos' | 'facing'>,
    shadowKey = 'pxshadow',
    private readonly monsterArt?: GhostArt,
  ) {
    this.scene = scene;
    this.projection = projection;
    this.library = library;
    this.skin = skin;
    this.sheetMode = skin.id === 'swordmaster' && scene.textures.exists(SWORDMASTER_SHEET_KEY);
    this.berserkerSheetMode = skin.id === 'berserker' && scene.textures.exists(BERSERKER_SHEET_KEY);
    this.asuraSheetMode = skin.id === 'asura' && scene.textures.exists(ASURA_SHEET_KEY);
    const npcId = skin.id.startsWith('npc:') ? skin.id.slice(4) : '';
    const npcKey = hasNpcArt(npcId) ? npcSheetKey(npcId) : '';
    const heroKey = hasHeroIdleArt(skin.id) ? heroIdleSheetKey(skin.id) : '';
    const idleSpec =
      npcKey && scene.textures.exists(npcKey)
        ? { key: npcKey, frame: NPC_FRAME, shadowFactor: 1.18 }
        : heroKey && scene.textures.exists(heroKey)
          ? { key: heroKey, frame: HERO_IDLE_FRAME, shadowFactor: 1.28 }
          : undefined;
    this.idleSheetKey = idleSpec?.key;
    const walkKey = hasHeroWalkArt(skin.id) ? heroWalkSheetKey(skin.id) : '';
    if (walkKey && scene.textures.exists(walkKey)) {
      this.walkSheetKey = walkKey;
    }
    const moveKey = hasHeroMoveArt(skin.id) ? heroMoveSheetKey(skin.id) : '';
    if (this.idleSheetKey && moveKey && scene.textures.exists(moveKey)) {
      this.moveSheetKey = moveKey;
    }
    ensureShadowTextures(scene);
    this.shadow = scene.add.image(0, 0, shadowKey);
    this.aura = scene.add.graphics();
    if (monsterArt) {
      this.shadowScale = skin.scale * (monsterArt.height < 55 ? 0.68 : 1.12);
      this.baseScale = monsterArt.height / GHOST_FRAME.artHeight;
      this.body = scene.add.image(0, 0, monsterArt.key, 0)
        .setOrigin(0.5, GHOST_FRAME.anchorY / GHOST_FRAME.height)
        .setScale(this.baseScale);
      this.currentKey = monsterArt.key;
    } else if (this.sheetMode) {
      this.shadowScale = skin.scale * 1.28;
      this.baseScale = skin.scale * SWORDMASTER_FRAME.scale;
      this.body = scene.add
        .image(0, 0, SWORDMASTER_SHEET_KEY, 0)
        .setOrigin(0.5, SWORDMASTER_FRAME.anchorY / SWORDMASTER_FRAME.height)
        .setScale(this.baseScale);
      this.currentKey = SWORDMASTER_SHEET_KEY;
    } else if (this.berserkerSheetMode) {
      this.shadowScale = skin.scale * 1.28;
      this.baseScale = skin.scale * BERSERKER_FRAME.scale;
      this.body = scene.add
        .image(0, 0, BERSERKER_SHEET_KEY, 0)
        .setOrigin(0.5, BERSERKER_FRAME.anchorY / BERSERKER_FRAME.height)
        .setScale(this.baseScale);
      this.currentKey = BERSERKER_SHEET_KEY;
    } else if (this.asuraSheetMode) {
      this.shadowScale = skin.scale * 1.28;
      this.baseScale = skin.scale * ASURA_FRAME.scale;
      this.body = scene.add
        .image(0, 0, ASURA_SHEET_KEY, 0)
        .setOrigin(0.5, ASURA_FRAME.anchorY / ASURA_FRAME.height)
        .setScale(this.baseScale);
      this.currentKey = ASURA_SHEET_KEY;
    } else if (idleSpec) {
      this.shadowScale = skin.scale * idleSpec.shadowFactor;
      this.baseScale = skin.scale * idleSpec.frame.scale;
      this.body = scene.add
        .image(0, 0, idleSpec.key, 0)
        .setOrigin(0.5, idleSpec.frame.anchorY / idleSpec.frame.height)
        .setScale(this.baseScale);
      this.currentKey = idleSpec.key;
    } else {
      this.shadowScale = skin.scale;
      this.baseScale = skin.scale;
      const idleKey = library.texture(skin.id, skin.palette, 'idle', 0);
      this.body = scene.add
        .image(0, 0, idleKey)
        .setOrigin(ACTOR_FEET_X / ACTOR_FRAME_WIDTH, ACTOR_FEET_Y / ACTOR_FRAME_HEIGHT)
        .setScale(this.baseScale);
      this.currentKey = idleKey;
    }
    this.currentSheetKey = this.currentKey;
    this.currentBaseSheetKey = this.currentKey;
    this.shadow.setScale(this.shadowScale);
    this.body.setFlipX(monsterArt ? entity.facing === 1 : entity.facing === -1);
    this.shadowPlaced = { object: this.shadow, y: entity.pos.y, z: 0, depthOffset: -0.5 };
    this.auraPlaced = { object: this.aura, y: entity.pos.y, z: entity.pos.z, depthOffset: -0.2 };
    this.bodyPlaced = { object: this.body, y: entity.pos.y, z: entity.pos.z };
    projection.add(this.shadowPlaced);
    projection.add(this.auraPlaced);
    projection.add(this.bodyPlaced);
  }

  setSheetOverrides(overrides: Record<string, string>): void {
    this.sheetOverrides = overrides;
    if (this.currentBaseSheetKey && (this.sheetMode || this.berserkerSheetMode || this.asuraSheetMode || this.idleSheetKey)) {
      this.setSheetTextureAndFrame(this.currentBaseSheetKey, this.currentSheetFrame);
    }
  }

  /** 供 HeroAppearanceOverlay 同步走动时的垂直起伏与前倾角 */
  walkOverlayOffset(): { readonly bobZ: number; readonly tiltRad: number } {
    return { bobZ: this.walkBobZ, tiltRad: this.walkTiltRad };
  }

  private resolveSheetKey(baseKey: string): string {
    const mapped = this.sheetOverrides[baseKey];
    return mapped && this.scene.textures.exists(mapped) ? mapped : baseKey;
  }

  setFrame(anim: ActorAnim, frame: number): void {
    this.currentAnim = anim;
    this.currentAnimFrame = frame;
    if (this.sheetMode) {
      if (anim === 'walk' && this.walkSheetKey) {
        this.setSheetTextureAndFrame(this.walkSheetKey, mod(frame, 4));
        return;
      }
      const next = swordmasterIndexFor(anim, frame);
      this.setSheetTextureAndFrame(SWORDMASTER_SHEET_KEY, next);
      return;
    }
    if (this.berserkerSheetMode) {
      if (anim === 'walk' && this.walkSheetKey) {
        this.setSheetTextureAndFrame(this.walkSheetKey, mod(frame, 4));
        return;
      }
      this.setSheetTextureAndFrame(BERSERKER_SHEET_KEY, berserkerIndexFor(anim, frame));
      return;
    }
    if (this.asuraSheetMode) {
      if (anim === 'walk' && this.walkSheetKey) {
        this.setSheetTextureAndFrame(this.walkSheetKey, mod(frame, 4));
        return;
      }
      this.setSheetTextureAndFrame(ASURA_SHEET_KEY, asuraIndexFor(anim, frame));
      return;
    }
    if (this.idleSheetKey) {
      const next = mod(frame, 4);
      const targetKey =
        anim === 'walk' && this.walkSheetKey
          ? this.walkSheetKey
          : anim === 'move' && this.moveSheetKey
            ? this.moveSheetKey
            : this.idleSheetKey;
      this.setSheetTextureAndFrame(targetKey, next);
      return;
    }
    const key = this.library.texture(this.skin.id, this.skin.palette, anim, frame);
    if (key === this.currentKey) return;
    this.currentKey = key;
    this.body.setTexture(key);
    this.body.setOrigin(ACTOR_FEET_X / ACTOR_FRAME_WIDTH, ACTOR_FEET_Y / ACTOR_FRAME_HEIGHT);
  }

  private scaleForSheetKey(baseKey: string): number {
    if (this.berserkerSheetMode) {
      return baseKey === BERSERKER_SHEET_KEY
        ? this.skin.scale * BERSERKER_FRAME.scale
        : this.skin.scale * HERO_IDLE_FRAME.scale;
    }
    if (this.asuraSheetMode) {
      return baseKey === ASURA_SHEET_KEY
        ? this.skin.scale * ASURA_FRAME.scale
        : this.skin.scale * HERO_IDLE_FRAME.scale;
    }
    return this.baseScale;
  }

  private setSheetTextureAndFrame(baseKey: string, index: number): void {
    this.currentBaseSheetKey = baseKey;
    const key = this.resolveSheetKey(baseKey);
    if (key !== this.currentSheetKey) {
      this.currentSheetKey = key;
      this.currentSheetFrame = index;
      this.body.setTexture(key, index);
      if (this.sheetMode) {
        const fh = this.body.frame.height;
        const paddedH = SWORDMASTER_FRAME.height + SWORDMASTER_COSTUME_PAD.top + SWORDMASTER_COSTUME_PAD.bottom;
        const originY =
          fh === paddedH
            ? (SWORDMASTER_FRAME.anchorY + SWORDMASTER_COSTUME_PAD.top) / paddedH
            : SWORDMASTER_FRAME.anchorY / SWORDMASTER_FRAME.height;
        this.body.setOrigin(0.5, originY);
      } else if (this.berserkerSheetMode || this.asuraSheetMode) {
        const frameSpec =
          baseKey === BERSERKER_SHEET_KEY
            ? BERSERKER_FRAME
            : baseKey === ASURA_SHEET_KEY
              ? ASURA_FRAME
              : HERO_IDLE_FRAME;
        this.body.setOrigin(0.5, frameSpec.anchorY / frameSpec.height);
        this.body.setScale(this.scaleForSheetKey(baseKey));
      }
      return;
    }
    if (index !== this.currentSheetFrame) {
      this.currentSheetFrame = index;
      this.body.setFrame(index);
    }
  }

  /** 外部命中事件触发受击闪白与高频躯干抖动（heavy=true 用于重击/核爆） */
  hitFlash(heavy = false): void {
    this.hitFlashTicks = heavy ? 4 : 3;
    this.hitShakeTicks = heavy ? 14 : 8;
    this.hitShakeAmp = heavy ? 6 : 3;
  }

  private spawnAfterimage(
    offsetX = 0,
    tint = 0x5ce1ff,
    alpha = 0.34,
    frame = this.currentSheetFrame,
    opts?: { offsetY?: number; angleOffset?: number; durationMs?: number; driftX?: number; blendAdd?: boolean },
  ): void {
    if (!this.scene.sys?.isActive()) return;
    const durationMs = opts?.durationMs ?? 150;
    const oy = opts?.offsetY ?? 0;
    const ang = this.body.angle + (opts?.angleOffset ?? 0);
    const driftX = opts?.driftX ?? 0;
    if (!this.sheetMode) {
      const key = this.body.texture.key;
      const ghost = this.scene.add
        .image(this.body.x + offsetX, this.body.y + oy, key, this.body.frame.name)
        .setOrigin(this.body.originX, this.body.originY)
        .setScale(this.body.scaleX, this.body.scaleY)
        .setAngle(ang)
        .setFlipX(this.body.flipX)
        .setDepth(this.body.depth - 0.1)
        .setTint(tint)
        .setAlpha(alpha);
      if (opts?.blendAdd) ghost.setBlendMode(Phaser.BlendModes.ADD);
      this.afterimages.add(ghost);
      this.scene.tweens.add({
        targets: ghost,
        alpha: 0,
        x: ghost.x + driftX,
        duration: durationMs,
        ease: 'Quad.easeOut',
        onComplete: () => {
          this.afterimages.delete(ghost);
          if (ghost.scene) ghost.destroy();
        },
      });
      return;
    }
    const ghost = this.scene.add
      .image(this.body.x + offsetX, this.body.y + oy, this.resolveSheetKey(SWORDMASTER_SHEET_KEY), frame)
      .setOrigin(this.body.originX, this.body.originY)
      .setScale(this.baseScale * swordmasterPoseScale(frame))
      .setAngle(ang)
      .setFlipX(this.body.flipX)
      .setDepth(this.body.depth - 0.1)
      .setTint(tint)
      .setAlpha(alpha);
    if (opts?.blendAdd) ghost.setBlendMode(Phaser.BlendModes.ADD);
    this.afterimages.add(ghost);
    this.scene.tweens.add({
      targets: ghost,
      alpha: 0,
      x: ghost.x + driftX,
      duration: durationMs,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.afterimages.delete(ghost);
        if (ghost.scene) ghost.destroy();
      },
    });
  }

  /** 狂战士挥刀重影残影：瞬间在身后错位留下一串渐隐的暗血/绯红动作残像（还原挥大刀带残影的凌厉感） */
  private spawnBerserkerSwingTrail(facing: 1 | -1, count: number, stepX: number, durationMs = 200, offsetY = 0): void {
    const startX = this.body.x;
    const startY = this.body.y;
    const key = this.body.texture.key;
    const frameName = this.body.frame.name;
    const sx = this.body.scaleX;
    const sy = this.body.scaleY;
    const ox = this.body.originX;
    const oy = this.body.originY;
    const flipX = this.body.flipX;
    const baseDepth = this.body.depth;
    for (let i = 1; i <= count; i++) {
      const tint = i === 1 ? 0xff4252 : i === 2 ? 0xc81a24 : 0x520a10;
      const alpha = Math.max(0.18, 0.56 - i * 0.11);
      const ghost = this.scene.add
        .image(startX - facing * stepX * i, startY + offsetY * i, key, frameName)
        .setOrigin(ox, oy)
        .setScale(sx, sy)
        .setAngle(this.body.angle - facing * i * 1.5)
        .setFlipX(flipX)
        .setDepth(baseDepth - 0.08 * i)
        .setTint(tint)
        .setAlpha(alpha);
      this.afterimages.add(ghost);
      this.scene.tweens.add({
        targets: ghost,
        alpha: 0,
        x: ghost.x - facing * 6 * i,
        duration: durationMs + i * 38,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          this.afterimages.delete(ghost);
          if (ghost.scene) ghost.destroy();
        },
      });
    }
  }

  private drawStatusAura(entity: CombatEntity, cast: CastPose | undefined, visualZ: number): void {
    const g = this.aura;
    g.clear();
    if (entity.state === 'dead') return;
    const t = entity.stateTicks;
    const hasPoji = entity.buffs.has('sm_poji');
    const hasBloodAura = entity.buffs.has('bz_baozou') || entity.buffs.has('bz_xuezhi_kuangbao');
    const hasHuanxing = entity.buffs.has('bz_huanxing');
    const isBerserkerSkill = (cast?.skillId ?? '').startsWith('bz_');
    const charging = (cast?.chargedTicks ?? 0) > 0;

    if (entity.superArmor) {
      const pulse = 0.48 + 0.22 * Math.sin(t * 0.35);
      const saOuter = isBerserkerSkill || hasBloodAura ? 0xd8202a : 0xff8c2a;
      const saInner = isBerserkerSkill || hasBloodAura ? 0xff4d5a : 0xffe066;
      g.lineStyle(2, saOuter, pulse).strokeEllipse(0, -4, 52, 16);
      g.lineStyle(1, saInner, pulse * 0.9).strokeEllipse(0, -34, 44, 72);
    }
    if (hasPoji) {
      for (let i = 0; i < 3; i++) {
        const phase = ((t * 2 + i * 11) % 33) / 33;
        const px = Math.sin(t * 0.14 + i * 2.1) * 18;
        const py = -8 - phase * 62 - visualZ * 0.1;
        g.fillStyle(i % 2 === 0 ? 0x9fe8ff : 0xffffff, (1 - phase) * 0.85).fillRect(px - 1, py - 2, 2, 4);
      }
    }
    if (hasBloodAura) {
      // 狂战士常驻血气微粒上升（纯血红 #D8202A / #FF4D5A）
      const count = hasHuanxing ? 5 : 3;
      for (let i = 0; i < count; i++) {
        const phase = ((t * 2 + i * 9) % 30) / 30;
        const px = Math.sin(t * 0.16 + i * 1.9) * 18;
        const py = -6 - phase * 64 - visualZ * 0.1;
        g.fillStyle(i % 2 === 0 ? 0xff4d5a : 0xd8202a, (1 - phase) * 0.85).fillRect(px - 1, py - 2, 3, 4);
      }
      if (hasHuanxing) {
        const pulse = 0.36 + 0.2 * Math.sin(t * 0.28);
        g.lineStyle(2, 0xd8202a, pulse).strokeEllipse(0, -4, 56, 18);
      }
    }
    if (charging) {
      const chargeR = 14 + ((cast?.chargedTicks ?? 0) % 10) * 1.4;
      g.lineStyle(2, isBerserkerSkill ? 0xff4d5a : 0xffffff, 0.85).strokeCircle(entity.facing * 12, -32, chargeR * 0.55);
      g.lineStyle(2, isBerserkerSkill ? 0xd8202a : 0x5ce1ff, 0.65).strokeCircle(entity.facing * 12, -32, chargeR);
    }
  }

  /** 每帧：位置 / 朝向 / 动画 / 动作微表现 / 残影 / 状态光效 / 白闪 / 无敌闪烁 */
  sync(entity: CombatEntity, cast?: CastPose, gait?: MoveGait, ai?: MonsterAiState): void {
    const rawBaseId = cast?.skillId ? baseSkillId(cast.skillId) : '';
    const baseId = rawBaseId.endsWith('_kb') ? rawBaseId.slice(0, -3) : rawBaseId;
    const f = cast?.frame ?? entity.stateTicks;
    const isActiveThrust =
      cast?.phase === 'active' &&
      (baseId === 'sm_triple' ||
        baseId === 'sm_pojun' ||
        baseId === 'sm_zhanlong' ||
        baseId === 'sm_menglong' ||
        baseId === 'sm_badao' ||
        baseId === 'sm_dabadao' ||
        baseId === 'sm_basic_3' ||
        baseId === 'sm_basic_4' ||
        baseId === 'bz_triple' ||
        baseId === 'bz_xuejian' ||
        baseId === 'bz_xuemo_shitian' ||
        baseId === 'bz_basic_3' ||
        baseId === 'bz_basic_4');
    // 暴风式腾空取剑高速穿梭（36..156 帧，每 8 帧取 1 把外圈竖剑飞掠过阵心，共 16 次与外圈 16 剑逐把减少 1:1 同步）
    const isBaofengBlink = baseId === 'sm_baofeng' && f >= 36 && f <= 156;
    const baofengStep = isBaofengBlink ? Math.min(15, Math.floor((f - 36) / 8)) : 0;
    const baofengSub = isBaofengBlink ? ((f - 36) % 8) / 7 : 0;
    const swordIdx = (baofengStep * 5) % 16;
    const swordAng = (swordIdx / 16) * Math.PI * 2;
    const oppAng = swordAng + Math.PI * 0.92;
    // 从当前所取外圈竖剑坐标腾空飞掠贯穿阵心到对侧
    const blinkX = isBaofengBlink
      ? Math.cos(swordAng) * 192 * (1 - baofengSub) + Math.cos(oppAng) * 138 * baofengSub
      : 0;
    const blinkY = isBaofengBlink
      ? Math.sin(swordAng) * 68 * (1 - baofengSub) + Math.sin(oppAng) * 44 * baofengSub
      : 0;

    const isBackstep = baseId.endsWith('_backstep');
    // 突进前倾 + 破军升龙击前冲固定硬朗倾角（冲至最大距离第 13 帧瞬间挺身向 2 点钟方向重斩）+ 后跳空中后仰弧线
    const lean =
      baseId === 'sm_pojun'
        ? f < 13
          ? 0.52
          : 0
        : baseId === 'sm_triple'
          ? Math.max(0, Math.min(f / 8, 1, (44 - f) / 10))
          : baseId === 'bz_triple' || baseId === 'bz_xuejian' || baseId === 'bz_xuemo_shitian'
            ? 0.85
            : baseId === 'bz_dabeng' && f >= 12 && f <= 20
              ? 1.15
              : isBackstep && f >= 1 && f <= 23
                ? -1.05 * Math.sin((f / 23) * Math.PI)
                : 0;
    const airborneTilt = entity.state === 'airborne' && entity.pos.z > 6 ? -entity.facing * Math.min(20, 6 + entity.pos.z * 0.14) : 0;

    // 受击高频水平抖动（顿帧重击肉感）
    let shakeOffset = 0;
    if (this.hitShakeTicks > 0) {
      shakeOffset = (this.hitShakeTicks % 2 === 0 ? 1 : -1) * this.hitShakeAmp;
      this.hitShakeTicks--;
    }

    const visualXOffset = (isActiveThrust ? entity.facing * 4 : 0) + blinkX + shakeOffset;
    // 狂战士大蹦 / 崩山击抛物线；剑魂暴风式 36..156 帧腾空飞掠取剑（z=54..82px），157..164 帧高空聚巨剑（z→96px），165 帧砸落归地！
    let visualZOffset = 0;
    if (isBaofengBlink) {
      visualZOffset = Math.round(54 + 28 * Math.sin(baofengSub * Math.PI));
    } else if (baseId === 'sm_baofeng' && f >= 157 && f <= 164) {
      visualZOffset = Math.round(96 * Math.sin(((f - 156) / 9) * Math.PI));
    }
    if (baseId === 'bz_dabeng' && f >= 1 && f <= 14) {
      visualZOffset = Math.sin((f / 14) * Math.PI) * 80;
    } else if (baseId === 'bz_bengshan' && f >= 1 && f <= 10) {
      visualZOffset = Math.sin((f / 10) * Math.PI) * 36;
    }

    const isWalkGait = !this.monsterArt && entity.state === 'move' && gait === 'walk';
    const walkStep = isWalkGait ? walkFrameIndex(entity.stateTicks) : 0;
    const walkKin = isWalkGait ? walkKinematicsFor(walkStep, entity.facing) : null;
    if (walkKin) {
      visualZOffset += walkKin.bobZ;
      this.walkBobZ = walkKin.bobZ;
      this.walkTiltRad = (walkKin.angleDeg * Math.PI) / 180;
    } else {
      this.walkBobZ = 0;
      this.walkTiltRad = 0;
    }

    this.body.x = entity.pos.x + visualXOffset;
    this.shadow.x = entity.pos.x + blinkX;
    this.aura.x = entity.pos.x + visualXOffset;
    this.bodyPlaced.y = entity.pos.y + blinkY;
    this.bodyPlaced.z = entity.pos.z + visualZOffset;
    this.auraPlaced.y = entity.pos.y + blinkY;
    this.auraPlaced.z = entity.pos.z + visualZOffset;
    this.shadowPlaced.y = entity.pos.y + blinkY;
    this.body.setAngle(airborneTilt !== 0 ? airborneTilt : walkKin ? walkKin.angleDeg : entity.facing * 12 * lean);

    const totalZ = entity.pos.z + visualZOffset;
    const lift = Math.min(1, totalZ / 240);
    const walkShadow = walkKin ? walkKin.shadowFactor : 1;
    this.shadow.setScale(this.shadowScale * (1 - lift * 0.35) * walkShadow).setAlpha(1 - lift * 0.5);
    this.body.setFlipX(this.monsterArt ? entity.facing === 1 : entity.facing === -1);

    if (this.monsterArt && ai) {
      if (this.monsterArt.id === 'king') {
        const key = ai.rift?.second ? this.monsterArt.key : 'goblin-kingdom:cart';
        if (this.body.texture.key !== key && this.scene.textures.exists(key)) {
          this.body.setTexture(key);
          this.currentSheetFrame = -1;
        }
      }
      const index = ghostFrameFor(entity, ai);
      if (this.currentSheetFrame !== index) {
        this.body.setFrame(index);
        this.currentSheetFrame = index;
      }
      if (this.monsterArt.hover && index !== 11) {
        this.bodyPlaced.z += this.monsterArt.hover + 2 * Math.sin((entity.stateTicks + entity.id) / 9);
      }
    } else if (this.sheetMode) {
      if (entity.state === 'move' && gait === 'walk' && this.walkSheetKey) {
        this.setSheetTextureAndFrame(this.walkSheetKey, walkStep);
      } else {
        this.setSheetTextureAndFrame(SWORDMASTER_SHEET_KEY, swordmasterFrameFor(entity, cast));
      }
      this.body.setScale(this.baseScale * swordmasterPoseScale(this.currentSheetFrame));
      const tickKey = cast ? f : entity.stateTicks;
      if (baseId === 'sm_jianwu' && f >= 12 && f <= 90 && tickKey % 3 === 0 && tickKey !== this.lastAfterimageTick) {
        // 幻影剑舞：左右错位生成墨黑 + 冰蓝双色半透明剑魂幻影分身（复刻视频 00:30）
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(-22 * entity.facing, 0x162436, 0.58);
        this.spawnAfterimage(20 * entity.facing, 0x8be6ff, 0.5, Math.max(8, (this.currentSheetFrame + 1) % 15));
      } else if (baseId === 'sm_baofeng' && f >= 36 && f <= 156 && tickKey % 2 === 0 && tickKey !== this.lastAfterimageTick) {
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(0, tickKey % 4 === 0 ? 0xe8f9ff : 0x6cd8ff, 0.56);
      } else if (baseId === 'sm_menglong' && f >= 7 && f <= 54 && tickKey % 3 === 0 && tickKey !== this.lastAfterimageTick) {
        // 猛龙化身苍蓝剑气巨龙来回前窜：本体化作电光虚影 + 霜蓝龙影残像
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(-entity.facing * 12, tickKey % 6 === 0 ? 0xffffff : 0x70e4ff, 0.52);
      } else if (baseId === 'sm_shunzhan' && f >= 8 && f <= 20 && tickKey % 2 === 0 && tickKey !== this.lastAfterimageTick) {
        // 80 级极·神剑术（瞬斩·护石）：超音速居合穿刺拖出密集纯白+冰蓝残影
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(-entity.facing * 14, tickKey % 4 === 0 ? 0xffffff : 0x5ce1ff, 0.64);
      } else if (baseId === 'sm_shenkong' && f === 12 && tickKey !== this.lastAfterimageTick) {
        // 75 级极·神剑术（破空斩·护石）：斩击瞬间在本体前后生成 2 个挥剑剑神残像
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(entity.facing * 32, 0x8be6ff, 0.72);
        this.spawnAfterimage(-entity.facing * 26, 0xc8f4ff, 0.62);
      } else if (baseId === 'sm_triple' && f >= 6 && f <= 36 && tickKey % 2 === 0 && tickKey !== this.lastAfterimageTick) {
        // 三段斩 / 五段斩：低身贴地疾冲密集银蓝残影拖尾（还原端游经典拖影拉丝感）
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(-entity.facing * 10, tickKey % 4 === 0 ? 0xe8fbff : 0x6cd8ff, 0.48);
      } else {
        const fastSkill =
          baseId === 'sm_triple' ||
          baseId === 'sm_pojun' ||
          baseId === 'sm_zhanlong' ||
          baseId === 'sm_shenkong' ||
          baseId === 'sm_shunzhan';
        const dashOrSkill =
          (entity.state === 'move' && gait === 'run' && entity.stateTicks % 7 === 0) ||
          (fastSkill && tickKey % 3 === 0) ||
          (cast?.phase === 'active' && !fastSkill && tickKey % 4 === 0);
        if (dashOrSkill && tickKey !== this.lastAfterimageTick) {
          this.lastAfterimageTick = tickKey;
          const tint = fastSkill && tickKey % 6 === 0 ? 0xffffff : 0x5ce1ff;
          this.spawnAfterimage(0, tint, fastSkill ? 0.42 : 0.3);
        }
      }
    } else if (this.berserkerSheetMode) {
      if (entity.state === 'move' && gait === 'walk' && this.walkSheetKey) {
        this.setSheetTextureAndFrame(this.walkSheetKey, walkStep);
      } else {
        this.setSheetTextureAndFrame(BERSERKER_SHEET_KEY, berserkerFrameFor(entity, cast, gait));
      }
      this.body.setScale(this.scaleForSheetKey(this.currentBaseSheetKey));
      const tickKey = cast ? f : entity.stateTicks;
      const isBzSwingBurst =
        (baseId === 'bz_basic_1' && f === 4) ||
        (baseId === 'bz_basic_2' && f === 4) ||
        (baseId === 'bz_basic_3' && f === 5) ||
        (baseId === 'bz_basic_4' && f === 7) ||
        (baseId === 'bz_uppercut' && f === 5) ||
        (baseId === 'bz_shizijian' && (f === 6 || f === 12 || f === 18)) ||
        (baseId === 'bz_daxi' && f >= 260 && f <= 262);
      // 狂战士全套挥砍动作带残影：出刀瞬间拖出 2~3 层暗血/绯红渐隐人物重影，高速冲刺与跃砸逐帧留痕
      if (isBzSwingBurst && tickKey !== this.lastAfterimageTick) {
        this.lastAfterimageTick = tickKey;
        const heavySwing = baseId === 'bz_basic_4' || baseId === 'bz_daxi' || (baseId === 'bz_shizijian' && f === 18);
        const upOffset = baseId === 'bz_uppercut' ? 3 : 0;
        this.spawnBerserkerSwingTrail(entity.facing, heavySwing ? 3 : 2, heavySwing ? 12 : 9, heavySwing ? 230 : 185, upOffset);
      } else if (
        (baseId === 'bz_triple' || baseId === 'bz_xuejian' || baseId === 'bz_dabeng' || baseId === 'bz_bengshan') &&
        f >= 1 &&
        (baseId === 'bz_bengshan' ? f <= 12 && f % 2 === 0 : baseId === 'bz_triple' ? f % 2 === 0 : f % 3 === 0) &&
        tickKey !== this.lastAfterimageTick
      ) {
        this.lastAfterimageTick = tickKey;
        const tint = f % 4 === 0 ? 0xff4656 : 0x8f1018;
        this.spawnAfterimage(-entity.facing * 10, tint, 0.46, this.currentSheetFrame, {
          durationMs: 210,
          driftX: -entity.facing * 8,
        });
      } else if (isBackstep && f >= 2 && f <= 21 && f % 4 === 0 && tickKey !== this.lastAfterimageTick) {
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(entity.facing * 6, 0x700c14, 0.34, this.currentSheetFrame, { durationMs: 160 });
      }
    } else if (this.asuraSheetMode) {
      if (entity.state === 'move' && gait === 'walk' && this.walkSheetKey) {
        this.setSheetTextureAndFrame(this.walkSheetKey, walkStep);
      } else {
        this.setSheetTextureAndFrame(ASURA_SHEET_KEY, asuraFrameFor(entity, cast, gait));
      }
      this.body.setScale(this.scaleForSheetKey(this.currentBaseSheetKey));
      const tickKey = cast ? f : entity.stateTicks;
      if (
        (baseId === 'as_triple' || baseId === 'as_xieguang' || baseId === 'as_dilie_eye') &&
        f >= 1 &&
        tickKey % 3 === 0 &&
        tickKey !== this.lastAfterimageTick
      ) {
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(-entity.facing * 10, tickKey % 6 === 0 ? 0xa8e8ff : 0x8b7cf6, 0.48, this.currentSheetFrame, {
          durationMs: 200,
          driftX: -entity.facing * 8,
        });
      }
    } else if (this.idleSheetKey) {
      if (entity.state === 'move') {
        if (gait === 'walk' && this.walkSheetKey) {
          this.setSheetTextureAndFrame(this.walkSheetKey, walkStep);
        } else if (this.moveSheetKey) {
          this.setSheetTextureAndFrame(this.moveSheetKey, mod(Math.floor(entity.stateTicks / 6), 4));
        } else {
          this.setSheetTextureAndFrame(this.idleSheetKey, mod(Math.floor(entity.stateTicks / 14), 4));
        }
      } else if (entity.state === 'attack' || entity.state === 'skill') {
        const activeKey = this.moveSheetKey ?? this.idleSheetKey;
        const attackFrame = cast?.phase === 'startup' ? 0 : cast?.phase === 'active' ? mod(Math.floor(f / 4) + 1, 4) : 3;
        this.setSheetTextureAndFrame(activeKey, attackFrame);
      } else if (entity.state === 'hit' || entity.state === 'down' || entity.state === 'dead') {
        this.setSheetTextureAndFrame(this.idleSheetKey, 2);
      } else {
        this.setSheetTextureAndFrame(this.idleSheetKey, mod(Math.floor(entity.stateTicks / 14), 4));
      }
      // 高速突进/爆发技能拖出职业色残影；后跳滞空拖出轻跃动残影
      if (
        (baseId === 'bz_triple' || baseId === 'bz_xuejian' || baseId === 'bz_dabeng') &&
        f % 3 === 0 &&
        f !== this.lastAfterimageTick
      ) {
        this.lastAfterimageTick = f;
        this.spawnAfterimage(-entity.facing * 10, f % 6 === 0 ? 0xff4d5a : 0xd8202a, 0.45);
      } else if (
        (baseId === 'sb_triple' || baseId === 'sb_ghost_flash') &&
        f % 3 === 0 &&
        f !== this.lastAfterimageTick
      ) {
        this.lastAfterimageTick = f;
        this.spawnAfterimage(-entity.facing * 10, f % 6 === 0 ? 0xc896ff : 0x5c2e91, 0.48);
      } else if (
        (baseId === 'gb_guibu' || baseId === 'gb_shuangren' || baseId === 'gb_gongming_lihun') &&
        f % 2 === 0 &&
        f !== this.lastAfterimageTick
      ) {
        this.lastAfterimageTick = f;
        this.spawnAfterimage(-entity.facing * 12, f % 4 === 0 ? 0x88f0e2 : 0x2a6f82, 0.52);
      } else if (isBackstep && f >= 2 && f <= 21 && f % 4 === 0 && f !== this.lastAfterimageTick) {
        this.lastAfterimageTick = f;
        this.spawnAfterimage(entity.facing * 6, baseId === 'bz_backstep' ? 0x8a0e16 : 0x70c8ff, 0.32);
      }
    } else {
      const pose = poseFor(entity, cast);
      const anim = pose.anim === 'move' && gait === 'walk' ? 'walk' : pose.anim;
      this.setFrame(anim, pose.frame);
    }

    this.drawStatusAura(entity, cast, visualZOffset);
    const isDragonRush = baseId === 'sm_menglong' && f >= 7 && f <= 52;
    const isBloodDemonRush = baseId === 'bz_xuemo_shitian' && f >= 3 && f <= 33;
    const flash = (entity.state === 'hit' && entity.stateTicks <= 3) || this.hitFlashTicks > 0;
    if (this.hitFlashTicks > 0) this.hitFlashTicks--;
    if (flash) this.body.setTintFill(0xffffff);
    else if (isDragonRush) this.body.setTint(0x88eeff);
    else this.body.clearTint();
    // 血魔·弑天化形扑咬期（f 3..33）完全隐藏人形本体，由原版 6 帧血魔巨兽接管演出；并保持无敌帧不闪烁
    this.body.setAlpha(entity.state === 'dead' ? 0.75 : isBloodDemonRush ? 0 : isDragonRush ? 0.45 : 1);
  }

  /** 静态摆放（菜单 / 城镇）：手动指定动画帧 */
  pose(anim: ActorAnim, frame: number): void {
    this.setFrame(anim, frame);
  }

  /** 静态 / 滚筒舞台移动与纵深重排（2.5D 投影按 y 排序，z 抬高离地；城镇 walk 自动附带步态微起伏） */
  placeAt(x: number, y: number, z = 0): void {
    const facing: 1 | -1 = this.body.flipX ? -1 : 1;
    const walkKin = this.currentAnim === 'walk' && z === 0 ? walkKinematicsFor(this.currentAnimFrame, facing) : null;
    const bobZ = walkKin ? walkKin.bobZ : 0;
    this.walkBobZ = bobZ;
    this.walkTiltRad = walkKin ? walkKin.tiltRad : 0;
    this.body.setAngle(walkKin ? walkKin.angleDeg : 0);
    this.shadow.setScale(this.shadowScale * (walkKin ? walkKin.shadowFactor : 1));
    this.body.x = x;
    this.shadow.x = x;
    this.aura.x = x;
    this.bodyPlaced.y = y;
    this.bodyPlaced.z = z + bobZ;
    this.shadowPlaced.y = y;
    this.auraPlaced.y = y;
    this.auraPlaced.z = z + bobZ;
    this.projection.apply();
  }

  /** 按倍率调整本体与脚底影子尺寸（供滚筒前大后小透视缩放） */
  setPreviewScale(factor: number): void {
    this.body.setScale(this.baseScale * factor);
    this.shadow.setScale(this.shadowScale * factor);
  }

  destroy(): void {
    this.projection.remove(this.shadowPlaced);
    this.projection.remove(this.auraPlaced);
    this.projection.remove(this.bodyPlaced);
    for (const ghost of this.afterimages) {
      if (ghost.scene) ghost.destroy();
    }
    this.afterimages.clear();
    this.aura.destroy();
    this.body.destroy();
    this.shadow.destroy();
  }
}

/** 菜单 / 城镇的站桩角色：定时切换待机帧（呼吸），不依赖规则层 */
export class IdleActor extends ActorSprite {
  private readonly timer: Phaser.Time.TimerEvent;
  private frame = 0;

  constructor(
    scene: Phaser.Scene,
    library: ActorLibrary,
    skin: ActorSkin,
    projection: StageProjection,
    x: number,
    y: number,
    facing: 1 | -1 = 1,
    shadowKey = 'pxshadow',
  ) {
    super(scene, library, skin, projection, { pos: { x, y, z: 0 }, facing }, shadowKey);
    this.body.x = x;
    this.shadow.x = x;
    this.shadow.setScale(this.shadowScale);
    this.timer = scene.time.addEvent({ delay: 240, loop: true, callback: () => this.tick() });
  }

  private tick(): void {
    this.frame = mod(this.frame + 1, POSES.idle.length);
    this.setFrame('idle', this.frame);
  }

  override destroy(): void {
    this.timer.remove(false);
    super.destroy();
  }
}
