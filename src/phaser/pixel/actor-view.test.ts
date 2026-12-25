import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({
  default: {
    BlendModes: { ADD: 1 },
  },
}));
import { createEntity } from '../../sim/core/entity';
import {
  ASURA_FRAME,
  ASURA_SHEET_KEY,
  BERSERKER_FRAME,
  BERSERKER_SHEET_KEY,
  HERO_IDLE_FRAME,
  SWORDMASTER_FRAME,
  SWORDMASTER_SHEET_KEY,
  heroIdleSheetKey,
  heroMoveSheetKey,
  heroWalkSheetKey,
} from '../assets';
import type { StageProjection } from '../ysort';
import type { ActorLibrary } from './actor-library';
import { ActorSprite, walkKinematicsFor } from './actor-view';

function createMockScene(textureKeys: string[]) {
  const existing = new Set(['pxshadow', 'pxshadow-lg', ...textureKeys]);
  const makeImage = (x: number, y: number, key: string, frame = 0) => {
    const img: Record<string, unknown> = {
      x,
      y,
      angle: 0,
      scaleX: 1,
      scaleY: 1,
      originX: 0.5,
      originY: 0.5,
      flipX: false,
      alpha: 1,
      depth: 0,
      texture: { key },
      frame: { name: frame, height: key.includes('-c') ? 144 : 288 },
      setOrigin(ox: number, oy: number) {
        img.originX = ox;
        img.originY = oy;
        return img;
      },
      setScale(sx: number, sy?: number) {
        img.scaleX = sx;
        img.scaleY = sy ?? sx;
        return img;
      },
      setAngle(deg: number) {
        img.angle = deg;
        return img;
      },
      setFlipX(flip: boolean) {
        img.flipX = flip;
        return img;
      },
      setAlpha(a: number) {
        img.alpha = a;
        return img;
      },
      setTexture(k: string, f = 0) {
        img.texture = { key: k };
        img.frame = { name: f, height: k.includes('-c') ? 144 : 288 };
        return img;
      },
      setFrame(f: number) {
        (img.frame as { name: number }).name = f;
        return img;
      },
      setTint() {
        return img;
      },
      setTintFill() {
        return img;
      },
      clearTint() {
        return img;
      },
      destroy() {},
    };
    return img;
  };
  const makeGraphics = () => {
    const g: Record<string, unknown> = {
      x: 0,
      y: 0,
      clear: () => g,
      lineStyle: () => g,
      fillStyle: () => g,
      strokeEllipse: () => g,
      fillRect: () => g,
      strokeCircle: () => g,
      destroy: () => {},
    };
    return g;
  };
  return {
    sys: { isActive: () => false },
    textures: { exists: (k: string) => existing.has(k) },
    add: {
      image: (x: number, y: number, key: string, frame?: number) => makeImage(x, y, key, frame),
      graphics: () => makeGraphics(),
    },
  } as unknown as Phaser.Scene;
}

function createMockProjection(): StageProjection {
  return {
    add() {},
    remove() {},
    apply() {},
  } as unknown as StageProjection;
}

const mockLibrary = {
  texture: () => 'fallback',
} as unknown as ActorLibrary;

