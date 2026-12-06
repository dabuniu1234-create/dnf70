/**
 * 自动试玩（纯规则层「机器人玩家」）：每 tick 根据副本状态生成一份 InputFrame。
 *
 * 用途：vitest 无头跑完整本副本（房间流转 / Boss 机制 / 结算）、OhMyGame 试玩桥的冒烟。
 * 不是游戏逻辑的一部分：正常玩法不依赖它；它只读 DungeonRun，通过 step(dt, frame) 驱动。
 *
 * 优先级（高 → 低）：
 *   1. 地面威胁（副本区域红框 / 怪物的区域技能）：带余量判定——离开红框后还要多走一段才停（滞回，
 *      避免刚出红框就折返），横向 / 纵深哪边近走哪边，撞墙换轴；低矮的（冲击波 / 自爆 / 尸爆）在生效前起跳；
 *   2. Boss 可破招预警（全屏冲击波）：贴身普攻，普攻最后一段进入取消窗时接最短的技能凑满破招次数，收尾前起跳；
 *   3. 迷雾压到身后（或在雾里）：一直向右推进，只打前方够得着的怪；
 *   4. 侧移躲开：朝自己起手的近战、飞来的投射物；
 *   5. 船长安全地带外往里走；
 *   6. 打最近的怪（优先封印柱；无敌 / 潜地的目标不打）：普攻距离取自普攻技能的攻击框（不再用常量）；
 *      附近有怪很快就能出手、或 Boss 的可破招技快到预警时，只出不锁身的短技能（※ 总帧数 ≤ 20）。
 *
 * 诊断依据：docs/reports/diag-ghost-train-headless.md §3.2。
 */

import { SLOT_ACTIONS, type SkillDef } from '../../combat/skills';
import { canCancelAt, totalFrames } from '../../core/frame-data';
import { DEFAULT_BOUNDS, ROOM } from '../../core/body';
import { isAlive, type CombatEntity } from '../../core/entity';
import type { Action, InputFrame } from '../../input';
import type { DungeonRun } from '../dungeon-run';

export interface AutopilotOptions {
  /** 技能槽优先级（下标 1..13），越靠前越优先放 */
  readonly skillPriority?: readonly number[];
  /** 普攻技能没有攻击框时的兜底距离（目标半宽 + 此值） */
  readonly reach?: number;
  /** 雾前沿离玩家多近就开始「边打边推进」 */
  readonly fogPressure?: number;
  /** 离开红框边缘后还要多走的余量（滞回，像素） */
  readonly zoneMargin?: number;
  /** 低矮区域生效前多少 tick 起跳（跳跃高度 160：起跳约 20 tick 后接近顶点） */
  readonly jumpLeadTicks?: number;
}

export const DEFAULT_AUTOPILOT: AutopilotOptions = {
  skillPriority: [6, 5, 4, 3, 2, 1],
  reach: 44,
  fogPressure: 140,
  zoneMargin: 24,
  jumpLeadTicks: 20,
};

type Dir = -1 | 0 | 1;

/** 顶部高度不超过它的副本区域可以跳过去（冲击波 30 / 自爆 80 / 尸爆 110；跳跃高度 160） */
const JUMPABLE_Z = 110;
/** 「短技能」上限：总帧数不超过它的技能不会把人锁在怪物的起手时间里 */
const SHORT_CAST_TICKS = 20;
/** 怪物距下一次出手要比技能总帧数长这么多，才认为读条期间它打不到自己 */
const CAST_SAFETY_MARGIN = 24;
/** 近战怪在这个横向距离内就算「马上能贴到出手位置」 */
const MELEE_APPROACH_X = 120;
/** Boss 的可破招特殊技还有这么多 tick 到预警时，不再起手长技能 */
const BREAK_WINDOW_GUARD = 60;
/** 投射物 / 自身区域 / 纯 buff 的远放距离 */
const RANGED_CAST_X = 260;
const RANGED_CAST_Y = 24;

interface ResolvedOptions {
  readonly skillPriority: readonly number[];
  readonly reach: number;
  readonly fogPressure: number;
  readonly zoneMargin: number;
  readonly jumpLeadTicks: number;
}

