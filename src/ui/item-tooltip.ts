/**
 * 悬浮装备 / 材料提示卡（Tooltip），供 个人信息+物品栏、强化界面共用。
 * 遵循 dnf70 暗金毛玻璃视觉与 6 级品级配色，附带强化/增幅亮点、套装计数激活状态、以及与已穿戴同部位的属性对比。
 */

import { EQUIPMENT_REGISTRY } from '../data/equipment';
import { itemIconFor, materialIconFor } from '../data/icons';
import { setEquipmentEdge } from './equipment-edge';
import { enhanceIgnoreAtk } from '../sim/equipment/enhance';
import { createInstance, RARITY_LABELS, type EquipmentBag, type ItemInstance } from '../sim/equipment';
import { el } from './dom';
import { compareCandidateWithEquipped, formatNumber, itemViewOf, type ItemView } from './inventory-data';

let activeTooltip: HTMLElement | null = null;
let boundCleanup: (() => void) | null = null;

export interface TooltipOptions {
  anchor: HTMLElement;
  bag: EquipmentBag;
  item?: ItemView;
  instance?: ItemInstance;
  material?: { id: string; name: string; count: number; rarity: ItemView['rarity']; desc?: string };
  equippedSlotLabel?: string;
  hint?: string;
}


export function hideItemTooltip(): void {
  boundCleanup?.();
  boundCleanup = null;
  activeTooltip?.remove();
  activeTooltip = null;
}

