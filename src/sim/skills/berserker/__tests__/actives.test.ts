/**
 * 主动技能与新机制逐项验证（2026-12-18 重构规格）：
 * 鬼剑士共通技（Z 上挑 / 三段斩 / 银落 / 后跳 / 格挡）、血剑无条件必爆、抓头/灭魂完整执行+1s无敌、
 * 大蹦前跳 1 身位 + 落地期间无敌 + 拍地高浮空、崩山击落地血气炸开、大吸提前斩出、魔狱二段脱手砸剑。
 */

import { describe, expect, it } from 'vitest';
import type { Action } from '../../../input';
import { defaultTuningValues, resolveTuning, type ResolvedTuning } from '../../../tuning';
import { BZ, BZ_BUFF, BZ_DOUBLE_BLADE_SUFFIX } from '../../../../data/characters/berserker';
import { collect, damagesOn, drive, finishCast, makeWorld, slotsOf, spawnDummy, tickUntil, type HitEvent } from './helpers';

const BASE_TUNING: ResolvedTuning = resolveTuning(defaultTuningValues());
const XIANXUE = (1 + (2360 + 71) / 250) / (1 + 2360 / 250);

function castOk(world: ReturnType<typeof makeWorld>['world'], hero: ReturnType<typeof makeWorld>['hero'], slot: number): void {
  const cast = world.tryCast(hero.id, slot);
  expect('rejected' in cast, `slot ${slot} 被拒：${'rejected' in cast ? cast.rejected : ''}`).toBe(false);
}

