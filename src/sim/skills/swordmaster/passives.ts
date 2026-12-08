/**
 * 剑魂 / 剑神被动表（swordmaster.md §2 / §3）。
 *
 * 一期预设（§5）：P0 按满级开放、P1 开放、P2 不开放；SP 一期不计。
 * 被动分三类接入：
 *   · 属性（applySwordmasterPassives）：物理暴击、武器奥义
 *   · 纯规则助手（场景 / 规则层调用）：受身蹲伏、疾影手
 *   · 修改器 / 伤害函数（rules.ts）：斩铁式、极限境界
 * implemented=false 的条目保留数据与缺口说明，等 engine 补钩子。
 */

import type { CombatEntity } from '../../core/entity';
import { SM, independentFlat, type WeaponType } from './common';
import { ZHANTIE_DEFENSE_SHRED_PER_STACK, ZHANTIE_MAX_STACKS } from './buffs';
import { SWORDMASTER_MASTERY_PRESET_LEVEL, SWORDMASTER_WEAPONS, weaponMasteryAtkPct } from './weapons';

export type SwordmasterPassiveId =
  | 'sm_physcrit'
  | 'sm_crouch'
  | 'sm_aircombo'
  | 'sm_quickhand'
  | 'sm_mastery'
  | 'sm_autoblock'
  | 'sm_zhantie'
  | 'sm_jixian'
  | 'sm_shenying';

export type PassiveKind = 'common' | 'class' | 'awakening1' | 'awakening2';
export type PassivePhase = 'P0' | 'P1' | 'P2';

export interface SwordmasterPassiveDef {
  id: SwordmasterPassiveId;
  name: string;
  kind: PassiveKind;
  phase: PassivePhase;
  maxLevel: number;
  contractLevel?: number;
  spPerLevel?: number;
  /** 一期预设等级（§5） */
  presetLevel: number;
  /** true = 一期已接入属性 / 修改器 / 规则助手 */
  implemented: boolean;
  effect: string;
  source: string;
  /** 未接入原因 / 缺口 */
  gap?: string;
}

