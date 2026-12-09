import { describe, expect, it } from 'vitest';
import { CHARACTER_LIST, getCharacter, isCharacterId } from './characters';
import { DUNGEON_LIST, getDungeon, isDungeonId } from './dungeons';

describe('注册表', () => {
  it('三个角色 id 稳定且唯一', () => {
    expect(CHARACTER_LIST.map((c) => c.id)).toEqual(['swordmaster', 'berserker', 'asura']);
    expect(new Set(CHARACTER_LIST.map((c) => c.id)).size).toBe(3);
    expect(isCharacterId('swordmaster')).toBe(true);
    expect(isCharacterId('dark-knight')).toBe(false);
    expect(getCharacter('berserker')?.name).toBe('狂战士');
    expect(getCharacter('nope')).toBeUndefined();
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
    for (const d of DUNGEON_LIST) expect(d.stub).toBe(true);
  });

  it('灰盒配色是合法的 0xRRGGBB', () => {
    const ok = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= 0xffffff;
    for (const c of CHARACTER_LIST) for (const v of Object.values(c.greybox)) expect(ok(v)).toBe(true);
    for (const d of DUNGEON_LIST) for (const v of Object.values(d.greybox)) expect(ok(v)).toBe(true);
  });
});
