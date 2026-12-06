/**
 * 异常状态（纯规则层）：灼烧 / 冰冻 / 减速 / 流血 / 中毒。
 *
 * 异常本身是 buff（BuffDef 在 src/data/monsters/statuses.ts）：
 *   灼烧 burn   持续伤害（短时高跳伤）
 *   冰冻 freeze 眩晕标记（不能行动），对 Boss 大概率被抗住
 *   减速 slow   移速 −%
 *   流血 bleed  持续伤害（长时、总伤高）
 *   中毒 poison 持续伤害（长时低跳伤）+ 轻微减速
 * 这里只做 id 映射、概率判定与施加；叠加 / 计时 / 跳伤全部复用 core/buffs。
 */

import type { CombatEntity } from '../core/entity';
import type { CombatWorld } from '../combat/combat';
import type { Rng } from '../rng';
import type { StatusId } from './schema';

export const STATUS_IDS: readonly StatusId[] = ['burn', 'freeze', 'slow', 'bleed', 'poison'];

export const STATUS_NAMES: Readonly<Record<StatusId, string>> = {
  burn: '灼烧',
  freeze: '冰冻',
  slow: '减速',
  bleed: '流血',
  poison: '中毒',
};

export const STATUS_BUFF_IDS: Readonly<Record<StatusId, string>> = {
  burn: 'ail_burn',
  freeze: 'ail_freeze',
  slow: 'ail_slow',
  bleed: 'ail_bleed',
  poison: 'ail_poison',
};

export function statusOfBuffId(buffId: string): StatusId | undefined {
  for (const status of STATUS_IDS) {
    if (STATUS_BUFF_IDS[status] === buffId) return status;
  }
  return undefined;
}

/** 按概率（0..1）掷出本次命中要施加的异常（每种独立判定） */
export function rollAilments(ailments: Readonly<Partial<Record<StatusId, number>>>, rng: Rng): StatusId[] {
  const out: StatusId[] = [];
  for (const status of STATUS_IDS) {
    const chance = ailments[status] ?? 0;
    if (chance > 0 && rng.chance(Math.min(1, chance))) out.push(status);
  }
  return out;
}

export interface AilmentOutcome {
  readonly applied: readonly StatusId[];
  readonly resisted: readonly StatusId[];
}

/**
 * 施加异常。resist = 目标对该异常被抗住的概率（0..1）。
 * 通过 CombatWorld.applyBuff 走正规流程（发 buff:added，叠层规则由 BuffDef 决定）。
 */
export function applyAilments(
  world: CombatWorld,
  target: CombatEntity,
  source: CombatEntity,
  statuses: readonly StatusId[],
  resist: Readonly<Partial<Record<StatusId, number>>> | undefined,
  rng: Rng,
): AilmentOutcome {
  const applied: StatusId[] = [];
  const resisted: StatusId[] = [];
  for (const status of statuses) {
    const chance = resist?.[status] ?? 0;
    if (chance > 0 && rng.chance(Math.min(1, chance))) {
      resisted.push(status);
      continue;
    }
    const buffId = STATUS_BUFF_IDS[status];
    if (world.buffs.has(buffId)) {
      world.applyBuff(target, source, buffId);
      applied.push(status);
    }
  }
  return { applied, resisted };
}
