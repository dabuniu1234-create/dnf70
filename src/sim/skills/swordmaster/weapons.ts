/**
 * 武器精通与武器变体（swordmaster.md §4，S01 高）。
 *
 * 二觉后「武器奥义」统一提升全部武器精通（+2 级）。各武器改变普攻形态与部分技能特效；
 * 本目录把「太刀」作为技能表的基础口径，其它武器按 `基础id@<weapon>` 派生变体（SkillDef 补丁），
 * 技能页按当前武器用 buildSwordmasterSlots() 取变体 id（loadouts.ts）。
 *
 * 单系精通数值文档标「待确认」：这里给 ※ 每级物攻 +1%（仅机制骨架，数值待确认）。
 */

import type { FrameData } from '../../core/frame-data';
import type { AttackRange, ChargeSpec, HitSpec, ProjectileSpec, SkillDef } from '../../combat/skills';
import { WEAPON_NAMES, baseSkillIdOf, independentFlat, perHit, variantIdOf, type WeaponType } from './common';
import { MENGLONG_SHORTSWORD_DASH_HITS } from './arts';
import { LX_CI_STAB_PERCENT } from './stance';

export interface WeaponDef {
  type: WeaponType;
  name: string;
  /** 里·鬼剑术形态（§4） */
  basicShape: string;
  /** 武器特效（§4） */
  traits: readonly string[];
  /** 单系精通：每级物攻 +%（※ 待确认） */
  masteryAtkPctPerLevel: number;
  source: string;
}

/** 一期预设：对应武器精通等级（※ 武器奥义在此基础上 +2） */
export const SWORDMASTER_MASTERY_PRESET_LEVEL = 10;

export const SWORDMASTER_WEAPONS: Readonly<Record<WeaponType, WeaponDef>> = {
  light: {
    type: 'light',
    name: WEAPON_NAMES.light,
    basicShape: '二刀流 4 下',
    traits: ['拔刀 / 猛龙感电', '流心：升 2 HIT', '剑舞 24 斩', '破空斩感电'],
    masteryAtkPctPerLevel: 1,
    source: 'S01 §4 光剑；精通数值待确认（※ 每级物攻 +1%）',
  },
  katana: {
    type: 'katana',
    name: WEAPON_NAMES.katana,
    basicShape: '4 连二刀流，第 4 下浮空',
    traits: ['拔刀追加追击', '流心：刺 4 刺 ×70%', '剑舞 20 斩', '破空斩附加出血'],
    masteryAtkPctPerLevel: 1,
    source: 'S01 §4 太刀（技能表基础口径）；精通数值待确认（※ 每级物攻 +1%）',
  },
  greatsword: {
    type: 'greatsword',
    name: WEAPON_NAMES.greatsword,
    basicShape: '第 1 刀聚怪旋风、可蓄力',
    traits: ['破军蓄力锤击', '流心：升对浮空 ×2.2'],
    masteryAtkPctPerLevel: 1,
    source: 'S01 §4 巨剑；精通数值待确认（※ 每级物攻 +1%）',
  },
  shortsword: {
    type: 'shortsword',
    name: WEAPON_NAMES.shortsword,
    basicShape: '剑气三连 + 固伤剑气',
    traits: ['拔刀剑气固伤', '流心：刺下斩固伤', '剑舞剑气最多 10 次', '破空斩吸怪'],
    masteryAtkPctPerLevel: 1,
    source: 'S01 §4 短剑；精通数值待确认（※ 每级物攻 +1%）',
  },
  blunt: {
    type: 'blunt',
    name: WEAPON_NAMES.blunt,
    basicShape: '第 4 下硬直大减',
    traits: ['流心：刺眩晕', '流心：跃冲击波', '剑舞改一次冲击波', '破空斩眩晕'],
    masteryAtkPctPerLevel: 1,
    source: 'S01 §4 钝器；精通数值待确认（※ 每级物攻 +1%）',
  },
};

/** 武器精通加成的物攻 %：预设等级 + 武器奥义加级 */
export function weaponMasteryAtkPct(weapon: WeaponType, masteryLevel: number): number {
  return Math.max(0, masteryLevel) * SWORDMASTER_WEAPONS[weapon].masteryAtkPctPerLevel;
}

