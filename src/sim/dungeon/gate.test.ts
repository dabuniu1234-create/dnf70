import { describe, expect, it } from 'vitest';
import { GHOST_TRAIN } from '../../data/dungeons/ghost-train';
import { getMonster } from '../../data/monsters';
import { antiMagicFactor as panelAntiMagicFactor } from '../stats/panel';
import { antiMagicFactor, checkGate, gateOf, isAntiMagicPenalized } from './gate';
import { DIFFICULTY_NAMES, DIFFICULTY_TABLE, type DungeonDef } from './schema';
import { DT, MINI_DUNGEON, makeRun } from './testing/fixtures';
import type { InputFrame } from '../input';

function idle(): InputFrame {
  return { moveX: 0, moveY: 0, held: new Set(), pressed: new Set() };
}

function drive(run: ReturnType<typeof makeRun>, ticks: number): void {
  for (let i = 0; i < ticks; i++) run.step(DT, idle());
}

/** 异界本：各难度抗魔门槛写在 gates 里（dungeons.md §1：普通 10 / 冒险 40 / 王者 90 / 地狱 110） */
const OTHERVERSE: DungeonDef = {
  ...MINI_DUNGEON,
  id: 'test-otherverse',
  name: '测试异界',
  category: 'otherworld',
  entryLevel: 60,
  difficulties: ['normal', 'adventure', 'king', 'hero'],
  gates: {
    normal: { level: 60, fatigue: 6, antiMagic: 10 },
    adventure: { level: 60, fatigue: 6, antiMagic: 40 },
    king: { level: 60, fatigue: 6, antiMagic: 90 },
    hero: { level: 60, fatigue: 6, antiMagic: 110 },
  },
};

describe('入场门槛 · gateOf / checkGate', () => {
  it('难度表：普通 / 冒险 / 勇士 / 王者 / 勇者五档，怪物 HP / 攻击倍率逐档递增', () => {
    expect(Object.keys(DIFFICULTY_TABLE)).toEqual(['normal', 'adventure', 'warrior', 'king', 'hero']);
    expect(DIFFICULTY_NAMES).toEqual({ normal: '普通', adventure: '冒险', warrior: '勇士', king: '王者', hero: '勇者' });
    let hp = 0;
    let atk = 0;
    for (const def of Object.values(DIFFICULTY_TABLE)) {
      expect(def.hpMult).toBeGreaterThan(hp);
      expect(def.atkMult).toBeGreaterThan(atk);
      hp = def.hpMult;
      atk = def.atkMult;
    }
    expect(DIFFICULTY_TABLE.hero).toMatchObject({ hpMult: 2.8, atkMult: 1.9 });
  });

  it('幽灵列车（远古本）：五档难度，等级 65 / 疲劳 6，没有抗魔门槛；门票只展示', () => {
    expect(GHOST_TRAIN.difficulties).toEqual(['normal', 'adventure', 'warrior', 'king', 'hero']);
    for (const difficulty of GHOST_TRAIN.difficulties) {
      const gate = gateOf(GHOST_TRAIN, difficulty);
      expect(gate.difficulty).toBe(difficulty);
      expect(gate.level).toBe(65);
      expect(gate.fatigue).toBe(6);
      expect(gate.antiMagic).toBeUndefined();
      expect(gate.ticket).toContain('待确认');
    }
  });

  it('gateOf：副本表覆盖难度表；没写的难度用 entryLevel / 疲劳 0', () => {
    expect(gateOf(OTHERVERSE, 'king').antiMagic).toBe(90);
    expect(gateOf(MINI_DUNGEON, 'normal').antiMagic).toBeUndefined();
    expect(gateOf(MINI_DUNGEON, 'normal').level).toBe(1);
    // MINI_DUNGEON 没有 king 难度：门槛取 entryLevel
    expect(gateOf(MINI_DUNGEON, 'king').level).toBe(MINI_DUNGEON.entryLevel);
  });

  it('通过：等级 / 疲劳够 → ok，远古本抗魔倍率为 1', () => {
    const result = checkGate(GHOST_TRAIN, 'king', { level: 70, fatigue: 6 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.antiMagicFactor).toEqual({ atkMult: 1, hpMult: 1 });
    expect(isAntiMagicPenalized(GHOST_TRAIN, 'king', 0)).toBe(false);
  });

  it('等级不足 → level；疲劳不足 → fatigue（中文提示带数值）；不通过时没有倍率', () => {
    const lowLevel = checkGate(GHOST_TRAIN, 'normal', { level: 64, fatigue: 100 });
    expect(lowLevel.ok).toBe(false);
    if (!lowLevel.ok) {
      expect(lowLevel.reason).toBe('level');
      expect(lowLevel.message).toBe('等级不足：需要 65 级，当前 64 级');
    }
    const tired = checkGate(GHOST_TRAIN, 'normal', { level: 70, fatigue: 5 });
    expect(tired.ok).toBe(false);
    if (!tired.ok) {
      expect(tired.reason).toBe('fatigue');
      expect(tired.message).toBe('疲劳不足：需要 6，当前 5');
    }
    // 先查等级再查疲劳
    const both = checkGate(GHOST_TRAIN, 'normal', { level: 1, fatigue: 0 });
    if (!both.ok) expect(both.reason).toBe('level');
  });

  it('副本没有该难度 / 未知难度字符串 → unknownDifficulty', () => {
    const missing = checkGate(MINI_DUNGEON, 'warrior', { level: 99, fatigue: 99 });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.message).toContain('没有「勇士」难度');
    const unknown = checkGate(GHOST_TRAIN, 'hell', { level: 99, fatigue: 99 });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.reason).toBe('unknownDifficulty');
  });

  it('异界本抗魔：低于门槛不拒绝、只惩罚（最多 −70% 攻击 / HP）；高于门槛最多 +20% 攻击（与 stats/panel 同口径）', () => {
    const zero = checkGate(OTHERVERSE, 'adventure', { level: 70, fatigue: 10, antiMagic: 0 });
    expect(zero.ok).toBe(true);
    if (zero.ok) {
      expect(zero.antiMagicFactor.atkMult).toBeCloseTo(0.3, 9);
      expect(zero.antiMagicFactor.hpMult).toBeCloseTo(0.3, 9);
    }
    expect(isAntiMagicPenalized(OTHERVERSE, 'adventure', 0)).toBe(true);

    const half = checkGate(OTHERVERSE, 'adventure', { level: 70, fatigue: 10, antiMagic: 20 });
    if (half.ok) {
      expect(half.antiMagicFactor.atkMult).toBeCloseTo(0.65, 9);
      expect(half.antiMagicFactor.hpMult).toBeCloseTo(0.65, 9);
    }
    expect(isAntiMagicPenalized(OTHERVERSE, 'adventure', 20)).toBe(true);

    const slightlyOver = checkGate(OTHERVERSE, 'adventure', { level: 70, fatigue: 10, antiMagic: 45 });
    if (slightlyOver.ok) expect(slightlyOver.antiMagicFactor.atkMult).toBeCloseTo(1.1, 9);
    const capped = checkGate(OTHERVERSE, 'hero', { level: 70, fatigue: 10, antiMagic: 999 });
    if (capped.ok) {
      expect(capped.antiMagicFactor.atkMult).toBeCloseTo(1.2, 9);
      expect(capped.antiMagicFactor.hpMult).toBe(1);
    }
    expect(isAntiMagicPenalized(OTHERVERSE, 'hero', 999)).toBe(false);

    // 与属性层 antiMagicFactor 一致
    const panel = panelAntiMagicFactor(20, 40);
    expect(antiMagicFactor(20, 40)).toEqual({ atkMult: 1 + panel.bonus - panel.penalty, hpMult: 1 - panel.penalty });
    // 没有门槛（远古本）：奖惩都是 0
    expect(antiMagicFactor(999, undefined)).toEqual({ atkMult: 1, hpMult: 1 });
  });

  it('门票：一期只展示不拦截（没有门票道具也能进）', () => {
    const result = checkGate(GHOST_TRAIN, 'normal', { level: 70, fatigue: 6, items: [] });
    expect(result.ok).toBe(true);
  });
});

