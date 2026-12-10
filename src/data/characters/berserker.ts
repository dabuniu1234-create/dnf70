/**
 * 狂战士（狱血魔神 → 帝血弑天）· 角色数据表。
 *
 * 数值唯一依据：docs/design/70/characters/berserker.md（S02 = 163《狂战士85版本刷图百科全书》，高）。
 * 一期口径（berserker.md §5）：P0 / P1 技能全部按「满级」列开放；MP 消耗、CD 标 ※ 的为设计值；
 * 帧数据（起手 / 有效 / 收招 / 取消点，60Hz tick）原版无公开帧表，全部为 ※ 设计值。
 *
 * 固伤记法：SkillDef.damageFlat = 「独立 × k」中的 k × 1000（1000 独立基准面板）。
 *   真实固伤面板由规则层按 独立攻击 / 1000 缩放，再乘 (1 + 力量 / 250)（formulas.md §2.2）。
 *   百分比部分用 damagePercent，面板物攻由规则层按 武器物攻 × (1 + 力量 / 250) 现算（buff 力量实时生效）。
 *
 * 本文件是纯数据：不得 import phaser，也不得访问浏览器 API（有测试守护）。
 * 行为（HP 消耗 / 吸血 / 血气唤醒 / 按技能分段伤害）在 src/sim/skills/berserker/**。
 * 1 秒 = 60 tick。
 */

import { SLOT_COUNT, type HitSpec, type SkillDef, type SkillSlots } from '../../sim/combat/skills';
import type { BuffDef } from '../../sim/core/buffs';
import { addLayers, defineLayer, withLayer } from '../../sim/stats/block';
import { entityStatsFromBlock } from '../../sim/stats/panel';
import type { GraduationTemplate } from '../../sim/stats/growth';
import type { StatBlock, StatLayer } from '../../sim/stats/types';
import type { CharacterBaseStats, CharacterDef } from './index';
import { GRADUATION_BLOCKS, GRADUATION_TEMPLATES } from '../panels';

const S = 60;
/** 独立 × k → damageFlat（k × 1000，1000 独立基准） */
const fx = (k: number): number => Math.round(k * 1000);

// ---------------------------------------------------------------------------
// id 常量（存档 / UI / 规则层都引用；永不改）
// ---------------------------------------------------------------------------

export const BZ = {
  // 普攻
  basic1: 'bz_basic_1',
  basic2: 'bz_basic_2',
  basic3: 'bz_basic_3',
  basic4: 'bz_basic_4',
  // 被动
  xueqiWangsheng: 'bz_xueqi_wangsheng',
  xueqiHuanxing: 'bz_xueqi_huanxing',
  xianxueZhiyi: 'bz_xianxue_zhiyi',
  jixueZhili: 'bz_jixue_zhili',
  zhongjia: 'bz_zhongjia',
  juxueJingtong: 'bz_juxue_jingtong',
  // 通用 / 转职主动
  bengshan: 'bz_bengshan',
  shizijian: 'bz_shizijian',
  xuezhiKuangbao: 'bz_xuezhi_kuangbao',
  siwangKangju: 'bz_siwang_kangju',
  shihunZhishou: 'bz_shihun_zhishou',
  baozou: 'bz_baozou',
  shixue: 'bz_shixue',
  nuqi: 'bz_nuqi',
  daxi: 'bz_daxi',
  xuejian: 'bz_xuejian',
  dabeng: 'bz_dabeng',
  // 觉醒
  moyuXuesha: 'bz_moyu_xuesha',
  miehunZhishou: 'bz_miehun_zhishou',
  xueqiBaofa: 'bz_xueqi_baofa',
  yuxueZhinu: 'bz_yuxue_zhinu',
  moshaXueyun: 'bz_mosha_xueyun',
  xuemoShitian: 'bz_xuemo_shitian',
} as const;

/** 双刀（血之狂暴）形态下的技能变体后缀：CD 更短、伤害 +26% */
export const BZ_DOUBLE_BLADE_SUFFIX = '_kb';

export const BZ_BUFF = {
  bleed: 'bz_bleed',
  bleedYuxue: 'bz_bleed_yuxue',
  bleedSpecial: 'bz_bleed_special',
  stun: 'bz_stun',
  xuezhiKuangbao: 'bz_xuezhi_kuangbao',
  siwangKangju: 'bz_siwang_kangju',
  baozou: 'bz_baozou',
  baozouRage: 'bz_baozou_rage',
  shixue: 'bz_shixue',
  shixueCharged: 'bz_shixue_charged',
  shihunStr: 'bz_shihun_str',
  miehunStr: 'bz_miehun_str',
  moyuXuesha: 'bz_moyu_xuesha',
  huanxing: 'bz_huanxing',
} as const;

// ---------------------------------------------------------------------------
// 面板（formulas.md §7「一期预设面板 · 帝血弑天」，※ 设计值）：模板与分层属性源在 src/data/panels.ts，
// 这里只引用；常驻被动（重甲专精 / 巨剑精通）叠加成的 block 见文件末尾 BERSERKER_BLOCK。
// ---------------------------------------------------------------------------

/**
 * 1 级裸属性（成长种子）：与 src/data/panels.ts 的 SEEDS.berserker 保持一致（角色数据不另写一套 HP / 四维）；
 * 70 级基准见 src/data/panels.ts GRADUATION_STATS.berserker 与 src/sim/stats/growth.ts（formulas-impl.md）。
 * 注：不能从注册表 index 反向读取（index 导入本文件，会形成循环引用）。
 */
export const BERSERKER_BASE_STATS: CharacterBaseStats = { hp: 1250, mp: 380, strength: 78, intellect: 35, vitality: 68, spirit: 40 };

// ---------------------------------------------------------------------------
// 被动（SkillDef 只描述主动；被动是数据 + 规则层 passives）
// ---------------------------------------------------------------------------

export interface BerserkerPassiveDef {
  readonly id: string;
  readonly name: string;
  readonly learnLv: number;
  readonly maxLv: number;
  readonly spPerLv: number;
  readonly source: string;
  /** 一期取「满级」列的数值（键名见各条目） */
  readonly values: Readonly<Record<string, number | readonly string[]>>;
}

