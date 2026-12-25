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

/** 狂战士完整 20 帧战斗动作精灵表（4 列 × 5 行 = 1024×720，256×144 宽幅单元格，大开大合挥剑不缩水不裁切、零内置弧光） */
export const BERSERKER_SHEET_KEY = 'actor:berserker-c';
export const BERSERKER_SHEET_PATH = './assets/actors/berserker-c.png';
/** 阿修罗完整 20 帧战斗动作精灵表（4 列 × 5 行 = 1024×720，256×144 宽幅单元格，含单手推掌释放波动阵与握拳引爆姿态） */
export const ASURA_SHEET_KEY = 'actor:asura-c';
export const ASURA_SHEET_PATH = './assets/actors/asura-c.png';
export const ASURA_FRAME = {
  width: 256,
  height: 144,
  anchorX: 128,
  anchorY: 134,
  scale: 0.94,
} as const;
/** 阿修罗端游 1:1 复刻高清透明 PNG 特效贴图清单（public/assets/fx/as_*.png） */
export const ASURA_HD_FX_NAMES = [
  'as_kazan_ring',
  'as_xieguang_crescent',
  'as_xieguang_gold',
  'as_dilie_wave',
  'as_fire_blaze',
  'as_jibing_blast',
  'as_guiyin_marshmallow',
  'as_guiyin_vortex',
  'as_shayi_aura',
  'as_zhare_bind',
  'as_baofa_ring',
  'as_wushuang_dome',
  'as_wushuang_vortex',
  'as_tianlei_star',
  'as_tianlei_orb',
  'as_tianlei_beam',
  'as_vajra_rune',
  'as_antian_redeye',
  'as_tianzhao_pillar',
  'as_leishen_blue_ring',
  'as_leishen_beam',
  'as_ice_spike',
  'as_fire_pillar',
  'as_fire_orb',
  'as_zhare_ring',
  'as_budong_ring',
  'as_budong_orb',
  'as_budong_boom',
  'as_tianlei_blast',
  'as_lightning_bolt',
  'as_jiangmo_cloud',
  'as_jiangmo_sword',
  'as_antian_eye',
  'as_antian_wheel',
  'as_leishen_ring',
  'as_leishen_god',
  'as_leishen_ink',
  'as_leishen_ink_orb',
  'as_leishen_body',
  'as_leishen_arm_l',
  'as_leishen_arm_r',
  'as_antian_wing',
  'as_antian_claw',
  'as_antian_spear',
  'as_antian_wheel_red',
  'as_screen_shatter',
  // Round-2 黄金标杆 1:1 精绘资产（地裂扇形 / 大火三幕 / 一觉光翼闪击刺枪滚轮 / 真实全屏碎镜与崩飞玻璃）
  'as_dilie_fan',
  'as_jiyan_fissure',
  'as_jiyan_eruption',
  'as_jiyan_crater',
  'as_antian_wing_hd',
  'as_antian_shanji',
  'as_antian_spear_hd',
  'as_antian_wheel_hd',
  'as_shatter_glass',
  'as_shatter_shards',
] as const;

export type AsuraHdFxName = (typeof ASURA_HD_FX_NAMES)[number];

export function asHdFxKey(name: AsuraHdFxName): string {
  return `ashd:${name}`;
}

export function asHdFxPath(name: AsuraHdFxName): string {
  return `./assets/fx/${name}.png`;
}
/** 魔狱血刹一绝高清魔幻巨剑贴图（竖直剑尖朝下，透明底 PNG） */
export const BZ_MOYU_SWORD_KEY = 'fx:bz_moyu_sword_hd';
export const BZ_MOYU_SWORD_PATH = './assets/fx/bz_moyu_sword.png';

/** 狂战士端游 1:1 复刻高清血气 / 岩浆 / 碎岩 / 灭魂水墨特效贴图清单（public/assets/fx/*.png） */
export const BERSERKER_HD_FX_NAMES = [
  'bz_crater_lava',
  'bz_blood_geyser',
  'bz_nuqi_burst',
  'bz_magma_eruption',
  'bz_lava_rock_0',
  'bz_lava_rock_1',
  'bz_lava_rock_2',
  'bz_lava_rock_3',
  'bz_miehun_ink',
  'bz_miehun_aura',
  'bz_xuejian_blade',
  'bz_xuejian_boom',
  'bz_moyu_pillar',
  'bz_moyu_basewave',
  'bz_yuxue_ring',
  'bz_yuxue_blast',
  'bz_yuxue_mist',
  'bz_daxi_vortex',
  'bz_daxi_slash',
  'bz_xueyun_meteor',
  'bz_xueyun_burst',
  'bz_xuemo_0',
  'bz_xuemo_1',
  'bz_xuemo_2',
  'bz_xuemo_3',
  'bz_xuemo_4',
  'bz_xuemo_5',
  'bz_nuke_dome',
  'bz_nuke_mushroom',
  'bz_nuke_ring',
  'bz_nuke_wave',
  'bz_grab_claw',
  'bz_shihun_jet',
] as const;

