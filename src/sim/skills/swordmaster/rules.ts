/**
 * 剑魂 / 剑神 被动的结算层（纯规则层，不改 combat 核心）。
 *
 * CombatWorld 暴露两个注入点：DamageFunction（伤害函数）与 ModifierProvider（技能修改器）。
 * 本模块把它们组合成一个对象，由 world.ts 的 SwordmasterCombatWorld 自动注入：
 *   rules.damage                     → new CombatWorld({ damage })
 *   rules.modifierProviderFor(hero)  → new CombatWorld({ modifiers })（透传外部修改器，剑魂自身不再附加姿态分支）
 *   rules.registerSwordmaster(id, weapon) → 登记剑魂实体与武器（kind = 'player' 默认自动按剑魂结算）
 *
 * 伤害函数 = 引擎默认公式（stats/computeDamage）+ 剑魂专属调整：
 *   1. 卡赞：力量 / 智力 +150 进面板 str / int（BuffEffects 没有四维字段，在这里补；进图常驻、自动续）
 *   2. 武器精通（含武器奥义 +2 级）进面板 masteryPct（※ 每级物攻 +1%，待确认）
 *   3. 斩铁式：目标物防 / 魔防 − 层数 × 3377（最多 10 层）
 * 非剑魂攻击者 → 原样回退 defaultDamage。
 */

import { EMPTY_EFFECTS, type AggregatedEffects, type BuffDef } from '../../core/buffs';
import type { CombatEntity } from '../../core/entity';
import { defaultDamage, panelOfEntity, withDefenseShredRatio, type DamageContext, type DamageFunction, type DamageResult } from '../../combat/damage';
import { EMPTY_WEAPON_DAMAGE_BONUS, resolveWeaponDamageBonus } from '../../combat/weapon-effects';
import { NO_MODIFIERS, type ModifierProvider, type SkillModifiers } from '../../combat/skills';
import { addLayers, createBlock, defineLayer, layerFromBuffEffects, withLayer } from '../../stats/block';
import { amplifyDamageMultiplier } from '../../stats/amplify-bonus';
import { computeDamage } from '../../stats/damage';
import { computePanel } from '../../stats/panel';
import type { StatLayer, StatPanel } from '../../stats/types';
import { DEFAULT_WEAPON, SM, type WeaponType } from './common';
import { KAZAN_STRENGTH, SWORDMASTER_BUFFS } from './buffs';
import { masteryAtkPctFor, presetPassiveLevels, zhantieDefenseShred, type PassiveLevels } from './passives';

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

  // ---------- 修改器 ----------

  /**
   * 剑魂自身的技能修改器：当前恒为空（流心姿态分支已删除）。
   * 保留入口是为了 world.ts / 异界套 provider 的签名稳定：外部修改器原样透传，剑魂规则不再叠加任何 damagePct。
   */
  modifiersFor(_skillId: string, _caster: CombatEntity): SkillModifiers {
    return NO_MODIFIERS;
  }

  /** 传给 CombatWorld({ modifiers })；一名剑魂一个 provider（当前恒为 NO_MODIFIERS，见 modifiersFor） */
  modifierProviderFor(caster: CombatEntity): ModifierProvider {
    return (skillId) => this.modifiersFor(skillId, caster);
  }

  // ---------- 伤害函数 ----------

  readonly damage: DamageFunction = (ctx: DamageContext): DamageResult => {
    if (!this.isSwordmaster(ctx.attacker) || !ctx.skill) return defaultDamage(ctx);
    const weapon = this.weaponOf(ctx.attacker);
    const wBonus = resolveWeaponDamageBonus(ctx);
    const hasBonus = wBonus !== EMPTY_WEAPON_DAMAGE_BONUS;

    // 攻击者面板：卡赞力量 / 智力 + 武器精通 + 武器特效动态层（破极兵刃 atkAdd / critAdd 走通用 buff 聚合）
    const attackerPanel = this.attackerPanel(ctx.attacker, ctx.attackerEffects, weapon, ctx.antiMagicThreshold, hasBonus ? wBonus.bonusLayer : undefined);

    // 目标面板：斩铁式减防 + 武器破甲 / 诅咒减防
    const shred = zhantieDefenseShred(ctx.target.buffs.stacksOf(SM.zhantie), this.levels);
    const targetPanel = panelOfEntity(ctx.target, EMPTY_EFFECTS, ctx.antiMagicThreshold);
    const afterZhantie = shred > 0 ? withDefenseShred(targetPanel, shred) : targetPanel;
    const defended = wBonus.targetDefShredRatio > 0 ? withDefenseShredRatio(afterZhantie, wBonus.targetDefShredRatio) : afterZhantie;

    // 二觉被动的技能攻击力 TODO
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
        skillDamagePct: ctx.modifiers.damagePct + jixianPct + wBonus.skillDamagePct,
        chargePct: ctx.chargeBonusPct,
        counter: ctx.counter,
        targetDefensePct: ctx.targetDefensePct,
        // 武器增幅乘区（与 defaultDamage 同口径：最终伤害 ×，只读攻击者的武器部位增幅）
        amplifyMultiplier: amplifyDamageMultiplier(ctx.attacker.weaponAmplify ?? 0),
        alwaysHit: true,
        ...(hasBonus
          ? {
              critDamageBonusPct: wBonus.critDamageBonusPct,
              counterDamageBonusPct: wBonus.counterDamageBonusPct,
              extraDamagePct: wBonus.extraDamagePct,
              extraAdditionalPct: wBonus.extraAdditionalPct,
              extraAdditionalFlat: wBonus.extraAdditionalFlat,
              fallbackElement: wBonus.fallbackElement,
            }
          : {}),
      },
    );
    return { amount: result.amount, crit: result.crit, breakdown: result };
  };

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
  attackerPanel(
    attacker: CombatEntity,
    effects: AggregatedEffects,
    weapon: WeaponType,
    antiMagicThreshold?: number,
    extraLayer?: StatLayer,
  ): StatPanel {
    const baseDynamic = addLayers(layerFromBuffEffects(effects), this.attackerLayers(attacker, weapon));
    const dynamic = extraLayer ? addLayers(baseDynamic, extraLayer) : baseDynamic;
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

  /** 剑魂物理暴击率（0..1）：面板 + 全部 buff 的暴击加成（skillId 只作签名占位，剑魂当前没有按技能过滤的暴击 buff） */
  critChanceOf(attacker: CombatEntity, _skillId?: string): number {
    return Math.max(0, Math.min(1, attacker.critChance + this.sumEffects(attacker, 'critAdd') / 100));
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
