/** 战斗 HUD 只读场景快照，按键与房间节点按需更新。 */
import { LEVEL_CAP } from "../sim/stats/types";
import { itemIconFor, POTION_ICONS, skillIconFor } from '../data/icons';
import type { SlayerWeaponType } from '../sim/equipment/types';
import { DEFAULT_KEYMAP } from '../sim/input';
import type { Keybinds } from '../sim/keybinds';
import { SLOT_COUNT } from '../sim/combat/skills';
import { button, el } from './dom';
import { actionKey, slotKeyLabel } from './keys';
import { placeRoom } from './room-layout';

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
  weapon?: SlayerWeaponType;
  stage: string;
  level: number;
  exp: number;
  expToNext?: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  skills: readonly HudSkill[];
  buffs?: readonly HudBuff[];
  /** 连击数：idleTicks ≥ windowTicks 即视为连击结束 */
  combo?: { count: number; idleTicks: number; windowTicks: number };
  trainingDamage?: { combo: number; total: number };
  boss?: { name: string; hp: number; maxHp: number };
  /** 小地图：每个房间的状态与当前房间下标 */
  map?: { dungeonId?: string; rooms: readonly ('done' | 'current' | 'next')[]; index: number; bossIndex?: number; x: number; y: number };
  /** 消耗品快捷栏（1 红药 / 2 蓝药） */
  potions?: { hp: number; mp: number };
  /**
   * 当前角色键位表（技能槽角标 / 暂停键都从这里算）；缺省 DEFAULT_KEYMAP。
   * HUD 只在对象引用变化时重画这些文字，所以调用方请传稳定引用（flow.keybindsFor 已缓存）。
   */
  keybinds?: Keybinds;
}

export interface HudOptions {
  onPanel: (kind: 'inventory' | 'cashShop') => void;
  onSwitchWeapon?: () => void;
  onPotion: (kind: 'hp' | 'mp') => void;
  /** 暂停按钮（触屏没有 Esc，必须有可点的入口） */
  onPause?: () => void;
}

export interface Hud {
  showPickup(item: { text: string; color: string; gold: boolean }): void;
  clearPickups(): void;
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
  icon: HTMLImageElement;
  time: HTMLElement;
  stacks: HTMLElement;
  boundId: string | null;
}

function updateVital(node: HTMLElement, label: string, value: number, max: number): void {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  node.style.setProperty('--fill', (ratio * 100).toFixed(2) + '%');
  if (node.lastElementChild) node.lastElementChild.textContent = String(Math.round(value));
  node.title = label + ' ' + node.textContent + ' / ' + Math.round(max);
}

