import { describe, expect, it } from 'vitest';
import type { Rng } from '../rng';
import { createRng } from '../rng';
import { createBlock } from './block';
import { amplifyDamageMultiplier } from './amplify-bonus';
import { combinePercentRegions, computeDamage, resolveHitElements, type DamageOptions } from './damage';
import { computePanel } from './panel';
import type { DamageHit, Element, StatLayer, StatPanel } from './types';

/** 剑神 §7：力量 1800 / 武器 720 / 无视 232 / 光强 60 → 面板物攻 6136 */
const SWORDMASTER: StatLayer = { str: 1800, int: 700, vit: 450, spr: 350, hp: 6750, mp: 2000, weaponPhys: 720, weaponMag: 540, ignoreAtk: 232, independent: 1200, pcrit: 50, mcrit: 10, lightStrong: 60 };
/** 木桩：0 防御 0 属抗 70 级 */
const DUMMY: StatLayer = { hp: 500_000, pdef: 0, mdef: 0 };

const panelOf = (base: StatLayer, init: { level?: number; weaponElement?: Element | 'none' } = {}): StatPanel =>
  computePanel(createBlock({ level: init.level ?? 70, base, weaponElement: init.weaponElement === 'none' ? undefined : (init.weaponElement ?? 'light') }));

const swordmaster = (extra: StatLayer = {}): StatPanel => panelOf({ ...SWORDMASTER, ...extra });
const dummy = (extra: StatLayer = {}, level = 70): StatPanel => panelOf({ ...DUMMY, ...extra }, { level, weaponElement: 'none' });

const EL = 1 + 60 / 220;

function run(attacker: StatPanel, hit: DamageHit, defender: StatPanel, options: DamageOptions = {}, rng: Rng = createRng(1)) {
  return computeDamage({ panel: attacker }, hit, { panel: defender }, rng, options);
}

describe('computeDamage · 百分比物理技能（formulas §2.1）', () => {
  it('实际伤害 = 基础攻击 × 属强区 × 技能% × 防御区 × 增幅 + 无视 × 技能% × 增幅（剑神 180% vs 0 防木桩 = 13,943）', () => {
    const hero = swordmaster({ pcrit: 0 });
    const r = run(hero, { damageType: 'physical', percent: 180 }, dummy());
    // 手算：基础攻击 5904 × 180% × (1 + 60/220) + 无视 232 × 180%
    const expected = Math.round(5904 * 1.8 * EL + 232 * 1.8);
    expect(expected).toBe(13943);
    expect(r.amount).toBe(expected);
    expect(r.element).toBe('light');
    expect(r.elementMultiplier).toBeCloseTo(EL, 12);
    expect(r.percentBase).toBeCloseTo(5904 * 1.8, 10);
    expect(r.ignoreBase).toBeCloseTo(232 * 1.8, 10);
    expect(r.fixedBase).toBe(0);
    expect(r.defenseMultiplier).toBe(1);
    expect(r.attackMultiplier).toBe(1);
    expect(r.skillMultiplier).toBe(1);
    expect(r.crit).toBe(false);
    expect(r.white).toBe(0);
  });

  it('属强区只乘在基础攻击上，无视部分不吃属强（§2.1）', () => {
    const hero = swordmaster({ pcrit: 0, lightStrong: 0 });
    const noEl = run(hero, { damageType: 'physical', percent: 100 }, dummy());
    const withEl = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 100 }, dummy());
    expect(noEl.amount).toBe(5904 + 232);
    expect(withEl.amount).toBe(Math.round(5904 * EL) + 232);
  });

  it('拔刀斩 3874% = 300,087；蓄力 +60% 为独立乘区 → 480,139', () => {
    const hero = swordmaster({ pcrit: 0 });
    const r = run(hero, { damageType: 'physical', percent: 3874 }, dummy());
    expect(r.amount).toBe(Math.round(5904 * 38.74 * EL + 232 * 38.74));
    expect(r.amount).toBe(300087);
    const charged = run(hero, { damageType: 'physical', percent: 3874 }, dummy(), { chargePct: 60 });
    expect(charged.skillMultiplier).toBeCloseTo(1.6, 12);
    expect(charged.amount).toBe(480139);
  });

  it('暴击 ×1.5（§2.3）：物暴 50% 由 rng 决定；物暴 100% 必暴 → 180% = 20,915', () => {
    const hero = swordmaster({ pcrit: 100 });
    const r = run(hero, { damageType: 'physical', percent: 180 }, dummy());
    expect(r.crit).toBe(true);
    expect(r.amount).toBe(Math.round((5904 * 1.8 * EL + 232 * 1.8) * 1.5));
    expect(r.amount).toBe(20915);
    const half = swordmaster();
    let crits = 0;
    for (let seed = 1; seed <= 200; seed++) if (run(half, { damageType: 'physical', percent: 180 }, dummy(), {}, createRng(seed)).crit) crits++;
    expect(crits).toBeGreaterThan(70);
    expect(crits).toBeLessThan(130);
  });

  it('破招 ×1.25（§2.3）', () => {
    const r = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 180 }, dummy(), { counter: true });
    expect(r.counterMultiplier).toBe(1.25);
    expect(r.amount).toBe(Math.round((5904 * 1.8 * EL + 232 * 1.8) * 1.25));
  });

  it('黄字（攻击类增幅）同时作用于基础与无视两部分（§2.1「物理攻击类增幅」）', () => {
    const r = run(swordmaster({ pcrit: 0, damagePct: 10 }), { damageType: 'physical', percent: 100 }, dummy());
    expect(r.attackMultiplier).toBeCloseTo(1.1, 12);
    expect(r.amount).toBe(Math.round((5904 * EL + 232) * 1.1));
  });
});

