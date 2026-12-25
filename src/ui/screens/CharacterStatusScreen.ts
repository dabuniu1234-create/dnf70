/**
 * 个人信息 + 物品栏联动界面（I / 点击左上角色头像打开）：
 * - 左栏（角色穿戴纸娃娃）：头盔置顶、左右 4+4 装备位（武器/项链/手镯/戒指 & 上衣/腰带/下装/鞋子）、6 级品级框与 +12 金色角标；
 *   顶部框内切换「角色 / 装扮 / 宠物」，实时同步商城已购穿戴的时装、光环与动态 4 帧宠物。
 * - 中栏（角色面板信息）：角色名、Lv.70、称号、实时计算战斗力、经验条 + 满宽「基础属性 / 高级属性」切换 + 图标化属性格。
 * - 右栏（物品栏，参考 Dawnbreak inv.js）：「装备 / 材料」页签、四页 6×7 背包网格（品级边框、+N 角标、▲/▼ 强弱对比标识）、
 *   金币/点券栏、整理/穿戴/脱下/去强化快捷操作，右键或双击直接穿脱并即时刷新左侧属性与战力。
 * - 悬浮提示（Tooltip）：鼠标悬停身上或背包内任意装备/材料时，弹出完整 DNF 装备提示卡与同部位属性对比。
 */

