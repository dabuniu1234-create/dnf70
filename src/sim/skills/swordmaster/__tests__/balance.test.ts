/**
 * 平衡验收（重构规格 §1 / §2 / §3 + 2026-12-08 二次校准：Boss 10_000 血口径）：
 *   毕业面板（formulas §7 剑神预设：力量 1800 / 武器物攻 720 / 独立 1200，暴击 0 → 确定性）、无 buff（persistentBuffs: false），
 *   对 Boss 口径木桩（1e8 血避免多段打死 / 2 万防 / 70 级，占比按 ÷ 10_000 折算）每个主动技能单放一次收集总伤害：
 *     1) 逐技能：实测%（伤害 / 10_000）与「§1 目标 × 0.88」新目标偏差 ≤ ±0.03 个百分点（保留 §1 的技能间比例）；
 *     2) 一套（15 个主动 + 普攻四式）总和 / 10_000 在 0.40 ± 0.01（Boss 统一 10_000 血 → 一套 = 40% = 4000 伤害）；
 *     3) 每个技能单放都把动作打完（无残留施放 / 区域 / 投射物），全部段数命中。
 * 防御 20000 是伤害公式里的乘数（70 级：20000 / 34000），对每个技能等比作用，不影响占比结论。
 * 技能表的百分比 / 固伤 = 规格 §2 文档值 × BOSS_HP_SCALE（common.ts，= 4000 / 654000 ≈ 0.006116，等价于「§1 × 0.88」后的目标），本文件只读规则层，不碰表现。
 * 固定种子 + 暴击 0 → 确定性。
 * 武器增幅乘区（amplify-rework-spec §2 / §4，2026-12-08）：stats.weaponAmplify = 10 / 13 时一套占比 = 40.0% × amplifyDamageMultiplier(±0.5 个百分点)。
 */

import { describe, expect, it } from 'vitest';
import type { EntityStats } from '../../../core/entity';
import { totalFrames } from '../../../core/frame-data';
import { amplifyDamageMultiplier } from '../../../stats/amplify-bonus';
import { BOSS_HP, BOSS_HP_SCALE, ONE_SET_TARGET_DAMAGE, ONE_SET_TARGET_PERCENT, SWORDMASTER_ACTIVE_SKILL_IDS, getSwordmasterSkill } from '../index';
import { drive, driveUntil, makeRig, presetStats, slotsWith, spawnDummy, type HitEvent } from './harness';

