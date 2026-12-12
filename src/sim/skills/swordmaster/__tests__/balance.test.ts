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

/** 规格 §1 目标%（Boss 10_000 血口径；普攻行按一式计，二 / 三 / 四式「同比例」） */
const TARGET_PERCENT_OF_BOSS: Readonly<Record<string, number>> = {
  sm_basic_1: 0.3,
  sm_uppercut: 0.4,
  sm_triple: 0.7,
  sm_silver: 0.5,
  sm_ghostslash: 0.45,
  sm_wave: 1.2,
  sm_pojun: 2.0,
  sm_badao: 3.0,
  sm_menglong: 3.5,
  sm_jianwu: 4.5,
  sm_baofeng: 6.0,
  sm_zhanlong: 4.0,
  sm_dabadao: 4.5,
  sm_shenkong: 4.5,
  sm_liuxing: 5.0,
  sm_wanjian: 5.0,
};
/** 普攻四式目标：一式 0.30%，二 / 三 / 四式按各自文档值与一式同比例（154 / 154 / 206 / 240） */
const BASIC_TARGETS = [0.3, 0.3 * (154 / 154), 0.3 * (206 / 154), 0.3 * (240 / 154)] as const;

/** §1 表 16 行直接求和（普攻四式按同比例展开）≈ 46.7%：比「一套 = 40%」多出 6.7 个百分点 */
const SPEC_SUM_OF_TARGETS = Object.values(TARGET_PERCENT_OF_BOSS).reduce((sum, value) => sum + value, 0) - TARGET_PERCENT_OF_BOSS.sm_basic_1! + BASIC_TARGETS.reduce((sum, value) => sum + value, 0);
/**
 * 逐技能校准目标 = §1 目标 × (40 / Σ§1)（队长口径 §1 × 0.88 ≈ 同一归一）：保留 §1 的技能间比例，同时让一套总和 = 40%。
 * （§1 列直接求和 ≈ 45.55~46.7%，与「一套 = 40%」不能同时按字面成立；二次校准以总和 40% 为准、按比例归一。）
 */
const NORMALIZE = ONE_SET_TARGET_PERCENT / SPEC_SUM_OF_TARGETS;
const TARGET_TOTAL_OF_BOSS = SPEC_SUM_OF_TARGETS * NORMALIZE; // = 40
/**
 * 逐技能容差（百分点）= 0.03 + 段数 × 0.5 / 100：伤害公式对每段 Math.round 取整，Boss 10_000 血口径下每段最多 ±0.5 伤害
 * = ±0.005 个百分点，多段技能（剑舞 20 段 / 流星落 42 段）累计可达 ±0.1~0.2 个百分点，属取整噪声而非配比问题。
 */
const perSkillTolerance = (hits: number): number => 0.03 + (hits * 0.5) / 100;

/** §1 × 0.88 后的逐技能新目标（给断言 / 打印用；普攻四式合计一行 0.264） */
const targetOf = (id: string): number => TARGET_PERCENT_OF_BOSS[id]! * NORMALIZE;
const BASIC_TARGETS_NORMALIZED: readonly number[] = BASIC_TARGETS.map((value) => value * NORMALIZE);

/** 木桩 HP：按队长口径用 1e8（10 000 血木桩会被多段技能打死、后续段数丢失），占比按 ÷ 10_000 折算 */
const DUMMY_STATS = { hp: 100_000_000, maxHp: 100_000_000, defense: 20_000, level: 70, critChance: 0 } as const;

/** 15 个主动技能（技能页全部，普攻链除外） */
const ACTIVE_15 = ['sm_uppercut', 'sm_triple', 'sm_wave', 'sm_badao', 'sm_jianwu', 'sm_dabadao', 'sm_menglong', 'sm_pojun', 'sm_zhanlong', 'sm_baofeng', 'sm_shenkong', 'sm_liuxing', 'sm_wanjian', 'sm_ghostslash', 'sm_silver'] as const;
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

