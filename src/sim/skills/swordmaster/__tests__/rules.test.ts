/**
 * 剑魂伤害函数（rules.damage）：在引擎公式上叠加的剑魂专属调整，逐项与手算对照。
 */

import { describe, expect, it } from 'vitest';
import { EMPTY_EFFECTS } from '../../../core/buffs';
import { createRng } from '../../../rng';
import type { DamageContext } from '../../../combat/damage';
import { NO_MODIFIERS } from '../../../combat/skills';
import { SwordmasterRules, withDefenseShred } from '../index';
import { BUFF_REGISTRY } from '../../../../data/buffs';
import { makeRig, presetPanelAtk, presetStats, slotsWith, spawnDummy, swordmasterSkillRegistry } from './harness';

function ctxOf(overrides: Partial<DamageContext> = {}): DamageContext {
  const rig = makeRig({ stats: presetStats() });
  const dummy = spawnDummy(rig.world, 300);
  return {
    attacker: rig.hero,
    target: dummy,
    skill: swordmasterSkillRegistry().get('sm_badao') ?? null,
    hit: { damagePercent: 3874, damageType: 'physical', hitstunTicks: 1 },
    modifiers: NO_MODIFIERS,
    chargeBonusPct: 0,
    targetDefensePct: 0,
    attackerEffects: EMPTY_EFFECTS,
    counter: false,
    rng: createRng(1),
    ...overrides,
  };
}

describe('rules.damage · 面板叠加', () => {
  const rules = new SwordmasterRules({ buffs: BUFF_REGISTRY });

  it('基础：物理 3874% × (720 × 1.12 精通 × 8.2 力量)，无暴击', () => {
    const ctx = ctxOf();
    const result = rules.damage(ctx);
    expect(result.amount).toBe(Math.round(38.74 * presetPanelAtk()));
    expect(result.crit).toBe(false);
  });

  it('破极兵刃（atkAdd 252 → 武器物攻类，受力量放大；暴击 +15%）与卡赞（力量 +150）', () => {
    // 暴击率走面板：破极兵刃 +15%
    const poji = rules.damage(ctxOf({ attackerEffects: { ...EMPTY_EFFECTS, atkAdd: 252, critAdd: 15 } }));
    expect(poji.breakdown?.critChance).toBeCloseTo(0.15);
    // 金额用不带暴击加成的同一面板核对（带 +15% 时金额取决于随机数）
    const withPoji = rules.damage(ctxOf({ attackerEffects: { ...EMPTY_EFFECTS, atkAdd: 252 } })).amount;
    expect(withPoji).toBe(Math.round(38.74 * presetPanelAtk(720 + 252)));
    const ctx = ctxOf({ attackerEffects: { ...EMPTY_EFFECTS, atkAdd: 252 } });
    ctx.attacker.buffs.add(BUFF_REGISTRY.get('sm_kazan')!, ctx.attacker.id);
    const withKazan = rules.damage(ctx).amount;
    expect(withKazan).toBe(Math.round(38.74 * presetPanelAtk(720 + 252, 1800 + 150)));
  });

  it('流心：狂只对流心系生效：拔刀斩不吃 +31% 黄字，流心：刺吃', () => {
    // 与真实管线同构：buff 在攻击者实体上，attackerEffects = 实体 buff 聚合（combat.ts applyHit）
    const run = (skillId: string, withKuang: boolean): number => {
      const rig = makeRig({ stats: presetStats() });
      const dummy = spawnDummy(rig.world, 300);
      if (withKuang) rig.hero.buffs.add(BUFF_REGISTRY.get('sm_lx_kuang')!, rig.hero.id);
      const skill = swordmasterSkillRegistry().get(skillId)!;
      return rules
        .damage({ attacker: rig.hero, target: dummy, skill, hit: skill.hit!, modifiers: NO_MODIFIERS, chargeBonusPct: 0, targetDefensePct: 0, attackerEffects: rig.hero.buffs.aggregate(rig.world.buffs), counter: false, rng: createRng(1) })
        .amount;
    };
    expect(run('sm_badao', true)).toBe(run('sm_badao', false));
    expect(run('sm_lx_ci', true)).toBe(Math.round(run('sm_lx_ci', false) * 1.31));
  });

  it('斩铁式：目标每层减防 3377（物防 14000 → 命中伤害按减防后的防御区结算）', () => {
    const ctx = ctxOf();
    ctx.target.defense = 14000;
    const plain = rules.damage(ctx).amount;
    ctx.target.buffs.add(BUFF_REGISTRY.get('sm_zhantie')!, ctx.attacker.id);
    ctx.target.buffs.add(BUFF_REGISTRY.get('sm_zhantie')!, ctx.attacker.id);
    const shredded = rules.damage(ctx).amount;
    const reduction = (defense: number): number => defense / (defense + 14000);
    const raw = 38.74 * presetPanelAtk();
    expect(plain).toBe(Math.round(raw * (1 - reduction(14000))));
    expect(shredded).toBe(Math.round(raw * (1 - reduction(14000 - 6754))));
    // 减防不低于 0
    const targetPanel = rules.attackerPanel(ctx.target, EMPTY_EFFECTS, 'katana');
    expect(withDefenseShred(targetPanel, 100).pdef).toBe(14000 - 100);
    expect(withDefenseShred(targetPanel, 20000).pdef).toBe(0);
  });

  it('非剑魂攻击者（木桩）回退引擎默认公式', () => {
    const rig = makeRig();
    const enemy = spawnDummy(rig.world, 300, 70, { stats: { hp: 1000, maxHp: 1000, defense: 0, level: 70, physicalAtk: 1000 } });
    const result = rules.damage(ctxOf({ attacker: enemy, hit: { damagePercent: 100, damageType: 'physical', hitstunTicks: 1 } }));
    expect(result.amount).toBe(1000);
  });
});

describe('rules.damage · 与 CombatWorld 默认公式的一致性', () => {
  it('扁平英雄无 buff 时，剑魂函数 = 默认函数 × 精通倍率', () => {
    // 同一个剑魂世界里：关掉武器奥义（精通 10 级）与开着（12 级）各打一次，差值即精通倍率
    const run = (masteryLevel: number): number => {
      const rig = makeRig({ slots: slotsWith('sm_badao'), rules: { passives: { sm_mastery: masteryLevel } } });
      const dummy = spawnDummy(rig.world, 300);
      const spec = { damagePercent: 1000, damageType: 'physical' as const, hitstunTicks: 1, hitstopTicks: 0 };
      // 传真实 SkillDef：skill = null 时 rules.damage 直接回退默认公式，精通不参与
      return rig.world.applyHit(rig.hero, dummy, spec, swordmasterSkillRegistry().get('sm_badao') ?? null, NO_MODIFIERS, 0, 0).damage.amount;
    };
    const withoutOugi = run(0);
    const withOugi = run(1);
    expect(withoutOugi).toBe(Math.round(10000 * (1 + 10 * 0.01))); // 预设精通 10 级 ※
    expect(withOugi / withoutOugi).toBeCloseTo(1.12 / 1.1, 6); // 武器奥义 +2 级 → 12 级
  });
});
