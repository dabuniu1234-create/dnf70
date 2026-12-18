import { CITY, KINGDOM, cityRooms, kingdomRooms } from '../../sim/otherworld';
import { VILLAGE_ROUTE } from '../../sim/village-route';
import { PIRATE_ROUTE } from '../../sim/pirate-route';
/**
 * 场景主题（每副本一套配色 + 结构参数）。
 *
 * 全部是 0xRRGGBB 的整数颜色，像素层生成器（sky.ts / mid.ts / floor.ts）按这些参数画：
 * - sky：竖向抖动渐变 + 可选星星 / 月亮 / 云；        - far：远景剪影（山脊 / 城市轮廓 / 森林 / 桅杆…），视差最慢；
 * - mid：中景建筑（墙面 / 窗 / 灯笼 / 摊位棚…），底边贴在地面后缘； - floor：地面砖石 / 木板 / 钢板 + 前沿裙边；
 * - fog：可选的前景雾带（在角色之上缓慢漂移）。
 * 这里只放数据，不碰 phaser。
 */

export type FarKind = 'ridges' | 'city' | 'forest' | 'masts' | 'hills' | 'spires';

export type MidKind = 'station' | 'train' | 'dojo' | 'village' | 'ruins' | 'forest' | 'shops' | 'gate';

export type FloorKind = 'stones' | 'bricks' | 'planks' | 'metal' | 'dirt';

export interface SkySpec {
  top: number;
  bottom: number;
  /** 渐变色阶数，省略时逐行平滑过渡 */
  levels?: number;
  stars?: { density: number; color: number; bright: number };
  moon?: { x: number; y: number; radius: number; color: number; glow: number };
  clouds?: { color: number; alpha: number; count: number; yMin: number; yMax: number; scale: number };
}

export interface FarSpec {
  kind: FarKind;
  /** 前层剪影色 */
  color: number;
  /** 后层剪影色（更淡 / 更远） */
  color2: number;
  /** 剪影最大高度（像素，从层底算） */
  height: number;
  /** 地平线色（masts / hills 用） */
  horizon?: number;
  /** 细节点缀色（窗户灯 / 树叶高光） */
  detail?: number;
}

export interface MidSpec {
  kind: MidKind;
  /** 墙面主色 */
  wall: number;
  wallDark: number;
  wallLight: number;
  /** 梁 / 柱 / 边框 */
  trim: number;
  /** 窗洞 / 门洞 */
  window: number;
  /** 亮着的窗 / 灯光 */
  windowLit: number;
  /** 亮窗比例 0..1 */
  litChance: number;
  accent: number;
  /** 层高（像素），底边贴地面后缘 */
  height: number;
  lantern?: { color: number; glow: number; spacing: number; y: number };
  /** 摊位棚 / 雨棚条纹色（shops） */
  awnings?: readonly (readonly [number, number])[];
}

export interface FloorSpec {
  kind: FloorKind;
  base: number;
  /** 同一砖石的随机变体（明暗差很小） */
  variants: readonly number[];
  grout: number;
  /** 前沿高光线 */
  edge: number;
  apron: number;
}

export interface FogSpec {
  color: number;
  /** 前景雾带不透明度 0..1 */
  alpha: number;
  /** 漂移速度（像素 / 秒，负数向左） */
  speed: number;
}

export interface StageTheme {
  id: string;
  /** 中文名（文档 / 调试用） */
  name: string;
  sky: SkySpec;
  far: FarSpec;
  mid: MidSpec;
  floor: FloorSpec;
  fog?: FogSpec;
  /** 可活动范围提示线（地面两侧的边线色） */
  bounds: number;
  /** 生成种子（同主题每次生成一致） */
  seed: number;
}

const T = (id: string, name: string, theme: Omit<StageTheme, 'id' | 'name'>): StageTheme => ({ ...theme, id, name });

