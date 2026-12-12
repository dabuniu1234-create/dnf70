/**
 * 武器强化 / 增幅伤害乘区 · 纯规则层（docs/design/amplify-rework-spec.md §2；上限 +25；
 * 武器强化与增幅同乘区，取两者较大等级）。
 *
 * 四段叠乘曲线（2026-12-12 校准，显著放大高强 / 高增幅价值）：
 * - +1~+10：每级 ×1.05（+5%） → +10 = 1.05^10 ≈ 1.629
 * - +11~+15：每级 ×1.10（+10%） → +15 = 1.05^10 × 1.10^5 ≈ 2.623
 * - +16~+20：每级 ×1.15（+15%） → +20 = 2.623 × 1.15^5 ≈ 5.276
 * - +21~+25：每级 ×1.20（+20%） → +25 = 5.276 × 1.20^5 ≈ 13.128
 *
 * - 乘在最终伤害上（所有乘区之后、白字之前，见 stats/damage.ts computeDamage 的 amplifyMultiplier）；
 * - 只读武器部位的强化 / 增幅等级（取较大者，见 equipment/loadout.ts weaponAmplifyOf）；非武器部位不进伤害。
 */

import { AMPLIFY_MAX } from '../equipment/amplify';

/** +1~+10 每级倍率（+5%） */
export const AMPLIFY_LOW_STEP = 1.05;
/** +11~+15 每级倍率（+10%） */
export const AMPLIFY_MID_STEP = 1.1;
/** +16~+20 每级倍率（+15%） */
export const AMPLIFY_HIGH_STEP = 1.15;
/** +21~+25 每级倍率（+20%） */
export const AMPLIFY_TOP_STEP = 1.2;

/** 各分段上限 */
export const AMPLIFY_LOW_MAX = 10;
export const AMPLIFY_MID_MAX = 15;
export const AMPLIFY_HIGH_MAX = 20;

/** 乘区认的增幅上限（与 equipment/amplify.ts AMPLIFY_MAX 一致） */
export const AMPLIFY_DAMAGE_MAX = AMPLIFY_MAX;

/** 武器强化 / 增幅对总伤害的四段叠乘乘区（负数 / 小数向下取整并夹在 0..AMPLIFY_DAMAGE_MAX） */
export function amplifyDamageMultiplier(weaponAmplify: number): number {
  const level = Number.isFinite(weaponAmplify) ? weaponAmplify : 0;
  const a = Math.max(0, Math.min(AMPLIFY_DAMAGE_MAX, Math.floor(level)));
  const low = Math.min(a, AMPLIFY_LOW_MAX);
  const mid = Math.max(0, Math.min(a, AMPLIFY_MID_MAX) - AMPLIFY_LOW_MAX);
  const high = Math.max(0, Math.min(a, AMPLIFY_HIGH_MAX) - AMPLIFY_MID_MAX);
  const top = Math.max(0, a - AMPLIFY_HIGH_MAX);
  return (
    Math.pow(AMPLIFY_LOW_STEP, low) *
    Math.pow(AMPLIFY_MID_STEP, mid) *
    Math.pow(AMPLIFY_HIGH_STEP, high) *
    Math.pow(AMPLIFY_TOP_STEP, top)
  );
}
