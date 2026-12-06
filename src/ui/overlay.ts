/**
 * 战斗 HUD（DOM 覆盖层）。
 *
 * 只占边角与底边：左上角色 / HP / MP，右上调试读数（可关），底部中间技能槽（冷却遮罩），左下按键提示。
 * 表现层节流到 ~10Hz 调用 update()，HUD 不持有游戏状态。
 */

import { el } from './dom';

export interface HudSkill {
  /** 按键名，如 X / Z */
  key: string;
  name: string;
  cooldownTicks: number;
  cooldownMaxTicks: number;
  /** MP 够不够 */
  affordable: boolean;
}

export interface HudSnapshot {
  name: string;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  x: number;
  y: number;
  z: number;
  onGround: boolean;
  fps: number;
  tick: number;
  skills: readonly HudSkill[];
  /** 读数第三行（顿帧次数 / 上次伤害等） */
  extraLine?: string;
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
  { keys: ['X'], label: '普攻' },
  { keys: ['Esc'], label: '菜单' },
];

interface SlotElements {
  root: HTMLElement;
  key: HTMLElement;
  cd: HTMLElement;
  name: HTMLElement;
}

export function createHud(root: HTMLElement, options: HudOptions): Hud {
  const wrap = el('div', 'hud');

  // —— 左上：角色 / HP / MP ——
  const plate = el('div', 'plate hud-plate');
  const name = el('div', 'hud-name', '');
  const hpBar = el('div', 'hp-bar');
  const hpFill = el('div', 'hp-fill');
  const hpText = el('div', 'hp-text', '');
  const mpBar = el('div', 'mp-bar');
  const mpFill = el('div', 'mp-fill');
  hpBar.appendChild(hpFill);
  mpBar.appendChild(mpFill);
  plate.append(name, hpBar, hpText, mpBar);

  // —— 右上：调试读数 ——
  const readout = options.showReadout ? el('div', 'plate hud-readout', '') : null;

  // —— 左下：按键提示 ——
  const hint = el('div', 'plate hud-hint');
  for (const item of options.hints ?? DEFAULT_HINTS) {
    const span = el('span');
    for (const key of item.keys) span.appendChild(el('kbd', '', key));
    span.appendChild(el('span', '', item.label));
    hint.appendChild(span);
  }

  // —— 底部中间：技能槽 ——
  const skillbar = el('div', 'skillbar');
  const slots: SlotElements[] = [];
  for (let i = 0; i < 7; i++) {
    const slot = el('div', 'slot');
    const key = el('span', 'key', '');
    const skillName = el('span', 'name', '');
    const cd = el('span', 'cd', '');
    slot.append(key, skillName, cd);
    skillbar.appendChild(slot);
    slots.push({ root: slot, key, cd, name: skillName });
  }

  wrap.append(plate);
  if (readout) wrap.appendChild(readout);
  wrap.appendChild(skillbar);
  wrap.appendChild(hint);
  root.appendChild(wrap);

  return {
    update(snapshot: HudSnapshot): void {
      name.textContent = snapshot.name;
      const hpRatio = snapshot.maxHp > 0 ? Math.max(0, Math.min(1, snapshot.hp / snapshot.maxHp)) : 0;
      hpFill.style.width = `${(hpRatio * 100).toFixed(1)}%`;
      hpText.textContent = `${Math.round(snapshot.hp).toLocaleString('en-US')} / ${Math.round(snapshot.maxHp).toLocaleString('en-US')}`;
      const mpRatio = snapshot.maxMp > 0 ? Math.max(0, Math.min(1, snapshot.mp / snapshot.maxMp)) : 0;
      mpFill.style.width = `${(mpRatio * 100).toFixed(1)}%`;
      if (readout) {
        const extra = snapshot.extraLine ? `\n${snapshot.extraLine}` : '';
        readout.textContent = `x ${Math.round(snapshot.x)}  y ${Math.round(snapshot.y)}  z ${Math.round(snapshot.z)}  ${snapshot.onGround ? '地面' : '空中'}\ntick ${snapshot.tick}  fps ${Math.round(snapshot.fps)}  mp ${Math.round(snapshot.mp)}${extra}`;
      }
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        const skill = snapshot.skills[i];
        if (!slot || !skill) continue;
        slot.key.textContent = skill.key;
        slot.name.textContent = skill.name;
        const cooling = skill.cooldownTicks > 0;
        slot.root.classList.toggle('cooling', cooling);
        slot.root.classList.toggle('no-mp', !skill.affordable && !cooling);
        if (cooling) slot.cd.textContent = (skill.cooldownTicks / 60).toFixed(skill.cooldownTicks > 600 ? 0 : 1);
      }
    },
    destroy(): void {
      wrap.remove();
    },
  };
}
