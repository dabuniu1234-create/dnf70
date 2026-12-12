/**
 * 统一武器基础面板曲线与毕业基准守护（2026-12-12 重构：同品类每 +5 级基础面板复利 +5%）。
 *
 * 1. 同品类（同武器类型 + 同品级）每提高 5 级，物攻 / 魔攻 / 独立 / 主属性严格按 ×1.05 复利增长（50 级 = 100%，55 级 = 105%，60 级 = 110.25%，65 级 = 115.76%，70 级 = 121.55%）；
 * 2. 65 级白板紫武器（0.86 × 1.05³ ≈ 0.9956）严格不反超 50 级 SS（无影剑 / 光炎剑等），增幅 +25 的无影剑 / 魔剑全面碾压 65 级白板装备；
 * 3. 同类型随等级与品级严格递增（60 蓝 < 55 紫 < 60 紫 < 65 紫 < 65 粉 < 65 SS）；
 * 4. 剑神 GRADUATION_BLOCKS / GRADUATION_STATS 与 §7 平衡线对齐（一套 = Boss 40% 血），且 65 级毕业处方保持完整。
 */

import { describe, expect, it } from 'vitest';
import { computePanel } from '../../sim/stats/panel';
import type { ItemDef } from '../../sim/equipment/types';
import { ALL_ITEMS, EQUIPMENT_REGISTRY, LOADOUT_PRESETS, heroStatsFor, loadoutResultOf } from './index';
import {
  WEAPON_CODEX,
  CODEX_WEAPON_ITEMS,
} from './codex';
import {
  WEAPON_LEVEL_STEP_RATE,
  WEAPON_RARITY_SCALE,
  standardWeaponStats,
  weaponLevelScale,
  type SlayerWeaponType,
} from './weapon-curve';
import { GRADUATION_BLOCKS, GRADUATION_LOADOUT, GRADUATION_LOADOUT_SPEC, GRADUATION_STATS, GRADUATION_TEMPLATES, buildGraduationBlock } from '../panels';
import type { LegacyCharacterId as CharacterId } from '../characters';

const CHARACTERS: readonly CharacterId[] = ['swordmaster', 'berserker', 'asura'];
const PINK65: Readonly<Record<SlayerWeaponType, string>> = { 光剑: 'wp_hanguang', 太刀: 'wp_xuewu', 巨剑: 'wp_lieyue', 钝器: 'wp_zhendi', 短剑: 'wp_youying' };
const PURPLE65: Readonly<Record<SlayerWeaponType, string>> = { 光剑: 'wp_purple65_lightsaber', 太刀: 'wp_purple65_katana', 巨剑: 'wp_purple65_greatsword', 钝器: 'wp_purple65_club', 短剑: 'wp_purple65_shortsword' };
const WEAPON_TYPES: readonly SlayerWeaponType[] = ['光剑', '太刀', '巨剑', '短剑', '钝器'];

const def = (id: string): ItemDef => {
  const item = EQUIPMENT_REGISTRY.items.get(id);
  if (!item) throw new Error(`注册表没有 ${id}`);
  return item;
};

