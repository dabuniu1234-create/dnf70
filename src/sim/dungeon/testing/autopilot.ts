/**
 * 自动试玩（纯规则层「机器人玩家」）：每 tick 根据副本状态生成一份 InputFrame。
 *
 * 用途：vitest 无头跑完整本副本（房间流转 / Boss 机制 / 结算）、OhMyGame 试玩桥的冒烟。
 * 不是游戏逻辑的一部分：正常玩法不依赖它；它只读 DungeonRun，通过 step(dt, frame) 驱动。
 *
 * 优先级（高 → 低）：
 *   0.9 雾前安全线（非 Boss 房）：离雾前沿不足 fogPressure 就一律向右——回头打怪 / 贴脸后退 / 躲区域都不许把人送进雾里，
 *      怪会追过来，出线再打；
 *   1. 地面威胁（副本区域红框 / 怪的区域技能 / 怪正在读的区域技）：带余量判定——离开红框后还要多走一段才停（滞回，
 *      避免刚出红框就折返），横向 / 纵深哪边近走哪边，撞墙换轴；低矮的（冲击波 / 自爆 / 尸爆）在生效前起跳；
 *   2. Boss 可破招预警（全屏冲击波）：贴身普攻凑破招次数，收尾前起跳；
 *   2.5 Boss 潜地（无色感应）：走到房间中央再等它冒出——撕咬红框要 120 px 的横向余地才躲得开，贴墙必中；
 *   4. 侧移躲开：朝自己起手的近战 / 突进 / 投射物施放、飞来的投射物（方向保持一段，不在怪身上左右横跳；贴墙换边穿过它）；
 *   5. 船长安全地带外往里走；
 *   6. Boss 房贴墙时先离墙（背靠墙时拳头 / 撕咬只能沿纵深躲，错不开）；
 *   6.6 Boss 房贴雾让位：车头的雾是软狂暴计时，雾沿贴到身后（< 90 px）就够不着也先往右走，在雾里一律先出雾；
 *   7. 打目标（封印柱绝对优先 → 远程小怪 → 最近）：普攻距离取自普攻技能的攻击框；背对目标先转身；
 *      起手前先算「这一下把我锁到第几帧」，锁身期间如果有怪能在自己站位、赶在我收招前就出手（距它出手 + 它的起手 < 锁身 + 躲避余量），
 *      就不起手——等它出手进了冷却再输出。
 *
 * 诊断依据：docs/reports/diag-ghost-train-headless.md。
 */

import { SLOT_ACTIONS, type SkillDef } from '../../combat/skills';
import { canCancelAt, totalFrames } from '../../core/frame-data';
import { DEFAULT_BOUNDS, ROOM } from '../../core/body';
import { exitPosition } from '../../dungeon-layout';
import { isAlive, type CombatEntity } from '../../core/entity';
import type { Action, InputFrame } from '../../input';
import type { DungeonRun } from '../dungeon-run';
import type { MonsterRecord } from '../ai';

export interface AutopilotOptions {
  /** 技能槽优先级（下标 1..13），越靠前越优先放 */
  readonly skillPriority?: readonly number[];
  /** 普攻技能没有攻击框时的兜底距离（目标半宽 + 此值） */
  readonly reach?: number;
  /** 雾前安全线：非 Boss 房雾前沿离玩家这么近（px）就一律向右让位（到右墙为止） */
  readonly fogPressure?: number;
  /** 离开红框边缘后还要多走的余量（滞回，像素） */
  readonly zoneMargin?: number;
  /** 低矮区域生效前多少 tick 起跳（跳跃高度 160：起跳约 20 tick 后接近顶点） */
  readonly jumpLeadTicks?: number;
  /** Boss 房离侧墙至少这么远才出手（贴墙时拳头 / 撕咬躲不开） */
  readonly wallMargin?: number;
  /** 决策回调（诊断用）：每 tick 命中的规则名 + 细节 */
  readonly trace?: (rule: string, detail?: string) => void;
}

export const DEFAULT_AUTOPILOT: AutopilotOptions = {
  skillPriority: [6, 5, 4, 3, 2, 1],
  reach: 44,
  fogPressure: 140,
  zoneMargin: 24,
  jumpLeadTicks: 20,
  wallMargin: 150,
};

type Dir = -1 | 0 | 1;

