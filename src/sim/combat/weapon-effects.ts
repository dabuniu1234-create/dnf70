/**
 * 72 把鬼剑士 50–70 级粉 / 史诗武器特殊效果引擎（纯规则层）。
 *
 * 设计契约：
 * - 纯规则层：禁止 import Phaser / 浏览器 API / src/data/equipment/*（防止循环依赖，purity.test.ts 守护）；
 * - 全部随机走 CombatWorld 的确定性 Rng，全部内置冷却走世界 tick（60Hz），保证回放与单测 100% 可复现；
 * - 幂等防双算：对常驻白字（无影 / 邪灵 / 赤血 / 电锯）、自带属性攻击与静态附加物攻，仅在
 *   attacker.block?.equipment 尚未计入时补足缺口，既保证当前进图立即生效，也与装备面板层合并零冲突；
 * - 零回归：attacker.weaponId 为空时返回静态空常量，不消耗 Rng，不影响既有平衡与公式测试。
 */

import { RELIC_WEAPONS, relicDamagePct } from './relic-effects';
import type { BuffDef } from '../core/buffs';
import type { CombatEntity } from '../core/entity';
import type { SimEvents, WeaponProcKind } from '../events';
import type { Rng } from '../rng';
import { defineLayer } from '../stats/block';
import type { Element, StatLayer } from '../stats/types';
import type { DamageContext } from './damage';
import type { HitSpec, SkillDef, SkillModifiers } from './skills';

const S = 60;

// ---------------------------------------------------------------------------
// 1. 武器异常状态与自身 Buff 定义（自动合并进 CombatWorld.buffs 与 data/buffs.ts）
// ---------------------------------------------------------------------------

export const WPN_BUFF = Object.freeze({
  // —— 敌方异常状态（9 种） ——
  burn: 'wpn_burn',
  freeze: 'wpn_freeze',
  bleed: 'wpn_bleed',
  shock: 'wpn_shock',
  curse: 'wpn_curse',
  stun: 'wpn_stun',
  poison: 'wpn_poison',
  bind: 'wpn_bind',
  armorBreak: 'wpn_armor_break',

  // —— 自身武器触发 Buff（12 种） ——
  ziwuAtk: 'wpn_ziwu_atk',
  liefengHaste: 'wpn_liefeng_haste',
  jixueBlessing: 'wpn_jixue_blessing',
  ailandelaMagic: 'wpn_ailandela_magic',
  fanjiCrit: 'wpn_fanji_crit',
  wuxuanBless: 'wpn_wuxuan_bless',
  selfBlind: 'wpn_self_blind',
  sichenBoost: 'wpn_sichen_boost',
  ziranFire: 'wpn_ziran_fire',
  ziranIce: 'wpn_ziran_ice',
  ziranLight: 'wpn_ziran_light',
  ziranDark: 'wpn_ziran_dark',
});

export const WEAPON_STATUS_BUFFS: readonly BuffDef[] = Object.freeze([
  // —— 敌方异常 ——
  {
    id: WPN_BUFF.burn,
    name: '灼伤',
    durationTicks: 7 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 30,
    dotDamage: 180,
    source: '武器特效：灼伤异常（天脊乾坤剑 / 布兰兹 / 死亡烈焰 / 冥火钢牙 / 自然恩赐）',
  },
  {
    id: WPN_BUFF.freeze,
    name: '冰冻',
    durationTicks: 4 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true, speedPct: -100 },
    source: '武器特效：冰冻强控（天脊骨狱息 / 自然恩赐）',
  },
  {
    id: WPN_BUFF.bleed,
    name: '武器出血',
    durationTicks: 5 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 30,
    dotDamage: 165,
    source: '武器特效：出血异常（屠戮之刃 / 毁灭之本能 / 龙族之信仰 / 戮蛊 / 罚罪 / 电锯）',
  },
  {
    id: WPN_BUFF.shock,
    name: '武器感电',
    durationTicks: 8 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 60,
    dotDamage: 90,
    source: '武器特效：感电异常（雷鸣剑 / 怒雷麒麟 / 蓝色恶魔之眼 / 自然恩赐）',
  },
  {
    id: WPN_BUFF.curse,
    name: '诅咒',
    durationTicks: 8 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: -12 },
    source: '武器特效：诅咒减防弱化（远古之断魂 / 黑刀暗月 / 双龙魔影剑 / 血之挽歌 / 自然恩赐）',
  },
  {
    id: WPN_BUFF.stun,
    name: '武器眩晕',
    durationTicks: 2 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true },
    source: '武器特效：眩晕强控（拉兹玛尔 / 战争女神之锤 / 钢铁之鳞牙 / 冥火钢牙）',
  },
  {
    id: WPN_BUFF.poison,
    name: '寒毒',
    durationTicks: 6 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: -15 },
    dotIntervalTicks: 30,
    dotDamage: 140,
    source: '武器特效：毒雾中毒（班图族的寒毒 / 阿罗那的拥抱）',
  },
  {
    id: WPN_BUFF.bind,
    name: '束缚',
    durationTicks: 3 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true, speedPct: -100 },
    source: '武器特效：全屏束缚（阿罗那的拥抱）',
  },
  {
    id: WPN_BUFF.armorBreak,
    name: '破甲',
    durationTicks: 7 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '武器特效：破甲减防 25%（子午七星剑 / 布鲁怨灵）',
  },

  // —— 自身武器触发 Buff ——
  {
    id: WPN_BUFF.ziwuAtk,
    name: '子午狂攻',
    durationTicks: 30 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: 30 },
    source: '子午七星剑：攻击 5% 触发物理攻击力 +30%，持续 30s',
  },
  {
    id: WPN_BUFF.liefengHaste,
    name: '裂风疾行',
    durationTicks: 15 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: 16 },
    source: '卡露亚的教导-裂风：攻击触发攻速与移速 +16%',
  },
  {
    id: WPN_BUFF.jixueBlessing,
    name: '汲血庇护',
    durationTicks: 20 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { atkAdd: 45 },
    source: '汲血者的庇护：攻击 3% 触发四维 +35，持续 20s',
  },
  {
    id: WPN_BUFF.ailandelaMagic,
    name: '艾兰德拉魔刃',
    durationTicks: 20 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { atkAdd: 65 },
    source: '艾兰德拉的终极太刀：普攻附加魔攻伤害 + 魔攻 +65，持续 20s',
  },
  {
    id: WPN_BUFF.fanjiCrit,
    name: '反击之瞳',
    durationTicks: 15 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { critAdd: 20 },
    source: '反击之首：破招 30% 触发暴击率 +20%、暴击伤害 +10%',
  },
  {
    id: WPN_BUFF.wuxuanBless,
    name: '无轩圣光',
    durationTicks: 20 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: 12, critAdd: 8 },
    source: '无轩之散魄：攻击 3% 触发 3s 无敌 + 20s 圣光祝福与 10 把小光剑',
  },
  {
    id: WPN_BUFF.selfBlind,
    name: '邪目失明',
    durationTicks: 10 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '地狱邪目：攻击 5% 使自身失明 10s，失明期间攻击附加 50% 白字伤害',
  },
  {
    id: WPN_BUFF.sichenBoost,
    name: '四辰斩邪',
    durationTicks: 4 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '四辰斩邪剑：50% 几率鬼斩 / 地裂 / 邪光斩 Lv +5（+35% 伤害）',
  },
  {
    id: WPN_BUFF.ziranFire,
    name: '自然恩赐·火',
    durationTicks: 23 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '自然之恩赐巨剑：赋予火属性攻击、火强 +18、2% 灼伤',
  },
  {
    id: WPN_BUFF.ziranIce,
    name: '自然恩赐·冰',
    durationTicks: 23 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '自然之恩赐巨剑：赋予冰属性攻击、冰强 +18、2% 冰冻',
  },
  {
    id: WPN_BUFF.ziranLight,
    name: '自然恩赐·光',
    durationTicks: 23 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '自然之恩赐巨剑：赋予光属性攻击、光强 +18、2% 感电',
  },
  {
    id: WPN_BUFF.ziranDark,
    name: '自然恩赐·暗',
    durationTicks: 23 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '自然之恩赐巨剑：赋予暗属性攻击、暗强 +18、2% 诅咒',
  },
]);

// ---------------------------------------------------------------------------
// 2. 跨职业异常状态互通判定（武器异常与剑魂 / 狂战异常互通）
// ---------------------------------------------------------------------------

export function isTargetBleeding(target: CombatEntity): boolean {
  return (
    target.buffs.has(WPN_BUFF.bleed) ||
    target.buffs.has('sm_bleed') ||
    target.buffs.has('bz_bleed') ||
    target.buffs.has('bz_bleed_yuxue') ||
    target.buffs.has('bz_bleed_special')
  );
}

