/**
 * flow.devGrantWallet（测试补给，仅 dev 入口 src/dev-grant.ts 调用）。
 * flow 是进程内单例：node 下没有 localStorage，SaveStore 不落盘（persistent = false），这里只动它的内存主档。
 */

import { describe, expect, it } from 'vitest';
import { MATERIAL } from '../data/equipment';
import { flow } from './flow';

describe('flow.devGrantWallet · 测试补给', () => {
  it('把存档里全部角色的金币 / 点券 / 炉岩碳 / 矛盾设为给定值；衣柜已缓存时缓存与主档同步；没点名的材料不动', () => {
    expect(flow.save.persistent).toBe(false);
    flow.save.ensureCharacter('swordmaster', '测试剑魂');
    // 先把衣柜读进 flow 的缓存，并给一个不同的点券数：补给要同时改到缓存和主档
    flow.wardrobeFor('swordmaster').cera = 3;
    const bag = flow.bagFor('swordmaster');
    bag.addMaterial(MATERIAL.wuse, 9);
    const wuseBefore = bag.wallet.materials[MATERIAL.wuse];

    const ids = flow.devGrantWallet(500_000_000);

    expect(ids).toContain('swordmaster');
    expect(bag.wallet).toMatchObject({ gold: 500_000_000 });
    expect(bag.wallet.materials).toMatchObject({ [MATERIAL.luyan]: 500_000_000, [MATERIAL.maodun]: 500_000_000, [MATERIAL.wuse]: wuseBefore });
    expect(flow.wardrobeFor('swordmaster').cera).toBe(500_000_000);
    expect(flow.save.progressOf('swordmaster')?.wardrobe?.cera).toBe(500_000_000);
    expect(flow.save.data.characters.find((character) => character.id === 'swordmaster')?.gold).toBe(500_000_000);

    // 再补给一次是「设为」不是「加」；负数 / 小数夹取到 0
    flow.devGrantWallet(-5.7);
    expect(bag.wallet.gold).toBe(0);
    expect(flow.wardrobeFor('swordmaster').cera).toBe(0);
  });
});
