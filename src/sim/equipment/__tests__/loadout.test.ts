import { describe, expect, it } from 'vitest';
import { computePanel } from '../../stats/panel';
import { createBlock } from '../../stats/block';
import { AMPLIFY_MAX, AMPLIFY_PDEF_PER_LEVEL } from '../amplify';
import { activeSetEffects, applyLoadout, canEquip, computeLoadout, countSets, createModifierProvider, equip, itemLayer, skillModifiersFor, unequip, weaponAmplifyOf } from '../loadout';
import { createInstance, createRegistry } from '../registry';
import { EQUIPMENT_REGISTRY, buildLoadout, loadoutResultOf, type LoadoutSpec } from '../../../data/equipment';
import { SLOT_FAMILY, type EquipSlot, type Loadout } from '../types';
import { ENHANCE_TEST_ITEM, ENHANCE_TEST_RING, ITEMS, MATERIAL_ITEM, REGISTRY, SKILL_INFO, STONE_ITEM } from './helpers';

const skillInfoOf = (id: string) => SKILL_INFO[id as keyof typeof SKILL_INFO];
const DEPS = { skillInfoOf };

describe('itemLayer：单件属性汇总', () => {
  it('基础 + 强化无视 + 增幅红字 / 无视 + 附魔', () => {
    const w = ENHANCE_TEST_ITEM;
    expect(itemLayer(createInstance(w, 'w'), w, REGISTRY)).toEqual({ weaponPhys: 500, weaponMag: 450, independent: 300, str: 20 });
    expect(itemLayer(createInstance(w, 'w', { enhance: 12 }), w, REGISTRY)).toMatchObject({ str: 20, ignoreAtk: 232 });
    const red = createInstance(w, 'w', { redStat: 'str', amplify: 10, enchantId: 'ench_a' });
    expect(itemLayer(red, w, REGISTRY)).toMatchObject({ str: 20 + 28 + 30, ignoreAtk: 146 });
    // 红字 +0（未增幅）：不给红字数值、不给无视
    expect(itemLayer(createInstance(w, 'w', { redStat: 'int' }), w, REGISTRY)).toEqual({ weaponPhys: 500, weaponMag: 450, independent: 300, str: 20 });
  });

  it('非武器部位增幅只加防御：每级 +200 物防（※ 设计值），武器增幅不加物防（amplify-rework-spec §2）', () => {
    const top = ITEMS[2]!; // 紫 55 上衣
    const topRed = createInstance(top, 't', { redStat: 'vit', amplify: 5 });
    // 红字体力 round(12 × 0.8) = 10 + 无视 42 + 物防 200 × 5
    expect(itemLayer(topRed, top, REGISTRY)).toEqual({ str: 25, hp: 200, vit: Math.round(12 * 0.8), ignoreAtk: 42, pdef: AMPLIFY_PDEF_PER_LEVEL * 5 });
    expect(AMPLIFY_PDEF_PER_LEVEL).toBe(200);
    // 武器部位：红字 + 无视，没有物防（它的增幅走伤害乘区 weaponAmplifyOf）
    const weaponRed = createInstance(ENHANCE_TEST_ITEM, 'w', { redStat: 'str', amplify: 5 });
    expect(itemLayer(weaponRed, ENHANCE_TEST_ITEM, REGISTRY)).toEqual({ weaponPhys: 500, weaponMag: 450, independent: 300, str: 20 + 12, ignoreAtk: 42 });
    // 首饰 / 魔法石等非武器部位同样加物防（覆盖到上限 +25：每级 +200 物防）
    const stoneRed = createInstance(STONE_ITEM, 's', { redStat: 'spr', amplify: 2 });
    expect(itemLayer(stoneRed, STONE_ITEM, REGISTRY)).toMatchObject({ pdef: 400 });
    const topMax = createInstance(top, 't25', { redStat: 'vit', amplify: 25 });
    expect(itemLayer(topMax, top, REGISTRY)).toEqual({ str: 25, hp: 200, vit: Math.round(257 * 0.8), ignoreAtk: 1356, pdef: AMPLIFY_PDEF_PER_LEVEL * 25 });
    // 红字 +0：不加物防
    expect(itemLayer(createInstance(top, 't', { redStat: 'vit' }), top, REGISTRY)).toEqual({ str: 25, hp: 200 });
  });

  it('weaponAmplifyOf：只读武器部位，取强化与红字增幅里较大的一个；无武器 / 非武器部位 / 没红字的增幅等级 = 0', () => {
    expect(weaponAmplifyOf({}, REGISTRY)).toBe(0);
    expect(weaponAmplifyOf({ top: createInstance(ITEMS[2]!, 't', { redStat: 'vit', amplify: 9 }) }, REGISTRY)).toBe(0);
    expect(weaponAmplifyOf({ weapon: createInstance(ENHANCE_TEST_ITEM, 'w') }, REGISTRY)).toBe(0);
    expect(weaponAmplifyOf({ weapon: createInstance(ENHANCE_TEST_ITEM, 'w', { amplify: 9 }) }, REGISTRY)).toBe(0); // 没红字不算
    // 武器强化与增幅同乘区（用户 2026-12-11）：没红字的武器看强化等级
    expect(weaponAmplifyOf({ weapon: createInstance(ENHANCE_TEST_ITEM, 'w', { enhance: 25 }) }, REGISTRY)).toBe(25);
    expect(weaponAmplifyOf({ weapon: createInstance(ENHANCE_TEST_ITEM, 'w', { enhance: 99 }) }, REGISTRY)).toBe(AMPLIFY_MAX);
    // 两者都有（规则上红字装备强化为 0，这里只防脏数据）：取较大者
    expect(weaponAmplifyOf({ weapon: createInstance(ENHANCE_TEST_ITEM, 'w', { enhance: 12, redStat: 'str', amplify: 10 }) }, REGISTRY)).toBe(12);
    expect(weaponAmplifyOf({ weapon: createInstance(ENHANCE_TEST_ITEM, 'w', { redStat: 'str', amplify: 13 }) }, REGISTRY)).toBe(13);
    expect(weaponAmplifyOf({ weapon: createInstance(ENHANCE_TEST_ITEM, 'w', { redStat: 'str', amplify: 25 }) }, REGISTRY)).toBe(25);
    expect(weaponAmplifyOf({ weapon: createInstance(ENHANCE_TEST_ITEM, 'w', { redStat: 'str', amplify: 99 }) }, REGISTRY)).toBe(AMPLIFY_MAX);
    expect(AMPLIFY_MAX).toBe(25);
    // 武器槽里放了非武器模板（规则上穿不上，函数按模板部位守门）→ 0
    expect(weaponAmplifyOf({ weapon: createInstance(ITEMS[2]!, 't', { redStat: 'vit', amplify: 9 }) }, REGISTRY)).toBe(0);
    // 真实数据表：+12 增幅的屠戮之刃 → 12
    const tulu = EQUIPMENT_REGISTRY.items.get('wp_tulu')!;
    expect(weaponAmplifyOf({ weapon: createInstance(tulu, 'w', { redStat: 'int', amplify: 12 }) }, EQUIPMENT_REGISTRY)).toBe(12);
  });
});

