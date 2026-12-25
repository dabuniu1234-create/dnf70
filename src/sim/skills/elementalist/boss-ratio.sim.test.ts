import { describe, expect, it } from 'vitest';
import {
  EL,
  ELEMENTALIST_BLOCK,
  ELEMENTALIST_BUFFS,
  ELEMENTALIST_SKILLS,
  ELEMENTALIST_SLOTS,
} from '../../../data/characters/elementalist';
import { BUFF_REGISTRY } from '../../../data/buffs';
import { SKILL_REGISTRY } from '../../../data/skills';
import type { CombatEntity } from '../../core/entity';
import { createEventBus, type SimEvents } from '../../events';
import { SkillRuntime, type SkillDef } from '../../combat/skills';
import { createRng } from '../../rng';
import { createBlock } from '../../stats/block';
import { entityStatsFromBlock } from '../../stats/panel';
import { defaultTuningValues, resolveTuning } from '../../tuning';
import { activeRunesOf, createElementalistWorld } from './index';

const DT = 1 / 60;
const BOSS_HP = 10_000;
const BOSS_DEF = 20_000;

function makeSkillMap(): ReadonlyMap<string, SkillDef> {
  const m = new Map<string, SkillDef>(SKILL_REGISTRY);
  for (const s of ELEMENTALIST_SKILLS) m.set(s.id, s);
  return m;
}

function makeNoCritBlock() {
  return {
    ...ELEMENTALIST_BLOCK,
    base: { ...ELEMENTALIST_BLOCK.base, pcrit: 0, mcrit: 0 },
    equipment: { ...ELEMENTALIST_BLOCK.equipment, pcrit: 0, mcrit: 0 },
    buff: { ...ELEMENTALIST_BLOCK.buff, pcrit: 0, mcrit: 0 },
  };
}

