/**
 * 武器图鉴（J，只读；契约 docs/design/weapon-codex-contract.md §4）。
 *
 * 布局：顶部标题 + 5 个页签（太刀 / 光剑 / 巨剑 / 短剑 / 钝器），左 = 该类型的武器列表（64×64 图标 + 名称 + 等级，
 * 品级色边框：粉 #ff7fd0 / SS #ff9a2e），右 = 详情卡（128×128 大图、名称、等级 / 类型 / 品级、基础物攻 / 魔攻、属性攻击、
 * 特殊属性高亮框、附加属性、外观、来源与置信度小字）。
 *
 * - 数据只读 src/data/equipment/codex.ts（WEAPON_CODEX / codexByType），页面只排版；某类型没有数据时显示「暂无收录」；
 * - 图标走 src/ui/codex-icon-bridge.ts：像素绘制模块就绪就用 weaponIconDataURL，否则占位（纯色方块 + 名称首字），
 *   就绪后面板自动重画，不需要改这里；
 * - 键盘：← → 或 Q / E 切页签，↑ ↓ 选武器，Esc / 再按 J 关闭；鼠标可点页签与条目；
 * - keyMode 同背包：战斗中 J / Esc 由战斗场景转发（页面不监听，战斗不暂停）；城镇里页面自己监听。
 *   导航键（方向键 / Q / E）两种模式都由页面监听，但该键若在当前角色键位表里绑了动作（例如把方向键改成移动）就不抢，交给游戏；
 * - 样式在 panels.css，全部 .codex- 前缀，不碰 HUD 皮肤。
 */

import { RARITY_LABELS } from '../../sim/equipment/types';
import { WEAPON_CODEX_STUB, WEAPON_CODEX_TABS, codexByType as baseByType, type WeaponCodexEntry, type WeaponElement, type WeaponRarity } from '../../data/equipment/codex';
import { RELIC_CODEX } from '../../data/equipment/relics';

const codexByType = (type: WeaponCodexEntry['type']) =>
  [...baseByType(type), ...RELIC_CODEX.filter(entry => entry.type === type)];
import { DEFAULT_KEYMAP } from '../../sim/input';
import { actionForCode, type Keybinds } from '../../sim/keybinds';
import { el, isEscapeKey } from '../dom';
import { onWeaponIconRendererReady, weaponIconURL, type WeaponIconSize } from '../codex-icon-bridge';
import { actionKeys, keybindsHave } from '../keys';
import type { PanelKeyMode } from './InventoryScreen';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import '../panels.css';

export interface WeaponCodexScreenOptions extends ScreenOptions {
  /** 当前角色键位表（关闭键提示与判断导航键是否被占用；缺省原版默认） */
  keybinds?: Keybinds;
  keyMode: PanelKeyMode;
  onClose: () => void;
}

export interface WeaponCodexScreenHandle extends ScreenHandle {
  /** 数据或图标渲染器变化后重画 */
  refresh(): void;
}

/** 品级简称（列表角标）：粉 / SS */
const RARITY_SHORT: Readonly<Record<WeaponRarity, string>> = { pink: '粉', ss: 'SS' };

/** 属性攻击一栏的文案与配色类（.codex-atk .is-light / is-dark / is-fire / is-ice / is-none） */
const ELEMENT_LABEL: Readonly<Record<WeaponElement, string>> = { 光: '光属性攻击', 暗: '暗属性攻击', 火: '火属性攻击', 冰: '冰属性攻击', 无: '无' };
const ELEMENT_CLASS: Readonly<Record<WeaponElement, string>> = { 光: 'is-light', 暗: 'is-dark', 火: 'is-fire', 冰: 'is-ice', 无: 'is-none' };

/** 切页签 / 选武器的键码（← → 与 Q / E 等价；方向键上下 = 列表） */
const TAB_PREV_KEYS: readonly string[] = ['ArrowLeft', 'KeyQ'];
const TAB_NEXT_KEYS: readonly string[] = ['ArrowRight', 'KeyE'];

