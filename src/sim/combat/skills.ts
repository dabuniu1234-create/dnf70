/**
 * 技能定义与运行时（纯规则层）。
 *
 * 技能 = 帧数据 + 命中效果 + 形态（近战 / 多段 / 投射物 / 区域 / 持续 / 位移 / 抓取 / Buff）+ 冷却 / MP。
 * 数值表（src/data/skills/*）只填这里的数据结构；施放、判定、结算在 combat/combat.ts。
 */

import type { FrameData } from '../core/frame-data';
import type { Action } from '../input';
import type { Element, FixedScale } from '../stats/types';

export type SkillType = 'melee' | 'multi' | 'projectile' | 'area' | 'sustained' | 'dash' | 'grab' | 'buff';
export type DamageType = 'physical' | 'magical' | 'fixed' | 'true';

/** 命中效果：伤害接口的输入 + 打击反馈参数 */
export interface HitSpec {
  /** 百分比伤害（技能%），伤害函数按攻击者面板换算 */
  damagePercent?: number;
  /**
   * 固定伤害。damageType 非 true 时 = 技能基础固伤（1000 独立基准下的固伤面板，
   * 即 characters/*.md「独立×k」的 k × 1000；实际 = × 独立/1000 × (1 + 力量/250)）；
   * damageType = true 时为绝对值。可与 damagePercent 同时给（如崩山击 691% + 独立×12.44）。
   */
  damageFlat?: number;
  damageType: DamageType;
  /** 固伤按力量（物理固伤，默认）还是智力（魔法固伤）加成；同时决定走物防 / 魔防与物暴 / 魔暴 */
  fixedScale?: FixedScale;
  /** 技能自带属性（火 / 冰 / 光 / 暗）；缺省无属性 → 继承武器属性（formulas §5） */
  element?: Element;
  /** 多重属性技能：结算时取目标最低属抗的那个（formulas §2.3）；非空时优先于 element */
  elements?: readonly Element[];
  /** 顿帧 tick（攻击者与受击者同时冻结）；缺省用调参 combat.hitStopMs */
  hitstopTicks?: number;
  /** 受击硬直 tick */
  hitstunTicks: number;
  /** 击退距离（像素，沿攻击者朝向）；缺省用调参 combat.knockbackDistance，0 = 不退 */
  knockbackDistance?: number;
  /** 击退纵向偏移（像素，朝远离攻击者的一侧） */
  knockbackDepth?: number;
  /** 浮空高度（像素）→ 起跳速度；> 0 即浮空 */
  launchHeight?: number;
  /** 落地后倒地 tick（浮空 / 倒地都用它） */
  knockdownTicks?: number;
  /** 霸体破除值：扣减目标 superArmorHits */
  superArmorBreak?: number;
  /** 命中附加的 debuff（buff id） */
  debuffId?: string;
  /** 抓取：目标被控制 tick 数（期间跟随抓取者） */
  grabTicks?: number;
}

/** 攻击框尺寸（相对施放者脚底）：从身体前缘向前伸 reach，纵深半深 depth/2，高度 [z0, z1] */
export interface AttackRange {
  reach: number;
  depth: number;
  z0: number;
  z1: number;
  offset?: number;
}

export interface ProjectileSpec {
  speed: number;
  lifetimeTicks: number;
  radius: number;
  count?: number;
  /** 多发时相邻两发的纵向间距（像素） */
  spreadDepth?: number;
  pierce?: boolean;
  gravity?: number;
}

export interface AreaSpec {
  radius: number;
  ticks: number;
  hitInterval: number;
  z0?: number;
  z1?: number;
  /** 区域圆心沿角色朝向的前方偏移量（像素；显式设置后覆盖默认的 range.reach * 0.5） */
  offset?: number;
  /** 区域跟随施放者 */
  followCaster?: boolean;
  /** 外扩区域起始半径（设置后在 ticks 期间由 startRadius 线性外扩到 radius，如破空拔刀斩） */
  startRadius?: number;
  /** 2.5D 纵深压缩比（默认 1；设 0.48 时按 2.5D 透视椭圆判定） */
  depthRatio?: number;
  /** true 时整个区域存续期间每个目标最多命中一次（用于外扩剑气环由近到远扫中一次） */
  hitOncePerTarget?: boolean;
}

export interface DashSpec {
  distance: number;
  frames: number;
  /** 起跳抛物线滞空帧数（设置后地面施放会真实离地起跳并在 hopTicks 帧后精准落地，供全职业后跳使用） */
  hopTicks?: number;
}

export interface ChargeSpec {
  /** 按住最多蓄多少 tick */
  maxTicks: number;
  /** 每蓄 1 tick 伤害 +% */
  damageBonusPctPerTick: number;
}

