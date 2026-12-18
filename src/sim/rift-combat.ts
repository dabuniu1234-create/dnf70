import { isAlive, type CombatEntity } from './core/entity';
import { DEFAULT_BOUNDS } from './core/body';
import { isStunned, setState } from './core/state-machine';
import type { CombatWorld } from './combat/combat';
import { NO_MODIFIERS } from './combat/skills';
import type { MonsterAiState, MonsterStepResult } from './monster-ai';
import { CITY } from './otherworld';

export const bolts = {
  frost: [65, 34, 8, 10, 0x76eaff], ember: [54, 12, 62, 13, 0xff9539],
  thorn: [49, 32, 18, 9, 0xb4ff73], storm: [210, 1, 0, 17, 0xffdc55],
  shard: [205, 1, 0, 16, 0xdca1ff],
} as const;
export type Bolt = keyof typeof bolts;
export type Attack = Bolt | 'cut' | 'rush' | 'dance';
const actions: Record<string,Attack> = {
  龙人巫师:'frost', 瞬移人偶师:'frost', 熔岩人偶师:'ember', 巫毒人偶师:'thorn', 赤潮人偶师:'ember',
  蜥蜴之魂:'frost', 蓝誓骑士:'frost', 金誓骑士:'storm', 翡翠龙将:'rush', 白鳞枪卫:'rush',
  哥布林投掷手:'ember', 哥布林工兵:'ember', 树之召唤者:'thorn', 魔界花:'thorn', 吞噬巨花:'thorn',
  守卫队长:'rush', 疯狂哥布林:'rush', 贝里斯克:'frost', 哥布林王高格:'rush',
};
export interface RiftState {
  move: Attack; time: number; cycle: number; second: boolean; clone: boolean;
  x: number; y: number; dash: number; struck: boolean; label: string;
  sealed: boolean; count: number; timer: number; summon: string; room: number; city: boolean;
}
export function initRift(e: CombatEntity, ai: MonsterAiState, dungeon: string, room: number, clone = false) {
  const city = dungeon === CITY;
  ai.rift = { move: actions[e.name] ?? 'cut', time:0, cycle:0, second:false, clone,
    x:0, y:0, sealed:false, dash:0, struck:false, label:'', count:0, timer:0, summon:'', room, city };
  if (ai.role === 'boss') e.phaseFloor = Math.ceil(e.maxHp * (city ? .5 : .6));
  if (e.name.endsWith('骑士') || e.name === '吞噬巨花' || e.name === '守卫队长'
    || (city && room === 0 && e.name === '白鳞枪卫')) e.phaseFloor = 1;
  ai.cooldownTicks += (e.id % 7) * 6;
}
interface Fighter { entity: CombatEntity; ai: MonsterAiState }
export function reactToSkill(group: Iterable<Fighter>) {
  for (const {entity:e,ai} of group) {
    const v = ai.rift;
    if (!v || !isAlive(e) || v.timer) continue;
    if (e.name === '树之召唤者' && v.room === 2) { v.summon = '魔界花'; v.timer = 240; }
    if (e.name === '翡翠龙将') { e.barrier = Math.ceil(e.maxHp * .15); v.timer = 300; }
  }
}

