import { RARITY_COLORS, RARITY_LABELS, RARITY_ORDER, type Rarity } from '../sim/equipment';
import { button, el } from './dom';

const labels: Record<Rarity, string> = {
  white: '白装', blue: '蓝装', purple: '紫装', inherit: '传承', brave: '红装', pink: '粉装', ss: '史诗',
};

interface SaleSlot {
  uid: string;
  rarity: Rarity;
}

/** 快速横拖时浏览器可能跳过中间几格，补全同一行经过的装备。 */
export function sweptSlots(from: number, to: number, columns: number): number[] {
  if (Math.floor(from / columns) !== Math.floor(to / columns)) return [to];
  return Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + i * Math.sign(to - from));
}

/** 仅操作当前分类的格子，切换分类时共用已选实例集合。 */
export function saleControls(grid: HTMLElement, slots: SaleSlot[], sale: Set<string>, onChange: (index: number) => void) {
  const cells = Array.from(grid.querySelectorAll<HTMLButtonElement>('.trade-cell'));
  const bar = el('div', 'sale-qualities');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '按品级选择当前分类装备');
  const groups = RARITY_ORDER.map(rarity => {
    const group = slots.filter(slot => slot.rarity === rarity);
    const btn = button(labels[rarity], 'sale-quality');
    btn.style.setProperty('--quality', '#' + RARITY_COLORS[rarity].toString(16).padStart(6, '0'));
    btn.disabled = !group.length;
    btn.title = RARITY_LABELS[rarity] + ' · 当前分类 ' + group.length + ' 件';
    btn.addEventListener('click', () => {
      const add = !group.every(slot => sale.has(slot.uid));
      for (const { uid } of group) set(uid, add);
      update(add ? slots.indexOf(group[0]!) : -1);
    });
    bar.append(btn);
    return { btn, group };
  });

  function set(uid: string, add: boolean) {
    if (add) sale.add(uid);
    else sale.delete(uid);
  }

  function sync() {
    cells.forEach((cell, i) => cell.setAttribute('aria-pressed', String(sale.has(slots[i]!.uid))));
    for (const { btn, group } of groups) {
      const count = group.filter(slot => sale.has(slot.uid)).length;
      btn.setAttribute('aria-pressed', count === 0 ? 'false' : count === group.length ? 'true' : 'mixed');
    }
  }

  function update(index: number) {
    sync();
    onChange(index);
  }

  let drag: { id: number; first: number; last: number; add: boolean; columns: number; start: number; pitch: number } | undefined;
  let suppressClick = false;
  grid.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || drag) return;
    suppressClick = false;
    const cell = (event.target as HTMLElement).closest<HTMLButtonElement>('.trade-cell');
    if (!cell) return;
    const first = Number(cell.dataset.index);
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const rect = cell.getBoundingClientRect();
    const pitch = rect.width + parseFloat(getComputedStyle(grid).columnGap);
    drag = { id: event.pointerId, first, last: first, add: !sale.has(slots[first]!.uid),
      columns, start: rect.left - (first % columns) * pitch, pitch };
    cell.setPointerCapture(event.pointerId);
  });

  function paint(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    const { first, last, add, columns, start, pitch } = drag;
    const rect = cells[first]!.getBoundingClientRect();
    const rowPitch = rect.height + parseFloat(getComputedStyle(grid).rowGap);
    const row = Math.floor(first / columns) + Math.round((event.clientY - rect.top - rect.height / 2) / rowPitch);
    if (row < 0 || row * columns >= slots.length) return;
    const col = Math.max(0, Math.min(columns - 1, Math.floor((event.clientX - start) / pitch)));
    const next = Math.min(slots.length - 1, row * columns + col);
    if (next === last) return;
    suppressClick = true;
    set(slots[first]!.uid, add);
    for (const index of sweptSlots(last, next, columns)) set(slots[index]!.uid, add);
    drag.last = next;
    update(next);
  }

  grid.addEventListener('pointermove', paint);
  grid.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    paint(event);
    drag = undefined;
  });
  const cancel = (event: PointerEvent) => { if (drag?.id === event.pointerId) drag = undefined; };
  grid.addEventListener('pointercancel', cancel);
  grid.addEventListener('lostpointercapture', cancel);
  cells.forEach((cell, index) => cell.addEventListener('click', event => {
    if (suppressClick && event.detail !== 0) return;
    const { uid } = slots[index]!;
    set(uid, !sale.has(uid));
    update(index);
  }));
  sync();
  return bar;
}
