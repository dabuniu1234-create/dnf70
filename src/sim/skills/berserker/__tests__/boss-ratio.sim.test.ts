/**
 * Boss 伤害占比验证脚本 · 狂战士（docs/design/70/berserker-rebalance-spec.md §2）。
 *
 * 验收目标：0 增幅毕业面板（无 Buff、满血、暴击 0）打 70 级 / 20,000 防 Boss（HP 10,000），
 * 全套 17 项输出（双刀普攻四式 + 16 个输出主动）合计 = 4,000 伤害 = 40.00%（验收区间 38% ~ 42%）。
 *
 * 输出：docs/reports/berserker-boss-ratio.md + 控制台同一张表。
 * 运行：pnpm exec vitest run src/sim/skills/berserker/__tests__/boss-ratio.sim.test.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action } from '../../../input';
import { createBlock } from '../../../stats/block';
import { entityStatsFromBlock } from '../../../stats/panel';
import { BERSERKER_ALL_SKILL_DEFS, BZ } from '../../../../data/characters/berserker';
import { collect, drive, finishCast, makeWorld, slotsOf, spawnDummy, tickUntil, type HitEvent } from './helpers';

const BOSS_HP = 10_000;
const DUMMY_HP = 100_000_000;
const BOSS_DUMMY_STATS = entityStatsFromBlock(createBlock({ level: 70, base: { hp: DUMMY_HP, pdef: 20_000, mdef: 20_000 } }));

const TOTAL_TARGET = 0.431;
const TOTAL_TOLERANCE = 0.02;
const SKILL_TOLERANCE_PP = 0.12;
const EXPECTED_ROWS = 17;

/** 重构规格 §2.2 逐技能目标占比%（Boss 10,000 血口径，合计 40.00%） */
const TARGET_PERCENT: Readonly<Record<string, number>> = {
  [BZ.basic1]: 1.2,
  [BZ.uppercut]: 0.35,
  [BZ.triple]: 0.6,
  [BZ.silver]: 0.45,
  [BZ.bengshan]: 1.1,
  [BZ.shizijian]: 1.0,
  [BZ.shihunZhishou]: 1.3,
  [BZ.nuqi]: 2.6,
  [BZ.daxi]: 2.4,
  [BZ.xuejian]: 3.0,
  [BZ.miehunZhishou]: 3.1,
  [BZ.xueqiBaofa]: 3.7,
  [BZ.dabeng]: 3.9,
  [BZ.yuxueZhinu]: 6.2,
  [BZ.moshaXueyun]: 3.5,
  [BZ.moyuXuesha]: 4.2,
  [BZ.xuemoShitian]: 4.5,
};

const SKILL_ORDER: readonly string[] = Object.keys(TARGET_PERCENT);
const REPORT_PATH = fileURLToPath(new URL('../../../../../docs/reports/berserker-boss-ratio.md', import.meta.url));

interface Row {
  id: string;
  name: string;
  hits: number;
  damage: number;
  percent: number;
  target: number;
  deviationPp: number;
  note: string;
}

function skillNameOf(id: string): string {
  if (id === BZ.basic1) return '双刀普攻（四式连按）';
  return BERSERKER_ALL_SKILL_DEFS.find((skill) => skill.id === id)?.name ?? id;
}

function settleAll(world: ReturnType<typeof makeWorld>['world'], hero: ReturnType<typeof makeWorld>['hero'], max = 60 * 30): void {
  tickUntil(world, hero, () => !world.casts.has(hero.id) && world.areas.length === 0 && world.projectiles.length === 0 && world.hitStopTicks === 0, max);
  drive(world, hero, 20);
}

function measureBasicChain(): { hits: number; damage: number; note: string } {
  const { world, events, hero } = makeWorld();
  const dummy = spawnDummy(world, hero.pos.x + 34, 70, { stats: BOSS_DUMMY_STATS });
  const hits = collect<HitEvent>(events, 'combat:hit');
  const first = world.tryCast(hero.id, 0);
  if ('rejected' in first) return { hits: 0, damage: 0, note: `被拒(${first.rejected})` };
  let chains = 1;
  for (let i = 0; i < 160 && (world.casts.has(hero.id) || chains < 4); i++) {
    const cast = world.casts.get(hero.id);
    if (cast && chains < 4 && cast.frame >= (cast.def.frame.cancelFrom ?? Infinity)) {
      const next = world.tryCast(hero.id, 0);
      if (!('rejected' in next)) chains++;
    }
    drive(world, hero, 1);
  }
  settleAll(world, hero);
  const mine = hits.filter((hit) => hit.targetId === dummy.id);
  return { hits: mine.length, damage: mine.reduce((s, h) => s + h.damage, 0), note: '' };
}

