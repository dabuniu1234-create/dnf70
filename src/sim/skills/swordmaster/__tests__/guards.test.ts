/**
 * 鬼剑士共通技能（剑魂口径）：上挑 / 三段斩 / 后跳 + 后跳斩 / 格挡 / 银光落刃 / 鬼斩 / 裂波斩 / 卡赞。
 * 数值口径：2026-12-08 重构规格 §2。
 */

import { describe, expect, it } from 'vitest';
import { NO_MODIFIERS } from '../../../combat/skills';
import { EMPTY_EFFECTS } from '../../../core/buffs';
import { BOSS_HP_SCALE, PRESET_BLOCK, collect, drive, makeRig, pct, presetStats, slotsWith, spawnDummy, type HitEvent } from './harness';
import { entityStatsFromBlock } from '../../../stats/panel';
import { KAZAN_STRENGTH } from '../index';

const STEP = 1 / 60;

describe('鬼剑士共通 · 上挑 / 三段斩 / 后跳', () => {
  it('上挑：浮空 → 落地倒地 → 起身无敌', () => {
    const rig = makeRig({ slots: slotsWith('sm_uppercut') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 40);
    rig.world.tryCast(rig.hero.id, 6);
    for (let i = 0; i < 8; i++) rig.world.step(STEP);
    expect(dummy.state).toBe('airborne');
    expect(dummy.pos.z).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) rig.world.step(STEP);
    expect(dummy.state).toBe('down');
    for (let i = 0; i < 45; i++) rig.world.step(STEP);
    expect(dummy.state).toBe('idle');
    // 敌人倒地起身不再白嫖 1 秒无敌，避免视觉命中却丢伤害
    expect(dummy.invulnerableTicks).toBe(0);
  });

  it('五段斩：剑魂逐段可控方向跑图技，5 段合计横跨整图（~1425px），末段进 CD 5s，每段 72%', () => {
    const rig = makeRig({ slots: slotsWith('sm_triple') });
    rig.hero.pos.x = 70;
    // 沿 1425px 跑图路径放置 5 个目标，逐段连放验证 5 段全程贯穿
    for (const dx of [100, 385, 670, 955, 1240]) spawnDummy(rig.world, rig.hero.pos.x + dx);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    for (let s = 0; s < 5; s++) {
      rig.world.setInputDirection(1, 0);
      expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
      drive(rig.world, rig.hero, 50);
    }
    expect(rig.hero.skills?.remaining('sm_triple')).toBeGreaterThan(250); // 满 5 段进入 5s CD
    expect(hits.length).toBe(5);
    expect(hits.every((hit) => hit.damage === pct(72))).toBe(true);
    expect(rig.hero.pos.x - 70).toBeGreaterThanOrEqual(1300); // 横跨整图
  });

  it('后跳：全职业统一抛物线跳跃+后移（90px / 22 帧 / 滞空 23 帧）、无敌 0.3s；取消窗内按攻击接后跳斩', () => {
    const rig = makeRig({ slots: slotsWith('sm_backstep') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x - 15); // 贴脸：后跳起跳后在取消窗按攻击接后跳斩（宽弧 90）
    rig.hero.facing = -1; // 面朝目标，后跳 = 向右退
    const cast = rig.world.tryCast(rig.hero.id, 6);
    expect('rejected' in cast).toBe(false);
    expect(rig.hero.invulnerableTicks).toBe(18);
    expect(rig.hero.onGround).toBe(false); // 真实抛物线离地起跳
    expect(rig.hero.mp).toBe(9000);
    // 推进 12 帧后已跳到空中并向后位移 ~49px，此时按攻击立刻取消接后跳斩并命中目标
    drive(rig.world, rig.hero, 12);
    expect(rig.hero.pos.z).toBeGreaterThan(25);
    expect(rig.hero.pos.x).toBeGreaterThan(200 + 40);
    const next = rig.world.tryCast(rig.hero.id, 0);
    expect('rejected' in next).toBe(false);
    expect('skillId' in next && next.skillId).toBe('sm_backstep_slash');
    drive(rig.world, rig.hero, 30);
    expect(dummy.hp).toBeLessThan(dummy.maxHp);
  });

  it('后跳斩也可直接放进技能格：300% ※', () => {
    const rig = makeRig({ slots: slotsWith('sm_backstep_slash') });
    spawnDummy(rig.world, rig.hero.pos.x + 40);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 30);
    expect(hits.length).toBe(1);
    expect(hits[0]?.damage).toBe(pct(300));
  });
});

