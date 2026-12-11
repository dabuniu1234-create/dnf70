/**
 * 65 级毕业武器反推 · 守护（docs/design/70/formulas.md §7、amplify-rework-spec.md §4）。
 *
 * 1. weaponResidualFor(id) 反推「70 裸身 + 60 蓝防具 / 首饰 / 辅助 + 65 粉武器（0 增幅）」要补多少才能到 §7 面板，
 *    weapons.ts 里 65 粉毕业武器的 weaponPhys / 主属性 / 独立 / 属强 必须等于反推值（攻击 / 独立 / 属强取整到 5，主属性精确）；
 * 2. buildGraduationBlock(id, GRADUATION_LOADOUT[id]) 的面板物攻（天帝魔攻）/ 力量（天帝智力）/ 独立 / 属强 ≈ §7 模板面板 ±2%；
 * 3. 品级 / 等级比例：65 紫 = 65 粉 × 0.9；65 SS 物攻 × 1.15 / 独立 × 1.2 / 属强 +20；55 粉 = 65 粉 × 0.88；60 紫 = 65 紫 × 0.95；55 紫 = 65 紫 × 0.88；
 *    每种武器类型（光 / 太 / 巨 / 短 / 钝）都至少有一把 65 粉与一把 65 紫；
 * 4. 换武器面板就变（万仞 / 克莱尔 / 65 紫 / 65 粉 / 65 SS 递增），LOADOUT_PRESETS.graduate65 与 GRADUATION_LOADOUT.swordmaster 同处方。
 * 控制台打印反推表（残余分解 + 各武器数值 + 对 Boss 口径木桩的每 100% 伤害对照），汇报时直接引用。
 */

import { describe, expect, it } from 'vitest';
import { computePanel, defenseReduction } from '../../sim/stats/panel';
import type { StatKey } from '../../sim/stats/types';
import type { ItemDef } from '../../sim/equipment/types';
import { ALL_ITEMS, EQUIPMENT_REGISTRY, LOADOUT_PRESETS, heroStatsFor, loadoutResultOf } from './index';
import { WEAPON_TIER_RULES, WEAPON_TYPE_RATIO, scaleByLevel, scalePurpleFromPink, scaleSsFromPink, weaponResidualFor } from './graduation';
import { GRADUATION_BLOCKS, GRADUATION_LOADOUT, GRADUATION_LOADOUT_SPEC, GRADUATION_STATS, GRADUATION_TEMPLATE_PANELS, GRADUATION_TEMPLATES, buildGraduationBlock } from '../panels';

import type { LegacyCharacterId as CharacterId } from '../characters';

const CHARACTERS: readonly CharacterId[] = ['swordmaster', 'berserker', 'asura'];
/** 65 粉毕业武器（按类型） */
const PINK65: Readonly<Record<string, string>> = { 光剑: 'wp_hanguang', 太刀: 'wp_xuewu', 巨剑: 'wp_lieyue', 钝器: 'wp_zhendi', 短剑: 'wp_youying' };
/** 65 紫（按类型） */
const PURPLE65: Readonly<Record<string, string>> = { 光剑: 'wp_purple65_lightsaber', 太刀: 'wp_purple65_katana', 巨剑: 'wp_purple65_greatsword', 钝器: 'wp_purple65_club', 短剑: 'wp_purple65_shortsword' };
/** 各角色的毕业武器类型 */
const GRAD_WEAPON_TYPE: Readonly<Record<CharacterId, string>> = { swordmaster: '光剑', berserker: '巨剑', asura: '短剑' };
const WEAPON_TYPES = ['光剑', '太刀', '巨剑', '短剑', '钝器'] as const;
const ATTACK_KEYS = ['weaponPhys', 'weaponMag', 'independent'] as const;

const def = (id: string): ItemDef => {
  const item = EQUIPMENT_REGISTRY.items.get(id);
  if (!item) throw new Error(`注册表没有 ${id}`);
  return item;
};
const within = (value: number, target: number, pct: number): boolean => Math.abs(value - target) <= Math.abs(target) * pct;
const fmt = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(2));
const attackKeys = (layer: ItemDef['layer']): Record<string, number | undefined> => Object.fromEntries(ATTACK_KEYS.map((key) => [key, layer[key]]));
const strongOf = (layer: ItemDef['layer']): string => (layer.lightStrong ? ` / 光强 ${layer.lightStrong}` : layer.fireStrong ? ` / 火强 ${layer.fireStrong}` : '');

