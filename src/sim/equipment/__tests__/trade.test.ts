import { describe, expect, it } from 'vitest';
import { EQUIPMENT_REGISTRY, SHOP_LOW_EQUIPMENT, SHOP_LOW_STUBS } from '../../../data/equipment';
import { MATERIAL } from '../../../data/equipment/materials';
import { createInstance } from '../registry';
import {
  BUY_PRICE_MULTIPLIER,
  DISASSEMBLE_YIELD,
  MATERIAL_WUSE,
  MAX_DURABILITY,
  REPAIR_PRICE_PER_DURABILITY,
  SELL_BASE_PRICE,
  SHOP_SLOT_ORDER,
  buyItem,
  buyPrice,
  compareShopEquipment,
  disassembleItem,
  disassembleYield,
  isShopLowEquipment,
  repairAll,
  repairCost,
  sellItem, sellItems,
  sellPrice,
  sortShopEquipment,
  type TradeBag,
} from '../trade';
import type { ItemDef, ItemInstance, Rarity } from '../types';
import { ITEMS, MATERIAL_ITEM, REGISTRY } from './helpers';

/**
 * 交易规则 · npc-dialogue-spec §2.1–§2.2（※ 设计值）：
 * 售价 = 基础价 × max(1, level/60) 取整到 10；买价 = 售价 × 4；分解 → 无色小晶块；修理 = ceil(缺失耐久) × 10。
 * 四个操作不可变：返回新 bag / wallet，入参不动；被拒绝 ok=false + reason。
 */

const def = (id: string): ItemDef => ITEMS.find((item) => item.id === id)!;
const inst = (id: string, uid: string, init: Partial<ItemInstance> = {}): ItemInstance => createInstance(def(id), uid, init);
const real = (id: string): ItemDef => EQUIPMENT_REGISTRY.items.get(id)!;
const emptyBag = (): TradeBag => ({ items: [], loadout: {} });
const wallet = (gold: number, materials: Record<string, number> = {}) => ({ gold, materials });
/** 任意品级 / 等级的合成模板（只测价格公式） */
const priced = (rarity: Rarity, level: number): ItemDef => ({ id: `t_${rarity}_${level}`, name: `测试 ${rarity} Lv${level}`, category: 'equipment', slot: 'top', rarity, level, layer: {}, source: 'test', confidence: 'design' });

describe('价格公式（※ 基础价 × 等级系数）', () => {
  it('基础价表：白 100 / 蓝 300 / 紫 900 / 粉 3000 / SS 10000 / 传承 1500 / 勇者 1200', () => {
    expect(SELL_BASE_PRICE).toEqual({ white: 100, blue: 300, purple: 900, pink: 3000, ss: 10000, inherit: 1500, brave: 1200 });
  });

  it('售价 = 基础价 × max(1, level/60)：60 级及以下系数为 1，60 级以上按比例，四舍五入到 10 的倍数', () => {
    expect(sellPrice(priced('white', 60))).toBe(100);
    expect(sellPrice(priced('blue', 60))).toBe(300);
    expect(sellPrice(priced('purple', 55))).toBe(900);
    expect(sellPrice(priced('pink', 55))).toBe(3000);
    expect(sellPrice(priced('ss', 50))).toBe(10000);
    expect(sellPrice(priced('white', 55))).toBe(100);
    // 65 传承：1500 × 65/60 = 1625 → 1630（.5 进位）
    expect(sellPrice(priced('inherit', 65))).toBe(1630);
    // 70 勇者：1200 × 70/60 = 1400
    expect(sellPrice(priced('brave', 70))).toBe(1400);
    // 62 粉：3000 × 62/60 = 3100；65 SS：10000 × 65/60 = 10833.3 → 10830
    expect(sellPrice(priced('pink', 62))).toBe(3100);
    expect(sellPrice(priced('ss', 65))).toBe(10830);
    // 真实数据表：55 紫 万仞圣光剑 900、65 传承上衣 1630、70 勇者散件 1400、55 粉 屠戮之刃 3000
    expect(sellPrice(real('wp_wanren'))).toBe(900);
    expect(sellPrice(real('inh_mojie_light_top'))).toBe(1630);
    expect(sellPrice(real('set_sm_genzhiyuan_top'))).toBe(1400);
    expect(sellPrice(real('wp_tulu'))).toBe(3000);
    for (const value of [SELL_BASE_PRICE.white, SELL_BASE_PRICE.blue]) expect(value % 10).toBe(0);
  });

  it('材料（level 0）按系数 1 计：无色小晶块 100', () => {
    expect(sellPrice(MATERIAL_ITEM)).toBe(100);
    expect(sellPrice(real(MATERIAL.wuse))).toBe(100);
  });

  it('买价 = 售价 × 4', () => {
    expect(BUY_PRICE_MULTIPLIER).toBe(4);
    expect(buyPrice(priced('blue', 60))).toBe(1200);
    expect(buyPrice(priced('white', 60))).toBe(400);
    expect(buyPrice(real('wp_blue60_lightsaber'))).toBe(1200);
    expect(buyPrice(real('inh_mojie_light_top'))).toBe(1630 * 4);
  });
});