/** 训练场 · 修炼道场：暖灰木墙 + 障子纸窗 + 暖灯笼，木地板 */
const TRAINING: StageTheme = T('training', '修炼道场', {
  sky: { top: 0x3a3340, bottom: 0x9a7a62, levels: 12, clouds: { color: 0x6a5a66, alpha: 0.5, count: 5, yMin: 40, yMax: 150, scale: 1.3 } },
  far: { kind: 'ridges', color: 0x4a3f44, color2: 0x5f5258, height: 250, detail: 0x3a3136 },
  mid: { kind: 'dojo', wall: 0x6b5a48, wallDark: 0x4a3d31, wallLight: 0x806b55, trim: 0x3a2c22, window: 0xe8d9b8, windowLit: 0xfff1cf, litChance: 0.8, accent: 0x8a2f2f, height: 170, lantern: { color: 0xffc46b, glow: 0xff9a3e, spacing: 192, y: 70 } },
  floor: { kind: 'planks', base: 0x8a6f52, variants: [0x8a6f52, 0x94785a, 0x7f6549, 0x8e7357], grout: 0x4a3a2a, edge: 0xc0a080, apron: 0x2a221c },
  bounds: 0xd4b46a,
  seed: 7001,
});

/** 幽灵列车（场景一 · 站台与前段）：夜色冷蓝 + 暖灯笼，石砌站台 + 拱门 */
const GHOST_TRAIN: StageTheme = T('ghost-train', '幽灵列车', {
  sky: { top: 0x070a18, bottom: 0x1c2c4e, stars: { density: 0.0016, color: 0xdfe8ff, bright: 0xffffff } },
  far: { kind: 'ridges', color: 0x0f1a33, color2: 0x182848, height: 190, detail: 0x0a1226 },
  mid: { kind: 'station', wall: 0x1c2438, wallDark: 0x121828, wallLight: 0x2a3550, trim: 0x0c101c, window: 0x081420, windowLit: 0x3f8f9c, litChance: 0.5, accent: 0x7fd1c8, height: 200, lantern: { color: 0xffb347, glow: 0xff9a2e, spacing: 192, y: 78 } },
  floor: { kind: 'stones', base: 0x2a3142, variants: [0x2a3142, 0x303849, 0x262c3c, 0x333b4d], grout: 0x141824, edge: 0x4a5670, apron: 0x0b0e18 },
  fog: { color: 0x6a8aa8, alpha: 0.16, speed: 9 },
  bounds: 0x7fd1c8,
  seed: 7013,
});

/** 幽灵列车（场景二 · 车厢中段）：暗胡桃木客车厢内壁 + 破旧绛红地毯 + 月夜山岚窗景 */
const GHOST_TRAIN_2: StageTheme = T('ghost-train-2', '幽灵列车 · 车厢中段', {
  sky: { top: 0x090b16, bottom: 0x1c253d, stars: { density: 0.0012, color: 0xdfe8ff, bright: 0xffffff } },
  far: { kind: 'ridges', color: 0x121829, color2: 0x1c263e, height: 185, detail: 0x0b101d },
  mid: { kind: 'train', wall: 0x2e211b, wallDark: 0x1c1411, wallLight: 0x463228, trim: 0x242834, window: 0x0c1626, windowLit: 0xffb347, litChance: 0.65, accent: 0x8fd6cc, height: 205, lantern: { color: 0xffb347, glow: 0xff8a2e, spacing: 192, y: 80 } },
  floor: { kind: 'planks', base: 0x36261d, variants: [0x36261d, 0x3e2c22, 0x2e2018, 0x453024], grout: 0x140e0c, edge: 0x5c4738, apron: 0x0b0a12 },
  fog: { color: 0x5f8f99, alpha: 0.18, speed: 11 },
  bounds: 0x8fd6cc,
  seed: 7023,
});

/** 幽灵列车（场景三 · 末节车头）：破顶蒸汽锅炉引擎舱 + 幽冥青紫炉火 + 铆接黑铁甲板 */
const GHOST_TRAIN_3: StageTheme = T('ghost-train-3', '幽灵列车 · 末节车头', {
  sky: { top: 0x090818, bottom: 0x211e42, stars: { density: 0.0014, color: 0xd8d6ff, bright: 0xffffff }, moon: { x: 240, y: 82, radius: 22, color: 0xe8eeff, glow: 0x7b78c8 } },
  far: { kind: 'spires', color: 0x121328, color2: 0x1c1e38, height: 200, detail: 0x6cd8c8 },
  mid: { kind: 'train', wall: 0x1d212c, wallDark: 0x12151e, wallLight: 0x2f3647, trim: 0x0c0f18, window: 0x091620, windowLit: 0x5ce0c8, litChance: 0.55, accent: 0xa98bff, height: 215 },
  floor: { kind: 'metal', base: 0x212632, variants: [0x212632, 0x272d3b, 0x1b202a, 0x2c3242], grout: 0x0c0f16, edge: 0x454f64, apron: 0x090a14 },
  fog: { color: 0x7a66a8, alpha: 0.22, speed: 14 },
  bounds: 0xa98bff,
  seed: 7033,
});