export function isTargetBurning(target: CombatEntity): boolean {
  return target.buffs.has(WPN_BUFF.burn);
}

export function isTargetFrozen(target: CombatEntity): boolean {
  return target.buffs.has(WPN_BUFF.freeze);
}

export function isTargetShocked(target: CombatEntity): boolean {
  return target.buffs.has(WPN_BUFF.shock) || target.buffs.has('sm_electrocuted');
}

export function isTargetCursed(target: CombatEntity): boolean {
  return target.buffs.has(WPN_BUFF.curse);
}

export function isTargetStunned(target: CombatEntity): boolean {
  return (
    target.buffs.has(WPN_BUFF.stun) ||
    target.buffs.has('sm_stun') ||
    target.buffs.has('sm_stun_long') ||
    target.buffs.has('bz_stun')
  );
}

// ---------------------------------------------------------------------------
// 3. 技能 ID 标准化辅助（剥离剑魂 `@weapon` 与狂战 `_kb` 后缀）
// ---------------------------------------------------------------------------

export function normalizeWeaponSkillId(skillId: string | null | undefined): string {
  if (!skillId) return '';
  let id = skillId;
  const at = id.indexOf('@');
  if (at >= 0) id = id.slice(0, at);
  if (id.endsWith('_kb')) id = id.slice(0, -3);
  return id;
}

function isBasicAttackId(baseId: string): boolean {
  return (
    baseId.startsWith('sm_basic_') ||
    baseId.startsWith('bz_basic_') ||
    baseId.startsWith('as_basic_') ||
    baseId.startsWith('basic_')
  );
}

function planarDistance(a: CombatEntity, b: CombatEntity): number {
  const dx = a.pos.x - b.pos.x;
  const dy = a.pos.y - b.pos.y;
  return Math.hypot(dx, dy);
}

// ---------------------------------------------------------------------------
// 4. 全部 72 把武器特效规格表（同时覆盖 codex_* 与 weapons.ts 独立 id）
// ---------------------------------------------------------------------------

export interface WeaponEffectSpec {
  readonly id: string;
  readonly name: string;
  /** 自带属性攻击（用于装备面板未带 weaponElement 时的兜底） */
  readonly intrinsicElement?: Element;
  /** 常驻白字附加伤害 %（幂等防双算：仅当 equipment.additionalPct 未覆盖时补足） */
  readonly constAdditionalPct?: number;
  /** 静态额外物攻兜底（如破碎之命运 +167、黄金锤 +150、邪龙每级+3） */
  readonly fallbackOtherPhys?: number;
  /** 静态额外独立兜底 */
  readonly fallbackIndependent?: number;
  /** 暴击伤害加成 % */
  readonly critDamageBonusPct?: number;
  /** 破招伤害加成 % */
  readonly counterDamageBonusPct?: number;
  /** 常驻通用技能 / 攻击伤害加成 %（如精通 / 剑意 / 重锤） */
  readonly passiveSkillPct?: number;
  /** 普攻 / 里鬼增伤 % */
  readonly basicDamagePct?: number;
  /** 固伤技能额外增伤 % */
  readonly fixedSkillPct?: number;
  /** 指定基础技能伤害加成 %（按标准化后的基础 skillId 查表） */
  readonly skillDamagePct?: Readonly<Record<string, number>>;
  /** 指定技能修改器（冷却 % / 范围 %，接入 tryCast） */
  readonly skillMods?: Readonly<Record<string, { cooldownPct?: number; rangePct?: number }>>;
  /** 条件附加伤害（白字 % / 黄字 % / 感电固定伤害） */
  readonly vsStatus?: {
    readonly status: 'bleed' | 'burn' | 'freeze' | 'shock' | 'curse' | 'stun' | 'self_blind';
    readonly additionalPct?: number;
    readonly damagePct?: number;
    readonly additionalFlat?: number;
  };
  /** 近距离增伤（平面距离 ≤ rangePx） */
  readonly closeRange?: {
    readonly rangePx: number;
    readonly damagePct?: number;
    readonly additionalPct?: number;
  };
  /** 空中 / 跳跃攻击黄字增伤 % */
  readonly airDamagePct?: number;
  /** 自身 Buff 强化（如远古遗愿破极、恶魔奴隶暴走、青铜剑卡赞/刻印） */
  readonly buffEnhance?: {
    readonly requiresBuffs: readonly string[];
    readonly otherPhys?: number;
    readonly str?: number;
    readonly int?: number;
    readonly pcrit?: number;
    readonly independent?: number;
    readonly damagePct?: number;
  };
  /** 自身高血量条件加成（如罚罪 HP ≥ 50% +50 力量） */
  readonly highHpBonus?: { readonly minPct: number; readonly str?: number; readonly damagePct?: number };
  /** 自身低血量条件加成（如幸存者逆境孤勇） */
  readonly lowHpBonus?: { readonly maxPct: number; readonly int?: number; readonly damagePct?: number };
  /** 施放时特效（追踪火球 / 普攻剑气 / 血蝴蝶 / 四辰强化 / 自然四象） */
  readonly onCast?:
    | 'guangyan_orbs'
    | 'juguang_wave'
    | 'xuewu_butterflies'
    | 'sichen_roll'
    | 'ziran_rotate';
  /** 命中施加敌方异常 */
  readonly inflict?: {
    readonly buffId: string;
    readonly chance: number;
    readonly onlySkills?: readonly string[];
    readonly airChance?: number;
    readonly closeRangePx?: number;
    readonly aoeAll?: boolean;
    readonly procKind?: WeaponProcKind;
    readonly label?: string;
  };
  /** 命中第二异常（如冥火钢牙同时高率眩晕 + 灼伤） */
  readonly inflict2?: {
    readonly buffId: string;
    readonly chance: number;
    readonly procKind?: WeaponProcKind;
    readonly label?: string;
  };
  /** 命中触发视觉 + 额外爆发打击 */
  readonly onHitBurst?: {
    readonly kind: WeaponProcKind;
    readonly chance: number;
    readonly label: string;
    /** 基于攻击方物/魔攻的倍率（保证在不同面板下都合理有感） */
    readonly atkScale: number;
    /** 最低保底伤害 */
    readonly minDamage: number;
    /** 最高上限（防低血怪一击秒穿） */
    readonly maxDamage: number;
    /** 内置冷却 tick（防多段高频连刷） */
    readonly icdTicks: number;
    /** 仅在指定技能触发 */
    readonly onlySkills?: readonly string[];
    /** 仅在第 N 段命中触发（如十字斩刀-斗三段第 3 击 hitIndex === 2） */
    readonly onlyHitIndex?: number;
    /** 仅破招触发 */
    readonly onlyCounter?: boolean;
    /** 空中触发几率覆盖（如血蝴蝶之怒空中 30%） */
    readonly airChance?: number;
    /** 附带浮空高度 */
    readonly launchHeight?: number;
    /** 附带强制硬直（如布鲁怨灵打断） */
    readonly interruptTicks?: number;
    /** 附带敌方 debuff */
    readonly applyDebuffId?: string;
    /** 范围波及半径（>0 时命中周围敌人） */
    readonly splashRadius?: number;
    /** 发射投射物（如血光摄魂刃猩红十字） */
    readonly spawnCrossProjectile?: boolean;
  };
  /** 命中触发自身 Buff / 无敌 / 回血回蓝 / 驱散 */
  readonly onHitSelf?: {
    readonly chance: number;
    readonly buffId?: string;
    readonly onlyCounter?: boolean;
    readonly invulnTicks?: number;
    readonly healHpPct?: number;
    readonly healMpPct?: number;
    readonly dispelTarget?: boolean;
    readonly procKind?: WeaponProcKind;
    readonly label?: string;
    readonly icdTicks?: number;
  };
  /** 攻击被无敌 Miss 时触发（尤里斯次元光剑 50% 次元斩） */
  readonly onMissDimensionSlash?: { readonly chance: number; readonly label: string };
}