describe('分解产出（无色小晶块）', () => {
  it('白 10 / 蓝 30 / 紫 80 / 粉 200 / SS 500 / 传承 120 / 勇者 60', () => {
    expect(DISASSEMBLE_YIELD).toEqual({ white: 10, blue: 30, purple: 80, pink: 200, ss: 500, inherit: 120, brave: 60 });
    expect(disassembleYield(real('ar_blue60_heavy_top'))).toBe(30);
    expect(disassembleYield(real('wp_wanren'))).toBe(80);
    expect(disassembleYield(real('wp_tulu'))).toBe(200);
    expect(disassembleYield(real('ss_wuying'))).toBe(500);
    expect(disassembleYield(real('inh_mojie_light_top'))).toBe(120);
    expect(disassembleYield(real('set_sm_genzhiyuan_top'))).toBe(60);
  });
});

describe('修理费 = ceil(缺失耐久) × 10', () => {
  it('满耐久 0；缺 27 点 270；全坏 1000；超过上限按 0；材料 0', () => {
    expect(MAX_DURABILITY).toBe(100);
    expect(REPAIR_PRICE_PER_DURABILITY).toBe(10);
    expect(repairCost(inst('t_weapon_pink60', 'a'))).toBe(0);
    expect(repairCost(inst('t_weapon_pink60', 'a', { durability: 73 }))).toBe(270);
    expect(repairCost(inst('t_weapon_pink60', 'a', { durability: 0 }))).toBe(1000);
    expect(repairCost(inst('t_weapon_pink60', 'a', { durability: 120 }))).toBe(0);
    // 非整数耐久向上取整：缺 0.5 点按 1 点
    expect(repairCost(inst('t_weapon_pink60', 'a', { durability: 99.5 }))).toBe(10);
    expect(repairCost(createInstance(MATERIAL_ITEM, 'm'), MATERIAL_ITEM)).toBe(0);
  });
});