describe('鬼剑士共通 · 格挡 / 银光落刃 / 鬼斩 / 裂波斩 / 卡赞', () => {
  it('格挡：施放后 0.5s 内受到的伤害 -90%', () => {
    const rig = makeRig({ slots: slotsWith('sm_block') });
    const enemy = spawnDummy(rig.world, rig.hero.pos.x + 40, 70, { stats: { hp: 1000, maxHp: 1000, defense: 0, level: 70, physicalAtk: 1000 } });
    const spec = { damagePercent: 100, damageType: 'physical' as const, hitstunTicks: 6 };
    const before = rig.world.applyHit(enemy, rig.hero, spec, null, NO_MODIFIERS, 0, 0);
    expect(before.damage.amount).toBe(1000);
    drive(rig.world, rig.hero, 12); // 顿帧 4 tick + 硬直 6 tick 结束后才能施放（canAct）
    expect(rig.hero.state).toBe('idle');
    rig.hero.hp = rig.hero.maxHp;
    const cast = rig.world.tryCast(rig.hero.id, 6);
    expect('rejected' in cast).toBe(false);
    expect(rig.hero.buffs.has('sm_block')).toBe(true);
    // 施放动作 8 帧结束后再挨打：动作中被击按引擎口径算破招（×1.25），与格挡减伤无关
    drive(rig.world, rig.hero, 9);
    expect(rig.hero.state).toBe('idle');
    expect(rig.hero.buffs.remainingOf('sm_block')).toBeGreaterThan(0);
    const blocked = rig.world.applyHit(enemy, rig.hero, spec, null, NO_MODIFIERS, 0, 0);
    expect(blocked.damage.amount).toBe(100);
    for (let i = 0; i < 40; i++) rig.world.step(STEP);
    rig.hero.hp = rig.hero.maxHp;
    expect(rig.hero.buffs.has('sm_block')).toBe(false);
    expect(rig.world.applyHit(enemy, rig.hero, spec, null, NO_MODIFIERS, 0, 0).damage.amount).toBe(1000);
  });

  it('银光落刃 / 鬼斩：跳斩范围攻击，鬼斩小浮空', () => {
    const silver = makeRig({ slots: slotsWith('sm_silver') });
    const far = spawnDummy(silver.world, silver.hero.pos.x + 70, 100); // 纵深 70 / 范围 80×70 覆盖
    silver.world.tryCast(silver.hero.id, 6);
    drive(silver.world, silver.hero, 20);
    expect(far.hp).toBeLessThan(far.maxHp);
    expect(far.state).toBe('hit');

    const ghost = makeRig({ slots: slotsWith('sm_ghostslash') });
    const dummy = spawnDummy(ghost.world, ghost.hero.pos.x + 40);
    ghost.world.tryCast(ghost.hero.id, 6);
    drive(ghost.world, ghost.hero, 10);
    expect(dummy.state).toBe('airborne');
  });

  it('裂波斩：3 段 145 + 217 + 174 均摊 + 固伤（规格 §2 独立×5.4，按旧字面口径等比 = 544）按独立 / 力量放大', () => {
    const run = (independent: number): number => {
      const block = { ...PRESET_BLOCK, base: { ...PRESET_BLOCK.base, independent } };
      const rig = makeRig({ stats: entityStatsFromBlock(block), slots: slotsWith('sm_wave') });
      spawnDummy(rig.world, rig.hero.pos.x + 44);
      const hits = collect<HitEvent>(rig.events, 'combat:hit');
      rig.world.tryCast(rig.hero.id, 6);
      drive(rig.world, rig.hero, 60);
      expect(hits.length).toBe(3);
      return hits.reduce((sum, hit) => sum + hit.damage, 0);
    };
    const withIndependent = run(1200);
    const without = run(0);
    // 每段固伤基准 544 × BOSS_HP_SCALE / 3 → × 独立 1.2 × (1 + 1800/250)，三段合计（重构规格 §2；固伤口径见 guards.ts WAVE_FLAT 注释）
    expect(Math.abs(withIndependent - without - ((544 * BOSS_HP_SCALE) / 3) * 1.2 * 8.2 * 3)).toBeLessThan(6);
  });

  it('刀魂之卡赞：20s buff，力量 +150 进面板', () => {
    const rig = makeRig({ stats: presetStats(), slots: slotsWith('sm_kazan') });
    const before = rig.rules.attackerPanel(rig.hero, EMPTY_EFFECTS, 'katana');
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.buffs.has('sm_kazan')).toBe(true);
    expect(rig.hero.buffs.remainingOf('sm_kazan')).toBe(1200);
    const after = rig.rules.attackerPanel(rig.hero, rig.hero.buffs.aggregate(rig.world.buffs), 'katana');
    expect(after.str - before.str).toBe(KAZAN_STRENGTH);
    expect(after.physicalAtk).toBeGreaterThan(before.physicalAtk);
  });
});