const RAW_SPECS: readonly WeaponEffectSpec[] = [
  ...RELIC_WEAPONS,
  // ———————————————————————— 太刀（17 把） ————————————————————————
  {
    id: 'codex_liuguang',
    name: '流光星陨刀',
    intrinsicElement: 'fire',
    skillDamagePct: { as_fire: 10, sm_ghostslash: 10 },
    onHitBurst: {
      kind: 'meteor',
      chance: 0.02,
      label: '陨石坠落',
      atkScale: 0.45,
      minDamage: 320,
      maxDamage: 1800,
      icdTicks: 24,
      splashRadius: 90,
      applyDebuffId: WPN_BUFF.burn,
    },
  },
  {
    id: 'codex_shizi_dou',
    name: '十字斩刀-斗',
    skillDamagePct: { sm_triple: 15 },
    onHitBurst: {
      kind: 'explosion',
      chance: 1,
      label: '十字爆裂',
      atkScale: 0.35,
      minDamage: 240,
      maxDamage: 1400,
      icdTicks: 12,
      onlySkills: ['sm_triple'],
      onlyHitIndex: 2,
      launchHeight: 110,
      splashRadius: 72,
    },
  },
  {
    id: 'codex_xuewu',
    name: '血舞旋月刀',
    skillDamagePct: { sm_badao: 12, sm_dabadao: 12 },
    onCast: 'xuewu_butterflies',
  },
  {
    id: 'codex_lugu',
    name: '戮蛊的骨刃',
    skillDamagePct: { sm_badao: 30, sm_dabadao: 30, as_musou: 30, bz_daxi: 30, sm_ghostslash: 30 },
    inflict: { buffId: WPN_BUFF.bleed, chance: 1, onlySkills: ['as_musou'], label: '骨刃出血' },
  },
  {
    id: 'codex_tulu',
    name: '屠戮之刃',
    inflict: { buffId: WPN_BUFF.bleed, chance: 0.05 },
    vsStatus: { status: 'bleed', additionalPct: 30 },
  },
  {
    id: 'codex_yueguang',
    name: '月之光芒',
    skillDamagePct: { sm_ghostslash: 25 },
    skillMods: { sm_ghostslash: { cooldownPct: -15 } },
  },
  {
    id: 'codex_bantu',
    name: '班图族的寒毒',
    intrinsicElement: 'ice',
    skillDamagePct: { as_ice: 16, as_ice2: 16 },
    onHitBurst: {
      kind: 'poison_mist',
      chance: 0.02,
      label: '寒毒喷雾',
      atkScale: 0.28,
      minDamage: 200,
      maxDamage: 1100,
      icdTicks: 30,
      splashRadius: 95,
      applyDebuffId: WPN_BUFF.poison,
    },
  },
  {
    id: 'codex_shizi_shan',
    name: '十字斩刀-闪',
    skillDamagePct: { sm_badao: 40, sm_dabadao: 40, sm_menglong: 40, sm_ghostslash: 40 },
  },
  {
    id: 'codex_xueguang',
    name: '血光摄魂刃',
    onHitBurst: {
      kind: 'dark_slash',
      chance: 0.05,
      label: '猩红十字',
      atkScale: 0.26,
      minDamage: 180,
      maxDamage: 950,
      icdTicks: 18,
      spawnCrossProjectile: true,
    },
    onHitSelf: {
      chance: 0.01,
      healHpPct: 2,
      healMpPct: 2,
      icdTicks: 30,
      label: '摄魂回复',
    },
  },
  {
    id: 'codex_jixue',
    name: '汲血者的庇护',
    onHitSelf: {
      chance: 0.03,
      buffId: WPN_BUFF.jixueBlessing,
      healHpPct: 3,
      healMpPct: 2,
      procKind: 'rune_burst',
      label: '汲血庇护',
      icdTicks: 60,
    },
  },
  {
    id: 'codex_heidao',
    name: '黑刀-暗月',
    intrinsicElement: 'dark',
    skillDamagePct: { sm_ghostslash: 16 },
    inflict: { buffId: WPN_BUFF.curse, chance: 0.02, procKind: 'dark_slash', label: '暗月诅咒' },
  },
  {
    id: 'codex_ailandela',
    name: '艾兰德拉的终极太刀',
    passiveSkillPct: 6,
    onHitSelf: {
      chance: 0.05,
      buffId: WPN_BUFF.ailandelaMagic,
      procKind: 'rune_burst',
      label: '终极魔刃',
      icdTicks: 90,
    },
  },
  {
    id: 'codex_taitan_taidao',
    name: '泰坦的净化太刀',
    buffEnhance: {
      requiresBuffs: ['as_mark', 'bz_baozou', 'sm_poji'],
      str: 45,
      int: 45,
      damagePct: 6,
    },
  },
  {
    id: 'codex_lanuo',
    name: '火焰之拉诺',
    intrinsicElement: 'fire',
    skillDamagePct: { as_fire: 16, sm_ghostslash: 12 },
  },
  {
    id: 'codex_xuehudie',
    name: '血蝴蝶之怒',
    onHitBurst: {
      kind: 'blood_butterfly',
      chance: 0.15,
      airChance: 0.3,
      label: '血蝴蝶之影',
      atkScale: 0.28,
      minDamage: 200,
      maxDamage: 1200,
      icdTicks: 18,
      splashRadius: 75,
    },
  },
  {
    id: 'codex_aluona',
    name: '阿罗那的拥抱',
    skillDamagePct: { sm_ghostslash: 20 },
    inflict: { buffId: WPN_BUFF.bind, chance: 0.02, aoeAll: true, procKind: 'dark_slash', label: '暗藤束缚' },
    inflict2: { buffId: WPN_BUFF.poison, chance: 0.06 },
  },
  {
    id: 'codex_longzu',
    name: '龙族之信仰',
    critDamageBonusPct: 10,
    inflict: { buffId: WPN_BUFF.bleed, chance: 0.1 },
  },

  // ———————————————————————— 光剑（16 把） ————————————————————————
  {
    id: 'codex_guangyan',
    name: '光炎剑-烈日裁决',
    onCast: 'guangyan_orbs',
  },
  {
    id: 'codex_tianxingzhe',
    name: '天行者',
    skillDamagePct: { sm_uppercut: 15 },
    basicDamagePct: 8,
  },
  {
    id: 'codex_tianji_qiankun',
    name: '天脊乾坤剑',
    intrinsicElement: 'fire',
    inflict: { buffId: WPN_BUFF.burn, chance: 0.02, procKind: 'burn_flare', label: '乾坤灼伤' },
    vsStatus: { status: 'burn', additionalPct: 50 },
  },
  {
    id: 'codex_juguang',
    name: '聚光剑-破幻者',
    onCast: 'juguang_wave',
  },
  {
    id: 'codex_shuanglong',
    name: '双龙魔影剑',
    intrinsicElement: 'dark',
    inflict: { buffId: WPN_BUFF.curse, chance: 0.02, procKind: 'dark_slash', label: '魔影诅咒' },
    passiveSkillPct: 5,
  },
  {
    id: 'codex_fuchou',
    name: '复仇之剑-夺魂者',
    counterDamageBonusPct: 20,
    onHitBurst: {
      kind: 'lightning',
      chance: 0.2,
      onlyCounter: true,
      label: '雷光爆炸',
      atkScale: 0.42,
      minDamage: 320,
      maxDamage: 1800,
      icdTicks: 18,
      splashRadius: 90,
    },
  },
  {
    id: 'codex_qiannian',
    name: '千年之光',
    intrinsicElement: 'light',
    buffEnhance: {
      requiresBuffs: ['sm_poji'],
      otherPhys: 36,
      pcrit: 2,
    },
  },
  {
    id: 'codex_guyuxi',
    name: '天脊骨狱息',
    intrinsicElement: 'ice',
    inflict: { buffId: WPN_BUFF.freeze, chance: 0.03, procKind: 'ice_prison', label: '骨狱冰冻' },
    vsStatus: { status: 'freeze', additionalPct: 50 },
  },
  {
    id: 'codex_duanhun',
    name: '远古之断魂',
    inflict: { buffId: WPN_BUFF.curse, chance: 0.03, procKind: 'dark_slash', label: '断魂诅咒' },
    vsStatus: { status: 'curse', additionalPct: 10 },
    buffEnhance: {
      requiresBuffs: ['sm_poji'],
      otherPhys: 36,
      pcrit: 2,
    },
  },
  {
    id: 'codex_moyan',
    name: '蓝色恶魔之眼',
    intrinsicElement: 'light',
    skillDamagePct: { sm_triple: 16 },
    inflict: { buffId: WPN_BUFF.shock, chance: 1, onlySkills: ['sm_triple'], procKind: 'lightning', label: '魔眼感电' },
    vsStatus: { status: 'shock', additionalFlat: 200 },
  },
  {
    id: 'codex_wange',
    name: '血之挽歌',
    basicDamagePct: 12,
    inflict: { buffId: WPN_BUFF.curse, chance: 0.03 },
    vsStatus: { status: 'curse', additionalPct: 8 },
  },
  {
    id: 'codex_wuxuan',
    name: '无轩之散魄',
    onHitSelf: {
      chance: 0.03,
      buffId: WPN_BUFF.wuxuanBless,
      invulnTicks: 3 * S,
      procKind: 'holy_swords',
      label: '无轩圣光·十剑降临',
      icdTicks: 180,
    },
  },
  {
    id: 'codex_yiyuan',
    name: '远古遗愿',
    buffEnhance: {
      requiresBuffs: ['sm_poji'],
      otherPhys: 65,
      pcrit: 3,
      damagePct: 10,
    },
  },
  {
    id: 'codex_bulanci',
    name: '火焰刃-布兰兹',
    inflict: {
      buffId: WPN_BUFF.burn,
      chance: 1,
      onlySkills: ['sm_badao', 'sm_dabadao'],
      procKind: 'burn_flare',
      label: '布兰兹炽焰',
    },
    vsStatus: { status: 'burn', damagePct: 20 },
  },
  {
    id: 'codex_youlisi',
    name: '尤里斯的次元光剑',
    onMissDimensionSlash: { chance: 0.5, label: '次元斩' },
    onHitBurst: {
      kind: 'dimension_slash',
      chance: 0.05,
      label: '次元裂隙斩',
      atkScale: 0.45,
      minDamage: 320,
      maxDamage: 1800,
      icdTicks: 30,
      splashRadius: 90,
    },
  },
  {
    id: 'codex_tianhen',
    name: '天痕秘印光剑',
    intrinsicElement: 'light',
    passiveSkillPct: 6,
    onHitBurst: {
      kind: 'rune_burst',
      chance: 0.05,
      label: '天痕秘印',
      atkScale: 0.25,
      minDamage: 180,
      maxDamage: 1000,
      icdTicks: 30,
    },
  },

  // ———————————————————————— 巨剑（15 把） ————————————————————————
  {
    id: 'codex_guoshang',
    name: '裁决刃-国殇',
    skillDamagePct: { sm_jianwu: 10 },
    buffEnhance: {
      requiresBuffs: ['bz_xuezhi_kuangbao'],
      damagePct: 10,
    },
    onHitSelf: {
      chance: 0.01,
      dispelTarget: true,
      procKind: 'dark_slash',
      label: '国殇驱散',
      icdTicks: 60,
    },
  },
  {
    id: 'codex_kaluya',
    name: '卡露亚的教导-照胆',
    skillDamagePct: { sm_badao: 15, sm_dabadao: 15, sm_pojun: 15 },
  },
  {
    id: 'codex_gelang',
    name: '天选之剑-格朗',
    closeRange: { rangePx: 150, damagePct: 20 },
  },
  {
    id: 'codex_apophis',
    name: '魔剑-阿波菲斯',
    intrinsicElement: 'dark',
    skillDamagePct: { bz_dabeng: 16, sm_jianwu: 16, as_fudo: 16 },
    buffEnhance: {
      requiresBuffs: ['sm_poji', 'as_mark', 'bz_xuezhi_kuangbao'],
      otherPhys: 30,
      str: 40,
      int: 40,
    },
    onHitBurst: {
      kind: 'dark_slash',
      chance: 0.1,
      label: '阿波菲斯魔斩',
      atkScale: 0.3,
      minDamage: 1200,
      maxDamage: 1200,
      icdTicks: 18,
    },
  },
  {
    id: 'codex_fanzui',
    name: '裁决刃-罚罪',
    skillDamagePct: { bz_shihun_zhishou: 30, bz_miehun_zhishou: 30 },
    highHpBonus: { minPct: 50, str: 50 },
    inflict: {
      buffId: WPN_BUFF.bleed,
      chance: 0.2,
      onlySkills: ['bz_shihun_zhishou', 'bz_miehun_zhishou'],
      label: '罚罪撕裂',
    },
  },
  {
    id: 'codex_ziwu',
    name: '子午七星剑',
    inflict: { buffId: WPN_BUFF.armorBreak, chance: 0.02, procKind: 'rune_burst', label: '子午破甲' },
    onHitSelf: {
      chance: 0.05,
      buffId: WPN_BUFF.ziwuAtk,
      procKind: 'rune_burst',
      label: '子午狂攻 +30%',
      icdTicks: 120,
    },
  },
  {
    id: 'codex_xielong',
    name: '邪龙魔剑',
    fallbackOtherPhys: 210,
    passiveSkillPct: 6,
  },
  {
    id: 'codex_lieyan',
    name: '死亡烈焰',
    onHitBurst: {
      kind: 'explosion',
      chance: 0.05,
      label: '死亡烈焰爆',
      atkScale: 0.36,
      minDamage: 260,
      maxDamage: 1500,
      icdTicks: 24,
      splashRadius: 92,
      applyDebuffId: WPN_BUFF.burn,
    },
  },
  {
    id: 'codex_fanji',
    name: '反击之首',
    onHitSelf: {
      chance: 0.3,
      onlyCounter: true,
      buffId: WPN_BUFF.fanjiCrit,
      procKind: 'rune_burst',
      label: '反击暴击 +20%',
      icdTicks: 60,
    },
  },
  {
    id: 'codex_xingcunzhe',
    name: '幸存者的奥秘',
    skillDamagePct: { sm_jianwu: 24, bz_dabeng: 24, as_fudo: 24 },
    lowHpBonus: { maxPct: 60, int: 60, damagePct: 10 },
  },
  {
    id: 'codex_taitan_jujian',
    name: '泰坦的战刃巨剑',
    buffEnhance: {
      requiresBuffs: ['bz_xuezhi_kuangbao'],
      independent: 40,
      damagePct: 8,
    },
  },
  {
    id: 'codex_nuli',
    name: '净化之恶魔的奴隶',
    fallbackOtherPhys: 20,
    buffEnhance: {
      requiresBuffs: ['bz_baozou'],
      str: 60,
      damagePct: 8,
    },
  },
  {
    id: 'codex_dianju',
    name: '机械吉赛尔的电锯',
    constAdditionalPct: 5,
    closeRange: { rangePx: 150, additionalPct: 5 },
    inflict: { buffId: WPN_BUFF.bleed, chance: 0.03, closeRangePx: 150 },
  },
  {
    id: 'codex_emo_nuli',
    name: '恶魔的奴隶',
    fallbackOtherPhys: 30,
    buffEnhance: {
      requiresBuffs: ['bz_baozou'],
      str: 120,
      damagePct: 12,
    },
  },
  {
    id: 'codex_ziran',
    name: '自然之恩赐巨剑',
    onCast: 'ziran_rotate',
  },

  // ———————————————————————— 短剑（13 把） ————————————————————————
  {
    id: 'codex_wuying',
    name: '无影剑-艾雷诺',
    constAdditionalPct: 30,
  },
  {
    id: 'codex_xieling',
    name: '邪灵饮血剑',
    constAdditionalPct: 30,
  },
  {
    id: 'codex_sichen',
    name: '四辰斩邪剑',
    onCast: 'sichen_roll',
  },
  {
    id: 'codex_leiming',
    name: '雷鸣剑-坎亚',
    intrinsicElement: 'light',
    inflict: { buffId: WPN_BUFF.shock, chance: 0.03 },
    vsStatus: { status: 'shock', additionalFlat: 400 },
    onHitBurst: {
      kind: 'lightning',
      chance: 0.03,
      label: '坎亚天雷',
      atkScale: 0.34,
      minDamage: 260,
      maxDamage: 1400,
      icdTicks: 24,
      splashRadius: 72,
    },
  },
  {
    id: 'codex_wanjian',
    name: '万剑之王-西方之焰',
    passiveSkillPct: 8,
  },
  {
    id: 'codex_anfulasi',
    name: '安佛拉斯的暴怒',
    critDamageBonusPct: 20,
  },
  {
    id: 'codex_xieying',
    name: '邪影之痕',
    skillDamagePct: { as_burst: 18 },
    passiveSkillPct: 6,
  },
  {
    id: 'codex_posui',
    name: '破碎之命运',
    fallbackOtherPhys: 167,
    passiveSkillPct: 8,
  },
  {
    id: 'codex_taitan_ciji',
    name: '泰坦的突刺剑',
    fallbackIndependent: 55,
    fixedSkillPct: 8,
  },
  {
    id: 'codex_qingtong',
    name: '远古遗骸的青铜剑',
    skillDamagePct: { as_fudo: 12, sm_ghostslash: 12 },
    buffEnhance: {
      requiresBuffs: ['sm_kazan', 'as_mark'],
      str: 75,
      int: 75,
    },
  },
  {
    id: 'codex_bulu',
    name: '布鲁之怨灵短剑',
    onHitBurst: {
      kind: 'ghost_scream',
      chance: 0.04,
      label: '布鲁怨灵',
      atkScale: 0.4,
      minDamage: 300,
      maxDamage: 1600,
      icdTicks: 30,
      interruptTicks: 28,
      applyDebuffId: WPN_BUFF.armorBreak,
      splashRadius: 96,
    },
  },
  {
    id: 'codex_lingya',
    name: '钢铁之鳞牙',
    inflict: { buffId: WPN_BUFF.stun, chance: 0.03, label: '鳞牙眩晕' },
  },
  {
    id: 'codex_xiuluo',
    name: '天道之修罗剑',
    skillDamagePct: { as_evil: 35 },
    skillMods: { as_evil: { rangePct: 20 } },
  },

  // ———————————————————————— 钝器（11 把） ————————————————————————
  {
    id: 'codex_liyan',
    name: '戾眼灭魂槌',
    skillDamagePct: { bz_dabeng: 18, sm_jianwu: 10 },
  },
  {
    id: 'codex_leishen',
    name: '雷神之怒',
    intrinsicElement: 'light',
    skillDamagePct: { sm_jianwu: 10, bz_dabeng: 10 },
    onHitBurst: {
      kind: 'red_lightning',
      chance: 0.04,
      label: '赤雷天罚',
      atkScale: 0.6,
      minDamage: 480,
      maxDamage: 2400,
      icdTicks: 30,
      splashRadius: 88,
      applyDebuffId: WPN_BUFF.shock,
    },
  },
  {
    id: 'codex_linghun',
    name: '灵魂伴侣-雷电',
    intrinsicElement: 'light',
    skillDamagePct: { sm_badao: 16, sm_dabadao: 16, sm_jianwu: 16 },
    onHitBurst: {
      kind: 'lightning',
      chance: 1,
      onlySkills: ['sm_badao', 'sm_dabadao', 'sm_jianwu'],
      label: '灵魂雷击',
      atkScale: 0.34,
      minDamage: 260,
      maxDamage: 1500,
      icdTicks: 18,
      splashRadius: 72,
    },
  },
  {
    id: 'codex_xiemyu',
    name: '地狱邪目',
    onHitSelf: {
      chance: 0.05,
      buffId: WPN_BUFF.selfBlind,
      procKind: 'dark_slash',
      label: '邪目失明 · 白字+50%',
      icdTicks: 90,
    },
    vsStatus: { status: 'self_blind', additionalPct: 50 },
  },
  {
    id: 'codex_huimie',
    name: '毁灭之本能',
    inflict: { buffId: WPN_BUFF.bleed, chance: 0.03 },
    vsStatus: { status: 'bleed', damagePct: 10 },
  },
  {
    id: 'codex_chixue',
    name: '赤血鬼影虫',
    intrinsicElement: 'fire',
    constAdditionalPct: 10,
  },
  {
    id: 'codex_qilin',
    name: '怒雷麒麟',
    intrinsicElement: 'light',
    inflict: { buffId: WPN_BUFF.shock, chance: 0.05 },
    vsStatus: { status: 'shock', additionalFlat: 230 },
    onHitBurst: {
      kind: 'lightning',
      chance: 0.05,
      label: '怒雷降临',
      atkScale: 0.32,
      minDamage: 240,
      maxDamage: 1300,
      icdTicks: 24,
      splashRadius: 72,
    },
  },
  {
    id: 'codex_lazimaer',
    name: '拉兹玛尔的咆哮巨锤',
    inflict: { buffId: WPN_BUFF.stun, chance: 0.03, label: '咆哮眩晕' },
    vsStatus: { status: 'stun', damagePct: 10 },
    closeRange: { rangePx: 150, damagePct: 5 },
  },
  {
    id: 'codex_huangjin',
    name: '矮人的巨力黄金锤',
    fallbackOtherPhys: 150,
    passiveSkillPct: 10,
  },
  {
    id: 'codex_minghuo',
    name: '冥火钢牙',
    intrinsicElement: 'fire',
    inflict: { buffId: WPN_BUFF.stun, chance: 0.08, label: '钢牙眩晕' },
    inflict2: { buffId: WPN_BUFF.burn, chance: 0.05, procKind: 'burn_flare', label: '冥火灼伤' },
    vsStatus: { status: 'burn', damagePct: 18 },
  },
  {
    id: 'codex_nvshen',
    name: '战争女神之锤',
    airDamagePct: 10,
    skillDamagePct: { sm_silver: 24 },
    inflict: { buffId: WPN_BUFF.stun, chance: 0.03, airChance: 0.1, label: '女神震击' },
  },

  // ———————————————————————— 额外兼容 weapons.ts 40 级粉短剑 ————————————————————————
  {
    id: 'wp_liefeng',
    name: '卡露亚的教导 - 裂风',
    onHitSelf: {
      chance: 0.05,
      buffId: WPN_BUFF.liefengHaste,
      procKind: 'rune_burst',
      label: '裂风疾行 +16%',
      icdTicks: 90,
    },
  },
];

