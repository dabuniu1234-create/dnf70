/**
 * 城镇覆盖层：左上角色 / 疲劳，右上返回标题，底部 dock（NPC 入口 + 背包 / 技能 + 选择地下城）。
 * NPC 对话（NpcDialogScreen：选项 → 出售 / 购买 / 强化 / 增幅 / 红字 / 分解 / 修理 / 附魔面板）与地下城列表
 * 都是本页内部的模态卡片（不用 alert / confirm）；对话开着时 `flow.isTownModalOpen = true`，表现层不再响应 Space / WASD。
 * 「选图」键 = 当前角色键位表里 map 动作的键（默认 M，改键后跟着变）；Esc 固定 = 关闭弹层 / 返回标题（对话 / 面板自己先接 Esc）。
 */

import { getCharacter, type CharacterId } from '../../data/characters';
import { getNpcDialogue } from '../../data/npcs';
import type { EquipmentBag } from '../../sim/equipment';
import type { Keybinds } from '../../sim/keybinds';
import type { Rng } from '../../sim/rng';
import { button, el, isConfirmKey, isEscapeKey } from '../dom';
import { listDungeonEntries, TOWN_NPCS, TRAINING_ENTRY, type DungeonEntry } from '../flow-data';
import { actionKeys, keybindsHave } from '../keys';
import { nextShopUid } from '../npc-dialog-data';
import { showNpcDialogScreen, type NpcDialogHandle } from './NpcDialogScreen';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenMount, type ScreenOptions } from './screen';

export interface TownScreenOptions extends ScreenOptions {
  player: { name: string; characterId: CharacterId };
  fatigue: { value: number; max: number };
  /** 当前角色键位表（选图键的响应与提示；缺省原版默认） */
  keybinds?: Keybinds;
  /** 当前角色背包（NPC 对话里的出售 / 购买 / 强化 … 直接写回它） */
  bag: EquipmentBag;
  /** 强化 / 增幅的随机（流程层提供，带种子） */
  rng: Rng;
  onEnterDungeon: (entry: DungeonEntry) => void;
  onBackTitle: () => void;
  /** t13：背包（I）/ 技能窗口（K）由流程的面板承接（城镇里页面自己监听开关键） */
  onOpenInventory?: () => void;
  onOpenSkillWindow?: () => void;
  /** 流程面板（背包 / 技能窗）开着时为 true：城镇不再响应 Esc / Enter，交给面板 */
  overlayOpen?: () => boolean;
}

export interface TownScreenHandle extends ScreenHandle {
  /** 表现层点中 NPC 或按 Space 交互时调用：打开该 NPC 的对话（选项 → 服务面板） */
  openNpcDialog(id: string): void;
  /** 表现层点中传送阵或按 Space 交互时调用：打开地下城列表 */
  openDungeonList(): void;
  /** 当前是否正打开着 NPC 对话或地下城列表弹层 */
  isModalOpen(): boolean;
}

