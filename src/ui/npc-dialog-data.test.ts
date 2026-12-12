import { describe, expect, it } from 'vitest';
import { EQUIPMENT_REGISTRY, SHOP_LOW_EQUIPMENT } from '../data/equipment';
import { NPC_DIALOGUE_LIST, NPC_OPTION_KINDS, type NpcOptionKind } from '../data/npcs';
import {
  AMPLIFY_MAX,
  AMPLIFY_SUCCESS_RATE,
  MATERIAL_LUYAN,
  MATERIAL_MAODUN,
  MATERIAL_WUSE,
  SHOP_SLOT_ORDER,
  buyItem,
  buyPrice,
  createInstance,
  disassembleItem,
  disassembleYield,
  getItem,
  repairAll,
  sellItem,
  sellPrice,
  EquipmentBag,
  type ItemInstance,
} from '../sim/equipment';
import { createRng, type Rng } from '../sim/rng';

import { createStarterBag, itemViewOf } from './inventory-data';
import {
  NPC_ACTIONS,
  NPC_ACTION_DEFS,
  NPC_ACTION_FOR_KIND,
  AUTO_AMPLIFY_INTERVAL_MS,
  AUTO_AMPLIFY_TARGETS,
  AUTO_ENHANCE_INTERVAL_MS,
  AUTO_ENHANCE_TARGETS,
  ENHANCE_HEAT_MS,
  ENHANCE_REVEAL_MS,
  FURNACE_HEAT_MS,
  FURNACE_REVEAL_MS,
  PLAN_RULE_SUMMARY,
  amplifyEffectHint,
  amplifyEffectText,
  amplifyFailureText,
  amplifyForecast,
  amplifyOutcomeText,
  amplifyPlan,
  enhancePlan,
  expectedAttemptsForLevel,
  expectedAttemptsPerLevel,
  formatApprox,
  formatIntervalSeconds,
  planStepsNote,
  planTitleText,
  applyTradeResult,
  describeEnchant,
  equippedSlotLabel,
  groupEnchants,
  groupShopEquipment,
  shopCategory,
  listAmplifiable,
  listApplicableCards,
  listAssignRed,
  listDisassemblable,
  listEnchantable,
  listSellable,
  nextShopUid,
  pickOpeningLine,
  previewRepair,
  repairPolicyFor,
  assignRedCostText,
} from './npc-dialog-data';

/**
 * NPC 对话系统 · 纯数据层（npc-dialogue-spec §2 / docs/api/ui.md §12）：
 * 选项 kind → 面板动作映射完整、8 位 NPC 每个 kind 都有处理器；列表筛选与规则层一致；修理策略按 NPC；交易结果写回背包。
 */

const ids = (entries: readonly { instance: ItemInstance; equipped: boolean }[]): string[] => entries.map((entry) => `${entry.instance.itemId}${entry.equipped ? '(身上)' : ''}`);

/** 必成 / 必败的 rng（强化 / 增幅结果可控） */
function rigged(success: boolean): Rng {
  const base = createRng(1);
  return { ...base, chance: () => success };
}

