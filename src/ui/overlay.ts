/**
 * 战斗 HUD（DOM 覆盖层）。
 *
 * 只占边角与底边：左上角色 / HP / MP / 疲劳 / buff 图标，顶部中央关卡名 / 目标 / Boss 血条，
 * 右上暂停按钮 / 小地图 / 调试读数（可关），右侧中部连击数，底部中间技能槽（冷却遮罩），左下按键提示。
 * 表现层节流到 ~10Hz 调用 update()，HUD 不持有游戏状态：所有名称 / 数值都来自快照。
 *
 * 技能槽按 sim 的 SLOT_COUNT 画满（普攻 X + 快捷栏 1 + 快捷栏 2 + 指令 Z，两行各 7 格），
 * 槽位角标 / 按键提示 / 暂停键都从 snapshot.keybinds（当前角色键位表）算，改键后下一次刷新即生效。
 */

import { POTION_ICONS } from '../data/icons';
import { DEFAULT_KEYMAP } from '../sim/input';
import type { Keybinds } from '../sim/keybinds';
import { SLOT_COUNT } from '../sim/combat/skills';
import { button, el } from './dom';
import { actionKey, battleHints, slotKeyLabel, type KeyHint } from './keys';

export interface HudSkill {
  name: string;
  icon?: string;
  /** 这个槽里是否放了技能（false = 空槽：角标照常显示键位，格子变淡） */
  assigned?: boolean;
  cooldownTicks: number;
  cooldownMaxTicks: number;
  /** MP 够不够 */
  affordable: boolean;
  /** 二段待激活高亮（如万剑归宗一段开启后，图标保持亮色并呼吸发光提示可随时按二段） */
  activeReady?: boolean;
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
  /** 顶部中央目标下方的一行角色说明（剑魂训练场：技能页 / 武器）；缺省隐藏 */
  loadoutLine?: string;
  /** 追加在左下按键提示之后的角色专属提示（切页 / 换武器 / 受身）；HUD 只在引用变化时重画 */
  extraHints?: readonly KeyHint[];
  /** 疲劳（一期只显示不拦截） */
  fatigue?: { value: number; max: number };
  buffs?: readonly HudBuff[];
  /** 连击数：idleTicks ≥ windowTicks 即视为连击结束 */
  combo?: { count: number; idleTicks: number; windowTicks: number };
  boss?: { name: string; hp: number; maxHp: number };
  /** 小地图：每个房间的状态与当前房间下标 */
  map?: { rooms: readonly ('done' | 'current' | 'next')[]; index: number };
  /** 消耗品快捷栏（1 红药 / 2 蓝药） */
  potions?: { hp: number; mp: number };
  /**
   * 当前角色键位表（技能槽角标 / 按键提示 / 暂停键都从这里算）；缺省 DEFAULT_KEYMAP。
   * HUD 只在对象引用变化时重画这些文字，所以调用方请传稳定引用（flow.keybindsFor 已缓存）。
   */
  keybinds?: Keybinds;
}

export interface HudOptions {
  showReadout: boolean;
  /** 暂停按钮（触屏没有 Esc，必须有可点的入口） */
  onPause?: () => void;
}

export interface Hud {
  update(snapshot: HudSnapshot): void;
  destroy(): void;
}

interface SlotElements {
  root: HTMLElement;
  icon: HTMLImageElement;
  key: HTMLElement;
  cd: HTMLElement;
  name: HTMLElement;
  lastIcon: string;
}

interface BuffElements {
  root: HTMLElement;
  abbr: HTMLElement;
  time: HTMLElement;
  stacks: HTMLElement;
  boundId: string | null;
}