describe('出售 / 购买', () => {
  it('多件同名装备按实例出售，失效、重复、穿戴中或空选择不部分成交', () => {
    const make = (id: string) => inst('t_weapon_pink60', id);
    const bag: TradeBag = { items: [make('a'), make('b'), make('c')], loadout: { weapon: make('d') } };
    const money = wallet(50);
    const result = sellItems(bag, money, ['c', 'a'], REGISTRY);
    expect(result).toMatchObject({ ok: true, gold: 6000, wallet: { gold: 6050 } });
    expect(result.bag.items.map(item => item.uid)).toEqual(['b']);
    for (const ids of [[], ['a','x'], ['b','b'], ['c','d']]) {
      expect(sellItems(bag, money, ids, REGISTRY)).toMatchObject({ ok: false, bag, wallet: money, gold: 0 });
    }
    expect(bag.items).toHaveLength(3);
    expect(money.gold).toBe(50);
  });

  it('sellItem：从背包移除、金币 += 售价；入参 bag / wallet 不被修改', () => {
    const weapon = inst('t_weapon_pink60', 'w1');
    const bag: TradeBag = { items: [weapon], loadout: {} };
    const money = wallet(500, { [MATERIAL_WUSE]: 3 });
    const r = sellItem(bag, money, 'w1', REGISTRY);
    expect(r).toMatchObject({ ok: true, gold: 3000, wallet: { gold: 3500, materials: { [MATERIAL_WUSE]: 3 } } });
    expect(r.bag.items).toEqual([]);
    expect(r.bag.loadout).toBe(bag.loadout);
    // 不可变
    expect(bag.items).toHaveLength(1);
    expect(money.gold).toBe(500);
    expect(r.wallet).not.toBe(money);
    expect(r.wallet.materials).not.toBe(money.materials);
  });

  it('sellItem 拒绝：身上穿着（先脱下）/ 材料（找格兰蒂斯）/ 不存在；bag / wallet 原样返回', () => {
    const weapon = inst('t_weapon_pink60', 'w1');
    const worn: TradeBag = { items: [], loadout: { weapon } };
    const r1 = sellItem(worn, wallet(0), 'w1', REGISTRY);
    expect(r1.ok).toBe(false);
    expect(r1.reason).toContain('脱下');
    expect(r1.bag).toBe(worn);
    expect(r1.gold).toBe(0);

    const mat = createInstance(MATERIAL_ITEM, 'm1', { count: 5 });
    const withMat: TradeBag = { items: [mat], loadout: {} };
    const r2 = sellItem(withMat, wallet(0), 'm1', REGISTRY);
    expect(r2.ok).toBe(false);
    expect(r2.reason).toContain('格兰蒂斯');
    expect(withMat.items).toHaveLength(1);

    const r3 = sellItem(emptyBag(), wallet(0), 'ghost', REGISTRY);
    expect(r3.ok).toBe(false);
    expect(r3.reason).toContain('没有');
    expect(r3.wallet.gold).toBe(0);
  });

  it('buyItem：扣买价、新实例进背包（uid = 调用方给，耐久 100）；入参不动', () => {
    const bag = emptyBag();
    const money = wallet(1200);
    const r = buyItem(bag, money, def('t_weapon_blue60'), 'shop_1');
    expect(r).toMatchObject({ ok: true, price: 1200, instance: { uid: 'shop_1', itemId: 't_weapon_blue60', durability: 100, count: 1, enhance: 0, amplify: 0 } });
    expect(r.wallet.gold).toBe(0);
    expect(r.bag.items).toHaveLength(1);
    expect(bag.items).toHaveLength(0);
    expect(money.gold).toBe(1200);
  });

  it('buyItem 拒绝：金币不足（提示需要金额）/ 非装备；不动 bag / wallet', () => {
    const bag = emptyBag();
    const poor = wallet(1199);
    const r = buyItem(bag, poor, def('t_weapon_blue60'), 'shop_1');
    expect(r.ok).toBe(false);
    expect(r.price).toBe(1200);
    expect(r.reason).toContain('金币不足');
    expect(r.reason).toContain('1,200');
    expect(r.bag).toBe(bag);
    expect(r.wallet).toBe(poor);
    expect(r.instance).toBeUndefined();
    expect(poor.gold).toBe(1199);

    const m = buyItem(bag, wallet(9999), MATERIAL_ITEM, 'shop_2');
    expect(m.ok).toBe(false);
    expect(m.reason).toContain('格兰蒂斯');
  });

  it('金币守恒：买 → 卖 同一件净损 3 × 售价；卖 → 买 → 卖 净损 2 × 售价；钱包差值 = 物品数变化 × 对应价格', () => {
    const start = 10_000;
    const blue = def('t_weapon_blue60');
    const b1 = buyItem(emptyBag(), wallet(start), blue, 'x1');
    expect(b1.wallet.gold).toBe(start - 4 * 300);
    const s1 = sellItem(b1.bag, b1.wallet, 'x1', REGISTRY);
    expect(s1.wallet.gold).toBe(start - 3 * 300);
    expect(s1.bag.items).toHaveLength(0);

    const w = inst('t_weapon_pink60', 'p1');
    const s2 = sellItem({ items: [w], loadout: {} }, wallet(start), 'p1', REGISTRY);
    const b2 = buyItem(s2.bag, s2.wallet, def('t_weapon_pink60'), 'p2');
    const s3 = sellItem(b2.bag, b2.wallet, 'p2', REGISTRY);
    expect(s3.wallet.gold).toBe(start - 2 * 3000);
  });
});

