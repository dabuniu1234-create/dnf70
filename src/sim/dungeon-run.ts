import { VILLAGE_ROUTE, BELL } from './village-route';
/**
 * 多房间地下城关卡推进（纯规则层，零浏览器/Phaser 依赖）。
 *
 * 高级地下城首房为普通怪群，后续房间由精英带队，末房为领主与四名护卫。
 * 复用现有舞台主题与 2.5D 坐标体系。
 */

import type { MonsterRole } from './monster-ai';
import { PIRATE_ROUTE } from './pirate-route';
import { roomExits, BOSS_SPAWN_X } from './dungeon-layout';

export interface MonsterPaletteSpec {
  readonly body: number;
  readonly dark: number;
  readonly accent: number;
}

export interface MonsterSpawnSpec {
  readonly name: string;
  readonly role: MonsterRole;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly pdef: number;
  readonly mdef: number;
  readonly attackDamage: number;
  readonly scale: number;
  readonly palette: MonsterPaletteSpec;
}

export interface DungeonRoomPlan {
  readonly name: string;
  readonly isBoss: boolean;
  readonly isSubBoss?: boolean;
  readonly spawns: readonly MonsterSpawnSpec[];
}

export interface DungeonRunState {
  readonly dungeonId: string;
  readonly rooms: readonly DungeonRoomPlan[];
  roomIndex: number;
  cleared: boolean;
  readonly completed: Set<number>;
}

/** 推荐普通房间怪物总数（15 只群刷爽感）与 Boss 房间总数（1 领主 + 4 护卫 = 5 只） */
export const NORMAL_ROOM_MONSTER_COUNT = 15;
export const BOSS_ROOM_MONSTER_COUNT = 5;

const PALETTES = {
  ghost: { body: 0x5da7b8, dark: 0x26444e, accent: 0xb6fff6 },
  pirate: { body: 0xc26e48, dark: 0x4f291c, accent: 0xf4c876 },
  plague: { body: 0x7d9e59, dark: 0x354426, accent: 0xdcf58c },
  void: { body: 0x876cc8, dark: 0x38285c, accent: 0xe0c0ff },
  goblin: { body: 0x67a85d, dark: 0x2a4a24, accent: 0xf2c26b },
  bossCrimson: { body: 0xd64550, dark: 0x591b22, accent: 0xffd27a },
  bossVoid: { body: 0x7a4de0, dark: 0x2c1759, accent: 0x88f0ff },
} as const satisfies Record<string, MonsterPaletteSpec>;

function mob(name: string, x: number, y: number, hp: number, palette: MonsterPaletteSpec, attackDamage = 105): MonsterSpawnSpec {
  return { name, role: 'mob', x, y, hp, pdef: 4200, mdef: 4200, attackDamage, scale: 1, palette };
}

function elite(name: string, x: number, y: number, hp: number, palette: MonsterPaletteSpec, attackDamage = 240): MonsterSpawnSpec {
  return { name, role: 'elite', x, y, hp, pdef: 8500, mdef: 8500, attackDamage, scale: 1.2, palette };
}

function boss(name: string, x: number, y: number, hp: number, palette: MonsterPaletteSpec, attackDamage = 420): MonsterSpawnSpec {
  return { name, role: 'boss', x, y, hp, pdef: 16_000, mdef: 16_000, attackDamage, scale: 1.46, palette };
}

interface MobArchetype {
  readonly name: string;
  readonly hp: number;
  readonly palette: MonsterPaletteSpec;
  readonly attackDamage?: number;
}

/** 15 只小怪的三排错落站位（x: 450..1030，y: 30..118，便于大技能一波聚怪割草） */
const PACK_15_SLOTS: readonly (readonly [number, number])[] = [
  [460, 42],
  [520, 74],
  [480, 108],
  [585, 34],
  [615, 64],
  [595, 96],
  [685, 48],
  [715, 82],
  [690, 114],
  [785, 38],
  [815, 72],
  [795, 104],
  [895, 46],
  [935, 80],
  [985, 110],
];

