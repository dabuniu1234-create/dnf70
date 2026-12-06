/**
 * 属性模型类型 · 纯规则层（docs/design/70/formulas.md §1）。
 *
 * 三层结构（StatBlock）：base（等级成长 + 裸装）→ equipment（部位属性 / 附魔 / 强化 / 增幅 / 套装）→ buff（技能 Buff / 异常，动态）。
 * 每层是一张「加算表」StatLayer：同一 key 在各层相加；百分比类 key（攻速 / 暴击 / 精通 …）单位是百分点（30 = 30%）。
 * 面板 StatPanel 由 computePanel() 从 StatBlock 推出，伤害公式 computeDamage() 只读 StatPanel。
 *
 * 标 ※ 的常量是 formulas.md 给出的「本项目设计建议值」（原版待确认），来源逐条见 formulas-impl.md。
 */

/** 四属性 */
export type Element = 'fire' | 'ice' | 'light' | 'dark';
export const ELEMENTS: readonly Element[] = ['fire', 'ice', 'light', 'dark'];

export interface ElementValues {
  readonly fire: number;
  readonly ice: number;
  readonly light: number;
  readonly dark: number;
}

/** 一期等级上限（main-design §0：70 版本） */
export const LEVEL_CAP = 70;

/**
 * 全部属性 key（加算）。分组：
 * - 四维 / HP / MP：str int vit spr hp mp
 * - 攻击：weaponPhys（武器物攻）enchantPhys（附魔物攻）otherPhys（其它基础物攻，如破极兵刃）masteryPct（武器精通比率 %）；魔法同理
 * - independent 独立攻击；ignoreAtk 无视防御攻击力（强化 / 增幅）
 * - 暴击 pcrit mcrit；属强 ××Strong；属抗 ××Resist；防御 pdef mdef
 * - 速度 aspd cast mspd；命中 hit；回避 evade
 * - damagePct 黄字（攻击类增幅，加算 %）；additionalPct 白字（附加伤害 %）；antiMagic 抗魔值
 */
export const STAT_KEYS = [
  'str',
  'int',
  'vit',
  'spr',
  'hp',
  'mp',
  'weaponPhys',
  'enchantPhys',
  'otherPhys',
  'masteryPct',
  'weaponMag',
  'enchantMag',
  'otherMag',
  'masteryMagPct',
  'independent',
  'ignoreAtk',
  'pcrit',
  'mcrit',
  'fireStrong',
  'iceStrong',
  'lightStrong',
  'darkStrong',
  'fireResist',
  'iceResist',
  'lightResist',
  'darkResist',
  'pdef',
  'mdef',
  'aspd',
  'cast',
  'mspd',
  'hit',
  'evade',
  'damagePct',
  'additionalPct',
  'antiMagic',
] as const;

export type StatKey = (typeof STAT_KEYS)[number];

/** 一层属性表：只写有值的 key */
export type StatLayer = Readonly<Partial<Record<StatKey, number>>>;

export type StatLayerName = 'base' | 'equipment' | 'buff';

/** 分层属性源：面板计算与存档校验（main-design §7.4「按装备 + 技能重算」）的输入 */
export interface StatBlock {
  /** 等级（防御公式用攻击方等级；等级差用双方等级） */
  readonly level: number;
  /** 基础：等级成长 + 裸装 */
  readonly base: StatLayer;
  /** 装备：部位属性 + 附魔 + 强化 / 增幅 + 套装 */
  readonly equipment: StatLayer;
  /** buff：常驻被动 / 技能 Buff（动态部分由伤害结算时叠加实体 BuffRuntime 的聚合结果） */
  readonly buff: StatLayer;
  /** 武器属性（光剑自带光 / 属性攻击附魔 / 雷神之息）：无属性技能继承它（formulas §5） */
  readonly weaponElement: Element | undefined;
}

/** 属抗结算口径（见 formulas-impl.md §2） */
export type ResistMode = 'subtract' | 'percent' | 'none';

