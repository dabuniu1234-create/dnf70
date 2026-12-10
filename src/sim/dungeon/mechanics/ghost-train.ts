/**
 * 幽灵列车机制（dungeons.md §6）—— DungeonMechanic 实现，登记在 ../mechanics 的 MECHANICS 表里。
 *
 * 通用机制接口与登记表见 ./index.ts。这里负责本副本「不按机制就过不去」的部分：
 * - 船长房：安全地带跟随船长，地带外每秒掉 2%（※）HP；
 * - Boss 巨灵布鲁：无色感应 → 潜地（无敌）→ 在玩家身边冒出 + 追踪撕咬（脚下红框，可走开）；
 *   阶段 1 封印柱 ×3 回血（可打掉，清掉后 15s 再召唤）+ 追踪拳头；
 *   阶段 2 全屏冲击波（Boss 预警 45 tick，跳起可躲，预警期被打中 4 次破招）。
 *   迷雾由房间 hazard 驱动（Boss 房也推雾，更慢）。
 */

import { ROOM } from '../../core/body';
import type { BossController } from '../boss';
import type { DungeonRun } from '../dungeon-run';
import type { BossSpecialDef, RoomDef } from '../schema';
import type { DungeonMechanic, MechanicFactory, SafeZoneState } from './index';

const SAFE_ZONE_RADIUS = 150;
/** 地带外每秒掉最大 HP 百分比 ※ */
const SAFE_ZONE_DPS_PCT = 2;
const REPORT_TICKS = 15;
const PILLAR_COUNT = 3;
/** 三根封印柱的横向间距（像素）※ */
const PILLAR_GAP = 260;
const PILLAR_ID = 'gt_seal_pillar';
/** 封印柱被清掉后多久再召唤 ※（与 Boss 计划里「封印柱」特殊技 30s 冷却取齐） */
const PILLAR_RESUMMON_TICKS = 1500;
/** 封印柱首次召唤延迟 ※ */
const PILLAR_FIRST_TICKS = 90;
const BURROW_TICKS = 90;
/** 追踪撕咬：脚下红框 42 tick，前 10 tick 跟着玩家，之后锁定 32 tick（够走开）※ */
const BURROW_BITE_TELEGRAPH = 42;

export class GhostTrainMechanic implements DungeonMechanic {
  readonly id = 'ghost-train';
  private safeDamage = 0;
  private pillarTimer = -1;
  private pillarFirstDelay = PILLAR_FIRST_TICKS;

  onRunStart(run: DungeonRun): void {
    run.mechanicState.safeZone = { x: 0, y: 0, radius: SAFE_ZONE_RADIUS, active: false, ownerId: undefined } satisfies SafeZoneState;
    run.mechanicState.pillarTimer = -1;
  }

  onRoomEnter(run: DungeonRun, _room: RoomDef, _index: number): void {
    this.safeDamage = 0;
    this.pillarTimer = -1;
    this.pillarFirstDelay = PILLAR_FIRST_TICKS;
    run.mechanicState.pillarTimer = -1;
  }

  onTick(run: DungeonRun, room: RoomDef): void {
    this.tickSafeZone(run);
    if (room.kind === 'boss') this.tickPillars(run);
  }

  onBossPhase(run: DungeonRun, _boss: BossController, phase: number): void {
    if (phase !== 1) return;
    // 进入阶段 2：封印柱崩碎，之后不再召唤
    this.shatterPillars(run);
  }

  onHeroCubeCast(run: DungeonRun, _skillId: string): void {
    const boss = run.boss;
    if (!boss || boss.entity.state === 'dead' || boss.busy) return;
    const hero = run.hero;
    boss.startBurrow(BURROW_TICKS, () => {
      const side: 1 | -1 = run.rng.chance(0.5) ? 1 : -1;
      const e = boss.entity;
      e.pos.x = Math.min(1400, Math.max(200, hero.pos.x + side * 90));
      e.pos.y = hero.pos.y;
      e.facing = hero.pos.x >= e.pos.x ? 1 : -1;
      e.invulnerableTicks = Math.max(e.invulnerableTicks, 10);
      run.emit('boss:special', { id: e.id, specialId: 'burrow_bite', specialName: '追踪撕咬', state: 'fire', ticks: 0 });
      run.addZone({
        kind: 'bite',
        ownerId: e.id,
        team: 'enemy',
        x: hero.pos.x,
        y: hero.pos.y,
        radius: 80,
        z0: 0,
        z1: 150,
        telegraphTicks: BURROW_BITE_TELEGRAPH,
        trackHeroTicks: 10,
        ticks: 1,
        hitInterval: 1,
        hit: { damagePercent: 150, damageType: 'physical', hitstopTicks: 6, hitstunTicks: 26, knockbackDistance: 160, knockdownTicks: 45 },
      });
    });
    run.emit('boss:special', { id: boss.entity.id, specialId: 'burrow', specialName: '潜地', state: 'telegraph', ticks: BURROW_TICKS });
  }

