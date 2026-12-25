import { describe, expect, it } from 'vitest';
import { GHOST_TRAIN } from '../../data/dungeons/ghost-train';
import { GHOST_TRAIN_RUN, DT, MINI_DUNGEON, makeRun } from './testing/fixtures';
import { autopilotFrame } from './testing/autopilot';
import type { InputFrame } from '../input';
import type { Action } from '../input';
import { isAlive } from '../core/entity';
import { COMBO_GAP_TICKS } from './dungeon-run';
import type { DungeonEvents } from './events';
import { createEventBus, type EventBus } from '../events';

function frame(moveX: -1 | 0 | 1 = 0, moveY: -1 | 0 | 1 = 0, ...pressed: Action[]): InputFrame {
  return { moveX, moveY, held: new Set<Action>(), pressed: new Set<Action>(pressed) };
}

function idle(): InputFrame {
  return frame();
}

function drive(run: ReturnType<typeof makeRun>, ticks: number, input: () => InputFrame = idle): void {
  for (let i = 0; i < ticks; i++) run.step(DT, input());
}

function collect<T>(events: EventBus<DungeonEvents>, type: keyof DungeonEvents & string): T[] {
  const out: T[] = [];
  events.on(type, (payload) => {
    out.push(payload as T);
  });
  return out;
}

describe('DungeonRun · 房间流转', () => {
  it('start → 进第 1 房 → 延迟后刷第一波 → 清空开门 → 走到右门边停留后进第 2 房 → 最后一房清空即通关', () => {
    const events = createEventBus<DungeonEvents>();
    const run = makeRun(MINI_DUNGEON, { events });
    const enters = collect<{ index: number; name: string; kind: string }>(events, 'room:enter');
    const waves = collect<{ index: number; wave: number; count: number }>(events, 'room:wave');
    const clears = collect<{ index: number }>(events, 'room:clear');
    const doors = collect<{ index: number; side: string }>(events, 'door:open');
    const leaves = collect<{ index: number; next: number }>(events, 'room:leave');
    const runClear = collect<{ grade: string }>(events, 'run:clear');

    expect(run.phase).toBe('lobby');
    run.start();
    expect(run.phase).toBe('room');
    expect(run.roomIndex).toBe(0);
    expect(enters).toEqual([{ index: 0, name: '第一房', kind: 'normal', waves: 1 }]);

    // 第一波延迟 0 → 下一步刷出 2 只
    drive(run, 1);
    expect(waves).toEqual([{ index: 0, wave: 0, count: 2 }]);
    expect(run.monsters).toHaveLength(2);
    expect(run.doorsOpen).toBe(false);

    // 杀光第一波 → 开门（门未开前进门无效）
    for (const record of run.monsters) run.killEntity(record.entity.id);
    drive(run, 2);
    expect(run.phase).toBe('roomClear');
    expect(run.doorsOpen).toBe(true);
    expect(clears).toEqual([{ index: 0, ticks: run.tick - 1 }]);
    expect(doors).toEqual([{ index: 0, side: 'right' }]);

    // 玩家走到右边缘（maxX）并停留
    const hero = run.hero;
    hero.pos.x = 1539;
    drive(run, 20, () => frame(1, 0));
    expect(leaves).toEqual([{ index: 0, next: 1 }]);
    expect(run.roomIndex).toBe(1);
    expect(enters[1]).toEqual({ index: 1, name: 'Boss 房', kind: 'boss', waves: 1 });
    expect(run.phase).toBe('room');
    expect(run.doorsOpen).toBe(false);
    // 进门后玩家回到左侧出生点、旧房怪物清掉
    expect(hero.pos.x).toBeLessThan(200);
    drive(run, 1);
    expect(run.monsters).toHaveLength(1);

    // 最后一房清空 → 直接通关结算
    for (const record of run.monsters) run.killEntity(record.entity.id);
    drive(run, 2);
    expect(run.phase).toBe('cleared');
    expect(run.result?.outcome).toBe('clear');
    expect(run.result?.roomsCleared).toBe(2);
    expect(run.result?.kills).toBe(3);
    expect(run.result?.grade).not.toBeNull();
    expect(runClear).toHaveLength(1);
    expect(clears).toHaveLength(2);
  });

  it('进门需要在门边停留，路过不会触发', () => {
    const run = makeRun(MINI_DUNGEON);
    run.start();
    drive(run, 1);
    for (const record of run.monsters) run.killEntity(record.entity.id);
    drive(run, 2);
    expect(run.phase).toBe('roomClear');
    run.hero.pos.x = 1539;
    drive(run, 5, () => frame(1, 0));
    expect(run.roomIndex).toBe(0);
    drive(run, 10, () => frame(1, 0));
    expect(run.roomIndex).toBe(1);
  });

  it('多波次：上一波死光后延迟 delayTicks 再刷下一波', () => {
    const events = createEventBus<DungeonEvents>();
    const run = makeRun(GHOST_TRAIN_LIKE_TWO_WAVES(), { events });
    const waves = collect<{ wave: number; count: number }>(events, 'room:wave');
    run.start();
    drive(run, 1);
    expect(waves.map((w) => w.wave)).toEqual([0]);
    for (const record of run.monsters) run.killEntity(record.entity.id);
    drive(run, 5);
    expect(waves.map((w) => w.wave)).toEqual([0]);
    drive(run, 7);
    expect(waves.map((w) => w.wave)).toEqual([0, 1]);
    expect(run.waveIndex).toBe(1);
  });
});

