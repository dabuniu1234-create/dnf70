import { describe, it, expect } from 'vitest';
import { createWorld } from './combat/combat';
import { createRng, resolveTuning } from './index';
import { createMonsterAi, stepMonsterAi } from './monster-ai';
import { initVillage } from './village-combat';
import { VILLAGE, BELL, CISTERN } from './village-route';
import { advanceDungeonRoom, createDungeonRun, currentRoomPlan } from './dungeon-run';
import { roomExits } from './dungeon-layout';

function setup(name: string, done: number[] = []) {
  const world = createWorld({ tuning: resolveTuning({}), rng: createRng(8), skills: new Map() });
  const hero = world.spawn({ kind: 'player', name: '剑士', pos: { x: 500, y: 70 }, stats: { hp: 5000, maxHp: 5000 } });
  const enemy = world.spawn({ kind: 'enemy', name, team: 'enemy', motion: 'world', pos: { x: 700, y: 70 }, stats: { hp: 2000, maxHp: 2000 } });
  const ai = createMonsterAi(name === '蚀风灾兽' || name === '送葬钟卫' ? 'boss' : 'elite');
  initVillage(enemy, ai, new Set(done));
  ai.cooldownTicks = 0;
  const tick = () => stepMonsterAi(world, enemy, hero, ai, 1 / 60);
  return { world, hero, enemy, ai, tick };
}

describe('痛苦之村', () => {
  it('副首领和密室不结算，返回后不可重复领奖', () => {
    const run = createDungeonRun(VILLAGE);
    expect(run.rooms).toHaveLength(7);
    for (const i of [1,BELL,1,3,CISTERN,3,5,6]) {
      expect(advanceDungeonRoom(run,i)).toBe(true);
      expect(run.cleared).toBe(false);
      if (i===BELL) expect(currentRoomPlan(run).isSubBoss).toBe(true);
      for (const exit of roomExits(run)) {
        if (exit.target>i) expect(run.completed.has(exit.target)).toBe(false);
      }
    }
    advanceDungeonRoom(run);
    expect(run.cleared).toBe(true);
    expect(run.completed.size).toBe(7);
  });
  it.each([[], [BELL], [CISTERN], [BELL,CISTERN]].map(done=>({done})))('祭坛两条支线独立生效 $done', ({done}) => {
    const {world, hero, enemy, ai, tick} = setup('蚀风灾兽',done);
    world.dealWeaponProcDamage(hero,enemy,9999);
    expect(enemy.hp).toBe(1000);
    tick();
    expect(ai.village).toMatchObject({second:true, waves:!done.includes(BELL),pools:!done.includes(CISTERN)});
    expect(enemy.phaseFloor).toBeUndefined();
  });
  it('未净化时祭坛边缘持续伤害，净化后解除', () => {
    for (const done of [[], [CISTERN]]) {
      const { hero, enemy, ai, tick } = setup('蚀风灾兽', done);
      enemy.hp = 1000;
      hero.pos.x = 100;
      ai.village!.time = 59;
      tick();
      expect(hero.hp < 5000).toBe(!done.length);
    }
  });
  it('咒师蓄力可被打断，完成读条才出现分身', () => {
    const { ai, enemy, tick } = setup('灰烬咒师');
    tick();
    enemy.hitstunTicks = 2;
    tick();
    expect(ai.windupTicks).toBe(0);
    expect(ai.village!.summon).toBe(false);
    enemy.hitstunTicks = 0;
    for (let i = 0; i < 89; i++) tick();
    expect(ai.village!.summon).toBe(true);
  });
  it('镜面按距离切换',()=>{
    const {world, hero, enemy, ai, tick} = setup('裂镜公爵');
    tick();
    world.dealWeaponProcDamage(hero,enemy,150);
    expect(enemy.hp).toBe(2000);
    ai.village!.time=359;
    tick();
    world.dealWeaponProcDamage(hero,enemy,150);
    expect(enemy.hp).toBe(1850);
  });
  it.each(['黑水孢子','灰烬咒师','裂镜公爵','送葬钟卫','蚀风灾兽'])('%s 出手不直接扣血，飞行途中可纵向躲开', name => {
    for (const dodge of [false,true]) {
      const {world,hero,enemy,ai,tick} = setup(name);
      if (name === '蚀风灾兽') enemy.hp = 1000;
      for (let i=0; i<120 && !world.projectiles.length; i++) tick();
      expect(world.projectiles).toHaveLength(name === '蚀风灾兽' ? 3 : 1);
      expect(hero.hp).toBe(5000);
      expect(ai.village!.zoneTicks).toBe(0);
      if (dodge) hero.pos.y += 60;
      for (let i=0;i<6;i++) world.step(1/60);
      expect(hero.hp).toBe(5000);
      expect(world.projectiles[0]!.pos.x).toBeLessThan(enemy.pos.x);
      for (let i=0;i<44;i++) world.step(1/60);
      expect(hero.hp).toBe(dodge ? 5000 : 5000-ai.attackDamage);
      expect(world.projectiles).toHaveLength(0);
      if (name === '黑水孢子') {
        expect(ai.village!.zoneTicks).toBe(150);
        expect(ai.village!.zoneY).toBeCloseTo(70);
        if (dodge) expect(ai.village!.zoneX).toBeCloseTo(500);
        else expect(ai.village!.zoneX).toBeGreaterThan(500);
      }
    }
  });
  it('蓄力被打断不会生成弹体', () => {
    const {world,enemy,tick} = setup('黑水孢子');
    for(let i=0;i<44;i++) tick();
    enemy.hitstunTicks=4;
    for(let i=0;i<5;i++) tick();
    expect(world.projectiles).toHaveLength(0);
  });
  it('钟卫两道震波分开发射，第二道可以跳过',()=>{
    const {world,hero,tick}=setup('送葬钟卫');
    for(let i=0;i<56;i++) tick();
    for(let i=0;i<20;i++) world.step(1/60);
    expect(hero.hp).toBeLessThan(5000);
    const hp=hero.hp;
    for(let i=0;i<39;i++) tick();
    expect(world.projectiles).toHaveLength(1);
    for(let i=0;i<22;i++) {
      hero.pos.z=65;
      world.step(1/60);
    }
    expect(hero.hp).toBe(hp);
  });
  it('半血链锤交替飞向两侧',()=>{
    const {world,enemy,ai,tick}=setup('送葬钟卫');
    enemy.hp=1000;
    ai.village!.cycle=1;
    for(let i=0;i<90 && !world.projectiles.length;i++) tick();
    for(let i=0;i<37;i++) tick();
    expect(world.projectiles.map(p=>p.skillId)).toEqual(['village_chain','village_chain']);
    expect(world.projectiles[0]!.vel.x).toBeLessThan(world.projectiles[1]!.vel.x);
  });
});
