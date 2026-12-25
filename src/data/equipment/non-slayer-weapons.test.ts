import { describe, expect, it } from 'vitest';
import {
  ALL_ITEMS,
  EQUIPMENT_REGISTRY,
  GRADUATION_WEAPON_PRESETS,
  LOADOUT_PRESETS,
  loadoutResultOf,
} from './index';
import { WEAPONS } from './weapons';
import { standardWeaponStats } from './weapon-curve';
import type { WeaponType } from '../../sim/equipment/types';

const NON_SLAYER_TYPES: readonly WeaponType[] = [
  // 神枪手 5 系
  '左轮枪', '自动手枪', '手炮', '步枪', '手弩',
  // 魔法师 5 系
  '法杖', '魔杖', '棍棒', '矛', '扫把',
  // 格斗家 5 系
  '手套', '臂铠', '爪', '东方棍', '拳套',
  // 圣职者 5 系
  '十字架', '念珠', '图腾', '镰刀', '战斧',
];

describe('非鬼剑士 20 系武器与四新职业毕业预设', () => {
  it('神枪手 / 魔法师 / 格斗家 / 圣职者各 5 系均有 65 粉代表武器且遵循统一曲线', () => {
    for (const type of NON_SLAYER_TYPES) {
      const pink65 = WEAPONS.filter((w) => w.weaponType === type && w.rarity === 'pink' && w.level === 65);
      expect(pink65.length, `${type} 65 粉武器`).toBeGreaterThanOrEqual(1);
      for (const weapon of pink65) {
        const std = standardWeaponStats(type, 'pink', 65);
        expect(weapon.layer.weaponPhys).toBe(std.weaponPhys);
        expect(weapon.layer.weaponMag).toBe(std.weaponMag);
        expect(weapon.layer.independent).toBe(std.independent);
        expect(EQUIPMENT_REGISTRY.items.get(weapon.id)).toBe(weapon);
      }
    }
    expect(new Set(ALL_ITEMS.map((i) => i.id)).size).toBe(ALL_ITEMS.length);
  });

  it('鬼泣 / 剑影 / 枪炮师 / 元素师毕业武器预设可正常解析并汇总属性', () => {
    expect(GRADUATION_WEAPON_PRESETS['soul-bender'].weapon?.itemId).toBe('wp_guiming');
    expect(GRADUATION_WEAPON_PRESETS.ghostblade.weapon?.itemId).toBe('wp_mingying');
    expect(GRADUATION_WEAPON_PRESETS.launcher.weapon?.itemId).toBe('wp_zhurong');
    expect(GRADUATION_WEAPON_PRESETS.elementalist.weapon?.itemId).toBe('wp_xingchen');

    for (const key of ['graduate_soul_bender', 'graduate_ghostblade', 'graduate_launcher', 'graduate_elementalist'] as const) {
      const loadout = LOADOUT_PRESETS[key];
      const result = loadoutResultOf(loadout);
      expect(result.layer.weaponPhys ?? 0, `${key} weaponPhys`).toBeGreaterThan(500);
      expect(result.layer.weaponMag ?? 0, `${key} weaponMag`).toBeGreaterThan(500);
    }
  });
});
