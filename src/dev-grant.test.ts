import { describe, expect, it } from 'vitest';
import { DEV_GRANT_DEFAULT, devGrantAmount, installDevGrant } from './dev-grant';

describe('dev-grant · 开发期测试补给入口', () => {
  it('地址栏带 devgrant：按数量补给一次并抹掉参数（其它参数与 hash 保留）', () => {
    const calls: number[] = [];
    const scope: { __DNF70_DEV__?: unknown } = {};
    const replaced: string[] = [];
    const logs: string[] = [];
    installDevGrant({ grant: (amount) => { calls.push(amount); return ['role-1']; }, url: 'http://127.0.0.1:5173/?devgrant=500000000&x=1#/town', scope, replaceState: (url) => replaced.push(url), log: (message) => logs.push(message) });
    expect(calls).toEqual([500_000_000]);
    expect(replaced).toEqual(['/?x=1#/town']);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('role-1');
    expect(logs[0]).toContain('500000000');
  });

  it('devgrant 没写数量 / 不是合法数字：用缺省 5 亿；没有 devgrant 参数时不补给、不改地址', () => {
    expect(devGrantAmount('')).toBe(DEV_GRANT_DEFAULT);
    expect(devGrantAmount('abc')).toBe(DEV_GRANT_DEFAULT);
    expect(devGrantAmount('-5')).toBe(DEV_GRANT_DEFAULT);
    expect(devGrantAmount(null)).toBeNull();
    expect(devGrantAmount('1234.6')).toBe(1235);

    const calls: number[] = [];
    const replaced: string[] = [];
    const logs: string[] = [];
    installDevGrant({ grant: (amount) => { calls.push(amount); return []; }, url: 'http://127.0.0.1:5173/?devgrant', replaceState: (url) => replaced.push(url), log: (message) => logs.push(message) });
    expect(calls).toEqual([DEV_GRANT_DEFAULT]);
    expect(replaced).toEqual(['/']);
    expect(logs[0]).toContain('存档里还没有角色');

    calls.length = 0;
    replaced.length = 0;
    installDevGrant({ grant: (amount) => { calls.push(amount); return []; }, url: 'http://127.0.0.1:5173/?x=1', scope: {}, replaceState: (url) => replaced.push(url), log: (message) => logs.push(message) });
    expect(calls).toEqual([]);
    expect(replaced).toEqual([]);
  });

  it('控制台入口：__DNF70_DEV__.grant(n) 每次都转发给补给函数并返回角色 id', () => {
    const seen: number[] = [];
    const scope: { __DNF70_DEV__?: { grant(amount: number): readonly string[] } } = {};
    installDevGrant({ grant: (amount) => { seen.push(amount); return ['role-1', 'role-2']; }, url: 'http://127.0.0.1:5173/', scope });
    expect(scope.__DNF70_DEV__?.grant(7)).toEqual(['role-1', 'role-2']);
    expect(scope.__DNF70_DEV__?.grant(500_000_000)).toEqual(['role-1', 'role-2']);
    expect(seen).toEqual([7, 500_000_000]);
  });
});
