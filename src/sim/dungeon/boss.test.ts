/**
 * BossController · 纯规则层单测（不跑整本副本）：特殊技生命周期（冷却 → 预警 → 释放）、破招（预警期命中数 / 破霸体）、
 * 阶段切换、潜地（无色感应）与无敌窗口、Boss 死亡后的状态作废，以及和 DungeonRun 的接线（无色感应 → 潜地 → 追踪撕咬）。
 */

import { describe, expect, it } from 'vitest';
import { GHOST_TRAIN } from '../../data/dungeons/ghost-train';
import { CombatWorld } from '../combat/combat';
import { NO_MODIFIERS, SkillRuntime } from '../combat/skills';
import { isAlive, type CombatEntity } from '../core/entity';
import { createRng } from '../rng';
import { BossController, type BossHost } from './boss';
import type { BossPlanDef } from './schema';
import { bus, collect, drive, DT, frame, idleFrame, makeRun, MINI_DUNGEON, TEST_SKILL_REGISTRY, TEST_TUNING } from './testing/helpers';

interface SpecialEvent {
  id: number;
  specialId: string;
  specialName: string;
  state: 'telegraph' | 'fire' | 'broken';
  ticks: number;
  at: number;
}

interface PhaseEvent {
  id: number;
  phase: number;
  name: string;
  hpPct: number;
  at: number;
}

/** 假宿主：真实 CombatWorld + 记录型宿主回调；clock.tick = 当前规则步（onHit 时也要设对） */
function makeHost() {
  const world = new CombatWorld({ tuning: TEST_TUNING(), rng: createRng(3), skills: TEST_SKILL_REGISTRY, buffs: [] });
  const fired: { id: string; effect: string | undefined; at: number }[] = [];
  const specials: SpecialEvent[] = [];
  const phases: PhaseEvent[] = [];
  const telegraphHits: { hits: number; needed: number }[] = [];
  const clock = { tick: 0 };
  const host: BossHost = {
    world,
    fireSpecial: (_boss, special) => {
      fired.push({ id: special.id, effect: special.effect, at: clock.tick });
    },
    phaseChanged: () => {},
    emit: (type, payload) => {
      if (type === 'boss:special') specials.push({ ...(payload as unknown as SpecialEvent), at: clock.tick });
      else if (type === 'boss:phase') phases.push({ ...(payload as unknown as PhaseEvent), at: clock.tick });
      else telegraphHits.push(payload as unknown as { hits: number; needed: number });
    },
  };
  return { host, world, fired, specials, phases, telegraphHits, clock };
}

function spawnBoss(world: CombatWorld, hp = 10_000): CombatEntity {
  return world.spawn({
    kind: 'enemy',
    name: '测试 Boss',
    pos: { x: 800, y: 70 },
    stats: { hp, maxHp: hp, physicalAtk: 1000, defense: 0 },
    skills: new SkillRuntime(['ms_slash', 'ms_heavy_slam', null, null, null, null, null]),
    superArmor: true,
    superArmorHits: 8,
    body: { hw: 60, hd: 20, z0: 0, z1: 150 },
  });
}

/** 从 from 到 to 逐 tick 推进（含两端） */
function tickRange(boss: BossController, host: BossHost, clock: { tick: number }, from: number, to: number): void {
  for (let t = from; t <= to; t++) {
    clock.tick = t;
    boss.tick(host, t);
  }
}

const SIMPLE: BossPlanDef = {
  monsterId: 'test',
  phases: [{ name: '一', untilHpPct: 0 }],
  specials: [{ id: 's1', name: '测试技', cooldownTicks: 600, firstDelayTicks: 60, telegraphTicks: 30, effect: 'boom' }],
};