export type BerserkerHdFxName = (typeof BERSERKER_HD_FX_NAMES)[number];

export function bzHdFxKey(name: BerserkerHdFxName): string {
  return `bzhd:${name}`;
}

export function bzHdFxPath(name: BerserkerHdFxName): string {
  return `./assets/fx/${name}.png`;
}
export const BERSERKER_FRAME = {
  width: 256,
  height: 144,
  anchorX: 128,
  anchorY: 134,
  scale: 0.94,
} as const;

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
      return castFrameFor(entity, cast, t);
    default:
      return FRAMES.idle[Math.floor(t / 14) % FRAMES.idle.length]!;
  }
}

function castFrameFor(entity: CombatEntity, cast: CastPose | undefined, stateTicks: number): number {
  if (!cast) {
    return stateTicks < 6 ? FRAMES.windup : stateTicks < 16 ? FRAMES.slashFore : FRAMES.recovery;
  }
  const id = baseSkillId(cast.skillId ?? '');
  const f = cast.frame ?? stateTicks;

  // 全职业统一后跳：空中按竖直速度切换起跳/下落帧，落地缓冲收势
  if (id === 'sm_backstep' || id === 'cb_backstep') {
    if (!entity.onGround) return entity.vel.z > 40 ? FRAMES.jump : FRAMES.fall;
    return f < 3 ? FRAMES.jump : FRAMES.recovery;
  }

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

  // 破军升龙击：全前冲期（0..12 帧）收刀在后、左肩前顶固定霸体硬朗前冲 → 冲至最大距离（13..20 帧）挥剑向 2 点钟方向帅气上挑重斩 → 收刀
  if (id === 'sm_pojun') {
    if (f < 13) return FRAMES.move[0]!;
    if (f <= 20) return FRAMES.slashBack;
    return FRAMES.recovery;
  }

  // 破军斩龙击：起手蓄力 → 前段肩撞突刺 → 后段升龙上挑
  if (id === 'sm_zhanlong') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return f >= 37 ? FRAMES.slashBack : FRAMES.thrust;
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

  // 一觉暴风式：起手举剑立 16 把神剑阵（0..35）→ 腾空逐把取剑高速穿梭连斩（36..156）→ 末段聚巨剑从天劈爆（157..165）
  if (id === 'sm_baofeng') {
    if (f < 36) return FRAMES.cast;
    if (f >= 157 && f <= 164) return FRAMES.uppercut;
    if (f >= 165) return FRAMES.drawSlash;
    const seq = [FRAMES.slashFore, FRAMES.slashBack, FRAMES.drawSlash];
    return seq[Math.floor((f - 36) / 4) % seq.length]!;
  }

  // 75 级破空斩（护石脱手版）：极速蓄势（0..11）→ 三残像齐斩出鞘（12..19）→ 潇洒脱手收刀
  if (id === 'sm_shenkong') {
    if (f < 12) return FRAMES.windup;
    if (f <= 19) return FRAMES.drawSlash;
    return FRAMES.recovery;
  }

  // 80 级瞬斩（护石极速版）：极速纳刀准备 -40%（0..7）→ 超音速居合穿刺（8..18）→ 背身立剑收刀（命中可中断转向）
  if (id === 'sm_shunzhan') {
    if (f < 8) return FRAMES.windup;
    if (f <= 18) return FRAMES.drawSlash;
    return FRAMES.recovery;
  }

  // 二觉流星落：极速冲天起跳（0..10）→ 高空双手托天悬停（11..136）→ 极速瞬落回地（137..146）
  if (id === 'sm_liuxing') {
    if (f <= 10) return FRAMES.jump;
    if (f >= 137) return FRAMES.thrust;
    return FRAMES.cast;
  }

  // 二觉万剑归宗一段（提速 50%）：极速展翅聚剑（0..12）→ 御剑穿刺 → 上挑收剑
  if (id === 'sm_wanjian') {
    if (f < 12) return FRAMES.cast;
    if (cast.phase === 'recovery' || cast.phase === 'done' || f >= 44) return FRAMES.uppercut;
    return Math.floor(f / 4) % 2 === 0 ? FRAMES.thrust : FRAMES.slashFore;
  }

  if (cast.style === 'cast' || CAST_SKILLS.has(id)) return FRAMES.cast;
  if (cast.phase === 'startup') return FRAMES.windup;
  if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;

  if (UPPERCUT_SKILLS.has(id)) return FRAMES.uppercut;
  if (THRUST_SKILLS.has(id)) return FRAMES.thrust;
  if (DRAW_SLASH_SKILLS.has(id)) return FRAMES.drawSlash;
  return FRAMES.slashFore;
}

