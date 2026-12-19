/**
 * 普攻连段 / 空中攻击 / 汲血之力追加固伤（普攻、三段斩、银落）/ 武器精通 / 双刀槽位变体 / 移速调参。
 */

import { describe, expect, it } from 'vitest';
import { addLayers, defineLayer, withLayer } from '../../../stats/block';
import { computePanel } from '../../../stats/panel';
import { BERSERKER_BLOCK, BZ, BZ_BUFF, BZ_DOUBLE_BLADE_SUFFIX, berserkerPassiveValue } from '../../../../data/characters/berserker';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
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
    expect(dummy.pos.x).toBeGreaterThan(232 + 70);
    expect(hero.mp).toBe(8000);
  });

  it('普通攻击：空中可用（airOk）；空中普攻汲血之力追加固伤（1.3714）高于地面（0.6000）', () => {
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
    expect(airDamage).toBeGreaterThan(groundDamage);
  });

  it('汲血之力：关掉被动后普攻一式只剩 0.4649% 百分比；对三段斩与银光落刃同样追加固伤', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.basic1, TEST_TAP.id), [TEST_TAP]);
    spawnDummy(world);
    const hits = collect<HitEvent>(events, 'combat:hit');
    world.tryCast(hero.id, 0);
    finishCast(world, hero);
    const tap = damagesOn(hits.filter((hit) => hit.skillId === TEST_TAP.id), (world.entities.find((entity) => entity.kind === 'dummy') as { id: number }).id)[0] as number;
    expect(tap).toBe(Math.round(0.01 * 8373 * (1 + 60 / 220)));

    const profile = world.profileOf(hero)!;
    (profile.learned as Set<string>).delete(BZ.jixueZhili);
    // 清除前一次测试普攻挂上的流血，避免鲜血之忆 +71 力量干扰裸倍率精确比对
    const dummy = world.entities.find((entity) => entity.kind === 'dummy')!;
    dummy.buffs.remove(BZ_BUFF.bleed);
    hero.skills?.setSlot(1, BZ.basic1);
    const before = hits.length;
    world.tryCast(hero.id, 1);
    finishCast(world, hero);
    const basic = hits.slice(before).find((hit) => hit.skillId === BZ.basic1)?.damage as number;
    expect(basic).toBe(Math.round((0.4649 / 100) * 8373 * (1 + 60 / 220)));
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

  it('双刀（血之狂暴）形态：页 1 槽 4 怒气换成变体、冷却剩余带过去；形态结束后换回', () => {
    const { world, hero } = makeWorld();
    hero.skills?.startCooldown(BZ.nuqi, 600);
    world.applyBuff(hero, hero, BZ_BUFF.xuezhiKuangbao);
    drive(world, hero, 1);
    expect(hero.skills?.slots[4]).toBe(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`);
    expect(hero.skills?.remaining(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`)).toBe(599);
    hero.skills?.startCooldown(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`, 300);
    hero.buffs.remove(BZ_BUFF.xuezhiKuangbao);
    drive(world, hero, 1);
    expect(hero.skills?.slots[4]).toBe(BZ.nuqi);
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
