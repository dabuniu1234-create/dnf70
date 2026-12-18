import { EQUIPMENT_REGISTRY } from '../../data/equipment';
import { EMBLEMS } from '../../data/equipment/specialty';
import { itemIconFor, materialIconFor } from '../../data/icons';
import { setEquipmentEdge } from '../equipment-edge';
import {
  buyItem, buyPrice, ENCHANT_CARD_PRICE, canEnchant, DEFAULT_BAG_CAPACITY, disassembleItem, disassembleYield, MATERIAL_WUSE, SLOT_LABELS,
  type EquipmentBag, type ItemDef,
} from '../../sim/equipment';
import { button, el } from '../dom';
import { describeLayer } from '../inventory-data';
import {
  applyTradeResult, describeEnchant, listDisassemblable, listEnchantable, shopCategory, type NpcItemEntry,
} from '../npc-dialog-data';
import { resourceAmount } from '../resource-amount';

export const SERVICE_TITLES = {
  enchant: '装备附魔', disassemble: '装备分解', emblems: '徽章商城', jewelry: '魔法饰品商城',
};
export type Service = keyof typeof SERVICE_TITLES;

function image(src: string) {
  const icon = el('img');
  icon.src = src;
  icon.alt = '';
  icon.draggable = false;
  return icon;
}

function art(def: ItemDef) {
  const frame = el('span', 'service-art');
  frame.append(image(itemIconFor(def)));
  return frame;
}

function title(def: ItemDef) {
  const name = el('strong', 'inv-rarity service-name', def.name);
  name.dataset.rarity = def.rarity;
  return name;
}

function tabs(labels: string[], select: (label: string) => void) {
  const nav = el('nav', 'character-tabs service-tabs');
  nav.style.gridTemplateColumns = 'repeat(' + labels.length + ', minmax(0, 1fr))';
  for (const label of labels) {
    const tab = button(label, 'character-tab');
    tab.onclick = () => {
      for (const child of nav.children) {
        child.classList.toggle('is-active', child === tab);
        child.setAttribute('aria-pressed', String(child === tab));
      }
      select(label);
    };
    nav.append(tab);
  }
  nav.querySelector('button')?.click();
  return nav;
}