/** 狂战士静态动画帧 → 20 帧精灵表索引（MenuScene / TownScene） */
export function berserkerIndexFor(anim: ActorAnim, frame: number): number {
  return swordmasterIndexFor(anim, frame);
}

/** 走动动画每帧持续 tick（60Hz 下 7 tick ≈ 117ms/帧，4 帧周期 ≈ 467ms，匹配实际步速防贴图滑步） */
export const WALK_TICKS_PER_FRAME = 7;

export function walkFrameIndex(stateTicks: number): number {
  return ((Math.floor(stateTicks / WALK_TICKS_PER_FRAME) % 4) + 4) % 4;
}

/** 狂战士规则状态 + 施放阶段 + 技能 ID → 20 帧战斗动作精灵帧索引 */
export function berserkerFrameFor(entity: CombatEntity, cast?: CastPose, gait?: 'idle' | 'walk' | 'run'): number {
  const t = entity.stateTicks;
  switch (entity.state) {
    case 'move':
      return FRAMES.move[Math.floor(t / (gait === 'walk' ? WALK_TICKS_PER_FRAME : 5)) % FRAMES.move.length]!;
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
      return berserkerCastFrameFor(entity, cast, t);
    default:
      return FRAMES.idle[Math.floor(t / 14) % FRAMES.idle.length]!;
  }
}