/** 列车上的海贼：黄昏海面 + 钢制车厢 + 金色饰条 */
const PIRATES_TRAIN: StageTheme = T('pirates-train', '列车上的海贼', {
  sky: { top: 0x2a3a6a, bottom: 0xe8904e, levels: 14, clouds: { color: 0xf0b080, alpha: 0.55, count: 7, yMin: 60, yMax: 170, scale: 1.6 } },
  far: { kind: 'masts', color: 0x1a2238, color2: 0x2a3650, height: 170, horizon: 0x3a4a7a, detail: 0xffd58a },
  mid: { kind: 'train', wall: 0x2c3644, wallDark: 0x1a2028, wallLight: 0x3e4c5e, trim: 0xd4b46a, window: 0x1a2430, windowLit: 0xffd58a, litChance: 0.7, accent: 0x56657a, height: 200 },
  floor: { kind: 'metal', base: 0x343c48, variants: [0x343c48, 0x3a4350, 0x2f3642, 0x3d4654], grout: 0x161a22, edge: 0x5c6a7c, apron: 0x0e1218 },
  bounds: 0xd4b46a,
  seed: 7017,
});

/** 痛苦之村列瑟芬：瘟疫黄褐 + 病态绿雾，残破木屋 */
const PAINFUL_VILLAGE: StageTheme = T('painful-village', '痛苦之村列瑟芬', {
  sky: { top: 0x3a3a2a, bottom: 0x9a8a52, levels: 12, clouds: { color: 0x7a7448, alpha: 0.5, count: 6, yMin: 30, yMax: 130, scale: 1.8 } },
  far: { kind: 'hills', color: 0x2a2a1e, color2: 0x3a3a28, height: 140, detail: 0x1a1a12 },
  mid: { kind: 'village', wall: 0x4a3a2e, wallDark: 0x2e241c, wallLight: 0x5e4a3a, trim: 0x241a12, window: 0x1a1410, windowLit: 0x9ab04a, litChance: 0.3, accent: 0x6b7a3a, height: 190, lantern: { color: 0xb7c25a, glow: 0x7f9a2e, spacing: 192, y: 84 } },
  floor: { kind: 'dirt', base: 0x4a3e30, variants: [0x4a3e30, 0x52463a, 0x42362a, 0x5a4e40], grout: 0x2a221a, edge: 0x7a6a52, apron: 0x1a1610 },
  fog: { color: 0x7a8a4a, alpha: 0.14, speed: -6 },
  bounds: 0xd98c5f,
  seed: 7015,
});

/** 蠕动之城：异界青绿石壁 + 发光脉络 */
const CREEPING_CITY: StageTheme = T('creeping-city', '蠕动之城', {
  sky: { top: 0x0a1a1c, bottom: 0x1e3e38, levels: 12, stars: { density: 0.001, color: 0x9fe8d0, bright: 0xd8fff0 } },
  far: { kind: 'spires', color: 0x10262a, color2: 0x18343a, height: 220, detail: 0x5fd1a8 },
  mid: { kind: 'ruins', wall: 0x1e3236, wallDark: 0x142428, wallLight: 0x2c4448, trim: 0x0c1618, window: 0x0a1a1c, windowLit: 0x5fd1a8, litChance: 0.5, accent: 0x7fd1a8, height: 210, lantern: { color: 0x7fd1a8, glow: 0x3fa88a, spacing: 192, y: 76 } },
  floor: { kind: 'stones', base: 0x263a3c, variants: [0x263a3c, 0x2c4244, 0x223536, 0x30484a], grout: 0x101e20, edge: 0x4a6a66, apron: 0x0a1214 },
  fog: { color: 0x3f8a6a, alpha: 0.12, speed: 5 },
  bounds: 0x7fd1a8,
  seed: 7012,
});

