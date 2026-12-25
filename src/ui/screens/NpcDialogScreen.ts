/**
 * NPC 对话与任务窗口（参考 Dawnbreak npc.js 样式与流程）：
 * - 右上角统一悬浮圆圈叉叉关闭按钮；
 * - 持久化外框 + 局部更新，切换页面、任务与商店买卖时绝不触发整窗闪烁；
 * - 打开时自动推进「与该 NPC 对话」任务并优先触发可交付 / 可接取任务剧情；
 * - 右侧菜单按 NPC 职能精准呈现（不再每个 NPC 都强行塞出售/购买）；商店左右双栏支持跨分类多选出售；
 * - 剧情对白支持「下一页 ▶」与「跳过 Esc」，末页展示任务目标、带图标的任务奖励与「接受任务 / 完成任务」。
 */

import { RELIC_SHOP } from '../../data/equipment/relics';
import { isBaseProfessionId, isCharacterId, type CharacterId } from '../../data/characters';
import { PROFESSIONS } from '../../data/characters/careers';
import { EQUIPMENT_REGISTRY, SHOP_LOW_EQUIPMENT } from '../../data/equipment';
import { itemIconFor } from '../../data/icons';
import { setEquipmentEdge } from '../equipment-edge';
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
import { renderNpcService, SERVICE_TITLES, type Service } from './NpcServices';
import type { ItemDef, RedStat } from '../../sim/equipment';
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
  createInstance,
  canHaveRedStat,
  repairAll,
  repairCost,
  MAX_DURABILITY,
  sellItems,
  sellPrice,
  EquipmentBag,
} from '../../sim/equipment';
import type { Rng } from '../../sim/rng';
import { button, el, isEscapeKey } from '../dom';
import { TOWN_NPCS, townFacilityLabel, type TownNpc } from '../flow-data';
import { describeLayer, formatNumber, itemViewOf } from '../inventory-data';
import { attachItemTooltip, fillItemDetails, hideItemTooltip } from '../item-tooltip';
import { resourceAmount } from '../resource-amount';
import {
  NPC_ACTION_DEFS,
  applyTradeResult,
  listAssignRed,
  listSellable,
  shopCategory,
  pickOpeningLine,
  listRepairEquipment,
  repairPolicyFor,
  assignRedCostText,
  assignRedShortage,
  type NpcItemEntry,
  type OutcomeTone,
} from '../npc-dialog-data';
import { saleControls } from '../sale-selection';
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
  onAdvanceClass?: (nextClassId: CharacterId) => { ok: boolean; reason?: string } | void;
}

export type NpcDialogHandle = ScreenHandle;

type ListPanel = 'sell' | 'buy' | 'assignRed';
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
  | 'advance'
  | 'jewelry'
  | 'emblems';

interface StageMenuItem {
  readonly label: string;
  readonly action: StageMenuAction;
}

const NPC_STAGE_MENUS: Readonly<Record<string, readonly StageMenuItem[]>> = Object.freeze({
  selia: [],
  kiri: [{ label: '强化', action: 'enhance' }],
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
    { label: '魔法饰品商城', action: 'jewelry' },
  ],
  daphne: [{ label: '徽章商城', action: 'emblems' }],
  grandis: [{ label: '商店', action: 'shop-buy' }],
});

type View =
  | { kind: 'options' }
  | { kind: 'list'; panel: ListPanel; index: number }
  | { kind: 'service'; service: Service }
  | { kind: 'stat'; entry: NpcItemEntry; index: number }
  | { kind: 'repair' }
  | { kind: 'advance' }
  | { kind: 'message'; title: string; text: string };

