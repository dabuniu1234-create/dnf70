import { it, expect } from 'vitest';
import { createWorld } from './combat/combat';
import { createRng, resolveTuning } from './index';
import { createMonsterAi, stepMonsterAi } from './monster-ai';
import { initRift, stepRiftRoom, reactToSkill } from './rift-combat';
import { CITY, KINGDOM } from './otherworld';
import { createDungeonRun } from './dungeon-run';
import { exitDirection } from './dungeon-layout';

function setup(id: string, room: number) {
  const world = createWorld({ tuning: resolveTuning({}), rng: createRng(27), skills: new Map() });
  const hero = world.spawn({ kind:'player', name:'剑士', pos:{x:500,y:70}, stats:{hp:5000,maxHp:5000} });
  const group = createDungeonRun(id).rooms[room]!.spawns.map(s => {
    const entity = world.spawn({kind:'enemy',name:s.name,team:'enemy',motion:'world',pos:{x:700,y:70},stats:{hp:s.hp,maxHp:s.hp}});
    const ai = createMonsterAi(s.role);
    initRift(entity,ai,id,room);
    ai.cooldownTicks = 0;
    return {entity,ai};
  });
  return {world,hero,group,leaders:group.filter(m=>m.ai.role==='elite'),tick: (m:typeof group[number]) =>
    stepMonsterAi(world,m.entity,hero,m.ai,1/60)};
}

it.each([CITY,KINGDOM])('%s 六间曲折路线与二阶段召唤、空中落点判定', id=>{
  const rooms = createDungeonRun(id).rooms;
  expect(rooms).toHaveLength(6);
  expect(rooms.slice(0,-1).map((_,i)=>exitDirection(i))).toEqual(['right','up','right','right','down']);
  for (const dodge of [false,true]) {
    const {world,hero,group,tick} = setup(id,5);
    const boss = group.find(m=>m.ai.role==='boss')!;
    world.dealWeaponProcDamage(hero,boss.entity,99999);
    expect(boss.entity.hp).toBe(Math.ceil(boss.entity.maxHp*(id===CITY ? .5 : .6)));
    tick(boss);
    expect(boss.ai.rift?.summon).toBe(id===CITY ? '白鳞枪卫' : '哥布林工兵');
    expect(boss.entity.phaseFloor).toBeUndefined();
    for (let n=0;n<100 && !world.projectiles.length;n++) tick(boss);
    expect(world.projectiles).toHaveLength(5);
    expect(world.projectiles.every(p=>p.pos.z>=200)).toBe(true);
    if (dodge) hero.pos.y=126;
    for (let i=0;i<38;i++) world.step(1/60);
    expect(hero.hp).toBe(dodge ? 5000 : 5000-boss.ai.attackDamage);
  }
});
it.each([[CITY,'龙人巫师'],[KINGDOM,'哥布林投掷手']] as const)('%s 远程攻击有飞行时间且能躲避',(id,name)=>{
  for (const dodge of [false,true]) {
    const {group,world,hero,tick}=setup(id,0);
    const caster=group.find(m=>m.entity.name===name)!;
    for (let i=0;i<60 && !world.projectiles.length;i++) tick(caster);
    expect(world.projectiles[0]!.pos.z).toBeGreaterThan(40);
    expect(hero.hp).toBe(5000);
    if (dodge) hero.pos.y=126;
    for (let i=0;i<40;i++) world.step(1/60);
    expect(hero.hp).toBe(dodge ? 5000 : 5000-caster.ai.attackDamage);
  }
});
it('骑士封印超时恢复，同步封印则全部解除锁血',()=>{
  const {group,leaders}=setup(CITY,3);
  expect(leaders).toHaveLength(3);
  const first=leaders[0]!;
  first.entity.hp=1;
  for(let i=0;i<599;i++) stepRiftRoom(group);
  expect(first.ai.rift?.sealed).toBe(true);
  stepRiftRoom(group);
  expect(first.entity.hp).toBeGreaterThan(1);
  for(const {entity} of leaders) entity.hp=1;
  stepRiftRoom(group);
  expect(leaders.every(m=>!m.entity.phaseFloor && !m.ai.rift?.sealed)).toBe(true);
});
it('人偶按顺序解锁，幻象在真身倒下后解除保护',()=>{
  for (const room of [1,2]) {
    const {group,leaders}=setup(CITY,room);
    stepRiftRoom(group);
    const next=room===1 ? leaders[1]! : group[0]!;
    expect(next.entity.invulnerableTicks).toBe(2);
    expect(leaders[0]!.ai.rift?.label).toBe(room===1?'击破':'✦ 真身');
    leaders[0]!.entity.hp=0;
    next.entity.invulnerableTicks=0;
    stepRiftRoom(group);
    expect(next.entity.invulnerableTicks).toBe(0);
  }
});
it('巨花与工坊可破除保护，树之召唤者感应有冷却',()=>{
  for(const room of [1,4]) {
    const {group,leaders}=setup(KINGDOM,room);
    const guards=group.filter(m=>m.ai.role==='mob');
    stepRiftRoom(group);
    expect(leaders[0]!.entity.phaseFloor).toBe(1);
    for(const m of guards.slice(0,room===1?10:7)) m.entity.hp=0;
    stepRiftRoom(group);
    expect(leaders[0]!.entity.phaseFloor).toBeUndefined();
  }
  const {group,leaders}=setup(KINGDOM,2);
  reactToSkill(group);
  const v=leaders[0]!.ai.rift!;
  expect(v.summon).toBe('魔界花');
  v.summon='';
  reactToSkill(group);
  expect(v.summon).toBe('');
});
