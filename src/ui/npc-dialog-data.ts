/**
 * NPC 对话系统 · 纯数据层（docs/design/npc-dialogue-spec.md §2；接口见 docs/api/ui.md §12）。
 *
 * 把「对话选项 kind」翻译成表现层动作，并把规则层 / 数据表整理成对话框各面板直接渲染的列表：
 * - NPC_ACTION_FOR_KIND：规格 §3 的每个 kind 都有处理器（NpcDialogScreen 的 dispatch 按 NpcAction 穷举）；
 * - listXxx(bag)：出售 / 分解只列背包装备（身上穿着的不能卖 / 拆，与 trade.ts 一致）；增幅 / 红字 / 附魔
 *   连身上穿着的一起列（EquipmentBag.amplify 等按 uid 找，背包与装备栏都能操作），筛选条件与规则层的 preview / canXxx 一致；
 * - repairPolicyFor：林纳斯修理背包与身上装备，武器免费。
 * - applyTradeResult：trade.ts 的四个操作是纯函数（返回新 bag / wallet），这里把结果写回 EquipmentBag.state；
 * - 文案（结果飘字 / 失败原因）只做排版，数值全部来自规则层（成功率 / 费用 / 产出表）。
 *
 * 本文件是纯 TS：不碰 DOM、不 import phaser，可在 vitest（node）里直接测（npc-dialog-data.test.ts）。
 */

import { EQUIPMENT_REGISTRY, SHOP_LOW_EQUIPMENT } from '../data/equipment';
import type { NpcDialogue, NpcOptionKind } from '../data/npcs';
import type { Rng } from '../sim/rng';
import {
  AMPLIFY_KEEP_TARGET_MAX,
  AMPLIFY_MAX,
  AMPLIFY_PDEF_PER_LEVEL,
  AMPLIFY_SUCCESS_RATE,
  ASSIGN_RED_COST,
  ENCHANTABLE_SLOTS,
  ENHANCE_MAX,
  ENHANCE_SUCCESS_RATE,
  EQUIP_SLOTS,
  MATERIAL_MAODUN,
  MAX_DURABILITY,
  RED_STAT_LABELS,
  SLOT_LABELS,
  amplifyCost,
  amplifyIgnoreAtk,
  amplifyRedValue,
  buyPrice,
  canEnchant,
  canHaveRedStat,
  disassembleYield,
  enhanceCost,
  previewAmplify,
  repairCost,
  sellPrice,
  type AmplifyResult,
  type EnchantDef,
  type ItemDef,
  type ItemInstance,
  type RedStat,
  type RepairOptions,
  type SlotFamily,
  type TradeBag,
  type Wallet,
} from '../sim/equipment';
import { EquipmentBag } from '../sim/equipment';
import {
  AMPLIFY_HIGH_MAX,
  AMPLIFY_HIGH_STEP,
  AMPLIFY_LOW_MAX,
  AMPLIFY_LOW_STEP,
  AMPLIFY_MID_MAX,
  AMPLIFY_MID_STEP,
  AMPLIFY_TOP_STEP,
  amplifyDamageMultiplier,
} from '../sim/stats/amplify-bonus';
import { ELEMENT_LABELS, describeLayer, itemViewOf, type ItemView } from './inventory-data';

// ---------------------------------------------------------------------------
// 选项 kind → 动作
// ---------------------------------------------------------------------------

/** 对话框能执行的全部动作（NpcDialogScreen 的 dispatch 以它为键穷举，TypeScript 守护完整性） */
export const NPC_ACTIONS = [
  'close',
  'sell',
  'buy',
  'amplify',
  'assignRed',
  'disassemble',
  'repair',
  'enchant',
  'shop',
  'placeholder-materials',
  'show-hint',
  'open-skill-window',
  'enter-training',
] as const;

export type NpcAction = (typeof NPC_ACTIONS)[number];

