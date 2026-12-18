import { ARMOR_TYPES, ARMOR_TYPE_KEY, SLOT_LABELS, WEAPON_TYPES, type ItemDef, type WeaponType } from '../../sim/equipment/types';
import type { StatLayer } from '../../sim/stats/types';
import { BLUE60_ACCESSORIES, blueArmorLayer } from './armor';
import { isSlayerWeaponType, standardWeaponLayer, type SlayerWeaponType } from './weapon-curve';

// ※ 成长装备设计值。沿用五种武器的基础曲线，按物攻、魔攻倾向选模板。
// 存档使用固定英文键，不能用数组下标。
const weapons: Record<WeaponType, [string, SlayerWeaponType]> = {
  光剑:['lightsaber','光剑'], 短剑:['shortsword','短剑'], 太刀:['katana','太刀'], 巨剑:['greatsword','巨剑'], 钝器:['club','钝器'],
  左轮枪:['revolver','光剑'], 手炮:['cannon','巨剑'], 自动手枪:['auto','短剑'], 步枪:['rifle','钝器'], 手弩:['bowgun','太刀'],
  法杖:['staff','短剑'], 魔杖:['wand','太刀'], 矛:['spear','巨剑'], 棍棒:['rod','钝器'], 扫把:['broom','短剑'],
  手套:['glove','短剑'], 臂铠:['gauntlet','巨剑'], 爪:['claw','太刀'], 拳套:['boxing','光剑'], 东方棍:['tonfa','钝器'],
  十字架:['cross','太刀'], 念珠:['rosary','短剑'], 图腾:['totem','钝器'], 战斧:['axe','巨剑'], 镰刀:['scythe','光剑'],
};

const base = { category: 'equipment', confidence: 'design', source: 'equipment.md §6 ※ 成长散件设计值', progression: true } as const;
const pieces = ['top','shoulder','bottom','belt','shoes'] as const;

function scale(layer: StatLayer, factor: number): StatLayer {
  return Object.fromEntries(Object.entries(layer).map(([k,v]) => [k,Math.max(1,Math.round(v*factor))]));
}

function tier(level: number): ItemDef[] {
  const result: ItemDef[] = [];
  const rarity = level % 10 === 0 ? 'blue' : 'purple';
  const label = level + (rarity === 'blue' ? ' 级蓝' : ' 级紫');
  for (const weaponType of WEAPON_TYPES) {
    // 保留原有 60 蓝、65 紫鬼剑士装备及存档 ID。
    if (level >= 60 && isSlayerWeaponType(weaponType)) continue;
    const [key,profile] = weapons[weaponType];
    const layer = standardWeaponLayer(profile,rarity,level);
    result.push({ ...base, level, rarity, weaponType, slot:'weapon',
      id:'growth_'+rarity+level+'_'+key, name:label+'·'+weaponType,
      layer: level < 50 ? scale(layer,level/50) : layer });
  }
  if (rarity === 'purple') return result;
  for (const armorType of ARMOR_TYPES) {
    if (level === 60 && armorType !== '布甲' && armorType !== '皮甲') continue;
    for (const slot of pieces) {
      result.push({ ...base, level, rarity, slot, armorType,
        id:'growth_'+level+'_'+ARMOR_TYPE_KEY[armorType]+'_'+slot, name:label+armorType+'·'+SLOT_LABELS[slot],
        layer:scale(blueArmorLayer(slot,armorType),level/60) });
    }
  }
  if (level < 60) for (const accessory of BLUE60_ACCESSORIES) {
    const slot = accessory.slot!;
    result.push({ ...base, level, rarity, slot, id:'growth_'+level+'_'+slot, name:label+'·'+SLOT_LABELS[slot],
      layer:scale(accessory.layer,level/60) });
  }
  return result;
}

export const PROGRESSION_ITEMS = Object.freeze([10,15,20,25,30,35,40,45,50,55,60,65].flatMap(tier));