export const SWORDMASTER_PASSIVES: readonly SwordmasterPassiveDef[] = [
  {
    id: 'sm_physcrit',
    name: '物理暴击',
    kind: 'common',
    phase: 'P0',
    maxLevel: 10,
    spPerLevel: 20,
    presetLevel: 10,
    implemented: true,
    effect: '每级 +1% 物理暴击',
    source: '常识（文档 cb_physcrit）',
  },
  {
    id: 'sm_crouch',
    name: '受身蹲伏',
    kind: 'common',
    phase: 'P0',
    maxLevel: 1,
    spPerLevel: 10,
    presetLevel: 1,
    implemented: true,
    effect: '倒地时按受身键立即起身并获得起身无敌（tryQuickGetup）',
    source: '常识（文档 cb_crouch）；场景需把 Space（recover）转给 tryQuickGetup',
  },
  {
    id: 'sm_aircombo',
    name: '空中连斩',
    kind: 'common',
    phase: 'P1',
    maxLevel: 1,
    spPerLevel: 50,
    presetLevel: 1,
    implemented: false,
    effect: '空中可再攻击 1 次',
    source: '常识（文档 cb_aircombo）',
    gap: '引擎 tryCast 不计空中攻击次数；当前普攻 airOk 可无限空中攻击',
  },
  {
    id: 'sm_quickhand',
    name: '疾影手',
    kind: 'class',
    phase: 'P1',
    maxLevel: 1,
    presetLevel: 1,
    implemented: true,
    effect: '武器切换时间 −50%；切换不同种类武器获得 5s Buff：攻击 +10%（无视有效）、暴击率 +10%',
    source: 'S01（高）；buff sm_quickhand，切换判定见 quickhandProcOnSwitch',
  },
  {
    id: 'sm_mastery',
    name: '武器奥义',
    kind: 'class',
    phase: 'P0',
    maxLevel: 10,
    contractLevel: 20,
    spPerLevel: 20,
    presetLevel: 10,
    implemented: true,
    effect: '二觉版：所有武器精通等级 +2',
    source: 'S01（高）；单系精通数值待确认（※ 每级物攻 +1%）',
  },
  {
    id: 'sm_autoblock',
    name: '自动格挡',
    kind: 'class',
    phase: 'P1',
    maxLevel: 10,
    spPerLevel: 20,
    presetLevel: 10,
    implemented: false,
    effect: '※ 概率 30%~80% 自动格挡',
    source: 'S32 提及（待确认）',
    gap: '需要受击前判定钩子（当前只有命中后事件 combat:hit）',
  },
  {
    id: 'sm_zhantie',
    name: '极·鬼剑术（斩铁式）',
    kind: 'awakening1',
    phase: 'P0',
    maxLevel: 13,
    contractLevel: 15,
    spPerLevel: 45,
    presetLevel: 13,
    implemented: true,
    effect: '暴击时减防 3377，10s，叠 10 次（LV13）',
    source: 'S01/S04（高）；减防由 rules.ts 伤害函数按层数结算',
  },
  {
    id: 'sm_jixian',
    name: '极限境界（极·神剑术）',
    kind: 'awakening2',
    phase: 'P0',
    maxLevel: 4,
    contractLevel: 6,
    spPerLevel: 80,
    presetLevel: 4,
    implemented: true,
    effect: '后跳斩剑气 独立×6.5；猛龙旋风 ×1.29；破军暴风式 ×1.48；剑舞影子 ×4.22（2026-12-08 重构按 §1 系数等比缩放，文档原值 ×3.89 / ×7.01 / ×32.96 见 JIXIAN_EXTRA_FLAT_DOC）',
    source: 'S01/S32（高）；固伤追加见 jixianExtraFlat，「增加基本攻击与技能攻击力」无数值 TODO（「流心霸体」项随流心系列删除）',
  },
  {
    id: 'sm_shenying',
    name: '神影手',
    kind: 'awakening2',
    phase: 'P2',
    maxLevel: 1,
    presetLevel: 0,
    implemented: false,
    effect: '切换武器时前方冲击波并获得【疾影手】Buff',
    source: 'S32（中）',
    gap: 'P2 一期不实现（数据保留）',
  },
];

export type PassiveLevels = Readonly<Partial<Record<SwordmasterPassiveId, number>>>;

/** 一期预设被动等级（§5：P0 满级、P1 开放、P2 不开放） */
export function presetPassiveLevels(): Record<SwordmasterPassiveId, number> {
  const out = {} as Record<SwordmasterPassiveId, number>;
  for (const passive of SWORDMASTER_PASSIVES) out[passive.id] = passive.presetLevel;
  return out;
}

export function passiveLevel(levels: PassiveLevels, id: SwordmasterPassiveId): number {
  return Math.max(0, levels[id] ?? 0);
}

/** 物理暴击被动：每级 +1% */
export function physicalCritBonus(levels: PassiveLevels): number {
  return passiveLevel(levels, 'sm_physcrit') * 0.01;
}

/** 武器精通等级 = 预设 + 武器奥义加级 */
export function masteryLevelFor(levels: PassiveLevels): number {
  return SWORDMASTER_MASTERY_PRESET_LEVEL + (passiveLevel(levels, 'sm_mastery') > 0 ? 2 : 0);
}

/** 武器精通（含武器奥义）带来的物攻 % */
export function masteryAtkPctFor(levels: PassiveLevels, weapon: WeaponType): number {
  return weaponMasteryAtkPct(weapon, masteryLevelFor(levels));
}

/** 把被动接到面板：物理暴击 + 武器精通物攻（返回新对象，不改入参） */
export function applySwordmasterPassives<T extends { critChance: number; physicalAtk: number }>(
  stats: T,
  levels: PassiveLevels,
  weapon: WeaponType = 'katana',
): T {
  const critChance = Math.max(0, Math.min(1, stats.critChance + physicalCritBonus(levels)));
  const physicalAtk = Math.round(stats.physicalAtk * (1 + masteryAtkPctFor(levels, weapon) / 100));
  return { ...stats, critChance, physicalAtk };
}