describe('BossController · 特殊技生命周期', () => {
  it('冷却 → 预警（Boss 站桩、busy）→ 释放（effect 交给宿主）→ 再进冷却；下一轮在 cooldownTicks 之后', () => {
    const h = makeHost();
    const entity = spawnBoss(h.world);
    const boss = new BossController(entity, SIMPLE, 0, 8);
    tickRange(boss, h.host, h.clock, 0, 59);
    expect(h.specials).toEqual([]);
    expect(boss.busy).toBe(false);

    tickRange(boss, h.host, h.clock, 60, 60);
    expect(h.specials).toEqual([{ id: entity.id, specialId: 's1', specialName: '测试技', state: 'telegraph', ticks: 30, at: 60 }]);
    expect(boss.busy).toBe(true);
    expect(boss.telegraphView()).toMatchObject({ kind: 'special', specialId: 's1', remainingTicks: 30, totalTicks: 30, effect: 'boom' });
    expect(boss.specialView()).toMatchObject({ specialId: 's1', state: 'telegraph', remainingTicks: 30 });
    expect(boss.activeSpecial?.id).toBe('s1');
    expect(boss.activeState).toBe('telegraph');

    tickRange(boss, h.host, h.clock, 61, 89);
    expect(h.fired).toEqual([]);
    expect(boss.telegraphView()?.remainingTicks).toBe(1);
    // 预警期间 Boss 刹车站桩
    expect(entity.vel.x).toBe(0);
    expect(entity.vel.y).toBe(0);

    tickRange(boss, h.host, h.clock, 90, 90);
    expect(h.fired).toEqual([{ id: 's1', effect: 'boom', at: 90 }]);
    expect(h.specials.at(-1)).toMatchObject({ specialId: 's1', state: 'fire', ticks: 0, at: 90 });
    expect(boss.busy).toBe(false);
    expect(boss.telegraphView()).toBeNull();
    expect(boss.specialView()).toBeNull();
    // 运行时：释放后回到冷却（「释放」只存在于事件里）；冷却表 = cooldownTicks，逐 tick 递减，到点归零转预警
    expect(boss.specials[0]).toMatchObject({ state: 'cooldown', cooldownTicks: 600, remainingTicks: 0 });

    tickRange(boss, h.host, h.clock, 91, 300);
    expect(boss.specials[0]).toMatchObject({ state: 'cooldown', cooldownTicks: 390 });
    tickRange(boss, h.host, h.clock, 301, 689);
    expect(boss.specials[0]).toMatchObject({ state: 'cooldown', cooldownTicks: 1 });
    expect(h.specials).toHaveLength(2);
    tickRange(boss, h.host, h.clock, 690, 690);
    expect(h.specials[2]).toMatchObject({ specialId: 's1', state: 'telegraph', ticks: 30, at: 690 });
    expect(boss.specials[0]).toMatchObject({ state: 'telegraph', remainingTicks: 30, cooldownTicks: 0 });
  });

  it('预警期 Boss 被打出硬直（霸体破除）→ 视为破招', () => {
    const h = makeHost();
    const entity = spawnBoss(h.world);
    const boss = new BossController(entity, SIMPLE, 0, 8);
    tickRange(boss, h.host, h.clock, 60, 60);
    expect(boss.telegraphView()?.kind).toBe('special');
    entity.hitstunTicks = 20;
    tickRange(boss, h.host, h.clock, 61, 61);
    expect(h.fired).toEqual([]);
    expect(h.specials.at(-1)).toMatchObject({ specialId: 's1', state: 'broken', ticks: 90 });
    expect(boss.specialView()?.state).toBe('broken');
  });
});

