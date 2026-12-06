/**
 * 主动技能逐个验证（每个技能至少一条）：段数 / 分段伤害关系 / HP 消耗 / 控制状态 / 冷却 / 特有机制。
 */

import { describe, expect, it } from 'vitest';
import type { Action } from '../../../input';
import { defaultTuningValues, resolveTuning, type ResolvedTuning } from '../../../tuning';
import { BZ, BZ_BUFF, BZ_DOUBLE_BLADE_SUFFIX } from '../../../../data/characters/berserker';
import { collect, damagesOn, drive, finishCast, makeWorld, slotsOf, spawnDummy, tickUntil, type HitEvent } from './helpers';

const BASE_TUNING: ResolvedTuning = resolveTuning(defaultTuningValues());
/** 鲜血之忆：出血敌在 800px 内 → 力量 +71，固伤随之放大 */
const XIANXUE = (1 + (2360 + 71) / 250) / (1 + 2360 / 250);

function castOk(world: ReturnType<typeof makeWorld>['world'], hero: ReturnType<typeof makeWorld>['hero'], slot: number): void {
  const cast = world.tryCast(hero.id, slot);
  expect('rejected' in cast, `slot ${slot} 被拒：${'rejected' in cast ? cast.rejected : ''}`).toBe(false);
}

