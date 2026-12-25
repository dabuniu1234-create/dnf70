/**
 * buff / debuff 表 · 数据表。
 *
 * 数值来自 docs/design/70/characters/swordmaster.md（破极兵刃 S01 高；太刀出血 ※）；时长 / 跳伤间隔按 60Hz tick。
 */

import type { BuffDef } from '../sim/core/buffs';
import { SWORDMASTER_BUFFS } from '../sim/skills/swordmaster/buffs';
import { BERSERKER_BUFFS } from './characters/berserker';
import { ASURA_BUFFS } from './characters/asura';
import { SOUL_BENDER_BUFFS } from './characters/soul-bender';
import { GHOSTBLADE_BUFFS } from './characters/ghostblade';
import { LAUNCHER_BUFFS } from './characters/launcher';
import { ELEMENTALIST_BUFFS } from './characters/elementalist';
import { BASE_PROFESSION_BUFFS } from './skills/base';
import { WEAPON_STATUS_BUFFS } from '../sim/combat/weapon-effects';

export const BUFFS: readonly BuffDef[] = [
  ...SWORDMASTER_BUFFS, // 剑魂专属 buff（斩铁式 / 眩晕 / 感电 / 卡赞 / 格挡 / 疾影手），t6
  ...BERSERKER_BUFFS,
  ...ASURA_BUFFS,
  ...SOUL_BENDER_BUFFS,
  ...GHOSTBLADE_BUFFS,
  ...LAUNCHER_BUFFS,
  ...ELEMENTALIST_BUFFS,
  ...BASE_PROFESSION_BUFFS,
  ...WEAPON_STATUS_BUFFS,
  {
    id: 'sm_poji',
    name: '破极兵刃',
    durationTicks: 120 * 60,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { atkAdd: 252, critAdd: 15 },
    source: 'S01 破极兵刃 LV20 物攻 +252 / 暴击 +15% / 持续 120s（进图自动施加并自动续，见 swordmaster/world.ts）',
  },
  {
    id: 'sm_bleed',
    name: '出血',
    durationTicks: 180,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 30,
    dotDamage: 1106,
    source: 'S01 太刀出血 6637 / 3s（※6 跳）',
  },
];

export const BUFF_REGISTRY: ReadonlyMap<string, BuffDef> = new Map(BUFFS.map((buff) => [buff.id, buff] as const));

export function getBuff(id: string): BuffDef | undefined {
  return BUFF_REGISTRY.get(id);
}