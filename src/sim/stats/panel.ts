/**
 * 面板计算 · 纯规则层（docs/design/70/formulas.md §1 / §2.3 / §6）。
 *
 * StatBlock（三层加算）→ StatPanel（四维倍率、物魔面板、独立、暴击、属强属抗、防御、速度、抗魔）。
 * 所有换算系数集中在 FORMULA（types.ts），每条都注明 formulas.md 的出处。
 */

import { totalLayer } from './block';
import {
  FORMULA,
  type ElementValues,
  type ResistMode,
  type StatBlock,
  type StatKey,
  type StatPanel,
} from './types';

export interface PanelOptions {
  /** 地下城抗魔门槛（formulas §6）；缺省 = 不结算抗魔 */
  antiMagicThreshold?: number;
}

const finite = (value: number | undefined): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** §1 力量 / 智力倍率 = 1 + 值 / 250 */
export function strMultiplier(value: number): number {
  return 1 + finite(value) / FORMULA.STR_PER_DOUBLE;
}

/** §1 独立倍率 = 独立 / 1000 */
export function independentMultiplier(independent: number): number {
  return Math.max(0, finite(independent)) / FORMULA.INDEPENDENT_BASE;
}

/**
 * §1 属强倍率。
 * - subtract（默认，S02 高）：1 + (属强 − 属抗) / 220，下限 0；「属强本质是减怪物属抗」
 * - percent（※ 玩家受属性攻击）：(1 + 属强 / 220) × max(0.3, 1 − 属抗 / 100)
 * - none：无属抗概念的建筑 / 柱子，属强无效 → 1
 */
export function elementMultiplier(strength: number, resist: number, mode: ResistMode = 'subtract'): number {
  if (mode === 'none') return 1;
  const s = finite(strength);
  const r = finite(resist);
  if (mode === 'percent') {
    const taken = Math.max(FORMULA.RESIST_TAKEN_FLOOR, 1 - r / 100);
    return Math.max(0, (1 + s / FORMULA.ELEMENT_DIVISOR) * taken);
  }
  return Math.max(0, 1 + (s - r) / FORMULA.ELEMENT_DIVISOR);
}

/** §2.3「多重属性攻击取最低属抗结算」：在候选属性里选目标属抗最低的那个（并列取靠前） */
export function pickLowestResistElement(elements: readonly (keyof ElementValues)[], resist: ElementValues): (keyof ElementValues) | undefined {
  let best: keyof ElementValues | undefined;
  for (const element of elements) {
    if (best === undefined || resist[element] < resist[best]) best = element;
  }
  return best;
}

/** §2.3 防御减伤率 = 防御 / (防御 + 攻击方等级 × 200)；70 级 → 分母常数 14000 */
export function defenseReduction(defense: number, attackerLevel: number): number {
  if (!(defense > 0)) return 0;
  return defense / (defense + Math.max(1, attackerLevel) * FORMULA.DEFENSE_PER_LEVEL);
}

/** §2.3 ※ 等级差：攻击方每低 1 级 −2%，最多 −20%；不低于目标 → 1 */
export function levelDifferenceMultiplier(attackerLevel: number, defenderLevel: number): number {
  const diff = Math.max(0, finite(defenderLevel) - finite(attackerLevel));
  return 1 - Math.min(FORMULA.LEVEL_DIFF_CAP, diff * FORMULA.LEVEL_DIFF_PER_LEVEL);
}

export interface AntiMagicFactor {
  /** 高于门槛：+0..0.2（四维与最终伤害） */
  bonus: number;
  /** 低于门槛：0..0.7（攻击 / HP / MP） */
  penalty: number;
}

/** §6 抗魔奖惩（S18 高：最多 +20% / −70%；「每超 1 → +2%」与线性惩罚为本项目口径，见 formulas-impl.md） */
export function antiMagicFactor(antiMagic: number, threshold: number | undefined): AntiMagicFactor {
  if (threshold === undefined || !Number.isFinite(threshold)) return { bonus: 0, penalty: 0 };
  const over = finite(antiMagic) - threshold;
  if (over > 0) return { bonus: Math.min(FORMULA.ANTI_MAGIC_BONUS_MAX, over * FORMULA.ANTI_MAGIC_BONUS_PER_POINT), penalty: 0 };
  if (over < 0 && threshold > 0) return { bonus: 0, penalty: Math.min(FORMULA.ANTI_MAGIC_PENALTY_MAX, (-over / threshold) * FORMULA.ANTI_MAGIC_PENALTY_MAX) };
  return { bonus: 0, penalty: 0 };
}

/** §1 ※ 命中率 = clamp(0.95 + 命中% − 回避%, 0.05, 1) */
export function hitChanceOf(hitPct: number, evadePct: number): number {
  return Math.min(1, Math.max(FORMULA.HIT_RATE_MIN, FORMULA.BASE_HIT_RATE + finite(hitPct) / 100 - finite(evadePct) / 100));
}

/** §2.4 力量提升率 = ((STR_A + STR_原) / 250 + 1) / (STR_原 / 250 + 1) − 1 */
export function strengthGain(strBase: number, strAdd: number): number {
  return (1 + (finite(strBase) + finite(strAdd)) / FORMULA.STR_PER_DOUBLE) / (1 + finite(strBase) / FORMULA.STR_PER_DOUBLE) - 1;
}