/** 槽位分组：角标颜色 / 分隔用（0 普攻 · 1–6 快捷栏 1 · 7–12 快捷栏 2 · 13 指令） */
function slotGroupClass(index: number): string {
  if (index === 0) return 'slot-attack';
  if (index === SLOT_COUNT - 1) return 'slot-command';
  if (index === 1) return 'slot-bar1 is-bar-start';
  if (index === 7) return 'slot-bar2 is-bar-start';
  return index < 7 ? 'slot-bar1' : 'slot-bar2';
}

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
  const loadoutLine = el('div', 'hud-loadout is-hidden', '');
  const boss = el('div', 'hud-boss is-hidden');
  const bossName = el('div', 'hud-boss-name', '');
  const bossBar = el('div', 'boss-bar');
  const bossFill = el('div', 'boss-fill');
  bossBar.appendChild(bossFill);
  boss.append(bossName, bossBar);
  stage.append(stageName, stageSub, stageObjective, loadoutLine, boss);

  // —— 右侧：暂停按钮 / 小地图 / 调试读数 ——
  const right = el('div', 'hud-right');
  const pauseBtn = button('II', 'hud-pause');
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

  // —— 左下：按键提示（文字在 applyKeybinds 里按当前键位表填） ——
  const hint = el('div', 'plate hud-hint');

  // —— 底部中间：技能槽（普攻 + 快捷栏 1 + 快捷栏 2 + 指令 = SLOT_COUNT 格；CSS 排成两行各 7 格） ——
  const skillbar = el('div', 'skillbar');
  const slots: SlotElements[] = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const slot = el('div', `slot ${slotGroupClass(i)}`);
    slot.setAttribute('data-slot', String(i));
    const icon = el('img', 'slot-icon is-hidden');
    icon.alt = '';
    icon.draggable = false;
    const key = el('span', 'key', '');
    const skillName = el('span', 'name', '');
    const cd = el('span', 'cd', '');
    slot.append(icon, key, skillName, cd);
    skillbar.appendChild(slot);
    slots.push({ root: slot, icon, key, cd, name: skillName, lastIcon: '' });
  }

  // —— 底部药水快捷栏（1 HP / 2 MP） ——
  const potions = el('div', 'potionbar');
  const makePotionSlot = (keyText: string, iconSrc: string, title: string): { root: HTMLElement; count: HTMLElement } => {
    const pSlot = el('div', 'potion-slot');
    pSlot.title = title;
    const img = el('img', 'potion-icon');
    img.src = iconSrc;
    img.alt = '';
    img.draggable = false;
    const k = el('span', 'potion-key', keyText);
    const cnt = el('span', 'potion-count', '5');
    pSlot.append(img, k, cnt);
    potions.appendChild(pSlot);
    return { root: pSlot, count: cnt };
  };
  const hpPotion = makePotionSlot('1', POTION_ICONS.hp, '生命药剂（按 1 恢复 35% HP）');
  const mpPotion = makePotionSlot('2', POTION_ICONS.mp, '魔力药剂（按 2 恢复 35% MP）');

  wrap.append(left, stage, right, combo);
  wrap.append(skillbar, potions);
  wrap.appendChild(hint);
  root.appendChild(wrap);

  const onPause = options.onPause;
  if (onPause) pauseBtn.addEventListener('click', onPause);

  // 小地图 / buff 的 DOM 复用：数量变化时才重建
  let mapRoomNodes: HTMLElement[] = [];
  const buffNodes: BuffElements[] = [];
  let lastCombo = 0;
  let shownKeybinds: Keybinds | null = null;
  let shownExtraHints: readonly KeyHint[] | undefined;

  /** 左下按键提示 = 战斗默认提示 + 角色专属提示（引用稳定时不重画） */
  const renderHints = (keybinds: Keybinds, extra: readonly KeyHint[] | undefined): void => {
    hint.replaceChildren();
    for (const item of [...battleHints(keybinds), ...(extra ?? [])]) {
      const span = el('span');
      for (const key of item.keys) span.appendChild(el('kbd', undefined, key));
      span.appendChild(el('span', undefined, item.label));
      hint.appendChild(span);
    }
  };

  /** 键位相关的文字（槽位角标 / 提示 / 暂停键）：只在键位表引用变化时重画 */
  const applyKeybinds = (keybinds: Keybinds): void => {
    shownKeybinds = keybinds;
    pauseBtn.title = `暂停（${actionKey('pause', keybinds)}）`;
    renderHints(keybinds, shownExtraHints);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot) slot.key.textContent = slotKeyLabel(keybinds, i);
    }
  };

  return {
    update(snapshot: HudSnapshot): void {
      const keybinds = snapshot.keybinds ?? DEFAULT_KEYMAP;
      if (keybinds !== shownKeybinds) applyKeybinds(keybinds);
      if (snapshot.extraHints !== shownExtraHints) {
        shownExtraHints = snapshot.extraHints;
        renderHints(keybinds, shownExtraHints);
      }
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
        node.time.textContent = buff.durationTicks <= 0 ? '∞' : formatSeconds(buff.remainingTicks);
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
      // 技能页 / 武器说明（剑魂训练场）
      if (snapshot.loadoutLine) {
        loadoutLine.classList.remove('is-hidden');
        loadoutLine.textContent = snapshot.loadoutLine;
      } else {
        loadoutLine.classList.add('is-hidden');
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
      if (snapshot.potions) {
        potions.classList.remove('is-hidden');
        hpPotion.count.textContent = String(snapshot.potions.hp);
        mpPotion.count.textContent = String(snapshot.potions.mp);
        hpPotion.root.classList.toggle('is-empty', snapshot.potions.hp <= 0);
        mpPotion.root.classList.toggle('is-empty', snapshot.potions.mp <= 0);
      } else {
        potions.classList.add('is-hidden');
      }

      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        if (!slot) continue;
        const skill = snapshot.skills[i];
        const cooldownTicks = skill?.cooldownTicks ?? 0;
        const cooling = cooldownTicks > 0;
        const iconSrc = skill?.assigned && skill.icon ? skill.icon : '';
        if (iconSrc !== slot.lastIcon) {
          slot.lastIcon = iconSrc;
          if (iconSrc) {
            slot.icon.src = iconSrc;
            slot.icon.classList.remove('is-hidden');
          } else {
            slot.icon.removeAttribute('src');
            slot.icon.classList.add('is-hidden');
          }
        }
        slot.root.classList.toggle('has-icon', !!iconSrc);
        slot.name.textContent = skill?.name ?? '—';
        slot.root.classList.toggle('cooling', cooling);
        slot.root.classList.toggle('is-active-ready', !!skill?.activeReady && !cooling);
        slot.root.classList.toggle('no-mp', !!skill && skill.assigned && !skill.affordable && !cooling);
        slot.root.classList.toggle('is-empty', !skill?.assigned);
        slot.cd.textContent = cooling ? (cooldownTicks / 60).toFixed(cooldownTicks > 600 ? 0 : 1) : '';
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
