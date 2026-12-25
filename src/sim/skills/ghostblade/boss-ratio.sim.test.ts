import { describe, expect, it } from 'vitest';
import {
  GB,
  GB_BUFF,
  GHOSTBLADE_BLOCK,
  GHOSTBLADE_BUFFS,
  GHOSTBLADE_NUMBERS,
  GHOSTBLADE_SKILLS,
  GHOSTBLADE_SLOTS,
} from '../../../data/characters/ghostblade';
import { canAct, type CombatEntity } from '../../core/entity';
import { createEventBus, type SimEvents } from '../../events';
import { SkillRuntime, type SkillDef } from '../../combat/skills';
import { createRng } from '../../rng';
import { createBlock } from '../../stats/block';
import { entityStatsFromBlock } from '../../stats/panel';
import { defaultTuningValues, resolveTuning } from '../../tuning';
import { createGhostbladeWorld } from './index';

const DT = 1 / 60;
const BOSS_HP = 10_000;
const BOSS_DEF = 20_000;

function makeNoCritBlock() {
  return {
    ...GHOSTBLADE_BLOCK,
    base: { ...GHOSTBLADE_BLOCK.base, pcrit: 0, mcrit: 0 },
    equipment: { ...GHOSTBLADE_BLOCK.equipment, pcrit: 0, mcrit: 0 },
    buff: { ...GHOSTBLADE_BLOCK.buff, pcrit: 0, mcrit: 0 },
  };
}

function buildSkillMap(): ReadonlyMap<string, SkillDef> {
  return new Map(GHOSTBLADE_SKILLS.map((s) => [s.id, s] as const));
}

