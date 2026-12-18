import { stepRift, type RiftState } from './rift-combat';
import { stepVillage, type VillageState } from './village-combat';
import { JAVELIN, THROW_HEIGHT, pirateMove, pirateRange, pirateHit, stepRush, type PirateState } from './pirate-combat';
/**
 * 怪物 AI 状态机（纯规则层，零浏览器/Phaser 依赖）。
 *
 * 参考 dawnbreak 怪物节奏：
 * - 发现玩家后在 (x, y) 平面内寻路靠近至攻击距离；
 * - 进入短暂前摇预警（`isWindingUp = true`），倒计时结束时判定命中并施加伤害/硬直；
 * - 受击硬直 / 浮空 / 倒地期间暂停追击与攻击；精英与领主周期性获得短暂霸体。
 */

import { isAlive, type CombatEntity } from './core/entity';
import { isStunned, setState } from './core/state-machine';
import type { CombatWorld } from './combat/combat';
import { NO_MODIFIERS } from './combat/skills';

export type MonsterRole = 'mob' | 'elite' | 'boss';

export interface MonsterAiState {
  rift?: RiftState;
  village?: VillageState;
  pirate?: PirateState;
  readonly role: MonsterRole;
  readonly aggroRange: number;
  readonly attackRange: number;
  readonly attackDepth: number;
  readonly moveSpeed: number;
  readonly attackDamage: number;
  readonly cooldownMaxTicks: number;
  windupMaxTicks: number;
  cooldownTicks: number;
  windupTicks: number;
  recoveryTicks: number;
  superArmorTimer: number;
  isWindingUp: boolean;
}

export function createMonsterAi(
  role: MonsterRole,
  overrides: Partial<Pick<MonsterAiState, 'aggroRange' | 'attackRange' | 'attackDepth' | 'moveSpeed' | 'attackDamage' | 'cooldownMaxTicks' | 'windupMaxTicks'>> = {},
): MonsterAiState {
  const defaults =
    role === 'boss'
      ? { aggroRange: 900, attackRange: 88, attackDepth: 42, moveSpeed: 112, attackDamage: 420, cooldownMaxTicks: 84, windupMaxTicks: 24 }
      : role === 'elite'
        ? { aggroRange: 760, attackRange: 74, attackDepth: 36, moveSpeed: 102, attackDamage: 260, cooldownMaxTicks: 96, windupMaxTicks: 26 }
        : { aggroRange: 640, attackRange: 62, attackDepth: 30, moveSpeed: 88, attackDamage: 160, cooldownMaxTicks: 110, windupMaxTicks: 28 };
  return {
    role,
    aggroRange: overrides.aggroRange ?? defaults.aggroRange,
    attackRange: overrides.attackRange ?? defaults.attackRange,
    attackDepth: overrides.attackDepth ?? defaults.attackDepth,
    moveSpeed: overrides.moveSpeed ?? defaults.moveSpeed,
    attackDamage: overrides.attackDamage ?? defaults.attackDamage,
    cooldownMaxTicks: overrides.cooldownMaxTicks ?? defaults.cooldownMaxTicks,
    windupMaxTicks: overrides.windupMaxTicks ?? defaults.windupMaxTicks,
    cooldownTicks: 30,
    windupTicks: 0,
    recoveryTicks: 0,
    superArmorTimer: role === 'boss' ? 180 : 0,
    isWindingUp: false,
  };
}

export interface MonsterStepResult {
  attacked: boolean;
  hitPlayer: boolean;
}