/** 规格 §3 的每个 kind → 动作（leave = 关闭；shop / materials 一期占位；none = 显示 hint；强化 / 扭曲红字已删） */
export const NPC_ACTION_FOR_KIND: Readonly<Record<NpcOptionKind, NpcAction>> = Object.freeze({
  sell: 'sell',
  buy: 'buy',
  leave: 'close',
  amplify: 'amplify',
  assignRed: 'assignRed',
  enchant: 'enchant',
  disassemble: 'disassemble',
  repair: 'repair',
  shop: 'shop',
  materials: 'placeholder-materials',
  skillWindow: 'open-skill-window',
  training: 'enter-training',
  none: 'show-hint',
});

export interface NpcActionDef {
  /** 面板标题 */
  readonly title: string;
  /** 面板说明（一行） */
  readonly note: string;
  /** 一期占位文案（placeholder-* 才有） */
  readonly placeholder?: string;
}

/** 每个动作的面板标题 / 说明（文案；数值来自规则层表） */
export const NPC_ACTION_DEFS: Readonly<Record<NpcAction, NpcActionDef>> = Object.freeze({
  close: { title: '离开', note: '关闭对话框。' },
  sell: { title: '出售装备', note: '选中背包装备查看售价（品级基础价 × 等级系数）；确认后金币 +售价、物品从背包移除。身上穿着的装备请先脱下。' },
  buy: { title: '购买装备', note: '蓝白装备商店：60 级蓝装 / 55–60 白装，按部位分组；买价 = 售价 × 4，购买后放入背包。' },
  amplify: {
    title: '装备增幅',
    note: `克伦特：只有红字装备可以增幅（无视防御攻击力与强化同表）。成功率固定 ${AMPLIFY_SUCCESS_RATE}%，冲 +7 及以下失败不掉级，冲 +8 起失败只降 1 级（最低跌回 +6），永不破碎、永不归 0；武器增幅提升伤害（+1~+${AMPLIFY_LOW_MAX} 每级 ×${AMPLIFY_LOW_STEP}，+${AMPLIFY_LOW_MAX + 1}~+${AMPLIFY_MID_MAX} 每级 ×${AMPLIFY_MID_STEP.toFixed(2)}，+${AMPLIFY_MID_MAX + 1}~+${AMPLIFY_HIGH_MAX} 每级 ×${AMPLIFY_HIGH_STEP}，+${AMPLIFY_HIGH_MAX + 1}~+${AMPLIFY_MAX} 每级 ×${AMPLIFY_TOP_STEP.toFixed(2)}），其他部位只加防御；材料与金币先扣，失败不退。`,
  },
  assignRed: {
    title: '赋予红字',
    note: `克伦特：粉色及以上品级装备（神器 / 史诗，不限等级）可赋予异次元气息（已强化的不行）；费用 金币 ${ASSIGN_RED_COST.gold.toLocaleString('zh-CN')} + 矛盾的结晶体 ×${ASSIGN_RED_COST.maodun}。赋予后只能增幅，不能强化。`,
  },
  disassemble: { title: '分解装备', note: '林纳斯：分解背包装备获得无色小晶块（白 10 / 蓝 30 / 紫 80 / 粉 200 / SS 500）；身上穿着的装备请先脱下。' },
  repair: { title: '修理装备', note: '' },
  enchant: { title: '附魔', note: '罗莉安：先选装备，再选卡片；每个部位最多 1 条附魔，新附魔覆盖旧附魔；属性攻击只能附在武器上。' },
  shop: { title: '专卖商城', note: '' },
  'placeholder-materials': { title: '材料商店', note: '', placeholder: '材料商店即将开放（无色小晶块 / 炉岩碳 / 矛盾的结晶体 ※ 价格未定）' },
  'show-hint': { title: '', note: '' },
  'open-skill-window': { title: '技能咨询', note: '打开技能窗口（K）。' },
  'enter-training': { title: '修炼场', note: '直接进入修炼道场。' },
});

/** 对话框每次打开随机一句开场白（不与上一句重复） */
export function pickOpeningLine(dialogue: NpcDialogue, rng: Rng, previous?: string): string {
  const lines = dialogue.openingLines;
  const pool = previous && lines.length > 1 ? lines.filter((line) => line !== previous) : lines;
  return pool.length > 0 ? rng.pick(pool) : '';
}

