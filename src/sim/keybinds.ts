/**
 * 键位绑定（可自定义按键）· 纯规则层。
 *
 * 规则（main-design §3.3 / §7.1 2.12）：
 * - 键位表 = 动作 → 键码列表，与 input.ts 的 KeyMap 同构；规则层只认动作名。
 * - 改键冲突时与占用该键的动作**交换**（原版行为），不会产生重复绑定。
 * - 键位**按角色保存**（characters[].keybinds），从存档读入必须经过 normalizeKeybinds()。
 * - 本文件不访问浏览器 API；localStorage 读写放 src/ui/storage.ts。
 */

import { ACTIONS, DEFAULT_KEYMAP, type Action } from './input';

export type Keybinds = Readonly<Record<Action, readonly string[]>>;

export interface RebindResult {
  next: Keybinds;
  /** 与之交换的动作（新键原本被别的动作占用时才有） */
  swappedWith?: Action;
}

/** 默认键位（原版 DNF 默认，main-design §3.1）。每次返回新对象，可直接改。 */
export function defaultKeybinds(): Keybinds {
  const next = {} as Record<Action, string[]>;
  for (const action of ACTIONS) next[action] = [...DEFAULT_KEYMAP[action]];
  return next;
}

/** 合法键码：KeyboardEvent.code 的常用子集，或触屏虚拟键 virtual:<来源>:<动作> */
const CODE_RE =
  /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Space|Escape|Enter|Numpad[A-Za-z0-9]+|Shift(Left|Right)|Control(Left|Right)|Alt(Left|Right)|Backquote|Tab|Minus|Equal|virtual:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+)$/;

export function isKeyCode(code: unknown): code is string {
  return typeof code === 'string' && CODE_RE.test(code);
}

/** 占用某键码的动作（无则 undefined） */
export function actionForCode(k: Keybinds, code: string): Action | undefined {
  return ACTIONS.find((action) => k[action].includes(code));
}

/**
 * 把 action 改绑到 code（替换它原来的全部键）。code 已被其他动作占用时两者交换：
 * 对方拿到 action 原来的键。绑定到已有的键 = 原样返回。
 */
export function rebind(current: Keybinds, action: Action, code: string): RebindResult {
  if (!isKeyCode(code)) throw new Error(`rebind: 非法键码 ${String(code)}`);
  const next = { ...current, [action]: [code] } as Record<Action, readonly string[]>;
  const previous = current[action];
  const holder = actionForCode(current, code);
  if (holder !== undefined && holder !== action) {
    next[holder] = previous.length > 0 ? [...previous] : previous;
    return { next, swappedWith: holder };
  }
  return { next };
}

/** 校验，返回问题列表（空数组 = 合法） */
export function validateKeybinds(k: Keybinds): string[] {
  const errors: string[] = [];
  const seen = new Map<string, Action>();
  for (const action of ACTIONS) {
    const codes: unknown = k[action];
    if (!Array.isArray(codes) || codes.length === 0) {
      errors.push(`${action}: 至少需要 1 个键`);
      continue;
    }
    for (const code of codes) {
      if (!isKeyCode(code)) {
        errors.push(`${action}: 非法键码 ${String(code)}`);
        continue;
      }
      const owner = seen.get(code);
      if (owner !== undefined) errors.push(`${action}: 键 ${code} 与 ${owner} 重复`);
      else seen.set(code, action);
    }
  }
  for (const key of Object.keys(k)) if (!(ACTIONS as readonly string[]).includes(key)) errors.push(`未知动作 ${key}`);
  return errors;
}

