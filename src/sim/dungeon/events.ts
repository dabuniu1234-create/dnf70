/**
 * 副本事件目录（纯规则层 → 表现层的单向通道，独立于 SimEvents）。
 *
 * 战斗事件（combat:hit / entity:died …）仍走 SimEvents；这里只登记副本框架自己产生的事实：
 * 房间流转、门、波次、连击、Boss 阶段 / 预警 / 破招、区域、异常状态、掉落、结算。
 * DungeonRun 持有一个 EventBus<DungeonEvents>，场景订阅即可。
 */

import type { ActiveZone, BossSpecialDef, DoorSide, Grade, LootGrant, RoomKind, StatusId } from './schema';

export interface DungeonEvents extends Record<string, unknown> {
  /** 进入副本（门槛通过、第 1 房尚未进入） */
  'run:start': { dungeonId: string; difficulty: string; seed: number };
  /** 进入房间 */
  'room:enter': { index: number; name: string; kind: RoomKind; waves: number };
  /** 刷出一波怪 */
  'room:wave': { index: number; wave: number; count: number };
  /** 房间清空（门开） */
  'room:clear': { index: number; ticks: number };
  /** 门开启 */
  'door:open': { index: number; side: DoorSide | 'both' };
  /** 离开房间（传送去下一房前一刻） */
  'room:leave': { index: number; next: number };
  /** 连击变化 */
  'combo:changed': { combo: number; max: number };
  /** 玩家死亡 / 复活 */
  'hero:dead': { x: number; y: number; z: number };
  'hero:revive': { coinsLeft: number };
  /** 窒息掉血（迷雾） */
  'hero:suffocate': { damage: number; x: number; y: number; z: number };
  /** 清房回复 */
  'hero:heal': { amount: number; x: number; y: number; z: number };
  /** 怪物发现玩家 / 瞬移 / 召唤 / 假死复活 */
  'monster:aggro': { id: number; monsterId: string };
  'monster:blink': { id: number; monsterId: string; fromX: number; fromY: number; toX: number; toY: number };
  'monster:summon': { id: number; monsterId: string; x: number; y: number; by: number };
  'monster:revive': { id: number; monsterId: string; hpPct: number };
  /** 精英 / Boss 霸体被打破（broken = true）或重装（false） */
  'monster:armor': { id: number; monsterId: string; broken: boolean };
  /** Boss 阶段 / 特殊技状态 / 回血 */
  'boss:phase': { id: number; phase: number; name: string; hpPct: number };
  'boss:special': { id: number; specialId: string; specialName: string; state: 'telegraph' | 'fire' | 'broken'; ticks: number };
  'boss:heal': { id: number; amount: number; sourceId: number };
  /** 区域生成 / 消失（爆炸 / 龙卷 / 冲击波 / 追踪拳头） */
  'zone:spawn': { id: number; kind: string; x: number; y: number; radius: number; telegraphTicks: number; ticks: number; team: 'player' | 'enemy' };
  'zone:end': { id: number; kind: string; x: number; y: number };
  /** 异常状态 */
  'ailment:applied': { id: number; status: StatusId; buffId: string };
  'ailment:resisted': { id: number; status: StatusId };
  /** 掉落接口返回的掉落 */
  'loot:grant': LootGrant & { x: number; y: number };
  /** 结算 */
  'run:clear': { grade: Grade; points: number; ticks: number };
  'run:fail': { roomIndex: number; ticks: number };
  'run:abort': { roomIndex: number; ticks: number };
  /** Boss 预警期间被打中（破招计数） */
  'boss:telegraphHit': { id: number; specialId: string; hits: number; needed: number };
}

export type SpecialState = 'telegraph' | 'fire' | 'broken';

export interface SpecialSnapshot {
  readonly def: BossSpecialDef;
  readonly state: SpecialState | 'ready' | 'cooldown';
  readonly remainingTicks: number;
  readonly cooldownTicks: number;
}

export type { ActiveZone };