// 单人关卡的连动判定。骑士在 1 HP 时进入封印，避免复活刷掉落。
export function stepRiftRoom(group: Iterable<Fighter>) {
  const live = Array.from(group).filter(m => isAlive(m.entity));
  const first = live[0]?.ai.rift;
  if (!first) return;
  const {room,city} = first;
  const leaders = live.filter(m => m.ai.role === 'elite');
  const sealed = leaders.filter(m => m.entity.hp === 1);
  const mad = live.filter(m => m.entity.name === '疯狂哥布林');
  for (const {entity:e,ai} of live) {
    const v = ai.rift!;
    v.label = '';
    v.sealed = false;
    if (v.timer) v.timer--;
    if (city && room === 0 && e.name === '白鳞枪卫') {
      if (live.every(m => m.entity.name === e.name)) e.phaseFloor = undefined;
      if (e.phaseFloor) v.label = '先清龙人';
    }
    if (city && room === 1 && ai.role === 'elite') {
      if (leaders[0]?.entity !== e) { e.invulnerableTicks = 2; v.label = '连线'; }
      else v.label = '击破';
    }
    if (city && room === 2 && e.name === '蜥蜴之魂') {
      if (ai.role === 'elite' && v.time % 420 < 180) v.label = '✦ 真身';
      if (ai.role !== 'elite' && leaders.length) e.invulnerableTicks = 2;
    }
    if (city && room === 3 && ai.role === 'elite' && e.phaseFloor && sealed.length) {
      if (sealed.length === leaders.length) { e.phaseFloor = undefined; e.invulnerableTicks = 0; }
      else if (e.hp === 1) {
        v.count++;
        if (v.count >= 600) { e.hp = Math.ceil(e.maxHp * .5); v.count = 0; }
        else { v.sealed = true; v.label = '封印 ' + Math.ceil((600-v.count)/60) + 's'; }
      }
    }
    if (!city && room === 0 && e.name === '疯狂哥布林') {
      if (v.count < 4 - mad.length && !v.timer) { v.count = 4 - mad.length; v.timer = 60; }
      if (v.timer === 1 && e.onGround && e.state !== 'down') e.hp = Math.min(e.maxHp,e.hp + Math.ceil(e.maxHp*.15));
      if (v.count) v.label = '狂暴';
    }
    if (e.name === '吞噬巨花' || e.name === '守卫队长') {
      const needed = room === 1 ? 10 : 7;
      const kills = 15 - live.length;
      if (kills >= needed) e.phaseFloor = undefined;
      else v.label = (room === 1 ? '吞噬 ' : '拆除 ') + kills + '/' + needed;
    }
    if (e.name === '瞬移人偶师' && v.time && v.time % 240 === 0 && !ai.isWindingUp && e.onGround && !e.hitstunTicks) e.pos.y = e.pos.y > 70 ? 26 : 115;
    if (e.name === '树之召唤者' && room === 3 && v.time && v.time % 300 === 0) v.summon = '魔界花';
  }
}

