/**
 * 多房间地下城关卡推进（纯规则层，零浏览器/Phaser 依赖）。
 *
 * 为全部 5 个地下城生成 3～4 间递增波次，末尾为对应领主 Boss 房，
 * 复用现有舞台主题与 2.5D 坐标体系。
 */

import type { MonsterRole } from './monster-ai';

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
  readonly spawns: readonly MonsterSpawnSpec[];
}

export interface DungeonRunState {
  readonly dungeonId: string;
  readonly rooms: readonly DungeonRoomPlan[];
  roomIndex: number;
  cleared: boolean;
}

const PALETTES = {
  ghost: { body: 0x5da7b8, dark: 0x26444e, accent: 0xb6fff6 },
  pirate: { body: 0xc26e48, dark: 0x4f291c, accent: 0xf4c876 },
  plague: { body: 0x7d9e59, dark: 0x354426, accent: 0xdcf58c },
  void: { body: 0x876cc8, dark: 0x38285c, accent: 0xe0c0ff },
  goblin: { body: 0x67a85d, dark: 0x2a4a24, accent: 0xf2c26b },
  bossCrimson: { body: 0xd64550, dark: 0x591b22, accent: 0xffd27a },
  bossVoid: { body: 0x7a4de0, dark: 0x2c1759, accent: 0x88f0ff },
} as const satisfies Record<string, MonsterPaletteSpec>;

function mob(name: string, x: number, y: number, hp: number, palette: MonsterPaletteSpec, attackDamage = 150): MonsterSpawnSpec {
  return { name, role: 'mob', x, y, hp, pdef: 4200, mdef: 4200, attackDamage, scale: 1, palette };
}

function elite(name: string, x: number, y: number, hp: number, palette: MonsterPaletteSpec, attackDamage = 260): MonsterSpawnSpec {
  return { name, role: 'elite', x, y, hp, pdef: 8500, mdef: 8500, attackDamage, scale: 1.2, palette };
}

function boss(name: string, x: number, y: number, hp: number, palette: MonsterPaletteSpec, attackDamage = 420): MonsterSpawnSpec {
  return { name, role: 'boss', x, y, hp, pdef: 16_000, mdef: 16_000, attackDamage, scale: 1.46, palette };
}

