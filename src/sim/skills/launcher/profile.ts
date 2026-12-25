/**
 * 枪炮师（狂暴者 → 毁灭者）战斗画像与状态快照（纯规则层）。
 *
 * 表现层（launcher-fx.ts）只读这里的实时状态与事件快照来驱动特效，
 * 保证蓄电激光、反坦克延时爆破、榴弹/刺弹落点、量子爆弹、X-1吸附黑洞、卫星射线、毁灭射线与判定框 1:1 严格一致。
 */

import type { CombatEntity } from '../../core/entity';
import type { AggregatedEffects, BuffDef } from '../../core/buffs';
import { addLayers, withLayer } from '../../stats/block';
import { computePanel } from '../../stats/panel';
import type { StatLayer, StatPanel } from '../../stats/types';
import { LN_BUFF, LAUNCHER_PASSIVE_LAYER } from '../../../data/characters/launcher';

export function launcherBaseSkillId(skillId: string): string {
  const at = skillId.indexOf('@');
  return at >= 0 ? skillId.slice(0, at) : skillId;
}

/** 反坦克炮穿甲弹实例（命中后贴附目标并延迟爆破） */
export interface LauncherAntiTankShell {
  readonly id: number;
  readonly ownerId: number;
  readonly facing: 1 | -1;
  x: number;
  y: number;
  z: number;
  vx: number;
  phase: 'fly' | 'stick';
  remainingTicks: number;
  stuckTargetId?: number;
}

/** 枪炮师脱手轰炸 / 持续射线 / 引力吸附区 */
export type LauncherZoneMode = 'stream' | 'delayed' | 'vacuum' | 'orbital';

export interface LauncherPulseZone {
  readonly id: number;
  readonly ownerId: number;
  readonly skillId: string;
  readonly facing: 1 | -1;
  readonly originX: number;
  readonly originY: number;
  readonly reach: number;
  readonly depth: number;
  readonly radius?: number;
  readonly depthRatio?: number;
  readonly mode: LauncherZoneMode;
  readonly totalTicks: number;
  readonly totalPulses: number;
  readonly intervalTicks: number;
  /** delayed 精确时刻表（榴弹/刺弹/量子/毁灭射线） */
  readonly scheduleTicks?: readonly number[];
  /** 每个时刻对应的 X 偏移（榴弹/刺弹多落点轰炸） */
  readonly scheduleOffsets?: readonly number[];
  /** vacuum 吸附速度（px/s） */
  readonly pullSpeed?: number;
  /** 最后一个时刻是否为终结大爆破 */
  readonly hasFinisher?: boolean;
  elapsedTicks: number;
  pulsesDone: number;
  counter: number;
  /** 追踪目标位置（卫星射线） */
  trackX: number;
  trackY: number;
}

/** 表现层一次性特效广播事件 */
export interface LauncherFxEvent {
  readonly seq: number;
  readonly tick: number;
  readonly kind:
    | 'basic_blast'
    | 'bbq_launch'
    | 'anti_tank_fire'
    | 'anti_tank_boom'
    | 'gatling_start'
    | 'flamethrower_start'
    | 'focused_flame_start'
    | 'laser_fire'
    | 'grenade_launch'
    | 'grenade_boom'
    | 'stinger_launch'
    | 'stinger_boom'
    | 'quantum_drop'
    | 'quantum_boom'
    | 'x1_pull'
    | 'x1_blast'
    | 'satellite_start'
    | 'satellite_finisher'
    | 'buster_start'
    | 'buster_finisher'
    | 'miracle_vision';
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  readonly facing: 1 | -1;
  readonly scale?: number;
  readonly chargeRatio?: number;
  readonly targetId?: number;
}

export interface LauncherProfile {
  readonly entityId: number;
  readonly shells: LauncherAntiTankShell[];
  readonly zones: LauncherPulseZone[];
  readonly fxQueue: LauncherFxEvent[];
  nextZoneId: number;
  nextFxSeq: number;
  /** 上次激光炮蓄力比例（0..1） */
  lastLaserChargeRatio: number;
}

export function createLauncherProfile(entityId: number): LauncherProfile {
  return {
    entityId,
    shells: [],
    zones: [],
    fxQueue: [],
    nextZoneId: 1,
    nextFxSeq: 1,
    lastLaserChargeRatio: 0,
  };
}

export function launcherDynamicLayer(_entity: CombatEntity): StatLayer {
  return LAUNCHER_PASSIVE_LAYER;
}

export function launcherPanelOf(
  entity: CombatEntity,
  effects: AggregatedEffects,
  extraLayer: StatLayer,
  antiMagicThreshold?: number,
): StatPanel {
  if (!entity.block) {
    return computePanel(
      {
        level: entity.level,
        base: { str: 1000, independent: 1000 },
        equipment: {},
        buff: extraLayer,
        weaponElement: 'fire',
      },
      { antiMagicThreshold },
    );
  }
  const buffLayer = addLayers(
    entity.block.buff,
    extraLayer,
    {
      ...(effects.atkAdd ? { atk: effects.atkAdd } : {}),
      ...(effects.critAdd ? { pcrit: effects.critAdd, mcrit: effects.critAdd } : {}),
      ...(effects.speedPct ? { aspd: effects.speedPct, mspd: effects.speedPct, cast: effects.speedPct } : {}),
    },
  );
  const block = withLayer(entity.block, 'buff', buffLayer);
  return computePanel(block, { antiMagicThreshold });
}

export function hasMiracleVision(entity: CombatEntity): boolean {
  return entity.buffs.has(LN_BUFF.miracleVision);
}

export function launcherSpeedBonusPct(entity: CombatEntity, buffs: ReadonlyMap<string, BuffDef>): number {
  return entity.buffs.aggregate(buffs).speedPct;
}