  onBossSpecial(run: DungeonRun, boss: BossController, special: BossSpecialDef): void {
    const e = boss.entity;
    const hero = run.hero;
    switch (special.effect) {
      case 'summon_pillars':
        // 只有阶段 1 有封印柱（计划里 phases: [0]；这里再兜一层，避免阶段切换当拍漏进来）
        if (boss.phaseIndex === 0) this.summonPillars(run, e.id);
        break;
      case 'fist':
        run.addZone({
          kind: 'fist',
          ownerId: e.id,
          team: 'enemy',
          x: hero.pos.x,
          y: hero.pos.y,
          radius: 60,
          z0: 0,
          z1: 140,
          telegraphTicks: 44,
          trackHeroTicks: 12,
          ticks: 1,
          hitInterval: 1,
          hit: { damagePercent: 100, damageType: 'physical', hitstopTicks: 5, hitstunTicks: 22, knockbackDistance: 60 },
        });
        break;
      case 'shockwave':
        run.addZone({
          kind: 'shockwave',
          ownerId: e.id,
          team: 'enemy',
          x: 800,
          y: 70,
          radius: 1600,
          z0: 0,
          z1: 30,
          telegraphTicks: 0,
          ticks: 1,
          hitInterval: 1,
          hit: { damagePercent: 120, damageType: 'physical', hitstopTicks: 6, hitstunTicks: 30, knockbackDistance: 220, knockdownTicks: 45 },
        });
        break;
      default:
        break;
    }
  }

  // ———————————————————————————————— 内部 ————————————————————————————————

  /** 船长的安全地带：跟随船长；玩家在地带外持续掉血 */
  private tickSafeZone(run: DungeonRun): void {
    const hero = run.hero;
    const captain = run.monstersOf('gt_captain').find((record) => record.entity.state !== 'dead' && record.entity.hp > 0);
    if (!captain || hero.state === 'dead') {
      run.mechanicState.safeZone = { x: 0, y: 0, radius: SAFE_ZONE_RADIUS, active: false, ownerId: undefined } satisfies SafeZoneState;
      this.safeDamage = 0;
      return;
    }
    const zone: SafeZoneState = { x: captain.entity.pos.x, y: captain.entity.pos.y, radius: SAFE_ZONE_RADIUS, active: true, ownerId: captain.entity.id };
    run.mechanicState.safeZone = zone;
    const inside = Math.abs(hero.pos.x - zone.x) <= zone.radius + hero.body.hw && Math.abs(hero.pos.y - zone.y) <= zone.radius + hero.body.hd;
    if (inside) {
      this.safeDamage = 0;
      return;
    }
    this.safeDamage += (hero.maxHp * SAFE_ZONE_DPS_PCT / 100) / 60;
    if (run.tick % REPORT_TICKS === 0 && this.safeDamage > 0) {
      run.damageHeroDirect(Math.max(1, Math.round(this.safeDamage)), 'safeZone');
      this.safeDamage = 0;
    }
  }

  /** 封印柱（只在 Boss 房阶段 1）：没有活柱时计时，到点召唤 ×3；阶段 2 封印柱崩碎、不再召唤 */
  private tickPillars(run: DungeonRun): void {
    const boss = run.boss;
    if (!boss || boss.entity.state === 'dead') return;
    if (boss.phaseIndex > 0) {
      this.pillarTimer = -1;
      run.mechanicState.pillarTimer = -1;
      this.shatterPillars(run);
      return;
    }
    if (run.countMonstersAlive(PILLAR_ID) > 0) return;
    if (this.pillarTimer < 0) {
      this.pillarTimer = this.pillarFirstDelay > 0 ? this.pillarFirstDelay : PILLAR_RESUMMON_TICKS;
      this.pillarFirstDelay = 0;
    }
    this.pillarTimer--;
    run.mechanicState.pillarTimer = this.pillarTimer;
    if (this.pillarTimer <= 0) this.summonPillars(run, boss.entity.id);
  }

  private summonPillars(run: DungeonRun, ownerId: number): void {
    if (run.countMonstersAlive(PILLAR_ID) > 0) return;
    // 三根柱子以房间中央为轴各隔 PILLAR_GAP（※）：离得太散跑图时间比打柱子还长
    for (let i = 0; i < PILLAR_COUNT; i++) {
      const x = Math.round(ROOM.width / 2) + (i - (PILLAR_COUNT - 1) / 2) * PILLAR_GAP;
      const y = 24;
      const spawned = run.spawnMonster(PILLAR_ID, x, y, { summonedBy: ownerId });
      if (spawned) run.emit('monster:summon', { id: spawned.id, monsterId: PILLAR_ID, x, y, by: ownerId });
    }
    this.pillarTimer = -1;
    run.mechanicState.pillarTimer = -1;
  }

  /** 阶段 2：还在场的封印柱全部崩碎（走死亡流程：不计击杀、不掉落） */
  private shatterPillars(run: DungeonRun): void {
    for (const record of run.monstersOf(PILLAR_ID)) {
      if (record.entity.state !== 'dead') run.killEntity(record.entity.id);
    }
  }
}

export const ghostTrainMechanic: MechanicFactory = () => new GhostTrainMechanic();
