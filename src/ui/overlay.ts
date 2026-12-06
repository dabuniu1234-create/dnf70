/**
 * 战斗 HUD（DOM 覆盖层）。
 *
 * 只占边角与底边：左上角色 / HP / MP / 疲劳 / buff 图标，顶部中央关卡名 / 目标 / Boss 血条，
 * 右上暂停按钮 / 小地图 / 调试读数（可关），右侧中部连击数，底部中间技能槽（冷却遮罩），左下按键提示。
 * 表现层节流到 ~10Hz 调用 update()，HUD 不持有游戏状态：所有名称 / 数值都来自快照。
 */

import { button, el } from './dom';
import { actionHint, actionKeys, mergedHint } from './keys';

export interface HudSkill {
  /** 按键名，如 X / Z */
  key: string;
  name: string;
  cooldownTicks: number;
  cooldownMaxTicks: number;
  /** MP 够不够 */
  affordable: boolean;
}

export interface HudBuff {
  id: string;
  name: string;
  remainingTicks: number;
  /** <= 0 表示永久 */
  durationTicks: number;
  stacks: number;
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
  /** 顶部中央：关卡名 / 副标题 / 当前目标 */
  stage?: { name: string; subtitle: string; objective: string };
  /** 疲劳（一期只显示不拦截） */
  fatigue?: { value: number; max: number };
  buffs?: readonly HudBuff[];
  /** 连击数：idleTicks ≥ windowTicks 即视为连击结束 */
  combo?: { count: number; idleTicks: number; windowTicks: number };
  boss?: { name: string; hp: number; maxHp: number };
  /** 小地图：每个房间的状态与当前房间下标 */
  map?: { rooms: readonly ('done' | 'current' | 'next')[]; index: number };
}

export interface HudOptions {
  showReadout: boolean;
  hints?: readonly { keys: readonly string[]; label: string }[];
  /** 暂停按钮（触屏没有 Esc，必须有可点的入口） */
  onPause?: () => void;
}

export interface Hud {
  update(snapshot: HudSnapshot): void;
  destroy(): void;
}

export const DEFAULT_HINTS: readonly { keys: readonly string[]; label: string }[] = [
  mergedHint(['left', 'right'], '横移'),
  mergedHint(['up', 'down'], '纵深'),
  actionHint('jump', '跳跃'),
  actionHint('attack', '普攻'),
  actionHint('pause', '暂停'),
];

interface SlotElements {
  root: HTMLElement;
  key: HTMLElement;
  cd: HTMLElement;
  name: HTMLElement;
}

interface BuffElements {
  root: HTMLElement;
  abbr: HTMLElement;
  time: HTMLElement;
  stacks: HTMLElement;
  boundId: string | null;
}

const PAUSE_KEYS = actionKeys('pause');
const PAUSE_LABEL = PAUSE_KEYS[0] ?? 'Esc';