describe('BossController · 破招', () => {
  const BREAKABLE: BossPlanDef = {
    monsterId: 'test',
    phases: [{ name: '一', untilHpPct: 0 }],
    specials: [{ id: 'w', name: '全屏冲击波', cooldownTicks: 600, firstDelayTicks: 60, telegraphTicks: 60, breakHits: 3, brokenStunTicks: 90, effect: 'shockwave' }],
  };

  it('预警期被打中 breakHits 次 → 特殊技作废、Boss 硬直、霸体暂时失效；硬直结束后霸体重装并重排冷却', () => {
    const h = makeHost();
    const entity = spawnBoss(h.world);
    const boss = new BossController(entity, BREAKABLE, 0, 8);
    tickRange(boss, h.host, h.clock, 60, 60);
    expect(entity.superArmor).toBe(true);

    h.clock.tick = 60;
    boss.onHit(h.host);
    boss.onHit(h.host);
    expect(h.telegraphHits.map((hit) => ({ hits: hit.hits, needed: hit.needed }))).toEqual([{ hits: 1, needed: 3 }, { hits: 2, needed: 3 }]);
    expect(boss.activeState).toBe('telegraph');

    boss.onHit(h.host);
    expect(h.telegraphHits).toHaveLength(3);
    expect(h.specials.at(-1)).toMatchObject({ specialId: 'w', state: 'broken', ticks: 90, at: 60 });
    expect(h.fired).toEqual([]);
    expect(entity.hitstunTicks).toBe(90);
    expect(entity.state).toBe('hit');
    expect(entity.superArmor).toBe(false);
    expect(entity.superArmorBase).toBe(false);
    expect(boss.busy).toBe(true);
    expect(boss.telegraphView()).toBeNull();
    expect(boss.specialView()).toMatchObject({ specialId: 'w', state: 'broken', remainingTicks: 90, totalTicks: 90 });

    tickRange(boss, h.host, h.clock, 61, 149);
    expect(boss.busy).toBe(true);
    tickRange(boss, h.host, h.clock, 150, 150);
    expect(boss.busy).toBe(false);
    expect(entity.superArmor).toBe(true);
    expect(entity.superArmorBase).toBe(true);
    expect(entity.superArmorHits).toBe(8);
    expect(boss.specials[0]).toMatchObject({ state: 'cooldown', cooldownTicks: 600 });
    // 硬直结束后的世界侧收尾（CombatWorld.tickTimers：硬直归零 → 状态回 idle）；这里不推进世界，手动模拟
    entity.hitstunTicks = 0;
    entity.state = 'idle';

    // 被打断的这一轮不释放，下一轮预警在「硬直结束 + 冷却」之后
    tickRange(boss, h.host, h.clock, 151, 749);
    expect(h.fired).toEqual([]);
    expect(h.specials.filter((event) => event.state === 'telegraph')).toHaveLength(1);
    tickRange(boss, h.host, h.clock, 750, 750);
    expect(h.specials.at(-1)).toMatchObject({ specialId: 'w', state: 'telegraph', at: 750 });
  });

  it('预警期命中数不够（breakHits − 1）→ 照常释放', () => {
    const h = makeHost();
    const entity = spawnBoss(h.world);
    const boss = new BossController(entity, BREAKABLE, 0, 8);
    tickRange(boss, h.host, h.clock, 60, 60);
    h.clock.tick = 70;
    boss.onHit(h.host);
    boss.onHit(h.host);
    // 预警 60 tick（t=61…120 各减 1）：这里从 71 接着推，t=130 归零释放
    tickRange(boss, h.host, h.clock, 71, 129);
    expect(h.fired).toEqual([]);
    tickRange(boss, h.host, h.clock, 130, 130);
    expect(h.fired).toEqual([{ id: 'w', effect: 'shockwave', at: 130 }]);
    expect(entity.superArmor).toBe(true);
    expect(h.specials.at(-1)).toMatchObject({ specialId: 'w', state: 'fire', at: 130 });
  });
});

