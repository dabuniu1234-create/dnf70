/**
 * 城镇覆盖层：左上角色 / 疲劳，右上快捷图标，底部 dock（NPC 入口 + 背包 / 技能 / 图鉴 / 商城 + 选择地下城）。
 * NPC 对话（NpcDialogScreen：选项 → 出售 / 购买 / 强化 / 增幅 / 红字 / 分解 / 修理 / 附魔面板）与地下城列表
 * 都是本页内部的模态卡片（不用 alert / confirm）；对话开着时 `flow.isTownModalOpen = true`，仅自动选图时允许移动离阵。
 * 「选图」键 = 当前角色键位表里 map 动作的键（默认 M，改键后跟着变）；Esc 固定 = 关闭弹层 / 返回标题（对话 / 面板自己先接 Esc）。
 */

import { getCharacter, type CharacterId } from '../../data/characters';
import { heroStatsFor } from '../../data/equipment';
import { getNpcDialogue } from '../../data/npcs';
import type { QuestState } from '../../data/quests';
import { createDungeonRun } from '../../sim/dungeon-run';
import { roomGrid } from '../../sim/dungeon-layout';
import { placeRoom } from '../room-layout';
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

// 新场景设定图集，两列三行。每格裁入少量边距，防止缩放时露出相邻场景。
const REGIONS: Record<string, [number, string]> = {
  training: [0, '枫林深处，钟声回荡在山间。道场的木桩会反复出现，适合练习连招、测试伤害。'],
  'ghost-train': [1, '月光照亮了废弃的海上站台，一列无人驾驶的列车缓缓进站。穿过幽魂聚集的车厢，突破列车长的封锁。'],
  'pirates-train': [2, '直达驾驶舱迎战黑鳞莫贝尼，或先上瞭望台切断援军、下密舱解除潮盾。'],
  'painful-village': [3, '穿过集市与磨坊，前往逆风祭坛。上行击败送葬钟卫可消除震波，下行净化水池可清除两侧毒水。'],
  'creeping-city': [4, '循金光找出蜥蜴真身，十秒内封印三位骑士。混沌王座上，贝里斯克将在半血时召来龙卫与晶雨。'],
  'goblin-kingdom': [5, '击败十名守军喂饱巨花，优先斩杀树之召唤者。冲入雷鼓王庭，打断高格的治疗之舞。'],
};

function sceneArt(entry: DungeonEntry) {
  const frame = el('span', 'adventure-art');
  const index = REGIONS[entry.id]?.[0] ?? 0;
  frame.style.backgroundPosition = (index % 2 ? '99.6%' : '0.4%') + ' ' + [0.4, 48.3, 96.5][Math.floor(index / 2)] + '%';
  if (entry.id === 'creeping-city' || entry.id === 'goblin-kingdom') {
    frame.style.backgroundImage = 'url("./assets/stages/' + entry.id + '/backdrop.png")';
    frame.style.backgroundPosition = 'center';
    frame.style.backgroundSize = 'cover';
  } else if (entry.id === 'painful-village' || entry.id === 'pirates-train') {
    frame.style.backgroundImage = entry.id === 'painful-village' ? 'url("./assets/stages/painful-village-market/backdrop.png")' : 'url("./assets/stages/pirates-train-winch/backdrop.png")';
    frame.style.backgroundPosition = 'center';
    frame.style.backgroundSize = 'cover';
  }
  frame.setAttribute('aria-hidden', 'true');
  return frame;
}

export interface TownScreenOptions extends ScreenOptions {
  player: { name: string; characterId: CharacterId; modelId?: string; level?: number; getLevel?: () => number | undefined };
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
  onAdvanceClass?: (nextClassId: CharacterId) => { ok: boolean; reason?: string } | void;
  /** 流程面板（背包 / 技能窗 / 图鉴）开着时为 true：城镇不再响应 Esc / Enter，交给面板 */
  overlayOpen?: () => boolean;
}