export function stepMonsterAi(
  world: CombatWorld,
  monster: CombatEntity,
  target: CombatEntity,
  ai: MonsterAiState,
  _dt: number,
): MonsterStepResult {
  if (ai.rift) return stepRift(world, monster, target, ai);
  if (ai.village) return stepVillage(world, monster, target, ai);
  if (!isAlive(monster) || !isAlive(target)) {
    if (ai.pirate) ai.pirate.dash = 0;
    ai.isWindingUp = false;
    ai.windupTicks = 0;
    ai.recoveryTicks = 0;
    return { attacked: false, hitPlayer: false };
  }
  if (ai.cooldownTicks > 0) ai.cooldownTicks--;

  if (isStunned(monster.state) || monster.hitstunTicks > 0 || monster.grabbedById !== undefined || !monster.onGround) {
    if (ai.pirate) ai.pirate.dash = 0;
    ai.isWindingUp = false;
    ai.windupTicks = 0;
    ai.recoveryTicks = 0;
    return { attacked: false, hitPlayer: false };
  }

  // 出招后摇
  if (ai.recoveryTicks > 0) {
    ai.recoveryTicks--;
    monster.vel.x = 0;
    monster.vel.y = 0;
    if (ai.recoveryTicks === 0) setState(monster, 'idle');
    return { attacked: false, hitPlayer: false };
  }

  // 精英与领主周期性短霸体
  if (ai.role !== 'mob') {
    ai.superArmorTimer++;
    if (ai.role === 'boss') {
      monster.superArmorBase = ai.superArmorTimer % 240 < 90;
    } else if (ai.role === 'elite') {
      monster.superArmorBase = ai.superArmorTimer % 300 < 54;
    }
  }

  const dx = target.pos.x - monster.pos.x;
  const dy = target.pos.y - monster.pos.y;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  const dist = Math.hypot(dx, dy);

  const p = ai.pirate;
  if (p?.dash && p.move) {
    stepRush(monster, p, ai);
    if (!p.struck && pirateHit(p.move, target.pos.x - monster.pos.x, dy, target.pos.z)) {
      p.struck = true;
      const result = world.applyHit(monster, target, { damageFlat: ai.attackDamage, damageType: 'true',
        hitstunTicks: 12, knockbackDistance: 48 }, null, NO_MODIFIERS, 0, 0, monster.facing);
      return { attacked: true, hitPlayer: !result.missed && !result.skipped };
    }
    return { attacked: false, hitPlayer: false };
  }
  if (dx !== 0 && !(p?.move && ai.windupTicks)) monster.facing = dx >= 0 ? 1 : -1;

  // 正在前摇蓄力：停在原地并在结束时出招
  if (ai.windupTicks > 0) {
    monster.vel.x = 0;
    monster.vel.y = 0;
    ai.windupTicks--;
    ai.isWindingUp = ai.windupTicks > 0;
    if (ai.windupTicks === 0) {
      ai.cooldownTicks = ai.cooldownMaxTicks;
      ai.recoveryTicks = 12;
      setState(monster, 'attack');
      if (p) p.sequence++;
      const move = p?.move;
      if (move === 'shot') {
        // 出手后方向锁定。位置、碰撞和飞行时间由战斗世界统一推进。
        const speed = 540;
        world.spawnWeaponProjectile({
          owner: monster, skillId: JAVELIN,
          pos: { x: monster.pos.x, y: monster.pos.y, z: THROW_HEIGHT },
          vel: { x: monster.facing * speed, y: 0, z: 66 },
          gravity: 312, radius: 6, lifetimeTicks: Math.ceil(pirateRange(move)[0] * 60 / speed),
          hit: { damageFlat: ai.attackDamage, damageType: 'true', hitstopTicks: 2, hitstunTicks: 10, knockbackDistance: 24 },
        });
        return { attacked: true, hitPlayer: false };
      }
      if (move === 'song') {
        for (const ally of world.entities) {
          if (ally.team === monster.team && isAlive(ally) && Math.hypot(ally.pos.x - monster.pos.x, ally.pos.y - monster.pos.y) <= 260) {
            ally.barrier = Math.round(ally.maxHp * .18);
          }
        }
      }
      if (p && (move === 'rush' || move === 'tide')) {
        p.dash = move === 'rush' ? 520 : 1600;
        p.struck = false;
        ai.recoveryTicks = 0;
        return { attacked: true, hitPlayer: false };
      }
      if (move === 'slam' || move === 'sweep') ai.recoveryTicks = 44;
      const inRange = move
        ? pirateHit(move, dx * monster.facing, dy, target.pos.z)
        : absDx <= ai.attackRange + target.body.hw && absDy <= ai.attackDepth + target.body.hd && target.pos.z <= monster.body.z1 + 24;
      let hitPlayer = false;

      if (inRange) {
        const outcome = world.applyHit(
          monster,
          target,
          {
            damageFlat: ai.attackDamage,
            damageType: 'true',
            hitstopTicks: 2,
            hitstunTicks: 10,
            knockbackDistance: move === 'hook' ? 0 : ai.role === 'boss' ? 42 : 24,
          },
          null,
          NO_MODIFIERS,
          0,
          0,
          monster.facing,
        );
        if (move === 'hook' && !outcome.skipped && !outcome.missed) {
          target.pos.x -= monster.facing * Math.max(0, absDx - 40);
        }
        hitPlayer = !outcome.missed && !outcome.skipped;
      }
      if (move === 'blast') world.dealWeaponProcDamage(monster, monster, monster.maxHp * 2);
      return { attacked: true, hitPlayer };
    }
    return { attacked: false, hitPlayer: false };
  }

  // 在攻击范围内且冷却完毕 → 开始起手预警
  const move = p && pirateMove(monster.name, p, absDx);
  const [reach, depth, ticks] = move ? pirateRange(move) : [ai.attackRange, ai.attackDepth, ai.windupMaxTicks];
  if (absDx <= reach && absDy <= depth) {
    monster.vel.x = 0;
    monster.vel.y = 0;
    if (ai.cooldownTicks <= 0) {
      if (p) p.move = move;
      ai.windupMaxTicks = ticks;
      ai.windupTicks = ticks;
      ai.isWindingUp = true;
      setState(monster, 'attack');
    } else {
      setState(monster, 'idle');
    }
    return { attacked: false, hitPlayer: false };
  }

  // 索敌范围内追向玩家
  if (dist <= ai.aggroRange) {
    const dirX = absDx > 6 ? (dx > 0 ? 1 : -1) : 0;
    const dirY = absDy > 8 ? (dy > 0 ? 1 : -1) : 0;
    monster.vel.x = dirX * ai.moveSpeed;
    monster.vel.y = dirY * (ai.moveSpeed * 0.62);
    setState(monster, 'move');
    return { attacked: false, hitPlayer: false };
  }

  monster.vel.x = 0;
  monster.vel.y = 0;
  setState(monster, 'idle');
  return { attacked: false, hitPlayer: false };
}