// ---------------------------------------------------------------------------
// 物品列表
// ---------------------------------------------------------------------------

/** 面板里的一行：实例 + 模板 + 排版视图；equipped = 身上穿着（装备栏） */
export interface NpcItemEntry {
  readonly instance: ItemInstance;
  readonly def: ItemDef;
  readonly view: ItemView;
  readonly equipped: boolean;
}

type ItemFilter = (instance: ItemInstance, def: ItemDef) => boolean;

const isEquipment = (def: ItemDef): boolean => def.category === 'equipment';

function entriesOf(bag: EquipmentBag, filter: ItemFilter, includeEquipped: boolean): NpcItemEntry[] {
  const out: NpcItemEntry[] = [];
  for (const instance of bag.list()) {
    const def = EQUIPMENT_REGISTRY.items.get(instance.itemId);
    if (def && filter(instance, def)) out.push({ instance, def, view: itemViewOf(instance), equipped: false });
  }
  if (includeEquipped) {
    for (const slot of EQUIP_SLOTS) {
      const instance = bag.loadout[slot];
      if (!instance) continue;
      const def = EQUIPMENT_REGISTRY.items.get(instance.itemId);
      if (def && filter(instance, def)) out.push({ instance, def, view: itemViewOf(instance), equipped: true });
    }
  }
  return out;
}

/** 出售：背包里的装备（材料 / 身上穿着的不列，trade.ts sellItem 也会拒绝） */
export function listSellable(bag: EquipmentBag): NpcItemEntry[] {
  return entriesOf(bag, (_instance, def) => isEquipment(def), false);
}

/** 分解：同出售，只列背包装备 */
export function listDisassemblable(bag: EquipmentBag): NpcItemEntry[] {
  return entriesOf(bag, (_instance, def) => isEquipment(def), false);
}

/** 增幅（克伦特）：只有红字装备、未到上限（AMPLIFY_MAX） */
export function listAmplifiable(bag: EquipmentBag): NpcItemEntry[] {
  return entriesOf(bag, (instance, def) => isEquipment(def) && !!instance.redStat && instance.amplify < AMPLIFY_MAX, true);
}

/** 赋予红字：可带红字（粉以上品级，不限等级）、未强化、还没有红字 */
export function listAssignRed(bag: EquipmentBag): NpcItemEntry[] {
  return entriesOf(bag, (instance, def) => canHaveRedStat(def) && instance.enhance === 0 && !instance.redStat, true);
}

/** 附魔：可附魔部位（ENCHANTABLE_SLOTS，魔法石 / 称号不行）的装备；给了卡片就只列这张卡能附的（canEnchant） */
export function listEnchantable(bag: EquipmentBag, card?: EnchantDef): NpcItemEntry[] {
  return entriesOf(
    bag,
    (instance, def) => isEquipment(def) && def.slot !== undefined && ENCHANTABLE_SLOTS.includes(def.slot) && (!card || canEnchant(instance, def, card).ok),
    true,
  );
}

/** 当前有装备可以附的卡片（没有可附装备的卡片不列，避免选了卡才发现无用武之地） */
export function listApplicableCards(bag: EquipmentBag, cards: readonly EnchantDef[] = [...EQUIPMENT_REGISTRY.enchants.values()]): EnchantDef[] {
  return cards.filter((card) => listEnchantable(bag, card).length > 0);
}

// ---------------------------------------------------------------------------
// 商店 / 附魔卡片分组
// ---------------------------------------------------------------------------

export interface ShopGroup {
  readonly slot: SlotFamily;
  readonly label: string;
  readonly items: readonly ItemDef[];
}

export function shopCategory(slot: SlotFamily | undefined) {
  switch (slot) {
    case 'weapon': return '武器';
    case 'top': case 'shoulder': case 'bottom': case 'belt': case 'shoes': return '防具';
    case 'necklace': case 'bracelet': case 'ring': return '首饰';
    default: return '特殊';
  }
}

