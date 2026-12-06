/**
 * 剑魂 / 剑神 被动与姿态的结算层（纯规则层，不改 combat 核心）。
 *
 * CombatWorld 暴露两个注入点：DamageFunction（伤害函数）与 ModifierProvider（技能修改器）。
 * 本模块把它们组合成一个对象，由 world.ts 的 SwordmasterCombatWorld 自动注入：
 *   rules.damage                     → new CombatWorld({ damage })
 *   rules.modifierProviderFor(hero)  → new CombatWorld({ modifiers })
 *   rules.registerSwordmaster(id, weapon) → 登记剑魂实体与武器（kind = 'player' 默认自动按剑魂结算）
 *
 * 伤害函数 = 引擎默认公式（stats/computeDamage）+ 剑魂专属调整：
 *   1. 攻击者 buff 聚合里，流心：狂的 +31% / +9.8% 只对流心系技能生效（其余 buff 走默认聚合）
 *   2. 卡赞：力量 / 智力 +150 进面板 str / int（BuffEffects 没有四维字段，在这里补）
 *   3. 武器精通（含武器奥义 +2 级）进面板 masteryPct（※ 每级物攻 +1%，待确认）
 *   4. 斩铁式：目标物防 / 魔防 − 层数 × 3377（最多 10 层）
 *   5. 流心系在姿态外直接施放：威力 ※ −20%（文档只写「威力降低」）—— 走 modifierProviderFor 注入的修改器，伤害函数不重复加
 * 非剑魂攻击者 → 原样回退 defaultDamage。
 */

import { EMPTY_EFFECTS, type AggregatedEffects, type BuffDef } from '../../core/buffs';
import type { CombatEntity } from '../../core/entity';
import { defaultDamage, panelOfEntity, type DamageContext, type DamageFunction, type DamageResult } from '../../combat/damage';
import { NO_MODIFIERS, type ModifierProvider, type SkillModifiers } from '../../combat/skills';
import { addLayers, createBlock, defineLayer, layerFromBuffEffects, withLayer } from '../../stats/block';
import { computeDamage } from '../../stats/damage';
import { computePanel } from '../../stats/panel';
import type { StatLayer, StatPanel } from '../../stats/types';
import { DEFAULT_WEAPON, SM, baseSkillIdOf, isLiuxinFamily, type WeaponType } from './common';
import { KAZAN_STRENGTH, SWORDMASTER_BUFFS } from './buffs';
import { masteryAtkPctFor, presetPassiveLevels, zhantieDefenseShred, type PassiveLevels } from './passives';

/** 流心系在姿态外直接施放的威力惩罚（%）。文档只写「威力降低」，※ −20 待确认。 */
export const LIUXIN_DIRECT_DAMAGE_PENALTY = -20;

/** 二觉被动「增加基本攻击与技能攻击力」：文档无数值，TODO（0 = 不生效） */
export const JIXIAN_DAMAGE_PCT = 0;

type NumericEffect = 'atkAdd' | 'damagePct' | 'critAdd';

/** buff 注册表参数（Iterable 或 ReadonlyMap）→ 定义列表（数组两者皆是，按 values() 取） */
export function buffDefList(buffs: Iterable<BuffDef> | ReadonlyMap<string, BuffDef> | undefined, fallback: readonly BuffDef[] = []): BuffDef[] {
  if (!buffs) return [...fallback];
  const map = buffs as ReadonlyMap<string, BuffDef>;
  return typeof map.values === 'function' ? [...map.values()] : [...(buffs as Iterable<BuffDef>)];
}

export interface SwordmasterRulesOptions {
  /** buff 注册表（效果值查表用；缺省只有剑魂专属表，破极兵刃等既有 buff 需由调用方并入） */
  buffs?: Iterable<BuffDef> | ReadonlyMap<string, BuffDef>;
  /** 被动等级；缺省一期预设 */
  passives?: PassiveLevels;
  /** 未登记实体的默认武器；缺省太刀 */
  defaultWeapon?: WeaponType;
  /** kind = 'player' 的实体自动按剑魂结算；缺省 true */
  autoRegisterPlayers?: boolean;
}

export class SwordmasterRules {
  readonly levels: PassiveLevels;
  private readonly buffRegistry: ReadonlyMap<string, BuffDef>;
  private readonly weapons = new Map<number, WeaponType>();
  private readonly defaultWeapon: WeaponType;
  private readonly autoRegisterPlayers: boolean;