function GHOST_TRAIN_LIKE_TWO_WAVES() {
  return {
    ...MINI_DUNGEON,
    rooms: [
      {
        ...MINI_DUNGEON.rooms[0]!,
        waves: [
          { spawns: [{ monsterId: 'gt_ghost_soldier', x: 600, y: 70 }] },
          { delayTicks: 10, spawns: [{ monsterId: 'gt_ghost_wisp', x: 700, y: 70 }] },
        ],
      },
      MINI_DUNGEON.rooms[1]!,
    ],
  };
}

describe('DungeonRun · 玩家 / 连击 / 被击 / 死亡', () => {
  it('玩家能行动时由输入驱动：右移、跳跃；连击在命中间隔内累加、超时清零', () => {
    const run = makeRun(MINI_DUNGEON);
    run.start();
    drive(run, 1);
    const x0 = run.hero.pos.x;
    drive(run, 20, () => frame(1, 0));
    expect(run.hero.pos.x).toBeGreaterThan(x0 + 40);
    drive(run, 1, () => frame(0, 0, 'jump'));
    expect(run.hero.onGround).toBe(false);

    // 连击：直接模拟两次命中间隔过大
    const target = run.monsters[0]!.entity;
    run.world.applyHit(run.hero, target, { damageType: 'true', damageFlat: 1, hitstunTicks: 1 }, null, { damagePct: 0, cooldownPct: 0, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 }, 0, 0, 1);
    expect(run.combo).toBe(1);
    // 顿帧会吃掉几步，所以多走一些
    drive(run, COMBO_GAP_TICKS + 30);
    expect(run.combo).toBe(0);
    run.world.applyHit(run.hero, target, { damageType: 'true', damageFlat: 1, hitstunTicks: 1 }, null, { damagePct: 0, cooldownPct: 0, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 }, 0, 0, 1);
    expect(run.combo).toBe(1);
    expect(run.maxCombo).toBe(1);
  });

  it('被怪打中 → hitsTaken +1 且连击清零；玩家死亡 → phase dead；无复活币时 reviveWithCoin 失败、giveUp → failed', () => {
    const events = createEventBus<DungeonEvents>();
    const run = makeRun(MINI_DUNGEON, { events });
    const dead = collect<{ x: number }>(events, 'hero:dead');
    const failed = collect<{ roomIndex: number }>(events, 'run:fail');
    run.start();
    drive(run, 1);
    const monster = run.monsters[0]!.entity;
    run.combo = 7;
    run.world.applyHit(monster, run.hero, { damageType: 'true', damageFlat: 100, hitstunTicks: 1 }, null, { damagePct: 0, cooldownPct: 0, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 }, 0, 0, 1);
    expect(run.hitsTaken).toBe(1);
    expect(run.combo).toBe(0);

    run.world.applyHit(monster, run.hero, { damageType: 'true', damageFlat: 999999, hitstunTicks: 1 }, null, { damagePct: 0, cooldownPct: 0, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 }, 0, 0, 1);
    expect(run.hero.state).toBe('dead');
    expect(run.phase).toBe('dead');
    expect(run.deaths).toBe(1);
    expect(dead).toHaveLength(1);
    expect(run.reviveCoinsLeft).toBe(0);
    expect(run.reviveWithCoin()).toBe(false);
    const result = run.giveUp();
    expect(result.outcome).toBe('fail');
    expect(run.phase).toBe('failed');
    expect(failed).toEqual([{ roomIndex: 0, ticks: run.tick }]);
    expect(result.roomsCleared).toBe(0);
  });

  it('有复活币：reviveWithCoin → 满无敌复活、phase 回到 room、结果记 revives', () => {
    const run = makeRun(MINI_DUNGEON, { revivePolicy: { coins: 2, hpPct: 0.5, invulnerableTicks: 120 } });
    run.start();
    drive(run, 1);
    const monster = run.monsters[0]!.entity;
    run.world.applyHit(monster, run.hero, { damageType: 'true', damageFlat: 999999, hitstunTicks: 1 }, null, { damagePct: 0, cooldownPct: 0, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 }, 0, 0, 1);
    expect(run.phase).toBe('dead');
    expect(run.reviveWithCoin()).toBe(true);
    expect(run.phase).toBe('room');
    expect(isAlive(run.hero)).toBe(true);
    // 复活到 hpPct（50%）× 抗魔后的最大 HP
    expect(run.hero.hp).toBe(Math.max(1, Math.round(run.hero.maxHp * 0.5)));
    expect(run.hero.invulnerableTicks).toBe(120);
    expect(run.reviveCoinsLeft).toBe(1);
    const result = run.abort();
    expect(result.outcome).toBe('abort');
    expect(result.revives).toBe(1);
    expect(result.reviveCoinsUsed).toBe(1);
    expect(run.phase).toBe('aborted');
  });

  it('abort 任何时候都给出结果（大厅 / 房间中）', () => {
    const run = makeRun(MINI_DUNGEON);
    expect(run.abort().outcome).toBe('abort');
    const run2 = makeRun(MINI_DUNGEON);
    run2.start();
    drive(run2, 10);
    expect(run2.abort().outcome).toBe('abort');
    expect(run2.abort()).toBe(run2.result);
  });
});