const DUNGEON_PLANS: Readonly<Record<string, readonly DungeonRoomPlan[]>> = {
  'ghost-train': [
    {
      name: '车厢前段 · 幽魂聚集',
      isBoss: false,
      spawns: [
        mob('诅咒水手', 540, 48, 3600, PALETTES.ghost),
        mob('诅咒水手', 720, 88, 3600, PALETTES.ghost),
        mob('亡灵炮手', 860, 62, 4000, PALETTES.ghost),
      ],
    },
    {
      name: '车厢中段 · 列车长警卫',
      isBoss: false,
      spawns: [
        mob('幽灵船员', 580, 52, 4200, PALETTES.ghost),
        elite('列车长拉宾特', 790, 74, 7200, PALETTES.void, 290),
        mob('幽灵船员', 920, 96, 4200, PALETTES.ghost),
      ],
    },
    {
      name: '末节车厢 · 巨灵布鲁',
      isBoss: true,
      spawns: [
        mob('鬼魂随从', 620, 46, 4400, PALETTES.ghost),
        boss('巨灵布鲁', 880, 74, 15_000, PALETTES.bossVoid, 460),
      ],
    },
  ],
  'pirates-train': [
    {
      name: '货舱甲板 · 海贼喽啰',
      isBoss: false,
      spawns: [
        mob('黑鳞海贼', 540, 50, 3400, PALETTES.pirate),
        mob('黑鳞火枪手', 740, 92, 3600, PALETTES.pirate),
        mob('黑鳞海贼', 880, 64, 3400, PALETTES.pirate),
      ],
    },
    {
      name: '动力室 · 副船长突袭',
      isBoss: false,
      spawns: [
        mob('海贼爆破兵', 590, 54, 4100, PALETTES.pirate),
        elite('鳄鱼副船长', 800, 72, 6800, PALETTES.bossCrimson, 280),
        mob('黑鳞火枪手', 940, 92, 3800, PALETTES.pirate),
      ],
    },
    {
      name: '驾驶舱 · 黑鳞莫贝尼',
      isBoss: true,
      spawns: [
        mob('近卫海贼', 620, 52, 4200, PALETTES.pirate),
        boss('黑鳞莫贝尼', 890, 74, 14_500, PALETTES.bossCrimson, 440),
      ],
    },
  ],
  'painful-village': [
    {
      name: '列瑟芬外围 · 感染民兵',
      isBoss: false,
      spawns: [
        mob('染疫盗贼', 540, 48, 3800, PALETTES.plague),
        mob('疫病犬', 710, 86, 3600, PALETTES.plague),
        mob('染疫盗贼', 870, 60, 3800, PALETTES.plague),
      ],
    },
    {
      name: '广场中心 · 刀疤鼠群',
      isBoss: false,
      spawns: [
        mob('变异鼠兵', 570, 50, 4300, PALETTES.plague),
        elite('公爵尤里斯', 790, 72, 7800, PALETTES.void, 310),
        mob('变异鼠兵', 940, 95, 4300, PALETTES.plague),
      ],
    },
    {
      name: '瘟疫祭坛 · 黑色瘟疫狄瑞吉',
      isBoss: true,
      spawns: [
        mob('瘟疫幻影', 630, 54, 4800, PALETTES.plague),
        boss('黑色瘟疫狄瑞吉', 880, 72, 16_500, PALETTES.bossVoid, 490),
      ],
    },
  ],
  'creeping-city': [
    {
      name: '异界入口 · 蜥蜴守卫',
      isBoss: false,
      spawns: [
        mob('龙人战士', 550, 52, 4000, PALETTES.void),
        mob('龙人巫师', 740, 88, 3900, PALETTES.void),
        mob('龙人战士', 890, 62, 4000, PALETTES.void),
      ],
    },
    {
      name: '献祭走廊 · 傀儡阵',
      isBoss: false,
      spawns: [
        mob('异界傀儡', 580, 52, 4500, PALETTES.void),
        elite('伪装者卡米尔', 810, 74, 8200, PALETTES.bossVoid, 320),
        mob('龙人巫师', 950, 92, 4400, PALETTES.void),
      ],
    },
    {
      name: '混沌王座 · 贝里斯克',
      isBoss: true,
      spawns: [
        mob('混沌祭司', 640, 52, 4800, PALETTES.void),
        boss('贝里斯克', 890, 74, 17_500, PALETTES.bossCrimson, 510),
      ],
    },
  ],
  'goblin-kingdom': [
    {
      name: '哥布林营地 · 前哨警卫',
      isBoss: false,
      spawns: [
        mob('哥布林士兵', 530, 48, 3500, PALETTES.goblin),
        mob('哥布林投掷手', 700, 86, 3400, PALETTES.goblin),
        mob('哥布林工兵', 860, 60, 3700, PALETTES.goblin),
      ],
    },
    {
      name: '油罐陷阱区 · 守护队长',
      isBoss: false,
      spawns: [
        mob('疯狂哥布林', 580, 52, 4200, PALETTES.goblin),
        elite('哥布林守卫队长', 800, 74, 7600, PALETTES.pirate, 300),
        mob('哥布林投掷手', 940, 90, 3900, PALETTES.goblin),
      ],
    },
    {
      name: '王座大厅 · 哥布林王高格',
      isBoss: true,
      spawns: [
        mob('近卫哥布林', 620, 50, 4600, PALETTES.goblin),
        boss('哥布林王高格', 890, 74, 17_000, PALETTES.bossCrimson, 500),
      ],
    },
  ],
};

export function createDungeonRun(dungeonId: string): DungeonRunState {
  const rooms = DUNGEON_PLANS[dungeonId] ?? DUNGEON_PLANS['ghost-train']!;
  return { dungeonId, rooms, roomIndex: 0, cleared: false };
}

export function currentRoomPlan(run: DungeonRunState): DungeonRoomPlan {
  return run.rooms[run.roomIndex]!;
}

export function roomStatesOf(run: DungeonRunState): ('done' | 'current' | 'next')[] {
  return run.rooms.map((_, idx) => {
    if (run.cleared || idx < run.roomIndex) return 'done';
    if (idx === run.roomIndex) return 'current';
    return 'next';
  });
}

export function advanceDungeonRoom(run: DungeonRunState): boolean {
  if (run.roomIndex + 1 < run.rooms.length) {
    run.roomIndex++;
    return true;
  }
  run.cleared = true;
  return false;
}
