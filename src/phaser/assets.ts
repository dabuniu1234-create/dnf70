/**
 * 外部高精像素美术资源清单与动作帧映射表。
 *
 * - 全部路径使用相对路径 `./assets/...`（兼容 Vite `base: './'`）；
 * - 由 PreloadScene 集中加载，ActorSprite / PixelStage 按纹理存在性平滑切换（未覆盖对象自动回退程序化绘制）。
 */

import type { CombatEntity } from '../sim/core/entity';
import type { ActorAnim } from './pixel/actor';
import type { CastPose } from './pixel/actor-view';
import { CITY_STAGES, KINGDOM_STAGES, VILLAGE_STAGES, PIRATE_STAGES, TRAIN_STAGES } from './pixel/themes';

export { ROSTER_MOTION_ART_IDS, hasRosterMotionArt } from '../data/characters/preview-designs';

export const SWORDMASTER_SHEET_KEY = 'actor:swordmaster-c';
export const SWORDMASTER_SHEET_PATH = './assets/actors/swordmaster-c.png';

/** 方案 C 剑魂图集单元格与锚点规格（4 列 × 5 行 = 768×720） */
export const SWORDMASTER_FRAME = {
  width: 192,
  height: 144,
  anchorX: 96,
  anchorY: 134,
  /** 192×144 中站立人物高 ~96px，略微缩放适配 2.5D 舞台与木桩比例 */
  scale: 0.94,
} as const;

/** 剑魂离屏换装图集单元格外扩安全边距（防加长武器剑尖越界裁切或串帧，脚底世界坐标 0px 偏移） */
export const SWORDMASTER_COSTUME_PAD = {
  x: 56,
  top: 64,
  bottom: 32,
} as const;

/** 剑魂图集 20 帧索引（row * 4 + col） */
const FRAMES = {
  idle: [0, 1, 2, 3],
  move: [4, 5, 6, 7],
  windup: 8,
  slashFore: 9,
  slashBack: 10,
  recovery: 11,
  uppercut: 12,
  thrust: 13,
  drawSlash: 14,
  cast: 15,
  jump: 16,
  fall: 17,
  hit: 18,
  down: 19,
} as const;

// 以待机帧为基准，按原图人物轮廓面积的平方根校准；不计蓝色剑气和透明边距。
// 保留下蹲、弓步的自然高度差，绕脚底锚点等比缩放。
const POSE_SCALE: Readonly<Partial<Record<number, number>>> = {
  [FRAMES.windup]: 1.17,
  [FRAMES.slashFore]: 1.11,
  [FRAMES.slashBack]: 1.14,
  [FRAMES.recovery]: 1.19,
  [FRAMES.uppercut]: 1.27,
  [FRAMES.thrust]: 1.28,
  [FRAMES.drawSlash]: 1.21,
  [FRAMES.cast]: 1.31,
  [FRAMES.jump]: 1.08,
  [FRAMES.fall]: 1.11,
};

export function swordmasterPoseScale(frame: number): number {
  return POSE_SCALE[frame] ?? 1;
}

/** 剥离武器变体后缀（如 `sm_jianwu@light` → `sm_jianwu`） */
export function baseSkillId(skillId: string): string {
  const index = skillId.indexOf('@');
  return index >= 0 ? skillId.slice(0, index) : skillId;
}

const UPPERCUT_SKILLS = new Set(['sm_uppercut', 'sm_wave']);
const THRUST_SKILLS = new Set(['sm_liantu']);
const DRAW_SLASH_SKILLS = new Set(['sm_badao', 'sm_dabadao', 'sm_ghostslash', 'sm_backstep_slash']);
const CAST_SKILLS = new Set(['sm_poji', 'sm_kazan', 'sm_block', 'sm_backstep']);

/** 静态指定动画帧 → 精灵表索引（MenuScene / TownScene 待机使用） */
export function swordmasterIndexFor(anim: ActorAnim, frame: number): number {
  const mod = (n: number): number => ((frame % n) + n) % n;
  switch (anim) {
    case 'idle':
      return FRAMES.idle[mod(FRAMES.idle.length)]!;
    case 'walk':
    case 'move':
      return FRAMES.move[mod(FRAMES.move.length)]!;
    case 'jump':
      return FRAMES.jump;
    case 'fall':
    case 'airborne':
      return FRAMES.fall;
    case 'hit':
      return FRAMES.hit;
    case 'down':
      return FRAMES.down;
    case 'cast':
      return FRAMES.cast;
    case 'attack':
      return [FRAMES.windup, FRAMES.slashFore, FRAMES.slashBack, FRAMES.recovery][mod(4)]!;
    case 'skill':
      return [FRAMES.windup, FRAMES.drawSlash, FRAMES.recovery][mod(3)]!;
  }
}

