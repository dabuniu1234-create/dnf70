/**
 * 战斗 HUD（DOM 覆盖层）。
 *
 * 只占边角：左上角色 / 血条，右上调试读数（可关），左下按键提示。
 * 表现层每帧（节流到 ~10Hz）调用 update()，HUD 不持有游戏状态。
 */

import { el } from './dom';

export interface HudSnapshot {
  name: string;
  hp: number;
  maxHp: number;
  x: number;
  y: number;
  z: number;
  onGround: boolean;
  fps: number;
  tick: number;
}

export interface HudOptions {
  showReadout: boolean;
  hints?: readonly { keys: readonly string[]; label: string }[];
}

export interface Hud {
  update(snapshot: HudSnapshot): void;
  destroy(): void;
}

export const DEFAULT_HINTS: readonly { keys: readonly string[]; label: string }[] = [
  { keys: ['←', '→'], label: '横移' },
  { keys: ['↑', '↓'], label: '纵深' },
  { keys: ['C'], label: '跳跃' },
  { keys: ['X'], label: '攻击' },
  { keys: ['Esc'], label: '菜单' },
];

export function createHud(root: HTMLElement, options: HudOptions): Hud {
  const wrap = el('div', 'hud');

  const plate = el('div', 'plate hud-plate');
  const name = el('div', 'hud-name', '');
  const bar = el('div', 'hp-bar');
  const fill = el('div', 'hp-fill');
  const hpText = el('div', 'hp-text', '');
  bar.appendChild(fill);
  plate.append(name, bar, hpText);

  let readout: HTMLElement | null = null;
  if (options.showReadout) readout = el('div', 'plate hud-readout', '');

  const hint = el('div', 'plate hud-hint');
  for (const item of options.hints ?? DEFAULT_HINTS) {
    const span = el('span');
    for (const key of item.keys) span.appendChild(el('kbd', '', key));
    span.appendChild(el('span', '', item.label));
    hint.appendChild(span);
  }

  wrap.append(plate);
  if (readout) wrap.appendChild(readout);
  wrap.appendChild(hint);
  root.appendChild(wrap);

  return {
    update(snapshot: HudSnapshot): void {
      name.textContent = snapshot.name;
      const ratio = snapshot.maxHp > 0 ? Math.max(0, Math.min(1, snapshot.hp / snapshot.maxHp)) : 0;
      fill.style.width = `${(ratio * 100).toFixed(1)}%`;
      hpText.textContent = `${Math.round(snapshot.hp)} / ${Math.round(snapshot.maxHp)}`;
      if (readout) {
        readout.textContent = `x ${Math.round(snapshot.x)}  y ${Math.round(snapshot.y)}  z ${Math.round(snapshot.z)}  ${snapshot.onGround ? '地面' : '空中'}\ntick ${snapshot.tick}  fps ${Math.round(snapshot.fps)}`;
      }
    },
    destroy(): void {
      wrap.remove();
    },
  };
}
