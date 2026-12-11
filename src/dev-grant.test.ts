import { describe, expect, it } from 'vitest';
import { DEV_GRANT_DEFAULT, DEV_PLUS_DEFAULT, devGrantAmount, devPlusLevel, installDevTools } from './dev-grant';

function harness(url: string) {
  const calls: string[] = [];
  const scope: { __DNF70_DEV__?: { grant(amount: number): readonly string[]; maxGear(level: number): Readonly<Record<string, readonly unknown[]>> } } = {};
  const replaced: string[] = [];
  const logs: string[] = [];
  installDevTools({
    grant: (amount) => { calls.push(`grant:${amount}`); return ['role-1']; },
    maxGear: (level) => { calls.push(`maxGear:${level}`); return { 'role-1': [{ slot: 'weapon' }] }; },
    url,
    scope,
    replaceState: (next) => replaced.push(next),
    log: (message) => logs.push(message),
  });
  return { calls, scope, replaced, logs };
}

describe('dev-grant · 开发期测试补给入口', () => {
  it('devgrant：按数量补给一次并抹掉参数（其它参数与 hash 保留）', () => {
    const h = harness('http://127.0.0.1:5173/?devgrant=500000000&x=1#/town');
    expect(h.calls).toEqual(['grant:500000000']);
    expect(h.replaced).toEqual(['/?x=1#/town']);
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).toContain('role-1');
    expect(h.logs[0]).toContain('500000000');
  });

  it('devplus：身上装备设为 +等级并抹掉参数；没写等级用缺省 15', () => {
    const h = harness('http://127.0.0.1:5173/?devplus=12');
    expect(h.calls).toEqual(['maxGear:12']);
    expect(h.replaced).toEqual(['/']);
    expect(h.logs[0]).toContain('[devplus]');
    expect(h.logs[0]).toContain('+12');
    expect(h.logs[0]).toContain('1 件装备');

    const dflt = harness('http://127.0.0.1:5173/?devplus');
    expect(dflt.calls).toEqual([`maxGear:${DEV_PLUS_DEFAULT}`]);
  });

  it('devgrant 与 devplus 同时带：两样都做，只改一次地址', () => {
    const h = harness('http://127.0.0.1:5173/?devgrant=500000000&devplus=15');
    expect(h.calls).toEqual(['grant:500000000', 'maxGear:15']);
    expect(h.replaced).toEqual(['/']);
    expect(h.logs.map((text) => /^\[\w+\]/.exec(text)?.[0])).toEqual(['[devgrant]', '[devplus]']);
  });

  it('参数没写数值 / 不是合法数字：用缺省值；两个参数都没有时不补给、不改地址', () => {
    expect(devGrantAmount('')).toBe(DEV_GRANT_DEFAULT);
    expect(devGrantAmount('abc')).toBe(DEV_GRANT_DEFAULT);
    expect(devGrantAmount('-5')).toBe(DEV_GRANT_DEFAULT);
    expect(devGrantAmount(null)).toBeNull();
    expect(devGrantAmount('1234.6')).toBe(1235);
    expect(devPlusLevel('x')).toBe(DEV_PLUS_DEFAULT);
    expect(devPlusLevel(null)).toBeNull();
    expect(DEV_PLUS_DEFAULT).toBe(15);

    const h = harness('http://127.0.0.1:5173/?x=1');
    expect(h.calls).toEqual([]);
    expect(h.replaced).toEqual([]);
    expect(h.logs).toEqual([]);
  });

  it('控制台入口：grant / maxGear 每次都转发给补给函数并返回结果', () => {
    const h = harness('http://127.0.0.1:5173/');
    expect(h.scope.__DNF70_DEV__?.grant(7)).toEqual(['role-1']);
    expect(h.scope.__DNF70_DEV__?.maxGear(15)).toEqual({ 'role-1': [{ slot: 'weapon' }] });
    expect(h.calls).toEqual(['grant:7', 'maxGear:15']);
  });
});
