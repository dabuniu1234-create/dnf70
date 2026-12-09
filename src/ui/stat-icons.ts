import { el } from './dom';

export type StatIconKind =
  | 'hp'
  | 'mp'
  | 'str'
  | 'int'
  | 'vit'
  | 'spr'
  | 'physicalAtk'
  | 'magicalAtk'
  | 'independent'
  | 'pdef'
  | 'mdef'
  | 'fatigue'
  | 'pcrit'
  | 'mcrit'
  | 'aspd'
  | 'cast'
  | 'mspd'
  | 'hit'
  | 'evade'
  | 'antiMagic'
  | 'weaponElement'
  | 'ignoreAtk'
  | 'damagePct'
  | 'additionalPct'
  | 'fire'
  | 'ice'
  | 'light'
  | 'dark';

interface StatIconSpec {
  color: string;
  paths: readonly string[];
  fill?: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const STAT_ICON_SPECS: Readonly<Record<StatIconKind, StatIconSpec>> = {
  hp: {
    color: '#f06568',
    fill: 'rgba(240,101,104,0.22)',
    paths: ['M8 14s-5.2-3.4-5.2-7.1A3.1 3.1 0 0 1 8 4.7a3.1 3.1 0 0 1 5.2 2.2C13.2 10.6 8 14 8 14z'],
  },
  mp: {
    color: '#5ea3ff',
    fill: 'rgba(94,163,255,0.22)',
    paths: ['M8 2.2C8 2.2 3.5 7.4 3.5 10.2a4.5 4.5 0 0 0 9 0C12.5 7.4 8 2.2 8 2.2z', 'M6.3 11.4a2.2 2.2 0 0 0 1.8 1.3'],
  },
  str: {
    color: '#f59e4b',
    fill: 'rgba(245,158,75,0.2)',
    paths: ['M4.5 9.5V6.2a1.2 1.2 0 0 1 2.3 0v1.3h1V5.2a1.2 1.2 0 0 1 2.2 0v2.3h1V6a1.1 1.1 0 0 1 2 0v4.3c0 2.2-1.7 3.7-4.1 3.7H7.4c-1.8 0-2.9-1.1-2.9-2.9V9.5z'],
  },
  int: {
    color: '#a982ff',
    fill: 'rgba(169,130,255,0.2)',
    paths: ['M8 2l1.6 4.1L14 7.7l-4.4 1.6L8 13.5 6.4 9.3 2 7.7l4.4-1.6z'],
  },
  vit: {
    color: '#e0a958',
    fill: 'rgba(224,169,88,0.18)',
    paths: ['M8 2.2l5 1.9v4.2c0 3.1-2.1 5.1-5 5.9-2.9-.8-5-2.8-5-5.9V4.1z', 'M8 5.5v4.8 M5.6 7.9h4.8'],
  },
  spr: {
    color: '#6be0c8',
    fill: 'rgba(107,224,200,0.18)',
    paths: ['M8 3.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6z', 'M8 5.4l1.3 2.6L8 10.6 6.7 8z'],
  },
  physicalAtk: {
    color: '#ff7d5c',
    fill: 'rgba(255,125,92,0.18)',
    paths: ['M3 13l7.5-7.5 2-2.5-2.5 2L2.5 12.5z', 'M13 13L5.5 5.5l-2-2.5 2.5 2L13.5 12.5z', 'M4.5 10.5l1.5 1.5 M11.5 10.5L10 12'],
  },
  magicalAtk: {
    color: '#8cb4ff',
    fill: 'rgba(140,180,255,0.18)',
    paths: ['M3.5 13.5l7.2-7.2', 'M11.2 3.2l.8 1.6 1.8.3-1.3 1.2.3 1.8-1.6-.9-1.6.9.3-1.8-1.3-1.2 1.8-.3z'],
  },
  independent: {
    color: '#ffd466',
    fill: 'rgba(255,212,102,0.2)',
    paths: ['M9.3 2L4.2 8.7h3.6L6.7 14l5.1-6.7H8.2z'],
  },
  pdef: {
    color: '#9fb2c9',
    fill: 'rgba(159,178,201,0.2)',
    paths: ['M8 2.2l4.8 1.8v4c0 3.2-2 5.2-4.8 6-2.8-.8-4.8-2.8-4.8-6V4z', 'M8 2.2v11.8'],
  },
  mdef: {
    color: '#7eb5ff',
    fill: 'rgba(126,181,255,0.2)',
    paths: ['M8 2.2l4.8 1.8v4c0 3.2-2 5.2-4.8 6-2.8-.8-4.8-2.8-4.8-6V4z', 'M8 5.2l2.2 2.8L8 10.8 5.8 8z'],
  },
  fatigue: {
    color: '#7be08a',
    fill: 'rgba(123,224,138,0.18)',
    paths: ['M3.5 9.5a4.5 4.5 0 0 1 9 0', 'M8 5v4.5l2.5 1.5 M2.5 12.5h11'],
  },
  pcrit: {
    color: '#ff6e54',
    fill: 'rgba(255,110,84,0.2)',
    paths: ['M8 1.8l1.7 3.7 3.9-.6-1.9 3.4 2.6 2.8-3.8-.2-1.4 3.5L7.6 11l-3.8.5 2.4-3-2-3.3 3.8.5z'],
  },
  mcrit: {
    color: '#c48aff',
    fill: 'rgba(196,138,255,0.2)',
    paths: ['M8 1.8l1.7 3.7 3.9-.6-1.9 3.4 2.6 2.8-3.8-.2-1.4 3.5L7.6 11l-3.8.5 2.4-3-2-3.3 3.8.5z'],
  },
  aspd: {
    color: '#f7c368',
    paths: ['M2.5 5.5h7.5a1.5 1.5 0 1 0-1.5-1.5', 'M2 8.5h10.5a1.5 1.5 0 1 1-1.5 1.5', 'M4 11.5h5'],
  },
  cast: {
    color: '#6fd4ff',
    fill: 'rgba(111,212,255,0.18)',
    paths: ['M4.5 2.5h7 M4.5 13.5h7', 'M5 2.5c0 3 3 3.8 3 5.5S5 10.5 5 13.5 M11 2.5c0 3-3 3.8-3 5.5s3 2.5 3 5.5'],
  },
  mspd: {
    color: '#7ee0a8',
    fill: 'rgba(126,224,168,0.18)',
    paths: ['M3 11.5c3.5-.4 6.8-3 8.5-7 1.3 2.6 1 5.6-.8 7.5H3z', 'M2.5 13.5h9'],
  },
  hit: {
    color: '#f0cf7b',
    paths: ['M8 3.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6z', 'M8 1.6v2.2 M8 12.2v2.2 M1.6 8h2.2 M12.2 8h2.2 M8 7.2a.8.8 0 1 0 0 1.6'],
  },
  evade: {
    color: '#9bdcf5',
    fill: 'rgba(155,220,245,0.18)',
    paths: ['M3 12c1.2-5 5-7.8 9.8-8.2-.8 2.8-2.6 4.8-5.3 5.7 1.2.4 2.5.3 3.8-.3-1.4 2-4 3-8.3 2.8z'],
  },
  antiMagic: {
    color: '#d88bff',
    fill: 'rgba(216,139,255,0.18)',
    paths: ['M8 2.4l5 2.9v5.4L8 13.6l-5-2.9V5.3z', 'M8 5.2l2.6 4.4H5.4z'],
  },
  weaponElement: {
    color: '#e8c67d',
    fill: 'rgba(232,198,125,0.2)',
    paths: ['M8 2.2l4.8 5.8L8 13.8 3.2 8z', 'M3.2 8h9.6'],
  },
  ignoreAtk: {
    color: '#ff9673',
    fill: 'rgba(255,150,115,0.2)',
    paths: ['M3 13L13 3 M9 3h4v4', 'M4.5 6.5L9.5 11.5'],
  },
  damagePct: {
    color: '#ffb84d',
    fill: 'rgba(255,184,77,0.2)',
    paths: ['M3 11.5L4.2 5l3.8 3 3.8-3 1.2 6.5z', 'M3 13.5h10'],
  },
  additionalPct: {
    color: '#d8e5ff',
    fill: 'rgba(216,229,255,0.18)',
    paths: ['M3.5 10.5L9.5 4.5l2 2-6 6z', 'M7 12.5l5.5-5.5'],
  },
  fire: {
    color: '#ff6d4a',
    fill: 'rgba(255,109,74,0.24)',
    paths: ['M8.4 2.2c.6 2.3-1.8 3.4-1.4 5.5.8-.5 1.3-1.2 1.6-2 1.6 1.2 2.7 3 2.7 4.7a3.8 3.8 0 1 1-7.6 0c0-2.5 2-4.6 4.7-8.2z'],
  },
  ice: {
    color: '#63d4ff',
    paths: ['M8 2v12 M2.8 5l10.4 6 M13.2 5L2.8 11', 'M6.5 3.3L8 4.6l1.5-1.3 M6.5 12.7L8 11.4l1.5 1.3'],
  },
  light: {
    color: '#ffe169',
    fill: 'rgba(255,225,105,0.22)',
    paths: ['M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M8 1.8v1.6 M8 12.6v1.6 M1.8 8h1.6 M12.6 8h1.6 M3.6 3.6l1.1 1.1 M11.3 11.3l1.1 1.1 M12.4 3.6l-1.1 1.1 M4.7 11.3l-1.1 1.1'],
  },
  dark: {
    color: '#b47bff',
    fill: 'rgba(180,123,255,0.22)',
    paths: ['M10.8 2.8A5.4 5.4 0 1 0 13.2 11a4.4 4.4 0 0 1-2.4-8.2z'],
  },
};

export function statIcon(kind: StatIconKind): HTMLElement {
  const spec = STAT_ICON_SPECS[kind];
  const badge = el('span', 'stat-icon-badge');
  badge.style.setProperty('--stat-color', spec.color);
  badge.setAttribute('aria-hidden', 'true');

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.classList.add('stat-icon-svg');

  spec.paths.forEach((d, idx) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke', spec.color);
    path.setAttribute('stroke-width', '1.45');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    if (idx === 0 && spec.fill) path.setAttribute('fill', spec.fill);
    svg.appendChild(path);
  });

  badge.appendChild(svg);
  return badge;
}