describe('BossController · 阶段', () => {
  const TWO_PHASE: BossPlanDef = {
    monsterId: 'test',
    phases: [
      { name: '封印柱', untilHpPct: 50 },
      { name: '狂暴', untilHpPct: 0 },
    ],
    specials: [
      { id: 'p', name: '封印柱', cooldownTicks: 600, firstDelayTicks: 60, telegraphTicks: 10, effect: 'summon_pillars', phases: [0] },
      { id: 'w', name: '全屏冲击波', cooldownTicks: 600, firstDelayTicks: 30, telegraphTicks: 45, breakHits: 4, effect: 'shockwave', phases: [1] },
    ],
  };

  it('untilHpPct = 本阶段保持到的血量：HP ≤ 50% 进阶段 2（发 boss:phase、通知宿主）；阶段专属技能只在所属阶段出', () => {
    const h = makeHost();
    const entity = spawnBoss(h.world);
    const boss = new BossController(entity, TWO_PHASE, 0, 8);
    expect(boss.phaseIndex).toBe(0);
    expect(boss.phaseName).toBe('封印柱');
    tickRange(boss, h.host, h.clock, 0, 70);
    // 阶段 1：t=60 封印柱预警、t=70 释放；冲击波（phases: [1]）不出
    expect(h.fired).toEqual([{ id: 'p', effect: 'summon_pillars', at: 70 }]);
    expect(h.phases).toEqual([]);
    const telegraphsOf = (id: string): SpecialEvent[] => h.specials.filter((event) => event.specialId === id && event.state === 'telegraph');

    entity.hp = 5001; // 50.01%：还没到
    tickRange(boss, h.host, h.clock, 71, 71);
    expect(h.phases).toEqual([]);
    entity.hp = 5000;
    tickRange(boss, h.host, h.clock, 72, 72);
    expect(h.phases).toEqual([{ id: entity.id, phase: 1, name: '狂暴', hpPct: 50, at: 72 }]);
    expect(boss.phaseIndex).toBe(1);
    expect(boss.phaseName).toBe('狂暴');

    // 阶段 2：冲击波在阶段切换后 firstDelayTicks（30）预警、45 tick 后释放；封印柱不再出
    tickRange(boss, h.host, h.clock, 73, 101);
    expect(telegraphsOf('w')).toEqual([]);
    expect(telegraphsOf('p')).toHaveLength(1);
    tickRange(boss, h.host, h.clock, 102, 102);
    expect(h.specials.at(-1)).toMatchObject({ specialId: 'w', state: 'telegraph', ticks: 45, at: 102 });
    tickRange(boss, h.host, h.clock, 103, 146);
    expect(h.fired).toHaveLength(1);
    tickRange(boss, h.host, h.clock, 147, 260);
    expect(h.fired).toEqual([
      { id: 'p', effect: 'summon_pillars', at: 70 },
      { id: 'w', effect: 'shockwave', at: 147 },
    ]);
    expect(telegraphsOf('p')).toHaveLength(1);
    expect(telegraphsOf('w')).toHaveLength(1);
  });

  it('最后一阶段的 untilHpPct = 0 永不触发（不会越界）', () => {
    const h = makeHost();
    const entity = spawnBoss(h.world);
    const boss = new BossController(entity, SIMPLE, 0, 8);
    entity.hp = 1;
    tickRange(boss, h.host, h.clock, 0, 5);
    expect(boss.phaseIndex).toBe(0);
    expect(h.phases).toEqual([]);
  });
});

