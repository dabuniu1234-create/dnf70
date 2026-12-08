/**
 * 剑魂（剑神）技能表 · 注册表桥接。
 *
 * 技能定义（含武器变体、技能页、被动、buff）按技能拆分在 src/sim/skills/swordmaster/（纯规则层）；
 * 这里只做再导出，让 src/data/skills/index.ts 的 ALL_SKILLS 保持 `SWORDMASTER_SKILLS` 一个入口不变。
 * 原 stub（训练场骨架）已由 t6 按 docs/design/70/characters/swordmaster.md 替换；既有 id（sm_basic_1 / sm_uppercut / sm_triple /
 * sm_badao / sm_jianwu / sm_dabadao）保持不变。2026-12-08 重构：流心系列（sm_liuxin / sm_lx_*）已删除，
 * 破极兵刃 / 刀魂之卡赞 改为常驻（出生自动施加、到期自动续，不在技能页），数值按 swordmaster-rebalance-spec.md §2 重算。
 */

export {
  SWORDMASTER_ACTIVE_SKILL_IDS,
  SWORDMASTER_BASE_SKILLS,
  SWORDMASTER_BASIC,
  SWORDMASTER_BASIC_CHAIN,
  SWORDMASTER_LOADOUTS,
  SWORDMASTER_SKILL_IDS,
  SWORDMASTER_SKILLS,
  SWORDMASTER_SLOTS,
  SWORDMASTER_VARIANTS,
  buildSwordmasterSlots,
  getSwordmasterSkill,
} from '../../sim/skills/swordmaster';
