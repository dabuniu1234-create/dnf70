import { resolveAppearance, type ResolvedAppearance } from '../../data/appearance';
import { getCharacter, isCharacterId } from '../../data/characters';
import { modelIdFor, professionForCombat } from '../../data/characters/careers';
import { MAX_CHARACTERS, type CharacterSave } from '../../save';
import { createCharacterMotionPreview } from '../character-motion-preview';
import { button, el, isEscapeKey } from '../dom';
import { renderHeroPreview } from '../hero-preview';
import { mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

interface CharacterRosterOptions extends ScreenOptions {
  profiles: readonly CharacterSave[];
  selectedId: string | null;
  notice: string | null;
  canCreate: boolean;
  appearanceFor?: (profile: CharacterSave) => ResolvedAppearance | null;
  onStart: (id: string) => void;
  onCreate: (selectedId: string | null) => void;
  onBack: () => void;
}

export function showCharacterRosterScreen(options: CharacterRosterOptions): ScreenHandle {
  const mount = mountScreen({ parent: options.parent, className: 'character-menu', panelClassName: 'character-menu-panel' });
  const { panel } = mount;
  const header = el('header', 'character-menu-header');
  header.append(
    el('h1', 'character-menu-title', '选择角色'),
    el('p', 'character-menu-count', `角色位 ${options.profiles.length} / ${MAX_CHARACTERS}`),
  );
  const slots = el('div', 'character-roster-slots');
  slots.setAttribute('role', 'group');
  slots.setAttribute('aria-label', '角色位');
  const detail = el('div', 'character-roster-detail');
  const detailName = el('strong', 'character-menu-name');
  const detailStats = el('p');
  detail.append(detailName, detailStats);
  const actions = el('div', 'character-menu-actions');
  const start = button('进入游戏', 'character-menu-action is-primary');
  const create = button('创建角色', 'character-menu-action');
  const back = button('返回标题', 'character-menu-action');
  start.dataset.action = 'enter-character';
  create.dataset.action = 'new-character';
  create.disabled = !options.canCreate;
  actions.append(start, create, back);
  panel.append(header, slots, detail, actions);

  if (options.notice) panel.appendChild(el('p', 'character-menu-message is-error', options.notice));
  else if (!options.canCreate) panel.appendChild(el('p', 'character-menu-message', `角色位已满，最多可创建 ${MAX_CHARACTERS} 个角色。`));

  const choices = options.profiles.filter((profile) => isCharacterId(profile.classId));
  let selected = choices.find((profile) => profile.id === options.selectedId) ?? choices[0];
  const entries = new Map<string, HTMLButtonElement>();
  let firstEmpty: HTMLButtonElement | undefined;
  let entering = false;
  const openCreate = (): void => options.onCreate(selected?.id ?? null);
  const play = (): void => {
    if (!selected || entering) return;
    entering = true;
    options.onStart(selected.id);
  };

  for (let index = 0; index < MAX_CHARACTERS; index++) {
    const profile = options.profiles[index];
    const slot = button('', 'character-roster-slot');
    slot.dataset.slot = String(index + 1);
    if (!profile) {
      slot.classList.add('is-empty');
      slot.disabled = !options.canCreate;
      slot.setAttribute('aria-label', `角色位 ${index + 1}，创建角色`);
      slot.append(el('span', 'character-roster-plus', '+'), el('span', undefined, '创建角色'));
      slot.addEventListener('click', openCreate);
      firstEmpty ??= slot;
    } else {
      const character = getCharacter(profile.classId);
      slot.disabled = !character;
      slot.appendChild(el('span', 'character-slot-level', `Lv.${profile.level}`));
      if (character) {
        const modelId = modelIdFor(profile.classId, profile.gender);
        const appearance =
          options.appearanceFor?.(profile) ??
          resolveAppearance(character.id, undefined, undefined, undefined, undefined, modelId);
        const stage = el('div', 'character-roster-stage');
        const pedestal = el('span', 'character-roster-pedestal');
        pedestal.setAttribute('aria-hidden', 'true');
        if (appearance) {
          const preview = renderHeroPreview({
            characterId: character.id,
            modelId,
            appearance,
            compact: true,
          });
          stage.append(pedestal, preview.root);
        } else {
          const preview = createCharacterMotionPreview();
          preview.show(profile.name, modelId, character.id);
          preview.canvas.setAttribute('aria-hidden', 'true');
          stage.append(pedestal, preview.canvas);
          mount.addCleanup(preview.dispose);
        }
        slot.appendChild(stage);
      }
      slot.append(el('strong', 'character-slot-name', profile.name), el('span', 'character-slot-class', character?.name ?? '职业不可用'));
      slot.addEventListener('click', () => select(profile));
      slot.addEventListener('focus', () => select(profile));
      slot.addEventListener('dblclick', play);
      entries.set(profile.id, slot);
    }
    slots.appendChild(slot);
  }

  function select(profile = selected): void {
    selected = profile;
    for (const [id, slot] of entries) slot.setAttribute('aria-pressed', String(id === profile?.id));
    start.disabled = !profile;
    detailName.textContent = profile?.name ?? '还没有可用角色';
    const profession = profile && professionForCombat(profile.classId);
    detailStats.textContent = profile
      ? `${profession ? `${profession.name} → ` : ''}${getCharacter(profile.classId)?.name} · Lv.${profile.level}　疲劳 ${profile.fatigue}　金币 ${profile.gold.toLocaleString('zh-CN')}`
      : options.canCreate ? '选择一个空角色位开始创建。' : '';
  }

  start.addEventListener('click', play);
  create.addEventListener('click', openCreate);
  back.addEventListener('click', options.onBack);
  mount.addKeyHandler((event) => {
    if (isEscapeKey(event)) {
      event.preventDefault();
      options.onBack();
    } else if ((event.code === 'Enter' || event.code === 'NumpadEnter') && selected && event.target === entries.get(selected.id)) {
      event.preventDefault();
      if (!event.repeat) play();
    } else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      if (!choices.length) return;
      event.preventDefault();
      const index = choices.findIndex((profile) => profile.id === selected?.id);
      const next = choices[(index + (event.code === 'ArrowLeft' ? -1 : 1) + choices.length) % choices.length]!;
      select(next);
      entries.get(next.id)?.focus({ preventScroll: true });
    }
  });
  select();
  (selected ? entries.get(selected.id) : options.canCreate ? firstEmpty : back)?.focus({ preventScroll: true });
  return { dispose: mount.dispose };
}
