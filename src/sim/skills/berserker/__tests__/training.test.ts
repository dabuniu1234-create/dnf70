/**
 * 训练场演示（规则层 · 2026-12-18 重构规格）：
 *   1) 进图默认自动永久常驻 暴走 / 血之狂暴 / 嗜血（不扣血、不自然掉血、移速 +20%）；
 *   2) 血气页（默认）：X 普攻四段 + 槽 1..7 输出 + 槽 8 死亡抗拒 + Z 上挑；
 *   3) 觉醒页：槽 1..8（三段斩 / 银光落刃 / 灭魂 / 大怒气 / 浴血 / 血陨 / 魔狱血刹 / 血魔弑天）+ Z 上挑；
 *   4) 切页循环：血气页 ↔ 觉醒页，双刀形态在两页之间保持。
 */

import { describe, expect, it } from 'vitest';
import { COMMAND_SLOT, SLOT_COUNT, SLOT_KEYS, SkillRuntime } from '../../../combat/skills';
import { createEventBus, type SimEvents } from '../../../events';
import { createRng } from '../../../rng';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
import { BERSERKER_ALL_SKILL_DEFS, BERSERKER_SLOT_PAGES, BERSERKER_TRAINING, BZ, BZ_BUFF, BZ_DOUBLE_BLADE_SUFFIX, nextBerserkerSlotPage } from '../../../../data/characters/berserker';
import { baseSkillId } from '../profile';
import { createBerserkerWorld } from '../world';
import { DUMMY_STATS, collect, drive, finishCast, tickUntil, type HitEvent } from './helpers';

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

const STAND_OFFSET: Readonly<Record<string, number>> = { [BZ.yuxueZhinu]: -400, [BZ.moshaXueyun]: -240, [BZ.dabeng]: -60 };
const standOffsetOf = (skillId: string): number => STAND_OFFSET[skillId] ?? -42;
const DOUBLE_BLADE_STANCE_SKILLS: readonly string[] = [BZ.shihunZhishou, BZ.shizijian, BZ.nuqi];

function settle(world: ReturnType<typeof trainingWorld>['world'], hero: ReturnType<typeof trainingWorld>['hero'], target: ReturnType<typeof trainingWorld>['dummies'][number]): void {
  const used = tickUntil(
    world,
    hero,
    () => world.areas.length === 0 && target.state === 'idle' && target.invulnerableTicks === 0 && !world.casts.has(hero.id),
    1200,
  );
  expect(used, '上一招应在预期 tick 内收尾').toBeGreaterThanOrEqual(0);
}

describe('狂战士 · 训练场演示（重构规格）', () => {
  it('进图自动永久常驻 暴走 / 血之狂暴 / 嗜血，不扣血、不自然掉血、移速 +20%', () => {
    const { world, hero } = trainingWorld();
    expect(hero.skills?.slots).toHaveLength(SLOT_COUNT);
    expect(hero.hp).toBe(hero.maxHp);
    for (const id of [BZ_BUFF.baozou, BZ_BUFF.xuezhiKuangbao, BZ_BUFF.shixue]) expect(hero.buffs.has(id), id).toBe(true);
    drive(world, hero, 180);
    expect(hero.hp).toBe(hero.maxHp);
    const base = resolveTuning(defaultTuningValues());
    expect(world.tuningFor(hero, base).moveSpeed).toBeCloseTo(320 * 1.2, 5);
  });

  it('血气页 + 觉醒页：X 普攻四段 + 两页 16 个输出主动 + Z 上挑全部命中木桩，死亡抗拒残血可用', () => {
    const { world, events, hero, dummies } = trainingWorld();
    const target = dummies[1]!;
    const hits = collect<HitEvent>(events, 'combat:hit');

    // —— X 普攻四段 ——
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

    // —— 逐页施放所有非空技能槽 ——
    const pages: ('damage' | 'blood')[] = ['damage', 'blood'];
    for (const page of pages) {
      world.setSlotPage(hero, page);
      for (let slot = 1; slot < SLOT_COUNT; slot++) {
        const skillId = hero.skills?.slots[slot];
        if (!skillId) continue;
        const base = baseSkillId(skillId);
        // 觉醒页 Z 槽与血气页相同都是上挑，避免重复冷却阻塞
        if (page === 'blood' && slot === COMMAND_SLOT) continue;
        settle(world, hero, target);
        if (base === BZ.siwangKangju) {
          hero.hp = hero.maxHp * 0.2;
          const cast = world.tryCast(hero.id, slot);
          expect('rejected' in cast).toBe(false);
          finishCast(world, hero);
          expect(hero.buffs.has(BZ_BUFF.siwangKangju)).toBe(true);
          hero.hp = hero.maxHp;
          continue;
        }
        hero.pos.x = target.pos.x + standOffsetOf(base);
        hero.vel.x = 0;
        const before = hits.length;
        const cast = world.tryCast(hero.id, slot);
        expect('rejected' in cast, `${page}:${SLOT_KEYS[slot]}（${skillId}）被拒：${'rejected' in cast ? cast.rejected : ''}`).toBe(false);
        finishCast(world, hero);
        settle(world, hero, target);
        const mine = hits.slice(before).filter((hit) => hit.targetId === target.id && baseSkillId(hit.skillId ?? '') === base);
        expect(mine.length, `${page}:${SLOT_KEYS[slot]} ${base} 应命中木桩`).toBeGreaterThan(0);
      }
    }
  });

  it('切页循环：血气页 → 觉醒页 → 血气页；双刀形态在两页之间保持，Z 上挑始终固定', () => {
    const { world, hero } = trainingWorld();
    expect(nextBerserkerSlotPage('damage')).toBe('blood');
    expect(nextBerserkerSlotPage('blood')).toBe('damage');
    const stanced = (page: readonly (string | null)[]): (string | null)[] =>
      page.map((id) => (id !== null && DOUBLE_BLADE_STANCE_SKILLS.includes(id) ? `${id}${BZ_DOUBLE_BLADE_SUFFIX}` : id));
    let page: keyof typeof BERSERKER_SLOT_PAGES = 'damage';
    for (let i = 0; i < 3; i++) {
      page = nextBerserkerSlotPage(page);
      world.setSlotPage(hero, page);
      expect(hero.skills?.slots).toEqual(stanced(BERSERKER_SLOT_PAGES[page]));
      expect(hero.skills?.slots[COMMAND_SLOT]).toBe(BZ.uppercut);
    }
  });
});
