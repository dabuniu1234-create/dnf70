/**
 * 夹具口径守护：测试英雄 + 测试技能 = 「现版本剑魂等价」——毕业面板、暴击 0 时，一套（8 个测试技能各放一次）
 * 对 Boss 口径木桩 ≈ 4000 = Boss 10 000 血的 40%（docs/COORDINATION.md「max 验收口径 · t20」）。
 * 物价变了（面板 / 技能缩放 / 伤害公式）这条会先红，提醒重新校准怪物表。
 */

import { describe, expect, it } from 'vitest';
import { CombatWorld } from '../../combat/combat';
import { defaultDamage, type DamageFunction } from '../../combat/damage';
import { SkillRuntime, type SkillSlots } from '../../combat/skills';
import { canAct, type CombatEntity } from '../../core/entity';
import { totalFrames } from '../../core/frame-data';
import { createRng } from '../../rng';
import { createBlock } from '../../stats/block';
import { entityStatsFromBlock } from '../../stats/panel';
import { GHOST_TRAIN } from '../../../data/dungeons/ghost-train';
import { getMonster } from '../../../data/monsters';
import { BOSS_HP } from '../../skills/swordmaster/common';
import { DT, TEST_HERO, TEST_SKILL_SCALE, TEST_SKILLS, TEST_SKILL_REGISTRY, TEST_TUNING } from './fixtures';

/** 暴击强制为 0（与剑魂 balance.test 同口径） */
const noCrit: DamageFunction = (ctx) => defaultDamage({ ...ctx, rng: { ...createRng(1), chance: () => false } });

interface Rig {
  world: CombatWorld;
  hero: CombatEntity;
  dummy: CombatEntity;
}

/** Boss 口径木桩（10 000 血口径；HP 放大避免多段技能把它打死）+ 只带一个技能的英雄 */
function rig(skillId: string): Rig {
  const world = new CombatWorld({ tuning: TEST_TUNING(), rng: createRng(7), skills: TEST_SKILL_REGISTRY, buffs: [], damage: noCrit });
  const hero = world.spawn({ kind: 'player', name: '测试剑魂', pos: { x: 200, y: 70 }, stats: TEST_HERO.stats, skills: new SkillRuntime([skillId] as SkillSlots), body: TEST_HERO.body });
  const dummy = world.spawn({
    kind: 'dummy',
    name: '布鲁木桩',
    pos: { x: 244, y: 70 },
    stats: entityStatsFromBlock(createBlock({ level: 70, base: { hp: 1_000_000, pdef: 20_000, mdef: 20_000 } })),
    body: { hw: 60, hd: 20, z0: 0, z1: 150 },
  });
  return { world, hero, dummy };
}

/** 单放一个技能到动作结束（含区域 / 投射物 / 顿帧），返回落在木桩上的总伤害 */
function castOnce(skillId: string): number {
  const { world, hero, dummy } = rig(skillId);
  const before = dummy.hp;
  const cast = world.tryCast(hero.id, 0);
  if ('rejected' in cast) throw new Error(`${skillId} 施放被拒绝：${cast.rejected}`);
  const def = TEST_SKILL_REGISTRY.get(skillId)!;
  const ticks = Math.max(120, totalFrames(def.frame) + (def.area?.ticks ?? 0) + (def.projectile?.lifetimeTicks ?? 0) + 30);
  for (let i = 0; i < ticks; i++) {
    if (world.hitStopTicks > 0) {
      world.step(DT);
      continue;
    }
    if (!(canAct(hero) && !world.casts.has(hero.id))) world.stepBody(hero, DT);
    world.step(DT);
  }
  return before - dummy.hp;
}

describe('夹具口径 · 测试英雄一套 ≈ Boss 40%', () => {
  it('缩放系数 = 1/208（旧版剑魂文档值 → Boss 10 000 血口径）', () => {
    expect(TEST_SKILL_SCALE).toBeCloseTo(1 / 208, 12);
    expect(BOSS_HP).toBe(10_000);
    expect(getMonster('gt_bru')!.stats.hp).toBe(BOSS_HP);
  });

  it('一套（8 个测试技能各放一次，暴击 0）对 Boss 口径木桩 = 4000 ± 2.5%', () => {
    const rows = TEST_SKILLS.map((skill) => ({ id: skill.id, damage: castOnce(skill.id) }));
    const total = rows.reduce((sum, row) => sum + row.damage, 0);
    // eslint-disable-next-line no-console
    console.log(`[fixtures] 一套 = ${total}（${rows.map((row) => `${row.id} ${row.damage}`).join(' / ')}）`);
    expect(total).toBeGreaterThanOrEqual(3900);
    expect(total).toBeLessThanOrEqual(4100);
  });

  it('没有任何一个测试技能能单独秒掉 Boss（单发 < Boss 血量的 30%）；普攻三段 ≈ 93', () => {
    for (const skill of TEST_SKILLS) {
      if (!skill.hit) continue;
      expect(castOnce(skill.id), skill.id).toBeLessThan(BOSS_HP * 0.3);
    }
    const chain = castOnce('t_basic_1') + castOnce('t_basic_2') + castOnce('t_basic_3');
    expect(chain).toBeGreaterThanOrEqual(85);
    expect(chain).toBeLessThanOrEqual(102);
    // 普通怪「约 4 套普攻」：幽灵士兵 430 血
    const chains = getMonster('gt_ghost_soldier')!.stats.hp / chain;
    expect(chains).toBeGreaterThanOrEqual(3.5);
    expect(chains).toBeLessThanOrEqual(6);
  });

  it('测试英雄 = 训练场同款毕业面板：HP 18000 / 物攻 6150 / 物防 4320 / 光属强 60 / 物暴 50%，带 StatBlock', () => {
    expect(TEST_HERO.stats.maxHp).toBe(18000);
    expect(TEST_HERO.stats.physicalAtk).toBe(6150);
    expect(TEST_HERO.stats.defense).toBe(4320);
    expect(TEST_HERO.stats.critChance).toBe(0.5);
    expect(TEST_HERO.stats.block).toBeDefined();
    expect(GHOST_TRAIN.boss?.monsterId).toBe('gt_bru');
  });
});