function resolve(options: AutopilotOptions): ResolvedOptions {
  return {
    skillPriority: options.skillPriority ?? DEFAULT_AUTOPILOT.skillPriority ?? [],
    reach: options.reach ?? DEFAULT_AUTOPILOT.reach ?? 44,
    fogPressure: options.fogPressure ?? DEFAULT_AUTOPILOT.fogPressure ?? 140,
    zoneMargin: options.zoneMargin ?? DEFAULT_AUTOPILOT.zoneMargin ?? 24,
    jumpLeadTicks: options.jumpLeadTicks ?? DEFAULT_AUTOPILOT.jumpLeadTicks ?? 20,
  };
}

/** 本 tick 的输入 */
export function autopilotFrame(run: DungeonRun, options: AutopilotOptions = DEFAULT_AUTOPILOT): InputFrame {
  const opt = resolve(options);
  const hero = run.hero;
  const pressed = new Set<Action>();
  const frame: InputFrame = { moveX: 0, moveY: 0, held: new Set<Action>(), pressed };
  if (hero.state === 'dead') return frame;
  if (run.phase !== 'room' && run.phase !== 'roomClear') return frame;

  let moveX: Dir = 0;
  let moveY: Dir = 0;
  const enemy = nearestEnemy(run, hero);

  // —— 1. 地面威胁：红框 / 已生效的敌方区域（带余量 = 滞回） ——
  const threat = pickThreat(run, hero, opt.zoneMargin);
  if (threat) {
    // 低矮的（冲击波 / 自爆 / 尸爆）：生效前起跳从头顶过去；同时横向 / 纵深离开红框
    if (threat.jumpable && threat.telegraph > 0 && threat.telegraph <= opt.jumpLeadTicks && hero.onGround) pressed.add('jump');
    const dirs = fleeDirs(threat, hero, enemy, opt.zoneMargin);
    return finish(frame, dirs.dirX, dirs.dirY);
  }

  // —— 2. Boss 可破招预警（全屏冲击波）：贴身打满破招次数，收尾前起跳 ——
  if (bossTelegraph(run, hero, opt, frame, pressed)) return frame;

  // —— 3. 迷雾压力：雾前沿贴到身后（或在雾里）时向右推进；身后的怪交给普通逻辑回头打 ——
  const fog = run.fog;
  const fogActive = fog !== undefined && fog.started && !fog.done;
  const ahead = enemy !== undefined && enemy.pos.x - hero.pos.x > 0 && Math.abs(enemy.pos.x - hero.pos.x) < 420;
  const pressure = fogActive && ((hero.pos.x - fog.x < opt.fogPressure && ahead) || fog.inFog);

  // —— 4. 侧移躲威胁 ——
  const sidestep = incomingThreat(run, hero);
  if (sidestep) {
    return finish(frame, pressure ? 1 : 0, sidestep);
  }

  // —— 5. 船长的安全地带：地带外时朝地带中心靠（下面仍会顺手出手） ——
  const safe = run.mechanicState.safeZone as { active: boolean; x: number; y: number; radius: number } | undefined;
  let safeX: Dir = 0;
  let safeY: Dir = 0;
  if (safe?.active) {
    const inside = Math.abs(hero.pos.x - safe.x) <= safe.radius - 20 && Math.abs(hero.pos.y - safe.y) <= safe.radius - 20;
    if (!inside) {
      safeX = Math.abs(hero.pos.x - safe.x) > 40 ? (safe.x > hero.pos.x ? 1 : -1) : 0;
      safeY = Math.abs(hero.pos.y - safe.y) > 8 ? (safe.y > hero.pos.y ? 1 : -1) : 0;
    }
  }

  // —— 6. 目标 ——
  const target = enemy;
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
  // 普攻距离取自普攻技能的攻击框：从自己身体前缘伸出 reach，打到目标受击框
  const range = attackRangeOf(run, hero, target, opt);
  const inRange = adx <= range.x && ady <= range.y;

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
    const skill = trySkills(run, hero, target, inRange, adx, ady, opt);
    if (skill) return finish(frame, 0, 0, skill, pressed);
    pressed.add('attack');
    return finish(frame, 0, 0);
  }

  if (!inRange) {
    if (adx > range.x - 6) moveX = dx > 0 ? 1 : -1;
    if (ady > range.y - 8) moveY = dy > 0 ? 1 : -1;
  }
  // 贴太近就稍微退一点，避免和怪体重叠；退到墙边 / 身后有雾时改侧移
  if (adx < target.body.hw + hero.body.hw + 6 && ady <= 10) {
    const back: Dir = dx >= 0 ? -1 : 1;
    const room = back === 1 ? ROOM.width - DEFAULT_BOUNDS.maxX : hero.pos.x - DEFAULT_BOUNDS.minX;
    const fogBehind = fog !== undefined && fog.started && !fog.done;
    if (room > 60 && !fogBehind) moveX = back;
    else moveY = hero.pos.y < ROOM.depth / 2 ? 1 : -1;
  }

  // —— 出手 ——
  const skill = trySkills(run, hero, target, inRange, adx, ady, opt);
  if (skill) return finish(frame, moveX, moveY, skill, pressed);
  if (inRange) pressed.add('attack');
  return finish(frame, moveX, moveY);
}

