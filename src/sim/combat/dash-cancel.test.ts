/**
 * CombatWorld · 位移残余速度（核心回归）。
 *
 * 规则：
 *   1. 冲刺帧（dash.frames）结束后 vel.x 清零 —— 冲刺技能自己的收招里不再继续滑行；
 *   2. 起手（tryCast 成功）清掉水平残余速度 —— 跑步中起手、冲刺中取消到下一个技能，都不会把速度带进新施放；
 *      空中施放保留跳跃动量。
 * 驱动方式与 GameScene.simStep 同口径：顿帧期间英雄与世界一起冻结，英雄不能行动时由世界积分其运动。
 */

import { describe, expect, it } from 'vitest';
import { BUFF_REGISTRY } from '../../data/buffs';
import { SKILL_REGISTRY } from '../../data/skills';
import { KNOCKBACK_FRICTION } from '../core/body';
import { canAct, type CombatEntity } from '../core/entity';
import { isStunned } from '../core/state-machine';
import { createEventBus, type SimEvents } from '../events';
import type { Action } from '../input';
import { createRng } from '../rng';
import { defaultTuningValues, resolveTuning } from '../tuning';
import { CombatWorld } from './combat';
import { SkillRuntime, type SkillDef } from './skills';

const DT = 1 / 60;

/** 冲刺 120px / 10 帧，收招 20 帧；第 4 帧起可取消到技能 */
const DASH: SkillDef = {
  id: 't_dash',
  name: '测试冲刺',
  type: 'dash',
  frame: { startup: 4, active: 2, recovery: 20, cancelFrom: 4, cancelInto: ['skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  dash: { distance: 120, frames: 10 },
};

/** 不带位移的长时间施放（61 帧）：残余速度会在这里暴露成大段滑行 */
const FOLLOW: SkillDef = {
  id: 't_follow',
  name: '测试后继',
  type: 'melee',
  frame: { startup: 30, active: 1, recovery: 30 },
  cooldownTicks: 0,
  mpCost: 0,
};

/** 空中可用的技能 */
const AIR: SkillDef = { ...FOLLOW, id: 't_air', name: '测试空中', frame: { startup: 5, active: 1, recovery: 5 }, airOk: true };

function makeWorld() {
  return new CombatWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(1),
    events: createEventBus<SimEvents>(),
    skills: new Map<string, SkillDef>([...SKILL_REGISTRY, ...[DASH, FOLLOW, AIR].map((def) => [def.id, def] as const)]),
    buffs: BUFF_REGISTRY,
  });
}

/** 槽位：1 = 后继 / 空中技能，6 = 冲刺 */
function spawnHero(world: CombatWorld, slot1: string): CombatEntity {
  return world.spawn({
    kind: 'player',
    name: '英雄',
    pos: { x: 200, y: 70 },
    stats: { hp: 18000, maxHp: 18000, mp: 9000, maxMp: 9000, physicalAtk: 1000, critChance: 0, defense: 0, level: 70 },
    skills: new SkillRuntime(['sm_basic_1', slot1, null, null, null, null, 't_dash']),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
}

function drive(world: CombatWorld, hero: CombatEntity, ticks: number, held?: ReadonlySet<Action>): void {
  for (let i = 0; i < ticks; i++) {
    if (world.hitStopTicks > 0) {
      world.step(DT, held);
      continue;
    }
    const acting = canAct(hero) && !world.casts.has(hero.id);
    if (!acting) world.stepBody(hero, DT, isStunned(hero.state) ? KNOCKBACK_FRICTION : undefined);
    world.step(DT, held);
  }
}

/** 推进到施放进入指定帧（用于卡在取消窗内取消） */
function driveToFrame(world: CombatWorld, hero: CombatEntity, frame: number): void {
  for (let i = 0; i < 120; i++) {
    const cast = world.casts.get(hero.id);
    if (cast && cast.frame >= frame) return;
    drive(world, hero, 1);
  }
}

describe('CombatWorld · 位移残余速度', () => {
  it('冲刺帧结束后 vel.x 清零：冲刺 120px 的技能总位移 ≈ 120，收招里不再滑行', () => {
    const world = makeWorld();
    const hero = spawnHero(world, 't_follow');
    expect('rejected' in world.tryCast(hero.id, 6)).toBe(false);
    drive(world, hero, 12); // 冲刺 10 帧走完
    const afterDash = hero.pos.x - 200;
    expect(hero.vel.x).toBe(0);
    expect(Math.abs(afterDash - 120)).toBeLessThanOrEqual(12); // stepBody 先于 world.step 一拍，最多多算一步
    drive(world, hero, 20); // 收招 14 帧
    expect(hero.pos.x - 200).toBeCloseTo(afterDash, 5);
  });

  it('冲刺中取消到不带位移的技能：不持续滑行（修复前会以冲刺速度滑完整个后继施放）', () => {
    const world = makeWorld();
    const hero = spawnHero(world, 't_follow');
    world.tryCast(hero.id, 6);
    driveToFrame(world, hero, 5); // 取消窗一开
    const atCancel = hero.pos.x - 200;
    expect(atCancel).toBeGreaterThanOrEqual(36);
    expect(atCancel).toBeLessThanOrEqual(60);
    const next = world.tryCast(hero.id, 1);
    expect('rejected' in next).toBe(false);
    expect('skillId' in next && next.skillId).toBe('t_follow');
    expect(hero.vel.x).toBe(0);
    drive(world, hero, 80); // 后继施放 61 帧
    expect(world.casts.has(hero.id)).toBe(false);
    const total = hero.pos.x - 200;
    expect(total).toBeLessThanOrEqual(atCancel + 12 + 1); // 只多滑取消前一拍的速度，不会滑出几百像素
    expect(total).toBeLessThan(120);
  });

  it('跑步中起手：起手清掉水平速度，施放期间原地不动', () => {
    const world = makeWorld();
    const hero = spawnHero(world, 't_follow');
    hero.vel.x = 300; // stepPlayer 加速到跑速后在同一拍起手
    expect('rejected' in world.tryCast(hero.id, 1)).toBe(false);
    expect(hero.vel.x).toBe(0);
    drive(world, hero, 30);
    expect(hero.pos.x).toBe(200);
  });

  it('空中施放保留跳跃动量', () => {
    const world = makeWorld();
    const hero = spawnHero(world, 't_air');
    hero.onGround = false;
    hero.pos.z = 40;
    hero.vel.x = 240;
    hero.vel.z = 0;
    expect('rejected' in world.tryCast(hero.id, 1)).toBe(false);
    expect(hero.vel.x).toBe(240);
    drive(world, hero, 3);
    expect(hero.pos.x).toBeGreaterThan(200);
  });
});
