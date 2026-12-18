import { expect, it } from 'vitest';
import { flow } from './flow';

it('主城和战斗显示装备本体，换装和卸下刷新外观且不改衣柜', () => {
  flow.save.ensureCharacter('swordmaster', '测试剑魂');
  const bag = flow.bagFor('swordmaster');
  const wardrobe = flow.wardrobeFor('swordmaster');
  wardrobe.equippedWeaponCosmetic = '碧海冲浪';
  bag.setCharacterLevel(70);
  bag.equipFromBag(bag.add('codex_emo_nuli').uid, 'weapon');
  const red = flow.appearanceFor('swordmaster');
  expect(red.weaponArtKey).toBe('item:codex_emo_nuli');
  bag.equipFromBag(bag.add('codex_apophis').uid, 'weapon');
  const next = flow.appearanceFor('swordmaster');
  expect(next.weaponArtKey).toBe('item:codex_apophis');
  expect(next.bodyKey).not.toBe(red.bodyKey);
  bag.unequipToBag('weapon');
  expect(flow.appearanceFor('swordmaster').weaponArtKey).toBeNull();
  expect(wardrobe.equippedWeaponCosmetic).toBe('碧海冲浪');
});