describe('NPC 对话 · 选项 kind → 动作', () => {
  it('映射覆盖规格 §3 的全部 kind；动作都在 NPC_ACTIONS 里且都有面板定义；没有不可达的动作', () => {
    expect(Object.keys(NPC_ACTION_FOR_KIND).sort()).toEqual([...NPC_OPTION_KINDS].sort());
    const actions = new Set<string>(NPC_ACTIONS);
    for (const kind of NPC_OPTION_KINDS) {
      const action = NPC_ACTION_FOR_KIND[kind as NpcOptionKind];
      expect(actions.has(action), kind).toBe(true);
      expect(NPC_ACTION_DEFS[action], kind).toBeDefined();
    }
    const used = new Set<string>(Object.values(NPC_ACTION_FOR_KIND));
    for (const action of NPC_ACTIONS) expect(used.has(action), `${action} 没有任何 kind 会触发`).toBe(true);
    // 规格 §2 的特殊项
    expect(NPC_ACTION_FOR_KIND.leave).toBe('close');
    expect(NPC_ACTION_FOR_KIND.shop).toBe('shop');
    expect(NPC_ACTION_FOR_KIND.materials).toBe('placeholder-materials');
    expect(NPC_ACTION_FOR_KIND.skillWindow).toBe('open-skill-window');
    expect(NPC_ACTION_FOR_KIND.training).toBe('enter-training');
    expect(NPC_ACTION_FOR_KIND.none).toBe('show-hint');
    expect(NPC_ACTION_DEFS.shop.title).toBe('专卖商城');
  });

  it('8 位 NPC 的每个选项都有处理器；专属 kind 与 §2.2 一致', () => {
    expect(NPC_DIALOGUE_LIST).toHaveLength(8);
    const special: Readonly<Record<string, readonly NpcOptionKind[]>> = {
      selia: [],
      kiri: [],
      krent: ['amplify', 'assignRed'],
      linus: ['disassemble', 'repair'],
      gsd: ['skillWindow', 'training'],
      lorien: ['enchant', 'shop'],
      daphne: ['shop'],
      grandis: ['materials', 'materials'],
    };
    for (const dialogue of NPC_DIALOGUE_LIST) {
      for (const option of dialogue.options) {
        expect(NPC_ACTIONS as readonly string[], `${dialogue.id}:${option.kind}`).toContain(NPC_ACTION_FOR_KIND[option.kind]);
      }
      expect(dialogue.options.map(option => option.kind).filter(kind => !['buy', 'sell', 'leave'].includes(kind)), dialogue.id).toEqual([...special[dialogue.id]!]);
    }
  });

  it('开场白：随机取一句；给了上一句时不重复', () => {
    const dialogue = NPC_DIALOGUE_LIST[0]!;
    const rng = createRng(3);
    for (let i = 0; i < 20; i++) expect(dialogue.openingLines).toContain(pickOpeningLine(dialogue, rng));
    const previous = dialogue.openingLines[0]!;
    for (let i = 0; i < 20; i++) expect(pickOpeningLine(dialogue, rng, previous)).not.toBe(previous);
  });
});