function berserkerCastFrameFor(entity: CombatEntity, cast: CastPose | undefined, stateTicks: number): number {
  if (!cast) {
    return stateTicks < 5 ? FRAMES.windup : stateTicks < 14 ? FRAMES.slashFore : FRAMES.recovery;
  }
  const raw = baseSkillId(cast.skillId ?? '');
  const id = raw.endsWith('_kb') ? raw.slice(0, -3) : raw;
  const f = cast.frame ?? stateTicks;

  // 双刀普攻四式：正劈 → 反斩 → 突刺 → 重劈砸斩
  if (id === 'bz_basic_1') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.slashFore;
  }
  if (id === 'bz_basic_2') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.slashBack;
  }
  if (id === 'bz_basic_3') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.thrust;
  }
  if (id === 'bz_basic_4') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.slashFore;
  }

  // 后跳：空中按竖直速度切换起跳/下落帧，落地缓冲收势
  if (id === 'bz_backstep' || id === 'cb_backstep') {
    if (!entity.onGround) return entity.vel.z > 40 ? FRAMES.jump : FRAMES.fall;
    return f < 3 ? FRAMES.jump : FRAMES.recovery;
  }
  if (id === 'bz_block') return FRAMES.windup;

  // 上挑 / 三段斩 / 银光落刃
  if (id === 'bz_uppercut') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.uppercut;
  }
  if (id === 'bz_triple') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return f % 4 < 2 ? FRAMES.slashFore : FRAMES.slashBack;
  }
  if (id === 'bz_silver') {
    if (cast.phase === 'startup') return FRAMES.jump;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.drawSlash;
  }

  // 崩山击：跃起 → 举剑下砸 → 砸地血爆
  if (id === 'bz_bengshan') {
    if (f <= 5) return FRAMES.jump;
    if (f < 10) return FRAMES.windup;
    if (f <= 20) return FRAMES.drawSlash;
    return FRAMES.recovery;
  }

  // 十字斩：竖上挑 → 横前斩 → 反手大横斩
  if (id === 'bz_shizijian') {
    if (f < 6) return FRAMES.windup;
    if (f < 12) return FRAMES.uppercut;
    if (f < 18) return FRAMES.slashFore;
    if (f < 25) return FRAMES.slashBack;
    return FRAMES.recovery;
  }

  // 噬魂之手 / 灭魂之手：鬼手前刺抓取 → 吸取蓄力 → 暴怒喷发
  if (id === 'bz_shihun_zhishou') {
    if (f < 5) return FRAMES.windup;
    if (f < 22) return FRAMES.thrust;
    if (f < 32) return FRAMES.cast;
    return FRAMES.recovery;
  }
  if (id === 'bz_miehun_zhishou') {
    if (f < 5) return FRAMES.windup;
    if (f < 26) return FRAMES.thrust;
    if (f < 104) return FRAMES.cast;
    return FRAMES.recovery;
  }

  // 血气之刃（血剑）：端游凝结血气光剑全力水平直刺贯穿 → 爆破收招
  if (id === 'bz_xuejian') {
    if (f < 4) return FRAMES.windup;
    if (f < 20) return FRAMES.thrust;
    return FRAMES.recovery;
  }

  // 嗜魂封魔斩（大吸）：霸体伸手螺旋风洞聚怪吸拉 → 260 帧端游血红上挑大斩
  if (id === 'bz_daxi') {
    if (f < 10) return FRAMES.windup;
    if (f < 260) return FRAMES.cast;
    if (f < 272) return FRAMES.uppercut;
    return FRAMES.recovery;
  }

  // 崩山裂地斩（大蹦）：跃起 → 举剑下压 → 第 14~74 帧保持拍地压剑 1 秒等岩浆喷完 → 第 75 帧起身收招！
  if (id === 'bz_dabeng') {
    if (f <= 7) return FRAMES.jump;
    if (f < 14) return FRAMES.windup;
    if (f <= 74) return FRAMES.drawSlash;
    return FRAMES.recovery;
  }

  // 怒气爆发 / 血气爆发 / 浴血之怒 / 魔狱血刹 / 死亡抗拒：蓄气 → 仰天狂怒咆哮爆发血气
  if (
    id === 'bz_nuqi' ||
    id === 'bz_xueqi_baofa' ||
    id === 'bz_yuxue_zhinu' ||
    id === 'bz_moyu_xuesha' ||
    id === 'bz_siwang_kangju' ||
    id === 'bz_baozou' ||
    id === 'bz_xuezhi_kuangbao' ||
    id === 'bz_shixue'
  ) {
    if (f < 6) return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return f < 22 ? FRAMES.cast : FRAMES.recovery;
    return FRAMES.cast;
  }

  // 魔煞血陨：仰天召唤血陨 → 砸地
  if (id === 'bz_mosha_xueyun') {
    if (f < 12) return FRAMES.cast;
    if (f < 22) return FRAMES.drawSlash;
    return FRAMES.recovery;
  }

  // 血魔·弑天：狂怒变身化作血魔扑咬（3..33 帧隐身由原版血魔巨兽代替）→ 落地核爆期间威压收招
  if (id === 'bz_xuemo_shitian') {
    if (f < 4) return FRAMES.windup;
    if (f < 32) return FRAMES.thrust;
    if (f < 96) return FRAMES.drawSlash;
    return FRAMES.recovery;
  }

  if (cast.style === 'cast') return FRAMES.cast;
  if (cast.phase === 'startup') return FRAMES.windup;
  if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
  return FRAMES.slashFore;
}

/** 阿修罗静态动画帧 → 20 帧精灵表索引（MenuScene / TownScene） */
export function asuraIndexFor(anim: ActorAnim, frame: number): number {
  return swordmasterIndexFor(anim, frame);
}

/** 阿修罗规则状态 + 施放阶段 + 技能 ID → 20 帧战斗动作精确映射（格 14 = 单手前推波动掌 / 格 15 = 握拳引爆） */
export function asuraFrameFor(entity: CombatEntity, cast?: CastPose, gait?: 'idle' | 'walk' | 'run'): number {
  const t = entity.stateTicks;
  switch (entity.state) {
    case 'move':
      return FRAMES.move[Math.floor(t / (gait === 'walk' ? WALK_TICKS_PER_FRAME : 5)) % FRAMES.move.length]!;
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
      return asuraCastFrameFor(entity, cast, t);
    default:
      return FRAMES.idle[Math.floor(t / 14) % FRAMES.idle.length]!;
  }
}

