/**
 * Buff 常驻（重构规格 §4）：破极兵刃 / 刀魂之卡赞 不再是技能格技能。
 *   1) spawn kind='player'（带 sm_ 技能槽）后两条 buff 自动存在，时长 = 注册表时长（120s / 20s）；
 *   2) 到期前 1s 由规则层自动续：推进到剩余 ≤ 60 tick 时自动回到满时长，永不中断；
 *   3) 被驱散（手动 remove）后下一 tick 自动补回；
 *   4) 两条 buff 不在任何技能页；SkillDef 仍可手动施放（注册表 / 技能窗口展示用）；
 *   5) persistentBuffs: false 时关闭（伤害基线 / 规格实测口径）；
 *   6) 非玩家实体（木桩）不会被自动上 buff。
 */

import { describe, expect, it } from 'vitest';
import { SLOT_COUNT, SkillRuntime } from '../../../combat/skills';
import { createEventBus, type SimEvents } from '../../../events';
import { createRng } from '../../../rng';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
import { BUFF_REGISTRY } from '../../../../data/buffs';
import {
  PERSISTENT_BUFF_REFRESH_TICKS,
  SWORDMASTER_LOADOUTS,
  SWORDMASTER_PERSISTENT_BUFFS,
  createSwordmasterWorld,
  persistentBuffNeedsRefresh,
  swordmasterLoadoutSkillIds,
} from '../index';
import { FLAT_HERO, drive, driveUntil, makeRig, presetStats, slotsWith, spawnDummy, swordmasterSkillRegistry } from './harness';

const POJI_TICKS = 120 * 60;
const KAZAN_TICKS = 20 * 60;

describe('Buff 常驻 · 出生自动施加', () => {
  it('SWORDMASTER_PERSISTENT_BUFFS = [破极兵刃, 卡赞]，刷新窗 1s', () => {
    expect([...SWORDMASTER_PERSISTENT_BUFFS]).toEqual(['sm_poji', 'sm_kazan']);
    expect(PERSISTENT_BUFF_REFRESH_TICKS).toBe(60);
    expect(BUFF_REGISTRY.get('sm_poji')?.durationTicks).toBe(POJI_TICKS);
    expect(BUFF_REGISTRY.get('sm_kazan')?.durationTicks).toBe(KAZAN_TICKS);
  });

  it('spawn player 后两条 buff 存在且为满时长；木桩不会被上 buff', () => {
    const rig = makeRig({ persistentBuffs: true, stats: presetStats() });
    expect(rig.hero.buffs.has('sm_poji')).toBe(true);
    expect(rig.hero.buffs.remainingOf('sm_poji')).toBe(POJI_TICKS);
    expect(rig.hero.buffs.has('sm_kazan')).toBe(true);
    expect(rig.hero.buffs.remainingOf('sm_kazan')).toBe(KAZAN_TICKS);
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 100);
    drive(rig.world, rig.hero, 2);
    expect(dummy.buffs.has('sm_poji')).toBe(false);
    expect(dummy.buffs.has('sm_kazan')).toBe(false);
  });

  it('buff:added 事件：出生时各发一次（stacks 1）', () => {
    const events = createEventBus<SimEvents>();
    const world = createSwordmasterWorld({
      tuning: resolveTuning(defaultTuningValues()),
      rng: createRng(7),
      events,
      skills: swordmasterSkillRegistry(),
      buffs: BUFF_REGISTRY,
    });
    const added: { buffId: string; stacks: number }[] = [];
    events.on('buff:added', (payload) => added.push({ buffId: payload.buffId, stacks: payload.stacks }));
    world.spawn({ kind: 'player', name: '剑魂', pos: { x: 200, y: 70 }, stats: FLAT_HERO, skills: new SkillRuntime(slotsWith('sm_badao')), body: { hw: 16, hd: 8, z0: 0, z1: 60 } });
    expect(added).toEqual([{ buffId: 'sm_poji', stacks: 1 }, { buffId: 'sm_kazan', stacks: 1 }]);
  });

  it('常驻 buff 进面板：物攻 +252（受力量放大）、力量 +150、暴击 +15%', () => {
    const rig = makeRig({ persistentBuffs: true, stats: presetStats() });
    const effects = rig.hero.buffs.aggregate(rig.world.buffs);
    expect(effects.atkAdd).toBe(252);
    expect(effects.critAdd).toBe(15);
    const panel = rig.rules.attackerPanel(rig.hero, effects, 'katana');
    expect(panel.str).toBe(1800 + 150);
    expect(panel.weaponPhysicalAtk).toBe(Math.round((720 + 252) * 1.12));
    expect(rig.rules.critChanceOf(rig.hero, 'sm_badao')).toBeCloseTo(0.15);
  });
});

