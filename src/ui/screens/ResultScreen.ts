/** 结算时先选择奖励，再回城或继续挑战。 */
import { EQUIPMENT_REGISTRY } from '../../data/equipment';
import { itemIconFor } from '../../data/icons';
import { button, el, isConfirmKey, isEscapeKey } from '../dom';
import { formatDuration, resultGrade, RARITY_LABEL, type DropItem, type GameLaunch, type ScoreResult } from '../flow-data';
import type { RunStats } from '../run-stats';
import { mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

const CHOICE_SECONDS = 5;
const RETURN_SECONDS = 15;
const REVEAL_MS = 700;

export type RunOutcome = 'clear' | 'failed' | 'quit';

export interface RunResult {
  outcome: RunOutcome;
  launch: GameLaunch;
  stats: RunStats;
  score: ScoreResult;
  drops: readonly DropItem[];
}

export interface ResultScreenOptions extends ScreenOptions {
  result: RunResult;
  cardCount: number;
  randomCard: () => number;
  onCollect: () => void;
  onClaim: (index: number) => readonly DropItem[];
  onTown: () => void;
  onRetry: () => void;
  onTitle: () => void;
}

export function showResultScreen(options: ResultScreenOptions): ScreenHandle {
  const { result } = options;
  const mount = mountScreen({ parent: options.parent, className: 'is-modal', panelClassName: 'result-panel' });
  const { panel } = mount;
  const cleared = result.outcome === 'clear';
  const quit = result.outcome === 'quit';
  const training = result.launch.mode === 'training';

  const head = el('div', 'result-head');
  const heading = el('div', 'result-heading');
  heading.append(
    el('div', 'result-outcome', cleared ? (training ? '训练完成' : '地下城通关') : quit ? '中途退出' : '挑战失败'),
    el('h2', '', result.launch.dungeonName),
  );
  const rank = el('div', 'result-rank');
  const letter = quit ? '—' : resultGrade(result.launch.dungeonId, result.score, result.stats);
  const grade = el('div', 'grade', letter);
  grade.dataset.grade = letter;
  grade.setAttribute('aria-label', '评级 ' + letter);
  rank.appendChild(grade);
  head.append(heading, rank);
  panel.appendChild(head);

  // 数据（每格 = 一个「名称 + 数值」对，三列）
  const stats = el('dl', 'stat-grid');
  const stat = (key: string, label: string, value: string): void => {
    const cell = el('div', 'stat');
    cell.setAttribute('data-stat', key);
    cell.appendChild(el('dt', '', label));
    cell.appendChild(el('dd', '', value));
    stats.appendChild(cell);
  };
  stat('time', '用时', formatDuration(result.stats.elapsedTicks));
  stat('kills', '击倒', String(result.stats.kills));
  stat('maxCombo', '最高连击', String(result.stats.maxCombo));
  stat('hits', '命中', String(result.stats.hits));
  stat('dealt', '造成伤害', Math.round(result.stats.damageDealt).toLocaleString('en-US'));
  stat('taken', '受到伤害', Math.round(result.stats.damageTaken).toLocaleString('en-US'));
  panel.appendChild(stats);

  const rewards = el('section', 'result-rewards');
  const status = el('div', 'drop-title', options.cardCount ? '' :
    cleared ? '训练奖励已入包' : quit ? '中途退出，未获得通关奖励' : '挑战失败，未获得通关奖励');
  status.setAttribute('aria-live', 'polite');
  const row = el('div', 'reward-deck');
  const list = el('div', 'reward-loot');
  const iconFor = (item: DropItem): HTMLImageElement => {
    const image = el('img');
    const def = EQUIPMENT_REGISTRY.items.get(item.itemId ?? '');
    image.src = itemIconFor(def ?? { id: item.itemId });
    image.alt = '';
    image.draggable = false;
    image.title = item.name + ' · ' + RARITY_LABEL[item.rarity] + ' ×' + item.count;
    return image;
  };
  function showItems(items: readonly DropItem[]): void {
    for (const item of items) {
      const chip = el('span', 'reward-item rarity-' + item.rarity);
      chip.append(iconFor(item), el('span', '', item.name + ' ×' + item.count));
      list.appendChild(chip);
    }
  }
  rewards.appendChild(status);
  if (options.cardCount) rewards.appendChild(row);
  rewards.appendChild(list);
  panel.appendChild(rewards);
  showItems(result.drops);

  let choosing = options.cardCount > 0;
  let collecting = false;
  let timer: number | undefined;
  let reveal: number | undefined;
  const clock = el('span', 'reward-clock');
  clock.setAttribute('role', 'timer');
  const stopClock = (): void => window.clearInterval(timer);
  const countdown = (seconds: number, label: string, finish: () => void): void => {
    stopClock();
    clock.setAttribute('aria-label', label + '倒计时');
    const deadline = performance.now() + seconds * 1000;
    let previous = -1;
    const update = (): void => {
      const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
      if (previous === left) return;
      previous = left;
      clock.textContent = left + 's';
      clock.classList.toggle('is-urgent', left <= 3);
      if (!left) {
        stopClock();
        finish();
      }
    };
    timer = window.setInterval(update, 100);
    update();
  };
  mount.addCleanup(() => {
    stopClock();
    window.clearTimeout(reveal);
  });
  let done = false;
  const act = (action: () => void) => (): void => {
    if (done || choosing) return;
    done = true;
    mount.dispose();
    action();
  };
  const town = button(choosing ? '立即回城' : '回城', 'btn btn-primary');
  town.setAttribute('data-action', 'town');
  town.addEventListener('click', act(options.onTown));
  const retry = button('再来一次', 'btn btn-ghost');
  retry.setAttribute('data-action', 'retry');
  retry.addEventListener('click', act(options.onRetry));
  const title = button('返回标题', 'btn btn-ghost btn-sm');
  title.setAttribute('data-action', 'title');
  title.addEventListener('click', act(options.onTitle));
  const actions = el('div', 'btn-row');
  const exits = [town, retry, title];
  actions.append(...exits);
  panel.appendChild(actions);
  for (const exit of exits) exit.disabled = choosing;

  const collect = (): void => {
    if (done || collecting) return;
    collecting = true;
    mount.wrap.classList.remove('is-modal');
    mount.wrap.classList.add('is-collecting');
    panel.replaceChildren(clock, actions);
    options.onCollect();
    countdown(RETURN_SECONDS, '自动回城', act(options.onTown));
  };

  const cards: HTMLButtonElement[] = [];
  const choose = (index: number): void => {
    const chosen = cards[index];
    if (!choosing || done || !chosen) return;
    const items = options.onClaim(index);
    if (!items.length) return;
    choosing = false;
    stopClock();
    for (const card of cards) card.disabled = true;
    const face = el('span', 'reward-face');
    const icons = el('span', 'reward-icons');
    for (const item of items) icons.appendChild(iconFor(item));
    face.append(icons, el('span', 'reward-claimed', '已领取'));
    chosen.appendChild(face);
    chosen.classList.add('is-flipped');
    chosen.setAttribute('aria-label', '已领取第 ' + (index + 1) + ' 张奖励牌');
    status.textContent = '通关奖励已入包';
    showItems(items);
    for (const exit of exits) exit.disabled = false;
    reveal = window.setTimeout(collect, REVEAL_MS);
  };

  for (let i = 0; i < options.cardCount; i++) {
    const card = button('', 'reward-card');
    card.setAttribute('aria-label', '翻开第 ' + (i + 1) + ' 张奖励牌');
    const back = el('span', 'reward-back');
    back.appendChild(el('span', 'reward-number', String(i + 1)));
    card.appendChild(back);
    card.addEventListener('click', () => choose(i));
    cards.push(card);
    row.appendChild(card);
  }
  if (choosing) {
    status.appendChild(clock);
    countdown(CHOICE_SECONDS, '随机翻牌', () => choose(options.randomCard()));
  }
  mount.addKeyHandler((event) => {
    if (options.cardCount && !choosing) {
      // 空格仍用于跳跃，翻牌键长按也不能触发离场。
      if (isEscapeKey(event) && !event.repeat) {
        event.preventDefault();
        town.click();
      }
      return;
    }
    if (choosing) {
      const current = Math.max(0, cards.findIndex((card) => card === document.activeElement));
      const direction = event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0;
      const digit = /^(?:Digit|Numpad)([1-4])$/.exec(event.code);
      if (direction || digit || isConfirmKey(event) || isEscapeKey(event)) {
        event.preventDefault();
        if (direction) cards[(current + direction + cards.length) % cards.length]?.focus();
        else if (isEscapeKey(event)) cards[current]?.focus();
        else if (!event.repeat) choose(digit ? Number(digit[1]) - 1 : current);
      }
      return;
    }
    if (isEscapeKey(event) || isConfirmKey(event)) {
      event.preventDefault();
      if (!event.repeat) {
        const target = exits.find((exit) => exit === document.activeElement);
        (isEscapeKey(event) ? town : target ?? town).click();
      }
    }
  });
  mount.stagger();
  (cards[0] ?? town).focus({ preventScroll: true });
  return { dispose: mount.dispose };
}
