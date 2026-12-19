/**
 * 狂战士画像（纯规则层）：被动状态 + 命中计数 + 血气统计，以及「buff 力量 / 命中」如何进入面板。
 *
 * 四维 / 独立 / 武器精通 / 属强都在实体的 StatBlock（出生属性带 block，见 src/data/panels.ts）里，
 * 伤害公式统一走 src/sim/stats 的 computeDamage；这里只补 StatBlock 表达不了的动态部分：
 *   - 技能 buff 的力量 / 命中 / 物攻加成（BERSERKER_BUFF_EXTRAS，按层相加）
 *   - 被动实时数值（血气唤醒 力量 / 回避 / 攻移速；鲜血之忆 力量 / 命中）
 * 两者合成一层 StatLayer（berserkerDynamicParts），结算时叠到 block 的 buff 层上再 computePanel。
 */

import type { AggregatedEffects, BuffDef } from '../../core/buffs';
import type { CombatEntity } from '../../core/entity';
import type { ActiveCast } from '../../combat/skills';
import { addLayers, defineLayer, layerFromBuffEffects, withLayer } from '../../stats/block';
import { computePanel } from '../../stats/panel';
import type { StatBlock, StatLayer, StatPanel } from '../../stats/types';
import { BERSERKER_BUFF_EXTRAS, BERSERKER_NUMBERS, BERSERKER_PASSIVES, BZ, BZ_BUFF, BZ_DOUBLE_BLADE_SUFFIX, berserkerPassiveValue } from '../../../data/characters/berserker';

/** 被动实时状态（每步由 updatePassives 重算） */
export interface PassiveState {
  /** 血气唤醒：当前力量 / 攻移速 % / 回避 % */
  huanxingStr: number;
  huanxingSpeedPct: number;
  huanxingAvoidPct: number;
  huanxingActive: boolean;
  /** 鲜血之忆：800px 内出血敌人数（叠 5）、力量、命中 % */
  xianxueBleedingTargets: number;
  xianxueStr: number;
  xianxueHitPct: number;
}

export interface BerserkerProfile {
  /** 一期全部被动按满级开放 */
  readonly learned: ReadonlySet<string>;
  passives: PassiveState;
  /** 每个目标独立命中的序号（`${基础技能 id}:${目标 id}` → 下一个序号），新一次施放时清零 */
  readonly hitCounters: Map<string, number>;
  /** 双刀形态是否生效（与槽位变体同步） */
  doubleBlade: boolean;
  /** 血气统计（测试 / HUD） */
  readonly stats: { lifestealHealed: number; hpSpent: number; hpDrained: number };
  /** 双刀每秒耗血的计数 tick */
  drainCounter: number;
  /** 上一步仍在施放的技能（用于在施放结束时触发 buffOnFinish / onCastFinished） */
  watchedCast: { skillId: string; chargedTicks: number; cast: ActiveCast } | null;
  /** 血气之刃：本次施放是否已经触发必爆 */
  xuejianExploded: boolean;
  /** 最近一次血气之刃必爆坐标（测试与表现层读） */
  lastXuejianExplosion: { tick: number; x: number; y: number } | null;
  /** 魔狱血刹：一段已开、二段脱手砸剑待触发 */
  moyuFinisherReady: boolean;
  /** 魔狱血刹一段施放 tick（防止同帧误连点瞬发二段） */
  moyuOpenTick: number;
  /** 最近一次魔狱血刹二段脱手砸剑落点（测试与表现层读） */
  lastMoyuFinisher: { tick: number; x: number; y: number } | null;
  /** 嗜魂封魔斩（左 Ctrl 按住持续吸附模式）：true 时按住持续吸、松开或达最大时间立刻挥斩 */
  daxiHoldControlled: boolean;
  daxiHeld: boolean;
  /** 血魔·弑天（85 二觉）：本次施放是否已触发落地核爆及核爆落点快照（表现层同步圆心用） */
  xuemoNukeSpawned: boolean;
  lastXuemoNuke: { tick: number; x: number; y: number } | null;
  /** 最近一次技能柔化取消的 tick（表现层触发高亮金红残影用） */
  lastSoftCancelTick: number;
}

export interface BerserkerStats {
  /** 结算面板（含 buff 力量 / 被动） */
  panel: StatPanel;
  /** 移速 %（buff + 血气唤醒；不含面板自带移速） */
  speedPct: number;
  /** 吸血 %（汲血之力：非双刀 / 双刀） */
  lifestealPct: number;
  /** 每次命中额外回复的固定 HP（嗜血 + 双刀） */
  lifestealFlat: number;
  effects: AggregatedEffects;
}

/** 狂战士动态部分：进面板的一层 + 不进面板的吸血固定值 */
export interface BerserkerDynamicParts {
  readonly layer: StatLayer;
  readonly lifestealFlat: number;
}

export function createProfile(): BerserkerProfile {
  return {
    learned: new Set(BERSERKER_PASSIVES.map((passive) => passive.id)),
    passives: {
      huanxingStr: 0,
      huanxingSpeedPct: 0,
      huanxingAvoidPct: 0,
      huanxingActive: false,
      xianxueBleedingTargets: 0,
      xianxueStr: 0,
      xianxueHitPct: 0,
    },
    hitCounters: new Map(),
    doubleBlade: false,
    stats: { lifestealHealed: 0, hpSpent: 0, hpDrained: 0 },
    drainCounter: 0,
    watchedCast: null,
    xuejianExploded: false,
    lastXuejianExplosion: null,
    moyuFinisherReady: false,
    moyuOpenTick: -999,
    lastMoyuFinisher: null,
    daxiHoldControlled: false,
    daxiHeld: false,
    xuemoNukeSpawned: false,
    lastXuemoNuke: null,
    lastSoftCancelTick: -1,
  };
}

