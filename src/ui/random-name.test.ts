import { describe, expect, it } from 'vitest';
import { CHARACTER_LIST } from '../data/characters';
import { CHARACTER_NAME_POOLS, pickRandomCharacterName } from './random-name';

describe('CHARACTER_NAME_POOLS & pickRandomCharacterName', () => {
  it('每个职业都拥有足够多且不超过 8 字的候选名', () => {
    for (const c of CHARACTER_LIST) {
      const pool = CHARACTER_NAME_POOLS[c.id];
      expect(pool.length).toBeGreaterThanOrEqual(8);
      for (const name of pool) {
        expect(name.trim().length).toBeGreaterThan(0);
        expect(name.length).toBeLessThanOrEqual(8);
      }
    }
  });

  it('传入 exclude 时尽量返回不重复的新角色名', () => {
    for (const c of CHARACTER_LIST) {
      const pool = CHARACTER_NAME_POOLS[c.id];
      const picked = pickRandomCharacterName(c.id, pool[0], () => 0);
      expect(picked).not.toBe(pool[0]);
      expect(pool).toContain(picked);
    }
  });

  it('支持注入 rand 进行确定性抽样', () => {
    const pool = CHARACTER_NAME_POOLS.swordmaster;
    expect(pickRandomCharacterName('swordmaster', undefined, () => 0)).toBe(pool[0]);
    expect(pickRandomCharacterName('swordmaster', undefined, () => 0.9999)).toBe(pool[pool.length - 1]);
  });
});
