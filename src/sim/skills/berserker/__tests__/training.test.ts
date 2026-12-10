/**
 * 训练场演示（规则层）：与 GameScene 同一套接法——createBerserkerWorld + BERSERKER_TRAINING（毕业面板 + 默认键位），
 * 木桩位置同 src/data/training.ts 的 TRAINING_DUMMY_SPAWNS（这里不 import 该文件：它依赖剑魂成员正在改的注册表）。
 *   1) 进本自动 buff：暴走 / 血之狂暴 / 嗜血 生效，移速调参 +20%；
 *   2) 输出页：X 普攻四段 → A S D F G H Q W E R T Y Z 逐键可按，13 个输出技每个都命中木桩；
 *   3) 血气页：7 暴走 / 8 血之狂暴 / 9 嗜血 / 0 死亡抗拒 逐键可按（死亡抗拒要低血），键 1–6、Z 仍是输出技；
 *   4) 切页循环：输出页 ↔ 血气页。
 * 木桩用 5000 万 HP（训练场的 50 万木桩一套二觉连招会打死、1.5s 后重生，由表现层负责），方便在一根木桩上看完整套键位。
 */

import { describe, expect, it } from 'vitest';
import { SLOT_COUNT, SLOT_KEYS, SkillRuntime } from '../../../combat/skills';
import { createEventBus, type SimEvents } from '../../../events';
import { createRng } from '../../../rng';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
import { BERSERKER_ALL_SKILL_DEFS, BERSERKER_SLOT_PAGES, BERSERKER_TRAINING, BZ, BZ_BUFF, BZ_DOUBLE_BLADE_SUFFIX, nextBerserkerSlotPage } from '../../../../data/characters/berserker';
import { baseSkillId } from '../profile';
import { createBerserkerWorld } from '../world';
import { DUMMY_STATS, collect, drive, finishCast, tickUntil, type HitEvent } from './helpers';

/** 同 src/data/training.ts TRAINING_DUMMY_SPAWNS */
const TRAINING_DUMMY_POSITIONS: readonly { x: number; y: number }[] = [
  { x: 520, y: 40 },
  { x: 760, y: 70 },
  { x: 1000, y: 105 },
];

