export type PreviewWeapon = 'sword' | 'hook' | 'katana' | 'pistol' | 'twins' | 'cannon' | 'carbine' | 'wand' | 'staff' | 'spear' | 'broom' | 'fists' | 'cross' | 'totem' | 'axe' | 'scythe';
export type PreviewDetail = 'seal' | 'spirit' | 'phantom' | 'scarf' | 'hat' | 'harness' | 'drone' | 'cartridges' | 'lantern' | 'crystal' | 'owl' | 'runes' | 'goggles' | 'doll' | 'beads' | 'gauntlets' | 'vials' | 'sash' | 'shield' | 'wrappings' | 'talismans' | 'corruption';

export interface PreviewDesign {
  readonly outfit: 'coat' | 'plate' | 'robe' | 'wrap';
  readonly weapon: PreviewWeapon;
  readonly detail: PreviewDetail;
  readonly cloth: string;
  readonly trim: string;
  readonly hair: string;
  readonly hairStyle: 'spikes' | 'tail' | 'long' | 'cropped' | 'bob';
  /** 肩宽比例与重心姿势按职业形象设定。 */
  readonly build: number;
}

/** 编制自职业规划里的 25 套原创外观。已有三职继续用各自的战斗动作帧。 */
export const PREVIEW_DESIGNS: Readonly<Record<string, PreviewDesign>> = {
  sword: { outfit: 'coat', weapon: 'sword', detail: 'seal', cloth: '#3a3442', trim: '#dcaf70', hair: '#dfd7d8', hairStyle: 'spikes', build: 1 },
  'sword-female': { outfit: 'coat', weapon: 'sword', detail: 'seal', cloth: '#54354c', trim: '#f0b878', hair: '#e4d9de', hairStyle: 'long', build: 0.84 },
  'soul-bender': { outfit: 'robe', weapon: 'hook', detail: 'spirit', cloth: '#523653', trim: '#a7e8a4', hair: '#d8d3e6', hairStyle: 'long', build: 0.9 },
  ghostblade: { outfit: 'coat', weapon: 'katana', detail: 'phantom', cloth: '#314965', trim: '#88f0e2', hair: '#d1e3ec', hairStyle: 'spikes', build: 0.94 },
  gun: { outfit: 'coat', weapon: 'pistol', detail: 'scarf', cloth: '#674538', trim: '#e47d69', hair: '#c4a68b', hairStyle: 'tail', build: 0.8 },
  'gun-male': { outfit: 'coat', weapon: 'pistol', detail: 'scarf', cloth: '#513c38', trim: '#e8936e', hair: '#d2c3b0', hairStyle: 'spikes', build: 0.98 },
  ranger: { outfit: 'coat', weapon: 'twins', detail: 'hat', cloth: '#24515b', trim: '#bad7d7', hair: '#383447', hairStyle: 'long', build: 0.84 },
  launcher: { outfit: 'plate', weapon: 'cannon', detail: 'harness', cloth: '#3b343b', trim: '#e4a74c', hair: '#a9554a', hairStyle: 'tail', build: 1.14 },
  mechanic: { outfit: 'wrap', weapon: 'pistol', detail: 'drone', cloth: '#517464', trim: '#efbd67', hair: '#b1a6bb', hairStyle: 'tail', build: 0.82 },
  spitfire: { outfit: 'coat', weapon: 'carbine', detail: 'cartridges', cloth: '#35496b', trim: '#c39aef', hair: '#52425d', hairStyle: 'bob', build: 0.85 },
  paramedic: { outfit: 'plate', weapon: 'carbine', detail: 'lantern', cloth: '#c7b69a', trim: '#f8c26c', hair: '#edc994', hairStyle: 'tail', build: 0.9 },
  mage: { outfit: 'coat', weapon: 'wand', detail: 'runes', cloth: '#634970', trim: '#c594f1', hair: '#533b50', hairStyle: 'tail', build: 0.72 },
  'mage-male': { outfit: 'coat', weapon: 'staff', detail: 'crystal', cloth: '#3c436b', trim: '#8cc7ff', hair: '#453e59', hairStyle: 'cropped', build: 0.86 },
  elementalist: { outfit: 'robe', weapon: 'staff', detail: 'crystal', cloth: '#355180', trim: '#8cd8ff', hair: '#51496e', hairStyle: 'long', build: 0.78 },
  summoner: { outfit: 'robe', weapon: 'staff', detail: 'owl', cloth: '#526f58', trim: '#d7d38e', hair: '#a98863', hairStyle: 'long', build: 0.74 },
  'battle-mage': { outfit: 'plate', weapon: 'spear', detail: 'runes', cloth: '#7b5245', trim: '#ffd184', hair: '#7e4e4e', hairStyle: 'cropped', build: 0.84 },
  witch: { outfit: 'coat', weapon: 'broom', detail: 'goggles', cloth: '#875b32', trim: '#ffc471', hair: '#bc916b', hairStyle: 'tail', build: 0.77 },
  enchantress: { outfit: 'robe', weapon: 'wand', detail: 'doll', cloth: '#71384b', trim: '#f19ba7', hair: '#b7aabb', hairStyle: 'bob', build: 0.74 },
  fighter: { outfit: 'wrap', weapon: 'fists', detail: 'wrappings', cloth: '#754138', trim: '#cab397', hair: '#3e302d', hairStyle: 'cropped', build: 1.09 },
  'fighter-female': { outfit: 'wrap', weapon: 'fists', detail: 'wrappings', cloth: '#7d3a3a', trim: '#e6c59c', hair: '#3d2d2a', hairStyle: 'tail', build: 0.84 },
  'nen-master': { outfit: 'wrap', weapon: 'fists', detail: 'beads', cloth: '#c6ba94', trim: '#84e9cb', hair: '#a69581', hairStyle: 'cropped', build: 1.02 },
  striker: { outfit: 'wrap', weapon: 'fists', detail: 'gauntlets', cloth: '#973c35', trim: '#f29c71', hair: '#543431', hairStyle: 'spikes', build: 1.03 },
  brawler: { outfit: 'coat', weapon: 'fists', detail: 'vials', cloth: '#5a6244', trim: '#bab1e2', hair: '#4e3e38', hairStyle: 'cropped', build: 1.15 },
  grappler: { outfit: 'wrap', weapon: 'fists', detail: 'sash', cloth: '#374d70', trim: '#e8d4a7', hair: '#373342', hairStyle: 'cropped', build: 1.22 },
  priest: { outfit: 'coat', weapon: 'cross', detail: 'sash', cloth: '#4c515d', trim: '#d8c5a4', hair: '#9c826c', hairStyle: 'cropped', build: 1.13 },
  'priest-female': { outfit: 'robe', weapon: 'staff', detail: 'sash', cloth: '#56596e', trim: '#f2d99b', hair: '#d6bc98', hairStyle: 'long', build: 0.86 },
  crusader: { outfit: 'plate', weapon: 'cross', detail: 'shield', cloth: '#c6b985', trim: '#f8d988', hair: '#d3b684', hairStyle: 'cropped', build: 1.22 },
  infighter: { outfit: 'wrap', weapon: 'totem', detail: 'wrappings', cloth: '#3c6c94', trim: '#d9c3a8', hair: '#593c34', hairStyle: 'spikes', build: 1.11 },
  exorcist: { outfit: 'robe', weapon: 'axe', detail: 'talismans', cloth: '#814c44', trim: '#e5cb90', hair: '#624642', hairStyle: 'long', build: 1.18 },
  avenger: { outfit: 'coat', weapon: 'scythe', detail: 'corruption', cloth: '#423547', trim: '#c48cf1', hair: '#c1bdcc', hairStyle: 'spikes', build: 1.08 },
};

/** 已完成 4 帧站立 / 行走 / 跑动像素图集（public/assets/actors/{id}-{idle,walk,move}.png）的新职业 ID */
export const ROSTER_MOTION_ART_IDS = [
  'sword',
  'sword-female',
  'soul-bender',
  'ghostblade',
  'gun',
  'gun-male',
  'ranger',
  'launcher',
  'mechanic',
  'spitfire',
  'paramedic',
  'mage',
  'mage-male',
  'elementalist',
  'summoner',
  'battle-mage',
  'witch',
  'enchantress',
  'fighter',
  'fighter-female',
  'nen-master',
  'striker',
  'brawler',
  'grappler',
  'priest',
  'priest-female',
  'crusader',
  'infighter',
  'exorcist',
  'avenger',
] as const;

const ROSTER_MOTION_ART_SET = new Set<string>(ROSTER_MOTION_ART_IDS);

export function hasRosterMotionArt(id: string): boolean {
  return ROSTER_MOTION_ART_SET.has(id);
}
