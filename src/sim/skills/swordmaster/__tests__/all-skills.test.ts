/**
 * 全技能表驱动校验：每个主动技能都能施放，MP / 冷却 / 段数 / 总百分比与 swordmaster.md 一致；
 * 注册表、技能页、武器变体的结构约束。
 */

import { describe, expect, it } from 'vitest';
import { SLOT_COUNT, SkillRuntime } from '../../../combat/skills';
import { totalFrames } from '../../../core/frame-data';
import {
  SWORDMASTER_ACTIVE_SKILL_IDS,
  SWORDMASTER_BASIC,
  SWORDMASTER_BASIC_CHAIN,
  SWORDMASTER_LOADOUTS,
  SWORDMASTER_SKILLS,
  SWORDMASTER_SLOTS,
  SWORDMASTER_VARIANTS,
  getSwordmasterSkill,
  hasWeaponVariant,
  LIUXIN_DIRECT_DAMAGE_PENALTY,
  presetPassiveLevels,
  skillIdForWeapon,
  swordmasterLoadoutSkillIds,
  SWORDMASTER_PASSIVES,
} from '../index';
import { FLAT_HERO, MASTERY, castAndDrive, collect, drive, makeRig, slotsWith, spawnDummy } from './harness';
import type { SimEvents } from '../../../events';

/** swordmaster.md §2 / §3 的文档值（满级；太刀口径） */
interface DocRow {
  name: string;
  cd: number;
  mp: number;
  /** 太刀口径总百分比（多段之和） */
  total: number;
  hits: number;
  /** 流心系在姿态外直接施放：威力 ※ −20% */
  outOfStance?: boolean;
}

const STANCE_FACTOR = 1 + LIUXIN_DIRECT_DAMAGE_PENALTY / 100;

const DOC: Record<string, DocRow> = {
  sm_basic_1: { name: '里·鬼剑术·一式', cd: 0, mp: 0, total: 180, hits: 1 },
  sm_basic_2: { name: '里·鬼剑术·二式', cd: 0, mp: 0, total: 180, hits: 1 },
  sm_basic_3: { name: '里·鬼剑术·三式', cd: 0, mp: 0, total: 240, hits: 1 },
  sm_basic_4: { name: '里·鬼剑术·四式', cd: 0, mp: 0, total: 280, hits: 1 },
  sm_uppercut: { name: '上挑', cd: 120, mp: 15, total: 300, hits: 1 },
  sm_triple: { name: '三段斩', cd: 240, mp: 20, total: 600, hits: 3 },
  sm_backstep: { name: '后跳', cd: 120, mp: 0, total: 0, hits: 0 },
  sm_backstep_slash: { name: '后跳斩', cd: 0, mp: 0, total: 300, hits: 1 },
  sm_block: { name: '格挡', cd: 120, mp: 10, total: 0, hits: 0 },
  sm_silver: { name: '银光落刃', cd: 300, mp: 25, total: 400, hits: 1 },
  sm_ghostslash: { name: '鬼斩', cd: 360, mp: 20, total: 350, hits: 1 },
  sm_wave: { name: '裂波斩', cd: 420, mp: 25, total: 526 + 788 + 630, hits: 3 },
  sm_kazan: { name: '刀魂之卡赞', cd: 1800, mp: 40, total: 0, hits: 0 },
  sm_liuxin: { name: '流心', cd: 60, mp: 10, total: 0, hits: 0 },
  sm_lx_ci: { name: '流心：刺', cd: 162, mp: 30, total: 692 * 0.7 * 4, hits: 4, outOfStance: true },
  sm_lx_yue: { name: '流心：跃', cd: 216, mp: 30, total: 2192, hits: 1, outOfStance: true },
  sm_lx_sheng: { name: '流心：升', cd: 360, mp: 35, total: 1856, hits: 2, outOfStance: true },
  sm_lx_kuang: { name: '流心：狂', cd: 1800, mp: 50, total: 0, hits: 0 },
  sm_poji: { name: '破极兵刃', cd: 1800, mp: 60, total: 0, hits: 0 },
  sm_pojun: { name: '破军升龙击', cd: 600, mp: 40, total: 1092 * 2 + 1639, hits: 3 },
  sm_badao: { name: '拔刀斩', cd: 900, mp: 50, total: 3874, hits: 1 },
  sm_menglong: { name: '猛龙断空斩', cd: 1200, mp: 60, total: 811 * 4 + 1622, hits: 5 },
  sm_jianwu: { name: '幻影剑舞', cd: 2700, mp: 100, total: 662 * 20, hits: 20 },
  sm_baofeng: { name: '极·鬼剑术（暴风式）', cd: 8700, mp: 200, total: 1173 * 2 + 781 * 8 + 4690, hits: 11 },
  sm_zhanlong: { name: '破军斩龙击', cd: 1800, mp: 80, total: 2116 + 3174 + 5290, hits: 3 },
  sm_dabadao: { name: '破空拔刀斩', cd: 3000, mp: 120, total: 7097, hits: 1 },
  sm_shenkong: { name: '极·神剑术（破空斩）', cd: 2100, mp: 120, total: 1672 * 6, hits: 6 },
  sm_liuxing: { name: '极·神剑术（流星落）', cd: 2700, mp: 150, total: 449 * 42, hits: 42 },
  sm_wanjian: { name: '万剑归宗', cd: 10800, mp: 300, total: 417 * 3 + 626 * 6 + 2501, hits: 10 },
};