describe('分解（林纳斯）', () => {
  it('disassembleItem：移除装备，无色小晶块 += 产出（合入已有堆叠）；materials 是本次增量', () => {
    const top = inst('t_top_purple55', 'top1');
    const bag: TradeBag = { items: [top], loadout: {} };
    const money = wallet(5, { [MATERIAL_WUSE]: 7, [MATERIAL.luyan]: 3 });
    const r = disassembleItem(bag, money, 'top1', REGISTRY);
    expect(r.ok).toBe(true);
    expect(r.amount).toBe(80);
    expect(r.materials).toEqual({ [MATERIAL_WUSE]: 80 });
    expect(r.wallet).toEqual({ gold: 5, materials: { [MATERIAL_WUSE]: 87, [MATERIAL.luyan]: 3 } });
    expect(r.bag.items).toEqual([]);
    expect(money.materials[MATERIAL_WUSE]).toBe(7);
    expect(bag.items).toHaveLength(1);
  });

  it('拒绝：身上穿着 / 材料 / 不存在', () => {
    const weapon = inst('t_weapon_blue60', 'w1');
    const worn: TradeBag = { items: [], loadout: { weapon } };
    const r1 = disassembleItem(worn, wallet(0), 'w1', REGISTRY);
    expect(r1).toMatchObject({ ok: false, amount: 0, materials: {} });
    expect(r1.reason).toContain('脱下');
    const mat = createInstance(MATERIAL_ITEM, 'm1');
    const r2 = disassembleItem({ items: [mat], loadout: {} }, wallet(0), 'm1', REGISTRY);
    expect(r2.ok).toBe(false);
    expect(r2.reason).toContain('材料');
    expect(disassembleItem(emptyBag(), wallet(0), 'ghost', REGISTRY).ok).toBe(false);
  });
});

