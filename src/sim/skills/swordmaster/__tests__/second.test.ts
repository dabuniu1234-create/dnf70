/**
 * 二觉：极·神剑术（破空斩 / 流星落）/ 万剑归宗。数值口径：2026-12-08 重构规格 §2。
 */

import { describe, expect, it } from 'vitest';
import { BOSS_HP_SCALE, collect, drive, driveUntil, makeRig, pct, presetPanelAtk, presetStats, slotsWith, spawnDummy, spawnToughDummy, type HitEvent } from './harness';

const STR_MULT = 1 + 1800 / 250;

describe('极·神剑术（破空斩）', () => {
  it('6 段 × 386%，太刀附加出血；蓄力后末段追加爆炸 独立×5.79', () => {
    const rig = makeRig({ slots: slotsWith('sm_shenkong') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 60);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 80);
    expect(hits.length).toBe(6);
    expect(hits.every((hit) => hit.damage === pct(386))).toBe(true);
    expect(dummy.buffs.has('sm_bleed')).toBe(true); // 太刀：命中附加出血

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
    expect(plain.length).toBe(6);
    // 蓄力 30 tick × 1.5% = +45%：独立乘区，乘在（百分比 + 固伤）整体上（formulas §2.3）——
    // 6 段全部 × 1.45，末段追加的爆炸固伤 5.79 × 1000 × 1.2 × 8.2 同样吃蓄力
    for (let i = 0; i < 5; i++) expect(Math.abs(full[i]!.damage - plain[i]!.damage * 1.45)).toBeLessThanOrEqual(2);
    const explosion = 5.79 * 1000 * BOSS_HP_SCALE * (1200 / 1000) * STR_MULT; // 固伤同样乘 BOSS_HP_SCALE
    expect(Math.abs(full[5]!.damage - (plain[5]!.damage + explosion) * 1.45)).toBeLessThanOrEqual(3);
    // 不蓄力时没有爆炸固伤
    expect(plain[5]!.damage).toBe(Math.round((386 * BOSS_HP_SCALE / 100) * presetPanelAtk()));
  });
});

describe('极·神剑术（流星落）', () => {
  it('42 段 35%，首段起跳固伤 独立×1.05、末段下坠固伤 独立×6.3；掷剑期间无敌', () => {
    // 沿用高血量木桩吃满 42 段（重构后单段 ≈ 2300，100 万木桩也撑得住）
    const rig = makeRig({ stats: presetStats(), slots: slotsWith('sm_liuxing') });
    const dummy = spawnToughDummy(rig.world, rig.hero.pos.x + 60);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 14);
    expect(rig.hero.invulnerableTicks).toBeGreaterThan(0);
    expect(rig.hero.superArmor).toBe(true);
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 42, 300)).toBe(true);
    expect(hits.length).toBe(42);
    const jump = 1.05 * 1000 * BOSS_HP_SCALE * (1200 / 1000) * STR_MULT;
    const fall = 6.3 * 1000 * BOSS_HP_SCALE * (1200 / 1000) * STR_MULT;
    // 固伤占比已很小（× BOSS_HP_SCALE），每段取整误差 ≤ 1
    expect(Math.abs(hits[0]!.damage - hits[1]!.damage - jump)).toBeLessThanOrEqual(1);
    expect(Math.abs(hits[41]!.damage - hits[1]!.damage - fall)).toBeLessThanOrEqual(1);
    expect(hits[1]!.damage).toBe(Math.round((35 * BOSS_HP_SCALE / 100) * presetPanelAtk())); // 中间段只有 35%（文档值）
    // 末段下坠浮空：卡在第 42 段命中当拍（约 0.6s 后落地转倒地）
    expect(hits[41]?.targetState).toBe('airborne');
    expect(dummy.state).toBe('airborne');
    drive(rig.world, rig.hero, 200);
    expect(rig.world.areas.length).toBe(0);
  });
});

describe('万剑归宗', () => {
  it('10 段：穿云刺 143% ×3（首段抓取）→ 御剑术 215% ×6 → 万剑诀 858% 浮空；MP 300 / CD 180s', () => {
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
    expect(hits.map((hit) => hit.damage)).toEqual([...Array.from({ length: 3 }, () => pct(143)), ...Array.from({ length: 6 }, () => pct(215)), pct(858)]);
    // 终结段浮空并释放抓取
    expect(dummy.grabbedById).toBeUndefined();
    expect(['airborne', 'down']).toContain(dummy.state);
    // 开启万剑归宗后获得 30s 背剑浮游态（sm_wanjian_aura），等待目标起身无敌结束后可再次按键触发「万剑诀」二段终结
    expect(rig.hero.buffs.has('sm_wanjian_aura')).toBe(true);
    drive(rig.world, rig.hero, 180);
    expect(dummy.grabbedById).toBeUndefined();

    const hitsBeforeFinisher = hits.length;
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.buffs.has('sm_wanjian_aura')).toBe(false);
    expect(rig.world.lastWanjianFinisher).not.toBeNull();
    expect(hits.length).toBeGreaterThan(hitsBeforeFinisher);
  });

  it('流星落冲天滞空 z=330，按住方向键可移动地面锁定落点，末段直坠回 z=0', () => {
    const rig = makeRig({ slots: slotsWith('sm_liuxing') });
    const startX = rig.hero.pos.x;
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 16);
    expect(rig.hero.pos.z).toBe(330);
    // 滞空期按住右方向键移动地面锁定准星
    drive(rig.world, rig.hero, 24, new Set(['right']));
    expect(rig.hero.pos.x).toBeGreaterThan(startX + 40);
    // 末段直坠落地
    drive(rig.world, rig.hero, 80);
    expect(rig.hero.pos.z).toBe(0);
    expect(rig.hero.onGround).toBe(true);
  });
});
