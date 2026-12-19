/**
 * 狂战士（狱血魔神 → 帝血弑天）· 角色数据表。
 *
 * 数值唯一依据：
 *   - 原始 85 参考：docs/design/70/characters/berserker.md（S02 = 163《狂战士85版本刷图百科全书》，高）
 *   - 2026-12-18 重构规格：docs/design/70/berserker-rebalance-spec.md
 *     ① 暴走 / 血之狂暴（双刀）/ 嗜血 进图永久常驻，取消双刀每秒自然掉血；
 *     ② 纳入鬼剑士核心共通技（上挑 / 三段斩 / 银光落刃 + 页外后跳 / 格挡），固定 Z 上挑 / X 普攻 / C 跳跃；
 *     ③ Boss 10,000 血 40% 定标（无 Buff 满血 0 增幅、暴击 0，17 项输出合计 = 4,000 伤害 = 40.00%）；
 *     ④ 血剑无条件必爆、抓头/灭魂无论是否抓人完整执行 + 1s 无敌、大蹦前跳 1 身位 + 落地期间无敌 + 拍地高浮空、重击打击感量化。
 *
 * 本文件是纯数据：不得 import phaser，也不得访问浏览器 API（有测试守护）。
 * 行为（HP 消耗 / 吸血 / 血气唤醒 / 血剑必爆 / 魔狱二段脱手 / 大吸提前斩 / 分段伤害）在 src/sim/skills/berserker/**。
 * 1 秒 = 60 tick。
 */

import { COMMAND_SLOT, SLOT_COUNT, type HitSpec, type SkillDef, type SkillSlots } from '../../sim/combat/skills';
import type { BuffDef } from '../../sim/core/buffs';
import { addLayers, defineLayer, withLayer } from '../../sim/stats/block';
import { entityStatsFromBlock } from '../../sim/stats/panel';
import type { GraduationTemplate } from '../../sim/stats/growth';
import type { StatBlock, StatLayer } from '../../sim/stats/types';
import type { CharacterBaseStats, CharacterDef } from './index';
import { GRADUATION_BLOCKS, GRADUATION_TEMPLATES } from '../panels';

const S = 60;

// ---------------------------------------------------------------------------
// id 常量（存档 / UI / 规则层都引用；既有 id 永不改）
// ---------------------------------------------------------------------------

export const BZ = {
  // 普攻（双刀四式）
  basic1: 'bz_basic_1',
  basic2: 'bz_basic_2',
  basic3: 'bz_basic_3',
  basic4: 'bz_basic_4',
  // 鬼剑士共通主动（入技能页：Z 上挑 / 觉醒页 三段斩 & 银光落刃；页外：后跳 / 格挡）
  uppercut: 'bz_uppercut',
  triple: 'bz_triple',
  silver: 'bz_silver',
  backstep: 'bz_backstep',
  block: 'bz_block',
  // 被动
  xueqiWangsheng: 'bz_xueqi_wangsheng',
  xueqiHuanxing: 'bz_xueqi_huanxing',
  xianxueZhiyi: 'bz_xianxue_zhiyi',
  jixueZhili: 'bz_jixue_zhili',
  zhongjia: 'bz_zhongjia',
  juxueJingtong: 'bz_juxue_jingtong',
  physcrit: 'bz_physcrit',
  crouch: 'bz_crouch',
  // 职业主动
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
  // 觉醒 / EX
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
  block: 'bz_block',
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
// 面板（formulas.md §7「一期预设面板 · 帝血弑天」，※ 设计值）
// ---------------------------------------------------------------------------

/** 1 级裸属性（成长种子）：与 src/data/panels.ts 的 SEEDS.berserker 一致 */
export const BERSERKER_BASE_STATS: CharacterBaseStats = { hp: 1250, mp: 380, strength: 78, intellect: 35, vitality: 68, spirit: 40 };

// ---------------------------------------------------------------------------
// 被动（SkillDef 只描述主动；被动是数据 + 规则层 passives / damage）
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
    source: 'S02 模板（待确认）；重构规格 §1.3：崩山击炸开血气冲击波并附加出血、十字斩末段出血',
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
    source: 'S02/S31 汲血之力 LV4 + 重构规格 §2.2（Boss 10,000 血缩放固伤口径）',
    values: {
      /** 非双刀 / 双刀 吸血 %（按伤害比例回 HP） */
      lifestealPct: 26,
      lifestealDoubleBladePct: 53,
      /** Boss 10,000 血口径追加固伤基准（damageFlat，直接叠加到 HitSpec.damageFlat） */
      bonusBengshanFlat: 0.6,
      bonusBasicGroundFlat: 0.6,
      bonusBasicAirFlat: 1.3714,
      bonusTripleFlat: 0.4874,
      bonusSilverFlat: 1.2185,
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
  {
    id: BZ.physcrit,
    name: '物理暴击',
    learnLv: 1,
    maxLv: 10,
    spPerLv: 20,
    source: '鬼剑士共通被动 cb_physcrit（每级 +1% 物理暴击，重构规格 §1.3）',
    values: { critPctPerLv: 1, presetCritPct: 10 },
  },
  {
    id: BZ.crouch,
    name: '受身蹲伏',
    learnLv: 1,
    maxLv: 1,
    spPerLv: 10,
    source: '鬼剑士共通被动 cb_crouch（倒地按 Space 立即起身并获得 60 tick 无敌）',
    values: { invulnTicks: 60 },
  },
];

// ---------------------------------------------------------------------------
// buff / debuff（注册表由 createBerserkerWorld 合并进世界）
// ---------------------------------------------------------------------------

/** BuffDef 表达不了的 berserker 专属属性（按层相加）：力量 / 命中 / 物攻 / 吸血 / 形态标记 */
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
    dotIntervalTicks: 60,
    dotDamage: 10,
    source: '重构规格：狂战士全技能与普攻命中必触发，持续 5s、每秒 1 跳低伤害流血（10/跳），可稳定触发屠戮之刃等出血增伤特效',
  },
  {
    id: BZ_BUFF.bleedYuxue,
    name: '出血（浴血）',
    durationTicks: 3 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 30,
    dotDamage: 12,
    source: '重构规格 §2.3：浴血出血 3s 每 0.5s 一跳 12（原 85 口径 1106，同步折算至 Boss 10,000 血）',
  },
  {
    id: BZ_BUFF.bleedSpecial,
    name: '特殊出血（血刹）',
    durationTicks: 3 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 30,
    dotDamage: 20,
    source: '重构规格 §2.3：魔狱血刹特殊出血 3s 每 0.5s 一跳 20（原 85 口径 2570，同步折算至 Boss 10,000 血）',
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
    id: BZ_BUFF.block,
    name: '格挡',
    durationTicks: Math.round(0.5 * S),
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { defensePct: 90 },
    source: '鬼剑士共通 cb_block：0.5s 格挡窗减伤 90%',
  },
  {
    id: BZ_BUFF.xuezhiKuangbao,
    name: '血之狂暴（双刀）',
    durationTicks: 60 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '重构规格 §1.1：进图永久常驻，取消每秒自然掉血；双刀普攻 + 吸血 53% + 抓头/怒气/十字变体',
  },
  {
    id: BZ_BUFF.siwangKangju,
    name: '死亡抗拒',
    durationTicks: 35 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { defensePct: 37 },
    source: 'S02 死亡抗拒 物防 +8382（≈ 37% 减伤 ※）；持续 35s ※ > CD',
  },
  {
    id: BZ_BUFF.baozou,
    name: '暴走',
    durationTicks: 40 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: 20 },
    source: 'S02 暴走 力量 +758 / 攻移速 +20%（重构规格 §1.1 进图永久常驻）',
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
    source: 'S02 嗜血（重构规格 §1.1 进图永久常驻；对出血目标增幅见 BERSERKER_NUMBERS.shixue）',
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
    source: '重构规格 §3.1：65s 血气剑域（双速 +17.2% / 普攻特殊出血），再次按键脱手砸剑爆炸',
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
  /** 施放期间特定帧触发的落地无敌（崩山击短无敌 / 大蹦落地释放期间持续无敌） */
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
  [BZ.bengshan]: { landingFrame: 10, landingInvulnerableTicks: 10 },
  [BZ.xuejian]: { hpCost: { flat: 1061 } },
  // 大蹦：第 14 帧落地拍地板，随后 1 秒岩浆喷发期间人物保持拍地姿态至站起身全程无敌（72 tick 覆盖至第 82 帧站起收招完毕）
  [BZ.dabeng]: { hpCost: { flat: 1790 }, landingFrame: 14, landingInvulnerableTicks: 72 },
  [BZ.miehunZhishou]: { buffOnFinish: BZ_BUFF.miehunStr },
  [BZ.yuxueZhinu]: { hpCost: { pct: 10, floorHpPct: 10, allowPartial: true } },
  [BZ.shizijian]: { hitsByDefault: 2 },
};

