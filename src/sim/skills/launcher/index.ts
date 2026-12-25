/**
 * 枪炮师（狂暴者 → 毁灭者）技能规则层 · 统一出口。
 */

export {
  createLauncherWorld,
  LauncherCombatWorld,
  type LauncherWorldOptions,
} from './world';
export { createLauncherDamage, launcherConditionalDamagePct } from './damage';
export {
  createLauncherProfile,
  hasMiracleVision,
  launcherBaseSkillId,
  launcherDynamicLayer,
  launcherPanelOf,
  launcherSpeedBonusPct,
  type LauncherAntiTankShell,
  type LauncherFxEvent,
  type LauncherProfile,
  type LauncherPulseZone,
  type LauncherZoneMode,
} from './profile';
export {
  LAUNCHER_OFF_PAGE_SKILL_IDS,
  LAUNCHER_SLOTS,
  LAUNCHER_BASIC,
  LAUNCHER_NUMBERS,
  LN,
  LN_BUFF,
} from '../../../data/characters/launcher';