/** 面板：computePanel() 的输出，伤害公式与 UI 只读它 */
export interface StatPanel {
  readonly level: number;
  // 四维（已含抗魔奖励）
  readonly str: number;
  readonly int: number;
  readonly vit: number;
  readonly spr: number;
  /** 1 + STR/250 */
  readonly strMultiplier: number;
  /** 1 + INT/250 */
  readonly intMultiplier: number;
  /** HP / MP 上限（※ baseHp + VIT×25、baseMp + SPR×20） */
  readonly hp: number;
  readonly mp: number;
  /** 基础物攻（武器 + 附魔 + 其它）× (1 + 精通%)，未乘力量 */
  readonly weaponPhysicalAtk: number;
  /** 面板物攻 = round(基础物攻 × 力量倍率) + 无视 */
  readonly physicalAtk: number;
  readonly weaponMagicalAtk: number;
  readonly magicalAtk: number;
  /** 无视防御攻击力（同时作用于物攻 / 魔攻） */
  readonly ignoreAtk: number;
  /** 独立攻击 */
  readonly independent: number;
  /** 暴击率 0..1 */
  readonly pcrit: number;
  readonly mcrit: number;
  readonly elStrong: ElementValues;
  readonly elResist: ElementValues;
  readonly pdef: number;
  readonly mdef: number;
  /** 命中 / 回避（百分点） */
  readonly hitPct: number;
  readonly evadePct: number;
  /** 攻速 / 施放 / 移速（百分点） */
  readonly aspd: number;
  readonly cast: number;
  readonly mspd: number;
  /** ※ 动作帧时间倍率 = 1 / (1 + 攻速%) */
  readonly frameScale: number;
  /** ※ 施法帧时间倍率 = 1 / (1 + 施放%) */
  readonly castScale: number;
  /** 移速倍率 = 1 + 移速% */
  readonly moveSpeedMultiplier: number;
  /** 黄字合计（百分点，加算） */
  readonly damagePct: number;
  /** 白字合计（百分点） */
  readonly additionalPct: number;
  readonly antiMagic: number;
  /** 抗魔门槛（地下城属性）；undefined = 无抗魔结算 */
  readonly antiMagicThreshold: number | undefined;
  /** 抗魔奖励（0..+0.2，已作用于四维；伤害公式再乘一次 1 + 奖励） */
  readonly antiMagicBonus: number;
  /** 抗魔惩罚（0..0.7，已作用于攻击 / HP / MP） */
  readonly antiMagicPenalty: number;
  readonly weaponElement: Element | undefined;
}

/** 伤害类型（与 combat/skills.ts 的 DamageType 同形；stats 不依赖 combat） */
export type DamageKind = 'physical' | 'magical' | 'fixed' | 'true';

/** 固伤的加成属性：str = 物理固伤（力量倍率 / 物防 / 物暴），int = 魔法固伤（智力倍率 / 魔防 / 魔暴） */
export type FixedScale = 'str' | 'int';

/** 一次命中（伤害公式的输入；HitSpec 的子集，结构兼容） */
export interface DamageHit {
  damageType: DamageKind;
  /** 技能 %（180 = 180%） */
  percent?: number;
  /** 固伤基础：1000 独立基准下的固伤面板（berserker.md「独立×k」= k × 1000）；真实伤害时为绝对值 */
  flat?: number;
  /** 固伤按力量 / 智力加成，缺省 str */
  fixedScale?: FixedScale;
  /** 技能自带属性；缺省无属性 → 继承武器属性 */
  element?: Element;
  /** 多重属性（取目标最低属抗结算）；非空时优先于 element */
  elements?: readonly Element[];
}

/** 公式常量（formulas.md 逐条；※ = 设计建议值） */
export const FORMULA = Object.freeze({
  /** §1 力量 / 智力：每 250 点翻一倍 */
  STR_PER_DOUBLE: 250,
  /** §1 独立攻击：1000 为基准 */
  INDEPENDENT_BASE: 1000,
  /** §1 ※ HP = baseHp + VIT × 25 */
  HP_PER_VIT: 25,
  /** §1 ※ MP = baseMp + SPR × 20 */
  MP_PER_SPR: 20,
  /** §1 属强：每 22 点 = 10% → 倍率 = 1 + (属强 − 属抗) / 220 */
  ELEMENT_DIVISOR: 220,
  /** §2.3 防御减伤 = 1 − 防御 / (防御 + 攻击方等级 × 200) */
  DEFENSE_PER_LEVEL: 200,
  /** §2.3 暴击 ×1.5 */
  CRIT_MULTIPLIER: 1.5,
  /** §2.3 破招 ×1.25 */
  COUNTER_MULTIPLIER: 1.25,
  /** §2.3 ※ 等级差：每低 1 级 −2%，上限 −20% */
  LEVEL_DIFF_PER_LEVEL: 0.02,
  LEVEL_DIFF_CAP: 0.2,
  /** §6 抗魔：高于门槛每 1 点 +2%，最多 +20% */
  ANTI_MAGIC_BONUS_PER_POINT: 0.02,
  ANTI_MAGIC_BONUS_MAX: 0.2,
  /** §6 抗魔：低于门槛最多 −70% */
  ANTI_MAGIC_PENALTY_MAX: 0.7,
  /** §1 ※ 命中率 = clamp(0.95 + 命中% − 回避%, 0.05, 1) */
  BASE_HIT_RATE: 0.95,
  HIT_RATE_MIN: 0.05,
  /** §1 ※ 属性抗性受伤倍率 = 1 − 抗性 / 100，下限 0.3 */
  RESIST_TAKEN_FLOOR: 0.3,
});
