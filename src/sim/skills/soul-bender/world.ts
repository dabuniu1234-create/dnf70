/**
 * SoulBenderCombatWorld · 鬼泣（黑暗君主）战斗世界（纯规则层，继承 CombatWorld）。
 *
 * 核心职责：
 * 1. 进图常驻（persistentBuffs 默认 true）：残影之凯贾（鬼影步，减伤/移速 + 鬼斩强化 + 解锁鬼影闪）；
 * 2. 四大鬼阵持续域：
 *    - 刀魂之卡赞（红阵，F）：20s 智力/力量 +180 光环；
 *    - 侵蚀之普戾蒙（绿阵，G）：20s 削减阵内敌人 18% 魔法防御；
 *    - 冰霜之萨亚（冰阵，H）：10s 周期性冰属性伤害 + 冰冻控制；
 *    - 瘟疫之罗刹（紫阵，W）：12s 周期性暗属性伤害 + 诅咒减速；
 * 3. 鬼影闪（E）：高速穿梭一闪定身敌人，延迟后爆裂暗紫剑气；
 * 4. 死亡墓碑（R）：前方持续坠落 8 轮暗影墓碑轰击并附加诅咒；
 * 5. 冥炎之卡洛（T）：30s 黑炎变身，普攻/三段斩发射黑炎剑气波并附加黑炎灼烧；再按 T 释放终结「冥炎剑」；
 * 6. 一觉「第七鬼神：邪神之怖拉修」：深渊沼泽聚怪并吞噬场上鬼阵增伤（每阵 +12%），怖拉修巨颚咬碎；
 * 7. 二觉「降临：吉格」（Y）：召唤吉格降临，深渊震荡波 + 终结冥界咆哮全屏爆发。
 */

import { DEFAULT_BOUNDS } from '../../core/body';
import type { BuffDef } from '../../core/buffs';
import { canCancelAt } from '../../core/frame-data';
import { isAlive, type CombatEntity, type EntitySpawn } from '../../core/entity';
import { setState } from '../../core/state-machine';
import type { Action } from '../../input';
import { CombatWorld, type CastAttempt, type CombatWorldOptions } from '../../combat/combat';
import type { DamageFunction } from '../../combat/damage';
import { COMMAND_SLOT, NO_MODIFIERS, type HitSpec, type SkillDef, type SkillModifiers } from '../../combat/skills';
import type { Box3 } from '../../hitbox';
import { SB, SB_BUFF, SOUL_BENDER_BUFFS, SOUL_BENDER_NUMBERS } from '../../../data/characters/soul-bender';
import { createSoulBenderDamage } from './damage';
import {
  createSoulBenderProfile,
  soulBenderBaseSkillId,
  type SoulBenderCircleKind,
  type SoulBenderFxEvent,
  type SoulBenderProfile,
  type SoulBenderTripleState,
} from './profile';

export interface SoulBenderWorldOptions extends CombatWorldOptions {
  fallbackDamage?: DamageFunction;
  /** 进图是否自动开启残影之凯贾；缺省 true（基准定标测试可传 false） */
  persistentBuffs?: boolean;
}

export const SB_TRIPLE_MAX_STAGES = 3;
export const SB_TRIPLE_CHAIN_WINDOW_TICKS = 36;

