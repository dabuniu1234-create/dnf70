/**
 * 元素师（元素圣灵）战斗画像与状态快照（纯规则层）。
 *
 * 表现层（elementalist-fx.ts）只读这里的实时状态与事件快照来驱动特效，
 * 保证元素点燃四符文、投射物弹道、湮灭黑洞引力中心、陨星暴雨与第六元素大阵 1:1 严格一致。
 */

import type { CombatEntity } from '../../core/entity';
import type { AggregatedEffects } from '../../core/buffs';
import type { ActiveCast } from '../../combat/skills';
import { addLayers, withLayer } from '../../stats/block';
import { computePanel } from '../../stats/panel';
import type { Element, StatLayer, StatPanel } from '../../stats/types';
import {
  EL,
  EL_BUFF,
  ELEMENTALIST_NUMBERS,
  ELEMENTALIST_PASSIVE_LAYER,
  RUNE_BUFF_BY_ELEMENT,
} from '../../../data/characters/elementalist';

export function elementalistBaseSkillId(skillId: string): string {
  const at = skillId.indexOf('@');
  return at >= 0 ? skillId.slice(0, at) : skillId;
}

/** 技能主元素映射（用于元素点燃点亮四系符文） */
export const SKILL_ELEMENT_MAP: Readonly<Record<string, Element>> = {
  [EL.basic1]: 'fire',
  [EL.basic2]: 'ice',
  [EL.basic3]: 'light',
  [EL.basic4]: 'dark',
  [EL.jackOLantern]: 'fire',
  [EL.flameStrike]: 'fire',
  [EL.halloweenBuster]: 'fire',
  [EL.frostyHead]: 'ice',
  [EL.arcticFeast]: 'ice',
  [EL.sunBurst]: 'light',
  [EL.thunderVortex]: 'light',
  [EL.pluto]: 'dark',
  [EL.blackHole]: 'dark',
};

/** 统计当前已点亮的元素点燃符文数（0..4） */
export function activeRunesOf(entity: CombatEntity): { count: number; fire: boolean; ice: boolean; light: boolean; dark: boolean } {
  const fire = entity.buffs.has(EL_BUFF.runeFire);
  const ice = entity.buffs.has(EL_BUFF.runeIce);
  const light = entity.buffs.has(EL_BUFF.runeLight);
  const dark = entity.buffs.has(EL_BUFF.runeDark);
  const count = (fire ? 1 : 0) + (ice ? 1 : 0) + (light ? 1 : 0) + (dark ? 1 : 0);
  return { count, fire, ice, light, dark };
}

/** 元素师动态面板增量（元素点燃智力 + 魔法秀施放速度） */
export function elementalistDynamicLayer(entity: CombatEntity, includePassives = false): StatLayer {
  const runes = activeRunesOf(entity).count;
  const intAdd = runes * ELEMENTALIST_NUMBERS.burnSystem.intPerRune;
  const castAdd = entity.buffs.has(EL_BUFF.magicFestival) ? ELEMENTALIST_NUMBERS.festival.castSpeedAdd : 0;
  const dyn: StatLayer = {
    ...(intAdd > 0 ? { int: intAdd } : undefined),
    ...(castAdd > 0 ? { cast: castAdd } : undefined),
  };
  return includePassives ? addLayers(ELEMENTALIST_PASSIVE_LAYER, dyn) : dyn;
}

export function elementalistPanelOf(
  entity: CombatEntity,
  effects: AggregatedEffects,
  extraLayer?: StatLayer,
  antiMagicThreshold?: number,
): StatPanel {
  if (!entity.block) {
    return computePanel(
      {
        level: entity.level,
        base: { int: 1000, weaponMag: 700, independent: 1000 },
        equipment: {},
        buff: extraLayer ?? {},
        weaponElement: 'fire',
      },
      { antiMagicThreshold },
    );
  }
  const buffLayer = addLayers(
    entity.block.buff,
    extraLayer ?? {},
    {
      ...(effects.atkAdd ? { otherMag: effects.atkAdd } : {}),
      ...(effects.critAdd ? { mcrit: effects.critAdd } : {}),
      ...(effects.speedPct ? { aspd: effects.speedPct, mspd: effects.speedPct, cast: effects.speedPct } : {}),
    },
  );
  const block = withLayer(entity.block, 'buff', buffLayer);
  return computePanel(block, { antiMagicThreshold });
}

/** 魔法秀冷却缩放（0.8 = 缩短 20%） */
export function elementalistCooldownScaleOf(entity: CombatEntity): number {
  return entity.buffs.has(EL_BUFF.magicFestival)
    ? Math.max(0.5, 1 - ELEMENTALIST_NUMBERS.festival.cooldownReductionPct / 100)
    : 1;
}

/** 自定义元素投射物（杰克爆弹 / 冰霜雪人 / 暗影夜猫 / 光电鳗） */
export interface ElementalistProjectile {
  readonly id: number;
  readonly ownerId: number;
  readonly skillId: string;
  readonly element: Element;
  readonly facing: 1 | -1;
  readonly chargePct: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  remainingTicks: number;
  tickCounter: number;
  tickInterval: number;
  hitsDone: number;
  maxHits: number;
  pierce: boolean;
  explodeOnEnd: boolean;
  explodeRadius: number;
  hitTargets: Map<number, number>;
}

/** 脱手区域技能（烈焰冲击 / 雷旋 / 杰克降临 / 极冰盛宴 / 湮灭黑洞 / 陨星幻灭 / 第六元素） */
export interface ElementalistZone {
  readonly id: number;
  readonly ownerId: number;
  readonly skillId: string;
  readonly element: Element;
  readonly facing: 1 | -1;
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly depthRatio: number;
  readonly totalTicks: number;
  readonly scheduleTicks: readonly number[];
  readonly pullStrength: number;
  readonly pullRadius: number;
  elapsedTicks: number;
  pulsesDone: number;
}

/** 表现层一次性特效广播事件 */
export interface ElementalistFxEvent {
  readonly seq: number;
  readonly tick: number;
  readonly kind:
    | 'lantern_explode'
    | 'flame_strike'
    | 'thunder_vortex'
    | 'halloween_cast'
    | 'halloween_impact'
    | 'arctic_feast_wave'
    | 'black_hole_open'
    | 'black_hole_explode'
    | 'astral_storm_start'
    | 'astral_meteor'
    | 'astral_final'
    | 'sixth_element_start'
    | 'sixth_element_converge'
    | 'sixth_element_cataclysm'
    | 'rune_lit';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly facing: 1 | -1;
  readonly element?: Element;
  readonly radius?: number;
  readonly index?: number;
}

export interface ElementalistProfile {
  chargeSkillId?: string;
  chargeTicks: number;
  watchedCast?: { skillId: string; cast: ActiveCast };
  projectiles: ElementalistProjectile[];
  zones: ElementalistZone[];
  fxEvents: ElementalistFxEvent[];
}

export function createElementalistProfile(): ElementalistProfile {
  return {
    chargeTicks: 0,
    projectiles: [],
    zones: [],
    fxEvents: [],
  };
}

export { RUNE_BUFF_BY_ELEMENT };