/** 哥布林王国：森林绿 + 木栅栏 + 发光蘑菇 */
const GOBLIN_KINGDOM: StageTheme = T('goblin-kingdom', '哥布林王国', {
  sky: { top: 0x1a2c1a, bottom: 0x6a8a44, levels: 12, clouds: { color: 0x9ac46a, alpha: 0.3, count: 4, yMin: 20, yMax: 90, scale: 2.2 } },
  far: { kind: 'forest', color: 0x1a2a16, color2: 0x263a20, height: 210, detail: 0x3a5a2a },
  mid: { kind: 'forest', wall: 0x4a3a2a, wallDark: 0x2e241a, wallLight: 0x6a5440, trim: 0x1e1610, window: 0x120e0a, windowLit: 0xc9d96a, litChance: 0.5, accent: 0xc9d96a, height: 200, lantern: { color: 0xc9d96a, glow: 0x8faa3e, spacing: 128, y: 96 } },
  floor: { kind: 'dirt', base: 0x3e3a24, variants: [0x3e3a24, 0x46422a, 0x36321e, 0x4e4a30], grout: 0x1e1c10, edge: 0x6a6440, apron: 0x0e0c08 },
  fog: { color: 0x8ac96a, alpha: 0.08, speed: 4 },
  bounds: 0xd4b46a,
  seed: 7011,
});

/** 城镇：暖夜街道，店面 / 雨棚 / 灯笼，石板路 */
const TOWN: StageTheme = T('town', '城镇', {
  sky: { top: 0x1a1630, bottom: 0x7a5062, levels: 14, stars: { density: 0.0011, color: 0xffe8d0, bright: 0xffffff }, moon: { x: 300, y: 70, radius: 14, color: 0xfff1d6, glow: 0xd8a878 } },
  far: { kind: 'city', color: 0x2a2438, color2: 0x1e1a2c, height: 170, detail: 0xffd58a },
  mid: { kind: 'shops', wall: 0x3a3038, wallDark: 0x241e26, wallLight: 0x4e4048, trim: 0x1a1418, window: 0x1a1418, windowLit: 0xffd58a, litChance: 0.75, accent: 0xd8bf8c, height: 210, lantern: { color: 0xffc46b, glow: 0xff9a3e, spacing: 192, y: 74 }, awnings: [[0x8a2a2a, 0xe0d0b0], [0x2a4a8a, 0xe0d0b0], [0x3a6a4a, 0xe0d0b0]] },
  floor: { kind: 'stones', base: 0x4a4650, variants: [0x4a4650, 0x504c56, 0x444048, 0x56525c], grout: 0x24222a, edge: 0x6e6a78, apron: 0x14121a },
  bounds: 0xd8bf8c,
  seed: 7000,
});

/** 标题：城门黄昏（更戏剧化的天空，角色并排站位） */
const MENU: StageTheme = T('menu', '标题 · 城门', {
  sky: { top: 0x2a1e3a, bottom: 0xc86c4a, levels: 14, stars: { density: 0.001, color: 0xffe0c0, bright: 0xffffff }, clouds: { color: 0xe08a6a, alpha: 0.5, count: 6, yMin: 50, yMax: 160, scale: 1.8 } },
  far: { kind: 'city', color: 0x2a1e33, color2: 0x1c1426, height: 180, detail: 0xffb86b },
  mid: { kind: 'gate', wall: 0x3a2e3a, wallDark: 0x241c26, wallLight: 0x4e3e4a, trim: 0x1a1218, window: 0x1a1418, windowLit: 0xffb86b, litChance: 0.7, accent: 0xd8bf8c, height: 210, lantern: { color: 0xffb347, glow: 0xff8a2e, spacing: 192, y: 72 } },
  floor: { kind: 'stones', base: 0x40384a, variants: [0x40384a, 0x463e50, 0x3a3342, 0x4c4456], grout: 0x1e1a24, edge: 0x665a72, apron: 0x120e18 },
  bounds: 0xd8bf8c,
  seed: 7007,
});