describe('computeDamage · 防御 / 等级差 / 抗魔（formulas §2.3 / §6）', () => {
  it('防御区只作用于基础攻击，无视部分无视防御：木桩 14000 物防（70 级 → 减半）', () => {
    const r = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 100 }, dummy({ pdef: 14000 }));
    expect(r.defenseReduction).toBe(0.5);
    expect(r.amount).toBe(Math.round(5904 * EL * 0.5 + 232));
  });

  it('魔法技能吃魔防、走魔攻面板与魔暴；物理固伤走物防', () => {
    const magic = run(swordmaster({ pcrit: 0, mcrit: 0 }), { damageType: 'magical', percent: 100 }, dummy({ pdef: 14000, mdef: 0 }));
    expect(magic.defenseMultiplier).toBe(1);
    expect(magic.percentBase).toBe(2052);
    const magicDef = run(swordmaster({ pcrit: 0, mcrit: 0 }), { damageType: 'magical', percent: 100 }, dummy({ pdef: 0, mdef: 14000 }));
    expect(magicDef.amount).toBe(Math.round(2052 * EL * 0.5 + 232));
    const critMagic = run(swordmaster({ pcrit: 0, mcrit: 100 }), { damageType: 'magical', percent: 100 }, dummy());
    expect(critMagic.crit).toBe(true);
  });

  it('※ 等级差：攻击方 60 级打 70 级 → ×0.8；每低 1 级 −2%', () => {
    const r = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 100 }, dummy({}, 70), {});
    const low = computeDamage({ panel: panelOf(SWORDMASTER, { level: 60 }) }, { damageType: 'physical', percent: 100 }, { panel: dummy({}, 70) }, createRng(1));
    expect(low.levelMultiplier).toBeCloseTo(0.8, 12);
    expect(low.amount).toBe(Math.round((5904 * EL + 232) * 0.8));
    expect(r.levelMultiplier).toBe(1);
  });

  it('抗魔区：面板奖励 +20% → 伤害 ×1.2（§6「+20% 四维与最终伤害」）', () => {
    const hero = computePanel(createBlock({ level: 70, base: { ...SWORDMASTER, antiMagic: 100 }, weaponElement: 'light' }), { antiMagicThreshold: 90 });
    expect(hero.antiMagicBonus).toBeCloseTo(0.2, 12);
    const r = run(hero, { damageType: 'physical', percent: 100 }, dummy());
    expect(r.antiMagicMultiplier).toBeCloseTo(1.2, 12);
    expect(r.amount).toBe(Math.round((Math.round(720 * (1 + hero.str / 250)) * EL + 232) * 1.2));
  });

  it('目标 buff 受伤减免（上限 90%）与地图强制减伤（只乘无视部分，§2.1）', () => {
    const reduced = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 100 }, dummy(), { targetDefensePct: 20 });
    expect(reduced.amount).toBe(Math.round((5904 * EL + 232) * 0.8));
    expect(run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 100 }, dummy(), { targetDefensePct: 150 }).amount).toBe(Math.round((5904 * EL + 232) * 0.1));
    const map = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 100 }, dummy(), { mapReduction: 0.5 });
    expect(map.mapMultiplier).toBe(0.5);
    expect(map.amount).toBe(Math.round(5904 * EL + 232 * 0.5));
  });
});

