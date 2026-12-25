/**
 * GhostbladeCombatWorld · 剑影（夜刀神 → 夜见罗刹）战斗世界（纯规则层，继承 CombatWorld）。
 *
 * 核心职责：
 * 1. 进图常驻（persistentBuffs 默认 true）：双魂共鸣（gb_shuanghun）；
 * 2. 鬼步（gb_guibu）：高速瞬步位移斩，施放后赋予 2.5s 鬼步状态，且在起手后可立即取消接任何技能；
 * 3. 幻鬼独立脱手（幻鬼：连斩 / 幻鬼：回天 / 幻鬼：大回天）：在前方召唤独立幻鬼持续斩击/聚怪，本体零僵直；
 * 4. 共鸣瞬移联动（共鸣：离魂一闪 / 共鸣：聚渊）：瞬移至场上活跃幻鬼处并与之同步夹击（无幻鬼时在前方现身联动）；
 * 5. 魂破斩 / 冥灵断魂斩 / 一觉「鬼神：魂灭闪」 / 二觉「幽冥：裂魂乱舞」：按精准时间表同步触发多段判定与视觉脉冲。
 */

import { DEFAULT_BOUNDS } from '../../core/body';
import type { BuffDef } from '../../core/buffs';
import { isAlive, type CombatEntity, type EntitySpawn } from '../../core/entity';
import type { ResolvedTuning } from '../../tuning';
import { CombatWorld, type CastAttempt, type CombatWorldOptions, type HitOutcome } from '../../combat/combat';
import type { DamageFunction } from '../../combat/damage';
import { NO_MODIFIERS, type HitSpec, type SkillDef, type SkillModifiers } from '../../combat/skills';
import type { Box3 } from '../../hitbox';
import { GB, GB_BUFF, GHOSTBLADE_BUFFS, GHOSTBLADE_NUMBERS } from '../../../data/characters/ghostblade';
import { createGhostbladeDamage } from './damage';
import {
  createGhostbladeProfile,
  isGhostbladePhantomSkill,
  isGhostbladeResonanceSkill,
  type GhostbladeFxEvent,
  type GhostbladePhantom,
  type GhostbladeProfile,
  type GhostbladeZone,
} from './profile';

export interface GhostbladeWorldOptions extends CombatWorldOptions {
  fallbackDamage?: DamageFunction;
  /** 进图是否自动开启双魂共鸣 Buff；缺省 true（基准定标测试可传 false） */
  persistentBuffs?: boolean;
}

