/**
 * 输入映射 · 纯规则层。
 *
 * 物理按键（KeyboardEvent.code）与触屏虚拟键都先映射为「动作名」，
 * 规则层只看 InputFrame（moveX/moveY/各动作是否按下或刚按下），不认识具体按键。
 *
 * 改键 = 换一份 KeyMap（动作 → 多个备选键码）。默认 DEFAULT_KEYMAP 与
 * docs/design/70/main-design.md §3 的键位表一致。
 */

export const ACTIONS = [
  'left',
  'right',
  'up',
  'down',
  'attack',
  'jump',
  'recover',
  'skill1',
  'skill2',
  'skill3',
  'skill4',
  'skill5',
  'skill6',
  'skill7',
  'skill8',
  'skill9',
  'skill10',
  'skill11',
  'skill12',
  /** 指令技能槽（第 13 格，默认 Z） */
  'command',
  /** 宠物攻击（一期预留） */
  'pet',
  'inventory',
  'skillPanel',
  'map',
  /** 武器图鉴（J，只读；战斗与城镇都能开） */
  'codex',
  'pause',
  'confirm',
] as const;

export type Action = (typeof ACTIONS)[number];

/** 动作 → 键码列表（KeyboardEvent.code，或触屏用的 virtual:<来源>:<动作>）。任一按下即生效。 */
export type KeyMap = Readonly<Record<Action, readonly string[]>>;

/** 动作的中文名（改键面板用） */
export const ACTION_LABELS: Readonly<Record<Action, string>> = {
  left: '左移',
  right: '右移',
  up: '后移',
  down: '前移',
  attack: '普通攻击',
  jump: '跳跃',
  recover: '受身',
  skill1: '技能快捷栏 1',
  skill2: '技能快捷栏 2',
  skill3: '技能快捷栏 3',
  skill4: '技能快捷栏 4',
  skill5: '技能快捷栏 5',
  skill6: '技能快捷栏 6',
  skill7: '技能快捷栏 7',
  skill8: '技能快捷栏 8',
  skill9: '技能快捷栏 9',
  skill10: '技能快捷栏 10',
  skill11: '技能快捷栏 11',
  skill12: '技能快捷栏 12',
  command: '指令技能',
  pet: '宠物攻击',
  inventory: '背包',
  skillPanel: '技能窗口',
  map: '状态窗口 / 选图',
  codex: '武器图鉴',
  pause: '菜单',
  confirm: '确认',
};

/**
 * 默认键位（经典 DNF 端游布局）：
 * ↑ ↓ ← → 移动、X 普通攻击、C 跳跃、Space 受身蹲伏、
 * A S D F G H 技能快捷栏 1（下排）、Q W E R T Y 技能快捷栏 2（上排）、
 * Z 指令技能、V 宠物攻击、1/2 血蓝药水（战斗场景快捷道具栏）、
 * I 背包、K 技能窗口、M 状态窗口 / 选图、J 武器图鉴、Esc 菜单。
 * 改键后的键位表按角色保存（src/sim/keybinds.ts）。
 */
export const DEFAULT_KEYMAP: KeyMap = {
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  attack: ['KeyX'],
  jump: ['KeyC'],
  recover: ['Space'],
  skill1: ['KeyA'],
  skill2: ['KeyS'],
  skill3: ['KeyD'],
  skill4: ['KeyF'],
  skill5: ['KeyG'],
  skill6: ['KeyH'],
  skill7: ['KeyQ'],
  skill8: ['KeyW'],
  skill9: ['KeyE'],
  skill10: ['KeyR'],
  skill11: ['KeyT'],
  skill12: ['KeyY'],
  command: ['KeyZ'],
  pet: ['KeyV'],
  inventory: ['KeyI'],
  skillPanel: ['KeyK'],
  map: ['KeyM'],
  codex: ['KeyJ'],
  pause: ['Escape'],
  confirm: ['Enter', 'NumpadEnter'],
};

/** 一帧规则步看到的输入快照 */
export interface InputFrame {
  /** -1 左 / 0 / 1 右 */
  moveX: -1 | 0 | 1;
  /** -1 后（远离镜头）/ 0 / 1 前（靠近镜头） */
  moveY: -1 | 0 | 1;
  held: ReadonlySet<Action>;
  /** 本步刚按下的动作（边沿） */
  pressed: ReadonlySet<Action>;
}

export interface InputState {
  /** 当前按住的每个键码 → 动作 */
  readonly held: Map<string, Action>;
  /** 至少一个键按住的动作 */
  readonly down: Set<Action>;
  /** 本步内刚按下的动作，endStep() 清空 */
  readonly pressed: Set<Action>;
}

export function createInputState(): InputState {
  return { held: new Map(), down: new Set(), pressed: new Set() };
}

/** 键码 → 动作；未绑定返回 undefined */
export function actionForCode(code: string, map: KeyMap = DEFAULT_KEYMAP): Action | undefined {
  for (const action of ACTIONS) {
    if (map[action].includes(code)) return action;
  }
  return undefined;
}

/** 键按下。返回命中的动作（系统重复触发的 keydown 不会再次产生边沿）。 */
export function pressCode(state: InputState, code: string, map: KeyMap = DEFAULT_KEYMAP): Action | undefined {
  const action = actionForCode(code, map);
  if (action === undefined) return undefined;
  return pressMapped(state, code, action);
}

/** 键抬起。返回它原来对应的动作（无则 undefined）。同一动作还有别的键按住时保持按下。 */
export function releaseCode(state: InputState, code: string): Action | undefined {
  const action = state.held.get(code);
  if (action === undefined) return undefined;
  state.held.delete(code);
  if (!hasHeldCodeFor(state, action)) state.down.delete(action);
  return action;
}

/** 虚拟按键（触屏 / 手柄映射）按下：用 virtual:<来源>:<动作> 作为键码，走同一套状态。 */
export function pressAction(state: InputState, action: Action, source = 'touch'): void {
  pressMapped(state, `virtual:${source}:${action}`, action);
}

export function releaseAction(state: InputState, action: Action, source = 'touch'): void {
  releaseCode(state, `virtual:${source}:${action}`);
}

/** 失焦等场景：全部松开 */
export function releaseAll(state: InputState): void {
  state.held.clear();
  state.down.clear();
}

export function isDown(state: InputState, action: Action): boolean {
  return state.down.has(action);
}

export function wasPressed(state: InputState, action: Action): boolean {
  return state.pressed.has(action);
}

/** 组合出规则步使用的帧 */
export function readFrame(state: InputState): InputFrame {
  const axis = (negative: Action, positive: Action): -1 | 0 | 1 => {
    const n = state.down.has(negative);
    const p = state.down.has(positive);
    if (n === p) return 0;
    return n ? -1 : 1;
  };
  return {
    moveX: axis('left', 'right'),
    moveY: axis('up', 'down'),
    held: state.down,
    pressed: state.pressed,
  };
}

/** 规则步结束：清空「刚按下」边沿 */
export function endStep(state: InputState): void {
  state.pressed.clear();
}

function pressMapped(state: InputState, code: string, action: Action): Action {
  if (state.held.has(code)) return action; // 系统重复 keydown：保持按住，不产生新边沿
  state.held.set(code, action);
  if (!state.down.has(action)) {
    state.down.add(action);
    state.pressed.add(action);
  }
  return action;
}

function hasHeldCodeFor(state: InputState, action: Action): boolean {
  for (const heldAction of state.held.values()) {
    if (heldAction === action) return true;
  }
  return false;
}
