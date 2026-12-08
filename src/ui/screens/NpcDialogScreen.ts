/**
 * NPC 对话框（Space 走近 NPC / 点击画布 NPC 方块 / 城镇 dock 按钮）：docs/design/npc-dialogue-spec.md §2，
 * 接口见 docs/api/ui.md §12。
 *
 * - 顶部：NPC 名 + 角色（TOWN_NPCS.role）+ 每次随机一句 openingLines；下面是 NPC_DIALOGUES[id].options 顺序的选项列表；
 * - 键盘：↑↓（或 W / S）选、数字键 1–9 直达、Enter 确认、Esc 关闭；进了面板后 Esc = 先退回选项列表（只关对话框，不回标题）；
 * - 选项 kind → 面板（dispatch 按 NpcAction 穷举，npc-dialog-data.ts 的 NPC_ACTION_FOR_KIND 守护完整性）：
 *   sell 出售 · buy 购买 · enhance 强化 · amplify 增幅 · assignRed / twistRed 红字 · disassemble 分解 · repair 一键修理 ·
 *   enchant 附魔 · shop / materials 一期占位「即将开放」· skillWindow 技能窗口 · training 修炼场 · none 显示 hint · leave 关闭；
 * - 背包 = flow.bagFor(characterId) 的 EquipmentBag：出售 / 购买 / 分解 / 修理走 trade.ts 纯函数，结果用 applyTradeResult 写回；
 *   强化 / 增幅 / 红字 / 附魔直接调 EquipmentBag 的方法（它们自己扣费 + 替换实例）；rng 由流程层给（带种子）。
 * - 不用 alert / confirm：失败原因（金币不足等）显示在详情卡里，成功 / 结果用面板内飘字；
 * - 样式在 panels.css，全部 .npcdlg- 前缀，不碰 HUD 皮肤。
 */

import { EQUIPMENT_REGISTRY, SHOP_LOW_EQUIPMENT } from '../../data/equipment';
import type { NpcDialogue, NpcOption } from '../../data/npcs';
import type { EnchantDef, ItemDef, RedStat } from '../../sim/equipment';
import {
  BUY_PRICE_MULTIPLIER,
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
  previewAmplify,
  previewEnhance,
  repairAll,
  sellItem,
  sellPrice,
  EquipmentBag,
} from '../../sim/equipment';
import type { Rng } from '../../sim/rng';
import { button, el, isEscapeKey } from '../dom';
import type { TownNpc } from '../flow-data';
import { describeLayer, formatNumber } from '../inventory-data';
import {
  NPC_ACTION_DEFS,
  NPC_ACTION_FOR_KIND,
  amplifyFailureText,
  amplifyOutcomeText,
  applyTradeResult,
  describeEnchant,
  enhanceFailureText,
  enhanceOutcomeText,
  listAmplifiable,
  listApplicableCards,
  listAssignRed,
  listDisassemblable,
  listEnchantable,
  listEnhanceable,
  listRedStat,
  listSellable,
  pickOpeningLine,
  previewRepair,
  repairPolicyFor,
  type NpcItemEntry,
  type OutcomeTone,
} from '../npc-dialog-data';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import '../panels.css';

export interface NpcDialogOptions extends ScreenOptions {
  npc: TownNpc;
  dialogue: NpcDialogue;
  /** 当前角色背包（flow.bagFor）；交易后直接写回它 */
  bag: EquipmentBag;
  /** 强化 / 增幅的随机（流程层提供，带种子） */
  rng: Rng;
  /** 购买到背包的新实例 uid（与背包自己的序列不冲突） */
  nextShopUid: () => string;
  onClose: () => void;
  /** skillWindow：关闭对话后打开技能窗口 */
  onOpenSkillWindow?: () => void;
  /** training：关闭对话后进训练场 */
  onEnterTraining?: () => void;
}

export type NpcDialogHandle = ScreenHandle;

type ListPanel = 'sell' | 'buy' | 'enhance' | 'amplify' | 'assignRed' | 'twistRed' | 'disassemble' | 'enchant-cards' | 'enchant-items';

type View =
  | { kind: 'options' }
  | { kind: 'list'; panel: ListPanel; index: number; card?: EnchantDef }
  | { kind: 'stat'; panel: 'assignRed' | 'twistRed'; entry: NpcItemEntry; index: number }
  | { kind: 'repair' }
  | { kind: 'message'; title: string; text: string };

