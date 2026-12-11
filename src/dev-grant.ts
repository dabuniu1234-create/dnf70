/**
 * 开发期测试补给（只在 dev 构建挂载：main.ts 的 `import.meta.env.DEV` 分支；生产构建里整段被摇掉）。
 *
 * - 打开 `?devgrant=<数量>`（数量缺省 5 亿）：启动时把存档里全部角色的金币 / 点券 / 炉岩碳 / 矛盾设为该数量，
 *   然后把参数从地址栏抹掉（补给是「设为」，重复触发也无害）；
 * - 控制台随时再来一次：`__DNF70_DEV__.grant(<数量>)`。
 * 正常玩法不依赖它；实现走 SaveStore.setWallet（先备份后写主档），不绕过存档校验。
 */

export const DEV_GRANT_DEFAULT = 500_000_000;

export interface DevGrantOptions {
  /** 执行补给；返回被改动的角色 id */
  readonly grant: (amount: number) => readonly string[];
  /** 当前页面地址（缺省 location.href；测试注入） */
  readonly url?: string;
  readonly scope?: { __DNF70_DEV__?: unknown };
  /** 改写地址栏（缺省 history.replaceState；测试注入） */
  readonly replaceState?: (url: string) => void;
  readonly log?: (message: string) => void;
}

export interface DevGrantBridge {
  grant(amount: number): readonly string[];
}

/** 地址栏上的 devgrant 参数 → 金额（没有参数 = null；有参数但没写 / 不是合法非负数 → 缺省 5 亿） */
export function devGrantAmount(raw: string | null): number | null {
  if (raw === null) return null;
  if (raw.trim() === '') return DEV_GRANT_DEFAULT;
  const amount = Number(raw);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount) : DEV_GRANT_DEFAULT;
}

/** 挂载 `__DNF70_DEV__`；地址栏带 devgrant 时立刻补给一次并抹掉参数。返回挂上的对象 */
export function installDevGrant(options: DevGrantOptions): DevGrantBridge {
  const bridge: DevGrantBridge = { grant: (amount) => options.grant(amount) };
  const scope = options.scope ?? (globalThis as { __DNF70_DEV__?: unknown });
  scope.__DNF70_DEV__ = bridge;

  const page = new URL(options.url ?? globalThis.location.href);
  const amount = devGrantAmount(page.searchParams.get('devgrant'));
  if (amount === null) return bridge;
  const ids = options.grant(amount);
  (options.log ?? ((message: string) => console.info(message)))(`[devgrant] 已把 ${ids.length} 个角色（${ids.join('、') || '存档里还没有角色'}）的金币 / 点券 / 炉岩碳 / 矛盾设为 ${amount}`);
  page.searchParams.delete('devgrant');
  (options.replaceState ?? ((url: string) => globalThis.history.replaceState(null, '', url)))(page.pathname + page.search + page.hash);
  return bridge;
}

declare global {
  interface Window {
    __DNF70_DEV__?: DevGrantBridge;
  }
}