/** 武器变体补丁：只写与太刀口径不同的字段 */
export interface WeaponPatch {
  note: string;
  frame?: Partial<FrameData>;
  hit?: Partial<HitSpec>;
  /** null = 去掉近战判定（例如短剑普攻只打剑气） */
  range?: Partial<AttackRange> | null;
  projectile?: ProjectileSpec;
  /** null = 去掉蓄力 */
  charge?: ChargeSpec | null;
  /** null = 不再接下一段 */
  comboNext?: string | null;
}

const CHARGE_30 = (damageBonusPctPerTick: number): ChargeSpec => ({ maxTicks: 30, damageBonusPctPerTick });
const SHORTSWORD_QI: ProjectileSpec = { speed: 720, lifetimeTicks: 14, radius: 14 };

/** 各技能的武器补丁（太刀 = 基础口径，不在此列） */
export const SWORDMASTER_WEAPON_PATCHES: Readonly<Record<string, Readonly<Partial<Record<Exclude<WeaponType, 'katana'>, WeaponPatch>>>>> = {
  // —— 里·鬼剑术 ——
  sm_basic_1: {
    greatsword: { note: '第 1 刀可蓄力（聚怪旋风待 engine 支持）', charge: CHARGE_30(2) },
    shortsword: { note: '剑气三连（固伤剑气数值待确认）', range: null, projectile: SHORTSWORD_QI },
  },
  sm_basic_2: {
    shortsword: { note: '剑气三连', range: null, projectile: SHORTSWORD_QI },
  },
  sm_basic_3: {
    greatsword: { note: '巨剑三段', comboNext: null, frame: { recovery: 18 } },
    shortsword: { note: '剑气三连', range: null, projectile: SHORTSWORD_QI, comboNext: null, frame: { recovery: 18 } },
  },
  sm_basic_4: {
    light: { note: '光剑二刀流第 4 下不浮空', hit: { launchHeight: 0, knockdownTicks: 0 } },
    blunt: { note: '钝器第 4 下硬直大减（※ 霸体破除 200）', hit: { superArmorBreak: 200 } },
  },
  // —— 流心系 ——
  sm_lx_ci: {
    greatsword: { note: '刺 + 追加上斩，各 692%（上斩数值待确认）', frame: { hits: 2 }, hit: { damagePercent: LX_CI_STAB_PERCENT } },
    shortsword: { note: '刺 + 追加上斩（下斩固伤数值待确认）', frame: { hits: 2 }, hit: { damagePercent: LX_CI_STAB_PERCENT } },
    blunt: { note: '钝器眩晕 85% 3s（※ 按 100%）', frame: { hits: 2 }, hit: { damagePercent: LX_CI_STAB_PERCENT, debuffId: 'sm_stun' } },
  },
  sm_lx_yue: {
    blunt: { note: '冲击波范围 141%，冲击波 独立×19.73', range: { reach: Math.round(76 * 1.41), depth: Math.round(60 * 1.41) }, hit: { damageFlat: independentFlat(19.73) } },
  },
  sm_lx_sheng: {
    greatsword: { note: '单段（对浮空敌 ×2.2 待 engine 支持）', frame: { hits: 1 }, hit: { damagePercent: 1856 } },
    shortsword: { note: '单段（对浮空敌 ×2.2 待 engine 支持）', frame: { hits: 1 }, hit: { damagePercent: 1856 } },
    blunt: { note: '单段（对浮空敌 ×2.2 待 engine 支持）', frame: { hits: 1 }, hit: { damagePercent: 1856 } },
  },
  // —— 剑术 ——
  sm_badao: {
    light: { note: '光剑感电', hit: { debuffId: 'sm_electrocuted' } },
  },
  sm_pojun: {
    greatsword: { note: '蓄力锤击（※ 蓄力伤害 +1.5%/tick）', charge: CHARGE_30(1.5) },
    blunt: { note: '蓄力锤击（※ 蓄力伤害 +1.5%/tick）', charge: CHARGE_30(1.5) },
  },
  sm_menglong: {
    light: { note: '光剑感电', hit: { debuffId: 'sm_electrocuted' } },
    shortsword: {
      note: `冲刺 +2 → ${MENGLONG_SHORTSWORD_DASH_HITS} 段突进 + 终结（总 6488%；本体按 7 段均摊只是直接用通用 CombatWorld 时的回退口径，分段伤害由 world.ts phaseSpecForHit 取 811 × ${MENGLONG_SHORTSWORD_DASH_HITS} + 1622）`,
      frame: { hits: MENGLONG_SHORTSWORD_DASH_HITS + 1 },
      hit: { damagePercent: perHit(811 * MENGLONG_SHORTSWORD_DASH_HITS + 1622, MENGLONG_SHORTSWORD_DASH_HITS + 1) },
    },
  },
  sm_jianwu: {
    light: { note: '光剑 24 斩', frame: { hits: 24 } },
    shortsword: { note: '剑气最多 10 次（1326%~1591%，取中值 ※）', frame: { hits: 10 }, hit: { damagePercent: Math.round(((1326 + 1591) / 2) * 10) / 10 } },
    blunt: { note: '一次冲击波 7160%', frame: { hits: 1 }, hit: { damagePercent: 7160 }, range: { reach: 115, depth: 80 } },
  },
  // —— 二觉 ——
  sm_shenkong: {
    light: { note: '光剑感电 1107 / 2s', hit: { debuffId: 'sm_electrocuted' } },
    blunt: { note: '钝器眩晕（※ 3s）', hit: { debuffId: 'sm_stun' } },
    shortsword: { note: '吸怪放大爆炸（※ 范围 +40%）', range: { reach: 154, depth: 126 } },
  },
};

