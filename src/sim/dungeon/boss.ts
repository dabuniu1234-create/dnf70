/**
 * Boss 控制器（纯规则层）：阶段 + 周期特殊技（预警 → 释放 / 破招）+ 潜地（无色感应）。
 *
 * 特殊技生命周期：冷却 → 预警（telegraphTicks：Boss 刹车站桩、brain.busy；可选无敌）
 *   → 释放（skillId = 施放 Boss 技能槽里的技能；effect = 交给副本机制）
 *   → 冷却。预警期间被打中 ≥ breakHits 次 → 破招（硬直 brokenStunTicks，霸体暂时失效，特殊技作废）。
 * 阶段：HP 比例 ≤ 下一阶段 untilHpPct 时切换（发 boss:phase），新阶段的特殊技在 firstDelayTicks 后开始。
 * 普攻 / 追击仍由 MonsterBrain 负责（控制器忙时 brain.busy = true）。
 */

import type { CombatWorld } from '../combat/combat';
import { canAct, type CombatEntity } from '../core/entity';
import { setState } from '../core/state-machine';
import type { BossPlanDef, BossSpecialDef } from './schema';

export type SpecialRuntimeState = 'cooldown' | 'telegraph' | 'fire' | 'broken';

export interface SpecialRuntime {
  readonly def: BossSpecialDef;
  state: SpecialRuntimeState;
  /** 预警 / 破招剩余 tick */
  remainingTicks: number;
  /** 距可释放的剩余 tick（state = cooldown） */
  cooldownTicks: number;
  /** 预警期间被打中次数 */
  hits: number;
}

/** 给表现层的预警快照（只在真有预警 / 潜地时返回；破招硬直中不算预警） */
export interface BossTelegraphView {
  readonly kind: 'special' | 'burrow';
  readonly specialId: string;
  readonly specialName: string;
  readonly effect: string | undefined;
  readonly remainingTicks: number;
  readonly totalTicks: number;
}

/** 给表现层 / HUD 的特殊技状态快照（含破招硬直；什么都没发生 = null） */
export interface BossSpecialView {
  readonly specialId: string;
  readonly specialName: string;
  /** telegraph = 预警中（红色提示）；broken = 被破招硬直中；burrow = 潜地中（无敌） */
  readonly state: 'telegraph' | 'broken' | 'burrow';
  readonly effect: string | undefined;
  readonly remainingTicks: number;
  readonly totalTicks: number;
}

export interface BossHost {
  readonly world: CombatWorld;
  /** 释放 effect 型特殊技（副本机制实现） */
  fireSpecial(boss: BossController, special: BossSpecialDef): void;
  /** 阶段切换（副本机制实现） */
  phaseChanged(boss: BossController, phase: number): void;
  emit(type: 'boss:special' | 'boss:telegraphHit' | 'boss:phase', payload: Record<string, unknown>): void;
}

interface ActiveSpecial {
  readonly index: number;
  state: 'telegraph' | 'broken';
  remainingTicks: number;
  hits: number;
}

export class BossController {
  readonly entity: CombatEntity;
  readonly plan: BossPlanDef;
  readonly specials: SpecialRuntime[];
  phaseIndex = 0;
  private nextAt: number[];
  private active: ActiveSpecial | null = null;
  private burrowRemaining = 0;
  private burrowTotal = 0;
  private onEmerge: (() => void) | null = null;
  private readonly armorHits: number | undefined;

  constructor(entity: CombatEntity, plan: BossPlanDef, startTick: number, armorHits?: number) {
    this.entity = entity;
    this.plan = plan;
    this.armorHits = armorHits;
    this.specials = plan.specials.map((def) => ({
      def,
      state: 'cooldown' as SpecialRuntimeState,
      remainingTicks: 0,
      cooldownTicks: def.firstDelayTicks ?? Math.round(def.cooldownTicks / 2),
      hits: 0,
    }));
    this.nextAt = plan.specials.map((def) => startTick + (def.firstDelayTicks ?? Math.round(def.cooldownTicks / 2)));
  }

  // ---------- 查询 ----------

  get phaseName(): string {
    return this.plan.phases[this.phaseIndex]?.name ?? '';
  }

  get busy(): boolean {
    return this.active !== null || this.burrowRemaining > 0;
  }

  get burrowed(): boolean {
    return this.burrowRemaining > 0;
  }

  get burrowProgress(): number {
    return this.burrowTotal > 0 ? 1 - this.burrowRemaining / this.burrowTotal : 0;
  }

  get activeSpecial(): BossSpecialDef | undefined {
    return this.active ? this.specials[this.active.index]?.def : undefined;
  }

  get activeState(): 'telegraph' | 'broken' | null {
    return this.active?.state ?? null;
  }