type Row = { kind: 'item'; entry: NpcItemEntry } | { kind: 'def'; def: ItemDef } | { kind: 'card'; card: EnchantDef };

/** 详情卡里的一行文字（gold = 香槟金强调，bad = 危险 / 失败原因，muted = 灰字说明） */
type Line = { text: string; tone?: 'gold' | 'bad' | 'muted' };

const RED_STATS: readonly RedStat[] = ['str', 'int', 'vit', 'spr'];
const OPEN_GUARD_MS = 150;

export function showNpcDialogScreen(options: NpcDialogOptions): NpcDialogHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-modal', panelClassName: 'dialog-panel npcdlg-panel' });
  const { panel } = mount;
  const bag = options.bag;
  const dialogue = options.dialogue;
  const npc = options.npc;
  panel.dataset.npc = npc.id;

  const openedAt = performance.now();
  let disposed = false;
  let opening = pickOpeningLine(dialogue, options.rng);
  let notice = '';
  let optionIndex = 0;
  let view: View = { kind: 'options' };
  let rows: Row[] = [];
  let listEl: HTMLElement | null = null;
  let detailEl: HTMLElement | null = null;
  let floats = 0;

  // 打开对话框的按钮（dock）若保留焦点，Enter / Space 会再次触发它：先移走焦点
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    mount.dispose();
    options.onClose();
  };

  /** 飘字（面板内，1.5s 后移除；同时最多叠 4 条） */
  const float = (text: string, tone: OutcomeTone = 'good'): void => {
    const node = el('div', `npcdlg-float${tone === 'bad' ? ' is-bad' : tone === 'neutral' ? ' is-neutral' : ''}`, text);
    node.style.setProperty('--n', String(floats % 4));
    floats += 1;
    panel.appendChild(node);
    window.setTimeout(() => node.remove(), 1500);
  };

  const guard = (): boolean => performance.now() - openedAt < OPEN_GUARD_MS;

  // ---------------------------------------------------------------- 行 / 列表

  const buildRows = (panelKind: ListPanel, card?: EnchantDef): Row[] => {
    const ofItems = (entries: readonly NpcItemEntry[]): Row[] => entries.map((entry) => ({ kind: 'item', entry }));
    switch (panelKind) {
      case 'sell':
        return ofItems(listSellable(bag));
      case 'disassemble':
        return ofItems(listDisassemblable(bag));
      case 'enhance':
        return ofItems(listEnhanceable(bag));
      case 'amplify':
        return ofItems(listAmplifiable(bag));
      case 'assignRed':
        return ofItems(listAssignRed(bag));
      case 'twistRed':
        return ofItems(listRedStat(bag));
      case 'buy':
        return SHOP_LOW_EQUIPMENT.map((def) => ({ kind: 'def', def }));
      case 'enchant-cards':
        return listApplicableCards(bag).map((entry) => ({ kind: 'card', card: entry }));
      case 'enchant-items':
        return card ? ofItems(listEnchantable(bag, card)) : ofItems(listEnchantable(bag));
    }
  };

  const EMPTY_TEXT: Readonly<Record<ListPanel, string>> = Object.freeze({
    sell: '背包里没有可以出售的装备（身上穿着的请先脱下）。',
    buy: '商店暂无陈列。',
    enhance: '没有可强化的装备（武器 + 防具 5 件，非红字，未到 +15）。',
    amplify: '没有红字装备——需要先「赋予红字」（55 级以上紫色 / 粉色装备）。',
    assignRed: '没有可以赋予红字的装备（55 级以上紫色 / 粉色，未强化，无红字）。',
    twistRed: '没有红字装备。',
    disassemble: '背包里没有可以分解的装备（身上穿着的请先脱下）。',
    'enchant-cards': '没有可用的附魔卡片（或没有能附的装备）。',
    'enchant-items': '没有这张卡能附的装备。',
  });

  /** 分组标题（商店按部位、卡片按适用部位） */
  const groupOf = (row: Row): { key: string; label: string } | null => {
    if (row.kind === 'def') return row.def.slot ? { key: row.def.slot, label: SLOT_LABELS[row.def.slot] } : null;
    if (row.kind === 'card') return { key: row.card.slots.join('+'), label: row.card.slots.map((slot) => SLOT_LABELS[slot]).join(' / ') };
    return null;
  };

  const rarityName = (node: HTMLElement, rarity: ItemDef['rarity']): void => {
    node.classList.add('inv-rarity', `inv-rarity-${rarity}`);
    node.dataset.rarity = rarity;
  };

  function rowNode(row: Row): HTMLButtonElement {
    const node = button('', 'npcdlg-row');
    node.setAttribute('role', 'option');
    const name = el('span', 'npcdlg-row-name');
    const meta = el('span', 'npcdlg-row-meta');
    const price = el('span', 'npcdlg-row-price');
    if (row.kind === 'item') {
      const { view: item, def, equipped } = row.entry;
      rarityName(name, item.rarity);
      name.textContent = item.name;
      if (item.enhance > 0) name.appendChild(el('span', 'inv-plus', `+${item.enhance}`));
      if (item.amplify > 0) name.appendChild(el('span', 'inv-plus is-amplify', `+${item.amplify}`));
      if (item.redStatLabel) name.appendChild(el('span', 'inv-plus is-amplify', item.redStatLabel.replace('异次元', '红字·')));
      meta.textContent = `${item.rarityLabel} · ${item.slotLabel} · Lv ${item.level}${equipped ? ' · 已装备' : ''}`;
      if (view.kind === 'list') {
        if (view.panel === 'sell') price.textContent = `${formatNumber(sellPrice(def))} 金币`;
        else if (view.panel === 'disassemble') price.textContent = `晶块 ×${disassembleYield(def)}`;
        else if (view.panel === 'enhance') price.textContent = `+${item.enhance}`;
        else if (view.panel === 'amplify') price.textContent = `+${item.amplify}`;
        else if (view.panel === 'assignRed') price.textContent = canHaveRedStat(def) ? '可赋予' : '';
        else if (view.panel === 'twistRed') price.textContent = item.redStatLabel ?? '';
      }
    } else if (row.kind === 'def') {
      const def = row.def;
      rarityName(name, def.rarity);
      name.textContent = def.name;
      meta.textContent = `${RARITY_LABELS[def.rarity]} · ${def.slot ? SLOT_LABELS[def.slot] : ''} · Lv ${def.level}${def.stub ? ' · ※ 占位' : ''}`;
      price.textContent = `${formatNumber(buyPrice(def))} 金币`;
    } else {
      name.textContent = row.card.name;
      meta.textContent = `适用：${row.card.slots.map((slot) => SLOT_LABELS[slot]).join(' / ')}${row.card.stub ? ' · ※ 占位' : ''}`;
      price.textContent = describeEnchant(row.card).join(' ');
    }
    node.append(name, meta, price);
    return node;
  }

  /** 把 rows 画进列表容器（分组标题 + 行）；只重建列表内容，不动面板直接子元素（不重播入场动效） */
  const paintList = (): void => {
    if (!listEl || view.kind !== 'list') return;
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

  /** 交易 / 强化后列表变了：重建行、夹住选中下标 */
  const refreshList = (): void => {
    if (view.kind !== 'list') return;
    rows = buildRows(view.panel, view.card);
    view = { ...view, index: Math.min(view.index, Math.max(0, rows.length - 1)) };
    paintList();
    renderDetail();
    renderWallet();
  };

  // ---------------------------------------------------------------- 详情 / 动作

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
      const node = el('li', item.tone ? `is-${item.tone}` : undefined, item.text);
      list.appendChild(node);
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

  /** 列表面板的确认按钮（强化 / 出售 / 分解 / 附魔 …）；handler 缺省 = 确认当前选中行 */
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
      const meta = [`${item.rarityLabel} · ${item.slotLabel}`, `Lv ${item.level}`, equipped ? '已装备' : '', item.weaponType ?? '', item.elementLabel ?? ''];
      const card = detailHeader(item.name + (item.enhance > 0 ? ` +${item.enhance}` : '') + (item.amplify > 0 ? ` +${item.amplify}` : ''), item.rarity, meta);
      if (view.kind !== 'list') return;
      switch (view.panel) {
        case 'sell':
          card.append(lines([{ text: `售价 ${formatNumber(sellPrice(def))} 金币`, tone: 'gold' }, { text: '品级基础价 × 等级系数（level / 60，取整到 10）', tone: 'muted' }]), actions(confirmButton('出售'), backButton()));
          break;
        case 'disassemble':
          card.append(lines([{ text: `可获得 无色小晶块 ×${disassembleYield(def)}`, tone: 'gold' }]), actions(confirmButton('分解'), backButton()));
          break;
        case 'enhance': {
          const preview = previewEnhance(instance, def, bag.wallet);
          card.append(
            lines([
              { text: `当前 +${instance.enhance} → 目标 +${preview.target}`, tone: 'gold' },
              { text: `成功率 ${preview.rate}%` },
              { text: `失败：${enhanceFailureText(preview.target)}` },
              { text: `费用：炉岩碳 ×${formatNumber(preview.cost.luyan)} · 金币 ${formatNumber(preview.cost.gold)}` },
              { text: `无视防御攻击力 ${preview.ignoreNow} → ${preview.ignoreNext}`, tone: 'muted' },
            ]),
          );
          if (!preview.ok) card.appendChild(el('p', 'npcdlg-reason', preview.reason ?? ''));
          card.appendChild(actions(confirmButton('强化', !preview.ok), backButton()));
          break;
        }
        case 'amplify': {
          const preview = previewAmplify(instance, def, bag.wallet);
          const red = instance.redStat ? RED_STAT_LABELS[instance.redStat] : '';
          card.append(
            lines([
              { text: `当前 +${instance.amplify} → 目标 +${preview.target}`, tone: 'gold' },
              { text: `${red} ${preview.redNow} → ${preview.redNext}` },
              { text: `成功率 ${preview.rate}%` },
              { text: `失败：${amplifyFailureText(preview.target)}` },
              { text: `费用：矛盾的结晶体 ×${formatNumber(preview.cost.maodun)} · 金币 ${formatNumber(preview.cost.gold)}` },
              { text: `无视防御攻击力 ${preview.ignoreNow} → ${preview.ignoreNext}`, tone: 'muted' },
            ]),
          );
          if (!preview.ok) card.appendChild(el('p', 'npcdlg-reason', preview.reason ?? ''));
          card.appendChild(actions(confirmButton('增幅', !preview.ok), backButton()));
          break;
        }
        case 'assignRed': {
          const next = amplifyRedValue(0, def.rarity);
          card.append(lines([{ text: '可赋予：异次元力量 / 智力 / 体力 / 精神（四选一）', tone: 'muted' }, { text: `增幅 +0 红字数值 ${next}` }]), actions(actionButton('选择属性 →', chooseStat), backButton()));
          break;
        }
        case 'twistRed': {
          card.append(
            lines([{ text: `当前红字：${item.redStatLabel ?? ''}`, tone: 'gold' }, { text: '扭曲后增幅等级保留；改变属性类型', tone: 'muted' }]),
            actions(actionButton('选择新属性 →', chooseStat), backButton()),
          );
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
      const card = detailHeader(def.name, def.rarity, [RARITY_LABELS[def.rarity], def.slot ? SLOT_LABELS[def.slot] : '', `Lv ${def.level}`, def.weaponType ?? '', def.stub ? '数值 ※ 占位' : '']);
      card.append(
        lines([
          { text: `买价 ${formatNumber(buyPrice(def))} 金币`, tone: 'gold' },
          { text: `= 售价 ${formatNumber(sellPrice(def))} × ${BUY_PRICE_MULTIPLIER}；购买后放入背包`, tone: 'muted' },
          ...describeLayer(def.layer).slice(0, 6).map((text) => ({ text })),
        ]),
        actions(confirmButton('购买'), backButton()),
      );
      detailEl.appendChild(card);
      return;
    }
    const cardDef = row.card;
    const card = detailHeader(cardDef.name, 'ss', [`Tier ${cardDef.tier}`, cardDef.slots.map((slot) => SLOT_LABELS[slot]).join(' / '), cardDef.stub ? '数值 ※ 占位' : '']);
    card.append(lines(describeEnchant(cardDef).map((text) => ({ text }))), actions(actionButton('选这张卡 → 选装备', pickCard), backButton()));
    detailEl.appendChild(card);
  }

  function chooseStat(): void {
    if (view.kind !== 'list' || (view.panel !== 'assignRed' && view.panel !== 'twistRed')) return;
    const row = rows[view.index];
    if (!row || row.kind !== 'item') return;
    notice = '';
    view = { kind: 'stat', panel: view.panel, entry: row.entry, index: 0 };
    render();
  }

  function pickCard(): void {
    if (view.kind !== 'list' || view.panel !== 'enchant-cards') return;
    const row = rows[view.index];
    if (!row || row.kind !== 'card') return;
    notice = '';
    view = { kind: 'list', panel: 'enchant-items', card: row.card, index: 0 };
    render();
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
        float(`-${formatNumber(result.price)} 金币 · 已放入背包`, 'neutral');
        refreshList();
        return;
      }
      case 'disassemble': {
        if (row.kind !== 'item') return;
        const result = disassembleItem(bag.state, bag.wallet, row.entry.instance.uid, EQUIPMENT_REGISTRY);
        if (!result.ok) return fail(result.reason);
        applyTradeResult(bag, result);
        float(`获得无色小晶块 ×${result.amount}`);
        refreshList();
        return;
      }
      case 'enhance': {
        if (row.kind !== 'item') return;
        const result = bag.enhance(row.entry.instance.uid, options.rng);
        const outcome = enhanceOutcomeText(result);
        float(outcome.text, outcome.tone);
        notice = result.outcome === 'rejected' ? (result.preview.reason ?? '') : '';
        refreshList();
        return;
      }
      case 'amplify': {
        if (row.kind !== 'item') return;
        const result = bag.amplify(row.entry.instance.uid, options.rng);
        const outcome = amplifyOutcomeText(result);
        float(outcome.text, outcome.tone);
        notice = result.outcome === 'rejected' ? (result.preview.reason ?? '') : '';
        refreshList();
        return;
      }
      case 'assignRed':
      case 'twistRed':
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
        float(`附魔成功：${view.card.name}`);
        view = { kind: 'list', panel: 'enchant-cards', index: 0 };
        notice = '';
        render();
        return;
      }
    }
  }

  function confirmStat(): void {
    if (view.kind !== 'stat') return;
    const stat = RED_STATS[view.index];
    if (!stat) return;
    const uid = view.entry.instance.uid;
    if (view.panel === 'assignRed') {
      try {
        bag.assignRed(uid, stat);
      } catch (error) {
        notice = error instanceof Error ? error.message : String(error);
        renderDetail();
        return;
      }
      float(`已赋予 ${RED_STAT_LABELS[stat]}`);
    } else {
      const result = bag.twist(uid, stat);
      if (!result.ok) {
        notice = result.reason ?? '无法扭曲';
        renderDetail();
        return;
      }
      float(`红字已扭曲为 ${RED_STAT_LABELS[stat]}`);
    }
    notice = '';
    view = { kind: 'list', panel: view.panel, index: 0 };
    render();
  }

  function doRepair(): void {
    const policy = repairPolicyFor(npc.id);
    const result = repairAll(bag.state, bag.wallet, EQUIPMENT_REGISTRY, policy.options);
    if (!result.ok) {
      notice = result.reason ?? '无法修理';
      renderDetail();
      return;
    }
    applyTradeResult(bag, result);
    const free = policy.options.free === true;
    view = { kind: 'message', title: policy.title, text: free ? `已免费修理 ${result.items.length} 件武器，耐久回满。` : `已修理 ${result.items.length} 件装备，花费 ${formatNumber(result.cost)} 金币，耐久回满。` };
    notice = '';
    render();
    float(free ? '免费修理完成' : `-${formatNumber(result.cost)} 金币`, 'neutral');
  }

  // ---------------------------------------------------------------- 视图

  const back = (): void => {
    notice = '';
    if (view.kind === 'list' && view.panel === 'enchant-items') {
      view = { kind: 'list', panel: 'enchant-cards', index: 0 };
    } else if (view.kind === 'list' && view.panel === 'enchant-cards') {
      view = { kind: 'options' };
    } else if (view.kind === 'stat') {
      view = { kind: 'list', panel: view.panel, index: 0 };
    } else {
      view = { kind: 'options' };
    }
    render();
  };

  function chooseOption(index: number): void {
    const option: NpcOption | undefined = dialogue.options[index];
    if (!option) return;
    optionIndex = index;
    const action = NPC_ACTION_FOR_KIND[option.kind];
    switch (action) {
      case 'close':
        close();
        return;
      case 'sell':
      case 'buy':
      case 'enhance':
      case 'amplify':
      case 'assignRed':
      case 'twistRed':
      case 'disassemble':
        view = { kind: 'list', panel: action, index: 0 };
        break;
      case 'enchant':
        view = { kind: 'list', panel: 'enchant-cards', index: 0 };
        break;
      case 'repair':
        view = { kind: 'repair' };
        break;
      case 'placeholder-shop':
      case 'placeholder-materials':
        view = { kind: 'message', title: NPC_ACTION_DEFS[action].title, text: NPC_ACTION_DEFS[action].placeholder ?? '即将开放' };
        break;
      case 'show-hint':
        view = { kind: 'message', title: option.label, text: option.hint ?? '该功能一期未开放。' };
        break;
      case 'open-skill-window':
        if (options.onOpenSkillWindow) {
          options.onOpenSkillWindow();
          return;
        }
        view = { kind: 'message', title: option.label, text: '技能窗口尚未接入。' };
        break;
      case 'enter-training':
        if (options.onEnterTraining) {
          options.onEnterTraining();
          return;
        }
        view = { kind: 'message', title: option.label, text: '修炼场尚未接入。' };
        break;
      default:
        view = { kind: 'message', title: option.label, text: '该功能一期未开放。' };
    }
    notice = '';
    render();
  }

  const LIST_PANEL_TITLE: Partial<Record<ListPanel, string>> = Object.freeze({ 'enchant-cards': '附魔 · 选卡片', 'enchant-items': '附魔 · 选装备', assignRed: '赋予红字', twistRed: '扭曲红字' });

  function actionTitleOf(): { title: string; note: string } {
    if (view.kind === 'list') {
      if (view.panel === 'enchant-cards' || view.panel === 'enchant-items') {
        return { title: LIST_PANEL_TITLE[view.panel] ?? '附魔', note: view.panel === 'enchant-items' ? '这张卡能附的装备如下；新附魔覆盖旧附魔。' : NPC_ACTION_DEFS.enchant.note };
      }
      const def = NPC_ACTION_DEFS[view.panel];
      return { title: def.title, note: def.note };
    }
    if (view.kind === 'stat') {
      const def = NPC_ACTION_DEFS[view.panel];
      return { title: def.title, note: view.panel === 'assignRed' ? '选择要赋予的异次元属性。' : '选择要扭曲成的红字属性（增幅等级保留）。' };
    }
    if (view.kind === 'repair') {
      const policy = repairPolicyFor(npc.id);
      return { title: policy.title, note: policy.note };
    }
    if (view.kind === 'message') return { title: view.title, note: '' };
    return { title: '', note: '' };
  }

  // ---------------------------------------------------------------- 渲染

  const walletNode = (): HTMLElement => {
    const row = el('div', 'npcdlg-wallet');
    const gold = el('span', '', '金币 ');
    gold.appendChild(el('span', 'npcdlg-gold', formatNumber(bag.wallet.gold)));
    row.appendChild(gold);
    for (const id of [MATERIAL_LUYAN, MATERIAL_MAODUN, MATERIAL_WUSE]) {
      const def = EQUIPMENT_REGISTRY.items.get(id);
      if (!def) continue;
      const chip = el('span', 'npcdlg-chip');
      chip.dataset.material = id;
      chip.appendChild(el('span', '', def.name));
      chip.appendChild(el('span', 'npcdlg-gold', `×${formatNumber(bag.wallet.materials[id] ?? 0)}`));
      row.appendChild(chip);
    }
    return row;
  };

  /** 交易后刷新头部的金币 / 材料（只换内容，不重播入场动效） */
  const renderWallet = (): void => {
    const target = panel.querySelector<HTMLElement>('.npcdlg-head .npcdlg-wallet');
    if (!target) return;
    target.replaceChildren(...walletNode().childNodes);
  };

  const headNode = (): HTMLElement => {
    const head = el('div', 'npcdlg-head');
    const left = el('div', 'npcdlg-head-left');
    if (view.kind === 'options') {
      const who = el('div', 'npcdlg-who');
      const avatar = el('div', 'npcdlg-avatar');
      const hex = (value: number): string => `#${value.toString(16).padStart(6, '0')}`;
      avatar.style.background = `linear-gradient(160deg, ${hex(npc.palette.body)} 0%, ${hex(npc.palette.dark)} 100%)`;
      avatar.style.borderColor = hex(npc.palette.accent);
      avatar.setAttribute('aria-hidden', 'true');
      const text = el('div', 'npcdlg-who-text');
      text.appendChild(el('h2', 'npcdlg-name', npc.name));
      text.appendChild(el('p', 'npcdlg-role', npc.role));
      who.append(avatar, text);
      left.appendChild(who);
    } else {
      const { title, note } = actionTitleOf();
      const sub = el('div', 'npcdlg-sub');
      const backBtn = button('← 返回', 'btn btn-ghost btn-sm npcdlg-back');
      backBtn.setAttribute('data-action', 'npcdlg-back');
      backBtn.addEventListener('click', () => back());
      const text = el('div', 'npcdlg-who-text');
      text.appendChild(el('h2', 'npcdlg-name', title));
      if (note) text.appendChild(el('p', 'npcdlg-note', note));
      sub.append(backBtn, text);
      left.appendChild(sub);
    }
    head.append(left, walletNode());
    return head;
  };

  const footNode = (): HTMLElement => {
    const foot = el('div', 'npcdlg-foot');
    if (view.kind === 'options') {
      foot.append(keyHintRow(['↑', '↓'], '选择'), keyHintRow(['1–9'], '快捷'), keyHintRow(['Enter'], '确认'), keyHintRow(['Esc'], '关闭'));
    } else if (view.kind === 'list') {
      foot.append(keyHintRow(['↑', '↓'], '选择'), keyHintRow(['Enter'], '确认'), keyHintRow(['Esc'], '返回选项'));
    } else if (view.kind === 'stat') {
      foot.append(keyHintRow(['←', '→'], '选择'), keyHintRow(['Enter'], '确认'), keyHintRow(['Esc'], '返回'));
    } else if (view.kind === 'repair') {
      foot.append(keyHintRow(['Enter'], '一键修理'), keyHintRow(['Esc'], '返回选项'));
    } else {
      foot.append(keyHintRow(['Enter', 'Esc'], '返回选项'));
    }
    return foot;
  };

  const renderOptions = (): void => {
    const openingNode = el('p', 'npcdlg-opening', `“${opening}”`);
    panel.appendChild(openingNode);
    const list = el('div', 'npcdlg-options');
    list.setAttribute('role', 'listbox');
    dialogue.options.forEach((option, index) => {
      const row = button('', `npcdlg-option${index === optionIndex ? ' is-selected' : ''}`);
      row.dataset.index = String(index);
      row.dataset.kind = option.kind;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', index === optionIndex ? 'true' : 'false');
      row.appendChild(el('span', 'npcdlg-num', String(index + 1)));
      row.appendChild(el('span', 'npcdlg-label', option.label));
      if (option.hint) row.appendChild(el('span', 'npcdlg-hint', option.hint));
      row.addEventListener('click', () => {
        optionIndex = index;
        chooseOption(index);
      });
      list.appendChild(row);
    });
    panel.appendChild(list);
  };

  const selectOption = (index: number): void => {
    const count = dialogue.options.length;
    if (count === 0) return;
    optionIndex = ((index % count) + count) % count;
    panel.querySelectorAll('.npcdlg-option').forEach((node) => {
      const active = (node as HTMLElement).dataset.index === String(optionIndex);
      node.classList.toggle('is-selected', active);
      node.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    panel.querySelector('.npcdlg-option.is-selected')?.scrollIntoView({ block: 'nearest' });
  };

  const renderList = (): void => {
    if (view.kind !== 'list') return;
    const body = el('div', 'npcdlg-body');
    listEl = el('div', 'npcdlg-list');
    detailEl = el('div', 'npcdlg-detail');
    body.append(listEl, detailEl);
    panel.appendChild(body);
    rows = buildRows(view.panel, view.card);
    view = { ...view, index: Math.min(view.index, Math.max(0, rows.length - 1)) };
    paintList();
    renderDetail();
  };

  const renderStat = (): void => {
    if (view.kind !== 'stat') return;
    const { entry } = view;
    const selectedIndex = view.index;
    const current = view.panel === 'twistRed' ? entry.instance.redStat : undefined;
    const body = el('div', 'npcdlg-body is-single');
    const card = el('div', 'npcdlg-detail');
    const head = detailHeader(entry.view.name + (entry.view.enhance > 0 ? ` +${entry.view.enhance}` : ''), entry.def.rarity, [entry.view.rarityLabel, entry.view.slotLabel, `Lv ${entry.view.level}`, entry.equipped ? '已装备' : '']);
    card.appendChild(head);
    if (view.panel === 'twistRed') card.appendChild(lines([{ text: `当前红字：${entry.view.redStatLabel ?? ''}`, tone: 'gold' }]));
    const grid = el('div', 'npcdlg-stats');
    grid.setAttribute('role', 'listbox');
    RED_STATS.forEach((stat, index) => {
      const node = button('', `npcdlg-stat${index === selectedIndex ? ' is-selected' : ''}${current === stat ? ' is-current' : ''}`);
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
          render();
        }
      });
      grid.appendChild(node);
    });
    card.appendChild(grid);
    if (notice) card.appendChild(el('p', 'npcdlg-reason', notice));
    card.appendChild(actions(confirmButton(view.panel === 'assignRed' ? '赋予' : '扭曲', false, confirmStat), backButton()));
    body.appendChild(card);
    panel.appendChild(body);
  };

  const renderRepair = (): void => {
    const policy = repairPolicyFor(npc.id);
    const preview = previewRepair(bag, policy);
    const body = el('div', 'npcdlg-body is-single');
    const card = el('div', 'npcdlg-detail');
    const title = el('h3', 'npcdlg-detail-name', policy.title);
    card.appendChild(title);
    const items: Line[] = [
      { text: `需修理 ${preview.count} 件${policy.options.free ? '（免费，仅限武器）' : ''}`, tone: 'gold' },
      { text: `费用 ${formatNumber(preview.cost)} 金币${policy.options.free ? '' : '（Σ 缺失耐久 × 10）'}` },
      ...preview.items.slice(0, 8).map((entry) => ({ text: `${entry.view.name}${entry.equipped ? '（身上）' : ''} 耐久 ${Math.ceil(entry.instance.durability)} → 100`, tone: 'muted' as const })),
      ...(preview.items.length > 8 ? [{ text: `… 共 ${preview.items.length} 件`, tone: 'muted' as const }] : []),
    ];
    card.appendChild(lines(items));
    if (notice) card.appendChild(el('p', 'npcdlg-reason', notice));
    card.appendChild(actions(confirmButton(preview.count > 0 ? (policy.options.free ? '免费修理' : `修理（${formatNumber(preview.cost)} 金币）`) : '修理', preview.count === 0, doRepair), backButton()));
    body.appendChild(card);
    panel.appendChild(body);
  };

  const renderMessage = (): void => {
    if (view.kind !== 'message') return;
    const body = el('div', 'npcdlg-body is-single');
    const card = el('div', 'npcdlg-detail');
    card.appendChild(el('h3', 'npcdlg-detail-name', view.title));
    card.appendChild(el('p', 'npcdlg-message', view.text));
    card.appendChild(actions(backButton('返回选项')));
    body.appendChild(card);
    panel.appendChild(body);
  };

  const render = (): void => {
    panel.dataset.view = view.kind;
    if (view.kind === 'list') panel.dataset.panel = view.panel;
    else delete panel.dataset.panel;
    listEl = null;
    detailEl = null;
    panel.replaceChildren(headNode());
    if (view.kind === 'options') renderOptions();
    else if (view.kind === 'list') renderList();
    else if (view.kind === 'stat') renderStat();
    else if (view.kind === 'repair') renderRepair();
    else renderMessage();
    panel.appendChild(footNode());
    mount.stagger();
  };

  // ---------------------------------------------------------------- 键盘

  const digitOf = (code: string): number | null => {
    const match = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    return match ? Number(match[1]) : null;
  };

  mount.addKeyHandler((event) => {
    if (event.target instanceof HTMLInputElement) return;
    const code = event.code;
    const isEnter = code === 'Enter' || code === 'NumpadEnter';
    // 对话框里 Space 没有意义：拦掉，避免聚焦的按钮被它触发（也满足「开着时再按 Space 不重复打开」）
    if (code === 'Space') {
      event.preventDefault();
      return;
    }
    const up = code === 'ArrowUp' || code === 'KeyW';
    const down = code === 'ArrowDown' || code === 'KeyS';
    const left = code === 'ArrowLeft' || code === 'KeyA';
    const right = code === 'ArrowRight' || code === 'KeyD';
    if (view.kind === 'options') {
      if (up || down) {
        event.preventDefault();
        selectOption(optionIndex + (down ? 1 : -1));
      } else if (isEnter) {
        event.preventDefault();
        if (!guard()) chooseOption(optionIndex);
      } else if (isEscapeKey(event)) {
        event.preventDefault();
        close();
      } else {
        const digit = digitOf(code);
        if (digit !== null) {
          event.preventDefault();
          if (digit - 1 < dialogue.options.length && !guard()) {
            optionIndex = digit - 1;
            chooseOption(optionIndex);
          }
        }
      }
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
        render();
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

  render();

  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      mount.dispose();
    },
  };
}
