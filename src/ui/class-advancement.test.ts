import { describe, expect, it } from 'vitest';
import { getCharacter } from '../data/characters';
import { EQUIPMENT_REGISTRY, MATERIAL } from '../data/equipment';
import { COMMAND_SLOT } from '../sim/combat/skills';
import { CLASS_ADVANCEMENT_LEVEL, flow } from './flow';
import { defaultSlotsFor } from './skill-window-data';

describe('flow.advanceCharacterClass · Lv.15+ 基础职业转职流程', () => {
  it('Lv.14 及以下不可转职，达到 Lv.15 后可转职为已开放分支并同步更新 classId / 技能栏 / 技能树 / 装备与背包', () => {
    const profileId = 'sword';
    flow.save.ensureCharacter(profileId, '转职测试剑士');
    flow.save.patch(profileId, {
      classId: 'sword',
      level: 14,
      slots: [...defaultSlotsFor('sword')],
    });

    const bag = flow.save.bagFor(profileId);
    bag.setCharacterLevel(14);
    flow.save.setWallet(profileId, { gold: 123456 });
    bag.addMaterial(MATERIAL.wuse, 77);
    const keepArmor = bag.add('ar_blue60_light_top');
    const starter = bag.add('wp_starter_sword');
    bag.equipFromBag(starter.uid, 'weapon');

    // 未满 15 级拒绝转职
    const tooLow = flow.advanceCharacterClass('swordmaster', profileId);
    expect(tooLow.ok).toBe(false);
    expect(tooLow.reason).toContain(`Lv.${CLASS_ADVANCEMENT_LEVEL}`);
    expect(flow.save.progressOf(profileId)?.classId).toBe('sword');

    // 升至 15 级后转职为剑魂
    flow.save.patch(profileId, { level: 15 });
    bag.setCharacterLevel(15);

    const advanced = flow.advanceCharacterClass('swordmaster', profileId);
    expect(advanced).toEqual({
      ok: true,
      previousClassId: 'sword',
      classId: 'swordmaster',
    });

    // 1. 存档 classId 更新
    const updated = flow.save.progressOf(profileId)!;
    expect(updated.classId).toBe('swordmaster');

    // 2. 技能栏与技能树重置为剑魂默认配置
    const expectedSlots = defaultSlotsFor('swordmaster');
    expect(updated.slots).toEqual(expectedSlots);
    expect(updated.slots[COMMAND_SLOT]).toBe(expectedSlots[COMMAND_SLOT]);
    expect(Object.keys(updated.skillLevels).some((id) => id.startsWith('sm_'))).toBe(true);

    // 3. 背包物品、金币、材料完整保留，且身上武器与剑魂兼容
    expect(bag.wallet.gold).toBe(123456);
    expect(bag.wallet.materials[MATERIAL.wuse]).toBe(77);
    expect(bag.list().some((item) => item.uid === keepArmor.uid)).toBe(true);
    const wornWeapon = bag.loadout.weapon;
    expect(wornWeapon).toBeDefined();
    const wornDef = EQUIPMENT_REGISTRY.items.get(wornWeapon!.itemId);
    expect(getCharacter('swordmaster')!.weapons).toContain(wornDef!.weaponType);

    // 4. 已转职角色不可重复转职
    const repeat = flow.advanceCharacterClass('berserker', profileId);
    expect(repeat.ok).toBe(false);
  });

  it('基础职业不能跨职业转职为其他基础职业的分支', () => {
    const profileId = 'gun';
    flow.save.ensureCharacter(profileId, '转职测试枪手');
    flow.save.patch(profileId, {
      classId: 'gun',
      level: 20,
      slots: [...defaultSlotsFor('gun')],
    });

    const mismatch = flow.advanceCharacterClass('swordmaster', profileId);
    expect(mismatch.ok).toBe(false);
    expect(flow.save.progressOf(profileId)?.classId).toBe('gun');
  });
});
