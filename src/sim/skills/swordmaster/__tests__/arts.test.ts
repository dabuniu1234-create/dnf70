/**
 * 剑术：破极兵刃 / 破军升龙击（分段）/ 拔刀斩（蓄力）/ 猛龙断空斩（分段）/ 幻影剑舞（武器形态）/ 极限境界固伤追加。
 * 数值口径：2026-12-08 重构规格 §2。破极兵刃在游戏内为常驻（出生自动施加），这里只核对其 buff 数值；SkillDef 仍可手动施放。
 */

import { describe, expect, it } from 'vitest';
import { EMPTY_EFFECTS } from '../../../core/buffs';
import { BOSS_HP_SCALE, collect, drive, driveUntil, makeRig, pct, presetPanelAtk, presetStats, slotsWith, spawnDummy, spawnToughDummy, type HitEvent } from './harness';
import { variantIdOf, type WeaponType } from '../index';

const PRESET_FLAT = 1200 / 1000; // 独立倍率
const STR_MULT = 1 + 1800 / 250;

describe('破极兵刃', () => {
  it('施放后 120s buff：武器物攻类 +252（受力量放大）、暴击 +15%', () => {
    const rig = makeRig({ stats: presetStats(), slots: slotsWith('sm_poji') });
    const before = rig.rules.attackerPanel(rig.hero, EMPTY_EFFECTS, 'katana');
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.buffs.has('sm_poji')).toBe(true);
    expect(rig.hero.buffs.remainingOf('sm_poji')).toBe(120 * 60);
    const effects = rig.hero.buffs.aggregate(rig.world.buffs);
    const after = rig.rules.attackerPanel(rig.hero, effects, 'katana');
    // 面板各自取整（panel.ts）：round(972 × 1.12) − round(720 × 1.12) = 1089 − 806
    expect(after.weaponPhysicalAtk - before.weaponPhysicalAtk).toBe(Math.round(972 * 1.12) - Math.round(720 * 1.12));
    expect(rig.rules.critChanceOf(rig.hero, 'sm_badao')).toBeCloseTo(0.15);
  });
});

describe('破军升龙击', () => {
  it('分段：肩撞 230% ×2（硬直）→ 上挑 346%（浮空）；全程霸体', () => {
    const rig = makeRig({ slots: slotsWith('sm_pojun') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 12);
    expect(hits.length).toBe(1);
    expect(hits[0]?.damage).toBe(pct(230));
    expect(dummy.state).toBe('hit');
    expect(rig.hero.superArmor).toBe(true);
    drive(rig.world, rig.hero, 40);
    expect(hits.map((hit) => hit.damage)).toEqual([pct(230), pct(230), pct(346)]);
    expect(dummy.state).toBe('airborne');
    expect(rig.hero.pos.x).toBeGreaterThan(200);
  });
});

describe('拔刀斩', () => {
  it('蓄力：按住 40 tick → +60%；松手释放', () => {
    const rig = makeRig({ slots: slotsWith('sm_badao') });
    spawnDummy(rig.world, rig.hero.pos.x + 80);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 45, new Set(['skill6']));
    expect(rig.world.casts.get(rig.hero.id)?.chargedTicks).toBe(40);
    drive(rig.world, rig.hero, 40);
    expect(hits.length).toBe(2);
    const total = hits.reduce((sum, hit) => sum + hit.damage, 0);
    expect(Math.abs(total - Math.round(1542 * BOSS_HP_SCALE * 10 * 1.12 * 1.6))).toBeLessThanOrEqual(2);
  });
});

describe('猛龙断空斩', () => {
  it('分段：4 段 268% → 终结 537% 浮空', () => {
    const rig = makeRig({ slots: slotsWith('sm_menglong') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    // 卡在终结段命中当拍：浮空约 33 tick 后落地转倒地，drive 固定 120 tick 时已是 down
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 5, 120)).toBe(true);
    expect(hits.map((hit) => hit.damage)).toEqual([pct(268), pct(268), pct(268), pct(268), pct(537)]);
    expect(hits[4]?.targetState).toBe('airborne');
    expect(dummy.state).toBe('airborne');
  });

  it('突进段击退 30：目标全程留在判定框内，5 段全中', () => {
    const rig = makeRig({ slots: slotsWith('sm_menglong') });
    const dummy = spawnToughDummy(rig.world, rig.hero.pos.x + 44);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 5, 140)).toBe(true);
    expect(hits.length).toBe(5);
    expect(dummy.pos.x - rig.hero.pos.x).toBeLessThan(145);
    expect(dummy.pos.x - rig.hero.pos.x).toBeGreaterThan(0);
  });

  it('极限境界：猛龙旋风 独立×1.29（重构规格按 §1 系数缩放，原 3.89；固伤同乘 BOSS_HP_SCALE）均摊到 5 段（独立 1200、力量 1800）', () => {
    const run = (jixian: number): number[] => {
      const rig = makeRig({ stats: presetStats(), slots: slotsWith('sm_menglong'), rules: { passives: { sm_jixian: jixian } } });
      spawnDummy(rig.world, rig.hero.pos.x + 44);
      const hits = collect<HitEvent>(rig.events, 'combat:hit');
      rig.world.tryCast(rig.hero.id, 6);
      drive(rig.world, rig.hero, 120);
      return hits.map((hit) => hit.damage);
    };
    const withPassive = run(4);
    const without = run(0);
    expect(withPassive.length).toBe(5);
    const extraPerHit = ((1.29 * 1000 * BOSS_HP_SCALE) / 5) * PRESET_FLAT * STR_MULT;
    for (let i = 0; i < 5; i++) expect(Math.abs(withPassive[i]! - without[i]! - extraPerHit)).toBeLessThanOrEqual(1);
  });
});

