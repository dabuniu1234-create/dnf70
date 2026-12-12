import { materialIconFor } from '../data/icons';
import { MATERIAL_LUYAN, MATERIAL_MAODUN, MATERIAL_WUSE } from '../sim/equipment';
import { el } from './dom';
import { formatNumber } from './inventory-data';

const names = {
  gold: '金币',
  [MATERIAL_LUYAN]: '炉岩碳',
  [MATERIAL_MAODUN]: '矛盾的结晶体',
  [MATERIAL_WUSE]: '无色小晶块',
};
type ResourceId = keyof typeof names;

export function resourceIcon(id: ResourceId) {
  const icon = el('img', 'resource-icon');
  icon.src = materialIconFor(id);
  icon.alt = icon.title = names[id];
  icon.draggable = false;
  return icon;
}

export function resourceAmount(id: ResourceId, value: number | string) {
  const node = el('span', 'resource-amount');
  node.dataset.material = id;
  node.title = names[id];
  node.append(resourceIcon(id), typeof value === 'number' ? formatNumber(value) : value);
  return node;
}

export function resourceCosts(id: ResourceId, material: number | string, gold: number | string) {
  const costs = el('span', 'resource-costs');
  costs.append(resourceAmount(id, material), resourceAmount('gold', gold));
  return costs;
}
