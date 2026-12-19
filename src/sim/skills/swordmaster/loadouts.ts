/**
 * 剑魂技能页（loadout）· 默认键位。
 *
 * main-design §3.2：X 普攻，A S D F G H 快捷栏 1，Q W E R T Y 快捷栏 2，Z 指令槽。
 * 2026-12-08 重构规格 §6：删除流心后 15 个主动技能分两页，每页 [普攻, A S D F G H, Q W E R T Y, Z]：
 *   页 1「基础」：普攻 / 上挑 / 三段斩 / 裂波斩 / 拔刀斩 / 幻影剑舞 / 大拔刀 / 猛龙
 *   页 2「觉醒」：破军升龙击 / 斩龙击 / 暴风式 / 破空斩 / 流星落 / 万剑归宗 / 鬼斩 / 银光落刃
 * 不在技能页的 SkillDef：后跳（经后跳键 / 格挡槽触发，视表现层）、格挡、后跳斩（后跳取消窗内按攻击）、
 * 破极兵刃 / 刀魂之卡赞（规格 §4 常驻：出生自动施加、到期自动续）。
 * 换页 / 换武器时用 buildSwordmasterSlots(页, 武器) 取实际技能 id（武器变体自动替换）。
 */

import { SLOT_COUNT, type SkillSlots } from '../../combat/skills';
import { DEFAULT_WEAPON, SM, type WeaponType } from './common';
import { skillIdForWeapon } from './weapons';

export interface SkillLoadout {
  id: string;
  name: string;
  /** [普攻, A, S, D, F, G, H, Q, W, E, R, T, Y, Z] */
  slots: SkillSlots;
}

export const SWORDMASTER_DEFAULT_LOADOUT_ID = 'sm_loadout_basic';
export const SWORDMASTER_AWAKEN_LOADOUT_ID = 'sm_loadout_awaken';

/** 按 [普攻, A S D F G H, Q W E R T Y, Z] 顺序放技能，余下补空到 SLOT_COUNT */
function page(...rest: readonly (string | null)[]): SkillSlots {
  return [SM.basic1, ...rest, ...new Array<string | null>(SLOT_COUNT - 1 - rest.length).fill(null)];
}

export const SWORDMASTER_LOADOUTS: readonly SkillLoadout[] = [
  {
    id: SWORDMASTER_DEFAULT_LOADOUT_ID,
    name: '基础页',
    // X普攻 / A上挑 / S五段 / D破军 / F拔刀 / G瞬斩 / H幻影剑舞 / Q猛龙 / W流星落 / E破空斩 / R斩龙 / T暴风式 / Y万剑归宗 / Ctrl大拔刀
    slots: page(
      SM.uppercut,
      SM.triple,
      SM.pojun,
      SM.badao,
      SM.shunzhan,
      SM.jianwu,
      SM.menglong,
      SM.liuxing,
      SM.shenkong,
      SM.zhanlong,
      SM.baofeng,
      SM.wanjian,
      SM.dabadao,
    ),
  },
  {
    id: SWORDMASTER_AWAKEN_LOADOUT_ID,
    name: '觉醒页',
    // 裂波斩 / 鬼斩 / 银光落刃 + 高阶主力复放，保证两页覆盖全部 16 个主动技能
    slots: page(
      SM.wave,
      SM.ghostslash,
      SM.silver,
      SM.badao,
      SM.shunzhan,
      SM.jianwu,
      SM.menglong,
      SM.liuxing,
      SM.shenkong,
      SM.zhanlong,
      SM.baofeng,
      SM.wanjian,
      SM.dabadao,
    ),
  },
];

/** 不在任何技能页、但保留在注册表里的主动 / buff 型 SkillDef（见文件头注释） */
export const SWORDMASTER_OFF_PAGE_SKILL_IDS: readonly string[] = [SM.backstep, SM.backstepSlash, SM.block, SM.poji, SM.kazan];

/** 某页在某武器下的实际技能 id（有武器变体则替换为 `id@weapon`） */
export function buildSwordmasterSlots(loadoutId: string = SWORDMASTER_DEFAULT_LOADOUT_ID, weapon: WeaponType = DEFAULT_WEAPON): SkillSlots {
  const loadout = getSwordmasterLoadout(loadoutId);
  return loadout.slots.map((id) => (id === null ? null : skillIdForWeapon(id, weapon)));
}

export function getSwordmasterLoadout(loadoutId: string): SkillLoadout {
  return SWORDMASTER_LOADOUTS.find((loadout) => loadout.id === loadoutId) ?? SWORDMASTER_LOADOUTS[0]!;
}

/** 下一页 id（循环），给换页键用 */
export function nextSwordmasterLoadoutId(currentId: string): string {
  const index = SWORDMASTER_LOADOUTS.findIndex((loadout) => loadout.id === currentId);
  return SWORDMASTER_LOADOUTS[(index + 1) % SWORDMASTER_LOADOUTS.length]!.id;
}

/** 全部技能页里出现过的主动技能 id（去重） */
export function swordmasterLoadoutSkillIds(): string[] {
  const out = new Set<string>();
  for (const loadout of SWORDMASTER_LOADOUTS) for (const id of loadout.slots) if (id !== null) out.add(id);
  return [...out];
}
