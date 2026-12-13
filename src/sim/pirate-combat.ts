import type { CombatEntity } from './core/entity';
import { isAlive } from './core/entity';
import { DEFAULT_BOUNDS } from './core/body';
import type { MonsterAiState } from './monster-ai';
import { LOOKOUT, TIDE } from './pirate-route';

export const JAVELIN = 'pirate_javelin';
export const THROW_HEIGHT = 38;

const moves = {
  shot: [360, 13, 36], blast: [82, 44, 50], hook: [320, 16, 44],
  song: [260, 90, 48], slam: [160, 60, 42], rush: [320, 18, 40],
  sweep: [235, 47, 44], shoulder: [86, 30, 19], tide: [420, 20, 46],
} as const;
export type PirateMove = keyof typeof moves;
export interface PirateState {
  move?: PirateMove;
  second: boolean;
  sequence: number;
  dash: number;
  struck: boolean;
}

export function initPirate(e: CombatEntity, ai: MonsterAiState) {
  ai.pirate = { second: false, sequence: 0, dash: 0, struck: false };
  if (e.name === '铁盾鲨卫') e.frontalGuard = true;
  if (ai.role === 'boss') e.phaseFloor = Math.ceil(e.maxHp / 2);
}

export function enterCaptainPhase(e: CombatEntity, ai: MonsterAiState, completed: ReadonlySet<number>) {
  const p = ai.pirate;
  if (!p || p.second || ai.role !== 'boss' || !isAlive(e) || e.hp > e.maxHp / 2) return;
  p.second = true;
  p.move = undefined;
  p.sequence = 0;
  e.phaseFloor = undefined;
  ai.windupTicks = ai.cooldownTicks = 0;
  ai.isWindingUp = false;
  e.vel.x = e.vel.y = 0;
  const summon = !completed.has(LOOKOUT);
  const shield = !completed.has(TIDE);
  if (shield) e.barrier = Math.round(e.maxHp * .2);
  ai.recoveryTicks = !shield && !summon ? 100 : 25;
  return { summon, shield };
}

export function pirateMove(name: string, p: PirateState, distance: number): PirateMove | undefined {
  switch (name) {
    case '鱼人枪手': return 'shot';
    case '火药寄居蟹': return 'blast';
    case '银钩菲力': return 'hook';
    case '珊瑚歌者': return p.sequence % 2 ? undefined : 'song';
    case '赤鳞副船长': return 'slam';
    case '巨齿鳄': return 'rush';
    case '黑鳞莫贝尼':
      if (p.second && p.sequence % 2 === 0) return 'tide';
      return distance <= 86 && p.sequence % 3 === 1 ? 'shoulder' : 'sweep';
  }
}

export function pirateRange(move: PirateMove) { return moves[move]; }

export function pirateHit(move: PirateMove, dx: number, dy: number, z: number) {
  const [reach, depth] = moves[move];
  if (move === 'blast' || move === 'slam') return Math.abs(dx) <= reach && Math.abs(dy) <= depth && z < 24;
  if (move === 'song' || move === 'shot') return false;
  if (move === 'rush' || move === 'tide') return Math.abs(dx) <= 42 && Math.abs(dy) <= depth && z < 64;
  return dx >= -10 && dx <= reach && Math.abs(dy) <= depth && z < (move === 'sweep' ? 22 : 70);
}

export function stepRush(e: CombatEntity, p: PirateState, ai: MonsterAiState) {
  const distance = Math.min(16, p.dash);
  const x = e.pos.x + distance * e.facing;
  e.pos.x = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, x));
  p.dash -= distance;
  if (x !== e.pos.x) p.dash = 0;
  if (!p.dash) ai.recoveryTicks = x !== e.pos.x ? 76 : 32;
}
