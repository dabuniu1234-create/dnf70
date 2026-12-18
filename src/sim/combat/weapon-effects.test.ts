import { describe, expect, it } from 'vitest';
import { WEAPON_CODEX } from '../../data/equipment/codex';
import { createEventBus, type SimEvents } from '../events';
import { createRng, type Rng } from '../rng';
import { createBlock, defineLayer } from '../stats/block';
import { resolveTuning } from '../tuning';
import { createSwordmasterRules } from '../skills/swordmaster/rules';
import { CombatWorld } from './combat';
import { defaultDamage, type DamageContext } from './damage';
import { NO_MODIFIERS, SkillRuntime, type HitSpec, type SkillDef } from './skills';
import {
  EMPTY_WEAPON_DAMAGE_BONUS,
  WEAPON_EFFECT_SPECS,
  WEAPON_ID_ALIASES,
  WPN_BUFF,
  resolveWeaponDamageBonus,
  weaponSkillModFor,
} from './weapon-effects';

const FIXED_RNG = (value = 0): Rng => ({
  seed: 1,
  next: () => value,
  range: (min, max) => min + (max - min) * value,
  int: (min) => min,
  chance: (p) => p > 0 && value < p,
  pick: (arr) => arr[0]!,
});

const BASIC_HIT: HitSpec = {
  damageType: 'physical',
  damagePercent: 100,
  hitstunTicks: 10,
  knockbackDistance: 10,
};

function makeSkill(id: string, hit: HitSpec = BASIC_HIT, cooldownTicks = 120): SkillDef {
  return {
    id,
    name: id,
    type: 'melee',
    mpCost: 0,
    cooldownTicks,
    frame: { startup: 2, active: 4, recovery: 4 },
    range: { reach: 80, depth: 30, z0: 0, z1: 80 },
    hit,
  };
}

function makeWorld(skills: SkillDef[] = [makeSkill('sm_basic_1'), makeSkill('sm_triple'), makeSkill('sm_badao'), makeSkill('sm_ghostslash')], rng: Rng = createRng(42)) {
  const events = createEventBus<SimEvents>();
  const world = new CombatWorld({
    tuning: resolveTuning({}),
    rng,
    events,
    skills: new Map(skills.map((s) => [s.id, s])),
  });
  return { world, events };
}

function makeBlock(extraEq: Record<string, number> = {}) {
  return createBlock({
    level: 70,
    base: defineLayer({ str: 1000, int: 1000, weaponPhys: 600, weaponMag: 600, independent: 1000, pcrit: 0, mcrit: 0 }),
    equipment: defineLayer(extraEq),
  });
}

function ctxFor(
  world: CombatWorld,
  attackerId: number,
  targetId: number,
  skill: SkillDef | null,
  opts: Partial<Pick<DamageContext, 'counter' | 'rng'>> = {},
): DamageContext {
  const attacker = world.get(attackerId)!;
  const target = world.get(targetId)!;
  return {
    attacker,
    target,
    skill,
    hit: skill?.hit ?? BASIC_HIT,
    modifiers: NO_MODIFIERS,
    chargeBonusPct: 0,
    targetDefensePct: 0,
    attackerEffects: attacker.buffs.aggregate(world.buffs),
    counter: opts.counter ?? false,
    rng: opts.rng ?? FIXED_RNG(0.99),
  };
}

it('具名装备独立增伤，触发中毒后激活试剂，范围外不受影响', () => {
  const { world } = makeWorld(undefined, FIXED_RNG(0));
  const a = world.spawn({kind:'player',name:'hero',pos:{x:100,y:50},relics:['relic_plague_charm','relic_tide_coat'],
    stats:{hp:1000,maxHp:1000,block:makeBlock()}});
  const mob = (x:number) => world.spawn({kind:'enemy',name:'mob',pos:{x,y:50},stats:{hp:100000,maxHp:100000,defense:5000}});
  const t = mob(140), far = mob(300);
  const skill = makeSkill('sm_basic_1');
  const ctx = ctxFor(world,a.id,t.id,skill);
  expect(resolveWeaponDamageBonus(ctx).skillDamagePct).toBe(8);
  expect(resolveWeaponDamageBonus(ctxFor(world,a.id,far.id,skill)).skillDamagePct).toBe(0);
  a.weaponId = 'relic_plague_blade';
  const before = defaultDamage(ctx);
  world.applyHit(a,t,BASIC_HIT,skill,NO_MODIFIERS,0,0);
  expect(t.buffs.has('wpn_poison')).toBe(true);
  expect(far.hp).toBe(far.maxHp);
  expect(resolveWeaponDamageBonus(ctx).skillDamagePct).toBe(23);
  expect(defaultDamage(ctx).amount).toBeGreaterThan(before.amount);
});

