/**
 * LauncherCombatWorld · 枪炮师（狂暴者 → 毁灭者）战斗世界（纯规则层，继承 CombatWorld）。
 *
 * 核心职责：
 * 1. 进图常驻（persistentBuffs 默认 true）：潜能爆发、重火器精通、卫星定位、重火器奥义；
 * 2. 重火器拔击普攻 3 段（近身炮身拔击 → 散射 → 重炮震退）；
 * 3. FM-31 反坦克炮：发射高速穿甲弹，命中目标后贴附延迟引爆；
 * 4. M-137 格林机枪 / M-3 喷火器 / 聚焦喷火器：脱手/半脱手多段持续射线与火焰扇区；
 * 5. 激光炮 / 蓄电激光：支持长按蓄力至 30 tick，贯穿全屏 0.9 屏 (864px) 光属性射线；
 * 6. FM-31 榴弹发射器 / FM-92 刺弹炮：多发抛物线榴弹与高空分裂追踪弹头连环轰炸；
 * 7. 量子爆弹：高空定位核弹落点，引发大范围电磁震波并附加感电；
 * 8. X-1 压缩量子炮：0.9s 引力黑洞吸附敌人聚集后，发射超高能压缩量子炮轰击；
 * 9. 一觉「卫星射线」：轨道卫星定位追踪照射 3s 后过载终结；
 * 10. 二觉「毁灭射线」：全屏 960px 双炮火光毁灭射线 4 段贯通 + 终结核爆。
 */

import { DEFAULT_BOUNDS } from '../../core/body';
import type { BuffDef } from '../../core/buffs';
import { isAlive, type CombatEntity, type EntitySpawn } from '../../core/entity';
import { setState } from '../../core/state-machine';
import type { Action } from '../../input';
import type { ResolvedTuning } from '../../tuning';
import { CombatWorld, GETUP_INVULN_TICKS, type CastAttempt, type CombatWorldOptions } from '../../combat/combat';
import type { DamageFunction } from '../../combat/damage';
import { COMMAND_SLOT, NO_MODIFIERS, type HitSpec, type SkillDef, type SkillModifiers } from '../../combat/skills';
import type { Box3 } from '../../hitbox';
import { LN, LN_BUFF, LAUNCHER_BUFFS, LAUNCHER_NUMBERS } from '../../../data/characters/launcher';
import { createLauncherDamage } from './damage';
import {
  createLauncherProfile,
  launcherBaseSkillId,
  launcherSpeedBonusPct,
  type LauncherFxEvent,
  type LauncherProfile,
  type LauncherPulseZone,
} from './profile';

export interface LauncherWorldOptions extends CombatWorldOptions {
  fallbackDamage?: DamageFunction;
  /** 进图是否自动开启潜能爆发/重火器精通/卫星定位/重火器奥义；缺省 true（基准定标测试可传 false） */
  persistentBuffs?: boolean;
}

/** 纯自定义区域/投射物结算的技能（不走基类默认 attackBoxOf 近战框，防止重复判定） */
const CUSTOM_ZONE_SKILLS: ReadonlySet<string> = new Set([
  LN.antiTank,
  LN.gatling,
  LN.flamethrower,
  LN.laser,
  LN.focusedFlame,
  LN.grenade,
  LN.stinger,
  LN.quantum,
  LN.x1Quantum,
  LN.satelliteBeam,
  LN.busterBeam,
]);

type BuffRegistryInput = Iterable<BuffDef> | ReadonlyMap<string, BuffDef> | undefined;

function isReadonlyMap(buffs: BuffRegistryInput): buffs is ReadonlyMap<string, BuffDef> {
  return typeof (buffs as ReadonlyMap<string, BuffDef> | undefined)?.forEach === 'function';
}

function mergeBuffRegistry(buffs: BuffRegistryInput): Map<string, BuffDef> {
  const merged = new Map<string, BuffDef>();
  if (buffs) {
    if (isReadonlyMap(buffs)) buffs.forEach((def, id) => merged.set(id, def));
    else for (const def of buffs) merged.set(def.id, def);
  }
  for (const def of LAUNCHER_BUFFS) merged.set(def.id, def);
  return merged;
}