describe('穿脱规则', () => {
  it('部位要匹配、等级要够', () => {
    const ring = ENHANCE_TEST_RING;
    expect(canEquip(createInstance(ring, 'r'), ring, 'ring1', 70).ok).toBe(true);
    expect(canEquip(createInstance(ring, 'r'), ring, 'bracelet1', 70).ok).toBe(false);
    const top55 = ITEMS[2]!;
    expect(canEquip(createInstance(top55, 't'), top55, 'top', 50).reason).toContain('需要等级 55');
    expect(canEquip(createInstance(MATERIAL_ITEM, 'm'), MATERIAL_ITEM, 'top').ok).toBe(false);
  });

  it('equip / unequip 返回新的 Loadout，原对象不变；已有装备被换下', () => {
    const w = ENHANCE_TEST_ITEM;
    const a = createInstance(w, 'a');
    const b = createInstance(w, 'b');
    const l0: Loadout = {};
    const l1 = equip(l0, a, w, 'weapon').loadout;
    expect(l0).toEqual({});
    expect(l1.weapon).toBe(a);
    const { loadout: l2, replaced } = equip(l1, b, w, 'weapon');
    expect(replaced).toBe(a);
    expect(l2.weapon).toBe(b);
    const { loadout: l3, removed } = unequip(l2, 'weapon');
    expect(removed).toBe(b);
    expect(l3.weapon).toBeUndefined();
    expect(unequip(l3, 'weapon').removed).toBeUndefined();
    expect(() => equip(l0, a, w, 'top')).toThrow();
  });
});

