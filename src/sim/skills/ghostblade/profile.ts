/**
 * 剑影（夜刀神 → 夜见罗刹）战斗画像与状态快照（纯规则层）。
 *
 * 表现层（ghostblade-fx.ts）只读这里的实时状态与事件快照驱动特效，
 * 保证幻鬼脱手坐标、共鸣瞬移落点、一觉/二觉多段斩击时刻与判定框 1:1 严格同步。
 */

import type { CombatEntity } from '../../core/entity';
import { GB, GB_BUFF } from '../../../data/characters/ghostblade';

/** 独立脱手幻鬼实例（幻鬼：连斩 / 回天 / 大回天） */
export interface GhostbladePhantom {
  readonly id: number;
  readonly ownerId: number;
  readonly skillId: string;
  readonly facing: 1 | -1;
  readonly x: number;
  readonly y: number;
  readonly reach: number;
  readonly depth: number;
  readonly radius: number;
  readonly depthRatio: number;
  readonly isWhirl: boolean;
  readonly pullPerTick: number;
  readonly durationTicks: number;
  readonly scheduleTicks: readonly number[];
  elapsedTicks: number;
  pulsesDone: number;
}

/** 多段/延迟同步斩击区域（魂破斩 / 共鸣：离魂一闪 / 共鸣：聚渊 / 冥灵断魂斩 / 一觉 / 二觉） */
export interface GhostbladeZone {
  readonly id: number;
  readonly ownerId: number;
  readonly skillId: string;
  readonly facing: 1 | -1;
  readonly originX: number;
  readonly originY: number;
  readonly reach: number;
  readonly depth: number;
  readonly radius: number;
  readonly depthRatio: number;
  readonly centered: boolean;
  readonly pullPerTick: number;
  readonly durationTicks: number;
  readonly scheduleTicks: readonly number[];
  elapsedTicks: number;
  pulsesDone: number;
}

export type GhostbladeFxEvent =
  | {
      readonly seq: number;
      readonly kind: 'guibu_dash';
      readonly ownerId: number;
      readonly x0: number;
      readonly y0: number;
      readonly x1: number;
      readonly y1: number;
      readonly facing: 1 | -1;
    }
  | {
      readonly seq: number;
      readonly kind: 'phantom_spawn';
      readonly ownerId: number;
      readonly skillId: string;
      readonly x: number;
      readonly y: number;
      readonly facing: 1 | -1;
    }
  | {
      readonly seq: number;
      readonly kind: 'resonance_teleport';
      readonly ownerId: number;
      readonly skillId: string;
      readonly fromX: number;
      readonly fromY: number;
      readonly toX: number;
      readonly toY: number;
      readonly facing: 1 | -1;
      readonly hadPhantom: boolean;
    }
  | {
      readonly seq: number;
      readonly kind: 'skill_cast';
      readonly ownerId: number;
      readonly skillId: string;
      readonly x: number;
      readonly y: number;
      readonly facing: 1 | -1;
    }
  | {
      readonly seq: number;
      readonly kind: 'zone_pulse';
      readonly ownerId: number;
      readonly skillId: string;
      readonly x: number;
      readonly y: number;
      readonly facing: 1 | -1;
      readonly pulseIndex: number;
      readonly totalPulses: number;
    };

export interface GhostbladeProfile {
  activePhantoms: GhostbladePhantom[];
  zones: GhostbladeZone[];
  fxEvents: GhostbladeFxEvent[];
  lastPhantomPos?: { x: number; y: number; facing: 1 | -1 };
}

export function createGhostbladeProfile(): GhostbladeProfile {
  return {
    activePhantoms: [],
    zones: [],
    fxEvents: [],
  };
}

export function isGhostbladeResonanceSkill(skillId: string): boolean {
  return skillId === GB.gongmingLihun || skillId === GB.gongmingJuyuan;
}

export function isGhostbladePhantomSkill(skillId: string): boolean {
  return skillId === GB.huanguiLianzhan || skillId === GB.huanguiHuitian || skillId === GB.huanguiDahuitian;
}

export function hasActivePhantom(profile: GhostbladeProfile | undefined): boolean {
  return Boolean(profile && profile.activePhantoms.length > 0);
}

export function hasGhostStepBuff(entity: CombatEntity): boolean {
  return entity.buffs.has(GB_BUFF.guibu);
}
