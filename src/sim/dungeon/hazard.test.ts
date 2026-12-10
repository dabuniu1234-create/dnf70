/**
 * 房间环境危害 · 恶灵迷雾（纯函数）：起雾延迟、雾前沿推进、呼吸条、窒息结算；以及幽灵列车各房间的雾参数口径。
 */

import { describe, expect, it } from 'vitest';
import { GHOST_TRAIN } from '../../data/dungeons/ghost-train';
import { ROOM } from '../core/body';
import type { CombatEntity } from '../core/entity';
import { breathRatio, createFog, SUFFOCATE_REPORT_TICKS, tickFog, type FogHooks, type FogState } from './hazard';

/** tickFog 只读英雄的 pos.x / maxHp */
function heroAt(x: number): CombatEntity {
  return { pos: { x, y: 70, z: 0 }, maxHp: 18000 } as unknown as CombatEntity;
}

const DEF = { type: 'fog' as const, pushTicks: 600, breathTicks: 180, suffocateHpPctPerSec: 3, startAfterTicks: 120 };
const START_X = -80;
const END_X = ROOM.width + 80;

/** 推进 roomTick ∈ [from, to]；hooks 可只给关心的那一项 */
function simulate(state: FogState, hero: CombatEntity, hooks: Partial<FogHooks>, from: number, to: number): void {
  const merged: FogHooks = { onSuffocate: () => undefined, ...hooks };
  for (let roomTick = from; roomTick <= to; roomTick++) tickFog(state, DEF, hero, roomTick, merged);
}

describe('恶灵迷雾 · 雾前沿', () => {
  it('进房 startAfterTicks 之内不起雾；起雾后从左侧 −80 匀速推到房间右侧 +80，pushTicks 推完', () => {
    const state = createFog(DEF);
    const hero = heroAt(1500);
    simulate(state, hero, {}, 0, 119);
    expect(state.started).toBe(false);
    expect(state.x).toBe(START_X);
    expect(state.inFog).toBe(false);
    simulate(state, hero, {}, 120, 120);
    expect(state.started).toBe(true);
    expect(state.x).toBe(START_X);
    simulate(state, hero, {}, 121, 420);
    expect(state.x).toBeCloseTo(800, 6); // 一半：(-80 + 1680) / 2
    simulate(state, hero, {}, 421, 719);
    expect(state.done).toBe(false);
    expect(state.x).toBeLessThan(END_X);
    simulate(state, hero, {}, 720, 720);
    expect(state.done).toBe(true);
    expect(state.x).toBe(END_X);
  });

  it('雾推完后整间房都是雾（不管站哪都 inFog）；没推完时只有站在雾前沿左侧才算在雾里', () => {
    const state = createFog(DEF);
    const hero = heroAt(700);
    simulate(state, hero, {}, 0, 385);
    expect(state.x).toBeLessThan(700);
    expect(state.inFog).toBe(false);
    simulate(state, hero, {}, 386, 386);
    expect(state.inFog).toBe(true);
    hero.pos.x = 1500;
    simulate(state, hero, {}, 387, 387);
    expect(state.inFog).toBe(false);
    simulate(state, hero, {}, 388, 720);
    expect(state.done).toBe(true);
    expect(state.inFog).toBe(true);
    expect(state.x).toBe(END_X);
  });
});

