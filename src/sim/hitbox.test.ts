import { describe, expect, it } from 'vitest';
import { box3, boxesOverlap, facingBox, offsetBox, overlapsX, overlapsY, overlapsZ } from './hitbox';

// 角色站在地面：横向 ±16，纵深 ±8，高 0~48
const hero = box3(100, 70, 16, 8, 0, 48);

describe('三轴命中判定', () => {
  it('完全重叠 → 命中', () => {
    expect(boxesOverlap(hero, box3(110, 75, 16, 8, 0, 48))).toBe(true);
  });

  it('横向重叠但纵深错开 → 不命中（DNF 式「隔着一条街」）', () => {
    const enemy = box3(110, 120, 16, 8, 0, 48);
    expect(overlapsX(hero, enemy)).toBe(true);
    expect(overlapsY(hero, enemy)).toBe(false);
    expect(boxesOverlap(hero, enemy)).toBe(false);
  });

  it('横向、纵深重叠但高度错开（跳跃越过低攻击）→ 不命中', () => {
    const lowAttack = box3(110, 70, 16, 8, 0, 20);
    const airborneHero = box3(110, 70, 16, 8, 24, 72);
    expect(overlapsX(airborneHero, lowAttack)).toBe(true);
    expect(overlapsY(airborneHero, lowAttack)).toBe(true);
    expect(overlapsZ(airborneHero, lowAttack)).toBe(false);
    expect(boxesOverlap(airborneHero, lowAttack)).toBe(false);
  });

  it('横向刚好相接不算重叠；高度区间用开区间', () => {
    expect(overlapsX(hero, box3(131, 70, 16, 8, 0, 48))).toBe(true); // |Δx|=31 < 32
    expect(overlapsX(hero, box3(132, 70, 16, 8, 0, 48))).toBe(false); // |Δx|=32，刚相接
    expect(overlapsZ(box3(0, 0, 1, 1, 0, 20), box3(0, 0, 1, 1, 20, 40))).toBe(false); // 顶=底 刚相接
  });

  it('朝向攻击框：从身体前缘向前伸出 reach', () => {
    const right = facingBox(hero, 1, 40, 0, 48);
    expect(right.cx).toBe(100 + 16 + 20);
    expect(right.hw).toBe(20);
    const left = facingBox(hero, -1, 40, 0, 48);
    expect(left.cx).toBe(100 - 16 - 20);
    expect(boxesOverlap(right, box3(150, 70, 4, 4, 0, 40))).toBe(true);
    expect(boxesOverlap(left, box3(150, 70, 4, 4, 0, 40))).toBe(false);
  });

  it('offsetBox 平移不修改原盒子', () => {
    const moved = offsetBox(hero, 10, 5, 3);
    expect(moved).toEqual({ cx: 110, cy: 75, hw: 16, hd: 8, z0: 3, z1: 51 });
    expect(hero.cx).toBe(100);
  });

  it('非法尺寸抛错', () => {
    expect(() => box3(0, 0, -1, 1, 0, 10)).toThrow();
    expect(() => box3(0, 0, 1, 1, 10, 0)).toThrow();
  });
});
