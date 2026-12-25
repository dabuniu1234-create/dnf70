import { describe, expect, it } from 'vitest';
import {
  EL,
  EL_BUFF,
  ELEMENTALIST_BLOCK,
  ELEMENTALIST_BUFFS,
  ELEMENTALIST_SKILLS,
  ELEMENTALIST_SLOTS,
} from '../../../data/characters/elementalist';
import { BUFF_REGISTRY } from '../../../data/buffs';
import { SKILL_REGISTRY } from '../../../data/skills';
import { createEventBus, type SimEvents } from '../../events';
import { SkillRuntime, type SkillDef } from '../../combat/skills';
import { createRng } from '../../rng';
import { createBlock } from '../../stats/block';
import { entityStatsFromBlock } from '../../stats/panel';
import { defaultTuningValues, resolveTuning } from '../../tuning';
import { createElementalistWorld, elementalistCooldownScaleOf } from './index';

const DT = 1 / 60;

function makeSkillMap(): ReadonlyMap<string, SkillDef> {
  const m = new Map<string, SkillDef>(SKILL_REGISTRY);
  for (const s of ELEMENTALIST_SKILLS) m.set(s.id, s);
  return m;
}

describe('元素师核心机制测试', () => {
  it('进图常驻元素点燃/魔法秀/魔法护盾，且魔法秀缩短 20% 冷却', () => {
    const events = createEventBus<SimEvents>();
    const world = createElementalistWorld({
      tuning: resolveTuning(defaultTuningValues()),
      rng: createRng(70),
      events,
      skills: makeSkillMap(),
      buffs: [...BUFF_REGISTRY.values(), ...ELEMENTALIST_BUFFS],
      persistentBuffs: true,
    });
    const stats = entityStatsFromBlock(ELEMENTALIST_BLOCK);
    const hero = world.spawn({
      kind: 'player',
      name: '元素圣灵',
      pos: { x: 200, y: 100 },
      stats: { ...stats, hp: 20_000, maxHp: 20_000, mp: 20_000, maxMp: 20_000, block: ELEMENTALIST_BLOCK },
      skills: new SkillRuntime(ELEMENTALIST_SLOTS),
      body: { hw: 16, hd: 8, z0: 0, z1: 60 },
    });

    expect(hero.buffs.has(EL_BUFF.elementalBurn)).toBe(true);
    expect(hero.buffs.has(EL_BUFF.magicFestival)).toBe(true);
    expect(hero.buffs.has(EL_BUFF.shield)).toBe(true);
    expect(elementalistCooldownScaleOf(hero)).toBeCloseTo(0.8, 2);

    world.tryCastSkillId(hero.id, EL.flameStrike);
    const baseCd = makeSkillMap().get(EL.flameStrike)!.cooldownTicks;
    expect(hero.skills!.remaining(EL.flameStrike)).toBe(Math.round(baseCd * 0.8));
  });

  it('湮灭黑洞能将远处敌人吸附拉向黑洞中心并引爆', () => {
    const events = createEventBus<SimEvents>();
    const world = createElementalistWorld({
      tuning: resolveTuning(defaultTuningValues()),
      rng: createRng(70),
      events,
      skills: makeSkillMap(),
      buffs: [...BUFF_REGISTRY.values(), ...ELEMENTALIST_BUFFS],
      persistentBuffs: false,
    });
    const stats = entityStatsFromBlock(ELEMENTALIST_BLOCK);
    const hero = world.spawn({
      kind: 'player',
      name: '元素圣灵',
      pos: { x: 200, y: 100 },
      stats: { ...stats, hp: 20_000, maxHp: 20_000, mp: 20_000, maxMp: 20_000, block: ELEMENTALIST_BLOCK },
      skills: new SkillRuntime(ELEMENTALIST_SLOTS),
      body: { hw: 16, hd: 8, z0: 0, z1: 60 },
    });
    const enemyBlock = createBlock({ level: 70, base: { hp: 10_000, pdef: 20_000, mdef: 20_000 } });
    const enemy = world.spawn({
      kind: 'enemy',
      name: '木桩',
      team: 'enemy',
      motion: 'world',
      facing: -1,
      pos: { x: 640, y: 140 }, // 距黑洞中心 (440, 100) 约 200px
      stats: { hp: 10_000, maxHp: 10_000, level: 70, physicalAtk: 100, defense: 20_000, block: enemyBlock },
      body: { hw: 18, hd: 10, z0: 0, z1: 60 },
    });

    const startDist = Math.hypot(enemy.pos.x - 440, enemy.pos.y - 100);
    world.tryCastSkillId(hero.id, EL.blackHole);
    for (let i = 0; i < 60; i++) world.step(DT);
    const midDist = Math.hypot(enemy.pos.x - 440, enemy.pos.y - 100);
    expect(midDist).toBeLessThan(startDist * 0.5);

    for (let i = 0; i < 40; i++) world.step(DT);
    expect(enemy.hp).toBeLessThan(10_000);
    expect(world.drainFxEvents(hero).some((e) => e.kind === 'black_hole_explode')).toBe(true);
  });
});
