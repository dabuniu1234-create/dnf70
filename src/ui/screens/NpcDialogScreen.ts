/**
 * NPC 对话与任务窗口（参考 Dawnbreak npc.js 样式与流程）：
 * - 右上角统一悬浮圆圈叉叉关闭按钮；
 * - 持久化外框 + 局部更新，切换页面、任务与商店买卖时绝不触发整窗闪烁；
 * - 打开时自动推进「与该 NPC 对话」任务并优先触发可交付 / 可接取任务剧情；
 * - 右侧菜单按 NPC 职能精准呈现（不再每个 NPC 都强行塞出售/购买）；商店内自带「购买 / 出售」页签切换；
 * - 剧情对白支持「下一页 ▶」与「跳过 Esc」，末页展示任务目标、带图标的任务奖励与「接受任务 / 完成任务」。
 */

import type { CharacterId } from '../../data/characters';
import { EQUIPMENT_REGISTRY, SHOP_LOW_EQUIPMENT } from '../../data/equipment';
import { itemIconFor } from '../../data/icons';
import type { NpcDialogue } from '../../data/npcs';
import {
  acceptQuest,
  autoQuestForNpc,
  completeQuest,
  createInitialQuestState,
  onNpcTalkQuest,
  questStatusOf,
  questsForNpc,
  type QuestDef,
  type QuestState,
} from '../../data/quests';
import type { EnchantDef, ItemDef, RedStat } from '../../sim/equipment';
import {
  MATERIAL_LUYAN,
  MATERIAL_MAODUN,
  MATERIAL_WUSE,
  RARITY_LABELS,
  RED_STAT_LABELS,
  SLOT_LABELS,
  amplifyRedValue,
  buyItem,
  buyPrice,
  canHaveRedStat,
  disassembleItem,
  disassembleYield,
  repairAll,
  sellItem,
  sellPrice,
  EquipmentBag,
} from '../../sim/equipment';
import type { Rng } from '../../sim/rng';
import { button, el, isEscapeKey } from '../dom';
import { TOWN_NPCS, type TownNpc } from '../flow-data';
import { describeLayer, formatNumber } from '../inventory-data';
import { attachItemTooltip, hideItemTooltip } from '../item-tooltip';
import {
  NPC_ACTION_DEFS,
  amplifyEffectHint,
  amplifyFailureText,
  amplifyForecast,
  applyTradeResult,
  describeEnchant,
  listAmplifiable,
  listApplicableCards,
  listAssignRed,
  listDisassemblable,
  listEnchantable,
  listSellable,
  pickOpeningLine,
  previewRepair,
  repairPolicyFor,
  assignRedCostText,
  assignRedShortage,
  type NpcItemEntry,
  type OutcomeTone,
} from '../npc-dialog-data';
import { npcArt } from '../panel-art';
import { showAmplifyFurnaceScreen, type AmplifyFurnaceHandle } from './AmplifyFurnaceScreen';
import { createCloseCircleButton, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import '../panels.css';

export interface NpcDialogOptions extends ScreenOptions {
  npc: TownNpc;
  dialogue: NpcDialogue;
  bag: EquipmentBag;
  questState?: QuestState;
  playerCharacterId?: CharacterId;
  shopOnly?: boolean;
  rng: Rng;
  nextShopUid: () => string;
  onClose: () => void;
  onOpenSkillWindow?: () => void;
  onEnterTraining?: () => void;
  onOpenEnhance?: () => void;
  onOpenCashShop?: () => void;
}

export type NpcDialogHandle = ScreenHandle;

type ListPanel = 'sell' | 'buy' | 'amplify' | 'assignRed' | 'disassemble' | 'enchant-cards' | 'enchant-items';
type StageMode = 'greet' | 'offer' | 'doing' | 'done' | 'after';
type StageMenuAction =
  | 'shop-buy'
  | 'repair'
  | 'enhance'
  | 'amplify'
  | 'assignRed'
  | 'disassemble'
  | 'enchant'
  | 'skillWindow'
  | 'training'
  | 'cashShop';

interface StageMenuItem {
  readonly label: string;
  readonly action: StageMenuAction;
}

const NPC_STAGE_MENUS: Readonly<Record<string, readonly StageMenuItem[]>> = Object.freeze({
  selia: [
    { label: '商店', action: 'shop-buy' },
    { label: '修理', action: 'repair' },
  ],
  kiri: [
    { label: '强化', action: 'enhance' },
    { label: '修理', action: 'repair' },
  ],
  krent: [
    { label: '增幅', action: 'amplify' },
    { label: '赋予红字', action: 'assignRed' },
  ],
  linus: [
    { label: '商店', action: 'shop-buy' },
    { label: '修理', action: 'repair' },
    { label: '强化', action: 'enhance' },
    { label: '分解', action: 'disassemble' },
  ],
  gsd: [
    { label: '技能导师', action: 'skillWindow' },
    { label: '修炼场', action: 'training' },
  ],
  lorien: [
    { label: '附魔', action: 'enchant' },
    { label: '商店', action: 'shop-buy' },
  ],
  daphne: [
    { label: '商城', action: 'cashShop' },
    { label: '分解', action: 'disassemble' },
  ],
  grandis: [
    { label: '商店', action: 'shop-buy' },
    { label: '分解', action: 'disassemble' },
  ],
});

type View =
  | { kind: 'options' }
  | { kind: 'list'; panel: ListPanel; index: number; card?: EnchantDef }
  | { kind: 'stat'; entry: NpcItemEntry; index: number }
  | { kind: 'repair' }
  | { kind: 'message'; title: string; text: string };

type Row = { kind: 'item'; entry: NpcItemEntry } | { kind: 'def'; def: ItemDef } | { kind: 'card'; card: EnchantDef };
type Line = { text: string; tone?: 'gold' | 'bad' | 'muted' };

const RED_STATS: readonly RedStat[] = ['str', 'int', 'vit', 'spr'];
const OPEN_GUARD_MS = 150;

export function showNpcDialogScreen(options: NpcDialogOptions): NpcDialogHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-modal', panelClassName: 'dialog-panel npcdlg-panel' });
  const { panel } = mount;
  const { bag, dialogue, npc } = options;
  const questState = options.questState ?? createInitialQuestState();
  panel.dataset.npc = npc.id;

  const openedAt = performance.now();
  let disposed = false;
  let lastLine = pickOpeningLine(dialogue, options.rng);
  let notice = '';
  let view: View = options.shopOnly ? { kind: 'list', panel: 'buy', index: 0 } : { kind: 'options' };
  let rows: Row[] = [];
  let listEl: HTMLElement | null = null;
  let detailEl: HTMLElement | null = null;
  let floats = 0;
  let furnace: AmplifyFurnaceHandle | null = null;

  // —— 主对话 / 任务剧情状态 ——
  let stageMode: StageMode = 'greet';
  let activeQuest: QuestDef | null = null;
  let pages: string[] = [lastLine];
  let page = 0;

  function setStage(mode: StageMode, quest: QuestDef | null, customLines?: readonly string[]): void {
    stageMode = mode;
    activeQuest = quest;
    page = 0;
    if (customLines && customLines.length > 0) {
      pages = [...customLines];
    } else if (mode === 'greet' || !quest) {
      lastLine = pickOpeningLine(dialogue, options.rng, pages[0] ?? lastLine);
      pages = [lastLine];
    } else if (mode === 'offer') {
      pages = [...quest.talk.offer];
    } else if (mode === 'doing') {
      pages = [...quest.talk.doing];
    } else if (mode === 'done') {
      pages = [...quest.talk.done];
    } else {
      pages = [quest.talk.accept ?? '那就拜托你了。'];
    }
  }

  if (!options.shopOnly) {
    onNpcTalkQuest(questState, npc.id);
    const autoQ = autoQuestForNpc(questState, npc.id);
    if (autoQ) {
      setStage(autoQ.mode, autoQ.quest);
    }
  }

  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  mount.addCleanup(() => hideItemTooltip());

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    hideItemTooltip();
    furnace?.dispose();
    furnace = null;
    mount.dispose();
    options.onClose();
  };

  function openFurnace(entry: NpcItemEntry): void {
    if (disposed || furnace) return;
    notice = '';
    hideItemTooltip();
    furnace = showAmplifyFurnaceScreen({
      parent: options.parent,
      bag,
      rng: options.rng,
      entry,
      onClose: () => {
        furnace = null;
        refreshList();
        renderWallet();
      },
    });
  }

  const float = (text: string, tone: OutcomeTone = 'good'): void => {
    const node = el('div', `npcdlg-float${tone === 'bad' ? ' is-bad' : tone === 'neutral' ? ' is-neutral' : ''}`, text);
    node.style.setProperty('--n', String(floats % 4));
    floats += 1;
    panel.appendChild(node);
    window.setTimeout(() => node.remove(), 1500);
  };

  const guard = (): boolean => performance.now() - openedAt < OPEN_GUARD_MS;

  // —— 持久化骨架（消除切页闪烁） ——
  const closeBtn = createCloseCircleButton(close);
  const headEl = el('div', 'npcdlg-head');
  const headLeftEl = el('div', 'npcdlg-head-left');
  const walletEl = el('div', 'npcdlg-wallet');
  headEl.append(headLeftEl, walletEl);
  const bodyRoot = el('div', 'npcdlg-root');
  panel.append(closeBtn, headEl, bodyRoot);
  mount.stagger();

  const buildRows = (panelKind: ListPanel, card?: EnchantDef): Row[] => {
    const ofItems = (entries: readonly NpcItemEntry[]): Row[] => entries.map((entry) => ({ kind: 'item', entry }));
    switch (panelKind) {
      case 'sell':
        return ofItems(listSellable(bag));
      case 'disassemble':
        return ofItems(listDisassemblable(bag));
      case 'amplify':
        return ofItems(listAmplifiable(bag));
      case 'assignRed':
        return ofItems(listAssignRed(bag));
      case 'buy':
        return SHOP_LOW_EQUIPMENT.map((def) => ({ kind: 'def', def }));
      case 'enchant-cards':
        return listApplicableCards(bag).map((entry) => ({ kind: 'card', card: entry }));
      case 'enchant-items':
        return card ? ofItems(listEnchantable(bag, card)) : ofItems(listEnchantable(bag));
    }
  };

  const EMPTY_TEXT: Readonly<Record<ListPanel, string>> = Object.freeze({
    sell: '背包里没有可出售的装备',
    buy: '商店暂无商品',
    amplify: '没有红字装备',
    assignRed: '没有可赋予红字的装备',
    disassemble: '背包里没有可分解的装备',
    'enchant-cards': '没有可用的附魔卡片',
    'enchant-items': '没有可附魔的装备',
  });

  const groupOf = (row: Row): { key: string; label: string } | null => {
    if (row.kind === 'def') return row.def.slot ? { key: row.def.slot, label: SLOT_LABELS[row.def.slot] } : null;
    if (row.kind === 'card') return { key: row.card.slots.join('+'), label: row.card.slots.map((slot) => SLOT_LABELS[slot]).join(' / ') };
    return null;
  };

  const rarityName = (node: HTMLElement, rarity: ItemDef['rarity']): void => {
    node.classList.add('inv-rarity', `inv-rarity-${rarity}`);
    node.dataset.rarity = rarity;
  };

  function makeIconBox(def: ItemDef, enhance = 0, amplify = 0): HTMLElement {
    const box = el('span', 'npcdlg-row-icon inv-rarity');
    box.dataset.rarity = def.rarity;
    const img = el('img');
    img.src = itemIconFor({ id: def.id, category: def.category, slot: def.slot, weaponType: def.weaponType, armorType: def.armorType, rarity: def.rarity });
    img.alt = '';
    img.draggable = false;
    box.appendChild(img);
    if (enhance > 0) box.appendChild(el('span', 'npcdlg-row-plus', `+${enhance}`));
    else if (amplify > 0) box.appendChild(el('span', 'npcdlg-row-plus is-amplify', `+${amplify}`));
    return box;
  }

  function rowNode(row: Row): HTMLButtonElement {
    const node = button('', 'npcdlg-row');
    node.setAttribute('role', 'option');
    const name = el('span', 'npcdlg-row-name');
    const meta = el('span', 'npcdlg-row-meta');
    const price = el('span', 'npcdlg-row-price');

    if (row.kind === 'item') {
      const { view: item, def, equipped } = row.entry;
      node.appendChild(makeIconBox(def, item.enhance, item.amplify));
      rarityName(name, item.rarity);
      name.textContent = item.name;
      if (item.redStatLabel) name.appendChild(el('span', 'inv-plus is-amplify', item.redStatLabel.replace('异次元', '红字·')));
      meta.textContent = `${item.rarityLabel} · ${item.slotLabel} · Lv.${item.level}${equipped ? ' · 已装备' : ''}`;
      if (view.kind === 'list') {
        if (view.panel === 'sell') price.textContent = `${formatNumber(sellPrice(def))} 金币`;
        else if (view.panel === 'disassemble') price.textContent = `无色 ×${disassembleYield(def)}`;
        else if (view.panel === 'amplify') price.textContent = `+${item.amplify}`;
        else if (view.panel === 'assignRed') price.textContent = canHaveRedStat(def) ? '可赋予' : '';
      }
      attachItemTooltip(node, () => ({ bag, item, instance: row.entry.instance }));
    } else if (row.kind === 'def') {
      const def = row.def;
      node.appendChild(makeIconBox(def));
      rarityName(name, def.rarity);
      name.textContent = def.name;
      meta.textContent = `${RARITY_LABELS[def.rarity]} · ${def.slot ? SLOT_LABELS[def.slot] : ''} · Lv.${def.level}`;
      price.textContent = `${formatNumber(buyPrice(def))} 金币`;
    } else {
      const box = el('span', 'npcdlg-row-icon inv-rarity');
      box.dataset.rarity = 'pink';
      const img = el('img');
      img.src = './assets/icons/items/item_card1.webp';
      img.alt = '';
      box.appendChild(img);
      node.appendChild(box);
      name.textContent = row.card.name;
      meta.textContent = row.card.slots.map((slot) => SLOT_LABELS[slot]).join(' / ');
      price.textContent = describeEnchant(row.card).join(' ');
    }
    const textWrap = el('span', 'npcdlg-row-info');
    textWrap.append(name, meta);
    node.append(textWrap, price);
    return node;
  }

  const paintList = (): void => {
    if (!listEl || view.kind !== 'list') return;
    hideItemTooltip();
    const list = listEl;
    const selected = view.index;
    const emptyText = EMPTY_TEXT[view.panel];
    list.replaceChildren();
    list.setAttribute('role', 'listbox');
    if (rows.length === 0) {
      list.appendChild(el('div', 'npcdlg-empty', emptyText));
      return;
    }
    let lastGroup = '';
    rows.forEach((row, index) => {
      const group = groupOf(row);
      if (group && group.key !== lastGroup) {
        list.appendChild(el('div', 'npcdlg-group-title', group.label));
        lastGroup = group.key;
      }
      const node = rowNode(row);
      node.dataset.index = String(index);
      node.classList.toggle('is-selected', index === selected);
      node.addEventListener('click', () => select(index));
      node.addEventListener('dblclick', () => confirmRow());
      list.appendChild(node);
    });
    scrollSelected();
  };

  const scrollSelected = (): void => {
    listEl?.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' });
  };

  const select = (index: number): void => {
    if (view.kind !== 'list') return;
    const count = rows.length;
    if (count === 0) return;
    view = { ...view, index: ((index % count) + count) % count };
    const selected = view.index;
    notice = '';
    listEl?.querySelectorAll('[data-index]').forEach((node) => node.classList.toggle('is-selected', (node as HTMLElement).dataset.index === String(selected)));
    renderDetail();
    scrollSelected();
  };

  const refreshList = (): void => {
    if (view.kind !== 'list') return;
    rows = buildRows(view.panel, view.card);
    view = { ...view, index: Math.min(view.index, Math.max(0, rows.length - 1)) };
    paintList();
    renderDetail();
    renderWallet();
  };

  const detailHeader = (title: string, rarity: ItemDef['rarity'], meta: readonly string[]): HTMLElement => {
    const card = el('div', 'npcdlg-card');
    const name = el('h3', 'npcdlg-detail-name');
    rarityName(name, rarity);
    name.textContent = title;
    card.appendChild(name);
    const metaRow = el('p', 'npcdlg-detail-meta');
    for (const text of meta) if (text) metaRow.appendChild(el('span', '', text));
    card.appendChild(metaRow);
    return card;
  };

  const lines = (items: readonly Line[]): HTMLElement => {
    const list = el('ul', 'npcdlg-lines');
    for (const item of items) {
      list.appendChild(el('li', item.tone ? `is-${item.tone}` : undefined, item.text));
    }
    return list;
  };

  const actions = (...nodes: (HTMLElement | null)[]): HTMLElement => {
    const row = el('div', 'npcdlg-actions');
    row.append(...nodes.filter((node): node is HTMLElement => node !== null));
    return row;
  };

  const actionButton = (label: string, handler: () => void, primary = true, disabled = false): HTMLButtonElement => {
    const node = button(label, `btn ${primary ? 'btn-primary' : 'btn-ghost'} btn-sm`);
    node.setAttribute('data-action', 'npcdlg-confirm');
    node.disabled = disabled;
    node.addEventListener('click', () => handler());
    return node;
  };

  const confirmButton = (label: string, disabled = false, handler: () => void = confirmRow): HTMLButtonElement => actionButton(label, handler, true, disabled);

  const backButton = (label = '返回'): HTMLButtonElement => {
    const node = button(label, 'btn btn-ghost btn-sm');
    node.setAttribute('data-action', 'npcdlg-back');
    node.addEventListener('click', () => back());
    return node;
  };

  function renderDetail(): void {
    if (!detailEl) return;
    detailEl.replaceChildren();
    const row = view.kind === 'list' ? rows[view.index] : undefined;
    const noticeNode = notice ? el('p', 'npcdlg-reason', notice) : null;
    if (!row) {
      if (noticeNode) detailEl.appendChild(noticeNode);
      return;
    }
    if (row.kind === 'item') {
      const { instance, def, view: item, equipped } = row.entry;
      const meta = [`${item.rarityLabel} · ${item.slotLabel}`, `Lv.${item.level}`, equipped ? '已装备' : '', item.weaponType ?? '', item.elementLabel ?? ''];
      const card = detailHeader(item.name, item.rarity, meta);
      if (view.kind !== 'list') return;
      switch (view.panel) {
        case 'sell':
          card.append(lines([{ text: `售价 ${formatNumber(sellPrice(def))} 金币`, tone: 'gold' }]), actions(confirmButton('出售'), backButton()));
          break;
        case 'disassemble':
          card.append(lines([{ text: `获得 无色小晶块 ×${disassembleYield(def)}`, tone: 'gold' }]), actions(confirmButton('分解'), backButton()));
          break;
        case 'amplify': {
          const forecast = amplifyForecast(row.entry, bag);
          const red = instance.redStat ? RED_STAT_LABELS[instance.redStat] : '';
          card.append(
            lines([
              { text: `增幅 +${instance.amplify} → +${forecast.target}`, tone: 'gold' },
              { text: `${red} ${forecast.redNow} → ${forecast.redNext}` },
              { text: `成功率 ${forecast.rate}% · 失败${amplifyFailureText(forecast.target)}` },
              { text: `矛盾 ×${formatNumber(forecast.maodun)} · 金币 ${formatNumber(forecast.gold)}` },
              { text: amplifyEffectHint(def), tone: 'muted' },
            ]),
          );
          if (!forecast.ok) card.appendChild(el('p', 'npcdlg-reason', forecast.reason));
          card.appendChild(actions(actionButton('放入增幅炉', () => openFurnace(row.entry), true, !forecast.ok), backButton()));
          break;
        }
        case 'assignRed': {
          const next = amplifyRedValue(0, def.rarity);
          const shortage = assignRedShortage(bag);
          card.append(
            lines([
              { text: `增幅 +0 红字数值 ${next}` },
              { text: `费用：${assignRedCostText()}`, tone: 'gold' },
            ]),
          );
          if (shortage) card.appendChild(el('p', 'npcdlg-reason', shortage));
          card.appendChild(actions(actionButton('选择属性', chooseStat, true, !!shortage), backButton()));
          break;
        }
        case 'enchant-items': {
          const cardDef = view.card;
          if (!cardDef) break;
          card.append(
            lines([{ text: `当前附魔：${item.enchantName ?? '无'}`, tone: 'muted' }, { text: `新附魔：${cardDef.name}`, tone: 'gold' }, ...describeEnchant(cardDef).map((text) => ({ text }))]),
            actions(confirmButton('附魔'), backButton()),
          );
          break;
        }
        default:
          break;
      }
      detailEl.appendChild(card);
      return;
    }
    if (row.kind === 'def') {
      const def = row.def;
      const card = detailHeader(def.name, def.rarity, [RARITY_LABELS[def.rarity], def.slot ? SLOT_LABELS[def.slot] : '', `Lv.${def.level}`, def.weaponType ?? '']);
      card.append(
        lines([
          { text: `价格 ${formatNumber(buyPrice(def))} 金币`, tone: 'gold' },
          ...describeLayer(def.layer).slice(0, 6).map((text) => ({ text })),
        ]),
        actions(confirmButton('购买'), backButton()),
      );
      detailEl.appendChild(card);
      return;
    }
    const cardDef = row.card;
    const card = detailHeader(cardDef.name, 'ss', [cardDef.slots.map((slot) => SLOT_LABELS[slot]).join(' / ')]);
    card.append(lines(describeEnchant(cardDef).map((text) => ({ text }))), actions(actionButton('选择装备', pickCard), backButton()));
    detailEl.appendChild(card);
  }

  function chooseStat(): void {
    if (view.kind !== 'list' || view.panel !== 'assignRed') return;
    const row = rows[view.index];
    if (!row || row.kind !== 'item') return;
    notice = '';
    view = { kind: 'stat', entry: row.entry, index: 0 };
    renderView();
  }

  function pickCard(): void {
    if (view.kind !== 'list' || view.panel !== 'enchant-cards') return;
    const row = rows[view.index];
    if (!row || row.kind !== 'card') return;
    notice = '';
    view = { kind: 'list', panel: 'enchant-items', card: row.card, index: 0 };
    renderView();
  }

  function confirmRow(): void {
    if (view.kind !== 'list') return;
    const row = rows[view.index];
    if (!row) return;
    const fail = (reason: string | undefined): void => {
      notice = reason ?? '操作失败';
      renderDetail();
    };
    switch (view.panel) {
      case 'sell': {
        if (row.kind !== 'item') return;
        const result = sellItem(bag.state, bag.wallet, row.entry.instance.uid, EQUIPMENT_REGISTRY);
        if (!result.ok) return fail(result.reason);
        applyTradeResult(bag, result);
        float(`+${formatNumber(result.gold)} 金币`);
        refreshList();
        return;
      }
      case 'buy': {
        if (row.kind !== 'def') return;
        const result = buyItem(bag.state, bag.wallet, row.def, options.nextShopUid());
        if (!result.ok) return fail(result.reason);
        applyTradeResult(bag, result);
        float(`-${formatNumber(result.price)} 金币`, 'neutral');
        refreshList();
        return;
      }
      case 'disassemble': {
        if (row.kind !== 'item') return;
        const result = disassembleItem(bag.state, bag.wallet, row.entry.instance.uid, EQUIPMENT_REGISTRY);
        if (!result.ok) return fail(result.reason);
        applyTradeResult(bag, result);
        float(`无色小晶块 ×${result.amount}`);
        refreshList();
        return;
      }
      case 'amplify':
        if (row.kind !== 'item') return;
        openFurnace(row.entry);
        return;
      case 'assignRed':
        chooseStat();
        return;
      case 'enchant-cards':
        pickCard();
        return;
      case 'enchant-items': {
        if (row.kind !== 'item' || !view.card) return;
        try {
          bag.enchant(row.entry.instance.uid, view.card.id);
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error));
        }
        const cardName = view.card.name;
        view = { kind: 'list', panel: 'enchant-cards', index: 0 };
        notice = '';
        renderView();
        float(`附魔成功：${cardName}`);
        return;
      }
    }
  }

  function confirmStat(): void {
    if (view.kind !== 'stat') return;
    const stat = RED_STATS[view.index];
    if (!stat) return;
    const result = bag.assignRed(view.entry.instance.uid, stat);
    if (!result.ok) {
      notice = result.reason ?? '无法赋予红字';
      renderView();
      float(notice, 'bad');
      return;
    }
    notice = '';
    view = { kind: 'list', panel: 'assignRed', index: 0 };
    renderView();
    float(`已赋予 ${RED_STAT_LABELS[stat]}`);
  }

  function doRepair(): void {
    const policy = repairPolicyFor(npc.id);
    const result = repairAll(bag.state, bag.wallet, EQUIPMENT_REGISTRY, policy.options);
    if (!result.ok) {
      notice = result.reason ?? '无法修理';
      renderView();
      return;
    }
    applyTradeResult(bag, result);
    const free = policy.options.free === true;
    view = { kind: 'message', title: policy.title, text: free ? `已免费修理 ${result.items.length} 件武器。` : `已修理 ${result.items.length} 件装备，花费 ${formatNumber(result.cost)} 金币。` };
    notice = '';
    renderView();
    float(free ? '免费修理完成' : `-${formatNumber(result.cost)} 金币`, 'neutral');
  }

  const back = (): void => {
    if (options.shopOnly) {
      close();
      return;
    }
    notice = '';
    if (view.kind === 'list' && view.panel === 'enchant-items') {
      view = { kind: 'list', panel: 'enchant-cards', index: 0 };
    } else if (view.kind === 'list' && view.panel === 'enchant-cards') {
      view = { kind: 'options' };
    } else if (view.kind === 'stat') {
      view = { kind: 'list', panel: 'assignRed', index: 0 };
    } else {
      view = { kind: 'options' };
    }
    renderView();
  };

  function triggerMenuAction(action: StageMenuAction): void {
    notice = '';
    switch (action) {
      case 'shop-buy':
        view = { kind: 'list', panel: 'buy', index: 0 };
        break;
      case 'repair':
        view = { kind: 'repair' };
        break;
      case 'amplify':
      case 'assignRed':
      case 'disassemble':
        view = { kind: 'list', panel: action, index: 0 };
        break;
      case 'enchant':
        view = { kind: 'list', panel: 'enchant-cards', index: 0 };
        break;
      case 'enhance':
        if (options.onOpenEnhance) {
          close();
          options.onOpenEnhance();
          return;
        }
        view = { kind: 'message', title: '强化', text: '暂未开放。' };
        break;
      case 'skillWindow':
        if (options.onOpenSkillWindow) {
          options.onOpenSkillWindow();
          return;
        }
        view = { kind: 'message', title: '技能导师', text: '暂未开放。' };
        break;
      case 'training':
        if (options.onEnterTraining) {
          options.onEnterTraining();
          return;
        }
        view = { kind: 'message', title: '修炼场', text: '暂未开放。' };
        break;
      case 'cashShop':
        if (options.onOpenCashShop) {
          close();
          options.onOpenCashShop();
          return;
        }
        view = { kind: 'message', title: '商城', text: '暂未开放。' };
        break;
    }
    renderView();
  }

  const LIST_PANEL_TITLE: Partial<Record<ListPanel, string>> = Object.freeze({
    'enchant-cards': '附魔 · 选卡片',
    'enchant-items': '附魔 · 选装备',
    assignRed: '赋予红字',
    buy: '商店',
    sell: '商店',
  });

  function actionTitleOf(): string {
    if (view.kind === 'list') {
      if (view.panel === 'enchant-cards' || view.panel === 'enchant-items') {
        return LIST_PANEL_TITLE[view.panel] ?? '附魔';
      }
      if (view.panel === 'buy' || view.panel === 'sell') return '商店';
      return NPC_ACTION_DEFS[view.panel].title;
    }
    if (view.kind === 'stat') return NPC_ACTION_DEFS.assignRed.title;
    if (view.kind === 'repair') return repairPolicyFor(npc.id).title;
    if (view.kind === 'message') return view.title;
    return npc.name;
  }

  function renderWallet(): void {
    walletEl.replaceChildren();
    const gold = el('span', 'npcdlg-chip is-gold', `金币 ${formatNumber(bag.wallet.gold)} G`);
    walletEl.appendChild(gold);
    for (const id of [MATERIAL_LUYAN, MATERIAL_MAODUN, MATERIAL_WUSE]) {
      const def = EQUIPMENT_REGISTRY.items.get(id);
      if (!def) continue;
      const chip = el('span', 'npcdlg-chip');
      chip.dataset.material = id;
      chip.appendChild(el('span', '', `${def.name} `));
      chip.appendChild(el('span', 'npcdlg-gold', `×${formatNumber(bag.wallet.materials[id] ?? 0)}`));
      walletEl.appendChild(chip);
    }
  }

  function renderHead(): void {
    headLeftEl.replaceChildren();
    if (view.kind === 'options') {
      headEl.style.display = 'none';
      return;
    }
    headEl.style.display = 'flex';
    const sub = el('div', 'npcdlg-sub');
    const backBtn = button('← 返回', 'btn btn-ghost btn-sm npcdlg-back');
    backBtn.setAttribute('data-action', 'npcdlg-back');
    backBtn.addEventListener('click', () => back());
    const titleEl = el('h2', 'npcdlg-name', `${npc.name} · ${actionTitleOf()}`);
    sub.append(backBtn, titleEl);

    // 商店内切换「购买 / 出售」页签
    if (view.kind === 'list' && (view.panel === 'buy' || view.panel === 'sell')) {
      const tabs = el('div', 'npcdlg-shop-tabs');
      const buyTab = button('购买', `npcdlg-shop-tab${view.panel === 'buy' ? ' is-active' : ''}`);
      buyTab.setAttribute('data-shop-tab', 'buy');
      buyTab.addEventListener('click', () => {
        notice = '';
        view = { kind: 'list', panel: 'buy', index: 0 };
        renderView();
      });
      const sellTab = button('出售', `npcdlg-shop-tab${view.panel === 'sell' ? ' is-active' : ''}`);
      sellTab.setAttribute('data-shop-tab', 'sell');
      sellTab.addEventListener('click', () => {
        notice = '';
        view = { kind: 'list', panel: 'sell', index: 0 };
        renderView();
      });
      tabs.append(buyTab, sellTab);
      sub.appendChild(tabs);
    }

    headLeftEl.appendChild(sub);
    renderWallet();
  }

  function rewardPill(iconSrc: string, label: string, toneClass = ''): HTMLElement {
    const pill = el('span', `npcdlg-reward-pill${toneClass ? ` ${toneClass}` : ''}`);
    const img = el('img');
    img.src = iconSrc;
    img.alt = '';
    img.draggable = false;
    pill.append(img, el('span', '', label));
    return pill;
  }

  function npcNameOf(id: string): string {
    return TOWN_NPCS.find((n) => n.id === id)?.name ?? id;
  }

  function advancePage(): void {
    if (page < pages.length - 1) {
      page += 1;
      renderView();
      return;
    }
    if (stageMode === 'after') {
      setStage('greet', null);
      renderView();
    }
  }

  function skipPages(): boolean {
    if (page >= pages.length - 1) return false;
    page = pages.length - 1;
    renderView();
    return true;
  }

  function finishActiveQuest(quest: QuestDef): void {
    const result = completeQuest(questState, quest.id, bag.wallet);
    if (!result.ok) {
      float(result.reason ?? '无法完成任务', 'bad');
      return;
    }
    const parts: string[] = [];
    if (result.reward?.exp) parts.push(`经验 +${result.reward.exp}`);
    if (result.reward?.gold) parts.push(`金币 +${formatNumber(result.reward.gold)} G`);
    if (result.reward?.materials) {
      for (const m of result.reward.materials) parts.push(`${m.name} ×${m.count}`);
    }
    if (parts.length > 0) float(`任务完成：${parts.join('、')}`);

    if (result.nextQuest) {
      setStage('offer', result.nextQuest);
    } else {
      setStage('greet', null, quest.talk.thanks ? [quest.talk.thanks] : undefined);
    }
    renderView();
  }

  // —— 主对话视图（参考 Dawnbreak / 上传示例截图：左立绘 | 中段标题+对白+剧情翻页/任务卡 | 右任务列表+职能服务） ——
  function renderOptions(): void {
    const grid = el('div', 'npcdlg-stage-grid');

    // 左栏：NPC 像素立绘（顶部轻微破框，融入整体画风）
    const leftStage = el('div', 'npcdlg-stage-portrait');
    const hex = (value: number): string => `#${value.toString(16).padStart(6, '0')}`;
    leftStage.style.setProperty('--npc-accent', hex(npc.palette.accent));
    leftStage.appendChild(npcArt(npc.id));

    // 中栏：NPC 姓名+职业头衔 + 对白框 + 翻页/跳过/任务卡片
    const centerTalk = el('div', 'npcdlg-stage-talk');
    const titleBar = el('div', 'npcdlg-stage-title');
    titleBar.append(
      el('h2', 'npcdlg-name', npc.name),
      el('span', 'npcdlg-role-inline', npc.role),
    );
    centerTalk.appendChild(titleBar);

    const lastPage = page >= pages.length - 1;
    const bubble = el('button', 'npcdlg-dialogue-box');
    bubble.type = 'button';
    bubble.append(
      el('span', 'npcdlg-speaker', npc.name),
      el('p', 'npcdlg-opening-text', pages[page] ?? ''),
    );
    if (!lastPage) {
      bubble.appendChild(el('span', 'npcdlg-more', '▼'));
    }
    bubble.addEventListener('click', () => {
      if (!lastPage) advancePage();
      else if (stageMode === 'greet') {
        setStage('greet', null);
        renderView();
      }
    });
    centerTalk.appendChild(bubble);

    // 末页任务信息卡片（参考截图2：主线徽标 + 标题 + 任务目标 + 任务奖励图标条）
    if (activeQuest && lastPage && (stageMode === 'offer' || stageMode === 'doing' || stageMode === 'done')) {
      const qCard = el('div', 'npcdlg-quest-card');
      const qHead = el('div', 'npcdlg-quest-head');
      const typeLabel = activeQuest.type === 'main' ? '主线' : '支线';
      qHead.append(
        el('span', `npcdlg-quest-type is-${activeQuest.type}`, typeLabel),
        el('span', 'npcdlg-quest-name', activeQuest.name),
      );
      if (stageMode === 'offer' && activeQuest.to !== npc.id) {
        qHead.appendChild(el('span', 'npcdlg-quest-to', `（完成后找 ${npcNameOf(activeQuest.to)}）`));
      }
      qCard.appendChild(qHead);

      if (stageMode !== 'done' && activeQuest.goals.length > 0) {
        qCard.appendChild(el('div', 'npcdlg-quest-lbl', '任务目标'));
        const goalList = el('div', 'npcdlg-quest-goals');
        for (const goal of activeQuest.goals) {
          goalList.appendChild(el('span', 'npcdlg-quest-goal', `· ${goal.label}`));
        }
        qCard.appendChild(goalList);
      }

      qCard.appendChild(el('div', 'npcdlg-quest-lbl', '任务奖励'));
      const rewardRow = el('div', 'npcdlg-quest-rewards');
      const rw = activeQuest.reward;
      if (rw.exp) rewardRow.appendChild(rewardPill('./assets/cash/title_supreme.webp', `经验值 +${rw.exp}`, 'is-exp'));
      if (rw.gold) rewardRow.appendChild(rewardPill('./assets/icons/items/item_coin.webp', `金币 +${formatNumber(rw.gold)} G`, 'is-gold'));
      if (rw.items) {
        for (const it of rw.items) {
          rewardRow.appendChild(rewardPill(it.icon, `${it.name} ×${it.count}`));
        }
      }
      if (rw.materials) {
        for (const mat of rw.materials) {
          rewardRow.appendChild(rewardPill(mat.icon, `${mat.name} ×${mat.count}`));
        }
      }
      qCard.appendChild(rewardRow);
      centerTalk.appendChild(qCard);
    }

    // 底部对白推进 / 任务确认按钮行
    const btnBar = el('div', 'npcdlg-stage-btns');
    if (!lastPage) {
      const nextBtn = button('下一页 ▶', 'npcdlg-btn-gold');
      nextBtn.setAttribute('data-action', 'quest-next');
      nextBtn.addEventListener('click', () => advancePage());

      const skipBtn = button('跳过 Esc', 'npcdlg-btn-blue');
      skipBtn.setAttribute('data-action', 'quest-skip');
      skipBtn.addEventListener('click', () => skipPages());
      btnBar.append(nextBtn, skipBtn);
    } else if (activeQuest && stageMode === 'offer') {
      const acceptBtn = button('接受任务', 'npcdlg-btn-gold is-big');
      acceptBtn.setAttribute('data-action', 'quest-accept');
      acceptBtn.addEventListener('click', () => {
        if (acceptQuest(questState, activeQuest!.id)) {
          float(`已接取任务：${activeQuest!.name}`);
          setStage('after', activeQuest);
          renderView();
        }
      });

      const declineBtn = button('拒绝', 'npcdlg-btn-blue');
      declineBtn.setAttribute('data-action', 'quest-decline');
      declineBtn.addEventListener('click', () => {
        setStage('greet', null, ['……是吗，那等你改变主意了再来找我吧。']);
        renderView();
      });
      btnBar.append(acceptBtn, declineBtn);
    } else if (activeQuest && stageMode === 'done') {
      const finishBtn = button('完成任务', 'npcdlg-btn-gold is-big');
      finishBtn.setAttribute('data-action', 'quest-complete');
      finishBtn.addEventListener('click', () => finishActiveQuest(activeQuest!));
      btnBar.appendChild(finishBtn);
    } else if (stageMode === 'doing' || stageMode === 'after') {
      const okBtn = button('确定', 'npcdlg-btn-gold');
      okBtn.setAttribute('data-action', 'quest-ok');
      okBtn.addEventListener('click', () => {
        setStage('greet', null);
        renderView();
      });
      btnBar.appendChild(okBtn);
    }
    if (btnBar.childElementCount > 0) centerTalk.appendChild(btnBar);

    // 右栏：该 NPC 的任务项 + 专属功能按钮 + 闲聊 + 离开
    const rightMenu = el('div', 'npcdlg-stage-menu');
    rightMenu.setAttribute('role', 'listbox');

    const npcQuests = questsForNpc(questState, npc.id);
    if (npcQuests.length > 0) {
      const qBox = el('div', 'npcdlg-menu-quests');
      for (const q of npcQuests) {
        const status = questStatusOf(questState, q.id);
        const qBtn = button('', `npcdlg-quest-item${activeQuest?.id === q.id ? ' is-selected' : ''}`);
        qBtn.dataset.questId = q.id;
        qBtn.dataset.questStatus = status;
        const ico = el(
          'span',
          `npcdlg-quest-ico is-${status}`,
          status === 'avail' ? '!' : '?',
        );
        const qTitle = el('span', 'npcdlg-quest-title', q.name);
        qBtn.append(ico, qTitle);
        qBtn.addEventListener('click', () => {
          const targetMode: StageMode = status === 'ready' ? 'done' : status === 'avail' ? 'offer' : 'doing';
          setStage(targetMode, q);
          renderView();
        });
        qBox.appendChild(qBtn);
      }
      rightMenu.appendChild(qBox);
    }

    const services = NPC_STAGE_MENUS[npc.id] ?? [];
    for (const item of services) {
      const row = button(item.label, 'npcdlg-menu-btn');
      row.dataset.kind = item.action;
      row.addEventListener('click', () => triggerMenuAction(item.action));
      rightMenu.appendChild(row);
    }

    const chatBtn = button('闲聊', 'npcdlg-menu-btn');
    chatBtn.dataset.kind = 'chat';
    chatBtn.addEventListener('click', () => {
      setStage('greet', null);
      renderView();
    });
    rightMenu.appendChild(chatBtn);

    const leaveBtn = button('离开', 'npcdlg-menu-btn is-leave');
    leaveBtn.dataset.kind = 'leave';
    leaveBtn.addEventListener('click', () => close());
    rightMenu.appendChild(leaveBtn);

    grid.append(leftStage, centerTalk, rightMenu);
    bodyRoot.appendChild(grid);
  }

  function renderList(): void {
    if (view.kind !== 'list') return;
    const body = el('div', 'npcdlg-body');
    listEl = el('div', 'npcdlg-list');
    detailEl = el('div', 'npcdlg-detail');
    body.append(listEl, detailEl);
    bodyRoot.appendChild(body);
    rows = buildRows(view.panel, view.card);
    view = { ...view, index: Math.min(view.index, Math.max(0, rows.length - 1)) };
    paintList();
    renderDetail();
  }

  function renderStat(): void {
    if (view.kind !== 'stat') return;
    const { entry } = view;
    const selectedIndex = view.index;
    const shortage = assignRedShortage(bag);
    const body = el('div', 'npcdlg-body is-single');
    const card = el('div', 'npcdlg-detail');
    const head = detailHeader(entry.view.name, entry.def.rarity, [entry.view.rarityLabel, entry.view.slotLabel, `Lv.${entry.view.level}`, entry.equipped ? '已装备' : '']);
    card.appendChild(head);
    card.appendChild(lines([{ text: `费用：${assignRedCostText()}`, tone: 'gold' }]));
    const grid = el('div', 'npcdlg-stats');
    grid.setAttribute('role', 'listbox');
    RED_STATS.forEach((stat, index) => {
      const node = button('', `npcdlg-stat${index === selectedIndex ? ' is-selected' : ''}`);
      node.dataset.index = String(index);
      node.setAttribute('role', 'option');
      node.setAttribute('aria-selected', index === selectedIndex ? 'true' : 'false');
      node.appendChild(el('span', 'npcdlg-stat-label', RED_STAT_LABELS[stat]));
      node.appendChild(el('span', 'npcdlg-stat-value', `增幅 +0 数值 ${amplifyRedValue(0, entry.def.rarity)}`));
      node.addEventListener('click', () => {
        if (view.kind !== 'stat') return;
        if (view.index === index) confirmStat();
        else {
          view = { ...view, index };
          renderView();
        }
      });
      grid.appendChild(node);
    });
    card.appendChild(grid);
    if (shortage) card.appendChild(el('p', 'npcdlg-reason', shortage));
    if (notice) card.appendChild(el('p', 'npcdlg-reason', notice));
    card.appendChild(actions(confirmButton('赋予', !!shortage, confirmStat), backButton()));
    body.appendChild(card);
    bodyRoot.appendChild(body);
  }

  function renderRepair(): void {
    const policy = repairPolicyFor(npc.id);
    const preview = previewRepair(bag, policy);
    const body = el('div', 'npcdlg-body is-single');
    const card = el('div', 'npcdlg-detail');
    card.appendChild(el('h3', 'npcdlg-detail-name', policy.title));
    const items: Line[] = [
      { text: `需修理 ${preview.count} 件${policy.options.free ? '（免费）' : ''}`, tone: 'gold' },
      { text: `费用 ${formatNumber(preview.cost)} 金币` },
      ...preview.items.slice(0, 8).map((entry) => ({ text: `${entry.view.name} 耐久 ${Math.ceil(entry.instance.durability)} → 100`, tone: 'muted' as const })),
      ...(preview.items.length > 8 ? [{ text: `… 共 ${preview.items.length} 件`, tone: 'muted' as const }] : []),
    ];
    card.appendChild(lines(items));
    if (notice) card.appendChild(el('p', 'npcdlg-reason', notice));
    card.appendChild(actions(confirmButton(preview.count > 0 ? (policy.options.free ? '免费修理' : `修理（${formatNumber(preview.cost)} 金币）`) : '修理', preview.count === 0, doRepair), backButton()));
    body.appendChild(card);
    bodyRoot.appendChild(body);
  }

  function renderMessage(): void {
    if (view.kind !== 'message') return;
    const body = el('div', 'npcdlg-body is-single');
    const card = el('div', 'npcdlg-detail');
    card.appendChild(el('h3', 'npcdlg-detail-name', view.title));
    card.appendChild(el('p', 'npcdlg-message', view.text));
    card.appendChild(actions(backButton('返回')));
    body.appendChild(card);
    bodyRoot.appendChild(body);
  }

  function renderView(): void {
    hideItemTooltip();
    panel.dataset.view = view.kind;
    if (view.kind === 'list') panel.dataset.panel = view.panel;
    else delete panel.dataset.panel;
    listEl = null;
    detailEl = null;
    renderHead();
    bodyRoot.replaceChildren();
    if (view.kind === 'options') renderOptions();
    else if (view.kind === 'list') renderList();
    else if (view.kind === 'stat') renderStat();
    else if (view.kind === 'repair') renderRepair();
    else renderMessage();
  }

  mount.addKeyHandler((event) => {
    if (event.target instanceof HTMLInputElement) return;
    if (furnace) return;
    const code = event.code;
    const isEnter = code === 'Enter' || code === 'NumpadEnter';
    const up = code === 'ArrowUp' || code === 'KeyW';
    const down = code === 'ArrowDown' || code === 'KeyS';
    const left = code === 'ArrowLeft' || code === 'KeyA';
    const right = code === 'ArrowRight' || code === 'KeyD';

    if (view.kind === 'options') {
      if (isEscapeKey(event)) {
        event.preventDefault();
        if (!skipPages()) close();
        return;
      }
      if ((isEnter || code === 'Space') && !guard()) {
        event.preventDefault();
        if (page < pages.length - 1) {
          advancePage();
          return;
        }
        const primary = bodyRoot.querySelector<HTMLButtonElement>('.npcdlg-stage-btns .npcdlg-btn-gold');
        primary?.click();
      }
      return;
    }

    if (code === 'Space') {
      event.preventDefault();
      return;
    }
    if (view.kind === 'list') {
      if (up || down) {
        event.preventDefault();
        select(view.index + (down ? 1 : -1));
      } else if (isEnter) {
        event.preventDefault();
        if (!guard()) confirmRow();
      } else if (isEscapeKey(event) || code === 'Backspace') {
        event.preventDefault();
        back();
      }
      return;
    }
    if (view.kind === 'stat') {
      const current = view;
      const move = (delta: number): void => {
        const count = RED_STATS.length;
        view = { ...current, index: ((current.index + delta) % count + count) % count };
        notice = '';
        renderView();
      };
      if (left || right || up || down) {
        event.preventDefault();
        move(left || up ? -1 : 1);
      } else if (isEnter) {
        event.preventDefault();
        if (!guard()) confirmStat();
      } else if (isEscapeKey(event) || code === 'Backspace') {
        event.preventDefault();
        back();
      }
      return;
    }
    if (isEscapeKey(event) || code === 'Backspace') {
      event.preventDefault();
      back();
    } else if (isEnter) {
      event.preventDefault();
      if (guard()) return;
      if (view.kind === 'repair') doRepair();
      else back();
    }
  });

  renderView();
  return { dispose: close };
}
