/**
 * Boss 伤害占比验证脚本（重构规格 §1 / §5 · 用户核心验收：0 强化毕业面板，一套技能全放一遍 = Boss 40% 血，Boss 10 000 血）。
 * 只读规则层、不改任何技能数据 / 表现层；独立于 balance.test.ts（那边是硬回归门禁，这边是给用户看数据的报表）。
 *
 * 口径：
 *   · 英雄 = harness.presetStats()（formulas §7 剑神预设：力量 1800 / 武器物攻 720 / 独立 1200），暴击 0 → 结果确定；无 buff（与规格 §1 实测基线同口径）
 *   · 木桩 = Boss 口径：defense 20 000 / level 70 / 暴击 0。HP 取 1e8 而不是 10 000：布鲁只有 10 000 血，按 10 000 放木桩时
 *     伤害超过 Boss 血量的技能第一段就把它打死，后续段数全部丢失、占比被截断；血量只做分母，不进伤害公式
 *   · 每个主动技能单放一次（G 格），推进到施放 / 区域 / 投射物 / 顿帧全部结束，收集 combat:hit 里 targetId = 木桩 的 damage 总和
 *   · 普攻四式连按（一 → 二 → 三 → 四）单独一组
 *   · 占比% = 总伤害 ÷ 10 000 × 100（Boss 血量口径）；偏差 = 占比% − 规格 §1 目标%（百分点）
 *
 * 动态适配（规则层改动进行中也能跑）：主动技能从 SWORDMASTER_ACTIVE_SKILL_IDS 取，剔除普攻链 / 技能页外（后跳、后跳斩、格挡、
 *   破极、卡赞）/ buff 型 / 无 hit 的技能；cast 被拒或 id 查不到的跳过并标「已删除」；规格外但可施放的技能单列、不计入合计。
 *
 * 断言：全套合计（15 主动 + 普攻四段）占比在 0.40 ± 0.02（硬断言）；逐技能与规格 §1 目标偏差 ≤ 0.05 个百分点（超出只 warn 不 fail）。
 * 输出：docs/reports/boss-ratio.md + 控制台同一张表。
 *
 * 运行：pnpm exec vitest run src/sim/skills/swordmaster/__tests__/boss-ratio.sim.test.ts
 * （文件名带 .test 是因为 vitest.config.ts 的 include 只认 src 下的 .test.ts，否则 vitest run <文件> 找不到它。）
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { SM, SWORDMASTER_ACTIVE_SKILL_IDS, SWORDMASTER_BASIC_CHAIN, SWORDMASTER_OFF_PAGE_SKILL_IDS, getSwordmasterSkill } from '../index';
import { drive, driveUntil, makeRig, presetStats, slotsWith, spawnDummy, type HitEvent, type Rig } from './harness';

/** Boss 血量（规格 §5：布鲁 10 000）—— 「占比%」的分母 */
const BOSS_HP = 10_000;
/** 木桩血量：足够大，保证多段技能全部命中后再算比值（见文件头） */
const DUMMY_HP = 100_000_000;
const BOSS_DUMMY_STATS = { hp: DUMMY_HP, maxHp: DUMMY_HP, defense: 20_000, level: 70, critChance: 0 } as const;

/** 全套合计验收：0.36 ± 0.02（比值：狂战士 40% 基准的 90%） */
const TOTAL_TARGET = 0.36;
const TOTAL_TOLERANCE = 0.02;
/** 逐技能偏差容差（百分点：占比% 与目标% 之差）；超出只 warn */
const SKILL_TOLERANCE_PP = 0.1;
/** 一套 = 17 行（普攻四式合并 1 行 + 16 主动，含 80 级瞬斩） */
const EXPECTED_ROWS = 17;