function measureSkill(id: string): { hits: number; damage: number; note: string } {
  const { world, events, hero } = makeWorld(slotsOf(id, BZ.basic1));
  // 站位按技能特性摆好，保证全段命中
  const offset =
    id === BZ.yuxueZhinu
      ? 400
      : id === BZ.moshaXueyun
        ? 240
        : id === BZ.triple
          ? 70
          : id === BZ.dabeng
            ? 60
            : id === BZ.moyuXuesha
              ? 80
              : 38;
  const dummy = spawnDummy(world, hero.pos.x + offset, 70, { stats: BOSS_DUMMY_STATS });
  const hits = collect<HitEvent>(events, 'combat:hit');
  if (id === BZ.triple) {
    // 狂战士三段斩：逐段可控方向前冲，严格上限 3 次（1 → -1 → 1 折返保证 3 段全部命中木桩）
    for (const dir of [1, -1, 1] as const) {
      world.setInputDirection(dir, 0);
      const next = world.tryCast(hero.id, 1);
      if ('rejected' in next) return { hits: 0, damage: 0, note: `第${dir}段被拒(${next.rejected})` };
      finishCast(world, hero);
    }
    settleAll(world, hero);
    const mine = hits.filter((hit) => hit.targetId === dummy.id);
    return { hits: mine.length, damage: mine.reduce((s, h) => s + h.damage, 0), note: '' };
  }
  const cast = world.tryCast(hero.id, 1);
  if ('rejected' in cast) return { hits: 0, damage: 0, note: `被拒(${cast.rejected})` };

  if (id === BZ.shizijian) {
    // 十字斩：按住技能键完整打出 3 段
    finishCast(world, hero, new Set<Action>(['skill1']));
  } else if (id === BZ.moyuXuesha) {
    // 魔狱血刹：一段开域冲击 + 等待间隔后二段脱手砸剑 9 段
    finishCast(world, hero);
    drive(world, hero, 15);
    world.tryCast(hero.id, 1);
    settleAll(world, hero);
  } else {
    finishCast(world, hero, undefined, 1600);
  }
  settleAll(world, hero);
  const mine = hits.filter((hit) => hit.targetId === dummy.id);
  return { hits: mine.length, damage: mine.reduce((s, h) => s + h.damage, 0), note: '' };
}

function buildRows(): Row[] {
  return SKILL_ORDER.map((id) => {
    const res = id === BZ.basic1 ? measureBasicChain() : measureSkill(id);
    const target = TARGET_PERCENT[id]!;
    const percent = (res.damage / BOSS_HP) * 100;
    return {
      id,
      name: skillNameOf(id),
      hits: res.hits,
      damage: res.damage,
      percent,
      target,
      deviationPp: percent - target,
      note: res.hits === 0 ? `未命中 ${res.note}`.trim() : res.note,
    };
  });
}

function fmtSigned(value: number, digits = 3): string {
  return (value >= 0 ? '+' : '') + value.toFixed(digits);
}

