import { VILLAGE, BELL } from '../sim/village-route';
import { exitDirection, roomGrid } from '../sim/dungeon-layout';

/** 只连接相邻的两个房间，保留 DOM 中的通关顺序。 */
export function placeRoom(node: HTMLElement, index: number, count: number, dungeonId?: string): void {
  const { col, row } = roomGrid(index, dungeonId);
  node.style.gridColumn = String(col + 1);
  node.style.gridRow = String(count < 3 ? 1 : row + 1);
  if (count >= 3 && row === 0) node.dataset.upper = '';
  if (!index) return;
  if (dungeonId === 'pirates-train' || dungeonId === VILLAGE) {
    if (dungeonId === VILLAGE && index === BELL) node.dataset.bell = '';
    if (row === 1 && col === 2) node.dataset.upper = '';
    node.dataset.from = row === 1 ? 'left' : row === 0 ? 'bottom' : 'top';
    return;
  }
  const direction = exitDirection(index - 1);
  node.dataset.from = direction === 'right' ? 'left' : direction === 'down' ? 'top' : 'bottom';
}