type Row = { kind: 'item'; entry: NpcItemEntry } | { kind: 'def'; def: ItemDef };
type Line = { text: string | HTMLElement; tone?: 'gold' | 'bad' | 'muted' };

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
  const facilityLabel = townFacilityLabel(npc);
  const inShop = () => view.kind === 'list' && (view.panel === 'buy' || view.panel === 'sell');
  const filters = { buy: '全部', sell: '全部' };
  let shopTier = Math.max(10, Math.min(60, Math.floor(bag.characterLevel / 10) * 10));
  const sale = new Set<string>();
  let reviewing = false;
  const shopScroll = { buy: 0, sell: 0 };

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

  function openFurnace(): void {
    if (disposed || furnace) return;
    notice = '';
    hideItemTooltip();
    mount.wrap.style.display = 'none';
    furnace = showAmplifyFurnaceScreen({
      parent: options.parent,
      bag,
      rng: options.rng,
      onClose: () => {
        furnace = null;
        mount.wrap.style.display = '';
        renderView();
      },
    });
  }

  const float = (text: string | HTMLElement, tone: OutcomeTone = 'good'): void => {
    const node = el('div', `npcdlg-float${tone === 'bad' ? ' is-bad' : tone === 'neutral' ? ' is-neutral' : ''}`);
    node.append(text);
    node.style.setProperty('--n', String(floats % 4));
    floats += 1;
    panel.appendChild(node);
    window.setTimeout(() => node.remove(), 1500);
  };

  const guard = (): boolean => performance.now() - openedAt < OPEN_GUARD_MS;

  // —— 持久化骨架（消除切页闪烁） ——
  const closeBtn = createCloseCircleButton(() => inShop() || view.kind === 'repair' || view.kind === 'service' ? back() : close());
  const headEl = el('div', 'npcdlg-head');
  const headLeftEl = el('div', 'npcdlg-head-left');
  const walletEl = el('div', 'npcdlg-wallet');
  headEl.append(headLeftEl, walletEl);
  const bodyRoot = el('div', 'npcdlg-root');
  panel.append(closeBtn, headEl, bodyRoot);
  mount.stagger();

  const buildRows = (panelKind: ListPanel): Row[] => {
    const ofItems = (entries: readonly NpcItemEntry[]): Row[] => entries.map((entry) => ({ kind: 'item', entry }));
    switch (panelKind) {
      case 'sell':
        return ofItems(listSellable(bag));
      case 'assignRed':
        return ofItems(listAssignRed(bag));
      case 'buy':
        return (shopTier === 0 ? RELIC_SHOP : [...RELIC_SHOP, ...SHOP_LOW_EQUIPMENT].filter(def => def.level >= shopTier && def.level < shopTier + 10))
          .map((def) => ({ kind: 'def', def }));
    }
  };

  const EMPTY_TEXT: Readonly<Record<ListPanel, string>> = Object.freeze({
    sell: '背包里没有可出售的装备',
    buy: '商店暂无商品',
    assignRed: '没有可赋予红字的装备',
  });

  const groupOf = (row: Row): { key: string; label: string } | null => {
    if (row.kind === 'def') return row.def.slot ? { key: row.def.slot, label: SLOT_LABELS[row.def.slot] } : null;
    return null;
  };

  const rarityName = (node: HTMLElement, rarity: ItemDef['rarity']): void => {
    node.classList.add('inv-rarity', `inv-rarity-${rarity}`);
    node.dataset.rarity = rarity;
  };

  function makeIconBox(def: ItemDef, enhance = 0, amplify = 0): HTMLElement {
    const box = el('span', 'npcdlg-row-icon inv-rarity');
    setEquipmentEdge(box, enhance || amplify);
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
        if (view.panel === 'sell') price.append(resourceAmount('gold', sellPrice(def)));
        else if (view.panel === 'assignRed') price.textContent = canHaveRedStat(def) ? '可赋予' : '';
      }
      attachItemTooltip(node, () => ({ bag, item, instance: row.entry.instance }));
    } else if (row.kind === 'def') {
      const def = row.def;
      node.appendChild(makeIconBox(def));
      rarityName(name, def.rarity);
      name.textContent = def.name;
      meta.textContent = `${RARITY_LABELS[def.rarity]} · ${def.slot ? SLOT_LABELS[def.slot] : ''} · Lv.${def.level}`;
      price.append(resourceAmount('gold', buyPrice(def)));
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
    if (inShop()) {
      notice = '';
      if (view.panel === 'sell') view.index = -1;
      renderShop();
      return;
    }
    rows = buildRows(view.panel);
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
      const line = el('li', item.tone ? `is-${item.tone}` : undefined);
      line.append(item.text);
      list.appendChild(line);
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

  function renderSaleOrder(detail: HTMLElement): void {
    const selected = listSellable(bag).filter(entry => sale.has(entry.instance.uid));
    const total = selected.reduce((sum, entry) => sum + sellPrice(entry.def), 0);
    if (reviewing) {
      const list = el('div', 'trade-info trade-review');
      list.append(el('strong', '', '确认出售清单'));
      for (const { def, instance, view: item } of selected) {
        const line = button('', 'trade-review-line');
        line.title = '点击移出清单';
        line.setAttribute('aria-label', '移出 ' + item.name);
        const name = el('span', '', item.name);
        rarityName(name, def.rarity);
        line.append(name, resourceAmount('gold', sellPrice(def)), el('span', '', '×'));
        line.addEventListener('click', () => {
          sale.delete(instance.uid);
          reviewing = sale.size > 0;
          renderShop();
        });
        list.append(line);
      }
      detail.append(list);
    }
    if (!reviewing && selected.length === 1 && selected[0]) {
      const only = selected[0];
      const line = el('span', 'sale-single', '待售 · ' + only.view.name);
      rarityName(line, only.def.rarity);
      detail.append(line);
    }
    const order = el('div', 'trade-order sale-order');
    const price = el('div', 'trade-price', '已选 ' + sale.size + ' 件');
    price.append(resourceAmount('gold', total));
    const clear = button(reviewing ? '返回选择' : '清空', 'btn btn-ghost btn-sm');
    clear.addEventListener('click', () => {
      if (!reviewing) sale.clear();
      reviewing = false;
      renderShop();
    });
    const sell = confirmButton(reviewing ? '确认出售' : sale.size > 1 ? '批量出售' : '出售', false, () => {
      if (!reviewing && sale.size > 1) {
        reviewing = true;
        renderDetail();
        return;
      }
      const result = sellItems(bag.state, bag.wallet, [...sale], EQUIPMENT_REGISTRY);
      if (!result.ok) {
        float(result.reason ?? '出售失败', 'bad');
      } else {
        applyTradeResult(bag, result);
        float(resourceAmount('gold', '+' + formatNumber(result.gold)));
      }
      sale.clear();
      reviewing = false;
      refreshList();
    });
    if (reviewing) order.append(price, sell, clear);
    else order.append(price, clear, sell);
    detail.append(order);
  }

  function renderDetail(): void {
    if (!detailEl) return;
    detailEl.replaceChildren();
    const row = view.kind === 'list' ? rows[view.index] : undefined;
    if (inShop()) {
      if (view.kind === 'list' && view.panel === 'sell') {
        if (!reviewing) {
          const info = el('div', 'trade-info');
          if (row?.kind === 'item') fillItemDetails(info, { bag, instance: row.entry.instance, item: row.entry.view, shopPreview: true });
          else info.append(el('span', 'trade-hint', '可按品级选择，也可横拖勾选一排'));
          detailEl.append(info);
        }
        if (sale.size) renderSaleOrder(detailEl);
        else if (row) detailEl.append(el('span', 'trade-hint', '已取消选择，点击装备可重新勾选'));
        return;
      }
      if (row?.kind !== 'def') {
        detailEl.appendChild(el('span', 'trade-hint', '选择商店装备购买，或选择背包装备出售'));
        return;
      }
      const def = row.def;
      const info = el('div', 'trade-info');
      const instance = createInstance(def, `preview:${def.id}`);
      fillItemDetails(info, { bag, instance, item: itemViewOf(instance), shopPreview: true });
      const order = el('div', 'trade-order');
      const price = el('div', 'trade-price', '单价');
      price.append(resourceAmount('gold', buyPrice(def)));
      order.append(price, confirmButton('购买'));
      detailEl.append(info);
      if (notice) detailEl.appendChild(el('span', 'npcdlg-reason', notice));
      detailEl.append(order);
      return;
    }
    const noticeNode = notice ? el('p', 'npcdlg-reason', notice) : null;
    if (!row) {
      if (noticeNode) detailEl.appendChild(noticeNode);
      return;
    }
    if (row.kind === 'item') {
      const { def, view: item, equipped } = row.entry;
      const meta = [`${item.rarityLabel} · ${item.slotLabel}`, `Lv.${item.level}`, equipped ? '已装备' : '', item.weaponType ?? '', item.elementLabel ?? ''];
      const card = detailHeader(item.name, item.rarity, meta);
      if (view.kind !== 'list') return;
      switch (view.panel) {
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
          { text: resourceAmount('gold', buyPrice(def)), tone: 'gold' },
          ...describeLayer(def.layer).slice(0, 6).map((text) => ({ text })),
        ]),
        actions(confirmButton('购买'), backButton()),
      );
      detailEl.appendChild(card);
      return;
    }
  }

  function chooseStat(): void {
    if (view.kind !== 'list' || view.panel !== 'assignRed') return;
    const row = rows[view.index];
    if (!row || row.kind !== 'item') return;
    notice = '';
    view = { kind: 'stat', entry: row.entry, index: 0 };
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
      case 'buy': {
        if (row.kind !== 'def') return;
        const result = buyItem(bag.state, bag.wallet, row.def, options.nextShopUid());
        if (!result.ok) return fail(result.reason);
        applyTradeResult(bag, result);
        float(resourceAmount('gold', -result.price), 'neutral');
        refreshList();
        return;
      }
      case 'assignRed':
        chooseStat();
        return;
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

  const back = (): void => {
    if (reviewing) {
      reviewing = false;
      renderShop();
      return;
    }
    sale.clear();
    if (options.shopOnly && !inShop()) {
      close();
      return;
    }
    notice = '';
    if (view.kind === 'stat') {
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
        openFurnace();
        return;
      case 'assignRed':
        view = { kind: 'list', panel: action, index: 0 };
        break;
      case 'enchant':
      case 'disassemble':
      case 'emblems':
      case 'jewelry':
        view = { kind: 'service', service: action };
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
      case 'advance':
        view = { kind: 'advance' };
        break;
    }
    renderView();
  }

  function actionTitleOf(): string {
    if (view.kind === 'service') return SERVICE_TITLES[view.service];
    if (view.kind === 'list') {
      if (view.panel === 'buy' || view.panel === 'sell') return '商店';
      return NPC_ACTION_DEFS[view.panel].title;
    }
    if (view.kind === 'stat') return NPC_ACTION_DEFS.assignRed.title;
    if (view.kind === 'repair') return repairPolicyFor(npc.id).title;
    if (view.kind === 'advance') return '职业转职';
    if (view.kind === 'message') return view.title;
    return facilityLabel ?? npc.name;
  }

  function renderWallet(): void {
    walletEl.replaceChildren();
    if (inShop() || view.kind === 'repair' || view.kind === 'service') return;
    renderResources(walletEl);
  }

  function renderResources(target: HTMLElement): void {
    for (const id of [MATERIAL_LUYAN, MATERIAL_MAODUN, MATERIAL_WUSE, 'gold'] as const) {
      const chip = resourceAmount(id, id === 'gold' ? bag.wallet.gold : bag.wallet.materials[id] ?? 0);
      chip.classList.add('npcdlg-chip');
      target.appendChild(chip);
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
    const title = actionTitleOf();
    const hideNpcName = view.kind === 'list' && (view.panel === 'buy' || view.panel === 'sell');
    const titleEl = el('h2', 'npcdlg-name', hideNpcName || facilityLabel || view.kind === 'repair' || view.kind === 'service' ? title : npc.name + ' · ' + title);
    if (!inShop() && view.kind !== 'repair' && view.kind !== 'service') sub.appendChild(backBtn);
    sub.appendChild(titleEl);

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
      el('h2', 'npcdlg-name', facilityLabel ?? npc.name),
      el('span', 'npcdlg-role-inline', npc.role),
    );
    centerTalk.appendChild(titleBar);

    const lastPage = page >= pages.length - 1;
    const bubble = el('button', 'npcdlg-dialogue-box');
    bubble.type = 'button';
    bubble.append(
      el('span', 'npcdlg-speaker', facilityLabel ?? npc.name),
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

    if (npc.id === 'gsd' && options.playerCharacterId && isBaseProfessionId(options.playerCharacterId)) {
      const advBtn = button(bag.characterLevel >= 15 ? '职业转职' : '职业转职 (Lv.15)', 'npcdlg-menu-btn');
      advBtn.dataset.kind = 'advance';
      advBtn.addEventListener('click', () => triggerMenuAction('advance'));
      rightMenu.appendChild(advBtn);
    }

    const chatBtn = button('闲聊', 'npcdlg-menu-btn');
    chatBtn.dataset.kind = 'chat';
    chatBtn.addEventListener('click', () => {
      setStage('greet', null);
      renderView();
    });
    if (!['selia', 'lorien', 'daphne'].includes(npc.id)) rightMenu.appendChild(chatBtn);

    const leaveBtn = button('离开', 'npcdlg-menu-btn is-leave');
    leaveBtn.dataset.kind = 'leave';
    leaveBtn.addEventListener('click', () => close());
    rightMenu.appendChild(leaveBtn);

    grid.append(leftStage, centerTalk, rightMenu);
    bodyRoot.appendChild(grid);
  }

  function renderShop(): void {
    if (view.kind !== 'list') return;
    hideItemTooltip();
    const body = el('div', 'trade-body');
    const panes = el('div', 'trade-panes');
    detailEl = el('div', 'trade-detail');
    detailEl.setAttribute('aria-live', 'polite');
    for (const side of ['buy', 'sell'] as const) {
      const pane = el('section', 'trade-pane');
      pane.dataset.side = side;
      const all = buildRows(side);
      const category = (row: typeof all[number]) => shopCategory((row.kind === 'def' ? row.def : row.entry.def).slot);
      const items = all.filter(row => filters[side] === '全部' || category(row) === filters[side]);
      const bar = el('div', 'trade-bar');
      bar.appendChild(el('strong', '', side === 'buy' ? '商店' : '背包'));
      if (side === 'buy') {
        const levels = el('select', 'trade-level');
        levels.setAttribute('aria-label', '商品等级');
        levels.add(new Option('具名珍品', '0', false, shopTier === 0));
        for (const level of [10,20,30,40,50,60]) {
          const label = level === 60 ? 'LV60' : 'LV' + level + '–' + (level + 5);
          levels.add(new Option(label, String(level), false, level === shopTier));
        }
        levels.onchange = () => {
          shopTier = Number(levels.value);
          if (filters.buy === '特殊' && shopTier < 60) filters.buy = '全部';
          shopScroll.buy = 0;
          reviewing = false;
          notice = '';
          view = { kind:'list', panel:'buy', index:0 };
          renderShop();
          bodyRoot.querySelector<HTMLSelectElement>('.trade-level')?.focus({preventScroll:true});
        };
        bar.appendChild(levels);
      }
      const tabs = el('div', 'trade-tabs');
      for (const label of ['全部', '武器', '防具', '首饰', '特殊']) {
        if (side === 'buy' && label !== '全部' && !all.some(row => category(row) === label)) continue;
        const tab = button(label, 'npcdlg-shop-tab');
        tab.classList.toggle('is-active', filters[side] === label);
        tab.setAttribute('aria-pressed', String(filters[side] === label));
        tab.addEventListener('click', () => {
          reviewing = false;
          filters[side] = label;
          shopScroll[side] = 0;
          notice = '';
          view = { kind: 'list', panel: side, index: side === 'buy' ? 0 : -1 };
          renderShop();
          bodyRoot.querySelector<HTMLButtonElement>(`[data-side="${side}"] .is-active`)?.focus({ preventScroll: true });
        });
        tabs.appendChild(tab);
      }
      bar.appendChild(tabs);
      const grid = el('div', 'trade-grid');
      grid.addEventListener('scroll', () => { if (grid.isConnected) shopScroll[side] = grid.scrollTop; });
      if (view.panel === side) {
        rows = items;
        listEl = grid;
      }
      const activeIndex = view.panel === side ? view.index : -1;
      items.forEach((row, index) => {
        const entry = row.kind === 'item' ? row.entry : undefined;
        const def = row.kind === 'item' ? row.entry.def : row.def;
        const cell = button('', 'trade-cell');
        const price = formatNumber(entry ? sellPrice(def) : buyPrice(def));
        cell.setAttribute('aria-label', `${def.name} · ${price} 金币`);
        cell.classList.toggle('is-selected', index === activeIndex);
        cell.dataset.index = String(index);
        cell.appendChild(makeIconBox(def, entry?.view.enhance, entry?.view.amplify));
        if (!entry) cell.appendChild(el('span', 'trade-level-label', 'Lv' + def.level));
        if (!entry) cell.addEventListener('click', () => {
          reviewing = false;
          listEl?.querySelector('.is-selected')?.classList.remove('is-selected');
          listEl = grid;
          rows = items;
          view = { kind: 'list', panel: side, index };
          select(index);
        });
        grid.appendChild(cell);
      });
      if (!items.length) grid.appendChild(el('p', 'trade-empty', side === 'buy' ? '暂无商品' : '暂无可出售的装备'));
      else for (let i = items.length; i < 30; i++) grid.appendChild(el('span', 'trade-vacant'));
      if (side === 'sell') {
        const slots = items.flatMap(row => row.kind === 'item'
          ? [{ uid: row.entry.instance.uid, rarity: row.entry.def.rarity }] : []);
        bar.append(saleControls(grid, slots, sale, index => {
          reviewing = false;
          notice = '';
          listEl?.querySelector('.is-selected')?.classList.remove('is-selected');
          listEl = grid;
          rows = items;
          view = { kind: 'list', panel: 'sell', index };
          renderDetail();
        }));
      }
      pane.append(bar, grid);
      panes.appendChild(pane);
    }
    const footer = el('div', 'trade-footer');
    footer.append(el('span', 'sale-guide', '按品级选择当前分类 · 横拖连续勾选或取消'));
    renderResources(footer);
    panes.insertBefore(detailEl, panes.lastElementChild);
    body.append(panes, footer);
    bodyRoot.replaceChildren(body);
    body.querySelectorAll<HTMLElement>('.trade-grid').forEach((grid, i) => {
      grid.scrollTop = i === 0 ? shopScroll.buy : shopScroll.sell;
    });
    renderDetail();
  }

  function renderList(): void {
    if (view.kind !== 'list') return;
    if (inShop()) return renderShop();
    const body = el('div', 'npcdlg-body');
    listEl = el('div', 'npcdlg-list');
    detailEl = el('div', 'npcdlg-detail');
    body.append(listEl, detailEl);
    bodyRoot.appendChild(body);
    rows = buildRows(view.panel);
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
    const selected = new Set<string>();
    const filters = ['全部', '已穿戴', '背包'] as const;
    let active: typeof filters[number] = '全部';
    const body = el('div', 'repair-body');
    const tabs = el('nav', 'character-tabs repair-tabs');
    tabs.setAttribute('aria-label', '修理装备范围');
    const toggle = button('全选', 'repair-toggle');
    const header = el('div', 'repair-header');
    header.append(tabs, toggle);
    const grid = el('div', 'repair-grid');
    const detail = el('div', 'repair-detail');
    const content = el('div', 'repair-content');
    content.append(grid, detail);
    const footer = el('div', 'repair-footer');
    const balance = el('div', 'repair-balance');
    const total = el('div', 'repair-total');
    total.setAttribute('aria-live', 'polite');
    const submit = button('修理所选', 'repair-submit');
    footer.append(balance, total, submit);
    body.append(header, content, footer);
    bodyRoot.appendChild(body);

    function showDetail(entry: NpcItemEntry): void {
      const { instance, def, view: item, equipped } = entry;
      const fee = repairCost(instance, def, policy.options);
      const name = el('strong', 'repair-name inv-rarity', item.name);
      name.dataset.rarity = def.rarity;
      const durability = el('div', 'repair-line', '耐久度');
      const current = Math.floor(instance.durability);
      durability.append(el('strong', '', current < MAX_DURABILITY ? current + ' → ' + MAX_DURABILITY : '已满'));
      const cost = el('div', 'repair-line', '修理费用');
      cost.append(fee ? resourceAmount('gold', fee) : el('strong', '', current < MAX_DURABILITY ? '免费' : '—'));
      detail.replaceChildren(makeIconBox(def, item.enhance, item.amplify), name,
        el('span', 'repair-meta', 'LV' + item.level + ' ' + item.slotLabel + ' · ' + (equipped ? '已穿戴' : '背包')),
        durability, cost);
    }

    function draw(): void {
      const entries = listRepairEquipment(bag).filter(entry =>
        active === '全部' || entry.equipped === (active === '已穿戴'));
      const damaged = entries.filter(entry => entry.instance.durability < MAX_DURABILITY);
      const cells = new Map<string, HTMLButtonElement>();
      selected.clear();
      grid.replaceChildren();
      tabs.replaceChildren();
      for (const filter of filters) {
        const tab = button(filter, 'character-tab');
        tab.classList.toggle('is-active', active === filter);
        tab.setAttribute('aria-pressed', String(active === filter));
        tab.onclick = () => {
          active = filter;
          draw();
          tabs.querySelector<HTMLButtonElement>('.is-active')?.focus();
        };
        tabs.append(tab);
      }
      const updateSelection = (): void => {
        let fee = 0;
        for (const { instance, def } of damaged) {
          const checked = selected.has(instance.uid);
          cells.get(instance.uid)?.setAttribute('aria-pressed', String(checked));
          if (checked) fee += repairCost(instance, def, policy.options);
        }
        toggle.disabled = !damaged.length;
        toggle.textContent = damaged.length && selected.size === damaged.length ? '取消全选' : '全选';
        balance.replaceChildren('持有', resourceAmount('gold', bag.wallet.gold));
        total.replaceChildren('已选 ' + selected.size + ' 件', resourceAmount('gold', fee));
        submit.disabled = !selected.size || fee > bag.wallet.gold;
        submit.textContent = fee > bag.wallet.gold ? '金币不足' : '修理所选';
      };
      toggle.onclick = () => {
        if (selected.size === damaged.length) selected.clear();
        else for (const entry of damaged) selected.add(entry.instance.uid);
        updateSelection();
      };
      for (const entry of entries) {
        const { instance, def, view: item } = entry;
        const full = instance.durability >= MAX_DURABILITY;
        const cell = button('', 'repair-cell');
        cell.setAttribute('aria-label', item.name + '，耐久 ' + Math.floor(instance.durability));
        cell.setAttribute('aria-disabled', String(full));
        const bar = el('span', 'repair-durability');
        const ratio = instance.durability / MAX_DURABILITY;
        bar.style.width = ratio * 100 + '%';
        bar.style.background = ratio < .25 ? '#ff7968' : ratio < .6 ? '#edb557' : '#7fe2c0';
        cell.append(makeIconBox(def, item.enhance, item.amplify), bar);
        cell.onpointerenter = cell.onfocus = () => showDetail(entry);
        cell.onclick = () => {
          showDetail(entry);
          if (full) return;
          if (selected.has(instance.uid)) selected.delete(instance.uid);
          else selected.add(instance.uid);
          updateSelection();
        };
        cells.set(instance.uid, cell);
        grid.append(cell);
      }
      const capacity = Math.max(20, Math.ceil(entries.length / 5) * 5);
      for (let i = entries.length; i < capacity; i++) grid.append(el('span', 'repair-vacant'));
      grid.scrollTop = 0;
      if (damaged.length) showDetail(damaged[0]!);
      else detail.replaceChildren(el('strong', '', entries.length ? '装备耐久已满' : '暂无装备'));
      updateSelection();
    }

    submit.onclick = () => {
      if (submit.disabled || !selected.size) return;
      const result = repairAll(bag.state, bag.wallet, EQUIPMENT_REGISTRY, { ...policy.options, uids: selected });
      if (!result.ok) {
        float(result.reason ?? '无法修理', 'bad');
        return;
      }
      applyTradeResult(bag, result);
      draw();
      float('已修理 ' + result.items.length + ' 件装备', 'good');
    };
    draw();
  }

  function renderAdvance(): void {
    const body = el('div', 'npcdlg-body is-single');
    const card = el('div', 'npcdlg-detail');
    const baseId = options.playerCharacterId;
    const profession = baseId && isBaseProfessionId(baseId) ? PROFESSIONS.find((entry) => entry.id === baseId) : undefined;
    if (!profession) {
      card.appendChild(el('h3', 'npcdlg-detail-name', '职业转职'));
      card.appendChild(el('p', 'npcdlg-message', '当前角色已完成转职或无法识别基础职业。'));
      card.appendChild(actions(backButton('返回')));
      body.appendChild(card);
      bodyRoot.appendChild(body);
      return;
    }

    card.appendChild(el('h3', 'npcdlg-detail-name', `${profession.name} · 职业转职`));
    if (bag.characterLevel < 15) {
      card.appendChild(el('p', 'npcdlg-message', `需要达到 Lv.15 才可开启转职（当前 Lv.${bag.characterLevel}）。`));
      card.appendChild(actions(backButton('返回')));
      body.appendChild(card);
      bodyRoot.appendChild(body);
      return;
    }

    card.appendChild(el('p', 'npcdlg-message', '请选择要转职的开放进阶职业分支（转职后将自动重置技能栏位并保留背包物品）：'));
    const list = el('div', 'npcdlg-advance-list');
    for (const career of profession.careers) {
      const row = el('div', 'npcdlg-card');
      row.appendChild(el('strong', '', career.name));
      row.appendChild(el('p', 'npcdlg-message', career.style));
      row.appendChild(el('p', 'npcdlg-message', `代表技能：${career.skills.join(' / ')}`));
      const openTarget = career.combatId && isCharacterId(career.combatId) ? career.combatId : undefined;
      const btn = button(openTarget ? `转职为${career.name}` : '暂未开放', 'npcdlg-btn is-primary');
      btn.disabled = !openTarget;
      if (openTarget) {
        btn.addEventListener('click', () => {
          const res = options.onAdvanceClass?.(openTarget);
          if (res && !res.ok) {
            float(res.reason ?? '转职失败', 'bad');
            return;
          }
          close();
        });
      }
      row.appendChild(btn);
      list.appendChild(row);
    }
    card.appendChild(list);
    card.appendChild(actions(backButton('返回')));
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
    panel.classList.toggle('is-trade', inShop());
    closeBtn.setAttribute('aria-label', inShop() || view.kind === 'repair' || view.kind === 'service' ? '返回对话' : '关闭');
    if (view.kind === 'list') panel.dataset.panel = view.panel;
    else delete panel.dataset.panel;
    listEl = null;
    detailEl = null;
    renderHead();
    bodyRoot.replaceChildren();
    if (view.kind === 'options') renderOptions();
    else if (view.kind === 'list') renderList();
    else if (view.kind === 'stat') renderStat();
    else if (view.kind === 'service') renderNpcService(bodyRoot, view.service, bag, options.nextShopUid);
    else if (view.kind === 'repair') renderRepair();
    else if (view.kind === 'advance') renderAdvance();
    else renderMessage();
  }

  mount.addKeyHandler((event) => {
    if (event.target instanceof HTMLInputElement) return;
    if (furnace) return;
    const code = event.code;
    if (view.kind === 'repair' || view.kind === 'service') {
      if (isEscapeKey(event) || code === 'Backspace' || code === 'KeyX') {
        event.preventDefault();
        back();
      } else if (event.repeat && (code === 'Enter' || code === 'Space')) event.preventDefault();
      return;
    }
    const isEnter = code === 'Enter' || code === 'NumpadEnter';
    const up = code === 'ArrowUp' || code === 'KeyW';
    const down = code === 'ArrowDown' || code === 'KeyS';
    const left = code === 'ArrowLeft' || code === 'KeyA';
    const right = code === 'ArrowRight' || code === 'KeyD';

    if (inShop()) {
      if (isEscapeKey(event) || code === 'KeyX' || code === 'Backspace') {
        event.preventDefault();
        back();
      } else if (up || down || left || right) {
        const target = event.target;
        if (!(target instanceof HTMLElement) || !target.matches('.trade-cell')) return;
        event.preventDefault();
        const grid = target.parentElement!;
        const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
        const step = up ? -columns : down ? columns : left ? -1 : 1;
        const next = grid.children[Number(target.dataset.index) + step];
        if (next instanceof HTMLButtonElement) next.focus();
      } else if (event.repeat && (isEnter || code === 'Space')) event.preventDefault();
      return;
    }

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
      back();
    }
  });

  renderView();
  return { dispose: close };
}