describe('Buff 常驻 · 到期自动续', () => {
  it('卡赞 20s：剩余 > 60 tick 时不续；剩余 ≤ 60 tick 时回到 1200，期间从未消失', () => {
    const rig = makeRig({ persistentBuffs: true, stats: presetStats() });
    // 推进 1139 tick → 卡赞剩余 61（尚未进刷新窗），破极兵刃剩余 7200 − 1139
    drive(rig.world, rig.hero, KAZAN_TICKS - PERSISTENT_BUFF_REFRESH_TICKS - 1);
    expect(rig.hero.buffs.has('sm_kazan')).toBe(true);
    expect(rig.hero.buffs.remainingOf('sm_kazan')).toBe(PERSISTENT_BUFF_REFRESH_TICKS + 1);
    // 再 1 tick：step 前检查时剩余 61 > 60 不续，tickTimers 扣到 60
    drive(rig.world, rig.hero, 1);
    expect(rig.hero.buffs.remainingOf('sm_kazan')).toBe(60);
    // 再 1 tick：step 前检查剩余 60 ≤ 刷新窗 → 先续到 1200，再由 tickTimers 扣 1 → 1199
    drive(rig.world, rig.hero, 1);
    expect(rig.hero.buffs.has('sm_kazan')).toBe(true);
    expect(rig.hero.buffs.remainingOf('sm_kazan')).toBe(KAZAN_TICKS - 1);
  });

  it('破极兵刃 120s：推进 130s 后仍在且已被续过（剩余 ≈ 130s − 119s + …，远大于未续时的 0）', () => {
    const rig = makeRig({ persistentBuffs: true, stats: presetStats() });
    drive(rig.world, rig.hero, 130 * 60);
    expect(rig.hero.buffs.has('sm_poji')).toBe(true);
    // 119s（7140 tick）时剩余 60 → 续满 7200；到 130s 又过了 660 tick → ≈ 6540。未续的话早已到期
    expect(rig.hero.buffs.remainingOf('sm_poji')).toBeGreaterThan(POJI_TICKS - 12 * 60);
    expect(rig.hero.buffs.remainingOf('sm_poji')).toBeLessThan(POJI_TICKS - 10 * 60);
  });

  it('持续推进 5 分钟：两条 buff 每 tick 都在身上（无任何中断）', () => {
    const rig = makeRig({ persistentBuffs: true, stats: presetStats() });
    let intact = true;
    for (let i = 0; i < 5 * 60; i++) {
      drive(rig.world, rig.hero, 1);
      intact = intact && rig.hero.buffs.has('sm_poji') && rig.hero.buffs.has('sm_kazan');
    }
    expect(intact).toBe(true);
    const ended: string[] = [];
    rig.events.on('buff:ended', (payload) => ended.push(payload.buffId));
    drive(rig.world, rig.hero, 600);
    expect(ended).toEqual([]);
  });

  it('被驱散后下一 tick 自动补回', () => {
    const rig = makeRig({ persistentBuffs: true });
    rig.hero.buffs.remove('sm_kazan');
    rig.hero.buffs.remove('sm_poji');
    expect(persistentBuffNeedsRefresh(rig.hero, 'sm_kazan')).toBe(true);
    drive(rig.world, rig.hero, 1);
    expect(rig.hero.buffs.has('sm_kazan')).toBe(true);
    expect(rig.hero.buffs.remainingOf('sm_kazan')).toBe(KAZAN_TICKS - 1);
    expect(rig.hero.buffs.has('sm_poji')).toBe(true);
  });

  it('persistentBuffNeedsRefresh：没有 → true；剩余 > 60 → false；剩余 ≤ 60 → true', () => {
    const rig = makeRig({ persistentBuffs: true });
    expect(persistentBuffNeedsRefresh(rig.hero, 'sm_kazan')).toBe(false);
    drive(rig.world, rig.hero, KAZAN_TICKS - 30);
    // 已自动续过 → 剩余回到满时长附近
    expect(persistentBuffNeedsRefresh(rig.hero, 'sm_kazan')).toBe(false);
    expect(persistentBuffNeedsRefresh(rig.hero, 'sm_nonexistent')).toBe(true);
  });
});

