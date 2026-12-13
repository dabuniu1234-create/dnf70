import type { MonsterAiState, MonsterStepResult } from './monster-ai';
import { isAlive, type CombatEntity } from './core/entity';
import { DEFAULT_BOUNDS, ROOM } from './core/body';
import { setState, isStunned } from './core/state-machine';
import type { CombatWorld } from './combat/combat';
import { NO_MODIFIERS } from './combat/skills';
import { BELL, CISTERN } from './village-route';

// [起手距离，纵深，蓄力 tick，后摇 tick]
export const villageMoves = {
  bash:[62,28,28,17], bite:[140,24,26,22], claws:[77,28,22,18],
  pool:[275,100,45,26], copy:[350,120,88,36], leap:[224,32,42,52],
  glass:[320,100,43,30], wave:[530,140,55,65], chain:[520,140,60,82],
  charge:[540,33,50,56], crystal:[600,140,65,45],
} as const;
export type Move = keyof typeof villageMoves;
const actions: Record<string, Move> = {
  感染民兵:'bash', 疫病犬:'bite', 染疫盗贼:'claws', 黑水孢子:'pool', 灰烬咒师:'copy',
  刀疤鼠:'leap', 裂镜公爵:'glass', 送葬钟卫:'wave', 蚀风灾兽:'charge',
};
export interface VillageState {
  move: Move;
  time: number;
  second: boolean;
  cycle: number;
  x: number;
  y: number;
  wind: number;
  exposure: number;
  waves: boolean;
  pools: boolean;
  summon: boolean;
  clone: boolean;
  zoneTicks: number;
  zoneX: number;
  zoneY: number;
  dash: number;
  struck: boolean;
  impact: number;
}

export function initVillage(e: CombatEntity, ai: MonsterAiState, done: ReadonlySet<number>, clone = false) {
  ai.village = { move: actions[e.name]!, time: 0, second: false, cycle: 0, x: 0, y: 0,
    wind: 1, exposure: 0, waves: !done.has(BELL), pools: !done.has(CISTERN),
    summon: false, clone, zoneTicks: 0, zoneX: 0, zoneY: 0, dash: 0, struck: false, impact: 0 };
  if (ai.role === 'boss') e.phaseFloor = Math.ceil(e.maxHp / 2);
  ai.cooldownTicks += (e.id % 6) * 5;
}

export const edgePoolWidth = 230;
export const crystalOffsets = [-170, 0, 170];
const clamp = (x: number) => Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, x));

// 蓄力时的光源与出手位置共用高度。各弹种依次为起点高度、终点高度、弧线抬升、碰撞半径。
export const villageShots = {
  pool: [42, 0, 52, 10], copy: [78, 34, 14, 12], glass: [71, 34, 6, 9],
  crystal: [115, 8, 70, 13], wave: [48, 14, 0, 11], chain: [94, 4, 54, 14],
} as const;
export type VillageShot = keyof typeof villageShots;
export function isVillageShot(name: string): name is VillageShot {
  return Object.prototype.hasOwnProperty.call(villageShots, name);
}

function launch(world: CombatWorld, e: CombatEntity, ai: MonsterAiState, move: VillageShot, second = false) {
  const v = ai.village!;
  const [start, end, lift, radius] = villageShots[move];
  const offsets = move === 'crystal' ? crystalOffsets : [move === 'chain' ? (second ? 85 : -85) : 0];
  const ticks = Math.min(42, Math.max(lift >= 50 ? 30 : 18, Math.ceil(Math.hypot(v.x-e.pos.x,v.y-e.pos.y) / 11)));
  const dt = world.stepMs / 1000;
  const duration = ticks * dt;
  const gravity = 8 * lift / (duration * duration);
  for (const offset of offsets) {
    const dx = v.x + offset - e.pos.x;
    // 战斗世界先更新速度再积分位置，补半步使末帧到达预定高度。
    world.spawnWeaponProjectile({
      owner: e, skillId: 'village_' + move, lifetimeTicks: ticks, gravity, radius,
      pos: { x: e.pos.x, y: e.pos.y, z: start },
      vel: { x: dx / duration, y: (v.y - e.pos.y) / duration, z: (end-start)/duration + gravity*(duration+dt)/2 },
      hit: { damageFlat: Math.ceil(ai.attackDamage * (second && move === 'wave' ? .7 : 1)),
        damageType: 'true', hitstopTicks: 2, hitstunTicks: 10, knockbackDistance: 22 },
    }, move === 'pool' ? pos => {
      v.zoneTicks = 150;
      v.zoneX = pos.x;
      v.zoneY = pos.y;
    } : undefined);
  }
}