export function createHud(root: HTMLElement, options: HudOptions): Hud {
  const wrap = el('div', 'hud');

  const stageName = button('', 'hud-stage-name');
  const buffs = el('div', 'hud-buffs');
  const dock = el('div', 'hud-dock');
  const orb = el('div', 'hud-orb');
  const glass = el('div', 'orb-glass');
  const hp = el('span', 'hp-text');
  const mp = el('span', 'mp-text');
  for (const half of [hp, mp]) half.append(el('i', 'orb-liquid'), el('b', 'orb-value'));
  glass.append(hp, mp);
  const level = el('span', 'orb-level');
  orb.append(glass, level);
  const exp = el('div', 'hud-exp');
  const expFill = el('div', 'hud-exp-fill');
  const expLabel = el('span', 'hud-exp-label');
  exp.append(expFill, expLabel);

  const boss = el('div', 'hud-boss is-hidden');
  const bossName = el('div', 'hud-boss-name', '');
  const bossBar = el('div', 'boss-bar');
  const bossFill = el('div', 'boss-fill');
  bossBar.appendChild(bossFill);
  boss.append(bossName, bossBar);

  const corner = el('div', 'hud-corner');
  const map = el('div', 'hud-map is-hidden');
  const pickups = el('div', 'hud-pickups');
  corner.append(map, pickups);
  const marker = el('i', 'map-player');
  marker.setAttribute('aria-label', '当前位置');

  // —— 右侧中部：连击数 ——
  const combo = el('div', 'hud-combo is-hidden');
  const comboCount = el('div', 'hud-combo-count', '');
  const comboLabel = el('div', 'hud-combo-label', 'COMBO');
  const damage = el('div', 'training-damage');
  const comboDamage = el('b');
  const totalDamage = el('b');
  const damageLabel = el('span', undefined, '连击伤害');
  damage.append(damageLabel, comboDamage, el('span', undefined, '累计伤害'), totalDamage);
  combo.append(comboCount, comboLabel, damage);

  // —— 底部中间：技能槽（普攻 + 快捷栏 1 + 快捷栏 2 + 指令 = SLOT_COUNT 格；CSS 排成两行各 7 格） ——
  const skillbar = el('div', 'skillbar');
  const slots: SlotElements[] = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const slot = el('div', 'slot');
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
  const makePotionSlot = (kind: 'hp' | 'mp', keyText: string, iconSrc: string, title: string): { root: HTMLElement; count: HTMLElement } => {
    const pSlot = button('', 'potion-slot');
    pSlot.addEventListener('click', () => options.onPotion(kind));
    pSlot.setAttribute('aria-label', title);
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
  const hpPotion = makePotionSlot('hp', '1', POTION_ICONS.hp, '生命药剂（按 1 恢复 35% HP）');
  const mpPotion = makePotionSlot('mp', '2', POTION_ICONS.mp, '魔力药剂（按 2 恢复 35% MP）');
  for (let i = 2; i < 6; i++) potions.append(el('span', 'potion-slot is-empty'));

  const shortcuts = el('div', 'hud-shortcuts');
  const menus = el('div', 'hud-menus');
  function shortcut(parent: HTMLElement, label: string, src: string, activate?: () => void) {
    const node = button('', 'hud-shortcut');
    node.title = label;
    node.setAttribute('aria-label', label);
    const icon = el('img', 'potion-icon');
    icon.alt = '';
    icon.draggable = false;
    icon.src = src;
    node.append(icon);
    if (activate) node.addEventListener('click', activate);
    else node.disabled = true;
    parent.append(node);
    return { node, icon };
  }
  const swap = shortcut(shortcuts, options.onSwitchWeapon ? '切换武器' : '切换武器（仅剑魂可用）',
    itemIconFor({ slot: 'weapon', weaponType: '太刀' }), options.onSwitchWeapon);
  swap.node.append(el('span', 'hud-swap-mark', '⇄'));
  let shownWeapon: SlayerWeaponType | undefined;
  for (let i = 1; i < 6; i++) shortcuts.append(el('span', 'hud-shortcut is-empty'));
  shortcut(menus, '背包', './assets/ui/town-bag.png', () => options.onPanel('inventory'));
  shortcut(menus, '商城', './assets/ui/town-shop.png', () => options.onPanel('cashShop'));
  dock.append(orb, shortcuts, menus, skillbar, potions, buffs, exp);
  wrap.append(stageName, boss, corner, combo, dock);
  root.appendChild(wrap);
  if (options.onPause) stageName.addEventListener('click', options.onPause);

  // 小地图 / buff 的 DOM 复用：数量变化时才重建
  let mapRoomNodes: HTMLElement[] = [];
  const buffNodes: BuffElements[] = [];
  let lastCombo = 0;
  let shownKeybinds: Keybinds | null = null;
  const applyKeybinds = (keybinds: Keybinds): void => {
    shownKeybinds = keybinds;
    stageName.title = `暂停（${actionKey('pause', keybinds)}）`;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot) slot.key.textContent = slotKeyLabel(keybinds, i);
    }
  };

  return {
    showPickup({ text, color, gold }): void {
      const row = el('div', 'hud-pickup');
      row.style.color = color;
      if (gold) {
        const coin = el('img');
        coin.src = POTION_ICONS.gold;
        coin.alt = '金币';
        row.appendChild(coin);
      }
      row.appendChild(el('span', undefined, gold ? text : '拾取  ' + text));
      row.addEventListener('animationend', () => row.remove(), { once: true });
      pickups.appendChild(row);
      if (pickups.childElementCount > 4) pickups.firstElementChild?.remove();
    },
    clearPickups(): void {
      pickups.replaceChildren();
    },
    update(snapshot: HudSnapshot): void {
      const keybinds = snapshot.keybinds ?? DEFAULT_KEYMAP;
      if (keybinds !== shownKeybinds) applyKeybinds(keybinds);
      stageName.textContent = snapshot.stage;
      if (snapshot.weapon && snapshot.weapon !== shownWeapon) {
        shownWeapon = snapshot.weapon;
        swap.icon.src = itemIconFor({ slot: 'weapon', weaponType: shownWeapon });
        swap.node.title = '切换武器（当前为' + shownWeapon + '）';
      }
      updateVital(hp, '生命', snapshot.hp, snapshot.maxHp);
      updateVital(mp, '魔力', snapshot.mp, snapshot.maxMp);
      level.textContent = 'Lv.' + snapshot.level;
      const capped = snapshot.level >= LEVEL_CAP;
      const target = snapshot.expToNext ?? 0;
      const progress = capped ? 1 : target > 0 ? Math.max(0, Math.min(1, snapshot.exp / target)) : 0;
      expFill.style.width = progress * 100 + '%';
      expLabel.textContent = capped ? 'EXP MAX' : 'EXP ' + snapshot.exp + (target > 0 ? ' / ' + target : '');

      // buff 图标
      const buffList = snapshot.buffs ?? [];
      while (buffNodes.length > buffList.length) buffNodes.pop()?.root.remove();
      buffList.forEach((buff, index) => {
        let node = buffNodes[index];
        if (!node) {
          const root = el('div', 'buff');
          const icon = el('img', 'buff-icon');
          icon.draggable = false;
          const time = el('div', 'buff-time', '');
          const stacks = el('div', 'buff-stacks', '');
          root.append(icon, time, stacks);
          buffs.appendChild(root);
          node = { root, icon, time, stacks, boundId: null };
          buffNodes.push(node);
        }
        if (node.boundId !== buff.id) {
          node.boundId = buff.id;
          node.icon.src = skillIconFor(buff.id);
          node.icon.alt = buff.name;
          node.root.title = buff.name;
          node.root.dataset.buffId = buff.id;
        }
        node.root.classList.toggle('is-permanent', buff.durationTicks <= 0);
        node.root.classList.toggle('is-ending', buff.durationTicks > 0 && buff.remainingTicks <= 180);
        node.time.textContent = buff.durationTicks <= 0 ? '∞' : formatSeconds(buff.remainingTicks);
        node.stacks.textContent = buff.stacks > 1 ? `×${buff.stacks}` : '';
      });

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
          map.replaceChildren();
          mapRoomNodes = rooms.map((_, index) => {
            const room = el('span', 'map-room');
            placeRoom(room, index, rooms.length, snapshot.map?.dungeonId);
            map.appendChild(room);
            return room;
          });
        }
        const index = Math.max(0, Math.min(rooms.length - 1, snapshot.map.index));
        const { bossIndex, x, y } = snapshot.map;
        rooms.forEach((state, i) => {
          const node = mapRoomNodes[i];
          if (!node) return;
          node.className = `map-room is-${state}${i === index ? ' is-here' : ''}`;
          node.classList.toggle('is-boss', i === bossIndex);
        });
        const current = mapRoomNodes[index];
        if (current && marker.parentElement !== current) current.appendChild(marker);
        marker.style.left = (15 + 70 * Math.min(1, Math.max(0, x))) + '%';
        marker.style.top = (20 + 60 * Math.min(1, Math.max(0, y))) + '%';
      } else {
        map.classList.add('is-hidden');
      }

      // 连击
      const comboData = snapshot.combo;
      const training = snapshot.trainingDamage;
      const active = !!comboData && comboData.idleTicks < comboData.windowTicks;
      const comboOn = !!comboData && (training ? comboData.count > 0 : comboData.count >= 2 && active);
      combo.classList.toggle('is-training', !!training);
      if (training) {
        damageLabel.textContent = active ? '连击伤害' : '上次伤害';
        comboLabel.textContent = active ? 'COMBO' : '上次连击';
        comboDamage.textContent = Math.round(training.combo).toLocaleString('en-US');
        totalDamage.textContent = Math.round(training.total).toLocaleString('en-US');
      }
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
        slot.root.title = slot.name.textContent = skill?.name ?? '—';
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
