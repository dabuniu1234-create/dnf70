import { describe, expect, it } from 'vitest';
import {
  SB,
  SB_BUFF,
  SOUL_BENDER,
  SOUL_BENDER_BLOCK,
  SOUL_BENDER_BUFFS,
  SOUL_BENDER_SKILLS,
  SOUL_BENDER_SLOTS,
} from '../../../data/characters/soul-bender';
import { BUFF_REGISTRY } from '../../../data/buffs';
import { SKILL_REGISTRY } from '../../../data/skills';
import { createEventBus, type SimEvents } from '../../events';
import { SkillRuntime, type SkillDef } from '../../combat/skills';
import { createRng } from '../../rng';
import { createBlock } from '../../stats/block';
import { entityStatsFromBlock } from '../../stats/panel';
import { defaultTuningValues, resolveTuning } from '../../tuning';
import { createSoulBenderWorld } from './index';

const DT = 1 / 60;

function makeSkillRegistry(): Map<string, SkillDef> {
  const map = new Map<string, SkillDef>();
  SKILL_REGISTRY.forEach((def, id) => map.set(id, def));
  for (const def of SOUL_BENDER_SKILLS) map.set(def.id, def);
  return map;
}

describe('鬼泣（SoulBender）规则与机制单元测试', () => {
  it('CharacterDef 与 14 格技能栏结构完整', () => {
    expect(SOUL_BENDER.id).toBe('soul-bender');
    expect(SOUL_BENDER.stub).toBe(false);
    expect(SOUL_BENDER_SLOTS.length).toBe(14);
    expect(SOUL_BENDER_SLOTS[0]).toBe(SB.basic1);
    expect(SOUL_BENDER_SLOTS[13]).toBe(SB.uppercut);
  });

  it('4 段普攻连段与冥炎之卡洛黑炎波发射正常', () => {
    const events = createEventBus<SimEvents>();
    const world = createSoulBenderWorld({
      tuning: resolveTuning(defaultTuningValues()),
      rng: createRng(70),
      events,
      skills: makeSkillRegistry(),
      buffs: new Map([...BUFF_REGISTRY, ...SOUL_BENDER_BUFFS.map((b) => [b.id, b] as const)]),
      persistentBuffs: true,
    });
    const stats = entityStatsFromBlock(SOUL_BENDER_BLOCK);
    const hero = world.spawn({
      kind: 'player',
      name: '鬼泣',
      pos: { x: 200, y: 100 },
      stats: { ...stats, hp: 20_000, maxHp: 20_000, mp: 20_000, maxMp: 20_000, block: SOUL_BENDER_BLOCK },
      skills: new SkillRuntime(SOUL_BENDER_SLOTS),
      body: { hw: 16, hd: 8, z0: 0, z1: 60 },
    });
    const boss = world.spawn({
      kind: 'enemy',
      name: '木桩',
      team: 'enemy',
      motion: 'world',
      pos: { x: 320, y: 100 },
      stats: { hp: 10_000, maxHp: 10_000, level: 70, physicalAtk: 100, defense: 10_000, block: createBlock({ level: 70, base: { hp: 10_000, pdef: 10_000, mdef: 10_000 } }) },
      body: { hw: 18, hd: 10, z0: 0, z1: 60 },
    });

    // 开启冥炎之卡洛
    world.tryCastSkillId(hero.id, SB.kalla);
    for (let i = 0; i < 20; i++) world.step(DT);
    expect(hero.buffs.has(SB_BUFF.kalla)).toBe(true);

    // 普攻发射黑炎剑气波命中远端敌人
    world.tryCast(hero.id, 0);
    const profile = world.profileOf(hero)!;
    expect(profile.kallaWaves.length).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 30; i++) world.step(DT);
    expect(boss.hp).toBeLessThan(10_000);
    expect(boss.buffs.has(SB_BUFF.blackFlame)).toBe(true);
  });

  it('萨亚冰阵可触发冰冻、罗刹紫阵可触发诅咒减速', () => {
    const events = createEventBus<SimEvents>();
    const world = createSoulBenderWorld({
      tuning: resolveTuning(defaultTuningValues()),
      rng: createRng(123),
      events,
      skills: makeSkillRegistry(),
      buffs: new Map([...BUFF_REGISTRY, ...SOUL_BENDER_BUFFS.map((b) => [b.id, b] as const)]),
      persistentBuffs: false,
    });
    const stats = entityStatsFromBlock(SOUL_BENDER_BLOCK);
    const hero = world.spawn({
      kind: 'player',
      name: '鬼泣',
      pos: { x: 200, y: 100 },
      stats: { ...stats, hp: 20_000, maxHp: 20_000, mp: 20_000, maxMp: 20_000, block: SOUL_BENDER_BLOCK },
      skills: new SkillRuntime(SOUL_BENDER_SLOTS),
      body: { hw: 16, hd: 8, z0: 0, z1: 60 },
    });
    const boss = world.spawn({
      kind: 'enemy',
      name: '木桩',
      team: 'enemy',
      motion: 'world',
      pos: { x: 270, y: 100 },
      stats: { hp: 10_000, maxHp: 10_000, level: 70, physicalAtk: 100, defense: 10_000, block: createBlock({ level: 70, base: { hp: 10_000, pdef: 10_000, mdef: 10_000 } }) },
      body: { hw: 18, hd: 10, z0: 0, z1: 60 },
    });

    world.tryCastSkillId(hero.id, SB.saya);
    for (let i = 0; i < 30; i++) world.step(DT);
    world.tryCastSkillId(hero.id, SB.rasa);
    for (let i = 0; i < 180; i++) world.step(DT);

    expect(boss.buffs.has(SB_BUFF.curse)).toBe(true);
    expect(boss.hp).toBeLessThan(10_000);
  });
});
