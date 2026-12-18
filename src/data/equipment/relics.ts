import { RELIC_BONUSES, RELIC_WEAPONS, isRelicId } from '../../sim/combat/relic-effects';
import type { ItemDef } from '../../sim/equipment/types';
import type { WeaponCodexEntry } from './codex';
import { standardWeaponLayer } from './weapon-curve';
import { blueArmorLayer } from './armor';

// 原创设计值。每组共享等级和来源，武器与饰品独立生效。
const series = {
  ember: [20,'太刀','fire','焰翎复燃戒','灼伤','赤金火羽缠绕刀锷'],
  gale: [30,'短剑',undefined,'逐风翠羽','束缚','青翠双翼护手'],
  nova: [40,'巨剑','dark','星陨倒计时','','紫晶星核重刃'],
  dawn: [50,'钝器','light','狮心印戒','眩晕','日轮金锤'],
  frost: [55,'光剑','ice','凝霜之誓','冰冻','冰晶凝成的长锋'],
  ferry: [65,'太刀','dark','末班车长的礼服','诅咒','幽焰灯芯','ghost-train','幽灵列车','引渡魂灯','布甲'],
  tide: [65,'巨剑','ice','黑帆船长大衣','出血','鲨齿锯刃','pirates-train','列车上的海贼','潮汐罗盘','皮甲'],
  plague: [68,'短剑','dark','隔疫者斗篷','中毒','碧绿毒棘','painful-village','痛苦之村','禁疫试剂','轻甲'],
  scale: [70,'光剑','dark','虚空逆鳞甲','破甲','龙鳞聚成的光束','creeping-city','蠕动之城','虚界龙瞳','板甲'],
  thunder: [70,'钝器','light','雷鼓机工背心','感电','雷电铸成的重锤','goblin-kingdom','哥布林王国','风暴齿轮','重甲'],
} as const;
const shapes = {太刀:'katana',短剑:'shortsword',巨剑:'greatsword',光剑:'lightsaber',钝器:'blunt'} as const;
const elements = {fire:'火',dark:'暗',light:'光',ice:'冰'} as const;
const items: ItemDef[] = [];
export const RELIC_CODEX: WeaponCodexEntry[] = [];

for (const [key, row] of Object.entries(series)) {
  const [level,type,weaponElement,second,status,appearance,bossDungeon,map,charm,armorType] = row;
  const weapon = RELIC_WEAPONS.find(w => w.id === 'relic_'+key+'_blade')!;
  const {id,name,onHitBurst} = weapon;
  const proc = onHitBurst!;
  const source = bossDungeon ? map+' · 最终领主' : '林纳斯商店 · 具名珍品';
  const base = { level, source, category:'equipment', confidence:'design', bossDungeon, progression:!bossDungeon } as const;
  const rarity = bossDungeon ? 'ss' : 'pink';
  const raw = standardWeaponLayer(type, rarity, level);
  const layer = level >= 50 ? raw : Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,Math.round(v*level/50)]));
  const special = '命中时 '+Math.round(proc.chance*100)+'% 触发「'+proc.label+'」，半径 '+proc.splashRadius+' 内造成伤害'+
    (status ? '并施加'+status : '')+'，冷却 '+proc.icdTicks/60+' 秒';
  items.push({...base,id,name,rarity,slot:'weapon',weaponType:type,weaponElement,layer,specials:[{id,text:special}]});
  RELIC_CODEX.push({ id,name,type,rarity,level,physicalAtk:layer.weaponPhys!,magicalAtk:layer.weaponMag!,
    independentAtk:layer.independent,element:weaponElement ? elements[weaponElement] : '无',special,appearance,
    source,confidence:'待确认',icon:{shape:shapes[type],bladeColor:0xcdeaff,hiltColor:0xe6b764} });
  function accessory(suffix:string, piece:Pick<ItemDef,'name'|'slot'|'layer'|'armorType'>) {
    const id = 'relic_'+key+'_'+suffix;
    if (!isRelicId(id)) throw new Error('Missing relic rule '+id);
    items.push({...base,...piece,id,rarity:'pink',specials:[{id,text:RELIC_BONUSES[id].text}]});
  }
  if (armorType && charm) {
    accessory('coat',{name:second,slot:'top',armorType,layer:{...blueArmorLayer('top',armorType),str:level,int:level}});
    accessory('charm',{name:charm,slot:'support',layer:{str:level,int:level,independent:level}});
  } else {
    accessory('ring',{name:second,slot:'ring',layer:{str:level,int:level}});
  }
}
export const RELIC_ITEMS = Object.freeze(items);
export const RELIC_SHOP = RELIC_ITEMS.filter(it=>!it.bossDungeon);