export class LauncherCombatWorld extends CombatWorld {
  private readonly profiles: WeakMap<CombatEntity, LauncherProfile>;
  readonly persistentBuffsEnabled: boolean;
  private readonly modProvider?: (skillId: string) => SkillModifiers;
  /** 记录已触发过启动特效/区域的施法实例 */
  private readonly triggeredCasts = new WeakSet<object>();

  constructor(options: LauncherWorldOptions) {
    const profiles = new WeakMap<CombatEntity, LauncherProfile>();
    const buffs = mergeBuffRegistry(options.buffs);
    super({ ...options, buffs, damage: options.damage ?? createLauncherDamage(profiles, options.fallbackDamage) });
    this.profiles = profiles;
    this.persistentBuffsEnabled = options.persistentBuffs ?? true;
    this.modProvider = options.modifiers;
  }

  private modsOf(skillId: string): SkillModifiers {
    if (!this.modProvider) return NO_MODIFIERS;
    return this.modProvider(launcherBaseSkillId(skillId));
  }

  /** 受身蹲伏：倒地按 Space 立即起身并获 60 tick 无敌 */
  recover(entity: CombatEntity): boolean {
    if (!this.profiles.has(entity) || entity.state !== 'down') return false;
    entity.knockdownTicks = 0;
    entity.invulnerableTicks = Math.max(entity.invulnerableTicks, GETUP_INVULN_TICKS);
    setState(entity, 'idle');
    return true;
  }

  override spawn(spawn: EntitySpawn): CombatEntity {
    const entity = super.spawn(spawn);
    if (spawn.kind === 'player' && spawn.skills?.slots.some((id) => id?.startsWith('ln_'))) {
      this.attach(entity);
      if (this.persistentBuffsEnabled) this.applyPermanentOpeningBuffs(entity);
    }
    return entity;
  }

  attach(entity: CombatEntity): LauncherProfile {
    const profile = createLauncherProfile(entity.id);
    this.profiles.set(entity, profile);
    return profile;
  }

  profileOf(entity: CombatEntity): LauncherProfile | undefined {
    return this.profiles.get(entity);
  }

  isLauncher(entity: CombatEntity): boolean {
    return this.profiles.has(entity);
  }

  /** 进图自动永久开启核心常驻增益：潜能爆发 / 重火器精通 / 卫星定位 / 重火器奥义 */
  applyPermanentOpeningBuffs(entity: CombatEntity): void {
    if (!this.profiles.has(entity)) return;
    this.applyBuff(entity, entity, LN_BUFF.miracleVision, { permanent: true });
    this.applyBuff(entity, entity, LN_BUFF.heavyMastery, { permanent: true });
    this.applyBuff(entity, entity, LN_BUFF.satelliteLock, { permanent: true });
    this.applyBuff(entity, entity, LN_BUFF.focusedFire, { permanent: true });
  }

  private pushFx(profile: LauncherProfile, ev: Omit<LauncherFxEvent, 'seq' | 'tick'>): void {
    profile.fxQueue.push({ ...ev, seq: profile.nextFxSeq++, tick: this.tick });
    if (profile.fxQueue.length > 48) {
      profile.fxQueue.splice(0, profile.fxQueue.length - 48);
    }
  }

  override tryCastSkillId(casterId: number, skillId: string): CastAttempt {
    const caster = this.get(casterId);
    if (!caster?.skills) return { rejected: 'noSkill', skillId };
    const existingSlot = caster.skills.slots.findIndex((id) => id !== null && launcherBaseSkillId(id) === launcherBaseSkillId(skillId));
    if (existingSlot > 0) return this.tryCast(casterId, existingSlot);
    const prev = caster.skills.slots[COMMAND_SLOT] ?? null;
    caster.skills.setSlot(COMMAND_SLOT, skillId);
    try {
      return this.tryCast(casterId, COMMAND_SLOT);
    } finally {
      caster.skills.setSlot(COMMAND_SLOT, prev);
    }
  }

