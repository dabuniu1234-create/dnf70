/**
 * SwordmasterCombatWorld：换武器 / 换技能页 / 受身 / 斩铁式暴击减防 / 非剑魂回退默认伤害。
 */

import { describe, expect, it } from 'vitest';
import { BUFF_REGISTRY } from '../../../../data/buffs';
import { createEventBus, type SimEvents } from '../../../events';
import { createRng } from '../../../rng';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
import { SkillRuntime, NO_MODIFIERS } from '../../../combat/skills';
import { entityStatsFromBlock } from '../../../stats/panel';
import { createSwordmasterWorld, LIUXIN_DIRECT_DAMAGE_PENALTY } from '../index';
import { FLAT_HERO, PRESET_BLOCK, drive, makeRig, pct, slotsWith, spawnDummy, swordmasterSkillRegistry } from './harness';

describe('SwordmasterCombatWorld · 换武器 / 换技能页', () => {
  it('换武器：技能槽换成变体 id，不同种类触发疾影手，同种不触发', () => {
    const rig = makeRig();
    expect(rig.world.isSwordmaster(rig.hero)).toBe(true);
    expect(rig.hero.skills?.slots[5]).toBe('sm_jianwu');
    expect(rig.world.setWeapon(rig.hero, 'light')).toBe(true);
    expect(rig.hero.skills?.slots[5]).toBe('sm_jianwu@light');
    expect(rig.hero.skills?.slots[0]).toBe('sm_basic_1'); // 一式无光剑变体
    expect(rig.hero.buffs.has('sm_quickhand')).toBe(true);
    rig.hero.buffs.remove('sm_quickhand');
    expect(rig.world.setWeapon(rig.hero, 'light')).toBe(false); // 同种不触发
    expect(rig.hero.buffs.has('sm_quickhand')).toBe(false);
    expect(rig.world.setWeapon(rig.hero, 'blunt')).toBe(true);
    expect(rig.hero.skills?.slots[5]).toBe('sm_jianwu@blunt');
    expect(rig.world.setWeapon(rig.hero, 'katana')).toBe(true);
    expect(rig.hero.skills?.slots[5]).toBe('sm_jianwu');
  });

  it('换技能页：觉醒页 F = 暴风式、G = 万剑归宗；与武器变体叠加', () => {
    const rig = makeRig();
    rig.world.setLoadout(rig.hero, 'sm_loadout_awaken');
    expect(rig.hero.skills?.slots).toEqual(['sm_basic_1', 'sm_liuxin', 'sm_lx_kuang', 'sm_pojun', 'sm_menglong', 'sm_baofeng', 'sm_wanjian']);
    expect(rig.world.loadoutIdOf(rig.hero)).toBe('sm_loadout_awaken');
    rig.world.setWeapon(rig.hero, 'shortsword');
    expect(rig.hero.skills?.slots[4]).toBe('sm_menglong@shortsword');
    const hits: string[] = [];
    rig.events.on('combat:hit', (hit) => hits.push(hit.skillId ?? ''));
    spawnDummy(rig.world, rig.hero.pos.x + 44);
    rig.world.tryCast(rig.hero.id, 4);
    for (let i = 0; i < 120; i++) rig.world.step(1 / 60);
    expect(hits.length).toBe(7); // 短剑冲刺 +2 → 7 段
    expect(hits.every((id) => id === 'sm_menglong@shortsword')).toBe(true);
  });

  it('未登记的非玩家实体不按剑魂结算（木桩打英雄走默认公式，无武器精通加成）', () => {
    const rig = makeRig();
    const enemy = spawnDummy(rig.world, rig.hero.pos.x + 40, 70, { stats: { hp: 1000, maxHp: 1000, defense: 0, level: 70, physicalAtk: 1000 } });
    expect(rig.world.isSwordmaster(enemy)).toBe(false);
    const outcome = rig.world.applyHit(enemy, rig.hero, { damagePercent: 100, damageType: 'physical', hitstunTicks: 1, hitstopTicks: 0 }, null, NO_MODIFIERS, 0, 0);
    expect(outcome.damage.amount).toBe(1000);
  });
});

describe('SwordmasterCombatWorld · 受身蹲伏', () => {
  it('倒地时 recover() 立即起身并获得起身无敌', () => {
    const rig = makeRig({ rules: { passives: { sm_crouch: 0 } } });
    rig.hero.state = 'down';
    rig.hero.knockdownTicks = 40;
    expect(rig.world.recover(rig.hero)).toBe(false);
    rig.world.setWeapon(rig.hero, 'katana');
    const learned = makeRig();
    learned.hero.state = 'down';
    learned.hero.knockdownTicks = 40;
    expect(learned.world.recover(learned.hero)).toBe(true);
    expect(learned.hero.knockdownTicks).toBe(1);
    learned.world.step(1 / 60);
    expect(learned.hero.state).toBe('idle');
    expect(learned.hero.invulnerableTicks).toBeGreaterThan(0);
  });
});

