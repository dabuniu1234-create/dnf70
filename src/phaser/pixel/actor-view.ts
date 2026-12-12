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
  HERO_IDLE_FRAME,
  NPC_FRAME,
  SWORDMASTER_COSTUME_PAD,
  SWORDMASTER_FRAME,
  SWORDMASTER_SHEET_KEY,
  baseSkillId,
  hasHeroIdleArt,
  hasHeroMoveArt,
  hasHeroWalkArt,
  hasNpcArt,
  heroIdleSheetKey,
  heroMoveSheetKey,
  heroWalkSheetKey,
  npcSheetKey,
  swordmasterFrameFor,
  swordmasterIndexFor,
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
  private readonly sheetMode: boolean;
  private readonly idleSheetKey?: string;
  private readonly walkSheetKey?: string;
  private readonly moveSheetKey?: string;
  private currentSheetKey = '';
  private currentBaseSheetKey = '';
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
    if (this.currentBaseSheetKey && (this.sheetMode || this.idleSheetKey)) {
      this.setSheetTextureAndFrame(this.currentBaseSheetKey, this.currentSheetFrame);
    }
  }

  private resolveSheetKey(baseKey: string): string {
    const mapped = this.sheetOverrides[baseKey];
    return mapped && this.scene.textures.exists(mapped) ? mapped : baseKey;
  }

  setFrame(anim: ActorAnim, frame: number): void {
    if (this.sheetMode) {
      if (anim === 'walk' && this.walkSheetKey) {
        this.setSheetTextureAndFrame(this.walkSheetKey, mod(frame, 4));
        return;
      }
      const next = swordmasterIndexFor(anim, frame);
      this.setSheetTextureAndFrame(SWORDMASTER_SHEET_KEY, next);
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
      }
      return;
    }
    if (index !== this.currentSheetFrame) {
      this.currentSheetFrame = index;
      this.body.setFrame(index);
    }
  }

  private spawnAfterimage(offsetX = 0, tint = 0x5ce1ff, alpha = 0.34, frame = this.currentSheetFrame): void {
    if (!this.sheetMode || !this.scene.sys?.isActive()) return;
    const ghost = this.scene.add
      .image(this.body.x + offsetX, this.body.y, this.resolveSheetKey(SWORDMASTER_SHEET_KEY), frame)
      .setOrigin(this.body.originX, this.body.originY)
      .setScale(this.body.scaleX, this.body.scaleY)
      .setAngle(this.body.angle)
      .setFlipX(this.body.flipX)
      .setDepth(this.body.depth - 0.1)
      .setTint(tint)
      .setAlpha(alpha);
    this.afterimages.add(ghost);
    this.scene.tweens.add({
      targets: ghost,
      alpha: 0,
      duration: 140,
      onComplete: () => {
        this.afterimages.delete(ghost);
        if (ghost.scene) ghost.destroy();
      },
    });
  }

  private drawStatusAura(entity: CombatEntity, cast: CastPose | undefined, visualZ: number): void {
    const g = this.aura;
    g.clear();
    if (entity.state === 'dead') return;
    const t = entity.stateTicks;
    const hasPoji = entity.buffs.has('sm_poji');
    const charging = (cast?.chargedTicks ?? 0) > 0;

    if (entity.superArmor) {
      const pulse = 0.48 + 0.22 * Math.sin(t * 0.35);
      g.lineStyle(2, 0xff8c2a, pulse).strokeEllipse(0, -4, 52, 16);
      g.lineStyle(1, 0xffe066, pulse * 0.9).strokeEllipse(0, -34, 44, 72);
    }
    if (hasPoji) {
      for (let i = 0; i < 3; i++) {
        const phase = ((t * 2 + i * 11) % 33) / 33;
        const px = Math.sin(t * 0.14 + i * 2.1) * 18;
        const py = -8 - phase * 62 - visualZ * 0.1;
        g.fillStyle(i % 2 === 0 ? 0x9fe8ff : 0xffffff, (1 - phase) * 0.85).fillRect(px - 1, py - 2, 2, 4);
      }
    }
    if (charging) {
      const chargeR = 14 + ((cast?.chargedTicks ?? 0) % 10) * 1.4;
      g.lineStyle(2, 0xffffff, 0.85).strokeCircle(entity.facing * 12, -32, chargeR * 0.55);
      g.lineStyle(2, 0x5ce1ff, 0.65).strokeCircle(entity.facing * 12, -32, chargeR);
    }
  }

  /** 每帧：位置 / 朝向 / 动画 / 动作微表现 / 残影 / 状态光效 / 白闪 / 无敌闪烁 */
  sync(entity: CombatEntity, cast?: CastPose, gait?: MoveGait, ai?: MonsterAiState): void {
    const baseId = cast?.skillId ? baseSkillId(cast.skillId) : '';
    const f = cast?.frame ?? entity.stateTicks;
    const isWindup = cast?.phase === 'startup' || (cast?.chargedTicks ?? 0) > 0;
    const isActiveThrust =
      cast?.phase === 'active' &&
      (baseId === 'sm_triple' ||
        baseId === 'sm_pojun' ||
        baseId === 'sm_zhanlong' ||
        baseId === 'sm_menglong' ||
        baseId === 'sm_badao' ||
        baseId === 'sm_dabadao' ||
        baseId === 'sm_basic_3' ||
        baseId === 'sm_basic_4');
    // 暴风式剑阵高速瞬移：角色本体在 16 把插地剑阵内折线瞬闪（42..154 帧，共 12 次大幅折线穿刺）
    const isBaofengBlink = baseId === 'sm_baofeng' && f >= 42 && f <= 154;
    const blinkStep = isBaofengBlink ? Math.floor((f - 42) / 9) : 0;
    const blinkX = isBaofengBlink ? Math.cos(blinkStep * 1.9) * 124 : 0;
    const blinkY = isBaofengBlink ? Math.sin(blinkStep * 2.3) * 32 : 0;

    // 三段斩 / 五段斩原版鬼剑士姿态：压低重心大幅前倾贴地疾冲 + 水平速度拉伸 + 收刀平滑回正（绝不倒立旋转）
    const isTripleDash = baseId === 'sm_triple' && f >= 1 && f <= 44;
    let tripleLeanDeg = 0;
    let tripleScaleX = 1;
    let tripleScaleY = 1;
    if (isTripleDash) {
      if (f <= 8) {
        const p = f / 8;
        tripleLeanDeg = entity.facing * 12 * p;
        tripleScaleX = 1 + 0.06 * p;
        tripleScaleY = 1 - 0.1 * p;
      } else if (f <= 34) {
        tripleLeanDeg = entity.facing * 22;
        tripleScaleX = 1.12;
        tripleScaleY = 0.88;
      } else {
        const p = Math.min(1, (f - 34) / 10);
        tripleLeanDeg = entity.facing * 22 * (1 - p);
        tripleScaleX = 1 + 0.12 * (1 - p);
        tripleScaleY = 1 - 0.12 * (1 - p);
      }
    }

    const visualXOffset = (isActiveThrust ? entity.facing * 4 : 0) + blinkX;
    // 流星落滞空已由规则层 entity.pos.z（0 → 330 → 0）精确控制；暴风式终结瞬间跃起劈斩
    const visualZOffset = baseId === 'sm_baofeng' && f >= 155 && f <= 168 ? 58 : 0;
    const scaleYFactor = isTripleDash ? tripleScaleY : isWindup && (entity.state === 'attack' || entity.state === 'skill') ? 0.96 : 1;

    this.body.x = entity.pos.x + visualXOffset;
    this.shadow.x = entity.pos.x + blinkX;
    this.aura.x = entity.pos.x + visualXOffset;
    this.bodyPlaced.y = entity.pos.y + blinkY;
    this.bodyPlaced.z = entity.pos.z + visualZOffset;
    this.auraPlaced.y = entity.pos.y + blinkY;
    this.auraPlaced.z = entity.pos.z + visualZOffset;
    this.shadowPlaced.y = entity.pos.y + blinkY;
    this.body.setScale(this.baseScale * tripleScaleX, this.baseScale * scaleYFactor);
    this.body.setAngle(tripleLeanDeg);

    const totalZ = entity.pos.z + visualZOffset;
    const lift = Math.min(1, totalZ / 240);
    this.shadow.setScale(this.shadowScale * (1 - lift * 0.35)).setAlpha(1 - lift * 0.5);
    this.body.setFlipX(this.monsterArt ? entity.facing === 1 : entity.facing === -1);

    if (this.monsterArt && ai) {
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
        this.setSheetTextureAndFrame(this.walkSheetKey, mod(Math.floor(entity.stateTicks / 9), 4));
      } else {
        this.setSheetTextureAndFrame(SWORDMASTER_SHEET_KEY, swordmasterFrameFor(entity, cast));
      }
      const tickKey = cast ? f : entity.stateTicks;
      if (baseId === 'sm_jianwu' && f >= 12 && f <= 90 && tickKey % 3 === 0 && tickKey !== this.lastAfterimageTick) {
        // 幻影剑舞：左右错位生成墨黑 + 冰蓝双色半透明剑魂幻影分身（复刻视频 00:30）
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(-22 * entity.facing, 0x162436, 0.58);
        this.spawnAfterimage(20 * entity.facing, 0x8be6ff, 0.5, Math.max(8, (this.currentSheetFrame + 1) % 15));
      } else if (baseId === 'sm_baofeng' && f >= 42 && f <= 154 && tickKey % 3 === 0 && tickKey !== this.lastAfterimageTick) {
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(0, tickKey % 6 === 0 ? 0xe8f9ff : 0x6cd8ff, 0.54);
      } else if (baseId === 'sm_menglong' && f >= 7 && f <= 54 && tickKey % 3 === 0 && tickKey !== this.lastAfterimageTick) {
        // 猛龙化身苍蓝剑气巨龙来回前窜：本体化作电光虚影 + 霜蓝龙影残像
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(-entity.facing * 12, tickKey % 6 === 0 ? 0xffffff : 0x70e4ff, 0.52);
      } else if (baseId === 'sm_triple' && f >= 6 && f <= 36 && tickKey % 2 === 0 && tickKey !== this.lastAfterimageTick) {
        // 三段斩 / 五段斩：低身贴地疾冲密集银蓝残影拖尾（还原端游经典拖影拉丝感）
        this.lastAfterimageTick = tickKey;
        this.spawnAfterimage(-entity.facing * 10, tickKey % 4 === 0 ? 0xe8fbff : 0x6cd8ff, 0.48);
      } else {
        const fastSkill =
          baseId === 'sm_triple' ||
          baseId === 'sm_pojun' ||
          baseId === 'sm_zhanlong' ||
          baseId === 'sm_shenkong';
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
    } else if (this.idleSheetKey) {
      if (entity.state === 'move') {
        if (gait === 'walk' && this.walkSheetKey) {
          this.setSheetTextureAndFrame(this.walkSheetKey, mod(Math.floor(entity.stateTicks / 9), 4));
        } else if (this.moveSheetKey) {
          this.setSheetTextureAndFrame(this.moveSheetKey, mod(Math.floor(entity.stateTicks / 6), 4));
        } else {
          this.setSheetTextureAndFrame(this.idleSheetKey, mod(Math.floor(entity.stateTicks / 14), 4));
        }
      } else {
        this.setSheetTextureAndFrame(this.idleSheetKey, mod(Math.floor(entity.stateTicks / 14), 4));
      }
    } else {
      const pose = poseFor(entity, cast);
      const anim = pose.anim === 'move' && gait === 'walk' ? 'walk' : pose.anim;
      this.setFrame(anim, pose.frame);
    }

    this.drawStatusAura(entity, cast, visualZOffset);
    const isDragonRush = baseId === 'sm_menglong' && f >= 7 && f <= 52;
    const flash = entity.state === 'hit' && entity.stateTicks <= 3;
    if (flash) this.body.setTintFill(0xffffff);
    else if (isDragonRush) this.body.setTint(0x88eeff);
    else this.body.clearTint();
    const blinking = entity.invulnerableTicks > 0 && entity.state !== 'dead' && entity.state !== 'down';
    this.body.setAlpha(entity.state === 'dead' ? 0.75 : isDragonRush ? 0.45 : blinking ? (Math.floor(entity.invulnerableTicks / 4) % 2 ? 0.55 : 1) : 1);
  }

  /** 静态摆放（菜单 / 城镇）：手动指定动画帧 */
  pose(anim: ActorAnim, frame: number): void {
    this.setFrame(anim, frame);
  }

  /** 静态 / 滚筒舞台移动与纵深重排（2.5D 投影按 y 排序，z 抬高离地） */
  placeAt(x: number, y: number, z = 0): void {
    this.body.x = x;
    this.shadow.x = x;
    this.aura.x = x;
    this.bodyPlaced.y = y;
    this.bodyPlaced.z = z;
    this.shadowPlaced.y = y;
    this.auraPlaced.y = y;
    this.auraPlaced.z = z;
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
