import { describe, expect, it } from 'vitest';
import {
  buyCashGoods,
  CASH_CATALOG,
  CASH_TAB_DEFS,
  createInitialWardrobeState,
  equipCashGoods,
  findCashGoods,
  INITIAL_CERA,
  isCashItemEquipped,
} from '../data/cash-shop';
import { EQUIPMENT_REGISTRY, MATERIAL } from '../data/equipment';
import { createRng } from '../sim/rng';
import { EquipmentBag, previewEnhance } from '../sim/equipment';
import { compareItemWithEquipped, createEpic12Bag } from './inventory-data';
import {
  clearSkillSlot,
  createInitialSkillTree,
  maxSpForLevel,
  placeSkillInSlot,
  resetSkillTree,
  skillAutoLearn,
  skillCatalogFor,
  skillDown,
  skillUp,
  syncSkillTreeLevel,
  toggleCommandLock,
  totalFullSkillSp,
} from './skill-tree-data';

describe('createEpic12Bag · +12 全身史诗与对比', () => {
  it('三职业均穿戴 +12 史诗武器与星辉战甲/苍穹星陨史诗套装，材料带强化保护券', () => {
    const smBag = createEpic12Bag('swordmaster');
    expect(smBag.loadout.weapon?.itemId).toBe('ss_qiannian');
    expect(smBag.loadout.weapon?.enhance).toBe(12);
    expect(smBag.loadout.top?.enhance).toBe(12);
    expect(smBag.loadout.necklace?.enhance).toBe(12);
    expect(smBag.wallet.materials[MATERIAL.enhanceGuard]).toBe(5);
    expect(smBag.loadoutResult().setCounts).toEqual({ set_ss_dawn_armor: 5, set_ss_star_acc: 3 });

    const bzBag = createEpic12Bag('berserker');
    expect(bzBag.loadout.weapon?.itemId).toBe('ss_duanhun');
    expect(bzBag.loadout.weapon?.enhance).toBe(12);

    const asBag = createEpic12Bag('asura');
    expect(asBag.loadout.weapon?.itemId).toBe('ss_wuying');
    expect(asBag.loadout.weapon?.enhance).toBe(12);
  });

  it('compareItemWithEquipped：背包白/蓝上衣比 +12 史诗弱，返回 worse 与负数差值', () => {
    const bag = createEpic12Bag('swordmaster');
    const blueTop = bag.list().find((item) => item.itemId === 'ar_blue60_heavy_top');
    expect(blueTop).toBeDefined();
    const cmp = compareItemWithEquipped(blueTop!, bag);
    expect(cmp.verdict).toBe('worse');
    expect(cmp.scoreDelta).toBeLessThan(0);
    expect(cmp.equippedName).toContain('星辉战甲胸甲');
  });
});

describe('强化 +12 → +13 成功率与失败规则', () => {
  it('previewEnhance 展示 +12→+13 成功率 50%；失败规则恒为 drop（只降 1 级，不破碎）', () => {
    const bag = createEpic12Bag('swordmaster');
    const weapon = bag.loadout.weapon!;
    const def = EQUIPMENT_REGISTRY.items.get(weapon.itemId)!;
    const prev = previewEnhance(weapon, def, bag.wallet);
    expect(prev.ok).toBe(true);
    expect(prev.target).toBe(13);
    expect(prev.rate).toBe(50);
    expect(prev.failure).toBe('drop');
    expect(prev.ignoreNow).toBe(232);
    expect(prev.ignoreNext).toBe(292);
  });

  it('+12→+13 失败：只降到 +11，装备不碎，保护券不动（用户 2026-12-11 定，与增幅同口径）', () => {
    const bag = createEpic12Bag('swordmaster');
    const uid = bag.loadout.weapon!.uid;
    const baseRng = createRng(1);
    const failRng = { ...baseRng, chance: () => false };
    const guardsBefore = bag.wallet.materials[MATERIAL.enhanceGuard] ?? 0;

    const res = bag.enhance(uid, failRng);
    expect(res.outcome).toBe('drop');
    expect(bag.loadout.weapon?.uid).toBe(uid);
    expect(bag.loadout.weapon?.enhance).toBe(11);
    expect(bag.wallet.materials[MATERIAL.enhanceGuard]).toBe(guardsBefore);
  });
});