export interface SkillDef {
  id: string;
  name: string;
  type: SkillType;
  frame: FrameData;
  /** 冷却 tick（0 = 无冷却） */
  cooldownTicks: number;
  mpCost: number;
  hit?: HitSpec;
  range?: AttackRange;
  dash?: DashSpec;
  projectile?: ProjectileSpec;
  area?: AreaSpec;
  /** 施放时给自己上的 buff */
  selfBuffId?: string;
  /** 开关型自身 buff：已持有时再次施放即关闭该 buff */
  toggleSelfBuff?: boolean;
  charge?: ChargeSpec;
  /** 施放期间霸体 / 无敌 tick */
  superArmorTicks?: number;
  invulnerableTicks?: number;
  /** 空中可用 */
  airOk?: boolean;
  /** 受击硬直 / 倒地中也可施放（替身草人等脱身技） */
  castWhileHit?: boolean;
  /** 仅在受击硬直 / 倒地中才能施放 */
  onlyWhileHit?: boolean;
  /** 动作帧推进随角色攻速（aspd）缩放（普攻 / 三段斩等，默认 false 保持固定帧数） */
  scaleWithAspd?: boolean;
  /** 普攻连段：取消窗口内再按攻击时接的下一招 */
  comboNext?: string;
  /** 数据来源与占位标记 */
  source?: string;
  stub?: boolean;
}

/** 技能修改器（异界套等装备效果通过它注入；全部为百分比加算，0 = 无影响） */
export interface SkillModifiers {
  damagePct: number;
  cooldownPct: number;
  mpPct: number;
  hitsPct: number;
  rangePct: number;
  hitstopPct: number;
}

export const NO_MODIFIERS: SkillModifiers = Object.freeze({ damagePct: 0, cooldownPct: 0, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 });

export type ModifierProvider = (skillId: string) => SkillModifiers;

/** 一次进行中的施放 */
export interface ActiveCast {
  skillId: string;
  def: SkillDef;
  slot: number;
  /** 0 = 施放帧（frame 计 0）起 */
  startTick: number;
  /** 已进行的 tick（0 起） */
  frame: number;
  /** 攻速缩放用的浮点帧进度（仅 scaleWithAspd 技能使用） */
  frameProgress?: number;
  /** 实际段数（受 hitsPct 影响） */
  hits: number;
  /** 已蓄力 tick */
  chargedTicks: number;
  /** 每个目标已命中的段集合 */
  hitRegistered: Map<number, Set<number>>;
  /** 投射物 / 区域是否已生成 */
  spawned: boolean;
}

/**
 * 技能槽（main-design §3.2）：下标 0 = 普攻（X），1..6 = 快捷栏 1（A S D F G H），
 * 7..12 = 快捷栏 2（Q W E R T Y），13 = 指令槽（Z）。
 */
export type SkillSlots = readonly (string | null)[];

export const SLOT_ACTIONS: readonly Action[] = [
  'attack',
  'skill1',
  'skill2',
  'skill3',
  'skill4',
  'skill5',
  'skill6',
  'skill7',
  'skill8',
  'skill9',
  'skill10',
  'skill11',
  'skill12',
  'command',
];
/** 与 SLOT_ACTIONS 对应的默认按键名（HUD 显示用；改键后表现层应改用 sim/keybinds 的 keyLabel） */
export const SLOT_KEYS: readonly string[] = ['X', 'A', 'S', 'D', 'F', 'G', 'H', 'Q', 'W', 'E', 'R', 'T', 'Y', 'Z'];
export const SLOT_COUNT = SLOT_ACTIONS.length;
/** 指令槽下标（Z） */
export const COMMAND_SLOT = 13;

export function slotOfAction(action: Action): number | undefined {
  const index = SLOT_ACTIONS.indexOf(action);
  return index >= 0 ? index : undefined;
}

/** 每个实体的技能状态：槽位 + 冷却 */
export class SkillRuntime {
  readonly slots: (string | null)[];
  private readonly cooldowns = new Map<string, number>();

  constructor(slots: SkillSlots = new Array<string | null>(SLOT_COUNT).fill(null)) {
    if (slots.length > SLOT_COUNT) throw new Error(`SkillRuntime: 最多 ${SLOT_COUNT} 个槽，实际 ${slots.length}`);
    // 旧数据（7 格：普攻 + 6）自动补空到 SLOT_COUNT，槽位下标不变
    this.slots = [...slots, ...new Array<string | null>(SLOT_COUNT - slots.length).fill(null)];
  }

  setSlot(slot: number, skillId: string | null): void {
    this.slots[slot] = skillId;
  }

  remaining(skillId: string): number {
    return this.cooldowns.get(skillId) ?? 0;
  }

  isReady(skillId: string): boolean {
    return this.remaining(skillId) <= 0;
  }

  startCooldown(skillId: string, ticks: number): void {
    if (ticks > 0) this.cooldowns.set(skillId, Math.max(this.remaining(skillId), Math.ceil(ticks)));
  }

  /** 清除指定技能的冷却（用于猛龙断空斩等多段手动连放技能在连段窗口内暂缓进入正式冷却） */
  clearCooldown(skillId: string): void {
    this.cooldowns.delete(skillId);
  }

  tickCooldowns(): void {
    for (const [skillId, ticks] of this.cooldowns) {
      if (ticks <= 1) this.cooldowns.delete(skillId);
      else this.cooldowns.set(skillId, ticks - 1);
    }
  }

  cooldownSnapshot(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [skillId, ticks] of this.cooldowns) out[skillId] = ticks;
    return out;
  }
}