function asuraCastFrameFor(entity: CombatEntity, cast: CastPose | undefined, stateTicks: number): number {
  if (!cast) {
    return stateTicks < 5 ? FRAMES.windup : stateTicks < 13 ? FRAMES.slashFore : FRAMES.recovery;
  }
  const raw = baseSkillId(cast.skillId ?? '');
  const id = raw.endsWith('_eye') ? raw.slice(0, -4) : raw;
  const f = cast.frame ?? stateTicks;

  // 普攻三段：正手横斩 → 反手斜斩 → 水平刺枪
  if (id === 'as_basic_1') {
    return cast.phase === 'startup' ? FRAMES.windup : cast.phase === 'active' ? FRAMES.slashFore : FRAMES.recovery;
  }
  if (id === 'as_basic_2') {
    return cast.phase === 'startup' ? FRAMES.windup : cast.phase === 'active' ? FRAMES.slashBack : FRAMES.recovery;
  }
  if (id === 'as_basic_3') {
    return cast.phase === 'startup' ? FRAMES.windup : cast.phase === 'active' ? FRAMES.thrust : FRAMES.recovery;
  }
  // 后跳
  if (id === 'as_backstep' || id === 'cb_backstep') {
    if (!entity.onGround) return entity.vel.z > 40 ? FRAMES.jump : FRAMES.fall;
    return f < 3 ? FRAMES.jump : FRAMES.recovery;
  }
  // 三段斩
  if (id === 'as_triple') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return f % 4 < 2 ? FRAMES.slashFore : FRAMES.slashBack;
  }
  // 旧版不动明王阵：单手前推掌展开并维持 0.5s 强控 + 2.0s 旋转（FRAMES.drawSlash = 格 14）→ 旋转结束瞬间切握拳引爆（FRAMES.cast = 格 15）！
  if (id === 'as_budong') {
    if (f < 5) return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done' || f >= 152) return FRAMES.cast;
    return FRAMES.drawSlash;
  }
  // 单手前推波动掌类技能：鬼印珠 / 扎热 / 波动爆发 / 刀魂之卡赞
  if (id === 'as_guiyin' || id === 'as_xieguang_bodong' || id === 'as_bodong_baofa' || id === 'as_kazan') {
    if (f < 4) return FRAMES.windup;
    return FRAMES.drawSlash;
  }
  // 握拳爆发 / 觉醒类技能：天雷波动剑 / 降魔杵主动巨剑 / 一觉暗天波动眼 / 二觉雷神降世
  if (id === 'as_tianlei_bodong' || id === 'as_tianlei_jiangmo' || id === 'as_antian' || id === 'as_leishen_jiangshi') {
    if (f < 5) return FRAMES.drawSlash;
    return FRAMES.cast;
  }
  // 修罗邪光斩：蓄力阶段蓄势（windup）→ 放出大横斩（slashFore）
  if (id === 'as_xieguang') {
    if (f === 0 || cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return FRAMES.slashFore;
  }
  // 地裂 / 大小冰刃 / 大小爆炎：蓄力 → 剑刃上挑/前斩释放波动剑气
  if (id === 'as_dilie' || id === 'as_bingren' || id === 'as_jibing' || id === 'as_baoyan' || id === 'as_jiyan') {
    if (cast.phase === 'startup') return FRAMES.windup;
    if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
    return id === 'as_dilie' || id === 'as_baoyan' || id === 'as_jiyan' ? FRAMES.uppercut : FRAMES.slashFore;
  }
  if (cast.style === 'cast') return FRAMES.drawSlash;
  if (cast.phase === 'startup') return FRAMES.windup;
  if (cast.phase === 'recovery' || cast.phase === 'done') return FRAMES.recovery;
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
  'soul-bender',
  'ghostblade',
  'launcher',
  'elementalist',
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

/** 剑魂黄金标杆 1:1 高清透明 PNG 特效贴图清单（public/assets/fx/sm_*.png） */
export const SWORDMASTER_HD_FX_NAMES = [
  'sm_baofeng_ring',
  'sm_sacred_sword_ice',
  'sm_sacred_sword_gold',
  'sm_baofeng_finisher_sword',
  'sm_jianwu_wave',
  'sm_slash_crack_boom',
  'sm_meteor_ring',
  'sm_meteor_flame_pillar',
  'sm_meteor_impact_boom',
  'sm_sky_halo',
  'sm_wanjian_wing',
  'sm_wanjian_moon',
  'sm_badao_ring_hd',
  'sm_dabadao_ring_hd',
  'sm_menglong_dragon',
  'sm_menglong_tornado',
  'sm_tornado_base_ring',
  'sm_wave_vortex',
  'sm_slash_cross_burst',
  'sm_rift_slash_tear',
  'sm_rift_detonate',
  'sm_shunzhan_flash_arc',
  'sm_charge_shield',
  'sm_slash_arc_light',
  'sm_ghost_slash',
  'sm_block_shield',
  'sm_ground_shock_gold',
] as const;

export type SwordmasterHdFxName = (typeof SWORDMASTER_HD_FX_NAMES)[number];

export function smHdFxKey(name: SwordmasterHdFxName): string {
  return `smhd:${name}`;
}

export function smHdFxPath(name: SwordmasterHdFxName): string {
  return `./assets/fx/${name}.png`;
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