/** 把补丁应用到基础技能，得到武器变体（id = 基础id@<weapon>） */
export function applyWeaponPatch(base: SkillDef, weapon: WeaponType, patch: WeaponPatch): SkillDef {
  const range = patch.range === null ? undefined : patch.range && base.range ? { ...base.range, ...patch.range } : base.range;
  const hit = patch.hit && base.hit ? { ...base.hit, ...patch.hit } : base.hit;
  return {
    ...base,
    id: variantIdOf(base.id, weapon),
    frame: patch.frame ? { ...base.frame, ...patch.frame } : base.frame,
    hit,
    range,
    projectile: patch.projectile ?? base.projectile,
    charge: patch.charge === null ? undefined : patch.charge ?? base.charge,
    comboNext: patch.comboNext === null ? undefined : patch.comboNext ?? base.comboNext,
    source: `${base.source ?? ''}；${WEAPON_NAMES[weapon]}变体：${patch.note}`,
  };
}

export interface WeaponVariantInfo {
  id: string;
  baseId: string;
  weapon: WeaponType;
}

/** 基础技能 → 全部武器变体 */
export function buildSwordmasterVariants(baseSkills: readonly SkillDef[]): SkillDef[] {
  const out: SkillDef[] = [];
  for (const base of baseSkills) {
    const patches = SWORDMASTER_WEAPON_PATCHES[base.id];
    if (!patches) continue;
    for (const [weapon, patch] of Object.entries(patches) as [WeaponType, WeaponPatch][]) {
      if (!patch || weapon === 'katana') continue;
      out.push(applyWeaponPatch(base, weapon, patch));
    }
  }
  return out;
}

/** 该技能在该武器下是否有变体（太刀 = 基础口径，恒为 false） */
export function hasWeaponVariant(baseId: string, weapon: WeaponType): boolean {
  if (weapon === 'katana') return false;
  return SWORDMASTER_WEAPON_PATCHES[baseId]?.[weapon] !== undefined;
}

/** 某武器下实际放入技能栏的 id（有变体取变体，否则取基础） */
export function skillIdForWeapon(baseId: string, weapon: WeaponType): string {
  return hasWeaponVariant(baseId, weapon) ? variantIdOf(baseId, weapon) : baseId;
}

/** 变体信息（非变体返回 undefined） */
export function weaponVariantInfoOf(skillId: string): WeaponVariantInfo | undefined {
  const baseId = baseSkillIdOf(skillId);
  if (baseId === skillId) return undefined;
  const weapon = skillId.slice(baseId.length + 1) as WeaponType;
  return { id: skillId, baseId, weapon };
}
