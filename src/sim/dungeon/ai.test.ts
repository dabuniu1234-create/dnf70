/**
 * 怪物 AI（MonsterBrain）与宿主接线（DungeonRun）· 纯规则层单测：近战追击 / 远程保持距离 / 站桩 / 精英可破霸体 /
 * 假死再站起 / 自爆 / 尸体爆炸 / 龙卷 / 召唤自爆怪 / 瞬移附身 / 回血，以及异常状态（怪给玩家上异常、玩家给怪上异常被抗住）。
 * 不跑整本副本；整本回归见 debug.test.ts。
 */

import { describe, expect, it } from 'vitest';
import { GHOST_TRAIN } from '../../data/dungeons/ghost-train';
import { MONSTER_REGISTRY, getMonster } from '../../data/monsters';
import { MONSTER_ATK_SCALE } from '../../data/monsters/ghost-train';
import { NO_MODIFIERS } from '../combat/skills';
import { canAct, isAlive } from '../core/entity';
import { ELITE_ARMOR_REARM_TICKS } from './dungeon-run';
import type { MonsterDef } from './schema';
import { arenaDungeon, bus, collect, collectSim, drive, DT, idleFrame, makeRun, PILLAR_BLOCKER, TEST_HERO } from './testing/helpers';

/** 高血量英雄：行为测试不想让英雄中途死掉 */
const TANK = { ...TEST_HERO, stats: { ...TEST_HERO.stats, hp: 1_000_000, maxHp: 1_000_000 } };
/** 怪物基准值 → 表里的攻击 / 固定伤害（怪物表统一缩放） */
const atk = (base: number): number => Math.round(base * MONSTER_ATK_SCALE);
/** 怪物（65 级）打 70 级英雄的等级差区（formulas §2.3 ※：每低 1 级 −2%，最多 −20%）；真实伤害也吃它 */
const LV = 0.9;

interface ArenaOptions {
  tank?: boolean;
  heroX?: number;
  monsters?: ReadonlyMap<string, MonsterDef>;
  /** 加挡板怪：房间不会清空（不会回血 / 结算） */
  block?: boolean;
}

/** 一房竞技场：进房 + 推 1 步（波次刷出），返回第一只波次怪 */
function arena(monsterId: string, spawn: { x: number; y: number; elite?: boolean } = { x: 900, y: 70 }, options: ArenaOptions = {}) {
  const events = bus();
  const run = makeRun(arenaDungeon(monsterId, spawn, options.block ? [PILLAR_BLOCKER] : []), { events, hero: options.tank ? TANK : TEST_HERO, monsters: options.monsters ?? MONSTER_REGISTRY });
  run.start();
  if (options.heroX !== undefined) run.hero.pos.x = options.heroX;
  drive(run, 1); // 只刷波次：怪物的大脑从下一步开始跑——要先订阅事件再往下推，否则第一拍的事件会漏
  const record = run.monsters.find((entry) => entry.def.id === monsterId);
  if (!record) throw new Error(`${monsterId} 应已刷出`);
  return { run, events, monster: record.entity, record };
}

const trueHit = { damageType: 'true' as const, damageFlat: 10, hitstunTicks: 10, hitstopTicks: 0, knockbackDistance: 50 };

