/**
 * 背包 / 装备栏页面（I）：左 = 14 部位装备栏 + 当前穿戴汇总，右 = 背包格子 + 材料 + 选中物品卡（穿戴 / 脱下）。
 *
 * - 所有名称 / 数值来自 buildInventoryView(bag)（数据表 + 规则层），页面只排版；
 * - 穿脱只调 EquipmentBag 的公开方法（equipFromBag / unequipToBag），失败原因（等级不够等）显示在卡片里，不用 alert；
 * - 战斗中打开时游戏不暂停（keyMode = 'scene'：I / Esc 由战斗场景转发，页面不监听键盘）；
 *   城镇里打开时页面自己监听 I / Esc（keyMode = 'dom'）。
 * - 样式在 panels.css，全部 .inv- 前缀，不碰 HUD 皮肤。
 */

import type { CharacterId } from '../../data/characters';
import { RARITY_COLORS, RARITY_LABELS, type EquipmentBag } from '../../sim/equipment';
import { EQUIPMENT_REGISTRY, MATERIAL } from '../../data/equipment';
import { button, el, isEscapeKey } from '../dom';
import { buildInventoryView, equipFromBagSafely, formatNumber, unequipSafely, type InventoryView, type ItemView } from '../inventory-data';
import { actionKeys, keybindsHave, type Keybinds } from '../keys';
import { panelIcon } from '../panel-art';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import '../panels.css';

export type PanelKeyMode = 'dom' | 'scene';

export interface InventoryScreenOptions extends ScreenOptions {
  character: { name: string; characterId: CharacterId };
  bag: EquipmentBag;
  keybinds?: Keybinds;
  keyMode: PanelKeyMode;
  /** 穿脱后通知外部（流程 / 城镇刷新）；可省略 */
  onChange?: () => void;
  onClose: () => void;
}

export interface InventoryScreenHandle extends ScreenHandle {
  /** 背包内容变了（外部强化 / 增幅后）重画 */
  refresh(): void;
}

