/**
 * 状态窗口 / 选图页面（M）：当前所在地下城（房间进度 / 目标）+ 全部地下城条目（当前高亮）。
 *
 * - 条目来自 listDungeonEntries()（训练场 + src/data/dungeons 五本）；进度来自 GameSession（setRoom 推进）；
 * - 一期进本中只能看：换图要回城（城镇里 M 打开的选图列表才能进本），窗口里给「回城」入口；
 * - keyMode 同背包：战斗中由场景转发 M / Esc，城镇里页面自己监听。
 * - 样式在 panels.css，全部 .mapwin- 前缀。
 */

import { button, el, isEscapeKey } from '../dom';
import { actionKeys, keybindsHave, type Keybinds } from '../keys';
import { buildMapWindowData, type CurrentRun, type MapWindowData } from '../map-window-data';
import type { DungeonEntry } from '../flow-data';
import { placeRoom } from '../room-layout';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import type { PanelKeyMode } from './InventoryScreen';
import '../panels.css';

export interface MapWindowScreenOptions extends ScreenOptions {
  entries: readonly DungeonEntry[];
  /** 进本中才有；城镇里为 null（显示列表，当前不高亮） */
  current?: CurrentRun | null;
  keybinds?: Keybinds;
  keyMode: PanelKeyMode;
  /** 战斗中：回城按钮（走暂停菜单同一条路） */
  onTown?: () => void;
  onClose: () => void;
}

export interface MapWindowScreenHandle extends ScreenHandle {
  refresh(): void;
}

export function showMapWindowScreen(options: MapWindowScreenOptions): MapWindowScreenHandle {
  const keybinds = options.keybinds;
  const mount = mountScreen({ parent: options.parent, className: `gamepanel mapwin-screen${options.keyMode === 'scene' ? ' is-in-game' : ''}`, panelClassName: 'mapwin-panel' });
  const { panel } = mount;
  let disposed = false;

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    mount.dispose();
    options.onClose();
  };

  const render = (data: MapWindowData): void => {
    panel.replaceChildren();
    const head = el('div', 'gamepanel-head');
    const headLeft = el('div');
    headLeft.appendChild(el('p', 'gamepanel-kicker', data.current ? '进本中 · 只能查看' : '城镇 · 选图'));
    headLeft.appendChild(el('h2', 'gamepanel-title', '状态窗口 / 选图'));
    headLeft.appendChild(el('p', 'gamepanel-sub', '地下城名称 / 等级 / 疲劳 / Boss 来自数据表；房间进度由副本框架推进（一期占位 1 间）。'));
    const hints = el('div', 'gamepanel-hints');
    hints.appendChild(keyHintRow(actionKeys('map', keybinds), '关闭'));
    hints.appendChild(keyHintRow(['Esc'], '关闭'));
    head.append(headLeft, hints);
    panel.appendChild(head);

    if (data.current) {
      const box = el('div', 'mapwin-current');
      box.appendChild(el('h3', 'mapwin-current-name', data.current.entry.name));
      box.appendChild(el('p', 'mapwin-current-sub', `${data.current.entry.subtitle} · ${data.current.entry.recommendedLevel > 1 ? `Lv ${data.current.entry.recommendedLevel}` : '不限等级'}`));
      const rooms = el('div', 'mapwin-rooms');
      rooms.appendChild(el('span', 'gamepanel-kicker', '房间'));
      const route = el('div', 'mapwin-route');
      rooms.appendChild(route);
      data.current.rooms.forEach((state, index, nodes) => {
        const room = el('span', `mapwin-room is-${state}`);
        placeRoom(room, index, nodes.length, data.current?.entry.id);
        room.textContent = String(index + 1);
        room.setAttribute('aria-label', `房间 ${index + 1}：${state === 'done' ? '已完成' : state === 'current' ? '当前' : '未进入'}`);
        route.appendChild(room);
      });
      rooms.appendChild(el('span', 'mapwin-progress', `${data.current.done} / ${data.current.total}`));
      box.appendChild(rooms);
      box.appendChild(el('p', 'mapwin-objective', `目标：${data.current.objective}`));
      panel.appendChild(box);
    }

    const list = el('div', 'mapwin-list');
    list.appendChild(el('h3', 'skillwin-section-title', '全部地下城'));
    for (const view of data.entries) {
      const row = el('div', `mapwin-row${view.current ? ' is-current' : ''}`);
      row.dataset.dungeon = view.entry.id;
      row.appendChild(el('span', 'mapwin-row-name', view.entry.name + (view.current ? '（当前）' : '')));
      row.appendChild(el('span', 'mapwin-row-sub', view.entry.subtitle));
      const meta = el('span', 'mapwin-row-meta');
      meta.appendChild(el('span', '', view.entry.recommendedLevel > 1 ? `Lv ${view.entry.recommendedLevel}` : '不限等级'));
      meta.appendChild(el('span', '', view.entry.fatigue > 0 ? `疲劳 ${view.entry.fatigue}` : '不消耗疲劳'));
      meta.appendChild(el('span', '', `房间 ${view.entry.roomCount}`));
      if (view.entry.bossName) meta.appendChild(el('span', 'mapwin-row-boss', `Boss ${view.entry.bossName}`));
      row.appendChild(meta);
      list.appendChild(row);
    }
    panel.appendChild(list);

    const actions = el('div', 'gamepanel-btn-row');
    if (data.current && options.onTown) {
      const town = button('回城', 'btn btn-primary btn-sm');
      town.setAttribute('data-action', 'map-town');
      town.addEventListener('click', () => {
        const onTown = options.onTown;
        if (!onTown) return;
        close();
        onTown();
      });
      actions.appendChild(town);
      actions.appendChild(el('span', 'gamepanel-kicker', '换图需回城后在城镇选图'));
    }
    if (actions.childElementCount > 0) panel.appendChild(actions);
    mount.stagger();
  };

  if (options.keyMode === 'dom') {
    mount.addKeyHandler((event) => {
      if (event.target instanceof HTMLInputElement) return;
      if (keybindsHave(keybinds, 'map', event.code) || isEscapeKey(event)) {
        event.preventDefault();
        close();
      }
    });
  }

  render(buildMapWindowData({ entries: options.entries, current: options.current ?? null }));

  return {
    refresh(): void {
      if (disposed) return;
      render(buildMapWindowData({ entries: options.entries, current: options.current ?? null }));
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      mount.dispose();
    },
  };
}
