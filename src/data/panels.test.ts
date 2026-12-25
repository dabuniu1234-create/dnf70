import { describe, expect, it } from 'vitest';
import { canAct, CombatWorld, computePanel, createEventBus, createRng, defaultTuningValues, entityStatsFromBlock, isStunned, KNOCKBACK_FRICTION, resolveTuning, SkillRuntime, withLayer, type CombatEntity, type SimEvents } from '../sim';
import { BUFF_REGISTRY } from './buffs';
import { CHARACTER_LIST, getCharacter } from './characters';
import { GRADUATION_BLOCKS, GRADUATION_STATS, GRADUATION_TEMPLATES, getGraduationBlock, getGraduationTemplate } from './panels';
import { SKILL_REGISTRY } from './skills';
import { DUMMY_RESPAWN_TICKS, TRAINING_DUMMY_SPAWNS, TRAINING_DUMMY_STATS, TRAINING_HERO } from './training';

describe('一期预设面板（formulas §7）', () => {
  it('三个角色的模板 → 面板逐项等于文档', () => {
    for (const def of CHARACTER_LIST) {
      const t = GRADUATION_TEMPLATES[def.id];
      const panel = computePanel(GRADUATION_BLOCKS[def.id]);
      expect(panel.level, def.id).toBe(70);
      expect(panel.str, def.id).toBe(t.str);
      expect(panel.int, def.id).toBe(t.int);
      expect(panel.vit, def.id).toBe(t.vit);
      expect(panel.spr, def.id).toBe(t.spr);
      expect(panel.hp, def.id).toBe(t.hp);
      expect(panel.mp, def.id).toBe(t.mp);
      // 武器攻击 = 65 粉毕业武器反推值（equipment/graduation.ts）：原 §7 的 +12 强化无视 232 已折算进武器物攻（720×8.2+232 → 750×8.2），
      // 所以 weaponPhys 比模板高、ignoreAtk 恒 0（强化下线，0 增幅 = 无视 0）。帝血弑天 / 天帝无视本就为 0，武器值 = 模板值
      // 天帝主属性智力、物攻按短剑比反推（651 vs 模板 560），对魔法职业无实际影响，容差 20%
      if (def.id === 'swordmaster') expect(panel.weaponPhysicalAtk).toBe(750);
      else expect(Math.abs(panel.weaponPhysicalAtk - t.weaponPhys) / t.weaponPhys, def.id).toBeLessThan(def.id === 'asura' ? 0.2 : 0.01);
      // 寒光幻影剑 750 / 675（光剑比 0.9）；裂岳崩山剑 680 / 503（巨剑比 0.739，模板 500，反推取整 ±1% 内）
      if (def.id === 'swordmaster') expect(panel.weaponMagicalAtk).toBe(675);
      else expect(Math.abs(panel.weaponMagicalAtk - t.weaponMag) / t.weaponMag, def.id).toBeLessThan(0.01);
      expect(panel.ignoreAtk, def.id).toBe(0);
      expect(panel.independent, def.id).toBe(t.independent);
      expect(panel.pcrit, def.id).toBe(t.pcrit / 100);
      expect(panel.mcrit, def.id).toBe(t.mcrit / 100);
      expect(panel.elStrong, def.id).toEqual({ fire: t.elStrong.fire ?? 0, ice: t.elStrong.ice ?? 0, light: t.elStrong.light ?? 0, dark: t.elStrong.dark ?? 0 });
      expect(panel.aspd, def.id).toBe(t.aspd);
      expect(panel.cast, def.id).toBe(t.cast);
      expect(panel.mspd, def.id).toBe(t.mspd);
      expect(panel.physicalAtk, def.id).toBe(Math.round(panel.weaponPhysicalAtk * (1 + t.str / 250)) + panel.ignoreAtk);
      expect(panel.magicalAtk, def.id).toBe(Math.round(panel.weaponMagicalAtk * (1 + t.int / 250)) + panel.ignoreAtk);
      expect(panel.weaponElement, def.id).toBe(t.weaponElement);
      expect(GRADUATION_STATS[def.id].block).toBe(GRADUATION_BLOCKS[def.id]);
      expect(GRADUATION_STATS[def.id].maxHp, def.id).toBe(t.hp);
    }
    // 三个关键数（新口径：剑神 750 × 8.2 = 6150 ≈ 旧 720×8.2+232 = 6136，差 0.2%，balance 仍 40.0%）；
    // 帝血弑天 680 × 10.2 = 6936；天帝 760 × 10.2 = 7752
    expect(computePanel(GRADUATION_BLOCKS.swordmaster).physicalAtk).toBe(6150);
    expect(computePanel(GRADUATION_BLOCKS.berserker).physicalAtk).toBe(6936);
    expect(computePanel(GRADUATION_BLOCKS.asura).magicalAtk).toBe(7752);
    expect(getGraduationBlock('nope')).toBeUndefined();
    expect(getGraduationTemplate('berserker')?.name).toBe('帝血弑天');
  });

  it('成长种子来自角色注册表（1 级占位）；70 级裸装力量 = 1800 × 0.4', () => {
    expect(getCharacter('swordmaster')?.baseStats.strength).toBe(70);
    expect(GRADUATION_BLOCKS.swordmaster.base.str).toBe(720);
  });

  it('训练场英雄 = 剑神毕业配装面板：HP 18000 / MP 9000 / 面板物攻 6150 / 物暴 50% / 带 block', () => {
    expect(TRAINING_HERO.stats).toMatchObject({ hp: 18000, maxHp: 18000, mp: 9000, maxMp: 9000, level: 70, critChance: 0.5 });
    expect(TRAINING_HERO.stats.defense).toBeGreaterThan(0); // 60 蓝防具 5 件现在真的给防御（pdef 4320）
    expect(TRAINING_HERO.stats.physicalAtk).toBe(6150);
    expect(TRAINING_HERO.stats.magicalAtk).toBe(2565);
    expect(TRAINING_HERO.stats.block).toBe(GRADUATION_BLOCKS.swordmaster);
    expect(TRAINING_HERO.slots[0]).toBe('sm_basic_1');
  });

  it('木桩：Boss 口径（HP 10 000 / 物防 20 000 / 70 级），走 StatBlock 路径', () => {
    expect(TRAINING_DUMMY_STATS).toMatchObject({ hp: 10_000, maxHp: 10_000, level: 70, defense: 20_000, critChance: 0 });
    expect(TRAINING_DUMMY_STATS.block?.level).toBe(70);
    expect(TRAINING_DUMMY_SPAWNS.length).toBe(3);
    expect(DUMMY_RESPAWN_TICKS).toBe(90);
  });
});

