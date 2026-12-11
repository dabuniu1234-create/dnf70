/**
 * 城镇 NPC 对话数据 · 数据表（docs/design/npc-dialogue-spec.md §2「对话选项」）。
 *
 * - NPC_DIALOGUES[id]：Space 对话框的内容 = 开场白 openingLines 2–3 句（对话框每次随机显示一句）+ 选项列表 options；
 * - 选项顺序：NPC 专属选项在前，通用三项在后（出售装备 sell → 购买装备 buy → 离开 leave）；
 * - kind = 表现层要打开的面板 / 规则层入口（trade / amplify / enchant …）；hint = 选项右侧的灰字说明（可无）；
 * - id 与 src/ui/flow-data.ts 的 TOWN_NPCS 一致（站街台词 barks 在那边）；id 永不改。
 * - 性格 / 口头禅：百度百科「赛丽亚·克鲁敏」「凯丽」「克伦特」等条目、DNF 资料站 NPC 页（S86+）；
 *   选项功能与价格为一期 ※ 设计值，逐条写在 source。
 * - 装备养成只保留增幅（用户 2026-12-08 定，docs/design/amplify-rework-spec.md §3）：「强化」kind 已删除、凯丽改为修理；
 *   「扭曲红字」已删除。
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）；不 import src/ui（依赖方向 ui → data）。
 */

/** 规格 §3 的 kind 枚举，另按 §2 表格补两项：§2.1 通用「离开」= leave、§2.2 罗莉安「附魔」= enchant（enhance / twistRed 已删） */
export const NPC_OPTION_KINDS = [
  'sell',
  'buy',
  'leave',
  'amplify',
  'assignRed',
  'enchant',
  'disassemble',
  'repair',
  'shop',
  'materials',
  'skillWindow',
  'training',
  'none',
] as const;

export type NpcOptionKind = (typeof NPC_OPTION_KINDS)[number];

export function isNpcOptionKind(value: unknown): value is NpcOptionKind {
  return (NPC_OPTION_KINDS as readonly unknown[]).includes(value);
}

/** 通用三项的 kind（所有 NPC 都有，且固定在最后） */
export const NPC_GENERIC_KINDS: readonly NpcOptionKind[] = Object.freeze(['sell', 'buy', 'leave']);

export interface NpcOption {
  readonly label: string;
  readonly kind: NpcOptionKind;
  /** 选项右侧灰字（功能 / 条件 / 价格提示） */
  readonly hint?: string;
}

export interface NpcDialogue {
  readonly id: string;
  /** 开场白（2–3 句，对话框随机取一句） */
  readonly openingLines: readonly string[];
  /** 专属在前，通用三项在后 */
  readonly options: readonly NpcOption[];
  /** 性格 / 功能来源（百度百科 S86 / 资料站；价格 ※ 设计值） */
  readonly source: string;
}

const SRC_PERSONA = '百度百科 / DNF 资料站 NPC 页（S86+，npc-dialogue-spec §1）';
const SRC_OPTIONS = '选项功能 npc-dialogue-spec §2.2，价格 ※ 设计值';

const source = (entry: string): string => `${SRC_PERSONA}：「${entry}」；${SRC_OPTIONS}`;

const option = (label: string, kind: NpcOptionKind, hint?: string): NpcOption => Object.freeze(hint === undefined ? { label, kind } : { label, kind, hint });

// ———————————————————————— 通用选项（§2.1，所有 NPC 都有） ————————————————————————

const SELL: NpcOption = option('出售装备', 'sell', '白 / 蓝 / 紫 / 粉 / SS 按品级计价');
const BUY: NpcOption = option('购买装备', 'buy', '蓝白装备商店：60 级蓝装 / 55–60 白装');
const LEAVE: NpcOption = option('离开', 'leave');
const GENERIC: readonly NpcOption[] = Object.freeze([SELL, BUY, LEAVE]);

const dialogue = (id: string, openingLines: readonly string[], special: readonly NpcOption[], entry: string): NpcDialogue =>
  Object.freeze({ id, openingLines: Object.freeze(openingLines), options: Object.freeze([...special, ...GENERIC]), source: source(entry) });

// ———————————————————————— 8 位 NPC（顺序 = TOWN_NPCS） ————————————————————————