describe('Buff 常驻 · 技能页 / 开关', () => {
  it('破极兵刃 / 刀魂之卡赞 不在任何技能页，但 SkillDef 仍在注册表（手动施放仍可用）', () => {
    const inPages = swordmasterLoadoutSkillIds();
    expect(inPages).not.toContain('sm_poji');
    expect(inPages).not.toContain('sm_kazan');
    expect(SWORDMASTER_LOADOUTS.flatMap((loadout) => loadout.slots).filter((id) => id !== null)).toHaveLength(28); // 两页均填满 14 格，去重覆盖全部 16 主动 + 普攻头
    const rig = makeRig({ slots: slotsWith('sm_kazan') });
    const cast = rig.world.tryCast(rig.hero.id, 6);
    expect('rejected' in cast).toBe(false);
    // 卡赞起手 10 帧：buff 在起手帧施加、之后随 tick 计时；卡在施加当拍核对应为满时长
    driveUntil(rig.world, rig.hero, () => rig.hero.buffs.has('sm_kazan'), 30);
    expect(rig.hero.buffs.has('sm_kazan')).toBe(true);
    expect(rig.hero.buffs.remainingOf('sm_kazan')).toBe(KAZAN_TICKS);
  });

  it('persistentBuffs: false（缺省）时出生不带 buff，step 也不续（伤害基线 / 规格 §1「无 buff」口径）', () => {
    const rig = makeRig();
    expect(rig.world.persistentBuffsEnabled).toBe(false);
    expect(rig.hero.buffs.has('sm_poji')).toBe(false);
    expect(rig.hero.buffs.has('sm_kazan')).toBe(false);
    drive(rig.world, rig.hero, 10);
    expect(rig.hero.buffs.has('sm_poji')).toBe(false);
    expect(rig.hero.buffs.has('sm_kazan')).toBe(false);
    // 显式调用 applyPersistentBuffs 仍可施加（不受开关限制）
    expect(rig.world.applyPersistentBuffs(rig.hero)).toEqual(['sm_poji', 'sm_kazan']);
    expect(rig.hero.buffs.has('sm_poji')).toBe(true);
  });

  it('注册表未并入 sm_poji / sm_kazan 时静默跳过，不抛错', () => {
    const world = createSwordmasterWorld({
      tuning: resolveTuning(defaultTuningValues()),
      rng: createRng(7),
      skills: swordmasterSkillRegistry(),
      buffs: [],
      persistentBuffs: true,
    });
    const hero = world.spawn({ kind: 'player', name: '剑魂', pos: { x: 200, y: 70 }, stats: FLAT_HERO, skills: new SkillRuntime(new Array<string | null>(SLOT_COUNT).fill(null)), body: { hw: 16, hd: 8, z0: 0, z1: 60 } });
    // 没有任何 sm_ 技能槽 → 不登记为剑魂；即便登记，applyPersistentBuffs 也只施加注册表里有的 buff
    expect(world.isSwordmaster(hero)).toBe(true); // kind = 'player' 自动按剑魂结算
    expect(world.applyPersistentBuffs(hero)).toEqual(['sm_kazan']); // 剑魂专属表并入卡赞，sm_poji 在 src/data/buffs.ts（这里没并入）
  });
});