describe('狂战士 · 主动技能与端游手感机制', () => {
  it('鬼剑士共通技：上挑(Z)高浮空+短霸体、三段斩 3 段位移、银光落刃空中可用、后跳无敌、格挡 90% 减伤', () => {
    // 上挑：高浮空
    const up = makeWorld(slotsOf(BZ.uppercut, BZ.basic1));
    const upDummy = spawnDummy(up.world, 236);
    castOk(up.world, up.hero, 1);
    expect(up.hero.superArmor).toBe(true);
    const airborne = tickUntil(up.world, up.hero, () => upDummy.state === 'airborne' && upDummy.pos.z > 0, 30);
    expect(airborne).toBeGreaterThanOrEqual(0);

    // 三段斩：逐段可控方向前冲，严格上限 3 次（第 4 次必进 4s 冷却被拒），3 段全中
    const tri = makeWorld(slotsOf(BZ.triple, BZ.basic1));
    const triDummy = spawnDummy(tri.world, 270);
    const triHits = collect<HitEvent>(tri.events, 'combat:hit');
    for (const dir of [1, -1, 1] as const) {
      tri.world.setInputDirection(dir, 0);
      castOk(tri.world, tri.hero, 1);
      finishCast(tri.world, tri.hero);
    }
    expect(damagesOn(triHits, triDummy.id)).toHaveLength(3);
    const fourth = tri.world.tryCast(tri.hero.id, 1);
    expect('rejected' in fourth && fourth.rejected).toBe('cooldown');
    expect(tri.hero.skills?.remaining(BZ.triple)).toBeGreaterThan(2 * 60);

    // 银光落刃：空中可放并命中
    const sil = makeWorld(slotsOf(BZ.silver, BZ.basic1));
    const silDummy = spawnDummy(sil.world, 236);
    const silHits = collect<HitEvent>(sil.events, 'combat:hit');
    sil.hero.onGround = false;
    sil.hero.pos.z = 30;
    castOk(sil.world, sil.hero, 1);
    finishCast(sil.world, sil.hero);
    expect(damagesOn(silHits, silDummy.id)).toHaveLength(1);

    // 后跳：真实抛物线跳跃 + 后移 1.5 身位（90px）+ 提速 1/4（32 帧 ≈ 0.53s）+ 起跳无敌；格挡：90% 减伤
    const util = makeWorld([BZ.basic1, BZ.backstep, BZ.block, null, null, null, null]);
    castOk(util.world, util.hero, 1);
    expect(util.hero.invulnerableTicks).toBeGreaterThanOrEqual(16);
    expect(util.hero.onGround).toBe(false);
    let maxZ = 0;
    let ticks = 0;
    while (util.world.casts.has(util.hero.id) && ticks < 80) {
      drive(util.world, util.hero, 1);
      ticks++;
      if (util.hero.pos.z > maxZ) maxZ = util.hero.pos.z;
    }
    expect(maxZ).toBeGreaterThan(36);
    expect(ticks).toBeGreaterThanOrEqual(28);
    expect(ticks).toBeLessThan(45);
    expect(util.hero.onGround).toBe(true);
    expect(util.hero.pos.z).toBe(0);
    expect(util.hero.pos.x).toBeCloseTo(110, 0);
    castOk(util.world, util.hero, 2);
    expect(util.hero.buffs.aggregate(util.world.buffs).defensePct).toBe(90);
  });

  it('崩山击：前跳砸地 + 落地血气炸开大范围 2 段（第 2 段浮空击倒）+ 出血 + 落地短无敌', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.bengshan, BZ.basic1));
    const dummy = spawnDummy(world, 236);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    expect(hero.mp).toBe(8000 - 20);
    expect(hero.skills?.remaining(BZ.bengshan)).toBe(180);
    const invuln = tickUntil(world, hero, () => hero.invulnerableTicks > 0, 20);
    expect(invuln).toBeGreaterThanOrEqual(0);
    finishCast(world, hero);
    const damages = damagesOn(hits, dummy.id);
    expect(damages).toHaveLength(2);
    expect((damages[1] as number) / (damages[0] as number)).toBeGreaterThan(1.01);
    expect(dummy.buffs.has(BZ_BUFF.bleed)).toBe(true);
    expect(hero.pos.x).toBeCloseTo(240, 0);
  });

  it('十字斩：不按住 = 2 段；按住技能键追加第 3 段（伤害最高），且任意段命中均触发流血', () => {
    const run = (hold: boolean) => {
      const { world, events, hero } = makeWorld(slotsOf(BZ.shizijian, BZ.basic1));
      const dummy = spawnDummy(world, 236);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      finishCast(world, hero, hold ? new Set<Action>(['skill1']) : undefined);
      return { damages: damagesOn(hits, dummy.id), bleed: dummy.buffs.has(BZ_BUFF.bleed) };
    };
    const plain = run(false);
    expect(plain.damages).toHaveLength(2);
    expect(plain.damages[1]).toBeGreaterThan(plain.damages[0] as number);
    expect(plain.bleed).toBe(true);
    const held = run(true);
    expect(held.damages).toHaveLength(3);
    expect(held.damages[2]).toBeGreaterThan(held.damages[1] as number);
    expect(held.bleed).toBe(true);
  });

  it('噬魂之手（抓头）：无论是否抓到敌人动作均完整执行 + 约 1 秒无敌（60 tick）；对出血抓取增伤 + 力量 379', () => {
    // 1. 空抓验证：前方无敌人依然完整执行动作且具备 60 tick 无敌
    const whiff = makeWorld(slotsOf(BZ.shihunZhishou, BZ.basic1));
    castOk(whiff.world, whiff.hero, 1);
    expect(whiff.hero.invulnerableTicks).toBe(60);
    const usedTicks = finishCast(whiff.world, whiff.hero);
    expect(usedTicks).toBeGreaterThanOrEqual(40);

    // 2. 空抓后第 2 段喷发时目标进入前方范围：按 castHitIndex 准确打出喷发伤害而非抓取
    const late = makeWorld(slotsOf(BZ.shihunZhishou, BZ.basic1));
    const lateHits = collect<HitEvent>(late.events, 'combat:hit');
    castOk(late.world, late.hero, 1);
    drive(late.world, late.hero, 15); // 越过第 0 段抓取窗口
    const lateDummy = spawnDummy(late.world, 240);
    finishCast(late.world, late.hero);
    const lateDmgs = damagesOn(lateHits, lateDummy.id);
    expect(lateDmgs).toHaveLength(1);
    expect(lateDmgs[0]).toBeGreaterThan(150); // 喷发 9.3207 在 0 防木桩上 ≈ 186

    // 3. 正常抓取 + 喷发 + 力量 Buff + 出血增伤 + 释放即进 3.5s 固定冷却
    const run = (bleeding: boolean) => {
      const { world, events, hero } = makeWorld(slotsOf(BZ.shihunZhishou, BZ.basic1));
      const dummy = spawnDummy(world, 236);
      if (bleeding) world.applyBuff(dummy, hero, BZ_BUFF.bleed);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      expect(hero.skills?.remaining(BZ.shihunZhishou)).toBe(Math.round(3.5 * 60));
      const grabbedAt = tickUntil(world, hero, () => dummy.grabbedById === hero.id, 30);
      let grabX = dummy.pos.x;
      let maxZ = 0;
      for (let i = 0; i < 65; i++) {
        if (dummy.grabbedById === hero.id) grabX = dummy.pos.x;
        drive(world, hero, 1);
        if (dummy.pos.z > maxZ) maxZ = dummy.pos.z;
      }
      return {
        damages: damagesOn(hits, dummy.id),
        grabbedAt,
        strBuff: hero.buffs.has(BZ_BUFF.shihunStr),
        maxZ,
        pushDx: dummy.pos.x - grabX,
      };
    };
    const calm = run(false);
    expect(calm.grabbedAt).toBeGreaterThanOrEqual(0);
    expect(calm.damages).toHaveLength(2);
    expect(calm.damages[1]).toBeGreaterThan(calm.damages[0] as number);
    expect(calm.strBuff).toBe(true);
    // 小抓头喷发后怪物沿抓头方向水平前冲约 100px，不造成浮空
    expect(calm.maxZ).toBe(0);
    expect(calm.pushDx).toBeGreaterThan(85);
    expect(calm.pushDx).toBeLessThan(115);
    const bleeding = run(true);
    expect((bleeding.damages[0] as number) / (calm.damages[0] as number)).toBeCloseTo((7.8256 / 6.5197) * XIANXUE, 2);
  });

  it('怒气爆发：1 秒高速喷发 15 次，温和浮空不超过技能最高点；施放霸体', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.nuqi, BZ.basic1));
    const dummy = spawnDummy(world, 200);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    drive(world, hero, 6);
    expect(hero.superArmor).toBe(true);
    let maxZ = 0;
    for (let i = 0; i < 90; i++) {
      drive(world, hero, 1);
      if (dummy.pos.z > maxZ) maxZ = dummy.pos.z;
    }
    const damages = damagesOn(hits, dummy.id);
    expect(damages).toHaveLength(15);
    expect(damages[0]).toBeGreaterThan(damages[1] as number);
    expect(maxZ).toBeGreaterThan(20);
    expect(maxZ).toBeLessThanOrEqual(95);
  });

  it('嗜魂封魔斩（大吸）：霸体聚怪吸附 + 末段斩击随吸取数增长；吸附期间按大吸或普攻键可提前斩出', () => {
    // 1. 完整吸附 5 段 + 终结斩
    const { world, events, hero } = makeWorld(slotsOf(BZ.daxi, BZ.basic1));
    const dummy = spawnDummy(world, 300);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    const grabbedAt = tickUntil(world, hero, () => dummy.grabbedById === hero.id, 30);
    expect(grabbedAt).toBeGreaterThanOrEqual(0);
    expect(hero.superArmor).toBe(true);
    finishCast(world, hero, undefined, 400);
    const full = damagesOn(hits, dummy.id);
    expect(full).toHaveLength(6);
    expect(full[5]).toBeGreaterThan((full[0] as number) * 20);

    // 2. 吸附 1 段后按普攻键提前斩出：立即进入终结大横斩
    const early = makeWorld(slotsOf(BZ.daxi, BZ.basic1));
    const earlyDummy = spawnDummy(early.world, 280);
    const earlyHits = collect<HitEvent>(early.events, 'combat:hit');
    castOk(early.world, early.hero, 1);
    drive(early.world, early.hero, 20);
    early.world.tryCast(early.hero.id, 0); // 提前斩出
    const ticks = finishCast(early.world, early.hero, undefined, 100);
    expect(ticks).toBeLessThan(60);
    const earlyDmgs = damagesOn(earlyHits, earlyDummy.id);
    expect(earlyDmgs.length).toBeGreaterThanOrEqual(2);
    expect(earlyDmgs[earlyDmgs.length - 1]).toBeGreaterThan((earlyDmgs[0] as number) * 20);
  });

  it('血气之刃（血剑）：无论是否碰到人都必然爆炸；命中目标时 2 段刺击 + 必爆；二次按键提前引爆', () => {
    // 1. 正常命中：2 段刺击 + 1 段必爆（总 3 段）
    const { world, events, hero } = makeWorld(slotsOf(BZ.xuejian, BZ.basic1));
    const dummy = spawnDummy(world, 236);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    expect(hero.hp).toBe(26000 - 1061);
    drive(world, hero, 6);
    expect(hero.superArmor).toBe(true);
    finishCast(world, hero);
    const damages = damagesOn(hits, dummy.id);
    expect(damages).toHaveLength(3);
    expect(damages[1]).toBeGreaterThanOrEqual(damages[0] as number);
    expect(damages[2]).toBeGreaterThan((damages[0] as number) * 8);
    expect(world.profileOf(hero)?.lastXuejianExplosion).not.toBeNull();

    // 2. 空刺（前方无目标）：到达终点依然必然发生爆炸，且能炸到爆炸区边缘的目标
    const empty = makeWorld(slotsOf(BZ.xuejian, BZ.basic1));
    const edgeDummy = spawnDummy(empty.world, 500); // 刺击框（最多 ~456）碰不到，但终点爆炸（260+95=355，半径 210+18）必炸到！
    const emptyHits = collect<HitEvent>(empty.events, 'combat:hit');
    castOk(empty.world, empty.hero, 1);
    finishCast(empty.world, empty.hero);
    expect(empty.world.profileOf(empty.hero)?.lastXuejianExplosion).not.toBeNull();
    const edgeDmgs = damagesOn(emptyHits, edgeDummy.id);
    expect(edgeDmgs).toHaveLength(1);
    expect(edgeDmgs[0]).toBeGreaterThan((damages[0] as number) * 8); // 纯必爆高额伤害

    // 3. 完全无敌人的空场地：依然触发爆炸标记
    const solo = makeWorld(slotsOf(BZ.xuejian, BZ.basic1));
    castOk(solo.world, solo.hero, 1);
    finishCast(solo.world, solo.hero);
    expect(solo.world.profileOf(solo.hero)?.lastXuejianExplosion).not.toBeNull();

    // 4. 二次按键提前引爆
    const manual = makeWorld(slotsOf(BZ.xuejian, BZ.basic1));
    const manualDummy = spawnDummy(manual.world, 260);
    const manualHits = collect<HitEvent>(manual.events, 'combat:hit');
    castOk(manual.world, manual.hero, 1);
    drive(manual.world, manual.hero, 3);
    manual.world.tryCast(manual.hero.id, 1); // 提前引爆
    expect(manual.world.profileOf(manual.hero)?.xuejianExploded).toBe(true);
    expect(damagesOn(manualHits, manualDummy.id).length).toBeGreaterThanOrEqual(1);
  });

  it('崩山裂地斩（大蹦）：前跳 1 身位拍击前方圆形区域、岩浆范围扩大 1/3（半径 280，圆心前方 140）、1 秒 12 波再站起且全程无敌', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.dabeng, BZ.basic1));
    const dummy = spawnDummy(world, 340); // 落点 260 的正前方区域
    const farFront = spawnDummy(world, 640); // 前方圆心 400 + 240 仍在扩大 1/3 后的半径 280 岩浆区内
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    expect(hero.hp).toBe(26000 - 1790);
    drive(world, hero, 6);
    expect(hero.superArmor).toBe(true);
    // 落地后触发持续无敌，且拍地把前方怪物震起高浮空
    const invulnAt = tickUntil(world, hero, () => hero.invulnerableTicks >= 60, 30);
    expect(invulnAt).toBeGreaterThanOrEqual(0);
    const launched = tickUntil(world, hero, () => dummy.state === 'airborne' && dummy.pos.z > 0, 20);
    expect(launched).toBeGreaterThanOrEqual(0);
    // 拍地后 1 秒岩浆喷发完人物再站起身，整个期间全程无敌
    finishCast(world, hero);
    expect(hero.invulnerableTicks).toBeGreaterThan(0);
    expect(hero.pos.x).toBeCloseTo(260, 0); // 200 + 60 = 1 个身位
    drive(world, hero, 40);
    const dmgs = damagesOn(hits, dummy.id);
    expect(dmgs).toHaveLength(13); // 拍地锤击冲击波 1 + 1 秒 12 波暗红岩浆柱
    expect(dmgs[0]).toBeGreaterThan(dmgs[1] as number);
    expect(damagesOn(hits, farFront.id).length).toBeGreaterThanOrEqual(12);
  });

  it('魔狱血刹（一觉）：一段开 65s 血域 + 开域冲击；二段砸向前方圆形区域 5 秒每秒 10 次暗红岩浆（50 段）+ 非霸体浮空限高 ≤ 210（霸体免疫浮空）', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.moyuXuesha, BZ.basic1));
    const dummy = spawnDummy(world, 280);
    const superArmorDummy = spawnDummy(world, 340);
    superArmorDummy.superArmorBase = true;
    superArmorDummy.superArmor = true;
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    expect(hero.buffs.has(BZ_BUFF.moyuXuesha)).toBe(true);
    expect(world.tuningFor(hero, BASE_TUNING).moveSpeed).toBeCloseTo(320 * 1.172, 5);
    finishCast(world, hero);
    expect(damagesOn(hits, dummy.id)).toHaveLength(1); // 一段开域冲击
    expect(hero.skills?.remaining(BZ.moyuXuesha)).toBe(0); // 暂不进冷却，待二段脱手

    // 普攻附加特殊出血 + 全技能流血
    dummy.pos.x = hero.pos.x + 36;
    dummy.vel.x = 0;
    castOk(world, hero, 0);
    finishCast(world, hero);
    expect(dummy.buffs.has(BZ_BUFF.bleedSpecial)).toBe(true);
    expect(dummy.buffs.has(BZ_BUFF.bleed)).toBe(true);

    // 触发二段砸向前方圆形区域（圆心 340，半径 260，持续 5 秒 = 300 tick，每秒 10 次 = 50 段）
    dummy.pos.x = hero.pos.x + 140;
    dummy.vel.x = 0;
    drive(world, hero, 15);
    const before = hits.length;
    world.tryCast(hero.id, 1);
    expect(world.profileOf(hero)?.lastMoyuFinisher).not.toBeNull();
    expect(hero.skills?.remaining(BZ.moyuXuesha)).toBe(120 * 60);
    let maxNormalZ = 0;
    let maxArmorZ = 0;
    for (let i = 0; i < 340; i++) {
      drive(world, hero, 1);
      if (dummy.pos.z > maxNormalZ) maxNormalZ = dummy.pos.z;
      if (superArmorDummy.pos.z > maxArmorZ) maxArmorZ = superArmorDummy.pos.z;
    }
    const finisherDmgs = damagesOn(hits.slice(before), dummy.id);
    expect(finisherDmgs).toHaveLength(50); // 49 段高频暗红岩浆 + 1 段终结熔岩爆
    expect(finisherDmgs[49]).toBeGreaterThan((finisherDmgs[0] as number) * 6);
    expect(maxNormalZ).toBeGreaterThan(40);
    expect(maxNormalZ).toBeLessThanOrEqual(140); // 严格受全局 2.5 倍人物身高（140px）浮空硬上限约束
    expect(maxArmorZ).toBe(0); // 霸体敌人不浮空
  });

  it('灭魂之手（60EX）：吸取 5 段 + 持续向前喷发 1.3 秒黑墨白浪爆焰（13 段，共 18 段）、不浮空且末段前冲 100px、1s 无敌、力量 +330', () => {
    const whiff = makeWorld(slotsOf(BZ.miehunZhishou, BZ.basic1));
    castOk(whiff.world, whiff.hero, 1);
    expect(whiff.hero.invulnerableTicks).toBe(60);
    finishCast(whiff.world, whiff.hero);

    const { world, events, hero } = makeWorld(slotsOf(BZ.miehunZhishou, BZ.basic1));
    const dummy = spawnDummy(world, 236);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    let grabX = dummy.pos.x;
    let maxZ = 0;
    for (let i = 0; i < 160; i++) {
      if (dummy.grabbedById === hero.id) grabX = dummy.pos.x;
      drive(world, hero, 1);
      if (dummy.pos.z > maxZ) maxZ = dummy.pos.z;
    }
    const dmgs = damagesOn(hits, dummy.id);
    expect(dmgs).toHaveLength(18); // 5 段吸取 + 1.3 秒 13 段持续向前喷发
    expect(hero.buffs.has(BZ_BUFF.miehunStr)).toBe(true);
    // 灭魂之手喷发全程与终结不浮空，末段沿抓头方向前冲约 100px
    expect(maxZ).toBe(0);
    const pushDx = dummy.pos.x - grabX;
    expect(pushDx).toBeGreaterThan(85);
    expect(pushDx).toBeLessThan(115);
  });

  it('血气爆发（70EX）：持续 5 秒每秒 6 次（29 段高速喷发 + 1 段终结冲击波，共 30 段）', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.xueqiBaofa, BZ.basic1));
    const dummy = spawnDummy(world, 236);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    finishCast(world, hero);
    drive(world, hero, 330);
    const dmgs = damagesOn(hits, dummy.id);
    expect(dmgs).toHaveLength(30);
    expect(dmgs[29]).toBeGreaterThan((dmgs[0] as number) * 3);
  });

  it('浴血之怒 / 魔煞血陨 / 血魔·弑天：核心机制与蓄力倍率全部正常', () => {
    // 浴血之怒：400px 定点 + 失血增伤
    const yx = makeWorld(slotsOf(BZ.yuxueZhinu, BZ.basic1));
    const far = spawnDummy(yx.world, 600);
    const yxHits = collect<HitEvent>(yx.events, 'combat:hit');
    castOk(yx.world, yx.hero, 1);
    finishCast(yx.world, yx.hero);
    drive(yx.world, yx.hero, 10);
    expect(damagesOn(yxHits, far.id)).toHaveLength(1);
    expect(far.buffs.has(BZ_BUFF.bleedYuxue)).toBe(true);

    // 魔煞血陨：12 段血球 + 3 段爆炸，蓄力 +45%
    const runMosha = (charge: boolean) => {
      const w = makeWorld(slotsOf(BZ.moshaXueyun, BZ.basic1));
      const d = spawnDummy(w.world, 440);
      const h = collect<HitEvent>(w.events, 'combat:hit');
      castOk(w.world, w.hero, 1);
      const held = charge ? new Set<Action>(['skill1']) : undefined;
      finishCast(w.world, w.hero, held);
      drive(w.world, w.hero, 240);
      return damagesOn(h, d.id);
    };
    const mPlain = runMosha(false);
    const mCharged = runMosha(true);
    expect(mPlain).toHaveLength(15);
    const sum = (arr: readonly number[]) => arr.reduce((a, b) => a + b, 0);
    expect(sum(mCharged) / sum(mPlain)).toBeCloseTo(1.45, 1);

    // 血魔·弑天：化身血魔扑咬全 Y 轴卷怪汇聚 5 段 + 落地 1.5 秒 30 段全屏核爆（共 35 段，末段重爆 + 2s 眩晕）
    const st = makeWorld(slotsOf(BZ.xuemoShitian, BZ.basic1));
    const stDummy = spawnDummy(st.world, 260);
    const topLaneDummy = spawnDummy(st.world, 340);
    topLaneDummy.pos.y = 10;
    const botLaneDummy = spawnDummy(st.world, 420);
    botLaneDummy.pos.y = 130;
    const stHits = collect<HitEvent>(st.events, 'combat:hit');
    castOk(st.world, st.hero, 1);
    finishCast(st.world, st.hero);
    drive(st.world, st.hero, 100);
    const stDmgs = damagesOn(stHits, stDummy.id);
    expect(stDmgs).toHaveLength(35); // 5 段突进卷怪 + 30 段 1.5 秒核爆
    expect(stDmgs[34]).toBeGreaterThan((stDmgs[5] as number) * 5); // 末段重爆收尾
    expect(stDummy.buffs.has(BZ_BUFF.stun)).toBe(true);
    // 全 Y 轴卷怪验证：走廊最上沿(y=10)与最下沿(y=130)的敌人均被卷带集中至血魔落点附近并吃满核爆！
    const nuke = st.world.profileOf(st.hero)?.lastXuemoNuke;
    expect(nuke).not.toBeNull();
    expect(Math.abs(topLaneDummy.pos.y - nuke!.y)).toBeLessThan(18);
    expect(Math.abs(botLaneDummy.pos.y - nuke!.y)).toBeLessThan(18);
    expect(damagesOn(stHits, topLaneDummy.id).length).toBeGreaterThanOrEqual(30);
    expect(damagesOn(stHits, botLaneDummy.id).length).toBeGreaterThanOrEqual(30);
  });

  it('左 Ctrl 按住持续大吸 + ↓+Space 手搓魔狱二段 + ↑↑+Space 手搓死亡抗拒（均无需占 14 格槽位）', () => {
    // 槽位完全不含大吸 / 魔狱 / 死亡抗拒，模拟用户个人快捷栏
    const customSlots = [
      BZ.basic1, BZ.bengshan, BZ.backstep, BZ.shihunZhishou, BZ.nuqi, BZ.xueqiBaofa, BZ.dabeng,
      BZ.triple, BZ.xuejian, BZ.yuxueZhinu, BZ.miehunZhishou, BZ.moshaXueyun, BZ.xuemoShitian, BZ.uppercut,
    ] as const;

    // 1. 左 Ctrl 按住持续大吸：范围外 200px 的敌人被持续吸到人物手前，松开左 Ctrl 立即挥斩
    const daxiW = makeWorld(customSlots);
    const farEnemy = spawnDummy(daxiW.world, 420); // 距人物 220px
    const daxiHits = collect<HitEvent>(daxiW.events, 'combat:hit');
    const started = daxiW.world.startHoldDaxi(daxiW.hero.id);
    expect('rejected' in started).toBe(false);
    drive(daxiW.world, daxiW.hero, 40);
    // 应已被强力吸到人物手部附近
    expect(farEnemy.pos.x).toBeLessThan(280);
    // 松开左 Ctrl → 立即进入终结大横斩
    daxiW.world.setDaxiHoldActive(daxiW.hero.id, false);
    const remainTicks = finishCast(daxiW.world, daxiW.hero, undefined, 100);
    expect(remainTicks).toBeLessThan(60);
    expect(damagesOn(daxiHits, farEnemy.id).length).toBeGreaterThanOrEqual(2);
    // Z 槽仍原封不动保持上挑
    expect(daxiW.hero.skills?.slots[13]).toBe(BZ.uppercut);

    // 2. ↓+Space 手搓魔狱血刹一段背剑 → 再次 ↓+Space 脱手砸地喷发
    const moyuW = makeWorld(customSlots);
    const moyuDummy = spawnDummy(moyuW.world, 290);
    const moyuHits = collect<HitEvent>(moyuW.events, 'combat:hit');
    const open = moyuW.world.tryCastSkillId(moyuW.hero.id, BZ.moyuXuesha);
    expect('rejected' in open).toBe(false);
    finishCast(moyuW.world, moyuW.hero);
    expect(moyuW.hero.buffs.has(BZ_BUFF.moyuXuesha)).toBe(true);
    drive(moyuW.world, moyuW.hero, 15);
    moyuW.world.tryCastSkillId(moyuW.hero.id, BZ.moyuXuesha);
    expect(moyuW.world.profileOf(moyuW.hero)?.lastMoyuFinisher).not.toBeNull();
    drive(moyuW.world, moyuW.hero, 330);
    expect(damagesOn(moyuHits, moyuDummy.id).length).toBe(51); // 一段 1 + 二段 50

    // 3. ↑↑+Space 手搓死亡抗拒（低血直接生效，不占槽位）
    const swW = makeWorld(customSlots);
    swW.hero.hp = swW.hero.maxHp * 0.2;
    const sw = swW.world.tryCastSkillId(swW.hero.id, BZ.siwangKangju);
    expect('rejected' in sw).toBe(false);
    expect(swW.hero.buffs.has(BZ_BUFF.siwangKangju)).toBe(true);
    expect(swW.hero.skills?.slots[13]).toBe(BZ.uppercut);
  });

  it('双刀形态变体：怒气爆发伤害 +26%、CD 缩短至 8.0s', () => {
    const totalNuqi = (doubleBlade: boolean) => {
      const { world, events, hero } = makeWorld([BZ.basic1, BZ.nuqi, null, null, null, null, null]);
      const dummy = spawnDummy(world, 200);
      if (doubleBlade) world.applyBuff(hero, hero, BZ_BUFF.xuezhiKuangbao);
      drive(world, hero, 1);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      const cd = hero.skills?.remaining(hero.skills.slots[1]!) ?? 0;
      drive(world, hero, 90);
      return {
        total: damagesOn(hits, dummy.id).reduce((s, v) => s + v, 0),
        skillIds: new Set(hits.map((hit) => hit.skillId)),
        cd,
      };
    };
    const base = totalNuqi(false);
    const blade = totalNuqi(true);
    expect([...base.skillIds]).toEqual([BZ.nuqi]);
    expect([...blade.skillIds]).toEqual([`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`]);
    expect(blade.total / base.total).toBeCloseTo(1.26, 1);
    expect(blade.cd).toBe(Math.round(8.0 * 60));
  });

  it('狂战士全技能与普攻必触发 5 秒每秒 1 跳低伤流血，联动屠戮之刃（+30% 附加伤害）生效；且普攻 X 任意帧可瞬间柔化接技能', () => {
    // 1. 普攻命中即挂 5 秒、每秒 1 次 10 伤害流血，后续攻击触发屠戮之刃 30% 白字增伤
    const runWithWeapon = (weaponId?: string) => {
      const { world, events, hero } = makeWorld(slotsOf(BZ.bengshan, BZ.basic1));
      hero.weaponId = weaponId;
      const dummy = spawnDummy(world, 236);
      const hits = collect<HitEvent>(events, 'combat:hit');
      // 先用普攻一式触发流血
      castOk(world, hero, 0);
      finishCast(world, hero);
      expect(dummy.buffs.has(BZ_BUFF.bleed)).toBe(true);
      const before = hits.length;
      castOk(world, hero, 0);
      finishCast(world, hero);
      const hitEv = hits.slice(before).find((h) => h.targetId === dummy.id)!;
      return { amount: hitEv.damage, whiteDamage: hitEv.whiteDamage ?? 0 };
    };
    const plainHit = runWithWeapon(undefined);
    const tuluHit = runWithWeapon('wp_tulu');
    // 毕业面板自带 26% 白字附加，屠戮之刃对出血敌人追加 +30% 白字（白字加算：(1 + 0.26 + 0.30) / (1 + 0.26) ≈ 1.238）
    expect(tuluHit.amount / plainHit.amount).toBeCloseTo(1.56 / 1.26, 2);
    expect(tuluHit.whiteDamage).toBeGreaterThan(plainHit.whiteDamage);

    // 2. 普攻 X 挥到第 2 帧（尚未到普通 cancelFrom=6）时直接按崩山击/小抓头，立刻柔化取消接技能
    const { world, hero } = makeWorld([BZ.basic1, BZ.bengshan, BZ.shihunZhishou, BZ.nuqi, null, null, null]);
    castOk(world, hero, 0);
    drive(world, hero, 2);
    expect(world.casts.get(hero.id)?.skillId).toBe(BZ.basic1);
    const cancelCast = world.tryCast(hero.id, 1);
    expect('rejected' in cancelCast).toBe(false);
    expect(world.casts.get(hero.id)?.skillId).toBe(BZ.bengshan);
  });

  it('狂战士柔化倾泄：大崩拍地后立即柔化秒接魔煞血陨与血气之刃（柔化不断岩浆、血剑脱手必爆、记录柔化标记）', () => {
    const { world, events, hero } = makeWorld([BZ.basic1, BZ.dabeng, BZ.moshaXueyun, BZ.xuejian, BZ.nuqi, null, null]);
    const dummy = spawnDummy(world, 340);
    const hits = collect<HitEvent>(events, 'combat:hit');

    // 1. 大崩拍地（frame 14 生成岩浆）→ 走到柔化帧 frame >= 22 后立刻柔化切魔煞血陨
    castOk(world, hero, 1);
    tickUntil(world, hero, () => (world.casts.get(hero.id)?.frame ?? 0) >= 22);
    expect(world.casts.get(hero.id)?.skillId).toBe(BZ.dabeng);
    const toMeteor = world.tryCast(hero.id, 2);
    expect('rejected' in toMeteor).toBe(false);
    expect(world.casts.get(hero.id)?.skillId).toBe(BZ.moshaXueyun);
    expect(world.profileOf(hero)?.lastSoftCancelTick).toBe(world.tick);

    // 2. 魔煞血陨走到柔化帧 frame >= 11（刚脱手召球）→ 立刻柔化切血气之刃
    tickUntil(world, hero, () => (world.casts.get(hero.id)?.frame ?? 0) >= 11);
    const toXuejian = world.tryCast(hero.id, 3);
    expect('rejected' in toXuejian).toBe(false);
    expect(world.casts.get(hero.id)?.skillId).toBe(BZ.xuejian);

    // 3. 血气之刃刺完（frame >= 13）→ 柔化切怒气爆发：血剑自动脱手必爆不吞伤害！
    tickUntil(world, hero, () => (world.casts.get(hero.id)?.frame ?? 0) >= 13);
    const toNuqi = world.tryCast(hero.id, 4);
    expect('rejected' in toNuqi).toBe(false);
    expect(world.profileOf(hero)?.xuejianExploded).toBe(true);
    expect(world.profileOf(hero)?.lastXuejianExplosion).not.toBeNull();

    // 4. 全部脱手区域（大崩岩浆 + 魔煞血陨 + 血剑必爆 + 怒气）完整跑完
    drive(world, hero, 120);
    const skillSet = new Set(hits.filter((h) => h.targetId === dummy.id).map((h) => h.skillId));
    expect(skillSet.has(BZ.dabeng)).toBe(true);
    expect(skillSet.has(BZ.moshaXueyun)).toBe(true);
    expect(skillSet.has(BZ.xuejian)).toBe(true);
  });
});