export const BERSERKER_PASSIVES: readonly BerserkerPassiveDef[] = [
  {
    id: BZ.xueqiWangsheng,
    name: '血气旺盛',
    learnLv: 15,
    maxLv: 1,
    spPerLv: 20,
    source: 'S02 模板（待确认）',
    values: { bleedSkills: [BZ.bengshan, BZ.shizijian] },
  },
  {
    id: BZ.xueqiHuanxing,
    name: '血气唤醒',
    learnLv: 10,
    maxLv: 20,
    spPerLv: 20,
    source: 'S02 血气唤醒 LV20（高）',
    values: {
      /** 启动血量 %（非 EX；EX 为 60） */
      thresholdHpPct: 40,
      strMin: 220,
      strMax: 551,
      avoidMin: 1.6,
      avoidMax: 15.8,
      speedMin: 4.9,
      speedMax: 12.1,
    },
  },
  {
    id: BZ.xianxueZhiyi,
    name: '鲜血之忆',
    learnLv: 50,
    maxLv: 13,
    spPerLv: 30,
    source: 'S02 鲜血之忆 LV13（高）',
    values: { bleedLevelAdd: 8, bleedResist: 43, radius: 800, strPerTarget: 71, hitPerTarget: 1.4, maxStacks: 5 },
  },
  {
    id: BZ.jixueZhili,
    name: '汲血之力',
    learnLv: 75,
    maxLv: 4,
    spPerLv: 80,
    source: 'S02/S31 汲血之力 LV4（高）',
    values: {
      /** 非双刀 / 双刀 吸血 %（按伤害比例回 HP） */
      lifestealPct: 26,
      lifestealDoubleBladePct: 53,
      /** 追加固伤（独立 × k）：崩山击 / 地面普攻（前冲 X）/ 空中普攻（跳 X、空中连斩） */
      bonusBengshan: 2.52,
      bonusBasicGround: 2.52,
      bonusBasicAir: 5.76,
    },
  },
  {
    id: BZ.zhongjia,
    name: '狂战士重甲专精',
    learnLv: 18,
    maxLv: 1,
    spPerLv: 0,
    source: 'S02 模板（待确认）※ 数值为设计值',
    values: { str: 60, vitality: 120 },
  },
  {
    id: BZ.juxueJingtong,
    name: '巨剑精通',
    learnLv: 18,
    maxLv: 10,
    spPerLv: 20,
    source: '鬼剑士通用精通，berserker.md 未列数值 ※ 设计值',
    values: { weaponAtkPct: 18, hitAdd: 3 },
  },
];

// ---------------------------------------------------------------------------
// buff / debuff（注册表由 createBerserkerWorld 合并进世界）
// ---------------------------------------------------------------------------

/** BuffDef 表达不了的 berserker 专属属性（按层相加）：力量 / 命中 / 吸血 / 形态标记 */
export interface BerserkerBuffExtra {
  readonly strAdd?: number;
  readonly atkAdd?: number;
  readonly hitAdd?: number;
  /** 每次命中额外回复的固定 HP（嗜血：双刀吸血 +884） */
  readonly lifestealFlatAdd?: number;
  /** 形态标记 */
  readonly stance?: 'doubleBlade' | 'moyu';
}

export const BERSERKER_BUFF_EXTRAS: Readonly<Record<string, BerserkerBuffExtra>> = {
  [BZ_BUFF.xuezhiKuangbao]: { stance: 'doubleBlade' },
  [BZ_BUFF.baozou]: { strAdd: 758 },
  [BZ_BUFF.baozouRage]: { strAdd: 98 },
  [BZ_BUFF.shixue]: { lifestealFlatAdd: 884 },
  [BZ_BUFF.shixueCharged]: { strAdd: 40, atkAdd: 17 },
  [BZ_BUFF.shihunStr]: { strAdd: 379 },
  [BZ_BUFF.miehunStr]: { strAdd: 330 },
  [BZ_BUFF.moyuXuesha]: { stance: 'moyu' },
};

export const BERSERKER_BUFFS: readonly BuffDef[] = [
  {
    id: BZ_BUFF.bleed,
    name: '出血',
    durationTicks: 5 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 30,
    dotDamage: 2532,
    source: 'S02 出血 Lv95 5s（出血攻击 2532）※ 每 0.5s 一跳',
  },
  {
    id: BZ_BUFF.bleedYuxue,
    name: '出血（浴血）',
    durationTicks: 3 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 30,
    dotDamage: 1106,
    source: 'S02 浴血之怒 出血 100% 3s（最小出血 6637 → 6 跳 ※）',
  },
  {
    id: BZ_BUFF.bleedSpecial,
    name: '特殊出血（血刹）',
    durationTicks: 3 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 30,
    dotDamage: 2570,
    source: 'S02 魔狱血刹 特殊出血 2570 ※ 每 0.5s 一跳、持续 3s',
  },
  {
    id: BZ_BUFF.stun,
    name: '眩晕',
    durationTicks: 2 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true },
    source: 'S02 血魔·弑天 眩晕 2s',
  },
  {
    id: BZ_BUFF.xuezhiKuangbao,
    name: '血之狂暴（双刀）',
    durationTicks: 60 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: 'S02 血之狂暴（持续 ※ 60s；每秒耗血 ※ 0.5% 见 BERSERKER_NUMBERS）',
  },
  {
    id: BZ_BUFF.siwangKangju,
    name: '死亡抗拒',
    durationTicks: 35 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { defensePct: 37 },
    source: 'S02 死亡抗拒 物防 +8382（按 Lv70 攻击方 8382/(8382+14000) ≈ 37% 减伤 ※）；持续 35s ※ > CD',
  },
  {
    id: BZ_BUFF.baozou,
    name: '暴走',
    durationTicks: 40 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: 20 },
    source: 'S02 暴走 力量 +758 / 攻移速 +20% / 持续 40s ※',
  },
  {
    id: BZ_BUFF.baozouRage,
    name: '暴走·怒气',
    durationTicks: 15 * S,
    maxStacks: 5,
    stackMode: 'stack',
    effects: {},
    source: 'S02 暴走 被击额外力量 +98（15s 叠 5）',
  },
  {
    id: BZ_BUFF.shixue,
    name: '嗜血',
    durationTicks: 30 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: 'S02 嗜血 持续 30s；对出血目标增幅见 BERSERKER_NUMBERS.shixue',
  },
  {
    id: BZ_BUFF.shixueCharged,
    name: '嗜血（蓄力）',
    durationTicks: 30 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: 'S02 嗜血 蓄力增幅 40 力量、17 物攻',
  },
  {
    id: BZ_BUFF.shihunStr,
    name: '噬魂之手（力量）',
    durationTicks: 10 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: 'S02 噬魂之手 力量 +379 10s',
  },
  {
    id: BZ_BUFF.miehunStr,
    name: '灭魂之手（力量）',
    durationTicks: 10 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: 'S02 灭魂之手 力量 +330 10s',
  },
  {
    id: BZ_BUFF.moyuXuesha,
    name: '魔狱血刹',
    durationTicks: 65 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: 17.2 },
    source: 'S02 魔狱血刹 吸收时间 65s / 双速 +17.2% / 特殊出血 2570',
  },
  {
    id: BZ_BUFF.huanxing,
    name: '血气唤醒（发动）',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '规则层按血量阈值增删的永久标记 buff（HUD 用）；数值在 BerserkerProfile.passives',
  },
];

