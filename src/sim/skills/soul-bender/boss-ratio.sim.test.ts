import { describe, expect, it } from 'vitest';
import {
  SB,
  SB_BUFF,
  SOUL_BENDER_BLOCK,
  SOUL_BENDER_BUFFS,
  SOUL_BENDER_SKILLS,
  SOUL_BENDER_SLOTS,
} from '../../../data/characters/soul-bender';
import { BUFF_REGISTRY } from '../../../data/buffs';
import { SKILL_REGISTRY } from '../../../data/skills';
import type { CombatEntity } from '../../core/entity';
import { createEventBus, type SimEvents } from '../../events';
import { SkillRuntime, type SkillDef } from '../../combat/skills';
import { createRng } from '../../rng';
import { createBlock } from '../../stats/block';
import { entityStatsFromBlock } from '../../stats/panel';
import { defaultTuningValues, resolveTuning } from '../../tuning';
import { createSoulBenderWorld } from './index';

const DT = 1 / 60;
const BOSS_HP = 10_000;
const BOSS_DEF = 20_000;

function makeSkillRegistry(): Map<string, SkillDef> {
  const map = new Map<string, SkillDef>();
  SKILL_REGISTRY.forEach((def, id) => map.set(id, def));
  for (const def of SOUL_BENDER_SKILLS) map.set(def.id, def);
  return map;
}

function makeNoCritBlock() {
  return {
    ...SOUL_BENDER_BLOCK,
    base: { ...SOUL_BENDER_BLOCK.base, pcrit: 0, mcrit: 0 },
    equipment: { ...SOUL_BENDER_BLOCK.equipment, pcrit: 0, mcrit: 0 },
    buff: { ...SOUL_BENDER_BLOCK.buff, pcrit: 0, mcrit: 0 },
  };
}