// ———————————————————————————————— 攻击距离 ————————————————————————————————

interface AttackRange {
  /** 横向：目标半宽 + 自己半宽 + 普攻 reach */
  readonly x: number;
  /** 纵深：普攻半深 + 自己半深 + 目标半深 */
  readonly y: number;
}

function attackRangeOf(run: DungeonRun, hero: CombatEntity, target: CombatEntity, opt: ResolvedOptions): AttackRange {
  const basicId = hero.skills?.slots[0];
  const basic: SkillDef | undefined = basicId ? run.skills.get(basicId) : undefined;
  const reach = basic?.range?.reach ?? opt.reach;
  const depth = (basic?.range?.depth ?? 44) / 2;
  return { x: target.body.hw + hero.body.hw + reach, y: Math.max(10, depth + hero.body.hd + target.body.hd - 2) };
}

// ———————————————————————————————— 地面威胁 ————————————————————————————————

interface Threat {
  readonly key: string;
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** 能否跳过去（只有副本区域结算高度；怪物技能区域不看高度，跳了也没用） */
  readonly jumpable: boolean;
  /** 预警剩余 tick（0 = 已生效） */
  readonly telegraph: number;
}

function collectThreats(run: DungeonRun): Threat[] {
  const out: Threat[] = [];
  for (const zone of run.zones) {
    if (zone.team === 'player') continue;
    out.push({ key: `z${zone.id}`, kind: zone.kind, x: zone.x, y: zone.y, radius: zone.radius, jumpable: (zone.z1 ?? 140) <= JUMPABLE_Z, telegraph: zone.telegraphRemaining });
  }
  for (const area of run.world.areas) {
    if (!run.recordOf(area.ownerId)) continue; // 玩家的区域不用躲
    out.push({ key: `a${area.id}`, kind: area.skillId, x: area.pos.x, y: area.pos.y, radius: area.radius, jumpable: false, telegraph: 0 });
  }
  return out;
}

/** 覆盖自己（含余量）的威胁里最急的一个：已生效的最先，其次预警最短 */
function pickThreat(run: DungeonRun, hero: CombatEntity, margin: number): Threat | undefined {
  let best: Threat | undefined;
  let bestKey = Number.POSITIVE_INFINITY;
  for (const threat of collectThreats(run)) {
    if (Math.abs(hero.pos.x - threat.x) > threat.radius + hero.body.hw + margin) continue;
    if (Math.abs(hero.pos.y - threat.y) > threat.radius + hero.body.hd + margin) continue;
    const key = (threat.telegraph > 0 ? threat.telegraph : -1) * 1000 - threat.radius;
    if (key < bestKey) {
      bestKey = key;
      best = threat;
    }
  }
  return best;
}

/**
 * 一轴上的逃离方向：这一轴已经拉开（含余量）→ 0；否则在走得通的方向里选路程短的，
 * 两边路程差不多时优先远离最近的敌人；两边都撞墙 → 0（换另一轴）。
 */
function axisDir(pos: number, center: number, need: number, margin: number, min: number, max: number, prefer: Dir): Dir {
  const offset = pos - center;
  if (Math.abs(offset) >= need + margin) return 0;
  const travel = (dir: 1 | -1): number => (dir > 0 ? need - offset : need + offset);
  const room = (dir: 1 | -1): number => (dir > 0 ? max - pos : pos - min);
  const okPlus = room(1) >= travel(1);
  const okMinus = room(-1) >= travel(-1);
  if (okPlus && okMinus) {
    if (prefer !== 0 && Math.abs(travel(1) - travel(-1)) <= 24 && room(prefer) >= travel(prefer)) return prefer;
    return travel(1) <= travel(-1) ? 1 : -1;
  }
  if (okPlus) return 1;
  if (okMinus) return -1;
  return 0;
}

