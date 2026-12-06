/**
 * 自动试玩（纯规则层「机器人玩家」）：每 tick 根据副本状态生成一份 InputFrame。
 *
 * 用途：vitest 无头跑完整本副本（房间流转 / Boss 机制 / 结算）、OhMyGame 试玩桥的冒烟。
 * 不是游戏逻辑的一部分：正常玩法不依赖它；它只读 DungeonRun，通过 step(dt, frame) 驱动。
 *
 * 优先级（高 → 低）：
 *   1. 红框预警 / 即将生效的敌方区域：低矮的跳过去，高的沿纵深逃；
 *   2. 迷雾压到身后（或在雾里）：一直向右推进，只打前方够得着的怪；
 *   3. 侧移躲开：覆盖自己的敌方区域效果、朝自己起手的近战、飞来的投射物；
 *   4. 打最近的怪（优先封印柱）；没怪就往门 / 右边走；船长安全地带外往里走；
 *   5. 技能冷却好了且在范围内就放（大技能优先），否则普攻。
 */

import { SLOT_ACTIONS } from '../../combat/skills';
import { DEFAULT_BOUNDS, ROOM } from '../../core/body';
import { hurtboxOf, isAlive, type CombatEntity } from '../../core/entity';
import type { Action, InputFrame } from '../../input';
import type { DungeonRun } from '../dungeon-run';
import type { ActiveZone } from '../schema';

export interface AutopilotOptions {
  /** 技能槽优先级（下标 1..6），越靠前越优先放 */
  readonly skillPriority?: readonly number[];
  /** 普攻距离（目标半宽 + 此值） */
  readonly reach?: number;
  /** 雾前沿离玩家多近就开始「边打边推进」 */
  readonly fogPressure?: number;
}

export const DEFAULT_AUTOPILOT: AutopilotOptions = {
  skillPriority: [6, 5, 4, 3, 2, 1],
  reach: 44,
  fogPressure: 140,
};