function setupWorld(opts: { persistentBuffs?: boolean; enemyX?: number; enemyY?: number } = {}) {
  const events = createEventBus<SimEvents>();
  const world = createSoulBenderWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(70),
    events,
    skills: makeSkillRegistry(),
    buffs: new Map([...BUFF_REGISTRY, ...SOUL_BENDER_BUFFS.map((b) => [b.id, b] as const)]),
    persistentBuffs: opts.persistentBuffs ?? false,
  });
  const block = makeNoCritBlock();
  const stats = entityStatsFromBlock(block);
  const hero = world.spawn({
    kind: 'player',
    name: '黑暗君主',
    pos: { x: 200, y: 100 },
    stats: { ...stats, hp: 20_000, maxHp: 20_000, mp: 20_000, maxMp: 20_000, block },
    skills: new SkillRuntime(SOUL_BENDER_SLOTS),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
  const bossBlock = createBlock({ level: 70, base: { hp: BOSS_HP, pdef: BOSS_DEF, mdef: BOSS_DEF } });
  const boss = world.spawn({
    kind: 'enemy',
    name: '70级测试领主',
    team: 'enemy',
    motion: 'world',
    facing: -1,
    pos: { x: opts.enemyX ?? 270, y: opts.enemyY ?? 100 },
    stats: { hp: BOSS_HP, maxHp: BOSS_HP, level: 70, physicalAtk: 100, defense: BOSS_DEF, block: bossBlock },
    body: { hw: 18, hd: 10, z0: 0, z1: 60 },
  });
  return { world, hero, boss, events };
}

function stepFrames(world: ReturnType<typeof createSoulBenderWorld>, n: number) {
  for (let i = 0; i < n; i++) world.step(DT);
}

function resetBoss(boss: CombatEntity, x = 270, y = 100) {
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

describe('鬼泣（黑暗君主）Boss 10,000 血 40% 定标与核心机制', () => {
  it('全套核心技能循环 ≈ 40.0%（38%~42%，3,800~4,200 伤害）', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: false });
    const profile = world.profileOf(hero)!;
    const measure = (fn: () => void, ticks = 180, enemyX = 270): number => {
      hero.pos.x = 200;
      hero.pos.y = 100;
      hero.facing = 1;
      hero.mp = 20_000;
      hero.buffs.clear();
      profile.circles = [];
      profile.pulseZones = [];
      profile.kallaWaves = [];
      profile.kallaFinisherReady = false;
      resetBoss(boss, enemyX, 100);
      fn();
      stepFrames(world, ticks);
      return BOSS_HP - boss.hp;
    };

    // 1. 4段普攻
    const dmgBasic = measure(() => {
      world.tryCast(hero.id, 0);
      stepFrames(world, 8);
      world.tryCast(hero.id, 0);
      stepFrames(world, 8);
      world.tryCast(hero.id, 0);
      stepFrames(world, 8);
      world.tryCast(hero.id, 0);
    }, 60, 250);

    // 2. 三段斩
    const dmgTriple = measure(() => {
      world.tryCastSkillId(hero.id, SB.triple);
      stepFrames(world, 12);
      world.tryCastSkillId(hero.id, SB.triple);
      stepFrames(world, 12);
      world.tryCastSkillId(hero.id, SB.triple);
    }, 60, 260);

    // 3. 鬼斩
    const dmgGhostSlash = measure(() => { world.tryCastSkillId(hero.id, SB.ghostSlash); }, 50);

    // 4. 月光斩
    const dmgMoonlight = measure(() => { world.tryCastSkillId(hero.id, SB.moonlight); }, 50);

    // 5. 冰霜之萨亚（10s 持续域）
    const dmgSaya = measure(() => { world.tryCastSkillId(hero.id, SB.saya); }, 620, 270);

    // 6. 瘟疫之罗刹（12s 持续域）
    const dmgRasa = measure(() => { world.tryCastSkillId(hero.id, SB.rasa); }, 740, 270);

    // 7. 鬼影闪
    const dmgGhostFlash = measure(() => { world.tryCastSkillId(hero.id, SB.ghostFlash); }, 80, 320);

    // 8. 死亡墓碑（8 轮）
    const dmgTombstone = measure(() => { world.tryCastSkillId(hero.id, SB.tombstone); }, 200, 340);

    // 9. 冥炎之卡洛（2 次普攻黑炎波 + 终结冥炎剑）
    const dmgKalla = measure(() => {
      world.tryCastSkillId(hero.id, SB.kalla);
      stepFrames(world, 24);
      world.tryCast(hero.id, 0);
      stepFrames(world, 24);
      world.tryCast(hero.id, 0);
      stepFrames(world, 24);
      world.tryCastSkillId(hero.id, SB.kalla);
    }, 120, 250);

    // 10. 一觉：第七鬼神·邪神之怖拉修
    const dmgBlache = measure(() => { world.tryCastSkillId(hero.id, SB.blache); }, 140, 320);

    // 11. 二觉：降临·吉格
    const dmgZig = measure(() => { world.tryCastSkillId(hero.id, SB.zig); }, 160, 290);

    const total =
      dmgBasic +
      dmgTriple +
      dmgGhostSlash +
      dmgMoonlight +
      dmgSaya +
      dmgRasa +
      dmgGhostFlash +
      dmgTombstone +
      dmgKalla +
      dmgBlache +
      dmgZig;

    // eslint-disable-next-line no-console
    console.log('SoulBender rotation:', {
      dmgBasic, dmgTriple, dmgGhostSlash, dmgMoonlight,
      dmgSaya, dmgRasa, dmgGhostFlash, dmgTombstone,
      dmgKalla, dmgBlache, dmgZig, total,
    });

    expect(total).toBeGreaterThanOrEqual(3800);
    expect(total).toBeLessThanOrEqual(4200);
  });

  it('进图常驻残影之凯贾：强化鬼斩 +25%，鬼影闪定身延迟爆裂', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: true, enemyX: 300 });
    expect(hero.buffs.has(SB_BUFF.keiGa)).toBe(true);

    world.tryCastSkillId(hero.id, SB.ghostFlash);
    stepFrames(world, 10);
    // 定身期尚未引爆
    expect(boss.hitstunTicks).toBeGreaterThan(0);
    expect(boss.hp).toBe(BOSS_HP);

    // 延迟引爆后造成伤害
    stepFrames(world, 30);
    expect(boss.hp).toBeLessThan(BOSS_HP);
  });

  it('卡赞红阵加智、普戾蒙绿阵减魔防、怖拉修吞噬场上鬼阵增伤', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: false, enemyX: 250 });
    const profile = world.profileOf(hero)!;

    world.tryCastSkillId(hero.id, SB.kazan);
    stepFrames(world, 30);
    world.tryCastSkillId(hero.id, SB.bremen);
    stepFrames(world, 30);

    expect(hero.buffs.has(SB_BUFF.kazan)).toBe(true);
    expect(boss.buffs.has(SB_BUFF.bremen)).toBe(true);
    expect(profile.circles.length).toBe(2);

    // 怖拉修吞噬场上 2 个鬼阵
    world.tryCastSkillId(hero.id, SB.blache);
    expect(profile.circles.length).toBe(0);
    stepFrames(world, 120);
    expect(boss.hp).toBeLessThan(BOSS_HP);
  });
});