describe('修理（赛丽亚 / 林纳斯）', () => {
  /** 背包：武器缺 50、上衣满、材料 durability 0；身上：头肩缺 20、戒指满 */
  function fixture(): { bag: TradeBag; weapon: ItemInstance; top: ItemInstance; mat: ItemInstance; shoulder: ItemInstance; ring: ItemInstance } {
    const weapon = inst('t_weapon_pink60', 'w', { durability: 50 });
    const top = inst('t_top_blue60', 'top');
    const mat = createInstance(MATERIAL_ITEM, 'm', { count: 2 });
    const shoulder = inst('t_set_shoulder', 'sh', { durability: 80 });
    const ring = inst('t_ring_blue60', 'ring');
    return { bag: { items: [weapon, top, mat], loadout: Object.freeze({ shoulder, ring1: ring }) }, weapon, top, mat, shoulder, ring };
  }

  it('勾选修理只结算指定实例，未选装备保持原耐久', () => {
    const f = fixture();
    const options = { uids: new Set(['sh']), freeWeapons: true };
    const result = repairAll(f.bag, wallet(200), REGISTRY, options);
    expect(result.cost).toBe(200);
    expect(result.bag.items[0]).toBe(f.weapon);
    expect(result.bag.loadout.shoulder?.durability).toBe(MAX_DURABILITY);
    expect(repairAll(f.bag, wallet(199), REGISTRY, options).ok).toBe(false);
    expect(repairAll(f.bag, wallet(700), REGISTRY, { uids: new Set() }).ok).toBe(false);
    expect(repairAll(f.bag, wallet(0), REGISTRY, { uids: new Set(['w']), freeWeapons: true })).toMatchObject({ ok: true, cost: 0 });
  });

  it('repairAll：背包 + 身上一起修，cost = Σ 缺失耐久 × 10（500 + 200），只替换修好的实例，其余保持同一对象；入参不动', () => {
    const f = fixture();
    const money = wallet(10_000);
    const r = repairAll(f.bag, money, REGISTRY);
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(700);
    expect(r.wallet.gold).toBe(9300);
    expect(r.items.map((i) => i.uid).sort()).toEqual(['sh', 'w']);
    for (const item of r.items) expect(item.durability).toBe(MAX_DURABILITY);
    const [w2, top2, m2] = r.bag.items;
    expect(w2).toMatchObject({ uid: 'w', durability: 100 });
    expect(w2).not.toBe(f.weapon);
    expect(top2).toBe(f.top);
    expect(m2).toBe(f.mat);
    expect(m2?.durability).toBe(0);
    expect(r.bag.loadout.shoulder).toMatchObject({ uid: 'sh', durability: 100 });
    expect(r.bag.loadout.shoulder).not.toBe(f.shoulder);
    expect(r.bag.loadout.ring1).toBe(f.ring);
    // 不可变：原实例与原 bag 不变
    expect(f.weapon.durability).toBe(50);
    expect(f.shoulder.durability).toBe(80);
    expect(f.bag.loadout.shoulder).toBe(f.shoulder);
    expect(f.bag.items[0]).toBe(f.weapon);
    expect(money.gold).toBe(10_000);
  });

  it('金币不足：ok=false，reason 带需要金额，cost 仍给出报价，bag / wallet 原样', () => {
    const f = fixture();
    const poor = wallet(699);
    const r = repairAll(f.bag, poor, REGISTRY);
    expect(r.ok).toBe(false);
    expect(r.cost).toBe(700);
    expect(r.reason).toContain('金币不足');
    expect(r.reason).toContain('700');
    expect(r.items).toEqual([]);
    expect(r.bag).toBe(f.bag);
    expect(r.wallet).toBe(poor);
    expect(f.weapon.durability).toBe(50);
  });

  it('林纳斯：free 不收钱；slots 限定武器 → 只修武器（身上的头肩不动）', () => {
    const f = fixture();
    const r = repairAll(f.bag, wallet(0), REGISTRY, { free: true, slots: ['weapon'] });
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(0);
    expect(r.wallet.gold).toBe(0);
    expect(r.items.map((i) => i.uid)).toEqual(['w']);
    expect(r.bag.items[0]).toMatchObject({ uid: 'w', durability: 100 });
    expect(r.bag.loadout.shoulder).toBe(f.shoulder);
    // 只限定部位、不免费：武器 500
    expect(repairAll(f.bag, wallet(10_000), REGISTRY, { slots: ['weapon'] })).toMatchObject({ ok: true, cost: 500 });
  });

  it('没有需要修理的装备 → 拒绝', () => {
    const bag: TradeBag = { items: [inst('t_top_blue60', 'top')], loadout: {} };
    const r = repairAll(bag, wallet(10_000), REGISTRY);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('没有需要修理');
    expect(r.cost).toBe(0);
  });
});

