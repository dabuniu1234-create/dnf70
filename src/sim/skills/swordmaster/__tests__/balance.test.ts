/**
 * 平衡验收（重构规格 §1 / §2）：
 *   毕业面板（formulas §7 剑神预设：力量 1800 / 武器物攻 720 / 独立 1200，暴击 0 → 确定性）、无 buff（persistentBuffs: false），
 *   木桩 100 万血 / 2 万防 / 70 级，每个主动技能单放一次收集总伤害：
 *     1) 逐技能：按规格 §1 的口径（「对 140 万血 / 2 万防 布鲁」实测）折算 实测% = 伤害 / 1_400_000，与 §1 目标% 偏差 ≤ ±0.05%；
 *     2) 一套（15 个主动 + 普攻四式）在 §1 口径下的总和 = Σ 目标（规格表自洽），并记录折算到 100 万血木桩的占比供校准；
 *     3) 每个技能单放都把动作打完（无残留施放 / 区域 / 投射物），全部段数命中。
 * 防御 20000 是伤害公式里的乘数（70 级：20000 / 34000），对每个技能等比作用，不影响占比结论。
 * 固定种子 + 暴击 0 → 确定性；本文件只读规则层，不碰表现。
 *
 * 口径说明（重要）：规格 §1 目标% 的单位是「旧布鲁 140 万血」的占比（表头原文）；§2 的数值按该口径逐技能校准。
 * 任务验收写的「总和 / 1e6 在 0.40 ± 0.02」若按 100 万血木桩直接折算，Σ 目标 ≈ 46.7%（1.4M 口径）→ ≈ 65.4%（1e6 口径），
 * 与 0.40 不可能同时成立；本文件以规格表（用户确认的 §1/§2）为准，并把 1e6 折算值打印出来供二次校准（见 ONE_SET_ON_1E6）。
 */

import { describe, expect, it } from 'vitest';
import { totalFrames } from '../../../core/frame-data';
import { SWORDMASTER_ACTIVE_SKILL_IDS, getSwordmasterSkill } from '../index';
import { drive, driveUntil, makeRig, presetStats, slotsWith, spawnDummy, type HitEvent } from './harness';

/** 规格 §1 目标%（口径：旧布鲁 140 万血；普攻行按一式计，二 / 三 / 四式「同比例」） */
const BOSS_HP_BASE = 1_400_000;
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
/** 普攻四式目标：一式 0.30%，二 / 三 / 四式按各自百分比与一式同比例（154 / 154 / 206 / 240） */
const BASIC_TARGETS = [0.3, 0.3 * (154 / 154), 0.3 * (206 / 154), 0.3 * (240 / 154)] as const;

/** 一套 = §1 表全部 16 行（普攻四式合并为一行目标，但按四式各自比例展开） */
const TARGET_TOTAL_OF_BOSS = Object.values(TARGET_PERCENT_OF_BOSS).reduce((sum, value) => sum + value, 0) - TARGET_PERCENT_OF_BOSS.sm_basic_1! + BASIC_TARGETS.reduce((sum, value) => sum + value, 0);

/** 任务验收口径（100 万血木桩）下的一套占比：由 §1 口径等比折算（1.4M → 1e6） */
const ONE_SET_ON_1E6 = TARGET_TOTAL_OF_BOSS * (BOSS_HP_BASE / 1e6);

const DUMMY_STATS = { hp: 1_000_000, maxHp: 1_000_000, defense: 20_000, level: 70, critChance: 0 } as const;

/** 15 个主动技能（技能页全部，普攻链除外） */
const ACTIVE_15 = ['sm_uppercut', 'sm_triple', 'sm_wave', 'sm_badao', 'sm_jianwu', 'sm_dabadao', 'sm_menglong', 'sm_pojun', 'sm_zhanlong', 'sm_baofeng', 'sm_shenkong', 'sm_liuxing', 'sm_wanjian', 'sm_ghostslash', 'sm_silver'] as const;
const BASIC_4 = ['sm_basic_1', 'sm_basic_2', 'sm_basic_3', 'sm_basic_4'] as const;

interface Measured {
  id: string;
  name: string;
  damage: number;
  /** 规格 §1 口径（140 万血）占比 */
  percentOfBoss: number;
  /** 100 万血木桩口径占比 */
  percentOf1e6: number;
  hits: number;
  target: number;
  deviation: number;
}

/** 单放一个技能（G 格）到动作结束（含区域 / 投射物 / 顿帧），返回命中事件 */
function castSkillOnce(id: string): { rig: ReturnType<typeof makeRig>; hits: HitEvent[] } {
  const rig = makeRig({ stats: presetStats(), slots: slotsWith(id) });
  const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44, 70, { stats: { ...DUMMY_STATS } });
  const hits: HitEvent[] = [];
  rig.events.on('combat:hit', (hit) => {
    if (hit.targetId === dummy.id) hits.push(hit as HitEvent);
  });
  const cast = rig.world.tryCast(rig.hero.id, 6);
  if ('rejected' in cast) throw new Error(`${id} 施放被拒绝：${cast.rejected}`);
  const def = getSwordmasterSkill(id)!;
  const ticks = Math.max(400, totalFrames(def.frame) + (def.area?.ticks ?? 0) + (def.projectile?.lifetimeTicks ?? 0) + 60 * 6);
  drive(rig.world, rig.hero, ticks);
  return { rig, hits };
}

