/**
 * 狂战士测试公用：世界 / 英雄 / 木桩 / 驱动。
 * 不 import src/data/skills/index.ts 与 src/data/buffs.ts（它们依赖其它角色成员正在改的模块），buff 注册表由 createBerserkerWorld 自带。
 */

import { KNOCKBACK_FRICTION } from '../../../core/body';
import { canAct, type CombatEntity, type EntitySpawn } from '../../../core/entity';
import { isStunned } from '../../../core/state-machine';
import { createEventBus, type SimEvents } from '../../../events';
import type { Action } from '../../../input';
import { createRng } from '../../../rng';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
import { SkillRuntime, type SkillDef } from '../../../combat/skills';
import { addLayers, createBlock, defineLayer, withLayer } from '../../../stats/block';
import { entityStatsFromBlock } from '../../../stats/panel';
import { BERSERKER_ALL_SKILL_DEFS, BERSERKER_BLOCK, BERSERKER_SLOTS, BERSERKER_TRAINING } from '../../../../data/characters/berserker';
import { createBerserkerWorld, type BerserkerCombatWorld } from '../world';

export const DT = 1 / 60;

/** 测试用：物暴 / 魔暴 0 的狂战士 block（伤害断言不受随机暴击影响；其它层原样保留） */
export const NO_CRIT_BLOCK = withLayer(BERSERKER_BLOCK, 'equipment', addLayers(BERSERKER_BLOCK.equipment, defineLayer({ pcrit: -35, mcrit: -5 })));
export const NO_CRIT_STATS = entityStatsFromBlock(NO_CRIT_BLOCK);

/** 木桩：0 防御 / 0 属抗 / 70 级 / 5000 万 HP（二觉全套连招也打不死） */
export const DUMMY_STATS = entityStatsFromBlock(createBlock({ level: 70, base: { hp: 50_000_000, pdef: 0, mdef: 0 } }));

/** 测试用轻击：1% 物理百分比，无固伤 → 用来观察吸血 / 条件增幅等与技能无关的机制 */
export const TEST_TAP: SkillDef = {
  id: 'bz_test_tap',
  name: '测试轻击',
  type: 'melee',
  frame: { startup: 2, active: 2, recovery: 4 },
  cooldownTicks: 0,
  mpCost: 0,
  hit: { damagePercent: 1, damageType: 'physical', hitstopTicks: 0, hitstunTicks: 6, knockbackDistance: 0 },
  range: { reach: 50, depth: 40, z0: 0, z1: 60 },
};

export function makeWorld(slots: readonly (string | null)[] = BERSERKER_SLOTS, extraSkills: readonly SkillDef[] = [], persistentBuffs = false) {
  const events = createEventBus<SimEvents>();
  const skills = new Map<string, SkillDef>([...BERSERKER_ALL_SKILL_DEFS, ...extraSkills].map((def) => [def.id, def] as const));
  const world: BerserkerCombatWorld = createBerserkerWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(7),
    events,
    skills,
    buffs: [],
    persistentBuffs,
  });
  const hero = world.spawn({
    kind: 'player',
    name: BERSERKER_TRAINING.name,
    pos: { x: 200, y: 70 },
    stats: NO_CRIT_STATS,
    skills: new SkillRuntime(slots),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
  return { world, events, hero, skills };
}

/** 7 格都放同一个技能（slot 1..6），方便逐技能测试 */
export function slotsOf(skillId: string, basic: string | null = null): readonly (string | null)[] {
  return [basic, skillId, skillId, skillId, skillId, skillId, skillId];
}

export function spawnDummy(world: BerserkerCombatWorld, x = 240, y = 70, extra: Partial<EntitySpawn> = {}): CombatEntity {
  return world.spawn({ kind: 'dummy', name: '木桩', pos: { x, y }, stats: DUMMY_STATS, body: { hw: 18, hd: 8, z0: 0, z1: 56 }, ...extra });
}

/** 像场景一样驱动：顿帧中只推进世界；英雄不能行动时由世界积分其运动，再推进世界 */
export function drive(world: BerserkerCombatWorld, hero: CombatEntity, ticks: number, held?: ReadonlySet<Action>): void {
  for (let i = 0; i < ticks; i++) {
    if (world.hitStopTicks > 0) {
      world.step(DT, held);
      continue;
    }
    const acting = canAct(hero) && !world.casts.has(hero.id);
    if (!acting) world.stepBody(hero, DT, isStunned(hero.state) ? KNOCKBACK_FRICTION : undefined);
    world.step(DT, held);
  }
}

/** 驱动到条件满足（最多 max tick），返回用掉的 tick；超时返回 -1 */
export function tickUntil(world: BerserkerCombatWorld, hero: CombatEntity, predicate: () => boolean, max = 900, held?: ReadonlySet<Action>): number {
  for (let i = 0; i < max; i++) {
    if (predicate()) return i;
    drive(world, hero, 1, held);
  }
  return -1;
}

/** 驱动到施放结束（无进行中施放且回到可行动） */
export function finishCast(world: BerserkerCombatWorld, hero: CombatEntity, held?: ReadonlySet<Action>, max = 1200): number {
  const used = tickUntil(world, hero, () => !world.casts.has(hero.id) && canAct(hero), max, held);
  if (used < 0) throw new Error('施放未在预期 tick 内结束');
  // 让施放结束后的 onCastFinished 钩子跑一遍
  drive(world, hero, 1, held);
  return used;
}

export type HitEvent = SimEvents['combat:hit'];

export function collect<T>(events: ReturnType<typeof createEventBus<SimEvents>>, type: keyof SimEvents & string): T[] {
  const out: T[] = [];
  events.on(type, (payload) => {
    out.push(payload as T);
  });
  return out;
}

/** 对某个目标按顺序取命中伤害 */
export function damagesOn(hits: readonly HitEvent[], targetId: number): number[] {
  return hits.filter((hit) => hit.targetId === targetId).map((hit) => hit.damage);
}

export function rejectedReason(result: { rejected?: string } | object): string | undefined {
  return 'rejected' in result ? (result.rejected as string | undefined) : undefined;
}