describe('技能树加点 / 指令锁 / 技能栏配置', () => {
  it('支持升级 / 降级 / 一键加点 / 重置返还 SP', () => {
    const tree = createInitialSkillTree('swordmaster');
    const target = skillCatalogFor('swordmaster').find((n) => n.id === 'sm_badao')!;
    const sp0 = tree.sp;
    const lv0 = tree.levels[target.id] ?? 0;

    expect(skillUp(tree, target.id).ok).toBe(true);
    expect(tree.levels[target.id]).toBe(lv0 + 1);
    expect(tree.sp).toBe(sp0 - target.spCost);

    expect(skillDown(tree, target.id).ok).toBe(true);
    expect(tree.levels[target.id]).toBe(lv0);
    expect(tree.sp).toBe(sp0);

    const auto = skillAutoLearn(tree);
    expect(auto.count).toBeGreaterThan(0);
    expect(auto.spentSp).toBeGreaterThan(0);

    const reset = resetSkillTree(tree);
    expect(reset.refundedSp).toBeGreaterThan(0);
    expect(tree.sp).toBe(tree.maxSp);
  });

  it('支持指令锁定与技能栏放置/交换/清空', () => {
    const tree = createInitialSkillTree('asura');
    const lock1 = toggleCommandLock(tree, 'as_dilie');
    expect(lock1.locked).toBe(true);
    const lock2 = toggleCommandLock(tree, 'as_dilie');
    expect(lock2.locked).toBe(false);

    expect(clearSkillSlot(tree, 5)).toBe(true);
    expect(tree.slots[5]).toBe('');
    expect(placeSkillInSlot(tree, 5, 'as_dilie').ok).toBe(true);
    expect(tree.slots[5]).toBe('as_dilie');
  });

  it('SP 随等级 1→70 提升，70 级达到最大且满足放弃一个 35/40 级技能后其余全部点满', () => {
    for (const cid of ['swordmaster', 'berserker', 'asura'] as const) {
      const sp1 = maxSpForLevel(cid, 1);
      const sp35 = maxSpForLevel(cid, 35);
      const sp70 = maxSpForLevel(cid, 70);
      expect(sp1).toBeLessThan(sp35);
      expect(sp35).toBeLessThan(sp70);

      const full = totalFullSkillSp(cid);
      const dropMax = Math.max(
        ...skillCatalogFor(cid)
          .filter((n) => !n.isPassive && (n.learnLv === 35 || n.learnLv === 40))
          .map((n) => (n.maxLv - n.minLv) * n.spCost),
      );
      expect(sp70).toBe(full - dropMax);
    }

    // 1 级角色升级到 70 级（例如吃满级胶囊）自动同步补足 SP
    const tree = createInitialSkillTree('swordmaster', undefined, 1);
    const spBefore = tree.sp;
    syncSkillTreeLevel(tree, 70);
    expect(tree.maxSp).toBe(maxSpForLevel('swordmaster', 70));
    expect(tree.sp).toBeGreaterThan(spBefore + 9000);
  });
});