// ---------------------------------------------------------------------------
// 施放规则（SkillDef 表达不了的部分）
// ---------------------------------------------------------------------------

export interface HpCostRule {
  /** 消耗最大 HP 的 % */
  readonly pct?: number;
  /** 消耗固定 HP */
  readonly flat?: number;
  /** 施放后 HP 不得低于最大 HP 的 %（缺省 1，即永不被自身消耗致死） */
  readonly floorHpPct?: number;
  /** 蓄力后额外消耗最大 HP 的 %（嗜血） */
  readonly chargedExtraPct?: number;
  /** HP 不足全额时允许只扣到下限（浴血之怒：HP 最小 10%） */
  readonly allowPartial?: boolean;
}

export interface CastRule {
  readonly hpCost?: HpCostRule;
  /** 仅当 HP 占比 ≤ 该值时可施放（死亡抗拒 25%） */
  readonly maxHpPctToCast?: number;
  /** 施放成功立即回复 HP（死亡抗拒 8292） */
  readonly healOnCast?: number;
  /** 施放动作结束后上的 buff（抓头系力量） */
  readonly buffOnFinish?: string;
  /** 施放期间特定帧触发的事件（大蹦落地无敌） */
  readonly landingFrame?: number;
  readonly landingInvulnerableTicks?: number;
  /** 普攻段数可按住追加（十字斩：缺省 2 段，按住追加第 3 段） */
  readonly hitsByDefault?: number;
}

export const BERSERKER_CAST_RULES: Readonly<Record<string, CastRule>> = {
  [BZ.xuezhiKuangbao]: { hpCost: { pct: 3 } },
  [BZ.siwangKangju]: { maxHpPctToCast: 25, healOnCast: 8292 },
  [BZ.shihunZhishou]: { buffOnFinish: BZ_BUFF.shihunStr },
  [BZ.shixue]: { hpCost: { pct: 12, chargedExtraPct: 5 } },
  [BZ.xuejian]: { hpCost: { flat: 1061 } },
  [BZ.dabeng]: { hpCost: { flat: 1790 }, landingFrame: 14, landingInvulnerableTicks: 20 },
  [BZ.miehunZhishou]: { buffOnFinish: BZ_BUFF.miehunStr },
  [BZ.yuxueZhinu]: { hpCost: { pct: 10, floorHpPct: 10, allowPartial: true } },
  [BZ.shizijian]: { hitsByDefault: 2 },
};

/** 按命中序号（每个目标独立计数，从 0 起）覆盖 HitSpec 的静态表；缺项用技能默认 hit */
export const BERSERKER_HIT_TABLES: Readonly<Record<string, readonly (Partial<HitSpec> | undefined)[]>> = {
  // 怒气爆发：首段爆发 独立×6.14，之后每段多段 独立×8.2（技能默认 hit，表项缺省）
  [BZ.nuqi]: [{ damageFlat: fx(6.14) }],
  // 十字斩：474% / (782% + 独立×1.8) / (879% + 独立×2.2)；第 3 段附加出血（血气旺盛）
  [BZ.shizijian]: [{ damagePercent: 474, damageType: 'physical' }, { damagePercent: 782, damageFlat: fx(1.8), damageType: 'fixed' }, { damagePercent: 879, damageFlat: fx(2.2), damageType: 'fixed', debuffId: BZ_BUFF.bleed }],
  // 血气之刃：刺击 2 段（独立×5.99 / 段）+ 爆炸 独立×64.43
  [BZ.xuejian]: [{ damageFlat: fx(5.99) }, { damageFlat: fx(5.99) }, { damageFlat: fx(64.43), hitstopTicks: 8, hitstunTicks: 24, knockbackDistance: 120 }],
  // 崩山裂地斩：第 0 段 = 锤击 442% + 冲击波 独立×30.94；之后每段岩浆 独立×21.66（6 次）
  [BZ.dabeng]: [undefined, ...Array.from({ length: 6 }, () => ({ damagePercent: 0, damageFlat: fx(21.66), hitstopTicks: 2, hitstunTicks: 12, knockbackDistance: 10 }))],
  // 魔狱血刹：捶地 独立×12.59 × 20 段 → 多段 独立×9.43 → 爆炸 独立×47.21
  [BZ.moyuXuesha]: [...Array.from({ length: 20 }, () => ({ damageFlat: fx(12.59) })), { damageFlat: fx(9.43) }, { damageFlat: fx(47.21), hitstopTicks: 10, hitstunTicks: 30, knockbackDistance: 100 }],
  // 魔煞血陨：血球多段 独立×16.82（12 次，压制 = 持续硬直）→ 爆炸三段 60.56 / 67.29 / 87.48
  [BZ.moshaXueyun]: [
    ...Array.from({ length: 12 }, () => ({ damageFlat: fx(16.82), hitstunTicks: 16 })),
    { damageFlat: fx(60.56), hitstopTicks: 6 },
    { damageFlat: fx(67.29), hitstopTicks: 6 },
    { damageFlat: fx(87.48), hitstopTicks: 8, hitstunTicks: 24, knockbackDistance: 120, knockdownTicks: 40 },
  ],
  // 血魔·弑天：突进 独立×23.07 × 5 段（突进段拖拽敌人）→ 血气爆炸 独立×149.97 → 血球 独立×7.69 + 眩晕 2s
  [BZ.xuemoShitian]: [
    ...Array.from({ length: 5 }, () => ({ damageFlat: fx(23.07), grabTicks: 12 })),
    { damageFlat: fx(149.97), hitstopTicks: 10, hitstunTicks: 24, knockbackDistance: 60 },
    { damageFlat: fx(7.69), debuffId: BZ_BUFF.stun, hitstunTicks: 120, knockbackDistance: 120, knockdownTicks: 30 },
  ],
};