describe('蓝白装备商店（清单规则 + 数据表 src/data/equipment/shop-low.ts）', () => {
  it('isShopLowEquipment：装备、白 / 蓝、55–60 级才进店', () => {
    expect(isShopLowEquipment(real('ar_blue60_heavy_top'))).toBe(true);
    expect(isShopLowEquipment(real('acc_blue60_necklace'))).toBe(true);
    expect(isShopLowEquipment(real('wp_blue60_lightsaber'))).toBe(true);
    expect(isShopLowEquipment(real('ar_white55_top'))).toBe(true);
    expect(isShopLowEquipment(real('wp_wanren'))).toBe(false); // 紫
    expect(isShopLowEquipment(real('set_sm_genzhiyuan_top'))).toBe(false); // 勇者 70
    expect(isShopLowEquipment(real('ar_heisewenyi_top'))).toBe(false); // 粉 68
    expect(isShopLowEquipment(real(MATERIAL.wuse))).toBe(false); // 材料
    expect(isShopLowEquipment(priced('blue', 54))).toBe(false);
    expect(isShopLowEquipment(priced('blue', 61))).toBe(false);
  });

  it('排序：按部位（武器 → 防具 → 首饰 …）→ 等级 → id，稳定且不改入参', () => {
    expect(SHOP_SLOT_ORDER.slice(0, 6)).toEqual(['weapon', 'top', 'shoulder', 'bottom', 'shoes', 'belt']);
    const ring = real('acc_blue60_ring');
    const weapon = real('wp_blue60_katana');
    const top = real('ar_blue60_heavy_top');
    const input = [ring, weapon, top];
    expect(sortShopEquipment(input).map((d) => d.id)).toEqual([weapon.id, top.id, ring.id]);
    expect(input.map((d) => d.id)).toEqual([ring.id, weapon.id, top.id]);
    expect(compareShopEquipment(real('wp_blue60_club'), real('wp_blue60_greatsword'))).toBeLessThan(0); // 同部位按 id
    expect(compareShopEquipment(real('ar_white55_top'), real('ar_blue60_heavy_top'))).toBeLessThan(0); // 同部位 55 < 60
  });

  it('清单：全部为蓝 / 白 55–60 装备且已按部位排好；每件都在 EQUIPMENT_REGISTRY 里（同一对象）；含 6 件 ※ 占位（stub）', () => {
    expect(SHOP_LOW_EQUIPMENT.length).toBeGreaterThanOrEqual(6);
    for (const item of SHOP_LOW_EQUIPMENT) {
      expect(isShopLowEquipment(item), item.id).toBe(true);
      expect(EQUIPMENT_REGISTRY.items.get(item.id), item.id).toBe(item);
    }
    for (let i = 1; i < SHOP_LOW_EQUIPMENT.length; i++) expect(compareShopEquipment(SHOP_LOW_EQUIPMENT[i - 1]!, SHOP_LOW_EQUIPMENT[i]!), SHOP_LOW_EQUIPMENT[i]!.id).toBeLessThanOrEqual(0);
    const ids = SHOP_LOW_EQUIPMENT.map((d) => d.id);
    expect(ids).toEqual(expect.arrayContaining(['wp_blue60_lightsaber', 'wp_blue60_shortsword', 'wp_blue60_katana', 'wp_blue60_greatsword', 'wp_blue60_club', 'ar_white55_top', 'ar_blue60_heavy_top', 'acc_blue60_necklace', 'sup_blue60']));
    expect(ids[0]).toBe('wp_blue60_club'); // 武器排最前，同部位按 id
    expect(SHOP_LOW_EQUIPMENT.filter((d) => d.slot === 'weapon').every((d) => d.weaponType !== undefined)).toBe(true);
    // 占位：6 件、全部 stub 且已在表里
    expect(SHOP_LOW_STUBS).toHaveLength(6);
    for (const stub of SHOP_LOW_STUBS) {
      expect(stub.stub, stub.id).toBe(true);
      expect(stub.source, stub.id).toContain('※');
      expect(ids, stub.id).toContain(stub.id);
    }
    // 现有数据的 60 级蓝防具 15 件也都在
    expect(SHOP_LOW_EQUIPMENT.filter((d) => d.id.startsWith('ar_blue60_'))).toHaveLength(15);
  });

  it('商店买卖走真实注册表：买 60 级蓝光剑 1200，卖回 300', () => {
    const saber = real('wp_blue60_lightsaber');
    const bought = buyItem(emptyBag(), wallet(1200), saber, 'shop_1');
    expect(bought).toMatchObject({ ok: true, price: 1200, wallet: { gold: 0 } });
    const sold = sellItem(bought.bag, bought.wallet, 'shop_1', EQUIPMENT_REGISTRY);
    expect(sold).toMatchObject({ ok: true, gold: 300, wallet: { gold: 300 } });
  });
});
