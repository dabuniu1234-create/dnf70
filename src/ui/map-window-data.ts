/**
 * 状态窗口 / 选图数据（纯 TS：不碰 DOM、不 import phaser；layering.test.ts 守护）。
 *
 * M 键窗口的内容：当前所在地下城（房间进度 / 目标文案来自 GameSession）+ 全部地下城条目（来自 src/data/dungeons）。
 * 一期规则：进本中只能看，换图要回城（城镇里 M 打开的选图列表才能进本），所以窗口只标出「当前」，不做切换。
 */

import type { DungeonEntry } from './flow-data';

/** 小地图房间状态（HUD 与窗口共用；副本框架 setRoom 推进） */
export type RoomState = 'done' | 'current' | 'next';

export interface CurrentRun {
  entry: DungeonEntry;
  rooms: readonly RoomState[];
  roomIndex: number;
  objective: string;
}

export interface MapEntryView {
  entry: DungeonEntry;
  current: boolean;
}

export interface MapWindowData {
  current: (CurrentRun & { done: number; total: number }) | null;
  entries: MapEntryView[];
  /** 一期：进本中不可换图 */
  canSwitch: boolean;
}

export function buildMapWindowData(options: { entries: readonly DungeonEntry[]; current?: CurrentRun | null }): MapWindowData {
  const current = options.current ?? null;
  return {
    current: current
      ? { ...current, total: current.rooms.length || current.entry.roomCount, done: current.rooms.filter((room) => room === 'done').length }
      : null,
    entries: options.entries.map((entry) => ({ entry, current: entry.id === current?.entry.id })),
    canSwitch: !current,
  };
}
