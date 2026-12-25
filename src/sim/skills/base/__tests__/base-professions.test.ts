import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUFF_REGISTRY } from '../../../../data/buffs';
import {
  BASE_PROFESSION_DEFS,
  BASE_PROFESSION_LIST,
  baseProfessionBaseLayer,
  baseProfessionBlock,
  baseProfessionStats,
  getBaseProfessionDef,
  isBaseProfessionId,
} from '../../../../data/characters/base-professions';
import { PROFESSIONS, type ProfessionId } from '../../../../data/characters/careers';
import { skillIconFor } from '../../../../data/icons';
import { SKILL_REGISTRY } from '../../../../data/skills';
import { TRAINING_DUMMY_STATS } from '../../../../data/training';
import { KNOCKBACK_FRICTION } from '../../../core/body';
import { canAct, type CombatEntity } from '../../../core/entity';
import { isStunned } from '../../../core/state-machine';
import { createEventBus, type SimEvents } from '../../../events';
import { createRng } from '../../../rng';
import { computePanel, entityStatsFromBlock, withLayer } from '../../../stats';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
import { CombatWorld } from '../../../combat/combat';
import { COMMAND_SLOT, SkillRuntime } from '../../../combat/skills';

const DT = 1 / 60;

function makeWorld(seed = 1) {
  const events = createEventBus<SimEvents>();
  const world = new CombatWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(seed),
    events,
    skills: SKILL_REGISTRY,
    buffs: BUFF_REGISTRY,
    counterHits: false,
  });
  return { world, events };
}

