import { describe, expect, it } from 'vitest';
import {
  LN,
  LN_BUFF,
  LAUNCHER_BLOCK,
  LAUNCHER_BUFFS,
  LAUNCHER_NUMBERS,
  LAUNCHER_SKILLS,
  LAUNCHER_SLOTS,
} from '../../../data/characters/launcher';
import { BUFF_REGISTRY } from '../../../data/buffs';
import { createEventBus, type SimEvents } from '../../events';
import { SkillRuntime, type SkillDef } from '../../combat/skills';
import { createRng } from '../../rng';
import { createBlock } from '../../stats/block';
import { entityStatsFromBlock } from '../../stats/panel';
import { defaultTuningValues, resolveTuning } from '../../tuning';
import { createLauncherWorld } from './index';

const DT = 1 / 60;

function setupWorld(enemyX = 420) {
  const events = createEventBus<SimEvents>();
  const skills = new Map<string, SkillDef>(LAUNCHER_SKILLS.map((s) => [s.id, s]));
  const buffs = new Map([...BUFF_REGISTRY.entries(), ...LAUNCHER_BUFFS.map((b) => [b.id, b] as const)]);
  const world = createLauncherWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(17),
    events,
    skills,
    buffs,
    persistentBuffs: true,
  });
  const stats = entityStatsFromBlock(LAUNCHER_BLOCK);
  const hero = world.spawn({
    kind: 'player',
    name: '枪炮师',
    pos: { x: 200, y: 100 },
    stats: { ...stats, hp: 20_000, maxHp: 20_000, mp: 20_000, maxMp: 20_000, block: LAUNCHER_BLOCK },
    skills: new SkillRuntime(LAUNCHER_SLOTS),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
  const bossBlock = createBlock({ level: 70, base: { hp: 50_000, pdef: 20_000, mdef: 20_000 } });
  const enemy = world.spawn({
    kind: 'enemy',
    name: '标靶',
    team: 'enemy',
    motion: 'world',
    facing: -1,
    pos: { x: enemyX, y: 100 },
    stats: { hp: 50_000, maxHp: 50_000, level: 70, physicalAtk: 100, defense: 20_000, block: bossBlock },
    body: { hw: 18, hd: 10, z0: 0, z1: 60 },
  });
  return { world, hero, enemy };
}

describe('枪炮师核心机制规则测试', () => {
  it('X-1 压缩量子炮在爆破前会将远处敌人吸附拉向压缩核心', () => {
    const { world, hero, enemy } = setupWorld(620);
    const startX = enemy.pos.x;
    world.tryCastSkillId(hero.id, LN.x1Quantum);
    for (let i = 0; i < 40; i++) world.step(DT);
    // 吸附核心在 x = 200 + 260 = 460，敌人应向 460 移动
    expect(enemy.pos.x).toBeLessThan(startX - 40);
  });

  it('蓄电激光炮长按蓄力伤害高于点按瞬发，且贯穿 0.9 屏', () => {
    const { world: w1, hero: h1, enemy: e1 } = setupWorld(900);
    w1.tryCast(h1.id, 5);
    for (let i = 0; i < 30; i++) w1.step(DT);
    const instantDmg = 50_000 - e1.hp;

    const { world: w2, hero: h2, enemy: e2 } = setupWorld(900);
    const held = new Set<'skill5'>(['skill5']);
    w2.tryCast(h2.id, 5);
    for (let i = 0; i < LAUNCHER_NUMBERS.laser.chargeMaxTicks; i++) w2.step(DT, held);
    for (let i = 0; i < 30; i++) w2.step(DT);
    const chargedDmg = 50_000 - e2.hp;

    expect(instantDmg).toBeGreaterThan(0);
    expect(chargedDmg).toBeGreaterThan(instantDmg);
  });

  it('反坦克炮命中后贴附目标并延迟引爆，喷火器附加灼伤、量子爆弹附加感电', () => {
    const { world, hero, enemy } = setupWorld(360);
    world.tryCastSkillId(hero.id, LN.antiTank);
    for (let i = 0; i < 15; i++) world.step(DT);
    const afterImpactHp = enemy.hp;
    expect(afterImpactHp).toBeLessThan(50_000);
    for (let i = 0; i < 25; i++) world.step(DT);
    expect(enemy.hp).toBeLessThan(afterImpactHp);

    // 等待反坦克炮收招彻底结束再释放喷火器
    for (let i = 0; i < 10; i++) world.step(DT);
    world.tryCastSkillId(hero.id, LN.flamethrower);
    for (let i = 0; i < 25; i++) world.step(DT);
    expect(enemy.buffs.has(LN_BUFF.burn)).toBe(true);

    for (let i = 0; i < 20; i++) world.step(DT);
    world.tryCastSkillId(hero.id, LN.quantum);
    for (let i = 0; i < 45; i++) world.step(DT);
    expect(enemy.buffs.has(LN_BUFF.shock)).toBe(true);
  });
});