export const NPC_DIALOGUE_LIST: readonly NpcDialogue[] = Object.freeze([
  // 赛丽亚：房间管理员，温柔 —— 修理装备（缺失耐久 × 10）· 购买消耗品（HP/MP 药水 ※，一期只做数据 + 背包显示）
  dialogue(
    'selia',
    ['欢迎回来，冒险家。一路辛苦了。', '累了就在这里歇一会儿吧，我随时都在。', '装备要是磨损了，拿来我帮你看看？'],
    [
      option('修理装备', 'repair', '耐久回满，金币 = 缺失耐久 × 10'),
      option('购买消耗品', 'shop', 'HP / MP 药水 ※；一期只做数据 + 背包显示，战斗中使用留 TODO'),
    ],
    '赛丽亚·克鲁敏',
  ),
  // 凯丽：火爆的装备商人 —— 修理装备（收费，与赛丽亚同口径）+ 通用出售 / 购买；「装备强化」已按用户 2026-12-08 决定删除（规则层 enhance.ts 保留、不接面板）
  dialogue(
    'kiri',
    ['装备磨损了？拿来！别磨蹭！', '修理？包在我身上！我可是最专业的！', '金币不够就先卖两件装备，别哭鼻子！'],
    [option('修理装备', 'repair', '耐久回满，金币 = 缺失耐久 × 10')],
    '凯丽',
  ),
  // 克伦特：增幅商人，阴柔 —— 装备增幅 · 赋予红字（amplify.ts；扭曲红字按用户 2026-12-08 决定删除）
  dialogue(
    'krent',
    ['增幅便宜啦～异次元的力量，想要吗？', '红字装备？拿来吧。没有红字的话，我也可以帮你赋予哦。', '矛盾的结晶体，带了吗？'],
    [
      option('装备增幅', 'amplify', '成功率固定 50%；冲 +7 及以下失败不掉级，+8 起只降 1 级、永不破碎；可自动增幅到 +N，期望材料如实显示'),
      option('赋予红字', 'assignRed', '55 级以上紫色 / 粉色装备，金币 20 万 + 矛盾的结晶体 ×2'),
    ],
    '克伦特',
  ),
  // 林纳斯：传奇铁匠，豪爽 —— 分解装备（无色小晶块）· 修理（免费，限武器）
  dialogue(
    'linus',
    ['哈哈！好钢要配好汉，铁匠铺永远欢迎你！', '武器钝了？拿来！磨刀不收你钱。', '这把剑，有点意思。不要的装备也拿来，我帮你拆了。'],
    [
      option('分解装备', 'disassemble', '→ 无色小晶块：白 10 / 蓝 30 / 紫 80 / 粉 200 / SS 500'),
      option('修理武器', 'repair', '免费，仅限武器'),
    ],
    '林纳斯',
  ),
  // G.S.D：鬼剑导师，沉稳 —— 技能咨询（技能窗口 K）· 修炼场（直接进训练场）
  dialogue(
    'gsd',
    ['剑意，需千锤百炼。', '你的剑，还不够静。波动之道，欲速则不达。', '来，出剑吧。想清楚了再拔剑。'],
    [
      option('技能咨询', 'skillWindow', '打开技能窗口（K）'),
      option('修炼场', 'training', '直接进入修炼道场'),
    ],
    'G.S.D',
  ),
  // 罗莉安：魔法饰品商，傲娇 —— 附魔（卡片 → 装备，enchant.ts）· 购买附魔卡片（低级卡 ※）
  dialogue(
    'lorien',
    ['附魔卷轴，要吗？别乱碰我的药剂！', '秘银饰品，可不多哦。哼，眼光不错嘛。'],
    [
      option('附魔', 'enchant', '卡片 → 装备：选卡片、选装备、确认'),
      option('购买附魔卡片', 'shop', '低级附魔卡片 ※'),
    ],
    '罗莉安',
  ),
  // 达芙妮：徽章时装商，活泼 —— 一期无（占位「徽章系统即将开放」）
  dialogue(
    'daphne',
    ['徽章镶嵌，闪亮登场！时装打孔，专业！', '今日徽章，八折哦～漂亮才会赢！'],
    [option('徽章镶嵌 / 时装打孔', 'none', '徽章系统即将开放')],
    '达芙妮',
  ),
  // 格兰迪斯：杂货商，精明 —— 购买材料 · 出售材料（材料商店，※ 价格）
  dialogue(
    'grandis',
    ['什么我都收，什么我都卖。吃亏是福，买吧。', '分解机？在后面。无色小晶块，低价出！'],
    [
      option('购买材料', 'materials', '无色小晶块 / 炉岩碳 / 矛盾的结晶体 ※'),
      option('出售材料', 'materials', '什么我都收'),
    ],
    '格兰迪斯',
  ),
]);

const BY_ID: ReadonlyMap<string, NpcDialogue> = new Map(NPC_DIALOGUE_LIST.map((entry) => [entry.id, entry] as const));

/** id → 对话（键顺序 = TOWN_NPCS） */
export const NPC_DIALOGUES: Readonly<Record<string, NpcDialogue>> = Object.freeze(Object.fromEntries(BY_ID));

export function getNpcDialogue(id: string): NpcDialogue | undefined {
  return BY_ID.get(id);
}

export function isNpcDialogueId(id: unknown): id is string {
  return typeof id === 'string' && BY_ID.has(id);
}
