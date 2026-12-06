/**
 * 剑魂伤害函数（rules.damage）：在引擎公式上叠加的剑魂专属调整，逐项与手算对照。
 */

import { describe, expect, it } from 'vitest';
import { EMPTY_EFFECTS } from '../../../core/buffs';
import { createRng } from '../../../rng';
import { CombatWorld } from '../../../combat/combat';
import type { DamageContext } from '../../../combat/damage';
import { NO_MODIFIERS, SkillRuntime } from '../../../combat/skills';
import { SwordmasterRules, withDefenseShred } from '../index';
import { BUFF_REGISTRY } from '../../../../data/buffs';
import { FLAT_HERO, makeRig, presetStats, slotsWith, spawnDummy, swordmasterSkillRegistry } from './harness';
import { defaultTuningValues, resolveTuning } from '../../../tuning';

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
    const panelAtk = Math.round(720 * 1.12) * (1 + 1800 / 250);
    expect(result.amount).toBe(Math.round(38.74 * panelAtk));
    expect(result.crit).toBe(false);
  });

  it('破极兵刃（atkAdd 252 → 武器物攻类，受力量放大）与卡赞（力量 +150）', () => {
    const ctx = ctxOf({ attackerEffects: { ...EMPTY_EFFECTS, atkAdd: 252, critAdd: 15 } });
    const withPoji = rules.damage(ctx).amount;
    const panelAtk = Math.round((720 + 252) * 1.12) * (1 + 1800 / 250);
    expect(withPoji).toBe(Math.round(38.74 * panelAtk));
    ctx.attacker.buffs.add(BUFF_REGISTRY.get('sm_kazan')!, ctx.attacker.id);
    const withKazan = rules.damage(ctx).amount;
    const panelAtkKazan = Math.round((720 + 252) * 1.12) * (1 + 1950 / 250);
    expect(withKazan).toBe(Math.round(38.74 * panelAtkKazan));
  });

  it('流心：狂只对流心系生效：拔刀斩不吃 +31% 黄字，流心：刺吃', () => {
    const kuang = { ...EMPTY_EFFECTS, damagePct: 31, critAdd: 9.8 };
    const badao = rules.damage(ctxOf({ attackerEffects: kuang }));
    const base = rules.damage(ctxOf());
    expect(badao.amount).toBe(base.amount);
    const ci = swordmasterSkillRegistry().get('sm_lx_ci')!;
    const ciBase = rules.damage(ctxOf({ skill: ci, hit: ci.hit!, attackerEffects: EMPTY_EFFECTS }));
    const ciKuang = rules.damage(ctxOf({ skill: ci, hit: ci.hit!, attackerEffects: kuang }));
    expect(ciKuang.amount).toBe(Math.round(ciBase.amount * 1.31));
  });

  it('斩铁式：目标每层减防 3377（物防 14000 → 命中伤害按减防后的防御区结算）', () => {
    const ctx = ctxOf();
    ctx.target.defense = 14000;
    const plain = rules.damage(ctx).amount;
    ctx.target.buffs.add(BUFF_REGISTRY.get('sm_zhantie')!, ctx.attacker.id);
    ctx.target.buffs.add(BUFF_REGISTRY.get('sm_zhantie')!, ctx.attacker.id);
    const shredded = rules.damage(ctx).amount;
    const reduction = (defense: number): number => defense / (defense + 14000);
    const raw = 38.74 * Math.round(720 * 1.12) * 8.2;
    expect(plain).toBe(Math.round(raw * (1 - reduction(14000))));
    expect(shredded).toBe(Math.round(raw * (1 - reduction(14000 - 6754))));
    expect(withDefenseShred(rules.attackerPanel(ctx.target, EMPTY_EFFECTS, 'katana'), 100).pdef).toBe(0);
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
    const world = new CombatWorld({
      tuning: resolveTuning(defaultTuningValues()),
      rng: createRng(3),
      skills: swordmasterSkillRegistry(),
      buffs: BUFF_REGISTRY,
    });
    const hero = world.spawn({ kind: 'player', name: '剑魂', pos: { x: 200, y: 70 }, stats: FLAT_HERO, skills: new SkillRuntime(slotsWith('sm_badao')), body: { hw: 16, hd: 8, z0: 0, z1: 60 } });
    const dummy = spawnDummy(world, 300);
    const spec = { damagePercent: 1000, damageType: 'physical' as const, hitstunTicks: 1, hitstopTicks: 0 };
    const byDefault = world.applyHit(hero, dummy, spec, null, NO_MODIFIERS, 0, 0).damage.amount;
    const rules = new SwordmasterRules({ buffs: BUFF_REGISTRY });
    const byRules = rules.damage({
      attacker: hero,
      target: dummy,
      skill: null,
      hit: spec,
      modifiers: NO_MODIFIERS,
      chargeBonusPct: 0,
      targetDefensePct: 0,
      attackerEffects: EMPTY_EFFECTS,
      counter: false,
      rng: createRng(3),
    }).amount;
    expect(byDefault).toBe(10000);
    expect(byRules).toBe(11200); // 12 级武器精通 ※
  });
});