/** 按命中序号覆盖 HitSpec 的静态表（Boss 10,000 血精确口径 + §3.2 打击感参数）；缺项用技能默认 hit */
export const BERSERKER_HIT_TABLES: Readonly<Record<string, readonly (Partial<HitSpec> | undefined)[]>> = {
  // 崩山击：第 0 段砸地重锤 + 第 1 段狂战士特色血气炸开（微浮空击倒、强顿帧、出血）
  [BZ.bengshan]: [
    { damagePercent: 0.2613, damageFlat: 4.7044, hitstopTicks: 5, hitstunTicks: 18, knockbackDistance: 15, superArmorBreak: 40, debuffId: BZ_BUFF.bleed },
    { damagePercent: 0.2613, damageFlat: 4.7044, hitstopTicks: 7, hitstunTicks: 22, launchHeight: 55, knockbackDistance: 35, knockdownTicks: 35, superArmorBreak: 60, debuffId: BZ_BUFF.bleed },
  ],
  // 怒气爆发：1 秒 15 次高频喷发；首段 3.1680（温和起浮 48，绝不顶飞出技能最高点），后续 14 段 2.0366（零顿帧防卡顿）
  [BZ.nuqi]: [{ damageFlat: 3.168, hitstopTicks: 3, hitstunTicks: 16, launchHeight: 48, knockbackDistance: 6, superArmorBreak: 60 }],
  // 十字斩：0.3747% / (0.6181% + 1.4228) / (0.6948% + 1.7390)；第 3 段击退 + 出血
  [BZ.shizijian]: [
    { damagePercent: 0.3747, damageFlat: 0, damageType: 'physical', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 12 },
    { damagePercent: 0.6181, damageFlat: 1.4228, damageType: 'fixed', hitstopTicks: 3, hitstunTicks: 16, knockbackDistance: 18 },
    { damagePercent: 0.6948, damageFlat: 1.739, damageType: 'fixed', hitstopTicks: 5, hitstunTicks: 22, knockbackDistance: 50, debuffId: BZ_BUFF.bleed },
  ],
  // 血气之刃：刺击 2 段低击退锁人（2.8656 × 2）；必爆由 skills/xuejian.ts 在终点/二次按键生成瞬爆区域（30.8236）
  [BZ.xuejian]: [
    { damageFlat: 2.8656, hitstopTicks: 3, hitstunTicks: 18, knockbackDistance: 15 },
    { damageFlat: 2.8656, hitstopTicks: 3, hitstunTicks: 18, knockbackDistance: 15 },
  ],
  // 崩山裂地斩：第 0 段拍地锤击 + 血红冲击波（高浮空 105 + 低击退 25 锁在岩浆区）；随后 1 秒内 12 段血红岩浆柱高频喷发（每段 3.1523，零顿帧防卡顿）
  [BZ.dabeng]: [
    undefined,
    ...Array.from({ length: 12 }, () => ({
      damagePercent: 0,
      damageFlat: 3.1523,
      hitstopTicks: 0,
      hitstunTicks: 16,
      launchHeight: 42,
      knockbackDistance: 4,
      knockdownTicks: 35,
      superArmorBreak: 50,
    })),
  ],
  // 魔煞血陨：血球多段 1.7195（12 次高频压制，零顿帧防卡顿）→ 爆炸三段 6.1910 / 6.8791 / 8.9431
  [BZ.moshaXueyun]: [
    ...Array.from({ length: 12 }, () => ({ damageFlat: 1.7195, hitstopTicks: 0, hitstunTicks: 16, knockbackDistance: 0 })),
    { damageFlat: 6.191, hitstopTicks: 2, hitstunTicks: 20, launchHeight: 48, knockbackDistance: 16 },
    { damageFlat: 6.8791, hitstopTicks: 3, hitstunTicks: 22, launchHeight: 64, knockbackDistance: 32 },
    { damageFlat: 8.9431, hitstopTicks: 5, hitstunTicks: 26, launchHeight: 82, knockbackDistance: 100, knockdownTicks: 45, superArmorBreak: 160 },
  ],
  // 血魔·弑天：化身血魔扑咬前冲 5 段卷怪（3.40 × 5，全 Y 轴汇聚）→ 落地 1.5 秒 30 段高频核爆（29×1.05 + 末段 6.55 浮空眩晕）
  [BZ.xuemoShitian]: [
    ...Array.from({ length: 5 }, () => ({ damageFlat: 3.4, hitstopTicks: 0, hitstunTicks: 22, knockbackDistance: 0, superArmorBreak: 80 })),
  ],
};

