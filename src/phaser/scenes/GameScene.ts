import Phaser from 'phaser';
import { getCharacter } from '../../data/characters';
import { setPlaytestTarget, type PlaytestTarget } from '../../playtest';
import {
  createEventBus,
  createFixedStepper,
  createInputState,
  createPlayer,
  createRng,
  endStep,
  pressAction,
  pressCode,
  readFrame,
  releaseAction,
  releaseAll,
  releaseCode,
  stepPlayer,
  type SimEvents,
  type Vec3,
} from '../../sim';
import { DEFAULT_BOUNDS, ROOM } from '../../sim/player';
import type { ResolvedTuning } from '../../sim/tuning';
import type { TuningStore } from '../../tuning';
import { getUiRoot } from '../../ui/dom';
import { createHud, type Hud } from '../../ui/overlay';
import { mountTouchControls } from '../../ui/touch';
import { SCENE_KEYS } from '../config';
import { GREY, actorLookFrom, drawActor, drawDummy, drawShadow, type ActorLook } from '../greybox';
import { RoomView } from '../room';
import { requireTuning } from '../runtime';
import { StageProjection, type Placed } from '../ysort';

const DEFAULT_SEED = 70;
const DUMMY_COUNT = 4;
const FALLBACK_LOOK: ActorLook = { width: 32, height: 64, body: 0x9ad7ff, dark: 0x3d6f94, accent: 0xd4b46a };

interface Dummy {
  pos: Vec3;
  body: Phaser.GameObjects.Container;
  shadowGfx: Phaser.GameObjects.Graphics;
  placed: Placed;
  shadowPlaced: Placed;
}

/**
 * 战斗场景（一期最小可玩：角色方块在地面带里横移 / 纵深移动 / 跳跃）。
 *
 * 职责边界：
 * - 规则推进只发生在 simStep()（固定 60Hz），输入来自 InputState；
 * - syncView() 只读 player 状态做投影、镜头与 HUD，不写规则状态；
 * - 特效（落地尘土、攻击弧光）只订阅 simEvents。
 */
export class GameScene extends Phaser.Scene implements PlaytestTarget {
  private tuning!: TuningStore;
  private resolved!: ResolvedTuning;
  private readonly simEvents = createEventBus<SimEvents>();
  private readonly stepper = createFixedStepper();
  private readonly keys = createInputState();
  private player = createPlayer();
  private seed = DEFAULT_SEED;
  private rng = createRng(DEFAULT_SEED);

  private room?: RoomView;
  private projection?: StageProjection;
  private body?: Phaser.GameObjects.Container;
  private bodyGraphics?: Phaser.GameObjects.Graphics;
  private bodyPlaced?: Placed;
  private shadow?: Phaser.GameObjects.Graphics;
  private shadowPlaced?: Placed;
  private dummies: Dummy[] = [];
  private hud?: Hud;
  private readonly cleanups: (() => void)[] = [];
  private drawnFacing: 1 | -1 = 1;
  private look: ActorLook = FALLBACK_LOOK;
  private characterName = '剑魂（灰盒）';
  private hudElapsedMs = 0;

  constructor() {
    super(SCENE_KEYS.game);
  }

