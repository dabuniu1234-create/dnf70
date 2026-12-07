/**
 * 标题 / 主菜单（版本 B · 暮色道场居中剧场版）：
 * - 去掉居中遮挡画面大黑盒，采用顶部对称剑翼标题区 + 中段全透明舞台聚焦暗夜孤影 + 底部胶囊主按钮；
 * - Enter / Space / 点击「踏入阿拉德」（[data-action="start"]）→ 选角。
 */

import { button, el, isConfirmKey } from '../dom';
import { mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

export interface TitleScreenOptions extends ScreenOptions {
  title: string;
  onStart: () => void;
}

export function showTitleScreen(options: TitleScreenOptions): ScreenHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-title' });
  const { wrap } = mount;
  // 移除居中遮挡大黑盒，改为剧场上下分层布局
  mount.panel.remove();

  const spotlight = el('div', 'title-spotlight');
  const stage = el('div', 'title-stage');

  // —— 顶部剧场标题区（剑菱装饰 + 70级版金属徽章） ——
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

  // —— 底部居中主按钮区 ——
  const bottom = el('footer', 'title-bottom');
  const ctaRow = el('div', 'title-cta-row');

  const start = button('', 'btn-title-primary');
  start.setAttribute('data-action', 'start');
  start.append(el('span', undefined, '踏入阿拉德'), el('kbd', 'title-kbd', 'ENTER'));

  ctaRow.appendChild(start);
  bottom.appendChild(ctaRow);

  stage.append(top, bottom);
  wrap.append(spotlight, stage);

  [top, bottom].forEach((node, index) => node.style.setProperty('--i', String(index)));

  let done = false;
  const startGame = (): void => {
    if (done) return;
    done = true;
    mount.dispose();
    options.onStart();
  };

  start.addEventListener('click', startGame);
  mount.addKeyHandler((event) => {
    if (isConfirmKey(event)) {
      event.preventDefault();
      startGame();
    }
  });

  return {
    dispose(): void {
      mount.dispose();
    },
  };
}
