/**
 * 流心系：姿态、刺 / 跃 / 升、狂、霸体、武器变体。
 */

import { describe, expect, it } from 'vitest';
import { EMPTY_EFFECTS } from '../../../core/buffs';
import {
  LIUXIN_DIRECT_DAMAGE_PENALTY,
  LX_KUANG_DAMAGE_PCT,
  getSwordmasterSkill,
  variantIdOf,
  type WeaponType,
} from '../index';
import { MASTERY, accepted, makeRig, pct, slotsWith, spawnDummy } from './harness';

describe('流心 · 姿态', () => {
  it('施放流心进入姿态（buff），并获得 1s 流心霸体；冷却 1s / MP 10', () => {
    const rig = makeRig({ slots: slotsWith('sm_liuxin') });
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.buffs.has('sm_liuxin_stance')).toBe(true);
    expect(rig.hero.mp).toBe(9000 - 10);
    expect(rig.hero.skills?.remaining('sm_liuxin')).toBe(60);
    rig.world.step(1 / 60);
    expect(rig.hero.superArmor).toBe(true);
  });

  it('姿态内放流心：刺 100% 威力；施放后姿态被消耗；姿态外直接放刺威力 ※ −20%', () => {
    const inStance = makeRig({ slots: slotsWith('sm_lx_ci', { 5: 'sm_liuxin' }) });
    spawnDummy(inStance.world, inStance.hero.pos.x + 44);
    const hitsIn: number[] = [];
    inStance.events.on('combat:hit', (hit) => hitsIn.push(hit.damage));
    inStance.world.tryCast(inStance.hero.id, 5); // 流心
    inStance.world.step(1 / 60);
    inStance.world.step(1 / 60);
    inStance.world.step(1 / 60);
    expect(accepted(inStance.world.tryCast(inStance.hero.id, 6))).toBe(true);
    expect(inStance.hero.buffs.has('sm_liuxin_stance')).toBe(false); // 刺消耗姿态
    for (let i = 0; i < 80; i++) inStance.world.step(1 / 60);
    expect(hitsIn.length).toBe(4);
    expect(hitsIn.every((damage) => Math.abs(damage - pct(484.4)) <= 1)).toBe(true);

    const outStance = makeRig({ slots: slotsWith('sm_lx_ci') });
    spawnDummy(outStance.world, outStance.hero.pos.x + 44);
    const hitsOut: number[] = [];
    outStance.events.on('combat:hit', (hit) => hitsOut.push(hit.damage));
    outStance.world.tryCast(outStance.hero.id, 6);
    for (let i = 0; i < 80; i++) outStance.world.step(1 / 60);
    expect(hitsOut.length).toBe(4);
    expect(hitsOut.every((damage) => Math.abs(damage - pct(484.4) * (1 + LIUXIN_DIRECT_DAMAGE_PENALTY / 100)) <= 1)).toBe(true);
  });
});

