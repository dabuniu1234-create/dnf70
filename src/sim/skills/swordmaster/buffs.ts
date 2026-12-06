/**
 * 剑魂专属 buff / debuff 表（纯规则层；BuffDef 的运行时在 src/sim/core/buffs.ts）。
 *
 * 注册方式：src/data/buffs.ts 的 BUFFS 以 `...SWORDMASTER_BUFFS` 并入，CombatWorld 用 BUFF_REGISTRY 解析。
 * 破极兵刃（sm_poji）/ 出血（sm_bleed）/ 流心霸体（sm_liuxin_armor）三条已存在于 src/data/buffs.ts，这里不重复定义。
 */

import type { BuffDef } from '../../core/buffs';
import { S, SM } from './common';

/**
 * 刀魂之卡赞：阵内力量 / 智力 +150。一期把「阵内」简化为施放者自身获得 buff（引擎暂无区域 buff）。
 * 力量 / 智力不是 BuffEffects 的字段，由 rules.ts 结算时把 +150 加进攻击者面板的 buff 层（str / int）。
 */
export const KAZAN_STRENGTH = 150;

/** 流心姿态持续时间（※ 5s，原版为持续姿态，待确认） */
export const LIUXIN_STANCE_TICKS = 5 * S;

/** 斩铁式：每层减防（LV13） */
export const ZHANTIE_DEFENSE_SHRED_PER_STACK = 3377;
/** 斩铁式：持续时间 10s */
export const ZHANTIE_DURATION_TICKS = 10 * S;
/** 斩铁式：最大层数 */
export const ZHANTIE_MAX_STACKS = 10;

/** 流心：狂：流心系攻击 +%（LV19） */
export const LX_KUANG_DAMAGE_PCT = 31;
/** 流心：狂：暴击 +%（LV19） */
export const LX_KUANG_CRIT_ADD = 9.8;

/** 眩晕时长（tick） */
export const STUN_TICKS = 3 * S;
export const STUN_LONG_TICKS = Math.round(4.4 * S);

/** 感电：持续时间 2s、每次跳伤 1107（※ 每 0.5s 跳一次，共 4 跳） */
export const ELECTROCUTED_TICKS = 2 * S;
export const ELECTROCUTED_DAMAGE = 1107;

/** 格挡：减伤 90%，判定窗 ※ 0.5s */
export const BLOCK_TICKS = Math.round(0.5 * S);
export const BLOCK_DAMAGE_REDUCTION_PCT = 90;

export const SWORDMASTER_BUFFS: readonly BuffDef[] = [
  {
    id: SM.liuxinStance,
    name: '流心（姿态）',
    durationTicks: LIUXIN_STANCE_TICKS,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: 'S01 流心 姿态：流心系技能 100% 威力（※ 持续 5s，待确认）',
  },
  {
    id: SM.lxKuang,
    name: '流心：狂',
    durationTicks: 30 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: LX_KUANG_DAMAGE_PCT, critAdd: LX_KUANG_CRIT_ADD },
    source: 'S01 流心：狂 LV19 流心系攻击 +31% / 暴击 +9.8% / 持续 30s（只对流心系生效，见 rules.ts）',
  },
  {
    id: SM.zhantie,
    name: '斩铁式（减防）',
    durationTicks: ZHANTIE_DURATION_TICKS,
    maxStacks: ZHANTIE_MAX_STACKS,
    stackMode: 'stack',
    effects: {},
    source: 'S01/S04 极·鬼剑术（斩铁式）LV13 暴击时减防 3377 / 10s / 叠 10 次（减防由 rules.ts 伤害函数结算）',
  },
  {
    id: SM.stun,
    name: '眩晕',
    durationTicks: STUN_TICKS,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true },
    source: 'S01 钝器 流心：刺 眩晕 85% Lv91 3s（※ 引擎无概率，按 100%）',
  },
  {
    id: SM.stunLong,
    name: '眩晕（斩龙击）',
    durationTicks: STUN_LONG_TICKS,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true },
    source: 'S01 破军斩龙击 眩晕 4.4s Lv84 100%',
  },
  {
    id: SM.electrocuted,
    name: '感电',
    durationTicks: ELECTROCUTED_TICKS,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: Math.round(0.5 * S),
    dotDamage: ELECTROCUTED_DAMAGE,
    source: 'S01 光剑 感电 1107 / 100% / 2s（※ 原版为受击附加伤害，这里简化为 0.5s 跳伤）',
  },
  {
    id: SM.kazan,
    name: '刀魂之卡赞',
    durationTicks: 20 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: 'S01 刀魂之卡赞（文档 cb_kazan）※ 阵内力量 / 智力 +150 / 持续 20s（※ 阵内简化为自身；力量加成由 rules.ts 进面板 str / int）',
  },
  {
    id: SM.block,
    name: '格挡',
    durationTicks: BLOCK_TICKS,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { defensePct: BLOCK_DAMAGE_REDUCTION_PCT },
    source: '常识 格挡成功减伤 90%（※ 引擎无格挡判定，简化为 0.5s 减伤窗）',
  },
  {
    id: SM.quickhand,
    name: '疾影手',
    durationTicks: 5 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: 10, critAdd: 10 },
    source: 'S01 疾影手 切换不同种类武器 5s Buff：攻击 +10%（无视有效）/ 暴击率 +10%',
  },
];
