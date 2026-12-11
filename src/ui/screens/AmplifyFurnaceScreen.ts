/**
 * 克伦特 · 增幅炉（docs/design/amplify-rework-spec.md §3；接口见 docs/api/ui.md §12.6）。
 *
 * 从 NPC 对话的「装备增幅」列表里选中一件红字装备后打开（NpcDialogScreen.openFurnace），是独立的模态面板：

 * - 布局：左 = 成功率大字（读规则层 AMPLIFY_SUCCESS_RATE，50%）+ 本次费用（矛盾 / 金币，不够标红）+ 「到 +N 期望材料」；中 = CSS 画的炉子（深色炉体 +
 *   香槟金边 + 炉口发光），装备色块放在炉口，头顶 +N 角标；右 = 这件装备的红字 / 无视 / 效果前后值（武器 = 伤害乘区，
 *   非武器 = 物防 +200/级）；底部「增 幅」大按钮（香槟金霓虹）、「自动增幅到 +N」下拉 + 开始 / 停止、取消。
 * - 动效（panels.css `.amplf-`，按面板 data-state 切换）：idle 炉火缓燃 → heating 炉口光效亮起 0.40s（400ms，橙红→金粒子，按钮禁用）
 *   → success 金光爆发 + 金色飘字「增幅成功！+N」+ 角标跳动 / fail 炉火熄灭灰暗 + 灰字「增幅失败…+N 不变」（冲 +7 及以下）或「增幅失败…−1」（冲 +8 起）→ 0.37s（370ms）后回 idle。
 * - 自动增幅：选目标（+5/+8/+10/+12/+15/+20/+25）按开始，每 0.47s（470ms）自动增幅一次；失败后继续，直到达标 / 材料耗尽 / 手动停止（再按开始或 A）。
 * - 规则全部走 EquipmentBag.amplify（成功率固定 50%，冲 +7 及以下失败不掉级、冲 +8 起只降 1 级，永不破碎 / 归 0；材料与金币先扣）；rng 由流程层给（带种子）。
 * - 「到 +N 期望材料」如实显示：50% 下每级至少 2.00 次，冲 +7 以内失败不掉级，+8 起失败降 1 级要回爬（expectedAttemptsForLevel 随机游走）。
 * - 键盘：Enter = 增幅，A = 自动开始 / 停止，Esc = 取消；所有定时器在 dispose 时清掉。
 */

