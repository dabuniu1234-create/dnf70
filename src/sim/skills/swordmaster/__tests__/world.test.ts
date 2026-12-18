/**
 * SwordmasterCombatWorld：换武器 / 换技能页 / 分段表 / 受身 / 斩铁式暴击减防 / 非剑魂回退默认伤害 / 外部修改器透传。
 */

import { describe, expect, it } from 'vitest';
import { BUFF_REGISTRY } from '../../../../data/buffs';
import { createEventBus, type SimEvents } from '../../../events';
import { createRng } from '../../../rng';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
import { SLOT_COUNT, SkillRuntime, NO_MODIFIERS } from '../../../combat/skills';
import { entityStatsFromBlock } from '../../../stats/panel';
import {
  createSwordmasterWorld,
  nextSwordmasterLoadoutId,
  phaseSpecForHit,
  SM_BAOFENG_PHASES,
  SM_LIUXING_PHASES,
  SM_MENGLONG_PHASES,
} from '../index';
import { FLAT_HERO, PRESET_BLOCK, drive, driveUntil, makeRig, pct, scaled, slotsWith, spawnDummy, spawnToughDummy, swordmasterSkillRegistry, type HitEvent } from './harness';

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

  it('换技能页：觉醒页 A = 破军升龙击 … Q = 鬼斩 / W = 银光落刃；两页循环；与武器变体叠加', () => {
    const rig = makeRig();
    rig.world.setLoadout(rig.hero, 'sm_loadout_awaken');
    // 规格 §6 觉醒页：普攻 / 破军 / 斩龙击 / 暴风式 / 破空斩 / 流星落 / 万剑归宗 / 鬼斩 / 银光落刃，E..Y / Z 留空
    expect(rig.hero.skills?.slots).toEqual(['sm_basic_1', 'sm_pojun', 'sm_zhanlong', 'sm_baofeng', 'sm_shenkong', 'sm_liuxing', 'sm_wanjian', 'sm_ghostslash', 'sm_silver', ...Array<string | null>(SLOT_COUNT - 9).fill(null)]);
    expect(rig.world.loadoutIdOf(rig.hero)).toBe('sm_loadout_awaken');
    expect(nextSwordmasterLoadoutId(rig.world.loadoutIdOf(rig.hero))).toBe('sm_loadout_basic'); // 两页循环
    rig.world.setWeapon(rig.hero, 'shortsword');
    expect(rig.hero.skills?.slots[4]).toBe('sm_shenkong@shortsword'); // 短剑破空斩：范围 +40%
    rig.hero.buffs.remove('sm_quickhand'); // 换武器触发的疾影手（+10% 伤害 / +10% 暴击）不参与分段断言
  });

  it('短剑猛龙：4 段手动折返冲刺 = 355% + 435% + 435% + 475%（另带 4 道追踪龙卷风），第 4 段才浮空', () => {
    const variant = swordmasterSkillRegistry().get('sm_menglong@shortsword')!;
    expect(variant.frame.hits).toBe(1);
    const rig = makeRig({ slots: slotsWith('sm_menglong@shortsword') });
    rig.hero.pos.x = 300;
    const dummy = spawnToughDummy(rig.world, 500);
    const hits: HitEvent[] = [];
    rig.events.on('combat:hit', (hit) => hits.push(hit as HitEvent));
    const dashHits = () => hits.filter((h) => h.skillId === 'sm_menglong@shortsword');
    for (const [idx, dir] of ([1, -1, 1, -1] as const).entries()) {
      rig.world.setInputDirection(dir, 0);
      expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
      if (idx < 3) {
        drive(rig.world, rig.hero, 32);
      } else {
        expect(driveUntil(rig.world, rig.hero, () => dashHits().length >= 4, 40)).toBe(true);
      }
    }
    expect(dashHits().map((hit) => hit.damage)).toEqual([pct(355), pct(435), pct(435), pct(475)]);
    expect(dashHits()[3]?.targetState).toBe('airborne');
    expect(dummy.state).toBe('airborne');
    expect(rig.world.menglongTornadoes.length).toBe(4);
  });

  it('phaseSpecForHit：表长 = 段数逐段对应；变体段数 ≠ 表长时只有最后一击取终结段；frame.hits 缺省以表长为准', () => {
    // 太刀猛龙 3 段：越界沿用末段
    expect(phaseSpecForHit(SM_MENGLONG_PHASES, 0, 3)).toMatchObject({ damagePercent: scaled(355), launchHeight: 0 });
    expect(phaseSpecForHit(SM_MENGLONG_PHASES, 1, 3)).toMatchObject({ damagePercent: scaled(435), launchHeight: 0 });
    expect(phaseSpecForHit(SM_MENGLONG_PHASES, 2, 3)).toMatchObject({ damagePercent: scaled(489), launchHeight: 85 });
    expect(phaseSpecForHit(SM_MENGLONG_PHASES, 9, 3)).toMatchObject({ damagePercent: scaled(489) });
    // 变体段数 ≠ 表长（如 4 段）：前 3 段取首段（不浮空），第 4 段取终结
    for (let i = 0; i < 3; i++) expect(phaseSpecForHit(SM_MENGLONG_PHASES, i, 4)).toMatchObject({ damagePercent: scaled(355), launchHeight: 0 });
    expect(phaseSpecForHit(SM_MENGLONG_PHASES, 3, 4)).toMatchObject({ damagePercent: scaled(489), launchHeight: 85 });
    // 段数少于表长同理
    expect(phaseSpecForHit(SM_BAOFENG_PHASES, 0, 3)).toMatchObject({ damagePercent: scaled(272) });
    expect(phaseSpecForHit(SM_BAOFENG_PHASES, 1, 3)).toMatchObject({ damagePercent: scaled(272) });
    expect(phaseSpecForHit(SM_BAOFENG_PHASES, 2, 3)).toMatchObject({ damagePercent: scaled(1088) });
    // frame.hits 缺省（段数由区域 / 投射物次数决定）：按表长逐段
    expect(phaseSpecForHit(SM_BAOFENG_PHASES, 0, undefined)).toMatchObject({ damagePercent: scaled(272) });
    expect(phaseSpecForHit(SM_BAOFENG_PHASES, 2, undefined)).toMatchObject({ damagePercent: scaled(181) });
    expect(phaseSpecForHit(SM_BAOFENG_PHASES, 10, undefined)).toMatchObject({ damagePercent: scaled(1088) });
    expect(phaseSpecForHit(SM_LIUXING_PHASES, 0, undefined)).toMatchObject({ damageFlat: scaled(1050) });
    expect(phaseSpecForHit(SM_LIUXING_PHASES, 41, undefined)).toMatchObject({ damageFlat: scaled(6300) });
    // 不在分段表里的技能：undefined（沿用本体 hit）
    expect(phaseSpecForHit([], 0, 7)).toBeUndefined();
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
    // 传真实 SkillDef：skill = null 时走通用 CombatWorld 口径（默认伤害公式、不触发斩铁式叠层）
    const badao = swordmasterSkillRegistry().get('sm_badao')!;
    const spec = { damagePercent: 1000, damageType: 'physical' as const, hitstunTicks: 1, hitstopTicks: 0 };
    const first = rig.world.applyHit(rig.hero, dummy, spec, badao, NO_MODIFIERS, 0, 0);
    expect(first.damage.crit).toBe(true);
    expect(dummy.buffs.stacksOf('sm_zhantie')).toBe(1);
    const second = rig.world.applyHit(rig.hero, dummy, spec, badao, NO_MODIFIERS, 0, 0);
    expect(dummy.buffs.stacksOf('sm_zhantie')).toBe(2);
    // 面板取整口径（panel.ts）：round(round(720 × 1.12) × 8.2) = 6609
    const panelAtk = Math.round(Math.round(720 * 1.12) * (1 + 1800 / 250));
    const reduction = (defense: number): number => defense / (defense + 70 * 200);
    expect(first.damage.amount).toBe(Math.round(10 * panelAtk * (1 - reduction(14000)) * 1.5));
    // 第 2 次命中结算时目标身上只有第 1 次叠的 1 层（第 2 层是这次暴击之后才叠的）
    expect(second.damage.amount).toBe(Math.round(10 * panelAtk * (1 - reduction(14000 - 3377)) * 1.5));
    for (let i = 0; i < 12; i++) rig.world.applyHit(rig.hero, dummy, spec, badao, NO_MODIFIERS, 0, 0);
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

describe('SwordmasterCombatWorld · 修改器', () => {
  it('剑魂自身修改器恒为空；外部修改器（异界套 +50%）原样透传到伤害', () => {
    const rig = makeRig({ slots: slotsWith('sm_badao') });
    const provider = rig.rules.modifierProviderFor(rig.hero);
    expect(provider('sm_badao')).toMatchObject({ damagePct: 0 });
    expect(provider('sm_jianwu')).toMatchObject({ damagePct: 0 });

    const events = createEventBus<SimEvents>();
    const world = createSwordmasterWorld({
      tuning: resolveTuning(defaultTuningValues()),
      rng: createRng(7),
      events,
      skills: swordmasterSkillRegistry(),
      buffs: BUFF_REGISTRY,
      modifiers: () => ({ ...NO_MODIFIERS, damagePct: 50 }),
      persistentBuffs: false, // 只验证外部修改器透传，不叠加常驻 buff
    });
    const hero = world.spawn({ kind: 'player', name: '剑魂', pos: { x: 200, y: 70 }, stats: FLAT_HERO, skills: new SkillRuntime(slotsWith('sm_badao')), body: { hw: 16, hd: 8, z0: 0, z1: 60 } });
    const dummy = spawnDummy(world, hero.pos.x + 44);
    const hits: number[] = [];
    events.on('combat:hit', (hit) => hits.push(hit.damage));
    world.tryCast(hero.id, 6);
    drive(world, hero, 80);
    expect(hits.length).toBe(2);
    expect(dummy.hp).toBeLessThan(dummy.maxHp);
    const total = hits.reduce((sum, dmg) => sum + dmg, 0);
    expect(Math.abs(total - pct(1542) * 1.5)).toBeLessThanOrEqual(2);
  });
});