describe('MonsterBrain · 原型', () => {
  it('近战（幽灵士兵）：发现范围外只游荡；进范围 → monster:aggro → 追到攻击距离内停住 → 普攻打中玩家（hitsTaken +1）', () => {
    const { run, monster, events } = arena('gt_ghost_soldier', { x: 900, y: 70 });
    const aggros = collect<{ id: number; monsterId: string }>(events, 'monster:aggro');
    drive(run, 30);
    expect(aggros).toEqual([]);
    expect(monster.pos.x).toBeGreaterThan(700); // 没冲过来

    run.hero.pos.x = 700;
    run.hero.pos.y = 70;
    drive(run, 1);
    expect(aggros).toEqual([{ id: monster.id, monsterId: 'gt_ghost_soldier' }]);
    const x0 = monster.pos.x;
    // 追击过程中最近贴到攻击距离内（attackRangeX 46 + 玩家半宽 16）；被打的玩家会被击退，所以取最小间距
    let minGap = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 300; i++) {
      run.step(DT, idleFrame());
      minGap = Math.min(minGap, monster.pos.x - run.hero.pos.x);
    }
    expect(monster.pos.x).toBeLessThan(x0 - 50);
    expect(minGap).toBeGreaterThan(0);
    expect(minGap).toBeLessThanOrEqual(46 + run.hero.body.hw + 1);
    expect(run.hitsTaken).toBeGreaterThan(0);
    expect(run.hero.hp).toBeLessThan(run.hero.maxHp);
  });

  it('站桩物（封印柱）：不动、不出手', () => {
    const { run } = arena('gt_ghost_soldier', { x: 1400, y: 20 });
    const pillar = run.spawnMonster('gt_seal_pillar', 900, 24, { summonedBy: 1 });
    if (!pillar) throw new Error('封印柱应能召唤');
    drive(run, 120);
    expect(pillar.pos.x).toBe(900);
    expect(pillar.pos.y).toBe(24);
    expect(run.world.casts.has(pillar.id)).toBe(false);
    expect(pillar.state === 'idle' || pillar.state === 'move').toBe(true);
  });

  it('远程（小恶灵）：射程内站定施放投射物；玩家贴脸（< 偏好距离 × 0.7）就后退拉开', () => {
    const { run, monster } = arena('gt_ghost_wisp', { x: 900, y: 70 }, { heroX: 600 });
    const projectiles = collectSim<{ skillId: string }>(run, 'projectile:spawn');
    const wisp = getMonster('gt_ghost_wisp')!;
    drive(run, 200);
    expect(projectiles.some((projectile) => projectile.skillId === 'ms_spit')).toBe(true);
    // 站定时横向不动（射程 340 内、偏好 220 之外）
    expect(Math.abs(monster.pos.x - 900)).toBeLessThan(12);

    run.hero.pos.x = monster.pos.x - 100;
    run.hero.pos.y = monster.pos.y;
    const x0 = monster.pos.x;
    drive(run, 90);
    expect(monster.pos.x).toBeGreaterThan(x0 + 20);
    expect(monster.pos.x - run.hero.pos.x).toBeGreaterThanOrEqual(wisp.ai.preferredRangeX! * 0.7 - 1);
  });

  it('精英 / 绿名（石棺·气功）：带可破霸体——挨打不掉动作、不被击退；霸体值打空 → 硬直 + 霸体失效，ELITE_ARMOR_REARM_TICKS 后重装', () => {
    const { run, monster, record, events } = arena('gt_sarcophagus_nen', { x: 900, y: 70 }, { tank: true, heroX: 800 });
    const armor = collect<{ id: number; monsterId: string; broken: boolean }>(events, 'monster:armor');
    expect(monster.superArmor).toBe(true);
    expect(monster.superArmorHits).toBe(record.def.elite?.superArmorHits ?? 3);
    const hp0 = monster.hp;
    const hit = (): void => {
      run.world.applyHit(run.hero, monster, trueHit, null, NO_MODIFIERS, 0, 0, 1);
    };
    const vx = monster.vel.x;
    hit();
    hit();
    // 真实伤害不吃防御，但仍吃暴击（毕业面板物暴 50%）：两下 10 点 = 20，暴击一下 15
    expect(hp0 - monster.hp).toBeGreaterThanOrEqual(20);
    expect(hp0 - monster.hp).toBeLessThanOrEqual(30);
    expect(monster.state).not.toBe('hit');
    expect(monster.vel.x).toBe(vx); // 没被击退
    expect(armor).toEqual([]);

    hit();
    expect(armor).toEqual([{ id: monster.id, monsterId: 'gt_sarcophagus_nen', broken: true }]);
    expect(monster.superArmor).toBe(false);
    expect(monster.superArmorBase).toBe(false);
    expect(monster.hitstunTicks).toBeGreaterThanOrEqual(60);
    expect(monster.state).toBe('hit');
    expect(record.brain.armorBroken).toBe(true);

    // 期间怪物还在打英雄（命中有顿帧，顿帧里霸体重装倒计时不走），多留余量
    drive(run, ELITE_ARMOR_REARM_TICKS + 90);
    expect(record.brain.armorBroken).toBe(false);
    expect(monster.superArmor).toBe(true);
    expect(monster.superArmorHits).toBe(3);
    expect(armor.at(-1)).toMatchObject({ broken: false });
  });
});