/** 构造 15 只普通房怪群（可选在中后排嵌入 1 只领队精英） */
function buildNormalRoomSpawns(
  archetypes: readonly MobArchetype[],
  leadElite?: { name: string; hp: number; palette: MonsterPaletteSpec; attackDamage: number },
): MonsterSpawnSpec[] {
  const out: MonsterSpawnSpec[] = [];
  const eliteSlot = leadElite ? 10 : -1; // 第 11 个位置（x=815, y=72 中轴核心位）
  for (let i = 0; i < PACK_15_SLOTS.length; i++) {
    const [x, y] = PACK_15_SLOTS[i]!;
    if (i === eliteSlot && leadElite) {
      out.push(elite(leadElite.name, x, y, leadElite.hp, leadElite.palette, leadElite.attackDamage));
      continue;
    }
    const arch = archetypes[i % archetypes.length]!;
    out.push(mob(arch.name, x, y, arch.hp, arch.palette, arch.attackDamage ?? 105));
  }
  return out;
}

/** 构造 Boss 房 5 只怪（4 只护卫呈扇形布阵 + 1 只领主压轴） */
function buildBossRoomSpawns(
  guardArch: readonly MobArchetype[],
  leadBoss: { name: string; hp: number; palette: MonsterPaletteSpec; attackDamage: number },
): MonsterSpawnSpec[] {
  const guardCoords: readonly (readonly [number, number])[] = [
    [600, 42],
    [640, 106],
    [760, 38],
    [775, 110],
  ];
  const guards = guardCoords.map(([x, y], idx) => {
    const arch = guardArch[idx % guardArch.length]!;
    // 后排一名护卫升为精英，保持原有的五人阵型。
    if (idx === 2) return elite(arch.name, x, y, arch.hp * 2, arch.palette, (arch.attackDamage ?? 120) * 2);
    return mob(arch.name, x, y, arch.hp, arch.palette, arch.attackDamage ?? 120);
  });
  return [...guards, boss(leadBoss.name, BOSS_SPAWN_X, 74, leadBoss.hp, leadBoss.palette, leadBoss.attackDamage)];
}

const sailor = { name: '黑鳞水手', hp: 2000, palette: PALETTES.pirate, attackDamage: 96 };
const gunner = { ...sailor, name: '鱼人枪手', hp: 2100, attackDamage: 105 };
const crab = { ...sailor, name: '火药寄居蟹', hp: 1900, attackDamage: 170 };
const shark = { ...sailor, name: '铁盾鲨卫', hp: 2700, attackDamage: 118 };

function piratePack(counts: number[], leader?: string) {
  const crew = [sailor, gunner, crab, shark].flatMap((type, i) => Array<MobArchetype>(counts[i]!).fill(type));
  // 用互质步长打散相同兵种。
  const order = crew.map((_, i) => crew[(i * 11) % crew.length]!);
  if (leader) order.splice(10, 0, sailor);
  return buildNormalRoomSpawns(order, leader ? { name: leader, hp: 6800, palette: PALETTES.bossCrimson, attackDamage: 255 } : undefined);
}

export function pirateReinforcements(): MonsterSpawnSpec[] {
  return [sailor, gunner, sailor].map((a, i) => mob(a.name, 950 + i * 120, 38 + i * 35, a.hp, a.palette, a.attackDamage));
}

const piratePacks = [
  piratePack([9, 4, 2, 0]),
  piratePack([6, 4, 0, 4], '巨齿鳄'),
  piratePack([5, 6, 0, 3], '银钩菲力'),
  piratePack([6, 0, 4, 4], '赤鳞副船长'),
  piratePack([5, 0, 4, 5], '珊瑚歌者'),
  buildBossRoomSpawns([sailor, gunner, shark, sailor],
    { name: '黑鳞莫贝尼', hp: 14500, palette: PALETTES.bossCrimson, attackDamage: 440 }),
];

const villageCrew = ['感染民兵', '疫病犬', '染疫盗贼', '黑水孢子'];
function villagePack(counts: number[], leader?: string) {
  const units = counts.flatMap((count, i) => Array<number>(count).fill(i));
  if (leader) units.splice(10, 0, -1);
  return PACK_15_SLOTS.map(([x, y], i) => {
    const kind = units[i]!;
    return kind < 0 ? elite(leader!, x, y, 7800, PALETTES.void, 280)
      : mob(villageCrew[kind]!, x, y, kind === 1 ? 1950 : 2200, PALETTES.plague, 104);
  });
}

