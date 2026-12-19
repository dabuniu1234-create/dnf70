/**
 * 全技能表驱动校验：每个主动技能都能施放，MP / 冷却 / 段数 / 总百分比与 swordmaster.md 一致；
 * 注册表、技能页、武器变体的结构约束。
 * 数值口径：2026-12-08 重构规格 §2（docs/design/70/swordmaster-rebalance-spec.md），原 swordmaster.md 满级列按「一套技能 = Boss 40% 血」等比缩放。
 */

import { describe, expect, it } from 'vitest';
import { SLOT_COUNT, SkillRuntime } from '../../../combat/skills';
import { totalFrames } from '../../../core/frame-data';
import {
  BOSS_HP_SCALE,
  SWORDMASTER_ACTIVE_SKILL_IDS,
  SWORDMASTER_BASIC,
  SWORDMASTER_BASIC_CHAIN,
  SWORDMASTER_LOADOUTS,
  SWORDMASTER_OFF_PAGE_SKILL_IDS,
  SWORDMASTER_SKILLS,
  SWORDMASTER_SLOTS,
  SWORDMASTER_VARIANTS,
  getSwordmasterSkill,
  hasWeaponVariant,
  presetPassiveLevels,
  skillIdForWeapon,
  swordmasterLoadoutSkillIds,
  SWORDMASTER_PASSIVES,
} from '../index';
import { FLAT_HERO, MASTERY, castAndDrive, collect, drive, makeRig, scaled, slotsWith, spawnDummy } from './harness';
import type { SimEvents } from '../../../events';

/** 重构规格 §2 的文档值（太刀口径） */
interface DocRow {
  name: string;
  cd: number;
  mp: number;
  /** 太刀口径总百分比（多段之和） */
  total: number;
  hits: number;
  /** 固伤基准（k × 1000，见 common.independentFlat）；缺省无 */
  flatK?: number;
}

const DOC: Record<string, DocRow> = {
  sm_basic_1: { name: '里·鬼剑术·一式', cd: 0, mp: 0, total: 154, hits: 1 },
  sm_basic_2: { name: '里·鬼剑术·二式', cd: 0, mp: 0, total: 154, hits: 1 },
  sm_basic_3: { name: '里·鬼剑术·三式', cd: 0, mp: 0, total: 206, hits: 1 },
  sm_basic_4: { name: '里·鬼剑术·四式', cd: 0, mp: 0, total: 240, hits: 1 },
  sm_uppercut: { name: '上挑', cd: 120, mp: 15, total: 207, hits: 1 },
  sm_triple: { name: '五段斩', cd: 300, mp: 20, total: 72 * 5, hits: 5 },
  sm_backstep: { name: '后跳', cd: 0, mp: 0, total: 0, hits: 0 },
  sm_backstep_slash: { name: '后跳斩', cd: 0, mp: 0, total: 300, hits: 1 },
  sm_block: { name: '格挡', cd: 120, mp: 10, total: 0, hits: 0 },
  sm_silver: { name: '银光落刃', cd: 300, mp: 25, total: 256, hits: 1 },
  sm_ghostslash: { name: '鬼斩', cd: 360, mp: 20, total: 232, hits: 1 },
  sm_wave: { name: '裂波斩', cd: 420, mp: 25, total: 145 + 217 + 174, hits: 3, flatK: 5.4 },
  sm_kazan: { name: '刀魂之卡赞', cd: 1800, mp: 40, total: 0, hits: 0 },
  sm_poji: { name: '破极兵刃', cd: 1800, mp: 60, total: 0, hits: 0 },
  sm_pojun: { name: '破军升龙击', cd: 180, mp: 40, total: 230 * 2 + 346, hits: 3 },
  sm_badao: { name: '拔刀斩', cd: 420, mp: 50, total: 1542, hits: 2 },
  sm_menglong: { name: '猛龙断空斩', cd: 540, mp: 60, total: 355 + 435 + 489, hits: 3 },
  sm_jianwu: { name: '幻影剑舞', cd: 2700, mp: 100, total: 85 * 20, hits: 20 },
  sm_baofeng: { name: '极·鬼剑术（暴风式）', cd: 8700, mp: 200, total: 272 * 2 + 181 * 8 + 1088, hits: 11 },
  sm_zhanlong: { name: '破军斩龙击', cd: 600, mp: 80, total: 410 + 616 + 1026, hits: 3 },
  sm_dabadao: { name: '破空拔刀斩', cd: 3000, mp: 120, total: 1178, hits: 1, flatK: 7.66 },
  sm_shenkong: { name: '极·神剑术（破空斩）', cd: 2100, mp: 120, total: 386 * 6, hits: 6 },
  sm_liuxing: { name: '极·神剑术（流星落）', cd: 2700, mp: 150, total: 35 * 42, hits: 42, flatK: 1.05 + 6.3 },
  sm_wanjian: { name: '万剑归宗', cd: 10800, mp: 300, total: 143 * 3 + 215 * 6 + 858, hits: 10 },
};

