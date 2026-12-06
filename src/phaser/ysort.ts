/**
 * 2.5D 舞台投影。
 *
 * - 摆放：screenY = groundY + y - z（x 直接用世界 x）；
 * - 排序：按纵深 y 排（跳跃不改变遮挡关系，与 DNF 一致），影子永远在自己脚下那层之下。
 * 每帧表现层把实体的 y / z 写进 Placed，再调用 apply()。
 */

export interface Positionable {
  x: number;
  y: number;
  setDepth(depth: number): unknown;
}

export interface Placed {
  object: Positionable;
  /** 纵深（0 后 → 前） */
  y: number;
  /** 高度 */
  z: number;
  /** 深度微调（影子用负数压到自己身下） */
  depthOffset?: number;
}

export class StageProjection {
  private readonly items = new Set<Placed>();

  /** groundY：地面后缘（y=0）在屏幕上的 y 像素，随视口高度变化 */
  constructor(private readonly groundY: () => number) {}

  get size(): number {
    return this.items.size;
  }

  add(item: Placed): Placed {
    this.items.add(item);
    this.apply();
    return item;
  }

  remove(item: Placed): boolean {
    return this.items.delete(item);
  }

  apply(): void {
    const groundY = this.groundY();
    for (const item of this.items) {
      item.object.y = groundY + item.y - item.z;
      item.object.setDepth(Math.round(item.y) + (item.depthOffset ?? 0));
    }
  }
}