describe('NPC 对话 · 物品列表（与规则层筛选一致）', () => {
  const bag = createStarterBag('swordmaster');

  it('出售 / 分解：只列背包里的装备，身上穿着的不列', () => {
    const sellable = listSellable(bag);
    expect(sellable.length).toBe(6);
    expect(sellable.every((entry) => !entry.equipped && entry.def.category === 'equipment')).toBe(true);
    expect(sellable.map((entry) => entry.view.name)).toContain('屠戮之刃');
    expect(listDisassemblable(bag).map((entry) => entry.instance.uid)).toEqual(sellable.map((entry) => entry.instance.uid));
    expect(equippedSlotLabel(bag, bag.loadout.weapon!.uid)).toBe('武器');
    expect(equippedSlotLabel(bag, sellable[0]!.instance.uid)).toBe('');
  });

  it('增幅 / 赋予红字：没有红字时增幅列表为空；粉以上品级（粉 / 史诗，不限等级）可赋予红字，紫 / 蓝 / 传承不行', () => {
    expect(listAmplifiable(bag)).toHaveLength(0);
    const assignable = listAssignRed(bag);
    // 粉以上品级（不限等级）：55 粉屠戮之刃、65 SS 千年之光；紫 / 传承 / 蓝不行
    expect(ids(assignable)).toEqual(expect.arrayContaining(['wp_tulu', 'ss_qiannian']));
    expect(ids(assignable)).not.toContain('wp_wanren(身上)');
    expect(ids(assignable)).not.toContain('stone_purple65');
    expect(ids(assignable)).not.toContain('inh_mojie_light_top');
    expect(ids(assignable)).not.toContain('acc_blue60_ring');
    const tulu = bag.list().find((item) => item.itemId === 'wp_tulu')!;
    const goldBefore = bag.wallet.gold;
    const maodunBefore = bag.wallet.materials[MATERIAL_MAODUN] ?? 0;
    expect(bag.assignRed(tulu.uid, 'str')).toMatchObject({ ok: true, instance: { redStat: 'str', amplify: 0 } });
    expect(bag.wallet.gold).toBe(goldBefore - 200_000);
    expect(bag.wallet.materials[MATERIAL_MAODUN]).toBe(maodunBefore - 2);
    expect(listAmplifiable(bag).map((entry) => entry.instance.uid)).toEqual([tulu.uid]);
    expect(listAssignRed(bag).map((entry) => entry.instance.uid)).not.toContain(tulu.uid);
    // 费用文案来自规则层 ASSIGN_RED_COST
    expect(assignRedCostText()).toBe('金币 200,000 · 矛盾的结晶体 ×2');
    expect(NPC_ACTION_DEFS.assignRed.note).toContain('200,000');
  });

  it('附魔：默认列全部可附魔部位的装备（魔法石不行）；给了卡片只列这张卡能附的', () => {
    const all = listEnchantable(bag);
    expect(ids(all)).toContain('wp_wanren(身上)');
    expect(ids(all)).not.toContain('stone_purple65');
    const weaponCard = EQUIPMENT_REGISTRY.enchants.get('ench_weapon_str_30')!;
    expect(listEnchantable(bag, weaponCard).every((entry) => entry.def.slot === 'weapon')).toBe(true);
    expect(listEnchantable(bag, weaponCard).length).toBeGreaterThanOrEqual(3);
    const supportCard = EQUIPMENT_REGISTRY.enchants.get('ench_support_ind_36')!;
    expect(ids(listEnchantable(bag, supportCard))).toEqual(['sup_blue60(身上)']);
    // 每张卡都至少有一件装备能附（演示配装覆盖了全部部位）
    expect(listApplicableCards(bag)).toHaveLength(EQUIPMENT_REGISTRY.enchants.size);
    expect(describeEnchant(EQUIPMENT_REGISTRY.enchants.get('ench_weapon_fire')!)).toEqual(['火属性攻击']);
    expect(describeEnchant(weaponCard)).toEqual(['力量 +30']);
  });

  it('附魔卡片按适用部位分组；商店按部位分组且每件恰好出现一次', () => {
    const groups = groupEnchants();
    expect(groups.reduce((sum, group) => sum + group.cards.length, 0)).toBe(EQUIPMENT_REGISTRY.enchants.size);
    expect(groups.map((group) => group.label)).toEqual(expect.arrayContaining(['武器', '上衣 / 下装', '头肩', '腰带', '鞋', '项链 / 手镯 / 戒指', '辅助装备']));
    const shop = groupShopEquipment();
    expect(shop.reduce((sum, group) => sum + group.items.length, 0)).toBe(SHOP_LOW_EQUIPMENT.length);
    expect(new Set(shop.flatMap((group) => group.items.map((item) => item.id))).size).toBe(SHOP_LOW_EQUIPMENT.length);
    const ranks = shop.map((group) => SHOP_SLOT_ORDER.indexOf(group.slot));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(shop[0]).toMatchObject({ slot: 'weapon', label: '武器' });
    expect(shop[0]!.items.length).toBeGreaterThanOrEqual(5);
    // 传自定义清单也按部位归组
    const weapon = EQUIPMENT_REGISTRY.items.get('wp_blue60_katana')!;
    expect(groupShopEquipment([weapon, weapon]).map((group) => group.items.length)).toEqual([2]);
  });

    it('商店与背包用相同部位划分装备分类', () => {
      expect(shopCategory('weapon')).toBe('武器');
      expect(shopCategory('shoulder')).toBe('防具');
      expect(shopCategory('bracelet')).toBe('首饰');
      expect(shopCategory('stone')).toBe('特殊');
    });

    it('购买实例 uid 与背包自己的 bag_<角色>_N 序列不冲突且单调唯一', () => {
    const a = nextShopUid('swordmaster');
    const b = nextShopUid('swordmaster');
    expect(a).not.toBe(b);
    expect(a.startsWith('shop_swordmaster_')).toBe(true);
    expect(bag.find(a)).toBeUndefined();
  });
});