describe('套装件数与阈值', () => {
  const setTop = ITEMS[5]!;
  const setShoulder = ITEMS[6]!;
  const setBottom = ITEMS[7]!;

  it('countSets：同部位只算一件（两个手镯 = 1 件）', () => {
    const brace = EQUIPMENT_REGISTRY.items.get('set_sm_genzhiyuan_bracelet')!;
    const items = [
      { slot: 'bracelet1' as const, instance: createInstance(brace, 'b1'), def: brace },
      { slot: 'bracelet2' as const, instance: createInstance(brace, 'b2'), def: brace },
      { slot: 'top' as const, instance: createInstance(EQUIPMENT_REGISTRY.items.get('set_sm_genzhiyuan_top')!, 't'), def: EQUIPMENT_REGISTRY.items.get('set_sm_genzhiyuan_top')! },
    ];
    expect(countSets(items, EQUIPMENT_REGISTRY)).toEqual({ set_sm_genzhiyuan: 2 });
  });

  it('activeSetEffects：未达阈值不生效；达到后按阈值升序全部生效', () => {
    expect(activeSetEffects('t_set', 1, REGISTRY)).toEqual([]);
    expect(activeSetEffects('t_set', 2, REGISTRY).map((a) => a.threshold)).toEqual([2]);
    expect(activeSetEffects('t_set', 3, REGISTRY).map((a) => a.threshold)).toEqual([2, 3]);
    expect(activeSetEffects('t_set', 9, REGISTRY).map((a) => a.threshold)).toEqual([2, 3]);
    expect(activeSetEffects('nope', 3, REGISTRY)).toEqual([]);
  });

  it('computeLoadout：数值被动进层、技能修改进 contributions、技能等级进 skillLevels', () => {
    const loadout: Loadout = {
      top: createInstance(setTop, 'a'),
      shoulder: createInstance(setShoulder, 'b'),
      bottom: createInstance(setBottom, 'c'),
    };
    const r = computeLoadout(loadout, { registry: REGISTRY });
    expect(r.setCounts).toEqual({ t_set: 3 });
    expect(r.layer).toEqual({ str: 10 + 8 + 9 + 10 });
    expect(r.activeThresholds).toEqual([{ setId: 't_set', threshold: 2 }, { setId: 't_set', threshold: 3 }]);
    expect(r.contributions).toEqual([
      { skillId: 'sk_a', mod: { damagePct: 20 }, source: 't_set@2' },
      { skillId: 'sk_a', mod: { cooldownPct: -30 }, source: 't_set@3' },
      { skillId: 'sk_b', mod: { hitsAdd: 1, requiresBuff: 'buff_x' }, source: 't_set@3' },
    ]);
    expect(r.skillLevels).toEqual({ sk_a: 1 });
    expect(r.weaponElement).toBeUndefined();
  });
});