  create(): void {
    this.tuning = requireTuning(this);
    this.resolved = this.tuning.resolved();
    this.player = createPlayer();
    this.stepper.reset();
    this.seed = DEFAULT_SEED;
    this.rng = createRng(this.seed);
    this.cameras.main.setBackgroundColor(GREY.bg);

    const hero = getCharacter('swordmaster');
    this.characterName = hero ? `${hero.name}（灰盒）` : this.characterName;
    this.look = hero ? actorLookFrom(hero.greybox) : FALLBACK_LOOK;

    this.room = new RoomView(this);
    this.projection = new StageProjection(() => this.room?.groundY ?? 0);
    this.buildPlayer();
    this.buildDummies();
    this.bindKeyboard();
    this.mountTouch();
    this.bindEffects();
    this.hud = createHud(getUiRoot(), { showReadout: this.resolved.showReadout });
    this.cleanups.push(
      this.tuning.onChange(() => {
        this.resolved = this.tuning.resolved();
      }),
    );
    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);
    setPlaytestTarget(this);
    this.syncView(0, true);
  }

  override update(_time: number, delta: number): void {
    const steps = this.stepper.advance(delta);
    for (let i = 0; i < steps; i++) this.simStep();
    this.syncView(delta, false);
    this.updateHud(delta);
  }

  // ---------- 规则 ----------

  /** 一个固定步：读输入帧 → 推进规则 → 清空边沿 */
  private simStep(): void {
    const frame = readFrame(this.keys);
    if (frame.pressed.has('pause')) {
      endStep(this.keys);
      this.scene.start(SCENE_KEYS.menu);
      return;
    }
    stepPlayer(this.player, frame, this.resolved, this.stepper.stepMs / 1000, DEFAULT_BOUNDS, this.simEvents);
    endStep(this.keys);
  }

  // ---------- 表现 ----------

  private buildPlayer(): void {
    if (!this.projection) return;
    this.shadow = this.add.graphics();
    drawShadow(this.shadow, 22, 7);
    this.shadowPlaced = { object: this.shadow, y: 0, z: 0, depthOffset: -0.5 };

    this.bodyGraphics = this.add.graphics();
    drawActor(this.bodyGraphics, this.look, this.player.facing);
    this.drawnFacing = this.player.facing;
    this.body = this.add.container(0, 0, [this.bodyGraphics]);
    this.bodyPlaced = { object: this.body, y: 0, z: 0 };

    this.projection.add(this.shadowPlaced);
    this.projection.add(this.bodyPlaced);
  }

  /** 木桩占位怪：位置来自种子 RNG，同一种子摆放相同 */
  private buildDummies(): void {
    for (const dummy of this.dummies) {
      this.projection?.remove(dummy.placed);
      this.projection?.remove(dummy.shadowPlaced);
      dummy.body.destroy();
      dummy.shadowGfx.destroy();
    }
    this.dummies = [];
    if (!this.projection) return;
    for (let i = 0; i < DUMMY_COUNT; i++) {
      const pos = { x: this.rng.range(520, ROOM.width - 120), y: this.rng.range(12, ROOM.depth - 12), z: 0 };
      const shadowGfx = this.add.graphics();
      drawShadow(shadowGfx, 20, 6);
      const graphics = this.add.graphics();
      drawDummy(graphics);
      const body = this.add.container(pos.x, 0, [graphics]);
      const shadowPlaced: Placed = { object: shadowGfx, y: pos.y, z: 0, depthOffset: -0.5 };
      const placed: Placed = { object: body, y: pos.y, z: 0 };
      this.projection.add(shadowPlaced);
      this.projection.add(placed);
      this.dummies.push({ pos, body, shadowGfx, placed, shadowPlaced });
    }
  }

  private bindKeyboard(): void {
    const keyboard = this.input.keyboard;
    if (keyboard) {
      keyboard.addCapture('SPACE,UP,DOWN,LEFT,RIGHT');      const onKeyDown = (event: KeyboardEvent): void => {
        pressCode(this.keys, event.code);
      };
      const onKeyUp = (event: KeyboardEvent): void => {
        releaseCode(this.keys, event.code);
      };
      keyboard.on('keydown', onKeyDown);
      keyboard.on('keyup', onKeyUp);
      this.cleanups.push(() => {
        keyboard.off('keydown', onKeyDown);
        keyboard.off('keyup', onKeyUp);
      });
    }
    const onBlur = (): void => releaseAll(this.keys);
    this.game.events.on(Phaser.Core.Events.BLUR, onBlur);
    this.cleanups.push(() => {
      this.game.events.off(Phaser.Core.Events.BLUR, onBlur);
    });
  }

  private mountTouch(): void {
    this.cleanups.push(
      mountTouchControls(getUiRoot(), {
        press: (action) => pressAction(this.keys, action),
        release: (action) => releaseAction(this.keys, action),
      }),
    );
  }

  private bindEffects(): void {
    this.cleanups.push(
      this.simEvents.on('player:land', (payload) => {
        this.dust(payload.x, payload.y, Math.min(14, 6 + Math.round(payload.impact / 120)));
      }),
    );
    this.cleanups.push(
      this.simEvents.on('player:attack', (payload) => {
        this.slash(payload.x, payload.y, payload.z, payload.facing);
      }),
    );
  }

  /** 落地尘土：一小撮灰白粒子 */
  private dust(x: number, y: number, count: number): void {
    if (!this.room) return;
    const emitter = this.add
      .particles(x, this.room.groundY + y - 4, 'px', {
        speed: { min: 30, max: 90 },
        angle: { min: 200, max: 340 },
        gravityY: 300,
        lifespan: { min: 200, max: 400 },
        scale: { start: 1.5, end: 0 },
        alpha: { start: 0.5, end: 0 },
        tint: 0xaeb6c4,
        emitting: false,
      })
      .setDepth(Math.round(y) + 0.25);
    emitter.explode(count);
    this.time.delayedCall(500, () => emitter.destroy());
  }

  /** 攻击弧光：朝向侧的白色弧线，快速淡出 */
  private slash(x: number, y: number, z: number, facing: 1 | -1): void {
    if (!this.room) return;
    const graphics = this.add.graphics().setPosition(x, this.room.groundY + y - z - 34).setDepth(Math.round(y) + 0.75);
    const base = facing === 1 ? -Math.PI / 3 : (2 * Math.PI) / 3;
    graphics.lineStyle(3, 0xffffff, 0.9).beginPath().arc(0, 0, 34, base, base + Math.PI / 3).strokePath();
    this.tweens.add({ targets: graphics, alpha: 0, duration: 140, onComplete: () => graphics.destroy() });
  }

  /** 把规则状态投影到画面：镜头、位置、遮挡 */
  private syncView(delta: number, snap: boolean): void {
    const camera = this.cameras.main;
    const target = Phaser.Math.Clamp(this.player.pos.x - camera.width / 2, 0, Math.max(0, ROOM.width - camera.width));
    const blend = snap ? 1 : 1 - Math.pow(1 - this.resolved.cameraLerp, Math.max(1, delta / (1000 / 60)));
    camera.scrollX += (target - camera.scrollX) * blend;

    if (this.player.facing !== this.drawnFacing && this.bodyGraphics) {
      drawActor(this.bodyGraphics, this.look, this.player.facing);
      this.drawnFacing = this.player.facing;
    }
    if (this.bodyPlaced && this.body) {
      this.bodyPlaced.y = this.player.pos.y;
      this.bodyPlaced.z = this.player.pos.z;
      this.body.x = this.player.pos.x;
    }
    if (this.shadowPlaced && this.shadow) {
      this.shadowPlaced.y = this.player.pos.y;
      this.shadow.x = this.player.pos.x;
      // 跳得越高影子越小越淡
      const lift = Math.min(1, this.player.pos.z / 240);
      this.shadow.setScale(1 - lift * 0.35).setAlpha(1 - lift * 0.5);
    }
    for (const dummy of this.dummies) {
      dummy.body.x = dummy.pos.x;
      dummy.shadowGfx.x = dummy.pos.x;
    }
    this.projection?.apply();
  }

  private updateHud(delta: number): void {
    this.hudElapsedMs += delta;
    if (this.hudElapsedMs < 100) return;
    this.hudElapsedMs = 0;
    this.hud?.update({
      name: this.characterName,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      x: this.player.pos.x,
      y: this.player.pos.y,
      z: this.player.pos.z,
      onGround: this.player.onGround,
      fps: this.game.loop.actualFps,
      tick: this.stepper.tick,
    });
  }

  private layout(): void {
    this.room?.layout();
    this.projection?.apply();
  }

  private teardown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.hud?.destroy();
    this.hud = undefined;
    this.simEvents.clear();
    this.room?.destroy();
    this.room = undefined;
    this.projection = undefined;
    this.dummies = [];
    this.body = undefined;
    this.bodyGraphics = undefined;
    this.shadow = undefined;
    setPlaytestTarget(null);
  }

  // ---------- OhMyGame 试玩桥 ----------

  snapshot(): unknown {
    const frame = readFrame(this.keys);
    return {
      scene: 'game',
      tick: this.stepper.tick,
      seed: this.seed,
      player: {
        x: this.player.pos.x,
        y: this.player.pos.y,
        z: this.player.pos.z,
        vx: this.player.vel.x,
        vy: this.player.vel.y,
        vz: this.player.vel.z,
        facing: this.player.facing,
        onGround: this.player.onGround,
        hp: this.player.hp,
        maxHp: this.player.maxHp,
      },
      input: { moveX: frame.moveX, moveY: frame.moveY },
      dummies: this.dummies.map((dummy) => ({ x: dummy.pos.x, y: dummy.pos.y })),
      room: { width: ROOM.width, depth: ROOM.depth, bounds: DEFAULT_BOUNDS },
      view: { width: this.scale.width, height: this.scale.height, groundY: this.room?.groundY ?? 0, scrollX: this.cameras.main.scrollX },
      tuning: this.resolved,
    };
  }

  reset(): void {
    this.scene.restart();
  }

  setSeed(seed: number): void {
    this.seed = seed >>> 0;
    this.rng = createRng(this.seed);
    this.buildDummies();
    this.syncView(0, true);
  }

  /** 按真实时间推进规则（自动试玩用），不受单帧补帧上限影响 */
  step(milliseconds: number): void {
    let remaining = Math.max(0, Number.isFinite(milliseconds) ? milliseconds : 0);
    const chunk = this.stepper.stepMs * this.stepper.maxCatchUp;
    while (remaining > 0) {
      const slice = Math.min(remaining, chunk);
      remaining -= slice;
      let steps = this.stepper.advance(slice);
      while (steps-- > 0) this.simStep();
    }
    this.syncView(0, true);
  }
}
