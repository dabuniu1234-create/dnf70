import { describe, expect, it } from 'vitest';
import { createEventBus, type SimEvents } from './events';
import { createInputState, endStep, pressCode, readFrame, type Action, type InputFrame } from './input';
import { DEFAULT_BOUNDS, ROOM, createPlayer, jumpVelocityFor, stepPlayer } from './player';
import { defaultTuningValues, resolveTuning } from './tuning';

const DT = 1 / 60;
const tuning = resolveTuning(defaultTuningValues());

function frame(moveX: -1 | 0 | 1 = 0, moveY: -1 | 0 | 1 = 0, pressed: readonly Action[] = []): InputFrame {
  return { moveX, moveY, held: new Set<Action>(), pressed: new Set<Action>(pressed) };
}

function run(steps: number, player: ReturnType<typeof createPlayer>, makeFrame: (i: number) => InputFrame, events?: ReturnType<typeof createEventBus<SimEvents>>): void {
  for (let i = 0; i < steps; i++) stepPlayer(player, makeFrame(i), tuning, DT, DEFAULT_BOUNDS, events);
}

describe('玩家移动规则', () => {
  it('初始站在地面中央，速度为 0', () => {
    const player = createPlayer();
    expect(player.pos.z).toBe(0);
    expect(player.onGround).toBe(true);
    expect(player.vel).toEqual({ x: 0, y: 0, z: 0 });
    expect(player.facing).toBe(1);
  });

  it('按住右：加速到移速上限并朝右', () => {
    const player = createPlayer();
    run(60, player, () => frame(1, 0));
    expect(player.vel.x).toBeCloseTo(tuning.moveSpeed, 0);
    expect(player.facing).toBe(1);
    expect(player.pos.x).toBeGreaterThan(200 + tuning.moveSpeed * 0.8);
    expect(player.pos.x).toBeLessThan(200 + tuning.moveSpeed * 1.01);
  });

  it('松开方向后减速停下', () => {
    const player = createPlayer();
    run(60, player, () => frame(-1, 0));
    run(30, player, () => frame(0, 0));
    expect(player.vel.x).toBe(0);
    expect(player.facing).toBe(-1);
  });

  it('跳跃：最高点≈跳跃高度，随后落地，并发出 jump / land 事件', () => {
    const bus = createEventBus<SimEvents>();
    const jumps: number[] = [];
    const lands: number[] = [];
    bus.on('player:jump', () => jumps.push(1));
    bus.on('player:land', (payload) => lands.push(payload.impact));

    const input = createInputState();
    pressCode(input, 'KeyC');
    const player = createPlayer();
    let peak = 0;
    for (let i = 0; i < 180; i++) {
      stepPlayer(player, readFrame(input), tuning, DT, DEFAULT_BOUNDS, bus);
      endStep(input);
      peak = Math.max(peak, player.pos.z);
    }
    expect(peak).toBeGreaterThan(tuning.jumpHeight * 0.9);
    expect(peak).toBeLessThan(tuning.jumpHeight * 1.1);
    expect(player.pos.z).toBe(0);
    expect(player.onGround).toBe(true);
    expect(jumps).toHaveLength(1);
    expect(lands).toHaveLength(1);
    expect(lands[0]).toBeGreaterThan(0);
  });

  it('空中再按跳不会二段跳', () => {
    const bus = createEventBus<SimEvents>();
    const jumps: number[] = [];
    bus.on('player:jump', () => jumps.push(1));
    const player = createPlayer();
    let pressed = true;
    for (let i = 0; i < 40; i++) {
      stepPlayer(player, frame(0, 0, pressed ? ['jump'] : []), tuning, DT, DEFAULT_BOUNDS, bus);
      pressed = i % 5 === 0; // 空中反复按跳
    }
    expect(jumps).toHaveLength(1);
  });

  it('纵深：↑ 向后（y 减小），↓ 向前（y 增大）', () => {
    const back = createPlayer();
    run(30, back, () => frame(0, -1));
    expect(back.pos.y).toBeLessThan(70);
    const front = createPlayer();
    run(30, front, () => frame(0, 1));
    expect(front.pos.y).toBeGreaterThan(70);
  });

  it('撞到房间边界会被夹住', () => {
    const player = createPlayer(DEFAULT_BOUNDS.maxX - 2, 70);
    run(30, player, () => frame(1, 0));
    expect(player.pos.x).toBe(DEFAULT_BOUNDS.maxX);
    const back = createPlayer(400, 2);
    run(30, back, () => frame(0, -1));
    expect(back.pos.y).toBe(DEFAULT_BOUNDS.minY);
  });

  it('按下攻击只发事件，不改位移', () => {
    const bus = createEventBus<SimEvents>();
    const attacks: number[] = [];
    bus.on('player:attack', (payload) => attacks.push(payload.facing));
    const player = createPlayer();
    stepPlayer(player, frame(0, 0, ['attack']), tuning, DT, DEFAULT_BOUNDS, bus);
    expect(attacks).toEqual([1]);
    expect(player.pos).toEqual({ x: 200, y: Math.round(ROOM.depth / 2), z: 0 });
  });

  it('调参立即生效：更大重力 + 更低跳跃 → 更矮的跳', () => {
    const lowTuning = resolveTuning({ ...defaultTuningValues(), 'world.gravity': 5000, 'player.jumpHeight': 80 });
    const player = createPlayer();
    let peak = 0;
    let pressed = true;
    for (let i = 0; i < 120; i++) {
      stepPlayer(player, frame(0, 0, pressed ? ['jump'] : []), lowTuning, DT);
      pressed = false;
      peak = Math.max(peak, player.pos.z);
    }
    expect(peak).toBeLessThan(95);
    expect(peak).toBeGreaterThan(65);
  });

  it('jumpVelocityFor 满足 v² = 2gh', () => {
    expect(jumpVelocityFor(160, 2200)).toBeCloseTo(Math.sqrt(2 * 2200 * 160));
  });
});
