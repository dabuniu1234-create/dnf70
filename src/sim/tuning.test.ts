import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING_DEFINITIONS, TUNING_IDS, coerceValue, defaultTuningValues, parseTuningFile, resolveTuning } from './tuning';

describe('调参表（纯规则层）', () => {
  it('默认定义：5~10 项，id 合法，数值在范围内，布尔项无范围', () => {
    expect(DEFAULT_TUNING_DEFINITIONS.length).toBeGreaterThanOrEqual(5);
    expect(DEFAULT_TUNING_DEFINITIONS.length).toBeLessThanOrEqual(10);
    const ids = new Set<string>();
    for (const def of DEFAULT_TUNING_DEFINITIONS) {
      expect(def.id).toMatch(/^[a-zA-Z][a-zA-Z0-9._-]*$/);
      expect(ids.has(def.id)).toBe(false);
      ids.add(def.id);
      expect(def.label.length).toBeGreaterThan(0);
      expect(def.label.length).toBeLessThanOrEqual(80);
      if (typeof def.value === 'number') {
        expect(def.min).toBeTypeOf('number');
        expect(def.max).toBeTypeOf('number');
        expect(def.value).toBeGreaterThanOrEqual(def.min as number);
        expect(def.value).toBeLessThanOrEqual(def.max as number);
      } else {
        expect(def.min).toBeUndefined();
        expect(def.max).toBeUndefined();
      }
    }
  });

  it('默认值映射到具名字段', () => {
    const resolved = resolveTuning(defaultTuningValues());
    expect(resolved.moveSpeed).toBe(320);
    expect(resolved.jumpHeight).toBe(160);
    expect(resolved.gravity).toBe(2200);
    expect(resolved.showReadout).toBe(true);
  });

  it('解析合法文件：按 id 取值', () => {
    const parsed = parseTuningFile({ schemaVersion: 1, values: [{ id: TUNING_IDS.moveSpeed, value: 400 }, { id: TUNING_IDS.showReadout, value: false }] });
    expect(parsed.errors).toEqual([]);
    expect(parsed.values[TUNING_IDS.moveSpeed]).toBe(400);
    expect(parsed.values[TUNING_IDS.showReadout]).toBe(false);
    expect(resolveTuning(parsed.values).moveSpeed).toBe(400);
    expect(resolveTuning(parsed.values).showReadout).toBe(false);
  });

  it('越界的数值被夹到范围内，类型错误回退默认并记录', () => {
    const parsed = parseTuningFile({
      schemaVersion: 1,
      values: [
        { id: TUNING_IDS.moveSpeed, value: 99_999 },
        { id: TUNING_IDS.showReadout, value: 'yes' },
        { id: TUNING_IDS.gravity, value: Number.NaN },
      ],
    });
    expect(parsed.values[TUNING_IDS.moveSpeed]).toBe(700);
    expect(parsed.values[TUNING_IDS.showReadout]).toBe(true);
    expect(parsed.values[TUNING_IDS.gravity]).toBe(2200);
    expect(parsed.errors).toHaveLength(2);
  });

  it('未知 id 与残缺项被忽略；整个文件不是对象时全部回退默认', () => {
    const parsed = parseTuningFile({ schemaVersion: 2, values: [{ id: 'nope.what', value: 1 }, { value: 1 }] });
    expect(parsed.errors.length).toBeGreaterThanOrEqual(3);
    expect(resolveTuning(parsed.values)).toEqual(resolveTuning(defaultTuningValues()));
    expect(parseTuningFile(null).errors).toHaveLength(1);
    expect(parseTuningFile(null).values).toEqual(defaultTuningValues());
  });

  it('coerceValue 规则', () => {
    const speed = DEFAULT_TUNING_DEFINITIONS.find((d) => d.id === TUNING_IDS.moveSpeed) as (typeof DEFAULT_TUNING_DEFINITIONS)[number];
    expect(coerceValue(speed, 100)).toBe(100);
    expect(coerceValue(speed, 1)).toBe(100);
    expect(coerceValue(speed, '300')).toBeUndefined();
    expect(coerceValue(speed, Number.POSITIVE_INFINITY)).toBeUndefined();
  });

  it('resolveTuning 对缺失 / 类型错误的字段回退默认', () => {
    const resolved = resolveTuning({ [TUNING_IDS.moveSpeed]: 'fast' as unknown as number, [TUNING_IDS.gravity]: 0 });
    expect(resolved.moveSpeed).toBe(320);
    expect(resolved.gravity).toBe(1);
  });
});
