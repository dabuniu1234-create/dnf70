/**
 * 区域效果（纯规则层）：爆炸 / 龙卷 / 冲击波 / 追踪拳头 / 黑水……
 *
 * 生命周期：预警（telegraphTicks，表现层画红框，不结算）→ 生效（ticks 内每 hitInterval 结算一次）
 * → 结束。结算对「与区域归属不同阵营」的实体做横向 / 纵深 / 高度三轴重叠判定，
 * 伤害与打击反馈走 CombatWorld.applyHit（所以跳跃能躲过低矮的冲击波、换纵深能躲开拳头）。
 */

import type { CombatWorld } from '../combat/combat';
import { NO_MODIFIERS } from '../combat/skills';
import { isAlive, type CombatEntity } from '../core/entity';
import { box3, boxesOverlap } from '../hitbox';
import type { ActiveZone, ZoneSpec } from './schema';

export interface ZoneTickResult {
  readonly fired: boolean;
  readonly ended: boolean;
}

export function createZone(spec: ZoneSpec, id: number): ActiveZone {
  const telegraphTicks = Math.max(0, Math.round(spec.telegraphTicks ?? 0));
  return {
    ...spec,
    id,
    x: spec.x,
    y: spec.y,
    telegraphTicks,
    telegraphRemaining: telegraphTicks,
    remainingTicks: Math.max(1, Math.round(spec.ticks)),
    counter: 0,
    hitIndex: 0,
    hitRegistered: new Set(),
    trackedTicks: 0,
  };
}

function overlap(zone: ActiveZone, target: CombatEntity): boolean {
  if (Math.abs(target.pos.x - zone.x) > zone.radius + target.body.hw) return false;
  if (Math.abs(target.pos.y - zone.y) > zone.radius + target.body.hd) return false;
  const z0 = zone.z0 ?? 0;
  const z1 = zone.z1 ?? 140;
  const hurt = box3(target.pos.x, target.pos.y, target.body.hw, target.body.hd, target.pos.z + target.body.z0, target.pos.z + target.body.z1);
  const box = box3(zone.x, zone.y, zone.radius, zone.radius, z0, z1);
  return boxesOverlap(hurt, box);
}

export interface ZoneHooks {
  /** 每次结算后回调（自爆怪用它在爆炸后消失） */
  onZoneFired?(zone: ActiveZone): void;
}

/** 推进一步：先预警（可跟随 / 追踪），再生效（移动 + 周期结算） */
export function tickZone(zone: ActiveZone, world: CombatWorld, hooks: ZoneHooks = {}): ZoneTickResult {
  if (zone.telegraphRemaining > 0) {
    zone.telegraphRemaining--;
    if (zone.followOwnerId !== undefined) {
      const owner = world.get(zone.followOwnerId);
      if (owner) {
        zone.x = owner.pos.x;
        zone.y = owner.pos.y;
      }
    } else if (zone.trackHeroTicks !== undefined && zone.trackedTicks < zone.trackHeroTicks) {
      const hero = world.entities.find((entity) => entity.kind === 'player' && isAlive(entity));
      if (hero) {
        zone.x = hero.pos.x;
        zone.y = hero.pos.y;
      }
      zone.trackedTicks++;
    }
    return { fired: false, ended: false };
  }

  zone.remainingTicks--;
  zone.counter++;
  const dt = 1 / 60;
  zone.x += (zone.vx ?? 0) * dt;
  zone.y += (zone.vy ?? 0) * dt;
  let fired = false;
  if (zone.counter >= Math.max(1, zone.hitInterval)) {
    zone.counter = 0;
    fired = true;
    const owner = world.get(zone.ownerId);
    if (owner) {
      for (const target of world.entities) {
        if (target.team === zone.team || !isAlive(target)) continue;
        // 倒地保护（※）：玩家倒地时不吃区域伤害，避免被连在墙角起身即死
        if (target.kind === 'player' && target.state === 'down') continue;
        if (zone.hitRegistered.has(target.id) && zone.ticks <= zone.hitInterval) continue;
        if (!overlap(zone, target)) continue;
        const dir: 1 | -1 = target.pos.x >= zone.x ? 1 : -1;
        const outcome = world.applyHit(owner, target, zone.hit, null, NO_MODIFIERS, 0, zone.hitIndex, dir);
        if (!outcome.missed && !outcome.skipped) zone.hitRegistered.add(target.id);
      }
    }
    zone.hitIndex++;
    hooks.onZoneFired?.(zone);
  }
  return { fired, ended: zone.remainingTicks <= 0 };
}

/** 实体是否站在区域里（安全地带判定用；不看高度） */
export function isInsideZone(zone: ActiveZone, entity: CombatEntity): boolean {
  return Math.abs(entity.pos.x - zone.x) <= zone.radius + entity.body.hw && Math.abs(entity.pos.y - zone.y) <= zone.radius + entity.body.hd;
}
