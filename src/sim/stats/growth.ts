/**
 * 70 级基准成长 · 纯规则层（※ 设计值）。
 *
 * docs/design/70 没有 1→70 的升级成长表（main-design §4.2 把「升级与经验表」列为后续版本，一期固定 70 级）。
 * 这里给出一条可替换的线性成长曲线，两端都锚在文档里已有的数字上：
 *   1 级   = 角色注册表的 baseStats（src/data/characters，占位）
 *   70 级  = formulas.md §7「一期预设面板」× GROWTH.nakedStatShare（※ 裸装四维占毕业模板的比例）
 * 中间等级线性插值。角色成员拿到真实成长表后，只需替换 growthLayer() 的实现，面板 / 伤害公式不用动。
 *
 * graduationBlock() 把 §7 毕业模板拆成 base（成长）+ equipment（模板 − 成长）两层，
 * 保证 computePanel(graduationBlock(...)) 与模板逐项相等（panels.test.ts 守护）。
 */

import { createBlock, defineLayer, subtractLayers, withWeaponElement } from './block';
import { computePanel, entityStatsFromBlock, type EntityStatsFromBlock, type PanelOptions } from './panel';
import { FORMULA, LEVEL_CAP, type Element, type ElementValues, type StatBlock, type StatLayer, type StatPanel } from './types';

/** ※ 成长参数（设计值） */
export const GROWTH = Object.freeze({
  /** 70 级裸装四维 = 毕业模板四维 × 该比例；其余由装备 / 附魔 / Buff 提供 */
  nakedStatShare: 0.4,
});

/** 1 级种子（来自角色注册表 baseStats）。hp / mp 按「体力 / 精神加成前的基础值」解释（※，见 formulas-impl.md §5） */
export interface CoreSeed {
  readonly str: number;
  readonly int: number;
  readonly vit: number;
  readonly spr: number;
  readonly hp: number;
  readonly mp: number;
}

/** 毕业模板（formulas.md §7 一期预设面板；数值字段与 StatLayer 的 key 对齐） */
export interface GraduationTemplate {
  readonly id: string;
  readonly name: string;
  readonly level: number;
  readonly str: number;
  readonly int: number;
  readonly vit: number;
  readonly spr: number;
  /** HP / MP 上限 */
  readonly hp: number;
  readonly mp: number;
  readonly weaponPhys: number;
  readonly weaponMag: number;
  readonly masteryPct?: number;
  readonly masteryMagPct?: number;
  readonly independent: number;
  readonly ignoreAtk: number;
  /** 百分点 */
  readonly pcrit: number;
  readonly mcrit: number;
  readonly elStrong: Readonly<Partial<ElementValues>>;
  readonly aspd: number;
  readonly cast: number;
  readonly mspd: number;
  readonly damagePct?: number;
  readonly additionalPct?: number;
  readonly weaponElement?: Element;
  readonly source: string;
}

const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;

/** 等级 → 插值参数（1 级 = 0，上限级 = 1，越界夹紧） */
export function growthT(level: number, cap: number = LEVEL_CAP): number {
  const clamped = Math.min(cap, Math.max(1, Math.round(level)));
  return cap > 1 ? (clamped - 1) / (cap - 1) : 1;
}

/** 模板 HP / MP 里扣除体力 / 精神换算后的基础值（§1 ※ HP = baseHp + VIT×25） */
export function baseHpOf(hp: number, vit: number): number {
  return hp - vit * FORMULA.HP_PER_VIT;
}

export function baseMpOf(mp: number, spr: number): number {
  return mp - spr * FORMULA.MP_PER_SPR;
}

/** 等级 level 的裸装层（线性成长，整数） */
export function growthLayer(seed: CoreSeed, template: GraduationTemplate, level: number): StatLayer {
  const t = growthT(level, template.level > 1 ? template.level : LEVEL_CAP);
  const share = GROWTH.nakedStatShare;
  return defineLayer({
    str: Math.round(lerp(seed.str, template.str * share, t)),
    int: Math.round(lerp(seed.int, template.int * share, t)),
    vit: Math.round(lerp(seed.vit, template.vit * share, t)),
    spr: Math.round(lerp(seed.spr, template.spr * share, t)),
    hp: Math.round(lerp(seed.hp, baseHpOf(template.hp, template.vit), t)),
    mp: Math.round(lerp(seed.mp, baseMpOf(template.mp, template.spr), t)),
  });
}

/** 毕业模板 = 全量层（用于与成长层相减得到装备层） */
function templateLayer(template: GraduationTemplate): StatLayer {
  return defineLayer({
    str: template.str,
    int: template.int,
    vit: template.vit,
    spr: template.spr,
    hp: baseHpOf(template.hp, template.vit),
    mp: baseMpOf(template.mp, template.spr),
    weaponPhys: template.weaponPhys,
    weaponMag: template.weaponMag,
    masteryPct: template.masteryPct,
    masteryMagPct: template.masteryMagPct,
    independent: template.independent,
    ignoreAtk: template.ignoreAtk,
    pcrit: template.pcrit,
    mcrit: template.mcrit,
    fireStrong: template.elStrong.fire,
    iceStrong: template.elStrong.ice,
    lightStrong: template.elStrong.light,
    darkStrong: template.elStrong.dark,
    aspd: template.aspd,
    cast: template.cast,
    mspd: template.mspd,
    damagePct: template.damagePct,
    additionalPct: template.additionalPct,
  });
}

/** 毕业模板 → StatBlock：base = 模板等级的成长层，equipment = 模板 − 成长层 */
export function graduationBlock(seed: CoreSeed, template: GraduationTemplate): StatBlock {
  const base = growthLayer(seed, template, template.level);
  const equipment = subtractLayers(templateLayer(template), base);
  return withWeaponElement(createBlock({ level: template.level, base, equipment }), template.weaponElement);
}

/** 任意等级的裸装面板（UI「裸装属性」/ 后续升级版本用） */
export function nakedPanel(seed: CoreSeed, template: GraduationTemplate, level: number, options: PanelOptions = {}): StatPanel {
  return computePanel(createBlock({ level, base: growthLayer(seed, template, level), weaponElement: template.weaponElement }), options);
}

/** 毕业模板 → 实体出生属性（训练场 / 副本英雄生成用） */
export function graduationStats(seed: CoreSeed, template: GraduationTemplate, options: PanelOptions & { hpRatio?: number; mpRatio?: number } = {}): EntityStatsFromBlock {
  return entityStatsFromBlock(graduationBlock(seed, template), options);
}