/** 蓝白装备商店按部位分组（顺序 = SHOP_LOW_EQUIPMENT 的陈列顺序：武器 → 防具 → 首饰 → …） */
export function groupShopEquipment(defs: readonly ItemDef[] = SHOP_LOW_EQUIPMENT): ShopGroup[] {
  const groups = new Map<SlotFamily, ItemDef[]>();
  for (const def of defs) {
    if (!def.slot) continue;
    const list = groups.get(def.slot) ?? [];
    list.push(def);
    groups.set(def.slot, list);
  }
  return [...groups.entries()].map(([slot, items]) => ({ slot, label: SLOT_LABELS[slot], items }));
}

export interface EnchantGroup {
  /** 分组键 = 卡片适用部位（上衣 / 下装 这类多部位卡片归一组） */
  readonly key: string;
  readonly label: string;
  readonly cards: readonly EnchantDef[];
}

/** 附魔卡片按适用部位分组（按 ENCHANTABLE_SLOTS 顺序：武器 → 上衣 / 下装 → 头肩 / 腰带 / 鞋 → 首饰 → 辅助） */
export function groupEnchants(cards: readonly EnchantDef[] = [...EQUIPMENT_REGISTRY.enchants.values()]): EnchantGroup[] {
  const groups = new Map<string, EnchantDef[]>();
  for (const card of cards) {
    const key = card.slots.join('+');
    const list = groups.get(key) ?? [];
    list.push(card);
    groups.set(key, list);
  }
  return [...groups.entries()].map(([key, list]) => ({ key, label: list[0]!.slots.map((slot) => SLOT_LABELS[slot]).join(' / '), cards: list }));
}

/** 卡片一行说明：属性文字 / 属性攻击 */
export function describeEnchant(card: EnchantDef): string[] {
  const lines = describeLayer(card.layer);
  if (card.elementAttack) lines.push(`${ELEMENT_LABELS[card.elementAttack]}属性攻击`);
  return lines;
}

/** 购买到背包的新实例 uid（与 EquipmentBag 自己的 `bag_<角色>_N` 序列不冲突） */
let shopSeq = 0;
export function nextShopUid(characterId: string): string {
  shopSeq += 1;
  return `shop_${characterId}_${shopSeq}`;
}

// ---------------------------------------------------------------------------
// 装备修理
// ---------------------------------------------------------------------------

export interface RepairPolicy {
  readonly options: RepairOptions;
  readonly title: string;
  readonly note: string;
}

export function repairPolicyFor(npcId: string): RepairPolicy {
  const freeWeapons = npcId === 'linus';
  return {
    options: freeWeapons ? { freeWeapons } : {},
    title: '修理装备',
    note: freeWeapons ? '武器免费，其他装备每点耐久 10 金币' : '每点耐久 10 金币',
  };
}

export function listRepairEquipment(bag: EquipmentBag): NpcItemEntry[] {
  return entriesOf(bag, (_, def) => isEquipment(def), true)
    .sort((a, b) => Number(b.equipped) - Number(a.equipped));
}

export interface RepairPreview {
  readonly count: number;
  readonly cost: number;
  readonly items: readonly NpcItemEntry[];
}

/** 一键修理预览：要修的装备与费用（与 trade.ts repairAll 的筛选 / 计费口径一致，免费策略费用 0） */
export function previewRepair(bag: EquipmentBag, policy: RepairPolicy): RepairPreview {
  const options = policy.options;
  const items = entriesOf(
    bag,
    (instance, def) => isEquipment(def) && instance.durability < MAX_DURABILITY && (!options.uids || options.uids.has(instance.uid)) && (!options.slots || (def.slot !== undefined && options.slots.includes(def.slot))),
    true,
  );
  const cost = items.reduce((sum, entry) => sum + repairCost(entry.instance, entry.def, options), 0);
  return { count: items.length, cost, items };
}

// ---------------------------------------------------------------------------
// 交易写回
// ---------------------------------------------------------------------------

/** trade.ts 四个操作成功时的返回（bag / wallet 原样带回） */
export interface TradeOutcome {
  readonly bag: TradeBag;
  readonly wallet: Wallet;
}

