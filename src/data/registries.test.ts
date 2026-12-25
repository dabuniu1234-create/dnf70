import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHARACTER_LIST, getCharacter, isCharacterId } from './characters';
import { PROFESSIONS, professionForCombat } from './characters/careers';
import { PREVIEW_DESIGNS } from './characters/preview-designs';
import { DUNGEON_LIST, getDungeon, isDungeonId } from './dungeons';
import { skillIconFor } from './icons';

describe('注册表', () => {
  it('十二个角色 id 稳定且唯一', () => {
    expect(CHARACTER_LIST.map((c) => c.id)).toEqual([
      'swordmaster',
      'berserker',
      'asura',
      'soul-bender',
      'ghostblade',
      'launcher',
      'elementalist',
      'sword',
      'gun',
      'mage',
      'fighter',
      'priest',
    ]);
    expect(new Set(CHARACTER_LIST.map((c) => c.id)).size).toBe(12);
    expect(isCharacterId('swordmaster')).toBe(true);
    expect(isCharacterId('soul-bender')).toBe(true);
    expect(isCharacterId('ghostblade')).toBe(true);
    expect(isCharacterId('launcher')).toBe(true);
    expect(isCharacterId('elementalist')).toBe(true);
    expect(isCharacterId('dark-knight')).toBe(false);
    expect(getCharacter('berserker')?.name).toBe('狂战士');
    expect(getCharacter('nope')).toBeUndefined();
  });

  it('五个基础职业共 23 个转职，开放路线与战斗注册表一致', () => {
    const careers = PROFESSIONS.flatMap((profession) => profession.careers);
    expect(PROFESSIONS.map((profession) => profession.id)).toEqual(['sword', 'gun', 'mage', 'fighter', 'priest']);
    expect(careers).toHaveLength(23);
    expect(new Set(careers.map((career) => career.id)).size).toBe(23);
    expect(careers.flatMap((career) => (career.combatId ? [career.combatId] : []))).toEqual([
      'swordmaster',
      'berserker',
      'asura',
      'soul-bender',
      'ghostblade',
      'launcher',
      'elementalist',
    ]);
    expect(professionForCombat('berserker')?.id).toBe('sword');
    expect(professionForCombat('launcher')?.id).toBe('gun');
    expect(professionForCombat('elementalist')?.id).toBe('mage');
    expect(professionForCombat('paramedic')).toBeUndefined();
  });

  it('每个基础职业都有背景故事、5个带可用图标的基础技能与说明', () => {
    for (const profession of PROFESSIONS) {
      expect(profession.story.trim().length).toBeGreaterThanOrEqual(20);
      expect(profession.basicSkills).toHaveLength(5);
      expect(profession.basicSkills.map((s) => s.name)).toEqual([...profession.basics]);
      for (const skill of profession.basicSkills) {
        expect(skill.description.trim().length).toBeGreaterThan(0);
        const iconPath = skillIconFor(skill.id);
        expect(iconPath).toMatch(/^\.\/assets\/icons\/skills\/.+\.(webp|png)$/);
        const diskPath = join(process.cwd(), 'public', iconPath.slice(2));
        expect(existsSync(diskPath)).toBe(true);
      }
    }
  });

  it('每个基础职业（含已有动作资源的性别）与规划中的转职都有独立的动作预览形象', () => {
    const LEGACY_3 = new Set(['swordmaster', 'berserker', 'asura']);
    const models = [...new Set(PROFESSIONS.flatMap((profession) => [
      profession.id,
      ...profession.genders.filter((gender) => gender.hasSpriteArt).map((gender) => gender.modelId),
      ...profession.careers.filter((career) => !LEGACY_3.has(career.id)).map((career) => career.id),
    ]))];
    expect(Object.keys(PREVIEW_DESIGNS).sort()).toEqual(models.sort());
    const silhouettes = Object.values(PREVIEW_DESIGNS).map(({ outfit, weapon, detail, cloth, hairStyle }) =>
      [outfit, weapon, detail, cloth, hairStyle].join('/'),
    );
    expect(new Set(silhouettes).size).toBe(models.length);
  });

  it('五个地下城 id 稳定且唯一', () => {
    expect(DUNGEON_LIST.map((d) => d.id)).toEqual(['ghost-train', 'pirates-train', 'painful-village', 'creeping-city', 'goblin-kingdom']);
    expect(isDungeonId('painful-village')).toBe(true);
    expect(isDungeonId('painful_village')).toBe(false);
    expect(getDungeon('goblin-kingdom')?.category).toBe('otherworld');
    expect(getDungeon('ghost-train')?.category).toBe('normal');
  });

  it('已实现的角色 stub=false 且技能表非空；未实现的仍 stub=true', () => {
    for (const c of CHARACTER_LIST) {
      if (c.stub) continue;
      expect(c.skillIds.length).toBeGreaterThan(0);
    }
    expect(getCharacter('swordmaster')?.stub).toBe(false);
    expect(getCharacter('berserker')?.stub).toBe(false);
    expect(getCharacter('asura')?.stub).toBe(false);
    expect(getCharacter('soul-bender')?.stub).toBe(false);
    expect(getCharacter('ghostblade')?.stub).toBe(false);
    expect(getCharacter('launcher')?.stub).toBe(false);
    expect(getCharacter('elementalist')?.stub).toBe(false);
    for (const d of DUNGEON_LIST) expect(d.stub).toBe(true);
  });

  it('灰盒配色是合法的 0xRRGGBB', () => {
    const ok = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= 0xffffff;
    for (const c of CHARACTER_LIST) for (const v of Object.values(c.greybox)) expect(ok(v)).toBe(true);
    for (const d of DUNGEON_LIST) for (const v of Object.values(d.greybox)) expect(ok(v)).toBe(true);
  });
});