/** 按进房顺序排列；预加载与切房复用同一份主题表。 */
export const TRAIN_STAGES: readonly StageTheme[] = [
  GHOST_TRAIN,
  GHOST_TRAIN_2,
  T('ghost-train-battery', '幽灵列车 · 雷暴炮台', {
    ...GHOST_TRAIN_3, sky: { top: 0x08131e, bottom: 0x183446 },
    fog: { color: 0x5d91aa, alpha: 0.14, speed: 18 }, seed: 7043,
  }),
  T('ghost-train-salon', '幽灵列车 · 绯红客厢', {
    ...GHOST_TRAIN_2, sky: { top: 0x140915, bottom: 0x28141a },
    fog: { color: 0xb3826b, alpha: 0.09, speed: 6 }, seed: 7053,
  }),
  T('ghost-train-bridge', '幽灵列车 · 极光栈桥', {
    ...GHOST_TRAIN, floor: GHOST_TRAIN_2.floor, sky: { top: 0x020e18, bottom: 0x17423a },
    fog: { color: 0x4ea999, alpha: 0.18, speed: 20 }, seed: 7063,
  }),
  T('ghost-train-relay', '幽灵列车 · 星轨前舱', {
    ...GHOST_TRAIN_3, sky: { top: 0x0e091e, bottom: 0x261135 },
    fog: { color: 0x8763c4, alpha: 0.1, speed: 8 }, seed: 7073,
  }),
  GHOST_TRAIN_3,
];

export const VILLAGE_STAGES = VILLAGE_ROUTE.map(({ stage, name }) => ({ ...PAINFUL_VILLAGE, id: stage, name }));
export const PIRATE_STAGES = PIRATE_ROUTE.map(({ stage, name }) => ({ ...PIRATES_TRAIN, id: stage, name }));

export const CITY_STAGES = cityRooms.map(([name,id],i) => ({ ...CREEPING_CITY, id: i ? CITY+'-'+id : CITY, name }));
export const KINGDOM_STAGES = kingdomRooms.map(([name,id],i) => ({ ...GOBLIN_KINGDOM, id: i ? KINGDOM+'-'+id : KINGDOM, name }));

const THEMES: Readonly<Record<string, StageTheme>> = {
  training: TRAINING,
  ...Object.fromEntries(TRAIN_STAGES.map(theme => [theme.id, theme])),
  ...Object.fromEntries(PIRATE_STAGES.map(theme => [theme.id, theme])),
  ...Object.fromEntries(VILLAGE_STAGES.map(theme => [theme.id, theme])),
  ...Object.fromEntries([...CITY_STAGES,...KINGDOM_STAGES].map(theme => [theme.id, theme])),
  town: TOWN,
  menu: MENU,
};

/** 地下城 id（GameLaunch.dungeonId）→ 默认主题；未知 id 回退训练场 */
export function themeForDungeon(dungeonId: string | undefined): StageTheme {
  return (dungeonId && THEMES[dungeonId]) || TRAINING;
}

/** 地下城 id + 当前房间序号 → 对应场景主题 */
export function themeForDungeonRoom(dungeonId: string | undefined, roomIndex: number): StageTheme {
  if (dungeonId === 'ghost-train') return TRAIN_STAGES[roomIndex] ?? GHOST_TRAIN;
  if (dungeonId === 'pirates-train') return PIRATE_STAGES[roomIndex] ?? PIRATES_TRAIN;
  if (dungeonId === 'painful-village') return VILLAGE_STAGES[roomIndex] ?? PAINFUL_VILLAGE;
  if (dungeonId === CITY) return CITY_STAGES[roomIndex] ?? CREEPING_CITY;
  if (dungeonId === KINGDOM) return KINGDOM_STAGES[roomIndex] ?? GOBLIN_KINGDOM;
  return themeForDungeon(dungeonId);
}

/** 地下城预加载所需全部舞台主题（单主题本只返回 1 项） */
export function stageThemesForDungeon(dungeonId: string | undefined): readonly StageTheme[] {
  if (dungeonId === 'ghost-train') return TRAIN_STAGES;
  if (dungeonId === 'pirates-train') return PIRATE_STAGES;
  if (dungeonId === 'painful-village') return VILLAGE_STAGES;
  if (dungeonId === CITY) return CITY_STAGES;
  if (dungeonId === KINGDOM) return KINGDOM_STAGES;
  return [themeForDungeon(dungeonId)];
}

export function getTheme(id: string): StageTheme {
  return THEMES[id] ?? TRAINING;
}

export const STAGE_THEME_IDS: readonly string[] = Object.keys(THEMES);
