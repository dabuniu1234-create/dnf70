/** 青铜机关炉。装备、材料和增幅结果均由 EquipmentBag 提供。 */
import { itemIconFor } from '../../data/icons';
import { setEquipmentEdge } from '../equipment-edge';
import { resourceIcon } from '../resource-amount';
import { AMPLIFY_MAX, MATERIAL_MAODUN, amplifyFailureRule, type EquipmentBag } from '../../sim/equipment';
import type { Rarity } from '../../sim/equipment';
import type { Rng } from '../../sim/rng';
import { button, el, isEscapeKey } from '../dom';
import { formatNumber, itemViewOf } from '../inventory-data';
import {
  AUTO_AMPLIFY_INTERVAL_MS,
  FURNACE_HEAT_MS,
  FURNACE_REVEAL_MS,
  amplifyEffectHint,
  listAmplifiable,
  amplifyForecast,
  amplifyOutcomeText,
  formatIntervalSeconds,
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
  onClose: () => void;
}

export type AmplifyFurnaceHandle = ScreenHandle;

type FurnaceState = 'idle' | 'heating' | 'success' | 'fail';

/** 粒子数（CSS 动画的 --dx / --dy / --delay 在这里按角度算好写进行内变量） */
const PARTICLES = 32;
const RESULT_EFFECT_MS = 900;

