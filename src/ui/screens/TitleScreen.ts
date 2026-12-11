import { button, el, isConfirmKey } from '../dom';
import { mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

export type TitleAction = 'start' | 'settings';

export interface TitleScreenOptions extends ScreenOptions {
  title: string;
  initialFocus: TitleAction;
  onStart: () => void;
  onSettings: () => void;
}

export function showTitleScreen(options: TitleScreenOptions): ScreenHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-title' });
  const { wrap } = mount;
  mount.panel.remove();

  const spotlight = el('div', 'title-spotlight');
  const stage = el('div', 'title-stage');

  const top = el('header', 'title-top');
  const banner = el('div', 'title-banner');

  const topOrnament = el('div', 'title-ornament title-ornament-top');
  topOrnament.setAttribute('aria-hidden', 'true');
  topOrnament.append(
    el('span', 'title-rule-line'),
    el('span', 'title-gem is-small'),
    el('span', 'title-gem is-core'),
    el('span', 'title-gem is-small'),
    el('span', 'title-rule-line is-right'),
  );

  const heroRow = el('div', 'title-hero-row');

  const leftWing = el('span', 'title-wing is-left');
  leftWing.setAttribute('aria-hidden', 'true');
  leftWing.append(el('span', 'title-wing-blade'), el('span', 'title-gem is-wing'));

  const heading = el('h1', 'title-hero-name');
  const parts = options.title.trim().split(/\s+/);
  if (parts.length >= 2) {
    const badgeText = parts.pop()!;
    heading.append(
      el('span', 'title-hero-main', parts.join(' ')),
      document.createTextNode(' '),
      el('span', 'title-hero-badge', badgeText),
    );
  } else {
    heading.appendChild(el('span', 'title-hero-main', options.title));
  }

  const rightWing = el('span', 'title-wing is-right');
  rightWing.setAttribute('aria-hidden', 'true');
  rightWing.append(el('span', 'title-gem is-wing'), el('span', 'title-wing-blade'));

  heroRow.append(leftWing, heading, rightWing);

  const bottomOrnament = el('div', 'title-ornament title-ornament-bottom');
  bottomOrnament.setAttribute('aria-hidden', 'true');
  bottomOrnament.append(
    el('span', 'title-rule-line is-cyan'),
    el('span', 'title-gem is-cyan'),
    el('span', 'title-rule-line is-cyan is-right'),
  );

  banner.append(topOrnament, heroRow, bottomOrnament);
  top.appendChild(banner);

  const bottom = el('nav', 'title-bottom');
  bottom.setAttribute('aria-label', '主菜单');
  const preview = new URLSearchParams(window.location.search).get('title-menu');
  bottom.dataset.skin = preview === 'brass' || preview === 'portal' ? preview : 'lacquer';

  const highlight = el('span', 'title-menu-highlight');
  highlight.setAttribute('aria-hidden', 'true');
  const start = button('开始游戏', 'title-menu-button');
  start.dataset.action = 'start';
  const settings = button('设置', 'title-menu-button');
  settings.dataset.action = 'title-settings';
  bottom.append(highlight, start, settings);

  stage.append(top, bottom);
  wrap.append(spotlight, stage);

  [top, bottom].forEach((node, index) => node.style.setProperty('--i', String(index)));

  let done = false;
  const startGame = (): void => {
    if (done) return;
    done = true;
    start.disabled = true;
    settings.disabled = true;
    options.onStart();
  };

  start.addEventListener('click', startGame);
  settings.addEventListener('click', options.onSettings);

  const actions = { start, settings };
  let focused = options.initialFocus;
  bottom.dataset.focus = focused;
  for (const action of ['start', 'settings'] as const) {
    actions[action].addEventListener('focus', () => {
      focused = action;
      bottom.dataset.focus = action;
    });
  }
  actions[focused].focus({ preventScroll: true });

  mount.addKeyHandler((event) => {
    if (done) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      if (!event.repeat) actions[focused === 'start' ? 'settings' : 'start'].focus({ preventScroll: true });
    } else if (isConfirmKey(event)) {
      event.preventDefault();
      if (!event.repeat) actions[focused].click();
    }
  });

  return {
    dispose(): void {
      mount.dispose();
    },
  };
}
