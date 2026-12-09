/**
 * 角色随机起名池与生成器（纯逻辑，供角色创建界面与单测共用）。
 * 所有候选名严格控制 <= 8 个字符，贴合暗黑奇幻剑士氛围。
 */

import type { CharacterId } from '../data/characters';

export const CHARACTER_NAME_POOLS: Readonly<Record<CharacterId, readonly string[]>> = {
  swordmaster: [
    '暗夜孤影',
    '霜刃断空',
    '极光剑心',
    '流风斩月',
    '白衣剑圣',
    '寒芒裂空',
    '银光落刃',
    '无痕剑客',
    '御风剑尊',
    '孤星剑影',
  ],
  berserker: [
    '狱血狂刃',
    '猩红战鬼',
    '噬魂狂刀',
    '赤焰魔神',
    '血煞修罗',
    '狂怒裂地',
    '断罪血剑',
    '荒原血狼',
    '嗜血弑天',
    '赤鬼狂沙',
  ],
  asura: [
    '沧澜盲剑',
    '冥心印者',
    '天帝波动',
    '雷印修罗',
    '暗天无明',
    '星雷剑士',
    '幽冥心眼',
    '虚空波动',
    '冰雷天征',
    '静夜听风',
  ],
};

export function pickRandomCharacterName(id: CharacterId, exclude?: string, rand: () => number = Math.random): string {
  const pool = CHARACTER_NAME_POOLS[id] ?? CHARACTER_NAME_POOLS.swordmaster;
  const candidates = exclude ? pool.filter((name) => name !== exclude) : pool;
  const list = candidates.length > 0 ? candidates : pool;
  const raw = Math.floor(Math.max(0, Math.min(0.999999999, rand())) * list.length);
  return list[raw] ?? list[0]!;
}
