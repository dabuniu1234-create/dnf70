/**
 * buff / debuff 运行时（纯规则层）。
 *
 * - 时长以 tick 计；三种叠加方式：refresh（刷新时长）/ stack（叠层，最多 maxStacks）/ independent（每个来源独立一份）
 * - 聚合：数值效果按层数相加（伤害% / 防御% / 移速% / 攻击加成 / 暴击加成），标记效果取或（霸体 / 眩晕）
 * - 持续伤害（dot）：每 dotIntervalTicks 跳一次 tickDamage
 */

export interface BuffEffects {
  /** 伤害 +%（加算） */
  damagePct?: number;
  /** 受伤 -%（防御性，加算，上限 90） */
  defensePct?: number;
  /** 移速 +% */
  speedPct?: number;
  /** 攻击力固定加成 */
  atkAdd?: number;
  /** 暴击率加成（百分比点） */
  critAdd?: number;
  /** 霸体标记 */
  superArmor?: boolean;
  /** 眩晕 / 冰冻等控制标记 */
  stun?: boolean;
}

export type StackMode = 'refresh' | 'stack' | 'independent';

export interface BuffDef {
  id: string;
  name: string;
  /** 持续 tick 数；<=0 表示永久 */
  durationTicks: number;
  maxStacks: number;
  stackMode: StackMode;
  effects: BuffEffects;
  /** 持续伤害：每 intervalTicks 跳 tickDamage */
  dotIntervalTicks?: number;
  dotDamage?: number;
  /** 持续回复：每 hotIntervalTicks 跳一次回血（固定值 + 最大 HP 百分比） */
  hotIntervalTicks?: number;
  hotHeal?: number;
  hotHealPct?: number;
  /** 来源文档（可选） */
  source?: string;
}

export interface BuffInstance {
  defId: string;
  sourceId: number;
  remainingTicks: number;
  /** true = 永久生效（进图常驻 Buff，永不到期，HUD 显示 ∞） */
  permanent?: boolean;
  stacks: number;
  dotCounter: number;
  hotCounter: number;
}

export interface AggregatedEffects {
  damagePct: number;
  defensePct: number;
  speedPct: number;
  atkAdd: number;
  critAdd: number;
  superArmor: boolean;
  stun: boolean;
}

export const EMPTY_EFFECTS: AggregatedEffects = Object.freeze({ damagePct: 0, defensePct: 0, speedPct: 0, atkAdd: 0, critAdd: 0, superArmor: false, stun: false });

export interface BuffTickResult {
  /** 本步到期的 buff */
  expired: BuffDef[];
  /** 本步跳的持续伤害（key = buffId） */
  dots: { def: BuffDef; damage: number }[];
  /** 本步跳的持续回复（key = buffId） */
  hots: { def: BuffDef; healFlat: number; healPct: number }[];
}

export class BuffRuntime {
  private readonly instances: BuffInstance[] = [];

  get size(): number {
    return this.instances.length;
  }

  has(buffId: string): boolean {
    return this.instances.some((instance) => instance.defId === buffId);
  }

  stacksOf(buffId: string): number {
    return this.instances.filter((instance) => instance.defId === buffId).reduce((sum, instance) => sum + instance.stacks, 0);
  }

  remainingOf(buffId: string): number {
    return this.instances.filter((instance) => instance.defId === buffId).reduce((max, instance) => Math.max(max, instance.remainingTicks), 0);
  }

  all(): readonly BuffInstance[] {
    return this.instances;
  }

