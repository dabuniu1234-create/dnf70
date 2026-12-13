import { describe, expect, it } from 'vitest';
import { createEventBus, type SimEvents } from '../sim/events';
import { COMBO_WINDOW_TICKS, createRunTracker } from './run-stats';

describe('run-stats（进本统计）', () => {
  it('连击：窗口内累加，超窗重新从 1 计，记录最高值', () => {
    const events = createEventBus<SimEvents>();
    const tracker = createRunTracker(events, 1, { clearKills: 99, onClear: () => {}, onDeath: () => {} });
    const hit = (tick: number, attacker = 1, target = 2, damage = 100) =>
      events.emit('combat:hit', { attackerId: attacker, targetId: target, skillId: 'a', hitIndex: 0, tick, x: 0, y: 0, z: 0, damage, crit: false, killed: false, hitstopTicks: 0, targetState: 'hit' });
    hit(0);
    hit(60);
    hit(60 + COMBO_WINDOW_TICKS);
    expect(tracker.stats.combo).toBe(3);
    expect(tracker.stats.comboDamage).toBe(300);
    hit(60 + COMBO_WINDOW_TICKS * 2 + 1);
    expect(tracker.stats.combo).toBe(1);
    expect(tracker.stats.maxCombo).toBe(3);
    expect(tracker.stats.hits).toBe(4);
    expect(tracker.stats.damageDealt).toBe(400);
    expect(tracker.stats.comboDamage).toBe(100);
    // 被打：目标是我
    hit(500, 2, 1, 50);
    expect(tracker.stats.damageTaken).toBe(50);
    expect(tracker.stats.comboDamage).toBe(100);
    expect(tracker.stats.hitsTaken).toBe(1);
    expect(tracker.stats.combo).toBe(1);
    tracker.dispose();
  });

  it('击倒达到目标触发 onClear（只一次，之后不再结算）', () => {
    const events = createEventBus<SimEvents>();
    let clears = 0;
    const tracker = createRunTracker(events, 7, {
      clearKills: 2,
      onClear: () => {
        clears++;
      },
      onDeath: () => {},
    });
    events.emit('entity:died', { id: 3, kind: 'dummy', x: 0, y: 0, z: 0 });
    events.emit('entity:died', { id: 4, kind: 'enemy', x: 0, y: 0, z: 0 });
    events.emit('entity:died', { id: 5, kind: 'enemy', x: 0, y: 0, z: 0 });
    expect(tracker.stats.kills).toBe(3);
    expect(tracker.stats.cleared).toBe(true);
    expect(clears).toBe(1);
    tracker.dispose();
  });

  it('玩家死亡触发 onDeath（只一次；别的玩家实体不算）', () => {
    const events = createEventBus<SimEvents>();
    let deaths = 0;
    const tracker = createRunTracker(events, 7, {
      clearKills: 99,
      onClear: () => {},
      onDeath: () => {
        deaths++;
      },
    });
    events.emit('entity:died', { id: 9, kind: 'player', x: 0, y: 0, z: 0 });
    expect(tracker.stats.dead).toBe(false);
    events.emit('entity:died', { id: 7, kind: 'player', x: 0, y: 0, z: 0 });
    events.emit('entity:died', { id: 7, kind: 'player', x: 0, y: 0, z: 0 });
    expect(tracker.stats.dead).toBe(true);
    expect(deaths).toBe(1);
    tracker.dispose();
  });

  it('用时与连击空闲按世界 tick 推算；dispose 后不再统计', () => {
    const events = createEventBus<SimEvents>();
    const tracker = createRunTracker(events, 1, { clearKills: 99, onClear: () => {}, onDeath: () => {} });
    tracker.setTick(1000);
    expect(tracker.stats.elapsedTicks).toBe(0);
    tracker.setTick(1300);
    expect(tracker.stats.elapsedTicks).toBe(300);
    events.emit('combat:hit', { attackerId: 1, targetId: 2, skillId: 'a', hitIndex: 0, tick: 1300, x: 0, y: 0, z: 0, damage: 1, crit: false, killed: false, hitstopTicks: 0, targetState: 'hit' });
    tracker.setTick(1360);
    expect(tracker.stats.comboIdleTicks).toBe(60);
    tracker.setTick(1300 + COMBO_WINDOW_TICKS * 3);
    expect(tracker.stats.comboIdleTicks).toBe(COMBO_WINDOW_TICKS);
    tracker.dispose();
    events.emit('combat:hit', { attackerId: 1, targetId: 2, skillId: 'a', hitIndex: 0, tick: 9999, x: 0, y: 0, z: 0, damage: 1, crit: false, killed: false, hitstopTicks: 0, targetState: 'hit' });
    expect(tracker.stats.hits).toBe(1);
  });
});
