/**
 * 剑魂技能测试台架：建 SwordmasterCombatWorld、放英雄与木桩、像场景一样推进、收集事件。
 * 只给测试用（纯规则层，无浏览器 API）。
 */

import { BUFF_REGISTRY } from '../../../../data/buffs';
import { createEventBus, type SimEventBus, type SimEvents } from '../../../events';
import type { Action } from '../../../input';
import { KNOCKBACK_FRICTION } from '../../../core/body';
import { canAct, type CombatEntity, type EntitySpawn, type EntityStats } from '../../../core/entity';
import { isStunned } from '../../../core/state-machine';
import { createRng } from '../../../rng';
import { defaultTuningValues, resolveTuning } from '../../../tuning';
import type { StatBlock } from '../../../stats/types';
import { entityStatsFromBlock } from '../../../stats/panel';
import { SkillRuntime, type SkillDef, type SkillSlots } from '../../../combat/skills';
import type { CastAttempt } from '../../../combat/combat';
import {
  BOSS_HP_SCALE,
  SWORDMASTER_BASIC,
  SWORDMASTER_SKILLS,
  SWORDMASTER_SLOTS,
  SwordmasterRules,
  createSwordmasterWorld,
  masteryAtkPctFor,
  presetPassiveLevels,
  scaledPercent,
  type SwordmasterCombatWorld,
} from '../index';

export type HitEvent = SimEvents['combat:hit'];

export const DT = 1 / 60;

/** 扁平英雄：物攻 1000 → 伤害 = 技能% × 10，便于按百分比断言；暴击 0；MP 充足 */
export const FLAT_HERO: EntityStats = { hp: 18000, maxHp: 18000, mp: 9000, maxMp: 9000, level: 70, physicalAtk: 1000, critChance: 0, defense: 0 };

/** formulas §7 剑神预设的 StatBlock（力量 1800 / 武器物攻 720 / 独立 1200；无视 0、暴击 0，便于手算） */
export const PRESET_BLOCK: StatBlock = {
  level: 70,
  base: { str: 1800, int: 700, vit: 450, spr: 350, hp: 18000 - 450 * 25, mp: 9000 - 350 * 20, weaponPhys: 720, weaponMag: 540, independent: 1200, pcrit: 0, mcrit: 0 },
  equipment: {},
  buff: {},
  weaponElement: undefined,
};

export interface Rig {
  world: SwordmasterCombatWorld;
  events: SimEventBus;
  hero: CombatEntity;
  rules: SwordmasterRules;
}

export interface RigOptions {
  stats?: EntityStats;
  /** 技能槽（14 格 = 普攻 + A S D F G H + Q W E R T Y + Z）；缺省默认页 */
  slots?: SkillSlots;
  rules?: ConstructorParameters<typeof SwordmasterRules>[0];
  seed?: number;
  /**
   * 常驻 buff（破极兵刃 / 刀魂之卡赞，规格 §4）。缺省 false：绝大多数既有用例按「裸面板、无 buff」手算期望
   * （与规格 §1 实测基线同口径）；buff-persistent.test.ts / 表现层接线相关用例显式传 true。
   */
  persistentBuffs?: boolean;
}

/** 全部剑魂技能（含武器变体）的注册表 */
export function swordmasterSkillRegistry(): Map<string, SkillDef> {
  return new Map(SWORDMASTER_SKILLS.map((skill) => [skill.id, skill] as const));
}

