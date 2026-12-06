/**
 * 幽灵列车 · 多种子无头回归（自动试玩机器人）。
 *
 * 每个种子从第 1 房打到巨灵布鲁并结算，要求通关（phase = cleared）。
 * 诊断：DBG_ROOM=<房间号> 打印该房起英雄每次受击 / 窒息 / 区域 / Boss 特殊技；SEEDS=1,2,3 指定种子。
 */
import { expect, it } from 'vitest';
import { DT, GHOST_TRAIN, makeRun } from './testing/fixtures';
import { autopilotFrame } from './testing/autopilot';

const SEEDS = (process.env.SEEDS ?? '1,2,3,4,5,11,42,70').split(',').map((part) => Number.parseInt(part.trim(), 10)).filter((n) => Number.isFinite(n));
/** 从第几房开始打印逐次受击（缺省不打印） */
const VERBOSE_ROOM = process.env.DBG_ROOM !== undefined ? Number(process.env.DBG_ROOM) : null;
const MAX_TICKS = 60 * 60 * 20;

it.each(SEEDS)('幽灵列车 seed %i 无头全程通关', (seed) => {
  const run = makeRun(GHOST_TRAIN, { seed });
  let room = -1;
  let bossMinHp = Number.POSITIVE_INFINITY;
  const hitsBySource = new Map<string, { count: number; damage: number }>();
  const verbose = VERBOSE_ROOM !== null;
  run.events.on('room:enter', (e) => {
    room = e.index;
    if (verbose) console.log(`ENTER room ${e.index} tick ${run.tick} heroHp=${Math.round(run.hero.hp)}`);
  });
  run.events.on('room:clear', (e) => {
    if (verbose) console.log(`CLEAR room ${e.index} tick ${run.tick} heroHp=${Math.round(run.hero.hp)}`);
  });
  run.simEvents.on('combat:hit', (hit) => {
    if (hit.targetId === run.hero.id) {
      const a = run.recordOf(hit.attackerId);
      const key = hit.skillId ?? (a ? `${a.def.id}:zone` : 'zone');
      const entry = hitsBySource.get(key) ?? { count: 0, damage: 0 };
      entry.count++;
      entry.damage += hit.damage;
      hitsBySource.set(key, entry);
      if (verbose && room >= (VERBOSE_ROOM ?? 0)) {
        console.log(`  HIT hero -${hit.damage}${hit.crit ? '(crit)' : ''} by ${a?.def.id ?? hit.attackerId} skill=${key} tick=${run.tick} state=${hit.targetState} pos=${Math.round(run.hero.pos.x)},${Math.round(run.hero.pos.y)}`);
      }
    } else if (hit.attackerId === run.hero.id && run.boss && hit.targetId === run.boss.entity.id) {
      bossMinHp = Math.min(bossMinHp, run.boss.entity.hp);
    }
  });
  run.simEvents.on('buff:tick', (t) => {
    if (t.id !== run.hero.id) return;
    const key = `dot:${t.buffId}`;
    const entry = hitsBySource.get(key) ?? { count: 0, damage: 0 };
    entry.count++;
    entry.damage += t.damage;
    hitsBySource.set(key, entry);
    if (verbose && room >= (VERBOSE_ROOM ?? 0)) console.log(`  DOT -${t.damage} ${t.buffId} tick=${run.tick}`);
  });
  run.events.on('hero:suffocate', (d) => {
    const key = 'dot:fog';
    const entry = hitsBySource.get(key) ?? { count: 0, damage: 0 };
    entry.count++;
    entry.damage += d.damage;
    hitsBySource.set(key, entry);
    if (verbose && room >= (VERBOSE_ROOM ?? 0)) console.log(`  SUFFOCATE -${d.damage} tick=${run.tick}`);
  });
  // 直接扣血（船长安全地带外）：按 tick 对账 HP 变化
  let lastHp = run.hero.hp;
  let directDamage = 0;
  run.events.on('zone:spawn', (z) => {
    if (verbose && room >= (VERBOSE_ROOM ?? 0)) console.log(`  ZONE ${z.kind} @${Math.round(z.x)},${Math.round(z.y)} r=${z.radius} tele=${z.telegraphTicks} tick=${run.tick}`);
  });
  run.events.on('boss:special', (s) => {
    if (verbose && room >= (VERBOSE_ROOM ?? 0)) console.log(`  BOSS ${s.specialId} ${s.state} tick=${run.tick}`);
  });
  run.events.on('boss:phase', (s) => {
    if (verbose && room >= (VERBOSE_ROOM ?? 0)) console.log(`  BOSS PHASE ${s.phase} tick=${run.tick}`);
  });
  run.start();
  let ticks = 0;
  while (run.phase !== 'cleared' && run.phase !== 'failed' && run.phase !== 'aborted' && run.phase !== 'dead' && ticks < MAX_TICKS) {
    run.step(DT, autopilotFrame(run));
    ticks++;
    const hp = run.hero.hp;
    if (hp < lastHp) directDamage += lastHp - hp;
    lastHp = hp;
    if (verbose && ticks % 600 === 0 && room >= (VERBOSE_ROOM ?? 0)) {
      console.log(`t=${(ticks / 60).toFixed(0)}s hero hp=${Math.round(run.hero.hp)} x=${Math.round(run.hero.pos.x)} boss=${run.boss ? `${Math.round((run.boss.entity.hp / run.boss.entity.maxHp) * 100)}%` : '-'} enemies=${run.monsters.filter((m) => m.entity.state !== 'dead').map((m) => `${m.def.id.replace('gt_', '')}:${Math.round((m.entity.hp / m.entity.maxHp) * 100)}%`).join(' ')}`);
    }
  }
  const boss = run.boss?.entity;
  const hits = [...hitsBySource.entries()].map(([key, v]) => `${key}×${v.count}(-${v.damage})`).join(' ');
  // eslint-disable-next-line no-console
  console.log(`[ghost-train seed ${seed}] phase=${run.phase} room=${run.roomIndex} ticks=${ticks} (${(ticks / 60).toFixed(0)}s) hitsTaken=${run.hitsTaken} totalLoss=${Math.round(directDamage)} heroHp=${Math.round(run.hero.hp)} bossMin=${boss ? `${(Math.min(bossMinHp, boss.hp) / boss.maxHp * 100).toFixed(0)}%` : '-'} grade=${run.result?.grade ?? '-'} | ${hits}`);
  expect(run.phase, `seed ${seed}: phase=${run.phase} room=${run.roomIndex} tick=${run.tick} heroHp=${run.hero.hp}`).toBe('cleared');
  expect(run.result?.outcome).toBe('clear');
}, 120_000);