/** 规则层实体状态 + 施放阶段 + 技能 ID（自动剥离 @weapon）→ 方案 C 剑魂精确精灵帧索引 */
export function swordmasterFrameFor(entity: CombatEntity, cast?: CastPose): number {
  const t = entity.stateTicks;
  switch (entity.state) {
    case 'move':
      return FRAMES.move[Math.floor(t / 5) % FRAMES.move.length]!;
    case 'jump':
      return entity.vel.z > 40 ? FRAMES.jump : FRAMES.fall;
    case 'hit':
      return FRAMES.hit;
    case 'airborne':
      return FRAMES.fall;
    case 'down':
    case 'dead':
      return FRAMES.down;
    case 'attack':
    case 'skill':
      return castFrameFor(cast, t);
    default:
      return FRAMES.idle[Math.floor(t / 14) % FRAMES.idle.length]!;
  }
}

function castFrameFor(cast: CastPose | undefined, stateTicks: number): number {
  if (!cast) {
    return stateTicks < 6 ? FRAMES.windup : stateTicks < 16 ? FRAMES.slashFore : FRAMES.recovery;
  }
  const id = baseSkillId(cast.skillId ?? '');
  const f = cast.frame ?? stateTicks;

  // 普攻里·鬼剑术四段独立动作
  if (id === 'sm_basic_1') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.slashFore;
  }
  if (id === 'sm_basic_2') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.slashBack;
  }
  if (id === 'sm_basic_3') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.thrust;
  }
  if (id === 'sm_basic_4') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.drawSlash;
  }

  // 三段斩：交替正斩 → 反斩 → 上挑收尾
  if (id === 'sm_triple') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    const seq = [FRAMES.slashFore, FRAMES.slashBack, FRAMES.uppercut];
    return seq[Math.floor(f / 5) % seq.length]!;
  }

  // 破军升龙击 / 破军斩龙击：起手蓄力 → 前段肩撞突刺 → 后段升龙上挑
  if (id === 'sm_pojun' || id === 'sm_zhanlong') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return f >= 14 ? FRAMES.uppercut : FRAMES.thrust;
  }

  // 猛龙断空斩：前段化身苍蓝巨龙高速来回前窜 → 末段昂首升龙上挑
  if (id === 'sm_menglong') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    if (f >= 48) return FRAMES.uppercut;
    const seq = [FRAMES.thrust, FRAMES.slashFore, FRAMES.drawSlash];
    return seq[Math.floor(f / 5) % seq.length]!;
  }

  // 幻影剑舞：有效期间高频多向切换（12..90 帧），末段定格巨型剑气横斩
  if (id === 'sm_jianwu') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return f < 104 ? FRAMES.drawSlash : FRAMES.recovery;
    const seq = [FRAMES.slashFore, FRAMES.slashBack, FRAMES.thrust, FRAMES.drawSlash];
    return seq[Math.floor(f / 3) % seq.length]!;
  }

  // 拔刀斩 / 破空拔刀斩：起手与蓄力期间保持居合伏低，active 爆发大横斩
  if (id === 'sm_badao' || id === 'sm_dabadao') {
    if ((cast.chargedTicks ?? 0) > 0 && cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.drawSlash;
  }

  // 银光落刃：跃起 → 下刺 → 落地斩击
  if (id === 'sm_silver') {
    if (cast.phase === 'startup') return FRAMES.jump;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.drawSlash;
    return FRAMES.thrust;
  }

  // 一觉暴风式：起手举剑立 16 把神剑阵（0..38）→ 中段剑阵折线高速乱舞（38..154）→ 末段聚剑破天上挑终结
  if (id === 'sm_baofeng') {
    if (f < 38) return FRAMES.cast;
    if (f >= 154) return FRAMES.uppercut;
    const seq = [FRAMES.slashFore, FRAMES.slashBack, FRAMES.drawSlash];
    return seq[Math.floor(f / 5) % seq.length]!;
  }

  // 二觉破空斩：6 道大开大合凌厉连斩 → 终结星芒横斩爆炸
  if (id === 'sm_shenkong') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return f < 76 ? FRAMES.drawSlash : FRAMES.recovery;
    if (f >= 60) return FRAMES.drawSlash;
    const seq = [FRAMES.slashFore, FRAMES.slashBack, FRAMES.drawSlash];
    return seq[Math.floor(f / 5) % seq.length]!;
  }

  // 二觉流星落：冲天起跳（0..16）→ 空中 2.1s 滞空掷剑雨（16..150）→ 陨星下坠重劈
  if (id === 'sm_liuxing') {
    if (f < 18) return FRAMES.jump;
    if (f >= 150) return FRAMES.thrust;
    return FRAMES.cast;
  }

  // 二觉万剑归宗：起手聚万剑阵（0..20）→ 御剑穿刺交替 → 末段上挑收剑
  if (id === 'sm_wanjian') {
    if (f < 22) return FRAMES.cast;
    if (cast.phase === 'recovery' || cast.phase === 'done' || f >= 96) return FRAMES.uppercut;
    return Math.floor(f / 6) % 2 === 0 ? FRAMES.thrust : FRAMES.slashFore;
  }

  if (cast.style === 'cast' || CAST_SKILLS.has(id)) return FRAMES.cast;
  if (cast.phase === 'startup') return FRAMES.windup;
  if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;

  if (UPPERCUT_SKILLS.has(id)) return FRAMES.uppercut;
  if (THRUST_SKILLS.has(id)) return FRAMES.thrust;
  if (DRAW_SLASH_SKILLS.has(id)) return FRAMES.drawSlash;
  return FRAMES.slashFore;
}

