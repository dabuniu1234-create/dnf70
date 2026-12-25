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
import type { CombatEntity } from '../../core/entity';
import { createEventBus, type SimEvents } from '../../events';
import { SkillRuntime, type SkillDef } from '../../combat/skills';
import { createRng } from '../../rng';
import { createBlock } from '../../stats/block';
import { entityStatsFromBlock } from '../../stats/panel';
import { defaultTuningValues, resolveTuning } from '../../tuning';
import { createLauncherWorld } from './index';

const DT = 1 / 60;
const BOSS_HP = 10_000;
const BOSS_DEF = 20_000;

function makeNoCritBlock() {
  return {
    ...LAUNCHER_BLOCK,
    base: { ...LAUNCHER_BLOCK.base, pcrit: 0, mcrit: 0 },
    equipment: { ...LAUNCHER_BLOCK.equipment, pcrit: 0, mcrit: 0 },
    buff: { ...LAUNCHER_BLOCK.buff, pcrit: 0, mcrit: 0 },
  };
}

function buildLauncherSkillMap(): Map<string, SkillDef> {
  const m = new Map<string, SkillDef>();
  for (const s of LAUNCHER_SKILLS) m.set(s.id, s);
  return m;
}

function setupWorld(opts: { persistentBuffs?: boolean; enemyX?: number; enemyY?: number } = {}) {
  const events = createEventBus<SimEvents>();
  const world = createLauncherWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(70),
    events,
    skills: buildLauncherSkillMap(),
    buffs: new Map([...BUFF_REGISTRY.entries(), ...LAUNCHER_BUFFS.map((b) => [b.id, b] as const)]),
    persistentBuffs: opts.persistentBuffs ?? false,
  });
  const block = makeNoCritBlock();
  const stats = entityStatsFromBlock(block);
  const hero = world.spawn({
    kind: 'player',
    name: '毁灭者',
    pos: { x: 200, y: 100 },
    stats: { ...stats, hp: 20_000, maxHp: 20_000, mp: 20_000, maxMp: 20_000, block },
    skills: new SkillRuntime(LAUNCHER_SLOTS),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
  const bossBlock = createBlock({ level: 70, base: { hp: BOSS_HP, pdef: BOSS_DEF, mdef: BOSS_DEF } });
  const boss = world.spawn({
    kind: 'enemy',
    name: '70级测试领主',
    team: 'enemy',
    motion: 'world',
    facing: -1,
    pos: { x: opts.enemyX ?? 340, y: opts.enemyY ?? 100 },
    stats: { hp: BOSS_HP, maxHp: BOSS_HP, level: 70, physicalAtk: 100, defense: BOSS_DEF, block: bossBlock },
    body: { hw: 18, hd: 10, z0: 0, z1: 60 },
  });
  return { world, hero, boss, events };
}

function stepFrames(world: ReturnType<typeof createLauncherWorld>, n: number, held?: Set<'skill5'>) {
  for (let i = 0; i < n; i++) world.step(DT, held);
}

function resetBoss(boss: CombatEntity, x = 340, y = 100) {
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

describe('枪炮师（毁灭者）Boss 10,000 血 40% 定标', () => {
  it('13 项核心输出全套 ≈ 40.0%（38%~42%）', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: false });
    const measure = (fn: () => void, ticks = 120, enemyX = 340): number => {
      hero.pos.x = 200;
      hero.pos.y = 100;
      hero.facing = 1;
      hero.mp = 20_000;
      hero.buffs.clear();
      hero.skills = new SkillRuntime(LAUNCHER_SLOTS);
      resetBoss(boss, enemyX, 100);
      fn();
      stepFrames(world, ticks);
      return BOSS_HP - boss.hp;
    };

    const dmgBasic = measure(() => {
      world.tryCast(hero.id, 0);
      stepFrames(world, 7);
      world.tryCast(hero.id, 0);
      stepFrames(world, 8);
      world.tryCast(hero.id, 0);
    }, 60, 260);

    const dmgBbq = measure(() => {
      world.tryCastSkillId(hero.id, LN.bbq);
    }, 60, 250);

    const dmgAntiTank = measure(() => {
      world.tryCastSkillId(hero.id, LN.antiTank);
    }, 70, 340);

    const dmgGatling = measure(() => {
      world.tryCastSkillId(hero.id, LN.gatling);
    }, 80, 340);

    const dmgFlamethrower = measure(() => {
      world.tryCastSkillId(hero.id, LN.flamethrower);
    }, 70, 320);

    const dmgLaser = measure(() => {
      const held = new Set<'skill5'>(['skill5']);
      world.tryCast(hero.id, 5);
      stepFrames(world, LAUNCHER_NUMBERS.laser.chargeMaxTicks, held);
    }, 60, 460);

    const dmgFocusedFlame = measure(() => {
      world.tryCastSkillId(hero.id, LN.focusedFlame);
    }, 80, 380);

    const dmgGrenade = measure(() => {
      world.tryCastSkillId(hero.id, LN.grenade);
    }, 80, 420);

    const dmgStinger = measure(() => {
      world.tryCastSkillId(hero.id, LN.stinger);
    }, 80, 480);

    const dmgQuantum = measure(() => {
      world.tryCastSkillId(hero.id, LN.quantum);
    }, 70, 480);

    const dmgX1 = measure(() => {
      world.tryCastSkillId(hero.id, LN.x1Quantum);
    }, 90, 460);

    const dmgSatellite = measure(() => {
      world.tryCastSkillId(hero.id, LN.satelliteBeam);
    }, 210, 440);

    const dmgBuster = measure(() => {
      world.tryCastSkillId(hero.id, LN.busterBeam);
    }, 150, 480);

    const total =
      dmgBasic +
      dmgBbq +
      dmgAntiTank +
      dmgGatling +
      dmgFlamethrower +
      dmgLaser +
      dmgFocusedFlame +
      dmgGrenade +
      dmgStinger +
      dmgQuantum +
      dmgX1 +
      dmgSatellite +
      dmgBuster;

    const ratio = total / BOSS_HP;
    // eslint-disable-next-line no-console
    console.log('[launcher boss-ratio]', {
      dmgBasic,
      dmgBbq,
      dmgAntiTank,
      dmgGatling,
      dmgFlamethrower,
      dmgLaser,
      dmgFocusedFlame,
      dmgGrenade,
      dmgStinger,
      dmgQuantum,
      dmgX1,
      dmgSatellite,
      dmgBuster,
      total,
      ratio: `${(ratio * 100).toFixed(2)}%`,
    });

    expect(dmgBasic).toBeGreaterThan(0);
    expect(dmgAntiTank).toBeGreaterThan(0);
    expect(dmgGatling).toBeGreaterThan(0);
    expect(dmgFlamethrower).toBeGreaterThan(0);
    expect(dmgLaser).toBeGreaterThan(0);
    expect(dmgFocusedFlame).toBeGreaterThan(0);
    expect(dmgGrenade).toBeGreaterThan(0);
    expect(dmgStinger).toBeGreaterThan(0);
    expect(dmgQuantum).toBeGreaterThan(0);
    expect(dmgX1).toBeGreaterThan(0);
    expect(dmgSatellite).toBeGreaterThan(0);
    expect(dmgBuster).toBeGreaterThan(0);
    expect(ratio).toBeGreaterThanOrEqual(0.38);
    expect(ratio).toBeLessThanOrEqual(0.42);
  });

  it('常驻 Buff（潜能爆发/重火器精通/卫星定位/重火器奥义）在 persistentBuffs=true 时自动生效', () => {
    const { hero } = setupWorld({ persistentBuffs: true });
    expect(hero.buffs.has(LN_BUFF.miracleVision)).toBe(true);
    expect(hero.buffs.has(LN_BUFF.heavyMastery)).toBe(true);
    expect(hero.buffs.has(LN_BUFF.satelliteLock)).toBe(true);
    expect(hero.buffs.has(LN_BUFF.focusedFire)).toBe(true);
  });
});