export interface TownScreenHandle extends ScreenHandle {
  refreshPlayerStats(): void;
  /** 表现层点中 NPC 或按 Space 交互时调用：打开该 NPC 的对话（选项 → 服务面板） */
  openNpcDialog(id: string): void;
  /** 表现层点中传送阵或按 Space 交互时调用：打开地下城列表 */
  openDungeonList(): void;
  setPortalInside(inside: boolean): void;
  isPortalSelectionOpen(): boolean;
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
  avatar.appendChild(characterArt(options.player.modelId ?? options.player.characterId, true));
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
    { id: 'dungeon', label: '地下城', action: 'open-dungeons', activate: openDungeonList, iconSrc: './assets/ui/town-dungeon.svg' },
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
  const isModalOpen = () => modal !== null || npcDialog !== null;
  let insidePortal = false;
  let portalSelection = false;
  let modalOpenedAt = 0;
  let disposed = false;
  const closeModal = (): void => {
    portalSelection = false;
    wrap.classList.remove('is-portal-selection');
    modal?.dispose();
    modal = null;
  };
  const closeNpcDialog = (): void => {
    npcDialog?.dispose();
    npcDialog = null;
  };

  /** Space 走近 NPC / 点击 NPC：对话（选项 → 出售 / 购买 / 强化 / 增幅 / 红字 / 分解 / 修理 / 附魔面板） */
  function openNpcDialog(id: string, shopOnly = false): void {
    if (disposed || isModalOpen() || options.overlayOpen?.()) return;
    const npc = TOWN_NPCS.find((n) => n.id === id);
    const dialogue = getNpcDialogue(id);
    if (!npc || !dialogue) return;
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
      onAdvanceClass: options.onAdvanceClass
        ? (nextClassId) => {
            const res = options.onAdvanceClass?.(nextClassId);
            if (!res || res.ok) closeNpcDialog();
            return res;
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

  let eventTab = false;
  function setPortalInside(inside: boolean): void {
    if (inside === insidePortal || disposed) return;
    insidePortal = inside;
    if (!inside) {
      if (portalSelection) closeModal();
      return;
    }
    if (isModalOpen() || options.overlayOpen?.()) return;
    openDungeonList();
    portalSelection = modal !== null;
    wrap.classList.toggle('is-portal-selection', portalSelection);
  }

  function openDungeonList(): void {
    if (disposed || isModalOpen() || options.overlayOpen?.()) return;
    modalOpenedAt = performance.now();
    modal = mountScreen({ parent: wrap, className: 'is-modal', panelClassName: 'dungeon-panel' });
    const { panel: list } = modal;
    const closeBtn = createCloseCircleButton(closeModal);
    eventTab = false;
    const head = el('div', 'adventure-head');
    const controls = el('div', 'adventure-controls');
    const daily = button('日常', 'btn adventure-daily');
    const events = button('限时活动', 'btn adventure-events');
    controls.append(daily, events);
    head.append(el('h2', 'screen-title', '选择地下城'), controls,
      el('span', 'adventure-fatigue', '疲劳  ' + options.fatigue.value + ' / ' + options.fatigue.max));

    const filters = el('nav', 'adventure-filters');
    filters.setAttribute('aria-label', '按推荐等级筛选');
    const layout = el('div', 'adventure-layout');
    const grid = el('div', 'dungeon-list');
    const actions = el('div', 'adventure-actions');
    const summary = el('div', 'adventure-summary');
    const enterButton = button('进入地下城', 'btn adventure-enter');
    enterButton.dataset.action = 'enter-dungeon';
    enterButton.onclick = () => { if (!eventTab) enter(selectedEntry); };
    actions.append(summary, enterButton);
    layout.append(filters, grid, actions);
    const empty = el('section', 'adventure-empty');
    const back = button('返回日常', 'btn adventure-daily');
    back.onclick = () => daily.click();
    empty.append(el('h3', '', '限时活动'), el('p', '', '暂无开放的限时活动'), back);
    list.append(closeBtn, head, layout, empty);

    function band(entry: DungeonEntry) {
      if (entry.category === 'training') return '修炼场';
      return Math.max(10, Math.floor(entry.recommendedLevel / 10) * 10) + '级';
    }
    const bands = ['全部', '修炼场'];
    for (let level = 10; level <= LEVEL_CAP; level += 10) bands.push(level + '级');
    let filter = '全部';
    function sync() {
      for (const card of grid.querySelectorAll<HTMLButtonElement>('[data-dungeon]')) {
        const selected = card.dataset.dungeon === selectedEntry.id;
        card.classList.toggle('is-selected', selected);
        card.setAttribute('aria-pressed', String(selected));
      }
      const entry = selectedEntry;
      const training = entry.category === 'training';
      const rooms = training ? [{ name: entry.name, isBoss: false }] : createDungeonRun(entry.id).rooms;
      const map = el('ol', training ? 'adventure-map is-training' : 'adventure-map');
      map.setAttribute('aria-label', '地下城路线');
      map.style.setProperty('--columns', String(roomGrid(rooms.length - 1, entry.id).col + 1));
      for (const [index, room] of rooms.entries()) {
        const node = el('li', 'adventure-room' + (room.isBoss ? ' is-boss' : index === 0 ? ' is-start' : ''));
        node.title = room.name;
        placeRoom(node, index, rooms.length, entry.id);
        const tile = el('span', 'adventure-tile', training ? '➜' : '');
        tile.setAttribute('role', 'img');
        tile.setAttribute('aria-label', room.isBoss ? '首领房' : index === 0 ? '入口' : '普通房间');
        node.append(tile, el('span', 'adventure-room-name', room.name.split(' · ')[0]));
        map.append(node);
      }
      const facts = el('dl', 'adventure-facts');
      for (const [label, value] of [
        ['推荐等级', 'LV' + entry.recommendedLevel],
        ['疲劳消耗', entry.fatigue ? String(entry.fatigue) : '无消耗'],
        [training ? '训练目标' : '首领', entry.bossName ?? '训练木桩'],
      ] as const) facts.append(el('dt', '', label), el('dd', '', value));
      summary.replaceChildren(map, el('h3', '', entry.name), el('small', '', entry.subtitle),
        el('p', '', REGIONS[entry.id]?.[1] ?? entry.subtitle), facts);
      summary.scrollTop = 0;
      enterButton.textContent = entry.category === 'training' ? '进入修炼场' : '进入地下城';
    }

    function draw() {
      layout.hidden = enterButton.disabled = eventTab;
      empty.hidden = !eventTab;
      if (eventTab) {
        back.focus({ preventScroll: true });
        return;
      }
      grid.replaceChildren();
      grid.scrollTop = 0;
      for (const btn of filters.querySelectorAll('button')) btn.setAttribute('aria-pressed', String(btn.textContent === filter));
      const visible = entries.filter(entry => filter === '全部' || band(entry) === filter);
      if (!visible.includes(selectedEntry)) selectedEntry = visible[0] ?? TRAINING_ENTRY;
      for (const entry of visible) {
        const card = button('', 'dungeon-row');
        card.dataset.dungeon = entry.id;
        card.append(sceneArt(entry), el('span', 'adventure-level', 'LV' + entry.recommendedLevel),
          el('span', 'dungeon-name', entry.name));
        card.onclick = () => { selectedEntry = entry; sync(); };
        card.ondblclick = () => { if (!eventTab) enter(entry); };
        grid.append(card);
      }
      sync();
    }
    for (const label of bands) {
      const btn = button(label, 'adventure-filter');
      btn.disabled = label !== '全部' && !entries.some(entry => band(entry) === label);
      if (btn.disabled) btn.title = '暂无该等级的地下城';
      btn.onclick = () => { filter = label; draw(); };
      filters.append(btn);
    }
    daily.onclick = () => { eventTab = false; draw(); enterButton.focus({ preventScroll: true }); };
    events.onclick = () => { eventTab = true; draw(); };
    draw();
    modal.stagger();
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
      if (modal.panel.classList.contains('dungeon-panel')) {
        if (event.target instanceof HTMLButtonElement && modal.panel.contains(event.target)
          && !event.target.matches('[data-action="enter-dungeon"]')) {
          if (event.target.dataset.dungeon === selectedEntry.id && !eventTab) enter(selectedEntry);
          else event.target.click();
        } else if (!eventTab) enter(selectedEntry);
      }
      else closeModal();
    }
  });

  mount.stagger();
  return {
    refreshPlayerStats,
    openNpcDialog,
    openDungeonList,
    setPortalInside,
    isPortalSelectionOpen: () => portalSelection,
    isModalOpen,
    dispose(): void {
      disposed = true;
      closeModal();
      closeNpcDialog();
      mount.dispose();
    },
  };
}