  override tryCast(casterId: number, slot: number): CastAttempt {
    const attempt = super.tryCast(casterId, slot);
    if (!('rejected' in attempt)) {
      const caster = this.get(casterId);
      const profile = caster ? this.profiles.get(caster) : undefined;
      if (caster && profile) {
        const cast = this.casts.get(casterId);
        if (cast && launcherBaseSkillId(cast.skillId) === LN.miracleVision) {
          this.pushFx(profile, {
            kind: 'miracle_vision',
            x: caster.pos.x,
            y: caster.pos.y,
            facing: caster.facing,
          });
        }
      }
    }
    return attempt;
  }

  override attackBoxOf(caster: CombatEntity, def: SkillDef, mods: SkillModifiers = NO_MODIFIERS): Box3 | undefined {
    if (this.profiles.has(caster) && CUSTOM_ZONE_SKILLS.has(launcherBaseSkillId(def.id))) {
      return undefined;
    }
    return super.attackBoxOf(caster, def, mods);
  }

  override step(dt: number, held?: ReadonlySet<Action>): void {
    super.step(dt, held);
    this.detectActiveSkillTriggers();
    this.stepShells();
    this.stepZones();
  }

  private detectActiveSkillTriggers(): void {
    for (const [casterId, cast] of this.casts.entries()) {
      const caster = this.get(casterId);
      const profile = caster ? this.profiles.get(caster) : undefined;
      if (!caster || !profile || !isAlive(caster)) continue;

      if (cast.frame < cast.def.frame.startup) continue;

      if (this.triggeredCasts.has(cast)) continue;
      this.triggeredCasts.add(cast);

      this.onSkillActive(caster, profile, cast.def, cast.chargedTicks);
    }
  }