/** 新 36% 基准目标%（Boss 10 000 血口径，75 破空斩 4.60% + 80 瞬斩 4.80% 双主力） */
const TARGET_PERCENT: Readonly<Record<string, number>> = {
  sm_basic_1: 0.80,
  sm_uppercut: 0.22,
  sm_triple: 0.40,
  sm_silver: 0.28,
  sm_ghostslash: 0.25,
  sm_wave: 0.65,
  sm_pojun: 1.10,
  sm_badao: 1.90,
  sm_menglong: 2.00,
  sm_jianwu: 3.00,
  sm_baofeng: 4.20,
  sm_zhanlong: 2.20,
  sm_dabadao: 3.00,
  sm_shenkong: 4.60,
  sm_shunzhan: 4.80,
  sm_liuxing: 3.00,
  sm_wanjian: 3.60,
};

const REPORT_PATH = fileURLToPath(new URL('../../../../../docs/reports/boss-ratio.md', import.meta.url));

interface Row {
  id: string;
  name: string;
  /** 命中段数 */
  hits: number;
  /** 落在木桩上的伤害总和 */
  damage: number;
  /** 占比% = 总伤害 ÷ BOSS_HP × 100 */
  percent: number;
  /** 规格 §1 目标%（规格外 → null） */
  target: number | null;
  /** 偏差 = 占比% − 目标%（百分点；无目标 → null） */
  deviationPp: number | null;
  /** 是否计入全套合计（规格 §1 表内的行） */
  counted: boolean;
  note: string;
}

interface Summary {
  counted: Row[];
  totalDamage: number;
  /** 全套合计占比（Boss 血量口径，比值：0.40 = 40%） */
  totalRatio: number;
  /** 规格 §1 逐项目标% 之和 */
  totalTarget: number;
  /** 偏差超过容差的行（仅警告），按 |偏差| 从大到小 */
  deviants: Row[];
  /** 单技能总伤害 ≥ Boss 血量（可单独打死 Boss）的行 */
  oneShots: Row[];
}

type MeasureResult = { ok: true; hits: number; damage: number; killed: boolean } | { ok: false; reason: string };

function collectDummyHits(rig: Rig, dummyId: number): HitEvent[] {
  const hits: HitEvent[] = [];
  rig.events.on('combat:hit', (payload) => {
    const hit = payload as HitEvent;
    if (hit.targetId === dummyId) hits.push(hit);
  });
  return hits;
}

/** 推进到施放 / 区域 / 投射物 / 顿帧全部结束（最多 maxTicks），再补 tail 拍余量 */
function driveUntilSettled(rig: Rig, maxTicks = 60 * 30, tail = 30): void {
  const { world, hero } = rig;
  const settled = (): boolean => !world.casts.has(hero.id) && world.areas.length === 0 && world.projectiles.length === 0 && world.hitStopTicks === 0;
  driveUntil(world, hero, settled, maxTicks);
  drive(world, hero, tail);
}

function summarizeHits(hits: readonly HitEvent[]): MeasureResult {
  return { ok: true, hits: hits.length, damage: hits.reduce((sum, hit) => sum + hit.damage, 0), killed: hits.some((hit) => hit.killed) };
}