describe('weapon-effects · 72 把鬼剑士粉/史诗武器特效全覆盖与实测', () => {
  it('WEAPON_CODEX 全部 72 把武器及 7 个 weapons.ts 别名 + wp_liefeng 全部映射', () => {
    expect(WEAPON_CODEX.length).toBe(72);
    for (const entry of WEAPON_CODEX) {
      const spec = WEAPON_EFFECT_SPECS.get(entry.id);
      expect(spec, `缺少图鉴武器特效定义: ${entry.id} (${entry.name})`).toBeDefined();
      const hasEffect = Boolean(
        spec!.intrinsicElement ||
          spec!.constAdditionalPct ||
          spec!.fallbackOtherPhys ||
          spec!.fallbackIndependent ||
          spec!.critDamageBonusPct ||
          spec!.counterDamageBonusPct ||
          spec!.passiveSkillPct ||
          spec!.basicDamagePct ||
          spec!.fixedSkillPct ||
          spec!.skillDamagePct ||
          spec!.skillMods ||
          spec!.vsStatus ||
          spec!.closeRange ||
          spec!.airDamagePct ||
          spec!.buffEnhance ||
          spec!.highHpBonus ||
          spec!.lowHpBonus ||
          spec!.onCast ||
          spec!.inflict ||
          spec!.onHitBurst ||
          spec!.onHitSelf ||
          spec!.onMissDimensionSlash,
      );
      expect(hasEffect, `武器 ${entry.id} 没有配置任何实质效果`).toBe(true);
    }
    for (const aliasId of Object.keys(WEAPON_ID_ALIASES)) {
      expect(WEAPON_EFFECT_SPECS.has(aliasId)).toBe(true);
    }
    expect(WEAPON_EFFECT_SPECS.has('wp_liefeng')).toBe(true);
  });

  it('无武器时返回 EMPTY_WEAPON_DAMAGE_BONUS，保持零回归', () => {
    const { world } = makeWorld();
    const a = world.spawn({ kind: 'player', name: 'hero', pos: { x: 100, y: 50 }, stats: { hp: 1000, maxHp: 1000, block: makeBlock() } });
    const t = world.spawn({ kind: 'enemy', name: 'mob', pos: { x: 150, y: 50 }, stats: { hp: 5000, maxHp: 5000, defense: 5000 } });
    expect(resolveWeaponDamageBonus(ctxFor(world, a.id, t.id, makeSkill('sm_basic_1')))).toBe(EMPTY_WEAPON_DAMAGE_BONUS);
  });

  it('邪灵饮血剑 / 无影剑：常驻 30% 白字生效且对 equipment.additionalPct 幂等不双算', () => {
    const { world } = makeWorld();
    const skill = makeSkill('sm_basic_1');
    const t = world.spawn({ kind: 'enemy', name: 'mob', pos: { x: 140, y: 50 }, stats: { hp: 50000, maxHp: 50000, defense: 10000 } });

    const bare = world.spawn({ kind: 'player', name: 'bare', pos: { x: 100, y: 50 }, stats: { hp: 1000, maxHp: 1000, block: makeBlock() } });
    const xielingNoEq = world.spawn({
      kind: 'player',
      name: 'x1',
      pos: { x: 100, y: 50 },
      weaponId: 'codex_xieling',
      stats: { hp: 1000, maxHp: 1000, block: makeBlock() },
    });
    const xielingWithEq = world.spawn({
      kind: 'player',
      name: 'x2',
      pos: { x: 100, y: 50 },
      weaponId: 'codex_xieling',
      stats: { hp: 1000, maxHp: 1000, block: makeBlock({ additionalPct: 30 }) },
    });
    const wuying = world.spawn({
      kind: 'player',
      name: 'wy',
      pos: { x: 100, y: 50 },
      weaponId: 'ss_wuying',
      stats: { hp: 1000, maxHp: 1000, block: makeBlock() },
    });

    const dBare = defaultDamage(ctxFor(world, bare.id, t.id, skill));
    const dX1 = defaultDamage(ctxFor(world, xielingNoEq.id, t.id, skill));
    const dX2 = defaultDamage(ctxFor(world, xielingWithEq.id, t.id, skill));
    const dWy = defaultDamage(ctxFor(world, wuying.id, t.id, skill));

    expect(dBare.breakdown!.white).toBe(0);
    expect(dX1.breakdown!.white).toBeGreaterThan(0);
    expect(dX1.amount).toBeGreaterThan(dBare.amount);
    // 幂等：equipment 已含 30% 时绝不双算为 60%
    expect(dX2.amount).toBe(dX1.amount);
    expect(dWy.amount).toBe(dX1.amount);
  });

  it('天脊乾坤剑（灼伤 +50% 白字 + 火属）与天脊骨狱息（冰冻 +50% 白字 + 冰属）在剑魂管道实时生效', () => {
    const { world } = makeWorld();
    const smRules = createSwordmasterRules({ buffs: world.buffs });
    const skill = makeSkill('sm_badao@light');
    const qiankun = world.spawn({
      kind: 'player',
      name: 'qk',
      pos: { x: 100, y: 50 },
      weaponId: 'codex_tianji_qiankun',
      stats: { hp: 1000, maxHp: 1000, block: makeBlock() },
    });
    const guyuxi = world.spawn({
      kind: 'player',
      name: 'gyx',
      pos: { x: 100, y: 50 },
      weaponId: 'codex_guyuxi',
      stats: { hp: 1000, maxHp: 1000, block: makeBlock() },
    });
    const t = world.spawn({ kind: 'enemy', name: 'mob', pos: { x: 140, y: 50 }, stats: { hp: 50000, maxHp: 50000, defense: 8000 } });

    const qkNormal = smRules.damage(ctxFor(world, qiankun.id, t.id, skill));
    expect(qkNormal.breakdown!.element).toBe('fire');
    expect(qkNormal.breakdown!.white).toBe(0);

    world.applyBuff(t, qiankun, WPN_BUFF.burn);
    const qkBurn = smRules.damage(ctxFor(world, qiankun.id, t.id, skill));
    expect(qkBurn.breakdown!.white).toBeGreaterThan(0);
    expect(qkBurn.amount).toBeGreaterThan(qkNormal.amount);

    const gyNormal = smRules.damage(ctxFor(world, guyuxi.id, t.id, skill));
    expect(gyNormal.breakdown!.element).toBe('ice');
    world.applyBuff(t, guyuxi, WPN_BUFF.freeze);
    const gyFreeze = smRules.damage(ctxFor(world, guyuxi.id, t.id, skill));
    expect(gyFreeze.breakdown!.white).toBeGreaterThan(0);
    expect(gyFreeze.amount).toBeGreaterThan(gyNormal.amount);
  });

  it('屠戮之刃（出血 +30% 白字，兼容 sm_bleed / wpn_bleed）与雷鸣剑（感电每次 +400）', () => {
    const { world } = makeWorld();
    const skill = makeSkill('sm_basic_1');
    const tulu = world.spawn({
      kind: 'player',
      name: 'tulu',
      pos: { x: 100, y: 50 },
      weaponId: 'wp_tulu',
      stats: { hp: 1000, maxHp: 1000, block: makeBlock() },
    });
    const leiming = world.spawn({
      kind: 'player',
      name: 'lm',
      pos: { x: 100, y: 50 },
      weaponId: 'ss_leiming',
      stats: { hp: 1000, maxHp: 1000, block: makeBlock() },
    });
    const t = world.spawn({ kind: 'enemy', name: 'mob', pos: { x: 140, y: 50 }, stats: { hp: 50000, maxHp: 50000, defense: 8000 } });

    const dNoBleed = defaultDamage(ctxFor(world, tulu.id, t.id, skill));
    world.applyBuff(t, tulu, WPN_BUFF.bleed);
    const dBleed = defaultDamage(ctxFor(world, tulu.id, t.id, skill));
    expect(dBleed.breakdown!.white).toBeGreaterThan(0);
    expect(dBleed.amount).toBeGreaterThan(dNoBleed.amount);

    const dNoShock = defaultDamage(ctxFor(world, leiming.id, t.id, skill));
    world.applyBuff(t, leiming, WPN_BUFF.shock);
    const dShock = defaultDamage(ctxFor(world, leiming.id, t.id, skill));
    expect(dShock.breakdown!.white).toBe(400);
    expect(dShock.amount - dNoShock.amount).toBe(400);
  });

  it('格朗近距 +20%、安佛拉斯暴伤 +20%、复仇破招 +20%、十字斩刀-闪拔刀 +40%、远古遗愿破极强化', () => {
    const { world } = makeWorld();
    const skill = makeSkill('sm_badao@katana');
    const tClose = world.spawn({ kind: 'enemy', name: 'c', pos: { x: 180, y: 50 }, stats: { hp: 50000, maxHp: 50000, defense: 8000 } });
    const tFar = world.spawn({ kind: 'enemy', name: 'f', pos: { x: 350, y: 50 }, stats: { hp: 50000, maxHp: 50000, defense: 8000 } });

    const bare = world.spawn({ kind: 'player', name: 'b', pos: { x: 100, y: 50 }, stats: { hp: 1000, maxHp: 1000, block: makeBlock() } });
    const gelang = world.spawn({ kind: 'player', name: 'gl', pos: { x: 100, y: 50 }, weaponId: 'codex_gelang', stats: { hp: 1000, maxHp: 1000, block: makeBlock() } });
    const anfulasi = world.spawn({
      kind: 'player',
      name: 'af',
      pos: { x: 100, y: 50 },
      weaponId: 'codex_anfulasi',
      stats: { hp: 1000, maxHp: 1000, block: makeBlock({ pcrit: 100 }) },
    });
    const bareCrit = world.spawn({
      kind: 'player',
      name: 'bc',
      pos: { x: 100, y: 50 },
      stats: { hp: 1000, maxHp: 1000, block: makeBlock({ pcrit: 100 }) },
    });
    const fuchou = world.spawn({ kind: 'player', name: 'fc', pos: { x: 100, y: 50 }, weaponId: 'codex_fuchou', stats: { hp: 1000, maxHp: 1000, block: makeBlock() } });
    const shan = world.spawn({ kind: 'player', name: 'sh', pos: { x: 100, y: 50 }, weaponId: 'codex_shizi_shan', stats: { hp: 1000, maxHp: 1000, block: makeBlock() } });
    const yiyuan = world.spawn({ kind: 'player', name: 'yy', pos: { x: 100, y: 50 }, weaponId: 'codex_yiyuan', stats: { hp: 1000, maxHp: 1000, block: makeBlock() } });

    // 格朗近距 +20%
    expect(defaultDamage(ctxFor(world, gelang.id, tClose.id, skill)).amount).toBeGreaterThan(defaultDamage(ctxFor(world, gelang.id, tFar.id, skill)).amount);
    // 安佛拉斯暴击 +20%
    const dBareCrit = defaultDamage(ctxFor(world, bareCrit.id, tClose.id, skill, { rng: FIXED_RNG(0) }));
    const dAnfulasi = defaultDamage(ctxFor(world, anfulasi.id, tClose.id, skill, { rng: FIXED_RNG(0) }));
    expect(dAnfulasi.crit).toBe(true);
    expect(dAnfulasi.amount / dBareCrit.amount).toBeCloseTo(1.2, 2);
    // 复仇破招 +20%
    const dBareCounter = defaultDamage(ctxFor(world, bare.id, tClose.id, skill, { counter: true }));
    const dFuchou = defaultDamage(ctxFor(world, fuchou.id, tClose.id, skill, { counter: true }));
    expect(dFuchou.amount / dBareCounter.amount).toBeCloseTo(1.2, 2);
    // 十字斩刀-闪 拔刀 +40%
    const dBare = defaultDamage(ctxFor(world, bare.id, tClose.id, skill));
    const dShan = defaultDamage(ctxFor(world, shan.id, tClose.id, skill));
    expect(dShan.amount / dBare.amount).toBeCloseTo(1.4, 2);
    // 远古遗愿：破极激活后额外物攻 +65 与技能伤害 +10%（相对未开启破极增幅 > 20%）
    const dYyBefore = defaultDamage(ctxFor(world, yiyuan.id, tClose.id, skill));
    yiyuan.buffs.add({ id: 'sm_poji', name: '破极兵刃', durationTicks: 600, maxStacks: 1, stackMode: 'refresh', effects: { atkAdd: 252, critAdd: 15 } }, yiyuan.id);
    const dYyAfter = defaultDamage(ctxFor(world, yiyuan.id, tClose.id, skill));
    expect(dYyAfter.amount).toBeGreaterThan(dYyBefore.amount * 1.2);
    // 天道修罗剑 & 月之光芒 技能修改器
    expect(weaponSkillModFor('codex_xiuluo', 'as_evil')?.rangePct).toBe(20);
    expect(weaponSkillModFor('ss_yueguang', 'sm_ghostslash')?.cooldownPct).toBe(-15);
  });

  it('光炎剑追踪火球、聚光剑剑气、自然之恩赐四象轮转在 tryCast 时正确触发', () => {
    const basic = makeSkill('sm_basic_1', BASIC_HIT, 0);
    const { world, events } = makeWorld([basic], FIXED_RNG(0.1));
    const spawned: string[] = [];
    events.on('projectile:spawn', (ev) => spawned.push(ev.skillId));

    world.spawn({ kind: 'enemy', name: 'mob', pos: { x: 260, y: 90 }, stats: { hp: 5000, maxHp: 5000 } });
    const gy = world.spawn({
      kind: 'player',
      name: 'gy',
      pos: { x: 100, y: 50 },
      weaponId: 'ss_guangyan',
      skills: new SkillRuntime(['sm_basic_1']),
      stats: { hp: 1000, maxHp: 1000, mp: 100, maxMp: 100 },
    });
    const jg = world.spawn({
      kind: 'player',
      name: 'jg',
      pos: { x: 100, y: 50 },
      weaponId: 'codex_juguang',
      skills: new SkillRuntime(['sm_basic_1']),
      stats: { hp: 1000, maxHp: 1000, mp: 100, maxMp: 100 },
    });
    const zr = world.spawn({
      kind: 'player',
      name: 'zr',
      pos: { x: 100, y: 50 },
      weaponId: 'codex_ziran',
      skills: new SkillRuntime(['sm_basic_1']),
      stats: { hp: 1000, maxHp: 1000, mp: 100, maxMp: 100 },
    });

    world.tryCast(gy.id, 0);
    expect(spawned.filter((s) => s === 'wpn_proc_guangyan').length).toBe(2);

    world.tryCast(jg.id, 0);
    expect(spawned.filter((s) => s === 'wpn_proc_juguang').length).toBe(1);

    world.tryCast(zr.id, 0);
    const ziranBonus = resolveWeaponDamageBonus(ctxFor(world, zr.id, 1, basic));
    expect(ziranBonus.fallbackElement).toBeDefined();
  });

  it('流光陨石、十字斩刀-斗三段第 3 击爆炸浮空、子午狂攻破甲、尤里斯 Miss 次元斩', () => {
    const triple = makeSkill('sm_triple');
    const basic = makeSkill('sm_basic_1');
    const { world, events } = makeWorld([basic, triple], FIXED_RNG(0.005));
    const procs: SimEvents['weapon:proc'][] = [];
    events.on('weapon:proc', (ev) => procs.push(ev));

    const target = world.spawn({ kind: 'enemy', name: 'mob', pos: { x: 140, y: 50 }, stats: { hp: 50000, maxHp: 50000, defense: 5000 } });

    // 流光星陨刀命中触发陨石
    const lg = world.spawn({ kind: 'player', name: 'lg', pos: { x: 100, y: 50 }, weaponId: 'codex_liuguang', stats: { hp: 1000, maxHp: 1000, physicalAtk: 1000 } });
    world.applyHit(lg, target, BASIC_HIT, basic, NO_MODIFIERS, 0, 0);
    expect(procs.some((p) => p.kind === 'meteor')).toBe(true);

    // 十字斩刀-斗三段斩第 3 击（hitIndex = 2）爆炸并浮空
    const dou = world.spawn({ kind: 'player', name: 'dou', pos: { x: 100, y: 50 }, weaponId: 'codex_shizi_dou', stats: { hp: 1000, maxHp: 1000, physicalAtk: 1000 } });
    world.applyHit(dou, target, BASIC_HIT, triple, NO_MODIFIERS, 0, 2);
    expect(procs.some((p) => p.kind === 'explosion' && p.weaponId === 'codex_shizi_dou')).toBe(true);
    expect(target.state).toBe('airborne');

    // 子午七星剑触发狂攻 Buff + 目标破甲
    const ziwu = world.spawn({ kind: 'player', name: 'zw', pos: { x: 100, y: 50 }, weaponId: 'codex_ziwu', stats: { hp: 1000, maxHp: 1000, physicalAtk: 1000 } });
    world.applyHit(ziwu, target, BASIC_HIT, basic, NO_MODIFIERS, 0, 0);
    expect(ziwu.buffs.has(WPN_BUFF.ziwuAtk)).toBe(true);
    expect(target.buffs.has(WPN_BUFF.armorBreak)).toBe(true);

    // 尤里斯次元光剑：攻击无敌目标 Miss 时触发次元斩并造成真实扣血
    const youlisi = world.spawn({ kind: 'player', name: 'yls', pos: { x: 100, y: 50 }, weaponId: 'codex_youlisi', stats: { hp: 1000, maxHp: 1000, physicalAtk: 1000 } });
    target.invulnerableTicks = 60;
    const hpBeforeMiss = target.hp;
    const missOutcome = world.applyHit(youlisi, target, BASIC_HIT, basic, NO_MODIFIERS, 0, 0);
    expect(missOutcome.missed).toBe(true);
    expect(target.hp).toBeLessThan(hpBeforeMiss);
    expect(procs.some((p) => p.kind === 'dimension_slash')).toBe(true);
  });
});
