import type { CombatEntity } from '../sim/core/entity';
import type { MonsterAiState } from '../sim/monster-ai';

// 四列三行，朝左。各帧脚点居中，漂浮怪的离地高度由表现层补足。
export const GHOST_FRAME = { width: 384, height: 320, anchorY: 304, artHeight: 224 };

function art(name: string, id: string, height: number, hover = 0, dungeon = 'ghost-train') {
  return { name, id, height, hover, key: dungeon + ':' + id, path: './assets/monsters/' + dungeon + '/' + id + '.png' };
}

export const GHOST_TRAIN_ART = [
  art('诅咒水手', 'sailor', 76),
  art('亡灵炮手', 'gunner', 74),
  art('幽灵船员', 'lantern', 78, 6),
  art('恶灵水手长', 'boatswain', 94),
  art('鬼魂随从', 'familiar', 48, 20),
  art('深渊鬼火', 'wisp', 42, 24),
  art('列车长拉宾特', 'conductor', 107),
  art('巨灵布鲁', 'colossus', 144, 5),
] as const;

export const PIRATE_ART = [
  art('黑鳞水手', 'crew-1', 76, 0, 'pirates-train'),
  art('鱼人枪手', 'crew-2', 76, 0, 'pirates-train'),
  art('火药寄居蟹', 'crew-3', 55, 0, 'pirates-train'),
  art('铁盾鲨卫', 'crew-4', 81, 0, 'pirates-train'),
  art('巨齿鳄', 'elite-1', 107, 0, 'pirates-train'),
  art('银钩菲力', 'elite-2', 102, 0, 'pirates-train'),
  art('珊瑚歌者', 'elite-3', 96, 9, 'pirates-train'),
  art('赤鳞副船长', 'elite-4', 106, 0, 'pirates-train'),
  art('黑鳞莫贝尼', '09-captain', 148, 0, 'pirates-train'),
];

export const VILLAGE_ART = [
  art('感染民兵', 'militia', 86, 0, 'painful-village'),
  art('疫病犬', 'hound', 72, 0, 'painful-village'),
  art('染疫盗贼', 'thief', 80, 0, 'painful-village'),
  art('黑水孢子', 'spore', 58, 0, 'painful-village'),
  art('灰烬咒师', 'cultist', 101, 4, 'painful-village'),
  art('刀疤鼠', 'rat', 114, 0, 'painful-village'),
  art('裂镜公爵', 'duke', 112, 4, 'painful-village'),
  art('送葬钟卫', 'bell', 151, 0, 'painful-village'),
  art('蚀风灾兽', 'beast', 142, 0, 'painful-village'),
];
export const CITY_ART = [
  art('龙人战士', 'blade', 83, 0, 'creeping-city'),
  art('龙人巫师', 'magi', 90, 0, 'creeping-city'),
  art('白鳞枪卫', 'lance', 98, 0, 'creeping-city'),
  art('异界傀儡', 'doll', 72, 0, 'creeping-city'),
  art('瞬移人偶师', 'azure', 94, 0, 'creeping-city'),
  art('熔岩人偶师', 'lava', 94, 0, 'creeping-city'),
  art('巫毒人偶师', 'hex', 94, 0, 'creeping-city'),
  art('赤潮人偶师', 'tide', 94, 0, 'creeping-city'),
  art('蜥蜴之魂', 'soul', 76, 6, 'creeping-city'),
  art('灰誓骑士', 'ash', 110, 0, 'creeping-city'),
  art('蓝誓骑士', 'ice', 110, 0, 'creeping-city'),
  art('金誓骑士', 'sun', 110, 0, 'creeping-city'),
  art('翡翠龙将', 'jade', 120, 0, 'creeping-city'),
  art('贝里斯克', 'wyrm', 152, 0, 'creeping-city'),
];
export const KINGDOM_ART = [
  art('哥布林士兵', 'foot', 70, 0, 'goblin-kingdom'),
  art('哥布林投掷手', 'throw', 72, 0, 'goblin-kingdom'),
  art('疯狂哥布林', 'wild', 78, 0, 'goblin-kingdom'),
  art('哥布林工兵', 'sapper', 74, 0, 'goblin-kingdom'),
  art('吞噬巨花', 'maw', 113, 0, 'goblin-kingdom'),
  art('树之召唤者', 'sage', 103, 0, 'goblin-kingdom'),
  art('魔界花', 'bud', 70, 0, 'goblin-kingdom'),
  art('守卫队长', 'chief', 106, 0, 'goblin-kingdom'),
  art('近卫哥布林', 'guard', 89, 0, 'goblin-kingdom'),
  art('哥布林王高格', 'king', 140, 0, 'goblin-kingdom'),
  art('高格战车', 'cart', 140, 0, 'goblin-kingdom'),
];
export type GhostArt = ReturnType<typeof art>;
export function ghostArtFor(dungeon: string, name: string) {
  if (dungeon === 'creeping-city') return CITY_ART.find(spec => spec.name === name);
  if (dungeon === 'goblin-kingdom') return KINGDOM_ART.find(spec => spec.name === name);
  if (dungeon === 'painful-village') return VILLAGE_ART.find(spec => spec.name === name);
  if (dungeon === 'pirates-train') return PIRATE_ART.find(spec => spec.name === name);
  return dungeon === 'ghost-train' ? GHOST_TRAIN_ART.find(spec => spec.name === name) : undefined;
}

/** 读 AI 的实际倒计时，命中帧从后摇开始算，受击优先中断动作。 */
export function ghostFrameFor(
  entity: Pick<CombatEntity, 'state' | 'stateTicks' | 'hitstunTicks'>,
  ai: Pick<MonsterAiState, 'windupTicks' | 'windupMaxTicks' | 'recoveryTicks' | 'village' | 'rift'>,
): number {
  const { state, stateTicks } = entity;
  if (state === 'dead' || state === 'down') return 11;
  if (state === 'hit' || state === 'airborne' || entity.hitstunTicks > 0) return 10;
  if (ai.windupTicks > 0) return ai.windupTicks > ai.windupMaxTicks / 2 ? 6 : 7;
  if (ai.village?.dash || ai.rift?.dash) return 8;
  if (ai.recoveryTicks > 0) return ai.recoveryTicks > 6 ? 8 : 9;
  if (state === 'move') return 2 + Math.floor(stateTicks / 7) % 4;
  return Math.floor(stateTicks / 22) % 2;
}
