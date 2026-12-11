/**
 * 武器强化 / 增幅伤害乘区 · 纯规则层（docs/design/amplify-rework-spec.md §2，用户 2026-12-08 确认；上限 2026-12-11 扩到 +25；
 * 2026-12-11 起武器**强化**与增幅同乘区——此前只有带红字的增幅进乘区，强化对伤害没有任何影响）。
 *
 * - +1~+10 每级 ×1.05 叠乘，+11~+25 每级 ×1.10 叠乘：+10 = 1.05^10 ≈ 1.629，+15 = 1.05^10 × 1.10^5 ≈ 2.623，+20 = 1.05^10 × 1.10^10 ≈ 4.225，+25 = 1.05^10 × 1.10^15 ≈ 6.804；
 * - +16~+25 为项目 ※ 设计值（2026-12-11 用户要求上限扩到 +25；线性外推 +15 的增量，乘区延续 +11 起的每级 ×1.10）；
 * - 乘在**最终伤害**上（所有乘区之后、白字之前，见 stats/damage.ts computeDamage 的 amplifyMultiplier）；
 * - 只读**武器部位**的强化 / 增幅等级（取较大者，装备层读法见 equipment/loadout.ts weaponAmplifyOf）；非武器部位强化 / 增幅不进伤害。
 */

import { AMPLIFY_MAX } from '../equipment/amplify';

/** 低段（+1~+10）每级倍率 */
export const AMPLIFY_LOW_STEP = 1.05;
/** 高段（+11~+25）每级倍率 */
export const AMPLIFY_HIGH_STEP = 1.1;
/** 低段上限 */
export const AMPLIFY_LOW_MAX = 10;
/** 乘区认的增幅上限（与 equipment/amplify.ts AMPLIFY_MAX 一致） */
export const AMPLIFY_DAMAGE_MAX = AMPLIFY_MAX;

/** 武器增幅对总伤害的乘区：+1~+10 每级 ×1.05 叠乘；+11~+25 每级 ×1.10 叠乘（负数 / 小数向下取整并夹在 0..AMPLIFY_DAMAGE_MAX） */
export function amplifyDamageMultiplier(weaponAmplify: number): number {
  const level = Number.isFinite(weaponAmplify) ? weaponAmplify : 0;
  const a = Math.max(0, Math.min(AMPLIFY_DAMAGE_MAX, Math.floor(level)));
  const low = Math.min(a, AMPLIFY_LOW_MAX);
  const high = Math.max(0, a - AMPLIFY_LOW_MAX);
  return Math.pow(AMPLIFY_LOW_STEP, low) * Math.pow(AMPLIFY_HIGH_STEP, high);
}