/** weapons.ts 中 7 把与图鉴同名的独立 ID → 对应 codex ID 映射 */
export const WEAPON_ID_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  wp_tulu: 'codex_tulu',
  ss_yueguang: 'codex_yueguang',
  wp_xuewu: 'codex_xuewu',
  ss_guangyan: 'codex_guangyan',
  ss_qiannian: 'codex_qiannian',
  ss_wuying: 'codex_wuying',
  ss_leiming: 'codex_leiming',
});

const specEntries: Array<[string, WeaponEffectSpec]> = RAW_SPECS.map((s) => [s.id, Object.freeze(s)]);
const rawMap = new Map<string, WeaponEffectSpec>(specEntries);
for (const [aliasId, codexId] of Object.entries(WEAPON_ID_ALIASES)) {
  const target = rawMap.get(codexId);
  if (target) specEntries.push([aliasId, target]);
}

/** 武器特效规格总表（含全部 72 把图鉴 id + 7 个 weapons.ts 同名 id + wp_liefeng） */
export const WEAPON_EFFECT_SPECS: ReadonlyMap<string, WeaponEffectSpec> = new Map(specEntries);

export function weaponEffectSpecFor(weaponId: string | undefined): WeaponEffectSpec | undefined {
  if (!weaponId) return undefined;
  return WEAPON_EFFECT_SPECS.get(weaponId);
}

