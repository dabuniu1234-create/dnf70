/**
 * 城镇覆盖层：左上角色 / 疲劳，右上快捷图标，底部 dock（NPC 入口 + 背包 / 技能 / 图鉴 / 商城 + 选择地下城）。
 * NPC 对话（NpcDialogScreen：选项 → 出售 / 购买 / 强化 / 增幅 / 红字 / 分解 / 修理 / 附魔面板）与地下城列表
 * 都是本页内部的模态卡片（不用 alert / confirm）；对话开着时 `flow.isTownModalOpen = true`，表现层不再响应 Space / WASD。
 * 「选图」键 = 当前角色键位表里 map 动作的键（默认 M，改键后跟着变）；Esc 固定 = 关闭弹层 / 返回标题（对话 / 面板自己先接 Esc）。
 */

import { getCharacter, type CharacterId } from '../../data/characters';
import { heroStatsFor } from '../../data/equipment';
import { getNpcDialogue } from '../../data/npcs';
import type { QuestState } from '../../data/quests';
import type { EquipmentBag } from '../../sim/equipment';
import type { Keybinds } from '../../sim/keybinds';
import type { Rng } from '../../sim/rng';
import { LEVEL_CAP } from '../../sim/stats/types';
import { button, el, isConfirmKey, isEscapeKey } from '../dom';
import { listDungeonEntries, TOWN_NPCS, TRAINING_ENTRY, type DungeonEntry } from '../flow-data';
import { keybindsHave } from '../keys';
import { formatNumber, itemViewOf } from '../inventory-data';
import { nextShopUid } from '../npc-dialog-data';
import { characterArt } from '../panel-art';
import { mountTouchControls, type TouchHandlers } from '../touch';
import { showNpcDialogScreen, type NpcDialogHandle } from './NpcDialogScreen';
import { createCloseCircleButton, mountScreen, type ScreenHandle, type ScreenMount, type ScreenOptions } from './screen';

export interface TownScreenOptions extends ScreenOptions {
  player: { name: string; characterId: CharacterId; level?: number; getLevel?: () => number | undefined };
  fatigue: { value: number; max: number };
  movement?: TouchHandlers;
  /** 当前角色键位表（选图键的响应与提示；缺省原版默认） */
  keybinds?: Keybinds;
  /** 当前角色背包（NPC 对话里的出售 / 购买 / 强化 … 直接写回它） */
  bag: EquipmentBag;
  /** 当前角色城镇任务进度 */
  questState: QuestState;
  /** 强化 / 增幅的随机（流程层提供，带种子） */
  rng: Rng;
  onEnterDungeon: (entry: DungeonEntry) => void;
  onBackTitle: () => void;
  onOpenCharacter: () => void;
  onOpenSettings: () => void;
  /** t13：背包（I）/ 技能窗口（K）/ 武器图鉴（J）/ 强化 / 商城由流程的面板承接（城镇里页面自己监听开关键） */
  onOpenInventory?: () => void;
  onOpenSkillWindow?: () => void;
  onOpenCodex?: () => void;
  onOpenEnhance?: () => void;
  onOpenCashShop?: () => void;
  /** 流程面板（背包 / 技能窗 / 图鉴）开着时为 true：城镇不再响应 Esc / Enter，交给面板 */
  overlayOpen?: () => boolean;
}

export interface TownScreenHandle extends ScreenHandle {
  refreshPlayerStats(): void;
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

  const header = el('header', 'town-hud');
  const player = el('div', 'town-player');
  const avatarStack = el('div', 'town-avatar-stack');
  const identity = el('div', 'town-player-identity');
  const labels = el('div', 'town-player-labels');
  const title = el('span', 'town-player-title');
  labels.append(el('span', 'town-player-name', options.player.name), title);
  const avatar = button('', 'plate town-avatar');
  avatar.dataset.action = 'open-character';
  avatar.title = options.player.name;
  avatar.setAttribute('aria-label', '角色面板');
  avatar.appendChild(characterArt(options.player.characterId, true));
  avatar.addEventListener('click', options.onOpenCharacter);
  const level = el('span', 'town-player-level');
  const resources = el('div', 'town-resources');
  const resourceBar = (label: string, key: string): HTMLElement => {
    const row = el('div', 'town-resource');
    row.dataset.resource = key;
    row.setAttribute('role', 'meter');
    row.setAttribute('aria-label', label);
    row.setAttribute('aria-valuemin', '0');
    resources.appendChild(row);
    return row;
  };
  const health = resourceBar('生命值', 'health');
  const mana = resourceBar('精力值', 'mana');
  const stamina = resourceBar('体力值', 'stamina');
  const experience = resourceBar('经验值', 'xp');
  avatarStack.append(avatar, level);
  identity.append(labels, resources);
  player.append(avatarStack, identity);

