import { describe, expect, it } from 'vitest';
import { EQUIPMENT_REGISTRY, SHOP_LOW_EQUIPMENT } from '../data/equipment';
import { NPC_DIALOGUE_LIST, NPC_OPTION_KINDS, type NpcOptionKind } from '../data/npcs';
import {
  MATERIAL_LUYAN,
  MATERIAL_MAODUN,
  MATERIAL_WUSE,
  SHOP_SLOT_ORDER,
  buyItem,
  buyPrice,
  createInstance,
  disassembleItem,
  disassembleYield,
  enhanceFailureRule,
  getItem,
  repairAll,
  sellItem,
  sellPrice,
  EquipmentBag,
  type ItemInstance,
} from '../sim/equipment';
import { createRng, type Rng } from '../sim/rng';
import { createStarterBag } from './inventory-data';
import {
  NPC_ACTIONS,
  NPC_ACTION_DEFS,
  NPC_ACTION_FOR_KIND,
  amplifyFailureText,
  amplifyOutcomeText,
  applyTradeResult,
  describeEnchant,
  enhanceOutcomeText,
  equippedSlotLabel,
  groupEnchants,
  groupShopEquipment,
  listAmplifiable,
  listApplicableCards,
  listAssignRed,
  listDisassemblable,
  listEnchantable,
  listEnhanceable,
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
    expect(NPC_ACTION_FOR_KIND.shop).toBe('placeholder-shop');
    expect(NPC_ACTION_FOR_KIND.materials).toBe('placeholder-materials');
    expect(NPC_ACTION_FOR_KIND.skillWindow).toBe('open-skill-window');
    expect(NPC_ACTION_FOR_KIND.training).toBe('enter-training');
    expect(NPC_ACTION_FOR_KIND.none).toBe('show-hint');
    expect(NPC_ACTION_DEFS['placeholder-shop'].placeholder).toContain('即将开放');
  });

  it('8 位 NPC 的每个选项都有处理器；专属 kind 与 §2.2 一致', () => {
    expect(NPC_DIALOGUE_LIST).toHaveLength(8);
    const special: Readonly<Record<string, readonly NpcOptionKind[]>> = {
      selia: ['repair', 'shop'],
      kiri: ['enhance'],
      krent: ['amplify', 'assignRed'],
      linus: ['disassemble', 'repair'],
      gsd: ['skillWindow', 'training'],
      lorien: ['enchant', 'shop'],
      daphne: ['none'],
      grandis: ['materials', 'materials'],
    };
    for (const dialogue of NPC_DIALOGUE_LIST) {
      for (const option of dialogue.options) {
        expect(NPC_ACTIONS as readonly string[], `${dialogue.id}:${option.kind}`).toContain(NPC_ACTION_FOR_KIND[option.kind]);
      }
      expect(dialogue.options.slice(0, -3).map((option) => option.kind), dialogue.id).toEqual([...special[dialogue.id]!]);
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

  it('强化（凯丽）：武器 + 防具 5 件、非红字；背包与装备栏都列，首饰 / 辅助 / 魔法石不列', () => {
    const list = listEnhanceable(bag);
    expect(ids(list)).toEqual(
      expect.arrayContaining(['wp_tulu', 'ss_qiannian', 'inh_mojie_light_top', 'set_sm_genzhiyuan_top', 'wp_wanren(身上)', 'ar_blue60_heavy_top(身上)', 'ar_blue60_heavy_shoes(身上)']),
    );
    expect(list).toHaveLength(10);
    for (const entry of list) {
      expect(['weapon', 'top', 'shoulder', 'bottom', 'shoes', 'belt'], entry.def.id).toContain(entry.def.slot);
      expect(entry.instance.redStat).toBeUndefined();
    }
    expect(ids(list)).not.toContain('acc_blue60_ring');
    expect(ids(list)).not.toContain('stone_purple65');
  });

  it('增幅 / 赋予红字：没有红字时增幅列表为空；赋予（收费 20 万金币 + 2 矛盾）后只能增幅、不能再强化', () => {
    expect(listAmplifiable(bag)).toHaveLength(0);
    const assignable = listAssignRed(bag);
    // 55 级以上紫 / 粉：55 紫万仞圣光剑（身上）、60 粉屠戮之刃、65 紫魔法石；史诗 / 传承 / 蓝 / 勇者不行
    expect(ids(assignable)).toEqual(expect.arrayContaining(['wp_wanren(身上)', 'wp_tulu', 'stone_purple65']));
    expect(ids(assignable)).not.toContain('ss_qiannian');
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
    expect(listEnhanceable(bag).map((entry) => entry.instance.uid)).not.toContain(tulu.uid);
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

  it('购买实例 uid 与背包自己的 bag_<角色>_N 序列不冲突且单调唯一', () => {
    const a = nextShopUid('swordmaster');
    const b = nextShopUid('swordmaster');
    expect(a).not.toBe(b);
    expect(a.startsWith('shop_swordmaster_')).toBe(true);
    expect(bag.find(a)).toBeUndefined();
  });
});

describe('NPC 对话 · 修理策略（赛丽亚收费 / 林纳斯免费限武器）', () => {
  function damagedBag(): EquipmentBag {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 }, { gold: 10_000 });
    bag.state.items.push(createInstance(getItem(EQUIPMENT_REGISTRY, 'wp_wanren'), 'dmg_weapon', { durability: 55 }));
    bag.state.items.push(createInstance(getItem(EQUIPMENT_REGISTRY, 'ar_blue60_heavy_top'), 'dmg_top', { durability: 80 }));
    const shoes = createInstance(getItem(EQUIPMENT_REGISTRY, 'ar_blue60_heavy_shoes'), 'dmg_shoes', { durability: 100 });
    bag.state.items.push(shoes);
    bag.equipFromBag(shoes.uid, 'shoes');
    return bag;
  }

  it('赛丽亚：背包 + 身上全部装备，费用 = Σ 缺失耐久 × 10，与 repairAll 一致', () => {
    const bag = damagedBag();
    const policy = repairPolicyFor('selia');
    expect(policy.options).toEqual({});
    const preview = previewRepair(bag, policy);
    expect(preview.count).toBe(2);
    expect(preview.cost).toBe(45 * 10 + 20 * 10);
    const result = repairAll(bag.state, bag.wallet, EQUIPMENT_REGISTRY, policy.options);
    expect(result.ok).toBe(true);
    expect(result.cost).toBe(preview.cost);
    expect(result.items).toHaveLength(preview.count);
    expect(repairPolicyFor('kiri').options).toEqual({});
  });

  it('林纳斯：免费、只修武器（身上的武器也修）', () => {
    const bag = damagedBag();
    const weapon = createInstance(getItem(EQUIPMENT_REGISTRY, 'wp_tulu'), 'dmg_tulu', { durability: 1 });
    bag.state.items.push(weapon);
    bag.equipFromBag(weapon.uid, 'weapon');
    const policy = repairPolicyFor('linus');
    expect(policy.options).toEqual({ free: true, slots: ['weapon'] });
    const preview = previewRepair(bag, policy);
    expect(preview.count).toBe(2);
    expect(preview.cost).toBe(0);
    const result = repairAll(bag.state, bag.wallet, EQUIPMENT_REGISTRY, policy.options);
    expect(result.ok).toBe(true);
    expect(result.cost).toBe(0);
    expect(result.items.map((item) => item.itemId).sort()).toEqual(['wp_tulu', 'wp_wanren']);
    expect(bag.wallet.gold).toBe(10_000);
  });

  it('没有要修的：预览 0 件，repairAll 拒绝并给原因', () => {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, {}, { gold: 10_000 });
    bag.add('wp_wanren');
    const policy = repairPolicyFor('selia');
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

describe('NPC 对话 · 强化 / 增幅结果文案', () => {
  function richBag(): EquipmentBag {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 }, { gold: 500_000_000, materials: { [MATERIAL_LUYAN]: 500, [MATERIAL_MAODUN]: 500 } });
    return bag;
  }

  it('强化：成功 +N / 失败不变 / 归 0 / 破碎 / 被拒绝（原因来自规则层）', () => {
    const bag = richBag();
    const plus = (enhance: number): string => bag.add('wp_tulu', { enhance }).uid;
    expect(enhanceOutcomeText(bag.enhance(plus(0), rigged(true)))).toEqual({ text: '强化成功 +1', tone: 'good' });
    expect(enhanceOutcomeText(bag.enhance(plus(6), rigged(false)))).toEqual({ text: '强化失败（+6 不变）', tone: 'bad' });
    expect(enhanceFailureRule(8)).toBe('reset');
    expect(enhanceOutcomeText(bag.enhance(plus(8), rigged(false)))).toEqual({ text: '强化失败，等级归 0', tone: 'bad' });
    expect(enhanceOutcomeText(bag.enhance(plus(10), rigged(false)))).toEqual({ text: '装备破碎', tone: 'bad' });
    // 规则层先查材料再查金币：给了炉岩碳但没金币 → 金币不足
    const poor = EquipmentBag.create(EQUIPMENT_REGISTRY, {}, { gold: 0, materials: { [MATERIAL_LUYAN]: 10 } });
    const uid = poor.add('wp_tulu').uid;
    const rejected = poor.enhance(uid, rigged(true));
    expect(rejected.outcome).toBe('rejected');
    expect(enhanceOutcomeText(rejected)).toEqual({ text: rejected.preview.reason, tone: 'neutral' });
    expect(rejected.preview.reason).toContain('金币不足');
  });

  it('增幅：成功 +N / 必成段失败不变 / 降级 / 归 0 / 破碎', () => {
    const bag = richBag();
    const red = (amplify: number): string => {
      const uid = bag.add('wp_tulu', { amplify, redStat: 'int' }).uid;
      return uid;
    };
    expect(amplifyOutcomeText(bag.amplify(red(0), rigged(false)))).toEqual({ text: '增幅失败（+0 不变）', tone: 'bad' });
    expect(amplifyOutcomeText(bag.amplify(red(6), rigged(false)))).toEqual({ text: '增幅失败，降到 +5', tone: 'bad' });
    // amplify-rework-spec §1：失败只降 1 级，永不归 0 / 破碎
    expect(amplifyOutcomeText(bag.amplify(red(8), rigged(false)))).toEqual({ text: '增幅失败，降到 +7', tone: 'bad' });
    expect(amplifyOutcomeText(bag.amplify(red(10), rigged(false)))).toEqual({ text: '增幅失败，降到 +9', tone: 'bad' });
    expect(amplifyOutcomeText(bag.amplify(red(2), rigged(true)))).toEqual({ text: '增幅成功 +3', tone: 'good' });
    expect(amplifyFailureText(12)).toContain('降 1 级');
    expect(NPC_ACTION_DEFS.amplify.note).toContain('78%');
    const plain = bag.add('wp_wanren').uid;
    expect(bag.amplify(plain, rigged(true)).outcome).toBe('rejected');
    expect(amplifyOutcomeText(bag.amplify(plain, rigged(true))).text).toContain('红字');
  });
});