describe('剑魂 · 全技能表驱动校验（重构规格 §2）', () => {
  it('文档表覆盖全部主动技能，且流心系列已删除', () => {
    expect(Object.keys(DOC).sort()).toEqual([...SWORDMASTER_ACTIVE_SKILL_IDS].sort());
    // 24 个主动型 SkillDef = 普攻链 4 式 + 技能页 15 个 + 页外 5 个（后跳 / 后跳斩 / 格挡 / 破极兵刃 / 卡赞）
    expect(SWORDMASTER_ACTIVE_SKILL_IDS).toHaveLength(24);
    for (const removed of ['sm_liuxin', 'sm_lx_ci', 'sm_lx_yue', 'sm_lx_sheng', 'sm_lx_kuang']) {
      expect(SWORDMASTER_SKILLS.some((skill) => skill.id === removed || skill.id.startsWith(`${removed}@`)), removed).toBe(false);
    }
  });

  for (const [id, row] of Object.entries(DOC)) {
    it(`${row.name}（${id}）：CD ${row.cd} / MP ${row.mp} / ${row.hits} 段 / 总 ${row.total}%${row.flatK ? ` + 独立×${row.flatK}` : ''}`, () => {
      const rig = makeRig({ slots: slotsWith(id) });
      const dummyIds = new Set<number>();
      if (id === 'sm_triple') {
        // 五段斩：5 段逐段折返连放，起手扣 20 MP、满 5 段进 5s CD
        rig.hero.pos.x = 300;
        dummyIds.add(spawnDummy(rig.world, 420).id);
      } else if (id === 'sm_menglong') {
        rig.hero.pos.x = 300;
        dummyIds.add(spawnDummy(rig.world, 500).id);
      } else {
        dummyIds.add(spawnDummy(rig.world, rig.hero.pos.x + 44).id);
      }
      const mpBefore = rig.hero.mp;
      const hits = collect<SimEvents['combat:hit']>(rig.events, 'combat:hit');
      const def = getSwordmasterSkill(id)!;
      if (id === 'sm_triple') {
        for (const [idx, dir] of ([1, -1, 1, -1, 1] as const).entries()) {
          rig.world.setInputDirection(dir, 0);
          const c = rig.world.tryCast(rig.hero.id, 6);
          expect('rejected' in c, 'rejected' in c ? c.rejected : '').toBe(false);
          if (idx === 0) {
            expect(rig.hero.mp).toBe(mpBefore - row.mp);
            expect(rig.hero.skills?.remaining(id)).toBe(0);
          } else if (idx === 4) {
            expect(rig.hero.skills?.remaining(id)).toBe(row.cd);
          }
          drive(rig.world, rig.hero, 50);
        }
        drive(rig.world, rig.hero, 60);
      } else if (id === 'sm_menglong') {
        // 猛龙三段手动折返连放：第 1 段起手即扣 MP 并进入 9s（540 tick）冷却，续段不重置冷却
        rig.world.setInputDirection(1, 0);
        const c1 = rig.world.tryCast(rig.hero.id, 6);
        expect('rejected' in c1, 'rejected' in c1 ? c1.rejected : '').toBe(false);
        expect(rig.hero.mp).toBe(mpBefore - row.mp);
        expect(rig.hero.skills?.remaining(id)).toBe(row.cd);
        drive(rig.world, rig.hero, 32);
        rig.world.setInputDirection(-1, 0);
        const c2 = rig.world.tryCast(rig.hero.id, 6);
        expect('rejected' in c2, 'rejected' in c2 ? c2.rejected : '').toBe(false);
        expect(rig.hero.skills?.remaining(id)).toBeLessThan(row.cd);
        drive(rig.world, rig.hero, 32);
        rig.world.setInputDirection(1, 0);
        const c3 = rig.world.tryCast(rig.hero.id, 6);
        expect('rejected' in c3, 'rejected' in c3 ? c3.rejected : '').toBe(false);
        expect(rig.hero.skills?.remaining(id)).toBeGreaterThan(400);
        expect(rig.hero.skills?.remaining(id)).toBeLessThan(row.cd - 40);
        drive(rig.world, rig.hero, 60);
      } else {
        const cast = rig.world.tryCast(rig.hero.id, 6);
        expect('rejected' in cast, 'rejected' in cast ? cast.rejected : '').toBe(false);
        // 冷却与 MP 在施放瞬间生效
        expect(rig.hero.mp).toBe(mpBefore - row.mp);
        expect(rig.hero.skills?.remaining(id)).toBe(row.cd > 0 ? row.cd : 0);
        const ticks = Math.max(400, totalFrames(def.frame) + (def.area?.ticks ?? 0) + (def.projectile?.lifetimeTicks ?? 0) + row.hits * 6);
        drive(rig.world, rig.hero, ticks);
      }
      expect(def.cooldownTicks).toBe(row.cd);
      expect(def.mpCost).toBe(row.mp);
      expect(def.name).toBe(row.name);
      const landed = hits.filter((hit) => dummyIds.has(hit.targetId) && (id !== 'sm_menglong' || hit.skillId === 'sm_menglong'));
      expect(landed.length).toBe(row.hits);
      if (row.hits > 0) {
        const total = landed.reduce((sum, hit) => sum + hit.damage, 0);
        // 扁平英雄物攻 1000 / 独立 0 / 力量 0 → 固伤基准 × 0 独立倍率 = 0，只核对百分比部分（文档值 × BOSS_HP_SCALE 折算到 Boss 10_000 血口径）；
        // 每段独立取整，容差 = 段数
        const expected = scaled(row.total) * 10 * MASTERY;
        expect(Math.abs(total - expected)).toBeLessThanOrEqual(row.hits + 1);
        expect(landed.every((hit) => hit.crit === false)).toBe(true);
      }
      expect(rig.world.casts.size).toBe(0);
      expect(rig.hero.state).toBe('idle');
    });
  }
});

