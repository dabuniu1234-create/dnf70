import './equipment-edge.css';

/** Only the frame changes. Preserve the original item artwork and rarity data. */
export function equipmentEdgeStyle(level: number) {
  if (level < 10) return null;
  const step = Math.min(25, level) - 10;
  return {
    color: level >= 15 ? '#ffb617' : level >= 13 ? '#ff3948' : level >= 12 ? '#48aaff' : '#9ecfff',
    opacity: Math.min(1, .4 + .09 * step),
    duration: 4.6 / (1 + step * .17),
    size: 6 + step * .65,
  };
}

export function setEquipmentEdge(host: HTMLElement, level: number) {
  const style = equipmentEdgeStyle(level);
  let edge = host.querySelector<HTMLElement>(':scope > .gear-edge');
  if (!style) {
    edge?.remove();
    host.classList.remove('has-gear-edge');
    return;
  }
  if (!edge) {
    edge = document.createElement('span');
    edge.className = 'gear-edge';
    edge.setAttribute('aria-hidden', 'true');
    host.classList.add('has-gear-edge');
    host.appendChild(edge);
  }
  edge.style.color = style.color;
  edge.style.opacity = String(style.opacity);
  edge.style.setProperty('--orbit', style.duration + 's');
  edge.style.setProperty('--spark', style.size + 'px');
}