describe('DungeonRun · 掉落接口', () => {
  it('只调用 LootProvider：每只怪死亡一次（source monster / boss）、通关一次（source clear）；noLoot 的召唤物不调', () => {
    const calls: { source: string; monsterId?: string; grade?: string }[] = [];
    const run = makeRun(MINI_DUNGEON, {
      loot: (req) => {
        calls.push({ source: req.source, monsterId: req.monsterId, grade: req.grade });
        return req.source === 'clear' ? [{ itemId: 'gold', count: 1000, source: 'clear' }] : [{ itemId: 'stub', count: 1, source: req.source }];
      },
    });
    const events = createEventBus<DungeonEvents>();
    run.start();
    drive(run, 1);
    for (const record of run.monsters) run.killEntity(record.entity.id);
    drive(run, 2);
    run.hero.pos.x = 1539;
    drive(run, 20, () => frame(1, 0));
    drive(run, 1);
    // 召唤一只自爆怪（noLoot）
    run.spawnMonster('gt_bomb_ghost', 400, 70, { summonedBy: 999 });
    for (const record of run.monsters) run.killEntity(record.entity.id);
    drive(run, 2);
    expect(run.phase).toBe('cleared');
    expect(calls).toEqual([
      { source: 'monster', monsterId: 'gt_ghost_soldier', grade: 'normal' },
      { source: 'monster', monsterId: 'gt_ghost_soldier', grade: 'normal' },
      { source: 'monster', monsterId: 'gt_ghost_guard', grade: 'normal' },
      { source: 'clear', monsterId: undefined, grade: undefined },
    ]);
    expect(run.result?.loot.map((g) => `${g.itemId}×${g.count}`)).toEqual(['stub×1', 'stub×1', 'stub×1', 'gold×1000']);
    void events;
  });
});

