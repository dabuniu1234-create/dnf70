/**
 * 像素角色视图：把规则层实体（CombatEntity）的状态映射到纹理帧，并按 2.5D 投影摆放。
 *
 * - 动画选择（只读实体状态）：idle 呼吸 · move 4 帧 · jump / fall · attack 3 帧（按施放 phase：起手 / 有效 / 收招）·
 *   skill / cast 2 帧 · hit 后仰 · airborne · down / dead 躺姿；
 * - 受击前 3 tick 整体白闪（tintFill），无敌帧期间闪烁；
 * - 纹理只换键不重画（ActorLibrary 缓存）。
 */

import Phaser from 'phaser';
import type { CombatEntity } from '../../sim/core/entity';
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
        const edge = d > 0.8 ? 0.3 : d > 0.6 ? 0.55 : 0.75;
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
  private readonly bodyPlaced: Placed;
  private readonly shadowPlaced: Placed;
  private currentKey = '';
  private readonly library: ActorLibrary;
  private readonly skin: ActorSkin;

  constructor(
    scene: Phaser.Scene,
    library: ActorLibrary,
    skin: ActorSkin,
    projection: StageProjection,
    entity: Pick<CombatEntity, 'pos' | 'facing'>,
    shadowKey = 'pxshadow',
  ) {
    this.library = library;
    this.skin = skin;
    ensureShadowTextures(scene);
    const idleKey = library.texture(skin.id, skin.palette, 'idle', 0);
    this.shadow = scene.add.image(0, 0, shadowKey);
    this.body = scene.add.image(0, 0, idleKey).setOrigin(ACTOR_FEET_X / ACTOR_FRAME_WIDTH, ACTOR_FEET_Y / ACTOR_FRAME_HEIGHT);
    this.body.setScale(skin.scale);
    this.body.setFlipX(entity.facing === -1);
    this.currentKey = idleKey;
    this.shadowPlaced = { object: this.shadow, y: entity.pos.y, z: 0, depthOffset: -0.5 };
    this.bodyPlaced = { object: this.body, y: entity.pos.y, z: entity.pos.z };
    projection.add(this.shadowPlaced);
    projection.add(this.bodyPlaced);
  }

  setFrame(anim: ActorAnim, frame: number): void {
    const key = this.library.texture(this.skin.id, this.skin.palette, anim, frame);
    if (key === this.currentKey) return;
    this.currentKey = key;
    this.body.setTexture(key);
    this.body.setOrigin(ACTOR_FEET_X / ACTOR_FRAME_WIDTH, ACTOR_FEET_Y / ACTOR_FRAME_HEIGHT);
  }

  /** 每帧：位置 / 朝向 / 动画 / 白闪 / 无敌闪烁 */
  sync(entity: CombatEntity, cast?: CastPose): void {
    this.body.x = entity.pos.x;
    this.shadow.x = entity.pos.x;
    this.bodyPlaced.y = entity.pos.y;
    this.bodyPlaced.z = entity.pos.z;
    this.shadowPlaced.y = entity.pos.y;
    const lift = Math.min(1, entity.pos.z / 240);
    this.shadow.setScale(this.skin.scale * (1 - lift * 0.35)).setAlpha(1 - lift * 0.5);
    this.body.setFlipX(entity.facing === -1);
    const pose = poseFor(entity, cast);
    this.setFrame(pose.anim, pose.frame);
    const flash = entity.state === 'hit' && entity.stateTicks <= 3;
    if (flash) this.body.setTintFill(0xffffff);
    else this.body.clearTint();
    const blinking = entity.invulnerableTicks > 0 && entity.state !== 'dead' && entity.state !== 'down';
    this.body.setAlpha(entity.state === 'dead' ? 0.75 : blinking ? (Math.floor(entity.invulnerableTicks / 4) % 2 ? 0.55 : 1) : 1);
  }

  /** 静态摆放（菜单 / 城镇）：手动指定动画帧 */
  pose(anim: ActorAnim, frame: number): void {
    this.setFrame(anim, frame);
  }

  destroy(): void {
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
    this.shadow.setScale(skin.scale);
    this.timer = scene.time.addEvent({ delay: 180, loop: true, callback: () => this.tick() });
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
