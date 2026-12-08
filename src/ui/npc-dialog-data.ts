/**
 * NPC 对话系统 · 纯数据层（docs/design/npc-dialogue-spec.md §2；接口见 docs/api/ui.md §12）。
 *
 * 把「对话选项 kind」翻译成表现层动作，并把规则层 / 数据表整理成对话框各面板直接渲染的列表：
 * - NPC_ACTION_FOR_KIND：规格 §3 的每个 kind 都有处理器（NpcDialogScreen 的 dispatch 按 NpcAction 穷举）；
 * - listXxx(bag)：出售 / 分解只列背包装备（身上穿着的不能卖 / 拆，与 trade.ts 一致）；强化 / 增幅 / 红字 / 附魔
 *   连身上穿着的一起列（EquipmentBag.enhance 等按 uid 找，背包与装备栏都能操作），筛选条件与规则层的 preview / canXxx 一致；
 * - repairPolicyFor(npcId)：赛丽亚收费修全部（金币 = 缺失耐久 × 10）、林纳斯免费只修武器（trade.ts repairAll 的 RepairOptions）；
 * - applyTradeResult：trade.ts 的四个操作是纯函数（返回新 bag / wallet），这里把结果写回 EquipmentBag.state；
 * - 文案（结果飘字 / 失败原因）只做排版，数值全部来自规则层（成功率 / 费用 / 产出表）。
 *
 * 本文件是纯 TS：不碰 DOM、不 import phaser，可在 vitest（node）里直接测（npc-dialog-data.test.ts）。
 */

import { EQUIPMENT_REGISTRY, SHOP_LOW_EQUIPMENT } from '../data/equipment';
import type { NpcDialogue, NpcOptionKind } from '../data/npcs';
import type { Rng } from '../sim/rng';
import {
  AMPLIFY_MAX,
  ASSIGN_RED_COST,
  ENCHANTABLE_SLOTS,
  ENHANCE_MAX,
  ENHANCEABLE_SLOTS,
  EQUIP_SLOTS,
  MATERIAL_MAODUN,
  MAX_DURABILITY,
  RED_STAT_LABELS,
  SLOT_LABELS,
  buyPrice,
  canEnchant,
  canHaveRedStat,
  disassembleYield,
  enhanceFailureRule,
  repairCost,
  sellPrice,
  type AmplifyResult,
  type EnchantDef,
  type EnhanceResult,
  type ItemDef,
  type ItemInstance,
  type RedStat,
  type RepairOptions,
  type SlotFamily,
  type TradeBag,
  type Wallet,
} from '../sim/equipment';
import { EquipmentBag } from '../sim/equipment';
import { ELEMENT_LABELS, describeLayer, itemViewOf, type ItemView } from './inventory-data';

// ---------------------------------------------------------------------------
// 选项 kind → 动作
// ---------------------------------------------------------------------------

/** 对话框能执行的全部动作（NpcDialogScreen 的 dispatch 以它为键穷举，TypeScript 守护完整性） */
export const NPC_ACTIONS = [
  'close',
  'sell',
  'buy',
  'enhance',
  'amplify',
  'assignRed',
  'disassemble',
  'repair',
  'enchant',
  'placeholder-shop',
  'placeholder-materials',
  'show-hint',
  'open-skill-window',
  'enter-training',
] as const;

export type NpcAction = (typeof NPC_ACTIONS)[number];