describe('点券商城购买与试穿衣柜', () => {
  it('购买时装整套、宠物与光环后自动穿戴并扣减点券；消耗品发放到背包', () => {
    const wardrobe = createInitialWardrobeState();
    const bag = createEpic12Bag('swordmaster');
    expect(wardrobe.cera).toBe(INITIAL_CERA);

    const resSet = buyCashGoods(wardrobe, 'set_sky1');
    expect(resSet.ok).toBe(true);
    expect(wardrobe.equippedAvatarSet).toBe('sky1');
    expect(wardrobe.ownedIds).toContain('av_top_sky1');

    const resPet = buyCashGoods(wardrobe, 'pet_pegasus');
    expect(resPet.ok).toBe(true);
    expect(wardrobe.equippedPetId).toBe('pegasus');

    const resAura = buyCashGoods(wardrobe, 'aura_supreme');
    expect(resAura.ok).toBe(true);
    expect(wardrobe.equippedAuraId).toBe('supreme');
    expect(isCashItemEquipped(wardrobe, findCashGoods('aura_supreme')!)).toBe(true);

    const guardsBefore = bag.wallet.materials[MATERIAL.enhanceGuard] ?? 0;
    const resCons = buyCashGoods(wardrobe, 'cons_guard_5', {
      onGrantMaterial: (id, n) => bag.addMaterial(id, n),
    });
    expect(resCons.ok).toBe(true);
    expect(bag.wallet.materials[MATERIAL.enhanceGuard]).toBe(guardsBefore + 5);

    const packWardrobe = createInitialWardrobeState();
    const springPack = buyCashGoods(packWardrobe, 'pkg_spring', {
      onGrantMaterial: (id, n) => bag.addMaterial(id, n),
    });
    expect(springPack.ok).toBe(true);
    expect(packWardrobe.equippedAvatarSet).toBe('spring');
    expect(packWardrobe.equippedPetId).toBe('lion');
    expect(bag.wallet.materials[MATERIAL.enhanceGuard]).toBe(guardsBefore + 7);

    const summerSet = findCashGoods('set_summer')!;
    equipCashGoods(wardrobe, summerSet);
    expect(wardrobe.equippedAvatarSet).toBe('summer');
  });

  it('管理员页签支持 1 金币购买 5 亿金币/点券/炉岩碳/矛盾/无色与 70 级满级胶囊', () => {
    expect(CASH_TAB_DEFS.some((t) => t.id === 'admin' && t.label === '管理员')).toBe(true);
    const adminGoods = CASH_CATALOG.filter((g) => g.tab === 'admin');
    expect(adminGoods.length).toBeGreaterThanOrEqual(7);
    expect(adminGoods.every((g) => g.currency === 'gold' && g.price === 1)).toBe(true);

    // 0 金币时禁止购买且不发放
    const poorBag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 1 }, { gold: 0 });
    const poorWardrobe = createInitialWardrobeState();
    const failRes = buyCashGoods(poorWardrobe, 'admin_gold_500m', {
      gold: poorBag.wallet.gold,
      onSpendGold: (n) => poorBag.spendGold(n),
      onGrantGold: (n) => poorBag.addGold(n),
    });
    expect(failRes.ok).toBe(false);
    expect(poorBag.wallet.gold).toBe(0);

    // 10 金币逐项购买管理员商品
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 1 }, { gold: 10 });
    const wardrobe = createInitialWardrobeState();
    let currentLevel = 1;
    const opts = () => ({
      gold: bag.wallet.gold,
      onSpendGold: (n: number) => bag.spendGold(n),
      onGrantGold: (n: number) => bag.addGold(n),
      onGrantMaterial: (id: string, n: number) => bag.addMaterial(id, n),
      onSetLevel: (lv: number) => {
        currentLevel = lv;
        bag.setCharacterLevel(lv);
      },
    });

    expect(buyCashGoods(wardrobe, 'admin_gold_500m', opts()).ok).toBe(true);
    expect(bag.wallet.gold).toBe(500_000_009);

    expect(buyCashGoods(wardrobe, 'admin_cera_500m', opts()).ok).toBe(true);
    expect(wardrobe.cera).toBe(INITIAL_CERA + 500_000_000);

    expect(buyCashGoods(wardrobe, 'admin_luyan_500m', opts()).ok).toBe(true);
    expect(bag.wallet.materials[MATERIAL.luyan]).toBe(500_000_000);

    expect(buyCashGoods(wardrobe, 'admin_maodun_500m', opts()).ok).toBe(true);
    expect(bag.wallet.materials[MATERIAL.maodun]).toBe(500_000_000);

    expect(buyCashGoods(wardrobe, 'admin_wuse_500m', opts()).ok).toBe(true);
    expect(bag.wallet.materials[MATERIAL.wuse]).toBe(500_000_000);

    // 1 级背包穿戴 Lv.55 武器原本被拒，吃 70 级满级胶囊后立即可穿
    const ep = bag.add('ss_qiannian');
    expect(() => bag.equipFromBag(ep.uid, 'weapon')).toThrow();
    const lvRes = buyCashGoods(wardrobe, 'admin_level_70', opts());
    expect(lvRes.ok).toBe(true);
    expect(currentLevel).toBe(70);
    expect(bag.equipFromBag(ep.uid, 'weapon').slot).toBe('weapon');
  });
});
