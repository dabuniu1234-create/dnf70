/**
 * 一觉与 EX：极·鬼剑术（暴风式）/ 破军斩龙击 / 破空拔刀斩。数值口径：2026-12-08 重构规格 §2。
 */

import { describe, expect, it } from 'vitest';
import { BOSS_HP_SCALE, collect, drive, driveUntil, makeRig, pct, presetPanelAtk, presetStats, slotsWith, spawnDummy, type HitEvent } from './harness';

describe('极·鬼剑术（暴风式）· 一觉', () => {
  it('区域 11 段：剑阵 2 × 272% → 剑乱舞 8 × 181% → 终结 1088% 浮空；施放全程无敌', () => {
    const rig = makeRig({ slots: slotsWith('sm_baofeng') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 100);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.mp).toBe(9000 - 200);
    drive(rig.world, rig.hero, 14);
    expect(rig.world.areas.length).toBe(1);
    expect(rig.hero.invulnerableTicks).toBeGreaterThan(0);
    expect(rig.hero.superArmor).toBe(true);
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 11, 260)).toBe(true);
    expect(hits.length).toBe(11);
    expect(hits.slice(0, 2).map((hit) => hit.damage)).toEqual([pct(272), pct(272)]);
    expect(hits.slice(2, 10).every((hit) => hit.damage === pct(181))).toBe(true);
    expect(hits[10]?.damage).toBe(pct(1088));
    expect(dummy.state).toBe('airborne');
    drive(rig.world, rig.hero, 40);
    expect(rig.world.areas.length).toBe(0);
  });
});

describe('破军斩龙击 · 60EX', () => {
  it('3 段 410%（眩晕 4.4s）/ 616% / 1026%（浮空）', () => {
    const rig = makeRig({ slots: slotsWith('sm_zhanlong') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 17);
    expect(hits.length).toBe(1);
    expect(hits[0]?.damage).toBe(pct(410));
    expect(dummy.buffs.has('sm_stun_long')).toBe(true);
    // 首段在 drive 第 9 tick 命中并上 buff；随后 7 tick 顿帧整个世界冻结（buff 不倒计时），第 17 tick 计时走一次 → 264 − 1
    expect(dummy.buffs.remainingOf('sm_stun_long')).toBe(263);
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 3, 90)).toBe(true);
    expect(hits.map((hit) => hit.damage)).toEqual([pct(410), pct(616), pct(1026)]);
    expect(dummy.state).toBe('airborne');
  });

  it('眩晕 4.4s：浮空落地起身后仍被眩晕（不能行动），buff 到期才恢复', () => {
    const rig = makeRig({ slots: slotsWith('sm_zhanlong') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 75); // 3 段打完，目标浮空
    expect(dummy.buffs.remainingOf('sm_stun_long')).toBeGreaterThan(0);
    // 浮空约 0.6s + 倒地 45 tick + 起身：没有眩晕的话此时应已 idle
    drive(rig.world, rig.hero, 140);
    expect(dummy.buffs.has('sm_stun_long')).toBe(true);
    expect(dummy.state).toBe('hit');
    expect(dummy.pos.z).toBe(0);
    // 4.4s 到期后恢复 idle
    drive(rig.world, rig.hero, 120);
    expect(dummy.buffs.has('sm_stun_long')).toBe(false);
    expect(dummy.state).toBe('idle');
  });
});

describe('破空拔刀斩 · 70EX', () => {
  it('剑气穿透两个目标，各 1178% + 固伤 独立×7.66；蓄力 +57%', () => {
    const rig = makeRig({ stats: presetStats(), slots: slotsWith('sm_dabadao') });
    const near = spawnDummy(rig.world, rig.hero.pos.x + 120);
    const far = spawnDummy(rig.world, rig.hero.pos.x + 420);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    // 剑气寿命 40 tick（顿帧期间不计时），穿透两目标后自然消散
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 2 && rig.world.projectiles.length === 0, 150)).toBe(true);
    expect(hits.map((hit) => hit.targetId).sort()).toEqual([near.id, far.id].sort());
    // 面板物攻 = round(round(720 × 1.12) × (1 + 1800/250))（panel.ts 两处取整）；剑气固伤 7.66 × 1000 × 1.2 × 8.2
    const expected = Math.round((1178 * BOSS_HP_SCALE / 100) * presetPanelAtk() + 7.66 * 1000 * BOSS_HP_SCALE * (1200 / 1000) * (1 + 1800 / 250));
    expect(hits.every((hit) => Math.abs(hit.damage - expected) <= 2)).toBe(true);
    expect(rig.world.projectiles.length).toBe(0);

    const charged = makeRig({ stats: presetStats(), slots: slotsWith('sm_dabadao') });
    spawnDummy(charged.world, charged.hero.pos.x + 120);
    const hits2 = collect<HitEvent>(charged.events, 'combat:hit');
    charged.world.tryCast(charged.hero.id, 6);
    drive(charged.world, charged.hero, 45, new Set(['skill6']));
    expect(charged.world.casts.get(charged.hero.id)?.chargedTicks).toBe(40);
    drive(charged.world, charged.hero, 40);
    expect(hits2.length).toBe(1);
    // 蓄力 40 tick × 1.425% = +57%：独立乘区，乘在（百分比 + 固伤）整体上
    expect(Math.abs(hits2[0]!.damage - expected * 1.57)).toBeLessThanOrEqual(2);
  });
});