export function createHud(root: HTMLElement, options: HudOptions): Hud {
  const wrap = el('div', 'hud');

  // —— 左侧：角色 / HP / MP / 疲劳 + buff 图标 ——
  const left = el('div', 'hud-left');
  const plate = el('div', 'plate hud-plate');
  const nameRow = el('div', 'hud-name-row');
  const name = el('div', 'hud-name', '');
  nameRow.append(name);
  const hpBar = el('div', 'hp-bar');
  const hpFill = el('div', 'hp-fill');
  const hpText = el('div', 'hp-text', '');
  const mpBar = el('div', 'mp-bar');
  const mpFill = el('div', 'mp-fill');
  const fatigueRow = el('div', 'fatigue-row is-hidden');
  const fatigueLabel = el('span', 'fatigue-label', '疲劳');
  const fatigueBar = el('div', 'fatigue-bar');
  const fatigueFill = el('div', 'fatigue-fill');
  const fatigueText = el('span', 'fatigue-text', '');
  fatigueBar.appendChild(fatigueFill);
  fatigueRow.append(fatigueLabel, fatigueBar, fatigueText);
  hpBar.appendChild(hpFill);
  mpBar.appendChild(mpFill);
  plate.append(nameRow, hpBar, hpText, mpBar, fatigueRow);
  const buffs = el('div', 'hud-buffs');
  left.append(plate, buffs);

  // —— 顶部中央：关卡 / 目标 / Boss ——
  const stage = el('div', 'hud-stage is-hidden');
  const stageName = el('div', 'hud-stage-name', '');
  const stageSub = el('div', 'hud-stage-sub', '');
  const stageObjective = el('div', 'hud-stage-objective', '');
  const boss = el('div', 'hud-boss is-hidden');
  const bossName = el('div', 'hud-boss-name', '');
  const bossBar = el('div', 'boss-bar');
  const bossFill = el('div', 'boss-fill');
  bossBar.appendChild(bossFill);
  boss.append(bossName, bossBar);
  stage.append(stageName, stageSub, stageObjective, boss);

  // —— 右侧：暂停按钮 / 小地图 / 调试读数 ——
  const right = el('div', 'hud-right');
  const pauseBtn = button('II', 'hud-pause');
  pauseBtn.title = `暂停（${PAUSE_LABEL}）`;
  pauseBtn.setAttribute('aria-label', '暂停');
  const map = el('div', 'plate hud-map is-hidden');
  const mapTitle = el('div', 'hud-map-title', '');
  const mapRooms = el('div', 'hud-map-rooms');
  map.append(mapTitle, mapRooms);
  const readout = options.showReadout ? el('div', 'plate hud-readout', '') : null;
  if (options.onPause) right.appendChild(pauseBtn);
  right.appendChild(map);
  if (readout) right.appendChild(readout);

  // —— 右侧中部：连击数 ——
  const combo = el('div', 'hud-combo is-hidden');
  const comboCount = el('div', 'hud-combo-count', '');
  const comboLabel = el('div', 'hud-combo-label', 'COMBO');
  combo.append(comboCount, comboLabel);

  // —— 左下：按键提示 ——
  const hint = el('div', 'plate hud-hint');
  for (const item of options.hints ?? DEFAULT_HINTS) {
    const span = el('span');
    for (const key of item.keys) span.appendChild(el('kbd', undefined, key));
    span.appendChild(el('span', undefined, item.label));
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

  wrap.append(left, stage, right, combo);
  wrap.appendChild(skillbar);
  wrap.appendChild(hint);
  root.appendChild(wrap);

  const onPause = options.onPause;
  if (onPause) pauseBtn.addEventListener('click', onPause);

  // 小地图 / buff 的 DOM 复用：数量变化时才重建
  let mapRoomNodes: HTMLElement[] = [];
  const buffNodes: BuffElements[] = [];
  let lastCombo = 0;

  return {
    update(snapshot: HudSnapshot): void {
      name.textContent = snapshot.name;
      const hpRatio = snapshot.maxHp > 0 ? Math.max(0, Math.min(1, snapshot.hp / snapshot.maxHp)) : 0;
      hpFill.style.width = `${(hpRatio * 100).toFixed(1)}%`;
      hpText.textContent = `${Math.round(snapshot.hp).toLocaleString('en-US')} / ${Math.round(snapshot.maxHp).toLocaleString('en-US')}`;
      const mpRatio = snapshot.maxMp > 0 ? Math.max(0, Math.min(1, snapshot.mp / snapshot.maxMp)) : 0;
      mpFill.style.width = `${(mpRatio * 100).toFixed(1)}%`;

      // 疲劳
      if (snapshot.fatigue) {
        fatigueRow.classList.remove('is-hidden');
        const ratio = snapshot.fatigue.max > 0 ? Math.max(0, Math.min(1, snapshot.fatigue.value / snapshot.fatigue.max)) : 0;
        fatigueFill.style.width = `${(ratio * 100).toFixed(1)}%`;
        fatigueFill.classList.toggle('is-low', ratio <= 0.2);
        fatigueText.textContent = `${Math.round(snapshot.fatigue.value)} / ${Math.round(snapshot.fatigue.max)}`;
      } else {
        fatigueRow.classList.add('is-hidden');
      }

      // buff 图标
      const buffList = snapshot.buffs ?? [];
      while (buffNodes.length > buffList.length) buffNodes.pop()?.root.remove();
      buffList.forEach((buff, index) => {
        let node = buffNodes[index];
        if (!node) {
          const root = el('div', 'buff');
          const abbr = el('div', 'buff-abbr', '');
          const time = el('div', 'buff-time', '');
          const stacks = el('div', 'buff-stacks', '');
          root.append(abbr, time, stacks);
          buffs.appendChild(root);
          node = { root, abbr, time, stacks, boundId: null };
          buffNodes.push(node);
        }
        if (node.boundId !== buff.id) {
          node.boundId = buff.id;
          node.abbr.textContent = buff.name.slice(0, 1);
          node.root.title = buff.name;
          node.root.dataset.buffId = buff.id;
        }
        node.root.classList.toggle('is-permanent', buff.durationTicks <= 0);
        node.root.classList.toggle('is-ending', buff.durationTicks > 0 && buff.remainingTicks <= 180);
        node.time.textContent = buff.durationTicks <= 0 ? '' : formatSeconds(buff.remainingTicks);
        node.stacks.textContent = buff.stacks > 1 ? `×${buff.stacks}` : '';
      });

      // 关卡 / 目标 / Boss
      if (snapshot.stage) {
        stage.classList.remove('is-hidden');
        stageName.textContent = snapshot.stage.name;
        stageSub.textContent = snapshot.stage.subtitle;
        stageObjective.textContent = snapshot.stage.objective;
      } else {
        stage.classList.add('is-hidden');
      }
      if (snapshot.boss) {
        boss.classList.remove('is-hidden');
        bossName.textContent = snapshot.boss.name;
        const ratio = snapshot.boss.maxHp > 0 ? Math.max(0, Math.min(1, snapshot.boss.hp / snapshot.boss.maxHp)) : 0;
        bossFill.style.width = `${(ratio * 100).toFixed(1)}%`;
      } else {
        boss.classList.add('is-hidden');
      }

      // 小地图
      if (snapshot.map && snapshot.map.rooms.length > 0) {
        map.classList.remove('is-hidden');
        const rooms = snapshot.map.rooms;
        if (mapRoomNodes.length !== rooms.length) {
          mapRooms.replaceChildren();
          mapRoomNodes = rooms.map(() => {
            const room = el('span', 'map-room');
            mapRooms.appendChild(room);
            return room;
          });
        }
        const index = Math.max(0, Math.min(rooms.length - 1, snapshot.map.index));
        rooms.forEach((state, i) => {
          const node = mapRoomNodes[i];
          if (!node) return;
          node.className = `map-room is-${state}${i === index ? ' is-here' : ''}`;
        });
        mapTitle.textContent = `${index + 1} / ${rooms.length}`;
      } else {
        map.classList.add('is-hidden');
      }

      // 连击
      const comboData = snapshot.combo;
      const comboOn = !!comboData && comboData.count >= 2 && comboData.idleTicks < comboData.windowTicks;
      combo.classList.toggle('is-hidden', !comboOn);
      if (comboOn && comboData) {
        comboCount.textContent = String(comboData.count);
        if (comboData.count !== lastCombo) {
          combo.classList.remove('pop');
          // 强制重启动画
          void combo.offsetWidth;
          combo.classList.add('pop');
        }
      }
      lastCombo = comboOn && comboData ? comboData.count : 0;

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

function formatSeconds(ticks: number): string {
  const seconds = Math.max(0, Math.ceil(ticks / 60));
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    return `${minutes}:${(seconds % 60).toString().padStart(2, '0')}`;
  }
  return `${seconds}s`;
}