  constructor(options: SwordmasterRulesOptions = {}) {
    const list = buffDefList(options.buffs, SWORDMASTER_BUFFS);
    this.buffRegistry = new Map(list.map((buff) => [buff.id, buff] as const));
    this.levels = { ...presetPassiveLevels(), ...(options.passives ?? {}) };
    this.defaultWeapon = options.defaultWeapon ?? DEFAULT_WEAPON;
    this.autoRegisterPlayers = options.autoRegisterPlayers ?? true;
  }

  // ---------- 登记 ----------

  registerSwordmaster(entityId: number, weapon: WeaponType = this.defaultWeapon): void {
    this.weapons.set(entityId, weapon);
  }

  setWeapon(entityId: number, weapon: WeaponType): void {
    this.weapons.set(entityId, weapon);
  }

  weaponOf(entity: CombatEntity): WeaponType {
    return this.weapons.get(entity.id) ?? this.defaultWeapon;
  }

  isSwordmaster(entity: CombatEntity): boolean {
    return this.weapons.has(entity.id) || (this.autoRegisterPlayers && entity.kind === 'player');
  }

  hasPassive(id: keyof PassiveLevels): boolean {
    return (this.levels[id] ?? 0) > 0;
  }

  // ---------- 修改器（异界套接口复用：流心姿态） ----------

  /**
   * 流心系修改器：姿态内 100%，姿态外直接施放 ※ −20%。
   * inStance 缺省读实体当前 buff；world.ts 在施放瞬间快照（流心子技能施放会消耗姿态，但本次施放仍按姿态内结算）。
   */
  modifiersFor(skillId: string, caster: CombatEntity, inStance: boolean = caster.buffs.has(SM.liuxinStance)): SkillModifiers {
    if (!isLiuxinFamily(skillId) || inStance) return NO_MODIFIERS;
    return { ...NO_MODIFIERS, damagePct: LIUXIN_DIRECT_DAMAGE_PENALTY };
  }

  /** 传给 CombatWorld({ modifiers })；一名剑魂一个 provider（姿态按施放瞬间读取） */
  modifierProviderFor(caster: CombatEntity): ModifierProvider {
    return (skillId) => this.modifiersFor(skillId, caster);
  }

  // ---------- 伤害函数 ----------

  readonly damage: DamageFunction = (ctx: DamageContext): DamageResult => {
    if (!this.isSwordmaster(ctx.attacker) || !ctx.skill) return defaultDamage(ctx);
    const base = baseSkillIdOf(ctx.skill.id);
    const family = isLiuxinFamily(base);
    const weapon = this.weaponOf(ctx.attacker);

    // 攻击者面板：流心：狂只对流心系生效 + 卡赞力量 / 智力 + 武器精通
    const effects = this.filteredEffects(ctx.attacker, ctx.attackerEffects, family);
    const attackerPanel = this.attackerPanel(ctx.attacker, effects, weapon, ctx.antiMagicThreshold);

    // 目标面板：斩铁式减防
    const shred = zhantieDefenseShred(ctx.target.buffs.stacksOf(SM.zhantie), this.levels);
    const targetPanel = panelOfEntity(ctx.target, EMPTY_EFFECTS, ctx.antiMagicThreshold);
    const defended = shred > 0 ? withDefenseShred(targetPanel, shred) : targetPanel;

    // 姿态外惩罚由 modifierProviderFor 写进 ctx.modifiers.damagePct（这里不再重复加）；二觉被动的技能攻击力 TODO
    const jixianPct = this.hasPassive('sm_jixian') ? JIXIAN_DAMAGE_PCT : 0;

    const result = computeDamage(
      { panel: attackerPanel },
      {
        damageType: ctx.hit.damageType,
        percent: ctx.hit.damagePercent,
        flat: ctx.hit.damageFlat,
        fixedScale: ctx.hit.fixedScale,
        element: ctx.hit.element,
        elements: ctx.hit.elements,
      },
      { panel: defended },
      ctx.rng,
      {
        skillDamagePct: ctx.modifiers.damagePct + jixianPct,
        chargePct: ctx.chargeBonusPct,
        counter: ctx.counter,
        targetDefensePct: ctx.targetDefensePct,
        alwaysHit: true,
      },
    );
    return { amount: result.amount, crit: result.crit, breakdown: result };
  };