describe('BossController · 潜地（无色感应）与死亡', () => {
  it('startBurrow：无敌 + 不可选中地藏起来，玩家攻击全部落空；结束后 emerge 只调用一次', () => {
    const h = makeHost();
    const entity = spawnBoss(h.world);
    const hero = h.world.spawn({ kind: 'player', name: '英雄', pos: { x: 700, y: 70 }, stats: { hp: 1000, maxHp: 1000, physicalAtk: 5000 } });
    const boss = new BossController(entity, SIMPLE, 0, 8);
    let emerged = 0;
    entity.vel.x = 300;
    boss.startBurrow(60, () => {
      emerged++;
      entity.pos.x = 760;
    });
    expect(boss.burrowed).toBe(true);
    expect(boss.busy).toBe(true);
    expect(entity.invulnerableTicks).toBeGreaterThanOrEqual(60);
    expect(entity.vel.x).toBe(0);
    expect(boss.telegraphView()).toMatchObject({ kind: 'burrow', specialId: 'burrow', remainingTicks: 60, totalTicks: 60 });
    expect(boss.specialView()?.state).toBe('burrow');

    const outcome = h.world.applyHit(hero, entity, { damageType: 'true', damageFlat: 500, hitstunTicks: 10 }, null, NO_MODIFIERS, 0, 0, 1);
    expect(outcome.missed).toBe(true);
    expect(entity.hp).toBe(10_000);

    tickRange(boss, h.host, h.clock, 0, 58);
    expect(emerged).toBe(0);
    expect(boss.burrowed).toBe(true);
    expect(boss.telegraphView()?.remainingTicks).toBe(1);
    tickRange(boss, h.host, h.clock, 59, 59);
    expect(emerged).toBe(1);
    expect(boss.burrowed).toBe(false);
    expect(boss.busy).toBe(false);
    expect(boss.telegraphView()).toBeNull();
    tickRange(boss, h.host, h.clock, 60, 70);
    expect(emerged).toBe(1);
  });

  it('Boss 死亡：作废进行中的预警 / 潜地（busy、预警视图归零，不再冒出），也不再排新招', () => {
    const h = makeHost();
    const entity = spawnBoss(h.world);
    const boss = new BossController(entity, SIMPLE, 0, 8);
    tickRange(boss, h.host, h.clock, 60, 60);
    expect(boss.busy).toBe(true);
    h.world.applyHit(entity, entity, { damageType: 'true', damageFlat: 1e9, hitstopTicks: 0, hitstunTicks: 0 }, null, NO_MODIFIERS, 0, 0);
    expect(isAlive(entity)).toBe(false);
    boss.tick(h.host, 61);
    expect(boss.busy).toBe(false);
    expect(boss.telegraphView()).toBeNull();
    expect(boss.specialView()).toBeNull();
    tickRange(boss, h.host, h.clock, 62, 800);
    expect(h.specials).toHaveLength(1);
    expect(h.fired).toEqual([]);

    // 潜地中死亡同理
    const h2 = makeHost();
    const entity2 = spawnBoss(h2.world);
    const boss2 = new BossController(entity2, SIMPLE, 0, 8);
    let emerged = 0;
    boss2.startBurrow(60, () => emerged++);
    entity2.invulnerableTicks = 0;
    h2.world.applyHit(entity2, entity2, { damageType: 'true', damageFlat: 1e9, hitstopTicks: 0, hitstunTicks: 0 }, null, NO_MODIFIERS, 0, 0);
    boss2.tick(h2.host, 1);
    expect(boss2.burrowed).toBe(false);
    expect(boss2.busy).toBe(false);
    tickRange(boss2, h2.host, h2.clock, 2, 200);
    expect(emerged).toBe(0);
  });

  it('isCubeSkill：名单里的技能，或冷却 ≥ cubeCooldownTicks 的技能，都算无色技', () => {
    const h = makeHost();
    const entity = spawnBoss(h.world);
    const plan: BossPlanDef = { ...SIMPLE, cubeSkillIds: ['sm_jianwu'], cubeCooldownTicks: 1800 };
    const boss = new BossController(entity, plan, 0, 8);
    expect(boss.isCubeSkill('sm_jianwu', () => 60)).toBe(true);
    expect(boss.isCubeSkill('t_dance', (id) => TEST_SKILL_REGISTRY.get(id)?.cooldownTicks)).toBe(true); // 45s
    expect(boss.isCubeSkill('t_nuke', (id) => TEST_SKILL_REGISTRY.get(id)?.cooldownTicks)).toBe(false); // 15s
    expect(boss.isCubeSkill('t_basic_1', (id) => TEST_SKILL_REGISTRY.get(id)?.cooldownTicks)).toBe(false);
    expect(boss.isCubeSkill('nope', () => undefined)).toBe(false);
  });
});

