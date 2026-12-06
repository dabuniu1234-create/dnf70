import { describe, expect, it } from 'vitest';
import { BERSERKER_SKILL_META, BERSERKER_SKILL_IDS } from '../data/characters/berserker';
import { BERSERKER_SLOTS, getSkill } from '../data/skills';
import { DEFAULT_KEYMAP } from '../sim/input';
import { rebind } from '../sim/keybinds';
import { SWORDMASTER_ACTIVE_SKILL_IDS, SWORDMASTER_SLOTS } from '../sim/skills/swordmaster';
import { BERSERKER_SLOT_PAGES } from '../data/characters/berserker';
import { buildSkillWindowData, cooldownText, defaultSlotsFor, skillRowOf } from './skill-window-data';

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

  it('阿修罗：技能表未接入 → 城镇默认栏为空 + 空态说明，不写假数据；战斗中借来的剑魂栏只做预览、不算进阿修罗的主动列表', () => {
    const data = buildSkillWindowData('asura', defaultSlotsFor('asura'));
    expect(data.bar).toEqual([]);
    expect(data.others).toEqual([]);
    expect(data.passives).toEqual([]);
    expect(data.character.awakening2).toBe('天帝');
    expect(data.note).toContain('待');
    const borrowed = buildSkillWindowData('asura', SWORDMASTER_SLOTS);
    expect(borrowed.bar.length).toBeGreaterThan(0);
    expect(borrowed.others).toEqual([]);
  });

  it('defaultSlotsFor：城镇里没有战斗会话时的预览栏（剑魂 / 狂战士用自己的默认栏，阿修罗空栏）', () => {
    expect(defaultSlotsFor('berserker')).toBe(BERSERKER_SLOTS);
    expect(defaultSlotsFor('swordmaster')).toBe(SWORDMASTER_SLOTS);
    expect(defaultSlotsFor('asura')).toEqual([]);
  });

  it('skillRowOf：形态 / 属性 / 蓄力 / 空中标记来自 SkillDef', () => {
    const def = getSkill('sm_basic_1');
    if (!def) throw new Error('缺少 sm_basic_1');
    const row = skillRowOf(def, 0, DEFAULT_KEYMAP);
    expect(row).toMatchObject({ id: 'sm_basic_1', slot: 0, key: 'X', typeLabel: '近战' });
  });
});