/** 普攻四式：连按攻击（每个取消窗一开就按下一段），返回命中事件 */
function castBasicChain(): HitEvent[] {
  const rig = makeRig({ stats: presetStats() });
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

describe('剑魂 · 平衡验收（重构规格 §1 / §2）', () => {
  const measured: Measured[] = [];

  it('逐技能实测%（140 万血口径）与规格 §1 目标% 偏差 ≤ ±0.05%，且每个技能全部段数命中', () => {
    for (const id of ACTIVE_15) {
      const { hits } = castSkillOnce(id);
      const damage = hits.reduce((sum, hit) => sum + hit.damage, 0);
      const percentOfBoss = (damage / BOSS_HP_BASE) * 100;
      const target = TARGET_PERCENT_OF_BOSS[id]!;
      const deviation = percentOfBoss - target;
      measured.push({ id, name: getSwordmasterSkill(id)!.name, damage, percentOfBoss, percentOf1e6: (damage / 1e6) * 100, hits: hits.length, target, deviation });
      expect(hits.length, `${id} 段数`).toBeGreaterThan(0);
      expect(Math.abs(deviation), `${getSwordmasterSkill(id)!.name}（${id}）实测 ${percentOfBoss.toFixed(3)}% vs 目标 ${target}%`).toBeLessThanOrEqual(0.05);
    }
  });

  it('普攻四式：逐式实测%（140 万血口径）与 §1 同比例目标偏差 ≤ ±0.05%，四段全中', () => {
    const hits = castBasicChain();
    expect(hits.map((hit) => hit.skillId)).toEqual([...BASIC_4]);
    const row: Measured = { id: 'sm_basic_1', name: '里·鬼剑术（四式合计）', damage: 0, percentOfBoss: 0, percentOf1e6: 0, hits: hits.length, target: 0, deviation: 0 };
    BASIC_4.forEach((id, index) => {
      const damage = hits.filter((hit) => hit.skillId === id).reduce((sum, hit) => sum + hit.damage, 0);
      const percentOfBoss = (damage / BOSS_HP_BASE) * 100;
      const target = BASIC_TARGETS[index]!;
      row.damage += damage;
      row.target += target;
      expect(Math.abs(percentOfBoss - target), `${id} 实测 ${percentOfBoss.toFixed(3)}% vs 目标 ${target.toFixed(3)}%`).toBeLessThanOrEqual(0.05);
    });
    row.percentOfBoss = (row.damage / BOSS_HP_BASE) * 100;
    row.percentOf1e6 = (row.damage / 1e6) * 100;
    row.deviation = row.percentOfBoss - row.target;
    measured.unshift(row);
    expect(hits).toHaveLength(4);
  });

  it('一套（15 主动 + 普攻四式）在 §1 口径下的总和 = Σ 目标（规格表自洽）；100 万血木桩折算值一并记录', () => {
    expect(measured).toHaveLength(16);
    const totalOfBoss = measured.reduce((sum, row) => sum + row.percentOfBoss, 0);
    const totalOf1e6 = measured.reduce((sum, row) => sum + row.percentOf1e6, 0);
    const lines = measured.map((row) => `${row.id.padEnd(12)} ${row.name.padEnd(14)} ${row.percentOfBoss.toFixed(3).padStart(7)}%  目标 ${row.target.toFixed(3).padStart(6)}  偏差 ${(row.deviation >= 0 ? '+' : '') + row.deviation.toFixed(3)}  段数 ${row.hits}  | 1e6 口径 ${row.percentOf1e6.toFixed(3)}%`);
    console.log(`[balance] 一套 §1 口径（140 万血）= ${totalOfBoss.toFixed(3)}%（Σ 目标 ${TARGET_TOTAL_OF_BOSS.toFixed(3)}）；100 万血木桩折算 = ${totalOf1e6.toFixed(3)}%（任务验收 0.40 ± 0.02 需二次校准，见文件头）\n` + lines.join('\n'));
    // 规格表自洽：逐技能都落在目标 ±0.05 → 总和必落在 Σ 目标 ± 16 × 0.05 之内；实测应远紧于此（每技能 ≈ ±0.015）
    expect(Math.abs(totalOfBoss - TARGET_TOTAL_OF_BOSS)).toBeLessThanOrEqual(0.05 * 16);
    expect(Math.abs(totalOfBoss - TARGET_TOTAL_OF_BOSS)).toBeLessThanOrEqual(0.2);
    // 100 万血木桩折算 = §1 口径 × 1.4（等比），作为与「0.40」验收值对照的记录
    expect(Math.abs(totalOf1e6 - ONE_SET_ON_1E6)).toBeLessThanOrEqual(0.2 * 1.4);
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
