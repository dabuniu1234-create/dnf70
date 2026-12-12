import type { CombatEntity } from '../sim/core/entity';
import type { MonsterAiState } from '../sim/monster-ai';

// 四列三行，朝左。各帧脚点居中，漂浮怪的离地高度由表现层补足。
export const GHOST_FRAME = { width: 384, height: 320, anchorY: 304, artHeight: 224 };

function art(name: string, id: string, height: number, hover = 0) {
  return { name, id, height, hover, key: 'ghost-train:' + id, path: './assets/monsters/ghost-train/' + id + '.png' };
}

export const GHOST_TRAIN_ART = [
  art('诅咒水手', 'sailor', 76),
  art('亡灵炮手', 'gunner', 74),
  art('幽灵船员', 'lantern', 78, 6),
  art('恶灵水手长', 'boatswain', 94),
  art('鬼魂随从', 'familiar', 48, 20),
  art('深渊鬼火', 'wisp', 42, 24),
  art('列车长拉宾特', 'conductor', 107),
  art('巨灵布鲁', 'colossus', 144, 5),
] as const;

export type GhostArt = typeof GHOST_TRAIN_ART[number];
export function ghostArtFor(dungeon: string, name: string) {
  return dungeon === 'ghost-train' ? GHOST_TRAIN_ART.find(spec => spec.name === name) : undefined;
}

/** 读 AI 的实际倒计时，命中帧从后摇开始算，受击优先中断动作。 */
export function ghostFrameFor(
  entity: Pick<CombatEntity, 'state' | 'stateTicks' | 'hitstunTicks'>,
  ai: Pick<MonsterAiState, 'windupTicks' | 'windupMaxTicks' | 'recoveryTicks'>,
): number {
  const { state, stateTicks } = entity;
  if (state === 'dead' || state === 'down') return 11;
  if (state === 'hit' || state === 'airborne' || entity.hitstunTicks > 0) return 10;
  if (ai.windupTicks > 0) return ai.windupTicks > ai.windupMaxTicks / 2 ? 6 : 7;
  if (ai.recoveryTicks > 0) return ai.recoveryTicks > 6 ? 8 : 9;
  if (state === 'move') return 2 + Math.floor(stateTicks / 7) % 4;
  return Math.floor(stateTicks / 22) % 2;
}