function fleeDirs(threat: Threat, hero: CombatEntity, enemy: CombatEntity | undefined, margin: number): { dirX: Dir; dirY: Dir } {
  const preferX: Dir = enemy ? (hero.pos.x >= enemy.pos.x ? 1 : -1) : 0;
  const preferY: Dir = enemy ? (hero.pos.y >= enemy.pos.y ? 1 : -1) : 0;
  const dirX = axisDir(hero.pos.x, threat.x, threat.radius + hero.body.hw, margin, DEFAULT_BOUNDS.minX, DEFAULT_BOUNDS.maxX, preferX);
  const dirY = axisDir(hero.pos.y, threat.y, threat.radius + hero.body.hd, margin, 0, ROOM.depth, preferY);
  if (dirX !== 0 || dirY !== 0) return { dirX, dirY };
  // 两轴都走不通（极少）：往纵深空间大的一侧挤
  return { dirX: 0, dirY: hero.pos.y < ROOM.depth / 2 ? 1 : -1 };
}

// ———————————————————————————————— Boss 预警 ————————————————————————————————

/** Boss 特殊技预警中：返回 true 表示本 tick 已决策 */
function bossTelegraph(run: DungeonRun, hero: CombatEntity, opt: ResolvedOptions, frame: InputFrame, pressed: Set<Action>): boolean {
  const boss = run.boss;
  const view = boss?.telegraphView();
  if (!boss || !view || view.kind !== 'special') return false;
  const entity = boss.entity;
  const special = boss.activeSpecial;
  const ending = view.remainingTicks <= opt.jumpLeadTicks;
  if ((special?.breakHits ?? 0) > 0 && entity.invulnerableTicks <= 0 && isAlive(entity)) {
    const range = attackRangeOf(run, hero, entity, opt);
    const dx = entity.pos.x - hero.pos.x;
    const dy = entity.pos.y - hero.pos.y;
    const near = Math.abs(dx) <= range.x && Math.abs(dy) <= range.y;
    if (near && !ending) {
      // 贴身普攻凑破招次数；普攻最后一段进入取消窗就接最短的技能（第 4 下）
      pressed.add('attack');
      chainShortestSkill(run, hero, pressed);
      return true;
    }
    if (!near && !ending) {
      frame.moveX = Math.abs(dx) > range.x - 8 ? (dx > 0 ? 1 : -1) : 0;
      frame.moveY = Math.abs(dy) > range.y - 10 ? (dy > 0 ? 1 : -1) : 0;
      return true;
    }
  }
  // 收尾：停止出手，起跳躲全屏冲击波（高度 30）
  if (ending && hero.onGround) pressed.add('jump');
  return true;
}

/** 当前施放是不带下一段的普攻、且已进入可取消到技能的窗口 → 按下最短的就绪近战技能 */
function chainShortestSkill(run: DungeonRun, hero: CombatEntity, pressed: Set<Action>): void {
  const cast = run.world.casts.get(hero.id);
  const skills = hero.skills;
  if (!cast || !skills || cast.def.comboNext) return;
  if (!canCancelAt(cast.def.frame, cast.frame, 'skill')) return;
  let bestSlot: number | undefined;
  let bestFrames = Number.POSITIVE_INFINITY;
  for (let slot = 1; slot < skills.slots.length; slot++) {
    const id = skills.slots[slot];
    if (!id) continue;
    const def = run.skills.get(id);
    if (!def || !def.hit || !def.range || def.type === 'buff') continue; // 要能马上打到 Boss 的近战判定
    if (!skills.isReady(id) || hero.mp < def.mpCost) continue;
    if (!def.airOk && !hero.onGround) continue;
    const frames = totalFrames(def.frame);
    if (frames > SHORT_CAST_TICKS + 4) continue;
    if (frames < bestFrames) {
      bestFrames = frames;
      bestSlot = slot;
    }
  }
  if (bestSlot !== undefined) pressed.add(SLOT_ACTIONS[bestSlot] ?? 'attack');
}

// ———————————————————————————————— 出手 ————————————————————————————————