describe('统一武器等级与品级面板曲线（同品类每 +5 级复利 +5%）', () => {
  it('weaponLevelScale：50 = 1.00，55 = 1.05，60 = 1.05²，65 = 1.05³，70 = 1.05⁴', () => {
    expect(WEAPON_LEVEL_STEP_RATE).toBe(0.05);
    expect(weaponLevelScale(50)).toBeCloseTo(1, 12);
    expect(weaponLevelScale(55)).toBeCloseTo(1.05, 12);
    expect(weaponLevelScale(60)).toBeCloseTo(1.05 ** 2, 12);
    expect(weaponLevelScale(65)).toBeCloseTo(1.05 ** 3, 12);
    expect(weaponLevelScale(70)).toBeCloseTo(1.05 ** 4, 12);
  });

  it('全部 72 把图鉴武器（codex.ts）与核心武器（weapons.ts / epic65.ts）严格遵循同品类每 +5 级 ×1.05 曲线', () => {
    for (const entry of WEAPON_CODEX) {
      const std = standardWeaponStats(entry.type, entry.rarity, entry.level);
      expect(entry.physicalAtk, `${entry.id} 物攻`).toBe(std.weaponPhys);
      expect(entry.magicalAtk, `${entry.id} 魔攻`).toBe(std.weaponMag);
      expect(entry.independentAtk, `${entry.id} 独立`).toBe(std.independent);
    }
    for (const item of CODEX_WEAPON_ITEMS) {
      const std = standardWeaponStats(item.weaponType as SlayerWeaponType, item.rarity, item.level);
      expect(item.layer.weaponPhys, `${item.id} layer 物攻`).toBe(std.weaponPhys);
      expect(item.layer.weaponMag, `${item.id} layer 魔攻`).toBe(std.weaponMag);
    }
    // 抽检：50 SS 无影剑 → 55 SS 雷鸣剑（同为 SS 短剑，+5 级精准 +5%）
    const wuying = def('ss_wuying');
    const leiming = def('ss_leiming');
    expect(leiming.layer.weaponMag! / wuying.layer.weaponMag!).toBeCloseTo(1.05, 2);
    expect(leiming.layer.independent! / wuying.layer.independent!).toBeCloseTo(1.05, 2);
    // 抽检：50 SS 光炎剑 → 65 SS 千年之光（同为 SS 光剑，+15 级精准 ×1.05³）
    const guangyan = def('ss_guangyan');
    const qiannian = def('ss_qiannian');
    expect(qiannian.layer.weaponPhys! / guangyan.layer.weaponPhys!).toBeCloseTo(1.05 ** 3, 2);
    expect(qiannian.layer.str! / guangyan.layer.str!).toBeCloseTo(1.05 ** 3, 1);
  });

  it('65 级白板紫武器绝不反超 50 级 SS（无影剑 / 光炎剑），力量与独立不再畸形膨胀', () => {
    // 品级 × 等级系数校验：65 紫 = 0.86 × 1.05³ ≈ 0.9956 < 50 SS = 1.000
    expect(WEAPON_RARITY_SCALE.purple * weaponLevelScale(65)).toBeLessThan(WEAPON_RARITY_SCALE.ss * weaponLevelScale(50));

    const wuying = def('ss_wuying');
    const purple65Short = def('wp_purple65_shortsword');
    expect(purple65Short.layer.weaponMag!).toBeLessThanOrEqual(wuying.layer.weaponMag!);
    expect(purple65Short.layer.independent!).toBeLessThanOrEqual(wuying.layer.independent!);
    expect(purple65Short.layer.int!).toBeLessThanOrEqual(wuying.layer.int!);

    const guangyan = def('ss_guangyan');
    const purple65Light = def('wp_purple65_lightsaber');
    expect(purple65Light.layer.weaponPhys!).toBeLessThanOrEqual(guangyan.layer.weaponPhys!);
    expect(purple65Light.layer.str!).toBeLessThanOrEqual(guangyan.layer.str!);

    // 任意 65 级武器基础力量均在合理区间（< 150，彻底消灭历史遗留的 866 / 962 / 1246 力量）
    for (const id of [...Object.values(PINK65), ...Object.values(PURPLE65), 'ss_qiannian', 'ss_yueguang', 'ss_duanhun']) {
      const w = def(id);
      expect(w.layer.str ?? 0, `${id} str`).toBeLessThan(150);
      expect(w.layer.int ?? 0, `${id} int`).toBeLessThan(150);
      expect(w.layer.independent ?? 0, `${id} independent`).toBeLessThan(600);
    }
  });

  it('同类型按等级 / 品级单调递增：60 蓝 < 55 紫 < 60 紫 < 65 紫 < 65 粉 < 65 SS', () => {
    const ids = ALL_ITEMS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const type of WEAPON_TYPES) {
      const pink = def(PINK65[type]);
      const purple = def(PURPLE65[type]);
      expect(pink.rarity).toBe('pink');
      expect(purple.rarity).toBe('purple');
      expect(pink.layer.weaponPhys!).toBeGreaterThan(purple.layer.weaponPhys!);
      expect(pink.layer.independent!).toBeGreaterThan(purple.layer.independent!);
    }

    const lightsaber = ['wp_blue60_lightsaber', 'wp_wanren', 'wp_kelaier', 'wp_purple65_lightsaber', 'wp_hanguang', 'ss_qiannian'].map((id) => def(id).layer.weaponPhys!);
    for (let i = 1; i < lightsaber.length; i++) expect(lightsaber[i]!, `lightsaber[${i}]`).toBeGreaterThan(lightsaber[i - 1]!);

    const katana = ['wp_tulu', 'wp_purple65_katana', 'wp_xuewu', 'ss_yueguang'].map((id) => def(id).layer.weaponPhys!);
    for (let i = 1; i < katana.length; i++) expect(katana[i]!, `katana[${i}]`).toBeGreaterThan(katana[i - 1]!);
  });

  it('换武器面板平滑递增（无 0 增幅无视），GRADUATION_BLOCKS.swordmaster 仍精准对齐 §7 毕业面板', () => {
    const grad = computePanel(GRADUATION_BLOCKS.swordmaster);
    expect(grad).toMatchObject({ hp: 18000, mp: 9000, str: 1800, int: 700, vit: 450, spr: 350, weaponPhysicalAtk: 750, physicalAtk: 6150, independent: 1200 });
    expect(GRADUATION_STATS.swordmaster.block).toBe(GRADUATION_BLOCKS.swordmaster);
    expect(loadoutResultOf(LOADOUT_PRESETS.graduate65).layer).toEqual(loadoutResultOf(GRADUATION_LOADOUT.swordmaster).layer);

    const attacks = ['wp_wanren', 'wp_kelaier', 'wp_purple65_lightsaber', 'wp_hanguang', 'ss_qiannian'].map((weaponId) => {
      const panel = computePanel(buildGraduationBlock('swordmaster', { ...GRADUATION_LOADOUT.swordmaster, weapon: { ...GRADUATION_LOADOUT.swordmaster.weapon!, uid: `swap_${weaponId}`, itemId: weaponId } }, EQUIPMENT_REGISTRY));
      expect(panel.ignoreAtk, weaponId).toBe(0);
      return panel.physicalAtk;
    });
    for (let i = 1; i < attacks.length; i++) expect(attacks[i]!, `${i}`).toBeGreaterThan(attacks[i - 1]!);

    // 三角色毕业基准块全部对齐模板主属性与独立
    for (const id of CHARACTERS) {
      const t = GRADUATION_TEMPLATES[id];
      const p = computePanel(GRADUATION_BLOCKS[id]);
      expect(p.str, `${id}.str`).toBe(t.str);
      expect(p.int, `${id}.int`).toBe(t.int);
      expect(p.independent, `${id}.independent`).toBe(t.independent);
    }
    expect(heroStatsFor('swordmaster', LOADOUT_PRESETS.graduate65).physicalAtk).toBeGreaterThan(0);
  });
});

describe('毕业配装处方', () => {
  it('GRADUATION_LOADOUT：全部实例 0 增幅、无红字、无附魔、无强化；三角色 13 部位齐全', () => {
    for (const id of CHARACTERS) {
      for (const [slot, instance] of Object.entries(GRADUATION_LOADOUT[id])) {
        expect(instance!.amplify, `${id}.${slot}`).toBe(0);
        expect(instance!.redStat, `${id}.${slot}`).toBeUndefined();
        expect(instance!.enchantId, `${id}.${slot}`).toBeUndefined();
        expect(instance!.enhance, `${id}.${slot}`).toBe(0);
      }
      expect(Object.keys(GRADUATION_LOADOUT[id]).length, id).toBe(13);
    }
    const spec = GRADUATION_LOADOUT_SPEC.swordmaster;
    expect(spec.weapon).toBe('wp_hanguang');
    expect(GRADUATION_LOADOUT_SPEC.berserker).toMatchObject({ weapon: 'wp_lieyue', top: 'ar_blue60_heavy_top' });
    expect(GRADUATION_LOADOUT_SPEC.asura).toMatchObject({ weapon: 'wp_youying', top: 'ar_blue60_plate_top' });
  });
});