describe('SwordmasterCombatWorld · 极·鬼剑术（斩铁式）', () => {
  it('暴击时给目标叠减防（每层 3377，10s），后续命中伤害提高', () => {
    const block = { ...PRESET_BLOCK, base: { ...PRESET_BLOCK.base, pcrit: 100 } };
    const rig = makeRig({ stats: entityStatsFromBlock(block), slots: slotsWith('sm_badao') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 80, 70, { stats: { hp: 1_000_000, maxHp: 1_000_000, defense: 14000, level: 70 } });
    const spec = { damagePercent: 1000, damageType: 'physical' as const, hitstunTicks: 1, hitstopTicks: 0 };
    const first = rig.world.applyHit(rig.hero, dummy, spec, null, NO_MODIFIERS, 0, 0);
    expect(first.damage.crit).toBe(true);
    expect(dummy.buffs.stacksOf('sm_zhantie')).toBe(1);
    const second = rig.world.applyHit(rig.hero, dummy, spec, null, NO_MODIFIERS, 0, 0);
    expect(dummy.buffs.stacksOf('sm_zhantie')).toBe(2);
    const panelAtk = Math.round(720 * 1.12) * (1 + 1800 / 250);
    const reduction = (defense: number): number => defense / (defense + 70 * 200);
    expect(first.damage.amount).toBe(Math.round(10 * panelAtk * (1 - reduction(14000)) * 1.5));
    expect(second.damage.amount).toBe(Math.round(10 * panelAtk * (1 - reduction(14000 - 2 * 3377)) * 1.5));
    for (let i = 0; i < 12; i++) rig.world.applyHit(rig.hero, dummy, spec, null, NO_MODIFIERS, 0, 0);
    expect(dummy.buffs.stacksOf('sm_zhantie')).toBe(10);
    expect(dummy.buffs.remainingOf('sm_zhantie')).toBe(600);
  });

  it('未学斩铁式时不叠层', () => {
    const block = { ...PRESET_BLOCK, base: { ...PRESET_BLOCK.base, pcrit: 100 } };
    const rig = makeRig({ stats: entityStatsFromBlock(block), slots: slotsWith('sm_badao'), rules: { passives: { sm_zhantie: 0 } } });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 80);
    const outcome = rig.world.applyHit(rig.hero, dummy, { damagePercent: 10, damageType: 'physical', hitstunTicks: 1, hitstopTicks: 0 }, null, NO_MODIFIERS, 0, 0);
    expect(outcome.damage.crit).toBe(true);
    expect(dummy.buffs.has('sm_zhantie')).toBe(false);
  });
});

describe('SwordmasterCombatWorld · 修改器合并', () => {
  it('外部修改器（异界套）与流心姿态惩罚加算；非流心系不受惩罚；姿态内无惩罚', () => {
    const rig = makeRig({ slots: slotsWith('sm_lx_ci') });
    const provider = rig.rules.modifierProviderFor(rig.hero);
    expect(provider('sm_lx_ci')).toMatchObject({ damagePct: LIUXIN_DIRECT_DAMAGE_PENALTY });
    expect(provider('sm_badao')).toMatchObject({ damagePct: 0 });
    rig.world.applyBuff(rig.hero, rig.hero, 'sm_liuxin_stance');
    expect(provider('sm_lx_ci')).toMatchObject({ damagePct: 0 });

    // 世界把外部修改器与姿态惩罚合并：带 +50% 异界套时，姿态外的流心：刺 = +50 − 20 = +30%
    const events = createEventBus<SimEvents>();
    const world = createSwordmasterWorld({
      tuning: resolveTuning(defaultTuningValues()),
      rng: createRng(7),
      events,
      skills: swordmasterSkillRegistry(),
      buffs: BUFF_REGISTRY,
      modifiers: () => ({ ...NO_MODIFIERS, damagePct: 50 }),
    });
    const hero = world.spawn({ kind: 'player', name: '剑魂', pos: { x: 200, y: 70 }, stats: FLAT_HERO, skills: new SkillRuntime(slotsWith('sm_lx_ci')), body: { hw: 16, hd: 8, z0: 0, z1: 60 } });
    const dummy = spawnDummy(world, hero.pos.x + 44);
    const hits: number[] = [];
    events.on('combat:hit', (hit) => hits.push(hit.damage));
    world.tryCast(hero.id, 6);
    drive(world, hero, 80);
    expect(hits.length).toBe(4);
    expect(dummy.hp).toBeLessThan(dummy.maxHp);
    expect(hits.every((damage) => Math.abs(damage - pct(484.4) * 1.3) <= 1)).toBe(true);
  });
});
