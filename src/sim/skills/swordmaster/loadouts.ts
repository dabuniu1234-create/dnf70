/**
 * 剑魂技能页（loadout）· 默认键位。
 *
 * main-design §3.2：X 普攻，A S D F G H 快捷栏 1，Q W E R T Y 快捷栏 2，Z 指令槽。
 * 剑魂二觉全技能有 24 个主动，一页放不下，所以按「页」分组：每页 14 格 = [普攻, A, S, D, F, G, H, Q, W, E, R, T, Y, Z]，
 * 原先第 1–6 格的技能位置不变；7–13 格（Q..Y、Z）暂留空，待角色文档给出默认键位后填入。
 * 全部主动技能至少在一页出现（测试守护）。默认页 = 基础页（训练场 TRAINING_HERO.slots 用的就是它）。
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
export const SWORDMASTER_COMBO_LOADOUT_ID = 'sm_loadout_combo';

/** 旧 7 格页（[普攻, …6 格]）补空到 SLOT_COUNT */
function page(...rest: readonly (string | null)[]): SkillSlots {
  return [SM.basic1, ...rest, ...new Array<string | null>(SLOT_COUNT - 1 - rest.length).fill(null)];
}

export const SWORDMASTER_LOADOUTS: readonly SkillLoadout[] = [
  {
    id: SWORDMASTER_DEFAULT_LOADOUT_ID,
    name: '基础页',
    slots: page(SM.uppercut, SM.triple, SM.lxCi, SM.badao, SM.jianwu, SM.dabadao),
  },
  {
    id: 'sm_loadout_awaken',
    name: '觉醒页',
    slots: page(SM.liuxin, SM.lxKuang, SM.pojun, SM.menglong, SM.baofeng, SM.wanjian),
  },
  {
    id: 'sm_loadout_second',
    name: '二觉页',
    slots: page(SM.lxSheng, SM.lxYue, SM.zhanlong, SM.poji, SM.shenkong, SM.liuxing),
  },
  {
    id: 'sm_loadout_common',
    name: '共通页',
    slots: page(SM.backstep, SM.silver, SM.ghostslash, SM.wave, SM.kazan, SM.block),
  },
  {
    id: SWORDMASTER_COMBO_LOADOUT_ID,
    name: '连招全览页',
    slots: page(
      SM.uppercut,
      SM.triple,
      SM.pojun,
      SM.badao,
      SM.jianwu,
      SM.dabadao,
      SM.poji,
      SM.menglong,
      SM.lxCi,
      SM.baofeng,
      SM.shenkong,
      SM.liuxing,
      SM.wanjian,
    ),
  },
];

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
