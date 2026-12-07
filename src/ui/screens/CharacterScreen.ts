/**
 * 角色选择与创建（暮色道场舞台左右切换版）：
 * - 中段全透明舞台由 MenuScene 实时展示当前职业像素形象与职业光环；
 * - 顶部显示职业主名、一觉/二觉徽章、武器/防具条与切换圆点，左右悬浮雕纹切换箭头循环切职业；
 * - 底部提供随机/自定义角色名输入框（自动生成对应职业暗黑奇幻风格名）与美化后的主次操作按钮（无快捷键说明栏）。
 * - 键盘 ← / → 切换职业，Enter 确认创建，Esc 返回标题。
 */

import { CHARACTER_LIST, type CharacterDef, type CharacterId } from '../../data/characters';
import { button, el, isConfirmKey, isEscapeKey } from '../dom';
import { pickRandomCharacterName } from '../random-name';
import { mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

export interface CharacterChoice {
  characterId: CharacterId;
  name: string;
}

export interface CharacterScreenOptions extends ScreenOptions {
  initialId?: CharacterId;
  initialName?: string;
  onPreview?: (id: CharacterId) => void;
  onConfirm: (choice: CharacterChoice) => void;
  onBack: () => void;
}

export function showCharacterScreen(options: CharacterScreenOptions): ScreenHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-select' });
  const { wrap } = mount;
  // 移除居中大黑盒，让舞台中央留给 Phaser 实时角色立绘
  mount.panel.remove();

  const spotlight = el('div', 'title-spotlight select-spotlight');
  const stage = el('div', 'select-stage');

  let selected: CharacterId = CHARACTER_LIST.some((c) => c.id === options.initialId)
    ? options.initialId!
    : (CHARACTER_LIST[0]?.id ?? 'swordmaster');

  // —— 顶部职业展示区 ——
  const top = el('header', 'select-top');
  const titleRow = el('div', 'select-title-row');
  const heroName = el('h2', 'select-hero-name');
  const awakenBadge = el('span', 'select-awaken-badge');
  const stubTag = el('span', 'select-stub-tag', '数据占位');
  titleRow.append(heroName, awakenBadge, stubTag);

  const metaBar = el('div', 'select-meta-bar');
  const metaTitle = el('span');
  const metaWeapons = el('span');
  const metaArmor = el('span');
  metaBar.append(
    metaTitle,
    el('span', 'select-meta-sep', '·'),
    metaWeapons,
    el('span', 'select-meta-sep', '·'),
    metaArmor,
  );

  const dotsRow = el('div', 'select-dots');
  const dots = new Map<CharacterId, HTMLButtonElement>();
  for (const character of CHARACTER_LIST) {
    const dot = button('', 'select-dot');
    dot.setAttribute('data-character', character.id);
    dot.setAttribute('aria-label', `选择${character.name}`);
    dot.addEventListener('click', () => select(character.id));
    dots.set(character.id, dot);
    dotsRow.appendChild(dot);
  }

  top.append(titleRow, metaBar, dotsRow);

  // —— 中段左右职业切换箭头 + 后排角色快捷点选热区 ——
  const hotLeft = button('', 'select-slot-hit is-left');
  hotLeft.setAttribute('data-action', 'slot-left');
  hotLeft.setAttribute('aria-label', '转到左侧职业');

  const hotRight = button('', 'select-slot-hit is-right');
  hotRight.setAttribute('data-action', 'slot-right');
  hotRight.setAttribute('aria-label', '转到右侧职业');

  const nav = el('div', 'select-nav');
  const prevBtn = button('‹', 'select-arrow is-prev');
  prevBtn.setAttribute('data-action', 'prev-character');
  prevBtn.setAttribute('aria-label', '上一个职业');

  const nextBtn = button('›', 'select-arrow is-next');
  nextBtn.setAttribute('data-action', 'next-character');
  nextBtn.setAttribute('aria-label', '下一个职业');
  nav.append(prevBtn, nextBtn);

  // —— 底部紧凑创建控制台 ——
  const bottom = el('footer', 'select-bottom');
  const consoleBox = el('div', 'select-console');

  const nameRow = el('div', 'select-name-row');
  const nameLabel = el('label', 'field-label', '角色名');
  const input = el('input', 'text-input select-name-input');
  input.id = 'select-character-name';
  nameLabel.htmlFor = input.id;
  input.type = 'text';
  input.maxLength = 8;
  input.placeholder = '输入或随机角色名';
  input.setAttribute('data-field', 'character-name');
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.addEventListener('focus', () => input.select());

  const randomBtn = button('', 'btn-select-random');
  randomBtn.setAttribute('data-action', 'random-name');
  randomBtn.setAttribute('aria-label', '随机生成角色名');
  randomBtn.append(el('span', 'select-random-icon', '✦'), el('span', undefined, '随机'));

  nameRow.append(nameLabel, input, randomBtn);

  const actions = el('div', 'select-actions');
  const confirm = button('创建并进入城镇', 'btn-select-primary');
  confirm.setAttribute('data-action', 'confirm-character');
  const back = button('返回标题', 'btn-select-secondary');
  back.setAttribute('data-action', 'back');
  actions.append(confirm, back);

  consoleBox.append(nameRow, actions);
  bottom.appendChild(consoleBox);

  stage.append(top, hotLeft, hotRight, nav, bottom);
  wrap.append(spotlight, stage);

  [top, bottom].forEach((node, index) => node.style.setProperty('--i', String(index)));

  const characterOf = (id: CharacterId): CharacterDef | undefined => CHARACTER_LIST.find((c) => c.id === id);

  let isAutoName = !(options.initialName && options.initialName.trim().length > 0);
  input.value = options.initialName?.trim() || pickRandomCharacterName(selected);

  input.addEventListener('input', () => {
    isAutoName = false;
  });

  const sync = (notifyPreview: boolean): void => {
    const character = characterOf(selected);
    if (character) {
      heroName.textContent = character.name;
      awakenBadge.textContent = `一觉 ${character.awakening1Name} · 二觉 ${character.awakening2Name}`;
      stubTag.hidden = !character.stub;
      metaTitle.textContent = character.title;
      metaWeapons.textContent = `武器 ${character.weapons.slice(0, 3).join(' / ')}`;
      metaArmor.textContent = `防具 ${character.armorType}`;
    }

    for (const [id, dot] of dots) {
      const on = id === selected;
      dot.classList.toggle('is-active', on);
      dot.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    if (notifyPreview) options.onPreview?.(selected);
  };

  function select(id: CharacterId): void {
    if (selected === id) return;
    selected = id;
    if (isAutoName) {
      input.value = pickRandomCharacterName(selected, input.value);
    }
    sync(true);
  }

  function stepSelect(delta: number): void {
    if (CHARACTER_LIST.length === 0) return;
    const index = CHARACTER_LIST.findIndex((c) => c.id === selected);
    const next = (index + delta + CHARACTER_LIST.length) % CHARACTER_LIST.length;
    const nextId = CHARACTER_LIST[next]?.id;
    if (nextId) select(nextId);
  }

  prevBtn.addEventListener('click', () => stepSelect(-1));
  nextBtn.addEventListener('click', () => stepSelect(1));
  hotLeft.addEventListener('click', () => stepSelect(-1));
  hotRight.addEventListener('click', () => stepSelect(1));

  randomBtn.addEventListener('click', () => {
    input.value = pickRandomCharacterName(selected, input.value);
    isAutoName = true;
  });

  let done = false;
  const finish = (action: () => void): void => {
    if (done) return;
    done = true;
    mount.dispose();
    action();
  };

  const confirmChoice = (): void => {
    const name = input.value.trim() || pickRandomCharacterName(selected);
    finish(() => options.onConfirm({ characterId: selected, name }));
  };

  confirm.addEventListener('click', confirmChoice);
  back.addEventListener('click', () => finish(options.onBack));

  mount.addKeyHandler((event) => {
    const inInput = event.target instanceof HTMLInputElement;
    if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      if (inInput) return;
      event.preventDefault();
      stepSelect(event.code === 'ArrowRight' ? 1 : -1);
    } else if (isConfirmKey(event)) {
      if (event.code === 'Space' && inInput) return;
      event.preventDefault();
      confirmChoice();
    } else if (isEscapeKey(event)) {
      event.preventDefault();
      finish(options.onBack);
    }
  });

  sync(true);
  return { dispose: mount.dispose };
}