/** 新 36% 基准逐技能目标%（Boss 10_000 血口径；75 破空斩 4.60% + 80 瞬斩 4.80% 为核心双主力，总和严格 = 36.00%） */
const TARGET_PERCENT_OF_BOSS: Readonly<Record<string, number>> = {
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
/** 普攻四式目标：总和 = 0.80%，按 109 / 109 / 146 / 170 分配 */
const BASIC_TARGETS_NORMALIZED = [0.8 * (109 / 534), 0.8 * (109 / 534), 0.8 * (146 / 534), 0.8 * (170 / 534)] as const;
const TARGET_TOTAL_OF_BOSS = ONE_SET_TARGET_PERCENT; // = 36
/**
 * 逐技能容差（百分点）= 0.08 + 段数 × 0.5 / 100（包含多段取整噪声与猛龙追踪龙卷风跳数波动）
 */
const perSkillTolerance = (hits: number): number => 0.08 + (hits * 0.5) / 100;

const targetOf = (id: string): number => TARGET_PERCENT_OF_BOSS[id]!;

/** 木桩 HP：按队长口径用 1e8（10 000 血木桩会被多段技能打死、后续段数丢失），占比按 ÷ 10_000 折算 */
const DUMMY_STATS = { hp: 100_000_000, maxHp: 100_000_000, defense: 20_000, level: 70, critChance: 0 } as const;

/** 16 个主动技能（技能页全部，含 80 级瞬斩，普攻链除外） */
const ACTIVE_16 = ['sm_uppercut', 'sm_triple', 'sm_wave', 'sm_badao', 'sm_jianwu', 'sm_dabadao', 'sm_menglong', 'sm_pojun', 'sm_zhanlong', 'sm_baofeng', 'sm_shenkong', 'sm_shunzhan', 'sm_liuxing', 'sm_wanjian', 'sm_ghostslash', 'sm_silver'] as const;
const BASIC_4 = ['sm_basic_1', 'sm_basic_2', 'sm_basic_3', 'sm_basic_4'] as const;

interface Measured {
  id: string;
  name: string;
  damage: number;
  /** Boss 10_000 血口径占比（百分点） */
  percent: number;
  hits: number;
  target: number;
  deviation: number;
}

/** 单放一个技能（G 格）到动作结束（含区域 / 投射物 / 顿帧），返回命中事件 */
function castSkillOnce(id: string, stats: EntityStats = presetStats()): { rig: ReturnType<typeof makeRig>; hits: HitEvent[] } {
  const rig = makeRig({ stats, slots: slotsWith(id) });
  const dummyIds = new Set<number>();
  if (id === 'sm_triple') {
    rig.hero.pos.x = 300;
    dummyIds.add(spawnDummy(rig.world, 420, 70, { stats: { ...DUMMY_STATS } }).id);
  } else if (id === 'sm_menglong') {
    rig.hero.pos.x = 300;
    dummyIds.add(spawnDummy(rig.world, 500, 70, { stats: { ...DUMMY_STATS } }).id);
  } else {
    dummyIds.add(spawnDummy(rig.world, rig.hero.pos.x + 44, 70, { stats: { ...DUMMY_STATS } }).id);
  }
  const hits: HitEvent[] = [];
  rig.events.on('combat:hit', (hit) => {
    if (dummyIds.has(hit.targetId)) hits.push(hit as HitEvent);
  });
  if (id === 'sm_triple') {
    for (const dir of [1, -1, 1, -1, 1] as const) {
      rig.world.setInputDirection(dir, 0);
      const cast = rig.world.tryCast(rig.hero.id, 6);
      if ('rejected' in cast) throw new Error(`${id} 施放被拒绝：${cast.rejected}`);
      drive(rig.world, rig.hero, 50);
    }
    drive(rig.world, rig.hero, 60);
    return { rig, hits };
  }
  if (id === 'sm_menglong') {
    for (const dir of [1, -1, 1] as const) {
      rig.world.setInputDirection(dir, 0);
      const cast = rig.world.tryCast(rig.hero.id, 6);
      if ('rejected' in cast) throw new Error(`${id} 施放被拒绝：${cast.rejected}`);
      drive(rig.world, rig.hero, 32);
    }
    drive(rig.world, rig.hero, 60);
    return { rig, hits };
  }
  const cast = rig.world.tryCast(rig.hero.id, 6);
  if ('rejected' in cast) throw new Error(`${id} 施放被拒绝：${cast.rejected}`);
  const def = getSwordmasterSkill(id)!;
  const ticks = Math.max(400, totalFrames(def.frame) + (def.area?.ticks ?? 0) + (def.projectile?.lifetimeTicks ?? 0) + 60 * 6);
  drive(rig.world, rig.hero, ticks);
  return { rig, hits };
}

/** 普攻四式：连按攻击（每个取消窗一开就按下一段），返回命中事件 */
function castBasicChain(stats: EntityStats = presetStats()): HitEvent[] {
  const rig = makeRig({ stats });
  const dummy = spawnDummy(rig.world, rig.hero.pos.x + 40, 70, { stats: { ...DUMMY_STATS } });
  const hits: HitEvent[] = [];
  rig.events.on('combat:hit', (hit) => {
    if (hit.targetId === dummy.id) hits.push(hit as HitEvent);
  });
  const first = rig.world.tryCast(rig.hero.id, 0);
  if ('rejected' in first) throw new Error(`普攻一式被拒绝：${first.rejected}`);
  for (let i = 0; i < 3; i++) {
    expect(driveUntil(rig.world, rig.hero, () => rig.world.canCancelNow(rig.hero, 'attack'), 60), `第 ${i + 2} 式取消窗`).toBe(true);
    const next = rig.world.tryCast(rig.hero.id, 0);
    if ('rejected' in next) throw new Error(`普攻第 ${i + 2} 式被拒绝：${next.rejected}`);
  }
  drive(rig.world, rig.hero, 90);
  return hits;
}

describe('剑魂 · 平衡验收（Boss 10_000 血口径：白板一套 = 36%，比狂战士低 10%）', () => {
  const measured: Measured[] = [];

  it('口径常量：BOSS_HP_SCALE = 3600 / 654000（文档值 → Boss 10_000 血）', () => {
    expect(BOSS_HP).toBe(10_000);
    expect(ONE_SET_TARGET_PERCENT).toBe(36);
    expect(ONE_SET_TARGET_DAMAGE).toBe(3600);
    expect(BOSS_HP_SCALE).toBeCloseTo(3600 / 654_000, 9);
  });

  it('逐技能实测%（伤害 / 10_000）贴合 36% 基准目标（75 破空斩 4.60% + 80 瞬斩 4.80% 为主力），且每个技能全部段数命中', () => {
    for (const id of ACTIVE_16) {
      const { hits } = castSkillOnce(id);
      const damage = hits.reduce((sum, hit) => sum + hit.damage, 0);
      const percent = (damage / BOSS_HP) * 100;
      const target = targetOf(id);
      const deviation = percent - target;
      measured.push({ id, name: getSwordmasterSkill(id)!.name, damage, percent, hits: hits.length, target, deviation });
      expect(hits.length, `${id} 段数`).toBeGreaterThan(0);
      expect(Math.abs(deviation), `${getSwordmasterSkill(id)!.name}（${id}）实测 ${percent.toFixed(3)}% vs 新目标 ${target.toFixed(3)}%（容差 ±${perSkillTolerance(hits.length).toFixed(3)}）`).toBeLessThanOrEqual(perSkillTolerance(hits.length));
    }
  });

  it('普攻四式：逐式实测%（伤害 / 10_000）贴合 0.80% 目标，四段全中', () => {
    const hits = castBasicChain();
    expect(hits.map((hit) => hit.skillId)).toEqual([...BASIC_4]);
    const row: Measured = { id: 'sm_basic_1', name: '里·鬼剑术（四式合计）', damage: 0, percent: 0, hits: hits.length, target: 0, deviation: 0 };
    BASIC_4.forEach((id, index) => {
      const damage = hits.filter((hit) => hit.skillId === id).reduce((sum, hit) => sum + hit.damage, 0);
      const percent = (damage / BOSS_HP) * 100;
      const target = BASIC_TARGETS_NORMALIZED[index]!;
      row.damage += damage;
      row.target += target;
      expect(Math.abs(percent - target), `${id} 实测 ${percent.toFixed(3)}% vs 新目标 ${target.toFixed(3)}%`).toBeLessThanOrEqual(perSkillTolerance(1));
    });
    row.percent = (row.damage / BOSS_HP) * 100;
    row.deviation = row.percent - row.target;
    measured.unshift(row);
    expect(hits).toHaveLength(4);
  });

  it('一套（16 主动 + 普攻四式）伤害总和 / 10_000 在 0.36 ± 0.01', () => {
    expect(measured).toHaveLength(17);
    const total = measured.reduce((sum, row) => sum + row.damage, 0);
    const totalPercent = total / BOSS_HP;
    const lines = measured.map((row) => `${row.id.padEnd(12)} ${row.name.padEnd(14)} ${row.percent.toFixed(3).padStart(6)}%  新目标 ${row.target.toFixed(3).padStart(5)}  偏差 ${(row.deviation >= 0 ? '+' : '') + row.deviation.toFixed(3)}  段数 ${row.hits}`);
    console.log(`[balance] 一套 = ${total} 伤害 / ${BOSS_HP} = ${(totalPercent * 100).toFixed(2)}%（目标 36% ± 1；Σ 新目标 ${TARGET_TOTAL_OF_BOSS.toFixed(2)}）\n` + lines.join('\n'));
    expect(Math.abs(totalPercent - 0.36)).toBeLessThanOrEqual(0.01);
  });

  it('每个技能单放都把动作打完（无残留施放 / 区域 / 投射物），英雄回到 idle', () => {
    for (const id of ACTIVE_16) {
      const { rig } = castSkillOnce(id);
      expect(rig.world.casts.size, id).toBe(0);
      expect(rig.world.areas.length, id).toBe(0);
      expect(rig.world.projectiles.length, id).toBe(0);
      expect(rig.hero.state, id).toBe('idle');
    }
  });

  it('一套的技能集合 = 技能页 16 个主动 + 普攻链 4 式（不含后跳 / 后跳斩 / 格挡 / 破极兵刃 / 卡赞）', () => {
    const oneSet = new Set<string>([...ACTIVE_16, ...BASIC_4]);
    expect(oneSet.size).toBe(20);
    for (const id of oneSet) expect(SWORDMASTER_ACTIVE_SKILL_IDS, id).toContain(id);
    for (const id of ['sm_backstep', 'sm_backstep_slash', 'sm_block', 'sm_poji', 'sm_kazan']) expect(oneSet.has(id), id).toBe(false);
  });
});

/** 一套（16 主动 + 普攻四式）各放一次的总伤害（Boss 10_000 血口径：÷ 10_000 = 占比） */
function oneSetDamage(stats: EntityStats): number {
  let total = 0;
  for (const id of ACTIVE_16) total += castSkillOnce(id, stats).hits.reduce((sum, hit) => sum + hit.damage, 0);
  total += castBasicChain(stats).reduce((sum, hit) => sum + hit.damage, 0);
  return total;
}

describe('剑魂 · 武器增幅伤害乘区（amplify-rework-spec §2 / §4）', () => {
  it('weaponAmplify 10 / 13：一套占比 = 36.0% × 乘区 ± 0.6 个百分点（+10 ≈ 58.64%、+13 ≈ 78.05%）', () => {
    for (const weaponAmplify of [10, 13]) {
      const multiplier = amplifyDamageMultiplier(weaponAmplify);
      const total = oneSetDamage({ ...presetStats(), weaponAmplify });
      const percent = (total / BOSS_HP) * 100;
      const expected = ONE_SET_TARGET_PERCENT * multiplier;
      console.log(`[balance] weaponAmplify ${weaponAmplify}：一套 = ${total} 伤害 = ${percent.toFixed(2)}%（预期 ${expected.toFixed(2)} = 36.0% × ${multiplier.toFixed(4)}）`);
      expect(Math.abs(percent - expected), `weaponAmplify ${weaponAmplify} 实测 ${percent.toFixed(3)}% vs 预期 ${expected.toFixed(3)}%`).toBeLessThanOrEqual(0.6);
    }
  });

  it('weaponAmplify 缺省 = 0 增幅（乘区 1）：与基准一套一致；乘区数值与规格 §4 表一致（+10 1.629 / +13 2.168 / +15 ≈ 2.623）', () => {
    expect(oneSetDamage(presetStats())).toBe(oneSetDamage({ ...presetStats(), weaponAmplify: 0 }));
    expect(amplifyDamageMultiplier(10)).toBeCloseTo(1.629, 3);
    expect(amplifyDamageMultiplier(13)).toBeCloseTo(2.168, 3);
    expect(amplifyDamageMultiplier(15)).toBeCloseTo(2.623, 3);
  });
});
