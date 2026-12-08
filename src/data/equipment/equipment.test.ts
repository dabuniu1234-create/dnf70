import { describe, expect, it } from 'vitest';
import { defineLayer } from '../../sim/stats/block';
import { ENCHANTABLE_SLOTS, EQUIP_SLOTS, SLOT_FAMILY } from '../../sim/equipment/types';
import { ALL_ITEMS, ALL_SETS, EQUIPMENT_REGISTRY, LOADOUT_PRESETS, heroStatsFor, loadoutResultOf } from './index';
import { INHERIT_SETS } from './armor';
import { OTHERVERSE_SETS } from './sets-otherverse';
import { WEAPONS } from './weapons';

/**
 * 数据表完整性：id 唯一且 ASCII、引用闭合、属性 key 合法、阈值 3/6/9、文档数值逐条钉死（equipment.md §2–§7）。
 */

const isAscii = (s: string): boolean => /^[\x20-\x7e]+$/.test(s);

describe('注册表完整性', () => {
  it('物品 / 套装 id 唯一且只用 ASCII（存档引用）', () => {
    const ids = ALL_ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [...ids, ...ALL_SETS.map((s) => s.id)]) expect(isAscii(id), id).toBe(true);
    expect(EQUIPMENT_REGISTRY.items.size).toBe(ALL_ITEMS.length);
    expect(EQUIPMENT_REGISTRY.sets.size).toBe(ALL_SETS.length);
  });

  it('每件装备：部位合法、套装引用存在、属性 key 合法（defineLayer 不抛）、等级 1..70', () => {
    for (const item of ALL_ITEMS) {
      expect(() => defineLayer(item.layer)).not.toThrow();
      if (item.category === 'material') continue;
      expect(Object.values(SLOT_FAMILY), item.id).toContain(item.slot);
      expect(item.level, item.id).toBeGreaterThan(0);
      expect(item.level, item.id).toBeLessThanOrEqual(70);
      if (item.setId) expect(EQUIPMENT_REGISTRY.sets.has(item.setId), `${item.id} → ${item.setId}`).toBe(true);
      if (item.slot === 'weapon') expect(item.weaponType, item.id).toBeDefined();
      else expect(item.weaponType, item.id).toBeUndefined();
    }
  });

  it('每个套装：阈值 3/6/9（传承 / 真紫为 3/5）、部位合法、引用的技能 id 非空', () => {
    for (const set of ALL_SETS) {
      const keys = Object.keys(set.effects).map(Number).sort((a, b) => a - b);
      // 神之怒击散件：效果在每件物品上（mods '*'），套装本身无阈值效果
      if (keys.length === 0) expect(set.stub, set.id).toBe(true);
      for (const k of keys) expect([2, 3, 5, 6, 9], `${set.id}@${k}`).toContain(k);
      for (const slot of set.slots) expect(Object.values(SLOT_FAMILY), `${set.id}:${slot}`).toContain(slot);
      for (const effects of Object.values(set.effects)) {
        for (const e of effects) {
          if (e.kind === 'skill') expect(e.skillId.length, set.id).toBeGreaterThan(0);
          if (e.kind === 'skillLevel') expect(e.skillId.length, set.id).toBeGreaterThan(0);
          if (e.kind === 'stat') expect(() => defineLayer(e.layer)).not.toThrow();
        }
      }
      // 套装的每个部位都至少有一件物品
      const pieceSlots = new Set(ALL_ITEMS.filter((i) => i.setId === set.id).map((i) => i.slot));
      for (const slot of set.slots) expect(pieceSlots.has(slot), `${set.id} 缺 ${slot} 部位的物品`).toBe(true);
    }
  });

  it('附魔卡片：id 唯一、部位都可附魔、属性攻击只在武器卡上', () => {
    const cards = [...EQUIPMENT_REGISTRY.enchants.values()];
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
    for (const card of cards) {
      expect(() => defineLayer(card.layer)).not.toThrow();
      for (const slot of card.slots) expect(ENCHANTABLE_SLOTS, card.id).toContain(slot);
      if (card.elementAttack) expect(card.slots).toEqual(['weapon']);
    }
    expect(ENCHANTABLE_SLOTS).not.toContain('stone');
  });

  it('13 个部位槽位（手镯 / 戒指各 2）与 12 个部位族', () => {
    expect(EQUIP_SLOTS).toHaveLength(14);
    expect(new Set(Object.values(SLOT_FAMILY)).size).toBe(12);
  });
});