describe('skillModifiersFor：SkillModifiers 合成', () => {
  const three: Loadout = {
    top: createInstance(ITEMS[5]!, 'a'),
    shoulder: createInstance(ITEMS[6]!, 'b'),
    bottom: createInstance(ITEMS[7]!, 'c'),
  };
  const r = computeLoadout(three, { registry: REGISTRY });

  it('攻击 +% 与 CD −% 分别取值；不相关的技能为 0', () => {
    const a = skillModifiersFor(r, 'sk_a', DEPS);
    expect(a.damagePct).toBeCloseTo(20, 10);
    expect(a).toMatchObject({ cooldownPct: -30, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 });
    expect(skillModifiersFor(r, 'sk_zzz', DEPS)).toEqual({ damagePct: 0, cooldownPct: 0, mpPct: 0, hitsPct: 0, rangePct: 0, hitstopPct: 0 });
  });

  it('requiresBuff：没有对应 buff（传空集）不生效；有 buff 时「多段 +1」按技能段数换成百分比；不传 buff 集合 = 不过滤', () => {
    expect(skillModifiersFor(r, 'sk_b', DEPS, new Set()).hitsPct).toBe(0);
    expect(skillModifiersFor(r, 'sk_b', DEPS, new Set(['buff_x'])).hitsPct).toBe(50);
    expect(skillModifiersFor(r, 'sk_b', DEPS).hitsPct).toBe(50);
    // 没有技能基础信息时无法换算，保持 0（contributions 里仍可见）
    expect(skillModifiersFor(r, 'sk_b', undefined, new Set(['buff_x'])).hitsPct).toBe(0);
  });

  it('createModifierProvider 每次读当前 buff', () => {
    let buffs: ReadonlySet<string> = new Set<string>();
    const provider = createModifierProvider(r, DEPS, () => buffs);
    expect(provider('sk_b').hitsPct).toBe(0);
    buffs = new Set(['buff_x']);
    expect(provider('sk_b').hitsPct).toBe(50);
  });
});