const villagePacks = [
  villagePack([6,5,4,0]),
  villagePack([6,3,5,0], '灰烬咒师'),
  [elite('感染民兵', 625, 40, 4800, PALETTES.plague), elite('感染民兵', 775, 106, 4800, PALETTES.plague),
    boss('送葬钟卫', BOSS_SPAWN_X, 74, 12400, PALETTES.bossCrimson, 360)],
  villagePack([0,4,4,6], '刀疤鼠'),
  villagePack([4,4,0,6], '黑水孢子'),
  villagePack([5,0,5,4], '裂镜公爵'),
  buildBossRoomSpawns(['感染民兵','感染民兵','疫病犬','感染民兵'].map(name =>
    ({ name, hp: 2800, palette: PALETTES.plague, attackDamage: 125 })),
    { name: '蚀风灾兽', hp: 16500, palette: PALETTES.bossVoid, attackDamage: 490 }),
];

const DUNGEON_PLANS: Readonly<Record<string, readonly DungeonRoomPlan[]>> = {
  'ghost-train': [
    {
      name: '站台 · 幽魂聚集',
      isBoss: false,
      spawns: buildNormalRoomSpawns([
        { name: '诅咒水手', hp: 2000, palette: PALETTES.ghost, attackDamage: 95 },
        { name: '亡灵炮手', hp: 2200, palette: PALETTES.ghost, attackDamage: 105 },
        { name: '幽灵船员', hp: 2100, palette: PALETTES.void, attackDamage: 100 },
      ]),
    },
    {
      name: '货舱 · 水手夜巡',
      isBoss: false,
      spawns: buildNormalRoomSpawns(
        [
          { name: '诅咒水手', hp: 2000, palette: PALETTES.ghost, attackDamage: 95 },
          { name: '幽灵船员', hp: 2100, palette: PALETTES.void, attackDamage: 100 },
        ],
        { name: '恶灵水手长', hp: 5600, palette: PALETTES.void, attackDamage: 240 },
      ),
    },
    {
      name: '炮台 · 亡灵伏击',
      isBoss: false,
      spawns: buildNormalRoomSpawns(
        [
          { name: '诅咒水手', hp: 2000, palette: PALETTES.ghost, attackDamage: 95 },
          { name: '鬼魂随从', hp: 2100, palette: PALETTES.void, attackDamage: 100 },
        ],
        { name: '亡灵炮手', hp: 6000, palette: PALETTES.ghost, attackDamage: 245 },
      ),
    },
    {
      name: '客厢 · 引魂灯影',
      isBoss: false,
      spawns: buildNormalRoomSpawns(
        [
          { name: '亡灵炮手', hp: 2200, palette: PALETTES.ghost, attackDamage: 105 },
          { name: '深渊鬼火', hp: 2100, palette: PALETTES.void, attackDamage: 100 },
        ],
        { name: '幽灵船员', hp: 6400, palette: PALETTES.ghost, attackDamage: 250 },
      ),
    },
    {
      name: '栈桥 · 鬼火围猎',
      isBoss: false,
      spawns: buildNormalRoomSpawns(
        [
          { name: '鬼魂随从', hp: 2300, palette: PALETTES.ghost, attackDamage: 105 },
          { name: '幽灵船员', hp: 2300, palette: PALETTES.void, attackDamage: 105 },
        ],
        { name: '深渊鬼火', hp: 6800, palette: PALETTES.void, attackDamage: 255 },
      ),
    },
    {
      name: '前舱 · 列车长警卫',
      isBoss: false,
      spawns: buildNormalRoomSpawns(
        [
          { name: '幽灵船员', hp: 2300, palette: PALETTES.ghost, attackDamage: 105 },
          { name: '恶灵水手长', hp: 2500, palette: PALETTES.void, attackDamage: 115 },
        ],
        { name: '列车长拉宾特', hp: 7200, palette: PALETTES.void, attackDamage: 260 },
      ),
    },
    {
      name: '车头 · 巨灵布鲁',
      isBoss: true,
      spawns: buildBossRoomSpawns(
        [
          { name: '鬼魂随从', hp: 2800, palette: PALETTES.ghost, attackDamage: 120 },
          { name: '深渊鬼火', hp: 2600, palette: PALETTES.void, attackDamage: 125 },
        ],
        { name: '巨灵布鲁', hp: 15_000, palette: PALETTES.bossVoid, attackDamage: 460 },
      ),
    },
  ],
  'pirates-train': PIRATE_ROUTE.map(({ name, next }, i) => ({ name, isBoss: next.length === 0, spawns: piratePacks[i]! })),
  'painful-village': VILLAGE_ROUTE.map(({ name, next }, i) => ({
    name, isBoss: !next.length, isSubBoss: i === BELL, spawns: villagePacks[i]!,
  })),
  'creeping-city': [
    {
      name: '异界入口 · 蜥蜴守卫',
      isBoss: false,
      spawns: buildNormalRoomSpawns([
        { name: '龙人战士', hp: 2200, palette: PALETTES.void, attackDamage: 105 },
        { name: '龙人巫师', hp: 2100, palette: PALETTES.void, attackDamage: 108 },
        { name: '异界斥候', hp: 2150, palette: PALETTES.void, attackDamage: 102 },
      ]),
    },
    {
      name: '献祭走廊 · 傀儡阵',
      isBoss: false,
      spawns: buildNormalRoomSpawns(
        [
          { name: '异界傀儡', hp: 2450, palette: PALETTES.void, attackDamage: 112 },
          { name: '龙人巫师', hp: 2350, palette: PALETTES.void, attackDamage: 115 },
        ],
        { name: '伪装者卡米尔', hp: 8200, palette: PALETTES.bossVoid, attackDamage: 290 },
      ),
    },
    {
      name: '混沌王座 · 贝里斯克',
      isBoss: true,
      spawns: buildBossRoomSpawns(
        [
          { name: '混沌祭司', hp: 3100, palette: PALETTES.void, attackDamage: 130 },
          { name: '暗黑蜥蜴卫', hp: 3000, palette: PALETTES.void, attackDamage: 126 },
        ],
        { name: '贝里斯克', hp: 17_500, palette: PALETTES.bossCrimson, attackDamage: 510 },
      ),
    },
  ],
  'goblin-kingdom': [
    {
      name: '哥布林营地 · 前哨警卫',
      isBoss: false,
      spawns: buildNormalRoomSpawns([
        { name: '哥布林士兵', hp: 1950, palette: PALETTES.goblin, attackDamage: 92 },
        { name: '哥布林投掷手', hp: 1900, palette: PALETTES.goblin, attackDamage: 96 },
        { name: '哥布林工兵', hp: 2050, palette: PALETTES.goblin, attackDamage: 100 },
      ]),
    },
    {
      name: '油罐陷阱区 · 守护队长',
      isBoss: false,
      spawns: buildNormalRoomSpawns(
        [
          { name: '疯狂哥布林', hp: 2300, palette: PALETTES.goblin, attackDamage: 108 },
          { name: '哥布林投掷手', hp: 2150, palette: PALETTES.goblin, attackDamage: 104 },
        ],
        { name: '哥布林守卫队长', hp: 7600, palette: PALETTES.pirate, attackDamage: 270 },
      ),
    },
    {
      name: '王座大厅 · 哥布林王高格',
      isBoss: true,
      spawns: buildBossRoomSpawns(
        [
          { name: '近卫哥布林', hp: 2950, palette: PALETTES.goblin, attackDamage: 122 },
          { name: '王座炮手', hp: 2800, palette: PALETTES.pirate, attackDamage: 125 },
        ],
        { name: '哥布林王高格', hp: 17_000, palette: PALETTES.bossCrimson, attackDamage: 500 },
      ),
    },
  ],
};

export function createDungeonRun(dungeonId: string): DungeonRunState {
  const rooms = DUNGEON_PLANS[dungeonId] ?? DUNGEON_PLANS['ghost-train']!;
  return { dungeonId, rooms, roomIndex: 0, completed: new Set(), cleared: false };
}

export function currentRoomPlan(run: DungeonRunState): DungeonRoomPlan {
  return run.rooms[run.roomIndex]!;
}

export function roomStatesOf(run: DungeonRunState): ('done' | 'current' | 'next')[] {
  return run.rooms.map((_, idx) => {
    if (!run.cleared && idx === run.roomIndex) return 'current';
    if (run.completed.has(idx)) return 'done';
    return 'next';
  });
}

export function advanceDungeonRoom(run: DungeonRunState, target?: number): boolean {
  if (run.cleared) return false;
  const exits = roomExits(run);
  const exit = target === undefined ? exits[0] : exits.find(e => e.target === target);
  if (!exit && exits.length) return false;
  run.completed.add(run.roomIndex);
  if (!exit) {
    run.cleared = true;
    return false;
  }
  run.roomIndex = exit.target;
  return true;
}
