/**
 * 技能窗口页面（K，一期只读）：技能栏 14 格预览 + 未放入技能栏的主动技能 + 被动。
 *
 * - 内容全部来自 buildSkillWindowData(characterId, slots, keybinds)：技能表 SKILL_REGISTRY、角色被动表、当前键位；
 * - 不提供升级 / 拖放（SP / 加点随技能任务与存档落地后再开）；
 * - keyMode 同背包：战斗中由场景转发 K / Esc，城镇里页面自己监听。
 * - 样式在 panels.css，全部 .skillwin- 前缀。
 */

import type { CharacterId } from '../../data/characters';
import type { SkillSlots } from '../../sim/combat/skills';
import { SLOT_ACTIONS } from '../../sim/combat/skills';
import { DEFAULT_KEYMAP } from '../../sim/input';
import { button, el, isEscapeKey, kbd } from '../dom';
import { actionKeys, keybindsHave, slotKeyLabel, type Keybinds } from '../keys';
import { buildSkillWindowData, cooldownText, type PassiveRow, type SkillRow, type SkillWindowData } from '../skill-window-data';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import type { PanelKeyMode } from './InventoryScreen';
import '../panels.css';

export interface SkillWindowScreenOptions extends ScreenOptions {
  characterId: CharacterId;
  /** 表现层当前使用的技能栏（hero.skills.slots） */
  slots: SkillSlots;
  keybinds?: Keybinds;
  keyMode: PanelKeyMode;
  onClose: () => void;
}

export interface SkillWindowScreenHandle extends ScreenHandle {
  /** 技能栏换了（切页 / 改键）后重画 */
  refresh(): void;
}

