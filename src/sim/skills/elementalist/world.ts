/**
 * ElementalistCombatWorld · 元素师（元素圣灵）战斗世界（纯规则层，继承 CombatWorld）。
 *
 * 核心职责：
 * 1. 进图常驻（persistentBuffs 默认 true）：元素点燃姿态 + 魔法秀 + 魔法护盾；
 * 2. 元素点燃四符文循环：施放火/冰/光/暗技能点亮对应符文（+55 INT / +3% 技攻），四印全亮额外 +12% 四元素共振；
 * 3. 魔法秀：施放速度 +28%、全技能冷却时间缩短 20%；
 * 4. 四系蓄力小技能：杰克爆弹(火爆裂)、冰霜雪人(滑行多段冰冻)、暗影夜猫(高速穿透)、光电鳗(3 枚扇形追踪电球)；
 * 5. 中高阶爆发：烈焰冲击、雷旋、杰克降临、极冰盛宴、湮灭黑洞（强力引力聚怪吸附 + 末段虚空引爆）；
 * 6. 觉醒：一觉「陨星幻灭」（6 颗四系陨星暴雨 + 终结巨型陨星）、二觉「第六元素」（四系聚能大阵 + 全屏奇点核爆）。
 */

import { DEFAULT_BOUNDS } from '../../core/body';
import type { BuffDef } from '../../core/buffs';
import { canCancelAt } from '../../core/frame-data';
import { isAlive, type CombatEntity, type EntitySpawn } from '../../core/entity';
import { setState } from '../../core/state-machine';
import type { Action } from '../../input';
import { CombatWorld, GETUP_INVULN_TICKS, type CastAttempt, type CombatWorldOptions, type HitOutcome } from '../../combat/combat';
import type { DamageFunction } from '../../combat/damage';
import { COMMAND_SLOT, NO_MODIFIERS, type HitSpec, type SkillDef, type SkillModifiers } from '../../combat/skills';
import type { Box3 } from '../../hitbox';
import {
  EL,
  EL_BUFF,
  ELEMENTALIST_BUFFS,
  ELEMENTALIST_NUMBERS,
  RUNE_BUFF_BY_ELEMENT,
} from '../../../data/characters/elementalist';
import { createElementalistDamage } from './damage';
import {
  createElementalistProfile,
  elementalistBaseSkillId,
  elementalistCooldownScaleOf,
  SKILL_ELEMENT_MAP,
  type ElementalistFxEvent,
  type ElementalistProfile,
  type ElementalistProjectile,
  type ElementalistZone,
} from './profile';

export interface ElementalistWorldOptions extends CombatWorldOptions {
  fallbackDamage?: DamageFunction;
  /** 进图是否自动开启元素点燃 / 魔法秀 / 魔法护盾；缺省 true（基准定标测试可传 false） */
  persistentBuffs?: boolean;
}

/** 自定义投射物技能（不走基类默认投射物/近战框） */
const CUSTOM_PROJECTILE_SKILLS: ReadonlySet<string> = new Set([
  EL.jackOLantern,
  EL.frostyHead,
  EL.pluto,
  EL.sunBurst,
]);

