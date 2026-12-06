import { it } from 'vitest';
import { BERSERKER_BLOCK, BZ, BZ_BUFF } from '../../../../data/characters/berserker';
import { collect, damagesOn, drive, finishCast, makeWorld, slotsOf, spawnDummy, type HitEvent } from './helpers';

it('debug 2', () => {
  // 魔狱血刹 → 普攻附加特殊出血
  {
    const { world, events, hero } = makeWorld(slotsOf(BZ.moyuXuesha, BZ.basic1));
    const dummy = spawnDummy(world, 236);
    const hits = collect<HitEvent>(events, 'combat:hit');
    world.tryCast(hero.id, 1);
    finishCast(world, hero, undefined, 400);
    console.log('moyu hits', hits.length, 'dummy', dummy.pos.x, dummy.state, 'inv', dummy.invulnerableTicks, 'hero', hero.pos.x, hero.state, 'canAct', hero.state);
    const before = hits.length;
    const cast = world.tryCast(hero.id, 0);
    console.log('basic cast rejected?', 'rejected' in cast ? cast.rejected : 'ok');
    finishCast(world, hero);
    console.log('basic hits', hits.length - before, hits.slice(before).map((h) => `${h.skillId}:${h.damage}`), 'moyu buff', hero.buffs.has(BZ_BUFF.moyuXuesha), 'special', dummy.buffs.has(BZ_BUFF.bleedSpecial), 'dummyState', dummy.state);
  }
  // 血气爆发 long
  {
    const { world, events, hero } = makeWorld(slotsOf(BZ.xueqiBaofa, BZ.basic1));
    const dummy = spawnDummy(world, 236);
    world.applyBuff(hero, hero, BZ_BUFF.shixue);
    const hits = collect<HitEvent>(events, 'combat:hit');
    world.tryCast(hero.id, 1);
    const used = finishCast(world, hero);
    drive(world, hero, 330);
    console.log('xueqi long used', used, 'ticks', hits.map((h) => h.tick).join(','), 'areas', world.areas.length, 'dummyState', dummy.state);
  }
  // 浴血之怒 bleeding
  {
    const w = makeWorld(slotsOf(BZ.yuxueZhinu, BZ.basic1));
    const target = spawnDummy(w.world, 600);
    w.world.applyBuff(target, w.hero, BZ_BUFF.bleed);
    w.hero.hp = w.hero.maxHp;
    const list = collect<HitEvent>(w.events, 'combat:hit');
    w.world.tryCast(w.hero.id, 1);
    drive(w.world, w.hero, 12);
    console.log('yuxue profile', w.world.profileOf(w.hero)?.passives, 'hp', w.hero.hp, 'dmg', damagesOn(list, target.id));
    console.log('panel bleeding', w.world.profileOf(w.hero) && (await0(w)));
  }
  function await0(w: ReturnType<typeof makeWorld>) {
    return w.world.profileOf(w.hero)!.passives.xianxueStr;
  }
  void BERSERKER_BLOCK;
});