  telegraphView(): BossTelegraphView | null {
    if (this.burrowRemaining > 0) {
      return { kind: 'burrow', specialId: 'burrow', specialName: '潜地', effect: 'burrow_bite', remainingTicks: this.burrowRemaining, totalTicks: this.burrowTotal };
    }
    if (!this.active || this.active.state !== 'telegraph') return null;
    const runtime = this.specials[this.active.index];
    if (!runtime) return null;
    return {
      kind: 'special',
      specialId: runtime.def.id,
      specialName: runtime.def.name,
      effect: runtime.def.effect,
      remainingTicks: this.active.remainingTicks,
      totalTicks: runtime.def.telegraphTicks,
    };
  }

  /** 特殊技状态（预警 / 破招硬直 / 潜地）；没有进行中的 = null。HUD 的 Boss 招式提示用它 */
  specialView(): BossSpecialView | null {
    if (this.burrowRemaining > 0) {
      return { specialId: 'burrow', specialName: '潜地', state: 'burrow', effect: 'burrow_bite', remainingTicks: this.burrowRemaining, totalTicks: this.burrowTotal };
    }
    if (!this.active) return null;
    const runtime = this.specials[this.active.index];
    if (!runtime) return null;
    return {
      specialId: runtime.def.id,
      specialName: runtime.def.name,
      state: this.active.state,
      effect: runtime.def.effect,
      remainingTicks: this.active.remainingTicks,
      totalTicks: this.active.state === 'telegraph' ? runtime.def.telegraphTicks : (runtime.def.brokenStunTicks ?? 90),
    };
  }

  /** 无色感应：该技能是否算「无色技」 */
  isCubeSkill(skillId: string, cooldownTicksOf: (skillId: string) => number | undefined): boolean {
    if (this.plan.cubeSkillIds?.includes(skillId)) return true;
    const cd = cooldownTicksOf(skillId);
    return cd !== undefined && cd >= (this.plan.cubeCooldownTicks ?? 30 * 60);
  }

  // ---------- 行为 ----------

  /** 潜地：无敌 + 不可选中地藏起来 ticks，结束时调用 emerge（副本机制决定从哪冒出、怎么咬） */
  startBurrow(ticks: number, emerge: () => void): void {
    this.burrowTotal = Math.max(1, Math.round(ticks));
    this.burrowRemaining = this.burrowTotal;
    this.onEmerge = emerge;
    this.entity.invulnerableTicks = Math.max(this.entity.invulnerableTicks, this.burrowTotal);
    this.entity.vel.x = 0;
    this.entity.vel.y = 0;
    this.entity.vel.z = 0;
    this.entity.pos.z = 0;
    this.entity.onGround = true;
  }

  /** 被玩家击中（DungeonRun 在 combat:hit 时调用）：预警期计数 → 破招 */
  onHit(host: BossHost): void {
    if (!this.active || this.active.state !== 'telegraph') return;
    const runtime = this.specials[this.active.index];
    const needed = runtime?.def.breakHits ?? 0;
    if (!runtime || needed <= 0) return;
    this.active.hits++;
    host.emit('boss:telegraphHit', { id: this.entity.id, specialId: runtime.def.id, hits: this.active.hits, needed });
    if (this.active.hits < needed) return;
    this.breakActive(host, runtime, runtime.def.brokenStunTicks ?? 90);
  }

  /** 破招：特殊技作废、Boss 硬直、霸体暂时失效 */
  private breakActive(host: BossHost, runtime: SpecialRuntime, stun: number): void {
    if (!this.active) return;
    this.active.state = 'broken';
    this.active.remainingTicks = stun;
    runtime.state = 'broken';
    runtime.remainingTicks = stun;
    const e = this.entity;
    e.superArmor = false;
    e.superArmorBase = false;
    e.invulnerableTicks = 0;
    e.hitstunTicks = Math.max(e.hitstunTicks, stun);
    setState(e, 'hit');
    host.emit('boss:special', { id: e.id, specialId: runtime.def.id, specialName: runtime.def.name, state: 'broken', ticks: stun });
    this.nextAt[this.active.index] = Number.MAX_SAFE_INTEGER; // 硬直结束后再排冷却
  }

