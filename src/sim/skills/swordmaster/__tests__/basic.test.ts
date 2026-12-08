/**
 * 里·鬼剑术：普攻四段连段、第 4 式浮空、武器形态（光剑 / 巨剑 / 短剑 / 钝器）。
 */

import { describe, expect, it } from 'vitest';
import { BASIC_1_KNOCKBACK, BASIC_COMBO_MAX_STANDOFF, getSwordmasterSkill } from '../index';
import { drive, driveUntil, makeRig, slotsWith, spawnDummy } from './harness';

describe('里·鬼剑术 · 普攻连段', () => {
  it('连按攻击：一式 → 二式 → 三式 → 四式，第 4 式浮空', () => {
    const rig = makeRig();
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 40);
    const hits: string[] = [];
    rig.events.on('combat:hit', (hit) => {
      if (hit.targetId === dummy.id) hits.push(hit.skillId ?? '');
    });
    expect('rejected' in rig.world.tryCast(rig.hero.id, 0)).toBe(false);
    drive(rig.world, rig.hero, 14);
    expect(dummy.state).toBe('hit');
    expect('rejected' in rig.world.tryCast(rig.hero.id, 0)).toBe(false);
    drive(rig.world, rig.hero, 16);
    expect('rejected' in rig.world.tryCast(rig.hero.id, 0)).toBe(false);
    drive(rig.world, rig.hero, 26);
    expect(dummy.state).not.toBe('airborne');
    expect('rejected' in rig.world.tryCast(rig.hero.id, 0)).toBe(false);
    drive(rig.world, rig.hero, 60);
    expect(hits).toEqual(['sm_basic_1', 'sm_basic_2', 'sm_basic_3', 'sm_basic_4']);
    expect(dummy.state).toBe('down'); // 四式浮空 → 落地倒地
    expect(rig.hero.state).toBe('idle');
  });

  it('连段手感：每式向前迈一步；站位 36 / 50 / 56（保证上限）/ 76 四段全中；82 只中一式；88 由二式接上；130 够不到', () => {
    const run = (standoff: number): { hits: string[]; moved: number } => {
      const rig = makeRig();
      const dummy = spawnDummy(rig.world, rig.hero.pos.x + standoff);
      const hits: string[] = [];
      rig.events.on('combat:hit', (hit) => {
        if (hit.targetId === dummy.id) hits.push(hit.skillId ?? '');
      });
      rig.world.tryCast(rig.hero.id, 0);
      // 像玩家连按：每个取消窗一开就按下一段
      for (let i = 0; i < 3; i++) {
        expect(driveUntil(rig.world, rig.hero, () => rig.world.canCancelNow(rig.hero, 'attack'), 60)).toBe(true);
        expect('rejected' in rig.world.tryCast(rig.hero.id, 0)).toBe(false);
      }
      drive(rig.world, rig.hero, 90);
      return { hits, moved: rig.hero.pos.x - 200 };
    };
    const chain = ['sm_basic_1', 'sm_basic_2', 'sm_basic_3', 'sm_basic_4'];
    expect(BASIC_1_KNOCKBACK).toBe(40); // 战斗核心 combat.test.ts 的击退 40px 口径
    expect(BASIC_COMBO_MAX_STANDOFF).toBe(56);
    for (const standoff of [36, 50, BASIC_COMBO_MAX_STANDOFF, 76]) expect(run(standoff).hits, `站位 ${standoff}`).toEqual(chain);
    expect(run(82).hits).toEqual(['sm_basic_1']); // 一式把木桩推出二式判定框
    expect(run(88).hits).toEqual(chain.slice(1)); // 一式 reach 48 够不到，迈一步后二式（reach 60）接上
    expect(run(130).hits).toEqual([]);
    expect(run(50).moved).toBeGreaterThanOrEqual(24); // 四式各迈 16px（前三式在取消窗被接走）
  });

  it('取消窗前按攻击被拒（busy）；四式后无下一段', () => {
    const rig = makeRig();
    spawnDummy(rig.world, rig.hero.pos.x + 40);
    rig.world.tryCast(rig.hero.id, 0);
    drive(rig.world, rig.hero, 2);
    const early = rig.world.tryCast(rig.hero.id, 0);
    expect('rejected' in early && early.rejected).toBe('busy');
    expect(getSwordmasterSkill('sm_basic_4')?.comboNext).toBeUndefined();
    expect(getSwordmasterSkill('sm_basic_3')?.comboNext).toBe('sm_basic_4');
  });

  it('空中可用（airOk）', () => {
    const rig = makeRig();
    rig.hero.onGround = false;
    rig.hero.pos.z = 40;
    expect('rejected' in rig.world.tryCast(rig.hero.id, 0)).toBe(false);
  });
});

describe('里·鬼剑术 · 武器形态（swordmaster.md §4）', () => {
  it('光剑：第 4 下不浮空', () => {
    const def = getSwordmasterSkill('sm_basic_4@light')!;
    expect(def.hit?.launchHeight).toBe(0);
    const rig = makeRig({ slots: slotsWith('sm_basic_4@light') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 40);
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 12);
    expect(dummy.hp).toBeLessThan(dummy.maxHp);
    expect(dummy.state).toBe('hit');
    expect(dummy.state).not.toBe('airborne');
    expect(dummy.pos.z).toBe(0);
  });

  it('钝器：第 4 下硬直大减（※ 霸体破除 200），一击破掉 200 霸体值', () => {
    const rig = makeRig({ slots: slotsWith('sm_basic_4@blunt') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 40, 70, { superArmor: true, superArmorHits: 200 });
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 20);
    expect(dummy.superArmorHits).toBe(0);
    expect(dummy.superArmor).toBe(false);
    expect(dummy.state).not.toBe('idle');
  });

  it('巨剑：第 1 刀可蓄力，三段为止', () => {
    const first = getSwordmasterSkill('sm_basic_1@greatsword')!;
    expect(first.charge).toBeDefined();
    expect(getSwordmasterSkill('sm_basic_3@greatsword')?.comboNext).toBeUndefined();
    expect(getSwordmasterSkill('sm_basic_4@greatsword')).toBeUndefined();
    const rig = makeRig({ slots: slotsWith('sm_basic_1@greatsword') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 40);
    const hits: number[] = [];
    rig.events.on('combat:hit', (hit) => {
      if (hit.targetId === dummy.id) hits.push(hit.damage);
    });
    const held = new Set(['skill6'] as const);
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 20, held);
    expect(rig.world.casts.get(rig.hero.id)?.chargedTicks).toBe(20);
    drive(rig.world, rig.hero, 30);
    expect(hits.length).toBe(1);
    // 蓄力 20 tick × 2% = +40%
    // 一式 154%（文档值）× BOSS_HP_SCALE = 0.9419% × 1000 物攻 × 1.12 × 蓄力 +40%
    expect(hits[0]).toBe(Math.round(0.9419 * 10 * 1.12 * 1.4));
  });

  it('短剑：剑气三连（投射物判定，无近战框），远处目标也能打到', () => {
    const def = getSwordmasterSkill('sm_basic_1@shortsword')!;
    expect(def.range).toBeUndefined();
    expect(def.projectile).toBeDefined();
    const rig = makeRig({ slots: slotsWith('sm_basic_1@shortsword') });
    const far = spawnDummy(rig.world, rig.hero.pos.x + 200);
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 30);
    expect(far.hp).toBeLessThan(far.maxHp);
    expect(rig.world.projectiles.length).toBe(0);
  });
});
