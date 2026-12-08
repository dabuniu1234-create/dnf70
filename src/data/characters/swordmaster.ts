/**
 * 剑魂 → 剑圣 → 剑神 · 角色数据（替换 characters/index.ts 里的 stub 条目；id 不改）。
 *
 * 数值依据：docs/design/70/characters/swordmaster.md（技能 / 被动）；面板与成长走 src/sim/stats（docs/api/stats.md）：
 *   · 1 级 = baseStats（成长种子；hp / mp 是「体力 / 精神加成前的基础值」，口径见 formulas-impl.md §5）
 *   · 70 级毕业 = src/data/panels.ts GRADUATION_TEMPLATES / GRADUATION_STATS.swordmaster（本文件不另写一套 HP）
 * 技能行为（SkillDef、武器变体、技能页、被动结算、战斗世界）在 src/sim/skills/swordmaster/。
 * 接入方式：characters/index.ts 的 swordmaster 条目改为 `{ ...SWORDMASTER }`，并把 CharacterDef.stub 放宽为 boolean（由队长统一改）。
 *
 * 本目录是纯数据：不得 import phaser，也不得访问浏览器 API（有测试守护）。
 */

import type { CharacterBaseStats, CharacterDef } from './index';
import {
  DEFAULT_WEAPON,
  SWORDMASTER_ACTIVE_SKILL_IDS,
  SWORDMASTER_LOADOUTS,
  SWORDMASTER_PASSIVES,
  presetPassiveLevels,
  type SkillLoadout,
  type SwordmasterPassiveDef,
  type SwordmasterPassiveId,
  type WeaponType,
} from '../../sim/skills/swordmaster';

/** 一期不实现（P2）、只保留数据的技能 */
export interface ReservedSkill {
  id: string;
  name: string;
  phase: 'P2';
  kind: 'passive' | 'active';
  cooldownSeconds?: number;
  mp?: number;
  note: string;
  source: string;
}

export interface SwordmasterDef extends Omit<CharacterDef, 'stub'> {
  stub: false;
  /** 默认武器（技能表基础口径） */
  defaultWeapon: WeaponType;
  passives: readonly SwordmasterPassiveDef[];
  passiveLevels: Record<SwordmasterPassiveId, number>;
  loadouts: readonly SkillLoadout[];
  reservedSkills: readonly ReservedSkill[];
}

/**
 * 1 级成长种子（与注册表既有占位相同；stats/growth.ts 以它为 1 级端点、以 formulas §7 模板为 70 级端点线性插值）。
 * hp / mp 按 formulas-impl.md §5 口径 = 体力 / 精神加成前的基础值：1 级总 HP = 1050 + 60×25 = 2550。
 */
export const SWORDMASTER_SEED: CharacterBaseStats = { hp: 1050, mp: 420, strength: 70, intellect: 40, vitality: 60, spirit: 45 };

/** P2 技能（一期不实现，数据保留；数值 ※ 待确认） */
export const SWORDMASTER_RESERVED_SKILLS: readonly ReservedSkill[] = [
  { id: 'sm_fanzhuan', name: '逆转反击', phase: 'P2', kind: 'active', cooldownSeconds: 5, mp: 20, note: '※ 满级 500%；背后受击反击', source: '常识（待确认）' },
  { id: 'sm_liantu', name: '连突刺', phase: 'P2', kind: 'active', cooldownSeconds: 3, mp: 20, note: '※ 满级 3×180%', source: '常识（待确认）' },
];

/** 角色条目（与 characters/index.ts 的 CharacterDef 同形，stub = false） */
export const SWORDMASTER: SwordmasterDef = {
  id: 'swordmaster',
  name: '剑魂',
  title: '鬼剑士（剑魂）',
  awakening1Name: '剑圣',
  awakening2Name: '剑神',
  weapons: ['光剑', '短剑', '太刀', '巨剑', '钝器'],
  armorType: '轻甲',
  greybox: { body: 0x9ad7ff, dark: 0x3d6f94, accent: 0xd4b46a },
  baseStats: SWORDMASTER_SEED,
  skillIds: [...SWORDMASTER_ACTIVE_SKILL_IDS, ...SWORDMASTER_PASSIVES.map((passive) => passive.id)],
  stub: false,
  notes: '二觉完全体（2026-12-08 重构）：19 个主动 SkillDef（普攻链 4 式 + 上挑 / 三段斩 / 裂波斩 / 拔刀斩 / 幻影剑舞 / 大拔刀 / 猛龙 / 破军升龙击 / 斩龙击 / 暴风式 / 破空斩 / 流星落 / 万剑归宗 / 鬼斩 / 银光落刃 = 技能页 15 个，另后跳 / 后跳斩 / 格挡不在页）+ 9 个被动；流心系列已删除；破极兵刃 / 刀魂之卡赞改为常驻（出生自动施加、到期自动续，不在技能页）。百分比按重构规格 §2 以「一套技能 = Boss 40% 血」重算；MP 与帧数据为 ※ 设计值。面板 / 成长走 src/sim/stats（70 级 = GRADUATION_STATS.swordmaster），技能行为见 src/sim/skills/swordmaster/。',
  defaultWeapon: DEFAULT_WEAPON,
  passives: SWORDMASTER_PASSIVES,
  passiveLevels: presetPassiveLevels(),
  loadouts: SWORDMASTER_LOADOUTS,
  reservedSkills: SWORDMASTER_RESERVED_SKILLS,
};