  const defaultTitle = getCharacter(options.player.characterId)?.title ?? '';
  function refreshPlayerStats(): void {
    const currentLevel = options.player.getLevel?.() ?? options.player.level;
    const stats = heroStatsFor(options.player.characterId, options.bag.loadout, { level: currentLevel });
    const equippedTitle = options.bag.loadout.title;
    title.textContent = equippedTitle ? itemViewOf(equippedTitle).name : defaultTitle;
    level.textContent = `Lv. ${stats.level}`;
    const update = (row: HTMLElement, current: number, max: number, text = `${formatNumber(current)} / ${formatNumber(max)}`): void => {
      const ratio = max > 0 ? Math.max(0, Math.min(1, current / max)) : 0;
      row.style.setProperty('--fill', `${ratio * 100}%`);
      row.setAttribute('aria-valuemax', String(max));
      row.setAttribute('aria-valuenow', String(current));
      row.setAttribute('aria-valuetext', text);
      row.title = `${row.getAttribute('aria-label')} ${text}`;
    };
    update(health, stats.hp, stats.maxHp);
    update(mana, stats.mp, stats.maxMp);
    update(stamina, options.fatigue.value, options.fatigue.max);
    const capped = stats.level >= LEVEL_CAP;
    update(experience, capped ? 100 : 0, 100, capped ? '已满级' : '经验进度未开放');
  }
  refreshPlayerStats();

  const topActions = el('nav', 'town-top');
  topActions.setAttribute('aria-label', '城镇快捷菜单');
  const actions: readonly { id: string; label: string; action: string; activate?: () => void; iconSrc: string }[] = [
    { id: 'bag', label: '背包', action: 'open-inventory', activate: options.onOpenInventory, iconSrc: './assets/ui/town-bag.png' },
    { id: 'skills', label: '技能', action: 'open-skill-window', activate: options.onOpenSkillWindow, iconSrc: './assets/ui/town-skills.png' },
    { id: 'codex', label: '图鉴', action: 'open-codex', activate: options.onOpenCodex, iconSrc: './assets/ui/town-codex.svg' },
    { id: 'enhance', label: '强化', action: 'open-enhance', activate: options.onOpenEnhance, iconSrc: './assets/cash/tk_enh10.webp' },
    { id: 'shop', label: '商城', action: 'open-shop', activate: options.onOpenCashShop ?? (() => openNpcDialog('linus', true)), iconSrc: './assets/ui/town-shop.png' },
    { id: 'settings', label: '设置', action: 'open-settings', activate: options.onOpenSettings, iconSrc: './assets/ui/town-settings.png' },
    { id: 'exit', label: '返回角色选择', action: 'back-title', activate: () => finish(options.onBackTitle), iconSrc: './assets/ui/town-exit.png' },
  ];
  for (const item of actions) {
    if (!item.activate) continue;
    const control = button('', 'town-shortcut');
    control.dataset.action = item.action;
    const iconFrame = el('span', 'plate town-shortcut-icon');
    const image = el('img', 'town-shortcut-art');
    image.src = item.iconSrc;
    image.alt = '';
    iconFrame.appendChild(image);
    control.append(iconFrame, el('span', 'town-shortcut-label', item.label));
    control.addEventListener('click', item.activate);
    topActions.appendChild(control);
  }

  header.append(player, topActions);
  panel.appendChild(header);
  if (options.movement) {
    mount.addCleanup(mountTouchControls(wrap, options.movement, { movementOnly: true }));
  }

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
  function openNpcDialog(id: string, shopOnly = false): void {
    if (disposed || options.overlayOpen?.()) return;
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
      questState: options.questState,
      shopOnly,
      rng: options.rng,
      playerCharacterId: options.player.characterId,
      nextShopUid: () => nextShopUid(options.player.characterId),
      onClose: () => {
        npcDialog = null;
        refreshPlayerStats();
      },
      // 技能咨询：先关对话，再开流程的技能窗口面板（它自己处理 K / Esc）
      onOpenSkillWindow: () => {
        closeNpcDialog();
        if (options.onOpenSkillWindow) options.onOpenSkillWindow();
      },
      onOpenEnhance: options.onOpenEnhance
        ? () => {
            closeNpcDialog();
            options.onOpenEnhance?.();
          }
        : undefined,
      onOpenCashShop: options.onOpenCashShop
        ? () => {
            closeNpcDialog();
            options.onOpenCashShop?.();
          }
        : undefined,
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
    if (disposed || options.overlayOpen?.()) return;
    closeModal();
    modalOpenedAt = performance.now();
    modal = mountScreen({ parent: wrap, className: 'is-modal', panelClassName: 'dungeon-panel' });
    const { panel: list } = modal;
    const closeBtn = createCloseCircleButton(closeModal);
    const head = el('div', 'screen-head');
    head.appendChild(el('h2', 'screen-title', '选择地下城'));
    list.append(closeBtn, head);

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
    const actions = el('div', 'btn-row');
    actions.append(enterButton);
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
    } else if (options.onOpenCodex && keybindsHave(options.keybinds, 'codex', event.code)) {
      event.preventDefault();
      options.onOpenCodex();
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
    refreshPlayerStats,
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