describe('walkKinematicsFor & ActorSprite walk animation', () => {
  it('walkKinematicsFor 在过步帧 (1/3) 产生微抬升与轻微前倾，着地帧 (0/2) 归零落地', () => {
    const contact = walkKinematicsFor(0, 1);
    const passing = walkKinematicsFor(1, 1);
    const contactLeft = walkKinematicsFor(2, -1);

    expect(contact.bobZ).toBe(0);
    expect(passing.bobZ).toBeGreaterThan(0);
    expect(passing.shadowFactor).toBeLessThan(contact.shadowFactor);
    expect(passing.angleDeg).toBeGreaterThan(contact.angleDeg);
    expect(contactLeft.angleDeg).toBeLessThan(0);
    expect(walkKinematicsFor(3, 1).bobZ).toBe(passing.bobZ);
  });

  it('狂战士与阿修罗在城镇 walk 与战斗 walk 均切到 *-walk 精灵表并保持等高缩放', () => {
    for (const job of ['berserker', 'asura'] as const) {
      const combatKey = job === 'berserker' ? BERSERKER_SHEET_KEY : ASURA_SHEET_KEY;
      const combatFrame = job === 'berserker' ? BERSERKER_FRAME : ASURA_FRAME;
      const walkKey = heroWalkSheetKey(job);
      const scene = createMockScene([combatKey, heroIdleSheetKey(job), walkKey, heroMoveSheetKey(job)]);
      const sprite = new ActorSprite(
        scene,
        mockLibrary,
        { id: job, palette: {} as never, scale: 1 },
        createMockProjection(),
        { pos: { x: 100, y: 120, z: 0 }, facing: 1 },
      );

      // 城镇走动：setFrame('walk', 1) + placeAt
      sprite.setFrame('walk', 1);
      sprite.placeAt(120, 120, 0);
      expect(sprite.body.texture.key).toBe(walkKey);
      expect(sprite.body.scaleX).toBeCloseTo(HERO_IDLE_FRAME.scale, 4);
      expect(sprite.walkOverlayOffset().bobZ).toBeGreaterThan(0);
      expect(sprite.walkOverlayOffset().tiltRad).toBeGreaterThan(0);

      // 城镇站立：setFrame('idle', 0) + placeAt 归零
      sprite.setFrame('idle', 0);
      sprite.placeAt(120, 120, 0);
      expect(sprite.body.texture.key).toBe(combatKey);
      expect(sprite.body.scaleX).toBeCloseTo(combatFrame.scale, 4);
      expect(sprite.walkOverlayOffset().bobZ).toBe(0);
      expect(sprite.walkOverlayOffset().tiltRad).toBe(0);

      // 战斗走动 vs 奔跑
      const entity = createEntity(1, { kind: 'player', name: job, pos: { x: 100, y: 70, z: 0 } });
      entity.state = 'move';
      entity.stateTicks = 7;
      sprite.sync(entity, undefined, 'walk');
      expect(sprite.body.texture.key).toBe(walkKey);
      expect(sprite.body.scaleX).toBeCloseTo(HERO_IDLE_FRAME.scale, 4);
      expect(sprite.walkOverlayOffset().bobZ).toBeGreaterThan(0);

      sprite.sync(entity, undefined, 'run');
      expect(sprite.body.texture.key).toBe(combatKey);
      expect(sprite.body.scaleX).toBeCloseTo(combatFrame.scale, 4);
      expect(sprite.walkOverlayOffset().bobZ).toBe(0);
    }
  });

  it('剑魂与基础职业在 walk 步态切到 *-walk 并同步步态起伏', () => {
    const smWalk = heroWalkSheetKey('swordmaster');
    const smScene = createMockScene([SWORDMASTER_SHEET_KEY, smWalk]);
    const smSprite = new ActorSprite(
      smScene,
      mockLibrary,
      { id: 'swordmaster', palette: {} as never, scale: 1 },
      createMockProjection(),
      { pos: { x: 100, y: 120, z: 0 }, facing: 1 },
    );
    const smEntity = createEntity(1, { kind: 'player', name: '剑魂', pos: { x: 100, y: 70, z: 0 } });
    smEntity.state = 'move';
    smEntity.stateTicks = 7;
    smSprite.sync(smEntity, undefined, 'walk');
    expect(smSprite.body.texture.key).toBe(smWalk);
    expect(smSprite.body.scaleX).toBeCloseTo(SWORDMASTER_FRAME.scale, 4);
    expect(smSprite.walkOverlayOffset().bobZ).toBeGreaterThan(0);

    const baseWalk = heroWalkSheetKey('sword');
    const baseMove = heroMoveSheetKey('sword');
    const baseIdle = heroIdleSheetKey('sword');
    const baseScene = createMockScene([baseIdle, baseWalk, baseMove]);
    const baseSprite = new ActorSprite(
      baseScene,
      mockLibrary,
      { id: 'sword', palette: {} as never, scale: 1 },
      createMockProjection(),
      { pos: { x: 100, y: 120, z: 0 }, facing: 1 },
    );
    baseSprite.sync(smEntity, undefined, 'walk');
    expect(baseSprite.body.texture.key).toBe(baseWalk);
    expect(baseSprite.walkOverlayOffset().bobZ).toBeGreaterThan(0);
    baseSprite.sync(smEntity, undefined, 'run');
    expect(baseSprite.body.texture.key).toBe(baseMove);
    expect(baseSprite.walkOverlayOffset().bobZ).toBe(0);
  });
});