/** §2.4 属强提升率（同上换 220） */
export function elementGain(elBase: number, elAdd: number): number {
  return (1 + (finite(elBase) + finite(elAdd)) / FORMULA.ELEMENT_DIVISOR) / (1 + finite(elBase) / FORMULA.ELEMENT_DIVISOR) - 1;
}

/** §2.4 独立提升率 = 独立_A / 独立_原（文档给的是比值本身） */
export function independentRatio(indBase: number, indAdd: number): number {
  const base = finite(indBase);
  if (base <= 0) return 1;
  return (base + finite(indAdd)) / base;
}

/** 面板计算（formulas §1 全表 + §6 抗魔四维 / 攻击奖惩） */
export function computePanel(block: StatBlock, options: PanelOptions = {}): StatPanel {
  const total = totalLayer(block);
  const n = (key: StatKey): number => finite(total[key]);
  const { bonus, penalty } = antiMagicFactor(n('antiMagic'), options.antiMagicThreshold);
  const coreMult = 1 + bonus;
  const atkMult = 1 - penalty;

  const str = n('str') * coreMult;
  const int = n('int') * coreMult;
  const vit = n('vit') * coreMult;
  const spr = n('spr') * coreMult;
  const strMult = strMultiplier(str);
  const intMult = strMultiplier(int);

  // ※ HP = baseHp + VIT × 25；MP = baseMp + SPR × 20
  const hp = Math.max(0, Math.round((n('hp') + vit * FORMULA.HP_PER_VIT) * atkMult));
  const mp = Math.max(0, Math.round((n('mp') + spr * FORMULA.MP_PER_SPR) * atkMult));

  // 基础物攻 = (武器 + 附魔 + 其它) × (1 + 精通%)；面板 = 基础 × 力量倍率 + 无视
  const weaponPhysicalAtk = Math.round((n('weaponPhys') + n('enchantPhys') + n('otherPhys')) * (1 + n('masteryPct') / 100) * atkMult);
  const weaponMagicalAtk = Math.round((n('weaponMag') + n('enchantMag') + n('otherMag')) * (1 + n('masteryMagPct') / 100) * atkMult);
  const ignoreAtk = Math.round(n('ignoreAtk') * atkMult);
  const physicalAtk = Math.round(weaponPhysicalAtk * strMult) + ignoreAtk;
  const magicalAtk = Math.round(weaponMagicalAtk * intMult) + ignoreAtk;

  const pcrit = Math.min(1, Math.max(0, n('pcrit') / 100));
  const mcrit = Math.min(1, Math.max(0, n('mcrit') / 100));
  const aspd = n('aspd');
  const cast = n('cast');
  const mspd = n('mspd');

  return Object.freeze({
    level: Math.max(1, Math.round(block.level)),
    str,
    int,
    vit,
    spr,
    strMultiplier: strMult,
    intMultiplier: intMult,
    hp,
    mp,
    weaponPhysicalAtk,
    physicalAtk,
    weaponMagicalAtk,
    magicalAtk,
    ignoreAtk,
    independent: Math.round(n('independent') * atkMult),
    pcrit,
    mcrit,
    elStrong: Object.freeze({ fire: n('fireStrong'), ice: n('iceStrong'), light: n('lightStrong'), dark: n('darkStrong') }),
    elResist: Object.freeze({ fire: n('fireResist'), ice: n('iceResist'), light: n('lightResist'), dark: n('darkResist') }),
    pdef: Math.max(0, Math.round(n('pdef'))),
    mdef: Math.max(0, Math.round(n('mdef'))),
    hitPct: n('hit'),
    evadePct: n('evade'),
    aspd,
    cast,
    mspd,
    // ※ 动作帧时间 = 基础帧时间 / (1 + 攻速%)
    frameScale: 1 / (1 + aspd / 100),
    castScale: 1 / (1 + cast / 100),
    moveSpeedMultiplier: Math.max(0, 1 + mspd / 100),
    damagePct: n('damagePct'),
    additionalPct: n('additionalPct'),
    antiMagic: n('antiMagic'),
    antiMagicThreshold: options.antiMagicThreshold,
    antiMagicBonus: bonus,
    antiMagicPenalty: penalty,
    weaponElement: block.weaponElement,
  });
}

/** 与 core/entity.ts 的 EntityStats 同形（stats 不依赖 core）：由 StatBlock 生成实体出生属性 */
export interface EntityStatsFromBlock {
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  level: number;
  physicalAtk: number;
  magicalAtk: number;
  /** 物理暴击率（CombatEntity 只有单一 critChance；魔法暴击走 block） */
  critChance: number;
  /** 物理防御（CombatEntity 只有单一 defense；魔防走 block） */
  defense: number;
  /** 分层属性源：伤害公式据此结算（缺省则只用上面的扁平字段） */
  block: StatBlock;
}

/** StatBlock → 实体出生属性（面板整数值 + block 引用） */
export function entityStatsFromBlock(block: StatBlock, options: PanelOptions & { hpRatio?: number; mpRatio?: number } = {}): EntityStatsFromBlock {
  const panel = computePanel(block, options);
  const hpRatio = options.hpRatio ?? 1;
  const mpRatio = options.mpRatio ?? 1;
  return {
    hp: Math.max(0, Math.round(panel.hp * hpRatio)),
    maxHp: panel.hp,
    mp: Math.max(0, Math.round(panel.mp * mpRatio)),
    maxMp: panel.mp,
    level: panel.level,
    physicalAtk: panel.physicalAtk,
    magicalAtk: panel.magicalAtk,
    critChance: panel.pcrit,
    defense: panel.pdef,
    block,
  };
}