  private onSkillActive(caster: CombatEntity, profile: LauncherProfile, def: SkillDef, chargeTicks: number): void {
    const baseId = launcherBaseSkillId(def.id);
    const x = caster.pos.x;
    const y = caster.pos.y;
    const facing = caster.facing;

    if (baseId === LN.basic2 || baseId === LN.basic3) {
      this.pushFx(profile, {
        kind: 'basic_blast',
        x: x + facing * (baseId === LN.basic3 ? 72 : 54),
        y,
        facing,
        scale: baseId === LN.basic3 ? 1.25 : 0.9,
      });
      return;
    }

    if (baseId === LN.bbq) {
      this.pushFx(profile, { kind: 'bbq_launch', x: x + facing * 48, y, facing });
      return;
    }

    if (baseId === LN.antiTank) {
      const n = LAUNCHER_NUMBERS.antiTank;
      profile.shells.push({
        id: profile.nextZoneId++,
        ownerId: caster.id,
        facing,
        x: x + facing * 46,
        y,
        z: 36,
        vx: (n.speed / 60) * facing,
        phase: 'fly',
        remainingTicks: n.lifetimeTicks,
      });
      this.pushFx(profile, { kind: 'anti_tank_fire', x: x + facing * 46, y, z: 36, facing });
      return;
    }

    if (baseId === LN.gatling) {
      const n = LAUNCHER_NUMBERS.gatling;
      this.spawnZone(profile, {
        ownerId: caster.id,
        skillId: LN.gatling,
        facing,
        originX: x + facing * 34,
        originY: y,
        reach: n.reach,
        depth: n.depth,
        mode: 'stream',
        totalTicks: n.totalTicks,
        totalPulses: n.hits,
        intervalTicks: n.intervalTicks,
        trackX: x,
        trackY: y,
      });
      this.pushFx(profile, { kind: 'gatling_start', x: x + facing * 38, y, z: 36, facing });
      return;
    }

    if (baseId === LN.flamethrower) {
      const n = LAUNCHER_NUMBERS.flamethrower;
      this.spawnZone(profile, {
        ownerId: caster.id,
        skillId: LN.flamethrower,
        facing,
        originX: x + facing * 34,
        originY: y,
        reach: n.reach,
        depth: n.depth,
        mode: 'stream',
        totalTicks: n.totalTicks,
        totalPulses: n.hits,
        intervalTicks: n.intervalTicks,
        trackX: x,
        trackY: y,
      });
      this.pushFx(profile, { kind: 'flamethrower_start', x: x + facing * 38, y, z: 34, facing });
      return;
    }

    if (baseId === LN.focusedFlame) {
      const n = LAUNCHER_NUMBERS.focusedFlame;
      this.spawnZone(profile, {
        ownerId: caster.id,
        skillId: LN.focusedFlame,
        facing,
        originX: x + facing * 34,
        originY: y,
        reach: n.reach,
        depth: n.depth,
        mode: 'stream',
        totalTicks: n.totalTicks,
        totalPulses: n.hits,
        intervalTicks: n.intervalTicks,
        trackX: x,
        trackY: y,
      });
      this.pushFx(profile, { kind: 'focused_flame_start', x: x + facing * 38, y, z: 36, facing });
      return;
    }

    if (baseId === LN.laser) {
      const n = LAUNCHER_NUMBERS.laser;
      const chargeRatio = Math.min(1, chargeTicks / n.chargeMaxTicks);
      profile.lastLaserChargeRatio = chargeRatio;
      const chargeBonusPct = chargeTicks * n.chargeBonusPerTick;
      const mods = this.modsOf(LN.laser);
      if (def.hit) {
        this.hitBox(caster, def, def.hit, mods, x + facing * 32, y, n.reach, n.depth + Math.round(chargeRatio * 40), chargeBonusPct, 0);
      }
      this.pushFx(profile, {
        kind: 'laser_fire',
        x: x + facing * 40,
        y,
        z: 36,
        facing,
        chargeRatio,
      });
      return;
    }

    if (baseId === LN.grenade) {
      const n = LAUNCHER_NUMBERS.grenade;
      const scheduleTicks: number[] = [];
      const scheduleOffsets: number[] = [];
      for (let i = 0; i < n.count; i++) {
        scheduleTicks.push(n.travelTicks + i * n.fireIntervalTicks);
        scheduleOffsets.push(n.baseOffset + i * n.stepOffset);
      }
      this.spawnZone(profile, {
        ownerId: caster.id,
        skillId: LN.grenade,
        facing,
        originX: x,
        originY: y,
        reach: 540,
        depth: 150,
        radius: n.explodeRadius,
        depthRatio: 0.72,
        mode: 'delayed',
        totalTicks: scheduleTicks[scheduleTicks.length - 1]! + 4,
        totalPulses: n.count,
        intervalTicks: n.fireIntervalTicks,
        scheduleTicks,
        scheduleOffsets,
        trackX: x,
        trackY: y,
      });
      this.pushFx(profile, { kind: 'grenade_launch', x: x + facing * 38, y, z: 38, facing });
      return;
    }

    if (baseId === LN.stinger) {
      const n = LAUNCHER_NUMBERS.stinger;
      const scheduleTicks: number[] = [];
      const scheduleOffsets: number[] = [];
      for (let i = 0; i < n.warheadCount; i++) {
        scheduleTicks.push(n.launchTicks + i * n.dropIntervalTicks);
        scheduleOffsets.push(n.baseOffset + i * n.stepOffset);
      }
      this.spawnZone(profile, {
        ownerId: caster.id,
        skillId: LN.stinger,
        facing,
        originX: x,
        originY: y,
        reach: 600,
        depth: 200,
        radius: n.explodeRadius,
        depthRatio: 0.75,
        mode: 'delayed',
        totalTicks: scheduleTicks[scheduleTicks.length - 1]! + 4,
        totalPulses: n.warheadCount,
        intervalTicks: n.dropIntervalTicks,
        scheduleTicks,
        scheduleOffsets,
        trackX: x,
        trackY: y,
      });
      this.pushFx(profile, { kind: 'stinger_launch', x: x + facing * 34, y, z: 48, facing });
      return;
    }

    if (baseId === LN.quantum) {
      const n = LAUNCHER_NUMBERS.quantum;
      const dropX = x + facing * n.offset;
      this.spawnZone(profile, {
        ownerId: caster.id,
        skillId: LN.quantum,
        facing,
        originX: x,
        originY: y,
        reach: n.radius * 2,
        depth: Math.round(n.radius * 2 * n.depthRatio),
        radius: n.radius,
        depthRatio: n.depthRatio,
        mode: 'delayed',
        totalTicks: n.dropDelayTicks + 16,
        totalPulses: 2,
        intervalTicks: 12,
        scheduleTicks: [n.dropDelayTicks, n.dropDelayTicks + 10],
        scheduleOffsets: [n.offset, n.offset],
        hasFinisher: true,
        trackX: dropX,
        trackY: y,
      });
      this.pushFx(profile, { kind: 'quantum_drop', x: dropX, y, facing });
      return;
    }

    if (baseId === LN.x1Quantum) {
      const n = LAUNCHER_NUMBERS.x1Quantum;
      const pullX = x + facing * n.offset;
      this.spawnZone(profile, {
        ownerId: caster.id,
        skillId: LN.x1Quantum,
        facing,
        originX: x,
        originY: y,
        reach: n.blastReach,
        depth: n.blastDepth,
        radius: n.pullRadius,
        depthRatio: 0.78,
        mode: 'vacuum',
        totalTicks: n.pullTicks + 8,
        totalPulses: Math.floor(n.pullTicks / n.pullIntervalTicks),
        intervalTicks: n.pullIntervalTicks,
        pullSpeed: n.pullSpeed,
        hasFinisher: true,
        trackX: pullX,
        trackY: y,
      });
      this.pushFx(profile, { kind: 'x1_pull', x: pullX, y, z: 40, facing });
      return;
    }

    if (baseId === LN.satelliteBeam) {
      const n = LAUNCHER_NUMBERS.satelliteBeam;
      const target = this.findNearestEnemy(caster, x + facing * n.offset, y, 520);
      const startX = target ? target.pos.x : x + facing * n.offset;
      const startY = target ? target.pos.y : y;
      this.spawnZone(profile, {
        ownerId: caster.id,
        skillId: LN.satelliteBeam,
        facing,
        originX: x,
        originY: y,
        reach: n.radius * 2,
        depth: Math.round(n.radius * 2 * n.depthRatio),
        radius: n.radius,
        depthRatio: n.depthRatio,
        mode: 'orbital',
        totalTicks: n.totalTicks,
        totalPulses: n.hits,
        intervalTicks: n.intervalTicks,
        hasFinisher: true,
        trackX: startX,
        trackY: startY,
      });
      this.pushFx(profile, { kind: 'satellite_start', x: startX, y: startY, facing, targetId: target?.id });
      return;
    }

    if (baseId === LN.busterBeam) {
      const n = LAUNCHER_NUMBERS.busterBeam;
      this.spawnZone(profile, {
        ownerId: caster.id,
        skillId: LN.busterBeam,
        facing,
        originX: x + facing * 24,
        originY: y,
        reach: n.reach,
        depth: n.depth,
        mode: 'delayed',
        totalTicks: n.scheduleTicks[n.scheduleTicks.length - 1]! + 4,
        totalPulses: n.scheduleTicks.length,
        intervalTicks: 24,
        scheduleTicks: n.scheduleTicks,
        hasFinisher: true,
        trackX: x,
        trackY: y,
      });
      this.pushFx(profile, { kind: 'buster_start', x: x + facing * 46, y, z: 40, facing });
    }
  }

