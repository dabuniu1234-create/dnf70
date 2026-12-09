/**
 * 商城界面（完整搬运 Dawnbreak 商城品类：推荐 / 时装 / 武器装扮 / 宠物 / 光环 / 消耗品 / 契约 / 礼包 / 魔盒）：
 * - 右上角统一悬浮圆圈叉叉关闭按钮；标题简洁「商城」；
 * - 持久化骨架 + 局部容器更新，切换分类 / 试穿商品时绝不触发整窗闪烁；
 * - 购买前支持实时试穿（时装套/单件、武器装扮、脚底光环、4 帧动态宠物）。
 */

import type { CharacterId } from '../../data/characters';
import {
  AVATAR_SET_THEMES,
  buyCashGoods,
  CASH_CATALOG,
  CASH_TAB_DEFS,
  equipCashGoods,
  findCashGoods,
  isCashItemEquipped,
  isEquipableCashGoods,
  type AvatarSetId,
  type CashGoods,
  type CashTab,
  type CashWardrobeState,
} from '../../data/cash-shop';
import type { EquipmentBag } from '../../sim/equipment';
import { button, el, isEscapeKey } from '../dom';
import { formatNumber } from '../inventory-data';
import { characterArt } from '../panel-art';
import { createCloseCircleButton, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import '../panels.css';

export interface CashShopOptions extends ScreenOptions {
  characterId: CharacterId;
  bag: EquipmentBag;
  wardrobe: CashWardrobeState;
  onChange?: () => void;
  onClose: () => void;
}

export type CashShopHandle = ScreenHandle;

interface TryOnState {
  avatarSet: AvatarSetId | null;
  petId: string | null;
  auraId: string | null;
  weaponCosmetic: string | null;
}

const AVATAR_SUBS: readonly { id: AvatarSetId | 'etc'; label: string }[] = [
  { id: 'spring', label: '新春套' },
  { id: 'summer', label: '夏日套' },
  { id: 'academy', label: '学院套' },
  { id: 'sky1', label: '苍穹之翼' },
  { id: 'sky2', label: '冥域天空' },
  { id: 'etc', label: '合成/券' },
];

export function showCashShopScreen(options: CashShopOptions): CashShopHandle {
  const { bag, wardrobe } = options;
  const mount = mountScreen({
    parent: options.parent,
    className: 'is-modal gamepanel',
    panelClassName: 'cash-panel',
  });
  const { panel } = mount;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', '商城');

  let activeTab: CashTab = 'rec';
  let activeAvatarSub: AvatarSetId | 'etc' = 'spring';
  let selectedId: string = 'pkg_spring';
  let selectedOption = '';
  let notice = '';
  let petFrame = 0;
  let disposed = false;

  const tryOn: TryOnState = {
    avatarSet: wardrobe.equippedAvatarSet,
    petId: wardrobe.equippedPetId,
    auraId: wardrobe.equippedAuraId,
    weaponCosmetic: wardrobe.equippedWeaponCosmetic,
  };

  const petTimer = window.setInterval(() => {
    if (disposed) return;
    petFrame = (petFrame + 1) % 4;
    const petImg = panel.querySelector<HTMLImageElement>('.cash-try-pet');
    if (petImg && tryOn.petId) {
      petImg.src = `./assets/pet/${tryOn.petId}_${petFrame}.webp`;
    }
  }, 240);

  mount.addCleanup(() => window.clearInterval(petTimer));

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    mount.dispose();
    options.onClose();
  };

  function applyTryOnFromItem(item: CashGoods): void {
    if (item.bundleSet) {
      tryOn.avatarSet = item.bundleSet;
      if (item.bundlePetId) tryOn.petId = item.bundlePetId;
      if (item.bundleAuraId) tryOn.auraId = item.bundleAuraId;
      if (item.bundleWeapon) tryOn.weaponCosmetic = item.bundleWeapon;
      return;
    }
    if (item.wholeSet) tryOn.avatarSet = item.wholeSet;
    else if (item.avatarSet) tryOn.avatarSet = item.avatarSet;
    else if (item.weaponCosmetic) tryOn.weaponCosmetic = item.weaponCosmetic;
    else if (item.petId) tryOn.petId = item.petId;
    else if (item.auraId) tryOn.auraId = item.auraId;
  }

  function resetTryOn(): void {
    tryOn.avatarSet = wardrobe.equippedAvatarSet;
    tryOn.petId = wardrobe.equippedPetId;
    tryOn.auraId = wardrobe.equippedAuraId;
    tryOn.weaponCosmetic = wardrobe.equippedWeaponCosmetic;
    notice = '';
    renderSide();
  }

  function visibleGoods(): CashGoods[] {
    if (activeTab === 'rec') {
      return CASH_CATALOG.filter((g) => g.featured);
    }
    if (activeTab === 'avatar') {
      return CASH_CATALOG.filter((g) => g.tab === 'avatar' && g.sub === activeAvatarSub);
    }
    return CASH_CATALOG.filter((g) => g.tab === activeTab);
  }

  // —— 持久化骨架（切换 Tab / 点击商品时不重绘整个 panel，彻底消除闪烁） ——
  const closeBtn = createCloseCircleButton(close);

  const head = el('div', 'gamepanel-head cash-head');
  const headLeft = el('div');
  headLeft.appendChild(el('h2', 'gamepanel-title', '商城'));
  const headRight = el('div', 'cash-wallet');
  const ceraChip = el('span', 'cash-cur-chip is-cera');
  const ceraIcon = el('img');
  ceraIcon.src = './assets/cash/cera.webp';
  ceraIcon.alt = '';
  const ceraText = el('span');
  ceraChip.append(ceraIcon, ceraText);
  const goldChip = el('span', 'cash-cur-chip is-gold');
  headRight.append(ceraChip, goldChip);
  head.append(headLeft, headRight);

  const tabs = el('div', 'cash-tabs');
  const tabButtons = new Map<CashTab, HTMLButtonElement>();
  for (const def of CASH_TAB_DEFS) {
    const tabBtn = button(def.label, 'cash-tab');
    tabBtn.dataset.tab = def.id;
    tabBtn.addEventListener('click', () => {
      if (activeTab === def.id) return;
      activeTab = def.id;
      notice = '';
      const first = visibleGoods()[0];
      if (first) {
        selectedId = first.id;
        selectedOption = wardrobe.selectedOptions[first.id] ?? first.statChoices?.[0] ?? '';
        applyTryOnFromItem(first);
      }
      renderBody();
    });
    tabButtons.set(def.id, tabBtn);
    tabs.appendChild(tabBtn);
  }

  const body = el('div', 'cash-body');
  const left = el('div', 'cash-grid-wrap');
  const subRow = el('div', 'cash-subs');
  const grid = el('div', 'cash-grid');
  left.append(subRow, grid);

  const side = el('aside', 'cash-side');
  body.append(left, side);

  panel.append(closeBtn, head, tabs, body);
  mount.stagger();

  function renderWalletAndTabs(): void {
    ceraText.textContent = `${formatNumber(wardrobe.cera)} 点券`;
    goldChip.textContent = `金币 ${formatNumber(bag.wallet.gold)} G`;
    for (const [id, btn] of tabButtons) {
      btn.classList.toggle('is-active', id === activeTab);
    }
  }

  function renderGrid(): void {
    const list = visibleGoods();
    if (!list.some((g) => g.id === selectedId) && list[0]) {
      selectedId = list[0].id;
      applyTryOnFromItem(list[0]);
      selectedOption = wardrobe.selectedOptions[list[0].id] ?? list[0].statChoices?.[0] ?? '';
    }

    subRow.replaceChildren();
    subRow.style.display = activeTab === 'avatar' ? 'flex' : 'none';
    if (activeTab === 'avatar') {
      for (const sub of AVATAR_SUBS) {
        const subBtn = button(sub.label, `cash-sub${activeAvatarSub === sub.id ? ' is-active' : ''}`);
        subBtn.dataset.sub = sub.id;
        subBtn.addEventListener('click', () => {
          if (activeAvatarSub === sub.id) return;
          activeAvatarSub = sub.id;
          notice = '';
          const first = visibleGoods()[0];
          if (first) {
            selectedId = first.id;
            selectedOption = wardrobe.selectedOptions[first.id] ?? first.statChoices?.[0] ?? '';
            applyTryOnFromItem(first);
          }
          renderBody();
        });
        subRow.appendChild(subBtn);
      }
    }

    grid.replaceChildren();
    for (const item of list) {
      const equipable = isEquipableCashGoods(item);
      const owned = equipable && !item.bundleSet && wardrobe.ownedIds.includes(item.id);
      const equipped = isCashItemEquipped(wardrobe, item);
      const isSel = selectedId === item.id;
      const card = button('', `cash-card${isSel ? ' is-selected' : ''}${item.wholeSet || item.bundleSet ? ' is-wide' : ''}`);
      card.dataset.goods = item.id;

      if (item.tag) card.appendChild(el('span', `cash-tag${item.rarity === 'ss' ? ' is-ss' : ''}`, item.tag));
      if (equipped) card.appendChild(el('span', 'cash-badge-own is-worn', '穿戴中'));
      else if (owned) card.appendChild(el('span', 'cash-badge-own', '已拥有'));

      const ic = el('img', 'cash-card-icon');
      ic.src = item.icon;
      ic.alt = item.name;
      card.appendChild(ic);

      const meta = el('div', 'cash-card-meta');
      const nm = el('div', 'cash-card-name inv-rarity', item.name);
      nm.dataset.rarity = item.rarity;
      const pr = el('div', 'cash-card-price');
      if (item.basePrice) pr.appendChild(el('s', '', formatNumber(item.basePrice)));
      pr.appendChild(el('span', '', item.price === 0 ? '免费' : `${formatNumber(item.price)} 点券`));
      meta.append(nm, pr);
      if (item.wholeSet || item.bundleSet) meta.appendChild(el('div', 'cash-card-desc', item.statHint));
      card.appendChild(meta);

      card.addEventListener('click', () => {
        selectedId = item.id;
        selectedOption = wardrobe.selectedOptions[item.id] ?? item.statChoices?.[0] ?? '';
        applyTryOnFromItem(item);
        notice = '';
        for (const elCard of grid.querySelectorAll<HTMLButtonElement>('.cash-card')) {
          elCard.classList.toggle('is-selected', elCard.dataset.goods === item.id);
        }
        renderSide();
      });
      grid.appendChild(card);
    }
  }

  function renderSide(): void {
    side.replaceChildren();
    const sel = findCashGoods(selectedId) ?? visibleGoods()[0];

    const stage = el('div', 'cash-tryon-stage');
    if (tryOn.avatarSet) {
      stage.style.setProperty('--try-glow', AVATAR_SET_THEMES[tryOn.avatarSet].glowColor);
    }
    if (tryOn.auraId) {
      const auraImg = el('img', 'cash-try-aura');
      auraImg.src = `./assets/aura/${tryOn.auraId}.webp`;
      auraImg.alt = '';
      stage.appendChild(auraImg);
    }
    const hero = characterArt(options.characterId);
    hero.classList.add('cash-try-hero');
    if (tryOn.avatarSet) {
      hero.style.filter = AVATAR_SET_THEMES[tryOn.avatarSet].filterCss;
    }
    stage.appendChild(hero);
    if (tryOn.petId) {
      const petImg = el('img', 'cash-try-pet');
      petImg.src = `./assets/pet/${tryOn.petId}_${petFrame}.webp`;
      petImg.alt = '';
      stage.appendChild(petImg);
    }

    const stageLabels = el('div', 'cash-try-labels');
    if (tryOn.avatarSet) stageLabels.appendChild(el('span', 'cash-try-pill', AVATAR_SET_THEMES[tryOn.avatarSet].badge));
    if (tryOn.weaponCosmetic) stageLabels.appendChild(el('span', 'cash-try-pill', tryOn.weaponCosmetic));
    if (tryOn.auraId) stageLabels.appendChild(el('span', 'cash-try-pill', findCashGoods(`aura_${tryOn.auraId}`)?.name ?? tryOn.auraId));
    if (tryOn.petId) stageLabels.appendChild(el('span', 'cash-try-pill', findCashGoods(`pet_${tryOn.petId}`)?.name ?? tryOn.petId));
    stage.appendChild(stageLabels);

    const resetBtn = button('重置试穿', 'btn btn-ghost btn-sm cash-reset-try');
    resetBtn.addEventListener('click', resetTryOn);
    stage.appendChild(resetBtn);
    side.appendChild(stage);

    if (!sel) return;

    const selEquipable = isEquipableCashGoods(sel) && !sel.bundleSet;
    const selOwned = selEquipable && wardrobe.ownedIds.includes(sel.id);
    const selEquipped = isCashItemEquipped(wardrobe, sel);

    const nameEl = el('h3', 'cash-detail-name inv-rarity', sel.name);
    nameEl.dataset.rarity = sel.rarity;
    side.append(nameEl, el('div', 'cash-detail-stat', sel.statHint), el('p', 'cash-detail-desc', sel.desc));

    if (sel.statChoices && sel.statChoices.length > 0) {
      const optWrap = el('label', 'cash-opt-row');
      optWrap.appendChild(el('span', '', '自选属性'));
      const select = el('select', 'cash-opt-select');
      for (const choice of sel.statChoices) {
        const op = el('option', '', choice);
        op.value = choice;
        select.appendChild(op);
      }
      select.value = selectedOption && sel.statChoices.includes(selectedOption) ? selectedOption : sel.statChoices[0]!;
      select.addEventListener('change', () => {
        selectedOption = select.value;
      });
      optWrap.appendChild(select);
      side.appendChild(optWrap);
    }

    const buyBox = el('div', 'cash-buy-box');
    const priceLine = el('div', 'cash-buy-price');
    priceLine.append(
      el('span', '', selOwned ? '状态：已拥有' : '售价'),
      el('strong', '', sel.price === 0 ? '免费' : `${formatNumber(sel.price)} 点券`),
    );
    const btnText = selEquipped ? '穿戴中' : selOwned ? '穿戴' : sel.price === 0 ? '免费领取' : isEquipableCashGoods(sel) ? '购买并穿戴' : '立即购买';
    const affordable = selOwned || wardrobe.cera >= sel.price;
    const buyBtn = button(btnText, `btn btn-primary cash-buy-btn${affordable ? '' : ' is-disabled'}`);
    buyBtn.dataset.action = 'cash-buy';
    buyBtn.disabled = !affordable;
    buyBtn.addEventListener('click', () => {
      if (selOwned) {
        notice = equipCashGoods(wardrobe, sel, selectedOption);
      } else {
        notice = buyCashGoods(wardrobe, sel.id, {
          option: selectedOption,
          onGrantMaterial: (itemId, count) => bag.addMaterial(itemId, count),
        }).message;
      }
      options.onChange?.();
      renderBody();
    });
    buyBox.append(priceLine, buyBtn);
    if (notice) buyBox.appendChild(el('p', 'cash-notice', notice));
    side.appendChild(buyBox);
  }

  function renderBody(): void {
    renderWalletAndTabs();
    renderGrid();
    renderSide();
  }

  mount.addKeyHandler((event) => {
    if (!isEscapeKey(event)) return;
    event.preventDefault();
    close();
  });

  renderBody();
  return mount;
}