describe('MonsterBrain · 行为', () => {
  it('假死再站起（石棺·鬼泣）：第一次死亡不计击杀、房间不清；60 tick 后 30% 血站起；再杀才算', () => {
    const { run, monster, events } = arena('gt_sarcophagus_slayer', { x: 900, y: 70 }, { tank: true, heroX: 120 });
    const revives = collect<{ id: number; monsterId: string; hpPct: number }>(events, 'monster:revive');
    run.killEntity(monster.id);
    expect(monster.state).toBe('dead');
    expect(run.kills).toBe(0);
    drive(run, 30);
    expect(run.phase).toBe('room');
    drive(run, 30);
    expect(revives).toEqual([{ id: monster.id, monsterId: 'gt_sarcophagus_slayer', hpPct: 30 }]);
    expect(isAlive(monster)).toBe(true);
    expect(monster.hp).toBe(Math.round((monster.maxHp * 30) / 100));
    expect(run.phase).toBe('room');

    monster.invulnerableTicks = 0; // 站起带 60 tick 无敌
    run.killEntity(monster.id);
    expect(run.kills).toBe(1);
    drive(run, 2);
    expect(run.phase).toBe('cleared'); // 竞技场只有一房：清空即通关结算
  });

  it('自爆恶灵：追到身边点燃引信（40 tick 红框，跟着自己）→ 爆炸真实伤害 → 自己消失；noLoot 不计击杀', () => {
    const { run, monster, events } = arena('gt_bomb_ghost', { x: 300, y: 70 }, { heroX: 120, block: true });
    const zones = collect<{ kind: string; telegraphTicks: number; team: string }>(events, 'zone:spawn');
    drive(run, 150);
    const fuse = zones.find((zone) => zone.kind === 'explosion');
    expect(fuse).toMatchObject({ telegraphTicks: 40, team: 'enemy' });
    expect(monster.state).toBe('dead');
    expect(run.hero.hp).toBe(run.hero.maxHp - Math.round(atk(1500) * LV));
    expect(run.kills).toBe(0);
    expect(run.phase).toBe('room');
  });

  it('石棺·气功死亡 → 原地莲花爆炸（30 tick 红框后生效，真实伤害）；离得远就炸不到', () => {
    const near = arena('gt_sarcophagus_nen', { x: 900, y: 70 }, { heroX: 850, block: true });
    const zonesNear = collect<{ kind: string; x: number; telegraphTicks: number }>(near.events, 'zone:spawn');
    near.run.killEntity(near.monster.id);
    expect(zonesNear.at(-1)).toMatchObject({ kind: 'explosion', x: 900, telegraphTicks: 30 });
    drive(near.run, 29);
    expect(near.run.hero.hp).toBe(near.run.hero.maxHp); // 红框期间不结算
    drive(near.run, 16);
    expect(near.run.hero.hp).toBe(near.run.hero.maxHp - Math.round(atk(2200) * LV));

    const far = arena('gt_sarcophagus_nen', { x: 900, y: 70 }, { heroX: 300, block: true });
    far.run.killEntity(far.monster.id);
    drive(far.run, 45);
    expect(far.run.hero.hp).toBe(far.run.hero.maxHp);
  });

  it('石棺·魔法师死亡 → 移动龙卷（180 tick、每 15 tick 结算、朝死亡时朝向飘）', () => {
    const { run, monster } = arena('gt_sarcophagus_loli', { x: 900, y: 70 }, { heroX: 300, block: true });
    const deathX = monster.pos.x;
    const facing = monster.facing;
    run.killEntity(monster.id);
    const tornado = run.zones.find((zone) => zone.kind === 'tornado');
    if (!tornado) throw new Error('应有龙卷区域');
    expect(tornado).toMatchObject({ x: deathX, radius: 70, telegraphTicks: 20, vx: facing * 140, remainingTicks: 180, hitInterval: 15 });
    const x0 = tornado.x;
    drive(run, 40);
    expect(Math.abs(tornado.x - x0)).toBeGreaterThan(10);
  });

  it('船长：周期无敌并召唤自爆恶灵 1 → 3 → 6（每 10s 一轮）', () => {
    const { run, monster, events } = arena('gt_captain', { x: 900, y: 70 }, { tank: true, heroX: 600 });
    const summons = collect<{ monsterId: string; by: number }>(events, 'monster:summon');
    const bombs = (): number => summons.filter((summon) => summon.monsterId === 'gt_bomb_ghost').length;
    drive(run, 1);
    expect(bombs()).toBe(1);
    expect(summons[0]?.by).toBe(monster.id);
    expect(monster.invulnerableTicks).toBeGreaterThan(0);
    // 每 600 tick 一轮；期间船长和自爆怪都在打英雄，命中的顿帧会让大脑倒计时停几拍，所以多推一点
    drive(run, 680);
    expect(bombs()).toBe(1 + 3);
    drive(run, 760);
    expect(bombs()).toBe(1 + 3 + 6);
  });

  it('黑暗恶灵：离得远先瞬移到玩家身旁（monster:blink），贴近后长起手附身 → 命中必流血', () => {
    const { run, monster, events } = arena('gt_dark_spirit', { x: 1400, y: 70 }, { tank: true, heroX: 120, block: true });
    const blinks = collect<{ id: number; fromX: number; toX: number }>(events, 'monster:blink');
    const applied = collect<{ status: string }>(events, 'ailment:applied');
    // 第 1 个大脑 tick 先发现玩家并迈了一步（普通怪进房不自带仇恨），第 2 个 tick 瞬移
    drive(run, 2);
    expect(blinks).toHaveLength(1);
    expect(blinks[0]?.fromX).toBeGreaterThan(1390);
    expect(blinks[0]?.fromX).toBeLessThan(1400);
    expect(Math.abs(monster.pos.x - run.hero.pos.x)).toBeLessThanOrEqual(111);
    expect(monster.pos.y).toBe(run.hero.pos.y);
    drive(run, 400);
    expect(applied.some((event) => event.status === 'bleed')).toBe(true);
  });

  it('封印柱：每秒给布鲁回 0.5%（多根在场分摊）；阶段 2 封印柱崩碎、不再召唤', () => {
    const dungeon = {
      ...arenaDungeon('gt_bru', { x: 1250, y: 70 }),
      id: 'mini-bru',
      bossName: '巨灵布鲁',
      boss: GHOST_TRAIN.boss,
      mechanicId: GHOST_TRAIN.mechanicId,
    };
    const events = bus();
    const run = makeRun(dungeon, { events, hero: TANK });
    const summons = collect<{ monsterId: string }>(events, 'monster:summon');
    const heals = collect<{ amount: number }>(events, 'boss:heal');
    run.start();
    drive(run, 2);
    const boss = run.boss;
    if (!boss) throw new Error('Boss 控制器应已建立');
    drive(run, 95);
    expect(summons.filter((summon) => summon.monsterId === 'gt_seal_pillar')).toHaveLength(3);
    expect(run.countMonstersAlive('gt_seal_pillar')).toBe(3);

    // 60% 血（> 50%，不触发阶段 2）：三根柱子每秒合计回 0.5% = 50（分摊后每根 17）
    boss.entity.hp = 6000;
    const healsBefore = heals.length;
    drive(run, 60);
    const gained = boss.entity.hp - 6000;
    expect(gained).toBeGreaterThanOrEqual(45);
    expect(gained).toBeLessThanOrEqual(110);
    // 设血之后的回血事件之和 = 实际涨的血（Boss 没满血，回多少涨多少）
    expect(heals.slice(healsBefore).reduce((sum, heal) => sum + heal.amount, 0)).toBe(gained);

    boss.entity.hp = boss.entity.maxHp * 0.45;
    drive(run, 1);
    expect(boss.phaseIndex).toBe(1);
    for (const pillar of run.monstersOf('gt_seal_pillar')) expect(pillar.entity.state).toBe('dead');
    drive(run, 200);
    expect(run.countMonstersAlive('gt_seal_pillar')).toBe(0);
    expect(summons.filter((summon) => summon.monsterId === 'gt_seal_pillar')).toHaveLength(3);
  });

  it('船长的安全地带：跟随船长；地带外每秒掉 2% 最大 HP（直接扣血，不吃无敌），地带内不掉', () => {
    const dungeon = { ...arenaDungeon('gt_captain', { x: 1250, y: 70 }), mechanicId: GHOST_TRAIN.mechanicId };
    const run = makeRun(dungeon, { hero: TEST_HERO });
    run.start();
    run.hero.pos.x = 120;
    run.hero.invulnerableTicks = 9999; // 隔离船长的普攻：安全地带走 damageHeroDirect，不看无敌
    drive(run, 2);
    const zone = run.mechanicState.safeZone as { active: boolean; x: number; y: number; radius: number; ownerId: number | undefined } | undefined;
    expect(zone).toMatchObject({ active: true, x: 1250, radius: 150 });
    const hp0 = run.hero.hp;
    drive(run, 45);
    const lost = hp0 - run.hero.hp;
    expect(lost).toBeGreaterThanOrEqual(250);
    expect(lost).toBeLessThanOrEqual(400);

    run.hero.pos.x = zone!.x;
    run.hero.pos.y = zone!.y;
    const hp1 = run.hero.hp;
    drive(run, 60);
    expect(run.hero.hp).toBe(hp1);
  });
});