/** 技能 buff 的力量 / 命中 / 物攻 / 吸血固定值（按层相加）+ 被动实时数值 */
export function berserkerDynamicParts(entity: CombatEntity, profile: BerserkerProfile): BerserkerDynamicParts {
  let str = profile.passives.huanxingStr + profile.passives.xianxueStr;
  let hit = profile.passives.xianxueHitPct;
  let otherPhys = 0;
  let lifestealFlat = 0;
  for (const instance of entity.buffs.all()) {
    const extra = BERSERKER_BUFF_EXTRAS[instance.defId];
    if (!extra) continue;
    str += (extra.strAdd ?? 0) * instance.stacks;
    hit += (extra.hitAdd ?? 0) * instance.stacks;
    otherPhys += (extra.atkAdd ?? 0) * instance.stacks;
    lifestealFlat += (extra.lifestealFlatAdd ?? 0) * instance.stacks;
  }
  const values: Partial<Record<'str' | 'hit' | 'evade' | 'otherPhys', number>> = { str, hit };
  if (otherPhys) values.otherPhys = otherPhys;
  if (profile.passives.huanxingAvoidPct) values.evade = profile.passives.huanxingAvoidPct;
  return { layer: defineLayer(values), lifestealFlat };
}

const flatBlocks = new WeakMap<CombatEntity, StatBlock>();

/** 旧式扁平字段出生（无 block）的实体：按需生成最小 block（四维 0 → 倍率 1），让 buff 力量仍能生效 */
function flatBlockOf(entity: CombatEntity): StatBlock {
  const cached = flatBlocks.get(entity);
  if (cached) return cached;
  const block: StatBlock = Object.freeze({
    level: entity.level,
    base: defineLayer({ hp: entity.maxHp, mp: entity.maxMp, weaponPhys: entity.physicalAtk, independent: 0, pcrit: entity.critChance * 100, mcrit: entity.critChance * 100, pdef: entity.defense, mdef: entity.defense }),
    equipment: defineLayer({}),
    buff: defineLayer({}),
    weaponElement: undefined,
  });
  flatBlocks.set(entity, block);
  return block;
}

/** 狂战士结算面板：block 的 buff 层 + BuffRuntime 聚合（atkAdd / critAdd / 黄字 / 移速）+ 狂战士动态层 */
export function berserkerPanelOf(
  entity: CombatEntity,
  effects: AggregatedEffects,
  parts: BerserkerDynamicParts,
  antiMagicThreshold?: number,
): StatPanel {
  const base = entity.block ?? flatBlockOf(entity);
  const block = withLayer(base, 'buff', addLayers(base.buff, layerFromBuffEffects(effects), parts.layer));
  return computePanel(block, { antiMagicThreshold });
}

/** 当前生效的属性 / 吸血率 */
export function berserkerStats(entity: CombatEntity, profile: BerserkerProfile, buffs: ReadonlyMap<string, BuffDef>, antiMagicThreshold?: number): BerserkerStats {
  const effects = entity.buffs.aggregate(buffs);
  const parts = berserkerDynamicParts(entity, profile);
  const doubleBlade = entity.buffs.has(BZ_BUFF.xuezhiKuangbao);
  const jixue = profile.learned.has(BZ.jixueZhili);
  return {
    panel: berserkerPanelOf(entity, effects, parts, antiMagicThreshold),
    speedPct: effects.speedPct + profile.passives.huanxingSpeedPct,
    lifestealPct: jixue
      ? doubleBlade
        ? berserkerPassiveValue(BZ.jixueZhili, 'lifestealDoubleBladePct')
        : berserkerPassiveValue(BZ.jixueZhili, 'lifestealPct')
      : 0,
    lifestealFlat: doubleBlade ? parts.lifestealFlat : 0,
    effects,
  };
}

/** 是否处于出血（任意一种出血 debuff） */
export function isBleeding(entity: CombatEntity): boolean {
  return entity.buffs.has(BZ_BUFF.bleed) || entity.buffs.has(BZ_BUFF.bleedYuxue) || entity.buffs.has(BZ_BUFF.bleedSpecial);
}

export function hpPctOf(entity: CombatEntity): number {
  return entity.maxHp > 0 ? (entity.hp / entity.maxHp) * 100 : 0;
}

/** 单次吸血回复上限（※ 最大 HP 的 2%） */
export function lifestealCapOf(entity: CombatEntity): number {
  return Math.round(entity.maxHp * (BERSERKER_NUMBERS.jixue.healCapPctMaxHp / 100));
}

/** 基础技能 id（双刀变体 `xxx_kb` → `xxx`） */
export function baseSkillId(skillId: string): string {
  return skillId.endsWith(BZ_DOUBLE_BLADE_SUFFIX) ? skillId.slice(0, -BZ_DOUBLE_BLADE_SUFFIX.length) : skillId;
}

/** 是否双刀变体 */
export function isDoubleBladeVariant(skillId: string): boolean {
  return skillId.endsWith(BZ_DOUBLE_BLADE_SUFFIX);
}

export function doubleBladeVariantOf(skillId: string): string {
  return isDoubleBladeVariant(skillId) ? skillId : `${skillId}${BZ_DOUBLE_BLADE_SUFFIX}`;
}