describe('狂战士 · 主动技能', () => {
  it('崩山击：小跳 40px、两段均分 691% + 独立×12.44（两段伤害相等）、附加出血、CD 4s、MP 20', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.bengshan, BZ.basic1));
    const dummy = spawnDummy(world, 236);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    expect(hero.mp).toBe(8000 - 20);
    expect(hero.skills?.remaining(BZ.bengshan)).toBe(240);
    finishCast(world, hero);
    const damages = damagesOn(hits, dummy.id);
    expect(damages).toHaveLength(2);
    expect(damages[0]).toBe(211015);
    // 第 1 段附加出血后，鲜血之忆（出血敌 800px 内 力量 +71）让第 2 段固伤随之放大
    expect((damages[1] as number) / (damages[0] as number)).toBeGreaterThan(1.02);
    expect((damages[1] as number) / (damages[0] as number)).toBeLessThan(1.03);
    expect(dummy.buffs.has(BZ_BUFF.bleed)).toBe(true);
    expect(hero.pos.x).toBeCloseTo(240, 0);
  });

  it('十字斩：不按住 = 2 段；按住技能键追加第三段（伤害最高并附加出血）', () => {
    const run = (hold: boolean) => {
      const { world, events, hero } = makeWorld(slotsOf(BZ.shizijian, BZ.basic1));
      const dummy = spawnDummy(world, 236);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      finishCast(world, hero, hold ? new Set<Action>(['skill1']) : undefined);
      return { damages: damagesOn(hits, dummy.id), bleed: dummy.buffs.has(BZ_BUFF.bleed), cooldown: hero.skills?.remaining(BZ.shizijian) ?? 0 };
    };
    const plain = run(false);
    expect(plain.damages).toHaveLength(2);
    expect(plain.damages[1]).toBeGreaterThan(plain.damages[0] as number);
    expect(plain.bleed).toBe(false);
    expect(plain.cooldown).toBeGreaterThan(6 * 60 - 60);
    const held = run(true);
    expect(held.damages).toHaveLength(3);
    expect(held.damages[2]).toBeGreaterThan(held.damages[1] as number);
    expect(held.damages[1]).toBe(plain.damages[1]);
    expect(held.bleed).toBe(true);
  });

  it('噬魂之手（抓头）：抓取并喷发两段，喷发击飞；对出血目标抓取 ×8.27；结束后力量 +379 10s', () => {
    const run = (bleeding: boolean) => {
      const { world, events, hero } = makeWorld(slotsOf(BZ.shihunZhishou, BZ.basic1));
      const dummy = spawnDummy(world, 236);
      if (bleeding) world.applyBuff(dummy, hero, BZ_BUFF.bleed);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      const grabbedAt = tickUntil(world, hero, () => dummy.grabbedById === hero.id, 30);
      finishCast(world, hero);
      const panelBefore = hero.physicalAtk;
      drive(world, hero, 1);
      return { damages: damagesOn(hits, dummy.id), grabbedAt, strBuff: hero.buffs.has(BZ_BUFF.shihunStr), panelGain: hero.physicalAtk - panelBefore };
    };
    const calm = run(false);
    expect(calm.grabbedAt).toBeGreaterThanOrEqual(0);
    expect(calm.damages).toHaveLength(2);
    expect(calm.damages[1]).toBeGreaterThan(calm.damages[0] as number);
    expect(calm.strBuff).toBe(true);
    expect(calm.panelGain).toBe(Math.round(802 * (1 + (2360 + 379) / 250)) - Math.round(802 * (1 + 2360 / 250)));
    const bleeding = run(true);
    expect((bleeding.damages[0] as number) / (calm.damages[0] as number)).toBeCloseTo((8.27 / 6.89) * XIANXUE, 5);
  });

  it('怒气爆发：以自身为中心 8 段区域，首段爆发 ×6.14、之后多段 ×8.2；施放瞬间霸体；MP 40 / CD 15s', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.nuqi, BZ.basic1));
    const dummy = spawnDummy(world, 200);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    drive(world, hero, 6);
    expect(hero.superArmor).toBe(true);
    finishCast(world, hero);
    drive(world, hero, 260);
    const damages = damagesOn(hits, dummy.id);
    expect(damages).toHaveLength(8);
    expect(damages[0]).toBeLessThan(damages[1] as number);
    expect(new Set(damages.slice(1)).size).toBe(1);
    expect(hero.mp).toBe(8000 - 40);
    expect(hero.skills?.remaining(BZ.nuqi)).toBeGreaterThan(15 * 60 - 60 - 270);
  });

  it('嗜魂封魔斩（大吸）：施放期间霸体；吸取段抓取目标；末段斩击随被抓敌人数增长（嗜血后只需 6 个）', () => {
    const run = (shixue: boolean) => {
      const { world, events, hero } = makeWorld(slotsOf(BZ.daxi, BZ.basic1));
      const dummy = spawnDummy(world, 300);
      if (shixue) world.applyBuff(hero, hero, BZ_BUFF.shixue);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      const grabbedAt = tickUntil(world, hero, () => dummy.grabbedById === hero.id, 30);
      const armored = hero.superArmor;
      finishCast(world, hero, undefined, 400);
      return { damages: damagesOn(hits, dummy.id), grabbedAt, armored };
    };
    const plain = run(false);
    expect(plain.grabbedAt).toBeGreaterThanOrEqual(0);
    expect(plain.armored).toBe(true);
    expect(plain.damages).toHaveLength(6);
    // 吸取段：第 1 段附加出血，之后鲜血之忆让后面几段略高；5 段吸取之外是斩击
    expect(new Set(plain.damages.slice(1, 5)).size).toBe(1);
    expect(plain.damages[1]).toBeGreaterThan(plain.damages[0] as number);
    expect(plain.damages[5]).toBeGreaterThan((plain.damages[0] as number) * 10);
    const fed = run(true);
    expect(fed.damages).toHaveLength(6);
    expect((fed.damages[5] as number) / (plain.damages[5] as number)).toBeCloseTo((3869 + (11379 - 3869) / 6) / (3869 + (11379 - 3869) / 8), 5);
  });

  it('血气之刃：消耗 1061 HP、前半程霸体、刺击两段 + 爆炸；HP 不足以支付消耗时被拒', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.xuejian, BZ.basic1));
    const dummy = spawnDummy(world, 236);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    expect(hero.hp).toBe(26000 - 1061);
    drive(world, hero, 8);
    expect(hero.superArmor).toBe(true);
    finishCast(world, hero);
    const damages = damagesOn(hits, dummy.id);
    expect(damages).toHaveLength(3);
    expect(damages[1]).toBe(damages[0]);
    expect(damages[2]).toBeGreaterThan((damages[0] as number) * 5);
    expect(hero.skills?.remaining(BZ.xuejian)).toBeGreaterThan(0);
    const poor = makeWorld(slotsOf(BZ.xuejian, BZ.basic1));
    poor.hero.hp = 1000;
    const rejected = poor.world.tryCast(poor.hero.id, 1);
    expect('rejected' in rejected && rejected.rejected).toBe('state');
    expect(poor.hero.hp).toBe(1000);
  });

  it('崩山裂地斩：消耗 1790 HP、起跳霸体、落地无敌；锤击 + 冲击波一段，岩浆区域 6 段', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.dabeng, BZ.basic1));
    const near = spawnDummy(world, 236);
    const far = spawnDummy(world, 380);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    expect(hero.hp).toBe(26000 - 1790);
    drive(world, hero, 6);
    expect(hero.superArmor).toBe(true);
    const invulnAt = tickUntil(world, hero, () => hero.invulnerableTicks > 0, 40);
    expect(invulnAt).toBeGreaterThanOrEqual(0);
    finishCast(world, hero);
    drive(world, hero, 200);
    const nearDamages = damagesOn(hits, near.id);
    const farDamages = damagesOn(hits, far.id);
    expect(nearDamages).toHaveLength(6); // 贴身敌人只吃到岩浆
    expect(new Set(nearDamages).size).toBe(1);
    expect(farDamages).toHaveLength(7); // 落点敌人：锤击 + 冲击波 + 岩浆 × 6
    expect(farDamages[0]).toBeGreaterThan(farDamages[1] as number);
    expect(farDamages.slice(1)).toEqual(nearDamages);
    expect(hero.pos.x).toBeCloseTo(350, 0);
    expect(hero.skills?.remaining(BZ.dabeng)).toBeGreaterThan(40 * 60 - 60 - 220);
  });

  it('魔狱血刹：开形态（双速 +17.2%）+ 捶地 20 段 + 多段 + 爆炸；形态期间普攻附加特殊出血', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.moyuXuesha, BZ.basic1));
    const dummy = spawnDummy(world, 236);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    expect(hero.buffs.has(BZ_BUFF.moyuXuesha)).toBe(true);
    expect(world.tuningFor(hero, BASE_TUNING).moveSpeed).toBeCloseTo(320 * 1.172, 5);
    drive(world, hero, 12);
    expect(hero.superArmor).toBe(true);
    finishCast(world, hero, undefined, 400);
    const damages = damagesOn(hits, dummy.id);
    expect(damages).toHaveLength(22);
    expect(new Set(damages.slice(0, 20)).size).toBe(1);
    expect(damages[20]).toBeLessThan(damages[0] as number);
    expect(damages[21]).toBeGreaterThan((damages[0] as number) * 3);
    expect(dummy.buffs.has(BZ_BUFF.bleedSpecial)).toBe(false);
    // 爆炸把木桩击退 100px；把它放回贴身，验证形态期间普攻附加特殊出血
    dummy.pos.x = hero.pos.x + 36;
    dummy.vel.x = 0;
    hero.skills?.setSlot(0, BZ.basic1);
    castOk(world, hero, 0);
    finishCast(world, hero);
    expect(dummy.buffs.has(BZ_BUFF.bleedSpecial)).toBe(true);
  });

  it('灭魂之手：吸取 5 段（对出血 ×8.41）+ 喷发 3 段；结束后力量 +330 10s', () => {
    const run = (bleeding: boolean) => {
      const { world, events, hero } = makeWorld(slotsOf(BZ.miehunZhishou, BZ.basic1));
      const dummy = spawnDummy(world, 236);
      if (bleeding) world.applyBuff(dummy, hero, BZ_BUFF.bleed);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      const grabbedAt = tickUntil(world, hero, () => dummy.grabbedById === hero.id, 30);
      finishCast(world, hero);
      return { damages: damagesOn(hits, dummy.id), grabbedAt, strBuff: hero.buffs.has(BZ_BUFF.miehunStr) };
    };
    const calm = run(false);
    expect(calm.grabbedAt).toBeGreaterThanOrEqual(0);
    expect(calm.damages).toHaveLength(8);
    expect(new Set(calm.damages.slice(0, 5)).size).toBe(1);
    expect(new Set(calm.damages.slice(5)).size).toBe(1);
    expect(calm.damages[5]).toBeGreaterThan(calm.damages[0] as number);
    expect(calm.strBuff).toBe(true);
    const bleeding = run(true);
    expect((bleeding.damages[0] as number) / (calm.damages[0] as number)).toBeCloseTo((8.41 / 5.61) * XIANXUE, 4);
    // 喷发段数值不变，只吃鲜血之忆的力量放大
    expect((bleeding.damages[5] as number) / (calm.damages[5] as number)).toBeCloseTo(XIANXUE, 4);
  });

  it('血气爆发：无嗜血 2s（8 段）、有嗜血 5s（20 段）；末段冲击波 ×28.39', () => {
    const run = (shixue: boolean) => {
      const { world, events, hero } = makeWorld(slotsOf(BZ.xueqiBaofa, BZ.basic1));
      const dummy = spawnDummy(world, 236);
      if (shixue) world.applyBuff(hero, hero, BZ_BUFF.shixue);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      finishCast(world, hero);
      drive(world, hero, 330);
      return damagesOn(hits, dummy.id);
    };
    const short = run(false);
    expect(short).toHaveLength(8);
    expect(new Set(short.slice(0, 7)).size).toBe(1);
    expect(short[7]).toBeGreaterThan(short[0] as number);
    const long = run(true);
    expect(long).toHaveLength(20);
    expect(new Set(long.slice(0, 19)).size).toBe(1);
    expect(long[0]).toBe(short[0]);
    expect(long[19]).toBe(short[7]);
  });

  it('浴血之怒：在 400px 前方指定地点爆炸（贴身敌人不受影响）；消耗 10% HP 但不低于 10%；对出血 +15%；失血越多伤害越高', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.yuxueZhinu, BZ.basic1));
    const near = spawnDummy(world, 236);
    const far = spawnDummy(world, 600);
    const hits = collect<HitEvent>(events, 'combat:hit');
    castOk(world, hero, 1);
    expect(hero.hp).toBe(26000 - 2600);
    finishCast(world, hero);
    drive(world, hero, 10);
    expect(damagesOn(hits, near.id)).toHaveLength(0);
    expect(damagesOn(hits, far.id)).toHaveLength(1);
    expect(far.buffs.has(BZ_BUFF.bleedYuxue)).toBe(true);
    expect(hero.skills?.remaining(BZ.yuxueZhinu)).toBeGreaterThan(20 * 60 - 60 - 20);
    // HP 15%：只能扣到 10%
    const low = makeWorld(slotsOf(BZ.yuxueZhinu, BZ.basic1));
    low.hero.hp = 3900;
    const lowCast = low.world.tryCast(low.hero.id, 1);
    expect('rejected' in lowCast).toBe(false);
    expect(low.hero.hp).toBe(2600);
    // HP 已在 10%：被拒
    const floor = makeWorld(slotsOf(BZ.yuxueZhinu, BZ.basic1));
    floor.hero.hp = 2600;
    const floorCast = floor.world.tryCast(floor.hero.id, 1);
    expect('rejected' in floorCast && floorCast.rejected).toBe('state');
    // 失血增幅：满血施放（扣完 90% → +15%）vs 60% 施放（扣完 50% → +75%）
    const damageAt = (hpPct: number, bleeding: boolean) => {
      const w = makeWorld(slotsOf(BZ.yuxueZhinu, BZ.basic1));
      const target = spawnDummy(w.world, 600);
      if (bleeding) w.world.applyBuff(target, w.hero, BZ_BUFF.bleed);
      w.hero.hp = w.hero.maxHp * hpPct;
      const list = collect<HitEvent>(w.events, 'combat:hit');
      w.world.tryCast(w.hero.id, 1);
      drive(w.world, w.hero, 30);
      return damagesOn(list, target.id)[0] as number;
    };
    expect(damageAt(0.6, false) / damageAt(1, false)).toBeCloseTo(1.75 / 1.15, 4);
    // 对出血 +15% 与失血 +15% 在同一乘区加算：(1 + 0.30) / (1 + 0.15)，再乘鲜血之忆的力量放大
    expect(damageAt(1, true) / damageAt(1, false)).toBeCloseTo((1.3 / 1.15) * XIANXUE, 5);
  });

  it('魔煞血陨：240px 前方血球 12 段（持续硬直压制）+ 爆炸三段递增；蓄力 1.5s 全程 +45%', () => {
    const run = (charge: boolean) => {
      const { world, events, hero } = makeWorld(slotsOf(BZ.moshaXueyun, BZ.basic1));
      const dummy = spawnDummy(world, 440);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      const held = charge ? new Set<Action>(['skill1']) : undefined;
      const stunned = tickUntil(world, hero, () => dummy.state === 'hit', 120, held);
      finishCast(world, hero, held);
      drive(world, hero, 240);
      return { damages: damagesOn(hits, dummy.id), stunned };
    };
    const plain = run(false);
    expect(plain.stunned).toBeGreaterThanOrEqual(0);
    expect(plain.damages).toHaveLength(15);
    expect(new Set(plain.damages.slice(0, 12)).size).toBe(1);
    expect(plain.damages[12]).toBeLessThan(plain.damages[13] as number);
    expect(plain.damages[13]).toBeLessThan(plain.damages[14] as number);
    const charged = run(true);
    expect(charged.damages).toHaveLength(15);
    expect((charged.damages[0] as number) / (plain.damages[0] as number)).toBeCloseTo(1.45, 3);
  });

  it('血魔·弑天：突进 320px 拖拽敌人 5 段 → 血气爆炸 → 血球眩晕 2s；蓄力 1.5s +10%', () => {
    const run = (charge: boolean) => {
      const { world, events, hero } = makeWorld(slotsOf(BZ.xuemoShitian, BZ.basic1));
      const dummy = spawnDummy(world, 236);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      const held = charge ? new Set<Action>(['skill1']) : undefined;
      const grabbedAt = tickUntil(world, hero, () => dummy.grabbedById === hero.id, charge ? 120 : 30, held);
      // 突进中：敌人被拖在身前
      tickUntil(world, hero, () => (world.casts.get(hero.id)?.frame ?? 0) >= 25, 60, held);
      const dragged = Math.abs(dummy.pos.x - (hero.pos.x + 16 + 18 + 4)) < 1;
      finishCast(world, hero, held);
      return { damages: damagesOn(hits, dummy.id), grabbedAt, dragged, stun: dummy.buffs.has(BZ_BUFF.stun), heroX: hero.pos.x };
    };
    const plain = run(false);
    expect(plain.grabbedAt).toBeGreaterThanOrEqual(0);
    expect(plain.dragged).toBe(true);
    expect(plain.damages).toHaveLength(7);
    expect(new Set(plain.damages.slice(0, 5)).size).toBe(1);
    expect(plain.damages[5]).toBeGreaterThan((plain.damages[0] as number) * 4);
    expect(plain.damages[6]).toBeLessThan(plain.damages[0] as number);
    expect(plain.stun).toBe(true);
    expect(plain.heroX).toBeCloseTo(520, 0);
    const charged = run(true);
    expect(charged.damages).toHaveLength(7);
    expect((charged.damages[5] as number) / (plain.damages[5] as number)).toBeCloseTo(1.1, 3);
  });

  it('双刀形态下施放的是变体 id：伤害 +26%、CD 更短', () => {
    const firstPulse = (doubleBlade: boolean) => {
      const { world, events, hero } = makeWorld([BZ.basic1, BZ.nuqi, null, null, null, null, null]);
      spawnDummy(world, 200);
      if (doubleBlade) world.applyBuff(hero, hero, BZ_BUFF.xuezhiKuangbao);
      drive(world, hero, 1);
      const hits = collect<HitEvent>(events, 'combat:hit');
      castOk(world, hero, 1);
      finishCast(world, hero);
      drive(world, hero, 260);
      const cooldown = hero.skills?.remaining(hero.skills.slots[1] as string) ?? 0;
      return { damage: damagesOn(hits, hits[0]?.targetId ?? 0)[0] as number, skillIds: new Set(hits.map((hit) => hit.skillId)), cooldown };
    };
    const base = firstPulse(false);
    const blade = firstPulse(true);
    expect([...base.skillIds]).toEqual([BZ.nuqi]);
    expect([...blade.skillIds]).toEqual([`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`]);
    expect(blade.damage / base.damage).toBeCloseTo(1.26, 4);
    // 变体 CD 11.2s（672 tick）比基础 15s 短；跑完 8 段 + 顿帧后仍有剩余
    expect(blade.cooldown).toBeGreaterThan(300);
    expect(blade.cooldown).toBeLessThan(672 - 250);
    expect(base.cooldown).toBeGreaterThan(blade.cooldown);
  });
});