describe('NPC 对话 · 修理策略（林纳斯免收武器费用）', () => {
  function damagedBag(): EquipmentBag {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 }, { gold: 10_000 });
    bag.state.items.push(createInstance(getItem(EQUIPMENT_REGISTRY, 'wp_wanren'), 'dmg_weapon', { durability: 55 }));
    bag.state.items.push(createInstance(getItem(EQUIPMENT_REGISTRY, 'ar_blue60_heavy_top'), 'dmg_top', { durability: 80 }));
    const shoes = createInstance(getItem(EQUIPMENT_REGISTRY, 'ar_blue60_heavy_shoes'), 'dmg_shoes', { durability: 100 });
    bag.state.items.push(shoes);
    bag.equipFromBag(shoes.uid, 'shoes');
    return bag;
  }

  it('基础费率：背包 + 身上全部装备，费用 = Σ 缺失耐久 × 10，与 repairAll 一致', () => {
    const bag = damagedBag();
    const policy = repairPolicyFor('default');
    expect(policy.options).toEqual({});
    const preview = previewRepair(bag, policy);
    expect(preview.count).toBe(2);
    expect(preview.cost).toBe(45 * 10 + 20 * 10);
    const result = repairAll(bag.state, bag.wallet, EQUIPMENT_REGISTRY, policy.options);
    expect(result.ok).toBe(true);
    expect(result.cost).toBe(preview.cost);
    expect(result.items).toHaveLength(preview.count);
  });

  it('林纳斯：背包和身上武器免费，上衣按损失耐久收费', () => {
    const bag = damagedBag();
    const weapon = createInstance(getItem(EQUIPMENT_REGISTRY, 'wp_tulu'), 'dmg_tulu', { durability: 1 });
    bag.state.items.push(weapon);
    bag.equipFromBag(weapon.uid, 'weapon');
    const policy = repairPolicyFor('linus');
    expect(policy.options).toEqual({ freeWeapons: true });
    const preview = previewRepair(bag, policy);
    expect(preview.count).toBe(3);
    expect(preview.cost).toBe(200);
    const result = repairAll(bag.state, bag.wallet, EQUIPMENT_REGISTRY, policy.options);
    expect(result.ok).toBe(true);
    expect(result.cost).toBe(preview.cost);
    expect(result.items.map((item) => item.itemId).sort()).toEqual(['ar_blue60_heavy_top', 'wp_tulu', 'wp_wanren']);
    expect(bag.wallet.gold).toBe(10_000);
  });

  it('没有要修的：预览 0 件，repairAll 拒绝并给原因', () => {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, {}, { gold: 10_000 });
    bag.add('wp_wanren');
    const policy = repairPolicyFor('default');
    expect(previewRepair(bag, policy)).toMatchObject({ count: 0, cost: 0 });
    expect(repairAll(bag.state, bag.wallet, EQUIPMENT_REGISTRY, policy.options)).toMatchObject({ ok: false, reason: '没有需要修理的装备' });
  });
});

describe('NPC 对话 · 交易写回（applyTradeResult）', () => {
  it('出售：金币 += 售价、物品移除；买价 = 售价 × 4', () => {
    const bag = createStarterBag('asura');
    const tulu = bag.list().find((item) => item.itemId === 'wp_tulu')!;
    const def = getItem(EQUIPMENT_REGISTRY, tulu.itemId);
    const before = bag.wallet.gold;
    const result = sellItem(bag.state, bag.wallet, tulu.uid, EQUIPMENT_REGISTRY);
    expect(result.ok).toBe(true);
    expect(result.gold).toBe(sellPrice(def));
    applyTradeResult(bag, result);
    expect(bag.wallet.gold).toBe(before + sellPrice(def));
    expect(bag.find(tulu.uid)).toBeUndefined();
    expect(bag.list().some((item) => item.itemId === 'wp_tulu')).toBe(false);
    expect(buyPrice(def)).toBe(sellPrice(def) * 4);
  });

  it('购买：金币 -= 买价、新实例进背包；金币不足被拒绝且背包不变', () => {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, {}, { gold: 500 });
    const def = EQUIPMENT_REGISTRY.items.get('wp_blue60_katana')!;
    expect(buyPrice(def)).toBeGreaterThan(500);
    const poor = buyItem(bag.state, bag.wallet, def, nextShopUid('asura'));
    expect(poor.ok).toBe(false);
    expect(poor.reason).toContain('金币不足');
    applyTradeResult(bag, poor);
    expect(bag.list()).toHaveLength(0);
    expect(bag.wallet.gold).toBe(500);
    bag.state.gold = buyPrice(def) + 500;
    const uid = nextShopUid('asura');
    const result = buyItem(bag.state, bag.wallet, def, uid);
    expect(result.ok).toBe(true);
    applyTradeResult(bag, result);
    expect(bag.wallet.gold).toBe(500);
    expect(bag.find(uid)?.itemId).toBe('wp_blue60_katana');
    expect(bag.loadout).toBe(bag.state.loadout);
  });

  it('分解：物品移除、无色小晶块 += 按品级产出；身上穿着的被拒绝', () => {
    const bag = createStarterBag('swordmaster');
    const qiannian = bag.list().find((item) => item.itemId === 'ss_qiannian')!;
    const before = bag.wallet.materials[MATERIAL_WUSE] ?? 0;
    const result = disassembleItem(bag.state, bag.wallet, qiannian.uid, EQUIPMENT_REGISTRY);
    expect(result.ok).toBe(true);
    expect(result.amount).toBe(disassembleYield(getItem(EQUIPMENT_REGISTRY, 'ss_qiannian')));
    applyTradeResult(bag, result);
    expect(bag.wallet.materials[MATERIAL_WUSE]).toBe(before + result.amount);
    expect(bag.find(qiannian.uid)).toBeUndefined();
    const worn = bag.loadout.weapon!;
    expect(sellItem(bag.state, bag.wallet, worn.uid, EQUIPMENT_REGISTRY)).toMatchObject({ ok: false, reason: expect.stringContaining('先脱下') });
    expect(disassembleItem(bag.state, bag.wallet, worn.uid, EQUIPMENT_REGISTRY).ok).toBe(false);
  });
});

