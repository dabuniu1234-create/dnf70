/**
 * 测试 / 试玩夹具：一套自包含的测试技能 + 怪物注册表 + 建 DungeonRun 的便捷函数。
 * 不依赖 src/data/skills（角色技能表由技能成员维护，可能在改动中），保证副本测试稳定。
 *
 * 数值口径（2026-12-10 重校准，与「Boss 10 000 血 / 一套 = 40%」的新基准对齐）：
 *   · 怪物表 HP 已按约 1/140 归一（布鲁 1,400,000 → 10,000、幽灵士兵 60,000 → 430 …，见 src/data/monsters/ghost-train.ts）；
 *   · 测试技能 = 旧版剑魂文档值 × 1/208：测试英雄（毕业面板、暴击 0）一套 ≈ 4000 = Boss 40%，与现版本剑魂等价；
 *   · 测试英雄 = 训练场同款毕业面板（src/data/panels.ts GRADUATION_STATS.swordmaster：面板由装备算出，
 *     HP 18000 / 物攻 6150 / 物防 4320 / 光属强 60 / 物暴 50%），带 StatBlock → 走 formulas 全公式。
 */

import type { BuffDef } from '../../core/buffs';
import { SkillRuntime, type SkillDef, type SkillSlots } from '../../combat/skills';
import { ALL_MONSTER_BUFFS, ALL_MONSTER_SKILLS, MONSTER_REGISTRY } from '../../../data/monsters';
import { GHOST_TRAIN } from '../../../data/dungeons/ghost-train';
import { GRADUATION_STATS } from '../../../data/panels';
import { createBuffRegistry } from '../../core/buffs';
import { defaultTuningValues, resolveTuning, type ResolvedTuning } from '../../tuning';
import type { DungeonDef, HeroTemplate } from '../schema';
import { DungeonRun, type DungeonRunOptions } from '../dungeon-run';
import { createMechanic } from '../mechanics';

const S = 60;

/**
 * 测试技能缩放（※）：与现版本剑魂 balance.test 同口径——毕业面板、暴击 0 时，8 个测试技能各放一次（一套）
 * 对 Boss 口径木桩（HP 10 000 / 物防 20 000 / 70 级）≈ 4000 = Boss 40%（testing/fixtures.test.ts 守护）。
 * 文档值（180% 普攻 / 3874% 拔刀斩 / 20 斩 × 662% 剑舞 / 7097% 剑气）× 1/208 → HitSpec.damagePercent（保留 4 位小数）。
 */
export const TEST_SKILL_SCALE = 1 / 208;

/** 文档值% → HitSpec.damagePercent（保留 4 位小数） */
export const scaledTestPercent = (docPercent: number): number => Math.round(docPercent * TEST_SKILL_SCALE * 10_000) / 10_000;

export const TEST_SKILLS: readonly SkillDef[] = [
  {
    id: 't_basic_1',
    name: '测试普攻一',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: scaledTestPercent(180), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 30 },
    range: { reach: 52, depth: 44, z0: 0, z1: 70 },
    comboNext: 't_basic_2',
    airOk: true,
  },
  {
    id: 't_basic_2',
    name: '测试普攻二',
    type: 'melee',
    frame: { startup: 5, active: 3, recovery: 9, cancelFrom: 7, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: scaledTestPercent(180), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 30 },
    range: { reach: 54, depth: 44, z0: 0, z1: 70 },
    comboNext: 't_basic_3',
    airOk: true,
  },
  {
    id: 't_basic_3',
    name: '测试普攻三',
    type: 'melee',
    frame: { startup: 7, active: 4, recovery: 14, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: scaledTestPercent(240), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 20, knockbackDistance: 60 },
    range: { reach: 58, depth: 46, z0: 0, z1: 70 },
    airOk: true,
  },
  {
    id: 't_upper',
    name: '测试上挑',
    type: 'melee',
    frame: { startup: 5, active: 3, recovery: 12 },
    cooldownTicks: 2 * S,
    mpCost: 10,
    hit: { damagePercent: scaledTestPercent(250), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 18, launchHeight: 80, knockdownTicks: 40 },
    range: { reach: 56, depth: 44, z0: 0, z1: 90 },
  },
  {
    id: 't_freeze_nova',
    name: '测试冰阵',
    type: 'area',
    frame: { startup: 6, active: 2, recovery: 10 },
    cooldownTicks: 6 * S,
    mpCost: 20,
    hit: { damagePercent: scaledTestPercent(60), damageType: 'magical', hitstopTicks: 0, hitstunTicks: 8, debuffId: 'ail_freeze' },
    area: { radius: 120, ticks: 30, hitInterval: 15, followCaster: true },
  },
  {
    id: 't_bolt',
    name: '测试剑气',
    type: 'projectile',
    frame: { startup: 8, active: 3, recovery: 12 },
    cooldownTicks: 8 * S,
    mpCost: 20,
    hit: { damagePercent: scaledTestPercent(900), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 18, knockbackDistance: 100 },
    projectile: { speed: 900, lifetimeTicks: 40, radius: 18, pierce: true },
  },
  {
    // 对标拔刀斩（3874% / CD 15s）
    id: 't_nuke',
    name: '测试拔刀斩',
    type: 'melee',
    frame: { startup: 10, active: 4, recovery: 18 },
    cooldownTicks: 15 * S,
    mpCost: 50,
    hit: { damagePercent: scaledTestPercent(3874), damageType: 'physical', hitstopTicks: 8, hitstunTicks: 24, knockbackDistance: 160 },
    range: { reach: 160, depth: 120, z0: 0, z1: 100 },
  },
  {
    // 对标幻影剑舞（20 斩 × 662% / CD 45s，施放霸体）
    id: 't_dance',
    name: '测试剑舞',
    type: 'multi',
    frame: { startup: 10, active: 2, recovery: 24, hits: 20, hitInterval: 1 },
    cooldownTicks: 45 * S,
    mpCost: 100,
    superArmorTicks: 90,
    hit: { damagePercent: scaledTestPercent(662), damageType: 'physical', hitstopTicks: 2, hitstunTicks: 10, knockbackDistance: 0 },
    range: { reach: 72, depth: 50, z0: 0, z1: 80 },
  },
  {
    // 对标破空拔刀斩（7097% 剑气 / CD 50s）
    id: 't_wave',
    name: '测试剑气',
    type: 'projectile',
    frame: { startup: 12, active: 4, recovery: 20 },
    cooldownTicks: 50 * S,
    mpCost: 120,
    hit: { damagePercent: scaledTestPercent(7097), damageType: 'physical', hitstopTicks: 8, hitstunTicks: 20, knockbackDistance: 120 },
    projectile: { speed: 900, lifetimeTicks: 40, radius: 18, pierce: true },
  },
];