/**
 * 把 trade.ts 的结果写回 EquipmentBag（纯函数不改进参，页面必须写回才生效）。
 * items 换成新数组（EquipmentBag.list() 直接返回 state.items）；loadout 换引用会让 loadoutResult() 缓存失效重算。
 */
export function applyTradeResult(bag: EquipmentBag, result: TradeOutcome): void {
  bag.state.items = [...result.bag.items];
  bag.state.loadout = result.bag.loadout;
  bag.state.gold = result.wallet.gold;
  bag.state.materials = { ...result.wallet.materials };
}

// ---------------------------------------------------------------------------
// 面板文案（数值全部来自规则层）
// ---------------------------------------------------------------------------

export type OutcomeTone = 'good' | 'bad' | 'neutral';

export interface OutcomeText {
  readonly text: string;
  readonly tone: OutcomeTone;
}

/** 增幅失败规则文案（用户 2026-12-11 定：冲 +7 及以下失败不掉级，冲 +8 起只降 1 级、永不破碎 / 归 0）。调用方自己加主语「失败」，这里不以「失败」开头 */
export function amplifyFailureText(target: number): string {
  if (target <= AMPLIFY_KEEP_TARGET_MAX) return '不掉级（冲 +7 及以下）';
  return '只降 1 级（最低跌回 +6，永不破碎 / 归 0）';
}

/** 增幅炉结果 → 飘字（成功「增幅成功！+N」/ 失败不掉级「增幅失败…+N 不变」/ 失败降级「增幅失败…−1」/ 被拒绝显示原因） */
export function amplifyOutcomeText(result: AmplifyResult): OutcomeText {
  switch (result.outcome) {
    case 'success':
      return { text: `增幅成功！+${result.preview.target}`, tone: 'good' };
    case 'keep':
      return { text: `增幅失败…+${result.instance.amplify} 不变`, tone: 'bad' };
    case 'drop': {
      const before = result.preview.target - 1;
      const after = result.instance.amplify;
      return { text: after < before ? `增幅失败…−${before - after}` : `增幅失败…+${after} 不变`, tone: 'bad' };
    }
    default:
      return { text: result.preview.reason ?? '无法增幅', tone: 'neutral' };
  }
}

// ---------------------------------------------------------------------------
// 增幅炉（克伦特，amplify-rework-spec §3）：费用 / 期望材料 / 效果预览
// ---------------------------------------------------------------------------

/** 炉口升温时长（点增幅后光效亮起，期间按钮禁用；2026-12-11 用户要求：自动强化 / 增幅的速度与间隔缩短为原来的 1/3） */
export const FURNACE_HEAT_MS = 400;
/** 结果揭示（金光爆发 / 炉火熄灭）时长（2026-12-11 用户要求：自动强化 / 增幅的速度与间隔缩短为原来的 1/3） */
export const FURNACE_REVEAL_MS = 370;
/** 自动增幅每步间隔（2026-12-11 用户要求：自动强化 / 增幅的速度与间隔缩短为原来的 1/3） */
export const AUTO_AMPLIFY_INTERVAL_MS = 470;
/** 自动增幅可选目标（+5 / +8 / +10 / +12 / +15 / +20 / +25；+20 / +25 为 2026-12-11 用户追加） */
export const AUTO_AMPLIFY_TARGETS = [5, 8, 10, 12, 15, 20, 25] as const;
export type AutoAmplifyTarget = (typeof AUTO_AMPLIFY_TARGETS)[number];

/** 强化读条时长（2026-12-11 用户要求：自动强化 / 增幅的速度与间隔缩短为原来的 1/3） */
export const ENHANCE_HEAT_MS = 320;
/** 强化结果揭示时长（2026-12-11 用户要求：自动强化 / 增幅的速度与间隔缩短为原来的 1/3） */
export const ENHANCE_REVEAL_MS = 300;
/** 自动强化的可选目标与每步间隔（与自动增幅同一套 +5 / +8 / +10 / +12 / +15 / +20 / +25，+20 / +25 为 2026-12-11 用户追加；2026-12-11 用户要求：自动强化 / 增幅的速度与间隔缩短为原来的 1/3） */
export const AUTO_ENHANCE_TARGETS = [5, 8, 10, 12, 15, 20, 25] as const;
export type AutoEnhanceTarget = (typeof AUTO_ENHANCE_TARGETS)[number];
export const AUTO_ENHANCE_INTERVAL_MS = 470;

