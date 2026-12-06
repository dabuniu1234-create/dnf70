/**
 * 副本机制接口 + 登记表（纯规则层）。
 *
 * 通用规则（房间流转 / 刷怪 / AI / Boss 控制器 / 评分）在 DungeonRun 里；
 * 每本副本「不按机制就过不去」的部分实现 DungeonMechanic，由 DungeonDef.mechanicId 在 MECHANICS 登记。
 * 机制只通过 DungeonRun 的公开方法影响世界（addZone / spawnMonster / killEntity / damageHeroDirect / emit），
 * 需要给表现层看的中间状态写进 run.mechanicState（只读快照）。
 */

import type { BossController } from '../boss';
import type { DungeonRun } from '../dungeon-run';
import type { ActiveZone, BossSpecialDef, RoomDef } from '../schema';
import { ghostTrainMechanic } from './ghost-train';

export interface DungeonMechanic {
  readonly id: string;
  onRunStart?(run: DungeonRun): void;
  onRoomEnter?(run: DungeonRun, room: RoomDef, index: number): void;
  onRoomClear?(run: DungeonRun, room: RoomDef, index: number): void;
  /** 每个规则步（房间内） */
  onTick?(run: DungeonRun, room: RoomDef, index: number): void;
  /** 玩家放了无色技 */
  onHeroCubeCast?(run: DungeonRun, skillId: string): void;
  /** Boss 释放 effect 型特殊技 */
  onBossSpecial?(run: DungeonRun, boss: BossController, special: BossSpecialDef): void;
  /** Boss 阶段切换 */
  onBossPhase?(run: DungeonRun, boss: BossController, phase: number): void;
  /** 区域结算后 */
  onZoneFired?(run: DungeonRun, zone: ActiveZone): void;
}

export type MechanicFactory = () => DungeonMechanic;

/** 机制状态里的安全地带（表现层画圈） */
export interface SafeZoneState {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly active: boolean;
  readonly ownerId: number | undefined;
}

/** 机制登记表：DungeonDef.mechanicId → 工厂 */
export const MECHANICS: Readonly<Record<string, MechanicFactory>> = {
  'ghost-train': ghostTrainMechanic,
};

export function createMechanic(id: string | undefined): DungeonMechanic | undefined {
  if (!id) return undefined;
  return MECHANICS[id]?.();
}

export { GhostTrainMechanic, ghostTrainMechanic } from './ghost-train';