/** 本 tick 的输入 */
export function autopilotFrame(run: DungeonRun, options: AutopilotOptions = DEFAULT_AUTOPILOT): InputFrame {
  const hero = run.hero;
  const pressed = new Set<Action>();
  const frame: InputFrame = { moveX: 0, moveY: 0, held: new Set<Action>(), pressed };
  if (hero.state === 'dead') return frame;
  if (run.phase !== 'room' && run.phase !== 'roomClear') return frame;

  let moveX: -1 | 0 | 1 = 0;
  let moveY: -1 | 0 | 1 = 0;

  // —— 1. 区域预警 ——
  const danger = dangerZone(run, hero);
  if (danger) {
    // 低于跳跃高度大半的（冲击波 30 / 自爆 100）：在生效前一瞬起跳（顶点附近才高于区域）；同时横向远离
    if ((danger.z1 ?? 140) <= 110) {
      const untilFire = danger.telegraphRemaining > 0 ? danger.telegraphRemaining : danger.remainingTicks;
      if (hero.onGround && untilFire <= 10) pressed.add('jump');
      const dir: 1 | -1 = hero.pos.x - danger.x >= 0 ? 1 : -1;
      const room = dir === 1 ? ROOM.width - DEFAULT_BOUNDS.maxX - hero.pos.x : hero.pos.x - DEFAULT_BOUNDS.minX;
      moveX = room > 40 && Math.abs(hero.pos.x - danger.x) < danger.radius + 40 ? dir : 0;
    } else {
      // 高的（拳头 / 撕咬）：还跟着自己时先拉开横向距离；锁定后沿纵深 + 横向冲出红框
      const dzx = hero.pos.x - danger.x;
      const dzy = hero.pos.y - danger.y;
      const tracking = danger.trackHeroTicks !== undefined && danger.trackedTicks < danger.trackHeroTicks;
      const flipX = (want: -1 | 1): -1 | 0 | 1 => (want === 1 && ROOM.width - DEFAULT_BOUNDS.maxX - hero.pos.x < 20) || (want === -1 && hero.pos.x - DEFAULT_BOUNDS.minX < 20) ? 0 : want;
      const flipY = (want: -1 | 1): -1 | 0 | 1 => (want === 1 && ROOM.depth - hero.pos.y < 12) || (want === -1 && hero.pos.y < 12) ? (want === 1 ? -1 : 1) : want;
      if (tracking) {
        moveX = flipX(dzx >= 0 ? 1 : -1);
        moveY = flipY(dzy >= 0 ? 1 : -1);
      } else {
        if (Math.abs(dzy) < danger.radius + hero.body.hd + 8) moveY = flipY(dzy >= 0 ? 1 : -1);
        if (Math.abs(dzx) < danger.radius + hero.body.hw + 8) moveX = flipX(dzx >= 0 ? 1 : -1);
      }
    }
    return finish(frame, moveX, moveY);
  }

  // —— 2. 迷雾压力：雾前沿贴到身后（或在雾里且快窒息）时向右推进；身后的怪交给普通逻辑回头打 ——
  const fog = run.fog;
  const fogActive = fog !== undefined && fog.started && !fog.done;
  const target0 = nearestEnemy(run, hero);
  const ahead = target0 !== undefined && target0.pos.x - hero.pos.x > 0 && Math.abs(target0.pos.x - hero.pos.x) < 420;
  const pressure = fogActive && ((hero.pos.x - fog.x < (options.fogPressure ?? DEFAULT_AUTOPILOT.fogPressure ?? 140) && ahead) || (fog.inFog && fog.breath <= 60));

  // —— 3. 侧移躲威胁 ——
  const sidestep = incomingThreat(run, hero);
  if (sidestep) {
    return finish(frame, pressure ? 1 : 0, sidestep);
  }

  // —— 4. 船长的安全地带：地带外时朝地带中心靠（下面仍会顺手出手） ——
  const safe = run.mechanicState.safeZone as { active: boolean; x: number; y: number; radius: number } | undefined;
  let safeX: -1 | 0 | 1 = 0;
  let safeY: -1 | 0 | 1 = 0;
  if (safe?.active) {
    const inside = Math.abs(hero.pos.x - safe.x) <= safe.radius - 20 && Math.abs(hero.pos.y - safe.y) <= safe.radius - 20;
    if (!inside) {
      safeX = Math.abs(hero.pos.x - safe.x) > 40 ? (safe.x > hero.pos.x ? 1 : -1) : 0;
      safeY = Math.abs(hero.pos.y - safe.y) > 8 ? (safe.y > hero.pos.y ? 1 : -1) : 0;
    }
  }

  // —— 5. 目标 ——
  const target = nearestEnemy(run, hero);
  if (!target) {
    if (pressure || safeX !== 0 || safeY !== 0) {
      moveX = pressure ? 1 : safeX;
      moveY = safeY;
    } else if (run.doorsOpen && run.room.doors.length > 0) {
      const onlyLeft = run.room.doors.every((door) => door.side === 'left');
      moveX = onlyLeft ? -1 : 1;
      moveY = hero.pos.y > ROOM.depth / 2 + 10 ? -1 : hero.pos.y < ROOM.depth / 2 - 10 ? 1 : 0;
    }
    return finish(frame, moveX, moveY);
  }

  const dx = target.pos.x - hero.pos.x;
  const dy = target.pos.y - hero.pos.y;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  const reach = target.body.hw + (options.reach ?? DEFAULT_AUTOPILOT.reach ?? 44);
  const inRange = adx <= reach + hero.body.hw && ady <= 16;

  if (pressure) {
    // 推进优先：横向一直向右；只顺手打前方的怪
    moveX = 1;
    if (ady > 8) moveY = dy > 0 ? 1 : -1;
    if (inRange && dx >= -target.body.hw) pressed.add('attack');
    return finish(frame, moveX, moveY);
  }

  // 安全地带外：先朝地带靠；够得着的怪顺手打
  if (safeX !== 0 || safeY !== 0) {
    if (!inRange) {
      moveX = safeX;
      moveY = safeY !== 0 ? safeY : ady > 8 ? (dy > 0 ? 1 : -1) : 0;
      return finish(frame, moveX, moveY);
    }
    const skill = trySkills(run, hero, inRange, adx, ady, options);
    if (skill) return finish(frame, 0, 0, skill, pressed);
    pressed.add('attack');
    return finish(frame, 0, 0);
  }

  if (!inRange) {
    if (adx > reach) moveX = dx > 0 ? 1 : -1;
    if (ady > 6) moveY = dy > 0 ? 1 : -1;
  }
  // 贴太近就稍微退一点，避免和怪体重叠；退到墙边 / 身后有雾时改侧移
  if (adx < target.body.hw + 10 && ady <= 10) {
    const back = dx >= 0 ? -1 : 1;
    const room = back === 1 ? ROOM.width - DEFAULT_BOUNDS.maxX : hero.pos.x - DEFAULT_BOUNDS.minX;
    const fogBehind = fog !== undefined && fog.started && !fog.done;
    if (room > 60 && !fogBehind) moveX = back;
    else moveY = hero.pos.y < ROOM.depth / 2 ? 1 : -1;
  }

  // —— 6. 出手 ——
  const skill = trySkills(run, hero, inRange, adx, ady, options);
  if (skill) return finish(frame, moveX, moveY, skill, pressed);
  if (inRange) pressed.add('attack');
  return finish(frame, moveX, moveY);
}