import { getCharacter, type CharacterId } from '../../data/characters';
import {
  CASH_CATALOG,
  AVATAR_SET_THEMES,
  AVATAR_SLOT_LABELS,
  equipCashGoods,
  findCashGoods,
  unequipAvatarSlot,
  unequipCashCosmetic,
  type AvatarSetId,
  type AvatarSlotKey,
  type CashWardrobeState,
} from '../../data/cash-shop';
import { resolveAppearance } from '../../data/appearance';
import { EQUIPMENT_REGISTRY, heroStatsFor } from '../../data/equipment';
import { itemIconFor, materialIconFor } from '../../data/icons';
import { setEquipmentEdge } from '../equipment-edge';
import { BAG_PAGE_COUNT, BAG_PAGE_SIZE, ENHANCEABLE_SLOTS, SLOT_FAMILY, type EquipmentBag, type EquipSlot } from '../../sim/equipment';
import type { Keybinds } from '../../sim/keybinds';
import { computePanel } from '../../sim/stats/panel';
import { LEVEL_CAP, type StatPanel } from '../../sim/stats/types';
import { button, el, isEscapeKey } from '../dom';
import { renderHeroPreview, type HeroPreviewHandle } from '../hero-preview';
import {
  buildInventoryView,
  sortBagEquipment,
  compareItemWithEquipped,
  ELEMENT_LABELS,
  equipFromBagSafely,
  formatNumber,
  itemViewOf,
  unequipSafely,
  type ItemView,
} from '../inventory-data';
import { attachItemTooltip, hideItemTooltip } from '../item-tooltip';
import { keybindsHave } from '../keys';
import { panelIcon } from '../panel-art';
import { statIcon, type StatIconKind } from '../stat-icons';
import { createCloseCircleButton, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import '../panels.css';

export interface CharacterStatusOptions extends ScreenOptions {
  characterId: CharacterId;
  modelId?: string;
  name: string;
  level?: number;
  bag: EquipmentBag;
  fatigue: { value: number; max: number };
  wardrobe?: CashWardrobeState;
  keybinds?: Keybinds;
  keyMode?: 'dom' | 'scene';
  onChange?: () => void;
  onOpenEnhance?: (uid: string) => void;
  onOpenCashShop?: () => void;
  onClose: () => void;
}

export interface CharacterStatusHandle extends ScreenHandle {
  refresh(): void;
}

type PaperTab = 'character' | 'avatar' | 'pet';
type StatTab = 'basic' | 'advanced';
type BagTab = 'equip' | 'material';

interface SlotDisplaySpec {
  slot: EquipSlot;
  label: string;
}

const TOP_SLOT: SlotDisplaySpec = { slot: 'shoulder', label: '头盔' };

const LEFT_SLOTS: readonly SlotDisplaySpec[] = [
  { slot: 'top', label: '上衣' },
  { slot: 'belt', label: '腰带' },
  { slot: 'bottom', label: '下装' },
  { slot: 'shoes', label: '鞋子' },
];

const RIGHT_SLOTS: readonly SlotDisplaySpec[] = [
  { slot: 'weapon', label: '武器' },
  { slot: 'necklace', label: '项链' },
  { slot: 'bracelet1', label: '手镯' },
  { slot: 'ring1', label: '戒指' },
];

const AVATAR_LEFT: readonly AvatarSlotKey[] = ['hat', 'hair', 'face', 'chest'];
const AVATAR_RIGHT: readonly AvatarSlotKey[] = ['top', 'belt', 'bottom', 'shoes'];
const PET_GEAR_SLOTS = ['红色宠物装备', '蓝色宠物装备', '绿色宠物装备'] as const;

function computeCombatPower(stats: StatPanel): number {
  const atkPower = Math.max(stats.physicalAtk, stats.magicalAtk) * 2.2 + stats.independent * 1.9 + stats.ignoreAtk * 2.6;
  const baseStat = (stats.str + stats.int) * 2.4 + (stats.vit + stats.spr) * 0.9;
  const critFactor = 1 + Math.max(stats.pcrit, stats.mcrit) * 0.65;
  const eleMax = Math.max(stats.elStrong.fire, stats.elStrong.ice, stats.elStrong.light, stats.elStrong.dark);
  const dmgFactor = 1 + (stats.damagePct + stats.additionalPct) / 100 + eleMax / 220;
  const survival = stats.hp * 0.05 + (stats.pdef + stats.mdef) * 0.14 + stats.antiMagic * 18;
  return Math.max(100, Math.round((atkPower + baseStat) * critFactor * dmgFactor + survival));
}

export function showCharacterStatusScreen(options: CharacterStatusOptions): CharacterStatusHandle {
  const mount = mountScreen({
    parent: options.parent,
    className: `${options.keyMode === 'scene' ? 'is-in-game' : 'is-modal'} gamepanel`,
    panelClassName: 'character-status-panel is-linked-inv',
  });
  const { panel } = mount;
  const charDef = getCharacter(options.characterId);

  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', '个人信息与物品栏');

  let activePaperTab: PaperTab = 'character';
  let activeStatTab: StatTab = 'basic';
  let activeBagTab: BagTab = 'equip';
  const pages: Record<BagTab, number> = { equip: 0, material: 0 };
  let selectedUid: string | null = null;
  let selectedMaterialId: string | null = null;
  const toast = el('div', 'bag-toast');
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-atomic', 'true');
  mount.wrap.appendChild(toast);
  let toastTimer: number | undefined;
  function notify(message: string): void {
    window.clearTimeout(toastTimer);
    toast.replaceChildren(el('span', '', message));
    toastTimer = window.setTimeout(() => toast.replaceChildren(), 2000);
  }
  let disposed = false;

  // 宠物帧动画定时器（仅在宠物页或穿戴宠物时驱动）
  let petFrame = 0;
  let previewHandle: HeroPreviewHandle | null = null;
  const petTimer = window.setInterval(() => {
    if (disposed) return;
    petFrame = (petFrame + 1) % 4;
    previewHandle?.setPetFrame(petFrame);
    const petImgs = panel.querySelectorAll<HTMLImageElement>('img[data-pet-anim]');
    for (const img of petImgs) {
      const petId = img.dataset.petAnim;
      if (petId) img.src = `./assets/pet/${petId}_${petFrame}.webp`;
    }
  }, 240);

  mount.addCleanup(() => {
    window.clearInterval(petTimer);
    window.clearTimeout(toastTimer);
    hideItemTooltip();
  });

  const close = (): void => {
    if (disposed) return;
    disposed = true;
    hideItemTooltip();
    mount.dispose();
    options.onClose();
  };

  // —— 右上角悬浮小圆叉关闭按钮 ——
  const closeBtn = createCloseCircleButton(close);

  // —— 左栏：纸娃娃（角色 / 装扮 / 宠物） ——
  const paper = el('section', 'character-paper');
  paper.setAttribute('aria-label', '角色穿戴与外观');

  const paperTabsNav = el('nav', 'character-tabs');
  paperTabsNav.setAttribute('role', 'tablist');
  const paperTabDefs: readonly { id: PaperTab; label: string }[] = [
    { id: 'character', label: '角色' },
    { id: 'avatar', label: '装扮' },
    { id: 'pet', label: '宠物' },
  ];
  const paperTabButtons = new Map<PaperTab, HTMLButtonElement>();
  for (const def of paperTabDefs) {
    const tabBtn = button(def.label, 'character-tab');
    tabBtn.type = 'button';
    tabBtn.setAttribute('role', 'tab');
    tabBtn.dataset.tab = def.id;
    tabBtn.addEventListener('click', () => {
      if (activePaperTab === def.id) return;
      activePaperTab = def.id;
      syncTabs();
      renderPaper();
    });
    paperTabButtons.set(def.id, tabBtn);
    paperTabsNav.appendChild(tabBtn);
  }
  const paperContent = el('div', 'character-paper-content');
  paper.append(paperTabsNav, paperContent);

  // —— 中栏：角色名/称号/战斗力/经验条 + 基础/高级属性 ——
  const summary = el('section', 'character-stats');
  const overview = el('div', 'character-overview');
  const statHeader = el('div', 'character-stats-head');
  const statTabsNav = el('nav', 'character-stat-tabs');
  statTabsNav.setAttribute('role', 'tablist');
  const statTabButtons = new Map<StatTab, HTMLButtonElement>();
  for (const def of [{ id: 'basic', label: '基础属性' }, { id: 'advanced', label: '高级属性' }] as const) {
    const tabBtn = button(def.label, 'character-stat-tab');
    tabBtn.type = 'button';
    tabBtn.setAttribute('role', 'tab');
    tabBtn.dataset.tab = def.id;
    tabBtn.addEventListener('click', () => {
      if (activeStatTab === def.id) return;
      activeStatTab = def.id;
      syncTabs();
      renderStats();
    });
    statTabButtons.set(def.id, tabBtn);
    statTabsNav.appendChild(tabBtn);
  }
  statHeader.appendChild(statTabsNav);
  const values = el('dl', 'character-stat-grid');
  const actionBar = el('div', 'bag-action-bar');
  summary.append(overview, statHeader, values, actionBar);

  // —— 右栏：物品栏（装备 / 材料、对比标记、金币/点券） ——
  const bagSection = el('section', 'character-bag');
  bagSection.setAttribute('aria-label', '物品栏');

  const body = el('div', 'character-status-body');
  body.append(paper, summary, bagSection);
  panel.append(closeBtn, body);

  function syncTabs(): void {
    for (const [id, btn] of paperTabButtons) {
      const selected = id === activePaperTab;
      btn.setAttribute('aria-selected', String(selected));
      btn.classList.toggle('is-active', selected);
    }
    for (const [id, btn] of statTabButtons) {
      const selected = id === activeStatTab;
      btn.setAttribute('aria-selected', String(selected));
      btn.classList.toggle('is-active', selected);
    }
  }

  function buildEquipSlot(spec: SlotDisplaySpec, item: ItemView | null, extraClass = ''): HTMLButtonElement {
    const isSelected = !!item && selectedUid === item.uid;
    const control = button('', `character-slot${item ? ' has-item' : ''}${isSelected ? ' is-selected' : ''}${extraClass ? ` ${extraClass}` : ''}`);
    control.dataset.slot = spec.slot;
    control.setAttribute('aria-label', `${spec.label} · ${item?.name ?? '未装备'}`);
    control.setAttribute('aria-pressed', String(isSelected));
    if (item) {
      control.dataset.rarity = item.rarity;
      control.dataset.uid = item.uid;
    }

    const iconBox = el('span', 'character-slot-icon');
    if (item) {
      const def = EQUIPMENT_REGISTRY.items.get(item.itemId);
      const img = el('img', 'character-item-icon');
      img.src = itemIconFor({ id: item.itemId, slot: item.slot, weaponType: def?.weaponType, armorType: def?.armorType, rarity: item.rarity });
      img.alt = '';
      img.draggable = false;
      iconBox.appendChild(img);
    } else {
      iconBox.appendChild(panelIcon(SLOT_FAMILY[spec.slot], 0x827d77));
    }
    if (item && (item.enhance > 0 || item.amplify > 0)) {
      const plusVal = item.amplify > 0 ? `+${item.amplify}` : `+${item.enhance}`;
      const badge = el('span', `character-slot-plus${item.amplify > 0 ? ' is-amplify' : ''}`, plusVal);
      iconBox.appendChild(badge);
    }
    control.append(iconBox, el('span', 'character-slot-label', spec.label));
    if (item) setEquipmentEdge(control, item.amplify || item.enhance);

    if (item) {
      attachItemTooltip(control, () => ({
        bag: options.bag,
        item,
        equippedSlotLabel: spec.label,
      }));
    }

    control.addEventListener('click', () => selectEquipment(item?.uid ?? null));

    const handleUnequip = (ev: Event) => {
      ev.preventDefault();
      if (!item) return;
      const res = unequipSafely(options.bag, spec.slot);
      notify(res.message);
      if (res.ok) selectedUid = null;
      options.onChange?.();
      renderAll();
    };
    control.addEventListener('contextmenu', handleUnequip);
    control.addEventListener('dblclick', handleUnequip);

    return control;
  }

  function renderStageVisual(stage: HTMLElement): void {
    // 角色页展示真实穿戴防具与武器本体；装扮/宠物页保留完整时装、光环与宠物预览。
    const isEquipTab = activePaperTab === 'character';
    const appearance = resolveAppearance(
      options.characterId, options.bag, options.wardrobe,
      isEquipTab ? {} : undefined,
      isEquipTab ? { weaponCosmetic: null, auraId: null, petId: null } : undefined,
      options.modelId,
    );
    previewHandle = renderHeroPreview({
      characterId: options.characterId,
      modelId: options.modelId,
      appearance,
    });
    previewHandle.setPetFrame(petFrame);
    stage.appendChild(previewHandle.root);
  }

  function ownedSetsForSlot(wardrobe: CashWardrobeState | undefined, slotKey: AvatarSlotKey): AvatarSetId[] {
    if (!wardrobe) return [];
    const order: readonly AvatarSetId[] = ['spring', 'summer', 'academy', 'sky1', 'sky2'];
    return order.filter((setId) => wardrobe.ownedIds.includes(`av_${slotKey}_${setId}`) || wardrobe.equippedSlots[slotKey] === setId);
  }

  function renderPaper(): void {
    hideItemTooltip();
    previewHandle = null;
    paperContent.replaceChildren();
    const view = buildInventoryView(options.bag);
    const bySlot = new Map(view.equipment.map((entry) => [entry.slot, entry.item]));
    const wardrobe = options.wardrobe;

    if (activePaperTab === 'character') {
      const topRow = el('div', 'character-paper-top');
      for (const spec of [{ slot: 'support', label: '辅助装备' }, TOP_SLOT, { slot: 'stone', label: '魔法石' }] as const) {
        topRow.appendChild(buildEquipSlot(spec, bySlot.get(spec.slot) ?? null, 'is-top-slot'));
      }

      const middle = el('div', 'character-paper-middle');
      const leftRail = el('div', 'character-slot-rail');
      for (const spec of LEFT_SLOTS) leftRail.appendChild(buildEquipSlot(spec, bySlot.get(spec.slot) ?? null));

      const stage = el('div', 'character-stage');
      renderStageVisual(stage);

      const rightRail = el('div', 'character-slot-rail');
      for (const spec of RIGHT_SLOTS) rightRail.appendChild(buildEquipSlot(spec, bySlot.get(spec.slot) ?? null));

      middle.append(leftRail, stage, rightRail);
      paperContent.append(topRow, middle);
      return;
    }

    if (activePaperTab === 'avatar') {
      const middle = el('div', 'character-paper-middle is-avatar-mode');
      const makeAvatarSlot = (slotKey: AvatarSlotKey, fallbackGlyph: string): HTMLElement => {
        const setId = wardrobe?.equippedSlots[slotKey];
        const ownedSets = ownedSetsForSlot(wardrobe, slotKey);
        const slot = button('', `character-cosmetic-slot${setId ? ' is-equipped' : ''}`);
        slot.dataset.avatarSlot = slotKey;
        slot.title = setId ? '点击切换已拥有装扮，右键卸下' : (ownedSets.length > 0 ? '点击穿戴已拥有装扮' : '商城购买后可在此穿脱');
        if (setId) {
          const img = el('img', 'character-cosmetic-img');
          img.src = `./assets/cash/av_${slotKey}_${setId}.webp`;
          img.alt = AVATAR_SLOT_LABELS[slotKey];
          slot.appendChild(img);
        } else {
          slot.appendChild(el('span', 'character-cosmetic-glyph', fallbackGlyph));
        }
        slot.appendChild(el('span', 'character-slot-label', AVATAR_SLOT_LABELS[slotKey]));
        slot.addEventListener('click', () => {
          if (!wardrobe || ownedSets.length === 0) return;
          const curIdx = setId ? ownedSets.indexOf(setId) : -1;
          const nextSet = ownedSets[curIdx + 1];
          if (nextSet) {
            const goods = findCashGoods(`av_${slotKey}_${nextSet}`);
            if (goods) notify(equipCashGoods(wardrobe, goods));
          } else {
            notify(unequipAvatarSlot(wardrobe, slotKey));
          }
          options.onChange?.();
          renderAll();
        });
        const onRemove = (ev: Event) => {
          ev.preventDefault();
          if (!wardrobe || !setId) return;
          notify(unequipAvatarSlot(wardrobe, slotKey));
          options.onChange?.();
          renderAll();
        };
        slot.addEventListener('contextmenu', onRemove);
        slot.addEventListener('dblclick', onRemove);
        return slot;
      };
      const leftRail = el('div', 'character-slot-rail');
      for (const key of AVATAR_LEFT) leftRail.appendChild(makeAvatarSlot(key, '衣'));
      const stage = el('div', 'character-stage');
      if (wardrobe?.equippedAvatarSet) {
        const theme = AVATAR_SET_THEMES[wardrobe.equippedAvatarSet];
        const badge = el('span', 'character-placeholder-badge is-active is-top', theme.name);
        stage.appendChild(badge);
      }
      renderStageVisual(stage);
      if (wardrobe && (wardrobe.equippedAvatarSet || Object.keys(wardrobe.equippedSlots).length > 0)) {
        const stripBtn = button('卸下时装', 'btn btn-ghost btn-sm character-avatar-strip');
        stripBtn.dataset.action = 'unequip-avatar-all';
        stripBtn.addEventListener('click', () => {
          notify(unequipCashCosmetic(wardrobe, 'avatar'));
          options.onChange?.();
          renderAll();
        });
        stage.appendChild(stripBtn);
      }
      const rightRail = el('div', 'character-slot-rail');
      for (const key of AVATAR_RIGHT) rightRail.appendChild(makeAvatarSlot(key, '饰'));
      middle.append(leftRail, stage, rightRail);
      const weapons = el('div', 'character-paper-top weapon-cosmetics');
      weapons.setAttribute('role', 'group');
      weapons.setAttribute('aria-label', '武器装扮');
      const owned = new Set(wardrobe?.ownedIds);
      const bundled = new Set(CASH_CATALOG.filter(goods => owned.has(goods.id)).map(goods => goods.bundleWeapon));
      for (const goods of CASH_CATALOG) {
        if (!wardrobe || !goods.weaponCosmetic) continue;
        const active = wardrobe.equippedWeaponCosmetic === goods.weaponCosmetic;
        if (!active && !owned.has(goods.id) && !bundled.has(goods.weaponCosmetic)) continue;
        const slot = button('', 'character-cosmetic-slot');
        slot.setAttribute('aria-pressed', String(active));
        slot.title = (active ? '卸下' : '穿戴') + goods.name;
        slot.setAttribute('aria-label', slot.title);
        const icon = el('img');
        icon.src = goods.icon;
        icon.alt = '';
        slot.append(icon);
        slot.onclick = () => {
          if (active) unequipCashCosmetic(wardrobe, 'weapon');
          else equipCashGoods(wardrobe, goods);
          options.onChange?.();
          renderAll();
        };
        slot.oncontextmenu = event => {
          event.preventDefault();
          if (active) slot.click();
        };
        weapons.append(slot);
      }
      if (!weapons.childElementCount) {
        const empty = button('', 'character-cosmetic-slot');
        empty.title = '武器装扮';
        empty.setAttribute('aria-label', empty.title);
        empty.append(panelIcon('weapon', 0x827d77));
        empty.disabled = !options.onOpenCashShop;
        empty.onclick = () => options.onOpenCashShop?.();
        weapons.append(empty);
      }
      paperContent.append(weapons, middle);
      return;
    }

    // 宠物 / 光环分页
    const petWrap = el('div', 'character-pet-stage');
    const altar = el('div', 'character-pet-altar');
    const petGoods = wardrobe?.equippedPetId ? findCashGoods(`pet_${wardrobe.equippedPetId}`) : undefined;
    const auraGoods = wardrobe?.equippedAuraId ? findCashGoods(`aura_${wardrobe.equippedAuraId}`) : undefined;

    if (petGoods || auraGoods) {
      const previewBox = el('div', 'character-pet-preview-box');
      if (auraGoods?.auraId) {
        const aura = el('img', 'character-pet-aura-img');
        aura.src = `./assets/aura/${auraGoods.auraId}.webp`;
        aura.alt = auraGoods.name;
        previewBox.appendChild(aura);
      }
      if (petGoods?.petId) {
        const pet = el('img', 'character-pet-sprite');
        pet.src = `./assets/pet/${petGoods.petId}_0.webp`;
        pet.dataset.petAnim = petGoods.petId;
        pet.alt = petGoods.name;
        previewBox.appendChild(pet);
      }
      altar.append(
        previewBox,
        el('p', 'character-pet-empty-title', petGoods ? petGoods.name : '未携带宠物'),
        ...(auraGoods ? [el('p', 'character-pet-empty-note', auraGoods.name)] : []),
      );
      if (wardrobe && (petGoods || auraGoods)) {
        const btnRow = el('div', 'character-pet-actions');
        if (petGoods) {
          const btn = button('卸下宠物', 'btn btn-ghost btn-sm');
          btn.addEventListener('click', () => {
            notify(unequipCashCosmetic(wardrobe, 'pet'));
            options.onChange?.();
            renderAll();
          });
          btnRow.appendChild(btn);
        }
        if (auraGoods) {
          const btn = button('卸下光环', 'btn btn-ghost btn-sm');
          btn.addEventListener('click', () => {
            notify(unequipCashCosmetic(wardrobe, 'aura'));
            options.onChange?.();
            renderAll();
          });
          btnRow.appendChild(btn);
        }
        altar.appendChild(btnRow);
      }
    } else {
      altar.append(
        el('div', 'character-pet-ring'),
        el('div', 'character-pet-silhouette', '宠'),
        el('p', 'character-pet-empty-title', '暂未携带宠物'),
      );
    }

    const gearRow = el('div', 'character-pet-gears');
    for (const gearName of PET_GEAR_SLOTS) {
      const gear = el('div', 'character-cosmetic-slot is-pet-gear');
      gear.append(el('span', 'character-cosmetic-glyph', '◇'), el('span', 'character-slot-label', gearName));
      gearRow.appendChild(gear);
    }
    petWrap.append(altar, gearRow);
    paperContent.append(petWrap);
  }

  function renderStats(): void {
    const stats = computePanel(heroStatsFor(options.characterId, options.bag.loadout, { level: options.level }).block);
    const equippedTitle = options.bag.loadout.title;
    const titleText = equippedTitle ? itemViewOf(equippedTitle).name : (charDef?.title ?? '');
    const combatPower = computeCombatPower(stats);

    overview.replaceChildren();
    const overviewTop = el('div', 'character-overview-top');
    const nameGroup = el('div', 'character-overview-namegroup');
    nameGroup.append(
      el('span', 'character-overview-name', options.name),
      el('span', 'character-overview-level', `Lv.${stats.level}`),
    );
    if (titleText) nameGroup.appendChild(el('span', 'character-overview-title', titleText));

    const powerBox = el('div', 'character-overview-power');
    powerBox.append(
      el('span', 'character-overview-power-label', '战斗力'),
      el('strong', 'character-overview-power-value', formatNumber(combatPower)),
    );
    overviewTop.append(nameGroup, powerBox);

    const capped = stats.level >= LEVEL_CAP;
    const expPct = capped ? 100 : Math.max(0, Math.min(100, Math.round((stats.level / LEVEL_CAP) * 100)));
    const expText = capped ? 'MAX (100%)' : `${expPct}%`;
    const overviewExp = el('div', 'character-overview-exp');
    const expMeta = el('div', 'character-overview-exp-meta');
    expMeta.append(el('span', '', '经验值'), el('span', 'character-overview-exp-val', expText));
    const expBar = el('div', 'character-overview-exp-bar');
    expBar.setAttribute('role', 'progressbar');
    expBar.setAttribute('aria-valuemin', '0');
    expBar.setAttribute('aria-valuemax', '100');
    expBar.setAttribute('aria-valuenow', String(expPct));
    const expFill = el('span', 'character-overview-exp-fill');
    expFill.style.width = `${expPct}%`;
    expBar.appendChild(expFill);
    overviewExp.append(expMeta, expBar);
    overview.append(overviewTop, overviewExp);

    values.replaceChildren();
    const number = formatNumber;
    const percentage = (value: number): string => `${Number(value.toFixed(1))}%`;
    const basicRows: readonly [StatIconKind, string, string][] = [
      ['hp', '生命上限', number(stats.hp)],
      ['mp', '魔力上限', number(stats.mp)],
      ['str', '力量', number(stats.str)],
      ['int', '智力', number(stats.int)],
      ['vit', '体力', number(stats.vit)],
      ['spr', '精神', number(stats.spr)],
      ['physicalAtk', '物理攻击', number(stats.physicalAtk)],
      ['magicalAtk', '魔法攻击', number(stats.magicalAtk)],
      ['independent', '独立攻击', number(stats.independent)],
      ['pdef', '物理防御', number(stats.pdef)],
      ['mdef', '魔法防御', number(stats.mdef)],
      ['fatigue', '疲劳值', `${options.fatigue.value} / ${options.fatigue.max}`],
    ];
    const advancedRows: readonly [StatIconKind, string, string][] = [
      ['pcrit', '物理暴击', percentage(stats.pcrit * 100)],
      ['mcrit', '魔法暴击', percentage(stats.mcrit * 100)],
      ['aspd', '攻击速度', percentage(stats.aspd)],
      ['cast', '施放速度', percentage(stats.cast)],
      ['mspd', '移动速度', percentage(stats.mspd)],
      ['hit', '命中率加成', percentage(stats.hitPct)],
      ['evade', '回避率', percentage(stats.evadePct)],
      ['antiMagic', '抗魔值', number(stats.antiMagic)],
      ['weaponElement', '武器属性', stats.weaponElement ? ELEMENT_LABELS[stats.weaponElement] : '无'],
      ['ignoreAtk', '无视攻击', number(stats.ignoreAtk)],
      ['damagePct', '黄字增伤', percentage(stats.damagePct)],
      ['additionalPct', '白字附加', percentage(stats.additionalPct)],
      ['fire', '火强 / 火抗', `${number(stats.elStrong.fire)} / ${number(stats.elResist.fire)}`],
      ['ice', '冰强 / 冰抗', `${number(stats.elStrong.ice)} / ${number(stats.elResist.ice)}`],
      ['light', '光强 / 光抗', `${number(stats.elStrong.light)} / ${number(stats.elResist.light)}`],
      ['dark', '暗强 / 暗抗', `${number(stats.elStrong.dark)} / ${number(stats.elResist.dark)}`],
    ];

    const list = activeStatTab === 'basic' ? basicRows : advancedRows;
    for (const [iconKind, label, value] of list) {
      const row = el('div', 'character-stat-row');
      const dt = el('dt', 'character-stat-dt');
      dt.append(statIcon(iconKind), el('span', 'character-stat-name', label));
      row.append(dt, el('dd', 'character-stat-dd', value));
      values.appendChild(row);
    }
  }

  function sortBagItems(): void {
    sortBagEquipment(options.bag.state.items);
    selectedUid = null;
    pages.equip = 0;
    options.onChange?.();
    notify('已整理背包，同名装备已归组');
    renderBag();
  }

  function renderBag(): void {
    hideItemTooltip();
    bagSection.replaceChildren();
    const view = buildInventoryView(options.bag);

    // 顶栏：物品栏标题 + 页签（装备 / 材料）+ 容量
    const headRow = el('div', 'bag-head');
    headRow.appendChild(el('span', 'bag-title', '物品栏'));
    const tabNav = el('div', 'character-tabs bag-tabs');
    for (const [id, label, count] of [
      ['equip', '装备', view.bag.length],
      ['material', '材料', view.materials.length],
    ] as const) {
      const btn = button(`${label} (${count})`, `character-tab bag-tab${activeBagTab === id ? ' is-active' : ''}`);
      btn.setAttribute('aria-pressed', String(activeBagTab === id));
      btn.addEventListener('click', () => {
        selectedUid = selectedMaterialId = null;
        activeBagTab = id;
        renderBag();
      });
      tabNav.appendChild(btn);
    }
    const used = activeBagTab === 'equip' ? view.bag.length : view.materials.length;
    // 超出常规容量的旧存档或掉落仍能翻页查看。
    const pageCount = Math.max(BAG_PAGE_COUNT, Math.ceil(used / BAG_PAGE_SIZE));
    const page = pages[activeBagTab] = Math.min(pages[activeBagTab], pageCount - 1);
    const start = page * BAG_PAGE_SIZE;
    headRow.append(tabNav, el('span', 'bag-cap', `${used}/${view.capacity.max}`));
    bagSection.appendChild(headRow);

    // 格子网格（Dawnbreak 风格 6 列网格 + 品级外框 + +N + ▲/▼）
    const grid = el('div', 'bag-grid');
    if (activeBagTab === 'equip') {
      for (let i = start; i < start + BAG_PAGE_SIZE; i++) {
        const item = view.bag[i];
        if (!item) {
          const empty = el('div', 'inv-cell is-empty bag-cell');
          empty.setAttribute('aria-hidden', 'true');
          grid.appendChild(empty);
          continue;
        }
        const isSel = selectedUid === item.uid;
        const cell = button('', `inv-cell inv-rarity bag-cell${isSel ? ' is-selected' : ''}`);
        cell.dataset.rarity = item.rarity;
        cell.dataset.uid = item.uid;
        cell.setAttribute('aria-pressed', String(isSel));

        const def = EQUIPMENT_REGISTRY.items.get(item.itemId);
        const img = el('img', 'inv-item-icon');
        img.src = itemIconFor({ id: item.itemId, slot: item.slot, weaponType: def?.weaponType, armorType: def?.armorType, rarity: item.rarity });
        img.alt = item.name;
        img.draggable = false;
        cell.appendChild(img);

        if (item.enhance > 0) cell.appendChild(el('span', 'inv-cell-badge is-gold', `+${item.enhance}`));
        else if (item.amplify > 0) cell.appendChild(el('span', 'inv-cell-badge is-amplify', `+${item.amplify}`));
        setEquipmentEdge(cell, item.enhance || item.amplify);

        const inst = options.bag.find(item.uid);
        if (inst) {
          const cmp = compareItemWithEquipped(inst, options.bag);
          if (cmp.verdict === 'better') cell.appendChild(el('span', 'bag-cmp is-better', '▲'));
          else if (cmp.verdict === 'worse') cell.appendChild(el('span', 'bag-cmp is-worse', '▼'));
        }

        attachItemTooltip(cell, () => ({
          bag: options.bag,
          item,
          instance: inst,
        }));

        cell.addEventListener('click', () => selectEquipment(item.uid));
        const handleEquip = (ev: Event) => {
          ev.preventDefault();
          const res = equipFromBagSafely(options.bag, item.uid);
          notify(res.message);
          if (res.ok) selectedUid = item.uid;
          options.onChange?.();
          renderAll();
        };
        cell.addEventListener('contextmenu', handleEquip);
        cell.addEventListener('dblclick', handleEquip);
        grid.appendChild(cell);
      }
    } else {
      for (let i = start; i < start + BAG_PAGE_SIZE; i++) {
        const mat = view.materials[i];
        if (!mat) {
          const empty = el('div', 'inv-cell is-empty bag-cell');
          empty.setAttribute('aria-hidden', 'true');
          grid.appendChild(empty);
          continue;
        }
        const isSel = selectedMaterialId === mat.id;
        const cell = button('', `inv-cell inv-rarity bag-cell${isSel ? ' is-selected' : ''}`);
        cell.dataset.rarity = mat.rarity;
        cell.dataset.material = mat.id;

        const img = el('img', 'inv-item-icon');
        img.src = materialIconFor(mat.id);
        img.alt = mat.name;
        img.draggable = false;
        cell.append(img, el('span', 'inv-cell-badge', `×${formatNumber(mat.count)}`));

        attachItemTooltip(cell, () => ({
          bag: options.bag,
          material: {
            id: mat.id,
            name: mat.name,
            count: mat.count,
            rarity: mat.rarity,
            desc: mat.id === 'mat_enhance_guard' ? '强化失败会降级时，消耗 1 张保留当前等级。'
              : mat.id === 'mat_enhance_luck' ? '单次强化成功率提高 5 个百分点，满充能时不消耗。' : undefined,
          },
        }));

        cell.addEventListener('click', () => {
          selectedMaterialId = mat.id;
          selectedUid = null;
          notify(`${mat.name} ×${formatNumber(mat.count)}`);
          syncSelection();
        });
        grid.appendChild(cell);
      }
    }
    const pager = el('nav', 'bag-pager');
    pager.setAttribute('aria-label', '背包翻页');
    function pageButton(target: number, label: string, kind: string) {
      const btn = button('', 'bag-page ' + kind);
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.disabled = target < 0 || target >= pageCount;
      if (target === page && kind === 'dot') btn.setAttribute('aria-current', 'page');
      btn.onclick = () => {
        pages[activeBagTab] = target;
        selectedUid = selectedMaterialId = null;
        renderBag();
        bagSection.querySelector<HTMLButtonElement>('[aria-current="page"]')?.focus({ preventScroll: true });
      };
      pager.append(btn);
    }
    pageButton(page - 1, '上一页', 'prev');
    for (let i = 0; i < pageCount; i++) pageButton(i, '第 ' + (i + 1) + ' 页', 'dot');
    pageButton(page + 1, '下一页', 'next');
    bagSection.append(grid, pager);

    // 底部货币栏（金币 + 点券 + 整理）
    const walletBar = el('div', 'bag-wallet-bar');
    const goldSpan = el('span', 'bag-currency is-gold');
    const goldIcon = el('img', 'bag-cur-icon');
    goldIcon.src = materialIconFor('gold');
    goldIcon.alt = goldIcon.title = '金币';
    goldSpan.append(goldIcon, formatNumber(view.gold));
    walletBar.appendChild(goldSpan);
    if (options.wardrobe) {
      const ceraSpan = el('span', 'bag-currency is-cera');
      const ceraIcon = el('img', 'bag-cur-icon');
      ceraIcon.src = './assets/cash/cera.webp';
      ceraIcon.alt = ceraIcon.title = '点券';
      ceraSpan.append(ceraIcon, formatNumber(options.wardrobe.cera));
      walletBar.appendChild(ceraSpan);
    }
    const sortBtn = button('整理', 'btn btn-ghost btn-sm');
    sortBtn.addEventListener('click', sortBagItems);
    walletBar.appendChild(sortBtn);
    bagSection.appendChild(walletBar);

    syncSelection();
  }

  // 保留点击目标，避免第一次 click 重建节点后浏览器无法派发 dblclick。
  function selectEquipment(uid: string | null): void {
    selectedUid = uid;
    selectedMaterialId = null;
    syncSelection();
  }

  function syncSelection(): void {
    for (const slot of panel.querySelectorAll<HTMLElement>('.character-slot[data-slot], .bag-cell[data-uid], .bag-cell[data-material]')) {
      const selected = slot.dataset.material ? slot.dataset.material === selectedMaterialId : slot.dataset.uid === selectedUid;
      slot.classList.toggle('is-selected', selected);
      slot.setAttribute('aria-pressed', String(selected));
    }
    actionBar.replaceChildren();
    const selectedInst = selectedUid ? options.bag.find(selectedUid) : undefined;
    if (selectedInst) {
      const item = itemViewOf(selectedInst);
      const where = options.bag.whereIs(selectedInst.uid);
      const def = EQUIPMENT_REGISTRY.items.get(selectedInst.itemId);
      const nameSpan = el('span', `bag-sel-name inv-rarity ${item.nameClass}`, item.name);
      nameSpan.dataset.rarity = item.rarity;
      actionBar.appendChild(nameSpan);

      const btns = el('div', 'bag-sel-btns');
      if (where === 'bag') {
        const equipBtn = button('穿戴', 'btn btn-primary btn-sm');
        equipBtn.dataset.action = 'equip';
        equipBtn.addEventListener('click', () => {
          const res = equipFromBagSafely(options.bag, selectedInst.uid);
          notify(res.message);
          options.onChange?.();
          renderAll();
        });
        btns.appendChild(equipBtn);
      } else if (where) {
        const unequipBtn = button('脱下', 'btn btn-ghost btn-sm');
        unequipBtn.dataset.action = 'unequip';
        unequipBtn.addEventListener('click', () => {
          const res = unequipSafely(options.bag, where);
          notify(res.message);
          if (res.ok) selectedUid = selectedInst.uid;
          options.onChange?.();
          renderAll();
        });
        btns.appendChild(unequipBtn);
      }
      if (options.onOpenEnhance && def?.slot && ENHANCEABLE_SLOTS.includes(def.slot) && !selectedInst.redStat) {
        const enhBtn = button('去强化', 'btn btn-ghost btn-sm');
        enhBtn.addEventListener('click', () => {
          const uid = selectedInst.uid;
          close();
          options.onOpenEnhance?.(uid);
        });
        btns.appendChild(enhBtn);
      }
      actionBar.appendChild(btns);
    }
  }

  function renderAll(): void {
    syncTabs();
    renderPaper();
    renderStats();
    renderBag();
  }

  renderAll();
  mount.stagger();

  if (options.keyMode !== 'scene') {
    mount.addKeyHandler((event) => {
      if (event.target instanceof HTMLInputElement) return;
      if (isEscapeKey(event) || (options.keybinds && keybindsHave(options.keybinds, 'inventory', event.code))) {
        event.preventDefault();
        close();
      }
    });
  }
  closeBtn.focus({ preventScroll: true });

  return {
    refresh(): void {
      if (disposed) return;
      renderAll();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      hideItemTooltip();
      mount.dispose();
    },
  };
}