describe('流心：刺 / 跃 / 升', () => {
  it('流心：跃：1 段 2192%，命中后倒地', () => {
    const rig = makeRig({ slots: slotsWith('sm_lx_yue', { 5: 'sm_liuxin' }) });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
    rig.world.tryCast(rig.hero.id, 5);
    rig.world.step(1 / 60);
    rig.world.step(1 / 60);
    rig.world.step(1 / 60);
    rig.world.tryCast(rig.hero.id, 6);
    for (let i = 0; i < 20; i++) rig.world.step(1 / 60);
    expect(dummy.state).toBe('down');
    for (let i = 0; i < 60; i++) rig.world.step(1 / 60);
    expect(dummy.state).toBe('idle'); // 倒地 36 tick 后起身
  });

  it('流心：升：2 段对空，命中后浮空', () => {
    const rig = makeRig({ slots: slotsWith('sm_lx_sheng', { 5: 'sm_liuxin' }) });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
    rig.world.tryCast(rig.hero.id, 5);
    rig.world.step(1 / 60);
    rig.world.step(1 / 60);
    rig.world.step(1 / 60);
    rig.world.tryCast(rig.hero.id, 6);
    for (let i = 0; i < 12; i++) rig.world.step(1 / 60);
    expect(dummy.state).toBe('airborne');
    expect(dummy.pos.z).toBeGreaterThan(0);
  });

  it('武器变体：钝器刺 2 段 + 眩晕；巨剑 / 短剑刺 2 段 × 692%；光剑与太刀同为 4 刺', () => {
    const blunt = getSwordmasterSkill(variantIdOf('sm_lx_ci', 'blunt'))!;
    expect(blunt.frame.hits).toBe(2);
    expect(blunt.hit?.debuffId).toBe('sm_stun');
    expect(getSwordmasterSkill(variantIdOf('sm_lx_ci', 'greatsword'))?.hit?.damagePercent).toBe(692);
    expect(getSwordmasterSkill(variantIdOf('sm_lx_ci', 'shortsword'))?.frame.hits).toBe(2);
    expect(getSwordmasterSkill('sm_lx_ci@light')).toBeUndefined();

    const rig = makeRig({ slots: slotsWith('sm_lx_ci@blunt', { 5: 'sm_liuxin' }) });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
    rig.world.tryCast(rig.hero.id, 5);
    for (let i = 0; i < 3; i++) rig.world.step(1 / 60);
    rig.world.tryCast(rig.hero.id, 6);
    for (let i = 0; i < 50; i++) rig.world.step(1 / 60);
    expect(dummy.buffs.has('sm_stun')).toBe(true);
    expect(dummy.buffs.remainingOf('sm_stun')).toBeGreaterThan(0);
  });

  it('流心：升：巨剑 / 短剑 / 钝器为单段 1856%', () => {
    for (const weapon of ['greatsword', 'shortsword', 'blunt'] as WeaponType[]) {
      const def = getSwordmasterSkill(variantIdOf('sm_lx_sheng', weapon))!;
      expect(def.frame.hits, weapon).toBe(1);
      expect(def.hit?.damagePercent, weapon).toBe(1856);
    }
  });
});

describe('流心：狂', () => {
  it('施放后获得 30s buff，只给流心系 +31% 伤害，不影响拔刀斩', () => {
    const rig = makeRig({ slots: slotsWith('sm_lx_ci', { 5: 'sm_liuxin', 4: 'sm_lx_kuang' }) });
    spawnDummy(rig.world, rig.hero.pos.x + 44);
    rig.world.tryCast(rig.hero.id, 4); // 流心：狂
    expect(rig.hero.buffs.has('sm_lx_kuang')).toBe(true);
    expect(rig.hero.buffs.remainingOf('sm_lx_kuang')).toBe(1800);
    expect(rig.hero.mp).toBe(9000 - 50);
    for (let i = 0; i < 12; i++) rig.world.step(1 / 60);
    rig.world.tryCast(rig.hero.id, 5); // 流心
    for (let i = 0; i < 4; i++) rig.world.step(1 / 60);
    const hits: number[] = [];
    rig.events.on('combat:hit', (hit) => hits.push(hit.damage));
    rig.world.tryCast(rig.hero.id, 6); // 刺
    for (let i = 0; i < 80; i++) rig.world.step(1 / 60);
    expect(hits.length).toBe(4);
    // 流心：狂 +31%；暴击率 +9.8% → 个别段可能暴击（×1.5），按两种取整结果校验
    const raw = 484.4 * 10 * MASTERY * (1 + LX_KUANG_DAMAGE_PCT / 100);
    expect(hits.every((damage) => damage === Math.round(raw) || damage === Math.round(raw * 1.5))).toBe(true);
    // 非流心系不受流心：狂影响
    const effects = rig.rules.filteredEffects(rig.hero, { ...EMPTY_EFFECTS, damagePct: LX_KUANG_DAMAGE_PCT, critAdd: 9.8 }, false);
    expect(effects.damagePct).toBe(0);
    expect(effects.critAdd).toBe(0);
    expect(rig.rules.critChanceOf(rig.hero, 'sm_lx_ci')).toBeCloseTo(0.098);
    expect(rig.rules.critChanceOf(rig.hero, 'sm_badao')).toBe(0);
  });
});