export function showAmplifyFurnaceScreen(options: AmplifyFurnaceOptions): AmplifyFurnaceHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-modal', panelClassName: 'amplf-panel' });
  const { panel } = mount;
  const bag = options.bag;
  const eligible = listAmplifiable(bag);
  let selected = eligible.find((entry) => entry.equipped) ?? eligible[0];
  let pickerOpen = false;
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
  let resultEffectId = 0;
  let auto = false;
  let autoTarget = 1;
  let autoReason = '';
  let floats = 0;

  /** 当前实例（增幅后 EquipmentBag 用新实例替换，uid 不变） */
  const instanceNow = () => selected && (bag.find(selected.instance.uid) ?? selected.instance);
  const entryNow = (): NpcItemEntry | undefined => {
    const instance = instanceNow();
    if (!selected || !instance) return undefined;
    return { instance, def: selected.def, view: itemViewOf(instance), equipped: selected.equipped };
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
  headLeft.appendChild(el('h2', 'amplf-title', '装备增幅'));


  const picker = el('div', 'amplf-picker');
  picker.id = 'amplf-equipment-picker';
  const choose = button('', 'amplf-choose');
  choose.setAttribute('aria-label', '更换装备');
  choose.setAttribute('aria-controls', picker.id);
  const bagIcon = el('img');
  bagIcon.src = './assets/ui/town-bag.png';
  bagIcon.alt = '';
  choose.appendChild(bagIcon);
  choose.addEventListener('click', () => {
    pickerOpen = !pickerOpen;
    refresh();
    if (pickerOpen) picker.querySelector('button')?.focus();
  });
  head.append(headLeft, choose, picker);

  const grid = el('div', 'amplf-grid');

  // 等级、成功率与费用
  const rank = el('div', 'amplf-rank');
  const rate = el('div', 'amplf-rate');
  rate.appendChild(el('span', 'amplf-rate-label', '成功率'));
  const rateValue = el('strong', 'amplf-rate-value', '');
  const rateTrack = el('div', 'amplf-rate-track');
  rateTrack.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 10; i++) rateTrack.appendChild(el('span'));
  rate.append(rateValue, rateTrack);
  const costs = el('dl', 'amplf-costs');

  // 左侧炉体与装备预览
  const stage = el('div', 'amplf-stage');
  const badge = el('div', 'amplf-badge', '+0');
  const furnace = el('div', 'amplf-furnace');
  const furnaceArt = el('img', 'amplf-art');
  furnaceArt.src = './assets/ui/amplify-bronze-furnace.webp';
  furnaceArt.alt = '';
  furnace.appendChild(furnaceArt);
  const mouth = el('div', 'amplf-mouth');

  const particles = el('div', 'amplf-particles');
  for (let i = 0; i < PARTICLES; i++) {
    const dot = el('span');
    const angle = (i / PARTICLES) * Math.PI * 2;
    const dist = 70 + (i % 5) * 21;
    dot.style.setProperty('--dx', `${(Math.cos(angle) * dist).toFixed(1)}px`);
    dot.style.setProperty('--dy', `${(Math.sin(angle) * dist).toFixed(1)}px`);
    dot.style.setProperty('--delay', `${(i % 5) * 22}ms`);
    particles.appendChild(dot);
  }
  const itemTile = el('img', 'amplf-item');
  itemTile.alt = '';
  const rays = el('div', 'amplf-rays');
  const wave = el('div', 'amplf-wave');
  mouth.append(rays, wave, particles, itemTile, badge);
  furnace.appendChild(mouth);
  const stateText = el('p', 'amplf-state');
  stateText.setAttribute('role', 'status');
  stage.append(furnace, stateText, el('p', 'amplf-cost-title', '本次消耗 / 持有'), costs);

  // —— 右：装备信息 ——
  const info = el('div', 'amplf-info');
  const infoName = el('h3', 'amplf-info-name');
  const infoMeta = el('p', 'amplf-info-meta');
  const infoLines = el('ul', 'amplf-info-lines');
  const equipment = el('div', 'amplf-equipment');
  equipment.append(infoName, infoMeta);
  const risk = el('p', 'amplf-risk');
  info.append(equipment, rank, rate, risk, el('h3', 'amplf-section-title', '属性变化'), infoLines);
  grid.append(stage, info);

  // —— 底部动作 ——
  const actions = el('div', 'amplf-actions');
  const go = button('增幅', 'amplf-go');
  go.setAttribute('data-action', 'amplf-go');
  go.addEventListener('click', () => startCycle());
  const autoGroup = el('div', 'amplf-auto');
  const adjust = el('div', 'amplf-adjust');
  const decrease = button('−', 'amplf-step');
  const increase = button('+', 'amplf-step');
  decrease.setAttribute('aria-label', '降低目标等级');
  increase.setAttribute('aria-label', '提高目标等级');
  const targetSelect = el('select', 'amplf-target');
  targetSelect.setAttribute('aria-label', '自动增幅目标');
  targetSelect.addEventListener('change', () => setAutoTarget(Number(targetSelect.value)));
  decrease.addEventListener('click', () => setAutoTarget(autoTarget - 1));
  increase.addEventListener('click', () => setAutoTarget(autoTarget + 1));
  adjust.append(decrease, targetSelect, increase);
  const autoButton = button('开始', 'amplf-auto-btn');
  autoButton.setAttribute('data-action', 'amplf-auto');
  autoButton.addEventListener('click', () => toggleAuto());
  autoGroup.append(adjust, autoButton);
  const notice = el('p', 'amplf-notice');
  actions.append(go, el('h3', 'amplf-section-title', '自动增幅到'), autoGroup, notice);

  const closeBtn = createCloseCircleButton(close);
  info.appendChild(actions);
  panel.append(closeBtn, head, grid);

  // ---------------------------------------------------------------- 刷新


  const rarityName = (node: HTMLElement, rarity: Rarity): void => {
    node.classList.add('inv-rarity', `inv-rarity-${rarity}`);
    node.dataset.rarity = rarity;
  };

  const setAutoTarget = (target: number): void => {
    autoTarget = target;
    autoReason = '';
    refresh();
  };

  const refresh = (): void => {
    const entry = entryNow();
    panel.classList.toggle('is-empty', !entry);
    choose.disabled = !entry || state !== 'idle' || auto;
    picker.hidden = !pickerOpen;
    choose.setAttribute('aria-expanded', String(pickerOpen));
    picker.replaceChildren();
    if (pickerOpen) {
      for (const option of listAmplifiable(bag)) {
        const row = button(option.view.name + ' +' + option.instance.amplify, 'amplf-picker-row');
        row.setAttribute('aria-pressed', String(option.instance.uid === entry?.instance.uid));
        row.addEventListener('click', () => {
          selected = option;
          pickerOpen = false;
          autoReason = '';
          autoTarget = Math.min(AMPLIFY_MAX, option.instance.amplify + 1);
          delete stage.dataset.result;
          refresh();
          choose.focus();
        });
        picker.appendChild(row);
      }
    }

    setEquipmentEdge(mouth, entry?.instance.amplify ?? 0);
    if (!entry) {
      infoName.textContent = '没有可增幅的装备';
      infoMeta.textContent = '给装备赋予红字后，即可进行增幅。';
      stateText.textContent = '炉口空置';
      go.disabled = true;
      autoButton.disabled = true;
      targetSelect.disabled = true;
      return;
    }
    const { view, instance, def } = entry;
    const forecast = amplifyForecast(entry, bag);
    const level = instance.amplify;
    const maxed = level >= AMPLIFY_MAX;

    rateValue.textContent = maxed ? '—' : forecast.rate + '%';
    Array.from(rateTrack.children).forEach((segment, i) => {
      segment.classList.toggle('is-lit', !maxed && i < forecast.rate / 10);
    });
    rank.replaceChildren(el('strong', undefined, '+' + level));
    if (!maxed) rank.append(el('span', undefined, '→'), el('strong', 'amplf-next', '+' + forecast.target));
    risk.textContent = maxed ? '已到增幅上限' : '失败 +' + (amplifyFailureRule(forecast.target) === 'drop' ? level - 1 : level);
    costs.replaceChildren();
    for (const [resource, cost, owned] of [
      [MATERIAL_MAODUN, forecast.maodun, forecast.haveMaodun],
      ['gold', forecast.gold, forecast.haveGold],
    ] as const) {
      const label = el('dt');
      label.append(resourceIcon(resource));
      const value = el('dd');
      value.append(el('strong', !maxed && cost > owned ? 'is-short' : undefined, maxed ? '—' : formatNumber(cost)));
      value.append(el('span', undefined, ' / ' + formatNumber(owned)));
      const pair = el('div');
      pair.append(label, value);
      costs.appendChild(pair);
    }

    badge.textContent = '+' + level;
    itemTile.src = itemIconFor(def);
    infoName.textContent = view.name;
    infoName.className = 'amplf-info-name';
    rarityName(infoName, view.rarity);
    infoMeta.textContent = 'LV' + view.level + ' ' + view.slotLabel + (entry.equipped ? ' · 已装备' : '');

    infoLines.replaceChildren();
    const rows = [
      [view.redStatLabel ?? '异次元属性', '+' + forecast.redNow, '+' + forecast.redNext],
      ...(forecast.weapon ? [['无视防御攻击力', String(forecast.ignoreNow), String(forecast.ignoreNext)]] : []),
      [forecast.weapon ? '武器伤害倍率' : '物理防御', forecast.effectNow.split(' ')[1], forecast.effectNext.split(' ')[1]],
    ];
    for (const [label, now, next] of rows) {
      const row = el('li');
      row.append(el('span', undefined, label), el('span', undefined, now));
      if (!maxed) row.append(el('span', 'amplf-stat-arrow', '→'), el('strong', 'amplf-next', next));
      infoLines.appendChild(row);
    }
    infoLines.title = amplifyEffectHint(def);

    // 状态文案
    stateText.className = 'amplf-state';
    if (state === 'heating') {
      stateText.textContent = '炉火升温中…';
    } else if (state === 'success') {
      stateText.textContent = `增幅成功！+${level}`;
      stateText.classList.add('is-good');
    } else if (state === 'fail') {
      stateText.textContent = '失败 +' + level;
      stateText.classList.add('is-bad');
    } else {
      stateText.textContent = level >= AMPLIFY_MAX ? '已到增幅上限' : '炉火正旺，随时可以增幅';
    }

    // 按钮
    const locked = state !== 'idle';
    go.disabled = locked || auto || !forecast.ok || level >= AMPLIFY_MAX;
    go.textContent = locked ? '增幅中…' : '增幅';
    autoGroup.classList.toggle('is-running', auto);
    const minTarget = Math.min(AMPLIFY_MAX, level + 1);
    if (!auto && state === 'idle') autoTarget = Math.max(minTarget, autoTarget);
    const firstTarget = Math.min(minTarget, autoTarget);
    if (targetSelect.options[0]?.value !== String(firstTarget)) {
      targetSelect.replaceChildren();
      for (let target = firstTarget; target <= AMPLIFY_MAX; target++) {
        const option = el('option', undefined, '+' + target);
        option.value = String(target);
        targetSelect.appendChild(option);
      }
    }
    targetSelect.value = String(autoTarget);
    targetSelect.disabled = locked || auto || maxed;
    decrease.disabled = targetSelect.disabled || autoTarget <= minTarget;
    increase.disabled = targetSelect.disabled || autoTarget >= AMPLIFY_MAX;
    autoButton.textContent = auto ? '停止' : '开始';
    autoButton.classList.toggle('is-stop', auto);
    autoButton.disabled = !auto && (locked || !forecast.ok || maxed);
    notice.textContent = auto ? `自动增幅中：目标 +${autoTarget}，每 ${formatIntervalSeconds(AUTO_AMPLIFY_INTERVAL_MS)} 秒一次` : autoReason || (!maxed && !forecast.ok ? forecast.reason : '');
  };

  // ---------------------------------------------------------------- 增幅循环

  const stopAuto = (reason: string): void => {
    auto = false;
    autoReason = reason;
    refresh();
  };

  const startCycle = (): void => {
    if (disposed || state !== 'idle') return;
    const entry = entryNow();
    if (!entry) return;
    const forecast = amplifyForecast(entry, bag);
    if (!forecast.ok) {
      if (auto) stopAuto(forecast.reason);
      else {
        autoReason = forecast.reason;
        refresh();
        float(forecast.reason, 'neutral');
      }
      return;
    }
    pickerOpen = false;
    const uid = entry.instance.uid;
    autoReason = '';
    delete stage.dataset.result;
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
      const success = result.outcome === 'success';
      setState(success ? 'success' : 'fail');
      stage.dataset.result = success ? 'success' : 'fail';
      const effectId = ++resultEffectId;
      later(RESULT_EFFECT_MS, () => {
        if (effectId === resultEffectId) delete stage.dataset.result;
      });
      refresh();
      float(success ? outcome.text : '失败 +' + result.instance.amplify, outcome.tone);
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
    const entry = entryNow();
    if (!entry) return;
    const forecast = amplifyForecast(entry, bag);
    if (forecast.current >= autoTarget) return stopAuto(`已达成 +${autoTarget}`);
    if (!forecast.ok) return stopAuto(forecast.reason);
    startCycle();
  };

  const toggleAuto = (): void => {
    if (disposed) return;
    if (auto) return stopAuto('已手动停止');
    const entry = entryNow();
    if (!entry) return;
    const forecast = amplifyForecast(entry, bag);
    if (forecast.current >= autoTarget) return stopAuto(`已经是 +${forecast.current}，目标 +${autoTarget} 无需增幅`);
    auto = true;
    autoReason = '';
    refresh();
    autoStep();
  };

  // ---------------------------------------------------------------- 键盘

  mount.addKeyHandler((event) => {
    if (pickerOpen && isEscapeKey(event)) {
      event.preventDefault();
      pickerOpen = false;
      refresh();
      choose.focus();
      return;
    }
    if (pickerOpen || (event.target instanceof HTMLButtonElement && !isEscapeKey(event) && event.code !== 'KeyA')) return;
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
      if (!auto && !event.repeat) startCycle();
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