/** 自动间隔时长格式化（秒）：不到 1 秒保留两位小数（如 470ms → 0.47），避免出现「0 秒」 */
export function formatIntervalSeconds(ms: number): string {
  const seconds = ms / 1000;
  return ms < 1000 ? seconds.toFixed(2) : String(seconds);
}

/** 期望材料面板共用的失败规则说明（强化 / 增幅同口径） */
export const PLAN_RULE_SUMMARY = '冲 +7 以内失败不掉级，+8 起失败降 1 级要回爬';

/** 期望材料面板标题（强化 / 增幅共用） */
export function planTitleText(target: number, ratePercent: number): string {
  return `到 +${target} 期望材料（成功率 ${ratePercent}%：每级至少 ${expectedAttemptsPerLevel(ratePercent).toFixed(2)} 次，${PLAN_RULE_SUMMARY}）`;
}

/** 期望材料面板步数说明行（强化 / 增幅共用） */
export function planStepsNote(stepCount: number): string {
  return `共 ${stepCount} 级（+7 以内不掉级，+8 起含失败降级回爬）`;
}

/** 每级期望尝试次数（几何分布，不含失败降级后的回爬）= 1 / 成功率 */
export function expectedAttemptsPerLevel(ratePercent: number = AMPLIFY_SUCCESS_RATE): number {
  return 1 / (ratePercent / 100);
}

/**
 * 从 +level 冲到 +(level+1) 的期望尝试次数（用户 2026-12-11 定，amplify-rework-spec §3「到 +N 期望材料」如实显示）：
 * - level ≤ 6（目标 ≤ 7，即 +0~+6 冲 +1~+7）：失败不掉级，期望 = 1/p（50% 下均为 2 次）；
 * - level ≥ 7（目标 ≥ 8，即 +7~+(AMPLIFY_MAX-1) 冲 +8~+AMPLIFY_MAX）：失败降 1 级需回爬，按随机游走 e_7 = 1/p + ((1-p)/p)·(1/p)，
 *   之后 e_k = 1/p + ((1-p)/p)·e_{k-1}（50% 下 e_7 = 4，e_8 = 6，…，e_14 = 18，…，e_24 = 38）；level 上限夹到 AMPLIFY_MAX - 1（24，对应 +25）。
 */
export function expectedAttemptsForLevel(level: number, ratePercent: number = AMPLIFY_SUCCESS_RATE): number {
  const p = ratePercent / 100;
  const base = 1 / p;
  const clamped = Math.max(0, Math.min(AMPLIFY_MAX - 1, Math.floor(level)));
  const keepMaxLevel = AMPLIFY_KEEP_TARGET_MAX - 1;
  if (clamped <= keepMaxLevel) return base;
  const climb = (1 - p) / p;
  let expected = base;
  for (let k = keepMaxLevel + 1; k <= clamped; k++) expected = base + climb * expected;
  return expected;
}

/** 期望值的大数排版：< 1 万带千分位；万 / 亿 / 兆 */
export function formatApprox(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value < 10_000) return Math.round(value).toLocaleString('zh-CN');
  if (value < 1e8) return `${(value / 1e4).toFixed(1)}万`;
  if (value < 1e12) return `${(value / 1e8).toFixed(2)}亿`;
  return `${(value / 1e12).toFixed(2)}兆`;
}

export interface AmplifyPlanStep {
  readonly target: number;
  readonly maodun: number;
  readonly gold: number;
  readonly expectedAttempts: number;
}

export interface AmplifyPlan {
  readonly from: number;
  readonly to: number;
  readonly steps: readonly AmplifyPlanStep[];
  readonly expectedAttempts: number;
  readonly expectedMaodun: number;
  readonly expectedGold: number;
}

