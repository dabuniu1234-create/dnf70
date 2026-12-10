/**
 * 异常状态 buff 表 · 数据表（灼烧 / 冰冻 / 减速 / 流血 / 中毒）。
 *
 * id 固定为 ail_<status>，与 src/sim/dungeon/status.ts 的 STATUS_BUFF_IDS 对应。
 * 原版无公开数值：时长 / 跳伤均为 ※ 设计值（按训练场面板 HP 18000 校准）。
 * 持续伤害为固定值；TODO：按来源面板攻击缩放（combat-core 的 dot 目前为定值）。
 */

import type { BuffDef } from '../../sim/core/buffs';

export const STATUS_BUFFS: readonly BuffDef[] = [
  {
    id: 'ail_burn',
    name: '灼烧',
    durationTicks: 180,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 30,
    dotDamage: 400,
    source: '※ 设计值：3s 内 6 跳',
  },
  {
    id: 'ail_freeze',
    name: '冰冻',
    durationTicks: 90,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true },
    source: '※ 设计值：1.5s 不能行动；Boss 抗性 0.8',
  },
  {
    id: 'ail_slow',
    name: '减速',
    durationTicks: 300,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: -50 },
    source: '※ 设计值：5s 移速 −50%',
  },
  {
    id: 'ail_bleed',
    name: '流血',
    durationTicks: 300,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 30,
    dotDamage: 350,
    source: '※ 设计值：5s 内 10 跳（幽灵列车「出血极疼」）',
  },
  {
    id: 'ail_poison',
    name: '中毒',
    durationTicks: 480,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: -10 },
    dotIntervalTicks: 40,
    dotDamage: 220,
    source: '※ 设计值：8s 内 12 跳（共 2640 ≈ 15% 训练场 HP）+ 轻微减速；食灵者吐息必中中毒，战斗拉长后按新口径下调（原 350/跳）',
  },
];