/** 规格 §3 的每个 kind → 动作（leave = 关闭；shop / materials 一期占位；none = 显示 hint；扭曲红字已删） */
export const NPC_ACTION_FOR_KIND: Readonly<Record<NpcOptionKind, NpcAction>> = Object.freeze({
  sell: 'sell',
  buy: 'buy',
  leave: 'close',
  enhance: 'enhance',
  amplify: 'amplify',
  assignRed: 'assignRed',
  enchant: 'enchant',
  disassemble: 'disassemble',
  repair: 'repair',
  shop: 'placeholder-shop',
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
  enhance: {
    title: '装备强化',
    note: '凯丽：武器 + 防具 5 件可强化（红字装备只能增幅）。失败规则：目标 +1~+7 等级不变、+8~+10 归 0、+11 以上破碎；材料与金币先扣，失败不退。',
  },
  amplify: {
    title: '装备增幅',
    note: '克伦特：只有红字装备可以增幅（无视防御攻击力与强化同表）。成功率固定 78%，失败只降 1 级（+0 失败仍 +0），永不破碎、永不归 0；材料与金币先扣，失败不退。',
  },
  assignRed: {
    title: '赋予红字',
    note: `克伦特：55 级以上紫色 / 粉色装备可赋予异次元气息（已强化的不行）；费用 金币 ${ASSIGN_RED_COST.gold.toLocaleString('zh-CN')} + 矛盾的结晶体 ×${ASSIGN_RED_COST.maodun}。赋予后只能增幅，不能强化。`,
  },
  disassemble: { title: '分解装备', note: '林纳斯：分解背包装备获得无色小晶块（白 10 / 蓝 30 / 紫 80 / 粉 200 / SS 500）；身上穿着的装备请先脱下。' },
  repair: { title: '修理装备', note: '' },
  enchant: { title: '附魔', note: '罗莉安：先选卡片，再选装备；每个部位最多 1 条附魔，新附魔覆盖旧附魔；属性攻击只能附在武器上。' },
  'placeholder-shop': { title: '商店', note: '', placeholder: '商店即将开放（消耗品 / 附魔卡片数据未做）' },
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

/** 强化（凯丽）：武器 + 防具 5 件、非红字、未到 +15；背包与装备栏都列 */
export function listEnhanceable(bag: EquipmentBag): NpcItemEntry[] {
  return entriesOf(
    bag,
    (instance, def) =>
      isEquipment(def) && !!def.slot && ENHANCEABLE_SLOTS.includes(def.slot) && !instance.redStat && instance.amplify === 0 && instance.enhance < ENHANCE_MAX,
    true,
  );
}

/** 增幅（克伦特）：只有红字装备、未到 +15 */
export function listAmplifiable(bag: EquipmentBag): NpcItemEntry[] {
  return entriesOf(bag, (instance, def) => isEquipment(def) && !!instance.redStat && instance.amplify < AMPLIFY_MAX, true);
}

/** 赋予红字：可带红字（55 级以上紫 / 粉）、未强化、还没有红字 */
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
// 修理（赛丽亚收费全部 / 林纳斯免费限武器）
// ---------------------------------------------------------------------------

export interface RepairPolicy {
  readonly options: RepairOptions;
  readonly title: string;
  readonly note: string;
}

/** 按 NPC 判断修理策略：linus = 免费、只修武器；其它（赛丽亚 / 缺省）= 收费修背包 + 身上全部装备 */
export function repairPolicyFor(npcId: string): RepairPolicy {
  if (npcId === 'linus') {
    const options: RepairOptions = Object.freeze({ free: true, slots: Object.freeze<readonly SlotFamily[]>(['weapon']) });
    return { options, title: '修理武器', note: '林纳斯：免费修理，仅限武器（背包 + 身上）。' };
  }
  const options: RepairOptions = Object.freeze({});
  return { options, title: '修理装备', note: '赛丽亚：背包 + 身上装备耐久回满，金币 = 缺失耐久 × 10。' };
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
    (instance, def) => isEquipment(def) && instance.durability < MAX_DURABILITY && (!options.slots || (def.slot !== undefined && options.slots.includes(def.slot))),
    true,
  );
  const cost = options.free ? 0 : items.reduce((sum, entry) => sum + repairCost(entry.instance, entry.def), 0);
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

const FAILURE_RULE_TEXT_ENHANCE: Readonly<Record<string, string>> = Object.freeze({ keep: '等级不变', reset: '归 0', break: '破碎' });

export function enhanceFailureText(target: number): string {
  return FAILURE_RULE_TEXT_ENHANCE[enhanceFailureRule(target)] ?? '';
}

/** 增幅失败规则文案（amplify-rework-spec §1：只降 1 级，永不破碎 / 归 0） */
export function amplifyFailureText(_target: number): string {
  return '只降 1 级（+0 失败仍 +0，永不破碎 / 归 0）';
}

/** 强化结果 → 飘字 */
export function enhanceOutcomeText(result: EnhanceResult): OutcomeText {
  switch (result.outcome) {
    case 'success':
      return { text: `强化成功 +${result.preview.target}`, tone: 'good' };
    case 'keep':
      return { text: `强化失败（+${result.instance?.enhance ?? 0} 不变）`, tone: 'bad' };
    case 'reset':
      return { text: '强化失败，等级归 0', tone: 'bad' };
    case 'break':
      return { text: '装备破碎', tone: 'bad' };
    default:
      return { text: result.preview.reason ?? '无法强化', tone: 'neutral' };
  }
}

/** 增幅结果 → 飘字（成功 +N / 失败只降 1 级：+0 失败仍 +0 / 被拒绝显示原因） */
export function amplifyOutcomeText(result: AmplifyResult): OutcomeText {
  switch (result.outcome) {
    case 'success':
      return { text: `增幅成功 +${result.preview.target}`, tone: 'good' };
    case 'drop': {
      const before = result.preview.target - 1;
      const after = result.instance.amplify;
      return { text: after < before ? `增幅失败，降到 +${after}` : `增幅失败（+${after} 不变）`, tone: 'bad' };
    }
    default:
      return { text: result.preview.reason ?? '无法增幅', tone: 'neutral' };
  }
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
