/**
 * 武器图鉴 · 图标桥（契约 docs/design/weapon-codex-contract.md §3）。
 *
 * - 像素图标由 src/phaser/pixel/weapon-icon.ts（图标线并行开发）导出 `weaponIconDataURL(spec, size)`：64×64（列表）/ 128×128（详情）。
 * - 该模块可能还没落地：这里用 import.meta.glob 惰性加载——文件不存在时表为空，构建 / 测试 / 面板都不受影响；
 *   落地后的下一次构建（或 dev 热更新）自动接上，图鉴不用改代码。
 * - 未就绪 / 加载失败 / 单张渲染抛错时用占位（纯色方块 + 名称首字）；渲染器就绪后通知已打开的面板重画。
 * - src/ui 不直接依赖 phaser（layering.test.ts 守护）：这里只按文件路径动态 import 绘制模块，不 import 'phaser'。
 * - 测试或宿主可以用 registerWeaponIconRenderer() 直接注入渲染器（优先于文件加载）。
 */

import { codexItemId, type WeaponCodexEntry, type WeaponIconSpec } from '../data/equipment/codex';
import { equipmentFrame, itemIconFor } from '../data/icons';

/** 契约的两档尺寸：64 = 列表，128 = 详情 */
export type WeaponIconSize = 64 | 128;

export type WeaponIconRenderer = (spec: WeaponIconSpec, size: WeaponIconSize) => string;

/** 契约模块的加载器表：文件落地后为 1 项，否则为空对象 */
const ICON_MODULES = import.meta.glob<Partial<Record<'weaponIconDataURL', unknown>>>('../phaser/pixel/weapon-icon.ts');

let renderer: WeaponIconRenderer | null = null;
let loading: Promise<WeaponIconRenderer | null> | null = null;
const cache = new Map<string, string>();
const listeners = new Set<() => void>();

/** 注册渲染器（null = 退回占位）；返回取消函数。注入的渲染器优先于从文件加载的 */
export function registerWeaponIconRenderer(next: WeaponIconRenderer | null): void {
  renderer = next;
  cache.clear();
  for (const listener of listeners) listener();
}

/** 渲染器就绪（或被替换）时回调；返回取消函数 */
export function onWeaponIconRendererReady(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前是否已有可用的渲染器（测试 / 诊断用） */
export function weaponIconRendererReady(): boolean {
  return renderer !== null;
}

/** 加载契约模块（幂等）；文件不存在或加载失败都返回 null */
export function loadWeaponIconRenderer(): Promise<WeaponIconRenderer | null> {
  if (renderer) return Promise.resolve(renderer);
  if (!loading) {
    loading = (async () => {
      for (const [path, load] of Object.entries(ICON_MODULES)) {
        try {
          const module = await load();
          const raw = module.weaponIconDataURL;
          if (typeof raw !== 'function') {
            console.warn(`[codex] ${path} 没有导出 weaponIconDataURL(spec, size)，图鉴使用占位图标`);
            continue;
          }
          const next: WeaponIconRenderer = (spec, size) => raw(spec, size);
          renderer = next;
          cache.clear();
          for (const listener of listeners) listener();
          return next;
        } catch (error) {
          console.warn('[codex] 武器图标模块加载失败，图鉴使用占位图标', error);
        }
      }
      return null;
    })();
  }
  return loading;
}

/**
 * 某把武器在指定尺寸下的图标 dataURL（PNG）：渲染器可用就用它，否则占位。
 * 同步返回（占位先上），渲染器就绪后 onWeaponIconRendererReady 的订阅方重取即可。
 */
export function weaponIconURL(entry: WeaponCodexEntry, size: WeaponIconSize): string {
  const id = codexItemId(entry.id);
  if (equipmentFrame(id) !== undefined) return itemIconFor({ id });
  void loadWeaponIconRenderer();
  const current = renderer;
  const key = `${current ? 'icon' : 'fallback'}|${size}|${entry.id}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let url = '';
  if (current) {
    try {
      const made = current(entry.icon, size);
      if (typeof made === 'string' && made.startsWith('data:image/')) url = made;
    } catch (error) {
      console.warn(`[codex] ${entry.name} 的像素图标渲染失败，使用占位`, error);
    }
  }
  if (!url) url = placeholderWeaponIconURL(entry.icon, entry.name, size);
  cache.set(key, url);
  return url;
}

// ---------------------------------------------------------------- 占位：纯色方块 + 名称首字

const placeholderCache = new Map<string, string>();

/** 占位图标：主色方块（上左高光 / 下右副色）+ 名称首字；16×16 像素格放大到目标尺寸 */
export function placeholderWeaponIconURL(spec: WeaponIconSpec, name: string, size: WeaponIconSize): string {
  const key = `${size}|${spec.bladeColor}|${spec.bladeColor2 ?? ''}|${spec.hiltColor}|${name}`;
  const hit = placeholderCache.get(key);
  if (hit !== undefined) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const unit = size / 16;
  const rect = (x: number, y: number, w: number, h: number, fill: string): void => {
    ctx.fillStyle = fill;
    ctx.fillRect(Math.round(x * unit), Math.round(y * unit), Math.round(w * unit), Math.round(h * unit));
  };
  const main = spec.bladeColor;
  const edge = spec.bladeColor2 ?? mix(spec.hiltColor, 0x000000, 0.25);
  rect(0, 0, 16, 16, '#0e121a');
  rect(2, 2, 12, 12, css(main));
  rect(2, 2, 12, 1, css(mix(main, 0xffffff, 0.38)));
  rect(2, 2, 1, 12, css(mix(main, 0xffffff, 0.38)));
  rect(2, 13, 12, 1, css(edge));
  rect(13, 2, 1, 12, css(edge));
  // 柄色小条：提示这是一把武器
  rect(2, 11, 5, 2, css(spec.hiltColor));

  const glyph = Array.from(name.trim())[0] ?? '?';
  const fontSize = Math.round(size * 0.46);
  ctx.font = `700 ${fontSize}px "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(2, size / 32);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.strokeText(glyph, size / 2, size / 2 + unit);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(glyph, size / 2, size / 2 + unit);

  const url = canvas.toDataURL('image/png');
  placeholderCache.set(key, url);
  return url;
}

function css(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

/** 颜色混合：t = 0 取 a，t = 1 取 b */
function mix(a: number, b: number, t: number): number {
  const channel = (shift: number): number => {
    const ca = (a >> shift) & 0xff;
    const cb = (b >> shift) & 0xff;
    return Math.round(ca + (cb - ca) * t);
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}