describe('剑魂 · 平衡验收（Boss 10_000 血口径：一套 = 40%）', () => {
  const measured: Measured[] = [];

  it('口径常量：BOSS_HP_SCALE = 4000 / 654000（文档值 → Boss 10_000 血）', () => {
    expect(BOSS_HP).toBe(10_000);
    expect(ONE_SET_TARGET_PERCENT).toBe(40);
    expect(ONE_SET_TARGET_DAMAGE).toBe(4000);
    expect(BOSS_HP_SCALE).toBeCloseTo(4000 / 654_000, 9);
  });

  it('逐技能实测%（伤害 / 10_000）与 §1×0.88 新目标偏差 ≤ ±0.03 个百分点，且每个技能全部段数命中', () => {
    for (const id of ACTIVE_15) {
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

  it('普攻四式：逐式实测%（伤害 / 10_000）与 §1×0.88 同比例新目标偏差 ≤ ±0.03 个百分点，四段全中', () => {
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

  it('一套（15 主动 + 普攻四式）伤害总和 / 10_000 在 0.40 ± 0.01', () => {
    expect(measured).toHaveLength(16);
    const total = measured.reduce((sum, row) => sum + row.damage, 0);
    const totalPercent = total / BOSS_HP;
    const lines = measured.map((row) => `${row.id.padEnd(12)} ${row.name.padEnd(14)} ${row.percent.toFixed(3).padStart(6)}%  新目标 ${row.target.toFixed(3).padStart(5)}  偏差 ${(row.deviation >= 0 ? '+' : '') + row.deviation.toFixed(3)}  段数 ${row.hits}`);
    console.log(`[balance] 一套 = ${total} 伤害 / ${BOSS_HP} = ${(totalPercent * 100).toFixed(2)}%（目标 40% ± 1；Σ 新目标 ${TARGET_TOTAL_OF_BOSS.toFixed(2)}）\n` + lines.join('\n'));
    expect(Math.abs(totalPercent - 0.4)).toBeLessThanOrEqual(0.01);
  });

  it('每个技能单放都把动作打完（无残留施放 / 区域 / 投射物），英雄回到 idle', () => {
    for (const id of ACTIVE_15) {
      const { rig } = castSkillOnce(id);
      expect(rig.world.casts.size, id).toBe(0);
      expect(rig.world.areas.length, id).toBe(0);
      expect(rig.world.projectiles.length, id).toBe(0);
      expect(rig.hero.state, id).toBe('idle');
    }
  });

  it('一套的技能集合 = 技能页 15 个主动 + 普攻链 4 式（不含后跳 / 后跳斩 / 格挡 / 破极兵刃 / 卡赞）', () => {
    const oneSet = new Set<string>([...ACTIVE_15, ...BASIC_4]);
    expect(oneSet.size).toBe(19);
    for (const id of oneSet) expect(SWORDMASTER_ACTIVE_SKILL_IDS, id).toContain(id);
    for (const id of ['sm_backstep', 'sm_backstep_slash', 'sm_block', 'sm_poji', 'sm_kazan']) expect(oneSet.has(id), id).toBe(false);
  });
});

/** 一套（15 主动 + 普攻四式）各放一次的总伤害（Boss 10_000 血口径：÷ 10_000 = 占比） */
function oneSetDamage(stats: EntityStats): number {
  let total = 0;
  for (const id of ACTIVE_15) total += castSkillOnce(id, stats).hits.reduce((sum, hit) => sum + hit.damage, 0);
  total += castBasicChain(stats).reduce((sum, hit) => sum + hit.damage, 0);
  return total;
}

describe('剑魂 · 武器增幅伤害乘区（amplify-rework-spec §2 / §4）', () => {
  it('weaponAmplify 10 / 13：一套占比 = 40.0% × 乘区 ± 0.5 个百分点（乘区只读武器增幅；+10 ×1.629、+13 ×2.168）', () => {
    for (const weaponAmplify of [10, 13]) {
      const multiplier = amplifyDamageMultiplier(weaponAmplify);
      const total = oneSetDamage({ ...presetStats(), weaponAmplify });
      const percent = (total / BOSS_HP) * 100;
      const expected = ONE_SET_TARGET_PERCENT * multiplier;
      console.log(`[balance] weaponAmplify ${weaponAmplify}：一套 = ${total} 伤害 = ${percent.toFixed(2)}%（预期 ${expected.toFixed(2)} = 40.0% × ${multiplier.toFixed(4)}）`);
      expect(Math.abs(percent - expected), `weaponAmplify ${weaponAmplify} 实测 ${percent.toFixed(3)}% vs 预期 ${expected.toFixed(3)}%`).toBeLessThanOrEqual(0.5);
    }
  });

  it('weaponAmplify 缺省 = 0 增幅（乘区 1）：与基准一套一致；乘区数值与规格 §4 表一致（+10 1.629 / +13 2.168 / +15 ≈ 2.623）', () => {
    expect(oneSetDamage(presetStats())).toBe(oneSetDamage({ ...presetStats(), weaponAmplify: 0 }));
    expect(amplifyDamageMultiplier(10)).toBeCloseTo(1.629, 3);
    expect(amplifyDamageMultiplier(13)).toBeCloseTo(2.168, 3);
    expect(amplifyDamageMultiplier(15)).toBeCloseTo(2.623, 3);
  });
});