describe('剑魂 · 全技能表驱动校验（swordmaster.md）', () => {
  it('文档表覆盖全部主动技能', () => {
    expect(Object.keys(DOC).sort()).toEqual([...SWORDMASTER_ACTIVE_SKILL_IDS].sort());
  });

  for (const [id, row] of Object.entries(DOC)) {
    it(`${row.name}（${id}）：CD ${row.cd} / MP ${row.mp} / ${row.hits} 段 / 总 ${row.total}%`, () => {
      const rig = makeRig({ slots: slotsWith(id) });
      const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
      const mpBefore = rig.hero.mp;
      const cast = rig.world.tryCast(rig.hero.id, 6);
      expect('rejected' in cast, 'rejected' in cast ? cast.rejected : '').toBe(false);
      const def = getSwordmasterSkill(id)!;
      // 冷却与 MP 在施放瞬间生效
      expect(rig.hero.mp).toBe(mpBefore - row.mp);
      expect(rig.hero.skills?.remaining(id)).toBe(row.cd > 0 ? row.cd : 0);
      expect(def.cooldownTicks).toBe(row.cd);
      expect(def.mpCost).toBe(row.mp);
      expect(def.name).toBe(row.name);
      // 推进到动作结束（含顿帧与区域持续）
      const ticks = Math.max(400, totalFrames(def.frame) + (def.area?.ticks ?? 0) + (def.projectile?.lifetimeTicks ?? 0) + row.hits * 6);
      const hits = collect<SimEvents['combat:hit']>(rig.events, 'combat:hit');
      drive(rig.world, rig.hero, ticks);
      const landed = hits.filter((hit) => hit.targetId === dummy.id);
      expect(landed.length).toBe(row.hits);
      if (row.hits > 0) {
        const total = landed.reduce((sum, hit) => sum + hit.damage, 0);
        // 扁平英雄物攻 1000 → 期望 = 总% × 10 × 精通倍率（× 姿态外惩罚）；每段独立取整，容差 = 段数
        const expected = row.total * 10 * MASTERY * (row.outOfStance ? STANCE_FACTOR : 1);
        expect(Math.abs(total - expected)).toBeLessThanOrEqual(row.hits + 1);
        expect(landed.every((hit) => hit.crit === false)).toBe(true);
      }
      expect(rig.world.casts.size).toBe(0);
      expect(rig.hero.state).toBe('idle');
    });
  }
});

describe('剑魂 · 注册表 / 技能页 / 武器变体结构', () => {
  it('技能 id 唯一，普攻链头固定，默认技能槽与训练场一致', () => {
    const ids = SWORDMASTER_SKILLS.map((skill) => skill.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(SWORDMASTER_BASIC).toBe('sm_basic_1');
    expect(SWORDMASTER_BASIC_CHAIN.map((skill) => skill.id)).toEqual(['sm_basic_1', 'sm_basic_2', 'sm_basic_3', 'sm_basic_4']);
    expect([...SWORDMASTER_SLOTS]).toEqual(['sm_basic_1', 'sm_uppercut', 'sm_triple', 'sm_lx_ci', 'sm_badao', 'sm_jianwu', 'sm_dabadao', null, null, null, null, null, null, null]);
    expect(() => new SkillRuntime(SWORDMASTER_SLOTS)).not.toThrow();
  });

  it(`每页 ${SLOT_COUNT} 格且第 0 格是普攻；全部主动技能至少在一页出现`, () => {
    for (const loadout of SWORDMASTER_LOADOUTS) {
      expect(loadout.slots.length).toBe(SLOT_COUNT);
      expect(loadout.slots[0]).toBe(SWORDMASTER_BASIC);
    }
    const covered = new Set(swordmasterLoadoutSkillIds());
    const chain = new Set(SWORDMASTER_BASIC_CHAIN.map((skill) => skill.id));
    for (const id of SWORDMASTER_ACTIVE_SKILL_IDS) {
      if (chain.has(id) || id === 'sm_backstep_slash') continue;
      expect(covered.has(id), `${id} 不在任何技能页`).toBe(true);
    }
  });

  it('武器变体：id 带 @武器、本体存在；太刀恒为基础口径', () => {
    expect(SWORDMASTER_VARIANTS.length).toBeGreaterThan(10);
    for (const variant of SWORDMASTER_VARIANTS) {
      expect(variant.id).toContain('@');
      const base = variant.id.split('@')[0]!;
      expect(getSwordmasterSkill(base)?.name).toBe(variant.name);
      expect(variant.source).toContain('变体');
    }
    expect(hasWeaponVariant('sm_jianwu', 'katana')).toBe(false);
    expect(skillIdForWeapon('sm_jianwu', 'katana')).toBe('sm_jianwu');
    expect(skillIdForWeapon('sm_jianwu', 'light')).toBe('sm_jianwu@light');
    expect(skillIdForWeapon('sm_uppercut', 'light')).toBe('sm_uppercut');
  });

  it('P2 被动神影手不开放；被动预设等级与文档 §5 一致', () => {
    const levels = presetPassiveLevels();
    expect(levels.sm_shenying).toBe(0);
    expect(levels.sm_physcrit).toBe(10);
    expect(levels.sm_zhantie).toBe(13);
    expect(levels.sm_jixian).toBe(4);
    expect(SWORDMASTER_PASSIVES.find((passive) => passive.id === 'sm_shenying')?.implemented).toBe(false);
  });

  it('扁平英雄默认伤害 = 技能% × 10 × 精通倍率（无暴击）', () => {
    const rig = makeRig({ slots: slotsWith('sm_badao') });
    spawnDummy(rig.world, rig.hero.pos.x + 44);
    const hits = castAndDrive(rig, 60);
    expect(hits.length).toBe(1);
    expect(hits[0]?.damage).toBe(Math.round(3874 * 10 * MASTERY));
    expect(FLAT_HERO.physicalAtk).toBe(1000);
  });
});