/**
 * 「到 +N 期望材料」：每级的期望尝试次数按 expectedAttemptsForLevel 算（冲 +7 及以下失败不掉级为 1/p，冲 +8 起按含回爬的随机游走），
 * 再乘该级费用（amplifyCost 随目标等级递增）；from ≥ to 或已到上限 = 空。
 */
export function amplifyPlan(def: ItemDef, from: number, to: number): AmplifyPlan {
  const steps: AmplifyPlanStep[] = [];
  let expectedAttempts = 0;
  let expectedMaodun = 0;
  let expectedGold = 0;
  for (let target = Math.max(1, from + 1); target <= Math.min(to, AMPLIFY_MAX); target++) {
    const cost = amplifyCost(def, target);
    const attempts = expectedAttemptsForLevel(target - 1);
    steps.push({ target, maodun: cost.maodun, gold: cost.gold, expectedAttempts: attempts });
    expectedAttempts += attempts;
    expectedMaodun += attempts * cost.maodun;
    expectedGold += attempts * cost.gold;
  }
  return { from, to, steps, expectedAttempts, expectedMaodun, expectedGold };
}

export interface EnhancePlanStep {
  readonly target: number;
  readonly luyan: number;
  readonly gold: number;
  readonly expectedAttempts: number;
}

export interface EnhancePlan {
  readonly from: number;
  readonly to: number;
  readonly steps: readonly EnhancePlanStep[];
  readonly expectedAttempts: number;
  readonly expectedLuyan: number;
  readonly expectedGold: number;
}

/** 「自动强化到 +N」的期望材料：每级期望次数用强化成功率（ENHANCE_SUCCESS_RATE）按 expectedAttemptsForLevel 算（冲 +7 及以下不掉级，+8 起随机游走回爬），再乘该级费用（enhanceCost）；from ≥ to 或已到上限 = 空 */
export function enhancePlan(def: ItemDef, from: number, to: number): EnhancePlan {
  const steps: EnhancePlanStep[] = [];
  let expectedAttempts = 0;
  let expectedLuyan = 0;
  let expectedGold = 0;
  for (let target = Math.max(1, from + 1); target <= Math.min(to, ENHANCE_MAX); target++) {
    const cost = enhanceCost(def, target);
    const attempts = expectedAttemptsForLevel(target - 1, ENHANCE_SUCCESS_RATE);
    steps.push({ target, luyan: cost.luyan, gold: cost.gold, expectedAttempts: attempts });
    expectedAttempts += attempts;
    expectedLuyan += attempts * cost.luyan;
    expectedGold += attempts * cost.gold;
  }
  return { from, to, steps, expectedAttempts, expectedLuyan, expectedGold };
}

/** 增幅炉要显示的全部数字（当前这件红字装备）：费用 / 成功率 / 红字与效果前后值 / 材料够不够 */
export interface AmplifyForecast {
  readonly current: number;
  readonly target: number;
  readonly rate: number;
  readonly maodun: number;
  readonly gold: number;
  readonly haveMaodun: number;
  readonly haveGold: number;
  readonly ok: boolean;
  readonly reason: string;
  readonly redNow: number;
  readonly redNext: number;
  readonly ignoreNow: number;
  readonly ignoreNext: number;
  /** 武器部位：增幅进伤害乘区；其它部位只加物防 */
  readonly weapon: boolean;
  readonly effectNow: string;
  readonly effectNext: string;
}

export function isWeaponSlot(def: ItemDef): boolean {
  return def.slot === 'weapon';
}

/** 增幅效果文案：武器 = 伤害乘区（+1~+10 ×1.05，+11~+15 ×1.10，+16~+20 ×1.15，+21~+25 ×1.20）；非武器 = 物防 +200/级（※） */
export function amplifyEffectText(def: ItemDef, level: number): string {
  if (isWeaponSlot(def)) return `伤害 ×${amplifyDamageMultiplier(level).toFixed(3)}`;
  return `物防 +${(AMPLIFY_PDEF_PER_LEVEL * Math.max(0, level)).toLocaleString('zh-CN')}`;
}

