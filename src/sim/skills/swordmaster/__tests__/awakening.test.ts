/**
 * 一觉与 EX：极·鬼剑术（暴风式）/ 破军斩龙击 / 破空拔刀斩。
 */

import { describe, expect, it } from 'vitest';
import { collect, drive, makeRig, pct, presetStats, slotsWith, spawnDummy, type HitEvent } from './harness';

describe('极·鬼剑术（暴风式）· 一觉', () => {
  it('区域 11 段：剑阵 2 × 1173% → 剑乱舞 8 × 781% → 终结 4690% 浮空；施放全程无敌', () => {
    const rig = makeRig({ slots: slotsWith('sm_baofeng') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 100);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.mp).toBe(9000 - 200);
    drive(rig.world, rig.hero, 12);
    expect(rig.world.areas.length).toBe(1);
    expect(rig.hero.invulnerableTicks).toBeGreaterThan(0);
    expect(rig.hero.superArmor).toBe(true);
    drive(rig.world, rig.hero, 120);
    expect(hits.length).toBe(11);
    expect(hits.slice(0, 2).map((hit) => hit.damage)).toEqual([pct(1173), pct(1173)]);
    expect(hits.slice(2, 10).every((hit) => hit.damage === pct(781))).toBe(true);
    expect(hits[10]?.damage).toBe(pct(4690));
    expect(dummy.state).toBe('airborne');
    expect(rig.world.areas.length).toBe(0);
  });
});

describe('破军斩龙击 · 60EX', () => {
  it('3 段 2116%（眩晕 4.4s）/ 3174% / 5290%（浮空）', () => {
    const rig = makeRig({ slots: slotsWith('sm_zhanlong') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 14);
    expect(hits.length).toBe(1);
    expect(hits[0]?.damage).toBe(pct(2116));
    expect(dummy.buffs.has('sm_stun_long')).toBe(true);
    expect(dummy.buffs.remainingOf('sm_stun_long')).toBe(264);
    drive(rig.world, rig.hero, 60);
    expect(hits.map((hit) => hit.damage)).toEqual([pct(2116), pct(3174), pct(5290)]);
    expect(dummy.state).toBe('airborne');
  });
});

describe('破空拔刀斩 · 70EX', () => {
  it('剑气穿透两个目标，各 7097% + 固伤 独立×46.13；蓄力 +57%', () => {
    const rig = makeRig({ stats: presetStats(), slots: slotsWith('sm_dabadao') });
    const near = spawnDummy(rig.world, rig.hero.pos.x + 120);
    const far = spawnDummy(rig.world, rig.hero.pos.x + 420);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 60);
    expect(hits.map((hit) => hit.targetId).sort()).toEqual([near.id, far.id].sort());
    // 面板物攻 = round(720 × 1.12) × (1 + 1800/250)；剑气固伤 46.13 × 1000 × 1.2 × 8.2
    const panelAtk = Math.round(720 * 1.12) * (1 + 1800 / 250);
    const expected = Math.round((7097 / 100) * panelAtk + 46.13 * 1000 * (1200 / 1000) * (1 + 1800 / 250));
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
    expect(hits2[0]?.damage).toBe(Math.round(expected * 1.57));
  });
});
