/**
 * 区域效果（纯函数 tickZone）：预警 → 生效 → 结束；三轴判定（跳起躲低矮冲击波、换纵深躲拳头）、阵营、追踪 / 跟随 / 位移、
 * 多段结算与同段去重、倒地保护、钩子。
 */

import { describe, expect, it } from 'vitest';
import { CombatWorld } from '../combat/combat';
import type { CombatEntity } from '../core/entity';
import { createRng } from '../rng';
import { defaultTuningValues, resolveTuning } from '../tuning';
import type { ActiveZone, ZoneSpec } from './schema';
import { createZone, isInsideZone, tickZone, type ZoneHooks } from './zones';

interface Rig {
  world: CombatWorld;
  hero: CombatEntity;
  owner: CombatEntity;
}

function rig(): Rig {
  const world = new CombatWorld({ tuning: resolveTuning(defaultTuningValues()), rng: createRng(1), skills: new Map(), buffs: [] });
  const hero = world.spawn({ kind: 'player', name: '英雄', pos: { x: 300, y: 70 }, stats: { hp: 1000, maxHp: 1000, defense: 0 }, body: { hw: 16, hd: 8, z0: 0, z1: 60 } });
  const owner = world.spawn({ kind: 'enemy', name: '怪', pos: { x: 0, y: 70 }, stats: { hp: 100, maxHp: 100, physicalAtk: 1000, defense: 0 } });
  return { world, hero, owner };
}

const HIT = { damageType: 'true' as const, damageFlat: 100, hitstunTicks: 0, hitstopTicks: 0 };

function zone(r: Rig, spec: Partial<ZoneSpec> = {}): ActiveZone {
  return createZone(
    {
      kind: 'test',
      ownerId: r.owner.id,
      team: 'enemy',
      x: 300,
      y: 70,
      radius: 60,
      z0: 0,
      z1: 140,
      telegraphTicks: 0,
      ticks: 1,
      hitInterval: 1,
      hit: HIT,
      ...spec,
    },
    1,
  );
}

describe('区域 · 生命周期', () => {
  it('预警 tick 内只倒数不结算；预警结束的那一拍生效（每拍对区域内敌人结算一次）并结束', () => {
    const r = rig();
    const active = zone(r, { telegraphTicks: 10 });
    expect(active.telegraphRemaining).toBe(10);
    for (let i = 0; i < 10; i++) expect(tickZone(active, r.world).fired).toBe(false);
    expect(r.hero.hp).toBe(1000);
    expect(active.telegraphRemaining).toBe(0);
    const result = tickZone(active, r.world);
    expect(result).toEqual({ fired: true, ended: true });
    expect(r.hero.hp).toBe(900);
  });

  it('onZoneFired 每次结算后回调一次（自爆怪靠它自毁）', () => {
    const r = rig();
    let fired = 0;
    const hooks: ZoneHooks = {
      onZoneFired: () => fired++,
    };
    const active = zone(r, { ticks: 60, hitInterval: 15 });
    for (let i = 0; i < 60; i++) tickZone(active, r.world, hooks);
    expect(fired).toBe(4);
    expect(r.hero.hp).toBe(600);
  });

  it('归属者离开世界（被移除）时不再结算', () => {
    const r = rig();
    const active = zone(r);
    r.world.remove(r.owner.id);
    tickZone(active, r.world);
    expect(r.hero.hp).toBe(1000);
  });
});

