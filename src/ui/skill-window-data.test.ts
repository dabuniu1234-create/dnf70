import { describe, expect, it } from 'vitest';
import { ASURA_SKILL_IDS, ASURA_SKILL_META } from '../data/characters/asura';
import { BERSERKER_SKILL_META, BERSERKER_SKILL_IDS } from '../data/characters/berserker';
import { ASURA_SLOTS, BERSERKER_SLOTS, getSkill } from '../data/skills';
import { DEFAULT_KEYMAP } from '../sim/input';
import { rebind } from '../sim/keybinds';
import { SWORDMASTER_ACTIVE_SKILL_IDS, SWORDMASTER_SLOTS } from '../sim/skills/swordmaster';
import { BERSERKER_SLOT_PAGES } from '../data/characters/berserker';
import { buildSkillWindowData, cooldownText, defaultSlotsFor, skillRowOf } from './skill-window-data';
import { createInitialSkillTree, isSkillAutoFireEnabled, toggleSkillAutoFire } from './skill-tree-data';

describe('skill-window-data · 技能窗口（只读）', () => {
  it('cooldownText', () => {
    expect(cooldownText(0)).toBe('无冷却');
    expect(cooldownText(300)).toBe('5s');
    expect(cooldownText(45)).toBe('0.8s');
  });

  it('剑魂：技能栏预览按槽位顺序、角标跟键位表、未放入的主动进 others、被动带预设等级', () => {
    const data = buildSkillWindowData('swordmaster', SWORDMASTER_SLOTS);
    expect(data.character).toMatchObject({ id: 'swordmaster', name: '剑魂', awakening2: '剑神' });
    expect(data.bar.length).toBeGreaterThan(0);
    expect(data.bar[0]).toMatchObject({ slot: 0, key: 'X' });
    expect(data.bar.map((row) => row.slot)).toEqual([...data.bar.map((row) => row.slot)].sort((a, b) => (a ?? 0) - (b ?? 0)));
    for (const row of [...data.bar, ...data.others]) {
      expect(SWORDMASTER_ACTIVE_SKILL_IDS, row.id).toContain(row.id);
      const def = getSkill(row.id);
      expect(row.cooldownSeconds, row.id).toBe(def!.cooldownTicks / 60);
      expect(row.mp, row.id).toBe(def!.mpCost);
    }
    expect(data.others.every((row) => row.slot === null && row.key === '')).toBe(true);
    expect(new Set([...data.bar, ...data.others].map((row) => row.id)).size).toBe(SWORDMASTER_ACTIVE_SKILL_IDS.length);
    expect(data.passives.length).toBeGreaterThan(0);
    expect(data.passives.every((passive) => passive.maxLevel !== null && passive.level !== null)).toBe(true);
    // 改键：普攻改到 B → 技能栏第 0 格角标跟着变
    const rebound = rebind(DEFAULT_KEYMAP, 'attack', 'KeyB').next;
    expect(buildSkillWindowData('swordmaster', SWORDMASTER_SLOTS, rebound).bar[0]?.key).toBe('B');
  });

  it('狂战士：学习等级来自 BERSERKER_SKILL_META；切到血气页后输出页技能进 others', () => {
    const damage = buildSkillWindowData('berserker', BERSERKER_SLOTS);
    const blood = buildSkillWindowData('berserker', BERSERKER_SLOT_PAGES.blood);
    expect(damage.bar.length).toBeGreaterThan(0);
    expect(blood.bar.length).toBeGreaterThan(0);
    for (const row of blood.bar) expect(BERSERKER_SKILL_IDS, row.id).toContain(row.id);
    const learn = blood.bar.find((row) => row.id in BERSERKER_SKILL_META);
    expect(learn?.learnLv).toBe(BERSERKER_SKILL_META[learn!.id]?.learnLv ?? null);
    // 血气页独有的 buff 技能不在输出页技能栏里
    const bloodOnly = blood.bar.filter((row) => !damage.bar.some((other) => other.id === row.id));
    expect(bloodOnly.length).toBeGreaterThan(0);
    expect(damage.others.some((row) => bloodOnly.some((unique) => unique.id === row.id))).toBe(true);
  });

  it('阿修罗：完整技能栏（14 格）与被动来自 asura 数据表且带技能图标', () => {
    const data = buildSkillWindowData('asura', defaultSlotsFor('asura'));
    expect(data.bar.length).toBe(14);
    expect(data.passives.length).toBeGreaterThan(0);
    expect(data.character.awakening2).toBe('天帝');
    for (const row of data.bar) {
      expect(ASURA_SKILL_IDS, row.id).toContain(row.id);
      expect(row.icon).toContain('./assets/icons/skills/as_dnf_');
    }
    const wave = data.bar.find((row) => row.id === 'as_dilie');
    expect(wave?.learnLv).toBe(ASURA_SKILL_META.as_dilie?.learnLv);
  });

  it('defaultSlotsFor：三职业各有自己的默认技能栏', () => {
    expect(defaultSlotsFor('berserker')).toBe(BERSERKER_SLOTS);
    expect(defaultSlotsFor('swordmaster')).toBe(SWORDMASTER_SLOTS);
    expect(defaultSlotsFor('asura')).toBe(ASURA_SLOTS);
  });

  it('skillRowOf：形态 / 属性 / 蓄力 / 空中标记来自 SkillDef', () => {
    const def = getSkill('sm_basic_1');
    if (!def) throw new Error('缺少 sm_basic_1');
    const row = skillRowOf(def, 0, DEFAULT_KEYMAP);
    expect(row).toMatchObject({ id: 'sm_basic_1', slot: 0, key: 'X', typeLabel: '近战' });
  });

  it('全职业技能连发开关：勾选后对双刀变体(_kb)、武器变体(@light)与普攻链全部生效', () => {
    const bzTree = createInitialSkillTree('berserker');
    expect(isSkillAutoFireEnabled(bzTree, 'bz_nuqi')).toBe(false);
    expect(toggleSkillAutoFire(bzTree, 'bz_nuqi').enabled).toBe(true);
    expect(isSkillAutoFireEnabled(bzTree, 'bz_nuqi')).toBe(true);
    expect(isSkillAutoFireEnabled(bzTree, 'bz_nuqi_kb')).toBe(true);
    expect(toggleSkillAutoFire(bzTree, 'bz_basic_1').enabled).toBe(true);
    expect(isSkillAutoFireEnabled(bzTree, 'bz_basic_3')).toBe(true);
    // 被动技能禁止开启连发
    expect(toggleSkillAutoFire(bzTree, 'bz_zhongjia').enabled).toBe(false);

    const smTree = createInitialSkillTree('swordmaster');
    expect(toggleSkillAutoFire(smTree, 'sm_badao').enabled).toBe(true);
    expect(isSkillAutoFireEnabled(smTree, 'sm_badao@light')).toBe(true);

    const asTree = createInitialSkillTree('asura');
    expect(toggleSkillAutoFire(asTree, 'as_dilie').enabled).toBe(true);
    expect(isSkillAutoFireEnabled(asTree, 'as_dilie')).toBe(true);
  });
});