import { EQUIPMENT_REGISTRY } from '../../data/equipment';
import { AMPLIFY_MAX, MATERIAL_MAODUN, EquipmentBag } from '../../sim/equipment';
import type { Rarity } from '../../sim/equipment';
import type { Rng } from '../../sim/rng';
import { button, el, isEscapeKey } from '../dom';
import { formatNumber, itemViewOf } from '../inventory-data';
import {
  AUTO_AMPLIFY_INTERVAL_MS,
  AUTO_AMPLIFY_TARGETS,
  FURNACE_HEAT_MS,
  FURNACE_REVEAL_MS,
  amplifyEffectHint,
  amplifyForecast,
  amplifyOutcomeText,
  amplifyPlan,
  formatApprox,
  formatIntervalSeconds,
  planStepsNote,
  planTitleText,
  type AutoAmplifyTarget,
  type NpcItemEntry,
  type OutcomeTone,
} from '../npc-dialog-data';
import { createCloseCircleButton, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import '../panels.css';

export interface AmplifyFurnaceOptions extends ScreenOptions {
  /** 当前角色背包（flow.bagFor）；增幅直接改它 */
  bag: EquipmentBag;
  /** 增幅的随机（流程层提供，带种子） */
  rng: Rng;
  /** 放进炉子的红字装备（uid 不变，实例每次增幅后被替换） */
  entry: NpcItemEntry;
  onClose: () => void;
}

export type AmplifyFurnaceHandle = ScreenHandle;

type FurnaceState = 'idle' | 'heating' | 'success' | 'fail';

/** 粒子数（CSS 动画的 --dx / --dy / --delay 在这里按角度算好写进行内变量） */
const PARTICLES = 16;

export function showAmplifyFurnaceScreen(options: AmplifyFurnaceOptions): AmplifyFurnaceHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-modal', panelClassName: 'amplf-panel' });
  const { panel } = mount;
  const bag = options.bag;
  const uid = options.entry.instance.uid;
  const def = options.entry.def;
  panel.dataset.state = 'idle';
  panel.dataset.furnace = 'amplify';

  // 对话列表的行按钮可能还有焦点：Enter / Space 会再次触发它，先移走
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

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
  });

  let disposed = false;
  let state: FurnaceState = 'idle';
  let lastFailKept = false;
  let auto = false;
  let autoTarget: AutoAmplifyTarget = AUTO_AMPLIFY_TARGETS[0];
  let autoReason = '';
  let floats = 0;

  /** 当前实例（增幅后 EquipmentBag 用新实例替换，uid 不变） */
  const instanceNow = () => bag.find(uid) ?? options.entry.instance;
  const entryNow = (): NpcItemEntry => {
    const instance = instanceNow();
    return { instance, def, view: itemViewOf(instance), equipped: options.entry.equipped };
  };

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    mount.dispose();
    options.onClose();
  };

  /** 飘字（面板内，1.5s 后移除；同时最多叠 3 条） */
  const float = (text: string, tone: OutcomeTone = 'good'): void => {
    const node = el('div', `amplf-float${tone === 'bad' ? ' is-bad' : tone === 'neutral' ? ' is-neutral' : ''}`, text);
    node.style.setProperty('--n', String(floats % 3));
    floats += 1;
    panel.appendChild(node);
    later(1500, () => node.remove());
  };

  const setState = (next: FurnaceState): void => {
    state = next;
    panel.dataset.state = next;
  };

  // ---------------------------------------------------------------- DOM

  const head = el('div', 'amplf-head');
  const headLeft = el('div', 'amplf-head-left');
  headLeft.appendChild(el('h2', 'amplf-title', '克伦特 · 增幅炉'));
  const subTitle = el('p', 'amplf-sub');
  headLeft.appendChild(subTitle);
  const wallet = el('div', 'amplf-wallet');
  head.append(headLeft, wallet);

  const grid = el('div', 'amplf-grid');

  // —— 左：成功率 / 本次费用 / 期望材料 ——
  const side = el('div', 'amplf-side');
  const rate = el('div', 'amplf-rate');
  rate.appendChild(el('span', 'amplf-rate-label', '成功率'));
  const rateValue = el('strong', 'amplf-rate-value', '');
  rate.appendChild(rateValue);
  const costs = el('dl', 'amplf-costs');
  const plan = el('div', 'amplf-plan');
  side.append(rate, costs, plan);

  // —— 中：炉子 ——
  const stage = el('div', 'amplf-stage');
  const badge = el('div', 'amplf-badge', '+0');
  const furnace = el('div', 'amplf-furnace');
  furnace.setAttribute('aria-hidden', 'true');
  furnace.appendChild(el('div', 'amplf-shell'));
  const mouth = el('div', 'amplf-mouth');
  mouth.appendChild(el('div', 'amplf-fire amplf-fire-a'));
  mouth.appendChild(el('div', 'amplf-fire amplf-fire-b'));
  const particles = el('div', 'amplf-particles');
  for (let i = 0; i < PARTICLES; i++) {
    const dot = el('span');
    const angle = (i / PARTICLES) * Math.PI * 2;
    const dist = 42 + (i % 4) * 16;
    dot.style.setProperty('--dx', `${(Math.cos(angle) * dist * 0.7).toFixed(1)}px`);
    dot.style.setProperty('--dy', `${(-Math.abs(Math.sin(angle)) * dist - 18).toFixed(1)}px`);
    dot.style.setProperty('--delay', `${(i % 5) * 80}ms`);
    particles.appendChild(dot);
  }
  const itemTile = el('div', 'amplf-item');
  const rays = el('div', 'amplf-rays');
  mouth.append(particles, itemTile, rays);
  furnace.append(mouth, el('div', 'amplf-base'));
  const stateText = el('p', 'amplf-state');
  stage.append(badge, furnace, stateText);

  // —— 右：装备信息 ——
  const info = el('div', 'amplf-info');
  const infoName = el('h3', 'amplf-info-name');
  const infoMeta = el('p', 'amplf-info-meta');
  const infoLines = el('ul', 'amplf-info-lines');
  info.append(infoName, infoMeta, infoLines);

  grid.append(side, stage, info);

  // —— 底部动作 ——
  const actions = el('div', 'amplf-actions');
  const go = button('增 幅', 'amplf-go');
  go.setAttribute('data-action', 'amplf-go');
  go.addEventListener('click', () => startCycle());
  const autoGroup = el('div', 'amplf-auto');
  autoGroup.appendChild(el('span', 'amplf-auto-label', '自动增幅到'));
  const targetSelect = el('select', 'amplf-target');
  targetSelect.setAttribute('aria-label', '自动增幅目标');
  for (const target of AUTO_AMPLIFY_TARGETS) {
    const option = el('option', undefined, `+${target}`);
    option.value = String(target);
    targetSelect.appendChild(option);
  }
  targetSelect.value = String(autoTarget);
  targetSelect.addEventListener('change', () => {
    const value = Number(targetSelect.value);
    if ((AUTO_AMPLIFY_TARGETS as readonly number[]).includes(value)) autoTarget = value as AutoAmplifyTarget;
    refresh();
  });
  const autoButton = button('开始', 'btn btn-ghost btn-sm amplf-auto-btn');
  autoButton.setAttribute('data-action', 'amplf-auto');
  autoButton.addEventListener('click', () => toggleAuto());
  autoGroup.append(targetSelect, autoButton);
  const notice = el('p', 'amplf-notice');
  actions.append(go, autoGroup, notice);

  const closeBtn = createCloseCircleButton(close);
  panel.append(closeBtn, head, grid, actions);

  // ---------------------------------------------------------------- 刷新


  const rarityName = (node: HTMLElement, rarity: Rarity): void => {
    node.classList.add('inv-rarity', `inv-rarity-${rarity}`);
    node.dataset.rarity = rarity;
  };

  const refresh = (): void => {
    const entry = entryNow();
    const { view, instance } = entry;
    const forecast = amplifyForecast(entry, bag);
    const level = instance.amplify;

    subTitle.textContent = `${view.name} · ${view.slotLabel} · Lv ${view.level}${entry.equipped ? ' · 已装备' : ''}`;
    wallet.replaceChildren();
    const gold = el('span', '', '金币 ');
    gold.appendChild(el('span', 'amplf-gold', formatNumber(bag.wallet.gold)));
    wallet.appendChild(gold);
    const maodunDef = EQUIPMENT_REGISTRY.items.get(MATERIAL_MAODUN);
    const chip = el('span', `amplf-chip${forecast.haveMaodun < forecast.maodun ? ' is-short' : ''}`);
    chip.appendChild(el('span', '', maodunDef?.name ?? '矛盾的结晶体'));
    chip.appendChild(el('span', 'amplf-gold', `×${formatNumber(forecast.haveMaodun)}`));
    wallet.appendChild(chip);

    rateValue.textContent = `${forecast.rate}%`;
    // 已满级：不存在「下一级」，不再显示那一档目标与费用
    const maxed = level >= AMPLIFY_MAX;
    costs.replaceChildren(
      el('dt', '', '目标'),
      el('dd', '', maxed ? `+${level}（已满级）` : `+${level} → +${forecast.target}`),
      el('dt', '', '矛盾'),
      el('dd', maxed || forecast.haveMaodun >= forecast.maodun ? undefined : 'is-short', maxed ? '—' : `×${formatNumber(forecast.maodun)}（有 ${formatNumber(forecast.haveMaodun)}）`),
      el('dt', '', '金币'),
      el('dd', maxed || forecast.haveGold >= forecast.gold ? undefined : 'is-short', maxed ? '—' : `${formatNumber(forecast.gold)}（有 ${formatNumber(forecast.haveGold)}）`),
    );

    // 到 +N 期望材料：目标跟随自动增幅下拉；已达标 / 已到上限时说明
    plan.replaceChildren();
    const planTitle = el('p', 'amplf-plan-title', planTitleText(autoTarget, forecast.rate));
    plan.appendChild(planTitle);
    if (level >= autoTarget || level >= AMPLIFY_MAX) {
      const line = el('span', 'amplf-plan-line is-gold', level >= AMPLIFY_MAX ? `已到增幅上限 +${AMPLIFY_MAX}` : `已达成 +${autoTarget}`);
      plan.appendChild(line);
    } else {
      const summary = amplifyPlan(def, level, autoTarget);
      plan.appendChild(el('span', 'amplf-plan-line is-gold', `期望 ≈ ${formatApprox(summary.expectedAttempts)} 次 · 矛盾 ≈ ${formatApprox(summary.expectedMaodun)} · 金币 ≈ ${formatApprox(summary.expectedGold)}`));
      plan.appendChild(el('span', 'amplf-plan-line', planStepsNote(summary.steps.length)));
      const steps = el('ul', 'amplf-plan-steps');
      for (const step of summary.steps.slice(0, 3)) steps.appendChild(el('li', '', `+${step.target}：矛盾 ×${step.maodun} · 金币 ${formatNumber(step.gold)}（期望 ${formatApprox(step.expectedAttempts)} 次）`));
      if (summary.steps.length > 3) steps.appendChild(el('li', '', `… 还有 ${summary.steps.length - 3} 级`));
      plan.appendChild(steps);
    }

    badge.textContent = `+${level}`;
    badge.classList.toggle('is-max', level >= AMPLIFY_MAX);
    itemTile.replaceChildren();
    itemTile.className = 'amplf-item';
    rarityName(itemTile, view.rarity);
    itemTile.appendChild(el('span', 'amplf-item-name', view.name));
    itemTile.appendChild(el('span', 'inv-plus is-amplify', `+${level}`));

    infoName.textContent = view.name;
    infoName.className = 'amplf-info-name';
    rarityName(infoName, view.rarity);
    infoMeta.textContent = `${view.rarityLabel} · ${view.slotLabel}${view.redStatLabel ? ` · ${view.redStatLabel}` : ''}`;
    const lines: { text: string; cls?: string }[] = [
      { text: `红字 ${forecast.redNow} → ${forecast.redNext}`, cls: 'is-gold' },
      { text: `无视防御攻击力 ${forecast.ignoreNow} → ${forecast.ignoreNext}` },
      { text: `${forecast.weapon ? '伤害乘区' : '物防'} ${forecast.effectNow} → ${forecast.effectNext}`, cls: 'is-gold' },
      { text: amplifyEffectHint(def), cls: 'is-muted' },
    ];
    if (!forecast.ok) lines.push({ text: forecast.reason, cls: 'is-bad' });
    infoLines.replaceChildren();
    for (const line of lines) infoLines.appendChild(el('li', line.cls, line.text));

    // 状态文案
    stateText.className = 'amplf-state';
    if (state === 'heating') {
      stateText.textContent = '炉火升温中…';
    } else if (state === 'success') {
      stateText.textContent = `增幅成功！+${level}`;
      stateText.classList.add('is-good');
    } else if (state === 'fail') {
      stateText.textContent = lastFailKept ? `增幅失败…仍是 +${level}` : `增幅失败…现在是 +${level}`;
      stateText.classList.add('is-bad');
    } else {
      stateText.textContent = level >= AMPLIFY_MAX ? '已到增幅上限' : '炉火正旺，随时可以增幅';
    }

    // 按钮
    const locked = state !== 'idle';
    go.disabled = locked || auto || !forecast.ok || level >= AMPLIFY_MAX;
    go.textContent = locked ? '增 幅 …' : '增 幅';
    autoGroup.classList.toggle('is-running', auto);
    targetSelect.disabled = auto;
    autoButton.textContent = auto ? '停止' : '开始';
    autoButton.classList.toggle('is-stop', auto);
    autoButton.disabled = level >= AMPLIFY_MAX;
    notice.textContent = auto ? `自动增幅中：目标 +${autoTarget}，每 ${formatIntervalSeconds(AUTO_AMPLIFY_INTERVAL_MS)} 秒一次` : autoReason;
  };

  // ---------------------------------------------------------------- 增幅循环

  const stopAuto = (reason: string): void => {
    auto = false;
    autoReason = reason;
    refresh();
  };

  const startCycle = (): void => {
    if (disposed || state !== 'idle') return;
    const forecast = amplifyForecast(entryNow(), bag);
    if (!forecast.ok) {
      if (auto) stopAuto(forecast.reason);
      else {
        autoReason = forecast.reason;
        refresh();
        float(forecast.reason, 'neutral');
      }
      return;
    }
    autoReason = '';
    lastFailKept = false;
    setState('heating');
    refresh();
    later(FURNACE_HEAT_MS, () => {
      if (disposed) return;
      const result = bag.amplify(uid, options.rng);
      const outcome = amplifyOutcomeText(result);
      if (result.outcome === 'rejected') {
        setState('idle');

        if (auto) stopAuto(outcome.text);
        else autoReason = result.preview.reason ?? '';
        refresh();
        float(outcome.text, 'neutral');
        return;
      }
      lastFailKept = result.outcome === 'keep';
      setState(result.outcome === 'success' ? 'success' : 'fail');
      refresh();
      float(outcome.text, outcome.tone);
      later(FURNACE_REVEAL_MS, () => {
        if (disposed) return;
        setState('idle');
        refresh();
        if (auto) later(AUTO_AMPLIFY_INTERVAL_MS, autoStep);
      });
    });
  };

  const autoStep = (): void => {
    if (disposed || !auto) return;
    const forecast = amplifyForecast(entryNow(), bag);
    if (forecast.current >= autoTarget) return stopAuto(`已达成 +${autoTarget}`);
    if (!forecast.ok) return stopAuto(forecast.reason);
    startCycle();
  };

  const toggleAuto = (): void => {
    if (disposed) return;
    if (auto) return stopAuto('已手动停止');
    const forecast = amplifyForecast(entryNow(), bag);
    if (forecast.current >= autoTarget) return stopAuto(`已经是 +${forecast.current}，目标 +${autoTarget} 无需增幅`);
    auto = true;
    autoReason = '';
    refresh();
    autoStep();
  };

  // ---------------------------------------------------------------- 键盘

  mount.addKeyHandler((event) => {
    // 下拉框有焦点时让它自己处理方向键 / Enter
    if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) {
      if (isEscapeKey(event)) {
        event.preventDefault();
        close();
      }
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      return;
    }
    if (event.code === 'Enter' || event.code === 'NumpadEnter') {
      event.preventDefault();
      if (!auto) startCycle();
      return;
    }
    if (event.code === 'KeyA') {
      event.preventDefault();
      toggleAuto();
      return;
    }
    if (isEscapeKey(event)) {
      event.preventDefault();
      close();
    }
  });

  refresh();

  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      mount.dispose();
    },
  };
}