export function showWeaponCodexScreen(options: WeaponCodexScreenOptions): WeaponCodexScreenHandle {
  const keybinds = options.keybinds;
  const mount = mountScreen({
    parent: options.parent,
    className: `gamepanel codex-screen${options.keyMode === 'scene' ? ' is-in-game' : ''}`,
    panelClassName: 'codex-panel',
  });
  const { panel } = mount;

  let tabIndex = 0;
  let selectedIndex = 0;
  let disposed = false;

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    mount.dispose();
    options.onClose();
  };

  // —— 头部：标题 + 键位提示 ——
  const head = el('div', 'gamepanel-head codex-head');
  const headLeft = el('div', 'codex-head-left');
  headLeft.appendChild(el('p', 'gamepanel-kicker', '鬼剑士 · 20–70 级 · 粉 / 史诗 · 只读'));
  const titleRow = el('div', 'codex-title-row');
  titleRow.appendChild(el('h2', 'gamepanel-title', '武器图鉴 · 20–70 级'));
  if (WEAPON_CODEX_STUB) {
    const stub = el('span', 'codex-stub-badge', '占位数据');
    stub.title = '条目为占位，待 weapons-55-70.md 落地后替换';
    titleRow.appendChild(stub);
  }
  headLeft.appendChild(titleRow);
  headLeft.appendChild(el('p', 'gamepanel-sub', '数据来自武器数据表；特殊属性为转述，以游戏内实际为准。'));
  const hints = el('div', 'gamepanel-hints');
  hints.appendChild(keyHintRow(['←', '→', 'Q', 'E'], '切换类型'));
  hints.appendChild(keyHintRow(['↑', '↓'], '选择武器'));
  hints.appendChild(keyHintRow(actionKeys('codex', keybinds), '关闭'));
  hints.appendChild(keyHintRow(['Esc'], '关闭'));
  head.append(headLeft, hints);

  // —— 页签 ——
  const tabs = el('div', 'codex-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', '武器类型');
  const tabButtons: HTMLButtonElement[] = [];
  WEAPON_CODEX_TABS.forEach((type, index) => {
    const tab = el('button', 'codex-tab');
    tab.type = 'button';
    tab.dataset.type = type;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-label', `${type}（${codexByType(type).length} 把）`);
    tab.appendChild(el('span', 'codex-tab-name', type));
    tab.appendChild(el('span', 'codex-tab-count', String(codexByType(type).length)));
    tab.addEventListener('click', () => selectTab(index));
    tabButtons.push(tab);
    tabs.appendChild(tab);
  });

  // —— 主体：左列表 + 右详情 ——
  const body = el('div', 'codex-body');
  const list = el('div', 'codex-list');
  list.setAttribute('aria-label', '武器列表');
  const detail = el('div', 'codex-detail');
  body.append(list, detail);
  panel.append(head, tabs, body);

  const currentEntries = (): readonly WeaponCodexEntry[] => codexByType(WEAPON_CODEX_TABS[tabIndex] ?? WEAPON_CODEX_TABS[0]!);
  const currentEntry = (): WeaponCodexEntry | undefined => currentEntries()[selectedIndex];

  function selectTab(index: number): void {
    const count = WEAPON_CODEX_TABS.length;
    const next = ((index % count) + count) % count;
    if (next === tabIndex) return;
    tabIndex = next;
    selectedIndex = 0;
    renderTabs();
    renderList();
    renderDetail();
  }

  function selectItem(index: number): void {
    const count = currentEntries().length;
    if (count === 0) return;
    selectedIndex = Math.max(0, Math.min(count - 1, index));
    renderList();
    renderDetail();
    list.querySelector('.codex-item.is-selected')?.scrollIntoView({ block: 'nearest' });
  }

  function renderTabs(): void {
    tabButtons.forEach((tab, index) => {
      const active = index === tabIndex;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
  }

  function iconImage(entry: WeaponCodexEntry, size: WeaponIconSize, className: string): HTMLImageElement {
    const img = el('img', className);
    img.width = size;
    img.height = size;
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    img.src = weaponIconURL(entry, size);
    return img;
  }

  function renderList(): void {
    list.replaceChildren();
    const entries = currentEntries();
    if (entries.length === 0) {
      const empty = el('div', 'gamepanel-empty codex-empty', '暂无收录');
      empty.dataset.codexEmpty = WEAPON_CODEX_TABS[tabIndex] ?? '';
      list.appendChild(empty);
      return;
    }
    entries.forEach((entry, index) => {
      const item = el('button', `codex-item${index === selectedIndex ? ' is-selected' : ''}`);
      item.type = 'button';
      item.dataset.codexId = entry.id;
      item.dataset.rarity = entry.rarity;
      item.setAttribute('aria-pressed', String(index === selectedIndex));
      item.setAttribute('aria-label', `${entry.name}，${entry.level} 级${RARITY_LABELS[entry.rarity]}${entry.type}`);
      const icon = el('span', 'codex-icon');
      icon.dataset.rarity = entry.rarity;
      icon.appendChild(iconImage(entry, 64, 'codex-icon-img'));
      const text = el('span', 'codex-item-text');
      const name = el('span', 'codex-item-name codex-rarity');
      name.dataset.rarity = entry.rarity;
      name.textContent = entry.name;
      const meta = el('span', 'codex-item-meta');
      meta.appendChild(el('span', '', `Lv ${entry.level}${entry.classic ? ' · 经典' : ''}`));
      const tag = el('span', 'codex-rarity-tag codex-rarity');
      tag.dataset.rarity = entry.rarity;
      tag.textContent = RARITY_SHORT[entry.rarity];
      meta.appendChild(tag);
      text.append(name, meta);
      item.append(icon, text);
      item.addEventListener('click', () => selectItem(index));
      list.appendChild(item);
    });
  }

  function statTerm(label: string, value: string, className: string): HTMLElement {
    const box = el('div', className);
    box.appendChild(el('dt', '', label));
    box.appendChild(el('dd', '', value));
    return box;
  }

  function factTerm(label: string, value: string): HTMLElement {
    const box = el('div');
    box.appendChild(el('dt', '', label));
    const dd = el('dd', '', value);
    dd.className = value === '无' ? 'is-muted' : '';
    box.appendChild(dd);
    return box;
  }

  function renderDetail(): void {
    detail.replaceChildren();
    const entry = currentEntry();
    if (!entry) {
      detail.appendChild(el('div', 'gamepanel-empty', '该类型暂无收录的武器。'));
      return;
    }
    const card = el('div', 'codex-card');
    card.dataset.codexDetail = entry.id;

    // 上半：大图 + 名称 / 等级·类型·品级 / 基础攻击力
    const top = el('div', 'codex-card-top');
    const art = el('div', 'codex-art');
    art.dataset.rarity = entry.rarity;
    art.appendChild(iconImage(entry, 128, 'codex-art-img'));
    const headBox = el('div', 'codex-card-head');
    const name = el('h3', 'codex-name codex-rarity');
    name.dataset.rarity = entry.rarity;
    name.textContent = entry.name;
    const meta = el('p', 'codex-meta');
    meta.appendChild(el('span', '', `Lv ${entry.level}`));
    meta.appendChild(el('span', '', entry.type));
    const rarity = el('span', 'codex-rarity');
    rarity.dataset.rarity = entry.rarity;
    rarity.textContent = RARITY_LABELS[entry.rarity];
    meta.appendChild(rarity);
    if (entry.classic) meta.appendChild(el('span', 'codex-classic', '经典'));
    const atk = el('dl', 'codex-atk');
    atk.appendChild(statTerm('物理攻击力', String(entry.physicalAtk), ''));
    atk.appendChild(statTerm('魔法攻击力', String(entry.magicalAtk), ''));
    atk.appendChild(statTerm('属性攻击', ELEMENT_LABEL[entry.element], ELEMENT_CLASS[entry.element]));
    headBox.append(name, meta, atk);
    top.append(art, headBox);

    // 特殊属性（高亮框）
    const special = el('div', 'codex-special');
    special.appendChild(el('span', 'codex-special-label', '特殊属性'));
    special.appendChild(el('p', 'codex-special-text', entry.special));

    const facts = el('dl', 'codex-facts');
    facts.appendChild(factTerm('附加属性', entry.extraStats?.trim() || '无'));
    facts.appendChild(factTerm('外观', entry.appearance));

    const source = el('p', 'codex-source');
    source.append('来源：', el('span', '', entry.source), el('span', 'codex-source-sep', ' · '), `置信度：${entry.confidence}`);

    card.append(top, special, facts, source);
    detail.appendChild(card);
  }

  const renderAll = (): void => {
    renderTabs();
    renderList();
    renderDetail();
  };

  // 图标渲染器就绪（像素绘制模块落地后）：已打开的面板重画，占位自动换成真图标
  mount.addCleanup(
    onWeaponIconRendererReady(() => {
      if (disposed) return;
      renderList();
      renderDetail();
    }),
  );

  mount.addKeyHandler((event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
    const code = event.code;
    // 城镇里 J / Esc 由页面自己关；战斗中这两个键由场景转发（requestPanel / requestPause → 关面板），不重复监听
    if (options.keyMode === 'dom' && (keybindsHave(keybinds, 'codex', code) || isEscapeKey(event))) {
      event.preventDefault();
      close();
      return;
    }
    // 导航键若在键位表里绑了动作（例如把方向键改成移动），交给游戏，面板不抢
    if (actionForCode(keybinds ?? DEFAULT_KEYMAP, code) !== undefined) return;
    if (TAB_PREV_KEYS.includes(code)) {
      event.preventDefault();
      selectTab(tabIndex - 1);
    } else if (TAB_NEXT_KEYS.includes(code)) {
      event.preventDefault();
      selectTab(tabIndex + 1);
    } else if (code === 'ArrowUp') {
      event.preventDefault();
      selectItem(selectedIndex - 1);
    } else if (code === 'ArrowDown') {
      event.preventDefault();
      selectItem(selectedIndex + 1);
    }
  });

  renderAll();
  mount.stagger();

  return {
    refresh(): void {
      if (disposed) return;
      renderAll();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      mount.dispose();
    },
  };
}