/** [普攻, A, S, D, F, G, H, Q…Y(空), Z(空)]，见 main-design §3.2 */
export const TEST_SLOTS: SkillSlots = ['t_basic_1', 't_upper', 't_bolt', 't_freeze_nova', 't_nuke', 't_dance', 't_wave', null, null, null, null, null, null, null];

export const TEST_BUFFS: readonly BuffDef[] = [
  ...ALL_MONSTER_BUFFS,
  { id: 't_regen', name: '测试回复', durationTicks: 60, maxStacks: 1, stackMode: 'refresh', effects: { defensePct: 20 } },
];

export const TEST_SKILL_REGISTRY: ReadonlyMap<string, SkillDef> = new Map([...ALL_MONSTER_SKILLS, ...TEST_SKILLS].map((skill) => [skill.id, skill] as const));

export const TEST_BUFF_REGISTRY: ReadonlyMap<string, BuffDef> = createBuffRegistry(TEST_BUFFS);

/**
 * 测试英雄 = 训练场剑魂同款毕业面板（GRADUATION_STATS.swordmaster：由毕业 Loadout 算出 + 残差层补齐，
 * HP 18000 / MP 9000 / 物攻 6150 / 物防 4320 / 光属强 60 / 物暴 50%）；技能用上面的测试技能表。
 * 想换面板的用例用 makeRun(dungeon, { hero: { ...TEST_HERO, stats } }) 覆盖。
 */
export const TEST_HERO: HeroTemplate = {
  name: '测试剑魂',
  slots: TEST_SLOTS,
  stats: GRADUATION_STATS.swordmaster,
  body: { hw: 16, hd: 8, z0: 0, z1: 60 },
};

export const TEST_TUNING: () => ResolvedTuning = () => resolveTuning(defaultTuningValues());

export function makeRun(dungeon: DungeonDef, extra: Partial<DungeonRunOptions> = {}): DungeonRun {
  const options: DungeonRunOptions = {
    dungeon,
    difficulty: 'normal',
    hero: TEST_HERO,
    monsters: MONSTER_REGISTRY,
    skills: TEST_SKILL_REGISTRY,
    buffs: TEST_BUFF_REGISTRY,
    tuning: TEST_TUNING,
    seed: 70,
    mechanic: createMechanic(dungeon.mechanicId),
    ...extra,
  };
  return new DungeonRun(options);
}

export const DT = 1 / 60;

/** 两房小副本：房间流转 / 门 / 死亡 / 掉落测试用 */
export const MINI_DUNGEON: DungeonDef = {
  id: 'mini',
  name: '测试副本',
  subtitle: '单测用',
  category: 'normal',
  entryLevel: 1,
  dungeonLevel: 65,
  difficulties: ['normal', 'adventure'],
  gates: { normal: { level: 1, fatigue: 1 }, adventure: { level: 5, fatigue: 2 } },
  rooms: [
    {
      id: 'mini_r1',
      name: '第一房',
      kind: 'normal',
      grid: { col: 0, row: 0 },
      doors: [{ side: 'right', to: 1 }],
      waves: [{ spawns: [{ monsterId: 'gt_ghost_soldier', x: 600, y: 70 }, { monsterId: 'gt_ghost_soldier', x: 800, y: 100 }] }],
    },
    {
      id: 'mini_r2',
      name: 'Boss 房',
      kind: 'boss',
      grid: { col: 1, row: 0 },
      doors: [],
      waves: [{ spawns: [{ monsterId: 'gt_ghost_guard', x: 900, y: 70 }] }],
    },
  ],
  bossName: '幽灵卫兵',
  greybox: { floor: 0x262a35, wall: 0x14171f, accent: 0x7fd1c8 },
  lootTableId: 'mini',
  scoring: { parTimeTicks: 600, comboTarget: 20, ranks: [{ grade: 'SSS', points: 125 }, { grade: 'SS', points: 110 }, { grade: 'S', points: 90 }, { grade: 'A', points: 70 }, { grade: 'B', points: 50 }] },
};

export const GHOST_TRAIN_RUN = (): DungeonRun => makeRun(GHOST_TRAIN);

export { GHOST_TRAIN, SkillRuntime };
