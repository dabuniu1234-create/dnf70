/**
 * 角色帧纹理库：按 (look, 动画, 帧) 生成并缓存到 Phaser TextureManager。
 * 同一 look 的帧在首次使用时生成（每帧 48×72；三职业全帧不到 100 张），
 * 之后只换纹理键，不在每帧重画像素。
 */

import Phaser from 'phaser';
import { ACTOR_ANIMS, ACTOR_FRAME_HEIGHT, ACTOR_FRAME_WIDTH, POSES, paintActorFrame, type ActorAnim, type ActorLookId, type ActorPalette } from './actor';
import { Px } from './px';

export class ActorLibrary {
  constructor(private readonly scene: Phaser.Scene) {}

  key(look: ActorLookId, anim: ActorAnim, frame: number): string {
    return `pxactor:${look}:${anim}:${frame}`;
  }

  frameCount(anim: ActorAnim): number {
    return POSES[anim].length;
  }

  /** 取某帧的纹理键（必要时生成） */
  texture(look: ActorLookId, palette: ActorPalette, anim: ActorAnim, frame: number): string {
    const key = this.key(look, anim, frame);
    if (this.scene.textures.exists(key)) return key;
    const index = Math.max(0, Math.min(POSES[anim].length - 1, frame));
    const px = new Px(ACTOR_FRAME_WIDTH, ACTOR_FRAME_HEIGHT, 7);
    paintActorFrame(px, palette, POSES[anim][index]!, index, anim);
    const texture = this.scene.textures.createCanvas(key, ACTOR_FRAME_WIDTH, ACTOR_FRAME_HEIGHT);
    if (texture) {
      const image = new ImageData(ACTOR_FRAME_WIDTH, ACTOR_FRAME_HEIGHT);
      image.data.set(px.data);
      texture.context.putImageData(image, 0, 0);
      texture.refresh();
    }
    return key;
  }

  /** 预生成某个 look 的全部动画帧（菜单 / 切角色时调用，避免战斗中首帧卡顿） */
  preload(look: ActorLookId, palette: ActorPalette): void {
    for (const anim of ACTOR_ANIMS) {
      for (let frame = 0; frame < POSES[anim].length; frame++) this.texture(look, palette, anim, frame);
    }
  }
}
