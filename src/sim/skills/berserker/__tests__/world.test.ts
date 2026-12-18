/**
 * BerserkerCombatWorld 接入：自动挂画像、默认永久常驻 Buff、非狂战士回退、双页切换、Boss 10,000 血公式核对。
 */

import { describe, expect, it } from 'vitest';
import { COMMAND_SLOT, NO_MODIFIERS, SkillRuntime, type SkillDef } from '../../../combat/skills';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
import { createRng } from '../../../rng';
import { BERSERKER_ALL_SKILL_DEFS, BERSERKER_OPENING_BUFFS, BERSERKER_SLOT_PAGES, BZ, BZ_BUFF, BZ_DOUBLE_BLADE_SUFFIX } from '../../../../data/characters/berserker';
import { BerserkerCombatWorld, createBerserkerWorld } from '../world';
import { TEST_TAP, collect, damagesOn, drive, makeWorld, slotsOf, spawnDummy, type HitEvent } from './helpers';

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
  it('带 bz_ 技能槽的玩家出生即挂画像；默认 persistentBuffs=true 时进图自动永久常驻暴走/双刀/嗜血且不扣血', () => {
    const { world, hero } = makeWorld(undefined, [], true);
    expect(world.profileOf(hero)).toBeDefined();
    expect(world.isBerserker(hero)).toBe(true);
    expect(hero.hp).toBe(hero.maxHp);
    for (const id of [BZ_BUFF.baozou, BZ_BUFF.xuezhiKuangbao, BZ_BUFF.shixue]) {
      expect(hero.buffs.has(id), id).toBe(true);
      expect(hero.buffs.all().find((b) => b.defId === id)?.permanent).toBe(true);
    }
    // 双刀已自动切换页 1 中的十字斩 / 抓头 / 怒气为变体
    expect(hero.skills?.slots[2]).toBe(`${BZ.shizijian}${BZ_DOUBLE_BLADE_SUFFIX}`);
    expect(hero.skills?.slots[3]).toBe(`${BZ.shihunZhishou}${BZ_DOUBLE_BLADE_SUFFIX}`);
    expect(hero.skills?.slots[4]).toBe(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`);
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

  it('狂战士攻击者走 Boss 10,000 血口径公式：崩山击第 1 段 = 0.2613% 面板 + (4.7044 + 汲血 0.60) 固伤 × 火属强', () => {
    const { world, events, hero } = makeWorld(slotsOf(BZ.bengshan), [TEST_TAP]);
    spawnDummy(world);
    const hits = collect<HitEvent>(events, 'combat:hit');
    const cast = world.tryCast(hero.id, 1);
    expect('rejected' in cast).toBe(false);
    drive(world, hero, 12);
    const panel = 8373;
    const strMul = 1 + 2360 / 250;
    const expected = Math.round(((0.2613 / 100) * panel + (4.7044 + 0.6) * 1.5 * strMul) * (1 + 60 / 220));
    const mine = hits.filter((hit) => hit.skillId === BZ.bengshan);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.damage).toBe(expected);
  });

  it('切页：血气页 / 觉醒页均保持 X 普攻与 Z 上挑；双刀变体与剩余冷却跨页同步', () => {
    const { world, hero } = makeWorld();
    expect(hero.skills?.slots).toEqual(BERSERKER_SLOT_PAGES.damage);
    world.setSlotPage(hero, 'blood');
    expect(hero.skills?.slots).toEqual(BERSERKER_SLOT_PAGES.blood);
    expect(BERSERKER_SLOT_PAGES.blood[0]).toBe(BZ.basic1);
    expect(BERSERKER_SLOT_PAGES.blood[COMMAND_SLOT]).toBe(BZ.uppercut);
    expect(BERSERKER_SLOT_PAGES.damage[COMMAND_SLOT]).toBe(BZ.uppercut);
    world.setSlotPage(hero, 'damage');
    // 血气页：槽 3 = 抓头；带冷却后开启双刀，验证变体切换并带走剩余冷却
    hero.skills?.startCooldown(BZ.shihunZhishou, 100);
    world.applyBuff(hero, hero, BZ_BUFF.xuezhiKuangbao);
    drive(world, hero, 1);
    const variant = `${BZ.shihunZhishou}${BZ_DOUBLE_BLADE_SUFFIX}`;
    expect(hero.skills?.slots[2]).toBe(`${BZ.shizijian}${BZ_DOUBLE_BLADE_SUFFIX}`);
    expect(hero.skills?.slots[3]).toBe(variant);
    expect(hero.skills?.slots[4]).toBe(`${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`);
    expect(hero.skills?.remaining(variant)).toBe(99);
    world.setSlotPage(hero, 'blood');
    expect(hero.skills?.slots[1]).toBe(BZ.triple);
    expect(hero.skills?.slots[7]).toBe(BZ.moyuXuesha);
    expect(hero.skills?.slots[COMMAND_SLOT]).toBe(BZ.uppercut);
    world.setSlotPage(hero, 'damage');
    expect(hero.skills?.slots[3]).toBe(variant);
    expect(hero.skills?.remaining(variant)).toBe(99);
    drive(world, hero, 1);
    expect(hero.skills?.remaining(variant)).toBe(98);
  });

  it('applyOpeningBuffs（兼容旧入口）与 applyPermanentOpeningBuffs（永久常驻不扣血）均正常生效', () => {
    const manual = makeWorld();
    manual.world.applyOpeningBuffs(manual.hero);
    expect(BERSERKER_OPENING_BUFFS).toEqual([BZ.baozou, BZ.xuezhiKuangbao, BZ.shixue]);
    expect(manual.hero.hp).toBe(26000 - Math.round(26000 * 0.03) - Math.round(26000 * 0.12));
    expect(manual.hero.skills?.slots[2]).toBe(`${BZ.shizijian}${BZ_DOUBLE_BLADE_SUFFIX}`);

    const perm = makeWorld();
    perm.world.applyPermanentOpeningBuffs(perm.hero);
    expect(perm.hero.hp).toBe(26000);
    expect(perm.hero.buffs.all().every((b) => b.permanent)).toBe(true);
  });

  it('createBerserkerWorld：与 CombatWorld 同参，不传 buffs 也能用（狂战士 buff 自带）', () => {
    const world = createBerserkerWorld({ tuning: resolveTuning(defaultTuningValues()), rng: createRng(1), skills: new Map(BERSERKER_ALL_SKILL_DEFS.map((def) => [def.id, def] as const)) });
    expect(world).toBeInstanceOf(BerserkerCombatWorld);
    expect(world.buffs.has(BZ_BUFF.bleed)).toBe(true);
    expect(world.buffs.has(BZ_BUFF.block)).toBe(true);
    expect(damagesOn([], 0)).toEqual([]);
  });
});
