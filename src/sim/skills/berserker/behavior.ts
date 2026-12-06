/**
 * 狂战士按技能拆分的行为契约（纯规则层）。
 *
 * 数据表（src/data/characters/berserker.ts）能表达的：帧数据 / 冷却 / MP / 默认 HitSpec / 范围 / 区域 / 位移 / 蓄力。
 * 这里补数据表表达不了的逻辑，每个技能一个文件（skills/*），通过 BEHAVIORS 按「基础技能 id」登记：
 *   - hitSpecAt(n)：同一施放内对同一目标第 n 次命中（从 0 起）用的 HitSpec（分段伤害 / 对出血目标变化 / 随吸取数变化）
 *   - skipHit(n)：该次命中跳过（血气爆发无嗜血时的段数上限）
 *   - onCast / onCastFrame / onCastFinished：施放成功 / 施放中每步 / 施放结束
 *   - onHitLanded：命中落地后（魔狱血刹形态下普攻附加特殊出血）
 * 静态分段表 BERSERKER_HIT_TABLES 由 resolveHitSpec 统一套用，行为文件的 hitSpecAt 优先。
 */

import type { HitOutcome } from '../../combat/combat';
import type { ActiveCast, HitSpec, SkillDef } from '../../combat/skills';
import type { CombatEntity } from '../../core/entity';
import type { Action } from '../../input';
import { BERSERKER_HIT_TABLES } from '../../../data/characters/berserker';
import { basicBehaviors } from './skills/basics';
import { daxi } from './skills/daxi';
import { miehunZhishou } from './skills/miehun-zhishou';
import { shihunZhishou } from './skills/shihun-zhishou';
import { shixue } from './skills/shixue';
import { shizijian } from './skills/shizijian';
import { xueqiBaofa } from './skills/xueqi-baofa';
import type { BerserkerCombatWorld } from './world';

export interface HitContext {
  world: BerserkerCombatWorld;
  attacker: CombatEntity;
  target: CombatEntity;
  skill: SkillDef;
  /** 技能默认 HitSpec（施放时的 def.hit） */
  spec: HitSpec;
  /** 分段表下标：近战窗口按段序号；区域脉冲按「近战窗口段数 + 脉冲序号」 */
  index: number;
}

export interface CastFinishedInfo {
  chargedTicks: number;
  cast: ActiveCast;
}

export interface SkillBehavior {
  /** 基础技能 id（不含双刀变体后缀） */
  readonly skillId: string;
  /** 分段表下标 index 对应的 HitSpec；返回 undefined = 走静态表 / 技能默认 */
  hitSpecAt?(index: number, ctx: HitContext): HitSpec | undefined;
  /** 该下标的命中是否跳过（不结算、不计数） */
  skipHit?(index: number, ctx: HitContext): boolean;
  /** 施放成功（HP 消耗已扣、冷却已进） */
  onCast?(world: BerserkerCombatWorld, entity: CombatEntity, cast: ActiveCast): void;
  /** 施放中每步（世界推进前；held = 当前按住的动作） */
  onCastFrame?(world: BerserkerCombatWorld, entity: CombatEntity, cast: ActiveCast, held: ReadonlySet<Action> | undefined): void;
  /** 施放动作结束（含被取消 / 受击中断） */
  onCastFinished?(world: BerserkerCombatWorld, entity: CombatEntity, info: CastFinishedInfo): void;
  /** 命中落地（未 miss / 未 skip）之后 */
  onHitLanded?(index: number, ctx: HitContext, outcome: HitOutcome): void;
}

/** 解析分段表下标 index 的 HitSpec：行为文件 → 静态分段表 → 技能默认 */
export function resolveHitSpec(baseSkillId: string, index: number, ctx: HitContext): HitSpec {
  const behavior = BEHAVIORS[baseSkillId];
  const custom = behavior?.hitSpecAt?.(index, ctx);
  if (custom) return custom;
  const entry = BERSERKER_HIT_TABLES[baseSkillId]?.[index];
  return entry ? { ...ctx.spec, ...entry } : ctx.spec;
}

export function behaviorOf(skillId: string): SkillBehavior | undefined {
  return BEHAVIORS[skillId];
}

const ALL: readonly SkillBehavior[] = [...basicBehaviors, shizijian, shihunZhishou, miehunZhishou, daxi, xueqiBaofa, shixue];

export const BEHAVIORS: Readonly<Record<string, SkillBehavior>> = Object.fromEntries(ALL.map((behavior) => [behavior.skillId, behavior] as const));
