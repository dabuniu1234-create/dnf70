import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARMOR_TYPES, WEAPON_TYPES, type SlotFamily } from '../sim/equipment/types';
import { BASE_PROFESSION_LIST } from './characters/base-professions';
import { PROFESSIONS } from './characters/careers';
import { itemIconFor, professionIconFor } from './icons';
import { equipmentFrame, EQUIPMENT_ART_BASE } from './icons';
import { ALL_ITEMS } from './equipment/catalog';
import { codexItemId, WEAPON_CODEX } from './equipment/codex';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const PUBLIC_DIR = join(__dirname, '..', '..', 'public');
const ARMOR_SLOTS: readonly SlotFamily[] = ['shoulder', 'top', 'bottom', 'belt', 'shoes'];

function resolvePublicAssetPath(iconUrl: string): string {
  expect(iconUrl.startsWith('./assets/icons/items/'), iconUrl).toBe(true);
  expect(iconUrl.endsWith('.webp'), iconUrl).toBe(true);
  return join(PUBLIC_DIR, iconUrl.slice(2));
}

describe('装备图标映射（icons.ts）', () => {
  it('所有具名装备和套装有独立图标，图鉴和掉落使用相同装备 ID', () => {
    const hashes = new Set<string>();
    const frames = new Set<number>();
    for (const item of ALL_ITEMS.filter(i => i.category === 'equipment')) {
      const path = join(PUBLIC_DIR, itemIconFor(item));
      expect(existsSync(path), item.name).toBe(true);
      if (!item.setId && /^(练习|\d+\s*级)/.test(item.name)) continue;
      if (equipmentFrame(item.id) === undefined && item.slot === 'weapon' && item.confidence === 'design') continue;
      const hash = createHash('sha256').update(readFileSync(path)).digest('hex');
      expect(hashes.has(hash), item.name).toBe(false);
      hashes.add(hash);
      const index = equipmentFrame(item.id);
      expect(index, item.name).toBeDefined();
      frames.add(index!);
    }
    expect(frames.size).toBe(hashes.size);
    expect(Math.max(...frames)).toBeGreaterThanOrEqual(frames.size - 1);
    expect(existsSync(join(PUBLIC_DIR, EQUIPMENT_ART_BASE, 'atlas.webp'))).toBe(true);
    for (const weapon of WEAPON_CODEX) expect(equipmentFrame(codexItemId(weapon.id)), weapon.name).toBeDefined();
  });
  it('全部 25 种武器类型均映射到唯一的 .webp 文件且文件存在', () => {
    expect(WEAPON_TYPES).toHaveLength(25);
    const seen = new Set<string>();
    for (const weaponType of WEAPON_TYPES) {
      const url = itemIconFor({ slot: 'weapon', weaponType });
      expect(seen.has(url), `${weaponType} 重复映射到 ${url}`).toBe(false);
      seen.add(url);
      const filePath = resolvePublicAssetPath(url);
      expect(existsSync(filePath), `${weaponType} 缺少图标文件 ${filePath}`).toBe(true);
    }
  });

  it('全部 5 种防具材质 × 5 个部位均映射到唯一的 .webp 文件且文件存在', () => {
    expect(ARMOR_TYPES).toHaveLength(5);
    const seen = new Set<string>();
    for (const armorType of ARMOR_TYPES) {
      for (const slot of ARMOR_SLOTS) {
        const url = itemIconFor({ slot, armorType, rarity: 'blue' });
        expect(seen.has(url), `${armorType}/${slot} 重复映射到 ${url}`).toBe(false);
        seen.add(url);
        const filePath = resolvePublicAssetPath(url);
        expect(existsSync(filePath), `${armorType}/${slot} 缺少图标文件 ${filePath}`).toBe(true);
      }
    }
  });

  it('5 个基础职业配置的防具材质与武器类型均对应有效图标文件', () => {
    for (const prof of BASE_PROFESSION_LIST) {
      for (const slot of ARMOR_SLOTS) {
        const armorUrl = itemIconFor({ slot, armorType: prof.armorType, rarity: 'blue' });
        expect(existsSync(resolvePublicAssetPath(armorUrl)), `${prof.id}/${prof.armorType}/${slot}`).toBe(true);
      }
      for (const weaponType of prof.weapons) {
        const weaponUrl = itemIconFor({ slot: 'weapon', weaponType });
        expect(existsSync(resolvePublicAssetPath(weaponUrl)), `${prof.id}/${weaponType}`).toBe(true);
      }
    }
  });

  it('全部 5 个基础职业图标均映射到唯一的 .webp 文件且文件存在', () => {
    expect(PROFESSIONS).toHaveLength(5);
    const seen = new Set<string>();
    for (const prof of PROFESSIONS) {
      const url = professionIconFor(prof.id);
      expect(url.startsWith('./assets/icons/classes/'), url).toBe(true);
      expect(url.endsWith('.webp'), url).toBe(true);
      expect(seen.has(url), `${prof.id} 重复映射到 ${url}`).toBe(false);
      seen.add(url);
      const filePath = join(PUBLIC_DIR, url.slice(2));
      expect(existsSync(filePath), `${prof.id} 缺少职业图标 ${filePath}`).toBe(true);
    }
  });
});