export function renderNpcService(root: HTMLElement, service: Service, bag: EquipmentBag, nextUid: () => string): void {
  const body = el('div', 'service-body');
  body.dataset.service = service;
  const browse = el('section', 'service-browse');
  const grid = el('div', 'service-grid');
  const detail = el('section', 'service-detail');
  const status = el('div', 'service-status');
  status.setAttribute('role', 'status');
  const footer = el('div', 'service-footer');
  const balance = el('div', 'service-balance');
  const price = el('div', 'service-price');
  const submit = button('', 'repair-submit');
  footer.append(balance, status, price, submit);
  body.append(browse, detail, footer);
  root.append(body);

  function reset() {
    grid.replaceChildren();
    grid.scrollTop = 0;
    detail.replaceChildren();
    price.replaceChildren();
    submit.disabled = true;
    submit.onclick = null;
  }

  function addCell(cell: HTMLButtonElement, show: () => void) {
    cell.onclick = () => {
      status.textContent = '';
      for (const child of grid.children) child.setAttribute('aria-pressed', String(child === cell));
      detail.replaceChildren();
      show();
    };
    grid.append(cell);
  }

  function emblemShop() {
    const updateWallet = () => balance.replaceChildren('持有', resourceAmount('gold', bag.wallet.gold));
    updateWallet();
    function inspect(def: ItemDef) {
      const fee = buyPrice(def);
      detail.append(art(def), title(def), el('span', 'service-meta', 'LV' + def.level + ' ' + SLOT_LABELS[def.slot!]));
      const stats = el('div', 'service-stats');
      for (const line of describeLayer(def.layer)) stats.append(el('span', '', line));
      detail.append(stats);
      price.replaceChildren('单价', resourceAmount('gold', fee));
      const full = bag.list().length >= DEFAULT_BAG_CAPACITY;
      submit.disabled = full || bag.wallet.gold < fee;
      submit.textContent = full ? '背包已满' : bag.wallet.gold < fee ? '金币不足' : '购买';
      submit.onclick = () => {
        if (submit.disabled) return;
        const base = nextUid();
        let uid = base;
        for (let suffix = 1; bag.find(uid); suffix++) uid = base + '_' + suffix;
        const result = buyItem(bag.state, bag.wallet, def, uid);
        if (!result.ok) {
          status.textContent = result.reason ?? '购买失败';
          return;
        }
        applyTradeResult(bag, result);
        updateWallet();
        status.textContent = '已放入背包 · ' + def.name;
        detail.replaceChildren();
        inspect(def);
      };
    }
    const nav = tabs(['全部', '攻击', '防御'], filter => {
      reset();
      for (const def of EMBLEMS) {
        const group = def.layer.str || def.layer.int ? '攻击' : '防御';
        if (filter !== '全部' && filter !== group) continue;
        const cell = button('', 'service-product');
        cell.append(art(def), title(def), resourceAmount('gold', buyPrice(def)));
        addCell(cell, () => inspect(def));
      }
      grid.querySelector('button')?.click();
    });
    browse.append(nav, grid);
  }


  if (service === 'emblems') return emblemShop();
  const labels = ['全部', '武器', '防具', '首饰', '特殊'];
  if (service === 'jewelry') {
    const nav = tabs(labels, filter => {
      reset();
      for (const card of EQUIPMENT_REGISTRY.enchants.values()) {
        if (filter !== '全部' && !card.slots.some(slot => shopCategory(slot) === filter)) continue;
        const effect = describeEnchant(card).join(' · ') || card.name;
        const slots = card.slots.map(slot => SLOT_LABELS[slot]).join(' / ');
        const cardArt = () => {
          const frame = el('span', 'service-art');
          frame.append(image(materialIconFor(card.id)));
          return frame;
        };
        const name = () => {
          const label = el('strong', 'inv-rarity service-name', effect);
          label.dataset.rarity = 'purple';
          return label;
        };
        const cell = button('', 'service-product');
        cell.append(cardArt(), name(), el('span', 'service-meta', slots), resourceAmount('gold', ENCHANT_CARD_PRICE));
        addCell(cell, () => {
          const count = el('span', 'service-current');
          detail.append(cardArt(), name(), el('span', 'service-meta', '附魔卡 · ' + slots), count);
          price.replaceChildren('单价', resourceAmount('gold', ENCHANT_CARD_PRICE));
          const refresh = () => {
            balance.replaceChildren('持有', resourceAmount('gold', bag.wallet.gold));
            count.textContent = '已持有 ' + (bag.wallet.materials[card.id] ?? 0) + ' 张';
            submit.disabled = bag.wallet.gold < ENCHANT_CARD_PRICE;
            submit.textContent = submit.disabled ? '金币不足' : '购买';
          };
          refresh();
          submit.onclick = () => {
            status.textContent = bag.buyEnchantCard(card.id) ? '已放入材料栏 · ' + card.name : '金币不足';
            refresh();
          };
        });
      }
      grid.querySelector('button')?.click();
    });
    browse.append(nav, grid);
    return;
  }

  const enchanting = service === 'enchant';
  if (enchanting) balance.textContent = '附魔卡片';
  const entries = () => enchanting ? listEnchantable(bag) : listDisassemblable(bag);
  function showItem(entry: NpcItemEntry, filter: string) {
    const { def, instance, equipped } = entry;
    const item = el('div', 'service-item');
    const identity = el('div');
    identity.append(title(def), el('div', 'service-meta', 'LV' + def.level + ' ' + entry.view.slotLabel + (equipped ? ' · 已穿戴' : ' · 背包')));
    const icon = art(def);
    setEquipmentEdge(icon, instance.amplify || instance.enhance);
    item.append(icon, identity);
    detail.append(item);
    if (!enchanting) {
      const amount = disassembleYield(def);
      const yieldLine = el('div', 'service-yield', '分解获得');
      yieldLine.append(resourceAmount(MATERIAL_WUSE, amount));
      const warning = el('p', 'service-warning', '分解后装备将消失');
      detail.append(yieldLine, warning);
      submit.disabled = false;
      submit.textContent = '分解';
      let armed = false;
      submit.onclick = () => {
        if (!armed) {
          armed = true;
          submit.textContent = '确认分解';
          warning.textContent = '确定分解「' + entry.view.name + '」？';
          return;
        }
        const result = disassembleItem(bag.state, bag.wallet, instance.uid, EQUIPMENT_REGISTRY);
        if (!result.ok) {
          status.textContent = result.reason ?? '分解失败';
          return;
        }
        applyTradeResult(bag, result);
        draw(filter);
        status.replaceChildren('分解成功', resourceAmount(MATERIAL_WUSE, '+' + result.amount));
      };
      return;
    }
    const before = el('div', 'service-current', '当前附魔 · ' + (entry.view.enchantName ?? '无'));
    const cards = el('div', 'service-cards');
    detail.append(before, cards);
    submit.textContent = '选择附魔卡';
    submit.disabled = true;
    price.replaceChildren();
    let owned = false;
    for (const card of EQUIPMENT_REGISTRY.enchants.values()) {
      if (!canEnchant(instance, def, card).ok) continue;
      const pick = button('', 'service-card');
      pick.setAttribute('aria-pressed', 'false');
      const effect = describeEnchant(card).join(' · ');
      const count = bag.wallet.materials[card.id] ?? 0;
      owned ||= count > 0;
      pick.disabled = !count;
      pick.append(image(materialIconFor(card.id)), el('span', '', (effect || card.name) + ' ×' + count));
      pick.title = card.name;
      pick.onclick = () => {
        for (const child of cards.children) child.setAttribute('aria-pressed', String(child === pick));
        const same = instance.enchantId === card.id;
        submit.disabled = same;
        submit.textContent = same ? '已附魔' : instance.enchantId ? '覆盖附魔' : '确认附魔';
        price.textContent = effect;
        status.textContent = '';
        submit.onclick = () => {
          try {
            bag.enchant(instance.uid, card.id);
          } catch (error) {
            status.textContent = error instanceof Error ? error.message : '附魔失败';
            return;
          }
          draw(filter, instance.uid);
          status.textContent = '附魔成功 · ' + card.name;
        };
      };
      cards.append(pick);
    }
    if (!owned) status.textContent = '请前往魔法饰品商城购买适用卡片';
  }

  function draw(filter: string, focusUid?: string) {
    reset();
    status.textContent = '';
    if (!enchanting) balance.replaceChildren('持有', resourceAmount(MATERIAL_WUSE, bag.wallet.materials[MATERIAL_WUSE] ?? 0));
    let focus: HTMLButtonElement | undefined;
    for (const entry of entries()) {
      if (filter !== '全部' && shopCategory(entry.def.slot) !== filter) continue;
      const cell = button('', 'service-cell');
      cell.title = entry.view.name;
      cell.setAttribute('aria-label', entry.view.name + (entry.equipped ? ' 已穿戴' : ''));
      cell.append(art(entry.def));
      if (entry.equipped) cell.append(el('span', 'service-worn', '穿'));
      const level = entry.instance.amplify || entry.instance.enhance;
      setEquipmentEdge(cell, level);
      if (level) cell.append(el('span', 'service-plus', '+' + level));
      if (entry.view.enchantName) cell.title += ' · ' + entry.view.enchantName;
      addCell(cell, () => showItem(entry, filter));
      if (focusUid === entry.instance.uid) focus = cell;
    }
    const first = focus ?? grid.querySelector('button');
    if (first) first.click();
    else {
      detail.append(el('p', 'service-meta', enchanting ? '暂无可附魔装备' : '背包中暂无可分解装备'));
      submit.textContent = enchanting ? '附魔' : '分解';
    }
  }
  browse.append(tabs(labels, draw), grid);
}
