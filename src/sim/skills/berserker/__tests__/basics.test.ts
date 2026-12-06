/**
 * 普攻连段 / 空中攻击 / 汲血之力追加固伤 / 武器精通 / 双刀槽位变体 / 移速调参。
 */

import { describe, expect, it } from 'vitest';
import { addLayers, defineLayer, withLayer } from '../../../stats/block';
import { computePanel } from '../../../stats/panel';
import { BERSERKER_BLOCK, BZ, BZ_BUFF, BZ_DOUBLE_BLADE_SUFFIX, berserkerPassiveValue } from '../../../../data/characters/berserker';
import { resolveTuning, defaultTuningValues } from '../../../tuning';
import type { SimEvents } from '../../../events';
import { TEST_TAP, collect, damagesOn, drive, finishCast, makeWorld, slotsOf, spawnDummy, type HitEvent } from './helpers';

describe('狂战士 · 普攻连段与武器精通', () => {
  it('普通攻击：X 在取消窗口内连按 → 四段依次接上并全部命中贴身木桩，第四段击退最远', () => {
    const { world, events, hero } = makeWorld();
    const dummy = spawnDummy(world, 232);
    const hits = collect<HitEvent>(events, 'combat:hit');
    const casts = collect<SimEvents['skill:cast']>(events, 'skill:cast');
    world.tryCast(hero.id, 0);
    let chains = 1;
    for (let i = 0; i < 150 && (world.casts.has(hero.id) || chains < 4); i++) {
      const cast = world.casts.get(hero.id);
      if (cast && chains < 4 && cast.frame >= (cast.def.frame.cancelFrom ?? Infinity)) {
        const next = world.tryCast(hero.id, 0);
        if (!('rejected' in next)) chains++;
      }
      drive(world, hero, 1);
    }
    expect(chains).toBe(4);
    expect(casts.filter((cast) => cast.id === hero.id).map((cast) => cast.skillId)).toEqual([BZ.basic1, BZ.basic2, BZ.basic3, BZ.basic4]);
    const damages = damagesOn(hits, dummy.id);
    expect(damages).toHaveLength(4);
    expect(damages[3]).toBeGreaterThan(damages[0] as number);
    expect(dummy.pos.x).toBeGreaterThan(232 + 80);
    expect(hero.mp).toBe(8000);
  });

  it('普通攻击：空中可用（airOk）；空中普攻的汲血之力固伤（×5.76）高于地面（×2.52）', () => {
    const ground = makeWorld();
    const groundDummy = spawnDummy(ground.world, 236);
    const groundHits = collect<HitEvent>(ground.events, 'combat:hit');
    ground.world.tryCast(ground.hero.id, 0);
    finishCast(ground.world, ground.hero);
    const air = makeWorld();
    const airDummy = spawnDummy(air.world, 236);
    const airHits = collect<HitEvent>(air.events, 'combat:hit');
    air.hero.onGround = false;
    air.hero.pos.z = 40;
    const cast = air.world.tryCast(air.hero.id, 0);
    expect('rejected' in cast).toBe(false);
    finishCast(air.world, air.hero);
    const groundDamage = damagesOn(groundHits, groundDummy.id)[0] as number;
    const airDamage = damagesOn(airHits, airDummy.id)[0] as number;
    expect(groundDamage).toBeGreaterThan(0);
    expect(airDamage / groundDamage).toBeGreaterThan(1.8);
    expect(airDamage / groundDamage).toBeLessThan(2.2);
  });

  it('汲血之力：非普攻 / 非崩山击的技能不追加固伤；关掉被动后普攻只剩百分比', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.basic1, TEST_TAP.id), [TEST_TAP]);
    spawnDummy(world);
    const hits = collect<HitEvent>(events, 'combat:hit');
    world.tryCast(hero.id, 0); // 槽 0 = 测试轻击（1%）
    finishCast(world, hero);
    const tap = damagesOn(hits.filter((hit) => hit.skillId === TEST_TAP.id), (world.entities.find((entity) => entity.kind === 'dummy') as { id: number }).id)[0] as number;
    expect(tap).toBe(Math.round(0.01 * 8373 * (1 + 60 / 220)));
    // 去掉汲血之力 → 普攻一式只剩 120%
    const profile = world.profileOf(hero)!;
    (profile.learned as Set<string>).delete(BZ.jixueZhili);
    hero.skills?.setSlot(1, BZ.basic1);
    const before = hits.length;
    world.tryCast(hero.id, 1);
    finishCast(world, hero);
    const basic = hits.slice(before).find((hit) => hit.skillId === BZ.basic1)?.damage as number;
    expect(basic).toBe(Math.round(1.2 * 8373 * (1 + 60 / 220)));
  });

  it('武器精通（巨剑精通 +18% ※）与重甲专精（力量 +60 ※）进面板：去掉精通后面板物攻 8373 → 7099', () => {
    const panel = computePanel(BERSERKER_BLOCK);
    expect(panel.str).toBe(2300 + berserkerPassiveValue(BZ.zhongjia, 'str'));
    expect(panel.physicalAtk).toBe(8373);
    const noMastery = computePanel(withLayer(BERSERKER_BLOCK, 'buff', addLayers(BERSERKER_BLOCK.buff, defineLayer({ masteryPct: -18, str: -60 }))));
    expect(noMastery.str).toBe(2300);
    expect(noMastery.physicalAtk).toBe(Math.round(680 * (1 + 2300 / 250)));
    expect(noMastery.weaponPhysicalAtk).toBe(680);
  });

  it('双刀（血之狂暴）形态：槽位换成变体、冷却剩余带过去；形态结束后换回', () => {
    const { world, hero } = makeWorld();
    hero.skills?.startCooldown(BZ.nuqi, 600);
    world.applyBuff(hero, hero, BZ_BUFF.xuezhiKuangbao);
    drive(world, hero, 1);
    expect(hero.skills?.slots[3]).toBe(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`);
    // 换过去的那一步冷却已走过 1 tick
    expect(hero.skills?.remaining(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`)).toBe(599);
    // startCooldown 取较大值：300 不会覆盖 599；换回去的那一步冷却已走过 1 tick → 598
    hero.skills?.startCooldown(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`, 300);
    hero.buffs.remove(BZ_BUFF.xuezhiKuangbao);
    drive(world, hero, 1);
    expect(hero.skills?.slots[3]).toBe(BZ.nuqi);
    expect(hero.skills?.remaining(BZ.nuqi)).toBe(598);
  });

  it('移速调参：暴走 +20% → moveSpeed 384；叠加血气唤醒（HP 20% → +8.5%）→ 411.2', () => {
    const { world, hero } = makeWorld();
    const base = resolveTuning(defaultTuningValues());
    expect(world.tuningFor(hero, base).moveSpeed).toBe(320);
    world.applyBuff(hero, hero, BZ_BUFF.baozou);
    drive(world, hero, 1);
    expect(world.tuningFor(hero, base).moveSpeed).toBe(384);
    hero.hp = hero.maxHp * 0.2;
    drive(world, hero, 1);
    expect(world.tuningFor(hero, base).moveSpeed).toBeCloseTo(320 * 1.285, 5);
  });
});
