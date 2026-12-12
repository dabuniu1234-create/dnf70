import { type CharacterId } from '../../data/characters';
import { PROFESSIONS, type GenderId, type ProfessionId } from '../../data/characters/careers';
import { professionIconFor, skillIconFor } from '../../data/icons';
import { createCharacterMotionPreview } from '../character-motion-preview';
import { button, el, isEscapeKey } from '../dom';
import { pickRandomCharacterName } from '../random-name';
import { mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgIcon(className: string, viewBox: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  return svg;
}

function genderIcon(gender: GenderId): SVGSVGElement {
  const svg = svgIcon(`create-gender-icon is-${gender}`, '0 0 16 16');
  svg.setAttribute('stroke-width', '1.7');
  const circle = document.createElementNS(SVG_NS, 'circle');
  if (gender === 'male') {
    circle.setAttribute('cx', '6.5');
    circle.setAttribute('cy', '9.5');
    circle.setAttribute('r', '4');
    const stem = document.createElementNS(SVG_NS, 'path');
    stem.setAttribute('d', 'M9.4 6.6 13.5 2.5M10 2.5h3.5V6');
    svg.append(circle, stem);
  } else {
    circle.setAttribute('cx', '8');
    circle.setAttribute('cy', '6');
    circle.setAttribute('r', '3.8');
    const cross = document.createElementNS(SVG_NS, 'path');
    cross.setAttribute('d', 'M8 9.8V14.5M5.6 12.4h4.8');
    svg.append(circle, cross);
  }
  return svg;
}

function diceIcon(): SVGSVGElement {
  const svg = svgIcon('create-dice-icon', '0 0 16 16');
  svg.setAttribute('stroke-width', '1.4');
  const box = document.createElementNS(SVG_NS, 'rect');
  box.setAttribute('x', '2');
  box.setAttribute('y', '2');
  box.setAttribute('width', '12');
  box.setAttribute('height', '12');
  box.setAttribute('rx', '2.5');
  svg.appendChild(box);
  for (const [cx, cy] of [
    [5.2, 5.2],
    [10.8, 5.2],
    [8, 8],
    [5.2, 10.8],
    [10.8, 10.8],
  ]) {
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('cx', String(cx));
    dot.setAttribute('cy', String(cy));
    dot.setAttribute('r', '1');
    dot.setAttribute('fill', 'currentColor');
    dot.setAttribute('stroke', 'none');
    svg.appendChild(dot);
  }
  return svg;
}

export interface CharacterChoice {
  characterId: CharacterId;
  gender: GenderId;
  name: string;
}

export interface CareerDraft {
  profession: ProfessionId;
  gender?: GenderId;
  career: string;
  name: string;
}

interface CharacterScreenOptions extends ScreenOptions {
  draft?: CareerDraft;
  onTrial: (characterId: CharacterId, draft: CareerDraft) => void;
  onConfirm: (choice: CharacterChoice) => string | null;
  onBack: () => void;
}

export function showCharacterScreen(options: CharacterScreenOptions): ScreenHandle {
  const mount = mountScreen({ parent: options.parent, className: 'character-menu is-character-creation', panelClassName: 'character-menu-panel' });
  const { panel } = mount;

  const header = el('header', 'create-character-header');
  const title = el('h1', 'character-menu-title', '创建角色');
  header.append(title);

  const form = el('form', 'create-character-form');
  const classes = el('div', 'create-character-classes');
  classes.setAttribute('role', 'group');
  classes.setAttribute('aria-label', '基础职业');
  classes.appendChild(el('h2', 'create-character-section-title', '基础职业'));

  const stage = el('div', 'create-character-stage');
  const genderSwitch = el('div', 'create-gender-switch');
  genderSwitch.setAttribute('role', 'group');
  genderSwitch.setAttribute('aria-label', '切换性别');
  const animation = createCharacterMotionPreview();
  mount.addCleanup(animation.dispose);
  const view = el('div', 'career-animation-view');
  const summonCircle = el('img', 'career-summon-circle');
  summonCircle.src = './assets/ui/summoning-circle.webp';
  summonCircle.alt = '';
  summonCircle.setAttribute('aria-hidden', 'true');
  summonCircle.draggable = false;
  view.append(summonCircle, animation.canvas);
  const stageBadge = el('p', 'create-stage-badge is-hidden', '\u00A0');
  stage.append(genderSwitch, view, stageBadge);

  const details = el('div', 'create-character-details');
  const classTitle = el('h2', 'character-menu-name');
  const story = el('p', 'create-character-story');
  const careersCard = el('section', 'create-detail-card create-careers-card');
  const careerHeading = el('h3', 'create-character-section-title', '职业选择（可直接选择已开放转职）');
  const careerList = el('ul', 'create-career-list');
  careerList.setAttribute('aria-label', '职业与转职方向');
  careersCard.append(careerHeading, careerList);

  const skillsCard = el('section', 'create-detail-card create-skills-card');
  const skillHeading = el('h3', 'create-character-section-title', '基础技能');
  skillHeading.id = 'create-character-skills-heading';
  const skills = el('ul', 'create-character-skills has-icons');
  skills.setAttribute('aria-labelledby', skillHeading.id);
  const skillPopover = el('div', 'create-skill-popover');
  skillPopover.setAttribute('role', 'tooltip');
  skillPopover.setAttribute('aria-live', 'polite');
  skillPopover.hidden = true;
  skillsCard.append(skillHeading, skills, skillPopover);

  const status = el('p', 'character-menu-message create-character-status', '\u00A0');
  status.setAttribute('role', 'status');
  details.append(classTitle, story, careersCard, skillsCard, status);

  const label = el('label', 'field-label', '角色名');
  const input = el('input', 'text-input');
  input.id = 'new-character-name';
  label.htmlFor = input.id;
  input.name = 'characterName';
  input.maxLength = 8;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-describedby', 'create-character-message');
  const instructions = '1–8 个字，可使用字母、汉字、数字或下划线。';
  const message = el('p', 'character-menu-message', instructions);
  message.id = 'create-character-message';
  message.setAttribute('aria-live', 'polite');
  const inputRow = el('div', 'create-character-input');
  const random = button('', 'character-menu-action create-random-btn');
  random.setAttribute('aria-label', '随机生成角色名');
  random.append(diceIcon(), el('span', undefined, '随机'));
  inputRow.append(input, random);
  const nameField = el('div', 'create-character-name-field');
  nameField.append(label, inputRow, message);

  const actions = el('div', 'character-menu-actions');
  const trial = button('试玩转职', 'character-menu-action');
  const submit = button('创建角色', 'character-menu-action is-primary');
  submit.type = 'submit';
  const back = button('返回', 'character-menu-action');
  actions.append(back, trial, submit);
  const footer = el('footer', 'create-character-footer');
  footer.append(nameField, actions);
  form.append(classes, stage, details, footer);
  panel.append(header, form);

  let profession = PROFESSIONS.find((entry) => entry.id === options.draft?.profession) ?? PROFESSIONS[0]!;
  let gender: GenderId = options.draft?.gender ?? profession.defaultGender;
  let selectedCareerId: CharacterId | null =
    profession.careers.find((entry) => entry.id === options.draft?.career || entry.combatId === options.draft?.career)?.combatId ?? null;
  let selectedSkillIndex: number | null = null;
  let skillButtons: HTMLButtonElement[] = [];
  let automaticName = !options.draft;
  input.value = options.draft?.name ?? '';

  const classButtons = PROFESSIONS.map((entry) => {
    const option = button('', 'create-character-class');
    option.dataset.profession = entry.id;
    const content = el('span', 'create-class-content');
    const classIcon = el('img', 'create-class-icon');
    classIcon.src = professionIconFor(entry.id);
    classIcon.alt = '';
    content.append(classIcon, el('span', undefined, entry.name));
    option.appendChild(content);
    option.addEventListener('click', () => {
      if (entry === profession) return;
      profession = entry;
      gender = entry.defaultGender;
      selectedCareerId = null;
      selectedSkillIndex = null;
      sync();
    });
    classes.appendChild(option);
    return option;
  });

  function clearError(): void {
    message.textContent = instructions;
    message.classList.remove('is-error');
    input.removeAttribute('aria-invalid');
  }

  function renderSkillPopover(): void {
    const skill = selectedSkillIndex !== null ? profession.basicSkills[selectedSkillIndex] : undefined;
    for (let i = 0; i < skillButtons.length; i++) {
      skillButtons[i]!.setAttribute('aria-pressed', String(i === selectedSkillIndex));
    }
    if (!skill || selectedSkillIndex === null) {
      skillPopover.hidden = true;
      skillPopover.replaceChildren();
      return;
    }

    const head = el('div', 'create-skill-popover-head');
    const icon = el('img', 'create-skill-popover-icon');
    icon.src = skillIconFor(skill.id);
    icon.alt = '';
    head.append(icon, el('strong', undefined, skill.name));

    skillPopover.style.setProperty('--popover-arrow-left', `${(selectedSkillIndex + 0.5) * 20}%`);
    skillPopover.replaceChildren(head, el('p', 'create-skill-popover-desc', skill.description));
    skillPopover.hidden = false;
  }

  function selectedCareerEntry() {
    if (!selectedCareerId) return undefined;
    return profession.careers.find((entry) => entry.combatId === selectedCareerId);
  }

  function renderCareers(): void {
    const baseLi = el('li');
    const baseBtn = button('', 'create-career-item is-selectable');
    baseBtn.dataset.career = profession.id;
    baseBtn.setAttribute('aria-pressed', String(selectedCareerId === null));
    const baseHead = el('div', 'create-career-head');
    baseHead.append(
      el('strong', 'create-career-name', `${profession.name}（基础职业）`),
      el('span', 'create-career-badge is-open', 'Lv.1 起步'),
    );
    baseBtn.append(baseHead, el('p', 'create-career-desc', profession.style));
    baseBtn.addEventListener('click', () => {
      if (selectedCareerId === null) return;
      selectedCareerId = null;
      sync(false);
    });
    baseLi.appendChild(baseBtn);

    const careerNodes = profession.careers.map((entry) => {
      const item = el('li');
      if (entry.combatId) {
        const btn = button('', 'create-career-item is-selectable');
        btn.dataset.career = entry.combatId;
        btn.setAttribute('aria-pressed', String(selectedCareerId === entry.combatId));
        const head = el('div', 'create-career-head');
        head.append(
          el('strong', 'create-career-name', entry.name),
          el('span', 'create-career-badge is-open', selectedCareerId === entry.combatId ? '已选中 · Lv.70' : '已开放 · 直选'),
        );
        btn.append(head, el('p', 'create-career-desc', entry.style));
        btn.addEventListener('click', () => {
          selectedCareerId = entry.combatId!;
          sync(false);
        });
        item.appendChild(btn);
      } else {
        const box = el('div', 'create-career-item is-disabled');
        const head = el('div', 'create-career-head');
        head.append(el('strong', 'create-career-name', entry.name), el('span', 'create-career-badge', '规划中'));
        box.append(head, el('p', 'create-career-desc', entry.style));
        item.appendChild(box);
      }
      return item;
    });

    careerList.replaceChildren(baseLi, ...careerNodes);
  }

  function renderBasicSkills(): void {
    skillButtons = [];
    skills.replaceChildren(
      ...profession.basicSkills.map((skill, index) => {
        const item = el('li');
        const btn = button('', 'create-character-skill');
        btn.dataset.skillId = skill.id;
        btn.setAttribute('aria-pressed', String(index === selectedSkillIndex));
        const icon = el('img');
        icon.src = skillIconFor(skill.id);
        icon.alt = '';
        btn.append(icon, el('span', undefined, skill.name));
        btn.addEventListener('click', () => {
          selectedSkillIndex = selectedSkillIndex === index ? null : index;
          renderSkillPopover();
        });
        skillButtons.push(btn);
        item.appendChild(btn);
        return item;
      }),
    );
    renderSkillPopover();
  }

  function currentGenderOption() {
    return profession.genders.find((entry) => entry.gender === gender)
      ?? profession.genders.find((entry) => entry.gender === profession.defaultGender)
      ?? profession.genders[0]!;
  }

  function renderGenderSwitch(): void {
    const showSwitch = profession.genders.length > 1;
    genderSwitch.classList.toggle('is-hidden', !showSwitch);
    if (!showSwitch) {
      genderSwitch.replaceChildren();
      return;
    }
    genderSwitch.replaceChildren(
      ...profession.genders.map((opt) => {
        const btn = button('', 'create-gender-btn');
        btn.dataset.gender = opt.gender;
        btn.setAttribute('aria-pressed', String(opt.gender === gender));
        btn.append(genderIcon(opt.gender), el('span', undefined, opt.label));
        btn.addEventListener('click', () => {
          if (opt.gender === gender) return;
          gender = opt.gender;
          sync(false);
        });
        return btn;
      }),
    );
  }

  function defaultCareerForCurrent() {
    return selectedCareerEntry() ?? profession.careers.find((entry) => Boolean(entry.combatId));
  }

  function sync(generateName = true): void {
    const genderOpt = currentGenderOption();
    gender = genderOpt.gender;
    const activeCareer = selectedCareerEntry();
    const trialCareer = defaultCareerForCurrent();
    const combatId = trialCareer?.combatId;
    const targetCharacterId: CharacterId = activeCareer?.combatId ?? profession.id;
    mount.wrap.dataset.character = targetCharacterId;
    renderGenderSwitch();
    if (activeCareer?.combatId) {
      animation.show(activeCareer.name, activeCareer.combatId, activeCareer.combatId);
      stageBadge.textContent = '\u00A0';
      stageBadge.classList.add('is-hidden');
    } else {
      animation.show(`${profession.name}（${genderOpt.label}）`, genderOpt.modelId);
      stageBadge.textContent = genderOpt.hasSpriteArt ? '\u00A0' : `${profession.name}（${genderOpt.label}）形象待绘制 · 预览轮廓`;
      stageBadge.classList.toggle('is-hidden', genderOpt.hasSpriteArt);
    }

    const genderPill = !activeCareer && profession.genders.length > 1 ? el('span', 'create-gender-pill') : null;
    if (genderPill) genderPill.append(genderIcon(genderOpt.gender), el('span', undefined, genderOpt.label));
    classTitle.replaceChildren(
      document.createTextNode(activeCareer ? `${profession.name} · ${activeCareer.name}` : profession.name),
      ...(genderPill ? [genderPill] : []),
    );
    story.textContent = activeCareer ? `${activeCareer.style}（代表技能：${activeCareer.skills.join('、')}）` : (genderOpt.story ?? profession.story);

    renderCareers();
    renderBasicSkills();

    submit.textContent = activeCareer ? `创建角色（${activeCareer.name}）` : `创建角色（${profession.name}）`;
    status.classList.toggle('is-hidden', Boolean(combatId));
    status.textContent = combatId ? '\u00A0' : '该职业暂无开放转职试玩。';
    trial.disabled = !combatId;
    trial.textContent = trialCareer ? `试玩${trialCareer.name}` : '试玩转职';
    classButtons.forEach((option) => option.setAttribute('aria-pressed', String(option.dataset.profession === profession.id)));
    if (automaticName && generateName) input.value = pickRandomCharacterName(profession.id, input.value);
    clearError();
  }

  input.addEventListener('input', () => {
    automaticName = false;
    clearError();
  });
  random.addEventListener('click', () => {
    automaticName = true;
    input.value = pickRandomCharacterName(profession.id, input.value);
    clearError();
  });
  trial.addEventListener('click', () => {
    const defaultCareer = defaultCareerForCurrent();
    if (!defaultCareer?.combatId) return;
    options.onTrial(defaultCareer.combatId, {
      profession: profession.id,
      gender,
      career: defaultCareer.id,
      name: input.value,
    });
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = input.value.trim().normalize('NFKC');
    const chosenId: CharacterId = selectedCareerId ?? profession.id;
    const error = /^[\p{L}\p{N}_]{1,8}$/u.test(name)
      ? options.onConfirm({ characterId: chosenId, gender, name })
      : '请输入 1–8 个字的有效角色名。';
    if (error) {
      message.textContent = error;
      message.classList.add('is-error');
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
  });
  back.addEventListener('click', options.onBack);
  const onPanelPointerDown = (event: Event): void => {
    if (selectedSkillIndex === null) return;
    if (event.target instanceof Node && !skillsCard.contains(event.target)) {
      selectedSkillIndex = null;
      renderSkillPopover();
    }
  };
  panel.addEventListener('pointerdown', onPanelPointerDown);
  mount.addCleanup(() => panel.removeEventListener('pointerdown', onPanelPointerDown));

  mount.addKeyHandler((event) => {
    if (event.isComposing) return;
    if (isEscapeKey(event)) {
      event.preventDefault();
      if (selectedSkillIndex !== null) {
        selectedSkillIndex = null;
        renderSkillPopover();
        return;
      }
      options.onBack();
      return;
    }
    if (!(event.target instanceof HTMLButtonElement)) return;
    const group = classes.contains(event.target) ? classButtons : [];
    if (!group.length || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code)) return;
    event.preventDefault();
    const offset = event.code === 'ArrowLeft' || event.code === 'ArrowUp' ? -1 : 1;
    const next = group[(group.indexOf(event.target) + offset + group.length) % group.length]!;
    next.focus();
    next.click();
  });

  sync();
  const initial = classButtons.find((option) => option.dataset.profession === profession.id);
  initial?.focus({ preventScroll: true });
  return { dispose: mount.dispose };
}