// ---------------------------------------------------------------------------
// 5. 伤害结算钩子（resolveWeaponDamageBonus）
// ---------------------------------------------------------------------------

export interface WeaponDamageBonus {
  readonly bonusLayer: StatLayer;
  readonly skillDamagePct: number;
  readonly extraDamagePct: number;
  readonly extraAdditionalPct: number;
  readonly extraAdditionalFlat: number;
  readonly critDamageBonusPct: number;
  readonly counterDamageBonusPct: number;
  readonly fallbackElement: Element | undefined;
  /** 目标额外减防百分比（0..0.5，如破甲 25%、诅咒 10%） */
  readonly targetDefShredRatio: number;
}

export const EMPTY_WEAPON_DAMAGE_BONUS: WeaponDamageBonus = Object.freeze({
  bonusLayer: defineLayer({}),
  skillDamagePct: 0,
  extraDamagePct: 0,
  extraAdditionalPct: 0,
  extraAdditionalFlat: 0,
  critDamageBonusPct: 0,
  counterDamageBonusPct: 0,
  fallbackElement: undefined,
  targetDefShredRatio: 0,
});

function hasStatus(attacker: CombatEntity, target: CombatEntity, status: NonNullable<WeaponEffectSpec['vsStatus']>['status']): boolean {
  switch (status) {
    case 'bleed':
      return isTargetBleeding(target);
    case 'burn':
      return isTargetBurning(target);
    case 'freeze':
      return isTargetFrozen(target);
    case 'shock':
      return isTargetShocked(target);
    case 'curse':
      return isTargetCursed(target);
    case 'stun':
      return isTargetStunned(target);
    case 'self_blind':
      return attacker.buffs.has(WPN_BUFF.selfBlind);
  }
}

/** 自然之恩赐巨剑当前激活的四象属性 */
function activeZiranElement(attacker: CombatEntity): Element | undefined {
  if (attacker.buffs.has(WPN_BUFF.ziranFire)) return 'fire';
  if (attacker.buffs.has(WPN_BUFF.ziranIce)) return 'ice';
  if (attacker.buffs.has(WPN_BUFF.ziranLight)) return 'light';
  if (attacker.buffs.has(WPN_BUFF.ziranDark)) return 'dark';
  return undefined;
}