describe('DungeonRun · 召唤物与清房', () => {
  /** 一房 Boss 副本：巨灵布鲁 + 幽灵列车机制（封印柱 / 无色感应潜地） */
  function BRU_ROOM() {
    return {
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
  }

  it('召唤物不阻塞清房：波次怪死光即开门；还在场的召唤物随清房消失（不结算死亡、不计击杀、不掉落）', () => {
    const lootCalls: string[] = [];
    const run = makeRun(MINI_DUNGEON, { loot: (req) => (lootCalls.push(`${req.source}:${req.monsterId ?? '-'}`), []) });
    run.start();
    drive(run, 1);
    const pillar = run.spawnMonster('gt_seal_pillar', 540, 24, { summonedBy: 999 });
    if (!pillar) throw new Error('封印柱应能召唤');
    const bomb = run.spawnMonster('gt_bomb_ghost', 400, 70, { summonedBy: 999 });
    if (!bomb) throw new Error('自爆恶灵应能召唤');
    expect(run.monsters).toHaveLength(4);
    for (const record of run.monsters) {
      if (record.summonedBy === undefined) run.killEntity(record.entity.id);
    }
    drive(run, 2);
    expect(run.phase).toBe('roomClear');
    expect(run.doorsOpen).toBe(true);
    // 召唤物被移出世界并标记死亡（快照 / 表现层不再画它们），没有走 entity:died
    expect(pillar.state).toBe('dead');
    expect(bomb.state).toBe('dead');
    expect(run.world.get(pillar.id)).toBeUndefined();
    expect(run.world.get(bomb.id)).toBeUndefined();
    expect(run.snapshot().enemies).toHaveLength(0);
    expect(run.kills).toBe(2);
    expect(lootCalls).toEqual(['monster:gt_ghost_soldier', 'monster:gt_ghost_soldier']);
    expect(run.result).toBeNull();
  });

  it('Boss 死亡时封印柱还在也立即通关；Boss 控制器作废进行中的潜地（busy / burrowed 归零，不再冒出撕咬）', () => {
    const events = createEventBus<DungeonEvents>();
    const lootCalls: string[] = [];
    const run = makeRun(BRU_ROOM(), { events, loot: (req) => (lootCalls.push(`${req.source}:${req.monsterId ?? '-'}`), [{ itemId: 'stub', count: 1, source: req.source }]) });
    const specials = collect<{ specialId: string; state: string }>(events, 'boss:special');
    run.start();
    drive(run, 1);
    const boss = run.boss;
    if (!boss) throw new Error('Boss 控制器应已建立');
    // 玩家放无色技（测试剑舞 CD 45s ≥ 30s）→ 布鲁潜地
    run.step(DT, frame(0, 0, 'skill5'));
    expect(specials).toEqual([{ id: expect.any(Number), specialId: 'burrow', specialName: '潜地', state: 'telegraph', ticks: 90 }]);
    expect(boss.burrowed).toBe(true);
    expect(boss.busy).toBe(true);
    expect(boss.telegraphView()?.kind).toBe('burrow');
    expect(boss.entity.invulnerableTicks).toBeGreaterThan(0);
    // 召唤一根封印柱（召唤物），再打死 Boss（潜地期间无敌，先清掉无敌帧）
    const pillar = run.spawnMonster('gt_seal_pillar', 540, 24, { summonedBy: boss.entity.id });
    if (!pillar) throw new Error('封印柱应能召唤');
    run.killEntity(boss.entity.id);
    // 潜地期间无敌：这一下被闪避，Boss 满血还活着
    expect(isAlive(boss.entity)).toBe(true);
    expect(boss.entity.hp).toBe(boss.entity.maxHp);
    boss.entity.invulnerableTicks = 0;
    run.killEntity(boss.entity.id);
    expect(boss.entity.state).toBe('dead');
    drive(run, 2);
    expect(run.phase).toBe('cleared');
    expect(run.result?.outcome).toBe('clear');
    expect(run.result?.roomsCleared).toBe(1);
    expect(boss.busy).toBe(false);
    expect(boss.burrowed).toBe(false);
    expect(boss.telegraphView()).toBeNull();
    expect(boss.specialView()).toBeNull();
    expect(pillar.state).toBe('dead');
    // 潜地不会再冒出：没有撕咬区域
    drive(run, 120);
    expect(run.zones).toHaveLength(0);
    expect(specials.filter((s) => s.specialId === 'burrow_bite')).toHaveLength(0);
    // 掉落：Boss 一次（source boss）+ 通关一次（source clear）；封印柱是召唤物且 noLoot，不调
    expect(lootCalls).toEqual(['boss:gt_bru', 'clear:-']);
    expect(run.result?.loot.map((grant) => grant.source)).toEqual(['boss', 'clear']);
  });
});

describe('DungeonRun · 幽灵列车无头全程（自动试玩）', () => {
  it('从第 1 房打到巨灵布鲁并通关结算；Boss 两阶段 + 特殊技 + 破招 + 无色感应都发生过', () => {
    const run = GHOST_TRAIN_RUN();
    const events = run.events;
    const phases = collect<{ phase: number; name: string }>(events, 'boss:phase');
    const specials = collect<{ specialId: string; state: string }>(events, 'boss:special');
    const zones = collect<{ kind: string }>(events, 'zone:spawn');
    const heals = collect<{ amount: number }>(events, 'boss:heal');
    const telegraphHits = collect<{ hits: number; needed: number }>(events, 'boss:telegraphHit');
    const roomClears = collect<{ index: number }>(events, 'room:clear');
    const exits = collect<{ side: string }>(events, 'door:open');
    const revives = collect<{ monsterId: string }>(events, 'monster:revive');
    const summons = collect<{ monsterId: string }>(events, 'monster:summon');

    run.start();
    let ticks = 0;
    const maxTicks = 60 * 60 * 20;
    while (run.phase !== 'cleared' && run.phase !== 'failed' && run.phase !== 'aborted' && ticks < maxTicks) {
      if (run.phase === 'dead') {
        run.giveUp();
        break;
      }
      run.step(DT, autopilotFrame(run));
      ticks++;
    }
    const result = run.result;
    // eslint-disable-next-line no-console
    console.log(`[ghost-train headless] ticks=${ticks} (${(ticks / 60).toFixed(0)}s) phase=${run.phase}`, JSON.stringify(result));
    expect(run.phase, `phase=${run.phase} room=${run.roomIndex} heroHp=${run.hero.hp}`).toBe('cleared');
    expect(result?.outcome).toBe('clear');
    expect(result?.roomsCleared).toBe(7);
    expect(roomClears.map((c) => c.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(exits.map(e => e.side)).toEqual(['right', 'up', 'right', 'right', 'down', 'right']);
    expect(['SSS', 'SS', 'S', 'A', 'B', 'C']).toContain(result?.grade);
    // Boss 机制
    expect(phases.map((p) => p.phase)).toEqual([1]);
    expect(specials.some((s) => s.specialId === 'pillars' && s.state === 'fire')).toBe(true);
    expect(specials.some((s) => s.specialId === 'fist' && s.state === 'fire')).toBe(true);
    expect(specials.some((s) => s.specialId === 'shockwave' && s.state === 'telegraph')).toBe(true);
    expect(zones.some((z) => z.kind === 'fist')).toBe(true);
    expect(zones.some((z) => z.kind === 'shockwave')).toBe(true);
    expect(zones.some((z) => z.kind === 'bite')).toBe(true);
    expect(specials.some((s) => s.specialId === 'burrow' && s.state === 'telegraph')).toBe(true);
    expect(heals.length).toBeGreaterThan(0);
    // 破招：冲击波预警阶段命中 Boss
    expect(telegraphHits.length).toBeGreaterThan(0);
    expect(specials.some((s) => s.specialId === 'shockwave' && (s.state === 'broken' || s.state === 'fire'))).toBe(true);
    // 房间机制：鬼泣假死复活、船长召唤自爆怪、封印柱召唤
    expect(revives.some((r) => r.monsterId === 'gt_sarcophagus_slayer')).toBe(true);
    expect(summons.some((s) => s.monsterId === 'gt_bomb_ghost')).toBe(true);
    expect(summons.some((s) => s.monsterId === 'gt_seal_pillar')).toBe(true);
    expect(summons.some((s) => s.monsterId === 'gt_bomb_ghost')).toBe(true);
  }, 120_000);
});
