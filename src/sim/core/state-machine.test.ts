import { describe, expect, it } from 'vitest';
import { BuffRuntime, createBuffRegistry, type BuffDef } from './buffs';
import { canTransition, isControllable, isStunned, setState } from './state-machine';
import type { CombatEntity } from './entity';

const registry = createBuffRegistry([
  { id: 'refresh', name: '刷新', durationTicks: 10, maxStacks: 1, stackMode: 'refresh', effects: { damagePct: 10 } },
  { id: 'stack', name: '叠层', durationTicks: 10, maxStacks: 3, stackMode: 'stack', effects: { damagePct: 5 } },
  { id: 'indep', name: '独立', durationTicks: 10, maxStacks: 1, stackMode: 'independent', effects: { atkAdd: 50 } },
  { id: 'dot', name: '持续伤害', durationTicks: 30, maxStacks: 1, stackMode: 'refresh', effects: {}, dotIntervalTicks: 10, dotDamage: 100 },
  { id: 'armor', name: '霸体', durationTicks: 20, maxStacks: 1, stackMode: 'refresh', effects: { superArmor: true } },
  { id: 'perm', name: '永久', durationTicks: 0, maxStacks: 1, stackMode: 'refresh', effects: { speedPct: 10 } },
]);

describe('状态机', () => {
  it('受控状态可进入攻击 / 技能 / 跳跃；死亡不可逆', () => {
    expect(canTransition('idle', 'attack')).toBe(true);
    expect(canTransition('move', 'skill')).toBe(true);
    expect(canTransition('attack', 'skill')).toBe(true);
    expect(canTransition('hit', 'idle')).toBe(true);
    expect(canTransition('airborne', 'down')).toBe(true);
    expect(canTransition('down', 'idle')).toBe(true);
    expect(canTransition('dead', 'idle')).toBe(false);
    expect(canTransition('skill', 'attack')).toBe(false);
    expect(canTransition('hit', 'attack')).toBe(false);
  });

  it('isControllable / isStunned 互斥覆盖全部状态', () => {
    for (const state of ['idle', 'move', 'jump'] as const) {
      expect(isControllable(state)).toBe(true);
      expect(isStunned(state)).toBe(false);
    }
    for (const state of ['hit', 'airborne', 'down', 'dead'] as const) {
      expect(isControllable(state)).toBe(false);
      expect(isStunned(state)).toBe(true);
    }
    expect(isControllable('attack')).toBe(false);
    expect(isStunned('attack')).toBe(false);
  });

  it('setState 重置计时并返回迁移；非法迁移返回 false', () => {
    const entity = { id: 1, state: 'idle', stateTicks: 7 } as unknown as CombatEntity;
    expect(setState(entity, 'idle')).toBe(false);
    expect(setState(entity, 'attack')).toEqual({ id: 1, from: 'idle', to: 'attack' });
    expect(entity.stateTicks).toBe(0);
    entity.stateTicks = 3;
    expect(setState(entity, 'move')).toBe(false);
    expect(entity.state).toBe('attack');
    expect(entity.stateTicks).toBe(3);
  });
});

describe('buff 运行时', () => {
  it('refresh：重复施加只刷新时长，层数保持 1', () => {
    const buffs = new BuffRuntime();
    buffs.add(registry.get('refresh') as BuffDef, 1);
    buffs.tick(registry);
    buffs.tick(registry);
    expect(buffs.remainingOf('refresh')).toBe(8);
    buffs.add(registry.get('refresh') as BuffDef, 1);
    expect(buffs.stacksOf('refresh')).toBe(1);
    expect(buffs.remainingOf('refresh')).toBe(10);
  });

  it('stack：每次施加 +1 层，最多 maxStacks，时长刷新', () => {
    const buffs = new BuffRuntime();
    const def = registry.get('stack') as BuffDef;
    buffs.add(def, 1);
    buffs.add(def, 1);
    buffs.add(def, 1);
    buffs.add(def, 1);
    expect(buffs.stacksOf('stack')).toBe(3);
    expect(buffs.aggregate(registry).damagePct).toBe(15);
  });

  it('independent：每个来源一份，同来源刷新', () => {
    const buffs = new BuffRuntime();
    const def = registry.get('indep') as BuffDef;
    buffs.add(def, 1);
    buffs.add(def, 2);
    buffs.add(def, 2);
    expect(buffs.size).toBe(2);
    expect(buffs.aggregate(registry).atkAdd).toBe(100);
  });

  it('到期自动移除并报告；永久 buff 不过期', () => {
    const buffs = new BuffRuntime();
    buffs.add(registry.get('refresh') as BuffDef, 1);
    buffs.add(registry.get('perm') as BuffDef, 1);
    let expired: BuffDef[] = [];
    for (let i = 0; i < 10; i++) expired = buffs.tick(registry).expired;
    expect(expired.map((def) => def.id)).toEqual(['refresh']);
    expect(buffs.has('refresh')).toBe(false);
    expect(buffs.has('perm')).toBe(true);
  });

  it('聚合：数值按层相加，标记取或，防御减伤上限 90', () => {
    const buffs = new BuffRuntime();
    buffs.add(registry.get('stack') as BuffDef, 1);
    buffs.add(registry.get('armor') as BuffDef, 1);
    const agg = buffs.aggregate(registry);
    expect(agg.damagePct).toBe(5);
    expect(agg.superArmor).toBe(true);
    const big = createBuffRegistry([{ id: 'def', name: '防御', durationTicks: 5, maxStacks: 10, stackMode: 'stack', effects: { defensePct: 40 } }]);
    const b2 = new BuffRuntime();
    const d = big.get('def') as BuffDef;
    b2.add(d, 1);
    b2.add(d, 1);
    b2.add(d, 1);
    expect(b2.aggregate(big).defensePct).toBe(90);
  });

  it('持续伤害按间隔跳，层数放大', () => {
    const buffs = new BuffRuntime();
    buffs.add(registry.get('dot') as BuffDef, 1);
    const damages: number[] = [];
    for (let i = 0; i < 25; i++) for (const dot of buffs.tick(registry).dots) damages.push(dot.damage);
    expect(damages).toEqual([100, 100]);
  });

  it('removeByFlag 只移除带标记的 buff', () => {
    const buffs = new BuffRuntime();
    buffs.add(registry.get('armor') as BuffDef, 1);
    buffs.add(registry.get('stack') as BuffDef, 1);
    buffs.removeByFlag('superArmor', registry);
    expect(buffs.has('armor')).toBe(false);
    expect(buffs.has('stack')).toBe(true);
  });
});
