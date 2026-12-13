import { ROOM } from '../../sim/core/body';

// 60 Hz：平移 0.8 秒、停留 0.9 秒、原路返回 0.8 秒。
const PAN = 48;
export const BOSS_INTRO_TICKS = PAN * 2 + 54;

/** 入场允许镜头看到右侧场景延伸区，结束时回到正常的角色跟随位置。 */
export function bossIntroScrollX(tick: number, width: number, heroX: number, bossX: number): number {
  const t = Math.max(0, Math.min(1, tick / PAN, (BOSS_INTRO_TICKS - tick) / PAN));
  const weight = t * t * (3 - 2 * t);
  const start = Math.max(0, Math.min(ROOM.width - width, heroX - width / 2));
  const end = Math.max(0, bossX - width / 2);
  return start + (end - start) * weight;
}