/** 自定义区域结算技能（不走基类默认近战框） */
const CUSTOM_ZONE_SKILLS: ReadonlySet<string> = new Set([
  EL.flameStrike,
  EL.thunderVortex,
  EL.halloweenBuster,
  EL.arcticFeast,
  EL.blackHole,
  EL.astralStorm,
  EL.sixthElement,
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
  for (const def of ELEMENTALIST_BUFFS) merged.set(def.id, def);
  return merged;
}

export class ElementalistCombatWorld extends CombatWorld {
  private readonly profiles: WeakMap<CombatEntity, ElementalistProfile>;
  readonly persistentBuffsEnabled: boolean;
  private seq = 1;

  constructor(options: ElementalistWorldOptions) {
    const profiles = new WeakMap<CombatEntity, ElementalistProfile>();
    const buffs = mergeBuffRegistry(options.buffs);
    super({ ...options, buffs, damage: options.damage ?? createElementalistDamage(profiles, options.fallbackDamage) });
    this.profiles = profiles;
    this.persistentBuffsEnabled = options.persistentBuffs ?? true;
  }

  profileOf(entity: CombatEntity): ElementalistProfile | undefined {
    return this.profiles.get(entity);
  }

  isElementalist(entity: CombatEntity): boolean {
    return this.profiles.has(entity);
  }

  /** 进图常驻核心 Buff：元素点燃、魔法秀、魔法护盾 */
  applyPermanentOpeningBuffs(entity: CombatEntity): void {
    if (!this.profiles.has(entity)) return;
    this.applyBuff(entity, entity, EL_BUFF.elementalBurn, { permanent: true });
    this.applyBuff(entity, entity, EL_BUFF.magicFestival, { permanent: true });
    this.applyBuff(entity, entity, EL_BUFF.shield, { permanent: true });
  }

  /** 受身蹲伏：倒地按 Space 立即起身 */
  recover(entity: CombatEntity): boolean {
    if (!this.profiles.has(entity) || entity.state !== 'down') return false;
    entity.knockdownTicks = 0;
    entity.invulnerableTicks = Math.max(entity.invulnerableTicks, GETUP_INVULN_TICKS);
    setState(entity, 'idle');
    return true;
  }

  override spawn(spawn: EntitySpawn): CombatEntity {
    const entity = super.spawn(spawn);
    if (spawn.kind === 'player' && spawn.skills?.slots.some((id) => id?.startsWith('el_'))) {
      this.attach(entity);
      if (this.persistentBuffsEnabled) this.applyPermanentOpeningBuffs(entity);
    }
    return entity;
  }

  attach(entity: CombatEntity): ElementalistProfile {
    const profile = createElementalistProfile();
    this.profiles.set(entity, profile);
    return profile;
  }

  private pushFx(profile: ElementalistProfile, ev: Omit<ElementalistFxEvent, 'seq' | 'tick'>): void {
    profile.fxEvents.push({ ...ev, seq: this.seq++, tick: this.tick });
    if (profile.fxEvents.length > 48) {
      profile.fxEvents.splice(0, profile.fxEvents.length - 48);
    }
  }

  drainFxEvents(entity: CombatEntity): ElementalistFxEvent[] {
    const profile = this.profiles.get(entity);
    if (!profile || profile.fxEvents.length === 0) return [];
    const out = profile.fxEvents.slice();
    profile.fxEvents.length = 0;
    return out;
  }

  override tryCastSkillId(casterId: number, skillId: string): CastAttempt {
    const caster = this.get(casterId);
    if (!caster?.skills) return { rejected: 'noSkill', skillId };
    const existingSlot = caster.skills.slots.findIndex(
      (id) => id !== null && elementalistBaseSkillId(id) === elementalistBaseSkillId(skillId),
    );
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
      // 普攻连段任意帧可流畅取消接主动技能
      if (slot !== 0 && current && current.skillId.startsWith('el_basic_')) {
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

    const base = elementalistBaseSkillId(result.skillId);
    profile.watchedCast = { skillId: result.skillId, cast: result };

    // 魔法秀冷却缩减
    const cdScale = elementalistCooldownScaleOf(caster);
    if (cdScale < 1 && result.def.cooldownTicks > 0 && caster.skills) {
      const rem = caster.skills.remaining(result.skillId);
      if (rem > 0) {
        caster.skills.clearCooldown(result.skillId);
        caster.skills.startCooldown(result.skillId, Math.max(1, Math.round(rem * cdScale)));
      }
    }

    // 元素点燃：开启姿态后，施放四系技能点亮对应元素符文
    const elem = SKILL_ELEMENT_MAP[base];
    if (elem && caster.buffs.has(EL_BUFF.elementalBurn)) {
      this.applyBuff(caster, caster, RUNE_BUFF_BY_ELEMENT[elem]);
      this.pushFx(profile, {
        kind: 'rune_lit',
        x: caster.pos.x,
        y: caster.pos.y,
        z: caster.pos.z,
        facing: caster.facing,
        element: elem,
      });
    }

    // 分派自定义投射物或脱手区域
    if (CUSTOM_PROJECTILE_SKILLS.has(base)) {
      this.spawnCustomProjectile(caster, profile, base, result.chargedTicks);
    } else if (CUSTOM_ZONE_SKILLS.has(base)) {
      this.spawnCustomZone(caster, profile, base);
    }

    return result;
  }

  override attackBoxOf(caster: CombatEntity, def: SkillDef, mods: SkillModifiers = NO_MODIFIERS): Box3 | undefined {
    const base = elementalistBaseSkillId(def.id);
    if (CUSTOM_PROJECTILE_SKILLS.has(base) || CUSTOM_ZONE_SKILLS.has(base)) return undefined;
    return super.attackBoxOf(caster, def, mods);
  }

  override step(dt: number, held?: ReadonlySet<Action>): void {
    if (this.hitStopTicks <= 0) {
      for (const entity of this.entities) {
        const profile = this.profiles.get(entity);
        if (!profile || entity.state === 'dead') continue;
        this.tickCharge(entity, profile, held);
        this.tickCustomProjectiles(entity, profile, dt);
        this.tickCustomZones(entity, profile);
      }
    }
    super.step(dt, held);
  }

  // ---------- 蓄力跟踪（杰克爆弹 / 冰霜雪人 / 暗影夜猫 / 光电鳗） ----------

  private tickCharge(entity: CombatEntity, profile: ElementalistProfile, held?: ReadonlySet<Action>): void {
    const cast = this.casts.get(entity.id);
    if (!cast || !cast.def.charge) {
      profile.chargeSkillId = undefined;
      profile.chargeTicks = 0;
      return;
    }
    profile.chargeSkillId = cast.skillId;
    if (held && held.size > 0 && cast.chargedTicks < cast.def.charge.maxTicks) {
      cast.chargedTicks = Math.min(cast.def.charge.maxTicks, cast.chargedTicks + 1);
    }
    profile.chargeTicks = cast.chargedTicks;
  }

  // ---------- 自定义投射物系统 ----------

  private spawnCustomProjectile(
    caster: CombatEntity,
    profile: ElementalistProfile,
    skillId: string,
    chargedTicks: number,
  ): void {
    const facing = caster.facing;
    const def = this.skills.get(skillId);
    const maxCharge = def?.charge?.maxTicks ?? 24;
    const chargePct = maxCharge > 0 ? Math.min(1, chargedTicks / maxCharge) * (maxCharge * (def?.charge?.damageBonusPctPerTick ?? 1.25)) : 0;

    if (skillId === EL.jackOLantern) {
      const n = ELEMENTALIST_NUMBERS.lantern;
      profile.projectiles.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId,
        element: 'fire',
        facing,
        chargePct,
        x: caster.pos.x + facing * 28,
        y: caster.pos.y,
        z: 42,
        vx: facing * n.speed,
        vy: 0,
        vz: 140,
        radius: n.radius,
        remainingTicks: n.lifetimeTicks,
        tickCounter: 0,
        tickInterval: 4,
        hitsDone: 0,
        maxHits: 1,
        pierce: false,
        explodeOnEnd: true,
        explodeRadius: n.explodeRadius,
        hitTargets: new Map(),
      });
    } else if (skillId === EL.frostyHead) {
      const n = ELEMENTALIST_NUMBERS.frosty;
      profile.projectiles.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId,
        element: 'ice',
        facing,
        chargePct,
        x: caster.pos.x + facing * 26,
        y: caster.pos.y,
        z: 18,
        vx: facing * n.speed,
        vy: 0,
        vz: 0,
        radius: n.radius,
        remainingTicks: n.lifetimeTicks,
        tickCounter: n.hitIntervalTicks,
        tickInterval: n.hitIntervalTicks,
        hitsDone: 0,
        maxHits: n.hits,
        pierce: true,
        explodeOnEnd: false,
        explodeRadius: 0,
        hitTargets: new Map(),
      });
    } else if (skillId === EL.pluto) {
      const n = ELEMENTALIST_NUMBERS.pluto;
      profile.projectiles.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId,
        element: 'dark',
        facing,
        chargePct,
        x: caster.pos.x + facing * 28,
        y: caster.pos.y,
        z: 28,
        vx: facing * n.speed,
        vy: 0,
        vz: 0,
        radius: n.radius,
        remainingTicks: n.lifetimeTicks,
        tickCounter: n.hitIntervalTicks,
        tickInterval: n.hitIntervalTicks,
        hitsDone: 0,
        maxHits: n.hits,
        pierce: true,
        explodeOnEnd: false,
        explodeRadius: 0,
        hitTargets: new Map(),
      });
    } else if (skillId === EL.sunBurst) {
      const n = ELEMENTALIST_NUMBERS.sunBurst;
      const vyOffsets = [-65, 0, 65];
      for (let i = 0; i < n.orbCount; i++) {
        profile.projectiles.push({
          id: this.seq++,
          ownerId: caster.id,
          skillId,
          element: 'light',
          facing,
          chargePct,
          x: caster.pos.x + facing * 26,
          y: caster.pos.y + (i - 1) * 16,
          z: 36,
          vx: facing * n.speed,
          vy: vyOffsets[i] ?? 0,
          vz: 0,
          radius: n.radius,
          remainingTicks: n.lifetimeTicks,
          tickCounter: 0,
          tickInterval: 8,
          hitsDone: 0,
          maxHits: 1,
          pierce: false,
          explodeOnEnd: false,
          explodeRadius: 0,
          hitTargets: new Map(),
        });
      }
    }
  }

  private tickCustomProjectiles(caster: CombatEntity, profile: ElementalistProfile, dt: number): void {
    const alive: ElementalistProjectile[] = [];
    for (const p of profile.projectiles) {
      p.remainingTicks--;
      p.x = Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, p.x + p.vx * dt));
      p.y = Math.max(DEFAULT_BOUNDS.minY, Math.min(DEFAULT_BOUNDS.maxY, p.y + p.vy * dt));
      if (p.skillId === EL.jackOLantern) {
        p.vz -= 420 * dt;
        p.z = Math.max(0, p.z + p.vz * dt);
      }

      const def = this.skills.get(p.skillId);
      const hitSpec = def?.hit;
      let consumed = false;

      if (def && hitSpec) {
        p.tickCounter++;
        for (const target of this.entities) {
          if (target.team === caster.team || !isAlive(target) || target.invulnerableTicks > 0) continue;
          const dx = Math.abs(target.pos.x - p.x);
          const dy = Math.abs(target.pos.y - p.y);
          if (dx > p.radius + target.body.hw || dy > p.radius * 0.72 + target.body.hd) continue;

          const count = p.hitTargets.get(target.id) ?? 0;
          if (count >= p.maxHits) continue;
          if (p.pierce && count > 0 && p.tickCounter < p.tickInterval) continue;

          if (p.explodeOnEnd) {
            this.explodeLantern(caster, profile, p, def, hitSpec);
            consumed = true;
            break;
          }

          this.applyElementalistHit(caster, target, def, hitSpec, p.chargePct);
          p.hitTargets.set(target.id, count + 1);
          p.tickCounter = 0;
          if (!p.pierce) {
            consumed = true;
            break;
          }
        }
      }

      if (!consumed && p.remainingTicks <= 0) {
        if (p.explodeOnEnd && def && hitSpec) {
          this.explodeLantern(caster, profile, p, def, hitSpec);
        }
        consumed = true;
      }

      if (!consumed) alive.push(p);
    }
    profile.projectiles = alive;
  }

  private explodeLantern(
    caster: CombatEntity,
    profile: ElementalistProfile,
    p: ElementalistProjectile,
    def: SkillDef,
    hitSpec: HitSpec,
  ): void {
    const r = p.explodeRadius;
    const dr = ELEMENTALIST_NUMBERS.lantern.explodeDepthRatio;
    for (const target of this.entities) {
      if (target.team === caster.team || !isAlive(target) || target.invulnerableTicks > 0) continue;
      const dist = Math.hypot(target.pos.x - p.x, (target.pos.y - p.y) / dr);
      if (dist <= r + target.body.hw) {
        this.applyElementalistHit(caster, target, def, hitSpec, p.chargePct);
      }
    }
    this.pushFx(profile, {
      kind: 'lantern_explode',
      x: p.x,
      y: p.y,
      z: 0,
      facing: p.facing,
      element: 'fire',
      radius: r,
    });
  }

  // ---------- 脱手区域技能系统 ----------

  private spawnCustomZone(caster: CombatEntity, profile: ElementalistProfile, skillId: string): void {
    const facing = caster.facing;
    const clampX = (x: number) => Math.max(DEFAULT_BOUNDS.minX, Math.min(DEFAULT_BOUNDS.maxX, x));

    if (skillId === EL.flameStrike) {
      const n = ELEMENTALIST_NUMBERS.flameStrike;
      const cx = clampX(caster.pos.x + facing * n.offset);
      profile.zones.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId,
        element: 'fire',
        facing,
        cx,
        cy: caster.pos.y,
        radius: n.radius,
        depthRatio: n.depthRatio,
        totalTicks: n.ticks,
        scheduleTicks: n.scheduleTicks,
        pullStrength: 0,
        pullRadius: 0,
        elapsedTicks: 0,
        pulsesDone: 0,
      });
      this.pushFx(profile, { kind: 'flame_strike', x: cx, y: caster.pos.y, z: 0, facing, radius: n.radius });
    } else if (skillId === EL.thunderVortex) {
      const n = ELEMENTALIST_NUMBERS.thunderVortex;
      profile.zones.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId,
        element: 'light',
        facing,
        cx: caster.pos.x,
        cy: caster.pos.y,
        radius: n.radius,
        depthRatio: n.depthRatio,
        totalTicks: n.ticks,
        scheduleTicks: n.scheduleTicks,
        pullStrength: 0,
        pullRadius: 0,
        elapsedTicks: 0,
        pulsesDone: 0,
      });
      this.pushFx(profile, { kind: 'thunder_vortex', x: caster.pos.x, y: caster.pos.y, z: 0, facing, radius: n.radius });
    } else if (skillId === EL.halloweenBuster) {
      const n = ELEMENTALIST_NUMBERS.halloween;
      const cx = clampX(caster.pos.x + facing * n.offset);
      profile.zones.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId,
        element: 'fire',
        facing,
        cx,
        cy: caster.pos.y,
        radius: n.radius,
        depthRatio: n.depthRatio,
        totalTicks: n.ticks,
        scheduleTicks: n.scheduleTicks,
        pullStrength: 0,
        pullRadius: 0,
        elapsedTicks: 0,
        pulsesDone: 0,
      });
      this.pushFx(profile, { kind: 'halloween_cast', x: cx, y: caster.pos.y, z: 0, facing, radius: n.radius });
    } else if (skillId === EL.arcticFeast) {
      const n = ELEMENTALIST_NUMBERS.arcticFeast;
      const cx = clampX(caster.pos.x + facing * n.offset);
      profile.zones.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId,
        element: 'ice',
        facing,
        cx,
        cy: caster.pos.y,
        radius: n.radius,
        depthRatio: n.depthRatio,
        totalTicks: n.ticks,
        scheduleTicks: n.scheduleTicks,
        pullStrength: 0,
        pullRadius: 0,
        elapsedTicks: 0,
        pulsesDone: 0,
      });
    } else if (skillId === EL.blackHole) {
      const n = ELEMENTALIST_NUMBERS.blackHole;
      const cx = clampX(caster.pos.x + facing * n.offset);
      profile.zones.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId,
        element: 'dark',
        facing,
        cx,
        cy: caster.pos.y,
        radius: n.explodeRadius,
        depthRatio: n.depthRatio,
        totalTicks: n.ticks,
        scheduleTicks: n.scheduleTicks,
        pullStrength: n.pullStrength,
        pullRadius: n.pullRadius,
        elapsedTicks: 0,
        pulsesDone: 0,
      });
      this.pushFx(profile, { kind: 'black_hole_open', x: cx, y: caster.pos.y, z: 0, facing, radius: n.explodeRadius });
    } else if (skillId === EL.astralStorm) {
      const n = ELEMENTALIST_NUMBERS.astralStorm;
      const cx = clampX(caster.pos.x + facing * n.offset);
      profile.zones.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId,
        element: 'fire',
        facing,
        cx,
        cy: caster.pos.y,
        radius: n.radius,
        depthRatio: n.depthRatio,
        totalTicks: n.ticks,
        scheduleTicks: n.scheduleTicks,
        pullStrength: 0,
        pullRadius: 0,
        elapsedTicks: 0,
        pulsesDone: 0,
      });
      this.pushFx(profile, { kind: 'astral_storm_start', x: cx, y: caster.pos.y, z: 0, facing, radius: n.radius });
    } else if (skillId === EL.sixthElement) {
      const n = ELEMENTALIST_NUMBERS.sixthElement;
      const cx = clampX(caster.pos.x + facing * n.offset);
      profile.zones.push({
        id: this.seq++,
        ownerId: caster.id,
        skillId,
        element: 'light',
        facing,
        cx,
        cy: caster.pos.y,
        radius: n.radius,
        depthRatio: n.depthRatio,
        totalTicks: n.ticks,
        scheduleTicks: n.scheduleTicks,
        pullStrength: 0.1,
        pullRadius: n.radius,
        elapsedTicks: 0,
        pulsesDone: 0,
      });
      this.pushFx(profile, { kind: 'sixth_element_start', x: cx, y: caster.pos.y, z: 0, facing, radius: n.radius });
    }
  }

  private tickCustomZones(caster: CombatEntity, profile: ElementalistProfile): void {
    const alive: ElementalistZone[] = [];
    for (const z of profile.zones) {
      z.elapsedTicks++;

      // 黑洞/第六元素聚怪引力吸附
      const lastTick = z.scheduleTicks[z.scheduleTicks.length - 1] ?? z.totalTicks;
      if (z.pullStrength > 0 && z.elapsedTicks < lastTick) {
        for (const t of this.entities) {
          if (t.team === caster.team || !isAlive(t) || t.invulnerableTicks > 0) continue;
          const dist = Math.hypot(t.pos.x - z.cx, (t.pos.y - z.cy) / z.depthRatio);
          if (dist <= z.pullRadius && dist > 8) {
            t.pos.x += (z.cx - t.pos.x) * z.pullStrength * 0.22;
            t.pos.y += (z.cy - t.pos.y) * z.pullStrength * 0.22;
          }
        }
      }

      while (z.pulsesDone < z.scheduleTicks.length) {
        const triggerTick = z.scheduleTicks[z.pulsesDone];
        if (triggerTick === undefined || z.elapsedTicks < triggerTick) break;
        this.executeZonePulse(caster, profile, z, z.pulsesDone);
        z.pulsesDone++;
      }

      if (z.elapsedTicks < z.totalTicks) alive.push(z);
    }
    profile.zones = alive;
  }

  private executeZonePulse(
    caster: CombatEntity,
    profile: ElementalistProfile,
    z: ElementalistZone,
    pulseIdx: number,
  ): void {
    const def = this.skills.get(z.skillId);
    const baseHit = def?.hit;
    if (!def || !baseHit) return;

    let hitSpec: HitSpec = baseHit;
    const isFinal = pulseIdx === z.scheduleTicks.length - 1;

    if (z.skillId === EL.halloweenBuster) {
      const n = ELEMENTALIST_NUMBERS.halloween;
      hitSpec = {
        ...baseHit,
        damagePercent: pulseIdx === 0 ? n.impactPercent : n.wavePercent,
        launchHeight: pulseIdx === 0 ? 54 : 18,
      };
      if (pulseIdx === 0) {
        this.pushFx(profile, { kind: 'halloween_impact', x: z.cx, y: z.cy, z: 0, facing: z.facing, radius: z.radius });
      }
    } else if (z.skillId === EL.arcticFeast) {
      this.pushFx(profile, { kind: 'arctic_feast_wave', x: z.cx, y: z.cy, z: 0, facing: z.facing, radius: z.radius, index: pulseIdx });
    } else if (z.skillId === EL.blackHole) {
      const n = ELEMENTALIST_NUMBERS.blackHole;
      hitSpec = {
        ...baseHit,
        damagePercent: isFinal ? n.explodePercent : n.pullPercent,
        launchHeight: isFinal ? 52 : 0,
        knockbackDistance: isFinal ? 26 : 0,
      };
      if (isFinal) {
        this.pushFx(profile, { kind: 'black_hole_explode', x: z.cx, y: z.cy, z: 0, facing: z.facing, radius: z.radius });
      }
    } else if (z.skillId === EL.astralStorm) {
      const n = ELEMENTALIST_NUMBERS.astralStorm;
      const elems = ['fire', 'ice', 'light', 'dark'] as const;
      const el = elems[pulseIdx % elems.length];
      hitSpec = {
        ...baseHit,
        damagePercent: isFinal ? n.finalPercent : n.meteorPercent,
        element: isFinal ? undefined : el,
        elements: isFinal ? elems : undefined,
        launchHeight: isFinal ? 64 : 20,
      };
      this.pushFx(profile, {
        kind: isFinal ? 'astral_final' : 'astral_meteor',
        x: z.cx + (isFinal ? 0 : ((pulseIdx % 3) - 1) * 70),
        y: z.cy + (isFinal ? 0 : ((pulseIdx % 2) === 0 ? -24 : 24)),
        z: 0,
        facing: z.facing,
        element: el,
        radius: z.radius,
        index: pulseIdx,
      });
    } else if (z.skillId === EL.sixthElement) {
      const n = ELEMENTALIST_NUMBERS.sixthElement;
      const elems = ['fire', 'ice', 'light', 'dark'] as const;
      hitSpec = {
        ...baseHit,
        damagePercent: isFinal ? n.cataclysmPercent : n.convergePercent,
        launchHeight: isFinal ? 74 : 16,
      };
      this.pushFx(profile, {
        kind: isFinal ? 'sixth_element_cataclysm' : 'sixth_element_converge',
        x: z.cx,
        y: z.cy,
        z: 0,
        facing: z.facing,
        element: elems[pulseIdx % 4],
        radius: z.radius,
        index: pulseIdx,
      });
    }

    for (const target of this.entities) {
      if (target.team === caster.team || !isAlive(target) || target.invulnerableTicks > 0) continue;
      const dist = Math.hypot(target.pos.x - z.cx, (target.pos.y - z.cy) / z.depthRatio);
      if (dist <= z.radius + target.body.hw) {
        this.applyElementalistHit(caster, target, def, hitSpec, 0);
      }
    }
  }

  private applyElementalistHit(
    caster: CombatEntity,
    target: CombatEntity,
    def: SkillDef,
    hitSpec: HitSpec,
    chargeBonusPct: number,
  ): HitOutcome {
    const out = this.applyHit(caster, target, hitSpec, def, NO_MODIFIERS, chargeBonusPct, 0, caster.facing);
    if (!out.missed && !out.skipped) {
      // 元素集中被动：命中削弱目标防御/属抗
      this.applyBuff(caster, target, EL_BUFF.elemShred);
    }
    return out;
  }
}

export function createElementalistWorld(options: ElementalistWorldOptions): ElementalistCombatWorld {
  return new ElementalistCombatWorld(options);
}
