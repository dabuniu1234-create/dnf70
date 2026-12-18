import type { DamageContext } from './damage';
import type { WeaponEffectSpec } from './weapon-effects';

type Burst = NonNullable<WeaponEffectSpec['onHitBurst']>;
function burst(key: string, name: string, label: string, kind: Burst['kind'], chance: number,
  radius: number, cooldown: number, scale: number, status?: string) {
  const id = 'relic_' + key + '_blade';
  const effect: WeaponEffectSpec = { id, name, onHitBurst: {
    kind, chance: chance / 100, label, atkScale: scale, minDamage: 60, maxDamage: 3000,
    splashRadius: radius, icdTicks: cooldown, applyDebuffId: status,
  }};
  return effect;
}

export const RELIC_WEAPONS = [
  burst('ember','余烬流火','灼线','burn_flare',10,62,90,.32,'wpn_burn'),
  burst('gale','青岚回刃','缚风','rune_burst',12,80,120,.34,'wpn_bind'),
  burst('nova','星轨断章','星陨','meteor',8,110,90,.56),
  burst('dawn','朝晖叩钟','震荡','explosion',10,74,150,.4,'wpn_stun'),
  burst('frost','白夜折光','霜封','ice_prison',9,85,150,.48,'wpn_freeze'),
  burst('ferry','渡魂灯·末班','亡魂索命','dark_slash',16,96,90,.56,'wpn_curse'),
  burst('tide','裂潮·锯鲨','鲨齿撕裂','explosion',13,120,90,.64,'wpn_bleed'),
  burst('plague','青疫棘刺','毒雾绽放','rune_burst',18,95,105,.58,'wpn_poison'),
  burst('scale','逆鳞·虚界','鳞甲崩解','dark_slash',15,105,120,.65,'wpn_armor_break'),
  burst('thunder','雷鼓·王权','落雷连锁','lightning',16,125,90,.72,'wpn_shock'),
] as const;

const near = ({ attacker:a, target:b }: DamageContext) => Math.hypot(a.pos.x-b.pos.x,a.pos.y-b.pos.y) <= 120;
const wounded = ({ attacker:a }: DamageContext) => a.hp <= a.maxHp * .5;
const elite = ({target}: DamageContext) => target.rank === 'elite' || target.rank === 'boss';
const status = (key:string) => ({target}: DamageContext) => target.buffs.has('wpn_'+key);
function bonus(condition:string, pct:number, active:(ctx:DamageContext)=>boolean) {
  return { text: condition + '，攻击伤害提升 ' + pct + '%', pct, active };
}
export const RELIC_BONUSES = {
  relic_ember_ring: bonus('攻击灼伤目标',9,status('burn')),
  relic_gale_ring: bonus('空中攻击',8,ctx=>!ctx.attacker.onGround),
  relic_nova_ring: bonus('敌人生命低于 30% 时',8,({target})=>target.hp < target.maxHp*.3),
  relic_dawn_ring: bonus('破招时',10,ctx=>ctx.counter),
  relic_frost_ring: bonus('自身生命不低于 80% 时',5,({attacker:a})=>a.hp >= a.maxHp*.8),
  relic_ferry_coat: bonus('距离超过 120 时',9,ctx=>!near(ctx)),
  relic_tide_coat: bonus('距离不超过 120 时',8,near),
  relic_plague_coat: bonus('自身生命不高于 50% 时',15,wounded),
  relic_scale_coat: bonus('攻击精英或领主时',9,elite),
  relic_thunder_coat: bonus('破招时',14,ctx=>ctx.counter),
  relic_ferry_charm: bonus('攻击诅咒目标',14,status('curse')),
  relic_tide_charm: bonus('攻击出血目标',12,status('bleed')),
  relic_plague_charm: bonus('攻击中毒目标',15,status('poison')),
  relic_scale_charm: bonus('攻击破甲目标',13,status('armor_break')),
  relic_thunder_charm: bonus('攻击感电目标',14,status('shock')),
};
export type RelicId = keyof typeof RELIC_BONUSES;
export function isRelicId(id:string): id is RelicId {
  return Object.prototype.hasOwnProperty.call(RELIC_BONUSES,id);
}
export function relicDamagePct(ctx: DamageContext) {
  let total=0;
  for (const id of ctx.attacker.relics ?? []) {
    const rule=RELIC_BONUSES[id];
    if (rule.active(ctx)) total+=rule.pct;
  }
  return total;
}
