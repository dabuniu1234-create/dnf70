/**
 * 装备强化界面：
 * - 右上角统一悬浮圆圈叉叉关闭按钮；
 * - 持久化外框 + 局部更新，切换「装备中 / 背包」页签或点选装备时无整窗闪烁；
 * - 默认选中已装备的武器，呈现「当前 → 下一级」成功率（读 preview.rate）、费用、无视攻击前后值与「到 +N 期望材料」；
 * - 支持单步强化与「自动强化到 +N」（+5 / +8 / +10 / +12 / +15 / +20 / +25，读条 320ms / 揭示 300ms / 间隔 470ms，每 0.47 秒一次；达标 / 材料不足 / 手动停止 / 切换装备自动停）；
 * - 冲 +7 及以下失败不掉级，冲 +8 起失败只降 1 级（最低跌回 +6）、装备不会破碎（用户 2026-12-11 定，与增幅同口径），无破碎确认、无保护券选项。
 */

import { EQUIPMENT_REGISTRY } from '../../data/equipment';
import { itemIconFor } from '../../data/icons';
import {
  ENHANCEABLE_SLOTS,
  ENHANCE_KEEP_TARGET_MAX,
  EQUIP_SLOTS,
  ENHANCE_MAX,
  MATERIAL_LUYAN,
  enhanceIgnoreAtk,
  itemDisplayName,
  itemDisplayNameClass,
  previewEnhance,
  type EquipmentBag,
  type ItemInstance,
} from '../../sim/equipment';
import type { Rng } from '../../sim/rng';
import { amplifyDamageMultiplier } from '../../sim/stats/amplify-bonus';
import { button, el, isEscapeKey } from '../dom';
import { formatNumber, itemViewOf } from '../inventory-data';
import { attachItemTooltip, hideItemTooltip } from '../item-tooltip';
import {
  AUTO_ENHANCE_INTERVAL_MS,
  AUTO_ENHANCE_TARGETS,
  ENHANCE_HEAT_MS,
  ENHANCE_REVEAL_MS,
  enhancePlan,
  formatApprox,
  formatIntervalSeconds,
  planStepsNote,
  planTitleText,
  type AutoEnhanceTarget,
} from '../npc-dialog-data';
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
type BenchAnim = 'idle' | 'busy' | 'ok' | 'fail';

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
  let animState: BenchAnim = 'idle';
  let resultBanner: { text: string; tone: 'ok' | 'fail' } | null = null;
  let auto = false;
  let autoTarget: AutoEnhanceTarget = AUTO_ENHANCE_TARGETS[0];
  let autoReason = '';
  let disposed = false;

  const timers = new Set<number>();
  let stepTimer: number | null = null;
  let revealTimer: number | null = null;
  let autoTimer: number | null = null;

  const later = (ms: number, fn: () => void): number => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (disposed) return;
      fn();
    }, ms);
    timers.add(id);
    return id;
  };
  const cancelTimer = (id: number | null): void => {
    if (id === null) return;
    window.clearTimeout(id);
    timers.delete(id);
  };
  const clearStepTimer = (): void => {
    cancelTimer(stepTimer);
    stepTimer = null;
  };
  const clearRevealTimer = (): void => {
    cancelTimer(revealTimer);
    revealTimer = null;
  };
  const clearAutoTimer = (): void => {
    cancelTimer(autoTimer);
    autoTimer = null;
  };
  mount.addCleanup(() => {
    disposed = true;
    auto = false;
    stepTimer = null;
    revealTimer = null;
    autoTimer = null;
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

  const selectedNow = (): ItemInstance | undefined => {
    if (!selectedUid) return undefined;
    const inst = bag.find(selectedUid);
    return isEnhanceable(inst) ? inst : undefined;
  };

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    auto = false;
    hideItemTooltip();
    mount.dispose();
    options.onClose();
  };

  const stopAuto = (reason: string, rerender = true): void => {
    auto = false;
    autoReason = reason;
    clearAutoTimer();
    if (rerender && !disposed) renderDynamic();
  };

  const interruptForSwitch = (): void => {
    if (auto) {
      clearStepTimer();
      clearRevealTimer();
      clearAutoTimer();
      auto = false;
      autoReason = '已切换装备';
      animState = 'idle';
    } else {
      clearRevealTimer();
      animState = 'idle';
      autoReason = '';
    }
  };

  // —— 持久化骨架（消除切换 Tab / 点击装备闪烁） ——
  const closeBtn = createCloseCircleButton(close);

  const head = el('div', 'gamepanel-head enh-head');
  const headLeft = el('div');
  headLeft.appendChild(el('h2', 'gamepanel-title', '装备强化'));
  const headRight = el('div', 'enh-wallet');
  const goldChip = el('span', 'enh-wallet-chip is-gold');
  const luyanChip = el('span', 'enh-wallet-chip');
  headRight.append(goldChip, luyanChip);
  head.append(headLeft, headRight);

  const body = el('div', 'enh-body');
  const left = el('div', 'enh-left');
  const tabs = el('div', 'enh-tabs');
  const tabButtons = new Map<EnhanceTab, HTMLButtonElement>();
  for (const id of ['worn', 'bag'] as const) {
    const tBtn = button('', 'enh-tab');
    tBtn.addEventListener('click', () => {
      if (disposed || activeTab === id) return;
      if (!auto && animState === 'busy') return;
      interruptForSwitch();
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
    if (disposed) return;
    hideItemTooltip();
    const { worn, inBag } = getLists();
    const luyanCount = bag.wallet.materials[MATERIAL_LUYAN] ?? 0;

    goldChip.textContent = `金币 ${formatNumber(bag.wallet.gold)} G`;
    luyanChip.textContent = `炉岩碳 ×${formatNumber(luyanCount)}`;

    tabButtons.get('worn')!.textContent = `装备中 (${worn.length})`;
    tabButtons.get('bag')!.textContent = `背包 (${inBag.length})`;
    for (const [id, btn] of tabButtons) btn.classList.toggle('is-active', id === activeTab);

    const prevUid = selectedUid;
    let selected = selectedNow();
    if (!selected) {
      selected = worn[0] ?? inBag[0] ?? undefined;
      selectedUid = selected?.uid ?? null;
      if (auto && selectedUid !== prevUid) {
        clearStepTimer();
        clearRevealTimer();
        clearAutoTimer();
        auto = false;
        autoReason = '已切换装备';
        animState = 'idle';
      }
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
        if (disposed || selectedUid === inst.uid) return;
        if (!auto && animState === 'busy') return;
        interruptForSwitch();
        selectedUid = inst.uid;
        resultBanner = null;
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

    // 冲 +7 及以下失败不掉级，冲 +8 起失败只降 1 级、装备不会破碎（用户 2026-12-11 定）
    const riskText =
      selected.enhance >= ENHANCE_MAX
        ? `已满级 +${ENHANCE_MAX}`
        : selected.enhance < ENHANCE_KEEP_TARGET_MAX
          ? '失败不掉级（冲 +7 及以下），装备不会破碎'
          : '失败只降 1 级（最低跌回 +6），装备不会破碎';
    right.appendChild(el('p', 'enh-risk is-safe', riskText));

    const costGrid = el('div', 'enh-cost-grid');
    // 已满级：不存在「下一级」，不再显示那一档费用
    const maxed = selected.enhance >= ENHANCE_MAX;
    const lackGold = !maxed && bag.wallet.gold < preview.cost.gold;
    const lackLuyan = !maxed && luyanCount < preview.cost.luyan;
    costGrid.append(
      el('span', '', '金币'),
      el('strong', lackGold ? 'is-short' : 'is-gold', maxed ? '—' : `${formatNumber(preview.cost.gold)} G（持有 ${formatNumber(bag.wallet.gold)}）`),
      el('span', '', '炉岩碳'),
      el('strong', lackLuyan ? 'is-short' : '', maxed ? '—' : `${preview.cost.luyan} 个（持有 ${luyanCount}）`),
    );
    right.appendChild(costGrid);

    const ignNow = enhanceIgnoreAtk(selected.enhance);
    const ignNext = enhanceIgnoreAtk(preview.target);
    right.appendChild(el('div', 'enh-stat-gain', `无视防御攻击力 +${ignNow} → +${ignNext}（+${ignNext - ignNow}）`));
    // 武器：强化与增幅同伤害乘区（用户 2026-12-11）——+1~+10 每级 ×1.05，+11~+25 每级 ×1.10
    if (def.slot === 'weapon') {
      const before = selected.enhance >= ENHANCE_MAX ? '' : ` → ×${amplifyDamageMultiplier(preview.target).toFixed(3)}`;
      right.appendChild(el('div', 'enh-stat-gain', `武器伤害乘区 ×${amplifyDamageMultiplier(selected.enhance).toFixed(3)}${before}`));
    }

    const progress = el('div', `enh-bar${animState === 'busy' ? ' is-running' : ''}`);
    progress.appendChild(el('i'));
    right.appendChild(progress);

    const locked = animState !== 'idle';
    const isMax = selected.enhance >= ENHANCE_MAX;
    const canClick = !locked && !auto && preview.ok && !isMax;
    const goLabel = animState === 'busy' ? '强化中…' : isMax ? `已满级 +${ENHANCE_MAX}` : `强化（+${selected.enhance} → +${preview.target}）`;
    const goBtn = button(goLabel, `btn btn-primary enh-go-btn${canClick ? '' : ' is-disabled'}`);
    goBtn.dataset.action = 'start-enhance';
    goBtn.disabled = !canClick;
    goBtn.addEventListener('click', () => startCycle());
    right.appendChild(goBtn);

    // —— 自动强化控制行 ——
    const autoGroup = el('div', `enh-auto${auto ? ' is-running' : ''}`);
    autoGroup.appendChild(el('span', 'enh-auto-label', '自动强化到'));
    const targetSelect = el('select', 'enh-target');
    targetSelect.setAttribute('aria-label', '自动强化目标');
    for (const target of AUTO_ENHANCE_TARGETS) {
      const option = el('option', undefined, `+${target}`);
      option.value = String(target);
      targetSelect.appendChild(option);
    }
    targetSelect.value = String(autoTarget);
    targetSelect.disabled = auto;
    targetSelect.addEventListener('change', () => {
      const value = Number(targetSelect.value);
      if ((AUTO_ENHANCE_TARGETS as readonly number[]).includes(value)) {
        autoTarget = value as AutoEnhanceTarget;
        if (!auto) autoReason = '';
      }
      renderDynamic();
    });
    const autoBtn = button(auto ? '停止' : '开始', `btn btn-ghost btn-sm enh-auto-btn${auto ? ' is-stop' : ''}`);
    autoBtn.dataset.action = 'enhance-auto';
    autoBtn.disabled = !auto && (isMax || animState === 'busy');
    autoBtn.addEventListener('click', () => toggleAuto());
    autoGroup.append(targetSelect, autoBtn);
    right.appendChild(autoGroup);

    // —— 自动状态 / 停止原因 ——
    const noticeText = auto ? `自动强化中：目标 +${autoTarget}，每 ${formatIntervalSeconds(AUTO_ENHANCE_INTERVAL_MS)} 秒一次` : autoReason;
    right.appendChild(el('p', 'enh-notice', noticeText));

    if (resultBanner) {
      right.appendChild(el('div', `enh-result-msg is-${resultBanner.tone}`, resultBanner.text));
    }

    if (!preview.ok && preview.reason && preview.reason !== autoReason) {
      right.appendChild(el('p', 'enh-error', preview.reason));
    }

    // —— 到 +N 期望材料（跟随自动强化目标；已达标 / 已满级给出提示） ——
    const plan = el('div', 'enh-plan');
    plan.appendChild(el('p', 'enh-plan-title', planTitleText(autoTarget, preview.rate)));
    if (selected.enhance >= autoTarget || isMax) {
      plan.appendChild(el('span', 'enh-plan-line is-gold', isMax ? `已到强化上限 +${ENHANCE_MAX}` : `已达成 +${autoTarget}`));
    } else {
      const summary = enhancePlan(def, selected.enhance, autoTarget);
      plan.appendChild(
        el(
          'span',
          'enh-plan-line is-gold',
          `期望 ≈ ${formatApprox(summary.expectedAttempts)} 次 · 炉岩碳 ≈ ${formatApprox(summary.expectedLuyan)} · 金币 ≈ ${formatApprox(summary.expectedGold)}`,
        ),
      );
      plan.appendChild(el('span', 'enh-plan-line', planStepsNote(summary.steps.length)));
      const steps = el('ul', 'enh-plan-steps');
      for (const step of summary.steps.slice(0, 3)) {
        steps.appendChild(el('li', '', `+${step.target}：炉岩碳 ×${step.luyan} · 金币 ${formatNumber(step.gold)}（期望 ${formatApprox(step.expectedAttempts)} 次）`));
      }
      if (summary.steps.length > 3) {
        steps.appendChild(el('li', '', `… 还有 ${summary.steps.length - 3} 级`));
      }
      plan.appendChild(steps);
    }
    right.appendChild(plan);
  }

  function scheduleAutoNext(): void {
    clearAutoTimer();
    autoTimer = later(AUTO_ENHANCE_INTERVAL_MS, () => {
      autoTimer = null;
      if (disposed || !auto) return;
      autoStep();
    });
  }

  function startCycle(): void {
    if (disposed || animState !== 'idle') return;
    const inst = selectedNow();
    if (!inst) {
      if (auto) stopAuto('无可强化装备');
      return;
    }
    const def = EQUIPMENT_REGISTRY.items.get(inst.itemId);
    if (!def) {
      if (auto) stopAuto('无法强化');
      return;
    }
    const preview = previewEnhance(inst, def, bag.wallet);
    if (!preview.ok) {
      const reason = preview.reason ?? '无法强化';
      if (auto) {
        stopAuto(reason);
      } else {
        resultBanner = { text: reason, tone: 'fail' };
        renderDynamic();
      }
      return;
    }
    if (!auto) autoReason = '';
    runEnhance(inst);
  }

  function autoStep(): void {
    if (disposed || !auto) return;
    const inst = selectedNow();
    if (!inst) {
      stopAuto('无可强化装备');
      return;
    }
    if (inst.enhance >= autoTarget) {
      stopAuto(`已达成 +${autoTarget}`);
      return;
    }
    const def = EQUIPMENT_REGISTRY.items.get(inst.itemId);
    if (!def) {
      stopAuto('无法强化');
      return;
    }
    const preview = previewEnhance(inst, def, bag.wallet);
    if (!preview.ok) {
      stopAuto(preview.reason ?? '无法强化');
      return;
    }
    startCycle();
  }

  function toggleAuto(): void {
    if (disposed) return;
    if (auto) {
      stopAuto('已手动停止');
      return;
    }
    if (animState === 'busy') return;
    const inst = selectedNow();
    if (!inst) return;
    if (inst.enhance >= autoTarget) {
      stopAuto(`已经是 +${inst.enhance}，目标 +${autoTarget} 无需强化`);
      return;
    }
    if (animState !== 'idle') {
      clearRevealTimer();
      animState = 'idle';
    }
    auto = true;
    autoReason = '';
    renderDynamic();
    autoStep();
  }

  function runEnhance(inst: ItemInstance): void {
    if (disposed) return;
    const uid = inst.uid;
    clearStepTimer();
    clearRevealTimer();
    clearAutoTimer();
    animState = 'busy';
    resultBanner = null;
    renderDynamic();
    stepTimer = later(ENHANCE_HEAT_MS, () => {
      stepTimer = null;
      if (disposed) return;
      const result = bag.enhance(uid, options.rng);
      if (result.outcome === 'success') {
        animState = 'ok';
        resultBanner = { text: `强化成功！+${result.instance.enhance}`, tone: 'ok' };
      } else if (result.outcome === 'keep') {
        animState = 'fail';
        resultBanner = { text: `强化失败，仍是 +${result.instance.enhance}`, tone: 'fail' };
      } else if (result.outcome === 'drop') {
        animState = 'fail';
        resultBanner = { text: result.instance.enhance === 0 ? '强化失败，仍是 +0' : `强化失败，降到 +${result.instance.enhance}`, tone: 'fail' };
      } else {
        animState = 'idle';
        const reason = result.preview.reason ?? '强化失败';
        resultBanner = { text: reason, tone: 'fail' };
        options.onChange?.();
        if (auto) {
          stopAuto(reason);
        } else {
          renderDynamic();
        }
        return;
      }
      options.onChange?.();
      renderDynamic();
      revealTimer = later(ENHANCE_REVEAL_MS, () => {
        revealTimer = null;
        if (disposed) return;
        animState = 'idle';
        if (auto) {
          const latest = selectedNow();
          if (!latest) {
            stopAuto('无可强化装备');
            return;
          }
          if (latest.enhance >= autoTarget) {
            stopAuto(`已达成 +${autoTarget}`);
            return;
          }
          renderDynamic();
          scheduleAutoNext();
        } else {
          renderDynamic();
        }
      });
    });
  }

  mount.addKeyHandler((event) => {
    if (!isEscapeKey(event)) return;
    event.preventDefault();
    close();
  });

  renderDynamic();
  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      auto = false;
      mount.dispose();
    },
  };
}
