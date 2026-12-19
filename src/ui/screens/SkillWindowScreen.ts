/**
 * 技能窗口（K）：
 * - 右上角统一悬浮圆圈叉叉关闭按钮；
 * - 持久化外框 + 局部更新，切换页签 / 加减点 / 选技能时无整窗闪烁；
 * - 支持基础/转职切换、SP 加减点、一键加点、重置技能、手搓指令锁定、14 格拖拽/点击配置技能栏。
 */

import { getCharacter, type CharacterId } from '../../data/characters';
import type { SkillSlots } from '../../sim/combat/skills';
import { SLOT_ACTIONS, SLOT_COUNT } from '../../sim/combat/skills';
import { DEFAULT_KEYMAP } from '../../sim/input';
import { button, el, isEscapeKey } from '../dom';
import { keybindsHave, slotKeyLabel, type Keybinds } from '../keys';
import {
  buildBarRows,
  canSkillUp,
  clearSkillSlot,
  createInitialSkillTree,
  isSkillAutoFireEnabled,
  placeSkillInSlot,
  resetSkillTree,
  skillAutoLearn,
  skillCatalogFor,
  skillDown,
  skillLevelStatsText,
  skillUp,
  toggleCommandLock,
  toggleSkillAutoFire,
  type SkillCategoryTab,
  type SkillNode,
  type SkillTreeState,
} from '../skill-tree-data';
import type { SkillWindowData } from '../skill-window-data';
import { createCloseCircleButton, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import type { PanelKeyMode } from './InventoryScreen';
import '../panels.css';

export interface SkillWindowScreenOptions extends ScreenOptions {
  characterId: CharacterId;
  tree?: SkillTreeState;
  slots?: SkillSlots;
  keybinds?: Keybinds;
  getKeybinds?: () => Keybinds;
  keyMode: PanelKeyMode;
  onChange?: () => void;
  onSavePreset?: () => string;
  onRestorePreset?: () => string;
  onClose: () => void;
}

export interface SkillWindowScreenHandle extends ScreenHandle {
  refresh(): void;
}

export function showSkillWindowScreen(options: SkillWindowScreenOptions): SkillWindowScreenHandle {
  const currentKeybinds = (): Keybinds => options.getKeybinds?.() ?? options.keybinds ?? DEFAULT_KEYMAP;
  const tree = options.tree ?? createInitialSkillTree(options.characterId, options.slots);
  const charDef = getCharacter(options.characterId);
  const catalog = skillCatalogFor(options.characterId);

  const mount = mountScreen({
    parent: options.parent,
    className: `gamepanel skillwin-screen ${options.keyMode === 'scene' ? 'is-in-game' : 'is-modal'}`,
    panelClassName: 'skillwin-panel',
  });
  const { panel } = mount;

  let activeTab: SkillCategoryTab = catalog.some(node => node.tab === 'job') ? 'job' : 'base';
  let selectedId: string = catalog.find((n) => n.tab === activeTab)?.id ?? catalog[0]?.id ?? '';
  let notice = '';
  let disposed = false;

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    mount.dispose();
    options.onClose();
  };

  // —— 持久化骨架（只创建一次，切换 Tab / 点选技能不再整窗重绘） ——
  const closeBtn = createCloseCircleButton(close);

  const head = el('div', 'gamepanel-head skillwin-head');
  const headLeft = el('div');
  headLeft.appendChild(el('h2', 'gamepanel-title', '技能窗口'));
  const hints = el('div', 'gamepanel-hints');
  const spBadge = el('span', 'skillwin-sp-badge', `SP ${tree.sp.toLocaleString('zh-CN')} / ${tree.maxSp.toLocaleString('zh-CN')}`);
  hints.appendChild(spBadge);
  head.append(headLeft, hints);

  const tabBar = el('div', 'skillwin-tabs');
  const tabButtons = new Map<SkillCategoryTab, HTMLButtonElement>();
  for (const [id, label] of [
    ['base', '基础技能'],
    ['job', `转职技能 · ${charDef?.awakening2Name ?? charDef?.name ?? ''}`],
  ] as const) {
    if (!catalog.some(node => node.tab === id)) continue;
    const tabBtn = button(label, 'skillwin-tab');
    tabBtn.addEventListener('click', () => {
      if (activeTab === id) return;
      activeTab = id;
      const first = catalog.find((n) => n.tab === id);
      if (first) selectedId = first.id;
      renderDynamic();
    });
    tabButtons.set(id, tabBtn);
    tabBar.appendChild(tabBtn);
  }
  const tabActions = el('div', 'skillwin-tab-actions');
  const autoBtn = button('一键加点', 'btn btn-primary btn-sm skillwin-autolearn');
  autoBtn.dataset.action = 'auto-learn';
  autoBtn.addEventListener('click', () => {
    notice = skillAutoLearn(tree).message;
    options.onChange?.();
    renderDynamic();
  });
  const resetBtn = button('重置技能', 'btn btn-ghost btn-sm');
  resetBtn.dataset.action = 'reset-skills';
  resetBtn.addEventListener('click', () => {
    notice = resetSkillTree(tree).message;
    options.onChange?.();
    renderDynamic();
  });
  tabActions.append(autoBtn, resetBtn);
  if (options.onSavePreset) {
    const savePresetBtn = button('保存方案', 'btn btn-ghost btn-sm');
    savePresetBtn.dataset.action = 'preset-save';
    savePresetBtn.title = '同时保存当前职业的键位、14格技能栏与加点方案（独立备份并导出 JSON）';
    savePresetBtn.addEventListener('click', () => {
      notice = options.onSavePreset!();
      renderDynamic();
    });
    tabActions.append(savePresetBtn);
  }
  if (options.onRestorePreset) {
    const restorePresetBtn = button('恢复方案', 'btn btn-ghost btn-sm');
    restorePresetBtn.dataset.action = 'preset-restore';
    restorePresetBtn.title = '一键恢复已保存的个人键位、14格技能栏与加点方案';
    restorePresetBtn.addEventListener('click', () => {
      notice = options.onRestorePreset!();
      options.onChange?.();
      renderDynamic();
    });
    tabActions.append(restorePresetBtn);
  }
  tabBar.appendChild(tabActions);

  const main = el('div', 'skillwin-main');
  const grid = el('div', 'skillwin-grid');
  const detail = el('aside', 'skillwin-detail');
  main.append(grid, detail);

  const barSection = el('div', 'skillwin-bar-section');
  const barHead = el('div', 'skillwin-bar-head');
  barHead.appendChild(el('span', 'skillwin-section-title', '技能栏'));
  const noticeEl = el('span', 'skillwin-notice');
  barHead.appendChild(noticeEl);
  const bar = el('div', 'skillwin-bar');
  barSection.append(barHead, bar);

  panel.append(closeBtn, head, tabBar, main, barSection);
  mount.stagger();

  function renderDynamic(): void {
    spBadge.textContent = `SP ${tree.sp.toLocaleString('zh-CN')} / ${tree.maxSp.toLocaleString('zh-CN')}`;
    for (const [id, btn] of tabButtons) btn.classList.toggle('is-active', id === activeTab);
    noticeEl.textContent = notice;

    const items = catalog.filter((n) => n.tab === activeTab);
    if (!items.some((n) => n.id === selectedId) && items[0]) {
      selectedId = items[0].id;
    }

    grid.replaceChildren();
    for (const node of items) {
      grid.appendChild(buildSkillCard(node));
    }

    detail.replaceChildren();
    const selNode = catalog.find((n) => n.id === selectedId) ?? items[0];
    if (selNode) renderDetail(detail, selNode);

    bar.replaceChildren();
    const keybinds = currentKeybinds();
    const rows = buildBarRows(tree, keybinds);
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const id = tree.slots[slot] ?? '';
      const row = rows[slot];
      const cell = el(
        'div',
        `skillwin-slot${slot === 0 ? ' is-basic' : ''}${SLOT_ACTIONS[slot] === 'command' ? ' is-command' : ''}${id === selectedId ? ' is-selected' : ''}${row ? '' : ' is-empty'}`,
      );
      cell.dataset.slot = String(slot);
      cell.appendChild(el('span', 'skillwin-slot-key', slotKeyLabel(keybinds, slot)));

      if (row) {
        const img = el('img', 'skillwin-slot-icon');
        img.src = row.icon;
        img.alt = row.name;
        img.draggable = slot > 0;
        if (slot > 0) {
          img.addEventListener('dragstart', (ev) => {
            ev.dataTransfer?.setData('application/x-dnf-skill', JSON.stringify({ id: row.id, fromSlot: slot }));
          });
        }
        cell.appendChild(img);
        if (isSkillAutoFireEnabled(tree, row.id)) {
          cell.appendChild(el('span', 'skillwin-slot-autofire', '连'));
        }
      }
      cell.appendChild(el('span', 'skillwin-slot-name', row?.name ?? (slot === 0 ? '普攻' : '')));

      if (slot === 0 && row) {
        cell.addEventListener('click', () => {
          const basicNode = catalog.find((n) => n.isBasic);
          if (!basicNode) return;
          activeTab = basicNode.tab;
          selectedId = basicNode.id;
          renderDynamic();
        });
      }

      if (slot > 0) {
        cell.addEventListener('dragover', (ev) => {
          ev.preventDefault();
          cell.classList.add('is-drag-over');
        });
        cell.addEventListener('dragleave', () => cell.classList.remove('is-drag-over'));
        cell.addEventListener('drop', (ev) => {
          ev.preventDefault();
          cell.classList.remove('is-drag-over');
          const raw = ev.dataTransfer?.getData('application/x-dnf-skill');
          if (!raw) return;
          try {
            const payload = JSON.parse(raw) as { id: string; fromSlot?: number };
            const res = placeSkillInSlot(tree, slot, payload.id, payload.fromSlot);
            notice = res.message;
            if (res.ok) options.onChange?.();
            renderDynamic();
          } catch {
            // 忽略非法拖放数据
          }
        });
        cell.addEventListener('click', () => {
          if (!selNode) return;
          const res = placeSkillInSlot(tree, slot, selNode.id);
          notice = res.message;
          if (res.ok) options.onChange?.();
          renderDynamic();
        });
        cell.addEventListener('contextmenu', (ev) => {
          ev.preventDefault();
          if (clearSkillSlot(tree, slot)) {
            notice = '已清空技能槽';
            options.onChange?.();
            renderDynamic();
          }
        });
      }
      bar.appendChild(cell);
    }
  }

  function buildSkillCard(node: SkillNode): HTMLElement {
    const lv = tree.levels[node.id] ?? 0;
    const isSel = node.id === selectedId;
    const isLockedCmd = !!tree.cmdLocked[node.id];
    const isAutoFire = !node.isPassive && isSkillAutoFireEnabled(tree, node.id);
    const upCheck = canSkillUp(tree, node);
    const canDown = lv > node.minLv;

    const card = el('div', `skillwin-card${isSel ? ' is-selected' : ''}${lv === 0 ? ' is-unlearned' : ''}`);
    card.dataset.skill = node.id;

    const iconBox = el('div', 'skillwin-card-icon');
    const img = el('img');
    img.src = node.icon;
    img.alt = node.name;
    img.draggable = !node.isPassive && lv > 0;
    if (img.draggable) {
      img.addEventListener('dragstart', (ev) => {
        ev.dataTransfer?.setData('application/x-dnf-skill', JSON.stringify({ id: node.id }));
      });
    }
    iconBox.appendChild(img);
    if (node.isPassive) iconBox.appendChild(el('span', 'skillwin-tag-pas', '被动'));
    if (isLockedCmd) iconBox.appendChild(el('span', 'skillwin-tag-lock', '锁'));
    if (isAutoFire) iconBox.appendChild(el('span', 'skillwin-tag-autofire', '连'));

    const info = el('div', 'skillwin-card-info');
    info.appendChild(el('strong', 'skillwin-card-name', node.name));
    const lvLine = el('div', 'skillwin-card-lv');
    lvLine.appendChild(el('span', lv >= node.maxLv ? 'is-max' : '', `Lv.${lv}/${node.maxLv}`));
    lvLine.appendChild(el('span', 'is-req', ` · Lv.${node.learnLv}`));
    if (node.command) lvLine.appendChild(el('span', 'is-cmd', ` · ${node.command}`));
    info.appendChild(lvLine);

    const pm = el('div', 'skillwin-pm');
    const plusBtn = button('+', `skillwin-pm-btn${upCheck.ok ? '' : ' is-off'}`);
    plusBtn.dataset.action = 'skill-up';
    plusBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      selectedId = node.id;
      const res = skillUp(tree, node.id);
      notice = res.message;
      if (res.ok) options.onChange?.();
      renderDynamic();
    });
    const minusBtn = button('−', `skillwin-pm-btn${canDown ? '' : ' is-off'}`);
    minusBtn.dataset.action = 'skill-down';
    minusBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      selectedId = node.id;
      const res = skillDown(tree, node.id);
      notice = res.message;
      if (res.ok) options.onChange?.();
      renderDynamic();
    });
    pm.append(plusBtn, minusBtn);

    card.append(iconBox, info, pm);
    card.addEventListener('click', () => {
      selectedId = node.id;
      renderDynamic();
    });
    card.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      selectedId = node.id;
      notice = toggleCommandLock(tree, node.id).message;
      renderDynamic();
    });
    return card;
  }

  function renderDetail(container: HTMLElement, node: SkillNode): void {
    const lv = tree.levels[node.id] ?? 0;
    const isLocked = !!tree.cmdLocked[node.id];
    const upCheck = canSkillUp(tree, node);

    const headBox = el('div', 'skillwin-detail-head');
    const img = el('img', 'skillwin-detail-icon');
    img.src = node.icon;
    img.alt = '';
    const titleBox = el('div', 'skillwin-detail-titles');
    titleBox.appendChild(el('h3', 'skillwin-detail-name', node.name));
    titleBox.appendChild(
      el(
        'p',
        'skillwin-detail-sub',
        `${node.isAwaken ? '觉醒技能' : node.isPassive ? '被动技能' : '主动技能'} · ${node.typeLabel}${node.elementLabel ? ` · ${node.elementLabel}` : ''} · Lv.${lv}/${node.maxLv}`,
      ),
    );
    headBox.append(img, titleBox);
    container.appendChild(headBox);

    container.appendChild(el('p', 'skillwin-detail-desc', node.desc));

    const metaList = el('div', 'skillwin-detail-kv');
    if (!node.isPassive) {
      metaList.appendChild(kvRow('MP / 冷却', `${node.mpCost} / ${node.cooldownSec > 0 ? `${node.cooldownSec} 秒` : '无冷却'}`));
    }
    if (node.command) {
      metaList.appendChild(kvRow('指令', `${node.command}${isLocked ? '（已锁定）' : ''}`, isLocked ? 'is-locked' : 'is-gold'));
    }
    metaList.appendChild(kvRow('习得等级 / SP', `Lv.${node.learnLv} · ${node.spCost}`));
    container.appendChild(metaList);

    const curSec = el('div', 'skillwin-detail-sec');
    curSec.appendChild(el('div', 'skillwin-detail-sec-title', `当前等级 Lv.${lv}`));
    for (const row of skillLevelStatsText(node, lv)) {
      curSec.appendChild(kvRow(row.label, row.value));
    }
    container.appendChild(curSec);

    if (lv < node.maxLv) {
      const nextSec = el('div', 'skillwin-detail-sec is-next');
      nextSec.appendChild(el('div', 'skillwin-detail-sec-title', `下一等级 Lv.${lv + 1}（SP ${node.spCost}）`));
      for (const row of skillLevelStatsText(node, lv + 1)) {
        nextSec.appendChild(kvRow(row.label, row.value, 'is-next'));
      }
      container.appendChild(nextSec);
    } else {
      container.appendChild(el('p', 'skillwin-max-note', '★ 已满级'));
    }

    if (!node.isPassive) {
      const autoOn = isSkillAutoFireEnabled(tree, node.id);
      const afLabel = document.createElement('label');
      afLabel.className = `skillwin-autofire-toggle${autoOn ? ' is-on' : ''}`;
      afLabel.dataset.action = 'toggle-autofire';
      const afInput = document.createElement('input');
      afInput.type = 'checkbox';
      afInput.checked = autoOn;
      afInput.addEventListener('change', () => {
        notice = toggleSkillAutoFire(tree, node.id).message;
        options.onChange?.();
        renderDynamic();
      });
      const afText = el('span', 'skillwin-autofire-text', '开启连发（图内按住 = 4次/秒）');
      afLabel.append(afInput, afText);
      container.appendChild(afLabel);
    }

    const acts = el('div', 'skillwin-detail-acts');
    const upBtn = button(lv === 0 ? '学习' : '升级', `btn btn-primary btn-sm${upCheck.ok ? '' : ' is-disabled'}`);
    upBtn.disabled = !upCheck.ok;
    upBtn.addEventListener('click', () => {
      const res = skillUp(tree, node.id);
      notice = res.message;
      if (res.ok) options.onChange?.();
      renderDynamic();
    });
    const downBtn = button('降级', `btn btn-ghost btn-sm${lv > node.minLv ? '' : ' is-disabled'}`);
    downBtn.disabled = lv <= node.minLv;
    downBtn.addEventListener('click', () => {
      const res = skillDown(tree, node.id);
      notice = res.message;
      if (res.ok) options.onChange?.();
      renderDynamic();
    });
    acts.append(upBtn, downBtn);
    if (node.command) {
      const lockBtn = button(isLocked ? '解锁指令' : '锁定指令', `btn btn-ghost btn-sm${isLocked ? ' is-warn' : ''}`);
      lockBtn.dataset.action = 'toggle-cmd-lock';
      lockBtn.addEventListener('click', () => {
        notice = toggleCommandLock(tree, node.id).message;
        renderDynamic();
      });
      acts.appendChild(lockBtn);
    }
    container.appendChild(acts);
  }

  function kvRow(k: string, v: string, cls = ''): HTMLElement {
    const row = el('div', 'skillwin-kv');
    row.append(el('span', 'skillwin-kv-k', k), el('strong', `skillwin-kv-v ${cls}`, v));
    return row;
  }

  if (options.keyMode === 'dom') {
    mount.addKeyHandler((event) => {
      if (event.target instanceof HTMLInputElement) return;
      if (keybindsHave(currentKeybinds(), 'skillPanel', event.code) || isEscapeKey(event)) {
        event.preventDefault();
        close();
      }
    });
  }

  renderDynamic();

  return {
    refresh(): void {
      if (disposed) return;
      renderDynamic();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      mount.dispose();
    },
  };
}

export type { SkillWindowData };