describe('异常状态 · 宿主接线', () => {
  it('怪命中附带异常（必中流血）→ ailment:applied + 玩家上 ail_bleed；5s 内 10 跳共 3500 后到期', () => {
    const bleeder: MonsterDef = { ...getMonster('gt_ghost_soldier')!, id: 't_bleeder', name: '测试放血者', ailments: { bleed: 1 } };
    const { run, monster, events } = arena('t_bleeder', { x: 900, y: 70 }, { tank: true, monsters: new Map([...MONSTER_REGISTRY, [bleeder.id, bleeder] as const]) });
    const applied = collect<{ id: number; status: string; buffId: string }>(events, 'ailment:applied');
    run.world.applyHit(monster, run.hero, { damageType: 'true', damageFlat: 100, hitstunTicks: 1, hitstopTicks: 0 }, null, NO_MODIFIERS, 0, 0, 1);
    expect(applied).toEqual([{ id: run.hero.id, status: 'bleed', buffId: 'ail_bleed' }]);
    expect(run.hero.buffs.has('ail_bleed')).toBe(true);
    const hp0 = run.hero.hp;
    drive(run, 300);
    expect(hp0 - run.hero.hp).toBeGreaterThanOrEqual(3500);
    expect(run.hero.buffs.has('ail_bleed')).toBe(false);
  });

  it('玩家给怪上异常按抗性掷骰：抗性 1 必被抗住（ailment:resisted、不上 buff）；无抗性则冰冻 1.5s（不能行动）后恢复', () => {
    const base = getMonster('gt_ghost_soldier')!;
    const frozen: MonsterDef = { ...base, id: 't_freezable', name: '测试冰靶', resist: {}, behaviors: ['stationary'], speed: { x: 0, y: 0 } };
    const immune: MonsterDef = { ...frozen, id: 't_freeze_immune', name: '测试冰抗靶', resist: { freeze: 1 } };
    const monsters = new Map([...MONSTER_REGISTRY, [frozen.id, frozen], [immune.id, immune]] as const);
    const { run, events } = arena('t_freezable', { x: 900, y: 70 }, { tank: true, monsters });
    const target = run.monsters[0]!.entity;
    const immuneEntity = run.spawnMonster('t_freeze_immune', 1300, 70, { summonedBy: 1 });
    if (!immuneEntity) throw new Error('冰抗靶应能召唤');
    const applied = collect<{ id: number; status: string }>(events, 'ailment:applied');
    const resisted = collect<{ id: number; status: string }>(events, 'ailment:resisted');

    run.world.applyBuff(immuneEntity, run.hero, 'ail_freeze');
    expect(resisted).toEqual([{ id: immuneEntity.id, status: 'freeze' }]);
    expect(immuneEntity.buffs.has('ail_freeze')).toBe(false);
    expect(applied).toEqual([]);

    run.world.applyBuff(target, run.hero, 'ail_freeze');
    expect(applied).toEqual([{ id: target.id, status: 'freeze', buffId: 'ail_freeze' }]);
    expect(target.buffs.has('ail_freeze')).toBe(true);
    drive(run, 5);
    expect(target.state).toBe('hit');
    expect(canAct(target)).toBe(false);
    drive(run, 100);
    expect(target.buffs.has('ail_freeze')).toBe(false);
    expect(canAct(target)).toBe(true);
  });
});