/** 按优先级找一个冷却好了、MP 够、范围合适、读条期间不会挨打的技能；返回要按的动作（没有则 undefined） */
function trySkills(run: DungeonRun, hero: CombatEntity, target: CombatEntity, inRange: boolean, adx: number, ady: number, opt: ResolvedOptions): Action | undefined {
  const skills = hero.skills;
  if (!skills) return undefined;
  if (!(inRange || adx <= RANGED_CAST_X && ady <= RANGED_CAST_Y)) return undefined;
  if (target.invulnerableTicks > 0) return undefined; // 无敌 / 召唤中的目标：大招留着
  const safeTicks = safeCastTicks(run, hero);
  for (const slot of opt.skillPriority) {
    const id = skills.slots[slot];
    if (!id || !skills.isReady(id)) continue;
    const def = run.skills.get(id);
    if (!def || hero.mp < def.mpCost) continue;
    if (totalFrames(def.frame) > safeTicks) continue;
    if (def.type === 'buff') return SLOT_ACTIONS[slot] ?? 'attack';
    // 投射物 / 自身区域允许远放；其余要贴身
    if (def.type !== 'projectile' && def.type !== 'area' && !inRange) continue;
    if (!def.airOk && !hero.onGround) continue;
    return SLOT_ACTIONS[slot] ?? 'attack';
  }
  return undefined;
}

/**
 * 现在起手技能最多能读多少 tick 不挨打：
 * 附近（或已点燃引信的自爆怪）很快就能出手的怪 → 它距下次出手的 tick 减余量；
 * Boss 的可破招特殊技快到预警 → 0（要留手去破招）。没有威胁 = Infinity。
 */
function safeCastTicks(run: DungeonRun, hero: CombatEntity): number {
  let safest = Number.POSITIVE_INFINITY;
  for (const record of run.monsters) {
    const e = record.entity;
    if (!isAlive(e) || !record.brain.canAttackNow || run.world.casts.has(e.id)) continue;
    const profile = record.def.ai;
    const adx = Math.abs(e.pos.x - hero.pos.x);
    const ady = Math.abs(e.pos.y - hero.pos.y);
    const fuse = record.brain.fuseLit;
    const approach = record.def.archetype === 'ranged' ? 60 : MELEE_APPROACH_X;
    const inPosition = adx <= profile.attackRangeX + hero.body.hw + approach && ady <= profile.attackRangeY + 36;
    if (!inPosition && !fuse) continue;
    const wait = fuse ? 12 : record.brain.attackCooldownTicks;
    safest = Math.min(safest, wait - CAST_SAFETY_MARGIN);
  }
  const boss = run.boss;
  if (boss) {
    for (const special of boss.specials) {
      const def = special.def;
      if (!((def.breakHits ?? 0) > 0)) continue;
      if (def.phases && !def.phases.includes(boss.phaseIndex)) continue;
      if (special.state === 'cooldown' && special.cooldownTicks <= BREAK_WINDOW_GUARD) safest = Math.min(safest, 0);
    }
  }
  return Math.max(0, safest);
}

function finish(frame: InputFrame, moveX: Dir, moveY: Dir, action?: Action, pressed?: Set<Action>): InputFrame {
  frame.moveX = moveX;
  frame.moveY = moveY;
  if (action) (pressed ?? (frame.pressed as Set<Action>)).add(action);
  return frame;
}

function nearestEnemy(run: DungeonRun, hero: CombatEntity): CombatEntity | undefined {
  let best: CombatEntity | undefined;
  let bestDist = Number.POSITIVE_INFINITY;
  const bossEntity = run.boss?.entity;
  const bossBurrowed = run.boss?.burrowed ?? false;
  for (const record of run.monsters) {
    const e = record.entity;
    if (!isAlive(e) || e.invulnerableTicks > 0) continue;
    if (bossBurrowed && e === bossEntity) continue;
    // 给 Boss 回血的（封印柱）稍微优先；其次最近的
    const priority = record.def.behaviors?.includes('healBoss') ? 150 : 0;
    const dist = Math.abs(e.pos.x - hero.pos.x) + Math.abs(e.pos.y - hero.pos.y) * 1.5 - priority;
    if (dist < bestDist) {
      bestDist = dist;
      best = e;
    }
  }
  return best;
}

/**
 * 需要侧移躲开的威胁：朝自己起手（预警帧）的近战 / 飞向自己的投射物。
 * 返回纵深方向（-1 后 / 1 前），不需要躲返回 0。
 */
function incomingThreat(run: DungeonRun, hero: CombatEntity): Dir {
  const enemies = new Set<number>();
  for (const record of run.monsters) if (isAlive(record.entity)) enemies.add(record.entity.id);
  const dy = (y: number): number => hero.pos.y - y;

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
