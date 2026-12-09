/**
 * 装备强化界面：
 * - 右上角统一悬浮圆圈叉叉关闭按钮；
 * - 持久化外框 + 局部更新，切换「装备中 / 背包」页签或点选装备时无整窗闪烁；
 * - 默认选中已装备 +12 史诗武器，直接呈现 +12 → +13 成功率、保护券勾选与费用对比。
 */

import { EQUIPMENT_REGISTRY } from '../../data/equipment';
import { itemIconFor } from '../../data/icons';
import {
  ENHANCEABLE_SLOTS,
  EQUIP_SLOTS,
  ENHANCE_MAX,
  MATERIAL_ENHANCE_GUARD,
  MATERIAL_LUYAN,
  enhanceIgnoreAtk,
  itemDisplayName,
  itemDisplayNameClass,
  previewEnhance,
  type EquipmentBag,
  type ItemInstance,
} from '../../sim/equipment';
import type { Rng } from '../../sim/rng';
import { button, el, isEscapeKey } from '../dom';
import { formatNumber, itemViewOf } from '../inventory-data';
import { attachItemTooltip, hideItemTooltip } from '../item-tooltip';
import { createCloseCircleButton, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import '../panels.css';

export interface EnhanceScreenOptions extends ScreenOptions {
  bag: EquipmentBag;
  rng: Rng;
  initialUid?: string;
  onChange?: () => void;
  onClose: () => void;
}

export type EnhanceScreenHandle = ScreenHandle;

type EnhanceTab = 'worn' | 'bag';
type BenchAnim = 'idle' | 'busy' | 'ok' | 'fail' | 'broke';

export function showEnhanceScreen(options: EnhanceScreenOptions): EnhanceScreenHandle {
  const { bag } = options;
  const mount = mountScreen({
    parent: options.parent,
    className: 'is-modal gamepanel',
    panelClassName: 'enh-panel',
  });
  const { panel } = mount;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', '装备强化');

  let activeTab: EnhanceTab = 'worn';
  let selectedUid: string | null = options.initialUid ?? bag.loadout.weapon?.uid ?? null;
  let useProtection = (bag.wallet.materials[MATERIAL_ENHANCE_GUARD] ?? 0) > 0;
  let animState: BenchAnim = 'idle';
  let resultBanner: { text: string; tone: 'ok' | 'fail' | 'broke' } | null = null;
  let confirmBreakOpen = false;
  let disposed = false;

  const timers = new Set<number>();
  const later = (ms: number, fn: () => void): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };
  mount.addCleanup(() => {
    for (const id of timers) window.clearTimeout(id);
    timers.clear();
    hideItemTooltip();
  });

  const isEnhanceable = (inst: ItemInstance | undefined): inst is ItemInstance => {
    if (!inst) return false;
    const def = EQUIPMENT_REGISTRY.items.get(inst.itemId);
    return !!def && def.category === 'equipment' && !!def.slot && ENHANCEABLE_SLOTS.includes(def.slot) && !inst.redStat && inst.amplify === 0;
  };

  const getLists = (): { worn: ItemInstance[]; inBag: ItemInstance[] } => {
    const worn = EQUIP_SLOTS.map((s) => bag.loadout[s]).filter(isEnhanceable);
    const inBag = bag.list().filter(isEnhanceable);
    return { worn, inBag };
  };

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    hideItemTooltip();
    mount.dispose();
    options.onClose();
  };

  // —— 持久化骨架（消除切换 Tab / 点击装备闪烁） ——
  const closeBtn = createCloseCircleButton(close);

  const head = el('div', 'gamepanel-head enh-head');
  const headLeft = el('div');
  headLeft.appendChild(el('h2', 'gamepanel-title', '装备强化'));
  const headRight = el('div', 'enh-wallet');
  const goldChip = el('span', 'enh-wallet-chip is-gold');
  const luyanChip = el('span', 'enh-wallet-chip');
  const guardChip = el('span', 'enh-wallet-chip is-guard');
  headRight.append(goldChip, luyanChip, guardChip);
  head.append(headLeft, headRight);

  const body = el('div', 'enh-body');
  const left = el('div', 'enh-left');
  const tabs = el('div', 'enh-tabs');
  const tabButtons = new Map<EnhanceTab, HTMLButtonElement>();
  for (const id of ['worn', 'bag'] as const) {
    const tBtn = button('', 'enh-tab');
    tBtn.addEventListener('click', () => {
      if (animState === 'busy' || activeTab === id) return;
      activeTab = id;
      resultBanner = null;
      renderDynamic();
    });
    tabButtons.set(id, tBtn);
    tabs.appendChild(tBtn);
  }
  const grid = el('div', 'enh-grid');
  left.append(tabs, grid);

  const right = el('div', 'enh-right');
  body.append(left, right);
  panel.append(closeBtn, head, body);
  mount.stagger();

  function renderDynamic(): void {
    hideItemTooltip();
    const { worn, inBag } = getLists();
    const luyanCount = bag.wallet.materials[MATERIAL_LUYAN] ?? 0;
    const guardCount = bag.wallet.materials[MATERIAL_ENHANCE_GUARD] ?? 0;

    goldChip.textContent = `金币 ${formatNumber(bag.wallet.gold)} G`;
    luyanChip.textContent = `炉岩碳 ×${formatNumber(luyanCount)}`;
    guardChip.textContent = `保护券 ×${formatNumber(guardCount)}`;

    tabButtons.get('worn')!.textContent = `装备中 (${worn.length})`;
    tabButtons.get('bag')!.textContent = `背包 (${inBag.length})`;
    for (const [id, btn] of tabButtons) btn.classList.toggle('is-active', id === activeTab);

    let selected = selectedUid ? bag.find(selectedUid) : undefined;
    if (selected && !isEnhanceable(selected)) selected = undefined;
    if (!selected) {
      selected = worn[0] ?? inBag[0] ?? undefined;
      selectedUid = selected?.uid ?? null;
    }

    grid.replaceChildren();
    const displayList = activeTab === 'worn' ? worn : inBag;
    const totalCells = Math.max(15, Math.ceil(displayList.length / 5) * 5);
    for (let i = 0; i < totalCells; i++) {
      const inst = displayList[i];
      if (!inst) {
        const empty = el('div', 'inv-cell is-empty enh-cell');
        empty.setAttribute('aria-hidden', 'true');
        grid.appendChild(empty);
        continue;
      }
      const def = EQUIPMENT_REGISTRY.items.get(inst.itemId)!;
      const view = itemViewOf(inst);
      const isSel = selected?.uid === inst.uid;
      const cell = button('', `inv-cell inv-rarity enh-cell${isSel ? ' is-selected' : ''}`);
      cell.dataset.rarity = view.rarity;
      cell.dataset.uid = inst.uid;
      const img = el('img', 'inv-item-icon');
      img.src = itemIconFor({ id: inst.itemId, slot: def.slot, weaponType: def.weaponType, armorType: def.armorType, rarity: def.rarity });
      img.alt = view.name;
      cell.appendChild(img);
      if (inst.enhance > 0) cell.appendChild(el('span', 'inv-cell-badge is-gold', `+${inst.enhance}`));
      attachItemTooltip(cell, () => ({ bag, item: view, instance: inst }));
      cell.addEventListener('click', () => {
        if (animState === 'busy') return;
        selectedUid = inst.uid;
        resultBanner = null;
        confirmBreakOpen = false;
        renderDynamic();
      });
      grid.appendChild(cell);
    }

    right.replaceChildren();
    if (!selected) {
      right.appendChild(el('div', 'gamepanel-empty', '无可强化装备'));
      return;
    }

    const def = EQUIPMENT_REGISTRY.items.get(selected.itemId)!;
    const preview = previewEnhance(selected, def, bag.wallet);
    const view = itemViewOf(selected);

    const slotCenter = el('div', `enh-slot-stage is-${animState}`);
    const slotIcon = el('div', 'enh-big-slot inv-cell inv-rarity');
    slotIcon.dataset.rarity = def.rarity;
    const img = el('img');
    img.src = itemIconFor({ id: def.id, slot: def.slot, weaponType: def.weaponType, armorType: def.armorType, rarity: def.rarity });
    img.alt = view.name;
    slotIcon.appendChild(img);
    if (selected.enhance > 0) slotIcon.appendChild(el('span', 'inv-cell-badge is-gold', `+${selected.enhance}`));
    slotCenter.appendChild(slotIcon);
    right.appendChild(slotCenter);

    const title = el('h3', `enh-item-name inv-rarity ${itemDisplayNameClass(selected)}`, itemDisplayName(selected, def));
    title.dataset.rarity = def.rarity;
    right.appendChild(title);

    const lvEl = el('div', 'enh-lv');
    lvEl.append(el('span', 'enh-lv-now', `+${selected.enhance}`));
    if (selected.enhance < ENHANCE_MAX) {
      lvEl.append(el('span', 'enh-lv-arrow', ' → '), el('span', 'enh-lv-next', `+${preview.target}`));
    }
    right.appendChild(lvEl);

    const rateRow = el('div', 'enh-rate-row');
    rateRow.append(el('span', '', '成功率 '), el('strong', 'enh-rate-val', `${preview.rate}%`));
    right.appendChild(rateRow);

    let riskText = '失败不降级';
    let riskClass = 'is-safe';
    if (selected.enhance >= ENHANCE_MAX) {
      riskText = `已满级 +${ENHANCE_MAX}`;
    } else if (preview.failure === 'reset') {
      riskText = '失败等级归零';
      riskClass = 'is-warn';
    } else if (preview.failure === 'break') {
      riskText = useProtection && guardCount > 0
        ? '保护券生效中：失败不破碎、等级归零'
        : '⚠ 失败时装备将会破碎';
      riskClass = useProtection && guardCount > 0 ? 'is-protected' : 'is-danger';
    }
    right.appendChild(el('p', `enh-risk ${riskClass}`, riskText));

    if (preview.failure === 'break' && selected.enhance < ENHANCE_MAX) {
      const guardLabel = el('label', `enh-guard-box${guardCount === 0 ? ' is-empty' : ''}`);
      const checkbox = el('input');
      checkbox.type = 'checkbox';
      checkbox.checked = useProtection && guardCount > 0;
      checkbox.disabled = guardCount === 0 || animState === 'busy';
      checkbox.dataset.action = 'toggle-protection';
      checkbox.addEventListener('change', () => {
        useProtection = checkbox.checked;
        renderDynamic();
      });
      const gIcon = el('img', 'enh-guard-icon');
      gIcon.src = './assets/cash/guard.webp';
      gIcon.alt = '';
      guardLabel.append(checkbox, gIcon, el('span', '', `装备强化保护券（持有 ${guardCount} 张）`));
      right.appendChild(guardLabel);
    }

    const costGrid = el('div', 'enh-cost-grid');
    const lackGold = bag.wallet.gold < preview.cost.gold;
    const lackLuyan = luyanCount < preview.cost.luyan;
    costGrid.append(
      el('span', '', '金币'),
      el('strong', lackGold ? 'is-short' : 'is-gold', `${formatNumber(preview.cost.gold)} G（持有 ${formatNumber(bag.wallet.gold)}）`),
      el('span', '', '炉岩碳'),
      el('strong', lackLuyan ? 'is-short' : '', `${preview.cost.luyan} 个（持有 ${luyanCount}）`),
    );
    right.appendChild(costGrid);

    const ignNow = enhanceIgnoreAtk(selected.enhance);
    const ignNext = enhanceIgnoreAtk(preview.target);
    right.appendChild(el('div', 'enh-stat-gain', `无视防御攻击力 +${ignNow} → +${ignNext}（+${ignNext - ignNow}）`));

    const progress = el('div', `enh-bar${animState === 'busy' ? ' is-running' : ''}`);
    progress.appendChild(el('i'));
    right.appendChild(progress);

    const canClick = animState !== 'busy' && preview.ok;
    const goBtn = button(animState === 'busy' ? '强化中…' : `强化（+${selected.enhance} → +${preview.target}）`, `btn btn-primary enh-go-btn${canClick ? '' : ' is-disabled'}`);
    goBtn.dataset.action = 'start-enhance';
    goBtn.disabled = !canClick;
    goBtn.addEventListener('click', () => startEnhance(selected!));
    right.appendChild(goBtn);

    if (!preview.ok && preview.reason) {
      right.appendChild(el('p', 'enh-error', preview.reason));
    }

    if (resultBanner) {
      right.appendChild(el('div', `enh-result-msg is-${resultBanner.tone}`, resultBanner.text));
    }

    if (confirmBreakOpen) {
      const modal = el('div', 'enh-confirm-overlay');
      const card = el('div', 'enh-confirm-card');
      card.appendChild(el('h4', '', '⚠ 强化破碎风险'));
      card.appendChild(
        el(
          'p',
          '',
          `「${itemDisplayName(selected, def)}」当前 +${selected.enhance}，未启用保护券时失败将直接破碎消失（成功率 ${preview.rate}%）。`,
        ),
      );
      const btnRow = el('div', 'enh-confirm-btns');
      if (guardCount > 0) {
        const useBtn = button('使用保护券强化', 'btn btn-primary btn-sm');
        useBtn.addEventListener('click', () => {
          useProtection = true;
          confirmBreakOpen = false;
          runEnhance(selected!);
        });
        btnRow.appendChild(useBtn);
      }
      const forceBtn = button('直接强化', 'btn btn-ghost btn-sm');
      forceBtn.addEventListener('click', () => {
        confirmBreakOpen = false;
        runEnhance(selected!);
      });
      const cancelBtn = button('取消', 'btn btn-ghost btn-sm');
      cancelBtn.addEventListener('click', () => {
        confirmBreakOpen = false;
        renderDynamic();
      });
      btnRow.append(forceBtn, cancelBtn);
      card.appendChild(btnRow);
      modal.appendChild(card);
      right.appendChild(modal);
    }
  }

  function startEnhance(inst: ItemInstance): void {
    if (animState === 'busy') return;
    const def = EQUIPMENT_REGISTRY.items.get(inst.itemId);
    if (!def) return;
    const preview = previewEnhance(inst, def, bag.wallet);
    if (!preview.ok) {
      resultBanner = { text: preview.reason ?? '无法强化', tone: 'fail' };
      renderDynamic();
      return;
    }
    const guardCount = bag.wallet.materials[MATERIAL_ENHANCE_GUARD] ?? 0;
    if (preview.failure === 'break' && !(useProtection && guardCount > 0)) {
      confirmBreakOpen = true;
      renderDynamic();
      return;
    }
    runEnhance(inst);
  }

  function runEnhance(inst: ItemInstance): void {
    const uid = inst.uid;
    animState = 'busy';
    resultBanner = null;
    renderDynamic();
    later(950, () => {
      if (disposed) return;
      const result = bag.enhance(uid, options.rng, { useProtection });
      if (result.outcome === 'success') {
        animState = 'ok';
        resultBanner = { text: `强化成功！+${result.instance?.enhance ?? result.preview.target}`, tone: 'ok' };
      } else if (result.outcome === 'protected') {
        animState = 'fail';
        resultBanner = { text: '强化失败！保护券生效，等级归零', tone: 'fail' };
      } else if (result.outcome === 'break') {
        animState = 'broke';
        selectedUid = null;
        resultBanner = { text: '强化失败，装备已破碎', tone: 'broke' };
      } else if (result.outcome === 'reset') {
        animState = 'fail';
        resultBanner = { text: '强化失败，等级归零', tone: 'fail' };
      } else {
        animState = 'fail';
        resultBanner = { text: result.preview.reason ?? '强化失败，等级不变', tone: 'fail' };
      }
      options.onChange?.();
      renderDynamic();
      later(900, () => {
        if (disposed) return;
        animState = 'idle';
        renderDynamic();
      });
    });
  }

  mount.addKeyHandler((event) => {
    if (!isEscapeKey(event)) return;
    event.preventDefault();
    if (confirmBreakOpen) {
      confirmBreakOpen = false;
      renderDynamic();
      return;
    }
    close();
  });

  renderDynamic();
  return mount;
}
