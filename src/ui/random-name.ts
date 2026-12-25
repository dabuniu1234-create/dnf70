/**
 * 角色随机起名池与生成器（纯逻辑，供角色创建界面与单测共用）。
 * 所有候选名严格控制 <= 8 个字符，贴合暗黑奇幻剑士氛围。
 */

import type { CharacterId } from '../data/characters';

export const CHARACTER_NAME_POOLS: Readonly<Record<CharacterId, readonly string[]>> = {
  sword: ['灰烬挽歌', '霜刃渡鸦', '冥河孤剑', '黑塔余烬', '夜雨无锋', '血月残灯', '锈剑听雪', '乌木残阳'],
  gun: ['银弹黄昏', '灰港夜巡', '铅雨渡鸦', '荒原残响', '暮鸦枪火', '铁幕无声', '黑火孤星', '长夜流弹'],
  mage: ['雾塔余星', '灰烬秘语', '霜灯女巫', '星落寒泉', '镜海幽灵', '黑月织梦', '余烛夜读', '失色星尘'],
  fighter: ['荒拳碎月', '铁骨夜叉', '风蚀断碑', '灰城孤狼', '破晓残拳', '赤砂断岳', '冥河踏浪', '寒铁无痕'],
  priest: ['灰袍守夜', '丧钟余音', '白骨圣坛', '焚香孤灯', '暮光执誓', '黯星巡礼', '断翼祈祷', '寒鸦晚钟'],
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
  'soul-bender': ['幽冥鬼泣', '暗月残影', '噬魂君主', '冥炎卡洛', '霜阵萨亚', '紫雾罗刹', '寒鸦鬼阵', '夜影吉格'],
  ghostblade: ['夜刀剑影', '双魂鬼步', '幻鬼连斩', '断魂罗刹', '青血孤刃', '幽冥共鸣', '苍蓝鬼斩', '影刃无双'],
  launcher: ['炽焰重炮', '天界炮手', '轨道射线', '量子风暴', '铁壁枪炮', '毁灭激光', '星辰弹幕', '荒原轰炸'],
  elementalist: ['元素圣灵', '星辰魔导', '极冰盛宴', '湮灭黑洞', '四印燃灯', '陨星幻灭', '霜火法师', '第六元素'],
};

export function pickRandomCharacterName(id: CharacterId, exclude?: string, rand: () => number = Math.random): string {
  const pool = CHARACTER_NAME_POOLS[id] ?? CHARACTER_NAME_POOLS.swordmaster;
  const candidates = exclude ? pool.filter((name) => name !== exclude) : pool;
  const list = candidates.length > 0 ? candidates : pool;
  const raw = Math.floor(Math.max(0, Math.min(0.999999999, rand())) * list.length);
  return list[raw] ?? list[0]!;
}