describe('NPC 对话 · 增幅结果文案', () => {
  function richBag(): EquipmentBag {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 }, { gold: 500_000_000, materials: { [MATERIAL_LUYAN]: 500, [MATERIAL_MAODUN]: 500 } });
    return bag;
  }

  it('增幅：成功 +N / 冲 +7 及以下失败不掉级（+N 不变）/ 冲 +8 起失败只降 1 级 / 被拒绝显示原因（amplify-rework-spec §1）', () => {
    const bag = richBag();
    const red = (amplify: number): string => {
      const uid = bag.add('wp_tulu', { amplify, redStat: 'int' }).uid;
      return uid;
    };
    // 冲 +7 及以下（当前 +0~+6）：失败不掉级 → outcome = 'keep'，飘字「增幅失败…+N 不变」
    const zero = red(0);
    const r0 = bag.amplify(zero, rigged(false));
    expect(r0.outcome).toBe('keep');
    expect(amplifyOutcomeText(r0)).toEqual({ text: '增幅失败…+0 不变', tone: 'bad' });
    expect(bag.find(zero)?.amplify).toBe(0);

    const six = red(6);
    const r6 = bag.amplify(six, rigged(false));
    expect(r6.outcome).toBe('keep');
    expect(amplifyOutcomeText(r6)).toEqual({ text: '增幅失败…+6 不变', tone: 'bad' });
    expect(bag.find(six)?.amplify).toBe(6);

    // 冲 +8 起（当前 +7 及以上）：失败只降 1 级，最低跌回 +6，永不归 0 / 破碎
    const seven = red(7);
    const r7 = bag.amplify(seven, rigged(false));
    expect(r7.outcome).toBe('drop');
    expect(amplifyOutcomeText(r7)).toEqual({ text: '增幅失败…−1', tone: 'bad' });
    expect(bag.find(seven)?.amplify).toBe(6);

    expect(amplifyOutcomeText(bag.amplify(red(8), rigged(false)))).toEqual({ text: '增幅失败…−1', tone: 'bad' });

    const ten = red(10);
    expect(amplifyOutcomeText(bag.amplify(ten, rigged(false)))).toEqual({ text: '增幅失败…−1', tone: 'bad' });
    expect(bag.find(ten)?.amplify).toBe(9);
    expect(amplifyOutcomeText(bag.amplify(red(2), rigged(true)))).toEqual({ text: '增幅成功！+3', tone: 'good' });

    // amplifyFailureText：目标 ≤ 7 不掉级，目标 ≥ 8 只降 1 级（调用方 NpcDialogScreen 会加前缀「失败」，所以这里不以「失败」开头）
    expect(amplifyFailureText(1)).toBe('不掉级（冲 +7 及以下）');
    expect(amplifyFailureText(7)).toBe('不掉级（冲 +7 及以下）');
    expect(amplifyFailureText(8)).toBe('只降 1 级（最低跌回 +6，永不破碎 / 归 0）');
    expect(amplifyFailureText(12)).toBe('只降 1 级（最低跌回 +6，永不破碎 / 归 0）');

    expect(NPC_ACTION_DEFS.amplify.note).toContain(`${AMPLIFY_SUCCESS_RATE}%`);
    expect(NPC_ACTION_DEFS.amplify.note).toContain('+11~+15');
    expect(NPC_ACTION_DEFS.amplify.note).toContain('+16~+20');
    expect(NPC_ACTION_DEFS.amplify.note).toContain(`+21~+${AMPLIFY_MAX}`);
    expect(NPC_ACTION_DEFS.amplify.note).toContain('冲 +7 及以下失败不掉级');
    expect(NPC_ACTION_DEFS.amplify.note).toContain('冲 +8 起失败只降 1 级（最低跌回 +6）');

    const plain = bag.add('wp_wanren').uid;
    expect(bag.amplify(plain, rigged(true)).outcome).toBe('rejected');
    expect(amplifyOutcomeText(bag.amplify(plain, rigged(true))).text).toContain('红字');
  });
});