  /** 添加 / 刷新。返回该 buff 当前的总层数。传 permanent=true 可将限时 buff 设为永久常驻 */
  add(def: BuffDef, sourceId: number, options?: { permanent?: boolean }): number {
    const permanent = options?.permanent === true || def.durationTicks <= 0;
    const initialTicks = permanent ? 0 : def.durationTicks;
    const existing = this.instances.find((instance) => instance.defId === def.id);
    if (def.stackMode === 'independent') {
      const mine = this.instances.find((instance) => instance.defId === def.id && instance.sourceId === sourceId);
      if (mine) {
        mine.remainingTicks = initialTicks;
        if (permanent) mine.permanent = true;
      } else {
        this.instances.push({ defId: def.id, sourceId, remainingTicks: initialTicks, ...(permanent ? { permanent: true } : {}), stacks: 1, dotCounter: 0, hotCounter: 0 });
      }
    } else if (existing) {
      const keepPerm = permanent || existing.permanent === true;
      existing.remainingTicks = keepPerm ? 0 : def.durationTicks;
      if (keepPerm) existing.permanent = true;
      if (def.stackMode === 'stack') existing.stacks = Math.min(def.maxStacks, existing.stacks + 1);
    } else {
      this.instances.push({ defId: def.id, sourceId, remainingTicks: initialTicks, ...(permanent ? { permanent: true } : {}), stacks: 1, dotCounter: 0, hotCounter: 0 });
    }
    return this.stacksOf(def.id);
  }

  remove(buffId: string): void {
    for (let i = this.instances.length - 1; i >= 0; i--) {
      if (this.instances[i]?.defId === buffId) this.instances.splice(i, 1);
    }
  }

  /** 移除带某标记的全部 buff（例如霸体被破除） */
  removeByFlag(flag: 'superArmor' | 'stun', registry: ReadonlyMap<string, BuffDef>): void {
    for (const instance of [...this.instances]) {
      const def = registry.get(instance.defId);
      if (def?.effects[flag]) this.remove(instance.defId);
    }
  }

  clear(): void {
    this.instances.length = 0;
  }

  /** 推进一步：计时、到期、持续伤害 / 持续回复 */
  tick(registry: ReadonlyMap<string, BuffDef>): BuffTickResult {
    const expired: BuffDef[] = [];
    const dots: BuffTickResult['dots'] = [];
    const hots: BuffTickResult['hots'] = [];
    for (let i = this.instances.length - 1; i >= 0; i--) {
      const instance = this.instances[i];
      if (!instance) continue;
      const def = registry.get(instance.defId);
      if (def && def.dotIntervalTicks && def.dotDamage) {
        instance.dotCounter++;
        if (instance.dotCounter >= def.dotIntervalTicks) {
          instance.dotCounter = 0;
          dots.push({ def, damage: def.dotDamage * instance.stacks });
        }
      }
      if (def && def.hotIntervalTicks && (def.hotHeal || def.hotHealPct)) {
        instance.hotCounter++;
        if (instance.hotCounter >= def.hotIntervalTicks) {
          instance.hotCounter = 0;
          hots.push({
            def,
            healFlat: (def.hotHeal ?? 0) * instance.stacks,
            healPct: (def.hotHealPct ?? 0) * instance.stacks,
          });
        }
      }
      if (def && def.durationTicks > 0 && !instance.permanent) {
        instance.remainingTicks--;
        if (instance.remainingTicks <= 0) {
          this.instances.splice(i, 1);
          expired.push(def);
        }
      }
    }
    return { expired, dots, hots };
  }

  /** 聚合全部 buff 的效果（按层数相加） */
  aggregate(registry: ReadonlyMap<string, BuffDef>): AggregatedEffects {
    let damagePct = 0;
    let defensePct = 0;
    let speedPct = 0;
    let atkAdd = 0;
    let critAdd = 0;
    let superArmor = false;
    let stun = false;
    for (const instance of this.instances) {
      const def = registry.get(instance.defId);
      if (!def) continue;
      const s = instance.stacks;
      damagePct += (def.effects.damagePct ?? 0) * s;
      defensePct += (def.effects.defensePct ?? 0) * s;
      speedPct += (def.effects.speedPct ?? 0) * s;
      atkAdd += (def.effects.atkAdd ?? 0) * s;
      critAdd += (def.effects.critAdd ?? 0) * s;
      superArmor = superArmor || def.effects.superArmor === true;
      stun = stun || def.effects.stun === true;
    }
    return { damagePct, defensePct: Math.min(90, defensePct), speedPct, atkAdd, critAdd, superArmor, stun };
  }
}

export function createBuffRegistry(defs: readonly BuffDef[]): Map<string, BuffDef> {
  return new Map(defs.map((def) => [def.id, def] as const));
}