describe('入场门槛 · DungeonRun 接线', () => {
  it('不通过：start() 无效，phase 停在 lobby、不刷怪；snapshot.gate 给出原因', () => {
    const run = makeRun(GHOST_TRAIN, { profile: { level: 64, fatigue: 100 } });
    expect(run.phase).toBe('lobby');
    run.start();
    expect(run.phase).toBe('lobby');
    expect(run.monsters).toHaveLength(0);
    const gate = run.snapshot().gate;
    expect(gate?.ok).toBe(false);
    if (gate && !gate.ok) expect(gate.reason).toBe('level');
  });

  it('通过：start() 进第 1 房（门槛通过时才扣疲劳——扣疲劳由流程层负责，规则层只校验）', () => {
    const run = makeRun(GHOST_TRAIN, { profile: { level: 65, fatigue: 6 } });
    run.start();
    expect(run.phase).toBe('room');
    expect(run.roomIndex).toBe(0);
    expect(run.snapshot().gate?.ok).toBe(true);
  });

  it('抗魔惩罚落到英雄：异界门槛 40、抗魔 0 → 最大 HP ×0.3；达标则不缩', () => {
    const baseHp = makeRun(OTHERVERSE, { difficulty: 'adventure', profile: { level: 70, fatigue: 10, antiMagic: 40 } }).hero.maxHp;
    const penalized = makeRun(OTHERVERSE, { difficulty: 'adventure', profile: { level: 70, fatigue: 10, antiMagic: 0 } });
    expect(baseHp).toBe(18000);
    expect(penalized.hero.maxHp).toBe(Math.round(baseHp * 0.3));
    expect(penalized.hero.hp).toBe(penalized.hero.maxHp);
  });

  it('难度倍率：冒险档怪物 HP ×1.25 / 攻击 ×1.15，勇者档 HP ×2.8 / 攻击 ×1.9（怪物等级 = 副本等级）', () => {
    const normal = makeRun(MINI_DUNGEON, { difficulty: 'normal' });
    const adventure = makeRun(MINI_DUNGEON, { difficulty: 'adventure' });
    const hero = makeRun(OTHERVERSE, { difficulty: 'hero', profile: { level: 70, fatigue: 10, antiMagic: 110 } });
    for (const run of [normal, adventure, hero]) {
      run.start();
      drive(run, 1);
    }
    const soldier = (run: ReturnType<typeof makeRun>) => run.monsters[0]!.entity;
    // 表里的基准值（幽灵士兵：HP 430 / 物攻 = 700 × 怪物攻击缩放）
    const base = getMonster('gt_ghost_soldier')!.stats;
    expect(base.hp).toBe(430);
    expect(soldier(normal).maxHp).toBe(430);
    expect(soldier(normal).level).toBe(MINI_DUNGEON.dungeonLevel);
    expect(soldier(normal).physicalAtk).toBe(base.physicalAtk);
    expect(soldier(adventure).maxHp).toBe(Math.round(430 * 1.25));
    expect(soldier(adventure).physicalAtk).toBeCloseTo(base.physicalAtk! * 1.15, 9);
    expect(soldier(hero).maxHp).toBe(Math.round(430 * 2.8));
    expect(soldier(hero).physicalAtk).toBeCloseTo(base.physicalAtk! * 1.9, 9);
  });
});