/** 已生成高精无缝视差图层的舞台主题 ID */
export const ART_STAGE_THEMES = ['training', ...CITY_STAGES.map(t => t.id), ...KINGDOM_STAGES.map(t => t.id), ...VILLAGE_STAGES.map(theme => theme.id), ...PIRATE_STAGES.map(theme => theme.id), ...TRAIN_STAGES.map(theme => theme.id), 'town'] as const;
export const TOWN_SKY_KEY = 'artstage:sky:town';
export const TOWN_SKY_PATH = './assets/stages/town/sky.png';
export const GATE_BASE_KEY = 'artstage:gate-base:town';
export const TOWN_PORTAL_KEY = 'artstage:portal:town';
export function gateTheme(search: string) {
  const gate = new URLSearchParams(search).get('gate');
  if (gate === 'solar') return { path: './assets/stages/town/gate-solar.png', glow: 0xffaf38 };
  if (gate === 'azure') return { path: './assets/stages/town/gate-azure.png', glow: 0x42deff };
  return { path: './assets/stages/town/gate-lunar.png', glow: 0x993aff };
}
export const TOWN_GATE = gateTheme(globalThis.location?.search ?? '');
export const TOWN_PORTAL_PATH = TOWN_GATE.path;

const ART_STAGE_SET = new Set<string>(ART_STAGE_THEMES);

export function hasStageArt(themeId: string): boolean {
  return ART_STAGE_SET.has(themeId);
}

export function stageBackdropKey(themeId: string): string {
  return `artstage:backdrop:${themeId}`;
}

export function stageFloorKey(themeId: string): string {
  return `artstage:floor:${themeId}`;
}

export function stageBackdropPath(themeId: string): string {
  return `./assets/stages/${themeId}/backdrop.png`;
}

export function stageFloorPath(themeId: string): string {
  return `./assets/stages/${themeId}/floor.png`;
}

/** 已接入高精 4 帧待机精灵表的城镇 NPC ID */
export const TOWN_NPC_ART_IDS = ['selia', 'kiri', 'krent', 'linus', 'gsd', 'lorien', 'daphne', 'grandis'] as const;

const TOWN_NPC_SET = new Set<string>(TOWN_NPC_ART_IDS);

/** 城镇 NPC 图集单元格与锚点规格（4 列 × 1 行 = 512×144） */
export const NPC_FRAME = {
  width: 128,
  height: 144,
  anchorX: 64,
  anchorY: 134,
  scale: 0.94,
} as const;

export function hasNpcArt(npcId: string): boolean {
  return TOWN_NPC_SET.has(npcId);
}

export function npcSheetKey(npcId: string): string {
  return `actor:npc-${npcId}`;
}

export function npcSheetPath(npcId: string): string {
  return `./assets/actors/npc-${npcId}.png`;
}

/** 已接入高精 4 帧待机精灵表的鬼剑士职业 ID（狂战士 / 阿修罗；剑魂使用全动作图集 swordmaster-c） */
export const HERO_IDLE_ART_IDS = [
  'berserker',
  'asura',
  'sword',
  'sword-female',
  'gun',
  'gun-male',
  'mage',
  'mage-male',
  'fighter',
  'fighter-female',
  'priest',
  'priest-female',
] as const;

const HERO_IDLE_SET = new Set<string>(HERO_IDLE_ART_IDS);

/** 已接入高精 4 帧奔跑精灵表的鬼剑士职业 ID */
export const HERO_MOVE_ART_IDS = HERO_IDLE_ART_IDS;

const HERO_MOVE_SET = new Set<string>(HERO_MOVE_ART_IDS);

/** 已接入高精 4 帧走动精灵表的鬼剑士职业 ID */
export const HERO_WALK_ART_IDS = ['swordmaster', ...HERO_IDLE_ART_IDS] as const;

const HERO_WALK_SET = new Set<string>(HERO_WALK_ART_IDS);

