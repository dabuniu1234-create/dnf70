/**
 * 伤害公式 · 纯规则层（docs/design/70/formulas.md §2）。
 *
 * computeDamage(attacker, hit, defender, rng, options) 只读双方的 StatPanel：
 *   百分比（§2.1）：基础攻击 = 面板 − 无视；基础攻击 × 属强区 × 技能% × 防御区 × 攻击类增幅
 *                + 无视 × 技能% × 攻击类增幅 × 地图强制减伤
 *   固伤（§2.2）：  固伤面板 = 基础固伤 × 独立/1000 × (1 + STR/250)（魔法固伤换 INT）→ 属强区 × 防御区 × 增幅
 *   乘区（§2.3）：  × 等级差区※ × 技能增幅区（异界套，乘算）× 暴击区 1.5 × 破招区 1.25 × 抗魔区 × 武器增幅区（amplify-bonus，最终伤害）；白字独立结算（不吃增幅区）
 * 口径决定（无视部分是否吃暴击、破招判定等）见 docs/design/70/formulas-impl.md §2。
 */

import type { Rng } from '../rng';
import { defenseReduction, elementMultiplier, hitChanceOf, independentMultiplier, levelDifferenceMultiplier, pickLowestResistElement } from './panel';
import { FORMULA, type DamageHit, type DamageKind, type Element, type ResistMode, type StatPanel } from './types';

export interface DamageAttacker {
  readonly panel: StatPanel;
}

export interface DamageDefender {
  readonly panel: StatPanel;
  /** 属抗结算口径；缺省 subtract（怪物：属强 − 怪属抗） */
  readonly resistMode?: ResistMode;
}

export interface DamageOptions {
  /** 异界套技能增幅区（百分点，乘算）：多件效果先用 combinePercentRegions() 合并 */
  skillDamagePct?: number;
  /** 蓄力加成（百分点，独立乘区） */
  chargePct?: number;
  /** 破招：目标正处于出手中 */
  counter?: boolean;
  /** 目标 buff 聚合的受伤减免（百分点，加算；上限 90 与 core/buffs 一致） */
  targetDefensePct?: number;
  /** 地图强制减伤（0..1）：formulas §2.1 只列在无视项上，故只作用于无视部分 */
  mapReduction?: number;
  /**
   * 武器增幅乘区（amplify-bonus.ts amplifyDamageMultiplier）：乘在最终伤害上——所有乘区之后、白字之前；
   * 缺省 / 1 = 无增幅。只读武器部位，非武器部位增幅不进伤害（amplify-rework-spec §2）。
   */
  amplifyMultiplier?: number;
  /** 缺省 true：一期默认必中。命中率只计算不判定（命中 / 回避的 miss 结算入口留给战斗核心） */
  alwaysHit?: boolean;
  /** 暴击伤害加成（百分点，如安佛拉斯 +20% → 暴击乘区 1.5 × 1.2） */
  critDamageBonusPct?: number;
  /** 破招伤害加成（百分点，如复仇之剑 +20% → 破招乘区 1.25 × 1.2） */
  counterDamageBonusPct?: number;
  /** 额外黄字加成（百分点，加算到攻击类增幅区，如近距 / 空中 / 条件增伤） */
  extraDamagePct?: number;
  /** 额外白字加成（百分点，加算到附加伤害区，如天脊乾坤剑灼伤 +50%、屠戮出血 +30%） */
  extraAdditionalPct?: number;
  /** 额外固定附加伤害（直接计入白字，如感电每击 +400 / +230 / +200） */
  extraAdditionalFlat?: number;
  /** 攻击方面板无 weaponElement 时的兜底属性攻击（如四象赋属性 / 武器自带属性） */
  fallbackElement?: Element;
}

/** 结算明细：每个乘区的取值，供测试对照手算、飘字 / 调试面板展示 */
export interface DamageBreakdown {
  readonly damageType: DamageKind;
  /** 生效属性（无属性 = null） */
  readonly element: Element | null;
  readonly elementMultiplier: number;
  /** 技能% × (面板 − 无视) */
  readonly percentBase: number;
  /** 固伤面板（已含独立倍率与力 / 智倍率） */
  readonly fixedBase: number;
  /** 技能% × 无视 */
  readonly ignoreBase: number;
  readonly defenseReduction: number;
  readonly defenseMultiplier: number;
  /** ※ 等级差区 */
  readonly levelMultiplier: number;
  /** 1 + 黄字% */
  readonly attackMultiplier: number;
  /** (1 + 异界套%) × (1 + 蓄力%) */
  readonly skillMultiplier: number;
  /** 1 + 抗魔奖励 */
  readonly antiMagicMultiplier: number;
  /** 1 − 目标 buff 受伤减免% */
  readonly targetDefenseMultiplier: number;
  /** 地图强制减伤（只乘在无视部分） */
  readonly mapMultiplier: number;
  readonly critChance: number;
  readonly crit: boolean;
  readonly counterMultiplier: number;
  /** 武器增幅乘区（最终伤害 ×，白字之前；无增幅 = 1） */
  readonly amplifyMultiplier: number;
  /** 取整前的主伤害（已含增幅乘区） */
  readonly main: number;
  /** 附加伤害（白字，取整后；已计入 amount） */
  readonly white: number;
  readonly whiteCrit: boolean;
  readonly hitChance: number;
  readonly missed: boolean;
  /** 最终伤害（整数，≥ 1；miss = 0） */
  readonly amount: number;
}

const finite = (value: number | undefined): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** §2.3 异界套乘算：把多件「+20% / +30%」合并成一个等价的加算百分数，如 (1.2 × 1.3) − 1 = 56% */
export function combinePercentRegions(...pcts: readonly number[]): number {
  let product = 1;
  for (const pct of pcts) product *= 1 + finite(pct) / 100;
  return (product - 1) * 100;
}