/** Boss 口径木桩（物防 20 000 / 70 级）的防御区 */
const BOSS_DEF_MULT = 1 - defenseReduction(20_000, 70);

describe('65 级毕业武器反推（§7 面板 ← 裸身 + 60 蓝 + 65 粉，0 增幅）', () => {
  it('weaponResidualFor：反推出的 65 粉武器数值 = weapons.ts 写的值（物攻 / 主属性 / 独立 / 属强）', () => {
    const lines: string[] = ['[graduation] 反推表（目标 = §7 面板；残余 = 目标 − 裸身 − 60 蓝防具/首饰/辅助）'];
    for (const id of CHARACTERS) {
      const r = weaponResidualFor(id);
      const t = GRADUATION_TEMPLATES[id];
      const mainKey = r.mainStat;
      const mainTarget = mainKey === 'str' ? t.str : t.int;
      const attackTarget = mainKey === 'str' ? r.target.physicalAtk : r.target.magicalAtk;
      lines.push(
        `${r.name}：目标 ${mainKey === 'str' ? '力量' : '智力'} ${mainTarget} / 面板${mainKey === 'str' ? '物攻' : '魔攻'} ${attackTarget}` +
          `（§7 武器 ${mainKey === 'str' ? t.weaponPhys : t.weaponMag} × (1 + ${mainTarget}/250)${t.ignoreAtk ? ` + 旧无视 ${t.ignoreAtk}` : ''}）/ 独立 ${t.independent} / ${r.exact.element}强 ${t.elStrong[r.exact.element ?? 'light'] ?? 0}`,
      );
      lines.push(
        `  裸身 ${mainKey} ${r.base[mainKey] ?? 0} · 独立 ${r.base.independent ?? 0} ｜ 60 蓝装备 ${mainKey} ${r.gear[mainKey] ?? 0} · 独立 ${r.gear.independent ?? 0}` +
          ` ｜ 残余 → 武器 ${mainKey} ${fmt(r.exact.mainStat)} · 攻击 ${fmt(r.exact.attack)}（取整 ${r.rounded.attack}）· 独立 ${fmt(r.exact.independent)}（取整 ${r.rounded.independent}）· ${r.exact.element}强 ${r.rounded.elementStrong}`,
      );
      const weapon = def(PINK65[GRAD_WEAPON_TYPE[id]]!);
      expect(weapon.rarity, weapon.id).toBe('pink');
      expect(weapon.level, weapon.id).toBe(65);
      // 力量系职业反推的是武器物攻，天帝（智力系）反推的是武器魔攻
      expect(weapon.layer[mainKey === 'str' ? 'weaponPhys' : 'weaponMag'], `${weapon.name} ${mainKey === 'str' ? '物攻' : '魔攻'}`).toBe(r.rounded.attack);
      expect(weapon.layer[mainKey], `${weapon.name} ${mainKey}`).toBe(r.rounded.mainStat);
      expect(weapon.layer.independent, `${weapon.name} 独立`).toBe(r.rounded.independent);
      const strongKey = `${r.exact.element}Strong` as StatKey;
      expect(weapon.layer[strongKey], `${weapon.name} ${strongKey}`).toBe(r.rounded.elementStrong);
      expect(weapon.weaponElement, `${weapon.name} 属性攻击`).toBe(r.exact.element);
      // 魔攻 = 本武器物攻 × 该类型的魔攻比（60 蓝占位表）
      expect(weapon.layer.weaponMag, `${weapon.name} 魔攻`).toBe(Math.round((weapon.layer.weaponPhys ?? 0) * WEAPON_TYPE_RATIO[weapon.weaponType!].mag));
    }
    console.log(lines.join('\n'));
  });

  it('面板由装备算出：buildGraduationBlock(id, GRADUATION_LOADOUT[id]) 的物攻 / 力量 / 独立 / 属强 ≈ §7 模板 ±2%（三角色）', () => {
    for (const id of CHARACTERS) {
      const r = weaponResidualFor(id);
      const t = GRADUATION_TEMPLATES[id];
      const panel = computePanel(buildGraduationBlock(id, GRADUATION_LOADOUT[id], EQUIPMENT_REGISTRY));
      const attack = r.mainStat === 'str' ? panel.physicalAtk : panel.magicalAtk;
      const attackTarget = r.mainStat === 'str' ? r.target.physicalAtk : r.target.magicalAtk;
      const main = r.mainStat === 'str' ? panel.str : panel.int;
      const mainTarget = r.mainStat === 'str' ? t.str : t.int;
      const element = r.exact.element ?? 'light';
      expect(within(attack, attackTarget, 0.02), `${id} 面板攻击 ${attack} vs 模板 ${attackTarget}`).toBe(true);
      expect(within(main, mainTarget, 0.02), `${id} ${r.mainStat} ${main} vs 模板 ${mainTarget}`).toBe(true);
      expect(within(panel.independent, t.independent, 0.02), `${id} 独立 ${panel.independent}`).toBe(true);
      expect(within(panel.elStrong[element], t.elStrong[element] ?? 0, 0.02), `${id} 属强 ${panel.elStrong[element]}`).toBe(true);
      expect(panel.ignoreAtk, `${id} 0 增幅 = 无视 0`).toBe(0);
      expect(panel.weaponElement, `${id} 武器属性`).toBe(t.weaponElement);
      console.log(
        `[graduation] ${id}：面板 ${r.mainStat} ${main} / 攻击 ${attack}（模板 ${attackTarget}）/ 独立 ${panel.independent} / ${element}强 ${panel.elStrong[element]} / 无视 ${panel.ignoreAtk}` +
          ` ｜ 模板外：物暴 ${Math.round(panel.pcrit * 100)}%（模板 ${t.pcrit}%）HP ${panel.hp}（${t.hp}）MP ${panel.mp}（${t.mp}）攻速 ${panel.aspd}（${t.aspd}）`,
      );
    }
  });

  it('剑神 GRADUATION_BLOCKS / GRADUATION_STATS = 毕业配装算出的面板；换武器面板就变（万仞 < 克莱尔 < 65 紫 < 65 粉 < 65 SS）', () => {
    const grad = computePanel(GRADUATION_BLOCKS.swordmaster);
    const built = computePanel(buildGraduationBlock('swordmaster', GRADUATION_LOADOUT.swordmaster, EQUIPMENT_REGISTRY));
    // 伤害四项（主属性 / 武器攻击 / 独立 / 属强）完全由毕业配装算出，GRADUATION_BLOCKS 不另加成；
    // HP / MP / 副属性 / 速度 / 暴击由 panels.ts 的残差层补到 §7 模板（60 蓝 → 真毕业防具的差距 ※）
    expect(grad.str).toBe(built.str);
    expect(grad.weaponPhysicalAtk).toBe(built.weaponPhysicalAtk);
    expect(grad.independent).toBe(built.independent);
    expect(grad.elStrong).toEqual(built.elStrong);
    expect(grad.hp).toBeGreaterThanOrEqual(built.hp);
    expect(grad).toMatchObject({ hp: 18000, mp: 9000, str: 1800, int: 700, vit: 450, spr: 350 });
    expect(GRADUATION_STATS.swordmaster.block).toBe(GRADUATION_BLOCKS.swordmaster);
    expect(GRADUATION_STATS.swordmaster.physicalAtk).toBe(grad.physicalAtk);
    // 同处方的背包预设 → 同一面板（heroStatsFor 与 buildGraduationBlock 是同一条路）
    expect(loadoutResultOf(LOADOUT_PRESETS.graduate65).layer).toEqual(loadoutResultOf(GRADUATION_LOADOUT.swordmaster).layer);
    expect(heroStatsFor('swordmaster', LOADOUT_PRESETS.graduate65).physicalAtk).toBe(grad.physicalAtk);
    // 只换武器：面板随武器递增，且全部 0 增幅无视 0
    const attacks = ['wp_wanren', 'wp_kelaier', 'wp_purple65_lightsaber', 'wp_hanguang', 'ss_qiannian'].map((weaponId) => {
      const panel = computePanel(buildGraduationBlock('swordmaster', { ...GRADUATION_LOADOUT.swordmaster, weapon: { ...GRADUATION_LOADOUT.swordmaster.weapon!, uid: `swap_${weaponId}`, itemId: weaponId } }, EQUIPMENT_REGISTRY));
      expect(panel.ignoreAtk, weaponId).toBe(0);
      return panel.physicalAtk;
    });
    for (let i = 1; i < attacks.length; i++) expect(attacks[i]!, `${i}`).toBeGreaterThan(attacks[i - 1]!);
    console.log(`[graduation] 剑神换武器（0 增幅）面板物攻：万仞 ${attacks[0]} → 克莱尔 ${attacks[1]} → 65 紫 ${attacks[2]} → 65 粉寒光 ${attacks[3]} → 65 SS 千年 ${attacks[4]}`);
  });

  it('对 Boss 口径木桩（物防 20 000）每 100% 的伤害：旧预设（5904 走防御 + 232 无视）vs 0 增幅毕业（全走防御）', () => {
    const old = GRADUATION_TEMPLATE_PANELS.swordmaster;
    const now = computePanel(GRADUATION_BLOCKS.swordmaster);
    const oldPer100 = (old.physicalAtk - old.ignoreAtk) * BOSS_DEF_MULT + old.ignoreAtk;
    const newPer100 = (now.physicalAtk - now.ignoreAtk) * BOSS_DEF_MULT + now.ignoreAtk;
    const ratio = newPer100 / oldPer100;
    console.log(
      `[graduation] 每 100% 对 Boss 木桩：旧 ${oldPer100.toFixed(1)}（× 属强 ${(1 + old.elStrong.light / 220).toFixed(3)} = ${(oldPer100 * (1 + old.elStrong.light / 220)).toFixed(1)}）` +
        ` → 新 ${newPer100.toFixed(1)}（× 属强 ${(1 + now.elStrong.light / 220).toFixed(3)} = ${(newPer100 * (1 + now.elStrong.light / 220)).toFixed(1)}），比值 ${ratio.toFixed(3)}；对 0 防目标比值 ${(now.physicalAtk / old.physicalAtk).toFixed(3)}`,
    );
    // 无视部分不吃防御：232 折进武器物攻后对高防木桩略低（≈ −5%），对 0 防目标持平——「面板相等」口径的代价，记录在案
    expect(ratio).toBeGreaterThan(0.93);
    expect(ratio).toBeLessThan(1.0);
    expect(within(now.physicalAtk, old.physicalAtk, 0.02)).toBe(true);
  });
});