/** 动态规则数值（Boss 10,000 血口径） */
export const BERSERKER_NUMBERS = {
  /** 固伤基准独立 */
  fixedBase: 1000,
  /** 嗜血：对出血目标增幅 %（技能 id → %） */
  shixue: { vsBleed: { [BZ.nuqi]: 15.2, [BZ.dabeng]: 26.8, [BZ.xuejian]: 37 } as Readonly<Record<string, number>>, daxiMaxAbsorb: 6 },
  /** 噬魂之手：抓取 6.5197（对出血 7.8256）+ 喷发 9.3207 */
  shihun: { grabFlat: 6.5197, grabFlatVsBleed: 7.8256, burstFlat: 9.3207 },
  /** 灭魂之手：吸取 5 段 1.8897（对出血 2.8328）+ 向前持续 1.3 秒黑墨白浪爆焰喷发 13 段（12×1.6600 + 末段 3.8500） */
  miehun: {
    absorbFlat: 1.8897,
    absorbFlatVsBleed: 2.8328,
    absorbHits: 5,
    burstFlat: 9.4416,
    burstHits: 3,
    sprayFrame: 26,
    sprayFlat: 1.66,
    sprayFinalFlat: 3.85,
    sprayHits: 13,
    sprayTicks: 78,
    sprayInterval: 6,
    sprayOffset: 155,
    sprayRadius: 185,
  },
  /** 嗜魂封魔斩：吸附 5 段每段 0.1030%；斩击 3.9869%（0 吸）~ 11.7257%（满吸） */
  daxi: { basePct: 3.9869, maxPct: 11.7257, maxAbsorb: 8, absorbPct: 0.103, absorbHits: 5 },
  /** 血气之刃：必爆区域伤害 30.8236（无论是否碰到目标均触发，与视觉血焰爆团 1:1 对齐） */
  xuejian: {
    explodeFlat: 30.8236,
    explodeRadius: 210,
    explodeOffset: 95,
    /** 第 2 段刺击完成后自动引爆的帧（startup 5 + hitInterval 6 + active 3 = 14） */
    autoExplodeFrame: 14,
  },
  /** 血气爆发（70EX）：持续 5 秒每秒 6 次（29 段高速喷发 1.2100 + 第 30 段终结冲击波 8.2796，总伤害守恒 Boss 3.70%） */
  xueqiBaofa: { pulseFlat: 1.21, finalFlat: 8.2796, totalPulses: 30 },
  /** 魔狱血刹（一觉）：一段开域冲击 10.2354 + 二段砸向前方圆形区域 5 秒每秒 10 次暗红岩浆（49×0.6600 + 终结爆 9.0000） */
  moyu: {
    specialBleedBuffId: BZ_BUFF.bleedSpecial,
    openFlat: 10.2354,
    finisherPierceFlat: 0.66,
    finisherPierceHits: 49,
    finisherExplodeFlat: 9.0,
    finisherRadius: 360,
    finisherOffset: 140,
    finisherIntervalTicks: 6,
    /** 二段岩浆对非霸体目标浮空高度上限（严格对齐全局 2.5 倍人物身高上限 ≤ 140px） */
    finisherMaxLaunchZ: 135,
  },
  /** 血魔·弑天（85 二觉）：化身血魔扑咬全 Y 轴聚怪 5 段（3.40 × 5）+ 落地 1.5 秒 30 段高频全屏核爆（半径 680px，总伤守恒 4.50%） */
  xuemo: {
    dashHits: 5,
    dashFlat: 3.4,
    nukeFrame: 32,
    nukeHits: 30,
    nukeTicks: 90,
    nukeInterval: 3,
    nukeRadius: 680,
    nukeOffset: 42,
    nukePulseFlat: 1.05,
    nukeFinalFlat: 6.55,
  },
  /** 浴血之怒：对出血目标 +15%；HP 每降 1% 攻击 +1.5% */
  yuxue: { vsBleedPct: 15, pctPerHpLost: 1.5 },
  /** 血之狂暴（双刀）：取消自然掉血（0）；小技能快节奏循环（抓头 3.5s / 十字斩 3.5s / 怒气 8.0s）且伤害 +26% */
  doubleBlade: {
    hpDrainPctPerSecond: 0,
    damagePct: 26,
    variants: {
      [BZ.shihunZhishou]: { cooldownTicks: Math.round(3.5 * S) },
      [BZ.nuqi]: { cooldownTicks: Math.round(8.0 * S) },
      [BZ.shizijian]: { cooldownTicks: Math.round(3.5 * S) },
    } as Readonly<Record<string, { cooldownTicks: number }>>,
  },
  /** 汲血之力：吸血按伤害比例回 HP；单次回复不超过最大 HP 的 ※ 2% */
  jixue: { healCapPctMaxHp: 2 },
  /** 暴走：被击时叠怒气 */
  baozou: { rageBuffId: BZ_BUFF.baozouRage },
  /** 只有区域判定、不做近战窗口判定的技能（浴血之怒 / 魔煞血陨在远处指定地点爆炸） */
  areaOnly: [BZ.yuxueZhinu, BZ.moshaXueyun] as readonly string[],
} as const;