describe('恶灵迷雾 · 呼吸条与窒息', () => {
  it('在雾里呼吸条每 tick −1；归零后每秒掉 3% 最大 HP，每 15 tick 结算一次（首次不满一格）', () => {
    const state = createFog(DEF);
    const hero = heroAt(700);
    const reports: { tick: number; damage: number }[] = [];
    const changes: boolean[] = [];
    const hooks: FogHooks = {
      onSuffocate: (damage) => reports.push({ tick: lastTick, damage }),
      onFogChange: (inFog) => changes.push(inFog),
    };
    let lastTick = 0;
    for (let roomTick = 0; roomTick <= 620; roomTick++) {
      lastTick = roomTick;
      tickFog(state, DEF, hero, roomTick, hooks);
    }
    expect(changes).toEqual([true]);
    expect(state.breath).toBe(0);
    expect(breathRatio(state)).toBe(0);
    // 雾前沿越过 700：386；呼吸 180 tick → 565 归零并开始累计；第一次结算是 386 + 180 = 566 之后最近的 15 的倍数 = 570
    expect(reports[0]).toEqual({ tick: 570, damage: 54 }); // 565…570 共 6 tick × 9
    expect(reports[1]).toEqual({ tick: 585, damage: 135 }); // 15 tick × 9（18000 × 3% / 60）
    expect(reports[2]).toEqual({ tick: 600, damage: 135 });
    expect(reports).toHaveLength(4); // 570 / 585 / 600 / 615
    expect(SUFFOCATE_REPORT_TICKS).toBe(15);
  });

  it('离开雾后呼吸条每 tick +2 回满（上限 = 呼吸容量）；回满前再进雾接着掉', () => {
    const state = createFog(DEF);
    // 起雾前雾前沿停在 −80：站在它左侧（x < −80）就算在雾里——用这个阶段单测呼吸条，不用等雾推进
    const hero = heroAt(-100);
    simulate(state, hero, {}, 0, 39);
    expect(state.started).toBe(false);
    expect(state.inFog).toBe(true);
    expect(state.breath).toBe(180 - 40);
    hero.pos.x = 500;
    simulate(state, hero, {}, 40, 49);
    expect(state.inFog).toBe(false);
    expect(state.breath).toBe(180 - 40 + 20);
    simulate(state, hero, {}, 50, 70);
    expect(state.breath).toBe(180);
    expect(breathRatio(state)).toBe(1);
    hero.pos.x = -100;
    simulate(state, hero, {}, 71, 71);
    expect(state.breath).toBe(179);
  });
});

describe('恶灵迷雾 · 幽灵列车数据口径', () => {
  it('五个房间都有雾；非 Boss 房 45~105s 推完（清房时长的硬倒计时），车头 25s 起雾、240s 推满（软狂暴）', () => {
    const S = 60;
    expect(GHOST_TRAIN.rooms).toHaveLength(5);
    for (const room of GHOST_TRAIN.rooms) {
      expect(room.hazard?.type, room.id).toBe('fog');
      if (room.hazard?.type !== 'fog') continue;
      expect(room.hazard.breathTicks, room.id).toBeGreaterThanOrEqual(180);
      expect(room.hazard.suffocateHpPctPerSec, room.id).toBe(3);
      expect(room.hazard.startAfterTicks ?? 0, room.id).toBeLessThanOrEqual(25 * S);
      if (room.kind === 'boss') {
        expect(room.hazard.pushTicks).toBe(240 * S);
        expect(room.hazard.startAfterTicks).toBe(25 * S);
      } else {
        expect(room.hazard.pushTicks, room.id).toBeGreaterThanOrEqual(45 * S);
        expect(room.hazard.pushTicks, room.id).toBeLessThanOrEqual(105 * S);
      }
    }
    // 车头的雾最慢：按「Boss 房约 1.5~2 分钟」的战斗时长，2 分钟时雾才推到房间中段
    const boss = GHOST_TRAIN.rooms.at(-1)!;
    const bossHazard = boss.hazard?.type === 'fog' ? boss.hazard : undefined;
    if (!bossHazard) throw new Error('车头应有雾');
    const frontAt = (seconds: number): number => START_X + (END_X - START_X) * Math.min(1, Math.max(0, (seconds - bossHazard.startAfterTicks! / S) / (bossHazard.pushTicks / S)));
    expect(frontAt(120)).toBeLessThan(ROOM.width / 2);
    expect(frontAt(20)).toBe(START_X); // 起雾前不动
    expect(frontAt(25)).toBe(START_X);
    expect(frontAt(265)).toBe(END_X); // 25s + 240s 推满
  });
});