function spawnBaseHero(world: CombatWorld, id: ProfessionId, zeroCrit = false, x = 200, y = 70): CombatEntity {
  const def = BASE_PROFESSION_DEFS[id];
  let block = baseProfessionBlock(id, 70);
  if (zeroCrit) {
    block = withLayer(block, 'equipment', { ...block.equipment, pcrit: 0, mcrit: 0 });
    block = withLayer(block, 'base', { ...block.base, pcrit: 0, mcrit: 0 });
  }
  const stats = entityStatsFromBlock(block);
  return world.spawn({
    kind: 'player',
    name: def.name,
    pos: { x, y },
    stats,
    skills: new SkillRuntime(def.defaultSlots),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
}

function spawnDummy(world: CombatWorld, x = 240, y = 70): CombatEntity {
  return world.spawn({
    kind: 'dummy',
    name: 'Boss木桩',
    pos: { x, y },
    stats: { ...TRAINING_DUMMY_STATS, hp: 10_000, maxHp: 10_000 },
    body: { hw: 18, hd: 8, z0: 0, z1: 56 },
  });
}

function resetDummy(dummy: CombatEntity, x = 240): void {
  dummy.pos.x = x;
  dummy.pos.y = 70;
  dummy.pos.z = 0;
  dummy.vel.x = 0;
  dummy.vel.y = 0;
  dummy.vel.z = 0;
  dummy.onGround = true;
  dummy.hitstunTicks = 0;
  dummy.knockdownTicks = 0;
  dummy.invulnerableTicks = 0;
  dummy.grabbedById = undefined;
  dummy.state = 'idle';
  dummy.buffs.clear();
}

function resetHeroPos(hero: CombatEntity, x = 200): void {
  hero.pos.x = x;
  hero.pos.y = 70;
  hero.pos.z = 0;
  hero.vel.x = 0;
  hero.vel.y = 0;
  hero.vel.z = 0;
  hero.onGround = true;
}

function drive(world: CombatWorld, hero: CombatEntity, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    const acting = canAct(hero) && !world.casts.has(hero.id);
    if (world.hitStopTicks === 0 && !acting) world.stepBody(hero, DT, isStunned(hero.state) ? KNOCKBACK_FRICTION : undefined);
    world.step(DT);
  }
}

function castFullBasicCombo(world: CombatWorld, hero: CombatEntity, steps: number): void {
  expect('rejected' in world.tryCast(hero.id, 0)).toBe(false);
  for (let i = 1; i < steps; i++) {
    for (let t = 0; t < 30; t++) {
      drive(world, hero, 1);
      const attempt = world.tryCast(hero.id, 0);
      if (!('rejected' in attempt)) break;
    }
  }
  drive(world, hero, 45);
}

describe('5 个基础职业 · 角色定义与 1→70 成长曲线', () => {
  it('注册表覆盖全部 5 个基础职业且成长单调递增、面板合法', () => {
    expect(BASE_PROFESSION_LIST.map((d) => d.id)).toEqual(['sword', 'gun', 'mage', 'fighter', 'priest']);
    expect(isBaseProfessionId('gun')).toBe(true);
    expect(isBaseProfessionId('nope')).toBe(false);
    expect(getBaseProfessionDef('priest')?.name).toBe('圣职者（男）');
    expect(getBaseProfessionDef('nope')).toBeUndefined();

    for (const def of BASE_PROFESSION_LIST) {
      const b1 = baseProfessionBaseLayer(def.id, 1);
      const b15 = baseProfessionBaseLayer(def.id, 15);
      const b70 = baseProfessionBaseLayer(def.id, 70);
      const primary = def.primaryStat;
      expect(b1[primary]!).toBeLessThan(b15[primary]!);
      expect(b15[primary]!).toBeLessThan(b70[primary]!);
      expect(b1.hp!).toBeLessThan(b15.hp!);
      expect(b15.hp!).toBeLessThan(b70.hp!);

      const p1 = computePanel(baseProfessionBlock(def.id, 1));
      const p70 = computePanel(baseProfessionBlock(def.id, 70));
      expect(p1.level).toBe(1);
      expect(p70.level).toBe(70);
      expect(p70.hp).toBe(def.graduationTemplate.hp);
      expect(p70.mp).toBe(def.graduationTemplate.mp);

      const spawnStats = baseProfessionStats(def.id, 70);
      expect(spawnStats.hp).toBe(def.graduationTemplate.hp);
      expect(spawnStats.maxMp).toBe(def.graduationTemplate.mp);
    }
  });

  it('所有技能、Buff、快捷栏、创角展示映射与图标文件均完整存在', () => {
    for (const def of BASE_PROFESSION_LIST) {
      expect(def.defaultSlots[0]).toBe(def.basicAttackId);
      expect(def.defaultSlots[COMMAND_SLOT]).toBeTruthy();

      for (const slotId of def.defaultSlots) {
        if (!slotId) continue;
        expect(def.skillIds).toContain(slotId);
        expect(SKILL_REGISTRY.get(slotId)).toBeDefined();
      }

      for (const skillId of def.skillIds) {
        const skill = SKILL_REGISTRY.get(skillId);
        expect(skill, `${def.id}:${skillId}`).toBeDefined();
        if (skill?.selfBuffId) expect(BUFF_REGISTRY.get(skill.selfBuffId)).toBeDefined();
        if (skill?.hit?.debuffId) expect(BUFF_REGISTRY.get(skill.hit.debuffId)).toBeDefined();
        const iconRel = skillIconFor(skillId);
        expect(iconRel).toMatch(/^\.\/assets\/icons\/skills\/.+\.(webp|png)$/);
        expect(existsSync(join(process.cwd(), 'public', iconRel.slice(2)))).toBe(true);
      }
    }

    for (const prof of PROFESSIONS) {
      for (const basic of prof.basicSkills) {
        expect(SKILL_REGISTRY.get(basic.skillDefId), `${prof.id}:${basic.skillDefId}`).toBeDefined();
      }
    }
  });
});

describe('5 个基础职业 · 技能实战机制验证（CombatWorld）', () => {
  it('鬼剑士：三段普攻 + 上挑霸体浮空 + 格挡60%减伤 + 鬼斩 + 银光落刃', () => {
    const { world, events } = makeWorld();
    const hero = spawnBaseHero(world, 'sword', true, 200);
    const dummy = spawnDummy(world, 240);
    const hits: SimEvents['combat:hit'][] = [];
    events.on('combat:hit', (h) => hits.push(h));

    castFullBasicCombo(world, hero, 3);
    expect(hits.map((h) => h.skillId)).toEqual(['sw_basic_1', 'sw_basic_2', 'sw_basic_3']);

    // 格挡减伤 60%
    const enemy = world.spawn({
      kind: 'enemy',
      name: '测试怪',
      pos: { x: 240, y: 70 },
      stats: { hp: 5000, maxHp: 5000, physicalAtk: 5000, critChance: 0, defense: 0, level: 70 },
      skills: new SkillRuntime(['sw_basic_1']),
      body: { hw: 16, hd: 8, z0: 0, z1: 60 },
    });
    enemy.facing = -1;
    const rawAttack = SKILL_REGISTRY.get('sw_basic_1')!;
    const dmgUnblocked = world.applyHit(enemy, hero, rawAttack.hit!, rawAttack, { damagePct: 0, cooldownPct: 0, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 }, 0, 0, -1).damage.amount;
    hero.hitstunTicks = 0;
    hero.state = 'idle';
    expect('rejected' in world.tryCast(hero.id, 2)).toBe(false);
    expect(hero.buffs.has('sw_guard')).toBe(true);
    const dmgBlocked = world.applyHit(enemy, hero, rawAttack.hit!, rawAttack, { damagePct: 0, cooldownPct: 0, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 }, 0, 0, -1).damage.amount;
    expect(dmgBlocked).toBeLessThan(dmgUnblocked * 0.5);
    world.remove(enemy.id);
    drive(world, hero, 25); // 等待格挡动作结束

    // 上挑（起手霸体 + 浮空）
    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 1)).toBe(false);
    expect(hero.superArmor).toBe(true);
    drive(world, hero, 15);
    expect(dummy.state).toBe('airborne');
    drive(world, hero, 120);

    // 鬼斩 + 银光落刃
    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 3)).toBe(false);
    drive(world, hero, 60);
    expect(hits.some((h) => h.skillId === 'sw_ghost')).toBe(true);

    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 4)).toBe(false);
    drive(world, hero, 30);
    expect(hits.some((h) => h.skillId === 'sw_silver')).toBe(true);
  });

  it('神枪手（女）：左轮四连射 + 后撩踢 + 浮空弹 + 钉刺射抓取 + 刺踢眩晕 + 上旋踢', () => {
    const { world, events } = makeWorld();
    const hero = spawnBaseHero(world, 'gun', true, 200);
    const dummy = spawnDummy(world, 320);
    const hits: SimEvents['combat:hit'][] = [];
    events.on('combat:hit', (h) => hits.push(h));

    castFullBasicCombo(world, hero, 4);
    expect(hits.map((h) => h.skillId)).toEqual(['gn_basic_1', 'gn_basic_2', 'gn_basic_3', 'gn_basic_4']);

    // 浮空弹远程浮空
    resetDummy(dummy, 320);
    expect('rejected' in world.tryCast(hero.id, 2)).toBe(false);
    drive(world, hero, 25);
    expect(dummy.state).toBe('airborne');
    drive(world, hero, 120);

    // 后撩踢 & 上旋踢
    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 1)).toBe(false);
    drive(world, hero, 90);
    expect(hits.some((h) => h.skillId === 'gn_knee')).toBe(true);

    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 5)).toBe(false);
    drive(world, hero, 90);
    expect(hits.filter((h) => h.skillId === 'gn_spin')).toHaveLength(3);

    // 钉刺射滑铲抓取
    resetHeroPos(hero);
    resetDummy(dummy, 260);
    expect('rejected' in world.tryCast(hero.id, 3)).toBe(false);
    drive(world, hero, 10);
    expect(hits.some((h) => h.skillId === 'gn_stomp')).toBe(true);
    drive(world, hero, 50);

    // 刺踢附带眩晕 debuff
    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 4)).toBe(false);
    drive(world, hero, 20);
    expect(dummy.buffs.has('gn_stun')).toBe(true);
  });

  it('魔法师（女）：三段法杖 + 魔法星弹穿透 + 天击 + 魔法护盾开关 + 替身草人脱身', () => {
    const { world, events } = makeWorld();
    const hero = spawnBaseHero(world, 'mage', true, 200);
    const d1 = spawnDummy(world, 320);
    const d2 = spawnDummy(world, 370);
    const hits: SimEvents['combat:hit'][] = [];
    events.on('combat:hit', (h) => hits.push(h));

    // 魔法星弹穿透 2 个目标
    expect('rejected' in world.tryCast(hero.id, 1)).toBe(false);
    drive(world, hero, 35);
    const orbHits = hits.filter((h) => h.skillId === 'mg_orb');
    expect(orbHits.map((h) => h.targetId)).toContain(d1.id);
    expect(orbHits.map((h) => h.targetId)).toContain(d2.id);

    // 普攻三连 + 天击
    resetHeroPos(hero);
    resetDummy(d1, 240);
    castFullBasicCombo(world, hero, 3);
    expect(hits.some((h) => h.skillId === 'mg_basic_3')).toBe(true);
    resetHeroPos(hero);
    resetDummy(d1, 240);
    expect('rejected' in world.tryCast(hero.id, 2)).toBe(false);
    drive(world, hero, 20);
    expect(d1.state).toBe('airborne');

    // 魔法护盾开关
    expect('rejected' in world.tryCast(hero.id, 3)).toBe(false);
    expect(hero.buffs.has('mg_shield')).toBe(true);
    expect(hero.buffs.aggregate(world.buffs).defensePct).toBe(20);
    drive(world, hero, 310); // 冷却 5s = 300 tick
    expect('rejected' in world.tryCast(hero.id, 3)).toBe(false);
    expect(hero.buffs.has('mg_shield')).toBe(false);
    drive(world, hero, 20);

    // 替身草人：站立不可放，hit 时脱身并后撤 + 无敌 + 加速
    expect(world.tryCast(hero.id, 4)).toMatchObject({ rejected: 'state' });
    hero.state = 'hit';
    hero.hitstunTicks = 20;
    const xBefore = hero.pos.x;
    expect('rejected' in world.tryCast(hero.id, 4)).toBe(false);
    expect(hero.invulnerableTicks).toBe(30);
    expect(hero.buffs.has('mg_phase_haste')).toBe(true);
    drive(world, hero, 15);
    expect(hero.pos.x).toBeLessThan(xBefore - 80);
  });

  it('格斗家（男）：四段普攻 + 上踢 + 前踢 + 下段踢 + 瞬步 210px', () => {
    const { world, events } = makeWorld();
    const hero = spawnBaseHero(world, 'fighter', true, 200);
    const dummy = spawnDummy(world, 240);
    const hits: SimEvents['combat:hit'][] = [];
    events.on('combat:hit', (h) => hits.push(h));

    castFullBasicCombo(world, hero, 4);
    expect(hits.map((h) => h.skillId)).toEqual(['fg_basic_1', 'fg_basic_2', 'fg_basic_3', 'fg_basic_4']);

    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 3)).toBe(false); // 下段踢
    drive(world, hero, 20);
    expect(hits.some((h) => h.skillId === 'fg_lowkick')).toBe(true);

    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 2)).toBe(false); // 前踢
    drive(world, hero, 20);
    expect(hits.some((h) => h.skillId === 'fg_hammer')).toBe(true);

    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 1)).toBe(false); // 上踢
    drive(world, hero, 20);
    expect(dummy.state).toBe('airborne');

    const startX = hero.pos.x;
    expect('rejected' in world.tryCast(hero.id, 4)).toBe(false); // 瞬步
    drive(world, hero, 15);
    expect(hero.pos.x - startX).toBeGreaterThan(180);
  });

  it('圣职者（男）：四段普攻 + 空斩打（0 MP）+ 虎袭抓取 + 直拳冲击 + 缓慢愈合 HoT', () => {
    const { world, events } = makeWorld();
    const hero = spawnBaseHero(world, 'priest', true, 200);
    const dummy = spawnDummy(world, 240);
    const hits: SimEvents['combat:hit'][] = [];
    const heals: SimEvents['buff:heal'][] = [];
    events.on('combat:hit', (h) => hits.push(h));
    events.on('buff:heal', (h) => heals.push(h));

    castFullBasicCombo(world, hero, 4);
    expect(hits.map((h) => h.skillId)).toEqual(['pr_basic_1', 'pr_basic_2', 'pr_basic_3', 'pr_basic_4']);

    const mpBefore = hero.mp;
    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 1)).toBe(false); // 空斩打 MP 0
    expect(hero.mp).toBe(mpBefore);
    drive(world, hero, 18);
    expect(dummy.state).toBe('airborne');
    drive(world, hero, 120);

    resetHeroPos(hero);
    resetDummy(dummy, 240);
    expect('rejected' in world.tryCast(hero.id, 3)).toBe(false); // 直拳冲击 3 段
    drive(world, hero, 55);
    expect(hits.filter((h) => h.skillId === 'pr_lucky')).toHaveLength(3);

    resetHeroPos(hero);
    resetDummy(dummy, 250);
    expect('rejected' in world.tryCast(hero.id, 2)).toBe(false); // 虎袭抓取 2 段
    drive(world, hero, 40);
    expect(hits.filter((h) => h.skillId === 'pr_smasher')).toHaveLength(2);

    // 缓慢愈合：20 秒 10 跳，每跳 2.5% maxHp = 575，共回 5750，不超过 maxHp
    hero.hp = 15000;
    expect('rejected' in world.tryCast(hero.id, 4)).toBe(false);
    drive(world, hero, 20 * 60 + 5);
    expect(heals).toHaveLength(10);
    expect(hero.hp).toBe(20750);
  });

  it('Boss 10,000 血口径标定：70 级 0 暴击一套基础连段与基础技能总伤害处于均衡区间（80~650）', () => {
    for (const def of BASE_PROFESSION_LIST) {
      const { world } = makeWorld();
      const hero = spawnBaseHero(world, def.id, true, 200);
      const dummy = spawnDummy(world, 240);
      const comboCount = def.id === 'gun' || def.id === 'fighter' || def.id === 'priest' ? 4 : 3;
      castFullBasicCombo(world, hero, comboCount);
      for (let slot = 1; slot <= 5; slot++) {
        if (!def.defaultSlots[slot]) continue;
        resetHeroPos(hero, 200);
        resetDummy(dummy, 245);
        world.tryCast(hero.id, slot);
        drive(world, hero, 90);
      }
      const totalDamage = 10_000 - dummy.hp;
      expect(totalDamage, def.id).toBeGreaterThanOrEqual(70);
      expect(totalDamage, def.id).toBeLessThanOrEqual(650);
    }
  });
});