/** 受身蹲伏：倒地时立即起身（下一 tick 由引擎起身并给起身无敌）。返回是否生效。 */
export function tryQuickGetup(entity: CombatEntity, levels: PassiveLevels): boolean {
  if (passiveLevel(levels, 'sm_crouch') <= 0) return false;
  if (entity.state !== 'down' || entity.knockdownTicks <= 0) return false;
  entity.knockdownTicks = 1;
  return true;
}

/** 疾影手：切换到不同种类的武器时触发 5s Buff（同种 / 首次持武器不触发） */
export function quickhandProcOnSwitch(previous: WeaponType | undefined, next: WeaponType, levels: PassiveLevels): boolean {
  if (passiveLevel(levels, 'sm_quickhand') <= 0) return false;
  return previous !== undefined && previous !== next;
}

/** 斩铁式：当前层数对应的减防总量 */
export function zhantieDefenseShred(stacks: number, levels: PassiveLevels): number {
  if (passiveLevel(levels, 'sm_zhantie') <= 0) return 0;
  return Math.min(ZHANTIE_MAX_STACKS, Math.max(0, stacks)) * ZHANTIE_DEFENSE_SHRED_PER_STACK;
}

/**
 * 极限境界追加固伤（独立攻击倍率，总量；均摊到每段）。
 * 文档原值 LV4：后跳斩 独立×6.5、猛龙旋风 ×3.89、破军暴风式 ×7.01、剑舞影子 ×32.96；LV6（契约）×7.5 / ×4.39 / ×7.91 / ×37.78。
 * 2026-12-08 重构规格：缩放方法要求「固伤同步等比缩放」，且 §1 的实测 / 目标% 含本项固伤，所以三个页内技能按各自系数等比缩放
 * （猛龙 ×0.331、破军 ×0.211、剑舞 ×0.128，四舍五入到 0.01）；后跳斩不在 §1 表内、不在技能页，保留文档原值。
 */
type JixianFlatTable = Readonly<Record<string, number>>;
export const JIXIAN_EXTRA_FLAT_BY_LEVEL: Readonly<Record<4 | 6, JixianFlatTable>> = {
  4: { [SM.backstepSlash]: 6.5, [SM.menglong]: 1.29, [SM.pojun]: 1.48, [SM.jianwu]: 4.22 },
  6: { [SM.backstepSlash]: 7.5, [SM.menglong]: 1.45, [SM.pojun]: 1.67, [SM.jianwu]: 4.84 },
};
/** 文档原值（未缩放，供对照 / 后续校准） */
export const JIXIAN_EXTRA_FLAT_DOC: Readonly<Record<4 | 6, JixianFlatTable>> = {
  4: { [SM.backstepSlash]: 6.5, [SM.menglong]: 3.89, [SM.pojun]: 7.01, [SM.jianwu]: 32.96 },
  6: { [SM.backstepSlash]: 7.5, [SM.menglong]: 4.39, [SM.pojun]: 7.91, [SM.jianwu]: 37.78 },
};

/** 极限境界追加固伤（独立倍率 k，总量；按段均摊由 world.ts 处理，基准 = k × 1000 见 common.independentFlat） */
export function jixianExtraFlat(baseSkillId: string, levels: PassiveLevels): number {
  const level = passiveLevel(levels, 'sm_jixian');
  if (level <= 0) return 0;
  const table = JIXIAN_EXTRA_FLAT_BY_LEVEL[level >= 6 ? 6 : 4];
  return table[baseSkillId] ?? 0;
}

/** 极限境界追加固伤的引擎基准（k × 1000，写入 HitSpec.damageFlat） */
export function jixianExtraFlatBase(baseSkillId: string, levels: PassiveLevels): number {
  return independentFlat(jixianExtraFlat(baseSkillId, levels));
}

/** 全部被动 id（存档 / 技能面板用） */
export const SWORDMASTER_PASSIVE_IDS: readonly SwordmasterPassiveId[] = SWORDMASTER_PASSIVES.map((passive) => passive.id);

/** 武器名（给技能面板展示用） */
export const WEAPON_LABELS: readonly string[] = Object.values(SWORDMASTER_WEAPONS).map((weapon) => weapon.name);
