import { describe, expect, it } from 'vitest';
import { EQUIPMENT_REGISTRY } from './catalog';
import { CODEX_WEAPON_ITEMS, WEAPON_CODEX, WEAPON_CODEX_STUB, WEAPON_CODEX_TABS, codexByType, type WeaponCodexEntry, type WeaponCodexType, type WeaponIconSpec } from './codex';

/** 形状 ↔ 类型（契约 §2：shape 与 type 对应） */
const SHAPE_OF_TYPE: Readonly<Record<WeaponCodexType, WeaponIconSpec['shape']>> = {
  太刀: 'katana',
  光剑: 'lightsaber',
  巨剑: 'greatsword',
  短剑: 'shortsword',
  钝器: 'blunt',
};

const isColor = (value: number): boolean => Number.isInteger(value) && value >= 0 && value <= 0xffffff;

describe('武器图鉴数据（codex.ts）', () => {
  it('页签顺序固定：太刀 / 光剑 / 巨剑 / 短剑 / 钝器，且 5 类都非空', () => {
    expect(WEAPON_CODEX_TABS).toEqual(['太刀', '光剑', '巨剑', '短剑', '钝器']);
    for (const type of WEAPON_CODEX_TABS) expect(codexByType(type).length, type).toBeGreaterThan(0);
  });

  it('codexByType：只返回该类型、五类合起来恰好覆盖全部条目各一次，结果是冻结的只读数组', () => {
    const all = WEAPON_CODEX_TABS.flatMap((type) => codexByType(type));
    expect(all).toHaveLength(WEAPON_CODEX.length);
    expect(new Set(all.map((entry) => entry.id)).size).toBe(WEAPON_CODEX.length);
    for (const type of WEAPON_CODEX_TABS) for (const entry of codexByType(type)) expect(entry.type).toBe(type);
    for (const entry of WEAPON_CODEX) expect(codexByType(entry.type)).toContain(entry);
    expect(Object.isFrozen(codexByType('太刀'))).toBe(true);
    expect(() => (codexByType('太刀') as WeaponCodexEntry[]).push(codexByType('太刀')[0]!)).toThrow();
    expect(codexByType('不存在' as WeaponCodexType)).toEqual([]);
  });

  it('每条字段完整：id 唯一稳定、名称 / 类型 / 品级 / 等级 / 物攻 / 魔攻 / 属性 / 特殊属性 / 外观 / 来源 / 置信度 / 图标', () => {
    const ids = new Set<string>();
    for (const entry of WEAPON_CODEX) {
      const tag = entry.id || '(缺 id)';
      expect(tag, 'id 必填').toMatch(/^codex_[a-z0-9_]+$/);
      expect(ids.has(tag), `id 重复：${tag}`).toBe(false);
      ids.add(tag);
      expect(entry.name.trim(), `${tag} name`).not.toBe('');
      expect(WEAPON_CODEX_TABS, `${tag} type`).toContain(entry.type);
      expect(['pink', 'ss'], `${tag} rarity`).toContain(entry.rarity);
      expect(Number.isInteger(entry.level), `${tag} level 整数`).toBe(true);
      expect(entry.level, `${tag} level 50–70`).toBeGreaterThanOrEqual(50);
      expect(entry.level, `${tag} level 50–70`).toBeLessThanOrEqual(70);
      if (entry.classic) expect(entry.level, `${tag} 经典 = 50 级`).toBe(50);
      expect(entry.physicalAtk, `${tag} physicalAtk`).toBeGreaterThan(0);
      expect(entry.magicalAtk, `${tag} magicalAtk`).toBeGreaterThan(0);
      expect(['光', '暗', '火', '冰', '无'], `${tag} element`).toContain(entry.element);
      expect(entry.special.trim(), `${tag} special`).not.toBe('');
      expect(entry.appearance.trim(), `${tag} appearance`).not.toBe('');
      expect(entry.source.trim(), `${tag} source`).not.toBe('');
      expect(['高', '中', '低', '待确认'], `${tag} confidence`).toContain(entry.confidence);
      if (entry.extraStats !== undefined) expect(entry.extraStats.trim(), `${tag} extraStats`).not.toBe('');
    }
  });

  it('图标参数：形状与类型对应，颜色是 0xRRGGBB 整数，标志性元素 / 尺寸在枚举内', () => {
    for (const entry of WEAPON_CODEX) {
      const tag = entry.id;
      const { icon } = entry;
      expect(icon.shape, `${tag} shape`).toBe(SHAPE_OF_TYPE[entry.type]);
      expect(isColor(icon.bladeColor), `${tag} bladeColor`).toBe(true);
      expect(isColor(icon.hiltColor), `${tag} hiltColor`).toBe(true);
      if (icon.bladeColor2 !== undefined) expect(isColor(icon.bladeColor2), `${tag} bladeColor2`).toBe(true);
      if (icon.glowColor !== undefined) expect(isColor(icon.glowColor), `${tag} glowColor`).toBe(true);
      if (icon.accent !== undefined) expect(['flame', 'lightning', 'moon', 'blood', 'shadow', 'none'], `${tag} accent`).toContain(icon.accent);
      if (icon.size !== undefined) expect(['normal', 'large'], `${tag} size`).toContain(icon.size);
    }
  });

  it('已录入条目覆盖任务点名的武器，品级 / 等级 / 类型与 weapons-55-70.md §6.2 的查证一致', () => {
    const names = WEAPON_CODEX.map((entry) => entry.name).join('|');
    for (const keyword of ['屠戮之刃', '月之光芒', '千年之光', '光炎剑', '无影剑', '雷鸣剑', '阿波菲斯', '万剑之王', '血舞旋月刀']) {
      expect(names.includes(keyword), `缺少 ${keyword}`).toBe(true);
    }
    const byKeyword = (keyword: string): WeaponCodexEntry | undefined => WEAPON_CODEX.find((entry) => entry.name.includes(keyword));
    // 屠戮之刃：55 SS 太刀（非粉）「攻击出血状态敌人附加 30%」
    const tulu = byKeyword('屠戮之刃');
    expect(tulu).toMatchObject({ type: '太刀', rarity: 'ss', level: 55 });
    expect(tulu?.special).toContain('30%');
    // 千年之光：55 SS 光剑，光属性攻击，光强 +20
    const qiannian = byKeyword('千年之光');
    expect(qiannian).toMatchObject({ type: '光剑', rarity: 'ss', level: 55, element: '光' });
    expect(qiannian?.special).toContain('+20');
    // 50 级经典：无影剑 / 光炎剑 / 血舞旋月刀 都是 50 SS 并带 classic
    for (const keyword of ['无影剑', '光炎剑', '血舞旋月刀']) expect(byKeyword(keyword), keyword).toMatchObject({ rarity: 'ss', level: 50, classic: true });
    expect(byKeyword('无影剑')).toMatchObject({ type: '短剑' });
    expect(byKeyword('无影剑')?.special).toContain('30%');
    expect(byKeyword('光炎剑')).toMatchObject({ type: '光剑' });
    // §6.2 更正：魔剑-阿波菲斯 = 55 粉巨剑；万剑之王-西方之焰 = 55 SS 短剑；雷鸣剑 = 55 SS 短剑
    expect(byKeyword('阿波菲斯')).toMatchObject({ type: '巨剑', rarity: 'pink', level: 55 });
    expect(byKeyword('万剑之王')).toMatchObject({ type: '短剑', rarity: 'ss', level: 55 });
    expect(byKeyword('雷鸣剑')).toMatchObject({ type: '短剑', rarity: 'ss', level: 55 });
    // 65 粉钝器：钝器页签里至少有一把 65 级粉
    expect(codexByType('钝器').some((entry) => entry.rarity === 'pink' && entry.level === 65)).toBe(true);
  });

  it('已完整录入全部 72 把鬼剑士 50–70 级粉 / SS 武器并接入可掉落装备注册表', () => {
    expect(WEAPON_CODEX_STUB).toBe(false);
    expect(WEAPON_CODEX).toHaveLength(72);
    expect(codexByType('太刀')).toHaveLength(17);
    expect(codexByType('光剑')).toHaveLength(16);
    expect(codexByType('巨剑')).toHaveLength(15);
    expect(codexByType('短剑')).toHaveLength(13);
    expect(codexByType('钝器')).toHaveLength(11);
    expect(CODEX_WEAPON_ITEMS).toHaveLength(65);
    for (const item of CODEX_WEAPON_ITEMS) {
      const reg = EQUIPMENT_REGISTRY.items.get(item.id);
      expect(reg, item.id).toBeDefined();
      expect(reg?.slot).toBe('weapon');
      expect(['pink', 'ss']).toContain(reg?.rarity);
    }
  });
});