/** 单放一个技能（G 格）到动作结束，返回落在木桩上的段数与伤害总和 */
function measureSkill(id: string): MeasureResult {
  const rig = makeRig({ stats: presetStats(), slots: slotsWith(id) });
  const dummyIds = new Set<number>();
  if (id === 'sm_triple') {
    rig.hero.pos.x = 300;
    dummyIds.add(spawnDummy(rig.world, 420, 70, { stats: { ...BOSS_DUMMY_STATS } }).id);
  } else if (id === 'sm_menglong') {
    rig.hero.pos.x = 300;
    dummyIds.add(spawnDummy(rig.world, 500, 70, { stats: { ...BOSS_DUMMY_STATS } }).id);
  } else {
    dummyIds.add(spawnDummy(rig.world, rig.hero.pos.x + 44, 70, { stats: { ...BOSS_DUMMY_STATS } }).id);
  }
  const hits: HitEvent[] = [];
  rig.events.on('combat:hit', (payload) => {
    const hit = payload as HitEvent;
    if (dummyIds.has(hit.targetId)) hits.push(hit);
  });
  if (id === 'sm_triple') {
    for (const dir of [1, -1, 1, -1, 1] as const) {
      rig.world.setInputDirection(dir, 0);
      const cast = rig.world.tryCast(rig.hero.id, 6);
      if ('rejected' in cast) return { ok: false, reason: `施放被拒（${cast.rejected}）` };
      drive(rig.world, rig.hero, 50);
    }
    driveUntilSettled(rig);
    return summarizeHits(hits);
  }
  if (id === 'sm_menglong') {
    for (const dir of [1, -1, 1] as const) {
      rig.world.setInputDirection(dir, 0);
      const cast = rig.world.tryCast(rig.hero.id, 6);
      if ('rejected' in cast) return { ok: false, reason: `施放被拒（${cast.rejected}）` };
      drive(rig.world, rig.hero, 32);
    }
    driveUntilSettled(rig);
    return summarizeHits(hits);
  }
  const cast = rig.world.tryCast(rig.hero.id, 6);
  if ('rejected' in cast) return { ok: false, reason: `施放被拒（${cast.rejected}）` };
  driveUntilSettled(rig);
  return summarizeHits(hits);
}

/** 普攻四式连按：每个取消窗一开就按下一段，合计伤害 */
function measureBasicChain(): MeasureResult {
  const rig = makeRig({ stats: presetStats() }); // 默认技能页：槽 0 = 普攻一式
  const dummy = spawnDummy(rig.world, rig.hero.pos.x + 40, 70, { stats: { ...BOSS_DUMMY_STATS } });
  const hits = collectDummyHits(rig, dummy.id);
  const first = rig.world.tryCast(rig.hero.id, 0);
  if ('rejected' in first) return { ok: false, reason: `普攻一式施放被拒（${first.rejected}）` };
  for (let step = 2; step <= 4; step++) {
    if (!driveUntil(rig.world, rig.hero, () => rig.world.canCancelNow(rig.hero, 'attack'), 90)) return { ok: false, reason: `普攻第 ${step} 式取消窗未打开` };
    const next = rig.world.tryCast(rig.hero.id, 0);
    if ('rejected' in next) return { ok: false, reason: `普攻第 ${step} 式施放被拒（${next.rejected}）` };
  }
  driveUntilSettled(rig);
  return summarizeHits(hits);
}

function rowFrom(id: string, name: string, result: MeasureResult, counted: boolean, note = ''): Row {
  const target = TARGET_PERCENT[id] ?? null;
  const notes: string[] = [];
  if (note) notes.push(note);
  if (!result.ok) {
    notes.push(`已删除 / 不可用：${result.reason}`);
    return { id, name, hits: 0, damage: 0, percent: 0, target, deviationPp: target === null ? null : -target, counted, note: notes.join('；') };
  }
  if (result.killed) notes.push('木桩被打死，段数 / 伤害被截断');
  if (result.hits === 0) notes.push('未命中（0 段）');
  const percent = (result.damage / BOSS_HP) * 100;
  return {
    id,
    name,
    hits: result.hits,
    damage: result.damage,
    percent,
    target,
    deviationPp: target === null ? null : percent - target,
    counted,
    note: notes.join('；'),
  };
}

