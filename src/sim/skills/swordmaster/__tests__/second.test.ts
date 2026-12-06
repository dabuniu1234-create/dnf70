/**
 * 二觉：极·神剑术（破空斩 / 流星落）/ 万剑归宗。
 */

import { describe, expect, it } from 'vitest';
import { collect, drive, makeRig, pct, presetStats, slotsWith, spawnDummy, type HitEvent } from './harness';

const STR_MULT = 1 + 1800 / 250;

describe('极·神剑术（破空斩）', () => {
  it('6 段 × 1672%，太刀附加出血；蓄力后末段追加爆炸 独立×25.08', () => {
    const rig = makeRig({ slots: slotsWith('sm_shenkong') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 60);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 80);
    expect(hits.length).toBe(6);
    expect(hits.every((hit) => hit.damage === pct(1672))).toBe(true);    expect(dummy.buffs.has('sm_bleed')).toBe(true);

    const run = (charged: boolean): HitEvent[] => {
      const r = makeRig({ stats: presetStats(), slots: slotsWith('sm_shenkong') });
      spawnDummy(r.world, r.hero.pos.x + 60);
      const h = collect<HitEvent>(r.events, 'combat:hit');
      r.world.tryCast(r.hero.id, 6);
      if (charged) drive(r.world, r.hero, 35, new Set(['skill6']));
      drive(r.world, r.hero, 80);
      return h;
    };
    const plain = run(false);
    const full = run(true);
    expect(full.length).toBe(6);
    for (let i = 0; i < 5; i++) expect(full[i]!.damage).toBe(plain[i]!.damage);
    // 蓄力 30 tick × 1.5% = +45%（作用在全部段）；末段另加爆炸固伤 25.08 × 1000 × 1.2 × 8.2
    const explosion = 25.08 * 1000 * (1200 / 1000) * STR_MULT;
    expect(Math.abs(full[5]!.damage - Math.round(plain[5]!.damage * 1.45 + explosion))).toBeLessThanOrEqual(3);
  });
});

describe('极·神剑术（流星落）', () => {
  it('42 段 449%，首段起跳固伤、末段下坠固伤；掷剑期间无敌', () => {
    const rig = makeRig({ stats: presetStats(), slots: slotsWith('sm_liuxing') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 60);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 14);
    expect(rig.hero.invulnerableTicks).toBeGreaterThan(0);
    expect(rig.hero.superArmor).toBe(true);
    drive(rig.world, rig.hero, 200);
    expect(hits.length).toBe(42);
    const jump = 13.46 * 1000 * (1200 / 1000) * STR_MULT;
    const fall = 80.75 * 1000 * (1200 / 1000) * STR_MULT;
    expect(Math.abs(hits[0]!.damage - hits[1]!.damage - jump)).toBeLessThanOrEqual(1);
    expect(Math.abs(hits[41]!.damage - hits[1]!.damage - fall)).toBeLessThanOrEqual(1);
    expect(dummy.state).toBe('airborne');
  });
});

describe('万剑归宗', () => {
  it('10 段：穿云刺 417% ×3（首段抓取）→ 御剑术 626% ×6 → 万剑诀 2501% 浮空；MP 300 / CD 180s', () => {
    const rig = makeRig({ slots: slotsWith('sm_wanjian') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 100);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.mp).toBe(9000 - 300);
    expect(rig.hero.skills?.remaining('sm_wanjian')).toBe(10800);
    drive(rig.world, rig.hero, 16);
    expect(hits.length).toBe(1);
    expect(dummy.grabbedById).toBe(rig.hero.id);
    drive(rig.world, rig.hero, 120);
    expect(hits.length).toBe(10);
    expect(hits.map((hit) => hit.damage)).toEqual([...Array.from({ length: 3 }, () => pct(417)), ...Array.from({ length: 6 }, () => pct(626)), pct(2501)]);
    // 终结段浮空并释放抓取
    expect(dummy.grabbedById).toBeUndefined();
    expect(['airborne', 'down']).toContain(dummy.state);
    drive(rig.world, rig.hero, 120);
    expect(dummy.grabbedById).toBeUndefined();
  });
});