export function amplifyEffectHint(def: ItemDef): string {
  if (isWeaponSlot(def)) {
    return `武器增幅提升伤害：+1~+${AMPLIFY_LOW_MAX} 每级 ×${AMPLIFY_LOW_STEP}，+${AMPLIFY_LOW_MAX + 1}~+${AMPLIFY_MID_MAX} 每级 ×${AMPLIFY_MID_STEP.toFixed(2)}，+${AMPLIFY_MID_MAX + 1}~+${AMPLIFY_HIGH_MAX} 每级 ×${AMPLIFY_HIGH_STEP}，+${AMPLIFY_HIGH_MAX + 1}~+${AMPLIFY_MAX} 每级 ×${AMPLIFY_TOP_STEP.toFixed(2)}（叠乘）`;
  }
  return `该部位增幅提升防御 +${AMPLIFY_PDEF_PER_LEVEL}/级（非武器不进伤害）`;
}

export function amplifyForecast(entry: NpcItemEntry, bag: EquipmentBag): AmplifyForecast {
  const { instance, def } = entry;
  const preview = previewAmplify(instance, def, bag.wallet);
  return {
    current: instance.amplify,
    target: preview.target,
    rate: preview.rate,
    maodun: preview.cost.maodun,
    gold: preview.cost.gold,
    haveMaodun: bag.wallet.materials[MATERIAL_MAODUN] ?? 0,
    haveGold: bag.wallet.gold,
    ok: preview.ok,
    reason: preview.reason ?? '',
    redNow: amplifyRedValue(instance.amplify, def.rarity),
    redNext: amplifyRedValue(preview.target, def.rarity),
    ignoreNow: amplifyIgnoreAtk(instance.amplify),
    ignoreNext: amplifyIgnoreAtk(preview.target),
    weapon: isWeaponSlot(def),
    effectNow: amplifyEffectText(def, instance.amplify),
    effectNext: amplifyEffectText(def, preview.target),
  };
}

export function redStatLabel(stat: RedStat): string {
  return RED_STAT_LABELS[stat];
}

/** 赋予红字费用文案（数值来自规则层 ASSIGN_RED_COST：金币 20 万 + 矛盾的结晶体 ×2） */
export function assignRedCostText(): string {
  return `金币 ${ASSIGN_RED_COST.gold.toLocaleString('zh-CN')} · 矛盾的结晶体 ×${ASSIGN_RED_COST.maodun}`;
}

/** 赋予红字费用不够时的原因（与 tryAssignRedStat 同口径：先查矛盾再查金币；够 = ''） */
export function assignRedShortage(bag: EquipmentBag): string {
  if ((bag.wallet.materials[MATERIAL_MAODUN] ?? 0) < ASSIGN_RED_COST.maodun) return `矛盾的结晶体不足（需要 ${ASSIGN_RED_COST.maodun}）`;
  if (bag.wallet.gold < ASSIGN_RED_COST.gold) return `金币不足（需要 ${ASSIGN_RED_COST.gold.toLocaleString('zh-CN')}）`;
  return '';
}

/** 售价 / 买价 / 分解产出（面板显示；规则层函数原样转出） */
export const priceOf = {
  sell: (def: ItemDef): number => sellPrice(def),
  buy: (def: ItemDef): number => buyPrice(def),
  disassemble: (def: ItemDef): number => disassembleYield(def),
};

/** 装备在装备栏里的槽位名（身上穿着的标注用；背包里的返回空串） */
export function equippedSlotLabel(bag: EquipmentBag, uid: string): string {
  const slot = EQUIP_SLOTS.find((entry) => bag.loadout[entry]?.uid === uid);
  if (!slot) return '';
  const instance = bag.loadout[slot];
  const family = instance ? (EQUIPMENT_REGISTRY.items.get(instance.itemId)?.slot ?? 'title') : 'title';
  const base = SLOT_LABELS[family];
  return slot === 'bracelet1' ? `${base} 1` : slot === 'bracelet2' ? `${base} 2` : slot === 'ring1' ? `${base} 1` : slot === 'ring2' ? `${base} 2` : base;
}