function setupWorld(opts: { persistentBuffs?: boolean; enemyX?: number; enemyY?: number } = {}) {
  const events = createEventBus<SimEvents>();
  const world = createElementalistWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(70),
    events,
    skills: makeSkillMap(),
    buffs: [...BUFF_REGISTRY.values(), ...ELEMENTALIST_BUFFS],
    persistentBuffs: opts.persistentBuffs ?? false,
  });
  const block = makeNoCritBlock();
  const stats = entityStatsFromBlock(block);
  const hero = world.spawn({
    kind: 'player',
    name: '元素圣灵',
    pos: { x: 200, y: 100 },
    stats: { ...stats, hp: 20_000, maxHp: 20_000, mp: 20_000, maxMp: 20_000, block },
    skills: new SkillRuntime(ELEMENTALIST_SLOTS),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
  const bossBlock = createBlock({ level: 70, base: { hp: BOSS_HP, pdef: BOSS_DEF, mdef: BOSS_DEF } });
  const boss = world.spawn({
    kind: 'enemy',
    name: '70级测试领主',
    team: 'enemy',
    motion: 'world',
    facing: -1,
    pos: { x: opts.enemyX ?? 380, y: opts.enemyY ?? 100 },
    stats: { hp: BOSS_HP, maxHp: BOSS_HP, level: 70, physicalAtk: 100, defense: BOSS_DEF, block: bossBlock },
    body: { hw: 18, hd: 10, z0: 0, z1: 60 },
  });
  return { world, hero, boss, events };
}

function stepFrames(world: ReturnType<typeof createElementalistWorld>, n: number) {
  for (let i = 0; i < n; i++) world.step(DT);
}

function resetBoss(boss: CombatEntity, x = 380, y = 100) {
  boss.hp = BOSS_HP;
  boss.pos.x = x;
  boss.pos.y = y;
  boss.pos.z = 0;
  boss.vel.x = 0;
  boss.vel.y = 0;
  boss.vel.z = 0;
  boss.onGround = true;
  boss.state = 'idle';
  boss.hitstunTicks = 0;
  boss.knockdownTicks = 0;
  boss.invulnerableTicks = 0;
  boss.buffs.clear();
}

describe('元素师（元素圣灵）Boss 10,000 血 40% 定标', () => {
  it('全套 11 技能 + 4 段法球普攻 ≈ 40.0%（38%~42%）', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: false });

    const measure = (fn: () => void, ticks = 180, enemyX = 380): number => {
      hero.pos.x = 200;
      hero.pos.y = 100;
      hero.facing = 1;
      hero.mp = 20_000;
      hero.buffs.clear();
      for (const s of ELEMENTALIST_SLOTS) if (s) hero.skills?.clearCooldown(s);
      resetBoss(boss, enemyX, 100);
      fn();
      stepFrames(world, ticks);
      return BOSS_HP - boss.hp;
    };

    const dmgBasic = measure(() => {
      world.tryCast(hero.id, 0);
      stepFrames(world, 7);
      world.tryCast(hero.id, 0);
      stepFrames(world, 7);
      world.tryCast(hero.id, 0);
      stepFrames(world, 7);
      world.tryCast(hero.id, 0);
    }, 60, 320);

    const dmgLantern = measure(() => { world.tryCastSkillId(hero.id, EL.jackOLantern); }, 80, 360);
    const dmgFrosty = measure(() => { world.tryCastSkillId(hero.id, EL.frostyHead); }, 90, 340);
    const dmgPluto = measure(() => { world.tryCastSkillId(hero.id, EL.pluto); }, 70, 360);
    const dmgSunBurst = measure(() => { world.tryCastSkillId(hero.id, EL.sunBurst); }, 80, 360);
    const dmgFlameStrike = measure(() => { world.tryCastSkillId(hero.id, EL.flameStrike); }, 50, 370);
    const dmgThunderVortex = measure(() => { world.tryCastSkillId(hero.id, EL.thunderVortex); }, 60, 290);
    const dmgHalloween = measure(() => { world.tryCastSkillId(hero.id, EL.halloweenBuster); }, 80, 420);
    const dmgArcticFeast = measure(() => { world.tryCastSkillId(hero.id, EL.arcticFeast); }, 110, 420);
    const dmgBlackHole = measure(() => { world.tryCastSkillId(hero.id, EL.blackHole); }, 110, 420);
    const dmgAstralStorm = measure(() => { world.tryCastSkillId(hero.id, EL.astralStorm); }, 150, 440);
    const dmgSixthElement = measure(() => { world.tryCastSkillId(hero.id, EL.sixthElement); }, 190, 400);

    const total =
      dmgBasic +
      dmgLantern +
      dmgFrosty +
      dmgPluto +
      dmgSunBurst +
      dmgFlameStrike +
      dmgThunderVortex +
      dmgHalloween +
      dmgArcticFeast +
      dmgBlackHole +
      dmgAstralStorm +
      dmgSixthElement;

    const ratio = total / BOSS_HP;
    expect(dmgBasic).toBeGreaterThan(150);
    expect(dmgLantern).toBeGreaterThan(120);
    expect(dmgFrosty).toBeGreaterThan(120);
    expect(dmgPluto).toBeGreaterThan(120);
    expect(dmgSunBurst).toBeGreaterThan(120);
    expect(dmgFlameStrike).toBeGreaterThan(220);
    expect(dmgThunderVortex).toBeGreaterThan(240);
    expect(dmgHalloween).toBeGreaterThan(350);
    expect(dmgArcticFeast).toBeGreaterThan(350);
    expect(dmgBlackHole).toBeGreaterThan(350);
    expect(dmgAstralStorm).toBeGreaterThan(380);
    expect(dmgSixthElement).toBeGreaterThan(380);
    expect(ratio).toBeGreaterThanOrEqual(0.38);
    expect(ratio).toBeLessThanOrEqual(0.42);
  });

  it('元素点燃四符文全亮时触发四元素共振增伤', () => {
    const { world, hero } = setupWorld({ persistentBuffs: true });
    expect(activeRunesOf(hero).count).toBe(0);

    world.tryCastSkillId(hero.id, EL.jackOLantern);
    stepFrames(world, 30);
    world.tryCastSkillId(hero.id, EL.frostyHead);
    stepFrames(world, 30);
    world.tryCastSkillId(hero.id, EL.sunBurst);
    stepFrames(world, 30);
    world.tryCastSkillId(hero.id, EL.pluto);
    stepFrames(world, 30);

    const runes = activeRunesOf(hero);
    expect(runes.fire).toBe(true);
    expect(runes.ice).toBe(true);
    expect(runes.light).toBe(true);
    expect(runes.dark).toBe(true);
    expect(runes.count).toBe(4);
  });
});