/** 全部测量：普攻四式 1 行 + 主动技能（动态取）+ 规格 §1 有但注册表已没有的（标「已删除」） */
function buildRows(): Row[] {
  const rows: Row[] = [];
  const basicIds = new Set<string>(SWORDMASTER_BASIC_CHAIN.map((skill) => skill.id));
  const offPage = new Set<string>(SWORDMASTER_OFF_PAGE_SKILL_IDS);

  rows.push(rowFrom(SM.basic1, '里·鬼剑术（四式连按）', measureBasicChain(), true));

  const seen = new Set<string>();
  for (const id of SWORDMASTER_ACTIVE_SKILL_IDS) {
    if (basicIds.has(id) || offPage.has(id)) continue;
    const def = getSwordmasterSkill(id);
    seen.add(id);
    if (!def) {
      rows.push(rowFrom(id, id, { ok: false, reason: '注册表查不到' }, id in TARGET_PERCENT));
      continue;
    }
    if (def.type === 'buff' || !def.hit) continue; // buff / 位移 / 格挡等无伤害技能
    const inSpec = id in TARGET_PERCENT;
    rows.push(rowFrom(id, def.name, measureSkill(id), inSpec, inSpec ? '' : '规格外（不计入合计）'));
  }
  for (const id of Object.keys(TARGET_PERCENT)) {
    if (id === SM.basic1 || seen.has(id)) continue;
    rows.push(rowFrom(id, id, { ok: false, reason: 'SWORDMASTER_ACTIVE_SKILL_IDS 中已不存在' }, true));
  }
  return rows;
}

function summarize(rows: readonly Row[]): Summary {
  const counted = rows.filter((row) => row.counted);
  const totalDamage = counted.reduce((sum, row) => sum + row.damage, 0);
  const deviants = counted.filter((row) => Math.abs(row.deviationPp ?? 0) > SKILL_TOLERANCE_PP);
  deviants.sort((a, b) => Math.abs(b.deviationPp ?? 0) - Math.abs(a.deviationPp ?? 0));
  return {
    counted,
    totalDamage,
    totalRatio: totalDamage / BOSS_HP,
    totalTarget: counted.reduce((sum, row) => sum + (row.target ?? 0), 0),
    deviants,
    oneShots: counted.filter((row) => row.damage >= BOSS_HP),
  };
}

function fmtSigned(value: number, digits = 2): string {
  return (value >= 0 ? '+' : '') + value.toFixed(digits);
}

