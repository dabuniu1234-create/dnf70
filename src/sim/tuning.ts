/**
 * 调参表 · 纯规则层部分。
 *
 * - 这里只定义「有哪些可调项、默认值、范围」以及解析 / 取值；
 * - 浏览器侧的 fetch 与 window.__OHMYGAME_TUNING__ 在 src/tuning.ts；
 * - public/tuning.json 是 DEFAULT_TUNING_DEFINITIONS 的镜像（改默认值时两处同步，
 *   标签用中文，≤80 字）。
 *
 * 规则层只消费 resolveTuning() 返回的具名字段，不认识字符串 id。
 */

export type TuningValue = number | boolean;

export interface TuningDefinition {
  readonly id: string;
  readonly label: string;
  readonly value: TuningValue;
  /** 数值项必填；布尔项省略 */
  readonly min?: number;
  readonly max?: number;
  /** 滑块步长，可选，规则层不强制 */
  readonly step?: number;
}

export const TUNING_IDS = {
  moveSpeed: 'player.moveSpeed',
  depthSpeed: 'player.depthSpeed',
  jumpHeight: 'player.jumpHeight',
  gravity: 'world.gravity',
  accel: 'player.accel',
  hitStopMs: 'combat.hitStopMs',
  knockbackDistance: 'combat.knockbackDistance',
  cameraLerp: 'camera.followLerp',
  showReadout: 'debug.showReadout',
} as const;

export type TuningValues = Readonly<Record<string, TuningValue>>;

export const DEFAULT_TUNING_DEFINITIONS: readonly TuningDefinition[] = [
  { id: TUNING_IDS.moveSpeed, label: '横向移速（像素/秒）', value: 320, min: 100, max: 700, step: 10 },
  { id: TUNING_IDS.depthSpeed, label: '纵深移速（像素/秒）', value: 200, min: 80, max: 500, step: 10 },
  { id: TUNING_IDS.jumpHeight, label: '跳跃高度（像素）', value: 160, min: 60, max: 400, step: 10 },
  { id: TUNING_IDS.gravity, label: '重力（像素/秒²）', value: 2200, min: 600, max: 6000, step: 100 },
  { id: TUNING_IDS.accel, label: '起步加速度（像素/秒²）', value: 2600, min: 400, max: 12000, step: 100 },
  { id: TUNING_IDS.hitStopMs, label: '命中顿帧（毫秒，预留）', value: 60, min: 0, max: 200, step: 5 },
  { id: TUNING_IDS.knockbackDistance, label: '击退距离（像素，预留）', value: 120, min: 0, max: 400, step: 10 },
  { id: TUNING_IDS.cameraLerp, label: '镜头跟随平滑（0.02~0.5）', value: 0.12, min: 0.02, max: 0.5, step: 0.01 },
  { id: TUNING_IDS.showReadout, label: '显示调试读数', value: true },
];

/** 规则层实际消费的具名参数。 */
export interface ResolvedTuning {
  /** 横向移速 像素/秒 */
  moveSpeed: number;
  /** 纵深移速 像素/秒 */
  depthSpeed: number;
  /** 跳跃高度 像素（起跳速度由 高度 + 重力 反推） */
  jumpHeight: number;
  /** 重力 像素/秒² */
  gravity: number;
  /** 起步 / 停步加速度 像素/秒² */
  accel: number;
  /** 命中顿帧 毫秒（战斗模块消费） */
  hitStopMs: number;
  /** 击退距离 像素（战斗模块消费） */
  knockbackDistance: number;
  /** 镜头跟随平滑系数 */
  cameraLerp: number;
  /** 是否显示调试读数 */
  showReadout: boolean;
}

export function defaultTuningValues(): Record<string, TuningValue> {
  const values: Record<string, TuningValue> = {};
  for (const def of DEFAULT_TUNING_DEFINITIONS) values[def.id] = def.value;
  return values;
}

export function definitionOf(id: string, defs: readonly TuningDefinition[] = DEFAULT_TUNING_DEFINITIONS): TuningDefinition | undefined {
  return defs.find((def) => def.id === id);
}

/**
 * 按定义校正单个值：数值项必须是有限数并夹到 [min,max]；布尔项必须类型一致。
 * 不合法返回 undefined（调用方回退默认值）。
 */
export function coerceValue(def: TuningDefinition, raw: unknown): TuningValue | undefined {
  if (typeof def.value === 'boolean') {
    return typeof raw === 'boolean' ? raw : undefined;
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  let value = raw;
  if (typeof def.min === 'number' && value < def.min) value = def.min;
  if (typeof def.max === 'number' && value > def.max) value = def.max;
  return value;
}

export interface ParsedTuning {
  values: Record<string, TuningValue>;
  /** 每条非法项的说明；空数组表示文件完全合法 */
  errors: string[];
}

/** 解析 public/tuning.json 的内容。永远返回可用值：非法项回退默认。 */
export function parseTuningFile(json: unknown, defs: readonly TuningDefinition[] = DEFAULT_TUNING_DEFINITIONS): ParsedTuning {
  const values = defaultTuningValues();
  const errors: string[] = [];
  if (!isRecord(json) || !Array.isArray(json.values)) {
    errors.push('tuning 文件缺少 values 数组');
    return { values, errors };
  }
  if (json.schemaVersion !== 1) errors.push(`schemaVersion 应为 1，实际 ${String(json.schemaVersion)}`);
  for (const item of json.values) {
    if (!isRecord(item) || typeof item.id !== 'string') {
      errors.push('存在缺少 id 的调参项，已忽略');
      continue;
    }
    const def = definitionOf(item.id, defs);
    if (!def) {
      errors.push(`未知调参项 ${item.id}，已忽略`);
      continue;
    }
    const coerced = coerceValue(def, item.value);
    if (coerced === undefined) {
      errors.push(`${item.id} 的值 ${JSON.stringify(item.value)} 不合法，回退默认 ${String(def.value)}`);
      continue;
    }
    values[def.id] = coerced;
  }
  return { values, errors };
}

/** 字符串 id → 具名字段。缺失或类型错误的字段回退默认。 */
export function resolveTuning(values: TuningValues): ResolvedTuning {
  const defaults = defaultTuningValues();
  const pick = (id: string): TuningValue => {
    const raw = values[id];
    return raw === undefined ? (defaults[id] as TuningValue) : raw;
  };
  const num = (id: string): number => {
    const v = pick(id);
    return typeof v === 'number' && Number.isFinite(v) ? v : (defaults[id] as number);
  };
  const bool = (id: string): boolean => {
    const v = pick(id);
    return typeof v === 'boolean' ? v : (defaults[id] as boolean);
  };
  return {
    moveSpeed: num(TUNING_IDS.moveSpeed),
    depthSpeed: num(TUNING_IDS.depthSpeed),
    jumpHeight: num(TUNING_IDS.jumpHeight),
    gravity: Math.max(1, num(TUNING_IDS.gravity)),
    accel: Math.max(1, num(TUNING_IDS.accel)),
    hitStopMs: num(TUNING_IDS.hitStopMs),
    knockbackDistance: num(TUNING_IDS.knockbackDistance),
    cameraLerp: Math.min(1, Math.max(0, num(TUNING_IDS.cameraLerp))),
    showReadout: bool(TUNING_IDS.showReadout),
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}
