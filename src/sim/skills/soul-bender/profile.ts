/**
 * 鬼泣（黑暗君主）战斗画像与状态快照（纯规则层）。
 *
 * 表现层（soul-bender-fx.ts / GameScene.ts）只读这里的实时状态与事件快照来驱动特效，
 * 保证四大鬼阵（卡赞/普戾蒙/萨亚/罗刹）、鬼影闪、死亡墓碑、冥炎卡洛、怖拉修、吉格与判定框 1:1 严格一致。
 */

import type { CombatEntity } from '../../core/entity';
import type { AggregatedEffects, BuffDef } from '../../core/buffs';
import { addLayers, createBlock, defineLayer } from '../../stats/block';
import { computePanel } from '../../stats/panel';
import type { StatLayer, StatPanel } from '../../stats/types';
import { SB_BUFF, SOUL_BENDER_NUMBERS, SOUL_BENDER_PASSIVE_LAYER } from '../../../data/characters/soul-bender';

export function soulBenderBaseSkillId(skillId: string): string {
  const at = skillId.indexOf('@');
  return at >= 0 ? skillId.slice(0, at) : skillId;
}

export type SoulBenderCircleKind = 'kazan' | 'bremen' | 'saya' | 'rasa';

export interface SoulBenderCircleZone {
  readonly id: number;
  readonly ownerId: number;
  readonly kind: SoulBenderCircleKind;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly depthRatio: number;
  remainingTicks: number;
  readonly totalTicks: number;
  readonly intervalTicks: number;
  counter: number;
  pulsesDone: number;
}

export type SoulBenderPulseKind = 'tombstone' | 'ghost_flash_detonate' | 'blache_swamp' | 'zig_roar';

export interface SoulBenderPulseZone {
  readonly id: number;
  readonly ownerId: number;
  readonly skillId: string;
  readonly kind: SoulBenderPulseKind;
  readonly facing: 1 | -1;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly depthRatio: number;
  readonly totalPulses: number;
  readonly intervalTicks: number;
  readonly delayTicks: number;
  readonly blacheBonusPct?: number;
  elapsedTicks: number;
  pulsesDone: number;
  counter: number;
  readonly targetIds?: readonly number[];
}

export interface SoulBenderKallaWave {
  readonly id: number;
  readonly ownerId: number;
  readonly facing: 1 | -1;
  x: number;
  y: number;
  z: number;
  readonly vx: number;
  remainingTicks: number;
  readonly hitTargets: Set<number>;
}

export interface SoulBenderFxEvent {
  readonly seq: number;
  readonly tick: number;
  readonly kind:
    | 'ghost_slash'
    | 'moonlight'
    | 'ghost_whip'
    | 'circle_spawn'
    | 'ghost_flash'
    | 'ghost_flash_detonate'
    | 'tombstone_drop'
    | 'kalla_wave'
    | 'kalla_finisher'
    | 'blache_open'
    | 'blache_devour'
    | 'zig_summon'
    | 'zig_pulse'
    | 'zig_scream';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly facing: 1 | -1;
  readonly circleKind?: SoulBenderCircleKind;
  readonly radius?: number;
  readonly reach?: number;
  readonly depth?: number;
  readonly keigaEmpowered?: boolean;
}

export interface SoulBenderTripleState {
  readonly skillId: string;
  readonly slot: number;
  stage: number;
  readonly maxStages: number;
  readonly cooldownTicks: number;
  windowTicks: number;
  dirY: -1 | 0 | 1;
}

export interface SoulBenderProfile {
  circles: SoulBenderCircleZone[];
  pulseZones: SoulBenderPulseZone[];
  kallaWaves: SoulBenderKallaWave[];
  fxEvents: SoulBenderFxEvent[];
  kallaFinisherReady: boolean;
  activeDamageScale: number;
  pendingBlacheBonusPct: number;
}

export function createSoulBenderProfile(): SoulBenderProfile {
  return {
    circles: [],
    pulseZones: [],
    kallaWaves: [],
    fxEvents: [],
    kallaFinisherReady: false,
    activeDamageScale: 1,
    pendingBlacheBonusPct: 0,
  };
}

export function soulBenderDynamicLayer(entity: CombatEntity, includePassive = true): StatLayer {
  let layer: StatLayer = includePassive ? SOUL_BENDER_PASSIVE_LAYER : {};
  if (entity.buffs.has(SB_BUFF.kazan)) {
    layer = addLayers(
      layer,
      defineLayer({
        int: SOUL_BENDER_NUMBERS.kazan.intAdd,
        str: SOUL_BENDER_NUMBERS.kazan.strAdd,
      }),
    );
  }
  return layer;
}

export function soulBenderPanelOf(
  entity: CombatEntity,
  effects: AggregatedEffects,
  extraLayer: StatLayer,
  antiMagicThreshold?: number,
): StatPanel {
  const baseBlock = entity.block;
  if (baseBlock) {
    const mergedBuff = addLayers(baseBlock.buff, extraLayer);
    return computePanel({ ...baseBlock, buff: mergedBuff }, { antiMagicThreshold });
  }
  const fallbackLayer = defineLayer({
    int: extraLayer.int ?? 0,
    str: extraLayer.str ?? 0,
    weaponMag: effects.atkAdd,
    mcrit: effects.critAdd,
  });
  return computePanel(
    createBlock({
      level: entity.level,
      base: defineLayer({
        hp: entity.maxHp,
        mp: entity.maxMp,
        weaponPhys: entity.physicalAtk,
        weaponMag: entity.physicalAtk,
        pdef: entity.defense,
        mdef: entity.defense,
      }),
      equipment: {},
      buff: fallbackLayer,
      weaponElement: 'dark',
    }),
    { antiMagicThreshold },
  );
}

export function soulBenderBuffsMap(buffs: readonly BuffDef[]): Map<string, BuffDef> {
  return new Map(buffs.map((b) => [b.id, b] as const));
}
