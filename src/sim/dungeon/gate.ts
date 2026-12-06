/**
 * 入场门槛（纯规则层）：等级 / 疲劳 / 抗魔值 / 门票。
 * 数值依据 dungeons.md §1 与 formulas.md §6。抗魔奖惩直接复用 src/sim/stats/panel.ts 的 antiMagicFactor()
 * （高于门槛最多 +20%，低于门槛最多 −70%），这里只换算成攻击 / HP 两个倍率给 DungeonRun 用。
 */

import { antiMagicFactor as panelAntiMagicFactor } from '../stats/panel';
import { DIFFICULTY_NAMES, DIFFICULTY_TABLE, type AntiMagicFactor, type DungeonDef, type DungeonDifficulty, type GateProfile, type GateRejection, type GateResult } from './schema';

export interface GateRequirementView {
  readonly difficulty: DungeonDifficulty;
  readonly level: number;
  readonly fatigue: number;
  readonly antiMagic: number | undefined;
  readonly ticket: string | undefined;
}

/** 某副本某难度的门槛（副本表覆盖难度表） */
export function gateOf(dungeon: DungeonDef, difficulty: DungeonDifficulty): GateRequirementView {
  const gate = dungeon.gates[difficulty];
  const table = DIFFICULTY_TABLE[difficulty];
  return {
    difficulty,
    level: gate?.level ?? dungeon.entryLevel,
    fatigue: gate?.fatigue ?? 0,
    antiMagic: gate?.antiMagic ?? table.antiMagic,
    ticket: gate?.ticket,
  };
}

/** 抗魔值奖惩 → 攻击 / HP 倍率（formulas §6；伤害侧由 CombatWorld.antiMagicThreshold 再算一次，这里只给 HP / 显示用） */
export function antiMagicFactor(antiMagic: number, threshold: number | undefined): AntiMagicFactor {
  const { bonus, penalty } = panelAntiMagicFactor(antiMagic, threshold);
  return { atkMult: 1 + bonus - penalty, hpMult: 1 - penalty };
}

/**
 * 门槛检查。返回通过（含抗魔倍率）或被拒原因 + 中文提示。
 * 抗魔低于门槛不拒绝，只惩罚（formulas §6：画面右侧显示惩罚）；
 * 门票一期远古本只提示不拦截（dungeons.md 标「待确认」）。
 */
export function checkGate(dungeon: DungeonDef, difficulty: string, profile: GateProfile): GateResult {
  if (!(difficulty in DIFFICULTY_TABLE)) {
    return { ok: false, reason: 'unknownDifficulty', message: `未知难度：${difficulty}` };
  }
  const diff = difficulty as DungeonDifficulty;
  if (!dungeon.difficulties.includes(diff)) {
    return { ok: false, reason: 'unknownDifficulty', message: `${dungeon.name} 没有「${DIFFICULTY_NAMES[diff]}」难度` };
  }
  const gate = gateOf(dungeon, diff);
  if (profile.level < gate.level) {
    return { ok: false, reason: 'level', message: `等级不足：需要 ${gate.level} 级，当前 ${profile.level} 级` };
  }
  if (profile.fatigue < gate.fatigue) {
    return { ok: false, reason: 'fatigue', message: `疲劳不足：需要 ${gate.fatigue}，当前 ${profile.fatigue}` };
  }
  return { ok: true, antiMagicFactor: antiMagicFactor(profile.antiMagic ?? 0, gate.antiMagic) };
}

/** 抗魔是否低于门槛（UI 显示惩罚用） */
export function isAntiMagicPenalized(dungeon: DungeonDef, difficulty: DungeonDifficulty, antiMagic: number | undefined): boolean {
  const threshold = gateOf(dungeon, difficulty).antiMagic;
  return threshold !== undefined && threshold > 0 && (antiMagic ?? 0) < threshold;
}

export type { GateRejection, GateResult };