describe('computeDamage · 固定伤害（formulas §2.2）', () => {
  /** 帝血弑天 §7：力量 2300 / 武器 680 / 独立 1500 / 火强 60 */
  const berserker = (extra: StatLayer = {}): StatPanel =>
    panelOf({ str: 2300, int: 700, vit: 550, spr: 350, weaponPhys: 680, weaponMag: 500, independent: 1500, pcrit: 35, mcrit: 5, fireStrong: 60, ...extra }, { weaponElement: 'fire' });

  it('固伤面板 = 基础固伤 × 独立/1000 × (1 + STR/250)；固伤无「无视」项（强化对固伤无效）', () => {
    // 嗜魂封魔斩式的纯固伤：独立×12.44 → flat 12440
    const r = run(berserker({ pcrit: 0, ignoreAtk: 999 }), { damageType: 'fixed', percent: 0, flat: 12440 }, dummy());
    expect(r.fixedBase).toBeCloseTo(12440 * 1.5 * 10.2, 10);
    expect(r.ignoreBase).toBe(0);
    expect(r.amount).toBe(Math.round(12440 * 1.5 * 10.2 * EL));
  });

  it('崩山击 LV38「691% + 独立×12.44」：百分比与固伤相加后同吃属强 / 防御 = 303,240', () => {
    const hero = berserker({ pcrit: 0 });
    expect(hero.physicalAtk).toBe(6936); // 680 × (1 + 2300/250)
    const r = run(hero, { damageType: 'physical', percent: 691, flat: 12440 }, dummy());
    // 手算：(6936 × 691% + 12440 × 1.5 × 10.2) × (1 + 60/220)
    expect(r.amount).toBe(Math.round((6936 * 6.91 + 12440 * 1.5 * 10.2) * EL));
    expect(r.amount).toBe(303240);
    expect(r.element).toBe('fire');
    const crit = run(berserker({ pcrit: 100 }), { damageType: 'physical', percent: 691, flat: 12440 }, dummy());
    expect(crit.amount).toBe(454860);
    const defended = run(hero, { damageType: 'physical', percent: 691, flat: 12440 }, dummy({ pdef: 14000 }));
    expect(defended.amount).toBe(Math.round((6936 * 6.91 + 12440 * 1.5 * 10.2) * EL * 0.5));
  });

  it('魔法固伤按智力加成、走魔防与魔暴：不动明王阵 LV21 爆炸 独立×17669（天帝 §7）', () => {
    const asura = panelOf({ str: 900, int: 2300, vit: 450, spr: 600, weaponPhys: 560, weaponMag: 760, independent: 1450, pcrit: 10, mcrit: 45, lightStrong: 60 }, { weaponElement: 'light' });
    expect(asura.magicalAtk).toBe(7752); // 760 × (1 + 2300/250)
    const r = run(asura, { damageType: 'fixed', fixedScale: 'int', flat: 17669 }, dummy());
    expect(r.fixedBase).toBeCloseTo(17669 * 1.45 * 10.2, 10);
    expect(r.amount).toBe(332595);
    const defended = run(asura, { damageType: 'fixed', fixedScale: 'int', flat: 17669 }, dummy({ pdef: 14000, mdef: 0 }));
    expect(defended.amount).toBe(332595); // 魔法固伤不吃物防
    expect(run(asura, { damageType: 'fixed', fixedScale: 'int', flat: 17669 }, dummy({ mdef: 14000 })).amount).toBe(Math.round(17669 * 1.45 * 10.2 * EL * 0.5));
    expect(run(asura, { damageType: 'magical', flat: 1000 }, dummy()).critChance).toBe(0.45);
  });
});