/** 顶部高度不超过它的副本区域可以跳过去（冲击波 30 / 自爆 80 / 尸爆 110；跳跃高度 160） */
const JUMPABLE_Z = 110;
/** 「短技能」上限：总帧数不超过它的技能不会把人锁在怪物的起手时间里 */
const SHORT_CAST_TICKS = 20;
/** 收招后至少还要留这么多 tick 给自己错位躲开（Boss 巨爪纵深判定 33 px ≈ 10 tick + 余量） */
const DODGE_TICKS = 12;
/** 没有技能表的怪按这个起手算 */
const DEFAULT_STARTUP = 24;
/** Boss 的可破招特殊技还有这么多 tick 到预警时，不再起手长技能 */
const BREAK_WINDOW_GUARD = 60;
/** 投射物 / 自身区域 / 纯 buff 的远放距离 */
const RANGED_CAST_X = 260;
const RANGED_CAST_Y = 24;
/** 远程普通怪（小恶灵 / 食灵者）的目标优先距离加成：够得着就先清——它们会躲在后头一直放冷箭 */
const RANGED_PRIORITY = 400;
/** Boss 潜地时退守的房间中央位置 */
const CENTER_X = Math.round(ROOM.width / 2);
const CENTER_Y = Math.round(ROOM.depth / 2);
/** Boss 房：雾前沿离玩家这么近（px）就往右让位（车头的雾约 7 px/s，让一次能安稳打十来秒） */
const BOSS_FOG_GAP = 90;
/** 非 Boss 房：雾前沿（或雾里）离玩家不足这么近（px）就什么都不管先向右出雾 */
const FOG_CRITICAL_GAP = 60;
/** 非 Boss 房：雾前缓冲里，身后这么远（px）以内的残怪用飞行技能原地点掉，不追进雾 */
const STRAGGLER_X = 360;

interface ResolvedOptions {
  readonly skillPriority: readonly number[];
  readonly reach: number;
  readonly fogPressure: number;
  readonly zoneMargin: number;
  readonly jumpLeadTicks: number;
  readonly wallMargin: number;
  readonly trace: ((rule: string, detail?: string) => void) | undefined;
}