export function showInventoryScreen(options: InventoryScreenOptions): InventoryScreenHandle {
  const keybinds = options.keybinds;
  const mount = mountScreen({ parent: options.parent, className: `gamepanel inv-screen ${options.keyMode === 'scene' ? 'is-in-game' : 'is-modal'}`, panelClassName: 'inv-panel' });
  const { panel } = mount;
  panel.setAttribute('aria-label', '背包');
  const closeKeys = actionKeys('inventory', keybinds);

  const head = el('div', 'gamepanel-head inv-head');
  const headLeft = el('div');
  headLeft.appendChild(el('p', 'gamepanel-kicker', options.character.name));
  headLeft.appendChild(el('h2', 'gamepanel-title', '背包'));
  const hints = el('div', 'gamepanel-hints');
  hints.appendChild(keyHintRow(closeKeys, '关闭'));
  const closeButton = button('关闭', 'btn btn-ghost btn-sm');
  closeButton.addEventListener('click', () => close());
  hints.appendChild(closeButton);
  head.append(headLeft, hints);

  const equippedGroup = el('details', 'inv-equipped');
  const doll = el('div', 'inv-doll');
  const totals = el('div', 'inv-totals');
  equippedGroup.append(el('summary', '', '当前装备'), doll, totals);
  const bagColumn = el('div', 'inv-bag');
  const detail = el('div', 'inv-detail');
  panel.append(head, bagColumn, detail, equippedGroup);

  let selectedUid: string | null = null;
  let selectedMaterial: string | null = null;
  let notice = '';
  let disposed = false;

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    mount.dispose();
    options.onClose();
  };

  const render = (view: InventoryView): void => {
    // —— 装备栏 ——
    doll.replaceChildren();
    for (const slotView of view.equipment) {
      const isSelected = !!slotView.item && slotView.item.uid === selectedUid;
      const node = button('', `inv-slot${isSelected ? ' is-selected' : ''}`);
      node.dataset.slot = slotView.slot;
      node.setAttribute('aria-pressed', String(isSelected));
      node.setAttribute('aria-label', `${slotView.label}：${slotView.item?.name ?? '空'}`);
      node.appendChild(el('span', 'inv-slot-label', slotView.label));
      node.appendChild(nameNode(slotView.item, true));
      node.addEventListener('click', () => selectItem(slotView.item?.uid ?? null, null));
      doll.appendChild(node);
    }

    // —— 穿戴汇总 ——
    totals.replaceChildren(el('p', 'inv-totals-title', `当前穿戴汇总${view.weaponElement ? ` · ${view.weaponElement}` : ''}`));
    const list = el('ul', 'inv-totals-list');
    for (const line of view.totals) list.appendChild(el('li', '', line));
    if (view.totals.length === 0) list.appendChild(el('li', '', '未穿戴任何装备（裸装成长层）'));
    totals.appendChild(list);

    // —— 背包 ——
    bagColumn.replaceChildren();
    const toolbar = el('div', 'inv-toolbar');
    const gold = el('span', '', '金币 ');
    gold.appendChild(el('span', 'inv-gold', formatNumber(view.gold)));
    toolbar.appendChild(gold);
    toolbar.appendChild(el('span', '', `背包 ${view.capacity.used} / ${view.capacity.max}`));
    bagColumn.appendChild(toolbar);

    const grid = el('div', 'inv-grid');
    for (const item of view.bag) {
      const cell = itemCell(item);
      cell.addEventListener('click', () => selectItem(item.uid, null));
      grid.appendChild(cell);
    }
    const fillers = Math.max(0, 12 - view.bag.length);
    for (let i = 0; i < fillers; i++) {
      const empty = el('div', 'inv-cell is-empty');
      empty.setAttribute('aria-hidden', 'true');
      grid.appendChild(empty);
    }
    bagColumn.appendChild(grid);

    if (view.materials.length > 0) {
      bagColumn.appendChild(el('h3', 'inv-materials-title', '材料'));
      const materials = el('div', 'inv-grid');
      for (const material of view.materials) {
        const isSelected = selectedMaterial === material.id;
        const chip = button('', `inv-cell inv-rarity${isSelected ? ' is-selected' : ''}`);
        chip.dataset.rarity = material.rarity;
        chip.dataset.material = material.id;
        chip.title = material.name;
        chip.setAttribute('aria-label', material.name);
        chip.setAttribute('aria-pressed', String(isSelected));
        const icon = material.id === MATERIAL.luyan ? 'ore' : 'crystal';
        chip.append(panelIcon(icon, RARITY_COLORS[material.rarity]), el('span', 'inv-cell-badge', `×${formatNumber(material.count)}`));
        chip.addEventListener('click', () => selectItem(null, material.id));
        materials.appendChild(chip);
      }
      bagColumn.appendChild(materials);
    }

    // —— 选中物品 ——
    renderDetail(view);
    mount.stagger();
  };

  function selectItem(uid: string | null, materialId: string | null): void {
    selectedUid = uid;
    selectedMaterial = materialId;
    notice = '';
    render(buildInventoryView(options.bag));
    panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    detail.scrollIntoView({ block: 'nearest' });
  }

  const renderDetail = (view: InventoryView): void => {
    detail.replaceChildren();
    const card = el('div', 'inv-card');
    const material = view.materials.find(({ id }) => id === selectedMaterial);
    if (material) {
      const def = EQUIPMENT_REGISTRY.items.get(material.id);
      const name = el('h3', 'inv-card-name inv-rarity', material.name);
      name.dataset.rarity = material.rarity;
      card.append(name, el('p', 'inv-card-meta', `${RARITY_LABELS[material.rarity]} · 材料`));
      const lines = el('ul', 'inv-card-lines');
      lines.appendChild(el('li', '', `持有数量 ${formatNumber(material.count)}`));
      if (def?.maxStack) lines.appendChild(el('li', '', `每格上限 ${formatNumber(def.maxStack)}`));
      card.appendChild(lines);
      detail.appendChild(card);
      return;
    }
    const equipped = view.equipment.find((entry) => entry.item?.uid === selectedUid);
    const inBag = view.bag.find((item) => item.uid === selectedUid) ?? null;
    const item: ItemView | null = equipped?.item ?? inBag;
    if (!item) {
      card.appendChild(el('div', 'gamepanel-empty', '选择物品查看属性'));
      detail.appendChild(card);
      return;
    }
    const name = el('h3', `inv-card-name inv-rarity inv-rarity-${item.rarity}`);
    name.dataset.rarity = item.rarity;
    name.textContent = item.name;
    card.appendChild(name);

    const meta = el('p', 'inv-card-meta');
    meta.append(el('span', '', `${item.rarityLabel} · ${item.slotLabel}`), el('span', '', `Lv ${item.level}`));
    if (equipped) meta.appendChild(el('span', '', `已装备（${equipped.label}）`));
    if (item.weaponType) meta.appendChild(el('span', '', item.weaponType));
    if (item.elementLabel) meta.appendChild(el('span', '', item.elementLabel));
    if (item.bound) meta.appendChild(el('span', '', '已绑定'));
    card.appendChild(meta);

    const badges = el('div', 'inv-card-badges');
    if (item.enhance > 0) badges.appendChild(el('span', 'inv-badge', `强化 +${item.enhance}`));
    if (item.amplify > 0) badges.appendChild(el('span', 'inv-badge is-amplify', `增幅 +${item.amplify}`));
    if (item.redStatLabel) badges.appendChild(el('span', 'inv-badge is-amplify', item.redStatLabel));
    if (item.enchantName) {
      const enchant = el('span', 'inv-badge is-enchant', `附魔：${item.enchantName}`);
      badges.appendChild(enchant);
    }
    if (item.stub) badges.appendChild(el('span', 'inv-badge is-enchant inv-stub', '数值 ※ 占位'));
    card.appendChild(badges);

    const lines = el('ul', 'inv-card-lines');
    for (const line of item.lines) lines.appendChild(el('li', '', line));
    card.appendChild(lines);

    const extras: string[] = [];
    if (item.setName) {
      const set = view.sets.find((entry) => entry.id === item.setId);
      extras.push(`套装：${item.setName}${set ? `（已穿 ${set.count} 件）` : ''}`);
    }
    extras.push(...item.mods, ...item.specials);
    if (extras.length > 0) {
      const effectList = el('ul', 'inv-card-effects');
      for (const text of extras) effectList.appendChild(el('li', '', text));
      card.appendChild(effectList);
    }
    if (item.source) card.appendChild(el('p', 'inv-card-source', `来源：${item.source}`));

    const actions = el('div', 'gamepanel-btn-row');
    if (inBag) {
      const equipButton = button('穿戴', 'btn btn-primary btn-sm');
      equipButton.setAttribute('data-action', 'equip');
      equipButton.addEventListener('click', () => {
        notice = equipFromBagSafely(options.bag, inBag.uid).message;
        options.onChange?.();
        render(buildInventoryView(options.bag));
      });
      actions.appendChild(equipButton);
    }
    if (equipped) {
      const unequipButton = button('脱下', 'btn btn-ghost btn-sm');
      unequipButton.setAttribute('data-action', 'unequip');
      unequipButton.addEventListener('click', () => {
        notice = unequipSafely(options.bag, equipped.slot).message;
        options.onChange?.();
        render(buildInventoryView(options.bag));
      });
      actions.appendChild(unequipButton);
    }
    if (notice) actions.appendChild(el('span', 'inv-notice', notice));
    card.appendChild(actions);
    detail.appendChild(card);
  };

  /** 装备栏格子里的名字（空槽显示 —） */
  function nameNode(item: ItemView | null, withEnhance: boolean): HTMLElement {
    const name = el('span', `inv-slot-name${item ? ` inv-rarity inv-rarity-${item.rarity}` : ' is-empty'}`);
    if (!item) {
      name.textContent = '—';
      return name;
    }
    name.dataset.rarity = item.rarity;
    name.textContent = item.name;
    if (withEnhance && item.enhance > 0) name.appendChild(el('span', 'inv-plus', `+${item.enhance}`));
    if (withEnhance && item.amplify > 0) name.appendChild(el('span', 'inv-plus is-amplify', `+${item.amplify}`));
    return name;
  }

  function itemCell(item: ItemView): HTMLButtonElement {
    const isSelected = item.uid === selectedUid;
    const cell = button('', `inv-cell inv-rarity${isSelected ? ' is-selected' : ''}`);
    cell.dataset.rarity = item.rarity;
    cell.dataset.uid = item.uid;
    cell.title = item.name;
    cell.setAttribute('aria-label', item.name);
    cell.setAttribute('aria-pressed', String(isSelected));
    cell.appendChild(panelIcon(item.slot ?? 'stone', RARITY_COLORS[item.rarity]));
    if (item.enhance > 0) cell.appendChild(el('span', 'inv-plus inv-cell-badge', `+${item.enhance}`));
    else if (item.amplify > 0) cell.appendChild(el('span', 'inv-plus is-amplify inv-cell-badge', `+${item.amplify}`));
    return cell;
  }

  if (options.keyMode === 'dom') {
    mount.addKeyHandler((event) => {
      if (event.target instanceof HTMLInputElement) return;
      if (keybindsHave(keybinds, 'inventory', event.code) || isEscapeKey(event)) {
        event.preventDefault();
        close();
      }
    });
  }

  render(buildInventoryView(options.bag));
  if (options.keyMode === 'dom') closeButton.focus({ preventScroll: true });

  return {
    refresh(): void {
      if (disposed) return;
      render(buildInventoryView(options.bag));
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      mount.dispose();
    },
  };
}