describe('增幅炉数据（amplify-rework-spec §3）', () => {
  const tuluDef = EQUIPMENT_REGISTRY.items.get('wp_tulu')!;
  const entryOf = (bag: EquipmentBag, uid: string, equipped: boolean) => {
    const instance = bag.find(uid)!;
    return { instance, def: EQUIPMENT_REGISTRY.items.get(instance.itemId)!, view: itemViewOf(instance), equipped };
  };

  it(`期望次数：每级至少 1/p（${AMPLIFY_SUCCESS_RATE}% = ${expectedAttemptsPerLevel().toFixed(2)} 次），冲 +7 及以下不掉级（1/p），冲 +8 起按随机游走 e_k = 1/p + ((1-p)/p)·e_{k-1}；期望材料 = Σ e_k × 该级费用；超上限截到 +25`, () => {
    const p = AMPLIFY_SUCCESS_RATE / 100;
    expect(AMPLIFY_SUCCESS_RATE).toBe(50);
    expect(expectedAttemptsPerLevel()).toBeCloseTo(1 / p, 6);
    expect(expectedAttemptsPerLevel()).toBeCloseTo(2, 3);
    // 随机游走对照：level 0..6（冲 +1~+7）不掉级 = 1/p；从 walk[7]（冲 +8）起按 e_k = 1/p + ((1-p)/p)·e_{k-1}
    const walk = Array.from({ length: 7 }, () => 1 / p);
    for (let k = 7; k < 25; k++) walk.push(1 / p + ((1 - p) / p) * walk[k - 1]!);
    for (let lv = 0; lv <= 6; lv++) expect(expectedAttemptsForLevel(lv), `level=${lv}`).toBeCloseTo(2, 9);
    expect(expectedAttemptsForLevel(7)).toBeCloseTo(4, 9);
    expect(expectedAttemptsForLevel(8)).toBeCloseTo(6, 9);
    expect(expectedAttemptsForLevel(10)).toBeCloseTo(10, 6);
    expect(expectedAttemptsForLevel(14)).toBeCloseTo(18, 6);
    expect(expectedAttemptsForLevel(19)).toBeCloseTo(28, 6);
    expect(expectedAttemptsForLevel(24)).toBeCloseTo(38, 6);
    expect(expectedAttemptsForLevel(7)).toBeCloseTo(walk[7]!, 9);
    expect(expectedAttemptsForLevel(10)).toBeCloseTo(walk[10]!, 6);
    expect(expectedAttemptsForLevel(-3)).toBeCloseTo(walk[0]!, 9);
    expect(expectedAttemptsForLevel(99)).toBeCloseTo(walk[24]!, 6);
    // 大数排版
    expect(formatApprox(3928)).toBe('3,928');
    expect(formatApprox(12_345)).toBe('1.2万');
    expect(formatApprox(2.3e8)).toBe('2.30亿');
    expect(formatApprox(1.5e12)).toBe('1.50兆');
    expect(formatApprox(0)).toBe('0');
    expect(AUTO_AMPLIFY_TARGETS).toEqual([5, 8, 10, 12, 15, 20, 25]);
    // 2026-12-11 提速 1/3 时长常量与格式化（不到 1 秒保留两位小数）
    expect(FURNACE_HEAT_MS).toBe(400);
    expect(FURNACE_REVEAL_MS).toBe(370);
    expect(AUTO_AMPLIFY_INTERVAL_MS).toBe(470);
    expect(ENHANCE_HEAT_MS).toBe(320);
    expect(ENHANCE_REVEAL_MS).toBe(300);
    expect(AUTO_ENHANCE_INTERVAL_MS).toBe(470);
    expect(formatIntervalSeconds(AUTO_AMPLIFY_INTERVAL_MS)).toBe('0.47');
    expect(formatIntervalSeconds(400)).toBe('0.40');
    expect(formatIntervalSeconds(1400)).toBe('1.4');
    expect(PLAN_RULE_SUMMARY).toBe('冲 +7 以内失败不掉级，+8 起失败降 1 级要回爬');
    expect(planTitleText(5, 50)).toContain('每级至少 2.00 次');
    expect(planTitleText(5, 50)).toContain(PLAN_RULE_SUMMARY);
    expect(planStepsNote(5)).toContain('共 5 级');

    const plan = amplifyPlan(tuluDef, 0, 5);
    expect(plan.steps.map((step) => step.target)).toEqual([1, 2, 3, 4, 5]);
    // 矛盾 = 目标等级 N；金币 = 物品等级 55 × 粉 2.0 × N² × 1000 × 0.01（ENHANCE_GOLD_SCALE，用户 2026-12-11 定）= 1,100 × N²
    expect(plan.steps[4]).toMatchObject({ maodun: 5, gold: 27_500 });
    expect(plan.steps[0]).toMatchObject({ maodun: 1, gold: 1_100 });
    expect(plan.steps.map((step) => step.expectedAttempts)).toEqual([2, 2, 2, 2, 2]);
    expect(plan.expectedAttempts).toBeCloseTo(10, 6);
    expect(plan.expectedMaodun).toBeCloseTo(30, 6);
    // Σ_{n=1..5} 2 × 1,100 × n² = 2,200 + 8,800 + 19,800 + 35,200 + 55,000 = 121,000
    expect(plan.expectedGold).toBeCloseTo(121_000, 3);
    // 冲 +10 跨过 +7 后（+8/+9/+10 失败降 1 级要回爬）：7×2 + 4+6+8 = 32 > 10/p
    const plan10 = amplifyPlan(tuluDef, 0, 10);
    expect(plan10.expectedAttempts).toBeCloseTo(32, 6);
    expect(plan10.expectedAttempts).toBeGreaterThan(10 / p);
    // 冲 +15：7×2 + (4+6+8+10+12+14+16+18) = 14 + 88 = 102
    expect(amplifyPlan(tuluDef, 0, 15).expectedAttempts).toBeCloseTo(102, 6);
    // 冲 +20：102 + (20+22+24+26+28) = 222；冲 +25：222 + (30+32+34+36+38) = 392
    expect(amplifyPlan(tuluDef, 0, 20).expectedAttempts).toBeCloseTo(222, 6);
    expect(amplifyPlan(tuluDef, 0, 25).expectedAttempts).toBeCloseTo(392, 6);
    expect(amplifyPlan(tuluDef, 4, 6).steps.map((step) => step.target)).toEqual([5, 6]);
    expect(amplifyPlan(tuluDef, 14, 20).steps.map((step) => step.target)).toEqual([15, 16, 17, 18, 19, 20]);
    expect(amplifyPlan(tuluDef, 24, 40).steps.map((step) => step.target)).toEqual([25]);
    expect(amplifyPlan(tuluDef, 25, 25)).toMatchObject({ steps: [], expectedAttempts: 0, expectedMaodun: 0, expectedGold: 0 });
    expect(amplifyPlan(tuluDef, 7, 5).steps).toEqual([]);
  });

  it('炉内预览：成功率 50%（读规则层）、本次费用、红字 / 无视前后值；武器 = 伤害乘区、非武器 = 物防 +200/级；材料不够给原因', () => {
    const bag = createStarterBag('swordmaster');
    const tulu = bag.list().find((item) => item.itemId === 'wp_tulu')!;
    expect(bag.assignRed(tulu.uid, 'str').ok).toBe(true);
    const weapon = amplifyForecast(entryOf(bag, tulu.uid, false), bag);
    expect(weapon).toMatchObject({ current: 0, target: 1, rate: AMPLIFY_SUCCESS_RATE, maodun: 1, gold: 1_100, ok: true, weapon: true, redNow: 6, redNext: 7, ignoreNow: 0, ignoreNext: 6 });
    expect(weapon.effectNow).toBe('伤害 ×1.000');
    expect(weapon.effectNext).toBe('伤害 ×1.050');
    expect(amplifyEffectText(tuluDef, 10)).toBe('伤害 ×1.629');
    expect(amplifyEffectText(tuluDef, 12)).toBe('伤害 ×1.971');
    expect(amplifyEffectHint(tuluDef)).toContain('武器增幅提升伤害');
    expect(amplifyEffectHint(tuluDef)).toContain('+16~+20');
    expect(amplifyEffectHint(tuluDef)).toContain(`+21~+${AMPLIFY_MAX}`);
    // 非武器：65 史诗魔法石赋予红字后只加物防
    const ssStone = bag.add('ss_dawn_stone');
    expect(bag.assignRed(ssStone.uid, 'vit').ok).toBe(true);
    const armor = amplifyForecast(entryOf(bag, ssStone.uid, false), bag);
    expect(armor).toMatchObject({ weapon: false, ok: true });
    expect(armor.effectNow).toBe('物防 +0');
    expect(armor.effectNext).toBe('物防 +200');
    expect(amplifyEffectText(EQUIPMENT_REGISTRY.items.get(ssStone.itemId)!, 10)).toBe('物防 +2,000');
    expect(amplifyEffectHint(EQUIPMENT_REGISTRY.items.get(ssStone.itemId)!)).toBe('该部位增幅提升防御 +200/级（非武器不进伤害）');
    // 矛盾不够 → 不 ok 并给规则层原因（先查矛盾再查金币）
    bag.state.materials[MATERIAL_MAODUN] = 0;
    expect(amplifyForecast(entryOf(bag, tulu.uid, false), bag)).toMatchObject({ ok: false, reason: expect.stringContaining('矛盾的结晶体不足') });
  });
});