describe('剑魂 · 注册表 / 技能页 / 武器变体结构', () => {
  it('技能 id 唯一，普攻链头固定，默认技能槽 = 基础页（规格 §6）', () => {
    const ids = SWORDMASTER_SKILLS.map((skill) => skill.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(SWORDMASTER_BASIC).toBe('sm_basic_1');
    expect(SWORDMASTER_BASIC_CHAIN.map((skill) => skill.id)).toEqual(['sm_basic_1', 'sm_basic_2', 'sm_basic_3', 'sm_basic_4']);
    // 页 1「基础」：普攻 / 上挑 / 三段斩 / 裂波斩 / 拔刀斩 / 幻影剑舞 / 大拔刀 / 猛龙
    expect([...SWORDMASTER_SLOTS]).toEqual(['sm_basic_1', 'sm_uppercut', 'sm_triple', 'sm_wave', 'sm_badao', 'sm_jianwu', 'sm_dabadao', 'sm_menglong', ...Array<string | null>(SLOT_COUNT - 8).fill(null)]);
    expect(() => new SkillRuntime(SWORDMASTER_SLOTS)).not.toThrow();
  });

  it('两页，严格按规格 §6 排列；每页 14 格且第 0 格是普攻；15 个主动技能全部在页内且不重复', () => {
    expect(SWORDMASTER_LOADOUTS.map((loadout) => loadout.id)).toEqual(['sm_loadout_basic', 'sm_loadout_awaken']);
    const [basic, awaken] = SWORDMASTER_LOADOUTS;
    expect(basic!.slots.slice(0, 8)).toEqual(['sm_basic_1', 'sm_uppercut', 'sm_triple', 'sm_wave', 'sm_badao', 'sm_jianwu', 'sm_dabadao', 'sm_menglong']);
    expect(basic!.slots.slice(8).every((id) => id === null)).toBe(true);
    expect(awaken!.slots.slice(0, 9)).toEqual(['sm_basic_1', 'sm_pojun', 'sm_zhanlong', 'sm_baofeng', 'sm_shenkong', 'sm_liuxing', 'sm_wanjian', 'sm_ghostslash', 'sm_silver']);
    expect(awaken!.slots.slice(9).every((id) => id === null)).toBe(true);
    for (const loadout of SWORDMASTER_LOADOUTS) {
      expect(loadout.slots.length).toBe(SLOT_COUNT);
      expect(loadout.slots[0]).toBe(SWORDMASTER_BASIC);
    }
    const covered = swordmasterLoadoutSkillIds().filter((id) => id !== SWORDMASTER_BASIC);
    expect(covered).toHaveLength(15);
    expect(new Set(covered).size).toBe(15);
    // 页外 SkillDef 只有：普攻链 2–4 式（经连段触发）+ 后跳 / 后跳斩 / 格挡 / 破极兵刃 / 卡赞
    const chain = new Set(SWORDMASTER_BASIC_CHAIN.map((skill) => skill.id));
    const offPage = SWORDMASTER_ACTIVE_SKILL_IDS.filter((id) => !covered.includes(id));
    expect(offPage.sort()).toEqual([...chain, ...SWORDMASTER_OFF_PAGE_SKILL_IDS].sort());
  });

  it('破极兵刃 / 刀魂之卡赞 不在任何技能页（规格 §4 常驻）', () => {
    const covered = swordmasterLoadoutSkillIds();
    expect(covered).not.toContain('sm_poji');
    expect(covered).not.toContain('sm_kazan');
  });

  it('武器变体：id 带 @武器、本体存在；太刀恒为基础口径；流心变体已删', () => {
    expect(SWORDMASTER_VARIANTS.length).toBeGreaterThan(5);
    for (const variant of SWORDMASTER_VARIANTS) {
      expect(variant.id).toContain('@');
      expect(variant.id).not.toMatch(/^sm_lx_/);
      const base = variant.id.split('@')[0]!;
      expect(getSwordmasterSkill(base)?.name).toBe(variant.name);
      expect(variant.source).toContain('变体');
    }
    expect(hasWeaponVariant('sm_jianwu', 'katana')).toBe(false);
    expect(skillIdForWeapon('sm_jianwu', 'katana')).toBe('sm_jianwu');
    expect(skillIdForWeapon('sm_jianwu', 'light')).toBe('sm_jianwu@light');
    expect(skillIdForWeapon('sm_uppercut', 'light')).toBe('sm_uppercut');
    expect(hasWeaponVariant('sm_lx_ci', 'blunt')).toBe(false);
  });

  it('武器变体数值与规格 §2 同步：短剑猛龙 4 段冲刺 + 追踪龙卷风、短剑剑气 187、钝器冲击波 915', () => {
    const menglong = getSwordmasterSkill('sm_menglong@shortsword')!;
    expect(menglong.frame.hits).toBe(1);
    expect(menglong.hit!.damagePercent).toBeCloseTo(355 * BOSS_HP_SCALE, 4);
    expect(getSwordmasterSkill('sm_jianwu@shortsword')?.hit?.damagePercent).toBeCloseTo(187 * BOSS_HP_SCALE, 4);
    expect(getSwordmasterSkill('sm_jianwu@blunt')?.hit?.damagePercent).toBeCloseTo(915 * BOSS_HP_SCALE, 3);
    expect(getSwordmasterSkill('sm_jianwu@light')?.frame.hits).toBe(24);
  });

  it('P2 被动神影手不开放；被动预设等级与文档 §5 一致；极限境界不含流心霸体', () => {
    const levels = presetPassiveLevels();
    expect(levels.sm_shenying).toBe(0);
    expect(levels.sm_physcrit).toBe(10);
    expect(levels.sm_zhantie).toBe(13);
    expect(levels.sm_jixian).toBe(4);
    expect(SWORDMASTER_PASSIVES.find((passive) => passive.id === 'sm_shenying')?.implemented).toBe(false);
    expect(SWORDMASTER_PASSIVES.find((passive) => passive.id === 'sm_jixian')?.effect).not.toContain('流心');
  });

  it('扁平英雄默认伤害 = 技能% × 10 × 精通倍率（无暴击）', () => {
    const rig = makeRig({ slots: slotsWith('sm_badao') });
    spawnDummy(rig.world, rig.hero.pos.x + 44);
    const hits = castAndDrive(rig, 60);
    expect(hits.length).toBe(2);
    const total = hits.reduce((sum, hit) => sum + hit.damage, 0);
    expect(Math.abs(total - Math.round(scaled(1542) * 10 * MASTERY))).toBeLessThanOrEqual(2);
    expect(FLAT_HERO.physicalAtk).toBe(1000);
  });
});