describe('幻影剑舞', () => {
  it('太刀 20 斩 × 85%；施放期间霸体', () => {
    const rig = makeRig({ slots: slotsWith('sm_jianwu') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 20);
    expect(rig.hero.superArmor).toBe(true);
    // 卡在第 20 斩命中当拍：硬直 10 tick 后（约第 117 tick）目标已回 idle
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 20, 200)).toBe(true);
    expect(hits.length).toBe(20);
    expect(hits.every((hit) => hit.damage === pct(85))).toBe(true);
    expect(hits[19]?.targetState).toBe('hit');
    expect(dummy.state).toBe('hit');
    drive(rig.world, rig.hero, 200);
    expect(rig.world.casts.size).toBe(0);
  });

  it('光剑 24 斩 / 短剑剑气 10 次 187% / 钝器一次冲击波 915%', () => {
    const runVariant = (weapon: WeaponType): HitEvent[] => {
      const rig = makeRig({ slots: slotsWith(variantIdOf('sm_jianwu', weapon)) });
      spawnDummy(rig.world, rig.hero.pos.x + 44);
      const hits = collect<HitEvent>(rig.events, 'combat:hit');
      rig.world.tryCast(rig.hero.id, 6);
      drive(rig.world, rig.hero, 200);
      return hits;
    };
    const light = runVariant('light');
    expect(light.length).toBe(24);
    const short = runVariant('shortsword');
    expect(short.length).toBe(10);
    expect(short[0]?.damage).toBe(pct(187));
    const blunt = runVariant('blunt');
    expect(blunt.length).toBe(1);
    expect(blunt[0]?.damage).toBe(pct(915));
  });
});

describe('极限境界 · 剑舞影子 / 后跳斩剑气', () => {
  it('剑舞影子 独立×4.22（重构规格按 §1 系数缩放，原 32.96）均摊到 20 斩；后跳斩剑气 独立×6.5（文档原值）', () => {
    const preset = presetStats();
    // 预设面板下每斩 ≈ 6 万：100 万 HP 的木桩第 17 斩就死，用高血量木桩才能吃满 20 斩
    const withPassive = makeRig({ stats: preset, slots: slotsWith('sm_jianwu') });
    spawnToughDummy(withPassive.world, withPassive.hero.pos.x + 44);
    const hitsA = collect<HitEvent>(withPassive.events, 'combat:hit');
    withPassive.world.tryCast(withPassive.hero.id, 6);
    drive(withPassive.world, withPassive.hero, 200);
    const without = makeRig({ stats: preset, slots: slotsWith('sm_jianwu'), rules: { passives: { sm_jixian: 0 } } });
    spawnToughDummy(without.world, without.hero.pos.x + 44);
    const hitsB = collect<HitEvent>(without.events, 'combat:hit');
    without.world.tryCast(without.hero.id, 6);
    drive(without.world, without.hero, 200);
    const extra = ((4.22 * 1000 * BOSS_HP_SCALE) / 20) * PRESET_FLAT * STR_MULT;
    expect(hitsA.length).toBe(20);
    expect(hitsB.length).toBe(20);
    for (let i = 0; i < 20; i++) expect(Math.abs(hitsA[i]!.damage - hitsB[i]!.damage - extra)).toBeLessThanOrEqual(1);

    const slash = makeRig({ stats: preset, slots: slotsWith('sm_backstep_slash') });
    spawnDummy(slash.world, slash.hero.pos.x + 40);
    const hitsC = collect<HitEvent>(slash.events, 'combat:hit');
    slash.world.tryCast(slash.hero.id, 6);
    drive(slash.world, slash.hero, 30);
    expect(hitsC.length).toBe(1);
    // 300%（文档值）面板 + 剑气固伤 6.5 × 1000 × BOSS_HP_SCALE × 1.2 × 8.2
    const expected = Math.round((300 * BOSS_HP_SCALE / 100) * presetPanelAtk() + 6.5 * 1000 * BOSS_HP_SCALE * PRESET_FLAT * STR_MULT);
    expect(Math.abs(hitsC[0]!.damage - expected)).toBeLessThanOrEqual(2);
  });
});