/** 旧版默认键位签名（WASD + 1..6 / 7..=）：读档命中且未自定义时平滑升级到端游默认键位 */
const LEGACY_WASD_DEFAULT: Readonly<Partial<Record<Action, readonly string[]>>> = {
  left: ['KeyA'],
  right: ['KeyD'],
  up: ['KeyW'],
  down: ['KeyS'],
  skill1: ['Digit1'],
  skill2: ['Digit2'],
  skill3: ['Digit3'],
  skill4: ['Digit4'],
  skill5: ['Digit5'],
  skill6: ['Digit6'],
  skill7: ['Digit7'],
  skill8: ['Digit8'],
  skill9: ['Digit9'],
  skill10: ['Digit0'],
  skill11: ['Minus'],
  skill12: ['Equal'],
};

function isLegacyWasdDefault(k: Keybinds): boolean {
  for (const [action, expected] of Object.entries(LEGACY_WASD_DEFAULT) as [Action, readonly string[]][]) {
    const actual = k[action];
    if (actual.length !== expected.length || actual[0] !== expected[0]) return false;
  }
  return true;
}

/**
 * 从存档读入脏数据并修正为合法键位表：未知字段丢弃、非法键码丢弃、重复键码保留先出现的、
 * 缺失或清空的动作补默认键（默认键被占时与占用者交换，保证每个动作都有键且无重复）。
 * 若读入结果恰好为旧版默认 WASD + 数字键布局，自动平滑升级为端游默认方向键 + A..H / Q..Y。
 */
export function normalizeKeybinds(raw: unknown): Keybinds {
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const next = {} as Record<Action, string[]>;
  const ownerOf = new Map<string, Action>();

  const take = (action: Action, code: string): boolean => {
    const owner = ownerOf.get(code);
    if (owner !== undefined) return false;
    ownerOf.set(code, action);
    next[action].push(code);
    return true;
  };

  for (const action of ACTIONS) {
    next[action] = [];
    const codes = source[action];
    if (Array.isArray(codes)) for (const code of codes) if (isKeyCode(code)) take(action, code);
  }
  for (const action of ACTIONS) if (next[action].length === 0) fillDefault(action);
  if (isLegacyWasdDefault(next)) return defaultKeybinds();
  return next;

  /** 给空动作补默认键；默认键全被占时与第一个占用者交换（对方让出该键后只补空闲键，不再抢，必然终止） */
  function fillDefault(action: Action): void {
    const free = DEFAULT_KEYMAP[action].filter((code) => !ownerOf.has(code));
    if (free.length > 0) {
      for (const code of free) take(action, code);
      return;
    }
    const stolen = DEFAULT_KEYMAP[action][0]!;
    const owner = ownerOf.get(stolen)!;
    next[owner] = next[owner].filter((code) => code !== stolen);
    ownerOf.delete(stolen);
    take(action, stolen);
    if (next[owner].length === 0) take(owner, DEFAULT_KEYMAP[owner].find((code) => !ownerOf.has(code)) ?? fallbackCode());
  }

  /** 兜底键：空闲的小键盘数字 → 一定空闲的虚拟键 */
  function fallbackCode(): string {
    for (let i = 0; i < 10; i++) if (!ownerOf.has(`Numpad${i}`)) return `Numpad${i}`;
    let n = ownerOf.size;
    while (ownerOf.has(`virtual:normalize:${n}`)) n++;
    return `virtual:normalize:${n}`;
  }
}

const CODE_LABEL: Readonly<Record<string, string>> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Escape: 'Esc',
  Space: 'Space',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  Tab: 'Tab',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
};

/** 键帽文字：KeyA → A、ArrowLeft → ←、Space → Space、Numpad1 → 1；虚拟键显示动作名 */
export function keyLabel(code: string): string {
  const known = CODE_LABEL[code];
  if (known) return known;
  const virtual = /^virtual:[A-Za-z0-9_-]+:([A-Za-z0-9_-]+)$/.exec(code);
  if (virtual) return virtual[1]!;
  return code.replace(/^(Key|Digit|Numpad)/, '');
}

/** 某动作的全部键帽文字 */
export function keyLabels(k: Keybinds, action: Action): readonly string[] {
  return k[action].map(keyLabel);
}