export function resolveWeaponDamageBonus(ctx: DamageContext): WeaponDamageBonus {
  const { attacker, target } = ctx;
  const spec = weaponEffectSpecFor(attacker.weaponId);

  // 目标身上的破甲 / 诅咒即使换武器也生效（仅当目标挂有对应武器 debuff 时非零）
  let targetDefShredRatio = 0;
  if (target.buffs.has(WPN_BUFF.armorBreak)) targetDefShredRatio += 0.25;
  if (target.buffs.has(WPN_BUFF.curse)) targetDefShredRatio += 0.1;

  const relicPct = relicDamagePct(ctx);
  if (!spec && targetDefShredRatio === 0 && !relicPct) return EMPTY_WEAPON_DAMAGE_BONUS;
  if (!spec) {
    return {
      ...EMPTY_WEAPON_DAMAGE_BONUS,
      skillDamagePct: relicPct,
      targetDefShredRatio,
    };
  }

  const baseId = normalizeWeaponSkillId(ctx.skill?.id);
  const eq = attacker.block?.equipment;
  const layer: Partial<Record<keyof StatLayer, number>> = {};
  const addLayer = (key: keyof StatLayer, delta: number): void => {
    if (delta !== 0) layer[key] = (layer[key] ?? 0) + delta;
  };

  let skillDamagePct = (spec.passiveSkillPct ?? 0) + relicPct;
  let extraDamagePct = 0;
  let extraAdditionalPct = 0;
  let extraAdditionalFlat = 0;
  let critDamageBonusPct = spec.critDamageBonusPct ?? 0;
  const counterDamageBonusPct = spec.counterDamageBonusPct ?? 0;
  let fallbackElement: Element | undefined = spec.intrinsicElement;

  // 1. 常驻白字幂等防双算（当 equipment.additionalPct 尚未计入时补足）
  if (spec.constAdditionalPct && spec.constAdditionalPct > 0) {
    const existing = eq?.additionalPct ?? 0;
    if (existing < spec.constAdditionalPct) {
      extraAdditionalPct += spec.constAdditionalPct - existing;
    }
  }

  // 2. 静态物攻 / 独立幂等兜底
  if (spec.fallbackOtherPhys && spec.fallbackOtherPhys > 0) {
    const targetPhys = spec.id === 'codex_xielong' ? attacker.level * 3 : spec.fallbackOtherPhys;
    const existing = eq?.otherPhys ?? 0;
    if (existing < targetPhys) addLayer('otherPhys', targetPhys - existing);
  }
  if (spec.fallbackIndependent && spec.fallbackIndependent > 0) {
    const existing = eq?.independent ?? 0;
    if (existing < spec.fallbackIndependent) addLayer('independent', spec.fallbackIndependent - existing);
  }

  // 3. 指定技能增伤 / 普攻 / 固伤技能增伤
  if (spec.skillDamagePct && baseId) {
    skillDamagePct += spec.skillDamagePct[baseId] ?? 0;
  }
  if (spec.basicDamagePct && isBasicAttackId(baseId)) {
    skillDamagePct += spec.basicDamagePct;
  }
  if (spec.fixedSkillPct && ctx.hit.damageType === 'fixed') {
    skillDamagePct += spec.fixedSkillPct;
  }

  // 4. 条件异常增伤（白字 / 黄字 / 感电固伤）
  if (spec.vsStatus && hasStatus(attacker, target, spec.vsStatus.status)) {
    if (spec.vsStatus.additionalPct) extraAdditionalPct += spec.vsStatus.additionalPct;
    if (spec.vsStatus.damagePct) extraDamagePct += spec.vsStatus.damagePct;
    if (spec.vsStatus.additionalFlat) extraAdditionalFlat += spec.vsStatus.additionalFlat;
  }

  // 5. 近距离攻击条件增伤（格朗 150px +20%、拉兹玛尔 +5%、电锯 +5% 白字）
  if (spec.closeRange && planarDistance(attacker, target) <= spec.closeRange.rangePx) {
    if (spec.closeRange.damagePct) extraDamagePct += spec.closeRange.damagePct;
    if (spec.closeRange.additionalPct) extraAdditionalPct += spec.closeRange.additionalPct;
  }

  // 6. 空中 / 跳跃攻击条件增伤（战争女神之锤 +10%）
  if (spec.airDamagePct && (!attacker.onGround || baseId === 'sm_silver')) {
    extraDamagePct += spec.airDamagePct;
  }

  // 7. 自身职业 Buff 强化（远古遗愿破极、千年/断魂破极、恶魔奴隶暴走、青铜剑卡赞/刻印等）
  if (spec.buffEnhance && spec.buffEnhance.requiresBuffs.some((id) => attacker.buffs.has(id))) {
    if (spec.buffEnhance.otherPhys) addLayer('otherPhys', spec.buffEnhance.otherPhys);
    if (spec.buffEnhance.str) addLayer('str', spec.buffEnhance.str);
    if (spec.buffEnhance.int) addLayer('int', spec.buffEnhance.int);
    if (spec.buffEnhance.pcrit) addLayer('pcrit', spec.buffEnhance.pcrit);
    if (spec.buffEnhance.independent) addLayer('independent', spec.buffEnhance.independent);
    if (spec.buffEnhance.damagePct) skillDamagePct += spec.buffEnhance.damagePct;
  }

  // 8. 自身血量区间加成（罚罪 ≥50% +50 力量、幸存者 ≤60% 逆境孤勇）
  const hpPct = attacker.maxHp > 0 ? (attacker.hp / attacker.maxHp) * 100 : 100;
  if (spec.highHpBonus && hpPct >= spec.highHpBonus.minPct) {
    if (spec.highHpBonus.str) addLayer('str', spec.highHpBonus.str);
    if (spec.highHpBonus.damagePct) skillDamagePct += spec.highHpBonus.damagePct;
  }
  if (spec.lowHpBonus && hpPct <= spec.lowHpBonus.maxPct) {
    if (spec.lowHpBonus.int) addLayer('int', spec.lowHpBonus.int);
    if (spec.lowHpBonus.damagePct) skillDamagePct += spec.lowHpBonus.damagePct;
  }

  // 9. 自身武器触发 Buff 的额外面板 / 乘区效应
  if (attacker.buffs.has(WPN_BUFF.jixueBlessing)) {
    addLayer('str', 35);
    addLayer('int', 35);
    addLayer('vit', 35);
    addLayer('spr', 35);
  }
  if (attacker.buffs.has(WPN_BUFF.wuxuanBless)) {
    addLayer('str', 60);
    addLayer('int', 60);
  }
  if (attacker.buffs.has(WPN_BUFF.ailandelaMagic)) {
    addLayer('otherMag', 65);
    if (isBasicAttackId(baseId)) extraAdditionalPct += 12;
  }
  if (attacker.buffs.has(WPN_BUFF.fanjiCrit)) {
    critDamageBonusPct += 10;
  }
  if (attacker.buffs.has(WPN_BUFF.selfBlind)) {
    addLayer('hit', -10);
  }
  if (
    attacker.buffs.has(WPN_BUFF.sichenBoost) &&
    (baseId === 'sm_ghostslash' || baseId === 'sm_wave' || baseId === 'as_wave' || baseId === 'as_evil')
  ) {
    skillDamagePct += 35;
  }

  // 10. 自然之恩赐巨剑四象属性与属强 +18
  const ziranEl = activeZiranElement(attacker);
  if (ziranEl) {
    fallbackElement = ziranEl;
    if (ziranEl === 'fire') addLayer('fireStrong', 18);
    else if (ziranEl === 'ice') addLayer('iceStrong', 18);
    else if (ziranEl === 'light') addLayer('lightStrong', 18);
    else if (ziranEl === 'dark') addLayer('darkStrong', 18);
  }

  return {
    bonusLayer: defineLayer(layer),
    skillDamagePct,
    extraDamagePct,
    extraAdditionalPct,
    extraAdditionalFlat,
    critDamageBonusPct,
    counterDamageBonusPct,
    fallbackElement,
    targetDefShredRatio: Math.min(0.5, targetDefShredRatio),
  };
}

// ---------------------------------------------------------------------------
// 6. 施放时武器修改器（冷却 / 范围）
// ---------------------------------------------------------------------------

export function weaponSkillModFor(weaponId: string | undefined, skillId: string): Partial<SkillModifiers> | undefined {
  const spec = weaponEffectSpecFor(weaponId);
  if (!spec?.skillMods) return undefined;
  const baseId = normalizeWeaponSkillId(skillId);
  return spec.skillMods[baseId];
}

// ---------------------------------------------------------------------------
// 7. 战斗事件钩子（onCast / onHit / onMiss）所需的窄世界接口（防循环引用）
// ---------------------------------------------------------------------------

export interface WeaponProjectileRequest {
  readonly owner: CombatEntity;
  readonly skillId: string;
  readonly hit: HitSpec;
  readonly pos: { x: number; y: number; z: number };
  readonly vel: { x: number; y: number; z: number };
  readonly radius: number;
  readonly lifetimeTicks: number;
  readonly pierce?: boolean;
  readonly gravity?: number;
}

export interface WeaponEffectWorld {
  readonly tick: number;
  readonly entities: readonly CombatEntity[];
  readonly rngSource: Rng;
  readonly buffs: ReadonlyMap<string, BuffDef>;
  resolvingWeaponProc: boolean;
  applyBuff(target: CombatEntity, source: CombatEntity, buffId: string, options?: { permanent?: boolean }): number;
  spawnWeaponProjectile(req: WeaponProjectileRequest): void;
  emitWeaponProc(payload: SimEvents['weapon:proc']): void;
  dealWeaponProcDamage(
    attacker: CombatEntity,
    target: CombatEntity,
    damage: number,
    options?: { launchHeight?: number; interruptTicks?: number; debuffId?: string },
  ): void;
}