describe('真实异界套：3/6/9 效果（equipment.md §2–§4）', () => {
  const pieces = (setId: string, slots: readonly string[]): Loadout => buildLoadout(Object.fromEntries(slots.map((s) => [s, `${setId}_${SLOT_FAMILY[s as EquipSlot]}`])) as LoadoutSpec, setId);

  it('七伤剑气 6 件：拔刀斩 攻击 20% × 20% 乘算 = 44%、CD −30%、范围 +30%', () => {
    const r = loadoutResultOf(pieces('set_sm_qishang', ['top', 'shoulder', 'bottom', 'shoes', 'belt', 'necklace']));
    expect(r.setCounts).toEqual({ set_sm_qishang: 6 });
    expect(r.activeThresholds.map((a) => a.threshold)).toEqual([3, 6]);
    const m = skillModifiersFor(r, 'sm_badao', { skillInfoOf: () => undefined });
    expect(m.damagePct).toBeCloseTo(44, 10);
    expect(m.cooldownPct).toBe(-30);
    expect(m.rangePct).toBe(30);
    // 破空拔刀斩 6 件：攻击 +40%、CD −30%
    const d = skillModifiersFor(r, 'sm_dabadao', { skillInfoOf: () => undefined });
    expect(d.damagePct).toBeCloseTo(40, 10);
    expect(d.cooldownPct).toBe(-30);
  });

  it('九件套达到 9 件：三个阈值全部生效（苍鹰之眸 物暴 +5% × 3 = 15%、武器奥义 +1 +2 +3 = 6）', () => {
    const r = loadoutResultOf(pieces('set_sm_cangying', ['top', 'shoulder', 'bottom', 'shoes', 'belt', 'necklace', 'bracelet1', 'ring1', 'support']));
    expect(r.setCounts).toEqual({ set_sm_cangying: 9 });
    expect(r.activeThresholds.map((a) => a.threshold)).toEqual([3, 6, 9]);
    expect(r.layer.pcrit).toBe(15);
    expect(r.skillLevels).toEqual({ sm_mastery: 6 });
    // 剑魂重构后 3 件原「流心：刺 +10%」改为「幻影剑舞 +10%」，与 9 件 +30% 乘算：(1.30 × 1.10 − 1) × 100 = 43
    expect(skillModifiersFor(r, 'sm_jianwu', { skillInfoOf: () => undefined }).damagePct).toBeCloseTo(43, 10);
    // 再多穿一个手镯 / 戒指：同部位只算一件，件数不变
    const ten = loadoutResultOf(pieces('set_sm_cangying', ['top', 'shoulder', 'bottom', 'shoes', 'belt', 'necklace', 'bracelet1', 'ring1', 'support', 'bracelet2', 'ring2']));
    expect(ten.setCounts).toEqual({ set_sm_cangying: 9 });
  });

  it('无限猛袭 3 件「双刀下」条件：没有血之狂暴 buff 时 +50% 不生效（activeBuffIds 传空集 = 没有任何 buff；不传 = 不过滤）', () => {
    const r = loadoutResultOf(pieces('set_bz_wuxian', ['top', 'shoulder', 'bottom']));
    const deps = { skillInfoOf: () => undefined };
    expect(skillModifiersFor(r, 'bz_shihun_zhishou', deps, new Set()).damagePct).toBe(0);
    expect(skillModifiersFor(r, 'bz_shihun_zhishou', deps, new Set(['bz_xuezhi_kuangbao'])).damagePct).toBe(50);
    expect(skillModifiersFor(r, 'bz_shihun_zhishou', deps).damagePct).toBe(50);
    // 非条件项照常：噬魂之手 CD −25%
    expect(skillModifiersFor(r, 'bz_shihun_zhishou', deps).cooldownPct).toBe(-25);
  });

  it('单件自带全技能增伤 mods 乘算：两件 +9% = 18.81%', () => {
    const customReg = createRegistry(
      [
        { id: 'c_top', name: '散件·上衣', category: 'equipment', slot: 'top', rarity: 'brave', level: 70, layer: {}, mods: { '*': { damagePct: 9 } }, source: 't', confidence: 'design' },
        { id: 'c_shoulder', name: '散件·护肩', category: 'equipment', slot: 'shoulder', rarity: 'brave', level: 70, layer: {}, mods: { '*': { damagePct: 9 } }, source: 't', confidence: 'design' },
      ],
      [],
      [],
    );
    const loadout = {
      top: createInstance(customReg.items.get('c_top')!, 'u1'),
      shoulder: createInstance(customReg.items.get('c_shoulder')!, 'u2'),
    };
    const r = computeLoadout(loadout, { registry: customReg });
    expect(skillModifiersFor(r, 'any_skill', { skillInfoOf: () => undefined }).damagePct).toBeCloseTo(18.81, 10);
    expect(skillModifiersFor(r, 'any_skill', { skillInfoOf: () => undefined }).cooldownPct).toBe(0);
  });

  it('「CD −Ns」先减固定秒再乘百分比：终极鲁莽 3 件 怒气爆发（10s）CD −6s → −60%', () => {
    const r = loadoutResultOf(pieces('set_bz_luman', ['top', 'shoulder', 'bottom']));
    expect(skillModifiersFor(r, 'bz_nuqi', { skillInfoOf: () => ({ cooldownTicks: 600, hits: 1 }) }).cooldownPct).toBeCloseTo(-60, 10);
    // 没有技能信息：固定秒无法换算 → 0
    expect(skillModifiersFor(r, 'bz_nuqi', { skillInfoOf: () => undefined }).cooldownPct).toBe(0);
  });

  it('「次数 +1」：秘技传授者 3 件 猛龙断空斩（5 段）→ hitsPct 20', () => {
    const r = loadoutResultOf(pieces('set_sm_miji', ['top', 'shoulder', 'bottom']));
    expect(skillModifiersFor(r, 'sm_menglong', { skillInfoOf: () => ({ cooldownTicks: 900, hits: 5 }) }).hitsPct).toBe(20);
  });

  it('勇者 9 件抗魔值合计 115 ≥ 地狱门槛 110（formulas §6）', () => {
    const r = loadoutResultOf(pieces('set_sm_genzhiyuan', ['top', 'shoulder', 'bottom', 'shoes', 'belt', 'necklace', 'bracelet1', 'ring1', 'support']));
    expect(r.layer.antiMagic).toBe(115);
  });
});