/** 动态规则数值（需要目标状态 / 场上实体数才能算出的部分） */
export const BERSERKER_NUMBERS = {
  /** 固伤基准独立 */
  fixedBase: 1000,
  /** 嗜血：对出血目标增幅 %（技能 id → %） */
  shixue: { vsBleed: { [BZ.nuqi]: 15.2, [BZ.dabeng]: 26.8, [BZ.xuejian]: 37 } as Readonly<Record<string, number>>, daxiMaxAbsorb: 6 },
  /** 噬魂之手：抓取 独立×6.89（对出血 ×8.27）+ 喷发 独立×9.85 */
  shihun: { grabFlat: fx(6.89), grabFlatVsBleed: fx(8.27), burstFlat: fx(9.85) },
  /** 灭魂之手：吸取 独立×5.61 × 5（对出血 ×8.41）+ 喷发 独立×28.03 × 3 */
  miehun: { absorbFlat: fx(5.61), absorbFlatVsBleed: fx(8.41), burstFlat: fx(28.03), absorbHits: 5, burstHits: 3 },
  /** 嗜魂封魔斩：斩击 3869%（吸取 0）~ 11379%（吸取 8；嗜血后只需 6）；吸取段每段 ※ 100% */
  daxi: { basePct: 3869, maxPct: 11379, maxAbsorb: 8, absorbPct: 100, absorbHits: 5 },
  /** 血气爆发：爆发 独立×6.31 每 0.25s，末段冲击波 独立×28.39；有嗜血 5s（20 段），无嗜血 ※ 2s（8 段） */
  xueqiBaofa: { pulseFlat: fx(6.31), finalFlat: fx(28.39), pulsesWithShixue: 20, pulsesWithoutShixue: 8 },
  /** 浴血之怒：对出血目标 +15%；HP 每降 1% 攻击 +1.5% */
  yuxue: { vsBleedPct: 15, pctPerHpLost: 1.5 },
  /** 血之狂暴（双刀）：每秒耗血 ※ 0.5% 最大 HP；抓头 / 怒气 / 十字斩 CD −2.6s / −3.8s / −1.3s，伤害 +26% */
  doubleBlade: {
    hpDrainPctPerSecond: 0.5,
    damagePct: 26,
    variants: {
      [BZ.shihunZhishou]: { cooldownTicks: Math.round((6 - 2.6) * S) },
      [BZ.nuqi]: { cooldownTicks: Math.round((15 - 3.8) * S) },
      [BZ.shizijian]: { cooldownTicks: Math.round((6 - 1.3) * S) },
    } as Readonly<Record<string, { cooldownTicks: number }>>,
  },
  /** 汲血之力：吸血按伤害比例回 HP；单次回复不超过最大 HP 的 ※ 2% */
  jixue: { healCapPctMaxHp: 2 },
  /** 暴走：被击时叠怒气 */
  baozou: { rageBuffId: BZ_BUFF.baozouRage },
  /** 魔狱血刹：形态期间普攻附加特殊出血 */
  moyu: { specialBleedBuffId: BZ_BUFF.bleedSpecial },
  /** 只有区域判定、不做近战窗口判定的技能（浴血之怒 / 魔煞血陨在远处指定地点爆炸） */
  areaOnly: [BZ.yuxueZhinu, BZ.moshaXueyun] as readonly string[],
} as const;

// ---------------------------------------------------------------------------
// 技能表
// ---------------------------------------------------------------------------

const bleed: Pick<HitSpec, 'debuffId'> = { debuffId: BZ_BUFF.bleed };