  /** 攻击者 buff 聚合：流心：狂的伤害 / 暴击只对流心系保留，其它技能剔除（其余字段原样） */
  filteredEffects(attacker: CombatEntity, aggregated: AggregatedEffects, family: boolean): AggregatedEffects {
    if (family) return aggregated;
    return {
      ...aggregated,
      damagePct: aggregated.damagePct - this.stackedEffect(attacker, SM.lxKuang, 'damagePct'),
      critAdd: aggregated.critAdd - this.stackedEffect(attacker, SM.lxKuang, 'critAdd'),
    };
  }

  /** 卡赞层数 → 力量 / 智力；武器精通 → masteryPct（物攻与魔攻精通同比，※） */
  attackerLayers(attacker: CombatEntity, weapon: WeaponType): StatLayer {
    const kazan = attacker.buffs.stacksOf(SM.kazan) * KAZAN_STRENGTH;
    const masteryPct = masteryAtkPctFor(this.levels, weapon);
    return defineLayer({
      ...(kazan > 0 ? { str: kazan, int: kazan } : {}),
      ...(masteryPct > 0 ? { masteryPct, masteryMagPct: masteryPct } : {}),
    });
  }

  /**
   * 攻击者面板 = 实体 block（或扁平字段拼的最小 block）+ buff 聚合层 + 剑魂附加层。
   * 扁平字段的映射与 combat/damage.ts panelOfEntity 一致。
   */
  attackerPanel(attacker: CombatEntity, effects: AggregatedEffects, weapon: WeaponType, antiMagicThreshold?: number): StatPanel {
    const dynamic = addLayers(layerFromBuffEffects(effects), this.attackerLayers(attacker, weapon));
    const block = attacker.block
      ? withLayer(attacker.block, 'buff', addLayers(attacker.block.buff, dynamic))
      : createBlock({
          level: attacker.level,
          base: addLayers(
            defineLayer({
              hp: attacker.maxHp,
              mp: attacker.maxMp,
              weaponPhys: attacker.physicalAtk,
              weaponMag: attacker.magicalAtk,
              pcrit: attacker.critChance * 100,
              mcrit: attacker.critChance * 100,
              pdef: attacker.defense,
              mdef: attacker.defense,
            }),
            dynamic,
          ),
        });
    return computePanel(block, { antiMagicThreshold });
  }

  /** 剑魂物理暴击率（0..1）：面板 + buff 暴击加成（流心：狂只对流心系） */
  critChanceOf(attacker: CombatEntity, skillId: string): number {
    const family = isLiuxinFamily(skillId);
    const generic = this.sumEffects(attacker, 'critAdd', (id) => id !== SM.lxKuang);
    const familyBonus = family ? this.stackedEffect(attacker, SM.lxKuang, 'critAdd') : 0;
    return Math.max(0, Math.min(1, attacker.critChance + (generic + familyBonus) / 100));
  }

  /** 某 buff 在实体身上的层数 × 效果值 */
  stackedEffect(entity: CombatEntity, buffId: string, key: NumericEffect): number {
    const def = this.buffRegistry.get(buffId);
    if (!def) return 0;
    return (def.effects[key] ?? 0) * entity.buffs.stacksOf(buffId);
  }

  /** 实体全部 buff 的某项效果之和（可按 buff id 过滤） */
  sumEffects(entity: CombatEntity, key: NumericEffect, filter?: (buffId: string) => boolean): number {
    let sum = 0;
    for (const instance of entity.buffs.all()) {
      if (filter && !filter(instance.defId)) continue;
      sum += this.stackedEffect(entity, instance.defId, key);
    }
    return sum;
  }
}

/** 目标面板减防（物防 / 魔防同减，不低于 0） */
export function withDefenseShred(panel: StatPanel, shred: number): StatPanel {
  if (!(shred > 0)) return panel;
  return { ...panel, pdef: Math.max(0, panel.pdef - shred), mdef: Math.max(0, panel.mdef - shred) };
}

export function createSwordmasterRules(options: SwordmasterRulesOptions = {}): SwordmasterRules {
  return new SwordmasterRules(options);
}