describe('computeDamage · 附加伤害 / 异界套 / 属性（formulas §2.3 / §5）', () => {
  it('白字独立结算：面板 × 技能% × 30%（无影剑），不受防御与属抗影响，单独掷暴击', () => {
    const hero = swordmaster({ pcrit: 0, additionalPct: 30 });
    const r = run(hero, { damageType: 'physical', percent: 100 }, dummy());
    expect(r.white).toBe(Math.round(5904 * 0.3));
    expect(r.amount).toBe(Math.round(5904 * EL + 232) + Math.round(5904 * 0.3));
    const defended = run(hero, { damageType: 'physical', percent: 100 }, dummy({ pdef: 14000 }));
    expect(defended.white).toBe(Math.round(5904 * 0.3));
    const bothCrit = run(swordmaster({ pcrit: 100, additionalPct: 30 }), { damageType: 'physical', percent: 100 }, dummy());
    expect(bothCrit.crit).toBe(true);
    expect(bothCrit.whiteCrit).toBe(true);
    expect(bothCrit.white).toBe(Math.round(5904 * 0.3 * 1.5));
    expect(run(swordmaster({ additionalPct: 30 }), { damageType: 'true', percent: 100 }, dummy()).white).toBe(0);
  });

  it('异界套乘算：+20% 与 +30% 合并为 56%（不是加算 50%）', () => {
    expect(combinePercentRegions(20, 30)).toBeCloseTo(56, 10);
    expect(combinePercentRegions()).toBe(0);
    const base = 5904 * EL + 232;
    const r = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 100 }, dummy(), { skillDamagePct: combinePercentRegions(20, 30) });
    expect(r.skillMultiplier).toBeCloseTo(1.56, 12);
    expect(r.amount).toBe(Math.round(base * 1.56));
    expect(r.amount).toBeGreaterThan(Math.round(base * 1.5));
  });

  it('属性：无武器属性且技能无属性 → 属强无效；技能自带属性优先于武器属性；多重属性取最低属抗', () => {
    const noElement = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 100 }, dummy(), {}, createRng(1));
    expect(noElement.element).toBe('light');
    const plain = run(panelOf(SWORDMASTER, { weaponElement: 'none' }), { damageType: 'physical', percent: 100 }, dummy());
    expect(plain.element).toBeNull();
    expect(plain.elementMultiplier).toBe(1);
    expect(plain.amount).toBe(6136);
    const fire = run(swordmaster({ pcrit: 0, fireStrong: 0 }), { damageType: 'physical', percent: 100, element: 'fire' }, dummy());
    expect(fire.element).toBe('fire');
    expect(fire.elementMultiplier).toBe(1); // 火强 0
    const multi = run(swordmaster({ pcrit: 0, fireStrong: 0 }), { damageType: 'physical', percent: 100, elements: ['fire', 'light'] }, dummy({ lightResist: 30 }));
    expect(multi.element).toBe('fire'); // 火抗 0 < 光抗 30
    const resist = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 100 }, dummy({ lightResist: 60 }));
    expect(resist.elementMultiplier).toBe(1); // 属强 60 − 属抗 60
    expect(resolveHitElements({}, undefined)).toEqual([]);
    expect(resolveHitElements({ element: 'ice' }, 'light')).toEqual(['ice']);
    expect(resolveHitElements({ elements: ['dark', 'ice'], element: 'ice' }, 'light')).toEqual(['dark', 'ice']);
  });

  it('属抗受伤口径（※ 玩家受属性攻击）：(1 + 属强/220) × max(0.3, 1 − 抗性/100)', () => {
    const r = computeDamage({ panel: swordmaster({ pcrit: 0 }) }, { damageType: 'physical', percent: 100 }, { panel: dummy({ lightResist: 50 }), resistMode: 'percent' }, createRng(1));
    expect(r.elementMultiplier).toBeCloseTo(EL * 0.5, 12);
    expect(r.amount).toBe(Math.round(5904 * EL * 0.5) + 232);
  });
});

