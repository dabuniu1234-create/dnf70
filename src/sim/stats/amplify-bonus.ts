/**
 * 武器增幅伤害乘区 · 纯规则层（docs/design/amplify-rework-spec.md §2，用户 2026-12-08 确认）。
 *
 * - +1~+10 每级 ×1.05 叠乘，+11~+15 每级 ×1.10 叠乘：+10 = 1.05^10 ≈ 1.629，+15 = 1.05^10 × 1.10^5 ≈ 2.623；
 * - 乘在**最终伤害**上（所有乘区之后、白字之前，见 stats/damage.ts computeDamage 的 amplifyMultiplier）；
 * - 只读**武器部位**的增幅等级（装备层读法见 equipment/loadout.ts weaponAmplifyOf）；非武器部位增幅不进伤害、只加防御。
 */

/** 低段（+1~+10）每级倍率 */
export const AMPLIFY_LOW_STEP = 1.05;
/** 高段（+11~+15）每级倍率 */
export const AMPLIFY_HIGH_STEP = 1.1;
/** 低段上限 */
export const AMPLIFY_LOW_MAX = 10;
/** 乘区认的增幅上限（与 equipment/amplify.ts AMPLIFY_MAX 一致） */
export const AMPLIFY_DAMAGE_MAX = 15;

/** 武器增幅对总伤害的乘区：+1~+10 每级 ×1.05 叠乘；+11~+15 每级 ×1.10 叠乘（负数 / 小数向下取整并夹在 0..15） */
export function amplifyDamageMultiplier(weaponAmplify: number): number {
  const level = Number.isFinite(weaponAmplify) ? weaponAmplify : 0;
  const a = Math.max(0, Math.min(AMPLIFY_DAMAGE_MAX, Math.floor(level)));
  const low = Math.min(a, AMPLIFY_LOW_MAX);
  const high = Math.max(0, a - AMPLIFY_LOW_MAX);
  return Math.pow(AMPLIFY_LOW_STEP, low) * Math.pow(AMPLIFY_HIGH_STEP, high);
}
