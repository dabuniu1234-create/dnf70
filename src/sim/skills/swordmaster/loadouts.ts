/**
 * 剑魂技能页（loadout）· 默认键位。
 *
 * main-design §3：X 普攻，Z / A / S / D / F / G 六格技能栏（一觉 / 二觉放 F / G）。
 * 剑魂二觉全技能有 24 个主动，六格放不下，所以按「页」分组：每页 7 格 = [普攻, Z, A, S, D, F, G]，
 * 全部主动技能至少在一页出现（测试守护）。默认页 = 基础页（训练场 TRAINING_HERO.slots 用的就是它）。
 * 换页 / 换武器时用 buildSwordmasterSlots(页, 武器) 取实际技能 id（武器变体自动替换）。
 */

import type { SkillSlots } from '../../combat/skills';
import { DEFAULT_WEAPON, SM, type WeaponType } from './common';
import { skillIdForWeapon } from './weapons';

export interface SkillLoadout {
  id: string;
  name: string;
  /** [普攻, Z, A, S, D, F, G] */
  slots: SkillSlots;
}

export const SWORDMASTER_DEFAULT_LOADOUT_ID = 'sm_loadout_basic';

export const SWORDMASTER_LOADOUTS: readonly SkillLoadout[] = [
  {
    id: SWORDMASTER_DEFAULT_LOADOUT_ID,
    name: '基础页',
    slots: [SM.basic1, SM.uppercut, SM.triple, SM.lxCi, SM.badao, SM.jianwu, SM.dabadao],
  },
  {
    id: 'sm_loadout_awaken',
    name: '觉醒页',
    slots: [SM.basic1, SM.liuxin, SM.lxKuang, SM.pojun, SM.menglong, SM.baofeng, SM.wanjian],
  },
  {
    id: 'sm_loadout_second',
    name: '二觉页',
    slots: [SM.basic1, SM.lxSheng, SM.lxYue, SM.zhanlong, SM.poji, SM.shenkong, SM.liuxing],
  },
  {
    id: 'sm_loadout_common',
    name: '共通页',
    slots: [SM.basic1, SM.backstep, SM.silver, SM.ghostslash, SM.wave, SM.kazan, SM.block],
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