/** 按优先级找一个冷却好了、MP 够、范围合适的技能；返回要按的动作（没有则 undefined） */
function trySkills(run: DungeonRun, hero: CombatEntity, inRange: boolean, adx: number, ady: number, options: AutopilotOptions): Action | undefined {
  const skills = hero.skills;
  if (!skills) return undefined;
  if (!(inRange || (adx <= 260 && ady <= 24))) return undefined;
  const priority = options.skillPriority ?? DEFAULT_AUTOPILOT.skillPriority ?? [];
  for (const slot of priority) {
    const id = skills.slots[slot];
    if (!id || !skills.isReady(id)) continue;
    const def = run.skills.get(id);
    if (!def || hero.mp < def.mpCost) continue;
    // 投射物 / 自身区域允许远放；其余要贴身
    if (def.type !== 'projectile' && def.type !== 'area' && !inRange) continue;
    return SLOT_ACTIONS[slot] ?? 'attack';
  }
  return undefined;
}

function finish(frame: InputFrame, moveX: -1 | 0 | 1, moveY: -1 | 0 | 1, action?: Action, pressed?: Set<Action>): InputFrame {
  frame.moveX = moveX;
  frame.moveY = moveY;
  if (action) (pressed ?? (frame.pressed as Set<Action>)).add(action);
  return frame;
}

function nearestEnemy(run: DungeonRun, hero: CombatEntity): CombatEntity | undefined {
  let best: CombatEntity | undefined;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const record of run.monsters) {
    const e = record.entity;
    if (!isAlive(e)) continue;
    // 优先打封印柱（它在回血），其次最近的
    const dist = Math.abs(e.pos.x - hero.pos.x) + Math.abs(e.pos.y - hero.pos.y) * 1.5 - (record.def.id === 'gt_seal_pillar' ? 400 : 0);
    if (dist < bestDist) {
      bestDist = dist;
      best = e;
    }
  }
  return best;
}

/** 即将在 45 tick 内生效、且覆盖玩家的敌方区域 */
function dangerZone(run: DungeonRun, hero: CombatEntity): ActiveZone | undefined {
  const hurt = hurtboxOf(hero);
  for (const zone of run.zones) {
    if (zone.team === 'player') continue;
    const imminent = zone.telegraphRemaining > 0 ? zone.telegraphRemaining <= 45 : zone.remainingTicks > 0;
    if (!imminent) continue;
    if (Math.abs(zone.x - hurt.cx) > zone.radius + hurt.hw) continue;
    if (Math.abs(zone.y - hurt.cy) > zone.radius + hurt.hd) continue;
    return zone;
  }
  return undefined;
}

/**
 * 需要侧移躲开的威胁：覆盖玩家的敌方区域效果 / 朝自己起手（预警帧）的近战 / 飞向自己的投射物。
 * 返回纵深方向（-1 后 / 1 前），不需要躲返回 0。
 */
function incomingThreat(run: DungeonRun, hero: CombatEntity): -1 | 0 | 1 {
  const enemies = new Set<number>();
  for (const record of run.monsters) if (isAlive(record.entity)) enemies.add(record.entity.id);
  const dy = (y: number): number => hero.pos.y - y;

  for (const area of run.world.areas) {
    if (!enemies.has(area.ownerId)) continue;
    if (Math.abs(area.pos.x - hero.pos.x) > area.radius + hero.body.hw) continue;
    if (Math.abs(area.pos.y - hero.pos.y) > area.radius + hero.body.hd) continue;
    return pickSide(dy(area.pos.y), hero.pos.y);
  }
  for (const record of run.monsters) {
    const e = record.entity;
    if (!isAlive(e)) continue;
    const cast = run.world.casts.get(e.id);
    if (!cast || !cast.def.range || cast.def.type === 'buff') continue;
    if (cast.frame >= cast.def.frame.startup) continue; // 已进入有效帧，躲不掉
    if (Math.abs(e.pos.x - hero.pos.x) > cast.def.range.reach + e.body.hw + hero.body.hw + 24) continue;
    if (Math.abs(e.pos.y - hero.pos.y) > cast.def.range.depth / 2 + hero.body.hd + 6) continue;
    return pickSide(dy(e.pos.y), hero.pos.y);
  }
  for (const projectile of run.world.projectiles) {
    if (!enemies.has(projectile.ownerId)) continue;
    const dx = projectile.pos.x - hero.pos.x;
    if (Math.abs(dx) > 180) continue;
    if (Math.sign(dx) !== Math.sign(projectile.vel.x)) continue; // 正在远离
    if (Math.abs(projectile.pos.y - hero.pos.y) > 14) continue;
    return pickSide(dy(projectile.pos.y), hero.pos.y);
  }
  return 0;
}

function pickSide(offset: number, heroY: number): -1 | 1 {
  const away = offset >= 0 ? 1 : -1;
  if (away === 1 && ROOM.depth - heroY < 40) return -1;
  if (away === -1 && heroY < 40) return 1;
  return away;
}
