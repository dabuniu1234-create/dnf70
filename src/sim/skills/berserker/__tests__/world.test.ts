/**
 * BerserkerCombatWorld 接入：自动挂画像、buff 注册表合并、非狂战士回退默认公式、槽位页、进本 buff。
 */

import { describe, expect, it } from 'vitest';
import { COMMAND_SLOT, NO_MODIFIERS, SkillRuntime, type SkillDef } from '../../../combat/skills';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
import { createRng } from '../../../rng';
import { BERSERKER_ALL_SKILL_DEFS, BERSERKER_OPENING_BUFFS, BERSERKER_SLOT_PAGES, BZ, BZ_BUFF, BZ_DOUBLE_BLADE_SUFFIX } from '../../../../data/characters/berserker';
import { BerserkerCombatWorld, createBerserkerWorld } from '../world';
import { TEST_TAP, collect, damagesOn, drive, makeWorld, slotsOf, spawnDummy, type HitEvent } from './helpers';

/** 非狂战士用的普通技能（id 不以 bz_ 开头） */
const PLAIN: SkillDef = {
  id: 't_plain',
  name: '测试·普通攻击',
  type: 'melee',
  frame: { startup: 2, active: 2, recovery: 4 },
  cooldownTicks: 0,
  mpCost: 0,
  hit: { damagePercent: 100, damageType: 'physical', hitstopTicks: 0, hitstunTicks: 6, knockbackDistance: 0 },
  range: { reach: 50, depth: 40, z0: 0, z1: 60 },
};

