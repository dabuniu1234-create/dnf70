/**
 * 结算面板：通关 / 失败两态。评级（S–F）、得分明细、用时 / 击倒 / 最高连击 / 伤害、掉落列表。
 * 所有数字来自 RunStats 与 scoreRun()（src/ui/flow-data.ts，※ 占位规则），掉落为 stub（t14 接入真实掉落表）。
 * Enter → 回城；Esc → 回城。
 */

import { button, el, isConfirmKey, isEscapeKey } from '../dom';
import { formatDuration, RARITY_LABEL, type DropItem, type GameLaunch, type ScoreResult } from '../flow-data';
import type { RunStats } from '../run-stats';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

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

  const head = el('div', 'screen-head result-head');
  head.appendChild(el('p', 'menu-kicker', cleared ? (training ? '训练完成' : '地下城通关') : quit ? '中途退出' : '挑战失败'));
  head.appendChild(el('h2', 'screen-title', result.outcome === 'failed' ? `${result.launch.dungeonName} · 力竭倒地` : result.launch.dungeonName));
  head.appendChild(el('p', 'screen-sub', `${result.launch.characterName} · ${result.launch.subtitle}`));
  panel.appendChild(head);

  // 评级
  const grade = el('div', `grade grade-${quit ? 'none' : result.score.grade.toLowerCase()}`);
  grade.setAttribute('data-grade', quit ? '-' : result.score.grade);
  grade.appendChild(el('div', 'grade-letter', quit ? '—' : result.score.grade));
  grade.appendChild(el('div', 'grade-caption', cleared ? '评级' : quit ? '未评级' : '未通关'));
  const scoreBox = el('div', 'score-box');
  scoreBox.appendChild(el('div', 'score-total', String(result.score.total)));
  scoreBox.appendChild(el('div', 'score-caption', '得分'));
  for (const line of result.score.lines) scoreBox.appendChild(el('div', 'score-line', `${line.label} +${line.value}`));
  const summary = el('div', 'result-summary');
  summary.append(grade, scoreBox);
  panel.appendChild(summary);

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

  // 掉落
  const drops = el('div', 'drop-box');
  drops.appendChild(
    el(
      'div',
      'drop-title',
      cleared
        ? training
          ? '训练奖励（已自动入包）'
          : '通关翻牌奖励（已自动入包）'
        : quit
          ? '掉落（中途退出：无通关翻牌）'
          : '掉落（挑战失败：无通关翻牌）',
    ),
  );
  const dropList = el('ul', 'drop-list');
  if (result.drops.length === 0) {
    dropList.appendChild(el('li', 'drop-empty', '无'));
  }
  for (const item of result.drops) {
    const li = el('li', `drop-item rarity-${item.rarity}`);
    li.appendChild(el('span', 'drop-name', item.name));
    li.appendChild(el('span', 'drop-rarity', RARITY_LABEL[item.rarity]));
    li.appendChild(el('span', 'drop-count', `×${item.count}`));
    dropList.appendChild(li);
  }
  drops.appendChild(dropList);
  panel.appendChild(drops);

  let done = false;
  const act = (action: () => void) => (): void => {
    if (done) return;
    done = true;
    mount.dispose();
    action();
  };
  const town = button('回城', 'btn btn-primary');
  town.setAttribute('data-action', 'town');
  town.addEventListener('click', act(options.onTown));
  const retry = button('再来一次', 'btn btn-ghost');
  retry.setAttribute('data-action', 'retry');
  retry.addEventListener('click', act(options.onRetry));
  const title = button('返回标题', 'btn btn-ghost btn-sm');
  title.setAttribute('data-action', 'title');
  title.addEventListener('click', act(options.onTitle));
  const actions = el('div', 'btn-row');
  actions.append(town, retry, title, keyHintRow(['Enter'], '回城'));
  panel.appendChild(actions);

  mount.addKeyHandler((event) => {
    if (isConfirmKey(event) || isEscapeKey(event)) {
      event.preventDefault();
      act(options.onTown)();
    }
  });

  mount.stagger();
  town.focus({ preventScroll: true });
  return { dispose: mount.dispose };
}