export function makeRig(options: RigOptions = {}): Rig {
  const events = createEventBus<SimEvents>();
  const world = createSwordmasterWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(options.seed ?? 7),
    events,
    skills: swordmasterSkillRegistry(),
    buffs: BUFF_REGISTRY,
    rules: options.rules ? new SwordmasterRules({ buffs: BUFF_REGISTRY, ...options.rules }) : undefined,
    persistentBuffs: options.persistentBuffs ?? false,
  });
  const hero = world.spawn({
    kind: 'player',
    name: '剑魂',
    pos: { x: 200, y: 70 },
    stats: options.stats ?? FLAT_HERO,
    skills: new SkillRuntime(options.slots ?? SWORDMASTER_SLOTS),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
  return { world, events, hero, rules: world.rules };
}

/** 把任意技能放到 G 格（下标 6）的技能槽；extra 可覆盖其它格 */
export function slotsWith(skillId: string, extra: Record<number, string | null> = {}): SkillSlots {
  const slots: (string | null)[] = [SWORDMASTER_BASIC, null, null, null, null, null, skillId];
  for (const [index, id] of Object.entries(extra)) slots[Number(index)] = id;
  return slots;
}

export function spawnDummy(world: SwordmasterCombatWorld, x: number, y = 70, extra: Partial<EntitySpawn> = {}): CombatEntity {
  return world.spawn({ kind: 'dummy', name: '木桩', pos: { x, y }, stats: { hp: 1_000_000, maxHp: 1_000_000, defense: 0, level: 70 }, body: { hw: 18, hd: 8, z0: 0, z1: 56 }, ...extra });
}

/** 高血量木桩：预设面板下多段技能（剑舞 20 斩 / 流星落 42 段）单段 3~6 万，100 万 HP 撑不到最后一段 */
export const TOUGH_DUMMY_STATS: EntityStats = { hp: 5_000_000, maxHp: 5_000_000, defense: 0, level: 70 };

export function spawnToughDummy(world: SwordmasterCombatWorld, x: number, y = 70, extra: Partial<EntitySpawn> = {}): CombatEntity {
  return spawnDummy(world, x, y, { ...extra, stats: { ...TOUGH_DUMMY_STATS, ...extra.stats } });
}

/** 预设面板的力量倍率（力量 1800）与独立倍率（独立 1200） */
export const PRESET_STR_MULT = 1 + 1800 / 250;
export const PRESET_INDEPENDENT_MULT = 1200 / 1000;

/**
 * 预设面板的物理攻击。取整口径同 panel.ts computePanel：
 * 武器物攻 = round(基础 × 精通)，面板物攻 = round(武器物攻 × 力量倍率) + 无视 —— 两处各取整一次，不能浮点连乘。
 */
export function presetPanelAtk(weaponAtk = 720, str = 1800): number {
  return Math.round(Math.round(weaponAtk * MASTERY) * (1 + str / 250));
}

/** 像场景一样推进（GameScene.simStep）：顿帧期间世界与英雄一起冻结；英雄不能行动时由世界积分其运动，再推进世界 */
export function drive(world: SwordmasterCombatWorld, hero: CombatEntity, ticks: number, held?: ReadonlySet<Action>): void {
  for (let i = 0; i < ticks; i++) {
    if (world.hitStopTicks > 0) {
      world.step(DT, held);
      continue;
    }
    const acting = canAct(hero) && !world.casts.has(hero.id);
    if (!acting) world.stepBody(hero, DT, isStunned(hero.state) ? KNOCKBACK_FRICTION : undefined);
    world.step(DT, held);
  }
}

export function collect<T>(events: SimEventBus, type: keyof SimEvents & string): T[] {
  const out: T[] = [];
  events.on(type, (payload) => {
    out.push(payload as T);
  });
  return out;
}

/**
 * 推进到条件成立（每个 tick 先判后推，最多 maxTicks）。状态类断言用它卡在「命中当拍」：
 * 浮空 → 落地倒地 → 起身、硬直结束都会让 drive 固定 tick 数后的状态断言失真。
 */
export function driveUntil(world: SwordmasterCombatWorld, hero: CombatEntity, until: () => boolean, maxTicks: number, held?: ReadonlySet<Action>): boolean {
  for (let i = 0; i < maxTicks; i++) {
    if (until()) return true;
    drive(world, hero, 1, held);
  }
  return until();
}

/** 施放某格技能并推进到动作结束（含顿帧），返回命中事件；被拒绝则抛错 */
export function castAndDrive(rig: Rig, ticks = 400, held?: ReadonlySet<Action>, slot = 6): HitEvent[] {
  const hits = collect<HitEvent>(rig.events, 'combat:hit');
  const cast = rig.world.tryCast(rig.hero.id, slot);
  if ('rejected' in cast) throw new Error(`施放被拒绝：${cast.rejected}`);
  drive(rig.world, rig.hero, ticks, held);
  return hits;
}

export function presetStats(): EntityStats {
  return entityStatsFromBlock(PRESET_BLOCK);
}

/** 扁平英雄的面板物攻倍率：武器精通（预设 10 级 + 武器奥义 2 级，※ 每级 1%） */
export const MASTERY = 1 + masteryAtkPctFor(presetPassiveLevels(), 'katana') / 100;

/** 文档值 → HitSpec 的统一缩放系数（给各测试手算固伤 / 百分比用；与技能表同口径） */
export { BOSS_HP_SCALE, scaledPercent };

/** 文档值% → HitSpec.damagePercent（与技能表同一口径：乘 BOSS_HP_SCALE 折算到 Boss 10_000 血） */
export const scaled = (docPercent: number): number => scaledPercent(docPercent);

/** 扁平英雄（物攻 1000）下 文档值技能% → 伤害（含 BOSS_HP_SCALE 与精通，不含暴击 / 其它乘区） */
export const pct = (value: number): number => Math.round(scaledPercent(value) * 10 * MASTERY);

/** 施放是否成功（未被拒绝） */
export function accepted(cast: CastAttempt): boolean {
  return !('rejected' in cast);
}