/** 命中的生效属性列表：技能多重属性 > 技能单属性 > 武器属性 > 无属性 */
export function resolveHitElements(hit: Pick<DamageHit, 'element' | 'elements'>, weaponElement: Element | undefined): readonly Element[] {
  if (hit.elements && hit.elements.length > 0) return hit.elements;
  if (hit.element) return [hit.element];
  return weaponElement ? [weaponElement] : [];
}

export function computeDamage(attacker: DamageAttacker, hit: DamageHit, defender: DamageDefender, rng: Rng, options: DamageOptions = {}): DamageBreakdown {
  const a = attacker.panel;
  const d = defender.panel;
  const kind: DamageKind = hit.damageType;
  const trueDamage = kind === 'true';
  const percent = finite(hit.percent);
  const flat = finite(hit.flat);
  const scaleStat = hit.fixedScale ?? (kind === 'magical' ? 'int' : 'str');
  const useMagic = kind === 'magical' || scaleStat === 'int';

  // —— 攻击基数 ——
  const attack = useMagic ? a.magicalAtk : a.physicalAtk;
  const percentBase = (percent / 100) * (trueDamage ? attack : Math.max(0, attack - a.ignoreAtk));
  const ignoreBase = trueDamage ? 0 : (percent / 100) * a.ignoreAtk;
  const fixedBase = trueDamage
    ? flat
    : flat * independentMultiplier(a.independent) * (scaleStat === 'int' ? a.intMultiplier : a.strMultiplier);

  // —— 属强区（真实伤害无属性） ——
  const candidates = trueDamage ? [] : resolveHitElements(hit, a.weaponElement ?? options.fallbackElement);
  const picked = candidates.length > 0 ? pickLowestResistElement(candidates, d.elResist) : undefined;
  const element = picked ?? null;
  const elementMult = picked ? elementMultiplier(a.elStrong[picked], d.elResist[picked], defender.resistMode ?? 'subtract') : 1;

  // —— 防御区 / 等级差区 ——
  const defense = useMagic ? d.mdef : d.pdef;
  const defReduction = trueDamage ? 0 : defenseReduction(defense, a.level);
  const defenseMult = 1 - defReduction;
  const levelMult = levelDifferenceMultiplier(a.level, d.level);

  // —— 增幅区 ——
  const attackMult = 1 + (a.damagePct + finite(options.extraDamagePct)) / 100;
  const skillMult = (1 + finite(options.skillDamagePct) / 100) * (1 + finite(options.chargePct) / 100);
  const antiMagicMult = 1 + Math.max(0, a.antiMagicBonus);
  const targetDefenseMult = 1 - clamp(finite(options.targetDefensePct), 0, 90) / 100;
  const mapMult = 1 - clamp(finite(options.mapReduction), 0, 1);

  let main = ((percentBase + fixedBase) * elementMult * defenseMult * attackMult + ignoreBase * attackMult * mapMult) * levelMult * skillMult * antiMagicMult * targetDefenseMult;

  // —— 暴击区 / 破招区 ——
  const critChance = clamp(useMagic ? a.mcrit : a.pcrit, 0, 1);
  const crit = rng.chance(critChance);
  const critMult = FORMULA.CRIT_MULTIPLIER * (1 + Math.max(0, finite(options.critDamageBonusPct)) / 100);
  if (crit) main *= critMult;
  const counterMultiplier = options.counter
    ? FORMULA.COUNTER_MULTIPLIER * (1 + Math.max(0, finite(options.counterDamageBonusPct)) / 100)
    : 1;
  main *= counterMultiplier;

  // —— 武器增幅乘区（最终伤害，所有乘区之后、白字之前；amplify-rework-spec §2） ——
  const amplifyMultiplier = finite(options.amplifyMultiplier) > 0 ? finite(options.amplifyMultiplier) : 1;
  main *= amplifyMultiplier;

  // —— 附加伤害（白字，独立结算）：面板 × 技能% × 白字%，不受防御与属抗影响，单独掷暴击，可破招 ——
  let white = 0;
  let whiteCrit = false;
  const totalAdditionalPct = a.additionalPct + finite(options.extraAdditionalPct);
  if (!trueDamage && totalAdditionalPct > 0 && percentBase + fixedBase > 0) {
    white = (percentBase + fixedBase) * (totalAdditionalPct / 100);
    whiteCrit = rng.chance(critChance);
    if (whiteCrit) white *= critMult;
    white *= counterMultiplier;
  }
  const extraFlat = Math.max(0, finite(options.extraAdditionalFlat));
  if (!trueDamage && extraFlat > 0) {
    white += extraFlat;
  }

  // —— 命中（一期默认必中） ——
  const hitChance = hitChanceOf(a.hitPct, d.evadePct);
  const missed = options.alwaysHit === false ? !rng.chance(hitChance) : false;
  const amount = missed ? 0 : Math.max(1, Math.round(main) + Math.round(white));

  return Object.freeze({
    damageType: kind,
    element,
    elementMultiplier: elementMult,
    percentBase,
    fixedBase,
    ignoreBase,
    defenseReduction: defReduction,
    defenseMultiplier: defenseMult,
    levelMultiplier: levelMult,
    attackMultiplier: attackMult,
    skillMultiplier: skillMult,
    antiMagicMultiplier: antiMagicMult,
    targetDefenseMultiplier: targetDefenseMult,
    mapMultiplier: mapMult,
    critChance,
    crit,
    counterMultiplier,
    amplifyMultiplier,
    main,
    white: Math.round(white),
    whiteCrit,
    hitChance,
    missed,
    amount,
  });
}