/** 每实体内置冷却记录（按世界 tick 判定，确定性且无内存泄漏） */
const procIcdMap = new WeakMap<CombatEntity, Map<string, number>>();

function consumeIcd(entity: CombatEntity, key: string, nowTick: number, icdTicks: number): boolean {
  if (icdTicks <= 0) return true;
  let table = procIcdMap.get(entity);
  if (!table) {
    table = new Map();
    procIcdMap.set(entity, table);
  }
  const nextReady = table.get(key) ?? -Infinity;
  if (nowTick < nextReady) return false;
  table.set(key, nowTick + icdTicks);
  return true;
}

function nearestEnemy(world: WeaponEffectWorld, caster: CombatEntity, maxRange = 640): CombatEntity | undefined {
  let best: CombatEntity | undefined;
  let bestDist = maxRange;
  for (const e of world.entities) {
    if (e.team === caster.team || e.state === 'dead' || e.hp <= 0) continue;
    const d = planarDistance(caster, e);
    if (d < bestDist) {
      bestDist = d;
      best = e;
    }
  }
  return best;
}

function estimateAttackPower(attacker: CombatEntity): number {
  const fromBlock = attacker.block
    ? Math.max(attacker.block.base.weaponPhys ?? 0, attacker.block.equipment.weaponPhys ?? 0, attacker.block.equipment.weaponMag ?? 0)
    : 0;
  return Math.max(400, attacker.physicalAtk, attacker.magicalAtk, fromBlock);
}

const ZIRAN_BUFFS = [WPN_BUFF.ziranFire, WPN_BUFF.ziranIce, WPN_BUFF.ziranLight, WPN_BUFF.ziranDark] as const;
const ZIRAN_LABELS = ['自然恩赐·烈火', '自然恩赐·寒冰', '自然恩赐·雷光', '自然恩赐·暗影'] as const;

function tryRotateZiran(world: WeaponEffectWorld, caster: CombatEntity): void {
  if (!consumeIcd(world.entities.includes(caster) ? caster : caster, 'ziran_rotate', world.tick, 25 * S)) return;
  for (const id of ZIRAN_BUFFS) caster.buffs.remove(id);
  const idx = Math.floor(world.rngSource.next() * ZIRAN_BUFFS.length) % ZIRAN_BUFFS.length;
  world.applyBuff(caster, caster, ZIRAN_BUFFS[idx]!);
  world.emitWeaponProc({
    attackerId: caster.id,
    weaponId: caster.weaponId ?? 'codex_ziran',
    kind: 'rune_burst',
    x: caster.pos.x,
    y: caster.pos.y,
    z: caster.pos.z + 40,
    label: ZIRAN_LABELS[idx],
  });
}

// ---------------------------------------------------------------------------
// 8. 施放钩子：handleWeaponOnCast
// ---------------------------------------------------------------------------

