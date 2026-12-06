/**
 * 角色选择与创建：三张职业卡（名称 / 称号 / 一觉二觉 / 武器 / 防具全部来自 src/data/characters）
 * + 角色名输入 → 「创建并进入城镇」。
 * ← / → 切换职业，Enter 确认，Esc 返回标题。一期存档落地前，角色只保存在本次流程会话里。
 */

import { CHARACTER_LIST, type CharacterDef, type CharacterId } from '../../data/characters';
import { button, el, isConfirmKey, isEscapeKey } from '../dom';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

export interface CharacterChoice {
  characterId: CharacterId;
  name: string;
}

export interface CharacterScreenOptions extends ScreenOptions {
  initialId?: CharacterId;
  initialName?: string;
  onConfirm: (choice: CharacterChoice) => void;
  onBack: () => void;
}

export function showCharacterScreen(options: CharacterScreenOptions): ScreenHandle {
  const mount = mountScreen({ parent: options.parent, panelClassName: 'char-panel' });
  const { panel } = mount;

  const head = el('div', 'screen-head');
  head.appendChild(el('h2', 'screen-title', '选择角色'));
  head.appendChild(el('p', 'screen-sub', '三个鬼剑士职业 · 二觉完全体（技能数据随角色任务接入）'));
  panel.appendChild(head);

  let selected = options.initialId ?? CHARACTER_LIST[0]?.id ?? 'swordmaster';
  const cards = new Map<CharacterId, HTMLButtonElement>();

  const grid = el('div', 'char-grid');
  for (const character of CHARACTER_LIST) {
    const card = renderCard(character);
    cards.set(character.id, card);
    grid.appendChild(card);
  }
  panel.appendChild(grid);

  // 角色名（创建）
  const nameRow = el('label', 'field-row');
  nameRow.appendChild(el('span', 'field-label', '角色名'));
  const input = el('input', 'text-input');
  input.type = 'text';
  input.maxLength = 8;
  input.setAttribute('data-field', 'character-name');
  input.autocomplete = 'off';
  input.spellcheck = false;
  // 聚焦即全选：默认名（职业名）一键替换成自己的角色名
  input.addEventListener('focus', () => input.select());
  nameRow.appendChild(input);
  panel.appendChild(nameRow);

  const confirm = button('创建并进入城镇', 'btn btn-primary');
  confirm.setAttribute('data-action', 'confirm-character');
  const back = button('返回标题', 'btn btn-ghost');
  back.setAttribute('data-action', 'back');
  const actions = el('div', 'btn-row');
  actions.append(confirm, back);
  panel.appendChild(actions);

  const hints = el('div', 'screen-hints');
  hints.append(keyHintRow(['←', '→'], '切换职业'), keyHintRow(['Enter'], '确认'), keyHintRow(['Esc'], '返回'));
  panel.appendChild(hints);

  const characterOf = (id: CharacterId): CharacterDef | undefined => CHARACTER_LIST.find((c) => c.id === id);
  const sync = (): void => {
    for (const [id, card] of cards) {
      const on = id === selected;
      card.classList.toggle('is-selected', on);
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    const character = characterOf(selected);
    if (character && input.value === defaultNameOf(previous)) input.value = character.name;
    previous = selected;
  };
  let previous: CharacterId = selected;
  const defaultNameOf = (id: CharacterId): string => characterOf(id)?.name ?? '';

  const initial = characterOf(selected);
  input.value = options.initialName || initial?.name || '';

  let done = false;
  const finish = (action: () => void): void => {
    if (done) return;
    done = true;
    mount.dispose();
    action();
  };
  const confirmChoice = (): void => {
    const name = input.value.trim() || defaultNameOf(selected);
    finish(() => options.onConfirm({ characterId: selected, name }));
  };
  confirm.addEventListener('click', confirmChoice);
  back.addEventListener('click', () => finish(options.onBack));
  for (const [id, card] of cards) card.addEventListener('click', () => select(id, false));

  function select(id: CharacterId, focusCard: boolean): void {
    if (selected === id) {
      sync();
      return;
    }
    selected = id;
    sync();
    if (focusCard) cards.get(id)?.focus();
  }

  mount.addKeyHandler((event) => {
    const inInput = event.target instanceof HTMLInputElement;
    if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      if (inInput) return;
      event.preventDefault();
      const index = CHARACTER_LIST.findIndex((c) => c.id === selected);
      const next = (index + (event.code === 'ArrowRight' ? 1 : CHARACTER_LIST.length - 1)) % CHARACTER_LIST.length;
      const nextId = CHARACTER_LIST[next]?.id;
      if (nextId) select(nextId, true);
    } else if (isConfirmKey(event)) {
      event.preventDefault();
      confirmChoice();
    } else if (isEscapeKey(event)) {
      event.preventDefault();
      finish(options.onBack);
    }
  });

  sync();
  mount.stagger();
  return { dispose: mount.dispose };
}

function renderCard(character: CharacterDef): HTMLButtonElement {
  const card = button('', 'char-card');
  card.setAttribute('data-character', character.id);
  card.setAttribute('aria-pressed', 'false');
  card.style.setProperty('--body', cssColor(character.greybox.body));
  card.style.setProperty('--dark', cssColor(character.greybox.dark));
  card.style.setProperty('--accent', cssColor(character.greybox.accent));

  const figure = el('span', 'figure');
  figure.setAttribute('aria-hidden', 'true');
  for (const part of ['head', 'torso', 'weapon', 'leg-l', 'leg-r', 'belt']) figure.appendChild(el('span', `figure-${part}`));
  card.appendChild(figure);

  card.appendChild(el('span', 'char-name', character.name));
  card.appendChild(el('span', 'char-title', character.title));
  card.appendChild(el('span', 'char-awaken', `一觉 ${character.awakening1Name} · 二觉 ${character.awakening2Name}`));
  card.appendChild(el('span', 'char-meta', `武器 ${character.weapons.slice(0, 3).join(' / ')}`));
  card.appendChild(el('span', 'char-meta', `防具 ${character.armorType}`));
  if (character.stub) card.appendChild(el('span', 'tag', '数据占位'));
  return card;
}

function cssColor(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}