describe('品级 / 等级比例（65 紫 × 0.9、65 SS × 1.15 / × 1.2、55 级 × 0.88、60 级 × 0.95）', () => {
  const table: string[] = ['[graduation] 武器表（物攻 / 魔攻 / 独立 / 力量|智力 / 属强）'];

  it('每种武器类型都有一把 65 粉与一把 65 紫；65 紫 = 65 粉 × 0.9（物攻 / 魔攻 / 独立 / 主属性 / 属强；攻速 / 暴击不缩放）', () => {
    for (const type of WEAPON_TYPES) {
      const pink = def(PINK65[type]!);
      const purple = def(PURPLE65[type]!);
      expect(pink.weaponType, pink.id).toBe(type);
      expect(purple.weaponType, purple.id).toBe(type);
      expect(pink.rarity).toBe('pink');
      expect(purple.rarity).toBe('purple');
      expect(scalePurpleFromPink(pink.layer)).toEqual(purple.layer);
      for (const key of ATTACK_KEYS) expect(purple.layer[key], `${purple.name} ${key}`).toBe(Math.round((pink.layer[key] ?? 0) * WEAPON_TIER_RULES.purpleToPink));
      table.push(`${type} 65 粉 ${pink.name}：${pink.layer.weaponPhys} / ${pink.layer.weaponMag} / ${pink.layer.independent} / ${pink.layer.str ?? pink.layer.int ?? 0}${strongOf(pink.layer)}`);
      table.push(`${type} 65 紫 ${purple.name}：${purple.layer.weaponPhys} / ${purple.layer.weaponMag} / ${purple.layer.independent} / ${purple.layer.str ?? purple.layer.int ?? 0}${strongOf(purple.layer)}`);
    }
  });

  it('65 SS = 65 粉 物攻 × 1.15 / 魔攻 × 1.15 / 独立 × 1.2 / 属强 +20（千年之光、月之光芒，等级 65）', () => {
    const pairs: [string, string][] = [
      ['ss_qiannian', PINK65['光剑']!],
      ['ss_yueguang', PINK65['太刀']!],
    ];
    for (const [ssId, pinkId] of pairs) {
      const ss = def(ssId);
      const pink = def(pinkId);
      expect(ss.level, ss.id).toBe(65);
      expect(ss.rarity).toBe('ss');
      const elementKey = ss.weaponElement ? `${ss.weaponElement}Strong` : undefined;
      const scaled = scaleSsFromPink(pink.layer, elementKey);
      // 允许取整差 ±1：数据表逐项四舍五入，测试按比例重算会差 1
      for (const key of Object.keys(scaled) as StatKey[]) expect(Math.abs((ss.layer[key] ?? 0) - (scaled[key] ?? 0)), `${ss.name} ${key}`).toBeLessThanOrEqual(1);
      table.push(`${ss.weaponType} 65 SS ${ss.name}：${ss.layer.weaponPhys} / ${ss.layer.weaponMag} / ${ss.layer.independent} / ${ss.layer.str ?? 0}${strongOf(ss.layer)}`);
    }
  });

  it('55 / 60 级按等级比例（只缩放攻击类）：55 粉屠戮 = 65 粉太刀 × 0.88；60 紫克莱尔 = 65 紫光剑 × 0.95；55 紫万仞 = 65 紫光剑 × 0.88；四维保留原占位', () => {
    const tulu = def('wp_tulu');
    expect(attackKeys(tulu.layer)).toEqual(attackKeys(scaleByLevel(def(PINK65['太刀']!).layer, 65, 55)));
    expect(tulu.layer).toMatchObject({ str: 30, int: 30, aspd: 3 });
    const kelaier = def('wp_kelaier');
    expect(attackKeys(kelaier.layer)).toEqual(attackKeys(scaleByLevel(def(PURPLE65['光剑']!).layer, 65, 60)));
    expect(kelaier.layer).toMatchObject({ str: 22, vit: 12 });
    const wanren = def('wp_wanren');
    expect(attackKeys(wanren.layer)).toEqual(attackKeys(scaleByLevel(def(PURPLE65['光剑']!).layer, 65, 55)));
    expect(wanren.layer).toMatchObject({ str: 20, vit: 10 });
    for (const weapon of [tulu, kelaier, wanren]) table.push(`${weapon.level} ${weapon.rarity === 'purple' ? '紫' : '粉'} ${weapon.name}：${weapon.layer.weaponPhys} / ${weapon.layer.weaponMag} / ${weapon.layer.independent} / 力量 ${weapon.layer.str}`);
    // 同类型等级 / 品级递增：55 紫 < 60 紫 < 65 紫 < 65 粉 < 65 SS（光剑线）；太刀线 55 粉 < 65 粉 < 65 SS
    const lightsaber = ['wp_wanren', 'wp_kelaier', 'wp_purple65_lightsaber', 'wp_hanguang', 'ss_qiannian'].map((id) => def(id).layer.weaponPhys!);
    for (let i = 1; i < lightsaber.length; i++) expect(lightsaber[i]!).toBeGreaterThan(lightsaber[i - 1]!);
    const katana = ['wp_tulu', 'wp_purple65_katana', 'wp_xuewu', 'ss_yueguang'].map((id) => def(id).layer.weaponPhys!);
    for (let i = 1; i < katana.length; i++) expect(katana[i]!, `katana ${i}`).toBeGreaterThan(katana[i - 1]!);
    console.log(table.join('\n'));
  });

  it('各类型物攻 / 魔攻比沿用 60 蓝占位表（同职业线内：太刀 = 光剑 × 0.975，钝器 = 巨剑 × 1.1 / 1.15；魔攻 = 本武器物攻 × 类型魔攻比）', () => {
    const light = def(PINK65['光剑']!).layer;
    const katana = def(PINK65['太刀']!).layer;
    expect(katana.weaponPhys).toBe(Math.round((light.weaponPhys! * WEAPON_TYPE_RATIO['太刀'].phys) / WEAPON_TYPE_RATIO['光剑'].phys));
    const great = def(PINK65['巨剑']!).layer;
    const club = def(PINK65['钝器']!).layer;
    expect(club.weaponPhys).toBe(Math.round((great.weaponPhys! * WEAPON_TYPE_RATIO['钝器'].phys) / WEAPON_TYPE_RATIO['巨剑'].phys));
    for (const type of WEAPON_TYPES) {
      const pink = def(PINK65[type]!);
      expect(pink.layer.weaponMag, `${pink.name} 魔攻`).toBe(Math.round((pink.layer.weaponPhys ?? 0) * WEAPON_TYPE_RATIO[type].mag));
    }
  });

  it('65 级与 55 / 60 级反推武器都在注册表里、id 唯一、等级 ≤ 70；40 粉裂风、60 蓝占位与文档值的 50–55 SS 不参与缩放', () => {
    const ids = ALL_ITEMS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [...Object.values(PINK65), ...Object.values(PURPLE65), 'ss_qiannian', 'ss_yueguang', 'wp_tulu', 'wp_kelaier', 'wp_wanren']) {
      const item = def(id);
      expect(item.level, id).toBeLessThanOrEqual(70);
      expect(item.source, id).toContain('反推');
    }
    expect(def('wp_liefeng').layer).toMatchObject({ weaponPhys: 380, weaponMag: 420, independent: 260 });
    expect(def('wp_blue60_lightsaber').layer).toMatchObject({ weaponPhys: 400, weaponMag: 360, independent: 250 });
    expect(def('ss_wuying').layer).toMatchObject({ weaponPhys: 590, weaponMag: 714, independent: 381 });
    expect(def('ss_guangyan').layer).toMatchObject({ weaponPhys: 606, independent: 399, str: 48 });
    expect(def('ss_leiming').layer).toMatchObject({ weaponPhys: 523, weaponMag: 636, independent: 360 });
  });
});