describe('区域 · 三轴判定', () => {
  it('高度：冲击波只到 30——跳到 100 躲得过；10 躲不过；受击框底 60 以上也打不到', () => {
    const low = (r: Rig): ActiveZone => zone(r, { kind: 'shockwave', radius: 1600, z1: 30 });
    const jumping = rig();
    jumping.hero.pos.z = 100;
    tickZone(low(jumping), jumping.world);
    expect(jumping.hero.hp).toBe(1000);

    const lowJump = rig();
    lowJump.hero.pos.z = 10;
    tickZone(low(lowJump), lowJump.world);
    expect(lowJump.hero.hp).toBe(900);

    const high = rig();
    high.hero.pos.z = 60; // 受击框 60…120，区域 0…30
    tickZone(low(high), high.world);
    expect(high.hero.hp).toBe(1000);
  });

  it('纵深：换一条纵深（超出半径 + 半深）就打不到；横向同理', () => {
    const far = rig();
    far.hero.pos.y = 200; // |200 − 70| = 130 > 60 + 8
    tickZone(zone(far), far.world);
    expect(far.hero.hp).toBe(1000);

    const edge = rig();
    edge.hero.pos.y = 120; // 50 ≤ 68
    tickZone(zone(edge), edge.world);
    expect(edge.hero.hp).toBe(900);

    const wide = rig();
    wide.hero.pos.x = 400; // 100 > 60 + 16
    tickZone(zone(wide), wide.world);
    expect(wide.hero.hp).toBe(1000);
    expect(isInsideZone(zone(wide), wide.hero)).toBe(false);
    expect(isInsideZone(zone(wide), rig().hero)).toBe(true);
  });

  it('阵营：只打与区域归属不同阵营的实体（敌方区域不打怪；玩家区域不打玩家）', () => {
    const r = rig();
    const mate = r.world.spawn({ kind: 'enemy', name: '同伴', pos: { x: 300, y: 70 }, stats: { hp: 500, maxHp: 500 } });
    const enemyZone = zone(r);
    tickZone(enemyZone, r.world);
    expect(mate.hp).toBe(500);
    expect(r.hero.hp).toBe(900);

    const playerZone = zone(r, { team: 'player', ownerId: r.hero.id });
    tickZone(playerZone, r.world);
    expect(mate.hp).toBe(400);
    expect(r.hero.hp).toBe(900); // 玩家的区域不打玩家
    expect(r.owner.hp).toBe(100); // 站在 0，不在区域内
  });

  it('倒地保护：玩家倒地时不吃区域伤害（避免被连在墙角起身即死）', () => {
    const r = rig();
    r.hero.state = 'down';
    tickZone(zone(r), r.world);
    expect(r.hero.hp).toBe(1000);
  });
});

describe('区域 · 追踪 / 跟随 / 位移', () => {
  it('追踪拳头：预警前 trackHeroTicks 拍跟着玩家走，之后锁定不动（走开就打不到）', () => {
    const r = rig();
    const active = zone(r, { kind: 'fist', radius: 60, telegraphTicks: 12, trackHeroTicks: 4 });
    for (let i = 0; i < 4; i++) {
      r.hero.pos.x += 10;
      r.hero.pos.y += 5;
      tickZone(active, r.world);
      expect(active.x).toBe(r.hero.pos.x);
      expect(active.y).toBe(r.hero.pos.y);
    }
    const lockedX = active.x;
    const lockedY = active.y;
    for (let i = 0; i < 8; i++) {
      r.hero.pos.x += 30;
      tickZone(active, r.world);
    }
    expect(active.x).toBe(lockedX);
    expect(active.y).toBe(lockedY);
    tickZone(active, r.world);
    expect(r.hero.hp).toBe(1000); // 锁定点离玩家 240 px

    const stays = rig();
    const active2 = zone(stays, { kind: 'fist', telegraphTicks: 12, trackHeroTicks: 4 });
    for (let i = 0; i < 13; i++) tickZone(active2, stays.world);
    expect(stays.hero.hp).toBe(900);
  });

  it('跟随归属者（自爆引信跟着自爆怪走）', () => {
    const r = rig();
    const active = zone(r, { kind: 'explosion', telegraphTicks: 5, followOwnerId: r.owner.id, radius: 90 });
    r.owner.pos.x = 250;
    r.owner.pos.y = 60;
    tickZone(active, r.world);
    expect(active.x).toBe(250);
    expect(active.y).toBe(60);
  });

  it('生效期间按 vx / vy 匀速漂移（龙卷）；不设则原地', () => {
    const r = rig();
    const moving = zone(r, { kind: 'tornado', ticks: 10, hitInterval: 999, vx: 120, vy: 60 });
    tickZone(moving, r.world);
    expect(moving.x).toBeCloseTo(302, 6);
    expect(moving.y).toBeCloseTo(71, 6);
    const still = zone(r, { ticks: 5, hitInterval: 999 });
    tickZone(still, r.world);
    expect(still.x).toBe(300);
  });
});
