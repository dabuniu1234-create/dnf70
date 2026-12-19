/**
 * 血气机制（2026-12-18 重构规格）：
 * 血气唤醒 / 鲜血之忆 / 汲血之力（吸血）/ 暴走（怒气）/ 血之狂暴（取消自然掉血）/ 嗜血 / 死亡抗拒 / 血气旺盛（缩放出血 DOT）。
 */

import { describe, expect, it } from 'vitest';
import { NO_MODIFIERS } from '../../../combat/skills';
import { BZ, BZ_BUFF, BZ_DOUBLE_BLADE_SUFFIX } from '../../../../data/characters/berserker';
import { TEST_TAP, collect, damagesOn, drive, finishCast, makeWorld, slotsOf, spawnDummy, tickUntil, type HitEvent } from './helpers';

const TAP_SLOTS = slotsOf(BZ.basic1, TEST_TAP.id) as readonly (string | null)[];

describe('狂战士 · 血气机制', () => {
  it('血气唤醒：HP 20% → 力量 +385.5、攻移速 +8.5%、回避 +8.7%、标记 buff；HP 回到 40% 以上全部清零', () => {
    const { world, hero } = makeWorld();
    const profile = world.profileOf(hero)!;
    const before = hero.physicalAtk;
    expect(before).toBe(8373);
    hero.hp = hero.maxHp * 0.2;
    drive(world, hero, 1);
    expect(profile.passives.huanxingStr).toBeCloseTo(220 + (551 - 220) * 0.5, 6);
    expect(profile.passives.huanxingSpeedPct).toBeCloseTo(4.9 + (12.1 - 4.9) * 0.5, 6);
    expect(profile.passives.huanxingAvoidPct).toBeCloseTo(1.6 + (15.8 - 1.6) * 0.5, 6);
    expect(profile.passives.huanxingActive).toBe(true);
    expect(hero.buffs.has(BZ_BUFF.huanxing)).toBe(true);
    expect(hero.physicalAtk).toBeGreaterThan(before);
    hero.hp = hero.maxHp * 0.39;
    drive(world, hero, 1);
    expect(profile.passives.huanxingStr).toBeCloseTo(220 + (551 - 220) * 0.025, 6);
    hero.hp = hero.maxHp * 0.9;
    drive(world, hero, 1);
    expect(profile.passives.huanxingStr).toBe(0);
    expect(profile.passives.huanxingSpeedPct).toBe(0);
    expect(hero.buffs.has(BZ_BUFF.huanxing)).toBe(false);
    expect(hero.physicalAtk).toBe(before);
  });

  it('鲜血之忆：800px 内每个出血敌 力量 +71 / 命中 +1.4%（最多叠 5）；远处或未出血的不计', () => {
    const { world, hero } = makeWorld();
    const profile = world.profileOf(hero)!;
    for (let i = 0; i < 6; i++) world.applyBuff(spawnDummy(world, 240 + i * 10), hero, BZ_BUFF.bleed);
    world.applyBuff(spawnDummy(world, 200 + 900), hero, BZ_BUFF.bleed);
    spawnDummy(world, 400);
    drive(world, hero, 1);
    expect(profile.passives.xianxueBleedingTargets).toBe(6);
    expect(profile.passives.xianxueStr).toBe(71 * 5);
    expect(profile.passives.xianxueHitPct).toBeCloseTo(1.4 * 5, 6);
    expect(hero.physicalAtk).toBe(Math.round(802 * (1 + (2360 + 355) / 250)));
  });

  it('汲血之力：命中按伤害 26% 回 HP，双刀形态 53%；单次回复不超过最大 HP 的 2%', () => {
    const run = (doubleBlade: boolean, hp: number): number => {
      const { world, hero } = makeWorld(TAP_SLOTS, [TEST_TAP]);
      spawnDummy(world, 236);
      if (doubleBlade) world.applyBuff(hero, hero, BZ_BUFF.xuezhiKuangbao);
      hero.hp = hp;
      world.tryCast(hero.id, 0);
      finishCast(world, hero);
      return hero.hp;
    };
    const tapDamage = Math.round(0.01 * 8373 * (1 + 60 / 220));
    expect(tapDamage).toBe(107);
    expect(run(false, 15000)).toBe(15000 + Math.round(tapDamage * 0.26));
    expect(run(true, 15000)).toBe(15000 + Math.round(tapDamage * 0.53));
    // 叠加嗜血双刀固定吸血 +884 时触发单次上限 2% MaxHP（520）
    const capped = makeWorld(TAP_SLOTS, [TEST_TAP]);
    spawnDummy(capped.world, 236);
    capped.world.applyBuff(capped.hero, capped.hero, BZ_BUFF.xuezhiKuangbao);
    capped.world.applyBuff(capped.hero, capped.hero, BZ_BUFF.shixue);
    capped.hero.hp = 15000;
    capped.world.tryCast(capped.hero.id, 0);
    finishCast(capped.world, capped.hero);
    expect(capped.hero.hp).toBe(15000 + Math.round(26000 * 0.02));
    expect(capped.world.profileOf(capped.hero)?.stats.lifestealHealed).toBe(520);
  });

  it('暴走：力量 +758 进面板、移速 +20%；被击叠「暴走·怒气」每层 +98（最多 5，15s）', () => {
    const { world, hero } = makeWorld(slotsOf(BZ.baozou));
    expect(hero.physicalAtk).toBe(8373);
    const cast = world.tryCast(hero.id, 1);
    expect('rejected' in cast).toBe(false);
    expect(hero.mp).toBe(8000 - 50);
    finishCast(world, hero);
    expect(hero.buffs.has(BZ_BUFF.baozou)).toBe(true);
    expect(hero.physicalAtk).toBe(Math.round(802 * (1 + (2360 + 758) / 250)));
    const enemy = world.spawn({ kind: 'enemy', name: '哥布林', pos: { x: 160, y: 70 }, stats: { hp: 1000, maxHp: 1000 } });
    const poke = { damageType: 'true' as const, damageFlat: 10, hitstunTicks: 0, knockbackDistance: 0 };
    for (let i = 0; i < 7; i++) world.applyHit(enemy, hero, poke, null, NO_MODIFIERS, 0, 0, 1);
    expect(hero.buffs.stacksOf(BZ_BUFF.baozouRage)).toBe(5);
    drive(world, hero, 6);
    expect(hero.physicalAtk).toBe(12376);
  });

  it('血之狂暴（双刀）：重构规格取消每秒自然掉血；槽位切换为双刀变体且推进 5 分钟 HP 不掉', () => {
    const { world, hero } = makeWorld([BZ.basic1, BZ.xuezhiKuangbao, BZ.nuqi, BZ.shixue, null, null, null]);
    const cast = world.tryCast(hero.id, 1);
    expect('rejected' in cast).toBe(false);
    expect(hero.buffs.has(BZ_BUFF.xuezhiKuangbao)).toBe(true);
    finishCast(world, hero);
    expect(hero.skills?.slots[2]).toBe(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`);
    const hpAfterCast = hero.hp;
    drive(world, hero, 600);
    expect(hero.hp).toBe(hpAfterCast);
    expect(world.profileOf(hero)?.stats.hpDrained).toBe(0);
  });

  it('嗜血：对出血目标怒气 +15.2%；手动施放仍支持蓄力追加「嗜血（蓄力）」', () => {
    const charged = makeWorld([BZ.basic1, BZ.shixue, BZ.nuqi, null, null, null, null]);
    charged.world.tryCast(charged.hero.id, 1);
    drive(charged.world, charged.hero, 20, new Set(['skill1']));
    finishCast(charged.world, charged.hero, new Set(['skill1']));
    expect(charged.hero.buffs.has(BZ_BUFF.shixueCharged)).toBe(true);
    expect(charged.hero.hp).toBe(26000 - 3120 - 1300);

    const firstNuqiHit = (bleeding: boolean): number => {
      const { world, events, hero } = makeWorld([BZ.basic1, BZ.shixue, BZ.nuqi, null, null, null, null]);
      const dummy = spawnDummy(world, 200);
      if (bleeding) world.applyBuff(dummy, hero, BZ_BUFF.bleed);
      world.applyBuff(hero, hero, BZ_BUFF.shixue);
      const hits = collect<HitEvent>(events, 'combat:hit');
      world.tryCast(hero.id, 2);
      drive(world, hero, 20);
      // 比较首段命中：全技能命中后会自动挂流血，所以首段最真实反映「打未出血 vs 打已出血目标」的嗜血增幅
      return damagesOn(hits, dummy.id)[0] ?? 0;
    };
    const bleeding = firstNuqiHit(true);
    const calm = firstNuqiHit(false);
    expect(calm).toBeGreaterThan(0);
    const xianxue = (1 + (2360 + 71) / 250) / (1 + 2360 / 250);
    expect(bleeding / calm).toBeCloseTo(1.152 * xianxue, 1);
  });

  it('死亡抗拒：HP 高于 25% 时被拒；HP ≤ 25% 时可施放：回复 8292、获得 35s 减伤 37%', () => {
    const { world, hero } = makeWorld(slotsOf(BZ.siwangKangju));
    hero.hp = hero.maxHp * 0.5;
    const no = world.tryCast(hero.id, 1);
    expect('rejected' in no && no.rejected).toBe('state');
    hero.hp = hero.maxHp * 0.25;
    const ok = world.tryCast(hero.id, 1);
    expect('rejected' in ok).toBe(false);
    expect(hero.hp).toBe(6500 + 8292);
    expect(hero.buffs.has(BZ_BUFF.siwangKangju)).toBe(true);
    expect(hero.buffs.aggregate(world.buffs).defensePct).toBe(37);
  });

  it('血气旺盛：崩山击落地炸开血气附加流血（5s、每秒 1 跳低伤 10）', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.bengshan, BZ.basic1));
    const dummy = spawnDummy(world, 236);
    world.tryCast(hero.id, 1);
    finishCast(world, hero);
    expect(dummy.buffs.has(BZ_BUFF.bleed)).toBe(true);
    const dotEvents: { buffId: string; damage: number }[] = [];
    events.on('buff:tick', (event) => dotEvents.push(event));
    drive(world, hero, 180);
    expect(dotEvents.filter((event) => event.buffId === BZ_BUFF.bleed).map((event) => event.damage)).toEqual([10, 10, 10]);
  });

  it('tickUntil 辅助：血量降到 10% 以下时血气唤醒标记仍在', () => {
    const { world, hero } = makeWorld();
    hero.hp = hero.maxHp * 0.1;
    expect(tickUntil(world, hero, () => hero.buffs.has(BZ_BUFF.huanxing))).toBe(1);
    expect(world.profileOf(hero)?.passives.huanxingStr).toBeCloseTo(220 + (551 - 220) * 0.75, 6);
  });
});
