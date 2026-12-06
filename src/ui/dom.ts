/** DOM 覆盖层的小工具。只有 src/ui 允许直接碰 DOM。 */

export function getUiRoot(): HTMLElement {
  const root = document.getElementById('ui-root');
  if (!root) throw new Error('index.html 缺少 #ui-root');
  return root;
}

export function getGameRoot(): HTMLElement {
  const root = document.getElementById('game-root');
  if (!root) throw new Error('index.html 缺少 #game-root');
  return root;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 统一按钮：type=button（避免在表单里触发提交），类名默认 btn */
export function button(label: string, className = 'btn'): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  return node;
}

/** 键帽 */
export function kbd(key: string): HTMLElement {
  return el('kbd', undefined, key);
}

/** 「键 + 说明」行 */
export function keyHint(keys: readonly string[], label: string): HTMLElement {
  const span = el('span', 'key-hint');
  keys.forEach((key, index) => {
    if (index > 0) span.appendChild(document.createTextNode(' / '));
    span.appendChild(kbd(key));
  });
  span.appendChild(el('span', '', label));
  return span;
}

/** 清空子节点 */
export function clear(node: HTMLElement): void {
  node.replaceChildren();
}

/**
 * 监听 window keydown（捕获阶段），返回取消函数。
 * 弹层打开期间用它接管 Enter / Esc / 方向键；Phaser 场景暂停后收不到键盘事件，不会串键。
 */
export function onKeydown(handler: (event: KeyboardEvent) => void): () => void {
  window.addEventListener('keydown', handler, true);
  return () => window.removeEventListener('keydown', handler, true);
}

export function isConfirmKey(event: KeyboardEvent): boolean {
  return event.code === 'Enter' || event.code === 'NumpadEnter' || event.code === 'Space';
}

export function isEscapeKey(event: KeyboardEvent): boolean {
  return event.code === 'Escape';
}

/** 启动失败时显示可读错误（iframe 里看不到控制台，这个很重要） */
export function showFatal(root: HTMLElement, error: unknown): void {
  const wrap = el('div', 'fatal');
  const panel = el('div', 'plate fatal-panel');
  const title = el('div', '', '游戏启动失败');
  const body = el('div', '', error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error));
  panel.append(title, body);
  wrap.appendChild(panel);
  root.replaceChildren(wrap);
}