function trainingWorld(seed = 1) {
  const events = createEventBus<SimEvents>();
  const world = createBerserkerWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(seed),
    events,
    skills: new Map(BERSERKER_ALL_SKILL_DEFS.map((def) => [def.id, def] as const)),
    buffs: [],
  });
  const hero = world.spawn({
    kind: 'player',
    name: BERSERKER_TRAINING.name,
    pos: { x: 200, y: 70 },
    stats: BERSERKER_TRAINING.stats,
    skills: new SkillRuntime(BERSERKER_TRAINING.slots),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
  const dummies = TRAINING_DUMMY_POSITIONS.map((pos) => world.spawn({ kind: 'dummy', name: '木桩', pos, stats: DUMMY_STATS, body: { hw: 18, hd: 8, z0: 0, z1: 56 } }));
  return { world, events, hero, dummies };
}

/** 玩家按键前站位（相对目标木桩）：近战贴身 50px；浴血之怒在 400px 前方爆炸；魔煞血陨血球在 240px 前方 */
const STAND_OFFSET: Readonly<Record<string, number>> = { [BZ.yuxueZhinu]: -400, [BZ.moshaXueyun]: -240 };
const standOffsetOf = (skillId: string): number => STAND_OFFSET[skillId] ?? -50;

/** 双刀形态下槽位会换成变体的三个技能（BERSERKER_NUMBERS.doubleBlade.variants 的键） */
const DOUBLE_BLADE_STANCE_SKILLS: readonly string[] = [BZ.shihunZhishou, BZ.shizijian, BZ.nuqi];

/** 等上一招的区域结束、木桩起身无敌过去、英雄回到可行动 */
function settle(world: ReturnType<typeof trainingWorld>['world'], hero: ReturnType<typeof trainingWorld>['hero'], target: ReturnType<typeof trainingWorld>['dummies'][number]): void {
  const used = tickUntil(world, hero, () => world.areas.length === 0 && target.invulnerableTicks === 0 && !world.casts.has(hero.id), 900);
  expect(used, '上一招应在预期 tick 内收尾').toBeGreaterThanOrEqual(0);
}

describe('狂战士 · 训练场演示', () => {
  it('进本自动 buff：暴走 / 血之狂暴 / 嗜血 生效；移速调参 +20%；默认键位 = 输出页', () => {
    const { world, hero } = trainingWorld();
    expect(hero.skills?.slots).toEqual(BERSERKER_SLOT_PAGES.damage);
    expect(hero.skills?.slots).toHaveLength(SLOT_COUNT);
    world.applyOpeningBuffs(hero);
    drive(world, hero, 1);
    for (const id of [BZ_BUFF.baozou, BZ_BUFF.xuezhiKuangbao, BZ_BUFF.shixue]) expect(hero.buffs.has(id), id).toBe(true);
    const base = resolveTuning(defaultTuningValues());
    expect(world.tuningFor(hero, base).moveSpeed).toBeCloseTo(320 * 1.2, 5);
    expect(world.tuningFor(hero, base).depthSpeed).toBeCloseTo(base.depthSpeed * 1.2, 5);
  });

  it('输出页：X 普攻四段 → A S D F G H Q W E R T Y Z 逐键可按，13 个输出技每个都命中木桩', () => {
    const { world, events, hero, dummies } = trainingWorld();
    const target = dummies[1]!;
    const hits = collect<HitEvent>(events, 'combat:hit');
    world.applyOpeningBuffs(hero);
    const hpAfterBuffs = hero.hp;

    // —— X：取消窗口内连按，四段接上 ——
    hero.pos.x = target.pos.x - 36;
    let chains = 1;
    expect('rejected' in world.tryCast(hero.id, 0)).toBe(false);
    for (let i = 0; i < 150 && (world.casts.has(hero.id) || chains < 4); i++) {
      const cast = world.casts.get(hero.id);
      if (cast && chains < 4 && cast.frame >= (cast.def.frame.cancelFrom ?? Infinity)) {
        const next = world.tryCast(hero.id, 0);
        if (!('rejected' in next)) chains++;
      }
      drive(world, hero, 1);
    }
    expect(chains).toBe(4);
    expect(hits.filter((hit) => hit.targetId === target.id && (hit.skillId ?? '').startsWith('bz_basic_'))).toHaveLength(4);
    // 汲血之力（双刀形态 53%）+ 嗜血：每段回血远超单次上限（最大 HP 的 2%）→ 每段恰好回 520
    expect(world.profileOf(hero)?.stats.lifestealHealed).toBe(4 * Math.round(26000 * 0.02));
    expect(hero.hp).toBeGreaterThan(hpAfterBuffs);

    // —— 13 个技能格逐键 ——
    const log: string[] = [];
    for (let slot = 1; slot < SLOT_COUNT; slot++) {
      const skillId = hero.skills?.slots[slot] as string; // 双刀形态下抓头 / 怒气 / 十字斩已是变体 id
      const base = baseSkillId(skillId);
      settle(world, hero, target);
      hero.pos.x = target.pos.x + standOffsetOf(base);
      hero.vel.x = 0;
      const before = hits.length;
      const cast = world.tryCast(hero.id, slot);
      expect('rejected' in cast, `${SLOT_KEYS[slot]}（${skillId}）被拒：${'rejected' in cast ? cast.rejected : ''}`).toBe(false);
      expect('skillId' in cast ? cast.skillId : null).toBe(skillId);
      finishCast(world, hero);
      settle(world, hero, target);
      const mine = hits.slice(before).filter((hit) => hit.targetId === target.id && baseSkillId(hit.skillId ?? '') === base);
      expect(mine.length, `${SLOT_KEYS[slot]} ${base} 应命中木桩`).toBeGreaterThan(0);
      expect(mine.every((hit) => hit.damage > 0)).toBe(true);
      log.push(`${SLOT_KEYS[slot]}=${base}×${mine.length}`);
    }
    expect(log).toHaveLength(SLOT_COUNT - 1);
    // 一页打完仍在双刀形态（60s），HP 成本付得起（血剑 1061 + 大蹦 1790 + 浴血之怒 10%）
    expect(hero.buffs.has(BZ_BUFF.xuezhiKuangbao)).toBe(true);
    expect(hero.hp).toBeGreaterThan(hero.maxHp * 0.3);
    expect(hero.mp).toBe(8000 - 1195);
  });

  it('血气页：7 暴走 / 8 血之狂暴 / 9 嗜血 / 0 死亡抗拒 逐键可按（死亡抗拒要低血）；键 1–6、Z 仍是输出技', () => {
    const { world, events, hero, dummies } = trainingWorld();
    const target = dummies[1]!;
    const hits = collect<HitEvent>(events, 'combat:hit');
    const profile = world.profileOf(hero)!;
    world.setSlotPage(hero, 'blood');
    expect(hero.skills?.slots).toEqual(BERSERKER_SLOT_PAGES.blood);
    const press = (slot: number): void => {
      const cast = world.tryCast(hero.id, slot);
      expect('rejected' in cast, `${SLOT_KEYS[slot]} 被拒：${'rejected' in cast ? cast.rejected : ''}`).toBe(false);
      finishCast(world, hero);
    };

    press(7); // 键 7 暴走
    expect(hero.buffs.has(BZ_BUFF.baozou)).toBe(true);
    press(8); // 键 8 血之狂暴（双刀）
    expect(hero.buffs.has(BZ_BUFF.xuezhiKuangbao)).toBe(true);
    expect(hero.skills?.slots[11]).toBe(`${BZ.shihunZhishou}${BZ_DOUBLE_BLADE_SUFFIX}`);
    expect(hero.skills?.slots[3]).toBe(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`);

    const hpBefore = hero.hp;
    const drainedBefore = profile.stats.hpDrained;
    press(9); // 键 9 嗜血：12% HP
    expect(hero.buffs.has(BZ_BUFF.shixue)).toBe(true);
    expect(hero.hp).toBe(hpBefore - 3120 - (profile.stats.hpDrained - drainedBefore));

    const full = world.tryCast(hero.id, 10); // 键 0 死亡抗拒：满血被拒
    expect('rejected' in full && full.rejected).toBe('state');
    hero.hp = hero.maxHp * 0.2;
    const drainedLow = profile.stats.hpDrained;
    press(10);
    expect(hero.buffs.has(BZ_BUFF.siwangKangju)).toBe(true);
    expect(hero.hp).toBe(hero.maxHp * 0.2 + 8292 - (profile.stats.hpDrained - drainedLow));

    // 键 1–6 与 Z 仍是输出技：键 1 崩山击 照常命中
    settle(world, hero, target);
    hero.pos.x = target.pos.x - 36;
    const before = hits.length;
    press(1);
    expect(hits.slice(before).some((hit) => hit.targetId === target.id && hit.skillId === BZ.bengshan)).toBe(true);
  });

  it('切页循环：输出页 → 血气页 → 输出页；双刀形态在两页之间保持', () => {
    const { world, hero } = trainingWorld();
    expect(nextBerserkerSlotPage('damage')).toBe('blood');
    expect(nextBerserkerSlotPage('blood')).toBe('damage');
    world.applyOpeningBuffs(hero);
    drive(world, hero, 1);
    // 双刀形态下这三格会换成变体（其余格原样）
    const stanced = (page: readonly (string | null)[]): (string | null)[] =>
      page.map((id) => (id !== null && DOUBLE_BLADE_STANCE_SKILLS.includes(id) ? `${id}${BZ_DOUBLE_BLADE_SUFFIX}` : id));
    let page: keyof typeof BERSERKER_SLOT_PAGES = 'damage';
    for (let i = 0; i < 3; i++) {
      page = nextBerserkerSlotPage(page);
      world.setSlotPage(hero, page);
      expect(hero.skills?.slots).toEqual(stanced(BERSERKER_SLOT_PAGES[page]));
    }
    expect(page).toBe('blood');
    expect(hero.skills?.slots[11]).toBe(`${BZ.shihunZhishou}${BZ_DOUBLE_BLADE_SUFFIX}`);
  });
});