export function showSkillWindowScreen(options: SkillWindowScreenOptions): SkillWindowScreenHandle {
  const keybinds = options.keybinds;
  const mount = mountScreen({ parent: options.parent, className: `gamepanel skillwin-screen ${options.keyMode === 'scene' ? 'is-in-game' : 'is-modal'}`, panelClassName: 'skillwin-panel' });
  const { panel } = mount;
  let disposed = false;

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    mount.dispose();
    options.onClose();
  };

  const render = (): void => {
    const data = buildSkillWindowData(options.characterId, options.slots, keybinds);
    panel.replaceChildren();

    const head = el('div', 'gamepanel-head');
    const headLeft = el('div');
    headLeft.appendChild(el('p', 'gamepanel-kicker', `${data.character.title} · ${data.character.awakening1} → ${data.character.awakening2}`));
    headLeft.appendChild(el('h2', 'gamepanel-title', '技能窗口'));
    headLeft.appendChild(el('p', 'gamepanel-sub', data.note));
    const hints = el('div', 'gamepanel-hints');
    hints.appendChild(keyHintRow(actionKeys('skillPanel', keybinds), '关闭'));
    const closeButton = button('关闭', 'btn btn-ghost btn-sm');
    closeButton.addEventListener('click', close);
    hints.appendChild(closeButton);
    head.append(headLeft, hints);
    panel.appendChild(head);

    // —— 技能栏预览（14 格，角标 = 当前键位）——
    const barSection = el('div', 'skillwin-section');
    barSection.appendChild(el('h3', 'skillwin-section-title', '技能栏（角标 = 当前键位，改键后跟着变；战斗中显示场景实际使用的技能栏）'));
    const bar = el('div', 'skillwin-bar');
    for (let slot = 0; slot < options.slots.length && slot < 14; slot++) {
      const id = options.slots[slot];
      const row = data.bar.find((entry) => entry.slot === slot);
      const cell = el('div', `skillwin-slot${slot === 0 ? ' is-basic' : ''}${SLOT_ACTIONS[slot] === 'command' ? ' is-command' : ''}${row ? '' : ' is-empty'}`);
      cell.appendChild(el('span', 'skillwin-slot-key', slotKeyLabel(keybinds ?? DEFAULT_KEYMAP, slot)));
      cell.appendChild(el('span', 'skillwin-slot-name', row?.name ?? (id ? '未知技能' : '—')));
      if (row?.cooldownSeconds) cell.appendChild(el('span', 'skillwin-meta', cooldownText(Math.round(row.cooldownSeconds * 60))));
      bar.appendChild(cell);
    }
    barSection.appendChild(bar);
    panel.appendChild(barSection);

    // —— 主动技能 ——
    if (data.others.length > 0) {
      panel.appendChild(section('未放入技能栏的主动技能', data.others.map((row) => skillRow(row, false))));
    } else if (data.bar.length > 0) {
      panel.appendChild(el('p', 'gamepanel-note', '全部主动技能都已在技能栏里。'));
    }

    // —— 被动 ——
    if (data.passives.length > 0) {
      panel.appendChild(section('被动', data.passives.map(passiveRow)));
    }

    if (data.bar.length === 0 && data.others.length === 0) {
      panel.appendChild(el('div', 'gamepanel-empty', '该角色的技能表还没接入：窗口先空着，不写假数据。技能成员完成 src/data/skills 登记后这里自动出现。'));
    }
    mount.stagger();
  };

  function section(title: string, rows: HTMLElement[]): HTMLElement {
    const wrap = el('div', 'skillwin-section');
    wrap.appendChild(el('h3', 'skillwin-section-title', title));
    for (const row of rows) wrap.appendChild(row);
    return wrap;
  }

  function skillRow(row: SkillRow, inBar: boolean): HTMLElement {
    const node = el('div', `skillwin-row${inBar ? ' is-in-bar' : ''}`);
    node.dataset.skill = row.id;
    node.appendChild(el('span', `skillwin-name${row.stub ? ' is-stub' : ''}`, row.name));
    node.appendChild(el('span', 'skillwin-meta', row.typeLabel + (row.elementLabel ? ` · ${row.elementLabel}` : '') + (row.charged ? ' · 可蓄力' : '') + (row.airOk ? ' · 空中可用' : '')));
    node.appendChild(el('span', 'skillwin-meta', cooldownText(Math.round(row.cooldownSeconds * 60))));
    node.appendChild(el('span', 'skillwin-meta is-mp', `MP ${row.mp}`));
    node.appendChild(el('span', 'skillwin-meta is-learn', row.learnLv !== null ? `Lv ${row.learnLv}` : ''));
    const keyCell = el('span', 'skillwin-meta skillwin-key');
    if (row.key) keyCell.appendChild(kbd(row.key));
    node.appendChild(keyCell);
    return node;
  }

  function passiveRow(row: PassiveRow): HTMLElement {
    const node = el('div', 'skillwin-row skillwin-passive-row');
    node.dataset.skill = row.id;
    node.appendChild(el('span', 'skillwin-name', row.name));
    node.appendChild(el('span', 'skillwin-meta is-max', row.learnLv !== null ? `学习 Lv ${row.learnLv}` : row.maxLevel !== null ? `满级 ${row.maxLevel}` : ''));
    node.appendChild(el('span', 'skillwin-meta', row.effect || (row.implemented === false ? '一期未实装（数据保留）' : '')));
    node.appendChild(el('span', 'skillwin-meta', row.level !== null ? `Lv ${row.level}${row.maxLevel !== null ? ` / ${row.maxLevel}` : ''}` : ''));
    return node;
  }

  if (options.keyMode === 'dom') {
    mount.addKeyHandler((event) => {
      if (event.target instanceof HTMLInputElement) return;
      if (keybindsHave(keybinds, 'skillPanel', event.code) || isEscapeKey(event)) {
        event.preventDefault();
        close();
      }
    });
  }

  render();

  return {
    refresh(): void {
      if (disposed) return;
      render();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      mount.dispose();
    },
  };
}

export type { SkillWindowData };