export function handleWeaponOnCast(world: WeaponEffectWorld, caster: CombatEntity, skillId: string, slot: number): void {
  const spec = weaponEffectSpecFor(caster.weaponId);
  if (!spec?.onCast) return;
  const baseId = normalizeWeaponSkillId(skillId);

  switch (spec.onCast) {
    case 'guangyan_orbs': {
      // 光炎剑-烈日裁决：普攻 / 里鬼 / 上挑时发射 2 发追踪光炎火球
      if (slot !== 0 && !isBasicAttackId(baseId) && baseId !== 'sm_uppercut') return;
      const target = nearestEnemy(world, caster, 620);
      const speed = 520;
      for (let i = 0; i < 2; i++) {
        let vx = caster.facing * speed;
        let vy = (i === 0 ? -1 : 1) * 42;
        if (target) {
          const dx = target.pos.x - caster.pos.x;
          const dy = target.pos.y - caster.pos.y + (i === 0 ? -14 : 14);
          const len = Math.max(1, Math.hypot(dx, dy));
          vx = (dx / len) * speed;
          vy = (dy / len) * speed;
        }
        world.spawnWeaponProjectile({
          owner: caster,
          skillId: 'wpn_proc_guangyan',
          hit: {
            damageType: 'physical',
            damagePercent: 3.6,
            damageFlat: 120,
            hitstunTicks: 10,
            knockbackDistance: 12,
            element: 'light',
          },
          pos: {
            x: caster.pos.x + caster.facing * 26,
            y: caster.pos.y + (i === 0 ? -10 : 10),
            z: caster.pos.z + 34 + i * 10,
          },
          vel: { x: vx, y: vy, z: 0 },
          radius: 18,
          lifetimeTicks: 75,
          pierce: false,
        });
      }
      break;
    }

    case 'juguang_wave': {
      // 聚光剑-破幻者：普攻发射穿透青绿剑气
      if (slot !== 0 && !isBasicAttackId(baseId)) return;
      world.spawnWeaponProjectile({
        owner: caster,
        skillId: 'wpn_proc_juguang',
        hit: {
          damageType: 'physical',
          damagePercent: 4.5,
          damageFlat: 140,
          hitstunTicks: 10,
          knockbackDistance: 16,
        },
        pos: {
          x: caster.pos.x + caster.facing * 30,
          y: caster.pos.y,
          z: caster.pos.z + 32,
        },
        vel: { x: caster.facing * 560, y: 0, z: 0 },
        radius: 22,
        lifetimeTicks: 50,
        pierce: true,
      });
      break;
    }

    case 'xuewu_butterflies': {
      // 血舞旋月刀：施放拔刀斩生成 12 只血蝴蝶视觉特效 + 追击斩伤
      if (baseId !== 'sm_badao' && baseId !== 'sm_dabadao') return;
      const fxX = caster.pos.x + caster.facing * 90;
      world.emitWeaponProc({
        attackerId: caster.id,
        weaponId: caster.weaponId ?? spec.id,
        kind: 'blood_butterfly',
        x: fxX,
        y: caster.pos.y,
        z: caster.pos.z + 40,
        label: '血舞十二蝶',
      });
      const atk = estimateAttackPower(caster);
      const dmg = Math.max(180, Math.min(1000, Math.round(atk * 0.25)));
      world.resolvingWeaponProc = true;
      try {
        for (const e of world.entities) {
          if (e.team === caster.team || e.state === 'dead' || e.hp <= 0) continue;
          if (Math.hypot(e.pos.x - fxX, e.pos.y - caster.pos.y) <= 180) {
            world.dealWeaponProcDamage(caster, e, dmg);
          }
        }
      } finally {
        world.resolvingWeaponProc = false;
      }
      break;
    }

    case 'sichen_roll': {
      // 四辰斩邪剑：施放鬼斩 / 地裂 / 邪光斩时 50% 几率 Lv +5
      if (baseId !== 'sm_ghostslash' && baseId !== 'sm_wave' && baseId !== 'as_wave' && baseId !== 'as_evil') return;
      if (world.rngSource.chance(0.5)) {
        world.applyBuff(caster, caster, WPN_BUFF.sichenBoost);
        world.emitWeaponProc({
          attackerId: caster.id,
          weaponId: caster.weaponId ?? spec.id,
          kind: 'rune_burst',
          x: caster.pos.x,
          y: caster.pos.y,
          z: caster.pos.z + 44,
          label: '四辰斩邪 Lv+5',
        });
      } else {
        caster.buffs.remove(WPN_BUFF.sichenBoost);
      }
      break;
    }

    case 'ziran_rotate': {
      tryRotateZiran(world, caster);
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// 9. 命中钩子：handleWeaponOnHit
// ---------------------------------------------------------------------------

export function handleWeaponOnHit(
  world: WeaponEffectWorld,
  attacker: CombatEntity,
  target: CombatEntity,
  skill: SkillDef | null,
  hitIndex: number,
  counter: boolean,
): void {
  if (world.resolvingWeaponProc) return;
  const spec = weaponEffectSpecFor(attacker.weaponId);
  if (!spec) return;

  const baseId = normalizeWeaponSkillId(skill?.id);
  const weaponId = attacker.weaponId ?? spec.id;

  // 自然之恩赐巨剑：若当前无四象 Buff 则顺带触发一次，且按当前四象 2% 施加对应异常
  if (spec.onCast === 'ziran_rotate') {
    if (!activeZiranElement(attacker)) tryRotateZiran(world, attacker);
    const el = activeZiranElement(attacker);
    if (el && target.hp > 0 && world.rngSource.chance(0.02)) {
      const debuffByEl: Record<Element, { buffId: string; kind: WeaponProcKind; label: string }> = {
        fire: { buffId: WPN_BUFF.burn, kind: 'burn_flare', label: '恩赐灼伤' },
        ice: { buffId: WPN_BUFF.freeze, kind: 'ice_prison', label: '恩赐冰冻' },
        light: { buffId: WPN_BUFF.shock, kind: 'lightning', label: '恩赐感电' },
        dark: { buffId: WPN_BUFF.curse, kind: 'dark_slash', label: '恩赐诅咒' },
      };
      const entry = debuffByEl[el];
      world.applyBuff(target, attacker, entry.buffId);
      world.emitWeaponProc({
        attackerId: attacker.id,
        targetId: target.id,
        weaponId,
        kind: entry.kind,
        x: target.pos.x,
        y: target.pos.y,
        z: target.pos.z + 36,
        label: entry.label,
      });
    }
  }

  // 1. 施加主异常（含指定技能 / 近距 / 空中 / 全屏束缚）
  if (spec.inflict && target.hp > 0) {
    const inf = spec.inflict;
    const skillOk = !inf.onlySkills || inf.onlySkills.includes(baseId);
    const rangeOk = !inf.closeRangePx || planarDistance(attacker, target) <= inf.closeRangePx;
    if (skillOk && rangeOk) {
      const chance = !attacker.onGround && inf.airChance !== undefined ? inf.airChance : inf.chance;
      if (world.rngSource.chance(chance)) {
        if (inf.aoeAll) {
          for (const e of world.entities) {
            if (e.team === attacker.team || e.state === 'dead' || e.hp <= 0) continue;
            world.applyBuff(e, attacker, inf.buffId);
          }
        } else {
          world.applyBuff(target, attacker, inf.buffId);
        }
        if (inf.procKind && consumeIcd(attacker, `inf_${inf.buffId}`, world.tick, 18)) {
          world.emitWeaponProc({
            attackerId: attacker.id,
            targetId: target.id,
            weaponId,
            kind: inf.procKind,
            x: target.pos.x,
            y: target.pos.y,
            z: target.pos.z + 36,
            label: inf.label,
          });
        }
      }
    }
  }

  // 2. 施加第二异常
  if (spec.inflict2 && target.hp > 0 && world.rngSource.chance(spec.inflict2.chance)) {
    world.applyBuff(target, attacker, spec.inflict2.buffId);
    if (spec.inflict2.procKind && consumeIcd(attacker, `inf2_${spec.inflict2.buffId}`, world.tick, 18)) {
      world.emitWeaponProc({
        attackerId: attacker.id,
        targetId: target.id,
        weaponId,
        kind: spec.inflict2.procKind,
        x: target.pos.x,
        y: target.pos.y,
        z: target.pos.z + 36,
        label: spec.inflict2.label,
      });
    }
  }

  // 3. 命中触发视觉 + 爆发打击 / 投射物
  if (spec.onHitBurst) {
    const burst = spec.onHitBurst;
    const skillOk = !burst.onlySkills || burst.onlySkills.includes(baseId);
    const hitIdxOk = burst.onlyHitIndex === undefined || hitIndex === burst.onlyHitIndex;
    const counterOk = !burst.onlyCounter || counter;
    if (skillOk && hitIdxOk && counterOk) {
      const chance = !attacker.onGround && burst.airChance !== undefined ? burst.airChance : burst.chance;
      if (world.rngSource.chance(chance) && consumeIcd(attacker, `burst_${weaponId}_${burst.kind}`, world.tick, burst.icdTicks)) {
        if (burst.spawnCrossProjectile) {
          world.spawnWeaponProjectile({
            owner: attacker,
            skillId: 'wpn_proc_cross',
            hit: {
              damageType: 'physical',
              damagePercent: 4.0,
              damageFlat: 150,
              hitstunTicks: 12,
              knockbackDistance: 20,
            },
            pos: {
              x: attacker.pos.x + attacker.facing * 28,
              y: attacker.pos.y,
              z: attacker.pos.z + 36,
            },
            vel: { x: attacker.facing * 460, y: 0, z: 0 },
            radius: 22,
            lifetimeTicks: 60,
            pierce: true,
          });
        } else {
          const atk = estimateAttackPower(attacker);
          const dmg = Math.max(burst.minDamage, Math.min(burst.maxDamage, Math.round(atk * burst.atkScale)));
          world.resolvingWeaponProc = true;
          try {
            if (burst.splashRadius && burst.splashRadius > 0) {
              for (const e of world.entities) {
                if (e.team === attacker.team || e.state === 'dead' || e.hp <= 0) continue;
                if (planarDistance(target, e) <= burst.splashRadius) {
                  world.dealWeaponProcDamage(attacker, e, dmg, {
                    launchHeight: burst.launchHeight,
                    interruptTicks: burst.interruptTicks,
                    debuffId: burst.applyDebuffId,
                  });
                }
              }
            } else if (target.hp > 0) {
              world.dealWeaponProcDamage(attacker, target, dmg, {
                launchHeight: burst.launchHeight,
                interruptTicks: burst.interruptTicks,
                debuffId: burst.applyDebuffId,
              });
            }
          } finally {
            world.resolvingWeaponProc = false;
          }
          world.emitWeaponProc({
            attackerId: attacker.id,
            targetId: target.id,
            weaponId,
            kind: burst.kind,
            x: target.pos.x,
            y: target.pos.y,
            z: target.pos.z + 36,
            label: burst.label,
            damage: dmg,
          });
        }
      }
    }
  }

  // 4. 命中触发自身 Buff / 无敌 / 回复 / 驱散
  if (spec.onHitSelf) {
    const selfProc = spec.onHitSelf;
    const counterOk = !selfProc.onlyCounter || counter;
    if (counterOk && world.rngSource.chance(selfProc.chance) && consumeIcd(attacker, `self_${weaponId}`, world.tick, selfProc.icdTicks ?? 30)) {
      if (selfProc.buffId) world.applyBuff(attacker, attacker, selfProc.buffId);
      if (selfProc.invulnTicks) {
        attacker.invulnerableTicks = Math.max(attacker.invulnerableTicks, selfProc.invulnTicks);
      }
      if (selfProc.healHpPct && attacker.maxHp > 0) {
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + Math.round((attacker.maxHp * selfProc.healHpPct) / 100));
      }
      if (selfProc.healMpPct && attacker.maxMp > 0) {
        attacker.mp = Math.min(attacker.maxMp, attacker.mp + Math.round((attacker.maxMp * selfProc.healMpPct) / 100));
      }
      if (selfProc.dispelTarget && target.hp > 0) {
        target.buffs.removeByFlag('superArmor', world.buffs);
        target.superArmorBase = false;
        target.superArmor = false;
        if (target.superArmorHits !== undefined) target.superArmorHits = 0;
      }
      if (selfProc.procKind === 'holy_swords') {
        // 无轩之散魄：召唤 10 把圣光小剑打击附近敌人
        const atk = estimateAttackPower(attacker);
        const dmg = Math.max(280, Math.min(1500, Math.round(atk * 0.42)));
        world.resolvingWeaponProc = true;
        try {
          for (const e of world.entities) {
            if (e.team === attacker.team || e.state === 'dead' || e.hp <= 0) continue;
            if (planarDistance(attacker, e) <= 280) {
              world.dealWeaponProcDamage(attacker, e, dmg);
            }
          }
        } finally {
          world.resolvingWeaponProc = false;
        }
      }
      if (selfProc.procKind) {
        world.emitWeaponProc({
          attackerId: attacker.id,
          targetId: target.id,
          weaponId,
          kind: selfProc.procKind,
          x: attacker.pos.x,
          y: attacker.pos.y,
          z: attacker.pos.z + 42,
          label: selfProc.label,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 10. 无敌 Miss 钩子：handleWeaponOnMiss（尤里斯次元光剑 50% 次元斩）
// ---------------------------------------------------------------------------

export function handleWeaponOnMiss(world: WeaponEffectWorld, attacker: CombatEntity, target: CombatEntity): void {
  if (world.resolvingWeaponProc) return;
  const spec = weaponEffectSpecFor(attacker.weaponId);
  if (!spec?.onMissDimensionSlash) return;
  if (!world.rngSource.chance(spec.onMissDimensionSlash.chance)) return;
  if (!consumeIcd(attacker, 'miss_dimension_slash', world.tick, 18)) return;

  const atk = estimateAttackPower(attacker);
  const dmg = Math.max(360, Math.min(1800, Math.round(atk * 0.5)));
  world.resolvingWeaponProc = true;
  try {
    world.dealWeaponProcDamage(attacker, target, dmg, { interruptTicks: 18 });
  } finally {
    world.resolvingWeaponProc = false;
  }
  world.emitWeaponProc({
    attackerId: attacker.id,
    targetId: target.id,
    weaponId: attacker.weaponId ?? spec.id,
    kind: 'dimension_slash',
    x: target.pos.x,
    y: target.pos.y,
    z: target.pos.z + 36,
    label: spec.onMissDimensionSlash.label,
    damage: dmg,
  });
}
