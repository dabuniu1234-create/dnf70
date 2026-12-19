import { describe, expect, it } from 'vitest';
import { BUFF_REGISTRY } from '../data/buffs';
import { AS, asuraPassiveLayer } from '../data/characters/asura';
import { BZ_BUFF } from '../data/characters/berserker';
import { GRADUATION_STATS } from '../data/panels';
import { SKILL_REGISTRY } from '../data/skills';
import { CombatWorld } from './combat/combat';
import { NO_MODIFIERS, SkillRuntime } from './combat/skills';
import type { Rng } from './rng';
import { createBerserkerWorld } from './skills/berserker';
import { createSwordmasterWorld, physicalCritBonus, presetPassiveLevels, SM } from './skills/swordmaster';
import { addLayers, createBlock, defineLayer, withLayer } from './stats/block';
import { computePanel, entityStatsFromBlock } from './stats/panel';
import { defaultTuningValues, resolveTuning } from './tuning';

/** 确定性不暴击 RNG，用来精确对比纯基础伤害提升倍率 */
const NO_CRIT_RNG: Rng = {
  seed: 1,
  next: () => 0.99,
  chance: () => false,
  int: (min: number) => min,
  range: (min: number) => min,
  pick: <T>(items: readonly T[]) => items[0]!,
};
const TUNING = resolveTuning(defaultTuningValues());
const BOSS_DUMMY_STATS = entityStatsFromBlock(createBlock({ level: 70, base: { hp: 10_000_000, pdef: 20_000, mdef: 20_000 } }));
const DT = 1 / 60;