export function showTownScreen(options: TownScreenOptions): TownScreenHandle {
  const mount = mountScreen({ parent: options.parent, className: 'town-ui' });
  const { wrap } = mount;
  // 城镇不是居中卡片：元素各自贴边摆放，挂到容器上（去掉自动生成的空面板）
  mount.panel.remove();
  const panel = wrap;

  // —— 左上：角色 / 疲劳 ——
  const player = el('div', 'plate town-player');
  const nameRow = el('div', 'hud-name-row');
  nameRow.appendChild(el('div', 'hud-name', options.player.name));
  nameRow.appendChild(el('div', 'town-player-class', getCharacter(options.player.characterId)?.title ?? ''));
  player.appendChild(nameRow);
  const fatigueRow = el('div', 'fatigue-row');
  fatigueRow.appendChild(el('span', 'fatigue-label', '疲劳'));
  const fatigueBar = el('div', 'fatigue-bar');
  const fatigueFill = el('div', 'fatigue-fill');
  fatigueBar.appendChild(fatigueFill);
  const fatigueText = el('span', 'fatigue-text', '');
  fatigueRow.append(fatigueBar, fatigueText);
  const fatigueRatio = options.fatigue.max > 0 ? Math.max(0, Math.min(1, options.fatigue.value / options.fatigue.max)) : 0;
  fatigueFill.style.width = `${(fatigueRatio * 100).toFixed(1)}%`;
  fatigueFill.classList.toggle('is-low', fatigueRatio <= 0.2);
  fatigueText.textContent = `${Math.round(options.fatigue.value)} / ${Math.round(options.fatigue.max)}`;
  player.appendChild(fatigueRow);
  player.appendChild(el('p', 'town-player-note', 'WASD 移动 · Space 与 NPC / 传送阵交互 · 右侧传送阵进本'));

  // —— 右上：返回标题 ——
  const topActions = el('div', 'town-top');
  const back = button('返回标题', 'btn btn-ghost btn-sm');
  back.setAttribute('data-action', 'back-title');
  topActions.append(back, keyHintRow(['Esc'], '返回'));
  back.addEventListener('click', () => finish(options.onBackTitle));

  // —— 底部 dock：NPC + 选图 ——
  const dock = el('div', 'plate town-dock');
  dock.appendChild(el('span', 'dock-label', 'NPC'));
  const npcStrip = el('div', 'dock-npc-strip');
  for (const npc of TOWN_NPCS) {
    const npcButton = button('', 'dock-npc');
    npcButton.setAttribute('data-npc', npc.id);
    npcButton.title = `${npc.name} · ${npc.role}`;
    npcButton.appendChild(el('span', 'dock-npc-name', npc.name));
    npcButton.addEventListener('click', () => openNpcDialog(npc.id));
    npcStrip.appendChild(npcButton);
  }
  dock.appendChild(npcStrip);
  dock.appendChild(el('span', 'dock-divider'));
  const selectDungeon = button('选择地下城', 'btn btn-primary');
  selectDungeon.setAttribute('data-action', 'open-dungeon-list');
  selectDungeon.addEventListener('click', () => openDungeonList());
  const dockRight = el('div', 'dock-right');
  dockRight.append(selectDungeon, keyHintRow(actionKeys('map', options.keybinds), '选图'));
  dock.appendChild(dockRight);
  // t13：背包 / 技能窗口入口（单独一组，窄视口时整组换行，不横向溢出）
  const dockPanels = el('div', 'dock-right');
  if (options.onOpenInventory) {
    const inventory = button('背包', 'btn btn-ghost btn-sm');
    inventory.setAttribute('data-action', 'open-inventory');
    inventory.addEventListener('click', () => options.onOpenInventory?.());
    dockPanels.append(inventory, keyHintRow(actionKeys('inventory', options.keybinds), ''));
  }
  if (options.onOpenSkillWindow) {
    const skillWindow = button('技能', 'btn btn-ghost btn-sm');
    skillWindow.setAttribute('data-action', 'open-skill-window');
    skillWindow.addEventListener('click', () => options.onOpenSkillWindow?.());
    dockPanels.append(skillWindow, keyHintRow(actionKeys('skillPanel', options.keybinds), ''));
  }
  if (dockPanels.childElementCount > 0) dock.appendChild(dockPanels);

  panel.append(player, topActions, dock);
  [player, topActions, dock].forEach((node, index) => node.style.setProperty('--i', String(index)));

  // —— 模态层（NPC 对话 / 地下城列表） ——
  let modal: ScreenMount | null = null;
  let npcDialog: NpcDialogHandle | null = null;
  let modalOpenedAt = 0;
  let disposed = false;
  const closeModal = (): void => {
    modal?.dispose();
    modal = null;
  };
  const closeNpcDialog = (): void => {
    npcDialog?.dispose();
    npcDialog = null;
  };

  /** Space 走近 NPC / 点击 NPC：对话（选项 → 出售 / 购买 / 强化 / 增幅 / 红字 / 分解 / 修理 / 附魔面板） */
  function openNpcDialog(id: string): void {
    if (disposed) return;
    const npc = TOWN_NPCS.find((n) => n.id === id);
    const dialogue = getNpcDialogue(id);
    if (!npc || !dialogue) return;
    closeModal();
    closeNpcDialog();
    modalOpenedAt = performance.now();
    npcDialog = showNpcDialogScreen({
      parent: wrap,
      npc,
      dialogue,
      bag: options.bag,
      rng: options.rng,
      nextShopUid: () => nextShopUid(options.player.characterId),
      onClose: () => {
        npcDialog = null;
      },
      // 技能咨询：先关对话，再开流程的技能窗口面板（它自己处理 K / Esc）
      onOpenSkillWindow: () => {
        closeNpcDialog();
        if (options.onOpenSkillWindow) options.onOpenSkillWindow();
      },
      // 修炼场：复用城镇「选图 → 进入」的同一条路（进训练场、扣 0 疲劳）
      onEnterTraining: () => {
        closeNpcDialog();
        enter(TRAINING_ENTRY);
      },
    });
  }

  const entries = listDungeonEntries();
  let selectedEntry: DungeonEntry = entries[0] ?? TRAINING_ENTRY;

  function openDungeonList(): void {
    if (disposed) return;
    closeModal();
    modalOpenedAt = performance.now();
    modal = mountScreen({ parent: wrap, className: 'is-modal', panelClassName: 'dungeon-panel' });
    const { panel: list } = modal;
    const head = el('div', 'screen-head');
    head.appendChild(el('h2', 'screen-title', '选择地下城'));
    head.appendChild(el('p', 'screen-sub', '名称 / 等级 / 疲劳 / Boss 来自数据表；房间流程与通关条件为占位（副本任务接入）'));
    list.appendChild(head);

    const rows = new Map<string, HTMLButtonElement>();
    const listEl = el('div', 'dungeon-list');
    const sync = (): void => {
      for (const [id, row] of rows) row.classList.toggle('is-selected', id === selectedEntry.id);
    };
    for (const entry of entries) {
      const row = button('', 'dungeon-row');
      row.setAttribute('data-dungeon', entry.id);
      const left = el('span', 'dungeon-main');
      left.appendChild(el('span', 'dungeon-name', entry.name));
      left.appendChild(el('span', 'dungeon-sub', entry.subtitle));
      const right = el('span', 'dungeon-meta');
      right.appendChild(el('span', '', `Lv ${entry.recommendedLevel}`));
      right.appendChild(el('span', '', entry.fatigue > 0 ? `疲劳 ${entry.fatigue}` : '不消耗疲劳'));
      right.appendChild(el('span', '', `房间 ${entry.roomCount}`));
      right.appendChild(el('span', 'dungeon-boss', entry.bossName ? `Boss ${entry.bossName}` : ''));
      row.append(left, right);
      row.addEventListener('click', () => {
        selectedEntry = entry;
        sync();
      });
      row.addEventListener('dblclick', () => enter(entry));
      rows.set(entry.id, row);
      listEl.appendChild(row);
    }
    list.appendChild(listEl);

    const enterButton = button('进入', 'btn btn-primary');
    enterButton.setAttribute('data-action', 'enter-dungeon');
    enterButton.addEventListener('click', () => enter(selectedEntry));
    const cancelButton = button('关闭', 'btn btn-ghost');
    cancelButton.addEventListener('click', closeModal);
    const actions = el('div', 'btn-row');
    actions.append(enterButton, cancelButton, keyHintRow(['Enter'], '进入'), keyHintRow(['Esc'], '关闭'));
    list.appendChild(actions);
    modal.stagger();
    sync();
    enterButton.focus({ preventScroll: true });
  }

  function enter(entry: DungeonEntry): void {
    if (disposed) return;
    finish(() => options.onEnterDungeon(entry));
  }

  let done = false;
  function finish(action: () => void): void {
    if (done) return;
    done = true;
    disposed = true;
    closeModal();
    closeNpcDialog();
    mount.dispose();
    action();
  }

  mount.addKeyHandler((event) => {
    const inInput = event.target instanceof HTMLInputElement;
    if (inInput) return;
    // 流程面板（背包 / 技能窗）开着：它自己处理开关键与 Esc，城镇不抢
    if (options.overlayOpen?.()) return;
    // NPC 对话开着：对话自己处理 ↑↓ / 数字 / Enter / Esc（M / I / K 也不抢），城镇不抢
    if (npcDialog) return;
    if (keybindsHave(options.keybinds, 'map', event.code)) {
      event.preventDefault();
      if (modal && modal.panel.classList.contains('dungeon-panel')) closeModal();
      else openDungeonList();
    } else if (options.onOpenInventory && keybindsHave(options.keybinds, 'inventory', event.code)) {
      event.preventDefault();
      options.onOpenInventory();
    } else if (options.onOpenSkillWindow && keybindsHave(options.keybinds, 'skillPanel', event.code)) {
      event.preventDefault();
      options.onOpenSkillWindow();
    } else if (isEscapeKey(event)) {
      event.preventDefault();
      if (modal) closeModal();
      else finish(options.onBackTitle);
    } else if (isConfirmKey(event)) {
      if (!modal) return;
      event.preventDefault();
      if (performance.now() - modalOpenedAt < 120) return;
      if (modal.panel.classList.contains('dungeon-panel')) enter(selectedEntry);
      else closeModal();
    }
  });

  mount.stagger();
  return {
    openNpcDialog,
    openDungeonList,
    isModalOpen: () => modal !== null || npcDialog !== null,
    dispose(): void {
      disposed = true;
      closeModal();
      closeNpcDialog();
      mount.dispose();
    },
  };
}