function positionTooltip(tip: HTMLElement, anchor: Pick<DOMRect, 'left' | 'right' | 'top'>): void {
  const rect = anchor;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const tipRect = tip.getBoundingClientRect();
  const margin = 10;
  let left = rect.right + margin;
  if (left + tipRect.width > vw - 8) {
    left = rect.left - tipRect.width - margin;
  }
  if (left < 8) {
    left = Math.max(8, Math.min(vw - tipRect.width - 8, rect.left));
  }
  let top = rect.top;
  if (top + tipRect.height > vh - 8) {
    top = Math.max(8, vh - tipRect.height - 8);
  }
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

/** 战场上只创建临时预览，不写入背包。 */
export function showDropDetails(bag: EquipmentBag, itemId: string, x: number, y: number): () => void {
  const def = EQUIPMENT_REGISTRY.items.get(itemId);
  if (def?.category !== 'equipment') return () => {};
  hideItemTooltip();
  const instance = createInstance(def, 'drop-preview:' + itemId);
  const tip = el('div', 'dnf-tooltip drop-details');
  tip.setAttribute('role', 'tooltip');
  fillItemDetails(tip, { bag, instance, item: itemViewOf(instance), shopPreview: true });
  document.body.appendChild(tip);
  activeTooltip = tip;
  positionTooltip(tip, { left: x, right: x, top: y });
  const close = () => { if (activeTooltip === tip) hideItemTooltip(); };
  const outside = (event: PointerEvent) => { if (!tip.contains(event.target as Node)) close(); };
  window.addEventListener('pointerdown', outside, true);
  window.addEventListener('keydown', close, true);
  window.addEventListener('resize', close);
  boundCleanup = () => {
    window.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('keydown', close, true);
    window.removeEventListener('resize', close);
  };
  return close;
}

export function showItemTooltip(opts: TooltipOptions): void {
  hideItemTooltip();
  const tip = el('div', 'dnf-tooltip');
  tip.setAttribute('role', 'tooltip');
  fillItemDetails(tip, opts);
  document.body.appendChild(tip);
  activeTooltip = tip;
  positionTooltip(tip, opts.anchor.getBoundingClientRect());

  const onScrollOrResize = () => {
    if (!opts.anchor.isConnected) hideItemTooltip();
    else if (activeTooltip) positionTooltip(activeTooltip, opts.anchor.getBoundingClientRect());
  };
  window.addEventListener('resize', onScrollOrResize, { passive: true });
  boundCleanup = () => window.removeEventListener('resize', onScrollOrResize);
}

export function fillItemDetails(tip: HTMLElement, opts: Omit<TooltipOptions, 'anchor'> & { shopPreview?: boolean }): void {
  if (opts.material) {
    const m = opts.material;
    const def = EQUIPMENT_REGISTRY.items.get(m.id);
    const head = el('div', 'dnf-tip-head');
    const iconWrap = el('div', 'dnf-tip-icon-wrap');
    iconWrap.dataset.rarity = m.rarity;
    const img = el('img', 'dnf-tip-icon');
    img.src = materialIconFor(m.id);
    img.alt = '';
    iconWrap.appendChild(img);
    const titleBox = el('div', 'dnf-tip-titles');
    const nameEl = el('div', 'dnf-tip-name inv-rarity', m.name);
    nameEl.dataset.rarity = m.rarity;
    titleBox.append(nameEl, el('div', 'dnf-tip-meta', `${RARITY_LABELS[m.rarity]} · 材料 · 持有 ${formatNumber(m.count)}`));
    head.append(iconWrap, titleBox);
    tip.appendChild(head);
    if (m.desc || def?.source) {
      tip.appendChild(el('p', 'dnf-tip-desc', m.desc ?? `来源：${def?.source}`));
    }
  } else if (opts.item) {
    const item = opts.item;
    const def = EQUIPMENT_REGISTRY.items.get(item.itemId);
    const head = el('div', 'dnf-tip-head');
    const iconWrap = el('div', 'dnf-tip-icon-wrap');
    iconWrap.dataset.rarity = item.rarity;
    setEquipmentEdge(iconWrap, item.amplify || item.enhance);
    const img = el('img', 'dnf-tip-icon');
    img.src = itemIconFor({ id: item.itemId, slot: item.slot, weaponType: def?.weaponType, armorType: def?.armorType, rarity: item.rarity });
    img.alt = '';
    iconWrap.appendChild(img);
    if (item.enhance > 0 || item.amplify > 0) {
      const plus = el('span', `dnf-tip-plus${item.amplify > 0 ? ' is-amplify' : ''}`, `+${item.amplify > 0 ? item.amplify : item.enhance}`);
      iconWrap.appendChild(plus);
    }

    const titleBox = el('div', 'dnf-tip-titles');
    const nameEl = el('div', `dnf-tip-name inv-rarity ${item.nameClass}`, item.name);
    nameEl.dataset.rarity = item.rarity;
    if (opts.shopPreview && opts.instance) {
      const { score, scoreDelta } = compareCandidateWithEquipped(opts.instance, opts.bag);
      const direction = Math.sign(scoreDelta);
      const tone = direction > 0 ? 'is-up' : direction < 0 ? 'is-down' : 'is-equal';
      const arrow = direction > 0 ? '▲' : direction < 0 ? '▼' : '—';
      const power = el('span', `trade-power dnf-tip-cmp-val ${tone}`, `战力 ${formatNumber(score)} ${arrow}`);
      power.title = direction > 0 ? '战力提升' : direction < 0 ? '战力下降' : '战力持平';
      power.setAttribute('aria-label', `装备战力 ${formatNumber(score)}，${power.title}`);
      nameEl.appendChild(power);
    }
    titleBox.append(nameEl, el('div', 'dnf-tip-meta', `LV${item.level} ${item.slotLabel}`));
    head.append(iconWrap, titleBox);
    tip.appendChild(head);

    // 强化 / 增幅 / 附魔专属徽章块
    if (item.enhance > 0 || item.amplify > 0 || item.enchantName || item.elementLabel) {
      const badges = el('div', 'dnf-tip-badges');
      if (item.enhance > 0) {
        const ign = enhanceIgnoreAtk(item.enhance);
        badges.appendChild(el('span', 'dnf-tip-pill is-enhance', `强化 +${item.enhance} · 无视防御 +${ign}`));
      }
      if (item.amplify > 0) {
        badges.appendChild(el('span', 'dnf-tip-pill is-amplify', `增幅 +${item.amplify}${item.redStatLabel ? ` · ${item.redStatLabel}` : ''}`));
      }
      if (item.elementLabel) {
        badges.appendChild(el('span', 'dnf-tip-pill is-element', item.elementLabel));
      }
      if (item.enchantName) {
        badges.appendChild(el('span', 'dnf-tip-pill is-enchant', `附魔：${item.enchantName}`));
      }
      tip.appendChild(badges);
    }

    // 核心属性行
    if (item.lines.length > 0) {
      const lines = el('ul', 'dnf-tip-lines');
      for (const line of item.lines) lines.appendChild(el('li', '', line));
      tip.appendChild(lines);
    }

    // 套装激活预览
    if (item.setId && item.setName) {
      const setDef = EQUIPMENT_REGISTRY.sets.get(item.setId);
      const result = opts.bag.loadoutResult();
      const count = result.setCounts[item.setId] ?? 0;
      const setBox = el('div', 'dnf-tip-section');
      const totalPieces = setDef?.slots.length ?? 5;
      setBox.appendChild(el('div', 'dnf-tip-sec-title', `套装：${item.setName}（${count}/${totalPieces} 件）`));
      if (setDef) {
        for (const thresholdStr of Object.keys(setDef.effects).sort((a, b) => Number(a) - Number(b))) {
          const t = Number(thresholdStr);
          const active = count >= t;
          const effects = setDef.effects[t] ?? [];
          const summary = effects
            .map((e) => (e.kind === 'special' ? e.text : e.kind === 'skillLevel' ? `${e.skillId} Lv+${e.add}` : e.kind === 'stat' ? '属性加成' : '技能强化'))
            .join('；');
          setBox.appendChild(el('div', `dnf-tip-set-line${active ? ' is-active' : ''}`, `[${t}件] ${summary}`));
        }
      }
      tip.appendChild(setBox);
    }

    // 特效与散件词条
    const extras = [...item.mods, ...item.specials];
    if (extras.length > 0) {
      const spBox = el('div', 'dnf-tip-section');
      spBox.appendChild(el('div', 'dnf-tip-sec-title', '装备特效'));
      for (const text of extras) spBox.appendChild(el('div', 'dnf-tip-special', text));
      tip.appendChild(spBox);
    }

    // 背包物品与已穿戴同部位对比
    const inst = opts.instance ?? opts.bag.find(item.uid);
    if (!opts.shopPreview && inst && opts.bag.whereIs(inst.uid) === 'bag') {
      const cmp = compareCandidateWithEquipped(inst, opts.bag);
      if (cmp.diffs.length > 0 || cmp.equippedName) {
        const cmpBox = el('div', 'dnf-tip-section dnf-tip-compare');
        const headText = cmp.equippedName
          ? `对比身上「${cmp.equippedName}」（战力预估 ${cmp.scoreDelta >= 0 ? '+' : ''}${formatNumber(cmp.scoreDelta)}）`
          : `空槽可直接穿戴（战力预估 +${formatNumber(cmp.scoreDelta)}）`;
        cmpBox.appendChild(el('div', 'dnf-tip-sec-title', headText));
        const grid = el('div', 'dnf-tip-cmp-grid');
        for (const d of cmp.diffs) {
          const sign = d.delta > 0 ? '+' : '';
          const row = el('span', `dnf-tip-cmp-val${d.delta > 0 ? ' is-up' : ' is-down'}`, `${d.label} ${sign}${d.delta}${d.unit}`);
          grid.appendChild(row);
        }
        cmpBox.appendChild(grid);
        tip.appendChild(cmpBox);
      }
    }

    if (opts.hint) {
      tip.appendChild(el('div', 'dnf-tip-hint', opts.hint));
    }
  }

}

export function attachItemTooltip(anchor: HTMLElement, getOpts: () => Omit<TooltipOptions, 'anchor'> | null): void {
  anchor.addEventListener('mouseenter', () => {
    const opts = getOpts();
    if (opts) showItemTooltip({ anchor, ...opts });
  });
  anchor.addEventListener('mouseleave', () => {
    hideItemTooltip();
  });
  anchor.addEventListener('focus', () => {
    const opts = getOpts();
    if (opts) showItemTooltip({ anchor, ...opts });
  });
  anchor.addEventListener('blur', () => {
    hideItemTooltip();
  });
}

export function itemViewSafe(instance: ItemInstance): ItemView {
  return itemViewOf(instance);
}
