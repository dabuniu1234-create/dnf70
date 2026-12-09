import { describe, expect, it } from 'vitest';
import {
  buyCashGoods,
  createInitialWardrobeState,
  equipCashGoods,
  findCashGoods,
  INITIAL_CERA,
  isCashItemEquipped,
} from '../data/cash-shop';
import { EQUIPMENT_REGISTRY, MATERIAL } from '../data/equipment';
import { createRng } from '../sim/rng';
import { MATERIAL_ENHANCE_GUARD, previewEnhance } from '../sim/equipment';
import { compareItemWithEquipped, createEpic12Bag } from './inventory-data';
import {
  clearSkillSlot,
  createInitialSkillTree,
  placeSkillInSlot,
  resetSkillTree,
  skillAutoLearn,
  skillCatalogFor,
  skillDown,
  skillUp,
  toggleCommandLock,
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

describe('强化 +12 → +13 成功率与保护券逻辑', () => {
  it('previewEnhance 展示 +12→+13 成功率 20.7% 与破碎规则', () => {
    const bag = createEpic12Bag('swordmaster');
    const weapon = bag.loadout.weapon!;
    const def = EQUIPMENT_REGISTRY.items.get(weapon.itemId)!;
    const prev = previewEnhance(weapon, def, bag.wallet);
    expect(prev.ok).toBe(true);
    expect(prev.target).toBe(13);
    expect(prev.rate).toBe(20.7);
    expect(prev.failure).toBe('break');
    expect(prev.ignoreNow).toBe(232);
    expect(prev.ignoreNext).toBe(292);
  });

  it('使用保护券且 +12→+13 失败时：不破碎，消耗 1 张保护券且强化等级归零', () => {
    const bag = createEpic12Bag('swordmaster');
    const uid = bag.loadout.weapon!.uid;
    const baseRng = createRng(1);
    const failRng = { ...baseRng, chance: () => false };
    const guardsBefore = bag.wallet.materials[MATERIAL_ENHANCE_GUARD] ?? 0;

    const res = bag.enhance(uid, failRng, { useProtection: true });
    expect(res.outcome).toBe('protected');
    expect(bag.loadout.weapon?.uid).toBe(uid);
    expect(bag.loadout.weapon?.enhance).toBe(0);
    expect(bag.wallet.materials[MATERIAL_ENHANCE_GUARD]).toBe(guardsBefore - 1);
  });

  it('不使用保护券且 +12→+13 失败时：装备破碎移除', () => {
    const bag = createEpic12Bag('swordmaster');
    const uid = bag.loadout.weapon!.uid;
    const baseRng = createRng(1);
    const failRng = { ...baseRng, chance: () => false };

    const res = bag.enhance(uid, failRng, { useProtection: false });
    expect(res.outcome).toBe('break');
    expect(bag.loadout.weapon).toBeUndefined();
    expect(bag.find(uid)).toBeUndefined();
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
    const lock1 = toggleCommandLock(tree, 'as_wave');
    expect(lock1.locked).toBe(true);
    const lock2 = toggleCommandLock(tree, 'as_wave');
    expect(lock2.locked).toBe(false);

    expect(clearSkillSlot(tree, 5)).toBe(true);
    expect(tree.slots[5]).toBe('');
    expect(placeSkillInSlot(tree, 5, 'as_wave').ok).toBe(true);
    expect(tree.slots[5]).toBe('as_wave');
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
});