const CUSTOM_ZONE_SKILLS: ReadonlySet<string> = new Set([
  GB.hunpo,
  GB.huanguiLianzhan,
  GB.huanguiHuitian,
  GB.huanguiDahuitian,
  GB.gongmingLihun,
  GB.gongmingJuyuan,
  GB.mingling,
  GB.yadaoshen,
  GB.liehun,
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
  for (const def of GHOSTBLADE_BUFFS) merged.set(def.id, def);
  return merged;
}

type GhostbladeFxPayload = GhostbladeFxEvent extends infer E ? (E extends GhostbladeFxEvent ? Omit<E, 'seq'> : never) : never;

export class GhostbladeCombatWorld extends CombatWorld {
  private readonly profiles: WeakMap<CombatEntity, GhostbladeProfile>;
  readonly persistentBuffsEnabled: boolean;
  private seq = 1;

  constructor(options: GhostbladeWorldOptions) {
    const profiles = new WeakMap<CombatEntity, GhostbladeProfile>();
    const buffs = mergeBuffRegistry(options.buffs);
    super({ ...options, buffs, damage: options.damage ?? createGhostbladeDamage(profiles, options.fallbackDamage) });
    this.profiles = profiles;
    this.persistentBuffsEnabled = options.persistentBuffs ?? true;
  }

  profileOf(entityId: number): GhostbladeProfile | undefined {
    const e = this.get(entityId);
    return e ? this.profiles.get(e) : undefined;
  }

  phantomsOf(entityId: number): readonly GhostbladePhantom[] {
    return this.profileOf(entityId)?.activePhantoms ?? [];
  }

  zonesOf(entityId: number): readonly GhostbladeZone[] {
    return this.profileOf(entityId)?.zones ?? [];
  }

  fxEventsOf(entityId: number): readonly GhostbladeFxEvent[] {
    return this.profileOf(entityId)?.fxEvents ?? [];
  }

  override spawn(spec: EntitySpawn): CombatEntity {
    const entity = super.spawn(spec);
    if (spec.kind === 'player') {
      this.profiles.set(entity, createGhostbladeProfile());
      if (this.persistentBuffsEnabled) {
        this.applyPersistentBuffs(entity);
      }
    }
    return entity;
  }

  private applyPersistentBuffs(entity: CombatEntity): void {
    const shuanghun = this.buffs.get(GB_BUFF.shuanghun);
    if (shuanghun && !entity.buffs.has(GB_BUFF.shuanghun)) {
      entity.buffs.add(shuanghun, entity.id, { permanent: true });
    }
  }

  private pushFx(profile: GhostbladeProfile, event: GhostbladeFxPayload): void {
    profile.fxEvents.push({ ...event, seq: this.seq++ } as GhostbladeFxEvent);
    if (profile.fxEvents.length > 64) {
      profile.fxEvents.splice(0, profile.fxEvents.length - 64);
    }
  }

  private clampX(x: number): number {
    return Math.max(DEFAULT_BOUNDS.minX + 24, Math.min(DEFAULT_BOUNDS.maxX - 24, x));
  }

  private clampY(y: number): number {
    return Math.max(DEFAULT_BOUNDS.minY + 12, Math.min(DEFAULT_BOUNDS.maxY - 12, y));
  }

  override tryCastSkillId(casterId: number, skillId: string): CastAttempt {
    const caster = this.get(casterId);
    const profile = caster ? this.profiles.get(caster) : undefined;
    if (!caster || !profile) return super.tryCastSkillId(casterId, skillId);

    // 鬼步刚起手即可直接取消接任意剑术/共鸣技能
    const curCast = this.casts.get(casterId);
    if (curCast && curCast.skillId === GB.guibu && curCast.frame >= 2 && skillId !== GB.guibu) {
      this.casts.delete(casterId);
      caster.state = 'idle';
      caster.vel.x = 0;
    }

    const xBefore = caster.pos.x;
    const yBefore = caster.pos.y;
    const attempt = super.tryCastSkillId(casterId, skillId);
    if ('rejected' in attempt) return attempt;

    if (skillId === GB.guibu) {
      this.pushFx(profile, {
        kind: 'guibu_dash',
        ownerId: casterId,
        x0: xBefore,
        y0: yBefore,
        x1: this.clampX(xBefore + caster.facing * GHOSTBLADE_NUMBERS.guibu.distance),
        y1: yBefore,
        facing: caster.facing,
      });
    } else if (isGhostbladePhantomSkill(skillId)) {
      this.spawnPhantom(caster, profile, skillId);
    } else if (isGhostbladeResonanceSkill(skillId)) {
      this.triggerResonance(caster, profile, skillId, xBefore, yBefore);
    } else if (CUSTOM_ZONE_SKILLS.has(skillId)) {
      this.spawnZone(caster, profile, skillId);
    } else {
      this.pushFx(profile, {
        kind: 'skill_cast',
        ownerId: casterId,
        skillId,
        x: caster.pos.x,
        y: caster.pos.y,
        facing: caster.facing,
      });
    }

    return attempt;
  }

  private spawnPhantom(caster: CombatEntity, profile: GhostbladeProfile, skillId: string): void {
    const num = GHOSTBLADE_NUMBERS;
    let offset = 150;
    let reach = 190;
    let depth = 120;
    let radius = 0;
    let depthRatio = 0.7;
    let isWhirl = false;
    let pullPerTick = 0;
    let durationTicks = 46;
    let scheduleTicks: readonly number[] = [6, 16, 26, 36];

    if (skillId === GB.huanguiLianzhan) {
      offset = num.huanguiLianzhan.spawnOffset;
      reach = num.huanguiLianzhan.reach;
      depth = num.huanguiLianzhan.depth;
      durationTicks = num.huanguiLianzhan.durationTicks;
      scheduleTicks = num.huanguiLianzhan.scheduleTicks;
    } else if (skillId === GB.huanguiHuitian) {
      offset = num.huanguiHuitian.spawnOffset;
      radius = num.huanguiHuitian.radius;
      depthRatio = num.huanguiHuitian.depthRatio;
      isWhirl = true;
      pullPerTick = num.huanguiHuitian.pullPerTick;
      durationTicks = num.huanguiHuitian.durationTicks;
      scheduleTicks = num.huanguiHuitian.scheduleTicks;
    } else if (skillId === GB.huanguiDahuitian) {
      offset = num.huanguiDahuitian.spawnOffset;
      radius = num.huanguiDahuitian.radius;
      depthRatio = num.huanguiDahuitian.depthRatio;
      isWhirl = true;
      pullPerTick = num.huanguiDahuitian.pullPerTick;
      durationTicks = num.huanguiDahuitian.durationTicks;
      scheduleTicks = num.huanguiDahuitian.scheduleTicks;
    }

    const px = this.clampX(caster.pos.x + caster.facing * offset);
    const py = this.clampY(caster.pos.y);

    profile.activePhantoms.push({
      id: this.seq++,
      ownerId: caster.id,
      skillId,
      facing: caster.facing,
      x: px,
      y: py,
      reach,
      depth,
      radius,
      depthRatio,
      isWhirl,
      pullPerTick,
      durationTicks,
      scheduleTicks,
      elapsedTicks: 0,
      pulsesDone: 0,
    });
    profile.lastPhantomPos = { x: px, y: py, facing: caster.facing };
    this.pushFx(profile, {
      kind: 'phantom_spawn',
      ownerId: caster.id,
      skillId,
      x: px,
      y: py,
      facing: caster.facing,
    });
  }

  private triggerResonance(
    caster: CombatEntity,
    profile: GhostbladeProfile,
    skillId: string,
    fromX: number,
    fromY: number,
  ): void {
    const active = profile.activePhantoms[profile.activePhantoms.length - 1];
    const hadPhantom = Boolean(active);
    const fallbackOffset =
      skillId === GB.gongmingLihun
        ? GHOSTBLADE_NUMBERS.gongmingLihun.fallbackOffset
        : GHOSTBLADE_NUMBERS.gongmingJuyuan.fallbackOffset;
    const toX = active ? active.x : this.clampX(fromX + caster.facing * fallbackOffset);
    const toY = active ? active.y : fromY;

    // 瞬移本体至幻鬼位置
    caster.pos.x = toX;
    caster.pos.y = toY;
    caster.vel.x = 0;
    caster.vel.y = 0;

    this.pushFx(profile, {
      kind: 'resonance_teleport',
      ownerId: caster.id,
      skillId,
      fromX,
      fromY,
      toX,
      toY,
      facing: caster.facing,
      hadPhantom,
    });

    this.spawnZone(caster, profile, skillId, toX, toY);
  }

  private spawnZone(
    caster: CombatEntity,
    profile: GhostbladeProfile,
    skillId: string,
    overrideX?: number,
    overrideY?: number,
  ): void {
    const num = GHOSTBLADE_NUMBERS;
    let originX = overrideX ?? caster.pos.x;
    let originY = overrideY ?? caster.pos.y;
    let reach = 260;
    let depth = 130;
    let radius = 0;
    let depthRatio = 0.7;
    let centered = false;
    let pullPerTick = 0;
    let durationTicks = 30;
    let scheduleTicks: readonly number[] = [6];

    if (skillId === GB.hunpo) {
      reach = num.hunpo.reach;
      depth = num.hunpo.depth;
      durationTicks = num.hunpo.totalTicks;
      scheduleTicks = num.hunpo.scheduleTicks;
    } else if (skillId === GB.gongmingLihun) {
      centered = true;
      reach = num.gongmingLihun.reach;
      depth = num.gongmingLihun.depth;
      durationTicks = num.gongmingLihun.totalTicks;
      scheduleTicks = num.gongmingLihun.scheduleTicks;
    } else if (skillId === GB.gongmingJuyuan) {
      centered = true;
      radius = num.gongmingJuyuan.radius;
      depthRatio = num.gongmingJuyuan.depthRatio;
      pullPerTick = num.gongmingJuyuan.pullPerTick;
      durationTicks = num.gongmingJuyuan.totalTicks;
      scheduleTicks = num.gongmingJuyuan.scheduleTicks;
    } else if (skillId === GB.mingling) {
      caster.pos.x = this.clampX(caster.pos.x + caster.facing * num.mingling.dashDistance);
      originX = caster.pos.x;
      centered = true;
      reach = num.mingling.reach;
      depth = num.mingling.depth;
      durationTicks = num.mingling.totalTicks;
      scheduleTicks = num.mingling.scheduleTicks;
    } else if (skillId === GB.yadaoshen) {
      centered = true;
      radius = num.yadaoshen.radius;
      depthRatio = num.yadaoshen.depthRatio;
      durationTicks = num.yadaoshen.totalTicks;
      scheduleTicks = num.yadaoshen.scheduleTicks;
    } else if (skillId === GB.liehun) {
      centered = true;
      radius = num.liehun.radius;
      depthRatio = num.liehun.depthRatio;
      durationTicks = num.liehun.totalTicks;
      scheduleTicks = num.liehun.scheduleTicks;
    }

    profile.zones.push({
      id: this.seq++,
      ownerId: caster.id,
      skillId,
      facing: caster.facing,
      originX,
      originY,
      reach,
      depth,
      radius,
      depthRatio,
      centered,
      pullPerTick,
      durationTicks,
      scheduleTicks,
      elapsedTicks: 0,
      pulsesDone: 0,
    });

    this.pushFx(profile, {
      kind: 'skill_cast',
      ownerId: caster.id,
      skillId,
      x: originX,
      y: originY,
      facing: caster.facing,
    });
  }

  override attackBoxOf(caster: CombatEntity, skill: SkillDef, mods?: SkillModifiers): Box3 | undefined {
    if (CUSTOM_ZONE_SKILLS.has(skill.id)) return undefined;
    return super.attackBoxOf(caster, skill, mods);
  }

  override step(dt: number, held?: ReadonlySet<'attack' | 'skill1' | 'skill2' | 'skill3' | 'skill4' | 'skill5' | 'jump'>): void {
    super.step(dt, held);
    if (this.hitStopTicks > 0) return;

    for (const entity of this.entities) {
      if (entity.kind !== 'player' || !isAlive(entity)) continue;
      const profile = this.profiles.get(entity);
      if (!profile) continue;
      if (this.persistentBuffsEnabled) {
        this.applyPersistentBuffs(entity);
      }
      this.stepPhantoms(entity, profile);
      this.stepZones(entity, profile);
    }
  }

  private stepPhantoms(owner: CombatEntity, profile: GhostbladeProfile): void {
    const alive: GhostbladePhantom[] = [];
    for (const ph of profile.activePhantoms) {
      ph.elapsedTicks += 1;
      if (ph.pullPerTick > 0) {
        this.pullEnemiesToward(owner, ph.x, ph.y, ph.radius, ph.depthRatio, ph.pullPerTick);
      }
      while (ph.pulsesDone < ph.scheduleTicks.length && ph.elapsedTicks >= ph.scheduleTicks[ph.pulsesDone]!) {
        const pulseIdx = ph.pulsesDone;
        ph.pulsesDone += 1;
        this.applyPhantomPulse(owner, ph, pulseIdx);
        this.pushFx(profile, {
          kind: 'zone_pulse',
          ownerId: owner.id,
          skillId: ph.skillId,
          x: ph.x,
          y: ph.y,
          facing: ph.facing,
          pulseIndex: pulseIdx,
          totalPulses: ph.scheduleTicks.length,
        });
      }
      if (ph.elapsedTicks < ph.durationTicks) {
        alive.push(ph);
      }
    }
    profile.activePhantoms = alive;
  }

  private stepZones(owner: CombatEntity, profile: GhostbladeProfile): void {
    const alive: GhostbladeZone[] = [];
    for (const z of profile.zones) {
      z.elapsedTicks += 1;
      if (z.pullPerTick > 0 && z.radius > 0) {
        this.pullEnemiesToward(owner, z.originX, z.originY, z.radius, z.depthRatio, z.pullPerTick);
      }
      while (z.pulsesDone < z.scheduleTicks.length && z.elapsedTicks >= z.scheduleTicks[z.pulsesDone]!) {
        const pulseIdx = z.pulsesDone;
        z.pulsesDone += 1;
        this.applyZonePulse(owner, z, pulseIdx);
        this.pushFx(profile, {
          kind: 'zone_pulse',
          ownerId: owner.id,
          skillId: z.skillId,
          x: z.originX,
          y: z.originY,
          facing: z.facing,
          pulseIndex: pulseIdx,
          totalPulses: z.scheduleTicks.length,
        });
      }
      if (z.elapsedTicks < z.durationTicks) {
        alive.push(z);
      }
    }
    profile.zones = alive;
  }

  private pullEnemiesToward(
    owner: CombatEntity,
    cx: number,
    cy: number,
    radius: number,
    depthRatio: number,
    stepPx: number,
  ): void {
    for (const target of this.entities) {
      if (target.team === owner.team || !isAlive(target) || target.invulnerableTicks > 0) continue;
      const dx = cx - target.pos.x;
      const dy = (cy - target.pos.y) / Math.max(0.25, depthRatio);
      const dist = Math.hypot(dx, dy);
      if (dist <= radius * 1.15 && dist > 18) {
        const pull = Math.min(stepPx, dist - 18);
        target.pos.x = this.clampX(target.pos.x + (dx / dist) * pull);
        target.pos.y = this.clampY(target.pos.y + ((cy - target.pos.y) / dist) * pull * depthRatio);
      }
    }
  }

  private hitSpecForPulse(skill: SkillDef, pulseIndex: number, totalPulses: number): HitSpec {
    const base = skill.hit;
    if (!base) {
      return { damagePercent: 1, damageType: 'physical', element: 'dark', hitstunTicks: 16 };
    }
    const num = GHOSTBLADE_NUMBERS;
    const isLast = pulseIndex === totalPulses - 1;
    let pct = base.damagePercent ?? 1;
    if (skill.id === GB.hunpo) {
      pct = pulseIndex === 0 ? num.hunpo.hit1Pct : pulseIndex === 1 ? num.hunpo.hit2Pct : num.hunpo.hit3Pct;
    } else if (skill.id === GB.huanguiDahuitian) {
      pct = isLast ? num.huanguiDahuitian.finishPct : num.huanguiDahuitian.slashPct;
    } else if (skill.id === GB.gongmingLihun) {
      pct = pulseIndex === 0 ? num.gongmingLihun.hit1Pct : num.gongmingLihun.hit2Pct;
    } else if (skill.id === GB.gongmingJuyuan) {
      pct = isLast ? num.gongmingJuyuan.finishPct : num.gongmingJuyuan.tickPct;
    } else if (skill.id === GB.mingling) {
      pct = isLast ? num.mingling.finishPct : num.mingling.slashPct;
    } else if (skill.id === GB.yadaoshen) {
      pct = isLast ? num.yadaoshen.finishPct : num.yadaoshen.slashPct;
    } else if (skill.id === GB.liehun) {
      pct = isLast ? num.liehun.finishPct : num.liehun.slashPct;
    }
    return {
      ...base,
      damagePercent: pct,
      launchHeight: isLast ? base.launchHeight : undefined,
      knockdownTicks: isLast ? base.knockdownTicks : undefined,
      knockbackDistance: isLast ? base.knockbackDistance : 4,
    };
  }

  private applyPhantomPulse(owner: CombatEntity, ph: GhostbladePhantom, pulseIndex: number): void {
    const skill = this.skills.get(ph.skillId);
    if (!skill) return;
    const spec = this.hitSpecForPulse(skill, pulseIndex, ph.scheduleTicks.length);
    for (const target of this.entities) {
      if (target.team === owner.team || !isAlive(target) || target.invulnerableTicks > 0) continue;
      if (ph.isWhirl && ph.radius > 0) {
        const dx = target.pos.x - ph.x;
        const dy = (target.pos.y - ph.y) / Math.max(0.25, ph.depthRatio);
        if (Math.hypot(dx, dy) > ph.radius + target.body.hw) continue;
      } else {
        const halfReach = ph.reach * 0.5;
        if (Math.abs(target.pos.x - ph.x) > halfReach + target.body.hw) continue;
        if (Math.abs(target.pos.y - ph.y) > ph.depth * 0.5 + target.body.hd) continue;
      }
      this.resolveCustomHit(owner, target, skill, spec, pulseIndex);
    }
  }

  private applyZonePulse(owner: CombatEntity, z: GhostbladeZone, pulseIndex: number): void {
    const skill = this.skills.get(z.skillId);
    if (!skill) return;
    const spec = this.hitSpecForPulse(skill, pulseIndex, z.scheduleTicks.length);
    for (const target of this.entities) {
      if (target.team === owner.team || !isAlive(target) || target.invulnerableTicks > 0) continue;
      if (z.radius > 0) {
        const dx = target.pos.x - z.originX;
        const dy = (target.pos.y - z.originY) / Math.max(0.25, z.depthRatio);
        if (Math.hypot(dx, dy) > z.radius + target.body.hw) continue;
      } else if (z.centered) {
        if (Math.abs(target.pos.x - z.originX) > z.reach * 0.5 + target.body.hw) continue;
        if (Math.abs(target.pos.y - z.originY) > z.depth * 0.5 + target.body.hd) continue;
      } else {
        const x0 = z.facing > 0 ? z.originX - 24 : z.originX - z.reach;
        const x1 = z.facing > 0 ? z.originX + z.reach : z.originX + 24;
        if (target.pos.x + target.body.hw < x0 || target.pos.x - target.body.hw > x1) continue;
        if (Math.abs(target.pos.y - z.originY) > z.depth * 0.5 + target.body.hd) continue;
      }
      this.resolveCustomHit(owner, target, skill, spec, pulseIndex);
    }
  }

  private resolveCustomHit(
    owner: CombatEntity,
    target: CombatEntity,
    skill: SkillDef,
    spec: HitSpec,
    hitIndex: number,
  ): HitOutcome {
    return this.applyHit(owner, target, spec, skill, NO_MODIFIERS, 0, hitIndex);
  }
}

export function createGhostbladeWorld(options: GhostbladeWorldOptions): GhostbladeCombatWorld {
  return new GhostbladeCombatWorld(options);
}

export function tuneGhostbladeTuning(_tuning: ResolvedTuning): void {
  // 预留调参钩子
}