describe('三职业被动与永久 Buff 真实增伤与无限持续校验', () => {
  it('剑魂：破极兵刃 + 刀魂之卡赞 + 物理暴击被动真实拉高拔刀斩伤害，且永久 Buff 推进 10 分钟永不到期', () => {
    const world = createSwordmasterWorld({
      tuning: TUNING,
      rng: NO_CRIT_RNG,
      skills: SKILL_REGISTRY,
      buffs: BUFF_REGISTRY,
    });
    const baseStats = GRADUATION_STATS.swordmaster;
    const baseHero = world.spawn({ kind: 'player', name: '无Buff剑魂', pos: { x: 100, y: 70 }, stats: baseStats });
    // 清空自动附带的常驻 Buff 以测试裸面板基准
    baseHero.buffs.clear();

    const passiveBlock = withLayer(
      baseStats.block!,
      'buff',
      addLayers(baseStats.block!.buff, defineLayer({ pcrit: physicalCritBonus(presetPassiveLevels()) * 100 })),
    );
    const buffedHero = world.spawn({
      kind: 'player',
      name: '全开剑魂',
      pos: { x: 100, y: 70 },
      stats: { ...baseStats, block: passiveBlock },
    });
    world.rules.setWeapon(baseHero.id, 'light');
    world.rules.setWeapon(buffedHero.id, 'light');
    world.applyPersistentBuffs(buffedHero, { permanent: true });

    const dummy1 = world.spawn({ kind: 'dummy', name: '木桩1', pos: { x: 160, y: 70 }, stats: BOSS_DUMMY_STATS });
    const dummy2 = world.spawn({ kind: 'dummy', name: '木桩2', pos: { x: 160, y: 70 }, stats: BOSS_DUMMY_STATS });
    const badao = SKILL_REGISTRY.get(SM.badao)!;

    const bareOut = world.applyHit(baseHero, dummy1, badao.hit!, badao, NO_MODIFIERS, 0, 0, 1);
    const fullOut = world.applyHit(buffedHero, dummy2, badao.hit!, badao, NO_MODIFIERS, 0, 0, 1);

    // 破极兵刃 (+252物攻 / +15%暴击) + 卡赞 (+150力量) 对拔刀斩非暴击伤害真实提升 (> +30%)
    const gainPct = (fullOut.damage.amount - bareOut.damage.amount) / bareOut.damage.amount;
    console.log(`[实测·剑魂 拔刀斩] 无Buff=${bareOut.damage.amount} → 全开(破极+卡赞)=${fullOut.damage.amount} (+${(gainPct * 100).toFixed(1)}%)`);
    expect(gainPct).toBeGreaterThan(0.3);

    // 物理暴击被动 LV10 (+10%) 叠加在 block 中真实生效（pcrit 为 0..1 小数）
    const bareCrit = computePanel(baseStats.block!).pcrit;
    const passiveCrit = computePanel(passiveBlock).pcrit;
    expect(passiveCrit - bareCrit).toBeCloseTo(0.1, 4);

    // 永久标志校验：推进 36000 tick（10 分钟）后破极兵刃与卡赞永不消失
    expect(buffedHero.buffs.all().find((b) => b.defId === SM.poji)?.permanent).toBe(true);
    expect(buffedHero.buffs.all().find((b) => b.defId === SM.kazan)?.permanent).toBe(true);
    for (let i = 0; i < 36_000; i++) {
      buffedHero.buffs.tick(world.buffs);
    }
    expect(buffedHero.buffs.has(SM.poji)).toBe(true);
    expect(buffedHero.buffs.has(SM.kazan)).toBe(true);
    expect(buffedHero.buffs.remainingOf(SM.poji)).toBe(0);
    // 手动再次施加限时版本也不会把永久 Buff 降级
    world.applyBuff(buffedHero, buffedHero, SM.poji);
    expect(buffedHero.buffs.all().find((b) => b.defId === SM.poji)?.permanent).toBe(true);
  });

  it('狂战士：BerserkerCombatWorld 被动 + 永久暴走/双刀/嗜血真实拉高怒气爆发伤害，且 10 分钟永不到期', () => {
    const world = createBerserkerWorld({
      tuning: TUNING,
      rng: NO_CRIT_RNG,
      skills: SKILL_REGISTRY,
      buffs: BUFF_REGISTRY,
    });
    const baseStats = GRADUATION_STATS.berserker;
    const bareHero = world.spawn({
      kind: 'player',
      name: '无Buff狂战',
      pos: { x: 100, y: 70 },
      stats: baseStats,
      skills: new SkillRuntime(['bz_basic_1', 'bz_nuqi', 'bz_shihun_zhishou', 'bz_shizijian']),
    });
    // 清空进图默认自动附带的常驻 Buff 以测试裸面板基准（与剑魂同口径）
    bareHero.buffs.clear();
    const buffedHero = world.spawn({
      kind: 'player',
      name: '全开狂战',
      pos: { x: 100, y: 70 },
      stats: baseStats,
      skills: new SkillRuntime(['bz_basic_1', 'bz_nuqi', 'bz_shihun_zhishou', 'bz_shizijian']),
    });
    world.applyPermanentOpeningBuffs(buffedHero);

    // 双刀形态应自动把槽位升级为 _kb 强化变体，且进图不扣血
    expect(buffedHero.hp).toBe(buffedHero.maxHp);
    expect(buffedHero.skills?.slots[1]).toBe('bz_nuqi_kb');

    const dummy1 = world.spawn({ kind: 'dummy', name: '木桩1', pos: { x: 160, y: 70 }, stats: BOSS_DUMMY_STATS });
    const dummy2 = world.spawn({ kind: 'dummy', name: '木桩2', pos: { x: 160, y: 70 }, stats: BOSS_DUMMY_STATS });
    const bareSkill = SKILL_REGISTRY.get('bz_nuqi')!;
    const dbSkill = SKILL_REGISTRY.get('bz_nuqi_kb')!;

    const bareOut = world.applyHit(bareHero, dummy1, bareSkill.hit!, bareSkill, NO_MODIFIERS, 0, 0, 1);
    const fullOut = world.applyHit(buffedHero, dummy2, dbSkill.hit!, dbSkill, NO_MODIFIERS, 0, 0, 1);

    // 暴走 (+758力量) + 双刀变体 (+26%技能倍率) 应大幅拉高怒气爆发伤害 (> +40%)
    const gainPct = (fullOut.damage.amount - bareOut.damage.amount) / bareOut.damage.amount;
    console.log(`[实测·狂战士 怒气爆发] 无Buff=${bareOut.damage.amount} → 全开(暴走+双刀+嗜血)=${fullOut.damage.amount} (+${(gainPct * 100).toFixed(1)}%)`);
    expect(gainPct).toBeGreaterThan(0.4);
    // 暴走移速加成也应经 tuningFor 生效
    expect(world.tuningFor(buffedHero, TUNING).moveSpeed).toBeGreaterThan(TUNING.moveSpeed);

    // 推进 36000 tick（10 分钟）后三大核心 Buff 全部永久存在
    for (let i = 0; i < 36_000; i++) {
      buffedHero.buffs.tick(world.buffs);
    }
    expect(buffedHero.buffs.has(BZ_BUFF.baozou)).toBe(true);
    expect(buffedHero.buffs.has(BZ_BUFF.xuezhiKuangbao)).toBe(true);
    expect(buffedHero.buffs.has(BZ_BUFF.shixue)).toBe(true);
    expect(buffedHero.buffs.all().every((b) => b.permanent === true)).toBe(true);
  });

  it('阿修罗：挫折意志/心眼被动层 + 满 5 层永久波动刻印 + 杀意波动真实大幅拉高波动剑伤害，且 10 分钟永不到期', () => {
    const world = new CombatWorld({
      tuning: TUNING,
      rng: NO_CRIT_RNG,
      skills: SKILL_REGISTRY,
      buffs: BUFF_REGISTRY,
    });
    const baseStats = GRADUATION_STATS.asura;
    const bareHero = world.spawn({ kind: 'player', name: '无Buff阿修罗', pos: { x: 100, y: 70 }, stats: baseStats });

    const passiveBlock = withLayer(baseStats.block!, 'buff', addLayers(baseStats.block!.buff, asuraPassiveLayer()));
    const buffedHero = world.spawn({
      kind: 'player',
      name: '全开阿修罗',
      pos: { x: 100, y: 70 },
      stats: { ...baseStats, block: passiveBlock },
    });
    for (let i = 0; i < 5; i++) {
      world.applyBuff(buffedHero, buffedHero, AS.bodongKeyin, { permanent: true });
    }
    world.applyBuff(buffedHero, buffedHero, AS.shayi, { permanent: true });

    const dummy1 = world.spawn({ kind: 'dummy', name: '木桩1', pos: { x: 160, y: 70 }, stats: BOSS_DUMMY_STATS });
    const dummy2 = world.spawn({ kind: 'dummy', name: '木桩2', pos: { x: 160, y: 70 }, stats: BOSS_DUMMY_STATS });
    const wave = SKILL_REGISTRY.get(AS.dilie)!;

    const bareOut = world.applyHit(bareHero, dummy1, wave.hit!, wave, NO_MODIFIERS, 0, 0, 1);
    const fullOut = world.applyHit(buffedHero, dummy2, wave.hit!, wave, NO_MODIFIERS, 0, 0, 1);

    // 板甲专精 + 5层波动刻印 (+15%伤 / +7.5%暴) + 杀意波动 (+12%伤 / +15%暴) 应显著拉高伤害
    const gainPct = (fullOut.damage.amount - bareOut.damage.amount) / bareOut.damage.amount;
    console.log(`[实测·阿修罗 地裂波动剑] 无Buff=${bareOut.damage.amount} → 全开(板甲专精+5层刻印+杀意波动)=${fullOut.damage.amount} (+${(gainPct * 100).toFixed(1)}%)`);
    expect(gainPct).toBeGreaterThan(0.25);
    expect(buffedHero.buffs.stacksOf(AS.bodongKeyin)).toBe(5);

    // 推进 36000 tick（10 分钟）后满层刻印与杀意波动永不衰减
    for (let i = 0; i < 36_000; i++) {
      buffedHero.buffs.tick(world.buffs);
    }
    expect(buffedHero.buffs.stacksOf(AS.bodongKeyin)).toBe(5);
    expect(buffedHero.buffs.has(AS.shayi)).toBe(true);
    expect(buffedHero.buffs.all().every((b) => b.permanent === true)).toBe(true);
    world.step(DT);
    expect(buffedHero.buffs.stacksOf(AS.bodongKeyin)).toBe(5);
    expect(buffedHero.buffs.has(AS.shayi)).toBe(true);
  });
});