describe('BerserkerCombatWorld · 接入', () => {
  it('带 bz_ 技能槽的玩家出生即挂画像；狂战士 buff 自动并入注册表', () => {
    const { world, hero } = makeWorld();
    expect(world.profileOf(hero)).toBeDefined();
    expect(world.isBerserker(hero)).toBe(true);
    for (const id of [BZ_BUFF.bleed, BZ_BUFF.baozou, BZ_BUFF.xuezhiKuangbao, BZ_BUFF.huanxing]) expect(world.buffs.has(id), id).toBe(true);
    expect(hero.block).toBeDefined();
  });

  it('非狂战士攻击者走默认伤害公式（物攻 1000 × 100% = 1000），不受狂战士公式影响', () => {
    const { world, skills } = makeWorld();
    skills.set(PLAIN.id, PLAIN);
    const enemy = world.spawn({ kind: 'enemy', name: '哥布林', pos: { x: 200, y: 70 }, stats: { hp: 1000, maxHp: 1000, physicalAtk: 1000, critChance: 0, defense: 0 }, skills: new SkillRuntime([PLAIN.id, null, null, null, null, null, null]) });
    const bystander = world.spawn({ kind: 'player', name: '路人剑魂', pos: { x: 240, y: 70 }, stats: { hp: 1_000_000, maxHp: 1_000_000, physicalAtk: 1000, critChance: 0, defense: 0 }, motion: 'world' });
    expect(world.profileOf(enemy)).toBeUndefined();
    expect(world.profileOf(bystander)).toBeUndefined();
    const outcome = world.applyHit(enemy, bystander, PLAIN.hit!, PLAIN, NO_MODIFIERS, 0, 0, 1);
    expect(outcome.damage.amount).toBe(1000);
    expect(bystander.hp).toBe(999_000);
  });

  it('狂战士攻击者走狂战士公式：崩山击第 1 段 = 345.5% 面板 + (独立×6.22 + 汲血 2.52) 固伤，火属强 ×(1 + 60/220)', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.bengshan), [TEST_TAP]);
    spawnDummy(world);
    const hits = collect<HitEvent>(events, 'combat:hit');
    const cast = world.tryCast(hero.id, 1);
    expect('rejected' in cast).toBe(false);
    drive(world, hero, 12);
    const panel = 8373;
    const strMul = 1 + 2360 / 250;
    const expected = Math.round((3.455 * panel + (6.22 + 2.52) * 1000 * 1.5 * strMul) * (1 + 60 / 220));
    const mine = hits.filter((hit) => hit.skillId === BZ.bengshan);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.damage).toBe(expected);
  });

  it('切页：输出页 / 血气页逐格可装备；双刀形态下两页里的抓头 / 怒气 / 十字斩都换成变体，冷却剩余带过去', () => {
    const { world, hero } = makeWorld();
    expect(hero.skills?.slots).toEqual(BERSERKER_SLOT_PAGES.damage);
    world.setSlotPage(hero, 'blood');
    expect(hero.skills?.slots).toEqual(BERSERKER_SLOT_PAGES.blood);
    // 两页的第 0 格、A–H、Z 完全相同（换页不改变已经记住的键）
    expect(BERSERKER_SLOT_PAGES.blood.slice(0, 7)).toEqual(BERSERKER_SLOT_PAGES.damage.slice(0, 7));
    expect(BERSERKER_SLOT_PAGES.blood[COMMAND_SLOT]).toBe(BERSERKER_SLOT_PAGES.damage[COMMAND_SLOT]);
    // 血气页：抓头在第 11 格（T）；先让它带着冷却，验证换变体时冷却剩余带过去
    hero.skills?.startCooldown(BZ.shihunZhishou, 100);
    world.applyBuff(hero, hero, BZ_BUFF.xuezhiKuangbao);
    drive(world, hero, 1);
    const variant = `${BZ.shihunZhishou}${BZ_DOUBLE_BLADE_SUFFIX}`;
    expect(hero.skills?.slots[2]).toBe(`${BZ.shizijian}${BZ_DOUBLE_BLADE_SUFFIX}`);
    expect(hero.skills?.slots[3]).toBe(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`);
    expect(hero.skills?.slots[7]).toBe(BZ.baozou);
    expect(hero.skills?.slots[11]).toBe(variant);
    expect(hero.skills?.remaining(variant)).toBe(99);
    world.setSlotPage(hero, 'damage');
    // 输出页：抓头在第 7 格（Q）；变体随页带过去，其余输出技不变
    expect(hero.skills?.slots[7]).toBe(variant);
    expect(hero.skills?.slots[8]).toBe(BZ.miehunZhishou);
    expect(hero.skills?.slots[1]).toBe(BZ.bengshan);
    expect(hero.skills?.slots[13]).toBe(BZ.moyuXuesha);
    // 换页那一步冷却还没走：基础 id 与变体 id 的冷却表一直同步在走，带过去仍是 99
    expect(hero.skills?.remaining(variant)).toBe(99);
    drive(world, hero, 1);
    expect(hero.skills?.remaining(variant)).toBe(98);
  });

  it('进本自动施放 暴走 → 血之狂暴 → 嗜血：三个 buff 生效、扣 3% + 12% HP、进冷却、槽位切到双刀变体', () => {
    const { world, hero } = makeWorld();
    world.applyOpeningBuffs(hero);
    expect(BERSERKER_OPENING_BUFFS).toEqual([BZ.baozou, BZ.xuezhiKuangbao, BZ.shixue]);
    expect(hero.buffs.has(BZ_BUFF.baozou)).toBe(true);
    expect(hero.buffs.has(BZ_BUFF.xuezhiKuangbao)).toBe(true);
    expect(hero.buffs.has(BZ_BUFF.shixue)).toBe(true);
    expect(hero.hp).toBe(26000 - Math.round(26000 * 0.03) - Math.round(26000 * 0.12));
    expect(hero.skills?.remaining(BZ.baozou)).toBe(40 * 60);
    expect(hero.skills?.remaining(BZ.shixue)).toBe(40 * 60);
    expect(hero.skills?.slots[2]).toBe(`${BZ.shizijian}${BZ_DOUBLE_BLADE_SUFFIX}`);
  });

  it('createBerserkerWorld：与 CombatWorld 同参，不传 buffs 也能用（狂战士 buff 自带）', () => {
    const world = createBerserkerWorld({ tuning: resolveTuning(defaultTuningValues()), rng: createRng(1), skills: new Map(BERSERKER_ALL_SKILL_DEFS.map((def) => [def.id, def] as const)) });
    expect(world).toBeInstanceOf(BerserkerCombatWorld);
    expect(world.buffs.has(BZ_BUFF.bleed)).toBe(true);
    expect(damagesOn([], 0)).toEqual([]);
  });
});