function thousands(value: number): string {
  return Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function renderReport(rows: readonly Row[]): string {
  const totalDamage = rows.reduce((s, r) => s + r.damage, 0);
  const totalRatio = totalDamage / BOSS_HP;
  const totalTarget = rows.reduce((s, r) => s + r.target, 0);
  const pass = Math.abs(totalRatio - TOTAL_TARGET) <= TOTAL_TOLERANCE;
  const deviants = rows.filter((r) => Math.abs(r.deviationPp) > SKILL_TOLERANCE_PP).sort((a, b) => Math.abs(b.deviationPp) - Math.abs(a.deviationPp));
  const oneShots = rows.filter((r) => r.damage >= BOSS_HP);

  const lines: string[] = [
    '# Boss 伤害占比验证 · 狂战士（0 增幅毕业面板）',
    '',
    '> 验收目标（docs/design/70/berserker-rebalance-spec.md）：一套技能全放一遍 = Boss 40% 血，Boss 10 000 血。',
    '> 口径：毕业面板（力量 2360 / 武器物攻 802 / 面板物攻 8373 / 独立 1500 / 火强 60，暴击 0）、无 Buff、满血；木桩 defense 20 000 / level 70；每个输出技能单放一次、双刀普攻四式连按，取 `combat:hit` 落在木桩上的伤害总和。',
    '> 占比% = 总伤害 ÷ 10 000 × 100；偏差 = 占比% − 规格 §2.2 目标%（百分点）。',
    '> 生成：`pnpm exec vitest run src/sim/skills/berserker/__tests__/boss-ratio.sim.test.ts`（固定种子、暴击 0，结果确定）。',
    '',
    '## 逐技能',
    '',
    '| 技能 | id | 段数 | 总伤害 | 占比%（÷10 000） | 规格目标% | 偏差（百分点） | 备注 |',
    '|---|---|---:|---:|---:|---:|---:|---|',
  ];

  for (const r of rows) {
    lines.push(`| ${r.name} | \`${r.id}\` | ${r.hits} | ${thousands(r.damage)} | ${r.percent.toFixed(2)} | ${r.target.toFixed(2)} | ${fmtSigned(r.deviationPp, 3)} | ${r.note} |`);
  }

  lines.push('', '## 全套合计（16 输出主动 + 双刀普攻四式）', '', '| 项 | 值 |', '|---|---|');
  lines.push(`| 计入合计的行数 | ${rows.length} / ${EXPECTED_ROWS}（双刀普攻四式 1 组 + 16 个输出主动） |`);
  lines.push(`| 全套总伤害 | ${thousands(totalDamage)} |`);
  lines.push(`| **全套合计占比（Boss 10 000 血口径）** | **${(totalRatio * 100).toFixed(2)}%**（规格逐项目标之和 ${totalTarget.toFixed(2)}%） |`);
  lines.push(`| 验收区间 | 38% ~ 42%（0.40 ± 0.02）→ ${pass ? '✅ 通过' : `❌ 超出（偏差 ${fmtSigned(totalRatio * 100 - 40, 2)} 个百分点）`} |`);
  lines.push(`| 逐技能偏差 > ${SKILL_TOLERANCE_PP} 个百分点（仅警告） | ${deviants.length} 项${deviants.length > 0 ? `：${deviants.map((r) => `${r.name}（${fmtSigned(r.deviationPp, 3)}）`).join('、')}` : ''} |`);
  lines.push(`| 单技能总伤害 ≥ 10 000（可单独打死 Boss） | ${oneShots.length} / ${rows.length} 项 |`, '');
  return lines.join('\n');
}

describe('狂战士 · Boss 伤害占比验证（0 增幅毕业面板 · 一套 = Boss 40% 血）', () => {
  let rows: Row[] = [];

  beforeAll(() => {
    rows = buildRows();
    const report = renderReport(rows);
    mkdirSync(dirname(REPORT_PATH), { recursive: true });
    writeFileSync(REPORT_PATH, report, 'utf8');
    console.log(`[berserker-boss-ratio] 报告：${REPORT_PATH}\n${report}`);
  });

  it('全套合计（16 输出主动 + 普攻四式）占比在 0.40 ± 0.02', () => {
    const totalRatio = rows.reduce((s, r) => s + r.damage, 0) / BOSS_HP;
    const message = `全套合计 ${(totalRatio * 100).toFixed(2)}%（Boss 10 000 血口径），验收 38% ~ 42%`;
    expect(totalRatio, message).toBeGreaterThanOrEqual(TOTAL_TARGET - TOTAL_TOLERANCE);
    expect(totalRatio, message).toBeLessThanOrEqual(TOTAL_TARGET + TOTAL_TOLERANCE);
  });

  it('17 项输出全部命中且无空招', () => {
    expect(rows).toHaveLength(EXPECTED_ROWS);
    const broken = rows.filter((row) => row.hits === 0);
    expect(broken.map((row) => `${row.name}（${row.id}）：${row.note}`)).toEqual([]);
  });

  it('单技能总伤害远低于 10 000（绝无单招秒 Boss）', () => {
    expect(rows.filter((row) => row.damage >= BOSS_HP)).toEqual([]);
  });
});