describe('强化计划 enhancePlan', () => {
  const tuluDef = EQUIPMENT_REGISTRY.items.get('wp_tulu')!;

  it('期望次数与材料按 ENHANCE_SUCCESS_RATE 计算（+7 及以下不掉级，+8 起随机游走回爬；55 级粉，金币 = 1,100 × 目标等级²）；边界截断与目标列表正确', () => {
    expect(expectedAttemptsForLevel(0, 50)).toBeCloseTo(2, 9);
    expect(expectedAttemptsForLevel(6, 50)).toBeCloseTo(2, 9);
    expect(expectedAttemptsForLevel(7, 50)).toBeCloseTo(4, 9);
    expect(expectedAttemptsForLevel(10, 50)).toBeCloseTo(10, 9);
    expect(expectedAttemptsForLevel(14, 50)).toBeCloseTo(18, 9);
    expect(expectedAttemptsForLevel(19, 50)).toBeCloseTo(28, 9);
    expect(expectedAttemptsForLevel(24, 50)).toBeCloseTo(38, 9);
    expect(AUTO_ENHANCE_TARGETS).toEqual([5, 8, 10, 12, 15, 20, 25]);

    const to5 = enhancePlan(tuluDef, 0, 5);
    expect(to5.steps.map((step) => step.target)).toEqual([1, 2, 3, 4, 5]);
    expect(to5.expectedAttempts).toBeCloseTo(10, 6);
    expect(to5.expectedLuyan).toBeCloseTo(30, 6);
    // Σ_{n=1..5} 2 × 1,100 × n² = 2,200 + 8,800 + 19,800 + 35,200 + 55,000 = 121,000
    expect(to5.expectedGold).toBeCloseTo(121_000, 3);

    const high = enhancePlan(tuluDef, 12, 15);
    expect(high.steps.map((step) => step.target)).toEqual([13, 14, 15]);
    // level 12（冲 +13）= 14 次、level 13（冲 +14）= 16 次、level 14（冲 +15）= 18 次 → 共 48 次；炉岩碳 = 14×13 + 16×14 + 18×15 = 676
    expect(high.expectedAttempts).toBeCloseTo(48, 6);
    expect(high.expectedLuyan).toBeCloseTo(676, 6);

    expect(enhancePlan(tuluDef, 0, 20).expectedAttempts).toBeCloseTo(222, 6);
    expect(enhancePlan(tuluDef, 0, 25).expectedAttempts).toBeCloseTo(392, 6);
    expect(enhancePlan(tuluDef, 25, 25)).toMatchObject({ steps: [], expectedAttempts: 0, expectedLuyan: 0, expectedGold: 0 });
    expect(enhancePlan(tuluDef, 7, 5).steps).toEqual([]);
    expect(enhancePlan(tuluDef, 14, 20).steps.map((step) => step.target)).toEqual([15, 16, 17, 18, 19, 20]);
    expect(enhancePlan(tuluDef, 24, 40).steps.map((step) => step.target)).toEqual([25]);
  });
});