/** 纯自定义区域/投射物结算的技能（不走基类默认 attackBoxOf 近战框，防止重复判定） */
const CUSTOM_ZONE_SKILLS: ReadonlySet<string> = new Set([
  SB.kazan,
  SB.bremen,
  SB.saya,
  SB.rasa,
  SB.ghostFlash,
  SB.tombstone,
  SB.kalla,
  SB.blache,
  SB.zig,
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
  for (const def of SOUL_BENDER_BUFFS) merged.set(def.id, def);
  return merged;
}

function inEllipse(px: number, py: number, cx: number, cy: number, radius: number, depthRatio: number): boolean {
  const dx = px - cx;
  const dy = (py - cy) / Math.max(0.15, depthRatio);
  return dx * dx + dy * dy <= radius * radius;
}

export class SoulBenderCombatWorld extends CombatWorld {
  private readonly profiles: WeakMap<CombatEntity, SoulBenderProfile>;
  readonly persistentBuffsEnabled: boolean;
  private readonly modProvider?: (skillId: string) => SkillModifiers;
  readonly tripleCombos = new Map<number, SoulBenderTripleState>();
  private inputDir: { x: -1 | 0 | 1; y: -1 | 0 | 1 } = { x: 0, y: 0 };
  private seq = 1;

  constructor(options: SoulBenderWorldOptions) {
    const profiles = new WeakMap<CombatEntity, SoulBenderProfile>();
    const buffs = mergeBuffRegistry(options.buffs);
    super({ ...options, buffs, damage: options.damage ?? createSoulBenderDamage(profiles, options.fallbackDamage) });
    this.profiles = profiles;
    this.persistentBuffsEnabled = options.persistentBuffs ?? true;
    this.modProvider = options.modifiers;
  }

  private modsOf(skillId: string): SkillModifiers {
    if (!this.modProvider) return NO_MODIFIERS;
    return this.modProvider(soulBenderBaseSkillId(skillId));
  }

  setInputDirection(moveX: -1 | 0 | 1, moveY: -1 | 0 | 1): void {
    this.inputDir = { x: moveX, y: moveY };
  }

  profileOf(entity: CombatEntity): SoulBenderProfile | undefined {
    return this.profiles.get(entity);
  }

  private pushFx(profile: SoulBenderProfile, ev: Omit<SoulBenderFxEvent, 'seq' | 'tick'>): void {
    profile.fxEvents.push({ ...ev, seq: this.seq++, tick: this.tick });
    if (profile.fxEvents.length > 48) {
      profile.fxEvents.splice(0, profile.fxEvents.length - 48);
    }
  }

  override spawn(spawn: EntitySpawn): CombatEntity {
    const entity = super.spawn(spawn);
    if (entity.kind === 'player' || entity.team === 'player') {
      this.profiles.set(entity, createSoulBenderProfile());
      if (this.persistentBuffsEnabled) {
        this.applyBuff(entity, entity, SB_BUFF.keiGa, { permanent: true });
      }
    }
    return entity;
  }

  override attackBoxOf(caster: CombatEntity, def: SkillDef, mods: SkillModifiers = NO_MODIFIERS): Box3 | undefined {
    if (CUSTOM_ZONE_SKILLS.has(soulBenderBaseSkillId(def.id))) return undefined;
    return super.attackBoxOf(caster, def, mods);
  }

  override tryCastSkillId(casterId: number, skillId: string): CastAttempt {
    const caster = this.get(casterId);
    if (!caster?.skills) return { rejected: 'noSkill', skillId };
    const existingSlot = caster.skills.slots.findIndex((id) => id !== null && soulBenderBaseSkillId(id) === soulBenderBaseSkillId(skillId));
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
    const caster = this.get(casterId);
    const profile = caster ? this.profiles.get(caster) : undefined;
    if (caster && profile) {
      const current = this.casts.get(casterId);
      const slotSkillId = caster.skills?.slots[slot] ?? null;
      const slotBase = slotSkillId ? soulBenderBaseSkillId(slotSkillId) : null;

      // 1. 冥炎之卡洛二段终结「冥炎剑」
      if (slotBase === SB.kalla && caster.buffs.has(SB_BUFF.kalla) && profile.kallaFinisherReady) {
        this.triggerKallaFinisher(caster, profile);
        return { rejected: 'cooldown', skillId: slotSkillId };
      }

      // 2. 三段斩连段
      if (slotBase === SB.triple && slotSkillId) {
        const existing = this.tripleCombos.get(casterId);
        if (existing && existing.stage < existing.maxStages) {
          const minChainFrame = current?.def.dash?.frames ?? 8;
          if (current && soulBenderBaseSkillId(current.skillId) === SB.triple && current.frame < minChainFrame) {
            return { rejected: 'busy', skillId: slotSkillId };
          }
          if (this.inputDir.x !== 0) caster.facing = this.inputDir.x;
          const dirY = this.inputDir.y;
          this.casts.delete(casterId);
          caster.skills?.clearCooldown(slotSkillId);
          const nextStage = existing.stage + 1;
          existing.stage = nextStage;
          existing.windowTicks = 0;
          existing.dirY = dirY;
          const savedMp = caster.mp;
          setState(caster, caster.onGround ? 'idle' : 'jump');
          const attempt = super.tryCast(casterId, slot);
          caster.mp = savedMp;
          if (!('rejected' in attempt)) {
            if (nextStage >= existing.maxStages) {
              caster.skills?.startCooldown(slotSkillId, existing.cooldownTicks);
            } else {
              caster.skills?.clearCooldown(slotSkillId);
            }
            if (caster.buffs.has(SB_BUFF.kalla)) {
              this.spawnKallaWave(caster, profile);
            }
          }
          return attempt;
        }
        if (this.inputDir.x !== 0) caster.facing = this.inputDir.x;
      }

      // 3. 普攻 X 任意帧可瞬切主动技能
      if (slot !== 0 && current && current.skillId.startsWith('sb_basic_')) {
        const def = slotSkillId ? this.skills.get(slotSkillId) : undefined;
        if (
          def &&
          !canCancelAt(current.def.frame, current.frame, 'skill') &&
          (def.cooldownTicks <= 0 || (caster.skills?.remaining(def.id) ?? 0) <= 0) &&
          caster.mp >= def.mpCost &&
          (def.airOk || caster.onGround)
        ) {
          this.casts.delete(casterId);
          setState(caster, caster.onGround ? 'idle' : 'jump');
        }
      }
    }

    const result = super.tryCast(casterId, slot);
    if ('rejected' in result || !caster || !profile) return result;

    const base = soulBenderBaseSkillId(result.skillId);

    if (base === SB.triple) {
      this.tripleCombos.set(casterId, {
        skillId: result.skillId,
        slot,
        stage: 1,
        maxStages: SB_TRIPLE_MAX_STAGES,
        cooldownTicks: result.def.cooldownTicks,
        windowTicks: 0,
        dirY: this.inputDir.y,
      });
      caster.skills?.clearCooldown(result.skillId);
    }

    // 普攻 / 三段斩在冥炎之卡洛期间发射黑炎剑气波
    if ((base.startsWith('sb_basic_') || base === SB.triple) && caster.buffs.has(SB_BUFF.kalla)) {
      this.spawnKallaWave(caster, profile);
    }

    if (base === SB.ghostSlash) {
      this.pushFx(profile, {
        kind: 'ghost_slash',
        x: caster.pos.x + caster.facing * 72,
        y: caster.pos.y,
        z: caster.pos.z + 36,
        facing: caster.facing,
        keigaEmpowered: caster.buffs.has(SB_BUFF.keiGa),
      });
    } else if (base === SB.moonlight) {
      this.pushFx(profile, {
        kind: 'moonlight',
        x: caster.pos.x + caster.facing * 64,
        y: caster.pos.y,
        z: caster.pos.z + 38,
        facing: caster.facing,
      });
    } else if (base === SB.ghostWhip) {
      this.pushFx(profile, {
        kind: 'ghost_whip',
        x: caster.pos.x + caster.facing * 140,
        y: caster.pos.y,
        z: caster.pos.z + 36,
        facing: caster.facing,
      });
    } else if (base === SB.kazan) {
      this.spawnCircle(caster, profile, 'kazan', SOUL_BENDER_NUMBERS.kazan.radius, SOUL_BENDER_NUMBERS.kazan.depthRatio, SOUL_BENDER_NUMBERS.kazan.durationTicks, 20);
    } else if (base === SB.bremen) {
      this.spawnCircle(caster, profile, 'bremen', SOUL_BENDER_NUMBERS.bremen.radius, SOUL_BENDER_NUMBERS.bremen.depthRatio, SOUL_BENDER_NUMBERS.bremen.durationTicks, SOUL_BENDER_NUMBERS.bremen.pulseIntervalTicks);
    } else if (base === SB.saya) {
      this.spawnCircle(caster, profile, 'saya', SOUL_BENDER_NUMBERS.saya.radius, SOUL_BENDER_NUMBERS.saya.depthRatio, SOUL_BENDER_NUMBERS.saya.durationTicks, SOUL_BENDER_NUMBERS.saya.intervalTicks, caster.facing * 70);
    } else if (base === SB.rasa) {
      this.spawnCircle(caster, profile, 'rasa', SOUL_BENDER_NUMBERS.rasa.radius, SOUL_BENDER_NUMBERS.rasa.depthRatio, SOUL_BENDER_NUMBERS.rasa.durationTicks, SOUL_BENDER_NUMBERS.rasa.intervalTicks, caster.facing * 70);
    } else if (base === SB.ghostFlash) {
      this.executeGhostFlash(caster, profile, result.def);
    } else if (base === SB.tombstone) {
      const cx = Math.max(DEFAULT_BOUNDS.minX + 60, Math.min(DEFAULT_BOUNDS.maxX - 60, caster.pos.x + caster.facing * SOUL_BENDER_NUMBERS.tombstone.centerOffset));
      profile.pulseZones.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId: SB.tombstone,
        kind: 'tombstone',
        facing: caster.facing,
        x: cx,
        y: caster.pos.y,
        radius: SOUL_BENDER_NUMBERS.tombstone.radius,
        depthRatio: SOUL_BENDER_NUMBERS.tombstone.depthRatio,
        totalPulses: SOUL_BENDER_NUMBERS.tombstone.pulses,
        intervalTicks: SOUL_BENDER_NUMBERS.tombstone.intervalTicks,
        delayTicks: 6,
        elapsedTicks: 0,
        pulsesDone: 0,
        counter: 0,
      });
    } else if (base === SB.kalla) {
      profile.kallaFinisherReady = true;
    } else if (base === SB.blache) {
      const devouredCount = profile.circles.length;
      profile.circles.length = 0;
      const bonusPct = devouredCount * SOUL_BENDER_NUMBERS.blache.perCircleBonusPct;
      const cx = Math.max(DEFAULT_BOUNDS.minX + 80, Math.min(DEFAULT_BOUNDS.maxX - 80, caster.pos.x + caster.facing * 120));
      profile.pulseZones.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId: SB.blache,
        kind: 'blache_swamp',
        facing: caster.facing,
        x: cx,
        y: caster.pos.y,
        radius: SOUL_BENDER_NUMBERS.blache.swampRadius,
        depthRatio: SOUL_BENDER_NUMBERS.blache.depthRatio,
        totalPulses: SOUL_BENDER_NUMBERS.blache.swampPulses,
        intervalTicks: SOUL_BENDER_NUMBERS.blache.swampPulseInterval,
        delayTicks: 8,
        blacheBonusPct: bonusPct,
        elapsedTicks: 0,
        pulsesDone: 0,
        counter: 0,
      });
      this.pushFx(profile, {
        kind: 'blache_open',
        x: cx,
        y: caster.pos.y,
        z: 0,
        facing: caster.facing,
        radius: SOUL_BENDER_NUMBERS.blache.swampRadius,
      });
    } else if (base === SB.zig) {
      const cx = Math.max(DEFAULT_BOUNDS.minX + 80, Math.min(DEFAULT_BOUNDS.maxX - 80, caster.pos.x + caster.facing * 90));
      profile.pulseZones.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId: SB.zig,
        kind: 'zig_roar',
        facing: caster.facing,
        x: cx,
        y: caster.pos.y,
        radius: SOUL_BENDER_NUMBERS.zig.radius,
        depthRatio: SOUL_BENDER_NUMBERS.zig.depthRatio,
        totalPulses: SOUL_BENDER_NUMBERS.zig.pulses,
        intervalTicks: SOUL_BENDER_NUMBERS.zig.pulseIntervalTicks,
        delayTicks: 12,
        elapsedTicks: 0,
        pulsesDone: 0,
        counter: 0,
      });
      this.pushFx(profile, {
        kind: 'zig_summon',
        x: cx,
        y: caster.pos.y,
        z: 0,
        facing: caster.facing,
        radius: SOUL_BENDER_NUMBERS.zig.radius,
      });
    }

    return result;
  }

  private spawnCircle(
    caster: CombatEntity,
    profile: SoulBenderProfile,
    kind: SoulBenderCircleKind,
    radius: number,
    depthRatio: number,
    durationTicks: number,
    intervalTicks: number,
    offsetX = 0,
  ): void {
    const x = Math.max(DEFAULT_BOUNDS.minX + 40, Math.min(DEFAULT_BOUNDS.maxX - 40, caster.pos.x + offsetX));
    // 同类型鬼阵替换旧阵，保持场上整洁
    profile.circles = profile.circles.filter((c) => c.kind !== kind);
    profile.circles.push({
      id: this.seq++,
      ownerId: caster.id,
      kind,
      x,
      y: caster.pos.y,
      radius,
      depthRatio,
      remainingTicks: durationTicks,
      totalTicks: durationTicks,
      intervalTicks,
      counter: intervalTicks, // 落地首帧立即触发一次光环判定
      pulsesDone: 0,
    });
    this.pushFx(profile, {
      kind: 'circle_spawn',
      circleKind: kind,
      x,
      y: caster.pos.y,
      z: 0,
      facing: caster.facing,
      radius,
    });
  }

  private executeGhostFlash(caster: CombatEntity, profile: SoulBenderProfile, def: SkillDef): void {
    const startX = caster.pos.x;
    const endX = Math.max(DEFAULT_BOUNDS.minX + 24, Math.min(DEFAULT_BOUNDS.maxX - 24, startX + caster.facing * SOUL_BENDER_NUMBERS.ghostFlash.dashDistance));
    const minX = Math.min(startX, endX) - 36;
    const maxX = Math.max(startX, endX) + 56;
    const halfDepth = SOUL_BENDER_NUMBERS.ghostFlash.depth * 0.5;
    const caughtIds: number[] = [];

    for (const target of this.entities) {
      if (target.team === caster.team || !isAlive(target)) continue;
      if (target.pos.x >= minX && target.pos.x <= maxX && Math.abs(target.pos.y - caster.pos.y) <= halfDepth) {
        target.hitstunTicks = Math.max(target.hitstunTicks, SOUL_BENDER_NUMBERS.ghostFlash.holdTicks);
        setState(target, 'hit');
        caughtIds.push(target.id);
      }
    }

    caster.pos.x = endX;
    this.pushFx(profile, {
      kind: 'ghost_flash',
      x: (startX + endX) * 0.5,
      y: caster.pos.y,
      z: caster.pos.z + 36,
      facing: caster.facing,
      reach: Math.abs(endX - startX) + 80,
    });

    profile.pulseZones.push({
      id: this.seq++,
      ownerId: caster.id,
      skillId: def.id,
      kind: 'ghost_flash_detonate',
      facing: caster.facing,
      x: (startX + endX) * 0.5,
      y: caster.pos.y,
      radius: SOUL_BENDER_NUMBERS.ghostFlash.reach * 0.55,
      depthRatio: 0.45,
      totalPulses: 1,
      intervalTicks: 1,
      delayTicks: SOUL_BENDER_NUMBERS.ghostFlash.detonateDelayTicks,
      elapsedTicks: 0,
      pulsesDone: 0,
      counter: 0,
      targetIds: caughtIds,
    });
  }

  private spawnKallaWave(caster: CombatEntity, profile: SoulBenderProfile): void {
    profile.kallaWaves.push({
      id: this.seq++,
      ownerId: caster.id,
      facing: caster.facing,
      x: caster.pos.x + caster.facing * 42,
      y: caster.pos.y,
      z: caster.pos.z + 34,
      vx: caster.facing * 12,
      remainingTicks: Math.ceil(SOUL_BENDER_NUMBERS.kalla.waveRange / 12),
      hitTargets: new Set(),
    });
    this.pushFx(profile, {
      kind: 'kalla_wave',
      x: caster.pos.x + caster.facing * 42,
      y: caster.pos.y,
      z: caster.pos.z + 34,
      facing: caster.facing,
    });
  }

  private triggerKallaFinisher(caster: CombatEntity, profile: SoulBenderProfile): void {
    profile.kallaFinisherReady = false;
    const def = this.skills.get(SB.kalla);
    if (!def?.hit) return;
    const mods = this.modsOf(SB.kalla);
    const reach = SOUL_BENDER_NUMBERS.kalla.finisherReach;
    const halfD = SOUL_BENDER_NUMBERS.kalla.finisherDepth * 0.5;
    const minX = caster.facing === 1 ? caster.pos.x - 20 : caster.pos.x - reach;
    const maxX = caster.facing === 1 ? caster.pos.x + reach : caster.pos.x + 20;

    for (const target of this.entities) {
      if (target.team === caster.team || !isAlive(target)) continue;
      if (target.pos.x >= minX && target.pos.x <= maxX && Math.abs(target.pos.y - caster.pos.y) <= halfD) {
        this.applyHit(caster, target, def.hit, def, mods, 0, 0, caster.facing);
      }
    }
    this.pushFx(profile, {
      kind: 'kalla_finisher',
      x: caster.pos.x + caster.facing * 110,
      y: caster.pos.y,
      z: caster.pos.z + 40,
      facing: caster.facing,
    });
  }

  override step(dt: number, held?: ReadonlySet<Action>): void {
    super.step(dt, held);
    this.tickTripleCombos();
    for (const entity of this.entities) {
      if (!isAlive(entity)) continue;
      const profile = this.profiles.get(entity);
      if (!profile) continue;
      this.tickFearAura(entity);
      this.tickCircles(entity, profile);
      this.tickPulseZones(entity, profile);
      this.tickKallaWaves(entity, profile);
    }
  }

  private tickTripleCombos(): void {
    for (const [id, st] of [...this.tripleCombos]) {
      const caster = this.get(id);
      if (!caster || !isAlive(caster)) {
        this.tripleCombos.delete(id);
        continue;
      }
      if (st.stage >= st.maxStages) {
        this.tripleCombos.delete(id);
        continue;
      }
      const cur = this.casts.get(id);
      if (!cur || soulBenderBaseSkillId(cur.skillId) !== SB.triple) {
        st.windowTicks++;
        if (st.windowTicks >= SB_TRIPLE_CHAIN_WINDOW_TICKS) {
          caster.skills?.startCooldown(st.skillId, st.cooldownTicks);
          this.tripleCombos.delete(id);
        }
      }
    }
  }

  private tickFearAura(caster: CombatEntity): void {
    const r = SOUL_BENDER_NUMBERS.fear.radius;
    for (const target of this.entities) {
      if (target.team === caster.team || !isAlive(target)) continue;
      if (inEllipse(target.pos.x, target.pos.y, caster.pos.x, caster.pos.y, r, 0.55)) {
        this.applyBuff(target, caster, SB_BUFF.fear);
      }
    }
  }

  private tickCircles(caster: CombatEntity, profile: SoulBenderProfile): void {
    const sayaDef = this.skills.get(SB.saya);
    const rasaDef = this.skills.get(SB.rasa);
    const kept: typeof profile.circles = [];

    for (const c of profile.circles) {
      c.remainingTicks--;
      if (c.remainingTicks < 0) continue;
      c.counter++;
      if (c.counter >= c.intervalTicks) {
        c.counter = 0;
        c.pulsesDone++;
        if (c.kind === 'kazan') {
          for (const ally of this.entities) {
            if (ally.team !== caster.team || !isAlive(ally)) continue;
            if (inEllipse(ally.pos.x, ally.pos.y, c.x, c.y, c.radius, c.depthRatio)) {
              this.applyBuff(ally, caster, SB_BUFF.kazan);
            }
          }
        } else if (c.kind === 'bremen') {
          for (const target of this.entities) {
            if (target.team === caster.team || !isAlive(target)) continue;
            if (inEllipse(target.pos.x, target.pos.y, c.x, c.y, c.radius, c.depthRatio)) {
              this.applyBuff(target, caster, SB_BUFF.bremen);
            }
          }
        } else if (c.kind === 'saya' && sayaDef?.hit) {
          const mods = this.modsOf(SB.saya);
          for (const target of this.entities) {
            if (target.team === caster.team || !isAlive(target)) continue;
            if (inEllipse(target.pos.x, target.pos.y, c.x, c.y, c.radius, c.depthRatio)) {
              const freezeOk = this.rngSource.next() < SOUL_BENDER_NUMBERS.saya.freezeChance;
              const hit: HitSpec = freezeOk ? sayaDef.hit : { ...sayaDef.hit, debuffId: undefined };
              this.applyHit(caster, target, hit, sayaDef, mods, 0, c.pulsesDone, caster.facing);
            }
          }
        } else if (c.kind === 'rasa' && rasaDef?.hit) {
          const mods = this.modsOf(SB.rasa);
          for (const target of this.entities) {
            if (target.team === caster.team || !isAlive(target)) continue;
            if (inEllipse(target.pos.x, target.pos.y, c.x, c.y, c.radius, c.depthRatio)) {
              this.applyHit(caster, target, rasaDef.hit, rasaDef, mods, 0, c.pulsesDone, caster.facing);
            }
          }
        }
      }
      if (c.remainingTicks > 0) kept.push(c);
    }
    profile.circles = kept;
  }

  private tickPulseZones(caster: CombatEntity, profile: SoulBenderProfile): void {
    const kept: typeof profile.pulseZones = [];
    for (const z of profile.pulseZones) {
      z.elapsedTicks++;
      if (z.elapsedTicks < z.delayTicks) {
        kept.push(z);
        continue;
      }

      if (z.kind === 'ghost_flash_detonate') {
        const def = this.skills.get(SB.ghostFlash);
        if (def?.hit) {
          const mods = this.modsOf(SB.ghostFlash);
          const idSet = new Set(z.targetIds ?? []);
          for (const target of this.entities) {
            if (target.team === caster.team || !isAlive(target)) continue;
            if (idSet.has(target.id) || inEllipse(target.pos.x, target.pos.y, z.x, z.y, z.radius, z.depthRatio)) {
              this.applyHit(caster, target, def.hit, def, mods, 0, 0, z.facing);
            }
          }
          this.pushFx(profile, {
            kind: 'ghost_flash_detonate',
            x: z.x,
            y: z.y,
            z: 36,
            facing: z.facing,
            radius: z.radius,
          });
        }
        continue;
      }

      z.counter++;
      if (z.pulsesDone === 0 || z.counter >= z.intervalTicks) {
        z.counter = 0;
        z.pulsesDone++;

        if (z.kind === 'tombstone') {
          const def = this.skills.get(SB.tombstone);
          if (def?.hit) {
            const mods = this.modsOf(SB.tombstone);
            for (const target of this.entities) {
              if (target.team === caster.team || !isAlive(target)) continue;
              if (inEllipse(target.pos.x, target.pos.y, z.x, z.y, z.radius, z.depthRatio)) {
                this.applyHit(caster, target, def.hit, def, mods, 0, z.pulsesDone, z.facing);
              }
            }
            this.pushFx(profile, {
              kind: 'tombstone_drop',
              x: z.x + (this.rngSource.next() - 0.5) * z.radius * 0.9,
              y: z.y + (this.rngSource.next() - 0.5) * z.radius * z.depthRatio * 0.7,
              z: 0,
              facing: z.facing,
              radius: z.radius,
            });
          }
        } else if (z.kind === 'blache_swamp') {
          const def = this.skills.get(SB.blache);
          if (def) {
            const mods = this.modsOf(SB.blache);
            profile.pendingBlacheBonusPct = z.blacheBonusPct ?? 0;
            const pulseHit: HitSpec = {
              damageFlat: SOUL_BENDER_NUMBERS.blache.swampPulseFlat,
              damageType: 'fixed',
              fixedScale: 'int',
              element: 'dark',
              hitstopTicks: 1,
              hitstunTicks: 14,
              knockbackDistance: 0,
            };
            for (const target of this.entities) {
              if (target.team === caster.team || !isAlive(target)) continue;
              if (inEllipse(target.pos.x, target.pos.y, z.x, z.y, z.radius, z.depthRatio)) {
                // 深渊沼泽向心聚怪
                target.pos.x += (z.x - target.pos.x) * 0.25;
                target.pos.y += (z.y - target.pos.y) * 0.25;
                this.applyHit(caster, target, pulseHit, def, mods, 0, z.pulsesDone, z.facing);
              }
            }
            if (z.pulsesDone >= z.totalPulses && def.hit) {
              for (const target of this.entities) {
                if (target.team === caster.team || !isAlive(target)) continue;
                if (inEllipse(target.pos.x, target.pos.y, z.x, z.y, z.radius, z.depthRatio)) {
                  this.applyHit(caster, target, def.hit, def, mods, 0, z.pulsesDone + 1, z.facing);
                }
              }
              this.pushFx(profile, {
                kind: 'blache_devour',
                x: z.x,
                y: z.y,
                z: 0,
                facing: z.facing,
                radius: z.radius,
              });
            }
            profile.pendingBlacheBonusPct = 0;
          }
        } else if (z.kind === 'zig_roar') {
          const def = this.skills.get(SB.zig);
          if (def) {
            const mods = this.modsOf(SB.zig);
            const pulseHit: HitSpec = {
              damageFlat: SOUL_BENDER_NUMBERS.zig.pulseFlat,
              damageType: 'fixed',
              fixedScale: 'int',
              element: 'dark',
              hitstopTicks: 2,
              hitstunTicks: 18,
              knockbackDistance: 4,
            };
            for (const target of this.entities) {
              if (target.team === caster.team || !isAlive(target)) continue;
              if (inEllipse(target.pos.x, target.pos.y, z.x, z.y, z.radius, z.depthRatio)) {
                this.applyHit(caster, target, pulseHit, def, mods, 0, z.pulsesDone, z.facing);
              }
            }
            this.pushFx(profile, {
              kind: 'zig_pulse',
              x: z.x,
              y: z.y,
              z: 0,
              facing: z.facing,
              radius: z.radius,
            });
            if (z.pulsesDone >= z.totalPulses && def.hit) {
              for (const target of this.entities) {
                if (target.team === caster.team || !isAlive(target)) continue;
                if (inEllipse(target.pos.x, target.pos.y, z.x, z.y, z.radius, z.depthRatio)) {
                  this.applyHit(caster, target, def.hit, def, mods, 0, z.pulsesDone + 1, z.facing);
                }
              }
              this.pushFx(profile, {
                kind: 'zig_scream',
                x: z.x,
                y: z.y,
                z: 0,
                facing: z.facing,
                radius: z.radius,
              });
            }
          }
        }
      }

      if (z.pulsesDone < z.totalPulses) kept.push(z);
    }
    profile.pulseZones = kept;
  }

  private tickKallaWaves(caster: CombatEntity, profile: SoulBenderProfile): void {
    const def = this.skills.get(SB.kalla);
    if (!def) return;
    const mods = this.modsOf(SB.kalla);
    const waveHit: HitSpec = {
      damageFlat: SOUL_BENDER_NUMBERS.kalla.waveFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'dark',
      hitstopTicks: 1,
      hitstunTicks: 12,
      knockbackDistance: 10,
      debuffId: SB_BUFF.blackFlame,
    };

    const kept: typeof profile.kallaWaves = [];
    for (const w of profile.kallaWaves) {
      w.x += w.vx;
      w.remainingTicks--;
      for (const target of this.entities) {
        if (target.team === caster.team || !isAlive(target) || w.hitTargets.has(target.id)) continue;
        if (Math.abs(target.pos.x - w.x) <= 44 && Math.abs(target.pos.y - w.y) <= SOUL_BENDER_NUMBERS.kalla.waveDepth * 0.5) {
          w.hitTargets.add(target.id);
          this.applyHit(caster, target, waveHit, def, mods, 0, 0, w.facing);
        }
      }
      if (w.remainingTicks > 0) kept.push(w);
    }
    profile.kallaWaves = kept;
  }
}

export function createSoulBenderWorld(options: SoulBenderWorldOptions): SoulBenderCombatWorld {
  return new SoulBenderCombatWorld(options);
}
