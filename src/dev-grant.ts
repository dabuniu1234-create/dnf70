/**
 * 开发期测试补给（只在 dev 构建挂载：main.ts 的 `import.meta.env.DEV` 分支；生产构建里整段被摇掉）。
 *
 * - `?devgrant=<数量>`（缺省 5 亿）：把存档里全部角色的金币 / 点券 / 炉岩碳 / 矛盾设为该数量；
 * - `?devplus=<等级>`（缺省 +15）：把存档里全部角色身上穿戴的装备一律设为 +等级（红字装备走增幅）；
 * - 两个参数可以同时带；处理完都从地址栏抹掉（补给是「设为」，重复触发也无害）；
 * - 控制台随时再来一次：`__DNF70_DEV__.grant(<数量>)` / `__DNF70_DEV__.maxGear(<等级>)`。
 * 正常玩法不依赖它；都走 SaveStore（先备份后写主档），不绕过存档校验。
 */

export const DEV_GRANT_DEFAULT = 500_000_000;
export const DEV_PLUS_DEFAULT = 15;

export interface DevToolsOptions {
  /** 金币 / 点券 / 炉岩碳 / 矛盾补给；返回被改动的角色 id */
  readonly grant: (amount: number) => readonly string[];
  /** 身上装备设为 +等级；返回每个角色改了哪些部位 */
  readonly maxGear: (level: number) => Readonly<Record<string, readonly unknown[]>>;
  /** 当前页面地址（缺省 location.href；测试注入） */
  readonly url?: string;
  readonly scope?: { __DNF70_DEV__?: unknown };
  /** 改写地址栏（缺省 history.replaceState；测试注入） */
  readonly replaceState?: (url: string) => void;
  readonly log?: (message: string) => void;
}

export interface DevToolsBridge {
  grant(amount: number): readonly string[];
  maxGear(level: number): Readonly<Record<string, readonly unknown[]>>;
}

/** 参数 → 数值（没有参数 = null；有参数但没写 / 不是合法非负数 → 缺省值），四舍五入 */
function amountOf(raw: string | null, fallback: number): number | null {
  if (raw === null) return null;
  if (raw.trim() === '') return fallback;
  const amount = Number(raw);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount) : fallback;
}

/** 地址栏 devgrant → 金额 */
export const devGrantAmount = (raw: string | null): number | null => amountOf(raw, DEV_GRANT_DEFAULT);
/** 地址栏 devplus → 强化 / 增幅等级 */
export const devPlusLevel = (raw: string | null): number | null => amountOf(raw, DEV_PLUS_DEFAULT);

/** 挂载 `__DNF70_DEV__`；地址栏带 devgrant / devplus 时立刻补给并抹掉参数。返回挂上的对象 */
export function installDevTools(options: DevToolsOptions): DevToolsBridge {
  const bridge: DevToolsBridge = { grant: (amount) => options.grant(amount), maxGear: (level) => options.maxGear(level) };
  const scope = options.scope ?? (globalThis as { __DNF70_DEV__?: unknown });
  scope.__DNF70_DEV__ = bridge;

  const log = options.log ?? ((message: string) => console.info(message));
  const page = new URL(options.url ?? globalThis.location.href);
  let touched = false;

  const amount = devGrantAmount(page.searchParams.get('devgrant'));
  if (amount !== null) {
    const ids = options.grant(amount);
    log(`[devgrant] 已把 ${ids.length} 个角色（${ids.join('、') || '存档里还没有角色'}）的金币 / 点券 / 炉岩碳 / 矛盾设为 ${amount}`);
    page.searchParams.delete('devgrant');
    touched = true;
  }

  const level = devPlusLevel(page.searchParams.get('devplus'));
  if (level !== null) {
    const changes = options.maxGear(level);
    const names = Object.keys(changes);
    const pieces = names.reduce((sum, id) => sum + changes[id]!.length, 0);
    log(`[devplus] 已把 ${names.length} 个角色（${names.join('、') || '存档里还没有角色'}）身上 ${pieces} 件装备设为 +${level}`);
    page.searchParams.delete('devplus');
    touched = true;
  }

  if (touched) (options.replaceState ?? ((url: string) => globalThis.history.replaceState(null, '', url)))(page.pathname + page.search + page.hash);
  return bridge;
}

declare global {
  interface Window {
    __DNF70_DEV__?: DevToolsBridge;
  }
}
