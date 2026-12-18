import { EQUIPMENT_REGISTRY } from '../../data/equipment';
import { resolveWeaponArtKey, weaponArtPath } from '../../data/appearance';
import { itemIconFor, materialIconFor } from '../../data/icons';
import { setEquipmentEdge } from '../equipment-edge';
import {
  ENHANCEABLE_SLOTS,
  EQUIP_SLOTS,
  ENHANCE_MAX,
  MATERIAL_LUYAN,
  MATERIAL_LUCK,
  MATERIAL_GUARD,
  ENHANCE_LUCK_BONUS,
  itemDisplayNameClass,
  previewEnhance,
  type EquipmentBag,
  type ItemInstance,
} from '../../sim/equipment';
import type { Rng } from '../../sim/rng';
import { amplifyDamageMultiplier } from '../../sim/stats/amplify-bonus';
import { button, el, isEscapeKey } from '../dom';
import { resourceAmount } from '../resource-amount';
import { formatNumber, itemViewOf } from '../inventory-data';
import { attachItemTooltip, hideItemTooltip } from '../item-tooltip';
import {
  AUTO_ENHANCE_INTERVAL_MS,
  ENHANCE_HEAT_MS,
  ENHANCE_REVEAL_MS,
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
  let autoTarget = Math.min(ENHANCE_MAX, (selectedUid ? bag.find(selectedUid)?.enhance ?? 0 : 0) + 1);
  const aids = { lucky: false, protect: false };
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
  const choose = button('', 'enh-bag');
  const bagIcon = el('img');
  bagIcon.alt = '';
  bagIcon.src = './assets/ui/town-bag.png';
  choose.append(bagIcon);
  choose.addEventListener('click', togglePicker);
  head.append(headLeft, choose);

  const body = el('div', 'enh-body');
  const stage = el('div', 'enh-stage');
  // 结算后面板会立即重绘，让光效独立播放到结束。
  const orbit = el('div', 'enh-orbit');
  const dial = el('div', 'enh-dial');
  const effects = el('div', 'enh-effects');
  effects.setAttribute('aria-hidden', 'true');
  orbit.append(dial, effects);
  const payment = el('div', 'enh-payment');
  stage.append(orbit, payment);
  function showResultEffect(success: boolean, level: number): void {
    const burst = el('div', success ? 'enh-burst is-gold' : 'enh-burst is-ash');
    // 连续强化时在下一次读条前收尾，最后一次保留完整的结果展示。
    if (auto && level < autoTarget) {
      burst.style.setProperty('--duration', (ENHANCE_REVEAL_MS + AUTO_ENHANCE_INTERVAL_MS) + 'ms');
    }
    const flash = el('div', 'enh-flash');
    const label = el('strong', 'enh-outcome', success ? '强化成功' : '强化失败');
    burst.append(flash, label);
    for (let i = 0; i < 36; i++) {
      const spark = el('i');
      const angle = i * Math.PI / 18;
      const radius = 26 + (i * 7) % 17;
      spark.style.setProperty('--dx', Math.cos(angle) * radius + 'cqw');
      spark.style.setProperty('--dy', (Math.sin(angle) * radius + (success ? -3 : 10)) + 'cqw');
      spark.style.animationDelay = (i % 5) * 32 + 'ms';
      burst.append(spark);
    }
    burst.addEventListener('animationend', event => {
      if (event.target === burst && event.animationName === 'forge-fade') burst.remove();
    });
    effects.replaceChildren(burst);
  }
  const left = el('div', 'enh-left');
  left.hidden = true;
  function togglePicker(): void {
    if (animState === 'busy' && !auto) return;
    if (auto) interruptForSwitch();
    left.hidden = !left.hidden;
    stage.hidden = !left.hidden;
    effects.replaceChildren();
    if (!left.hidden) activeTab = selectedUid && bag.whereIs(selectedUid) === 'bag' ? 'bag' : 'worn';
    renderDynamic();
  }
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
  body.append(stage, left, right);
  panel.append(closeBtn, head, body);
  mount.stagger();

  function renderDynamic(): void {
    if (disposed) return;
    hideItemTooltip();
    const { worn, inBag } = getLists();
    const luyanCount = bag.wallet.materials[MATERIAL_LUYAN] ?? 0;

    choose.disabled = !auto && animState === 'busy';
    choose.title = left.hidden ? '更换装备' : '返回星盘';
    choose.setAttribute('aria-label', choose.title);
    choose.setAttribute('aria-expanded', String(!left.hidden));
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
      setEquipmentEdge(cell, inst.enhance);
      attachItemTooltip(cell, () => ({ bag, item: view, instance: inst }));
      cell.addEventListener('click', () => {
        if (disposed) return;
        if (!auto && animState === 'busy') return;
        interruptForSwitch();
        selectedUid = inst.uid;
        autoTarget = Math.min(ENHANCE_MAX, inst.enhance + 1);
        left.hidden = true;
        stage.hidden = false;
        resultBanner = null;
        renderDynamic();
      });
      grid.appendChild(cell);
    }

    right.replaceChildren();
    dial.replaceChildren();
    payment.replaceChildren();
    if (!selected) {
      dial.appendChild(el('div', 'gamepanel-empty', '无可强化装备'));
      return;
    }

    const def = EQUIPMENT_REGISTRY.items.get(selected.itemId)!;
    const preview = previewEnhance(selected, def, bag.wallet, aids);
    const maxed = selected.enhance >= ENHANCE_MAX;
    const charge = selected.enhanceCharge ?? 0;
    const locked = auto || animState === 'busy';
    const lucky = bag.wallet.materials[MATERIAL_LUCK] ?? 0;
    const guards = bag.wallet.materials[MATERIAL_GUARD] ?? 0;
    const guaranteed = charge >= 100;
    dial.className = 'enh-dial is-' + animState;
    const title = el('div', 'enh-name inv-rarity ' + itemDisplayNameClass(selected), def.name);
    title.dataset.rarity = def.rarity;
    const rate = el('div', 'enh-rate', maxed ? '已达强化上限' : '强化成功率 ');
    if (!maxed) rate.append(el('strong', '', preview.rate + '%'));
    const slot = button('', 'enh-center');
    slot.title = '更换装备';
    slot.disabled = animState === 'busy' && !auto;
    slot.addEventListener('click', togglePicker);
    const art = el('img');
    const key = resolveWeaponArtKey(def.weaponType ?? null, def.rarity, def.id, null);
    art.alt = def.name;
    const icon = itemIconFor(def);
    art.src = key ? weaponArtPath(key) : icon;
    art.classList.toggle('is-blade', !!key && !key.startsWith('item:'));
    art.onerror = () => { art.onerror = null; art.classList.remove('is-blade'); art.src = icon; };
    slot.append(art, el('b', '', '+' + selected.enhance));
    setEquipmentEdge(slot, selected.enhance);
    dial.append(title, rate, slot);

    function supply(name: string, id: string, count: number, need: number, optional: boolean) {
      const node = optional ? button('', 'enh-supply is-luck') : el('div', 'enh-supply is-coal');
      const orb = el('span', 'enh-orb');
      const img = el('img');
      img.alt = '';
      img.src = materialIconFor(id);
      orb.append(img);
      node.append(orb, el('span', '', name), el('strong', count < need ? 'is-short' : '', formatNumber(count) + ' / ' + need));
      return node;
    }
    const charm = supply('幸运符', MATERIAL_LUCK, lucky, maxed || guaranteed ? 0 : 1, true) as HTMLButtonElement;
    charm.setAttribute('aria-pressed', String(aids.lucky));
    charm.title = '成功率提高 ' + ENHANCE_LUCK_BONUS + ' 个百分点，满充能时不消耗。可从冒险家启程免费礼包获得';
    charm.disabled = locked || maxed || (!aids.lucky && (guaranteed || !lucky));
    charm.addEventListener('click', () => { aids.lucky = !aids.lucky; autoReason = ''; renderDynamic(); });
    dial.append(supply('炉岩碳', MATERIAL_LUYAN, luyanCount, maxed ? 0 : preview.cost.luyan, false), charm);
    const guard = button('', 'enh-guard');
    const ticket = el('img');
    ticket.src = materialIconFor(MATERIAL_GUARD);
    ticket.alt = '';
    guard.append(ticket, '强化保护券', el('span', '', '持有 ' + formatNumber(guards)));
    guard.title = '冲击 +8 及以上时，失败消耗 1 张，保留当前等级';
    guard.setAttribute('aria-pressed', String(aids.protect));
    guard.disabled = locked || maxed || (!aids.protect && !guards);
    guard.addEventListener('click', () => { aids.protect = !aids.protect; autoReason = ''; renderDynamic(); });
    const cost = el('div', 'enh-cost', '消耗 / 持有');
    const gold = resourceAmount('gold', formatNumber(maxed ? 0 : preview.cost.gold) + ' / ' + formatNumber(bag.wallet.gold));
    gold.classList.toggle('is-short', !maxed && bag.wallet.gold < preview.cost.gold);
    cost.append(gold);
    payment.append(guard, cost);
    const next = Math.min(ENHANCE_MAX, preview.target);
    const level = el('div', 'enh-level');
    level.append(el('span', '', '+' + selected.enhance));
    if (!maxed) level.append(el('i', '', '»'), el('strong', '', '+' + next));
    const meter = el('div', guaranteed ? 'enh-meter is-full' : 'enh-meter');
    const caption = el('div', '', '强化充能值');
    caption.append(el('strong', '', charge + '%'));
    const bar = el('progress');
    bar.max = 100;
    bar.value = charge;
    bar.setAttribute('aria-label', '强化充能值');
    meter.append(caption, bar, el('small', '', '满值后下次必定成功'));
    const stats = el('div', 'enh-gains');
    stats.append(el('div', 'enh-section', '强化属性'));
    const before = preview.ignoreNow;
    const after = preview.ignoreNext;
    for (const label of ['无视防御物攻', '无视防御魔攻']) {
      const row = el('div', 'enh-stat');
      row.append(label, el('span', '', String(before)), el('span', '', '→'), el('strong', '', String(after)), el('strong', '', '+' + (after - before)));
      stats.append(row);
    }
    if (def.slot === 'weapon') stats.title = '武器伤害倍率 ×' + amplifyDamageMultiplier(selected.enhance).toFixed(3) + ' → ×' + amplifyDamageMultiplier(next).toFixed(3);
    const go = button(animState === 'busy' ? '强化中…' : maxed ? '已满级' : guaranteed ? '强化一次 · 必定成功' : '强化一次', 'enh-go-btn');
    go.dataset.action = 'start-enhance';
    const forgeIcon = el('img');
    forgeIcon.src = './assets/ui/forge.svg';
    forgeIcon.alt = '';
    go.prepend(forgeIcon);
    go.disabled = auto || animState !== 'idle' || !preview.ok;
    go.addEventListener('click', startCycle);
    right.append(el('div', 'enh-label', '强化等级'), level, meter, stats, go, el('div', 'enh-section', '自动强化'));

    if (!auto && autoTarget <= selected.enhance) autoTarget = next;
    const group = el('div', 'enh-auto', '目标等级');
    const adjust = el('div', 'enh-adjust');
    const select = el('select', 'enh-target');
    select.setAttribute('aria-label', '自动强化目标');
    for (let target = next; target <= ENHANCE_MAX; target++) {
      const opt = el('option', '', '+' + target);
      opt.value = String(target);
      select.append(opt);
    }
    select.value = String(autoTarget);
    select.disabled = locked || maxed;
    select.addEventListener('change', () => { autoTarget = Number(select.value); autoReason = ''; renderDynamic(); });
    const step = (delta: number) => {
      const btn = button(delta > 0 ? '+' : '−', 'enh-step');
      btn.disabled = locked || autoTarget + delta < next || autoTarget + delta > ENHANCE_MAX;
      btn.addEventListener('click', () => { autoTarget += delta; autoReason = ''; renderDynamic(); });
      return btn;
    };
    adjust.append(step(-1), select, step(1));
    const start = button(auto ? '停止' : '开始', 'enh-auto-btn' + (auto ? ' is-stop' : ''));
    start.dataset.action = 'enhance-auto';
    start.disabled = !auto && (!preview.ok || animState === 'busy');
    start.addEventListener('click', toggleAuto);
    group.append(adjust, start);
    const message = autoReason || (animState === 'busy' ? '正在强化…' : '') || resultBanner?.text || preview.reason;
    const notice = el('div', 'enh-notice', message);
    notice.setAttribute('role', 'status');
    right.append(group, notice);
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
    const preview = previewEnhance(inst, def, bag.wallet, aids);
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
    const preview = previewEnhance(inst, def, bag.wallet, aids);
    if (!preview.ok) {
      stopAuto(preview.reason ?? '无法强化');
      return;
    }
    startCycle();
  }

  function toggleAuto(): void {
    if (disposed) return;
    if (auto) {
      clearStepTimer();
      clearRevealTimer();
      animState = 'idle';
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
    left.hidden = true;
    stage.hidden = false;
    effects.replaceChildren();
    animState = 'busy';
    resultBanner = null;
    renderDynamic();
    stepTimer = later(ENHANCE_HEAT_MS, () => {
      stepTimer = null;
      if (disposed) return;
      const result = bag.enhance(uid, options.rng, aids);
      if (result.outcome === 'success') {
        animState = 'ok';
        resultBanner = { text: `强化成功！+${result.instance.enhance}`, tone: 'ok' };
      } else if (result.outcome === 'keep') {
        animState = 'fail';
        resultBanner = { text: `强化失败，保留 +${result.instance.enhance}${result.spent.guard ? ' · 已消耗保护券' : ''}`, tone: 'fail' };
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
      showResultEffect(result.outcome === 'success', result.instance.enhance);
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
    if (!left.hidden) togglePicker();
    else close();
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