  private spawnZone(profile: LauncherProfile, init: Omit<LauncherPulseZone, 'id' | 'elapsedTicks' | 'pulsesDone' | 'counter'>): void {
    profile.zones.push({
      ...init,
      id: profile.nextZoneId++,
      elapsedTicks: 0,
      pulsesDone: 0,
      counter: 0,
    });
  }

  private findNearestEnemy(caster: CombatEntity, cx: number, cy: number, maxDist: number): CombatEntity | undefined {
    let best: CombatEntity | undefined;
    let bestDist = maxDist;
    for (const e of this.entities) {
      if (e.team === caster.team || !isAlive(e)) continue;
      const d = Math.hypot(e.pos.x - cx, (e.pos.y - cy) * 1.4);
      if (d <= bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  private stepShells(): void {
    const n = LAUNCHER_NUMBERS.antiTank;
    const def = this.skills.get(LN.antiTank);
    if (!def) return;
    const mods = this.modsOf(LN.antiTank);

    for (const owner of this.entities) {
      const profile = this.profiles.get(owner);
      if (!profile || profile.shells.length === 0) continue;

      for (let i = profile.shells.length - 1; i >= 0; i--) {
        const shell = profile.shells[i]!;
        shell.remainingTicks -= 1;

        if (shell.phase === 'fly') {
          shell.x += shell.vx;
          // 检测是否命中敌方单位
          let hitTarget: CombatEntity | undefined;
          for (const target of this.entities) {
            if (target.team === owner.team || !isAlive(target)) continue;
            if (Math.abs(target.pos.x - shell.x) <= target.body.hw + n.radius && Math.abs(target.pos.y - shell.y) <= target.body.hd + 28) {
              hitTarget = target;
              break;
            }
          }
          if (hitTarget) {
            const impactHit: HitSpec = {
              damagePercent: n.impactPct,
              damageType: 'physical',
              hitstopTicks: 2,
              hitstunTicks: 14,
              knockbackDistance: 8,
            };
            this.applyHit(owner, hitTarget, impactHit, def, mods, 0, 0, shell.facing);
            shell.phase = 'stick';
            shell.stuckTargetId = hitTarget.id;
            shell.remainingTicks = n.stickDelayTicks;
          } else if (shell.remainingTicks <= 0) {
            // 未命中直接末端引爆
            if (def.hit) {
              this.hitCircle(owner, def, def.hit, mods, shell.x, shell.y, n.explodeRadius, 0.72, 1, shell.facing);
            }
            this.pushFx(profile, { kind: 'anti_tank_boom', x: shell.x, y: shell.y, facing: shell.facing });
            profile.shells.splice(i, 1);
          }
        } else {
          // stick 阶段跟随目标并在倒计时结束时引爆
          const stuck = shell.stuckTargetId !== undefined ? this.get(shell.stuckTargetId) : undefined;
          if (stuck && isAlive(stuck)) {
            shell.x = stuck.pos.x;
            shell.y = stuck.pos.y;
          }
          if (shell.remainingTicks <= 0) {
            if (def.hit) {
              this.hitCircle(owner, def, def.hit, mods, shell.x, shell.y, n.explodeRadius, 0.72, 1, shell.facing);
            }
            this.pushFx(profile, { kind: 'anti_tank_boom', x: shell.x, y: shell.y, facing: shell.facing });
            profile.shells.splice(i, 1);
          }
        }
      }
    }
  }

  private stepZones(): void {
    for (const owner of this.entities) {
      const profile = this.profiles.get(owner);
      if (!profile || profile.zones.length === 0) continue;

      for (let i = profile.zones.length - 1; i >= 0; i--) {
        const zone = profile.zones[i]!;
        zone.elapsedTicks += 1;
        const def = this.skills.get(zone.skillId);
        if (!def) {
          profile.zones.splice(i, 1);
          continue;
        }
        const mods = this.modsOf(zone.skillId);

        if (zone.mode === 'stream') {
          zone.counter += 1;
          if (zone.pulsesDone < zone.totalPulses && (zone.pulsesDone === 0 || zone.counter >= zone.intervalTicks)) {
            zone.counter = 0;
            if (def.hit) {
              this.hitBox(owner, def, def.hit, mods, zone.originX, zone.originY, zone.reach, zone.depth, 0, zone.pulsesDone);
            }
            zone.pulsesDone += 1;
          }
        } else if (zone.mode === 'delayed' && zone.scheduleTicks) {
          while (zone.pulsesDone < zone.scheduleTicks.length && zone.elapsedTicks >= zone.scheduleTicks[zone.pulsesDone]!) {
            const idx = zone.pulsesDone;
            const offset = zone.scheduleOffsets?.[idx];
            if (zone.skillId === LN.grenade && offset !== undefined && def.hit) {
              const bx = zone.originX + zone.facing * offset;
              this.hitCircle(owner, def, def.hit, mods, bx, zone.originY, zone.radius ?? 125, zone.depthRatio ?? 0.72, idx, zone.facing);
              this.pushFx(profile, { kind: 'grenade_boom', x: bx, y: zone.originY, facing: zone.facing });
            } else if (zone.skillId === LN.stinger && offset !== undefined && def.hit) {
              const bx = zone.originX + zone.facing * offset;
              this.hitCircle(owner, def, def.hit, mods, bx, zone.originY, zone.radius ?? 145, zone.depthRatio ?? 0.75, idx, zone.facing);
              this.pushFx(profile, { kind: 'stinger_boom', x: bx, y: zone.originY, facing: zone.facing });
            } else if (zone.skillId === LN.quantum && def.hit) {
              const n = LAUNCHER_NUMBERS.quantum;
              const hitSpec: HitSpec =
                idx === 0
                  ? def.hit
                  : { ...def.hit, damagePercent: n.shockwavePct, launchHeight: 34, hitstopTicks: 3 };
              this.hitCircle(owner, def, hitSpec, mods, zone.trackX, zone.trackY, zone.radius ?? n.radius, zone.depthRatio ?? n.depthRatio, idx, zone.facing);
              if (idx === 0) {
                this.pushFx(profile, { kind: 'quantum_boom', x: zone.trackX, y: zone.trackY, facing: zone.facing });
              }
            } else if (zone.skillId === LN.busterBeam && def.hit) {
              const n = LAUNCHER_NUMBERS.busterBeam;
              const isFinal = idx === zone.scheduleTicks.length - 1;
              const hitSpec: HitSpec = isFinal
                ? def.hit
                : { ...def.hit, damagePercent: n.beamHitPct, hitstopTicks: 2, launchHeight: undefined, knockdownTicks: undefined };
              this.hitBox(owner, def, hitSpec, mods, zone.originX, zone.originY, zone.reach, zone.depth, 0, idx);
              if (isFinal) {
                this.pushFx(profile, { kind: 'buster_finisher', x: zone.originX + zone.facing * 420, y: zone.originY, facing: zone.facing });
              }
            }
            zone.pulsesDone += 1;
          }
        } else if (zone.mode === 'vacuum') {
          const n = LAUNCHER_NUMBERS.x1Quantum;
          // 吸附范围内敌人向压缩核心汇聚
          const pullStep = ((zone.pullSpeed ?? n.pullSpeed) / 60);
          for (const target of this.entities) {
            if (target.team === owner.team || !isAlive(target)) continue;
            const dx = zone.trackX - target.pos.x;
            const dy = zone.trackY - target.pos.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 14 && dist <= (zone.radius ?? n.pullRadius)) {
              target.pos.x = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, target.pos.x + (dx / dist) * pullStep));
              target.pos.y = Math.max(DEFAULT_BOUNDS.minY, Math.min(DEFAULT_BOUNDS.maxY, target.pos.y + (dy / dist) * pullStep * 0.7));
            }
          }
          zone.counter += 1;
          if (zone.pulsesDone < zone.totalPulses && zone.counter >= zone.intervalTicks) {
            zone.counter = 0;
            const pullHit: HitSpec = {
              damagePercent: n.pullHitPct,
              damageType: 'physical',
              element: 'light',
              hitstopTicks: 0,
              hitstunTicks: 8,
              knockbackDistance: 0,
            };
            this.hitCircle(owner, def, pullHit, mods, zone.trackX, zone.trackY, zone.radius ?? n.pullRadius, 0.78, zone.pulsesDone, zone.facing);
            zone.pulsesDone += 1;
          }
          if (zone.elapsedTicks >= n.pullTicks && zone.hasFinisher && def.hit) {
            this.hitBox(owner, def, def.hit, mods, zone.originX + zone.facing * 24, zone.originY, n.blastReach, n.blastDepth, 0, zone.pulsesDone);
            this.pushFx(profile, { kind: 'x1_blast', x: zone.originX + zone.facing * 42, y: zone.originY, z: 38, facing: zone.facing });
            profile.zones.splice(i, 1);
            continue;
          }
        } else if (zone.mode === 'orbital') {
          const n = LAUNCHER_NUMBERS.satelliteBeam;
          // 缓慢追踪最近敌人
          const target = this.findNearestEnemy(owner, zone.trackX, zone.trackY, 420);
          if (target) {
            zone.trackX += (target.pos.x - zone.trackX) * 0.08;
            zone.trackY += (target.pos.y - zone.trackY) * 0.08;
          }
          zone.counter += 1;
          if (zone.pulsesDone < zone.totalPulses && (zone.pulsesDone === 0 || zone.counter >= zone.intervalTicks)) {
            zone.counter = 0;
            const beamHit: HitSpec = {
              damagePercent: n.beamHitPct,
              damageType: 'physical',
              element: 'light',
              hitstopTicks: 1,
              hitstunTicks: 14,
              knockbackDistance: 4,
              debuffId: LN_BUFF.shock,
            };
            this.hitCircle(owner, def, beamHit, mods, zone.trackX, zone.trackY, zone.radius ?? n.radius, zone.depthRatio ?? n.depthRatio, zone.pulsesDone, zone.facing);
            zone.pulsesDone += 1;
          }
          if (zone.elapsedTicks >= zone.totalTicks) {
            if (def.hit) {
              this.hitCircle(owner, def, def.hit, mods, zone.trackX, zone.trackY, (zone.radius ?? n.radius) * 1.15, zone.depthRatio ?? n.depthRatio, zone.pulsesDone, zone.facing);
              this.pushFx(profile, { kind: 'satellite_finisher', x: zone.trackX, y: zone.trackY, facing: zone.facing });
            }
            profile.zones.splice(i, 1);
            continue;
          }
        }

        if (zone.elapsedTicks >= zone.totalTicks) {
          profile.zones.splice(i, 1);
        }
      }
    }
  }