export const BERSERKER_SKILLS: readonly SkillDef[] = [
  // —— 普攻：鬼剑士四段（※ 无来源；每段小步前冲 16 / 24px；汲血之力追加固伤由伤害函数按是否空中加算） ——
  {
    id: BZ.basic1,
    name: '普通攻击·一式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 16, frames: 4 },
    hit: { damagePercent: 120, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 12 },
    range: { reach: 50, depth: 40, z0: 0, z1: 64 },
    comboNext: BZ.basic2,
    airOk: true,
    source: '鬼剑士普攻 ※ 120%（帧数据 ※）',
  },
  {
    id: BZ.basic2,
    name: '普通攻击·二式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 9, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 16, frames: 4 },
    hit: { damagePercent: 130, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 12 },
    range: { reach: 50, depth: 40, z0: 0, z1: 64 },
    comboNext: BZ.basic3,
    airOk: true,
    source: '鬼剑士普攻 ※ 130%（帧数据 ※）',
  },
  {
    id: BZ.basic3,
    name: '普通攻击·三式',
    type: 'melee',
    frame: { startup: 5, active: 3, recovery: 10, cancelFrom: 8, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 16, frames: 4 },
    hit: { damagePercent: 140, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 16 },
    range: { reach: 56, depth: 40, z0: 0, z1: 64 },
    comboNext: BZ.basic4,
    airOk: true,
    source: '鬼剑士普攻 ※ 140%（帧数据 ※）',
  },
  {
    id: BZ.basic4,
    name: '普通攻击·四式',
    type: 'melee',
    frame: { startup: 7, active: 4, recovery: 16, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: 200, damageType: 'physical', hitstopTicks: 5, hitstunTicks: 18, knockbackDistance: 70 },
    range: { reach: 60, depth: 44, z0: 0, z1: 70 },
    airOk: true,
    source: '鬼剑士普攻 ※ 200%（帧数据 ※）',
  },

  // —— 崩山击：CD 4s※，MP 20；LV38 691% + 独立×12.44（斩击 / 冲击波两段均分 ※）；出血 136.8%（必中）；范围 387~581px ——
  {
    id: BZ.bengshan,
    name: '崩山击',
    type: 'dash',
    frame: { startup: 10, active: 4, recovery: 12, hits: 2, hitInterval: 6, cancelFrom: 16, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 4 * S,
    mpCost: 20,
    dash: { distance: 40, frames: 10 },
    hit: { damagePercent: 345.5, damageFlat: fx(6.22), damageType: 'fixed', hitstopTicks: 5, hitstunTicks: 16, knockbackDistance: 40, ...bleed },
    // 小跳斩落：判定框略向身后偏移，贴脸的敌人不会被跳过
    range: { reach: 120, depth: 120, z0: 0, z1: 80, offset: -40 },
    source: 'S02 崩山击 LV38 691% + 独立×12.44（两段均分 ※；帧数据 / 位移 ※）',
  },

  // —— 十字斩：CD 6s※，MP 25；LV36 474% + (782% + ×1.8) + (879% + ×2.2)；按住追加第三下 ——
  {
    id: BZ.shizijian,
    name: '十字斩',
    type: 'multi',
    frame: { startup: 6, active: 3, recovery: 14, hits: 3, hitInterval: 6, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 6 * S,
    mpCost: 25,
    hit: { damagePercent: 474, damageType: 'physical', hitstopTicks: 4, hitstunTicks: 14, knockbackDistance: 24 },
    range: { reach: 70, depth: 50, z0: 0, z1: 70 },
    source: 'S02 十字斩 LV36（帧数据 ※；按住追加第三下）',
  },

  // —— 噬魂之手（抓头）：CD 6s※，MP 30；抓取 ×6.89（对出血 ×8.27）+ 喷发 ×9.85；力量 +379 10s ——
  {
    id: BZ.shihunZhishou,
    name: '噬魂之手',
    type: 'grab',
    frame: { startup: 5, active: 2, recovery: 16, hits: 2, hitInterval: 12, cancelFrom: 12 },
    cooldownTicks: 6 * S,
    mpCost: 30,
    hit: { damageFlat: fx(6.89), damageType: 'fixed', hitstopTicks: 6, hitstunTicks: 20, knockbackDistance: 0, grabTicks: 36 },
    range: { reach: 60, depth: 44, z0: 0, z1: 80 },
    source: 'S02 噬魂之手 LV31（帧数据 ※）',
  },

  // —— 怒气爆发：CD 15s※，MP 40；爆发 ×6.14 + 多段 ×8.2（内圈最多 8 段）；以自身为中心 ——
  {
    id: BZ.nuqi,
    name: '怒气爆发',
    type: 'area',
    frame: { startup: 8, active: 2, recovery: 20, cancelFrom: 14 },
    cooldownTicks: 15 * S,
    mpCost: 40,
    area: { radius: 150, ticks: 4 * S, hitInterval: 30, z0: 0, z1: 120 },
    hit: { damageFlat: fx(8.2), damageType: 'fixed', hitstopTicks: 4, hitstunTicks: 16, knockbackDistance: 20, superArmorBreak: 40 },
    superArmorTicks: 30,
    source: 'S02 怒气爆发 LV28（帧数据 / 半径 ※）',
  },

  // —— 嗜魂封魔斩（大吸）：CD 20s※，MP 60；斩击 3869%~11379%（随吸取数）；出血 57.2% Lv95 5s；霸体强控 5s ——
  {
    id: BZ.daxi,
    name: '嗜魂封魔斩',
    type: 'multi',
    frame: { startup: 10, active: 3, recovery: 20, hits: 6, hitInterval: 50, cancelFrom: 298, cancelInto: ['jump'] },
    cooldownTicks: 20 * S,
    mpCost: 60,
    hit: { damagePercent: 100, damageType: 'physical', hitstopTicks: 0, hitstunTicks: 10, knockbackDistance: 0, grabTicks: 60, superArmorBreak: 60, ...bleed },
    range: { reach: 170, depth: 130, z0: 0, z1: 120 },
    superArmorTicks: 330,
    source: 'S02 嗜魂封魔斩 LV26（吸取段 ※ 100%；帧数据 ※）',
  },

  // —— 血气之刃（血剑）：CD 15s※，MP 50；刺击 ×5.99 × 2 + 爆炸 ×64.43；HP 消耗 1061；前半程霸体 ——
  {
    id: BZ.xuejian,
    name: '血气之刃',
    type: 'multi',
    frame: { startup: 6, active: 3, recovery: 16, hits: 3, hitInterval: 8, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 15 * S,
    mpCost: 50,
    superArmorTicks: 24,
    hit: { damageFlat: fx(5.99), damageType: 'fixed', hitstopTicks: 4, hitstunTicks: 16, knockbackDistance: 20 },
    range: { reach: 80, depth: 60, z0: 0, z1: 90 },
    source: 'S02 血气之刃 LV23（帧数据 ※）',
  },

  // —— 崩山裂地斩（大蹦）：CD 40s，MP 80；锤击 442% + 冲击波 ×30.94 + 岩浆 ×21.66 × 6；HP 消耗 1790；起跳霸体、落地无敌 ——
  {
    id: BZ.dabeng,
    name: '崩山裂地斩',
    type: 'dash',
    frame: { startup: 14, active: 4, recovery: 24, cancelFrom: 20, cancelInto: ['jump'] },
    cooldownTicks: 40 * S,
    mpCost: 80,
    dash: { distance: 150, frames: 14 },
    superArmorTicks: 42,
    hit: { damagePercent: 442, damageFlat: fx(30.94), damageType: 'fixed', hitstopTicks: 8, hitstunTicks: 24, knockbackDistance: 60 },
    // 落点锤击：判定框略向身后偏移，起跳前贴身的敌人也在锤击范围内
    range: { reach: 130, depth: 130, z0: 0, z1: 100, offset: -50 },
    area: { radius: 200, ticks: 3 * S, hitInterval: 30, z0: 0, z1: 60 },
    source: 'S02 崩山裂地斩 LV21（帧数据 / 岩浆半径 ※）',
  },

  // —— Buff 主动 ——
  {
    id: BZ.xuezhiKuangbao,
    name: '血之狂暴',
    type: 'buff',
    frame: { startup: 8, active: 2, recovery: 14 },
    cooldownTicks: 5 * S,
    mpCost: 40,
    selfBuffId: BZ_BUFF.xuezhiKuangbao,
    source: 'S02 血之狂暴 LV23（CD / 持续 / 耗血 ※）',
  },
  {
    id: BZ.siwangKangju,
    name: '死亡抗拒',
    type: 'buff',
    frame: { startup: 10, active: 2, recovery: 12 },
    cooldownTicks: 30 * S,
    mpCost: 30,
    selfBuffId: BZ_BUFF.siwangKangju,
    source: 'S02 死亡抗拒 LV20（CD ※）',
  },
  {
    id: BZ.baozou,
    name: '暴走',
    type: 'buff',
    frame: { startup: 8, active: 2, recovery: 14 },
    cooldownTicks: 40 * S,
    mpCost: 50,
    selfBuffId: BZ_BUFF.baozou,
    source: 'S02 暴走 LV27（持续 40s ※）',
  },
  {
    id: BZ.shixue,
    name: '嗜血',
    type: 'buff',
    frame: { startup: 8, active: 2, recovery: 14 },
    cooldownTicks: 40 * S,
    mpCost: 50,
    selfBuffId: BZ_BUFF.shixue,
    charge: { maxTicks: 60, damageBonusPctPerTick: 0 },
    source: 'S02 嗜血 LV17（蓄力 1s ※）',
  },

  // —— 觉醒 ——
  {
    id: BZ.moyuXuesha,
    name: '魔狱血刹',
    type: 'buff',
    frame: { startup: 10, active: 2, recovery: 24, hits: 22, hitInterval: 5, cancelFrom: 20, cancelInto: ['jump'] },
    cooldownTicks: 140 * S,
    mpCost: 200,
    selfBuffId: BZ_BUFF.moyuXuesha,
    superArmorTicks: 160,
    hit: { damageFlat: fx(12.59), damageType: 'fixed', hitstopTicks: 1, hitstunTicks: 10, knockbackDistance: 0 },
    range: { reach: 100, depth: 80, z0: 0, z1: 100 },
    source: 'S02 魔狱血刹 LV8（CD ※；演出简化：开形态 + 捶地 22 段同一次施放）',
  },
  {
    id: BZ.miehunZhishou,
    name: '灭魂之手',
    type: 'grab',
    frame: { startup: 5, active: 2, recovery: 18, hits: 8, hitInterval: 7, cancelFrom: 12 },
    cooldownTicks: 20 * S,
    mpCost: 60,
    hit: { damageFlat: fx(5.61), damageType: 'fixed', hitstopTicks: 2, hitstunTicks: 20, knockbackDistance: 0, grabTicks: 40 },
    range: { reach: 60, depth: 44, z0: 0, z1: 90 },
    source: 'S02 灭魂之手 LV14（吸取 5 段 + 喷发 3 段；帧数据 ※）',
  },
  {
    id: BZ.xueqiBaofa,
    name: '血气爆发',
    type: 'area',
    frame: { startup: 8, active: 2, recovery: 20, cancelFrom: 14 },
    cooldownTicks: 30 * S,
    mpCost: 80,
    area: { radius: 170, ticks: 5 * S, hitInterval: 15, z0: 0, z1: 120 },
    hit: { damageFlat: fx(6.31), damageType: 'fixed', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 0 },
    superArmorTicks: 30,
    source: 'S02 血气爆发 LV8（CD ※；无嗜血 2s ※）',
  },
  {
    id: BZ.yuxueZhinu,
    name: '浴血之怒',
    type: 'area',
    frame: { startup: 10, active: 2, recovery: 18 },
    cooldownTicks: 20 * S,
    mpCost: 100,
    range: { reach: 800, depth: 240, z0: 0, z1: 120 },
    area: { radius: 130, ticks: 1, hitInterval: 1, z0: 0, z1: 120 },
    hit: { damageFlat: fx(83.6), damageType: 'fixed', hitstopTicks: 10, hitstunTicks: 30, knockbackDistance: 80, knockdownTicks: 30, debuffId: BZ_BUFF.bleedYuxue },
    source: 'S02/S31 浴血之怒 LV6（攻击距离 400px ※；帧数据 ※）',
  },
  {
    id: BZ.moshaXueyun,
    name: '魔煞血陨',
    type: 'area',
    frame: { startup: 8, active: 2, recovery: 20 },
    cooldownTicks: 45 * S,
    mpCost: 150,
    range: { reach: 480, depth: 300, z0: 0, z1: 140 },
    area: { radius: 170, ticks: 225, hitInterval: 15, z0: 0, z1: 140 },
    charge: { maxTicks: 90, damageBonusPctPerTick: 0.5 },
    superArmorTicks: 100,
    hit: { damageFlat: fx(16.82), damageType: 'fixed', hitstopTicks: 2, hitstunTicks: 16, knockbackDistance: 0 },
    source: 'S02/S31 魔煞血陨 LV3（蓄力 +45% ※ / 血球 12 段 ※；压制 = 持续硬直）',
  },
  {
    id: BZ.xuemoShitian,
    name: '血魔·弑天',
    type: 'dash',
    frame: { startup: 10, active: 2, recovery: 26, hits: 7, hitInterval: 9, cancelFrom: 20, cancelInto: ['jump'] },
    cooldownTicks: 180 * S,
    mpCost: 300,
    dash: { distance: 320, frames: 30 },
    charge: { maxTicks: 90, damageBonusPctPerTick: 10 / 90 },
    superArmorTicks: 110,
    hit: { damageFlat: fx(23.07), damageType: 'fixed', hitstopTicks: 3, hitstunTicks: 16, knockbackDistance: 20 },
    // 突进段拖拽敌人：判定框同时覆盖身后 74px（刚穿过的敌人）与身前 106px
    range: { reach: 180, depth: 60, z0: 0, z1: 100, offset: -90 },
    source: 'S02/S31 血魔·弑天 LV1（蓄力 1.5s +10%；帧数据 ※）',
  },
];

/** 双刀形态变体（血之狂暴期间技能槽切换到这些 id） */
export const BERSERKER_DOUBLE_BLADE_SKILLS: readonly SkillDef[] = (Object.entries(BERSERKER_NUMBERS.doubleBlade.variants) as [string, { cooldownTicks: number }][]).map(
  ([baseId, variant]) => {
    const base = BERSERKER_SKILLS.find((skill) => skill.id === baseId);
    if (!base) throw new Error(`berserker: 双刀变体找不到基础技能 ${baseId}`);
    const seconds = (base.cooldownTicks - variant.cooldownTicks) / S;
    return { ...base, id: `${baseId}${BZ_DOUBLE_BLADE_SUFFIX}`, cooldownTicks: variant.cooldownTicks, source: `${base.source}；双刀形态 CD −${seconds}s、伤害 +${BERSERKER_NUMBERS.doubleBlade.damagePct}%` };
  },
);

export const BERSERKER_ALL_SKILL_DEFS: readonly SkillDef[] = [...BERSERKER_SKILLS, ...BERSERKER_DOUBLE_BLADE_SKILLS];

/** 学习等级 / SP / 一期优先级（技能面板与存档用；berserker.md §2 / §3） */
export const BERSERKER_SKILL_META: Readonly<Record<string, { learnLv: number; maxLv: number; sp: number; priority: 'P0' | 'P1' | 'P2' }>> = {
  [BZ.bengshan]: { learnLv: 10, maxLv: 38, sp: 20, priority: 'P0' },
  [BZ.shizijian]: { learnLv: 15, maxLv: 36, sp: 25, priority: 'P1' },
  [BZ.xuezhiKuangbao]: { learnLv: 20, maxLv: 23, sp: 30, priority: 'P0' },
  [BZ.siwangKangju]: { learnLv: 20, maxLv: 20, sp: 20, priority: 'P0' },
  [BZ.shihunZhishou]: { learnLv: 20, maxLv: 31, sp: 25, priority: 'P0' },
  [BZ.baozou]: { learnLv: 25, maxLv: 27, sp: 30, priority: 'P0' },
  [BZ.shixue]: { learnLv: 30, maxLv: 17, sp: 30, priority: 'P0' },
  [BZ.nuqi]: { learnLv: 30, maxLv: 28, sp: 30, priority: 'P0' },
  [BZ.daxi]: { learnLv: 35, maxLv: 26, sp: 35, priority: 'P0' },
  [BZ.xuejian]: { learnLv: 40, maxLv: 23, sp: 40, priority: 'P0' },
  [BZ.dabeng]: { learnLv: 45, maxLv: 21, sp: 50, priority: 'P0' },
  [BZ.moyuXuesha]: { learnLv: 50, maxLv: 8, sp: 100, priority: 'P1' },
  [BZ.miehunZhishou]: { learnLv: 60, maxLv: 14, sp: 60, priority: 'P0' },
  [BZ.xueqiBaofa]: { learnLv: 70, maxLv: 8, sp: 70, priority: 'P1' },
  [BZ.yuxueZhinu]: { learnLv: 75, maxLv: 6, sp: 80, priority: 'P0' },
  [BZ.moshaXueyun]: { learnLv: 80, maxLv: 3, sp: 100, priority: 'P0' },
  [BZ.xuemoShitian]: { learnLv: 85, maxLv: 1, sp: 500, priority: 'P0' },
};

// ---------------------------------------------------------------------------
// 默认键位（槽位页）。14 格 = [普攻 X, 快捷栏 1 = 1 2 3 4 5 6, 快捷栏 2 = 7 8 9 0 - =, 指令槽 Z]
// （工程默认键位 = src/sim/combat/skills.ts 的 SLOT_KEYS，2026-12-08 由 A S D F G H / Q W E R T Y 切成数字栏，键位可改、槽位不变）。
// berserker.md 没有「默认键位」列，下面是 ※ 设计值（依据与备选见 berserker.md §6.2）：
//   · 17 个主动 = 13 个输出技 + 4 个 buff；13 格正好放满输出技 → 默认「输出页」一页打完全部输出技能；
//   · 两页的第 0 格与第 1–6 格（键 1–6）、第 13 格（Z）完全相同（肌肉记忆不变）；第 7–12 格（键 7 8 9 0 - =）输出页放
//     觉醒大技能，血气页换成 4 个 buff + 两个抓取；
//   · 同一行按冷却由短到长排；Z（指令槽）放 CD 最长的觉醒技之一、最少按的魔狱血刹。
// 全部主动技能至少在一页出现、页内不重复、13 格填满（测试守护）；切页键位由表现层绑定。
// ---------------------------------------------------------------------------

/** 一页必须是 SLOT_COUNT 格且第 0 格是普攻（定义期校验：手填 14 项时错位会立刻抛错，而不是静默换键） */
function slotPage(...rest: readonly (string | null)[]): SkillSlots {
  if (rest.length !== SLOT_COUNT) throw new Error(`berserker: 技能页应为 ${SLOT_COUNT} 格，实际 ${rest.length}`);
  if (rest[0] !== BZ.basic1) throw new Error('berserker: 技能页第 0 格必须是普通攻击');
  return rest;
}

export const BERSERKER_SLOT_PAGES: Readonly<Record<'damage' | 'blood', SkillSlots>> = {
  /** 输出页（默认）：1 崩山击 / 2 十字斩 / 3 怒气爆发 / 4 血气之刃 / 5 崩山裂地斩 / 6 嗜魂封魔斩 / 7 噬魂之手 / 8 灭魂之手 / 9 血气爆发 / 0 浴血之怒 / - 魔煞血陨 / = 血魔·弑天 / Z 魔狱血刹 */
  damage: slotPage(BZ.basic1, BZ.bengshan, BZ.shizijian, BZ.nuqi, BZ.xuejian, BZ.dabeng, BZ.daxi, BZ.shihunZhishou, BZ.miehunZhishou, BZ.xueqiBaofa, BZ.yuxueZhinu, BZ.moshaXueyun, BZ.xuemoShitian, BZ.moyuXuesha),
  /** 血气页：键 1–6、Z 同输出页；7 暴走 / 8 血之狂暴 / 9 嗜血 / 0 死亡抗拒 / - 噬魂之手 / = 灭魂之手 */
  blood: slotPage(BZ.basic1, BZ.bengshan, BZ.shizijian, BZ.nuqi, BZ.xuejian, BZ.dabeng, BZ.daxi, BZ.baozou, BZ.xuezhiKuangbao, BZ.shixue, BZ.siwangKangju, BZ.shihunZhishou, BZ.miehunZhishou, BZ.moyuXuesha),
};

/** 切到下一页（循环），给表现层的切页键用 */
export const BERSERKER_SLOT_PAGE_ORDER: readonly (keyof typeof BERSERKER_SLOT_PAGES)[] = ['damage', 'blood'];
export function nextBerserkerSlotPage(page: keyof typeof BERSERKER_SLOT_PAGES): keyof typeof BERSERKER_SLOT_PAGES {
  const index = BERSERKER_SLOT_PAGE_ORDER.indexOf(page);
  return BERSERKER_SLOT_PAGE_ORDER[(index + 1) % BERSERKER_SLOT_PAGE_ORDER.length]!;
}

/** 全部技能页里出现过的主动技能 id（去重；不含第 0 格的普攻） */
export function berserkerSlotPageSkillIds(): string[] {
  const out = new Set<string>();
  for (const page of Object.values(BERSERKER_SLOT_PAGES)) for (const id of page.slice(1)) if (id !== null) out.add(id);
  return [...out];
}

export const BERSERKER_SLOTS: SkillSlots = BERSERKER_SLOT_PAGES.damage;
export const BERSERKER_BASIC = BZ.basic1;

/** 进本自动施放的 buff（berserker.md §5：暴走 → 血之狂暴 → 嗜血，可关闭） */
export const BERSERKER_OPENING_BUFFS: readonly string[] = [BZ.baozou, BZ.xuezhiKuangbao, BZ.shixue];

// ---------------------------------------------------------------------------
// 角色条目（供注册表 index.ts 的 berserker 条目替换；id 不改）
// ---------------------------------------------------------------------------

export interface BerserkerDef extends Omit<CharacterDef, 'stub' | 'baseStats'> {
  readonly stub: false;
  readonly baseStats: CharacterBaseStats;
  /** 70 级毕业模板（formulas §7 帝血弑天，见 src/data/panels.ts） */
  readonly panel70: GraduationTemplate;
  readonly passiveIds: readonly string[];
}

/** 全部技能 id（普攻 + 主动 + 被动；不含双刀变体） */
export const BERSERKER_SKILL_IDS: readonly string[] = [
  BZ.basic1,
  BZ.basic2,
  BZ.basic3,
  BZ.basic4,
  ...Object.keys(BERSERKER_SKILL_META),
  ...BERSERKER_PASSIVES.map((passive) => passive.id),
];

export const BERSERKER: BerserkerDef = {
  id: 'berserker',
  name: '狂战士',
  title: '鬼剑士（狂战士）',
  awakening1Name: '狱血魔神',
  awakening2Name: '帝血弑天',
  weapons: ['巨剑', '太刀', '钝器'],
  armorType: '重甲',
  greybox: { body: 0xe5484d, dark: 0x7a2326, accent: 0xffb3b5 },
  baseStats: BERSERKER_BASE_STATS,
  skillIds: BERSERKER_SKILL_IDS,
  stub: false,
  panel70: GRADUATION_TEMPLATES.berserker,
  passiveIds: BERSERKER_PASSIVES.map((passive) => passive.id),
  notes: '数值与技能按 docs/design/70/characters/berserker.md 实现（S02，高）；帧数据 / MP / 标 ※ 的 CD 为设计值。行为见 src/sim/skills/berserker。',
};

// ---------------------------------------------------------------------------
// 训练场配置（表现层用它生成英雄）：毕业模板 block + 常驻被动层
// ---------------------------------------------------------------------------

/** 被动数值读取（一期全部按满级） */
export function berserkerPassiveValue(id: string, key: string): number {
  const value = BERSERKER_PASSIVES.find((passive) => passive.id === id)?.values[key];
  return typeof value === 'number' ? value : 0;
}

/** 常驻被动层（进 block 的 buff 层）：重甲专精 力量 +60 ※；巨剑精通 武器物攻 +18% ※、命中 +3 ※ */
export const BERSERKER_PASSIVE_LAYER: StatLayer = defineLayer({
  str: berserkerPassiveValue(BZ.zhongjia, 'str'),
  masteryPct: berserkerPassiveValue(BZ.juxueJingtong, 'weaponAtkPct'),
  hit: berserkerPassiveValue(BZ.juxueJingtong, 'hitAdd'),
});

/** 狂战士英雄的分层属性源：毕业模板（帝血弑天，火属性武器）+ 常驻被动层 */
export const BERSERKER_BLOCK: StatBlock = withLayer(GRADUATION_BLOCKS.berserker, 'buff', addLayers(GRADUATION_BLOCKS.berserker.buff, BERSERKER_PASSIVE_LAYER));

export const BERSERKER_TRAINING = {
  name: '狂战士（灰盒·训练场）',
  slots: BERSERKER_SLOTS,
  /** 实体出生属性（含 block）：面板物攻 = round(680×1.18) × (1 + 2360/250) ≈ 8373；HP 26000 / MP 8000；物暴 35%；属强 火 60 */
  stats: entityStatsFromBlock(BERSERKER_BLOCK),
} as const;
