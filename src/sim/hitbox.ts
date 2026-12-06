/**
 * 三轴命中判定 · 纯规则层。
 *
 * 约定：命中 = 横向(x)重叠 ∧ 纵深(y)重叠 ∧ 高度(z)重叠。
 * 盒子用「中心 + 半宽」表示，z 用底/顶两个高度表示，便于画调试框。
 */

export interface Box3 {
  /** 中心 x（横向） */
  cx: number;
  /** 中心 y（纵深） */
  cy: number;
  /** 横向半宽 */
  hw: number;
  /** 纵深半深 */
  hd: number;
  /** 底部高度 */
  z0: number;
  /** 顶部高度 */
  z1: number;
}

export function box3(cx: number, cy: number, hw: number, hd: number, z0: number, z1: number): Box3 {
  if (!(hw >= 0 && hd >= 0 && z1 >= z0)) throw new Error(`box3: 非法尺寸 ${cx},${cy},${hw},${hd},${z0},${z1}`);
  return { cx, cy, hw, hd, z0, z1 };
}

export function overlapsX(a: Box3, b: Box3): boolean {
  return Math.abs(a.cx - b.cx) < a.hw + b.hw;
}

export function overlapsY(a: Box3, b: Box3): boolean {
  return Math.abs(a.cy - b.cy) < a.hd + b.hd;
}

export function overlapsZ(a: Box3, b: Box3): boolean {
  return a.z0 < b.z1 && b.z0 < a.z1;
}

/** 三轴同时重叠才命中 */
export function boxesOverlap(a: Box3, b: Box3): boolean {
  return overlapsX(a, b) && overlapsY(a, b) && overlapsZ(a, b);
}

/** 平移盒子（不修改入参） */
export function offsetBox(box: Box3, dx: number, dy: number, dz: number): Box3 {
  return { ...box, cx: box.cx + dx, cy: box.cy + dy, z0: box.z0 + dz, z1: box.z1 + dz };
}

/**
 * 朝向攻击框：从角色前缘（offset）向前伸出 reach，宽度 hw 对称于攻击者中心纵深。
 * facing = 1 朝右 / -1 朝左。
 */
export function facingBox(attacker: Box3, facing: 1 | -1, reach: number, z0: number, z1: number, offset = 0): Box3 {
  const startX = attacker.cx + facing * (attacker.hw + offset);
  const cx = startX + (facing * reach) / 2;
  return box3(cx, attacker.cy, reach / 2, attacker.hd, z0, z1);
}