describe('BossController · DungeonRun 接线（幽灵列车巨灵布鲁）', () => {
  function makeBossRun(extra: Parameters<typeof makeRun>[1] = {}) {
    const dungeon = {
      ...MINI_DUNGEON,
      id: 'mini-bru',
      bossName: '巨灵布鲁',
      boss: GHOST_TRAIN.boss,
      mechanicId: GHOST_TRAIN.mechanicId,
      rooms: [
        {
          id: 'mini_boss',
          name: '车头',
          kind: 'boss' as const,
          grid: { col: 0, row: 0 },
          doors: [],
          waves: [{ spawns: [{ monsterId: 'gt_bru', x: 1250, y: 70, facing: -1 as const }] }],
        },
      ],
    };
    const events = bus();
    return { run: makeRun(dungeon, { events, ...extra }), events };
  }

  it('玩家放无色技（测试剑舞 CD 45s）→ 布鲁潜地 90 tick（无敌）→ 在玩家身边冒出 + 脚下追踪撕咬红框（42 tick 后生效）', () => {
    const { run, events } = makeBossRun();
    const specials = collect<{ specialId: string; state: string; ticks: number }>(events, 'boss:special');
    const zones = collect<{ kind: string; telegraphTicks: number }>(events, 'zone:spawn');
    run.start();
    run.step(DT, idleFrame());
    const boss = run.boss;
    if (!boss) throw new Error('Boss 控制器应已建立');
    run.hero.pos.x = boss.entity.pos.x - 260;
    run.step(DT, frame(0, 0, 'skill5'));
    expect(specials[0]).toMatchObject({ specialId: 'burrow', specialName: '潜地', state: 'telegraph', ticks: 90 });
    expect(boss.burrowed).toBe(true);
    expect(run.snapshot().boss).toMatchObject({ burrowed: true, special: 'burrow', specialState: 'burrow', specialName: '潜地' });

    // 潜地期间玩家打不到（剑舞 20 段全部落空）
    drive(run, 30);
    expect(boss.burrowed).toBe(true);
    expect(boss.entity.hp).toBe(boss.entity.maxHp);

    // 90 tick 后冒出：贴在玩家身旁（±90 px、同纵深），当拍放下撕咬红框
    drive(run, 61);
    expect(boss.burrowed).toBe(false);
    expect(specials.some((event) => event.specialId === 'burrow_bite' && event.state === 'fire')).toBe(true);
    expect(Math.abs(boss.entity.pos.x - run.hero.pos.x)).toBeLessThanOrEqual(100);
    expect(zones.some((zone) => zone.kind === 'bite')).toBe(true);
    const bite = run.zones.find((zone) => zone.kind === 'bite');
    expect(bite?.telegraphTicks).toBe(42);
    expect(bite?.team).toBe('enemy');

    // 红框 42 tick 后生效：站着不动的玩家被咬掉血
    const hpBefore = run.hero.hp;
    drive(run, 60);
    expect(run.hero.hp).toBeLessThan(hpBefore);
  });

  it('Boss 忙（预警 / 潜地）时大脑只站桩：不追击、不出手', () => {
    const { run } = makeBossRun();
    run.start();
    run.step(DT, idleFrame());
    const boss = run.boss;
    if (!boss) throw new Error('Boss 控制器应已建立');
    const record = run.recordOf(boss.entity.id);
    if (!record) throw new Error('Boss 记录应存在');
    run.step(DT, frame(0, 0, 'skill5'));
    const x0 = boss.entity.pos.x;
    expect(record.brain.busy).toBe(true);
    expect(boss.entity.vel.x).toBe(0);
    drive(run, 20);
    expect(boss.entity.pos.x).toBe(x0);
    expect(run.world.casts.has(boss.entity.id)).toBe(false);
    expect(run.snapshot().boss?.invulnerableTicks).toBeGreaterThan(0);
  });
});
