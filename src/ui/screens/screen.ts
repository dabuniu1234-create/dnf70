/**
 * 流程页面（标题 / 选角 / 城镇 / 暂停 / 结算）的公共骨架。
 *
 * - `.screen`：铺满 #ui-root 的容器，pointer-events: none，只让面板接收点击；
 * - `.screen-panel`：深色玻璃卡片（plate），限宽 `calc(100vw - 24px)`、限高，内容多时内部滚动，绝不横向溢出；
 * - 入场动效：子元素按 `--i` 错落延迟（prefers-reduced-motion 时关闭）。
 */

import { el, onKeydown } from '../dom';

export interface ScreenHandle {
  dispose(): void;
}

export interface ScreenMount {
  wrap: HTMLElement;
  panel: HTMLElement;
  /** 面板挂载后调用：给直接子元素编上入场序号 */
  stagger(): void;
  /** 登记清理函数（dispose 时统一执行） */
  addCleanup(cleanup: () => void): void;
  /** 监听 window keydown（捕获阶段），返回取消函数 */
  addKeyHandler(handler: (event: KeyboardEvent) => void): void;
  dispose(): void;
}

export interface ScreenOptions {
  /** 容器附加类名（如 is-modal 盖一层暗色遮罩） */
  className?: string;
  /** 面板附加类名 */
  panelClassName?: string;
  /** 挂载点（默认 #ui-root 下的 .flow-root） */
  parent: HTMLElement;
}

export function mountScreen(options: ScreenOptions): ScreenMount {
  const cleanups: (() => void)[] = [];
  const wrap = el('div', `screen${options.className ? ` ${options.className}` : ''}`);
  const panel = el('div', `plate screen-panel${options.panelClassName ? ` ${options.panelClassName}` : ''}`);
  wrap.appendChild(panel);
  options.parent.appendChild(wrap);

  return {
    wrap,
    panel,
    stagger(): void {
      Array.from(panel.children).forEach((child, index) => {
        (child as HTMLElement).style.setProperty('--i', String(index));
      });
    },
    addCleanup(cleanup) {
      cleanups.push(cleanup);
    },
    addKeyHandler(handler) {
      cleanups.push(onKeydown(handler));
    },
    dispose(): void {
      for (const cleanup of cleanups.splice(0)) cleanup();
      wrap.remove();
    },
  };
}

/** 「键 + 说明」行（页面用） */
export function keyHintRow(keys: readonly string[], label: string): HTMLElement {
  const row = el('span', 'key-hint');
  keys.forEach((key, index) => {
    if (index > 0) row.appendChild(document.createTextNode(' / '));
    row.appendChild(el('kbd', undefined, key));
  });
  row.appendChild(el('span', undefined, label));
  return row;
}

/** 横排按钮组 */
export function buttonRow(...buttons: HTMLElement[]): HTMLElement {
  const row = el('div', 'btn-row');
  row.append(...buttons);
  return row;
}

/** 统一右上角悬浮圆圈叉叉关闭按钮 */
export function createCloseCircleButton(onClose: () => void): HTMLButtonElement {
  const btn = el('button', 'character-close-btn') as HTMLButtonElement;
  btn.type = 'button';
  btn.setAttribute('aria-label', '关闭');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 14 14');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M3 3l8 8M11 3l-8 8');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.9');
  path.setAttribute('stroke-linecap', 'round');
  svg.appendChild(path);
  btn.appendChild(svg);
  btn.addEventListener('click', onClose);
  return btn;
}
