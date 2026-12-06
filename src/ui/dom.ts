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