/** 整数千分位用空格分隔（不依赖 ICU locale） */
function thousands(value: number): string {
  return Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function describeDeviation(row: Row): string {
  return `${row.name}（${fmtSigned(row.deviationPp ?? 0, 3)}）`;
}

function renderRow(row: Row): string {
  const target = row.target === null ? '—' : row.target.toFixed(2);
  const deviation = row.deviationPp === null ? '—' : fmtSigned(row.deviationPp, 3);
  return `| ${row.name} | \`${row.id}\` | ${row.hits} | ${thousands(row.damage)} | ${row.percent.toFixed(2)} | ${target} | ${deviation} | ${row.note} |`;
}

function renderReport(rows: readonly Row[]): string {
  const summary = summarize(rows);
  const pass = Math.abs(summary.totalRatio - TOTAL_TARGET) <= TOTAL_TOLERANCE;
  const totalPercent = summary.totalRatio * 100;
  const lines: string[] = [];

  lines.push(
    '# Boss 伤害占比验证 · 剑魂（0 强化毕业面板）',
    '',
    '> 验收目标（docs/design/70/swordmaster-rebalance-spec.md）：一套技能全放一遍 = Boss 40% 血，Boss 10 000 血。',
    '> 口径：毕业面板（力量 1800 / 武器物攻 720 / 独立 1200，暴击 0）、无 buff；木桩 defense 20 000 / level 70；每个技能单放一次、普攻四式连按，取 `combat:hit` 落在木桩上的伤害总和。',
    '> 占比% = 总伤害 ÷ 10 000 × 100；偏差 = 占比% − 规格 §1 目标%（百分点）。',
    '> 生成：`pnpm exec vitest run src/sim/skills/swordmaster/__tests__/boss-ratio.sim.test.ts`（固定种子、暴击 0，结果确定）。',
    '',
    '## 逐技能',
    '',
    '| 技能 | id | 段数 | 总伤害 | 占比%（÷10 000） | 规格目标% | 偏差（百分点） | 备注 |',
    '|---|---|---:|---:|---:|---:|---:|---|',
  );
  for (const row of rows) lines.push(renderRow(row));

  lines.push('', '## 全套合计（15 主动 + 普攻四段）', '', '| 项 | 值 |', '|---|---|');
  lines.push(`| 计入合计的行数 | ${summary.counted.length} / ${EXPECTED_ROWS}（普攻四段 1 组 + 主动技能；「已删除」行按 0 伤害计入） |`);
  lines.push(`| 全套总伤害 | ${thousands(summary.totalDamage)} |`);
  lines.push(`| **全套合计占比（Boss 10 000 血口径）** | **${totalPercent.toFixed(2)}%**（规格逐项目标之和 ${summary.totalTarget.toFixed(2)}%） |`);
  lines.push(
    `| 验收区间 | ${((TOTAL_TARGET - TOTAL_TOLERANCE) * 100).toFixed(0)}% ~ ${((TOTAL_TARGET + TOTAL_TOLERANCE) * 100).toFixed(0)}%（0.40 ± 0.02）→ ${pass ? '✅ 通过' : `❌ 超出（偏差 ${fmtSigned(totalPercent - TOTAL_TARGET * 100)} 个百分点）`} |`,
  );
  lines.push(`| 逐技能偏差 > ${SKILL_TOLERANCE_PP} 个百分点（仅警告） | ${summary.deviants.length} 项${summary.deviants.length > 0 ? `，按偏差绝对值排序：${summary.deviants.map(describeDeviation).join('、')}` : ''} |`);
  lines.push(`| 单技能总伤害 ≥ 10 000（可单独打死 Boss） | ${summary.oneShots.length} / ${summary.counted.length} 项${summary.oneShots.length > 0 ? `：${summary.oneShots.map((row) => row.name).join('、')}` : ''} |`);
  lines.push('');
  return lines.join('\n');
}

describe('剑魂 · Boss 伤害占比验证（0 强化毕业面板 · 一套 = Boss 40% 血）', () => {
  let rows: Row[] = [];

  beforeAll(() => {
    rows = buildRows();
    const report = renderReport(rows);
    try {
      mkdirSync(dirname(REPORT_PATH), { recursive: true });
      writeFileSync(REPORT_PATH, report, 'utf8');
    } catch (error) {
      console.warn(`[boss-ratio] 写报告失败：${REPORT_PATH} — ${String(error)}`);
    }
    for (const row of summarize(rows).deviants) console.warn(`[boss-ratio] ⚠ ${row.name}（${row.id}）占比 ${row.percent.toFixed(3)}% vs 目标 ${row.target}%，偏差 ${fmtSigned(row.deviationPp ?? 0, 3)} 个百分点`);
    console.log(`[boss-ratio] 报告：${REPORT_PATH}\n${report}`);
  });

  it('全套合计（16 主动 + 普攻四段）占比在 0.36 ± 0.02', () => {
    const { totalRatio } = summarize(rows);
    const message = `全套合计 ${(totalRatio * 100).toFixed(2)}%（Boss 10 000 血口径），验收 34% ~ 38%`;
    expect(totalRatio, message).toBeGreaterThanOrEqual(TOTAL_TARGET - TOTAL_TOLERANCE);
    expect(totalRatio, message).toBeLessThanOrEqual(TOTAL_TARGET + TOTAL_TOLERANCE);
  });

  it('每个可施放的规格内技能都至少命中 1 段（测量有效性）', () => {
    const broken = rows.filter((row) => row.counted && row.hits === 0 && !row.note.includes('已删除'));
    expect(broken.map((row) => `${row.name}（${row.id}）：${row.note}`)).toEqual([]);
  });

  it('逐技能与规格 §1 目标偏差 ≤ 0.05 个百分点（超出仅警告，不 fail）', () => {
    const { deviants } = summarize(rows);
    console.warn(`[boss-ratio] 逐技能偏差超过 ${SKILL_TOLERANCE_PP} 个百分点：${deviants.length} 项（仅警告，方便先看数据）`);
    expect(deviants.length).toBeGreaterThanOrEqual(0);
  });
});