// ---------------------------------------------------------------------------
// 技能表（Boss 10,000 血口径 + 端游动作与打击感）
// ---------------------------------------------------------------------------

const bleed: Pick<HitSpec, 'debuffId'> = { debuffId: BZ_BUFF.bleed };

export const BERSERKER_SKILLS: readonly SkillDef[] = [
  // —— 双刀普攻四式（总占比 1.20% = 120 伤害；汲血之力地面每段追加 flat 0.6000，空中 1.3714） ——
  {
    id: BZ.basic1,
    name: '普通攻击·一式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 16, frames: 4 },
    scaleWithAspd: true,
    hit: { damagePercent: 0.4649, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 8 },
    range: { reach: 96, depth: 72, z0: 0, z1: 115, offset: -24 },
    comboNext: BZ.basic2,
    airOk: true,
    source: '重构规格 §2.2 双刀普攻·一式（0.4649% + 汲血 0.6000，攻速挂钩）',
  },
  {
    id: BZ.basic2,
    name: '普通攻击·二式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 9, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 16, frames: 4 },
    scaleWithAspd: true,
    hit: { damagePercent: 0.5036, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 8 },
    range: { reach: 96, depth: 72, z0: 0, z1: 115, offset: -24 },
    comboNext: BZ.basic3,
    airOk: true,
    source: '重构规格 §2.2 双刀普攻·二式（0.5036% + 汲血 0.6000，攻速挂钩）',
  },
  {
    id: BZ.basic3,
    name: '普通攻击·三式',
    type: 'melee',
    frame: { startup: 5, active: 3, recovery: 10, cancelFrom: 8, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 16, frames: 4 },
    scaleWithAspd: true,
    hit: { damagePercent: 0.5424, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 12 },
    range: { reach: 108, depth: 72, z0: 0, z1: 115, offset: -24 },
    comboNext: BZ.basic4,
    airOk: true,
    source: '重构规格 §2.2 双刀普攻·三式（0.5424% + 汲血 0.6000，攻速挂钩）',
  },
  {
    id: BZ.basic4,
    name: '普通攻击·四式',
    type: 'melee',
    frame: { startup: 7, active: 4, recovery: 16, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    scaleWithAspd: true,
    hit: { damagePercent: 0.7748, damageType: 'physical', hitstopTicks: 5, hitstunTicks: 20, knockbackDistance: 70 },
    range: { reach: 120, depth: 80, z0: 0, z1: 125, offset: -24 },
    airOk: true,
    source: '重构规格 §2.2 双刀普攻·四式（0.7748% + 汲血 0.6000，攻速挂钩）',
  },

  // —— 鬼剑士共通主动（Z 上挑 / 觉醒页 三段斩 & 银光落刃 / 页外 后跳 & 格挡） ——
  {
    id: BZ.uppercut,
    name: '上挑',
    type: 'melee',
    frame: { startup: 5, active: 3, recovery: 14, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 2 * S,
    mpCost: 15,
    superArmorTicks: 8,
    hit: { damagePercent: 0.7976, damageType: 'physical', hitstopTicks: 5, hitstunTicks: 22, knockbackDistance: 20, launchHeight: 95, knockdownTicks: 40 },
    range: { reach: 92, depth: 76, z0: 0, z1: 140, offset: -24 },
    source: '重构规格 §2.2 鬼剑士共通 上挑（文档 cb_uppercut，Z 键，起手短霸体 + 高浮空 95）',
  },
  {
    id: BZ.triple,
    name: '三段斩',
    type: 'dash',
    frame: { startup: 4, active: 3, recovery: 10, hits: 1, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 4 * S,
    mpCost: 20,
    dash: { distance: 125, frames: 14 },
    scaleWithAspd: true,
    hit: { damagePercent: 0.3646, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 20 },
    range: { reach: 130, depth: 92, z0: 0, z1: 120, offset: -40 },
    source: '重构规格 §2.2 鬼剑士共通 三段斩（狂战士严格上限 3 段前冲，支持方向键转向/按住连发，3×[0.3646%+汲血0.4874]，CD 4s）',
  },
  {
    id: BZ.silver,
    name: '银光落刃',
    type: 'melee',
    frame: { startup: 7, active: 3, recovery: 12, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 4 * S,
    mpCost: 25,
    hit: { damagePercent: 0.7976, damageType: 'physical', hitstopTicks: 5, hitstunTicks: 20, knockbackDistance: 45, launchHeight: 60, knockdownTicks: 30 },
    range: { reach: 150, depth: 120, z0: 0, z1: 140, offset: -48 },
    airOk: true,
    source: '重构规格 §2.2 鬼剑士共通 银光落刃（文档 cb_silver，0.7976% + 汲血 1.2185，CD 4s 空中可用）',
  },
  {
    id: BZ.backstep,
    name: '后跳',
    type: 'dash',
    frame: { startup: 2, active: 21, recovery: 9, cancelFrom: 25, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: -90, frames: 22, hopTicks: 23 },
    invulnerableTicks: 16,
    source: '重构规格 §1.2 全职业统一后跳（真实抛物线跳跃+后移 90px，提速 1/4 后总演出 32 帧 ≈ 0.53s）',
  },
  {
    id: BZ.block,
    name: '格挡',
    type: 'buff',
    frame: { startup: 1, active: 1, recovery: 6 },
    cooldownTicks: 2 * S,
    mpCost: 10,
    selfBuffId: BZ_BUFF.block,
    source: '重构规格 §1.2 鬼剑士共通 格挡（文档 cb_block，0.5s 减伤 90%）',
  },

  // —— 崩山击：CD 3s 高频循环，起跳/砸地短霸体无脑猛砸 + 落地狂战士特色大范围血气炸开（1.10% = 110 伤害） ——
  {
    id: BZ.bengshan,
    name: '崩山击',
    type: 'dash',
    frame: { startup: 10, active: 4, recovery: 12, hits: 2, hitInterval: 6, cancelFrom: 17, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 3 * S,
    mpCost: 20,
    dash: { distance: 40, frames: 10 },
    superArmorTicks: 18,
    hit: { damagePercent: 0.2613, damageFlat: 4.7044, damageType: 'fixed', hitstopTicks: 6, hitstunTicks: 20, knockbackDistance: 20, superArmorBreak: 60, ...bleed },
    // 落地血气旺盛大范围血红冲击波：与 160px 半径裂坑和血焰视觉 1:1 对齐
    range: { reach: 240, depth: 185, z0: 0, z1: 160, offset: -80 },
    source: '重构规格 §2.2/§3.1 崩山击（CD 3s，霸体跳砸炸开血气，2×[0.2613%+4.7044+汲血0.60]，出血 + 倒地）',
  },

  // —— 十字斩：基础 CD 5s（双刀 3.5s），3 段连斩，按住追加第 3 段大横斩 + 出血（1.00% = 100 伤害） ——
  {
    id: BZ.shizijian,
    name: '十字斩',
    type: 'multi',
    frame: { startup: 6, active: 3, recovery: 14, hits: 3, hitInterval: 6, cancelFrom: 13, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 5 * S,
    mpCost: 25,
    hit: { damagePercent: 0.3747, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 12 },
    range: { reach: 130, depth: 96, z0: 0, z1: 130, offset: -30 },
    source: '重构规格 §2.2 十字斩（CD 5s/双刀 3.5s，3 段总 100 伤害，按住追加第 3 下出血）',
  },

  // —— 噬魂之手（抓头）：释放即进冷却且固定 CD 3.5s，无论是否抓到均完整执行动作 + 1 秒无敌（1.30% = 130 伤害） ——
  {
    id: BZ.shihunZhishou,
    name: '噬魂之手',
    type: 'grab',
    frame: { startup: 5, active: 3, recovery: 20, hits: 2, hitInterval: 18, cancelFrom: 26, cancelInto: ['skill', 'jump'] },
    cooldownTicks: Math.round(3.5 * S),
    mpCost: 30,
    superArmorTicks: 60,
    invulnerableTicks: 60,
    hit: { damageFlat: 6.5197, damageType: 'fixed', hitstopTicks: 5, hitstunTicks: 22, knockbackDistance: 0, grabTicks: 36, superArmorBreak: 80 },
    range: { reach: 120, depth: 90, z0: 0, z1: 140, offset: -30 },
    source: '重构规格 §2.2/§3.1 噬魂之手（释放即进冷却、固定 CD 3.5s，无论是否抓到均完整执行 + 1s 无敌，总 130 伤害 + 力量 379）',
  },

  // —— 怒气爆发：基础 CD 10s（双刀 8.0s），效果加快 1/3（0.75 秒极速喷发 15 次，每 3 帧 1 段），温和浮空不顶飞（2.60% = 260 伤害） ——
  {
    id: BZ.nuqi,
    name: '怒气爆发',
    type: 'area',
    frame: { startup: 6, active: 2, recovery: 14, cancelFrom: 8, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 10 * S,
    mpCost: 40,
    area: { radius: 235, ticks: 45, hitInterval: 3, z0: 0, z1: 260 },
    hit: { damageFlat: 2.0366, damageType: 'fixed', hitstopTicks: 0, hitstunTicks: 14, launchHeight: 0, knockbackDistance: 2, superArmorBreak: 40 },
    superArmorTicks: 24,
    source: '重构规格 §2.2/§3.2 怒气爆发（提速 1/3：0.75 秒极速喷发 15 次，首段 3.1680 温和浮空 48 + 14×2.0366 零顿帧高频喷发，总 260 伤害）',
  },

  // —— 嗜魂封魔斩（大吸）：霸体向心强吸 5 段 + 血红大横斩，支持提前斩出（2.40% = 240 伤害） ——
  {
    id: BZ.daxi,
    name: '嗜魂封魔斩',
    type: 'multi',
    frame: { startup: 10, active: 3, recovery: 20, hits: 6, hitInterval: 50, cancelFrom: 298, cancelInto: ['jump'] },
    cooldownTicks: 20 * S,
    mpCost: 60,
    hit: { damagePercent: 0.103, damageType: 'physical', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 0, grabTicks: 60, superArmorBreak: 80, ...bleed },
    range: { reach: 300, depth: 185, z0: 0, z1: 180, offset: -36 },
    superArmorTicks: 330,
    source: '重构规格 §2.2/§3.1 嗜魂封魔斩（5×0.1030% 吸附聚怪 + 3.9869%~11.7257% 斩击，支持提前斩出）',
  },

  // —— 血气之刃（血剑）：前冲 1 身位刺击 2 段 + 无论是否命中均必然爆炸（3.00% = 300 伤害） ——
  {
    id: BZ.xuejian,
    name: '血气之刃',
    type: 'multi',
    frame: { startup: 5, active: 3, recovery: 18, hits: 2, hitInterval: 6, cancelFrom: 13, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 15 * S,
    mpCost: 50,
    dash: { distance: 60, frames: 12 },
    superArmorTicks: 24,
    hit: { damageFlat: 2.8656, damageType: 'fixed', hitstopTicks: 4, hitstunTicks: 18, knockbackDistance: 15 },
    range: { reach: 220, depth: 130, z0: 0, z1: 160, offset: -40 },
    source: '重构规格 §2.2/§3.1 血气之刃（刺击 2×2.8656 + 无条件必爆 30.8236，总 300 伤害）',
  },

  // —— 崩山裂地斩（大蹦）：前跳 1 个身位(60px) + 拍地高浮空 + 保持拍地姿态 1 秒高速喷完 12 波岩浆柱再站起身（落地至起身全程无敌，3.90% = 390 伤害） ——
  {
    id: BZ.dabeng,
    name: '崩山裂地斩',
    type: 'dash',
    frame: { startup: 14, active: 4, recovery: 64, cancelFrom: 22, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 35 * S,
    mpCost: 80,
    dash: { distance: 60, frames: 14 },
    superArmorTicks: 82,
    hit: {
      damagePercent: 0.1287,
      damageFlat: 9.0058,
      damageType: 'fixed',
      hitstopTicks: 6,
      hitstunTicks: 26,
      launchHeight: 105,
      knockbackDistance: 25,
      knockdownTicks: 45,
      superArmorBreak: 160,
    },
    // 拍击人物前方圆形区域（圆心前方 140px、半径 280px），近战拍地与岩浆区域 1:1 覆盖视觉裂坑范围
    range: { reach: 420, depth: 260, z0: 0, z1: 220, offset: -60 },
    area: { radius: 280, offset: 140, ticks: 60, hitInterval: 5, z0: 0, z1: 240 },
    source: '重构规格 §2.2/§3.1 崩山裂地斩（前跳 60px 拍击前方圆形区域 / 岩浆范围扩大 1/3 至半径 280px、圆心前方 140px / 1 秒 12 波岩浆再站起，总 390 伤害）',
  },

  // —— Buff / 生存主动（暴走/双刀/嗜血改为常驻页外；死亡抗拒留血气页 8 槽） ——
  {
    id: BZ.xuezhiKuangbao,
    name: '血之狂暴',
    type: 'buff',
    frame: { startup: 8, active: 2, recovery: 14 },
    cooldownTicks: 5 * S,
    mpCost: 40,
    selfBuffId: BZ_BUFF.xuezhiKuangbao,
    source: '重构规格 §1.1 血之狂暴（进图永久常驻，取消每秒自然掉血）',
  },
  {
    id: BZ.siwangKangju,
    name: '死亡抗拒',
    type: 'buff',
    frame: { startup: 10, active: 2, recovery: 12 },
    cooldownTicks: 30 * S,
    mpCost: 30,
    selfBuffId: BZ_BUFF.siwangKangju,
    source: 'S02 死亡抗拒 LV20（HP ≤ 25% 回 8292 + 37% 减伤 35s）',
  },
  {
    id: BZ.baozou,
    name: '暴走',
    type: 'buff',
    frame: { startup: 8, active: 2, recovery: 14 },
    cooldownTicks: 40 * S,
    mpCost: 50,
    selfBuffId: BZ_BUFF.baozou,
    source: '重构规格 §1.1 暴走（力量 +758 / 双速 +20%，进图永久常驻）',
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
    source: '重构规格 §1.1 嗜血（对出血增幅，进图永久常驻）',
  },

  // —— 觉醒 / EX ——
  // 魔狱血刹（一觉）：一段开 65s 血气剑域 + 开域冲击（10.2354）；再次按键脱手砸剑 8 段穿刺 + 终结血爆（总 4.20% = 420 伤害）
  {
    id: BZ.moyuXuesha,
    name: '魔狱血刹',
    type: 'buff',
    frame: { startup: 10, active: 3, recovery: 16, hits: 1, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 120 * S,
    mpCost: 200,
    selfBuffId: BZ_BUFF.moyuXuesha,
    superArmorTicks: 30,
    hit: { damageFlat: 10.2354, damageType: 'fixed', hitstopTicks: 4, hitstunTicks: 20, launchHeight: 55, knockbackDistance: 20, superArmorBreak: 100 },
    range: { reach: 220, depth: 160, z0: 0, z1: 180, offset: -110 },
    source: '重构规格 §2.2/§3.1 魔狱血刹（一段开 65s 血域 + 冲击 10.2354；二段脱手砸剑 8×2.5588 + 20.4707，总 420 伤害）',
  },
  // 灭魂之手（60EX）：抓头吸取 5 段后持续向前喷发 1.3 秒黑墨白浪爆焰（13 段），完整执行 + 1s 无敌 + 全程霸体（3.10% = 310 伤害）
  {
    id: BZ.miehunZhishou,
    name: '灭魂之手',
    type: 'grab',
    frame: { startup: 5, active: 2, recovery: 84, hits: 5, hitInterval: 4, cancelFrom: 30, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 18 * S,
    mpCost: 60,
    superArmorTicks: 108,
    invulnerableTicks: 60,
    hit: { damageFlat: 1.8897, damageType: 'fixed', hitstopTicks: 0, hitstunTicks: 20, knockbackDistance: 0, grabTicks: 24, superArmorBreak: 80 },
    range: { reach: 125, depth: 96, z0: 0, z1: 140, offset: -30 },
    source: '重构规格 §2.2/§3.1 灭魂之手（吸取 5×1.8897 + 向前持续 1.3 秒黑墨白浪爆焰喷发 13 段，完整执行 + 1s 无敌，总 310 伤害）',
  },
  // 血气爆发（70EX，大怒气）：持续 5 秒每秒 6 次（29 段喷发 + 第 30 段终结冲击波），温和浮空不顶飞（3.70% = 370 伤害）
  {
    id: BZ.xueqiBaofa,
    name: '血气爆发',
    type: 'area',
    frame: { startup: 8, active: 2, recovery: 18, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 25 * S,
    mpCost: 80,
    area: { radius: 265, ticks: 300, hitInterval: 10, z0: 0, z1: 280 },
    hit: { damageFlat: 1.21, damageType: 'fixed', hitstopTicks: 0, hitstunTicks: 18, launchHeight: 0, knockbackDistance: 2 },
    superArmorTicks: 30,
    source: '重构规格 §2.2 血气爆发（持续 5 秒每秒 6 次：29×1.2691 温和托浮 + 8.2796 终结冲击波，总 370 伤害）',
  },
  // 浴血之怒（75 二觉）：以自身为中心全屏级超范围单段血气核爆（半径 690px，满血扣 10% 后精准 620 = 6.20%，主力爆发伤害）
  {
    id: BZ.yuxueZhinu,
    name: '浴血之怒',
    type: 'area',
    frame: { startup: 10, active: 2, recovery: 18, cancelFrom: 13, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 25 * S,
    mpCost: 100,
    area: { radius: 690, ticks: 4, hitInterval: 1, z0: 0, z1: 260, followCaster: true, hitOncePerTarget: true },
    hit: {
      damageFlat: 65.6926,
      damageType: 'fixed',
      hitstopTicks: 6,
      hitstunTicks: 28,
      launchHeight: 92,
      knockbackDistance: 80,
      knockdownTicks: 45,
      superArmorBreak: 160,
      debuffId: BZ_BUFF.bleedYuxue,
    },
    superArmorTicks: 28,
    source: '重构规格 §2.2 浴血之怒（全屏级自身中心半径 690px 单段血气核爆，主力伤害翻倍：满血扣 10% 后精准 620 伤害，出血 +15%，失血每 1% +1.5%）',
  },
  // 魔煞血陨（80 二觉）：高空召唤巨型血陨砸落前方 240px → 1.25 秒高频 12 段压制 + 三段递进陨爆（基础 3.50% = 350 伤害，蓄力 +45%）
  {
    id: BZ.moshaXueyun,
    name: '魔煞血陨',
    type: 'area',
    frame: { startup: 8, active: 2, recovery: 18, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 40 * S,
    mpCost: 150,
    range: { reach: 480, depth: 300, z0: 0, z1: 150 },
    area: { radius: 190, ticks: 75, hitInterval: 5, z0: 0, z1: 150 },
    charge: { maxTicks: 90, damageBonusPctPerTick: 0.5 },
    superArmorTicks: 100,
    hit: { damageFlat: 1.7195, damageType: 'fixed', hitstopTicks: 0, hitstunTicks: 16, knockbackDistance: 0 },
    source: '重构规格 §2.2 魔煞血陨（高空血陨砸地 12×1.7195 高频压制 + 6.1910/6.8791/8.9431，总 350 伤害，蓄力 +45%）',
  },
  // 血魔·弑天（85 二觉）：化身原版血魔巨兽向前扑咬 360px 卷带路径全 Y 轴敌人至落点 → 落地 1.5 秒 30 段全屏核爆（半径 680px，总伤 ~450 = 4.50%，蓄力 +10%）
  {
    id: BZ.xuemoShitian,
    name: '血魔·弑天',
    type: 'dash',
    frame: { startup: 4, active: 2, recovery: 96, hits: 5, hitInterval: 5, cancelFrom: 42, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 150 * S,
    mpCost: 300,
    dash: { distance: 360, frames: 28 },
    charge: { maxTicks: 90, damageBonusPctPerTick: 10 / 90 },
    superArmorTicks: 132,
    invulnerableTicks: 132,
    hit: { damageFlat: 3.4, damageType: 'fixed', hitstopTicks: 0, hitstunTicks: 22, knockbackDistance: 0, superArmorBreak: 80 },
    range: { reach: 260, depth: 320, z0: 0, z1: 220, offset: -110 },
    source: '重构规格 §2.2 血魔·弑天（血魔扑咬全 Y 轴卷怪 5×3.40 + 落地 1.5s 30 段半径 680px 全屏核爆 29×1.05 + 6.55 终结眩晕，总伤 ~450，蓄力 +10%）',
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

/** 学习等级 / SP / 一期优先级（技能面板与存档用；22 个主动 = 5 共通 + 17 职业/觉醒） */
export const BERSERKER_SKILL_META: Readonly<Record<string, { learnLv: number; maxLv: number; sp: number; priority: 'P0' | 'P1' | 'P2' }>> = {
  [BZ.uppercut]: { learnLv: 1, maxLv: 10, sp: 15, priority: 'P0' },
  [BZ.triple]: { learnLv: 5, maxLv: 20, sp: 15, priority: 'P0' },
  [BZ.silver]: { learnLv: 10, maxLv: 20, sp: 20, priority: 'P1' },
  [BZ.backstep]: { learnLv: 1, maxLv: 1, sp: 0, priority: 'P0' },
  [BZ.block]: { learnLv: 15, maxLv: 10, sp: 15, priority: 'P1' },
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
  [BZ.moyuXuesha]: { learnLv: 50, maxLv: 8, sp: 100, priority: 'P0' },
  [BZ.miehunZhishou]: { learnLv: 60, maxLv: 14, sp: 60, priority: 'P0' },
  [BZ.xueqiBaofa]: { learnLv: 70, maxLv: 8, sp: 70, priority: 'P0' },
  [BZ.yuxueZhinu]: { learnLv: 75, maxLv: 6, sp: 80, priority: 'P0' },
  [BZ.moshaXueyun]: { learnLv: 80, maxLv: 3, sp: 100, priority: 'P0' },
  [BZ.xuemoShitian]: { learnLv: 85, maxLv: 1, sp: 500, priority: 'P0' },
};

// ---------------------------------------------------------------------------
// 默认键位（重构规格 §5：鬼剑士固定 Z 上挑 / X 普攻 / C 跳跃；两页各 8 格清爽排版）
// ---------------------------------------------------------------------------

/** 构造 14 格槽位页：槽 0 = 普攻 X，槽 1..8 = 本页 8 技能，槽 9..12 = null，槽 13(Z) = 上挑 */
function slotPage(...skills: readonly (string | null)[]): SkillSlots {
  const slots: (string | null)[] = new Array<string | null>(SLOT_COUNT).fill(null);
  slots[0] = BZ.basic1;
  for (let i = 0; i < skills.length; i++) {
    if (i + 1 >= COMMAND_SLOT) throw new Error(`berserker: 快捷栏技能过多（最多 ${COMMAND_SLOT - 1} 个）`);
    slots[i + 1] = skills[i] ?? null;
  }
  slots[COMMAND_SLOT] = BZ.uppercut;
  return slots;
}

/**
 * 双页槽位（保持键名 damage / blood 兼容外部引用）：
 *   - damage（「血气页」默认）：X 普攻 / 1 崩山击 / 2 十字斩 / 3 噬魂之手 / 4 怒气爆发 / 5 血气之刃 / 6 嗜魂封魔斩 / 7 崩山裂地斩 / 8 死亡抗拒 / Z 上挑
 *   - blood（「觉醒页」）：X 普攻 / 1 三段斩 / 2 银光落刃 / 3 灭魂之手 / 4 血气爆发 / 5 浴血之怒 / 6 魔煞血陨 / 7 魔狱血刹 / 8 血魔·弑天 / Z 上挑
 */
export const BERSERKER_SLOT_PAGES: Readonly<Record<'damage' | 'blood', SkillSlots>> = {
  damage: slotPage(BZ.bengshan, BZ.shizijian, BZ.shihunZhishou, BZ.nuqi, BZ.xuejian, BZ.daxi, BZ.dabeng, BZ.siwangKangju),
  blood: slotPage(BZ.triple, BZ.silver, BZ.miehunZhishou, BZ.xueqiBaofa, BZ.yuxueZhinu, BZ.moshaXueyun, BZ.moyuXuesha, BZ.xuemoShitian),
};

/** 不在技能页但保留在注册表中的页外功能技与常驻 Buff（对标 SWORDMASTER_OFF_PAGE_SKILL_IDS） */
export const BERSERKER_OFF_PAGE_SKILL_IDS: readonly string[] = [BZ.backstep, BZ.block, BZ.baozou, BZ.xuezhiKuangbao, BZ.shixue];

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

/** 进本自动常驻的三大核心 Buff（重构规格 §1.1：暴走 / 血之狂暴 / 嗜血） */
export const BERSERKER_OPENING_BUFFS: readonly string[] = [BZ.baozou, BZ.xuezhiKuangbao, BZ.shixue];

// ---------------------------------------------------------------------------
// 角色条目（id 不改）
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
  greybox: { body: 0xd8202a, dark: 0x1f0507, accent: 0xff4d5a },
  baseStats: BERSERKER_BASE_STATS,
  skillIds: BERSERKER_SKILL_IDS,
  stub: false,
  panel70: GRADUATION_TEMPLATES.berserker,
  passiveIds: BERSERKER_PASSIVES.map((passive) => passive.id),
  notes: '数值与机制按 docs/design/70/berserker-rebalance-spec.md 实现（Boss 10,000 血 40% 定标、常驻 Buff、纯血红色系、Z 上挑 / X 普攻 / C 跳跃）。',
};

// ---------------------------------------------------------------------------
// 训练场配置：毕业模板 block + 常驻被动层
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
  /** 实体出生属性（含 block）：面板物攻 = round(680×1.18) × (1 + 2360/250) = 8373；HP 26000 / MP 8000；物暴 35%；属强 火 60 */
  stats: entityStatsFromBlock(BERSERKER_BLOCK),
} as const;
