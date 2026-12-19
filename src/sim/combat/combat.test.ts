import { describe, expect, it } from 'vitest';
import { BUFF_REGISTRY } from '../../data/buffs';
import { SKILL_REGISTRY, SWORDMASTER_SLOTS } from '../../data/skills';
import { KNOCKBACK_FRICTION } from '../core/body';
import type { BuffDef } from '../core/buffs';
import { canAct, type CombatEntity, type EntitySpawn } from '../core/entity';
import { isStunned } from '../core/state-machine';
import { createEventBus, type SimEvents } from '../events';
import type { Action } from '../input';
import { createRng } from '../rng';
import { defaultTuningValues, resolveTuning } from '../tuning';
import { CombatWorld, GETUP_INVULN_TICKS, MAX_AIRBORNE_Z, type CombatWorldOptions } from './combat';
import { SkillRuntime, NO_MODIFIERS, type SkillDef, type SkillModifiers } from './skills';

const DT = 1 / 60;

/** 测试用技能：无位移的三段近战（数据表里的三段斩带突进，会把英雄带过木桩） */
const MULTI: SkillDef = {
  id: 't_multi',
  name: '测试三段',
  type: 'multi',
  frame: { startup: 5, active: 3, recovery: 10, hits: 3, hitInterval: 4 },
  cooldownTicks: 0,
  mpCost: 0,
  hit: { damagePercent: 100, damageType: 'true', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 0 },
  range: { reach: 60, depth: 44, z0: 0, z1: 60 },
};

function makeWorld(extra: Partial<CombatWorldOptions> = {}, skillDefs: readonly SkillDef[] = [MULTI]) {
  const events = createEventBus<SimEvents>();
  const skills = new Map<string, SkillDef>([...SKILL_REGISTRY, ...skillDefs.map((def) => [def.id, def] as const)]);
  const world = new CombatWorld({ tuning: resolveTuning(defaultTuningValues()), rng: createRng(1), events, skills, buffs: BUFF_REGISTRY, ...extra });
  return { world, events, skills };
}

