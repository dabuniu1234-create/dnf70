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
  it('分段：前冲霸体 ~200px 肩撞顶推 148% ×2 → 终点上挑 222%（浮空）', () => {
    const rig = makeRig({ slots: slotsWith('sm_pojun') });
    const startX = rig.hero.pos.x;
    const dummy = spawnDummy(rig.world, startX + 80);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 1, 20)).toBe(true);
    expect(hits[0]?.damage).toBe(pct(148));
    expect(dummy.state).toBe('hit');
    expect(rig.hero.superArmor).toBe(true);
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 3, 50)).toBe(true);
    expect(hits.map((hit) => hit.damage)).toEqual([pct(148), pct(148), pct(222)]);
    expect(dummy.state).toBe('airborne');
    drive(rig.world, rig.hero, 30);
    expect(rig.hero.pos.x - startX).toBeGreaterThanOrEqual(170);
    expect(rig.hero.pos.x - startX).toBeLessThanOrEqual(230);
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
    expect(Math.abs(total - Math.round(1267 * BOSS_HP_SCALE * 10 * 1.12 * 1.6))).toBeLessThanOrEqual(2);
  });

  it('视觉范围与实际判定 1:1 一致：前后圆圈边缘（+290 / -290）、全走廊上下纵深、浮空 z=140 目标全部必中不丢伤', () => {
    const rig = makeRig({ slots: slotsWith('sm_badao') });
    rig.hero.pos.x = 500;
    rig.hero.pos.y = 70;
    const frontEdge = spawnDummy(rig.world, 790);
    const backEdge = spawnDummy(rig.world, 210);
    const topLane = spawnDummy(rig.world, 620);
    topLane.pos.y = 5;
    const airTarget = spawnDummy(rig.world, 620);
    airTarget.pos.z = 140;
    airTarget.onGround = false;
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 40);
    for (const target of [frontEdge, backEdge, topLane, airTarget]) {
      expect(hits.filter((h) => h.targetId === target.id).length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('猛龙断空斩', () => {
  it('三段手动可控方向霸体穿怪 + 每段自动生成巨型白色追踪龙卷风（冲刺 355% / 435% / 489% + 龙卷风持续聚怪杀伤）', () => {
    const rig = makeRig({ slots: slotsWith('sm_menglong') });
    rig.hero.pos.x = 300;
    const dummy = spawnToughDummy(rig.world, 500);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    const dashHits = () => hits.filter((h) => h.skillId === 'sm_menglong');
    // 第 1 段向右穿怪：起手即进入 9s（540 tick）冷却
    rig.world.setInputDirection(1, 0);
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.superArmor).toBe(true);
    expect(rig.hero.skills?.remaining('sm_menglong')).toBe(540);
    drive(rig.world, rig.hero, 30);
    expect(rig.hero.pos.x).toBeGreaterThan(700);
    expect(dashHits().length).toBe(1);
    expect(dashHits()[0]?.damage).toBe(pct(230));
    expect(rig.world.menglongTornadoes.length).toBe(1);

    // 1 秒等待窗内按左方向键发动第 2 段折返穿怪（冷却继续倒计时不重置）
    const cdBefore2 = rig.hero.skills?.remaining('sm_menglong') ?? 0;
    rig.world.setInputDirection(-1, 0);
    expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
    expect(rig.hero.skills?.remaining('sm_menglong')).toBe(cdBefore2);
    drive(rig.world, rig.hero, 30);
    expect(rig.hero.pos.x).toBeLessThan(360);
    expect(dashHits().length).toBe(2);
    expect(dashHits()[1]?.damage).toBe(pct(282));
    expect(rig.world.menglongTornadoes.length).toBe(2);

    // 第 3 段向右终结穿怪并浮空（保留持续倒计时），场上共 3 道追踪龙卷风
    const cdBefore3 = rig.hero.skills?.remaining('sm_menglong') ?? 0;
    rig.world.setInputDirection(1, 0);
    expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
    expect(rig.hero.skills?.remaining('sm_menglong')).toBe(cdBefore3);
    expect(cdBefore3).toBeLessThan(500);
    expect(driveUntil(rig.world, rig.hero, () => dashHits().length >= 3, 40)).toBe(true);
    drive(rig.world, rig.hero, 6);
    expect(dashHits().map((hit) => hit.damage)).toEqual([pct(230), pct(282), pct(320)]);
    expect(dashHits()[2]?.targetState).toBe('airborne');
    expect(dummy.state).toBe('airborne');
    expect(rig.world.menglongTornadoes.length).toBe(3);
  });

  it('单段释放即进入 9s 冷却，1 秒内未继续按则关闭连段窗且不重置冷却', () => {
    const rig = makeRig({ slots: slotsWith('sm_menglong') });
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.skills?.remaining('sm_menglong')).toBe(540);
    drive(rig.world, rig.hero, 28); // 第 1 段动作结束，开启 60 tick 等待窗，CD 同步走掉 28 tick
    expect(rig.world.menglongStateOf(rig.hero.id)?.windowTicks).toBeGreaterThan(0);
    expect(rig.hero.skills?.remaining('sm_menglong')).toBe(540 - 28);
    drive(rig.world, rig.hero, 65); // 超过 1 秒未按 → 关闭连段窗，CD 继续自然倒计时至 540 - 93
    expect(rig.world.menglongStateOf(rig.hero.id)).toBeUndefined();
    expect(rig.hero.skills?.remaining('sm_menglong')).toBe(540 - 28 - 65);
  });

  it('极限境界：猛龙旋风 独立×1.29（重构规格按 §1 系数缩放，固伤同乘 BOSS_HP_SCALE）均摊到 3 段（独立 1200、力量 1800）', () => {
    const run = (jixian: number): number[] => {
      const rig = makeRig({ stats: presetStats(), slots: slotsWith('sm_menglong'), rules: { passives: { sm_jixian: jixian } } });
      rig.hero.pos.x = 300;
      spawnToughDummy(rig.world, 500);
      const hits = collect<HitEvent>(rig.events, 'combat:hit');
      for (const dir of [1, -1, 1] as const) {
        rig.world.setInputDirection(dir, 0);
        rig.world.tryCast(rig.hero.id, 6);
        drive(rig.world, rig.hero, 32);
      }
      return hits.filter((hit) => hit.skillId === 'sm_menglong').map((hit) => hit.damage);
    };
    const withPassive = run(4);
    const without = run(0);
    expect(withPassive.length).toBe(3);
    const extraPerHit = ((1.29 * 1000 * BOSS_HP_SCALE) / 3) * PRESET_FLAT * STR_MULT;
    for (let i = 0; i < 3; i++) expect(Math.abs(withPassive[i]! - without[i]! - extraPerHit)).toBeLessThanOrEqual(1);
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
    expect(hits.every((hit) => hit.damage === pct(67))).toBe(true);
    expect(hits[19]?.targetState).toBe('hit');
    expect(dummy.state).toBe('hit');
    drive(rig.world, rig.hero, 200);
    expect(rig.world.casts.size).toBe(0);
  });

  it('光剑 24 斩 / 短剑剑气 10 次 134% / 钝器一次冲击波 720%', () => {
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
    expect(short[0]?.damage).toBe(pct(134));
    const blunt = runVariant('blunt');
    expect(blunt.length).toBe(1);
    expect(blunt[0]?.damage).toBe(pct(720));
  });

  it('末斩 3 重满月剑气浪波前真实命中前方 260px 远端目标（不改变贴脸 20 斩基线）', () => {
    const rig = makeRig({ slots: slotsWith('sm_jianwu') });
    const farMob = spawnDummy(rig.world, rig.hero.pos.x + 260);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 160);
    const farHits = hits.filter((h) => h.targetId === farMob.id);
    expect(farHits.length).toBe(3);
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