function resolve(options: AutopilotOptions): ResolvedOptions {
  return {
    skillPriority: options.skillPriority ?? DEFAULT_AUTOPILOT.skillPriority ?? [],
    reach: options.reach ?? DEFAULT_AUTOPILOT.reach ?? 44,
    fogPressure: options.fogPressure ?? DEFAULT_AUTOPILOT.fogPressure ?? 140,
    zoneMargin: options.zoneMargin ?? DEFAULT_AUTOPILOT.zoneMargin ?? 24,
    jumpLeadTicks: options.jumpLeadTicks ?? DEFAULT_AUTOPILOT.jumpLeadTicks ?? 20,
    wallMargin: options.wallMargin ?? DEFAULT_AUTOPILOT.wallMargin ?? 150,
    trace: options.trace,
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
  const casting = run.world.casts.has(hero.id);

  // —— 迷雾状态：非 Boss 房是左侧推进的毒雾（硬倒计时），Boss 房是软狂暴计时 ——
  const fog = run.fog;
  const fogStarted = fog !== undefined && fog.started && !fog.done;
  const fogGap = fog ? hero.pos.x - fog.x : Number.POSITIVE_INFINITY;

  // —— 0.9 雾里 / 雾沿贴身（非 Boss 房）：一律向右出雾（到右墙为止），什么都不打 ——
  const inFog = fog !== undefined && fog.inFog;
  const fogCritical = fogStarted && run.room.kind !== 'boss' && (inFog || fogGap < FOG_CRITICAL_GAP);
  if (fogCritical && hero.pos.x < DEFAULT_BOUNDS.maxX - 1) {
    const dyEnemy = enemy ? enemy.pos.y - hero.pos.y : 0;
    opt.trace?.('fog-critical', `gap=${Math.round(fogGap)}`);
    return finish(frame, 1, Math.abs(dyEnemy) > 10 ? (dyEnemy > 0 ? 1 : -1) : 0);
  }
  // 雾前缓冲（非 Boss 房，离雾沿不足 fogPressure）：不许再往左走——回头打怪 / 贴脸后退 / 躲区域的左向一律清零，
  // 只留「转身点按」一步（allowLeft）；纵深照常，怪会追过来，出缓冲区再按常规打
  const fogBuffered = fogStarted && run.room.kind !== 'boss' && fogGap < opt.fogPressure;
  let allowLeft = false;
  const out = (dirX: Dir, dirY: Dir, action?: Action): InputFrame => finish(frame, fogBuffered && dirX < 0 && !allowLeft ? 0 : dirX, dirY, action, pressed);

  // —— 1. 地面威胁：红框 / 已生效的敌方区域 / 怪正在读的区域技（带余量 = 滞回） ——
  const threat = pickThreat(run, hero, opt.zoneMargin);
  if (threat) {
    // 低矮的（冲击波 / 自爆 / 尸爆）：生效前起跳从头顶过去；同时横向 / 纵深离开红框
    if (threat.jumpable && threat.telegraph > 0 && threat.telegraph <= opt.jumpLeadTicks && hero.onGround) pressed.add('jump');
    const dirs = fleeDirs(threat, hero, enemy, opt.zoneMargin);
    opt.trace?.('zone', `${threat.kind}@${Math.round(threat.x)},${Math.round(threat.y)}`);
    return out(dirs.dirX, dirs.dirY);
  }

  // —— 2. Boss 可破招预警（全屏冲击波）：贴身打满破招次数，收尾前起跳 ——
  if (bossTelegraph(run, hero, opt, frame, pressed)) {
    opt.trace?.('boss-telegraph');
    return frame;
  }

  // —— 2.5 Boss 潜地：走到房间中央等它冒出（不出手）；Boss 已死就不等了 ——
  const bossAlive = run.boss !== undefined && isAlive(run.boss.entity);
  if (run.boss?.burrowed && bossAlive) {
    moveX = Math.abs(hero.pos.x - CENTER_X) > 30 ? (CENTER_X > hero.pos.x ? 1 : -1) : 0;
    moveY = Math.abs(hero.pos.y - CENTER_Y) > 10 ? (CENTER_Y > hero.pos.y ? 1 : -1) : 0;
    opt.trace?.('burrow');
    return out(moveX, moveY);
  }

  // —— 3. Boss 房贴雾让位：雾前沿贴到身后（或在雾里）→ 够不着目标就先往右走（见 6.6） ——
  // Boss 房的雾推满整间要四分钟，是软狂暴：不硬推，只在雾沿贴近时让位
  const bossFogPush: Dir = fog !== undefined && fogStarted && run.room.kind === 'boss' && (fog.inFog || fogGap < BOSS_FOG_GAP) ? 1 : 0;

  // —— 4. 侧移躲威胁 ——
  const sidestep = incomingThreat(run, hero);
  if (sidestep) {
    opt.trace?.('sidestep', sidestep > 0 ? '+y' : '-y');
    return out(0, sidestep);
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
    if (bossFogPush !== 0) moveX = bossFogPush;
    else if (safeX !== 0 || safeY !== 0) {
      moveX = safeX;
      moveY = safeY;
    } else if (run.doorsOpen && run.room.doors.length > 0) {
      const side = run.room.doors.find(door => door.side !== 'left')?.side;
      if (!side || side === 'left') return out(-1, 0);
      const exit = exitPosition(side);
      moveX = side === 'right' ? 1 : Math.abs(hero.pos.x - exit.x) < 14 ? 0 : hero.pos.x < exit.x ? 1 : -1;
      moveY = Math.abs(hero.pos.y - exit.y) < 10 ? 0 : hero.pos.y < exit.y ? 1 : -1;
    }
    return out(moveX, moveY);
  }

  // —— 6.5 Boss 房贴墙：背靠侧墙时不出手，先往房间中间走（穿过 Boss 也走；没有身体碰撞） ——
  // 雾沿贴到身后时不离墙：往中间走等于往雾里走，会跟 6.6 来回拉锯谁也打不着（背靠墙硬打是两害相权取其轻）
  const boss = run.boss;
  if (boss && isAlive(boss.entity) && !boss.busy && !casting && bossFogPush === 0) {
    const wallGap = Math.min(hero.pos.x - DEFAULT_BOUNDS.minX, DEFAULT_BOUNDS.maxX - hero.pos.x);
    if (wallGap < opt.wallMargin) {
      moveX = hero.pos.x - DEFAULT_BOUNDS.minX < DEFAULT_BOUNDS.maxX - hero.pos.x ? 1 : -1;
      opt.trace?.('wall');
      return out(moveX, 0);
    }
  }

  const dx = target.pos.x - hero.pos.x;
  const dy = target.pos.y - hero.pos.y;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  // 普攻距离取自普攻技能的攻击框：从自己身体前缘伸出 reach，打到目标受击框
  const range = attackRangeOf(run, hero, target, opt);
  const inRange = adx <= range.x && ady <= range.y;
  const mayAttack = canStartAttack(run, hero);

  // 安全地带外：先朝地带靠；够得着的怪顺手打
  if (safeX !== 0 || safeY !== 0) {
    if (!inRange) {
      moveX = safeX;
      moveY = safeY !== 0 ? safeY : ady > 8 ? (dy > 0 ? 1 : -1) : 0;
      return out(moveX, moveY);
    }
    const skill = mayAttack ? trySkills(run, hero, target, inRange, adx, ady, opt) : undefined;
    if (skill) return out(0, 0, skill);
    if (mayAttack) pressed.add('attack');
    return out(0, 0);
  }

  if (!inRange) {
    if (adx > range.x - 6) moveX = dx > 0 ? 1 : -1;
    if (ady > range.y - 8) moveY = dy > 0 ? 1 : -1;
  }
  // 贴太近就稍微退一点，避免和怪体重叠；退到墙边 / 身后有雾时改侧移
  if (adx < target.body.hw + hero.body.hw + 6 && ady <= 10) {
    const back: Dir = dx >= 0 ? -1 : 1;
    const room = back === 1 ? ROOM.width - DEFAULT_BOUNDS.maxX : hero.pos.x - DEFAULT_BOUNDS.minX;
    if (room > 60 && !fogStarted) moveX = back;
    else moveY = hero.pos.y < ROOM.depth / 2 ? 1 : -1;
  }

  // —— 6.6 Boss 房贴雾让位：雾前沿贴到身后时够不着目标就先往右走；已经在雾里一律先出雾（右墙让无可让才站着打） ——
  if (bossFogPush !== 0 && (!inRange || (fog?.inFog ?? false)) && hero.pos.x < DEFAULT_BOUNDS.maxX - 2) {
    opt.trace?.('boss-fog', fog?.inFog ? 'in-fog' : `gap=${Math.round(fogGap)}`);
    return out(bossFogPush, ady > 8 ? (dy > 0 ? 1 : -1) : 0);
  }

  // —— 6.7 雾前缓冲里的身后残怪（躲在雾里放冷箭的小恶灵 / 食灵者）：不追进雾，原地对齐纵深、转身用飞行技能点掉 ——
  if (fogBuffered && !inRange && dx < 0 && adx <= STRAGGLER_X) {
    const skill = mayAttack ? trySkills(run, hero, target, false, Math.min(adx, RANGED_CAST_X), ady, opt, true) : undefined;
    if (skill) {
      allowLeft = true;
      opt.trace?.('fog-straggler', skill);
      return out(-1, 0, skill);
    }
    return out(0, ady > RANGED_CAST_Y - 6 ? (dy > 0 ? 1 : -1) : 0);
  }

  // 背对目标先转身：攻击框 / 投射物伸向 facing 一侧，stepPlayer 在同一步内按 moveX 改朝向，之后才出手
  // （贴身回头打允许点按一步；雾前缓冲里够不着的回头不算）
  if ((inRange || moveX === 0) && Math.sign(dx) !== hero.facing) {
    moveX = dx > 0 ? 1 : -1;
    if (moveX < 0 && inRange) allowLeft = true;
  }

  // —— 7. 出手（先看锁身期间会不会挨打） ——
  if (mayAttack) {
    const skill = trySkills(run, hero, target, inRange, adx, ady, opt);
    if (skill) {
      opt.trace?.('attack-skill', skill);
      return out(moveX, moveY, skill);
    }
    if (inRange) {
      pressed.add('attack');
      opt.trace?.('attack-basic');
      return out(moveX, moveY);
    }
    opt.trace?.('approach', `${run.recordOf(target.id)?.def.id ?? 'hero'}@${Math.round(adx)},${Math.round(ady)} range=${Math.round(range.x)},${Math.round(range.y)}`);
    return out(moveX, moveY);
  }
  const lock = basicLockTicks(run, hero) ?? 0;
  const blocker = threatDuringLock(run, hero, lock);
  const who = run.recordOf(target.id)?.def.id ?? 'hero';
  opt.trace?.(inRange ? 'hold' : 'approach', `${who}@${Math.round(adx)},${Math.round(ady)}${blocker ? ` blocked-by=${blocker.who ?? 'projectile'}@${Math.round(blocker.wait)}` : ''}`);
  return out(moveX, moveY);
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
  // 攻击框以施放者中心为纵深中心、从身体前缘伸出 reach：目标受击框要碰到它
  const depth = (basic?.range?.depth ?? 44) / 2;
  return { x: target.body.hw + hero.body.hw + reach - 2, y: Math.max(6, depth + target.body.hd - 1) };
}

// ———————————————————————————————— 威胁包络 / 锁身 ————————————————————————————————

interface Incoming {
  /** 距它生效还有多少 tick（引信点燃 = 0） */
  readonly wait: number;
  /** 威胁来源（诊断用） */
  readonly who?: string;
}

/**
 * 这只怪接下来会不会打到自己：会 → 返回距生效的 tick 数；不会 → undefined。
 *   - 正在读条（起手帧内）：按它这一招的判定范围算包络，wait = 剩余起手；
 *   - 引信点燃的自爆怪：wait = 0（爆炸区域跟着它，规则 1 会躲）；
 *   - 空闲 / 冷却：按 AI 出手条件算包络，wait = 距出手 + 它最短的起手。
 */
function incomingOf(run: DungeonRun, hero: CombatEntity, record: MonsterRecord): Incoming | undefined {
  const e = record.entity;
  if (!isAlive(e) || record.brain.busy || !record.brain.canAttackNow) return undefined;
  const cast = run.world.casts.get(e.id);
  if (cast) {
    if (cast.def.type === 'buff' || cast.frame >= cast.def.frame.startup) return undefined;
    const reach = castReach(cast.def);
    const depth = castDepth(cast.def) / 2;
    const facingHero = Math.sign(hero.pos.x - e.pos.x) === e.facing;
    if (!facingHero) return undefined;
    if (Math.abs(e.pos.x - hero.pos.x) > reach + e.body.hw + hero.body.hw) return undefined;
    if (Math.abs(e.pos.y - hero.pos.y) > depth + hero.body.hd) return undefined;
    return { wait: cast.def.frame.startup - cast.frame, who: `${record.def.id}:${cast.skillId}` };
  }
  if (record.brain.fuseLit) return { wait: 0, who: record.def.id };
  return idleIncoming(run, record, hero);
}

/**
 * 空闲 / 冷却中的怪接下来那一招：逐个看就绪技能（含普攻）能否打到自己——
 * 距出手 + 起手 + （投射物）飞行时间 + （还没进入出手距离时）走近的时间；取最小。都打不到 = undefined。
 */
function idleIncoming(run: DungeonRun, record: MonsterRecord, hero: CombatEntity): Incoming | undefined {
  const e = record.entity;
  const profile = record.def.ai;
  if (profile.aggroRangeX <= 0 && !record.brain.aggro) return undefined;
  const adx = Math.abs(e.pos.x - hero.pos.x);
  const ady = Math.abs(e.pos.y - hero.pos.y);
  const walk = Math.max(0, adx - (profile.attackRangeX + hero.body.hw));
  const walkTicks = profile.attackRangeX > 0 && record.def.speed.x > 0 ? (walk / record.def.speed.x) * 60 : walk > 0 ? Number.POSITIVE_INFINITY : 0;
  if (!Number.isFinite(walkTicks)) return undefined;
  const skills = e.skills;
  let best: number | undefined;
  let bestWho: string | undefined;
  const consider = (def: SkillDef | undefined, fallbackStartup: number): void => {
    if (def?.type === 'buff') return;
    const reach = def ? castReach(def) + e.body.hw : profile.attackRangeX;
    const depth = def ? castDepth(def) / 2 : profile.attackRangeY;
    if (adx > reach + hero.body.hw) return;
    if (ady > depth + hero.body.hd) return;
    let wait = record.brain.attackCooldownTicks + walkTicks + (def ? def.frame.startup : fallbackStartup);
    if (def?.projectile) wait += Math.max(0, adx - e.body.hw - hero.body.hw) / (def.projectile.speed / 60);
    if (best === undefined || wait < best) {
      best = wait;
      bestWho = `${record.def.id}:${def?.id ?? 'basic'}`;
    }
  };
  if (skills) {
    for (let slot = 0; slot < skills.slots.length; slot++) {
      const id = skills.slots[slot];
      if (!id || !skills.isReady(id)) continue;
      consider(run.skills.get(id), DEFAULT_STARTUP);
    }
  }
  if (skills?.slots[0] === null || !skills) consider(undefined, DEFAULT_STARTUP);
  return best === undefined ? undefined : { wait: best, who: bestWho };
}

/** 招式的横向触及（从身体前缘；突进加位移距离；投射物按射程） */
function castReach(def: SkillDef): number {
  if (def.range) return def.range.reach + (def.dash?.distance ?? 0);
  if (def.projectile) return (def.projectile.speed * def.projectile.lifetimeTicks) / 60;
  if (def.area) return def.area.radius;
  return 0;
}

/** 招式的纵深判定全深 */
function castDepth(def: SkillDef): number {
  if (def.range) return def.range.depth;
  if (def.projectile) return def.projectile.radius * 2;
  if (def.area) return def.area.radius * 2;
  return 0;
}

/** 飞向自己的敌方投射物到达还要多少 tick（已错开纵深 / 正在远离的不算）；没有 = undefined */
function incomingProjectileTicks(run: DungeonRun, hero: CombatEntity): number | undefined {
  let best: number | undefined;
  for (const projectile of run.world.projectiles) {
    if (!run.recordOf(projectile.ownerId)) continue;
    const dx = projectile.pos.x - hero.pos.x;
    if (Math.sign(dx) === Math.sign(projectile.vel.x)) continue; // 正在远离
    if (Math.abs(projectile.pos.y - hero.pos.y) > projectile.radius + hero.body.hd + 4) continue;
    const speed = Math.max(1, Math.abs(projectile.vel.x) / 60);
    const wait = Math.max(0, (Math.abs(dx) - projectile.radius - hero.body.hw) / speed);
    if (best === undefined || wait < best) best = wait;
  }
  return best;
}

/** 接下来 lockTicks 内会打到自己的最近威胁：wait < lockTicks + 躲避余量 */
function threatDuringLock(run: DungeonRun, hero: CombatEntity, lockTicks: number): Incoming | undefined {
  let best: Incoming | undefined;
  for (const record of run.monsters) {
    if (record.def.grade === 'summon' && record.def.behaviors?.includes('healBoss')) continue;
    const incoming = incomingOf(run, hero, record);
    if (!incoming || incoming.wait >= lockTicks + DODGE_TICKS) continue;
    if (!best || incoming.wait < best.wait) best = incoming;
  }
  const projectile = incomingProjectileTicks(run, hero);
  if (projectile !== undefined && projectile < lockTicks + DODGE_TICKS && (!best || projectile < best.wait)) best = { wait: projectile };
  return best;
}

/** 现在按下普攻会把自己锁到动作结束的 tick 数（没有移动取消；连段 = 下一段的总帧数） */
function basicLockTicks(run: DungeonRun, hero: CombatEntity): number | undefined {
  const skills = hero.skills;
  if (!skills) return undefined;
  const cast = run.world.casts.get(hero.id);
  if (cast) {
    if (!canCancelAt(cast.def.frame, cast.frame, 'attack')) return undefined;
    const next = cast.def.comboNext ?? skills.slots[cast.slot];
    const def = next ? run.skills.get(next) : undefined;
    return def ? totalFrames(def.frame) : undefined;
  }
  const def = skills.slots[0] ? run.skills.get(skills.slots[0]) : undefined;
  return def ? totalFrames(def.frame) : undefined;
}

/** 现在起手普攻是否安全：锁身期间没有怪能在我收招前就出手打到自己 */
function canStartAttack(run: DungeonRun, hero: CombatEntity): boolean {
  const lock = basicLockTicks(run, hero);
  if (lock === undefined) return false;
  return threatDuringLock(run, hero, lock) === undefined;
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
  // 怪正在读的区域技：生效前就按它的范围躲（跟随施放者的按施放者位置算）
  for (const [casterId, cast] of run.world.casts) {
    if (!run.recordOf(casterId) || !cast.def.area || cast.frame >= cast.def.frame.startup || cast.def.type === 'buff') continue;
    const caster = run.world.get(casterId);
    if (!caster) continue;
    const spec = cast.def.area;
    const x = spec.followCaster ? caster.pos.x : caster.pos.x + caster.facing * (cast.def.range?.reach ?? 0) * 0.5;
    out.push({ key: `c${casterId}`, kind: cast.skillId, x, y: caster.pos.y, radius: spec.radius, jumpable: false, telegraph: cast.def.frame.startup - cast.frame });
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
  if (!boss || !isAlive(boss.entity) || !view || view.kind !== 'special') return false;
  const entity = boss.entity;
  const special = boss.activeSpecial;
  const ending = view.remainingTicks <= opt.jumpLeadTicks;
  if ((special?.breakHits ?? 0) > 0 && entity.invulnerableTicks <= 0 && isAlive(entity)) {
    const range = attackRangeOf(run, hero, entity, opt);
    const dx = entity.pos.x - hero.pos.x;
    const dy = entity.pos.y - hero.pos.y;
    const near = Math.abs(dx) <= range.x && Math.abs(dy) <= range.y;
    if (near && !ending) {
      // 贴身普攻凑破招次数；这一下锁身结束后还得来得及起跳，否则停手
      const lock = basicLockTicks(run, hero);
      if (lock !== undefined && view.remainingTicks > lock + opt.jumpLeadTicks) {
        pressed.add('attack');
        chainShortestSkill(run, hero, pressed, view.remainingTicks - opt.jumpLeadTicks);
      }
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
function chainShortestSkill(run: DungeonRun, hero: CombatEntity, pressed: Set<Action>, budget: number): void {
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
  if (bestSlot !== undefined && bestFrames <= budget) pressed.add(SLOT_ACTIONS[bestSlot] ?? 'attack');
}

// ———————————————————————————————— 出手 ————————————————————————————————

/** 按优先级找一个冷却好了、MP 够、范围合适、锁身期间不会挨打的技能；返回要按的动作（没有则 undefined）。projectileOnly = 只要飞行技能（点身后的残怪） */
function trySkills(run: DungeonRun, hero: CombatEntity, target: CombatEntity, inRange: boolean, adx: number, ady: number, opt: ResolvedOptions, projectileOnly = false): Action | undefined {
  const skills = hero.skills;
  if (!skills) return undefined;
  if (!(inRange || adx <= RANGED_CAST_X && ady <= RANGED_CAST_Y)) return undefined;
  if (target.invulnerableTicks > 0) return undefined; // 无敌 / 召唤中的目标：大招留着
  const budget = castBudget(run, hero);
  for (const slot of opt.skillPriority) {
    const id = skills.slots[slot];
    if (!id || !skills.isReady(id)) continue;
    const def = run.skills.get(id);
    if (!def || hero.mp < def.mpCost) continue;
    if (totalFrames(def.frame) > budget) continue;
    if (def.type === 'buff') return SLOT_ACTIONS[slot] ?? 'attack';
    // 投射物 / 自身区域允许远放；其余要贴身
    if (projectileOnly ? def.type !== 'projectile' : def.type !== 'projectile' && def.type !== 'area' && !inRange) continue;
    if (!def.airOk && !hero.onGround) continue;
    return SLOT_ACTIONS[slot] ?? 'attack';
  }
  return undefined;
}

/**
 * 现在起手技能最多能读多少 tick 不挨打：
 * 包络里的怪「距生效」减去躲避余量；Boss 的可破招特殊技快到预警 → 0（要留手去破招）。没有威胁 = Infinity。
 */
function castBudget(run: DungeonRun, hero: CombatEntity): number {
  let safest = Number.POSITIVE_INFINITY;
  for (const record of run.monsters) {
    if (record.def.grade === 'summon' && record.def.behaviors?.includes('healBoss')) continue;
    const incoming = incomingOf(run, hero, record);
    if (incoming) safest = Math.min(safest, incoming.wait - DODGE_TICKS);
  }
  const projectile = incomingProjectileTicks(run, hero);
  if (projectile !== undefined) safest = Math.min(safest, projectile - DODGE_TICKS);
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
  // 给 Boss 回血的（封印柱）绝对优先：不清柱子 Boss 打不动
  let pillarBest: CombatEntity | undefined;
  let pillarDist = Number.POSITIVE_INFINITY;
  for (const record of run.monsters) {
    const e = record.entity;
    if (!isAlive(e) || e.invulnerableTicks > 0) continue;
    if (bossBurrowed && e === bossEntity) continue;
    const dist = Math.abs(e.pos.x - hero.pos.x) + Math.abs(e.pos.y - hero.pos.y) * 1.5;
    if (record.def.behaviors?.includes('healBoss')) {
      if (dist < pillarDist) {
        pillarDist = dist;
        pillarBest = e;
      }
      continue;
    }
    // 远程普通怪（小恶灵 / 食灵者）会一直放冷箭：够得着就先清
    const priority = record.def.archetype === 'ranged' && record.def.grade === 'normal' ? RANGED_PRIORITY : 0;
    const score = dist - priority;
    if (score < bestDist) {
      bestDist = score;
      best = e;
    }
  }
  return pillarBest ?? best;
}

/**
 * 需要侧移躲开的威胁：先看飞来的投射物（最急、等不起），再看朝自己起手的近战 / 突进 / 投射物施放。
 * 返回纵深方向（-1 后 / 1 前），不需要躲返回 0。
 */
function incomingThreat(run: DungeonRun, hero: CombatEntity): Dir {
  const enemies = new Set<number>();
  for (const record of run.monsters) if (isAlive(record.entity)) enemies.add(record.entity.id);
  let projectileSide: Dir = 0;
  for (const projectile of run.world.projectiles) {
    if (!enemies.has(projectile.ownerId)) continue;
    const dx = projectile.pos.x - hero.pos.x;
    if (Math.abs(dx) > 180) continue;
    if (Math.sign(dx) === Math.sign(projectile.vel.x)) continue; // 正在远离
    if (Math.abs(projectile.pos.y - hero.pos.y) > 14) continue;
    projectileSide = dodgeSide(run, hero, projectile.pos.y, projectile.radius + hero.body.hd + 4);
  }
  if (projectileSide !== 0) return projectileSide;
  for (const record of run.monsters) {
    const e = record.entity;
    const cast = run.world.casts.get(e.id);
    if (!cast || !isAlive(e) || cast.def.type === 'buff' || cast.def.area) continue;
    if (cast.frame >= cast.def.frame.startup) continue; // 已进入有效帧，躲不掉
    const facingHero = Math.sign(hero.pos.x - e.pos.x) === e.facing;
    if (!facingHero || Math.abs(e.pos.x - hero.pos.x) > castReach(cast.def) + e.body.hw + hero.body.hw + 24) continue;
    if (Math.abs(e.pos.y - hero.pos.y) > castDepth(cast.def) / 2 + hero.body.hd + 6) continue;
    return dodgeSide(run, hero, e.pos.y, castDepth(cast.def) / 2 + hero.body.hd + 4);
  }
  return 0;
}

interface DodgeState {
  side: -1 | 1;
  /** 到这一 tick 为止沿用上次的方向（怪会跟着玩家在纵深上贴过来，按偏移正负逐帧取方向会左右横跳） */
  untilTick: number;
}

const dodgeStates = new WeakMap<DungeonRun, DodgeState>();
/** 方向至少保持这么多 tick */
const DODGE_HOLD_TICKS = 30;

/**
 * 纵深错位方向：远离 enemyY。
 * - 怪会跟着贴过来，所以方向保持一段时间不逐帧翻转；
 * - 「敌人在 need 之外」那一侧没有空间（贴墙）就换边穿过它；
 * - 换边 / 选边时不往飞来的投射物弹道上撞（弹道在自己与目标位置之间就换另一边）。
 */
function dodgeSide(run: DungeonRun, hero: CombatEntity, enemyY: number, need: number): -1 | 1 {
  const state = dodgeStates.get(run);
  const preferred: -1 | 1 = state && state.untilTick > run.tick ? state.side : hero.pos.y >= enemyY ? 1 : -1;
  const lanes: number[] = [];
  for (const projectile of run.world.projectiles) {
    if (!run.recordOf(projectile.ownerId)) continue;
    const dx = projectile.pos.x - hero.pos.x;
    if (Math.abs(dx) > 220 || Math.sign(dx) === Math.sign(projectile.vel.x)) continue;
    lanes.push(projectile.pos.y);
  }
  const ok = (side: -1 | 1): boolean => {
    if (side > 0 ? enemyY + need > ROOM.depth : enemyY - need < 0) return false;
    const target = hero.pos.y + side * need;
    for (const lane of lanes) {
      if ((lane - hero.pos.y) * side > 0 && (lane - target) * side <= 0 && Math.abs(lane - hero.pos.y) < 26 + need) return false;
    }
    return true;
  };
  let side = preferred;
  if (!ok(side)) side = side > 0 ? -1 : 1;
  dodgeStates.set(run, { side, untilTick: run.tick + DODGE_HOLD_TICKS });
  return side;
}