  private hitBox(
    attacker: CombatEntity,
    skill: SkillDef,
    spec: HitSpec,
    mods: SkillModifiers,
    originX: number,
    originY: number,
    reach: number,
    depth: number,
    chargeBonusPct: number,
    hitIndex: number,
  ): void {
    const effReach = reach * (1 + mods.rangePct / 100);
    const effHalfDepth = (depth * (1 + mods.rangePct / 100)) / 2;
    const minX = attacker.facing === 1 ? originX : originX - effReach;
    const maxX = attacker.facing === 1 ? originX + effReach : originX;
    for (const target of this.entities) {
      if (target.team === attacker.team || !isAlive(target)) continue;
      if (target.pos.x + target.body.hw < minX || target.pos.x - target.body.hw > maxX) continue;
      if (Math.abs(target.pos.y - originY) > effHalfDepth + target.body.hd) continue;
      this.applyHit(attacker, target, spec, skill, mods, chargeBonusPct, hitIndex, attacker.facing);
    }
  }

  private hitCircle(
    attacker: CombatEntity,
    skill: SkillDef,
    spec: HitSpec,
    mods: SkillModifiers,
    cx: number,
    cy: number,
    radius: number,
    depthRatio: number,
    hitIndex: number,
    knockDir: 1 | -1,
  ): void {
    const effR = radius * (1 + mods.rangePct / 100);
    for (const target of this.entities) {
      if (target.team === attacker.team || !isAlive(target)) continue;
      const dx = target.pos.x - cx;
      const dy = (target.pos.y - cy) / Math.max(0.25, depthRatio);
      if (Math.hypot(dx, dy) > effR + target.body.hw) continue;
      this.applyHit(attacker, target, spec, skill, mods, 0, hitIndex, knockDir);
    }
  }

  tuningFor(entity: CombatEntity, base: ResolvedTuning): ResolvedTuning {
    if (!this.profiles.has(entity)) return base;
    const pct = launcherSpeedBonusPct(entity, this.buffs);
    if (pct === 0) return base;
    const mul = 1 + pct / 100;
    return { ...base, moveSpeed: base.moveSpeed * mul, depthSpeed: base.moveSpeed * mul };
  }
}

export function createLauncherWorld(options: LauncherWorldOptions): LauncherCombatWorld {
  return new LauncherCombatWorld(options);
}