function setupWorld(opts: { persistentBuffs?: boolean; enemyX?: number; enemyY?: number } = {}) {
  const events = createEventBus<SimEvents>();
  const world = createGhostbladeWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(70),
    events,
    skills: buildSkillMap(),
    buffs: GHOSTBLADE_BUFFS,
    persistentBuffs: opts.persistentBuffs ?? false,
  });
  const block = makeNoCritBlock();
  const stats = entityStatsFromBlock(block);
  const hero = world.spawn({
    kind: 'player',
    name: '夜见罗刹',
    pos: { x: 200, y: 100 },
    stats: { ...stats, hp: 20_000, maxHp: 20_000, mp: 20_000, maxMp: 20_000, block },
    skills: new SkillRuntime(GHOSTBLADE_SLOTS),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
  const bossBlock = createBlock({ level: 70, base: { hp: BOSS_HP, pdef: BOSS_DEF, mdef: BOSS_DEF } });
  const boss = world.spawn({
    kind: 'enemy',
    name: '70级测试领主',
    team: 'enemy',
    motion: 'world',
    facing: -1,
    pos: { x: opts.enemyX ?? 260, y: opts.enemyY ?? 100 },
    stats: { hp: BOSS_HP, maxHp: BOSS_HP, level: 70, physicalAtk: 100, defense: BOSS_DEF, block: bossBlock },
    body: { hw: 18, hd: 10, z0: 0, z1: 60 },
  });
  return { world, hero, boss, events };
}

function stepFrames(world: ReturnType<typeof createGhostbladeWorld>, n: number, heroId?: number) {
  for (let i = 0; i < n; i++) {
    world.step(DT);
    if (heroId !== undefined) {
      const h = world.get(heroId);
      if (h && !canAct(h)) world.stepBody(h, DT);
    }
  }
}

function resetBoss(boss: CombatEntity, x = 260, y = 100) {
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

describe('剑影（夜见罗刹）Boss 10,000 血 40% 定标与核心机制', () => {
  it('全套核心技能循环伤害 ≈ 40.0%（38% ~ 42%）', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: false });

    const measure = (fn: () => void, ticks = 140, enemyX = 260): number => {
      hero.pos.x = 200;
      hero.pos.y = 100;
      hero.pos.z = 0;
      hero.vel.x = 0;
      hero.vel.y = 0;
      hero.vel.z = 0;
      hero.facing = 1;
      hero.mp = 20_000;
      hero.state = 'idle';
      hero.buffs.clear();
      world.casts.delete(hero.id);
      const prof = world.profileOf(hero.id);
      if (prof) {
        prof.activePhantoms = [];
        prof.zones = [];
      }
      resetBoss(boss, enemyX, 100);
      fn();
      stepFrames(world, ticks);
      return BOSS_HP - boss.hp;
    };

    const dmgBasic = measure(() => {
      world.tryCast(hero.id, 0);
      stepFrames(world, 9);
      world.tryCast(hero.id, 0);
      stepFrames(world, 10);
      world.tryCast(hero.id, 0);
      stepFrames(world, 12);
      world.tryCast(hero.id, 0);
    }, 60, 250);

    const dmgGuibu = measure(() => { world.tryCastSkillId(hero.id, GB.guibu); }, 30, 280);
    const dmgLianzhuan = measure(() => { world.tryCastSkillId(hero.id, GB.lianzhuan); }, 35, 260);
    const dmgShuangren = measure(() => { world.tryCastSkillId(hero.id, GB.shuangren); }, 40, 280);
    const dmgHunpo = measure(() => { world.tryCastSkillId(hero.id, GB.hunpo); }, 40, 320);

    const dmgHgLianzhan = measure(() => { world.tryCastSkillId(hero.id, GB.huanguiLianzhan); }, 60, 350);
    const dmgHgHuitian = measure(() => { world.tryCastSkillId(hero.id, GB.huanguiHuitian); }, 80, 380);
    const dmgHgDahuitian = measure(() => { world.tryCastSkillId(hero.id, GB.huanguiDahuitian); }, 80, 410);

    const dmgGmLihun = measure(() => { world.tryCastSkillId(hero.id, GB.gongmingLihun); }, 40, 400);
    const dmgGmJuyuan = measure(() => { world.tryCastSkillId(hero.id, GB.gongmingJuyuan); }, 60, 390);
    const dmgMingling = measure(() => { world.tryCastSkillId(hero.id, GB.mingling); }, 60, 400);

    const dmgYadaoshen = measure(() => { world.tryCastSkillId(hero.id, GB.yadaoshen); }, 110, 260);
    const dmgLiehun = measure(() => { world.tryCastSkillId(hero.id, GB.liehun); }, 130, 260);

    const total =
      dmgBasic +
      dmgGuibu +
      dmgLianzhuan +
      dmgShuangren +
      dmgHunpo +
      dmgHgLianzhan +
      dmgHgHuitian +
      dmgHgDahuitian +
      dmgGmLihun +
      dmgGmJuyuan +
      dmgMingling +
      dmgYadaoshen +
      dmgLiehun;

    const ratio = total / BOSS_HP;
    expect(dmgBasic).toBeGreaterThan(0);
    expect(dmgGuibu).toBeGreaterThan(0);
    expect(dmgHgLianzhan).toBeGreaterThan(0);
    expect(dmgHgHuitian).toBeGreaterThan(0);
    expect(dmgHgDahuitian).toBeGreaterThan(0);
    expect(dmgGmLihun).toBeGreaterThan(0);
    expect(dmgGmJuyuan).toBeGreaterThan(0);
    expect(dmgMingling).toBeGreaterThan(0);
    expect(dmgYadaoshen).toBeGreaterThan(0);
    expect(dmgLiehun).toBeGreaterThan(0);
    expect(ratio).toBeGreaterThanOrEqual(0.38);
    expect(ratio).toBeLessThanOrEqual(0.42);
  });

  it('鬼步位移斩赋予鬼步 Buff，且起手后可立即取消接其他剑术技能', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: false, enemyX: 300 });
    const x0 = hero.pos.x;
    const cast1 = world.tryCastSkillId(hero.id, GB.guibu);
    expect('rejected' in cast1).toBe(false);
    expect(hero.buffs.has(GB_BUFF.guibu)).toBe(true);

    stepFrames(world, 4, hero.id);
    const cast2 = world.tryCastSkillId(hero.id, GB.lianzhuan);
    expect('rejected' in cast2).toBe(false);
    stepFrames(world, 25, hero.id);
    expect(hero.pos.x).toBeGreaterThan(x0);
    expect(boss.hp).toBeLessThan(BOSS_HP);
  });

  it('幻鬼独立脱手：施放幻鬼：回天后本体迅速恢复自由行动，幻鬼持续独立输出', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: false, enemyX: 380 });
    const cast = world.tryCastSkillId(hero.id, GB.huanguiHuitian);
    expect('rejected' in cast).toBe(false);
    expect(world.phantomsOf(hero.id).length).toBe(1);

    // 14 帧后本体已完全恢复自由行动，幻鬼仍在场上继续多段输出（持续 66 帧）
    stepFrames(world, 14);
    expect(canAct(hero)).toBe(true);
    expect(world.phantomsOf(hero.id).length).toBe(1);

    stepFrames(world, 55);
    expect(boss.hp).toBeLessThan(BOSS_HP);
  });

  it('共鸣瞬移联动：场上有活跃幻鬼时，施放共鸣：离魂一闪会瞬移至幻鬼坐标并触发夹击', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: false, enemyX: 380 });
    world.tryCastSkillId(hero.id, GB.huanguiHuitian);
    const ph = world.phantomsOf(hero.id)[0]!;
    expect(ph.x).toBe(200 + GHOSTBLADE_NUMBERS.huanguiHuitian.spawnOffset);

    stepFrames(world, 7);
    const res = world.tryCastSkillId(hero.id, GB.gongmingLihun);
    expect('rejected' in res).toBe(false);
    expect(hero.pos.x).toBe(ph.x);

    const teleports = world.fxEventsOf(hero.id).filter((e) => e.kind === 'resonance_teleport');
    expect(teleports.length).toBe(1);
    expect(teleports[0]!.hadPhantom).toBe(true);

    stepFrames(world, 25);
    expect(boss.hp).toBeLessThan(BOSS_HP);
  });

  it('进图默认开启双魂共鸣常驻 Buff，且一觉/二觉附带无敌霸体保护', () => {
    const { world, hero } = setupWorld({ persistentBuffs: true });
    expect(hero.buffs.has(GB_BUFF.shuanghun)).toBe(true);

    world.tryCastSkillId(hero.id, GB.yadaoshen);
    expect(hero.invulnerableTicks).toBeGreaterThan(0);
    expect(hero.superArmor).toBe(true);
  });
});