function spawnHero(world: CombatWorld, x = 200, y = 70, slots: readonly (string | null)[] = SWORDMASTER_SLOTS): CombatEntity {
  return world.spawn({
    kind: 'player',
    name: '剑魂',
    pos: { x, y },
    stats: { hp: 18000, maxHp: 18000, mp: 9000, maxMp: 9000, physicalAtk: 1000, critChance: 0, defense: 0, level: 70 },
    skills: new SkillRuntime(slots),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
}

function spawnDummy(world: CombatWorld, x: number, y = 70, extra: Partial<EntitySpawn> = {}): CombatEntity {
  return world.spawn({ kind: 'dummy', name: '木桩', pos: { x, y }, stats: { hp: 1_000_000, maxHp: 1_000_000, defense: 0 }, body: { hw: 18, hd: 8, z0: 0, z1: 56 }, ...extra });
}

/** 像场景一样驱动：英雄不能行动时由世界积分其运动，再推进世界 */
function drive(world: CombatWorld, hero: CombatEntity, ticks: number, held?: ReadonlySet<Action>): void {
  for (let i = 0; i < ticks; i++) {
    const acting = canAct(hero) && !world.casts.has(hero.id);
    if (!acting) world.stepBody(hero, DT, isStunned(hero.state) ? KNOCKBACK_FRICTION : undefined);
    world.step(DT, held);
  }
}

type HitEvent = SimEvents['combat:hit'];
function collect<T>(events: ReturnType<typeof createEventBus<SimEvents>>, type: keyof SimEvents & string): T[] {
  const out: T[] = [];
  events.on(type, (payload) => {
    out.push(payload as T);
  });
  return out;
}

describe('CombatWorld · 三轴判定', () => {
  it('同纵深同高度 → 命中；隔着纵深 → 打不到；对方在空中高于攻击框 → 打不到', () => {
    const cases = [
      { label: '同线', y: 70, z: 0, expectHit: true },
      { label: '错开纵深 40', y: 110, z: 0, expectHit: false },
      { label: '空中 100', y: 70, z: 100, expectHit: false },
    ] as const;
    for (const c of cases) {
      const { world, events } = makeWorld();
      const hero = spawnHero(world);
      spawnDummy(world, 240, c.y, c.z ? { pos: { x: 240, y: c.y, z: c.z } } : {});
      const hits = collect<HitEvent>(events, 'combat:hit');
      world.tryCast(hero.id, 0);
      drive(world, hero, 10);
      expect(hits.length, c.label).toBe(c.expectHit ? 1 : 0);
    }
  });

  it('攻击框从身体前缘伸出 reach，背对的目标打不到', () => {
    const { world, events } = makeWorld();
    const hero = spawnHero(world);
    hero.facing = -1;
    spawnDummy(world, 240);
    const hits = collect<HitEvent>(events, 'combat:hit');
    world.tryCast(hero.id, 0);
    drive(world, hero, 10);
    expect(hits.length).toBe(0);
  });
});

describe('CombatWorld · 帧时序与顿帧', () => {
  it('普攻一式：第 4 步进入有效帧命中，顿帧 4 tick 内一切冻结，之后收招回到 idle', () => {
    const { world, events } = makeWorld();
    const hero = spawnHero(world);
    const dummy = spawnDummy(world, 240);
    const hits = collect<HitEvent>(events, 'combat:hit');
    const states = collect<SimEvents['entity:state']>(events, 'entity:state');
    const stopStarts = collect<SimEvents['hitstop:start']>(events, 'hitstop:start');
    const stopEnds = collect<SimEvents['hitstop:end']>(events, 'hitstop:end');

    const cast = world.tryCast(hero.id, 0);
    expect('rejected' in cast).toBe(false);
    expect(hero.state).toBe('attack');
    drive(world, hero, 3);
    expect(hits.length).toBe(0);
    drive(world, hero, 1);
    expect(hits.length).toBe(1);
    expect(hits[0]?.damage).toBe(9); // 1000 物攻 × 普攻一式（文档值 154% × BOSS_HP_SCALE = 0.9419%）
    expect(hits[0]?.skillId).toBe('sm_basic_1');
    expect(hits[0]?.tick).toBe(4);
    expect(world.hitStopTicks).toBe(4);
    expect(stopStarts).toHaveLength(1);
    const stunBefore = dummy.hitstunTicks;
    drive(world, hero, 3);
    expect(world.hitStopTicks).toBe(1);
    expect(dummy.hitstunTicks).toBe(stunBefore); // 顿帧期间计时冻结
    drive(world, hero, 12); // 剩余 1 顿帧 + 收招（总 15 帧 + 4 顿帧 = 19 步）
    expect(world.hitStopTicks).toBe(0);
    expect(stopEnds).toHaveLength(1);
    expect(world.casts.size).toBe(0);
    expect(hero.state).toBe('idle');
    drive(world, hero, 5);
    expect(dummy.state).toBe('idle'); // 硬直 14 帧（顿帧后）结束
    expect(states.some((s) => s.id === hero.id && s.to === 'idle')).toBe(true);
  });

  it('多段：按间隔命中 3 次，hitIndex 0→1→2', () => {
    const { world, events } = makeWorld();
    const hero = spawnHero(world, 200, 70, ['t_multi', null, null, null, null, null, null]);
    spawnDummy(world, 240);
    const hits = collect<HitEvent>(events, 'combat:hit');
    world.tryCast(hero.id, 0);
    drive(world, hero, 60);
    expect(hits.map((h) => h.hitIndex)).toEqual([0, 1, 2]);
    // 第 1 段在第 5 步命中；第 2 段 = 5 + active 3 + interval 4 = 12 帧，再加 3 顿帧
    expect(hits[0]?.tick).toBe(5);
    expect(hits[1]?.tick).toBe(15);
    expect(hits[2]?.tick).toBe(25);
  });

  it('顿帧时长缺省由调参 combat.hitStopMs 决定（100ms ≈ 6 tick）', () => {
    const noStop: SkillDef = { ...MULTI, id: 't_nostop', frame: { startup: 2, active: 2, recovery: 2 }, hit: { ...MULTI.hit!, hitstopTicks: undefined } };
    const { world } = makeWorld({ tuning: resolveTuning({ ...defaultTuningValues(), 'combat.hitStopMs': 100 }) }, [noStop]);
    const hero = spawnHero(world, 200, 70, ['t_nostop', null, null, null, null, null, null]);
    spawnDummy(world, 240);
    world.tryCast(hero.id, 0);
    drive(world, hero, 2);
    expect(world.hitStopTicks).toBe(6);
  });
});

describe('CombatWorld · 打击反馈', () => {
  it('击退：目标获得朝向速度，摩擦后总位移≈击退距离（40px）', () => {
    const { world } = makeWorld();
    const hero = spawnHero(world);
    const dummy = spawnDummy(world, 240);
    const startX = dummy.pos.x;
    world.tryCast(hero.id, 0);
    drive(world, hero, 4);
    expect(dummy.state).toBe('hit');
    expect(dummy.vel.x).toBeGreaterThan(0);
    drive(world, hero, 120);
    const moved = dummy.pos.x - startX;
    expect(moved).toBeGreaterThan(38);
    expect(moved).toBeLessThan(42);
    expect(dummy.state).toBe('idle');
  });

  it('浮空 → 落地倒地 → 玩家起身获无敌保护、敌人起身不白嫖 1 秒无敌（防技能视觉命中却丢伤）', () => {
    const { world, events } = makeWorld();
    const hero = spawnHero(world);
    const dummy = spawnDummy(world, 240);
    const hits = collect<HitEvent>(events, 'combat:hit');
    const misses = collect<SimEvents['combat:miss']>(events, 'combat:miss');
    world.tryCast(hero.id, 1); // Z 上挑
    drive(world, hero, 6);
    expect(dummy.state).toBe('airborne');
    expect(dummy.pos.z).toBeGreaterThan(0);
    drive(world, hero, 40);
    expect(dummy.state).toBe('down');
    drive(world, hero, 60);
    expect(dummy.state).toBe('idle');
    // 敌人起身不给 1 秒白嫖无敌，玩家立即追打应正常命中掉血
    expect(dummy.invulnerableTicks).toBe(0);
    const hpBefore = dummy.hp;
    world.tryCast(hero.id, 0);
    drive(world, hero, 10);
    expect(misses.length).toBe(0);
    expect(dummy.hp).toBeLessThan(hpBefore);
    expect(hits.length).toBe(2);

    // 玩家自己倒地起身仍然享有 GETUP_INVULN_TICKS 无敌保护
    hero.knockdownTicks = 2;
    hero.state = 'down';
    drive(world, hero, 3);
    expect(hero.state).toBe('idle');
    expect(hero.invulnerableTicks).toBeGreaterThan(0);
    expect(hero.invulnerableTicks).toBeLessThanOrEqual(GETUP_INVULN_TICKS);
  });

  it('霸体：受击不掉状态但掉血；superArmorBreak 扣完霸体值后破除', () => {
    const breakSkill: SkillDef = { ...MULTI, id: 't_break', frame: { startup: 2, active: 2, recovery: 2 }, hit: { damagePercent: 100, damageType: 'true', hitstunTicks: 10, knockbackDistance: 0, superArmorBreak: 60 } };
    const { world } = makeWorld({}, [breakSkill]);
    const hero = spawnHero(world, 200, 70, ['sm_basic_1', null, null, null, null, null, 't_break']);
    const dummy = spawnDummy(world, 240, 70, { superArmor: true, superArmorHits: 100 });
    world.tryCast(hero.id, 0);
    drive(world, hero, 6);
    expect(dummy.state).toBe('idle');
    expect(dummy.hp).toBeLessThan(dummy.maxHp);
    expect(dummy.superArmor).toBe(true);
    drive(world, hero, 20);
    world.tryCast(hero.id, 6);
    drive(world, hero, 4);
    expect(dummy.superArmorHits).toBe(40);
    expect(dummy.superArmor).toBe(true);
    drive(world, hero, 10);
    world.tryCast(hero.id, 6);
    drive(world, hero, 6);
    expect(dummy.superArmorHits).toBe(0);
    expect(dummy.superArmor).toBe(false);
    expect(dummy.state).toBe('hit');
  });

  it('霸体来自 buff：到期后失去霸体', () => {
    // 测试专属霸体 buff（60 tick）：战斗核心不再依赖剑魂的流心霸体数据（流心系列已删除）
    const armor: BuffDef = { id: 't_super_armor', name: '测试霸体', durationTicks: 60, maxStacks: 1, stackMode: 'refresh', effects: { superArmor: true } };
    const { world } = makeWorld({ buffs: [armor] });
    const hero = spawnHero(world);
    const dummy = spawnDummy(world, 240);
    world.applyBuff(dummy, dummy, 't_super_armor');
    drive(world, hero, 1);
    expect(dummy.superArmor).toBe(true);
    world.tryCast(hero.id, 0);
    drive(world, hero, 6);
    expect(dummy.state).toBe('idle');
    drive(world, hero, 80);
    expect(dummy.superArmor).toBe(false);
    expect(dummy.buffs.has('t_super_armor')).toBe(false);
  });

  it('死亡：hp 归零进入 dead 并发事件，之后的命中被跳过', () => {
    const { world, events } = makeWorld();
    const hero = spawnHero(world);
    // 普攻一式现为 0.9419%（剑魂重构 Boss 10 000 血口径）→ 扁平英雄 9 伤害；木桩 5 HP 一击致死
    const dummy = spawnDummy(world, 240, 70, { stats: { hp: 5, maxHp: 5 } });
    const died = collect<SimEvents['entity:died']>(events, 'entity:died');
    world.tryCast(hero.id, 0);
    drive(world, hero, 6);
    expect(dummy.state).toBe('dead');
    expect(died).toHaveLength(1);
    expect(died[0]).toMatchObject({ id: dummy.id, kind: 'dummy', x: 240, y: 70, z: 0 });
    world.tryCast(hero.id, 0);
    drive(world, hero, 40);
    expect(dummy.hp).toBe(0);
    expect(dummy.state).toBe('dead');
  });

  it('直接倒地（knockdownTicks 无浮空）→ 敌人起身立即可再被命中、玩家起身带无敌', () => {
    const kd: SkillDef = { ...MULTI, id: 't_kd', frame: { startup: 2, active: 2, recovery: 2 }, hit: { damagePercent: 10, damageType: 'true', hitstunTicks: 5, knockdownTicks: 30, knockbackDistance: 0 } };
    const { world } = makeWorld({}, [kd]);
    const hero = spawnHero(world, 200, 70, ['t_kd', null, null, null, null, null, null]);
    const dummy = spawnDummy(world, 240);
    world.tryCast(hero.id, 0);
    drive(world, hero, 4);
    expect(dummy.state).toBe('down');
    drive(world, hero, 36);
    expect(dummy.state).toBe('idle');
    expect(dummy.invulnerableTicks).toBe(0);
  });

  it('全局浮空硬上限：所有技能（含连续超高浮空追打）最高不超过 2.5 倍人物身高（MAX_AIRBORNE_Z = 140）', () => {
    const superLaunch: SkillDef = {
      ...MULTI,
      id: 't_super_launch',
      frame: { startup: 1, active: 1, recovery: 2, hits: 6, hitInterval: 4 },
      range: { reach: 120, depth: 80, z0: 0, z1: 300 },
      hit: { damagePercent: 5, damageType: 'true', hitstunTicks: 10, launchHeight: 240, knockbackDistance: 0 },
    };
    const { world } = makeWorld({}, [superLaunch]);
    const hero = spawnHero(world, 200, 70, ['t_super_launch', null, null, null, null, null, null]);
    const dummy = spawnDummy(world, 240);
    world.tryCast(hero.id, 0);
    let maxZ = 0;
    for (let i = 0; i < 80; i++) {
      drive(world, hero, 1);
      if (dummy.pos.z > maxZ) maxZ = dummy.pos.z;
    }
    expect(maxZ).toBeGreaterThan(100);
    expect(maxZ).toBeLessThanOrEqual(MAX_AIRBORNE_Z);
  });
});

describe('CombatWorld · 技能运行时', () => {
  it('冷却与 MP：施放后进冷却并扣 MP；冷却中 / MP 不足 / 施放中未到取消窗 被拒绝', () => {
    const { world, events } = makeWorld();
    const hero = spawnHero(world);
    spawnDummy(world, 240);
    const rejected = collect<SimEvents['skill:rejected']>(events, 'skill:rejected');
    const cast = world.tryCast(hero.id, 1);
    expect('rejected' in cast).toBe(false);
    expect(hero.mp).toBe(9000 - 15);
    expect(hero.skills?.remaining('sm_uppercut')).toBe(120);
    const busyNow = world.tryCast(hero.id, 1);
    expect('rejected' in busyNow && busyNow.rejected).toBe('busy');
    drive(world, hero, 30);
    const cooling = world.tryCast(hero.id, 1);
    expect('rejected' in cooling && cooling.rejected).toBe('cooldown');
    drive(world, hero, 100);
    expect(hero.skills?.remaining('sm_uppercut')).toBe(0);
    hero.mp = 5;
    const noMp = world.tryCast(hero.id, 1);
    expect('rejected' in noMp && noMp.rejected).toBe('mp');
    expect(rejected.map((r) => r.reason)).toEqual(['busy', 'cooldown', 'mp']);
  });

  it('空中限制：airOk 的普攻可空中放，不 airOk 的技能被拒', () => {
    const { world } = makeWorld();
    const hero = spawnHero(world);
    hero.onGround = false;
    hero.pos.z = 50;
    expect('rejected' in world.tryCast(hero.id, 1)).toBe(true);
    expect('rejected' in world.tryCast(hero.id, 0)).toBe(false);
  });

  it('普攻连段：取消窗口前按攻击 = busy，窗口后接二式', () => {
    const { world } = makeWorld();
    const hero = spawnHero(world);
    spawnDummy(world, 240);
    world.tryCast(hero.id, 0);
    drive(world, hero, 3);
    const early = world.tryCast(hero.id, 0);
    expect('rejected' in early && early.rejected).toBe('busy');
    drive(world, hero, 7); // 到第 6 帧（含 4 顿帧）
    const next = world.tryCast(hero.id, 0);
    expect('rejected' in next).toBe(false);
    expect('skillId' in next && next.skillId).toBe('sm_basic_2');
    expect(hero.state).toBe('attack');
  });

  it('蓄力：按住技能键停留在施放帧并累积伤害加成，蓄满自动继续', () => {
    const { world, events } = makeWorld();
    const hero = spawnHero(world);
    spawnDummy(world, 240);
    const hits = collect<HitEvent>(events, 'combat:hit');
    world.tryCast(hero.id, 4); // D 拔刀斩
    const held = new Set<Action>(['skill4']);
    drive(world, hero, 20, held);
    expect(world.casts.get(hero.id)?.chargedTicks).toBe(20);
    expect(world.casts.get(hero.id)?.frame).toBe(0);
    drive(world, hero, 30, held);
    expect(world.casts.get(hero.id)?.chargedTicks).toBe(40);
    drive(world, hero, 40);
    expect(hits.length).toBe(2);
    const base = 9.4312 * 10; // 1000 物攻 × 拔刀斩总（文档值 1542% × BOSS_HP_SCALE = 9.4312%，两段合计）
    const chargedTotal = hits.reduce((sum, h) => sum + h.damage, 0);
    expect(Math.abs(chargedTotal - Math.round(base * 1.6))).toBeLessThanOrEqual(2);
    const { world: w2, events: e2 } = makeWorld();
    const hero2 = spawnHero(w2);
    spawnDummy(w2, 240);
    const hits2 = collect<HitEvent>(e2, 'combat:hit');
    w2.tryCast(hero2.id, 4);
    drive(w2, hero2, 40);
    const plainTotal = hits2.reduce((sum, h) => sum + h.damage, 0);
    expect(Math.abs(plainTotal - Math.round(base))).toBeLessThanOrEqual(2);
  });

  it('投射物：起手后生成，飞行命中远处目标；穿透可连中两个', () => {
    const pierceProj: SkillDef = {
      ...MULTI,
      id: 't_pierce_proj',
      type: 'projectile',
      frame: { startup: 12, active: 2, recovery: 12 },
      hit: { damagePercent: 7.2, damageType: 'physical', hitstunTicks: 10, hitstopTicks: 0, knockbackDistance: 0 },
      projectile: { speed: 720, radius: 36, lifetimeTicks: 60, pierce: true },
    };
    const { world, events } = makeWorld({}, [pierceProj]);
    const hero = spawnHero(world, 200, 70, ['t_pierce_proj', null, null, null, null, null, null]);
    const far1 = spawnDummy(world, 520);
    const far2 = spawnDummy(world, 760);
    const hits = collect<HitEvent>(events, 'combat:hit');
    const spawned = collect<SimEvents['projectile:spawn']>(events, 'projectile:spawn');
    const ended = collect<SimEvents['projectile:end']>(events, 'projectile:end');
    world.tryCast(hero.id, 0);
    drive(world, hero, 15);
    expect(world.projectiles.length).toBe(1);
    drive(world, hero, 8);
    expect(spawned).toHaveLength(1);
    drive(world, hero, 90);
    expect(hits.map((h) => h.targetId).sort()).toEqual([far1.id, far2.id].sort());
    expect(hits.every((h) => h.damage === 72)).toBe(true); // 1000 物攻 × 7.2%
    expect(world.projectiles.length).toBe(0);
    expect(ended).toHaveLength(1);
  });

  it('区域：每 hitInterval 对范围内目标结算一次，持续 ticks 后消失', () => {
    const area: SkillDef = { ...MULTI, id: 't_area', type: 'area', frame: { startup: 3, active: 2, recovery: 10 }, hit: { damagePercent: 10, damageType: 'true', hitstunTicks: 3, hitstopTicks: 0, knockbackDistance: 0 }, area: { radius: 120, ticks: 30, hitInterval: 10, followCaster: true } };
    const { world, events } = makeWorld({}, [area]);
    const hero = spawnHero(world, 200, 70, ['t_area', null, null, null, null, null, null]);
    spawnDummy(world, 260);
    const hits = collect<HitEvent>(events, 'combat:hit');
    const ended = collect<SimEvents['area:end']>(events, 'area:end');
    world.tryCast(hero.id, 0);
    drive(world, hero, 5);
    expect(world.areas.length).toBe(1);
    drive(world, hero, 40);
    expect(world.areas.length).toBe(0);
    expect(ended).toHaveLength(1);
    expect(hits.filter((h) => h.skillId === 't_area').map((h) => h.hitIndex)).toEqual([0, 0, 1, 2]); // 近战窗口 1 次 + 区域 3 次
  });

  it('抓取：目标被控制并跟随抓取者，抓取时间到后释放', () => {
    const grab: SkillDef = { ...MULTI, id: 't_grab', type: 'grab', frame: { startup: 2, active: 2, recovery: 20 }, hit: { damagePercent: 10, damageType: 'true', hitstunTicks: 5, grabTicks: 40, knockbackDistance: 0, hitstopTicks: 0 } };
    const { world } = makeWorld({}, [grab]);
    const hero = spawnHero(world, 200, 70, ['t_grab', null, null, null, null, null, null]);
    const dummy = spawnDummy(world, 240);
    world.tryCast(hero.id, 0);
    drive(world, hero, 4);
    expect(dummy.grabbedById).toBe(hero.id);
    hero.pos.x = 500;
    drive(world, hero, 5);
    expect(dummy.pos.x).toBe(500 + 16 + 18 + 4);
    drive(world, hero, 45);
    expect(dummy.grabbedById).toBeUndefined();
    expect(dummy.state).toBe('idle');
  });

  it('自身 buff：施放时上 buff，聚合后影响攻击力', () => {
    const buffSkill: SkillDef = { id: 't_buff', name: '破极兵刃', type: 'buff', frame: { startup: 2, active: 1, recovery: 2 }, cooldownTicks: 0, mpCost: 0, selfBuffId: 'sm_poji' };
    const { world, events } = makeWorld({}, [buffSkill]);
    const hero = spawnHero(world, 200, 70, ['sm_basic_1', 't_buff', null, null, null, null, null]);
    const added = collect<SimEvents['buff:added']>(events, 'buff:added');
    const cast = world.tryCast(hero.id, 1);
    expect('rejected' in cast).toBe(false);
    expect(hero.buffs.has('sm_poji')).toBe(true);
    expect(added).toEqual([{ id: hero.id, buffId: 'sm_poji', stacks: 1 }]);
    expect(hero.buffs.aggregate(BUFF_REGISTRY).atkAdd).toBe(252);
  });

  it('技能霸体：施放期间霸体，结束后恢复', () => {
    const { world } = makeWorld();
    const hero = spawnHero(world);
    spawnDummy(world, 240);
    world.tryCast(hero.id, 5); // F 幻影剑舞 superArmorTicks 90
    drive(world, hero, 12);
    expect(hero.superArmor).toBe(true);
    drive(world, hero, 150);
    expect(hero.superArmor).toBe(false);
  });

  it('debuff：命中附加出血，持续伤害按跳结算', () => {
    const bleed: SkillDef = { ...MULTI, id: 't_bleed', hit: { ...MULTI.hit!, hitstopTicks: 0, debuffId: 'sm_bleed' } };
    const { world, events } = makeWorld({}, [bleed]);
    const hero = spawnHero(world, 200, 70, ['t_bleed', null, null, null, null, null, null]);
    const dummy = spawnDummy(world, 240);
    const ticks = collect<SimEvents['buff:tick']>(events, 'buff:tick');
    world.tryCast(hero.id, 0);
    drive(world, hero, 200);
    expect(dummy.buffs.has('sm_bleed')).toBe(false); // 3s 后到期
    expect(ticks.length).toBe(6);
    expect(ticks.every((t) => t.damage === 1106)).toBe(true);
  });
});

describe('CombatWorld · 修改器（异界套接口）', () => {
  it('damagePct / cooldownPct / mpPct 生效', () => {
    const table: Record<string, SkillModifiers> = {
      sm_basic_1: { ...NO_MODIFIERS, damagePct: 50 },
      sm_uppercut: { ...NO_MODIFIERS, cooldownPct: -50, mpPct: -100 },
    };
    const { world, events } = makeWorld({ modifiers: (id) => table[id] ?? NO_MODIFIERS });
    const hero = spawnHero(world);
    spawnDummy(world, 240);
    const hits = collect<HitEvent>(events, 'combat:hit');
    world.tryCast(hero.id, 0);
    drive(world, hero, 10);
    expect(hits[0]?.damage).toBe(14); // 9 × 1.5
    world.tryCast(hero.id, 1);
    expect(hero.skills?.remaining('sm_uppercut')).toBe(60);
    expect(hero.mp).toBe(9000); // mpPct -100 → 免费
  });

  it('hitsPct 增加段数、rangePct 增加攻击范围（同一技能与无修改器对照）', () => {
    const mods: Record<string, SkillModifiers> = { t_multi: { ...NO_MODIFIERS, hitsPct: 100, rangePct: 100 } };
    const runCase = (withMods: boolean): { hitCount: number; farHit: boolean } => {
      const { world, events } = makeWorld(withMods ? { modifiers: (id) => mods[id] ?? NO_MODIFIERS } : {});
      const hero = spawnHero(world, 200, 70, ['t_multi', null, null, null, null, null, null]);
      const near = spawnDummy(world, 240);
      const far = spawnDummy(world, 300); // 无修改器时打不到（前缘 216 + reach 60 + 半宽 18 = 294）
      const hits = collect<HitEvent>(events, 'combat:hit');
      world.tryCast(hero.id, 0);
      drive(world, hero, 120);
      return { hitCount: hits.filter((h) => h.targetId === near.id).length, farHit: hits.some((h) => h.targetId === far.id) };
    };
    expect(runCase(false)).toEqual({ hitCount: 3, farHit: false });
    expect(runCase(true)).toEqual({ hitCount: 6, farHit: true });
  });

  it('伤害函数可注入（公式层替换点）', () => {
    // 注入函数直接返回 damagePercent（× 100 取整避免一式 0.9419% 被取整成 1 而掩盖替换点）
    const { world, events } = makeWorld({ damage: (ctx) => ({ amount: Math.round((ctx.hit.damagePercent ?? 0) * 100), crit: false }) });
    const hero = spawnHero(world);
    spawnDummy(world, 240);
    const hits = collect<HitEvent>(events, 'combat:hit');
    world.tryCast(hero.id, 0);
    drive(world, hero, 6);
    expect(hits[0]?.damage).toBe(94); // 一式 0.9419% × 100
  });
});

describe('CombatWorld · P0 基础职业机制原语（HoT / 开关减伤 / 受击脱身）', () => {
  it('HoT 持续回血按间隔回复并触发 buff:heal，不超过 maxHp，死亡实体不回血', () => {
    const hotBuff: BuffDef = {
      id: 't_hot',
      name: '测试缓回',
      durationTicks: 120,
      maxStacks: 1,
      stackMode: 'refresh',
      effects: {},
      hotIntervalTicks: 30,
      hotHealPct: 10,
    };
    const healSkill: SkillDef = {
      id: 't_heal',
      name: '测试缓回技',
      type: 'buff',
      frame: { startup: 2, active: 2, recovery: 4 },
      cooldownTicks: 0,
      mpCost: 0,
      selfBuffId: 't_hot',
    };
    const { world, events } = makeWorld({ buffs: [...BUFF_REGISTRY.values(), hotBuff] }, [healSkill]);
    const hero = spawnHero(world, 200, 70, ['t_heal']);
    hero.hp = 12000;
    const heals = collect<SimEvents['buff:heal']>(events, 'buff:heal');
    world.tryCast(hero.id, 0);
    drive(world, hero, 125);
    expect(heals).toHaveLength(4);
    expect(heals.map((h) => h.amount)).toEqual([1800, 1800, 1800, 600]);
    expect(hero.hp).toBe(18000);

    // 死亡后不再触发回血
    hero.hp = 1000;
    world.tryCast(hero.id, 0);
    hero.hp = 0;
    hero.state = 'dead';
    const beforeCount = heals.length;
    drive(world, hero, 60);
    expect(heals.length).toBe(beforeCount);
    expect(hero.hp).toBe(0);
  });

  it('toggleSelfBuff：首次开启减伤 20%，再次施放关闭并触发 buff:ended', () => {
    const shieldBuff: BuffDef = {
      id: 't_toggle_shield',
      name: '测试护盾',
      durationTicks: 0,
      maxStacks: 1,
      stackMode: 'refresh',
      effects: { defensePct: 20 },
    };
    const shieldSkill: SkillDef = {
      id: 't_shield',
      name: '测试护盾技',
      type: 'buff',
      frame: { startup: 2, active: 2, recovery: 4 },
      cooldownTicks: 0,
      mpCost: 0,
      selfBuffId: 't_toggle_shield',
      toggleSelfBuff: true,
    };
    const { world, events } = makeWorld({ buffs: [...BUFF_REGISTRY.values(), shieldBuff] }, [shieldSkill]);
    const hero = spawnHero(world, 200, 70, ['t_shield']);
    const ended = collect<SimEvents['buff:ended']>(events, 'buff:ended');
    world.tryCast(hero.id, 0);
    expect(hero.buffs.has('t_toggle_shield')).toBe(true);
    expect(hero.buffs.aggregate(world.buffs).defensePct).toBe(20);

    drive(world, hero, 10);
    world.tryCast(hero.id, 0);
    expect(hero.buffs.has('t_toggle_shield')).toBe(false);
    expect(ended.some((e) => e.id === hero.id && e.buffId === 't_toggle_shield')).toBe(true);
  });

  it('castWhileHit + onlyWhileHit：站立不可放，hit/down 可脱身并后撤无敌；被抓或眩晕不可放', () => {
    const stunBuff: BuffDef = { id: 't_stun', name: '测试眩晕', durationTicks: 60, maxStacks: 1, stackMode: 'refresh', effects: { stun: true } };
    const escapeSkill: SkillDef = {
      id: 't_escape',
      name: '测试替身',
      type: 'dash',
      frame: { startup: 1, active: 2, recovery: 6 },
      cooldownTicks: 0,
      mpCost: 0,
      dash: { distance: -100, frames: 5 },
      invulnerableTicks: 20,
      castWhileHit: true,
      onlyWhileHit: true,
    };
    const { world } = makeWorld({ buffs: [...BUFF_REGISTRY.values(), stunBuff] }, [escapeSkill]);
    const hero = spawnHero(world, 300, 70, [null, 't_escape']);

    // idle 时拒绝
    expect(world.tryCast(hero.id, 1)).toMatchObject({ rejected: 'state' });

    // hit 时可脱身并向后撤（facing = 1 → x 减小）
    hero.state = 'hit';
    hero.hitstunTicks = 30;
    const xBefore = hero.pos.x;
    expect('rejected' in world.tryCast(hero.id, 1)).toBe(false);
    expect(hero.state).toBe('skill');
    expect(hero.hitstunTicks).toBe(0);
    expect(hero.invulnerableTicks).toBe(20);
    drive(world, hero, 12);
    expect(hero.pos.x).toBeLessThan(xBefore - 50);

    // down 时也可脱身
    hero.state = 'down';
    hero.knockdownTicks = 30;
    expect('rejected' in world.tryCast(hero.id, 1)).toBe(false);
    drive(world, hero, 12);

    // 被抓取时拒绝
    hero.state = 'hit';
    hero.grabbedById = 999;
    expect(world.tryCast(hero.id, 1)).toMatchObject({ rejected: 'state' });
    hero.grabbedById = undefined;

    // 眩晕 buff 时拒绝
    hero.buffs.add(stunBuff, 1);
    expect(world.tryCast(hero.id, 1)).toMatchObject({ rejected: 'state' });
  });
});
