import { inflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  WEAPON_ICON_MAX_COLORS,
  WEAPON_ICON_OUTLINE,
  WEAPON_ICON_PRESETS,
  WEAPON_ICON_SHAPES,
  paintWeaponIcon,
  renderWeaponIcon,
  weaponIconDataURL,
  type WeaponIconSize,
  type WeaponIconSpec,
} from './weapon-icon';

const SIZES: readonly WeaponIconSize[] = [64, 128];
const PRESETS = Object.entries(WEAPON_ICON_PRESETS);
const PNG_PREFIX = 'data:image/png;base64,';

/** Px 帧缓冲是小端 ABGR（高位 alpha）：按同样的布局拼出「不透明的某个 0xRRGGBB」 */
const packed = (hex: number): number => (0xff000000 | ((hex & 0xff) << 16) | (hex & 0xff00) | ((hex >> 16) & 0xff)) >>> 0;

function analyze(spec: WeaponIconSpec, size: WeaponIconSize) {
  const px = paintWeaponIcon(spec, size);
  const colors = new Set<number>();
  let opaque = 0;
  let minX: number = size;
  let minY: number = size;
  let maxX = -1;
  let maxY = -1;
  let tipX = 0;
  let tipY = 0;
  let tailX = 0;
  let tailY = 0;
  let clipped = false;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const value = px.buf[y * size + x]!;
      if ((value >>> 24) === 0) continue;
      opaque++;
      colors.add(value);
      if (x === 0 || y === 0 || x === size - 1 || y === size - 1) clipped = true;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      if (x - y > tipX - tipY) [tipX, tipY] = [x, y]; // 最靠右上
      if (x - y < tailX - tailY) [tailX, tailY] = [x, y]; // 最靠左下
    }
  }
  return { px, colors, opaque, clipped, box: [minX, minY, maxX, maxY] as const, tip: [tipX, tipY] as const, tail: [tailX, tailY] as const };
}