export function stepVillage(world: CombatWorld, e: CombatEntity, hero: CombatEntity, ai: MonsterAiState): MonsterStepResult {
  const v = ai.village!;
  const result = { attacked: false, hitPlayer: false };
  if (!isAlive(e) || !isAlive(hero)) return result;
  const hit = (strength = 1) => {
    const outcome = world.applyHit(e, hero, { damageFlat: Math.ceil(ai.attackDamage * strength), damageType: 'true',
      hitstopTicks: 2, hitstunTicks: strength < 1 ? 0 : 10, knockbackDistance: strength < 1 ? 0 : 22 },
      null, NO_MODIFIERS, 0, 0, e.facing);
    if (!outcome.missed && !outcome.skipped) result.hitPlayer = true;
  };
  v.time++;
  if (ai.cooldownTicks) ai.cooldownTicks--;
  const boss = ai.role === 'boss';
  const beast = e.name === '蚀风灾兽';
  if (boss && !v.second && e.hp <= Math.ceil(e.maxHp / 2)) {
    v.second = true;
    if (beast) v.cycle = 0;
    e.phaseFloor = undefined;
    ai.windupTicks = ai.cooldownTicks = v.dash = 0;
    ai.recoveryTicks = 24;
    ai.isWindingUp = false;
    v.impact = 0;
  }
  const { x, y, z } = hero.pos;
  const dx = x - e.pos.x, dy = y - e.pos.y;
  const near = (cx: number, cy: number, w: number, h: number) =>
    ((x - cx) / w) ** 2 + ((y - cy) / h) ** 2 <= 1;
  if (e.name === '裂镜公爵') e.mirrorGuard = Math.floor(v.time / 360) % 2 ? 'far' : 'near';
  if (beast) {
    const direction = Math.floor(v.time / 900) % 2 ? -1 : 1;
    const inset = v.second && v.pools ? edgePoolWidth + 160 : 185;
    v.wind = e.pos.x < inset ? 1 : e.pos.x > ROOM.width - inset ? -1 : direction;
    v.exposure = Math.max(0, v.exposure + (Math.abs(dx) < ai.aggroRange && dx * v.wind < 0 ? 1 : -3));
    if (v.exposure >= 180) { hit(.55); v.exposure = 90; }
    if (v.second && v.pools && z < 10 && v.time % 60 === 0 && (x < edgePoolWidth || x > ROOM.width - edgePoolWidth)) hit(.4);
  }
  if (v.zoneTicks > 0 && --v.zoneTicks % 30 === 0 && z < 10 && near(v.zoneX,v.zoneY,68,27)) hit(.5);
  if (v.impact > 0) {
    v.impact--;
    if (v.move === 'wave' && v.impact === 26) launch(world,e,ai,'wave',true);
    if (v.move === 'chain' && v.impact === 45) launch(world,e,ai,'chain',true);
  }
  if (isStunned(e.state) || e.hitstunTicks || !e.onGround || e.grabbedById !== undefined) {
    v.dash = ai.windupTicks = ai.recoveryTicks = 0;
    ai.isWindingUp = false;
    return result;
  }
  e.superArmorBase = boss ? ai.windupTicks > 0 || v.dash > 0 : ai.role === 'elite' && v.move !== 'copy' && v.time % 300 < 52;
  if (v.dash > 0) {
    const delta = Math.min(v.dash, beast ? 15 : 10);
    e.pos.x = clamp(e.pos.x + e.facing * delta);
    v.dash -= delta;
    if (!v.struck && Math.abs(e.pos.x - x) < (beast ? 72 : 42) && Math.abs(dy) <= villageMoves[v.move][1] && z < 56) {
      hit();
      v.struck = true;
      if (v.move === 'leap' && result.hitPlayer && hero.buffs.size) e.hp = Math.min(e.maxHp, e.hp + Math.round(e.maxHp * .15));
    }
    if (!v.dash) ai.recoveryTicks = villageMoves[v.move][3];
    return result;
  }
  if (ai.recoveryTicks > 0) {
    if (--ai.recoveryTicks === 0) setState(e, 'idle');
    e.vel.x = e.vel.y = 0;
    return result;
  }
  if (!ai.windupTicks) {
    if (beast) {
      const pattern: Move[] = v.waves ? ['crystal','charge','wave'] : ['crystal','charge'];
      v.move = v.second ? pattern[v.cycle % pattern.length]! : 'charge';
    }
    if (e.name === '送葬钟卫') v.move = v.second && v.cycle % 2 ? 'chain' : 'wave';
    const [range, depth, windup] = villageMoves[v.move];
    if (dx) e.facing = dx > 0 ? 1 : -1;
    if (Math.abs(dx) > range || Math.abs(dy) > depth) {
      const speed = Math.hypot(dx,dy) <= ai.aggroRange ? ai.moveSpeed : 0;
      e.vel.x = Math.abs(dx) > range * .72 ? Math.sign(dx) * speed : 0;
      e.vel.y = Math.abs(dy) > 6 ? Math.sign(dy) * speed * .65 : 0;
      setState(e, speed ? 'move' : 'idle');
      return result;
    }
    e.vel.x = e.vel.y = 0;
    if (ai.cooldownTicks) { setState(e, 'idle'); return result; }
    v.x = x; v.y = y;
    ai.windupTicks = ai.windupMaxTicks = windup;
    ai.isWindingUp = true;
    setState(e, 'attack');
    return result;
  }
  if (--ai.windupTicks > 0) return result;
  ai.isWindingUp = false;
  result.attacked = true;
  const [range, depth,, recovery] = villageMoves[v.move];
  ai.cooldownTicks = ai.cooldownMaxTicks;
  ai.recoveryTicks = v.impact = recovery;
  v.cycle++;
  switch (v.move) {
    case 'bite': case 'leap': case 'charge':
      v.dash = beast ? 580 : range + 20;
      v.struck = false;
      ai.recoveryTicks = 0;
      break;
    case 'pool': case 'glass': case 'wave': case 'chain': case 'crystal': case 'copy':
      if (v.move === 'copy') v.summon = v.cycle <= 2;
      launch(world, e, ai, v.move);
      break;
    default: if (dx * e.facing >= -10 && Math.abs(dx) <= range && Math.abs(dy) <= depth && z < 65) hit();
  }
  return result;
}