describe('穿脱 → 属性重算（applyLoadout → computePanel）', () => {
  const base = createBlock({ level: 70, base: { str: 720, hp: 1000 } });
  const w = ENHANCE_TEST_ITEM;

  it('裸装面板物攻 0；穿上武器后 面板 = 500 × (1 + 740/250) = 1980', () => {
    const bare = applyLoadout(base, computeLoadout({}, { registry: REGISTRY }));
    expect(computePanel(bare).physicalAtk).toBe(0);
    const dressed = applyLoadout(base, computeLoadout({ weapon: createInstance(w, 'w') }, { registry: REGISTRY }));
    const panel = computePanel(dressed);
    expect(panel.weaponPhysicalAtk).toBe(500);
    expect(panel.physicalAtk).toBe(1980);
    expect(panel.magicalAtk).toBe(450);
    expect(panel.independent).toBe(300);
    expect(panel.hp).toBe(1000);
    expect(dressed.base).toBe(base.base);
    expect(dressed.buff).toBe(base.buff);
    expect(base.equipment).toEqual({});
  });

  it('+12 强化 → 无视 232；红字增幅 +10 → 力量 +28、无视 146；附魔力量 +30', () => {
    const withEnhance = applyLoadout(base, computeLoadout({ weapon: createInstance(w, 'w', { enhance: 12 }) }, { registry: REGISTRY }));
    expect(computePanel(withEnhance).physicalAtk).toBe(1980 + 232);
    const red = applyLoadout(base, computeLoadout({ weapon: createInstance(w, 'w', { redStat: 'str', amplify: 10, enchantId: 'ench_a' }) }, { registry: REGISTRY }));
    // str = 720 + 20 + 28 + 30 = 798 → 500 × 4.192 = 2096；+146
    expect(computePanel(red).str).toBe(798);
    expect(computePanel(red).physicalAtk).toBe(2096 + 146);
  });

  it('非武器部位增幅 +5 → 面板物防 +1000（每级 +200 ※）；武器增幅 +5 不加物防', () => {
    const top = ITEMS[2]!;
    const withTop = applyLoadout(base, computeLoadout({ top: createInstance(top, 't', { redStat: 'vit', amplify: 5 }) }, { registry: REGISTRY }));
    expect(computePanel(withTop).pdef).toBe(AMPLIFY_PDEF_PER_LEVEL * 5);
    const withWeapon = applyLoadout(base, computeLoadout({ weapon: createInstance(w, 'w', { redStat: 'str', amplify: 5 }) }, { registry: REGISTRY }));
    expect(computePanel(withWeapon).pdef).toBe(0);
  });

  it('武器属性：穿光剑 → 光剑自带光；脱下 → 无', () => {
    const wanren = EQUIPMENT_REGISTRY.items.get('wp_wanren')!;
    const withWeapon = applyLoadout(base, computeLoadout({ weapon: createInstance(wanren, 'w') }, { registry: EQUIPMENT_REGISTRY }));
    expect(computePanel(withWeapon).weaponElement).toBe('light');
    const bare = applyLoadout(withWeapon, computeLoadout({}, { registry: EQUIPMENT_REGISTRY }));
    expect(computePanel(bare).weaponElement).toBeUndefined();
  });

  it('自定义注册表：createRegistry 可装配任意数据表', () => {
    const reg = createRegistry(ITEMS, [], []);
    expect(reg.sets.size).toBe(0);
    expect(reg.items.size).toBe(ITEMS.length);
  });
});