describe('weapon-icon · 像素武器图标绘制器', () => {
  it('预设 ≥ 10 把，五种形状都有', () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(10);
    for (const shape of WEAPON_ICON_SHAPES) expect(PRESETS.some(([, spec]) => spec.shape === shape), shape).toBe(true);
  });

  it('每个 preset 两档尺寸都不抛错、canvas 尺寸正确、dataURL 以 data:image/png 开头', () => {
    for (const [id, spec] of PRESETS) {
      for (const size of SIZES) {
        const canvas = renderWeaponIcon(spec, size);
        expect(canvas.width, `${id}@${size}`).toBe(size);
        expect(canvas.height, `${id}@${size}`).toBe(size);
        expect(weaponIconDataURL(spec, size).startsWith('data:image/png'), id).toBe(true);
      }
    }
    expect(weaponIconDataURL(PRESETS[0]![1]).startsWith(PNG_PREFIX)).toBe(true); // size 缺省 64
  });

  it('不同 spec 产出不同 dataURL；同一 spec 结果稳定', () => {
    const seen = new Map<string, string>();
    for (const [id, spec] of PRESETS) {
      for (const size of SIZES) {
        const url = weaponIconDataURL(spec, size);
        expect(url, `${id} 重复渲染`).toBe(weaponIconDataURL({ ...spec }, size));
        const owner = seen.get(url);
        expect(owner, `${id}@${size} 与 ${owner ?? ''} 撞图`).toBeUndefined();
        seen.set(url, `${id}@${size}`);
      }
    }
    // 同配色换形状 / 换标志元素，图都必须不同（accent 缺省与 'none' 等价，所以基准显式写 'none'）
    const base: WeaponIconSpec = { shape: 'katana', bladeColor: 0xb0202a, bladeColor2: 0x6a0f16, hiltColor: 0x2a2530, accent: 'none' };
    const variants = [
      ...WEAPON_ICON_SHAPES.map((shape): WeaponIconSpec => ({ ...base, shape })),
      ...(['flame', 'lightning', 'moon', 'blood', 'shadow'] as const).map((accent): WeaponIconSpec => ({ ...base, accent })),
    ];
    const urls = variants.map((spec) => weaponIconDataURL(spec, 64));
    expect(new Set(urls).size).toBe(variants.length);
  });

  it('每把图：背景透明且不贴边、剑尖朝右上、≤ 8 色、带 #1a1410 描边', () => {
    for (const [id, spec] of PRESETS) {
      for (const size of SIZES) {
        const result = analyze(spec, size);
        const tag = `${id}@${size}`;
        expect(result.clipped, `${tag} 四周应留白`).toBe(false);
        expect(result.opaque / (size * size), `${tag} 不应空白（不透明占比）`).toBeGreaterThan(0.07);
        expect(result.colors.size, `${tag} 用色`).toBeLessThanOrEqual(WEAPON_ICON_MAX_COLORS);
        expect(result.colors.has(packed(WEAPON_ICON_OUTLINE)), `${tag} 描边色`).toBe(true);
        const half = size / 2;
        expect(result.tip[0] >= half && result.tip[1] < half, `${tag} 剑尖应在右上`).toBe(true);
        expect(result.tail[0] < half && result.tail[1] >= half, `${tag} 柄尾应在左下`).toBe(true);
      }
    }
  });

  it('两档尺寸轮廓一致：128 的不透明包围盒 ÷2 与 64 相差 ≤ 2 逻辑像素', () => {
    for (const [id, spec] of PRESETS) {
      const small = analyze(spec, 64).box;
      const large = analyze(spec, 128).box;
      const scaled = [large[0] / 2, large[1] / 2, large[2] / 2, large[3] / 2];
      expect(scaled.every((v, i) => Math.abs(v - small[i]!) <= 2), `${id} 包围盒 ${small.join(',')} vs ${scaled.join(',')}`).toBe(true);
    }
  });

  it('无 DOM 兜底路径产出的 PNG 结构合法（签名 / IHDR / zlib 可解压 / 像素数对）', () => {
    for (const size of SIZES) {
      const bytes = Buffer.from(weaponIconDataURL(PRESETS[0]![1], size).slice(PNG_PREFIX.length), 'base64');
      expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
      expect(bytes.readUInt32BE(8)).toBe(13);
      expect(bytes.toString('latin1', 12, 16)).toBe('IHDR');
      expect(bytes.readUInt32BE(16)).toBe(size);
      expect(bytes.readUInt32BE(20)).toBe(size);
      expect(bytes[24]).toBe(8); // 位深
      expect(bytes[25]).toBe(6); // RGBA
      const idat: Buffer[] = [];
      let iend = false;
      for (let at = 8; at < bytes.length; ) {
        const length = bytes.readUInt32BE(at);
        const type = bytes.toString('latin1', at + 4, at + 8);
        if (type === 'IDAT') idat.push(Buffer.from(bytes.subarray(at + 8, at + 8 + length)));
        if (type === 'IEND') iend = true;
        at += length + 12;
      }
      expect(iend).toBe(true);
      expect(inflateSync(Buffer.concat(idat)).length).toBe((size * 4 + 1) * size);
    }
  });

  it('浏览器路径：document.createElement 建 canvas，putImageData 写入与 paintWeaponIcon 相同的像素', () => {
    const spec = PRESETS[0]![1];
    const written = new Uint8ClampedArray(64 * 64 * 4);
    let puts = 0;
    const ctx = {
      createImageData: (width: number, height: number): ImageData => ({ width, height, data: new Uint8ClampedArray(width * height * 4) } as ImageData),
      putImageData: (image: ImageData): void => {
        puts++;
        written.set(image.data);
      },
    };
    const canvas = { width: 0, height: 0, getContext: () => ctx, toDataURL: () => `${PNG_PREFIX}AAAA` };
    vi.stubGlobal('document', { createElement: () => canvas });
    try {
      expect(renderWeaponIcon(spec, 64)).toBe(canvas);
      expect([canvas.width, canvas.height, puts]).toEqual([64, 64, 1]);
      expect(weaponIconDataURL(spec)).toBe(`${PNG_PREFIX}AAAA`);
      expect(Buffer.from(written).equals(Buffer.from(paintWeaponIcon(spec, 64).data))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('尺寸只接受 64 / 128', () => {
    expect(() => renderWeaponIcon(PRESETS[0]![1], 32 as WeaponIconSize)).toThrow(RangeError);
    expect(() => weaponIconDataURL(PRESETS[0]![1], 256 as WeaponIconSize)).toThrow(RangeError);
  });
});