  /** 每步 */
  tick(host: BossHost, runTick: number): void {
    const e = this.entity;
    if (e.state === 'dead') {
      // Boss 已死亡：作废进行中的特殊技 / 潜地（否则 busy、预警视图会一直停在「预警 / 潜地」，
      // 大脑站桩、自动试玩 / 表现层也会一直等一个不会再出手的招）
      this.release();
      return;
    }

    // —— 阶段 ——
    // BossPhaseDef.untilHpPct = 「本阶段保持到 HP ≤ 此值」：到了就进下一阶段（最后一阶段填 0，永不触发）。
    // 例：[{ 封印柱, 50 }, { 狂暴, 0 }] → HP ≤ 50% 时从阶段 0 进阶段 1。
    const current = this.plan.phases[this.phaseIndex];
    const next = this.plan.phases[this.phaseIndex + 1];
    if (current && next && (e.hp / e.maxHp) * 100 <= current.untilHpPct) {
      this.phaseIndex++;
      host.emit('boss:phase', { id: e.id, phase: this.phaseIndex, name: next.name, hpPct: Math.round((e.hp / e.maxHp) * 100) });
      // 正在预警、但新阶段不许放的招作废；全部特殊技按首次延迟重新排队
      if (this.active) {
        const activeDef = this.plan.specials[this.active.index];
        const allowed = activeDef?.phases;
        if (this.active.state === 'telegraph' && allowed && !allowed.includes(this.phaseIndex)) this.active = null;
      }
      for (let i = 0; i < this.specials.length; i++) {
        const def = this.plan.specials[i];
        if (!def) continue;
        this.nextAt[i] = runTick + (def.firstDelayTicks ?? Math.round(def.cooldownTicks / 2));
      }
      host.phaseChanged(this, this.phaseIndex);
    }

    // —— 潜地 ——
    if (this.burrowRemaining > 0) {
      this.burrowRemaining--;
      e.vel.x = 0;
      e.vel.y = 0;
      if (this.burrowRemaining === 0) {
        const emerge = this.onEmerge;
        this.onEmerge = null;
        emerge?.();
      }
      return;
    }

    // —— 进行中的特殊技 ——
    if (this.active) {
      const runtime = this.specials[this.active.index];
      if (this.active.state === 'telegraph') {
        e.vel.x = 0;
        e.vel.y = 0;
        // 预警期被打出硬直（破霸体）→ 视为破招
        if (e.hitstunTicks > 0 && runtime) {
          this.breakActive(host, runtime, runtime.def.brokenStunTicks ?? 90);
          return;
        }
        this.active.remainingTicks--;
        if (runtime) runtime.remainingTicks = this.active.remainingTicks;
        if (this.active.remainingTicks <= 0) this.fire(host, runTick);
      } else {
        this.active.remainingTicks--;
        if (runtime) runtime.remainingTicks = this.active.remainingTicks;
        if (this.active.remainingTicks <= 0) {
          // 破招硬直结束：恢复霸体
          e.superArmorBase = true;
          e.superArmor = true;
          e.superArmorHits = this.armorHits;
          if (runtime) {
            runtime.state = 'cooldown';
            this.nextAt[this.active.index] = runTick + runtime.def.cooldownTicks;
          }
          this.active = null;
        }
      }
      if (this.active) return;
    }

    // —— 冷却 → 预警 ——
    for (let i = 0; i < this.specials.length; i++) {
      const runtime = this.specials[i];
      const def = this.plan.specials[i];
      if (!runtime || !def) continue;
      const phases = def.phases;
      if (phases && !phases.includes(this.phaseIndex)) continue;
      const wait = this.nextAt[i] ?? 0;
      runtime.cooldownTicks = Math.max(0, wait - runTick);
      if (runTick < wait) continue;
      if (!canAct(e) || host.world.casts.has(e.id)) continue;
      this.active = { index: i, state: 'telegraph', remainingTicks: Math.max(1, def.telegraphTicks), hits: 0 };
      runtime.state = 'telegraph';
      runtime.remainingTicks = this.active.remainingTicks;
      runtime.hits = 0;
      e.vel.x = 0;
      e.vel.y = 0;
      if (def.invulnerableInTelegraph) e.invulnerableTicks = Math.max(e.invulnerableTicks, def.telegraphTicks);
      host.emit('boss:special', { id: e.id, specialId: def.id, specialName: def.name, state: 'telegraph', ticks: def.telegraphTicks });
      if (def.telegraphTicks <= 0) this.fire(host, runTick);
      return;
    }
  }

  /** 作废进行中的特殊技与潜地（Boss 死亡 / 房间结算时调用；重复调用无副作用） */
  release(): void {
    this.active = null;
    this.burrowRemaining = 0;
    this.onEmerge = null;
    for (const runtime of this.specials) {
      runtime.state = 'cooldown';
      runtime.remainingTicks = 0;
    }
  }

  private fire(host: BossHost, runTick: number): void {
    const active = this.active;
    if (!active) return;
    const runtime = this.specials[active.index];
    const def = runtime?.def;
    this.active = null;
    if (!runtime || !def) return;
    runtime.state = 'cooldown';
    runtime.remainingTicks = 0;
    runtime.cooldownTicks = def.cooldownTicks;
    this.nextAt[active.index] = runTick + def.cooldownTicks;
    // 「释放」只存在于事件里（boss:special state = fire）；运行时状态释放后即回到冷却
    host.emit('boss:special', { id: this.entity.id, specialId: def.id, specialName: def.name, state: 'fire', ticks: 0 });
    if (def.skillId) {
      const slot = this.entity.skills?.slots.indexOf(def.skillId) ?? -1;
      if (slot >= 0) host.world.tryCast(this.entity.id, slot);
    }
    if (def.effect) host.fireSpecial(this, def);
  }
}