export function targets(move: Attack) {
  return move === 'storm' || move === 'shard' ? [-160,-80,0,80,160] : [0];
}
const clamp = (x:number) => Math.max(DEFAULT_BOUNDS.minX,Math.min(DEFAULT_BOUNDS.maxX,x));
function fire(world: CombatWorld,e: CombatEntity,ai: MonsterAiState,kind: Bolt) {
  const v = ai.rift!;
  const [start,end,lift,radius] = bolts[kind];
  const dt = world.stepMs/1000;
  const ticks = start > 180 ? 30 : Math.max(20,Math.ceil(Math.abs(v.x-e.pos.x)/10));
  const duration = ticks*dt, gravity = 8*lift/(duration*duration);
  for (const offset of targets(kind)) {
    const x = v.x+offset;
    if (clamp(x) !== x) continue;
    const from = start > 180 ? {x,y:v.y} : e.pos;
    world.spawnWeaponProjectile({
      owner:e, skillId:'rift_'+kind, lifetimeTicks:ticks, gravity, radius,
      pos:{x:from.x,y:from.y,z:start},
      vel:{x:(x-from.x)/duration,y:(v.y-from.y)/duration,z:(end-start)/duration+gravity*(duration+dt)/2},
      hit:{damageFlat:ai.attackDamage,damageType:'true',hitstopTicks:2,hitstunTicks:9,knockbackDistance:18},
    });
  }
}
export function stepRift(world:CombatWorld,e:CombatEntity,hero:CombatEntity,ai:MonsterAiState): MonsterStepResult {
  const v = ai.rift!, result = {attacked:false,hitPlayer:false};
  if (!isAlive(e) || !isAlive(hero)) return result;
  v.time++;
  const boss = ai.role === 'boss';
  if (boss && !v.second && e.phaseFloor && e.hp <= e.phaseFloor) {
    e.phaseFloor = undefined;
    v.second = true;
    v.summon = v.city ? '白鳞枪卫' : '哥布林工兵';
    v.cycle = v.dash = ai.windupTicks = ai.cooldownTicks = 0;
    ai.isWindingUp = false;
    ai.recoveryTicks = 24;
  }
  if (ai.cooldownTicks) ai.cooldownTicks--;
  if (isStunned(e.state) || e.hitstunTicks || !e.onGround || e.grabbedById !== undefined || v.sealed) {
    v.dash = ai.windupTicks = ai.recoveryTicks = 0;
    ai.isWindingUp = false;
    e.superArmorBase = false;
    if (v.sealed) e.vel.x = e.vel.y = 0;
    return result;
  }
  const {x,y,z} = hero.pos, dx=x-e.pos.x, dy=y-e.pos.y;
  const hit = () => {
    const outcome = world.applyHit(e,hero,{damageFlat:ai.attackDamage,damageType:'true',hitstopTicks:2,
      hitstunTicks:10,knockbackDistance:24},null,NO_MODIFIERS,0,0,e.facing);
    result.hitPlayer = !outcome.missed && !outcome.skipped;
  };
  e.superArmorBase = (boss && v.move !== 'dance' && !!(ai.windupTicks || v.dash)) || (e.name === '疯狂哥布林' && v.count === 3);
  if (v.dash) {
    const step = Math.min(13,v.dash);
    e.pos.x = clamp(e.pos.x+step*e.facing);
    v.dash -= step;
    if (!v.struck && Math.abs(x-e.pos.x)<48 && Math.abs(dy)<29 && z<62) { hit(); v.struck=true; }
    if (!v.dash) ai.recoveryTicks = 34;
    return result;
  }
  if (ai.recoveryTicks) {
    if (!--ai.recoveryTicks) setState(e,'idle');
    return result;
  }
  if (!ai.windupTicks) {
    if (boss) {
      const pattern: Attack[] = v.city ? (v.second ? ['shard','rush','frost'] : ['frost','rush'])
        : (v.second ? ['storm','rush','dance'] : ['rush','dance']);
      v.move = pattern[v.cycle%pattern.length]!;
    }
    const cut = v.move === 'cut', rush = v.move === 'rush';
    const reach = cut ? 70 : rush ? (boss ? 520 : 235) : boss ? 720 : 380;
    if (dx) e.facing = dx>0 ? 1 : -1;
    if (Math.abs(dx)>reach || Math.abs(dy)>(cut || rush ? 28 : 145)) {
      const speed = ai.moveSpeed * (e.name === '疯狂哥布林' && v.count ? 1.2 : 1);
      e.vel.x = Math.abs(dx)>reach*.7 ? Math.sign(dx)*speed : 0;
      e.vel.y = Math.abs(dy)>6 ? Math.sign(dy)*speed*.65 : 0;
      setState(e,'move');
      return result;
    }
    e.vel.x = e.vel.y = 0;
    if (ai.cooldownTicks) { setState(e,'idle'); return result; }
    v.x=x; v.y=y;
    ai.windupTicks=ai.windupMaxTicks=v.move==='dance' ? 100 : cut ? 24 : boss ? 58 : 40;
    ai.isWindingUp=true;
    setState(e,'attack');
    return result;
  }
  if (--ai.windupTicks) return result;
  ai.isWindingUp=false;
  ai.cooldownTicks = Math.ceil(ai.cooldownMaxTicks*(e.name==='疯狂哥布林' && v.count ? .8 : 1));
  ai.recoveryTicks=22;
  result.attacked=true;
  v.cycle++;
  if (v.move==='rush') { v.dash=boss ? 540 : 250; v.struck=false; ai.recoveryTicks=0; }
  else if (v.move==='dance') e.hp=Math.min(e.maxHp,e.hp+Math.ceil(e.maxHp*.12));
  else if (v.move==='cut') { if (dx*e.facing>=-10 && Math.abs(dx)<=70 && Math.abs(dy)<=28 && z<65) hit(); }
  else fire(world,e,ai,v.move);
  return result;
}