describe('训练场伤害 = 手算（验收：训练场伤害与手算一致）', () => {
  const DT = 1 / 60;
  /**
   * 手算（formulas.md §2.1 + 防御区 §1）：木桩物防 20 000 → 防御区 = 1 − 20000 / (20000 + 70 × 200) = 1 − 20000/34000。
   * 0 增幅 = 无视 0，面板物攻 6150 全部走防御区。一式% = 文档值 154% × BOSS_HP_SCALE = 0.9419%。
   */
  const DEF_FACTOR = 1 - 20_000 / 34_000;
  const BASIC1_PCT = SKILL_REGISTRY.get('sm_basic_1')!.hit!.damagePercent!;
  const NON_CRIT = Math.round(6150 * (BASIC1_PCT / 100) * (1 + 60 / 220) * DEF_FACTOR);
  const CRIT = Math.round(6150 * (BASIC1_PCT / 100) * (1 + 60 / 220) * DEF_FACTOR * 1.5);

  function trainingWorld(seed: number, heroStats = TRAINING_HERO.stats, extra: { counterHits?: boolean } = {}) {
    const events = createEventBus<SimEvents>();
    const world = new CombatWorld({ tuning: resolveTuning(defaultTuningValues()), rng: createRng(seed), events, skills: SKILL_REGISTRY, buffs: BUFF_REGISTRY, counterHits: extra.counterHits });
    const hero: CombatEntity = world.spawn({ kind: 'player', name: TRAINING_HERO.name, pos: { x: 200, y: 70 }, stats: heroStats, skills: new SkillRuntime(TRAINING_HERO.slots), body: { hw: 16, hd: 8, z0: 0, z1: 60 } });
    const dummy = world.spawn({ kind: 'dummy', name: '木桩', pos: { x: 240, y: 70 }, stats: TRAINING_DUMMY_STATS, body: { hw: 18, hd: 8, z0: 0, z1: 56 } });
    const hits: SimEvents['combat:hit'][] = [];
    events.on('combat:hit', (hit) => hits.push(hit));
    const drive = (ticks: number): void => {
      for (let i = 0; i < ticks; i++) {
        if (!(canAct(hero) && !world.casts.has(hero.id))) world.stepBody(hero, DT, isStunned(hero.state) ? KNOCKBACK_FRICTION : undefined);
        world.step(DT);
      }
    };
    return { world, hero, dummy, hits, drive };
  }

  it('默认种子 70：普攻一式第 4 步命中，伤害 = 手算值', () => {
    const { hero, dummy, hits, drive, world } = trainingWorld(70);
    expect(hero.block).toBe(GRADUATION_BLOCKS.swordmaster);
    expect('rejected' in world.tryCast(hero.id, 0)).toBe(false);
    drive(3);
    expect(hits.length).toBe(0);
    drive(1);
    expect(hits.length).toBe(1);
    const hit = hits[0]!;
    expect(hit.skillId).toBe('sm_basic_1');
    expect(hit.damage).toBe(hit.crit ? CRIT : NON_CRIT);
    // 默认种子 70 的第一次暴击掷骰为非暴击（formulas-impl.md §4 口径，一式 154% × BOSS_HP_SCALE，木桩 Boss 口径防御区）
    expect(hit.crit).toBe(false);
    expect(hit.damage).toBe(NON_CRIT);
    expect(dummy.hp).toBe(10_000 - hit.damage);
    drive(60);
    // 三段连击之后木桩掉血总量也必须等于逐段手算之和
    const total = hits.reduce((sum, h) => sum + h.damage, 0);
    expect(dummy.hp).toBe(10_000 - total);
  });

  it('破招 ×1.25：目标出手中被击 → NON_CRIT × 1.25；counterHits: false 关闭 → NON_CRIT', () => {
    const expected = Math.round(NON_CRIT * 1.25);
    for (const [counterHits, expectedDamage] of [
      [undefined, expected],
      [false, NON_CRIT],
    ] as const) {
      const { hits, drive, world, hero, dummy } = trainingWorld(70, TRAINING_HERO.stats, { counterHits });
      world.tryCast(hero.id, 0);
      drive(3);
      dummy.state = 'skill'; // 目标正处于出手中
      drive(1);
      expect(hits.length).toBe(1);
      expect(hits[0]!.damage).toBe(expectedDamage);
    }
  });

  it('物暴 0% → 必不暴击 NON_CRIT；物暴 100% → 必暴击 CRIT（修改装备层暴击，其余走同一公式）', () => {
    for (const [pcrit, expected, isCrit] of [
      [0, NON_CRIT, false],
      [100, CRIT, true],
    ] as const) {
      const block = GRADUATION_BLOCKS.swordmaster;
      const stats = entityStatsFromBlock(withLayer(block, 'equipment', { ...block.equipment, pcrit }), { antiMagicThreshold: undefined });
      const { hits, drive, world, hero } = trainingWorld(70, stats);
      world.tryCast(hero.id, 0);
      drive(6);
      expect(hits.length).toBe(1);
      expect(hits[0]!.crit).toBe(isCrit);
      expect(hits[0]!.damage).toBe(expected);
    }
  });
});