describe('computeDamage · 真实伤害 / 命中 / 下限', () => {
  it('true：用完整面板（含无视），不吃防御 / 属强 / 白字；flat 为绝对值（向后兼容旧默认公式）', () => {
    const r = run(swordmaster({ pcrit: 0 }), { damageType: 'true', percent: 100 }, dummy({ pdef: 999_999 }));
    expect(r.amount).toBe(6136);
    expect(r.element).toBeNull();
    const flat = run(swordmaster({ pcrit: 0 }), { damageType: 'true', flat: 180 }, dummy());
    expect(flat.amount).toBe(180);
  });

  it('alwaysHit=false 时按命中率掷 miss：miss = 0 伤害；一期缺省必中', () => {
    const never: Rng = { seed: 0, next: () => 0.99, range: (min) => min, int: (min) => min, chance: () => false, pick: <T>(items: readonly T[]) => items[0] as T };
    const always: Rng = { ...never, chance: () => true };
    const hero = swordmaster({ pcrit: 0 });
    const miss = run(hero, { damageType: 'physical', percent: 100 }, dummy({ evade: 100 }), { alwaysHit: false }, never);
    expect(miss.hitChance).toBeCloseTo(0.05, 12);
    expect(miss.missed).toBe(true);
    expect(miss.amount).toBe(0);
    const hit = run(hero, { damageType: 'physical', percent: 100 }, dummy({ evade: 100 }), { alwaysHit: false }, always);
    expect(hit.missed).toBe(false);
    expect(run(hero, { damageType: 'physical', percent: 100 }, dummy({ evade: 100 })).missed).toBe(false);
  });

  it('伤害下限 1；空面板不产生 NaN', () => {
    expect(run(panelOf({}), { damageType: 'physical', percent: 0 }, dummy()).amount).toBe(1);
    const r = run(panelOf({ weaponPhys: Number.NaN }), { damageType: 'physical', percent: 100 }, dummy());
    expect(Number.isFinite(r.amount)).toBe(true);
  });
});

describe('computeDamage · 武器增幅乘区（amplify-rework-spec §2：最终伤害 ×，白字之前）', () => {
  const base = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 180 }, dummy());
  const amp10 = amplifyDamageMultiplier(10);

  it('缺省 amplifyMultiplier = 1（无增幅），breakdown 记录乘区', () => {
    expect(base.amplifyMultiplier).toBe(1);
    expect(run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 180 }, dummy(), { amplifyMultiplier: 0 }).amount).toBe(base.amount);
    expect(run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 180 }, dummy(), { amplifyMultiplier: -2 }).amplifyMultiplier).toBe(1);
  });

  it('+10：主伤害 × 1.05^10 ≈ 1.629（13,943 → 22,712），amount = round(main)', () => {
    const r = run(swordmaster({ pcrit: 0 }), { damageType: 'physical', percent: 180 }, dummy(), { amplifyMultiplier: amp10 });
    expect(r.amplifyMultiplier).toBeCloseTo(1.6289, 4);
    expect(r.main).toBeCloseTo(base.main * amp10, 9);
    expect(r.amount).toBe(Math.round(base.main * amp10));
    expect(r.amount).toBe(22_712);
  });

  it('乘在暴击 / 破招之后（所有乘区之后），白字不吃增幅', () => {
    const hero = swordmaster({ pcrit: 100, additionalPct: 30 });
    const plain = run(hero, { damageType: 'physical', percent: 100 }, dummy(), { counter: true });
    const amplified = run(hero, { damageType: 'physical', percent: 100 }, dummy(), { counter: true, amplifyMultiplier: amp10 });
    expect(amplified.main).toBeCloseTo(plain.main * amp10, 9);
    expect(amplified.white).toBe(plain.white);
    expect(amplified.amount).toBe(Math.round(plain.main * amp10) + plain.white);
  });

  it('固伤 / 真实伤害同样吃增幅乘区', () => {
    const fixed = run(swordmaster({ pcrit: 0 }), { damageType: 'fixed', flat: 10_000 }, dummy(), { amplifyMultiplier: amplifyDamageMultiplier(13) });
    expect(fixed.amplifyMultiplier).toBeCloseTo(2.168, 3);
    const plainFixed = run(swordmaster({ pcrit: 0 }), { damageType: 'fixed', flat: 10_000 }, dummy());
    expect(fixed.amount).toBe(Math.round(plainFixed.main * amplifyDamageMultiplier(13)));
    const trueHit = run(swordmaster({ pcrit: 0 }), { damageType: 'true', flat: 1000 }, dummy(), { amplifyMultiplier: amplifyDamageMultiplier(5) });
    expect(trueHit.amount).toBe(Math.round(1000 * amplifyDamageMultiplier(5)));
  });
});