/** 狂战士 / 阿修罗 2× 高清 4 帧待机/奔跑/走动图集规格（4 列 × 1 行 = 1536×288，与剑魂同显示身高） */
export const HERO_IDLE_FRAME = {
  width: 384,
  height: 288,
  anchorX: 192,
  anchorY: 268,
  scale: 0.47,
} as const;

export function hasHeroIdleArt(characterId: string): boolean {
  return HERO_IDLE_SET.has(characterId);
}

export function heroIdleSheetKey(characterId: string): string {
  return `actor:${characterId}-idle`;
}

export function heroIdleSheetPath(characterId: string): string {
  return `./assets/actors/${characterId}-idle.png`;
}

export function hasHeroMoveArt(characterId: string): boolean {
  return HERO_MOVE_SET.has(characterId);
}

export function heroMoveSheetKey(characterId: string): string {
  return `actor:${characterId}-move`;
}

export function heroMoveSheetPath(characterId: string): string {
  return `./assets/actors/${characterId}-move.png`;
}

export function hasHeroWalkArt(characterId: string): boolean {
  return HERO_WALK_SET.has(characterId);
}

export function heroWalkSheetKey(characterId: string): string {
  return `actor:${characterId}-walk`;
}

export function heroWalkSheetPath(characterId: string): string {
  return `./assets/actors/${characterId}-walk.png`;
}

/** 搬运自 dawnbreak/art/final/fx 的战斗 / 技能特效精灵清单（public/assets/fx/*.webp） */
export const COMBAT_FX_NAMES = [
  'slash',
  'slashx',
  'thrust',
  'swordrain',
  'tornado',
  'vortex',
  'wave',
  'burst',
  'crit',
  'spark',
  'dust',
  'shock',
  'aura',
  'crossx',
  'rune',
  'hexagram',
  'pillar',
  'bloodhand',
  'bloodpillar',
  'bloodwave',
  'bz_bloodsword',
  'bz_demon',
  'explosion',
  'lava',
  'as_raijin',
  'as_vajra',
  'fudo',
  'lightning',
  'thunderbolt',
  'frost',
  'icespike',
  'icewall',
  'flame',
  'fireball',
  'darkorb',
  'orb',
  'cutin_berserker',
  'cutin_asura',
] as const;

export type CombatFxName = (typeof COMBAT_FX_NAMES)[number];

export function combatFxKey(name: string): string {
  return `fx:${name}`;
}

export function combatFxPath(name: string): string {
  return `./assets/fx/${name}.webp`;
}

/** 剑魂专属飘逸水墨特效高清贴图清单（public/assets/fx/swordmaster/*.webp） */
export const SWORDMASTER_FX_NAMES = [
  'badao_ring',
  'ink_cloud_arc',
  'slash_needle_arc',
  'slash_gold_crescent',
  'jianwu_wave',
  'screen_crack_slash',
  'starburst_ray',
  'comet_tail',
  'sword_sacred_1',
  'sword_sacred_2',
  'sword_sacred_3',
  'sword_sacred_4',
  'sword_pillar_glow',
  'baofeng_circle',
  'meteor_burst',
  'meteor_reticle',
  'wanjian_moon_bg',
  'sm_cutin',
  'dragon_rush',
] as const;

export type SwordmasterFxName = (typeof SWORDMASTER_FX_NAMES)[number];

export function smFxKey(name: SwordmasterFxName): string {
  return `smfx:${name}`;
}

export function smFxPath(name: SwordmasterFxName): string {
  return `./assets/fx/swordmaster/${name}.webp`;
}

/** 角色换装挂载配件 / 光环 / 宠物纹理清单 */
export const AVATAR_ACC_KEYS = [
  'spring_hat',
  'spring_hair',
  'spring_face',
  'summer_hat',
  'summer_hair',
  'summer_face',
  'academy_hat',
  'academy_hair',
  'academy_face',
  'sky1_hat',
  'sky1_hair',
  'sky2_hat',
  'sky2_hair',
] as const;

export const AURA_ART_IDS = ['spring', 'summer', 'academy', 'supreme', 'box'] as const;
export const PET_ART_IDS = ['fox', 'lion', 'owl', 'panda', 'pegasus', 'seal'] as const;

export function avatarAccKey(key: string): string {
  return `avatar-acc:${key}`;
}

export function avatarAccPath(key: string): string {
  return `./assets/avatar/${key}.webp`;
}

export function auraArtKey(id: string): string {
  return `aura-art:${id}`;
}

export function auraArtPath(id: string): string {
  return `./assets/aura/${id}.webp`;
}

export function petFrameKey(id: string, frame: number): string {
  return `pet-art:${id}:${frame % 4}`;
}

export function petFramePath(id: string, frame: number): string {
  return `./assets/pet/${id}_${frame % 4}.webp`;
}

export function weaponArtKey(key: string): string {
  return `weapon-art:${key}`;
}