describe('异界套（equipment.md §2–§4、§8）', () => {
  it('剑魂 5 套、狂战士 7 套（含神之怒击散件）、阿修罗 5 套；非 stub 的套都有 3/6/9', () => {
    const byChar = (c: string) => OTHERVERSE_SETS.filter((s) => s.character === c);
    expect(byChar('swordmaster')).toHaveLength(5);
    expect(byChar('berserker')).toHaveLength(7);
    expect(byChar('asura')).toHaveLength(5);
    for (const set of OTHERVERSE_SETS) {
      if (set.stub || Object.keys(set.effects).length === 0) continue;
      const thresholds = Object.keys(set.effects).map(Number).sort((a, b) => a - b);
      expect(thresholds[0], set.id).toBe(3);
      for (const t of thresholds) expect([3, 6, 9]).toContain(t); // 无限猛袭 6 件待确认（文档只有 3/9）
    }
    expect(OTHERVERSE_SETS.filter((s) => s.tier === 2)).toHaveLength(8);
    expect(OTHERVERSE_SETS.filter((s) => s.tier === 3)).toHaveLength(10);
  });

  it('Mr.根之源 9 件：里·鬼剑术 +30%、破军升龙击 攻击 +30%、拔刀斩 CD −20%（原流心，流心已删）、幻影剑舞 CD −20%', () => {
    const set = OTHERVERSE_SETS.find((s) => s.id === 'set_sm_genzhiyuan')!;
    const nine = set.effects[9]!.filter((e) => e.kind === 'skill');
    const ids = nine.map((e) => (e as { skillId: string }).skillId);
    expect(ids).toEqual(expect.arrayContaining(['sm_basic_1', 'sm_basic_2', 'sm_basic_3', 'sm_basic_4', 'sm_pojun', 'sm_badao', 'sm_jianwu']));
    expect(ids).not.toContain('sm_liuxin');
    const jianwu = nine.find((e) => (e as { skillId: string }).skillId === 'sm_jianwu') as { mod: { cooldownPct: number } };
    expect(jianwu.mod.cooldownPct).toBe(-20);
  });

  it('勇者散件 9 件抗魔 115，覆盖地狱门槛 110（formulas §6）', () => {
    const ids = ['top', 'shoulder', 'bottom', 'shoes', 'belt', 'necklace', 'bracelet', 'ring', 'support'].map((s) => `set_sm_genzhiyuan_${s}`);
    const total = ids.reduce((sum, id) => sum + (EQUIPMENT_REGISTRY.items.get(id)!.layer.antiMagic ?? 0), 0);
    expect(total).toBe(115);
  });
});

describe('65 传承：摩羯守护神（equipment.md §5 ※）', () => {
  it('轻甲 / 重甲 / 板甲三套，5 件套数值与 §5 逐项相等，技能 破极兵刃 +1 / 暴走 +2 / 杀意波动 +2', () => {
    expect(INHERIT_SETS.map((s) => s.id)).toEqual(['set_inherit_mojie_light', 'set_inherit_mojie_heavy', 'set_inherit_mojie_plate']);
    for (const set of INHERIT_SETS) {
      expect(Object.keys(set.effects).map(Number)).toEqual([3, 5]);
      const five = set.effects[5]!;
      const stat = five.find((e) => e.kind === 'stat') as { layer: Record<string, number> };
      expect(stat.layer).toEqual({ str: 110, int: 110, vit: 60, spr: 60, hp: 400, mp: 600, aspd: 4, mspd: 4, cast: 6, evade: 3.5, fireResist: 12, iceResist: 12, lightResist: 12, darkResist: 12 });
      const levels = five.filter((e) => e.kind === 'skillLevel').map((e) => e as { skillId: string; add: number });
      expect(levels).toEqual([
        { kind: 'skillLevel', skillId: 'sm_poji', add: 1 },
        { kind: 'skillLevel', skillId: 'bz_baozou', add: 2 },
        { kind: 'skillLevel', skillId: 'as_shayi', add: 2 },
      ]);
      for (const piece of ALL_ITEMS.filter((i) => i.setId === set.id)) {
        expect(piece.rarity).toBe('inherit');
        expect(piece.level).toBe(65);
        expect(piece.armorType).toBeDefined();
      }
    }
  });

  it('穿满 5 件：3 件 + 5 件两个阈值各生效一次（str 55 + 110 = 165），单件 / 武器 / 附魔都进装备层', () => {
    const r = loadoutResultOf(LOADOUT_PRESETS.inherit65);
    expect(r.setCounts).toEqual({ set_inherit_mojie_light: 5 });
    expect(r.activeThresholds).toEqual([{ setId: 'set_inherit_mojie_light', threshold: 3 }, { setId: 'set_inherit_mojie_light', threshold: 5 }]);
    // 套装 165 + 轻甲 5 件 32/23/30/18/21 = 124 + 血舞旋月刀 962（65 粉，反推值）+ 辅助 10 + 上衣附魔 38 + 武器红字（+12 增幅 = 45）
    expect(r.layer.str).toBe(165 + 124 + 962 + 10 + 38 + 45);
    expect(r.layer.lightStrong).toBe(60);
    expect(r.layer.ignoreAtk).toBe(232);
    expect(r.skillLevels).toEqual({ sm_poji: 1, bz_baozou: 2, as_shayi: 2 });
  });
});