describe('毕业配装处方', () => {
  it('GRADUATION_LOADOUT：全部实例 0 增幅、无红字、无附魔、无强化；剑神 = 寒光幻影剑 + 60 蓝轻甲 5 件 + 60 蓝首饰 ×5 + 辅助 + 65 紫魔法石', () => {
    for (const id of CHARACTERS) {
      for (const [slot, instance] of Object.entries(GRADUATION_LOADOUT[id])) {
        expect(instance!.amplify, `${id}.${slot}`).toBe(0);
        expect(instance!.redStat, `${id}.${slot}`).toBeUndefined();
        expect(instance!.enchantId, `${id}.${slot}`).toBeUndefined();
        expect(instance!.enhance, `${id}.${slot}`).toBe(0);
      }
      expect(Object.keys(GRADUATION_LOADOUT[id]).length, id).toBe(13);
    }
    const spec = GRADUATION_LOADOUT_SPEC.swordmaster;
    expect(spec.weapon).toBe('wp_hanguang');
    expect(spec).toMatchObject({ top: 'ar_blue60_light_top', shoulder: 'ar_blue60_light_shoulder', bottom: 'ar_blue60_light_bottom', shoes: 'ar_blue60_light_shoes', belt: 'ar_blue60_light_belt', necklace: 'acc_blue60_necklace', bracelet1: 'acc_blue60_bracelet', bracelet2: 'acc_blue60_bracelet', ring1: 'acc_blue60_ring', ring2: 'acc_blue60_ring', support: 'sup_blue60', stone: 'stone_purple65' });
    expect(GRADUATION_LOADOUT_SPEC.berserker).toMatchObject({ weapon: 'wp_lieyue', top: 'ar_blue60_heavy_top' });
    expect(GRADUATION_LOADOUT_SPEC.asura).toMatchObject({ weapon: 'wp_youying', top: 'ar_blue60_plate_top' });
  });
});