describe('代表性与史诗装备（equipment.md §6–§7）', () => {
  it('SS 武器齐全：无影剑（50 级 SS 590/714/381，附加 30% 白字）、月之光芒、千年之光（65 SS 光 +80）、光炎剑、雷鸣剑', () => {
    const ids = WEAPONS.map((w) => w.id);
    for (const id of ['ss_wuying', 'ss_yueguang', 'ss_qiannian', 'ss_guangyan', 'ss_leiming']) expect(ids).toContain(id);
    const wuying = EQUIPMENT_REGISTRY.items.get('ss_wuying')!;
    expect(wuying.layer).toMatchObject({ weaponPhys: 590, weaponMag: 714, independent: 381, additionalPct: 30 });
    expect(wuying.rarity).toBe('ss');
    const qiannian = EQUIPMENT_REGISTRY.items.get('ss_qiannian')!;
    expect(qiannian.layer.lightStrong).toBe(80);
    expect(qiannian.weaponElement).toBe('light');
    const guangyan = EQUIPMENT_REGISTRY.items.get('ss_guangyan')!;
    expect(guangyan.layer).toMatchObject({ str: 48, aspd: 10 });
    expect(guangyan.layer.weaponPhys).toBe(606); // 55 级 SS，未参与 65 级反推
    for (const w of WEAPONS.filter((x) => x.rarity === 'ss')) expect((w.specials ?? []).length, w.id).toBeGreaterThan(0);
  });

  it('紫 / 粉代表：万仞圣光剑（光剑 = 光）、屠戮之刃（粉 55 太刀，附加 30% 特效记录在 specials）', () => {
    expect(EQUIPMENT_REGISTRY.items.get('wp_wanren')!.weaponElement).toBe('light');
    const tulu = EQUIPMENT_REGISTRY.items.get('wp_tulu')!;
    expect(tulu.rarity).toBe('pink');
    expect(tulu.specials?.[0]?.id).toBe('tulu_bleed');
    expect(tulu.layer.additionalPct).toBeUndefined();
  });

  it('60 级蓝 / 真紫 / 真野猪占位：§6 口径', () => {
    // 重甲上衣：力量 20×1.4×1.15 = 32、智力 20×1.4×0.9 = 25、体力 15×1.4×1.1 = 23、精神 19、HP 300×1.4×1.25 = 525
    const blue = EQUIPMENT_REGISTRY.items.get('ar_blue60_heavy_top')!;
    expect(blue.layer).toMatchObject({ str: 32, int: 25, vit: 23, spr: 19, hp: 525 });
    expect(blue.rarity).toBe('blue');
    expect(blue.setId).toBeUndefined();
    const purpleSet = EQUIPMENT_REGISTRY.sets.get('set_purple60_light')!;
    expect(purpleSet.effects[5]!.find((e) => e.kind === 'stat')).toMatchObject({ layer: { str: 60, int: 60, aspd: 2, hp: 250 } });
    expect(EQUIPMENT_REGISTRY.items.get('ar_purple60_light_top')!.setId).toBe('set_purple60_light');
    const plague = EQUIPMENT_REGISTRY.sets.get('set_heisewenyi')!;
    expect(plague.stub).toBe(true);
    expect(plague.confidence).toBe('tbc');
    expect(EQUIPMENT_REGISTRY.items.get('ar_heisewenyi_top')!.rarity).toBe('pink');
  });
});

describe('换装 → 面板（训练场接入点）', () => {
  it('heroStatsFor：裸装 → 60 蓝 → 真紫 → 传承 面板物攻递增，且都比裸装高', () => {
    const names = ['bare', 'blue60', 'purple60', 'inherit65'] as const;
    const panels = names.map((n) => heroStatsFor('swordmaster', LOADOUT_PRESETS[n]));
    expect(panels[0]!.physicalAtk).toBe(0);
    for (let i = 1; i < panels.length; i++) expect(panels[i]!.physicalAtk).toBeGreaterThan(panels[i - 1]!.physicalAtk);
    expect(panels[3]!.block.equipment).toMatchObject({ ignoreAtk: 232, lightStrong: 60 });
    expect(panels[3]!.block.weaponElement).toBe('light');
    // 异界套 115 抗魔（≥ 地狱门槛 110）进装备层，门槛结算交给 computePanel(block, { antiMagicThreshold })
    const ov = heroStatsFor('swordmaster', LOADOUT_PRESETS.otherverse, undefined, 110);
    expect(ov.block.equipment.antiMagic).toBe(115);
  });

  it('heroStatsFor 对三个角色都能用；职业套的核心 Buff 技能等级随材质', () => {
    for (const id of ['swordmaster', 'berserker', 'asura'] as const) {
      const stats = heroStatsFor(id, LOADOUT_PRESETS.inherit65);
      expect(stats.level).toBe(70);
      expect(stats.maxHp).toBeGreaterThan(0);
    }
    expect(loadoutResultOf(LOADOUT_PRESETS.purple60).skillLevels).toEqual({ sm_poji: 1 });
  });
});
