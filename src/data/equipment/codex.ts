/**
 * 武器图鉴 · 全量数据表（契约：docs/design/weapon-codex-contract.md §1 / §2）。
 *
 * 已完整录入 docs/design/70/weapons-55-70.md 全部 72 把男鬼剑士 50–70 级粉 / 史诗武器
 * （太刀 17 / 光剑 16 / 巨剑 15 / 短剑 13 / 钝器 11），并导出可掉落 / 可穿戴的 CODEX_WEAPON_ITEMS。
 *
 * 口径（weapons-55-70.md 文首 + §6.3）：
 * - 国服 70 版本末期（重点 2012 年）游戏内实际属性；基础攻击力取 2011 专题 / 2012 数据库值，后期改版值不取；
 * - 文档写「待确认」的基础攻击力用 ※ 建议值 / 同级推算值补位，并在 source 里注明；
 * - 等级 50 的「经典」武器标 classic: true；置信度取文档「来源与置信度」列的首个评级；
 * - 名称取文档写法（国服百度百科译名，连字符两侧不加空格）；
 * - 图标参数与 src/phaser/pixel/weapon-icon.ts 对应；形状严格与类型对应。
 *
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（purity.test.ts 守护）；图标参数 WeaponIconSpec 只描述、不绘制
 * （绘制在 src/phaser/pixel/weapon-icon.ts，由 src/ui/codex-icon-bridge.ts 惰性调用）。
 */

import type { Confidence, Element, ItemDef, SpecialEffect } from '../../sim/equipment/types';
import type { StatKey } from '../../sim/stats/types';
import { standardWeaponStats } from './weapon-curve';

/** 武器类型 = 图鉴页签（顺序固定） */
export type WeaponCodexType = '太刀' | '光剑' | '巨剑' | '短剑' | '钝器';
export const WEAPON_CODEX_TABS: readonly WeaponCodexType[] = ['太刀', '光剑', '巨剑', '短剑', '钝器'];

/** 品级：pink = 粉（神器），ss = 史诗 */
export type WeaponRarity = 'pink' | 'ss';

/** 自身属性攻击（不带 = '无'） */
export type WeaponElement = '光' | '暗' | '火' | '冰' | '无';

/** 来源编号的置信度 */
export type WeaponConfidence = '高' | '中' | '低' | '待确认';

/** 像素图标参数（绘制线用；shape 与 type 一一对应） */
export interface WeaponIconSpec {
  readonly shape: 'katana' | 'lightsaber' | 'greatsword' | 'shortsword' | 'blunt';
  /** 主色 0xRRGGBB */
  readonly bladeColor: number;
  /** 副色 / 渐变 */
  readonly bladeColor2?: number;
  /** 发光色（光剑 / 有属性攻击的） */
  readonly glowColor?: number;
  /** 柄色 */
  readonly hiltColor: number;
  /** 标志性元素 */
  readonly accent?: 'flame' | 'lightning' | 'moon' | 'blood' | 'shadow' | 'none';
  /** 尺寸档（巨剑默认 large） */
  readonly size?: 'normal' | 'large';
}

export interface WeaponCodexEntry {
  /** 稳定 id（如 'codex_tulu'），补全 / 替换数据时保持不变 */
  readonly id: string;
  /** 国服官方译名 */
  readonly name: string;
  readonly type: WeaponCodexType;
  readonly rarity: WeaponRarity;
  /** 50–70；50 级经典 SS / 粉标 50 并 classic: true */
  readonly level: number;
  /** 50 级经典（70 版本仍常用） */
  readonly classic?: boolean;
  /** 基础物理攻击力 */
  readonly physicalAtk: number;
  /** 基础魔法攻击力 */
  readonly magicalAtk: number;
  /** 独立攻击力（可选，缺省按等级品级推算供实战装备使用） */
  readonly independentAtk?: number;
  /** 自身属性攻击；不带 = '无' */
  readonly element: WeaponElement;
  /** 特殊属性转述（如「攻击时附加 30% 伤害」） */
  readonly special: string;
  /** 四维 / 速度 / 暴击等附加属性（可空） */
  readonly extraStats?: string;
  /** 外观描述（一句话，供图标与图鉴展示） */
  readonly appearance: string;
  /** 来源编号（sources.md：S24–S27 旧编号，S90–S117 为 weapons-55-70.md 新增）+ 取值备注 */
  readonly source: string;
  readonly confidence: WeaponConfidence;
  /** 像素图标参数（绘制线用） */
  readonly icon: WeaponIconSpec;
}

/** 72 把武器图鉴已完整录入 */
export const WEAPON_CODEX_STUB = false;

const DOC = 'weapons-55-70.md';

const RAW_WEAPON_CODEX: readonly WeaponCodexEntry[] = [
  // ———————————————————————— 太刀（17 把） ————————————————————————
  {
    id: 'codex_liuguang',
    name: '流光星陨刀',
    type: '太刀',
    rarity: 'pink',
    level: 50,
    classic: true,
    physicalAtk: 539,
    magicalAtk: 596,
    independentAtk: 342,
    element: '火',
    special: '攻击时 2% 几率落下陨石（固定伤害）；爆炎·波动剑 +1、鬼影闪 +1、鬼影三振剑 +1、暴击（通用）+2',
    extraStats: '力量 +42 / 智力 +63 / 攻速 +8% / 施放 +4% / 物暴 +2% / 命中 −1% / 火抗 +24',
    appearance: '刀身比一般太刀修长，橙红底色带火焰纹，挥动时拖火星',
    source: `${DOC} §1（50 级经典粉太刀）`,
    confidence: '高',
    icon: { shape: 'katana', bladeColor: 0xff7a2a, bladeColor2: 0xb8381a, glowColor: 0xffb347, hiltColor: 0x3a2a1a, accent: 'flame' },
  },
  {
    id: 'codex_shizi_dou',
    name: '十字斩刀-斗',
    type: '太刀',
    rarity: 'ss',
    level: 50,
    classic: true,
    physicalAtk: 509,
    magicalAtk: 556,
    independentAtk: 333,
    element: '无',
    special: '三段斩 +2；三段斩第 3 击附带爆炸（浮空起手，PK 神器）',
    extraStats: '力量 +40 / 智力 +61 / 施放 +4% / 物暴 +2% / 命中 −1%',
    appearance: '窄长直刃，护手是醒目的十字形铁格，刀身暗红近黑',
    source: `${DOC} §1（50 级经典 SS 太刀）`,
    confidence: '中',
    icon: { shape: 'katana', bladeColor: 0x5a1a1e, bladeColor2: 0x2a0d10, hiltColor: 0xc0c4d0, accent: 'none' },
  },
  {
    id: 'codex_xuewu',
    name: '血舞旋月刀',
    type: '太刀',
    rarity: 'ss',
    level: 50,
    classic: true,
    physicalAtk: 505,
    magicalAtk: 559,
    independentAtk: 331,
    element: '无',
    special: '施放拔刀斩时，刀刃轨迹生成 12 只血蝴蝶（视觉系特效，大转移前版本）',
    extraStats: '力量 +39~40 / 智力 +59~61 / 攻击速度 +8% / 施放速度 +4% / 物理暴击率 +2% / 命中率 −1%',
    appearance: '与流光星陨刀同轮廓但通体血红，刃面有暗色蝴蝶纹',
    source: `S96 / S113（${DOC} §1、§6.2 更正：50 SS 太刀，非 65 粉）`,
    confidence: '中',
    icon: { shape: 'katana', bladeColor: 0xd8304a, bladeColor2: 0x801020, hiltColor: 0x1a1218, accent: 'blood' },
  },
  {
    id: 'codex_lugu',
    name: '戮蛊的骨刃',
    type: '太刀',
    rarity: 'pink',
    level: 55,
    physicalAtk: 520,
    magicalAtk: 572,
    element: '无',
    special: '无双波命中使敌人出血；拔刀斩、鬼影闪、噬魂封魔斩、无双波 攻击 +30%（PKC 远古粉被和谐）',
    extraStats: '力量 +14~20 / 智力 +23~31',
    appearance: '苍白骨刺拼成的弧形刀，表面有虫甲环纹，柄部带虫足',
    source: `${DOC} §1（55 级远古粉太刀；物攻 / 魔攻取品质区间上沿）`,
    confidence: '中',
    icon: { shape: 'katana', bladeColor: 0xe8e0c8, bladeColor2: 0xa89c78, hiltColor: 0x5a4a3a, accent: 'none' },
  },
  {
    id: 'codex_tulu',
    name: '屠戮之刃',
    type: '太刀',
    rarity: 'ss',
    level: 55,
    physicalAtk: 624,
    magicalAtk: 579,
    independentAtk: 416,
    element: '无',
    special: '攻击时 5% 几率使敌人出血；攻击出血状态的敌人时附加 30% 伤害（固伤技能同样生效）',
    extraStats: '力量 +46 / 智力 +69 / 施放速度 +4% / 物理暴击率 +2% / 命中率 −1% / 抗魔 74',
    appearance: '刀刃是双排细密锯齿，像锯子多过像刀，暗红带血光',
    source: `S96 / S91 / S25 / S109（${DOC} §1）；物攻取 2012 最上级 624，魔攻 ※ 同级 SS 太刀推算 579`,
    confidence: '中',
    icon: { shape: 'katana', bladeColor: 0xb0202a, bladeColor2: 0x6a0f16, hiltColor: 0x2a2530, accent: 'blood' },
  },
  {
    id: 'codex_yueguang',
    name: '月之光芒',
    type: '太刀',
    rarity: 'ss',
    level: 55,
    physicalAtk: 491,
    magicalAtk: 541,
    element: '无',
    special: '月光斩 Lv +5；月光斩冷却 +1s（鬼泣向）',
    extraStats: '力量 +14~19 / 智力 +20~27 / 施放速度 +4% / 物理暴击率 +2% / 命中率 −1% / 攻击速度 +1%',
    appearance: '细长弯月形刀身，淡蓝紫宝石质感，干净无纹饰',
    source: `S25 / S96 / S113（${DOC} §1）；等级 55（一说 50），物攻 / 魔攻取 60 版本品质区间上沿`,
    confidence: '中',
    icon: { shape: 'katana', bladeColor: 0xe8e4f8, bladeColor2: 0x9f98d8, glowColor: 0xfff4c2, hiltColor: 0x1c2340, accent: 'moon' },
  },
  {
    id: 'codex_bantu',
    name: '班图族的寒毒',
    type: '太刀',
    rarity: 'ss',
    level: 55,
    physicalAtk: 530,
    magicalAtk: 585,
    independentAtk: 361,
    element: '冰',
    special: '冰霜之萨亚 +2（一说 +5）、冰阵攻击间隔 −10%；冰刃·波动剑 +2；攻击时 2% 几率喷射毒雾',
    extraStats: '抗魔 74',
    appearance: '短宽的班图弯刀，冰蓝刀身覆白霜，柄缠兽皮',
    source: `${DOC} §1（55 级 SS 太刀；物攻 / 魔攻 / 独立为 ※ 同级推算）`,
    confidence: '低',
    icon: { shape: 'katana', bladeColor: 0x7fd1ff, bladeColor2: 0x3a7fb8, glowColor: 0xd8f4ff, hiltColor: 0x6a4a2a, accent: 'none' },
  },
  {
    id: 'codex_shizi_shan',
    name: '十字斩刀-闪',
    type: '太刀',
    rarity: 'ss',
    level: 55,
    physicalAtk: 527,
    magicalAtk: 579,
    element: '无',
    special: '2012 版：鬼影斩 / 鬼影闪类技能加成；改版后为拔刀斩、猛龙断空斩、噬灵鬼斩、鬼影闪 攻击 +40%',
    extraStats: '力量 +18 / 智力 +26 / 施放 +4% / 物暴 +2% / 命中 −1%',
    appearance: '修长太刀，天蓝至湖蓝不透明刀身，与流光星陨刀同模板',
    source: `${DOC} §1（55 级 SS 太刀）`,
    confidence: '低',
    icon: { shape: 'katana', bladeColor: 0x58b8e8, bladeColor2: 0x2a6fa8, hiltColor: 0xd8dde8, accent: 'none' },
  },
  {
    id: 'codex_xueguang',
    name: '血光摄魂刃',
    type: '太刀',
    rarity: 'pink',
    level: 55,
    physicalAtk: 581,
    magicalAtk: 642,
    independentAtk: 375,
    element: '无',
    special: '攻击时 5% 几率发射红色十字架（飞行道具）；攻击时 1% 几率恢复 2% HP、MP',
    extraStats: '力量 +45 / 智力 +68 / 施放 +4% / 物暴 +2% / 命中 −1%',
    appearance: '暗红宽刃太刀，刀身中线一道亮红血槽，挥动飘出红色十字',
    source: `${DOC} §1（55 级粉太刀，2012 版面板）`,
    confidence: '高',
    icon: { shape: 'katana', bladeColor: 0xa81a28, bladeColor2: 0x5a0a12, glowColor: 0xff3a4a, hiltColor: 0x1a1218, accent: 'blood' },
  },
  {
    id: 'codex_jixue',
    name: '汲血者的庇护',
    type: '太刀',
    rarity: 'pink',
    level: 60,
    physicalAtk: 574,
    magicalAtk: 634,
    element: '无',
    special: '攻击时 2% 几率恢复 3% HP、2% MP；攻击时 3% 几率四维 +35 持续 20s',
    extraStats: '抗魔 54 / HP MAX +200 / 力量 +43 / 智力 +65 / 施放 +4% / 物暴 +2% / 命中 −1%',
    appearance: '紫红色宽刃太刀，刀柄缠着吸血须带状的红色饰物',
    source: `${DOC} §1（60 级粉太刀，2011–12）`,
    confidence: '高',
    icon: { shape: 'katana', bladeColor: 0xc04a8a, bladeColor2: 0x6a2050, hiltColor: 0x3a1a2a, accent: 'blood' },
  },
  {
    id: 'codex_heidao',
    name: '黑刀-暗月',
    type: '太刀',
    rarity: 'pink',
    level: 60,
    physicalAtk: 574,
    magicalAtk: 634,
    element: '暗',
    special: '攻击时 2% 几率使敌人诅咒 10s（−84 四维）；暗月降临 +2、月光斩 +2',
    extraStats: '抗魔 54 / 力量 +43 / 智力 +65 / 施放 +4% / 物暴 +2% / 命中 −1%',
    appearance: '全黑刀身，与流光星陨刀同轮廓，刃口泛一线紫光',
    source: `${DOC} §1（60 级图纸粉太刀，2011）`,
    confidence: '高',
    icon: { shape: 'katana', bladeColor: 0x2a2438, bladeColor2: 0x141020, glowColor: 0xb48cff, hiltColor: 0x1a1420, accent: 'moon' },
  },
  {
    id: 'codex_ailandela',
    name: '艾兰德拉的终极太刀',
    type: '太刀',
    rarity: 'ss',
    level: 60,
    physicalAtk: 593,
    magicalAtk: 655,
    element: '无',
    special: '攻击时 5% 几率使普通攻击附加魔攻伤害 Buff，持续 20s；后期版：所有技能 Lv +1、攻击时 5% 魔攻 +65',
    extraStats: '抗魔 78 / 力量 +44 / 智力 +66 / 施放 +4% / 物暴 +2% / 命中 −1%',
    appearance: '银白细刃，护手向两侧展开如翼，刀尖带蓝光',
    source: `${DOC} §1（60 级 SS 太刀，2011 专题）`,
    confidence: '中',
    icon: { shape: 'katana', bladeColor: 0xe8ecf4, bladeColor2: 0xa8b4c8, glowColor: 0x8ad0ff, hiltColor: 0x5a6a8a, accent: 'none' },
  },
  {
    id: 'codex_taitan_taidao',
    name: '泰坦的净化太刀',
    type: '太刀',
    rarity: 'pink',
    level: 65,
    physicalAtk: 621,
    magicalAtk: 687,
    independentAtk: 420,
    element: '无',
    special: '波动刻印 +1、侵蚀之普戾蒙 +1、暴走 +1（觉醒 Buff 刀）',
    extraStats: '抗魔 70 / 力量 +46 / 智力 +69 / 攻速 +8% / 施放 +4% / 物暴 +2% / 命中 −1%',
    appearance: '灰钢色粗壮太刀，刀脊金色刻纹，柄头为泰坦徽记',
    source: `${DOC} §1（65 级粉太刀，2011–12）`,
    confidence: '高',
    icon: { shape: 'katana', bladeColor: 0x9aa3b2, bladeColor2: 0x5a6270, glowColor: 0xffd86b, hiltColor: 0x8a6a2a, accent: 'none' },
  },
  {
    id: 'codex_lanuo',
    name: '火焰之拉诺',
    type: '太刀',
    rarity: 'pink',
    level: 65,
    physicalAtk: 621,
    magicalAtk: 687,
    element: '火',
    special: '爆炎·波动剑 +2、鬼影闪 +2、远古记忆 +2',
    extraStats: '抗魔 70 / HP MAX +200 / 力量 +46~50 / 智力 +69~73 / 攻速 +8% / 施放 +4% / 物暴 +2% / 命中 −1%',
    appearance: '赤红弯曲刀身，刃口像燃烧的火舌，挥动有橙色余焰',
    source: `${DOC} §1（65 级粉太刀，2011-10 国服）`,
    confidence: '高',
    icon: { shape: 'katana', bladeColor: 0xff4a2a, bladeColor2: 0xa81a1a, glowColor: 0xffb347, hiltColor: 0x3a1a12, accent: 'flame' },
  },
  {
    id: 'codex_xuehudie',
    name: '血蝴蝶之怒',
    type: '太刀',
    rarity: 'pink',
    level: 65,
    physicalAtk: 614,
    magicalAtk: 681,
    independentAtk: 381,
    element: '无',
    special: '攻击时 15% 出现血蝴蝶之影；跳跃攻击时 30% 出现血蝴蝶之影',
    extraStats: '抗魔 70 / 力量 +42 / 智力 +65 / 施放 +4% / 物暴 +2%',
    appearance: '血红太刀，刀身围绕一圈蝴蝶形光影，跳跃时蝴蝶散开',
    source: `${DOC} §1（65 级领主粉太刀）`,
    confidence: '低',
    icon: { shape: 'katana', bladeColor: 0xe0304a, bladeColor2: 0x88122a, glowColor: 0xff8aa0, hiltColor: 0x2a1218, accent: 'blood' },
  },
  {
    id: 'codex_aluona',
    name: '阿罗那的拥抱',
    type: '太刀',
    rarity: 'ss',
    level: 65,
    physicalAtk: 650,
    magicalAtk: 720,
    independentAtk: 410,
    element: '无',
    special: '攻击时 2% 几率使所有敌人束缚 3s；被攻击时 10% 几率使敌人中毒；瘟疫之罗刹 +2、鬼影闪 +3',
    extraStats: '抗魔 95 / 力量 +49~53 / 智力 +73~78 / 施放 +4% / 攻速 +8% / 物暴 +2% / 命中 −1% / 毒抗 +17~19',
    appearance: '暗紫太刀，刀身被藤蔓状黑色饰物环抱',
    source: `${DOC} §1（65 级 SS 太刀；物攻 / 魔攻取品质区间上沿）`,
    confidence: '低',
    icon: { shape: 'katana', bladeColor: 0x6a3a8a, bladeColor2: 0x3a1a52, hiltColor: 0x1a1220, accent: 'shadow' },
  },
  {
    id: 'codex_longzu',
    name: '龙族之信仰',
    type: '太刀',
    rarity: 'pink',
    level: 70,
    physicalAtk: 736,
    magicalAtk: 813,
    independentAtk: 462,
    element: '无',
    special: '暴击伤害 +10%；攻击时较高几率使敌人出血',
    extraStats: '力量 +54 / 智力 +81 / 攻速 +8% / 施放 +4%',
    appearance: '宽刃太刀，暗金与暗红相间的龙鳞纹，刀格为龙头',
    source: `${DOC} §1（70 级末期扩展粉太刀）`,
    confidence: '低',
    icon: { shape: 'katana', bladeColor: 0xc89a3a, bladeColor2: 0x7a1a1a, hiltColor: 0x3a2412, accent: 'none' },
  },

  // ———————————————————————— 光剑（16 把） ————————————————————————
  {
    id: 'codex_guangyan',
    name: '光炎剑-烈日裁决',
    type: '光剑',
    rarity: 'ss',
    level: 50,
    classic: true,
    physicalAtk: 606,
    magicalAtk: 480,
    independentAtk: 399,
    element: '无',
    special: '普通攻击时发射光炎追踪敌人（普攻 / 里鬼剑术 / 上挑均可远程）；自身不带属性攻击',
    extraStats: '力量 +48 / 攻击速度 +10% / 光剑精通 +1',
    appearance: '直剑形光剑，光束炽白偏金，挥动时拖出火光尾迹',
    source: `S26（${DOC} §2）；魔攻文档待确认，※ 沿用 equipment/weapons.ts 的 480 占位`,
    confidence: '中',
    icon: { shape: 'lightsaber', bladeColor: 0xffd070, bladeColor2: 0xff7a2a, glowColor: 0xffb347, hiltColor: 0x5a2a1a, accent: 'flame' },
  },
  {
    id: 'codex_tianxingzhe',
    name: '天行者',
    type: '光剑',
    rarity: 'ss',
    level: 50,
    classic: true,
    physicalAtk: 525,
    magicalAtk: 505,
    independentAtk: 340,
    element: '无',
    special: '光剑精通 +2、上挑 +1（另有一项与里鬼剑术冷却相关，待确认）',
    extraStats: '施放 +2% / 命中 −1%',
    appearance: '经典「蓝灯管」：细长蓝色光束，简洁金属剑柄',
    source: `${DOC} §2（50 级经典 SS 光剑；物攻 / 魔攻 / 独立为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'lightsaber', bladeColor: 0x4aa8ff, bladeColor2: 0xd8f4ff, glowColor: 0x78c8ff, hiltColor: 0x8e96aa, accent: 'none' },
  },
  {
    id: 'codex_tianji_qiankun',
    name: '天脊乾坤剑',
    type: '光剑',
    rarity: 'ss',
    level: 50,
    classic: true,
    physicalAtk: 525,
    magicalAtk: 505,
    independentAtk: 340,
    element: '火',
    special: '攻击时 2% 几率使敌人灼伤；攻击灼伤状态敌人附加 50% 伤害',
    extraStats: '命中 −1%',
    appearance: '红橙色光束，剑柄两侧有火焰状装饰（「火田鸡」）',
    source: `${DOC} §2（50 级经典 SS 光剑；物攻 / 魔攻 / 独立为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'lightsaber', bladeColor: 0xff6a2a, bladeColor2: 0xffd0a0, glowColor: 0xff9a4a, hiltColor: 0x7a2a1a, accent: 'flame' },
  },
  {
    id: 'codex_juguang',
    name: '聚光剑-破幻者',
    type: '光剑',
    rarity: 'ss',
    level: 50,
    classic: true,
    physicalAtk: 525,
    magicalAtk: 505,
    independentAtk: 340,
    element: '无',
    special: '普通攻击时发射剑气',
    extraStats: '命中 −1%',
    appearance: '绿色光束剑身，剑柄粗短（「绿灯管」）',
    source: `${DOC} §2（50 级经典 SS 光剑；物攻 / 魔攻 / 独立为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'lightsaber', bladeColor: 0x4ad06a, bladeColor2: 0xc8ffd8, glowColor: 0x8affaa, hiltColor: 0x3a5240, accent: 'none' },
  },
  {
    id: 'codex_shuanglong',
    name: '双龙魔影剑',
    type: '光剑',
    rarity: 'pink',
    level: 50,
    classic: true,
    physicalAtk: 528,
    magicalAtk: 510,
    independentAtk: 342,
    element: '暗',
    special: '攻击时 2% 几率使敌人诅咒；300px 内队员暗抗 +15',
    extraStats: '力量 +45 / 体力 +11 / 攻速 +10% / 命中 +1%',
    appearance: '漆黑剑身（「黑光」），护手是两条对峙的龙形雕饰',
    source: `${DOC} §2（50 级经典粉光剑）`,
    confidence: '高',
    icon: { shape: 'lightsaber', bladeColor: 0x2a2438, bladeColor2: 0x5a4a7a, glowColor: 0xb48cff, hiltColor: 0x9a7630, accent: 'shadow' },
  },
  {
    id: 'codex_fuchou',
    name: '复仇之剑-夺魂者',
    type: '光剑',
    rarity: 'pink',
    level: 55,
    physicalAtk: 470,
    magicalAtk: 535,
    independentAtk: 375,
    element: '无',
    special: '破招伤害 +20%（PKC 14%）；破招时 20% 几率施放雷光爆炸',
    extraStats: '力量 +45 / 体力 +10 / 攻速 +10%',
    appearance: '青白雷光细长光刃，紫晶棱翼发射器剑锷向后弯成倒钩',
    source: `${DOC} §2（55 级粉光剑）`,
    confidence: '高',
    icon: { shape: 'lightsaber', bladeColor: 0x62d8ff, bladeColor2: 0xf2feff, glowColor: 0x8ce8ff, hiltColor: 0xb84aa8, accent: 'lightning' },
  },
  {
    id: 'codex_qiannian',
    name: '千年之光',
    type: '光剑',
    rarity: 'ss',
    level: 55,
    physicalAtk: 567,
    magicalAtk: 572,
    independentAtk: 385,
    element: '光',
    special: '300px 内队员物理防御 +10%；光属性强化 +20~24；破极兵刃 +2',
    extraStats: '力量 +45 / 命中率 −1%',
    appearance: '金黄色光束剑身（「黄灯管」），剑柄细长',
    source: `S25 / S98（${DOC} §2）；光强 +20 / +24 两说`,
    confidence: '中',
    icon: { shape: 'lightsaber', bladeColor: 0xfff6d8, bladeColor2: 0xffd86b, glowColor: 0xffe9a8, hiltColor: 0x3a3f55 },
  },
  {
    id: 'codex_guyuxi',
    name: '天脊骨狱息',
    type: '光剑',
    rarity: 'ss',
    level: 55,
    physicalAtk: 560,
    magicalAtk: 565,
    independentAtk: 451,
    element: '冰',
    special: '攻击时 3% 几率使敌人冰冻；攻击冰冻状态敌人附加 50% 伤害',
    extraStats: '力量 +52 / 攻速 +10%',
    appearance: '冰蓝色光束，剑身外有冰晶光晕（「冰田鸡」）',
    source: `${DOC} §2（55 级 SS 光剑；物攻 / 魔攻为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'lightsaber', bladeColor: 0x7fd1ff, bladeColor2: 0xe8faff, glowColor: 0xa8e4ff, hiltColor: 0x3a5a7a, accent: 'none' },
  },
  {
    id: 'codex_duanhun',
    name: '远古之断魂',
    type: '光剑',
    rarity: 'pink',
    level: 60,
    physicalAtk: 544,
    magicalAtk: 604,
    independentAtk: 335,
    element: '无',
    special: '攻击时 3% 几率使敌人诅咒 7s（−25 四维）；攻击诅咒状态敌人附加 10% 伤害；破极兵刃 +2',
    extraStats: '抗魔 54 / 力量 +40~43 / 命中 −1%',
    appearance: '深蓝紫光束，剑柄缠古旧藤纹',
    source: `${DOC} §2（60 级粉光剑，2011 专题）`,
    confidence: '高',
    icon: { shape: 'lightsaber', bladeColor: 0x5a5ad8, bladeColor2: 0xb0b0ff, glowColor: 0x8080ff, hiltColor: 0x4a3a2a, accent: 'none' },
  },
  {
    id: 'codex_moyan',
    name: '蓝色恶魔之眼',
    type: '光剑',
    rarity: 'pink',
    level: 60,
    physicalAtk: 544,
    magicalAtk: 604,
    element: '光',
    special: '施放三段斩时使敌人感电；攻击感电敌人每次附加 200 伤害；光剑精通 +1、三段斩 +2',
    extraStats: '抗魔 54 / 力量 +41~43 / 命中 −1%',
    appearance: '蓝色光束，护手中央镶一颗蓝色圆形魔眼',
    source: `${DOC} §2（60 级图纸粉光剑）`,
    confidence: '中',
    icon: { shape: 'lightsaber', bladeColor: 0x2a6aff, bladeColor2: 0xa8c8ff, glowColor: 0x5a8aff, hiltColor: 0x1a2a5a, accent: 'none' },
  },
  {
    id: 'codex_wange',
    name: '血之挽歌',
    type: '光剑',
    rarity: 'ss',
    level: 60,
    physicalAtk: 562,
    magicalAtk: 624,
    element: '无',
    special: '光剑精通 +5（后期另 里·鬼剑术 +2、武器节制 +2）；另有 3% 诅咒增伤说法',
    extraStats: '抗魔 78 / 力量 +44~52 / 物暴 +3~7% / 命中 +1~4%',
    appearance: '血红色细长光束，剑身内有血丝状纹理',
    source: `${DOC} §2（60 级 SS 光剑，2011 专题）`,
    confidence: '中',
    icon: { shape: 'lightsaber', bladeColor: 0xd81a3a, bladeColor2: 0xff8aa0, glowColor: 0xff4a6a, hiltColor: 0x2a1218, accent: 'blood' },
  },
  {
    id: 'codex_wuxuan',
    name: '无轩之散魄',
    type: '光剑',
    rarity: 'ss',
    level: 60,
    physicalAtk: 590,
    magicalAtk: 630,
    element: '无',
    special: '攻击时 3% 几率使全队进入无敌 / 祝福状态（召唤 10 把小光剑 + 全队祝福 20s）',
    extraStats: '力量 +52 / 命中 −1%',
    appearance: '银白色宽光束，剑柄有无轩族图腾',
    source: `${DOC} §2（60 级 SS 光剑；物攻 / 魔攻为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'lightsaber', bladeColor: 0xd8dce8, bladeColor2: 0xffffff, glowColor: 0xd0e8ff, hiltColor: 0x6a5a3a, accent: 'none' },
  },
  {
    id: 'codex_yiyuan',
    name: '远古遗愿',
    type: '光剑',
    rarity: 'pink',
    level: 65,
    physicalAtk: 669,
    magicalAtk: 648,
    independentAtk: 428,
    element: '无',
    special: '破极兵刃 +1；破极兵刃效果 +20%（剑魂终极换装神兵）',
    extraStats: '力量 +73 / 攻速 +10% / 命中 −1%',
    appearance: '浅金光束，剑柄缠布并挂一卷小卷轴',
    source: `${DOC} §2（65 级粉光剑）`,
    confidence: '中',
    icon: { shape: 'lightsaber', bladeColor: 0xf0d8a0, bladeColor2: 0xfff4d8, glowColor: 0xffe9a8, hiltColor: 0x8a5a2a, accent: 'none' },
  },
  {
    id: 'codex_bulanci',
    name: '火焰刃-布兰兹',
    type: '光剑',
    rarity: 'ss',
    level: 65,
    physicalAtk: 635,
    magicalAtk: 614,
    element: '无',
    special: '施放拔刀斩时使命中敌人灼伤 7s（400 / 0.5s）；对灼伤敌人伤害 +20%（PKC 10%）',
    extraStats: '力量 +51 / 命中 −1%',
    appearance: '赤橙色光束，剑身被火焰包裹（「火刀」）',
    source: `${DOC} §2（65 级 SS 光剑）`,
    confidence: '中',
    icon: { shape: 'lightsaber', bladeColor: 0xff5a2a, bladeColor2: 0xffc070, glowColor: 0xff8a3a, hiltColor: 0x3a1a12, accent: 'flame' },
  },
  {
    id: 'codex_youlisi',
    name: '尤里斯的次元光剑',
    type: '光剑',
    rarity: 'pink',
    level: 68,
    physicalAtk: 616,
    magicalAtk: 684,
    element: '无',
    special: '攻击出现 Miss 时 50% 几率施放次元斩',
    extraStats: '抗魔 80 / 力量 +48 / 命中 −5%',
    appearance: '紫黑色扭曲光束，剑身有裂隙状次元纹',
    source: `${DOC} §2（68 级远古粉光剑）`,
    confidence: '高',
    icon: { shape: 'lightsaber', bladeColor: 0x6a2a9a, bladeColor2: 0xc88aff, glowColor: 0xa04aff, hiltColor: 0x1a1220, accent: 'shadow' },
  },
  {
    id: 'codex_tianhen',
    name: '天痕秘印光剑',
    type: '光剑',
    rarity: 'pink',
    level: 70,
    physicalAtk: 640,
    magicalAtk: 634,
    independentAtk: 420,
    element: '光',
    special: '光属性强化 +16；光剑精通 +1',
    extraStats: '力量 +49~54 / 攻速 +10% / 命中 −1%',
    appearance: '淡青白光束，剑身刻天痕秘印符文',
    source: `${DOC} §2（70 级末期扩展粉光剑）`,
    confidence: '低',
    icon: { shape: 'lightsaber', bladeColor: 0xc8fff4, bladeColor2: 0xffffff, glowColor: 0x8affe0, hiltColor: 0x3a5a5a, accent: 'none' },
  },

  // ———————————————————————— 巨剑（15 把） ————————————————————————
  {
    id: 'codex_guoshang',
    name: '裁决刃-国殇',
    type: '巨剑',
    rarity: 'pink',
    level: 50,
    classic: true,
    physicalAtk: 580,
    magicalAtk: 440,
    independentAtk: 342,
    element: '无',
    special: '攻击时 1% 几率驱散敌人增益；血之狂暴 +2、幻影剑舞 +1、巨剑精通 +1',
    extraStats: '力量 +42 / 攻速 −9% / 施放 −2% / 物暴 +3%',
    appearance: '宽厚黑铁巨剑，剑脊有裁决纹章，剑格呈兽首',
    source: `${DOC} §3（50 级经典粉巨剑；物攻 / 魔攻为 2012 ※ 推算）`,
    confidence: '中',
    icon: { shape: 'greatsword', bladeColor: 0x4a4e58, bladeColor2: 0x23262e, hiltColor: 0x8a6a2a, accent: 'none', size: 'large' },
  },
  {
    id: 'codex_kaluya',
    name: '卡露亚的教导-照胆',
    type: '巨剑',
    rarity: 'pink',
    level: 50,
    classic: true,
    physicalAtk: 570,
    magicalAtk: 430,
    independentAtk: 335,
    element: '无',
    special: '剑魂向经典巨剑（拔刀 / 破军类加成，待进一步考证）',
    extraStats: '力量 +40 / 施放 −2%',
    appearance: '卡露亚系列长巨剑，朴素铁灰，剑柄有教团刻印',
    source: `${DOC} §3（50 级经典粉巨剑；基础攻击为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'greatsword', bladeColor: 0x8a8f9a, bladeColor2: 0x4a4e58, hiltColor: 0x3a3430, accent: 'none', size: 'large' },
  },
  {
    id: 'codex_gelang',
    name: '天选之剑-格朗',
    type: '巨剑',
    rarity: 'pink',
    level: 55,
    physicalAtk: 640,
    magicalAtk: 480,
    independentAtk: 375,
    element: '无',
    special: '近距离武器攻击时伤害 +20%（以角色为中心 150px 内）',
    extraStats: '力量 +44 / 攻速 +3%',
    appearance: '黑棕色阔刃巨剑，剑身厚重，剑格宽大',
    source: `${DOC} §3（55 级粉巨剑）`,
    confidence: '高',
    icon: { shape: 'greatsword', bladeColor: 0x4a3426, bladeColor2: 0x241a12, hiltColor: 0x8a6a3a, accent: 'none', size: 'large' },
  },
  {
    id: 'codex_apophis',
    name: '魔剑-阿波菲斯',
    type: '巨剑',
    rarity: 'pink',
    level: 55,
    physicalAtk: 700,
    magicalAtk: 520,
    independentAtk: 380,
    element: '暗',
    special: '攻击时 10% 几率附加 1200 点伤害；代价：HP 上限 −400~500、每分钟 HP 回复 −204',
    extraStats: '施放速度 −2% / 攻击速度 −8%；崩山裂地斩 +2、破极兵刃 +2、幻影剑舞 +2、血之狂暴 +1、刀魂之卡赞 +2、冥炎之卡洛 +2、波动刻印 +2、不动明王阵 +2',
    appearance: '暗紫黑巨剑，剑身缠绕黑雾状怨念，剑格似张开的恶魔之口',
    source: `S25 / S106 / S103（${DOC} §3、§6.2 更正：55 粉巨剑 · 远古粉，非 SS）；基础攻击待确认，取 ※ 建议值 700 / 520`,
    confidence: '中',
    icon: { shape: 'greatsword', bladeColor: 0x5a1a2a, bladeColor2: 0x2a0a12, hiltColor: 0x1e1620, accent: 'shadow', size: 'large' },
  },
  {
    id: 'codex_fanzui',
    name: '裁决刃-罚罪',
    type: '巨剑',
    rarity: 'ss',
    level: 55,
    physicalAtk: 700,
    magicalAtk: 515,
    independentAtk: 361,
    element: '无',
    special: '噬魂之手 +5；自身 HP 50% 以上时 +50 力量；抓头命中时 20% 几率使敌人出血（对 EX 抓头有效）',
    extraStats: '力量 +45 / 施放 −2%',
    appearance: '与格朗同模板的黑棕色巨剑，剑身多一道血槽、颜色更暗',
    source: `${DOC} §3（55 级 SS 巨剑；物攻 / 魔攻 / 独立为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'greatsword', bladeColor: 0x3a261c, bladeColor2: 0x1c120c, hiltColor: 0x6a4a2a, accent: 'blood', size: 'large' },
  },
  {
    id: 'codex_ziwu',
    name: '子午七星剑',
    type: '巨剑',
    rarity: 'ss',
    level: 55,
    physicalAtk: 694,
    magicalAtk: 515,
    element: '无',
    special: '攻击时 5% 几率使武器耐久 −1 并 物理攻击力 +30%，持续 30s；攻击时 2% 几率使敌人破武器 / 破甲 7s',
    extraStats: '施放 −2% / 力量 +46~50',
    appearance: '青铜色巨剑，宽剑脊上嵌七颗星形铜钉',
    source: `${DOC} §3（55 级 SS 巨剑）`,
    confidence: '高',
    icon: { shape: 'greatsword', bladeColor: 0xb08a4a, bladeColor2: 0x6a5226, hiltColor: 0x3a2a1a, accent: 'none', size: 'large' },
  },
  {
    id: 'codex_xielong',
    name: '邪龙魔剑',
    type: '巨剑',
    rarity: 'ss',
    level: 55,
    physicalAtk: 690,
    magicalAtk: 515,
    element: '无',
    special: '武器攻击力随角色等级增加（每级 +3 物攻，进图生效）',
    extraStats: '施放 −2% / 攻速 −9% / 力量 +42',
    appearance: '暗绿黑巨剑，剑身覆龙鳞，剑尖如龙爪',
    source: `${DOC} §3（55 级 SS 巨剑；基础攻击为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'greatsword', bladeColor: 0x2a4a3a, bladeColor2: 0x12241c, hiltColor: 0x1a2a22, accent: 'shadow', size: 'large' },
  },
  {
    id: 'codex_lieyan',
    name: '死亡烈焰',
    type: '巨剑',
    rarity: 'pink',
    level: 60,
    physicalAtk: 732,
    magicalAtk: 544,
    independentAtk: 396,
    element: '无',
    special: '攻击时 5% 几率出现火焰爆炸',
    extraStats: '抗魔 54 / 力量 +43~47 / 施放 −2% / 攻速 +2% / 火强 +8~10',
    appearance: '暗红巨剑，刃口燃火（与幸存者的奥秘同模板）',
    source: `${DOC} §3（60 级粉巨剑，2012 版面板）`,
    confidence: '高',
    icon: { shape: 'greatsword', bladeColor: 0xa82a2a, bladeColor2: 0x5a1010, glowColor: 0xff7a2a, hiltColor: 0x2a1a1a, accent: 'flame', size: 'large' },
  },
  {
    id: 'codex_fanji',
    name: '反击之首',
    type: '巨剑',
    rarity: 'pink',
    level: 60,
    physicalAtk: 725,
    magicalAtk: 544,
    element: '无',
    special: '破招攻击时 30% 几率自身暴击率 +20%、暴击伤害 +10%（PKC 暴伤 +5%）',
    extraStats: '抗魔 54 / 力量 +43 / 施放 −2%',
    appearance: '宽刃巨剑，护手呈盾形，剑脊刻反击纹',
    source: `${DOC} §3（60 级图纸粉巨剑）`,
    confidence: '高',
    icon: { shape: 'greatsword', bladeColor: 0x9aa3b2, bladeColor2: 0x4e5560, hiltColor: 0x8a6a2a, accent: 'none', size: 'large' },
  },
  {
    id: 'codex_xingcunzhe',
    name: '幸存者的奥秘',
    type: '巨剑',
    rarity: 'ss',
    level: 60,
    physicalAtk: 749,
    magicalAtk: 562,
    element: '无',
    special: '队伍中每有 1 名队员死亡：自身 +20 智力、攻速 / 移速 +2%、施放 +3%，持续 20s（最多叠 5 次）；巨剑精通 +2、45 级技能 +3',
    extraStats: '抗魔 78 / 力量 +44~75 / 施放 −2% / 命中 +2%',
    appearance: '暗红残破巨剑，剑身布满裂纹与刻痕',
    source: `${DOC} §3（60 级 SS 巨剑，2011 专题）`,
    confidence: '高',
    icon: { shape: 'greatsword', bladeColor: 0x8a2a2a, bladeColor2: 0x3a1212, hiltColor: 0x2a1a1a, accent: 'none', size: 'large' },
  },
  {
    id: 'codex_taitan_jujian',
    name: '泰坦的战刃巨剑',
    type: '巨剑',
    rarity: 'pink',
    level: 65,
    physicalAtk: 785,
    magicalAtk: 589,
    independentAtk: 430,
    element: '无',
    special: '血之狂暴 +1（独立攻击高于同级）',
    extraStats: '抗魔 70 / 力量 +50~51 / 施放 −2% / 攻速 −8%',
    appearance: '灰钢色厚重巨剑，刀脊金纹，泰坦风格',
    source: `${DOC} §3（65 级粉巨剑，2012）`,
    confidence: '高',
    icon: { shape: 'greatsword', bladeColor: 0x9aa3b2, bladeColor2: 0x525a68, hiltColor: 0xb08a3a, accent: 'none', size: 'large' },
  },
  {
    id: 'codex_nuli',
    name: '净化之恶魔的奴隶',
    type: '巨剑',
    rarity: 'pink',
    level: 65,
    physicalAtk: 812,
    magicalAtk: 595,
    element: '无',
    special: '暴走 +1、死亡抗拒 +3、武器节制 +2、物理攻击力 +20（「自带虫王卡」）',
    extraStats: '力量 +70',
    appearance: '猩红与漆黑相间，剑柄有被锁链缚住的恶魔浮雕',
    source: `${DOC} §3（65 级粉巨剑）`,
    confidence: '中',
    icon: { shape: 'greatsword', bladeColor: 0xc01a2a, bladeColor2: 0x1a0e12, hiltColor: 0x2a1a1a, accent: 'shadow', size: 'large' },
  },
  {
    id: 'codex_dianju',
    name: '机械吉赛尔的电锯',
    type: '巨剑',
    rarity: 'pink',
    level: 65,
    physicalAtk: 791,
    magicalAtk: 596,
    independentAtk: 395,
    element: '无',
    special: '近距离攻击时多段攻击次数 +2，每段附加 5% 伤害（PKC +3%）；近距离攻击 3% 几率使敌人出血 1s（100 / 0.5s）',
    extraStats: '力量 +50 / 施放 −2% / 物暴 +7%',
    appearance: '机械电锯造型，粗金属锯齿刃，攻击时锯齿旋转',
    source: `${DOC} §3（65 级领主粉巨剑）`,
    confidence: '中',
    icon: { shape: 'greatsword', bladeColor: 0xb8bcc8, bladeColor2: 0x5a6270, hiltColor: 0xd88a2a, accent: 'none', size: 'large' },
  },
  {
    id: 'codex_emo_nuli',
    name: '恶魔的奴隶',
    type: '巨剑',
    rarity: 'ss',
    level: 65,
    physicalAtk: 839,
    magicalAtk: 607,
    independentAtk: 411,
    element: '无',
    special: '暴走 +2；暴走持续时间 +10s；物理攻击力 +30',
    extraStats: '抗魔 95 / 力量 +61~81 / 攻速 −9%',
    appearance: '深紫巨剑带血色纹，剑格为一对魔角',
    source: `${DOC} §3（65 级 SS 巨剑）`,
    confidence: '中',
    icon: { shape: 'greatsword', bladeColor: 0x5a2a7a, bladeColor2: 0x2a1038, glowColor: 0xff3a4a, hiltColor: 0x1a0e1a, accent: 'blood', size: 'large' },
  },
  {
    id: 'codex_ziran',
    name: '自然之恩赐巨剑',
    type: '巨剑',
    rarity: 'pink',
    level: 70,
    physicalAtk: 930,
    magicalAtk: 697,
    independentAtk: 462,
    element: '无',
    special: '随机赋予火 / 冰 / 光 / 暗属性攻击（对应属强 +18、抗性 +12、2% 对应异常），持续 23s、冷却 25s',
    extraStats: '力量 +54 / 攻速 −8% / 命中 +1%',
    appearance: '翠绿与土黄相间，剑身缠藤蔓与四色元素光',
    source: `${DOC} §3（70 级末期扩展粉巨剑；自身无固定属性，触发随机赋予四属性）`,
    confidence: '低',
    icon: { shape: 'greatsword', bladeColor: 0x4aa85a, bladeColor2: 0x8a7a3a, glowColor: 0x9affaa, hiltColor: 0x5a3a1a, accent: 'none', size: 'large' },
  },

  // ———————————————————————— 短剑（13 把） ————————————————————————
  {
    id: 'codex_wuying',
    name: '无影剑-艾雷诺',
    type: '短剑',
    rarity: 'ss',
    level: 50,
    classic: true,
    physicalAtk: 590,
    magicalAtk: 714,
    independentAtk: 381,
    element: '无',
    special: '攻击时附加 30% 伤害（所有伤害，含固伤）；深渊掉落或 900 灿烂宇宙灵魂兑换',
    extraStats: '智力 +40~46 / 施放速度 +2% / 物理暴击率 +2% / 魔法暴击率 +2%',
    appearance: '极短的无形剑，剑身半透明呈淡蓝白光，几乎看不到实体',
    source: `S24（${DOC} §4）；物攻 / 魔攻取三版数据的第三版`,
    confidence: '中',
    icon: { shape: 'shortsword', bladeColor: 0x8aa8ff, bladeColor2: 0x4b5fb8, glowColor: 0xa0b8ff, hiltColor: 0x2a3050 },
  },
  {
    id: 'codex_xieling',
    name: '邪灵饮血剑',
    type: '短剑',
    rarity: 'pink',
    level: 50,
    classic: true,
    physicalAtk: 470,
    magicalAtk: 580,
    independentAtk: 290,
    element: '无',
    special: '攻击时附加 30% 伤害（PKC 无效；2010–2012 鬼泣「最便宜毕业武器」）',
    extraStats: '智力 +38 / 施放 +2%',
    appearance: '暗红短剑，剑身像浸过血，护手为獠牙状',
    source: `${DOC} §4（50 级经典粉短剑；物攻 / 魔攻 / 独立为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'shortsword', bladeColor: 0x8a1a2a, bladeColor2: 0x4a0a12, hiltColor: 0xe8e0c8, accent: 'blood' },
  },
  {
    id: 'codex_sichen',
    name: '四辰斩邪剑',
    type: '短剑',
    rarity: 'pink',
    level: 55,
    physicalAtk: 510,
    magicalAtk: 620,
    element: '无',
    special: '施放鬼斩、月光斩、地裂波动剑、邪光斩时 50% 几率该技能 Lv +5（不超过 30 级上限）',
    extraStats: '智力 +44 / 施放 +5% / 魔暴 +2%',
    appearance: '细长直刃短剑，剑身刻四颗星辰纹',
    source: `${DOC} §4（55 级粉短剑）`,
    confidence: '高',
    icon: { shape: 'shortsword', bladeColor: 0xd8dce8, bladeColor2: 0x8a93a8, glowColor: 0x9ad7ff, hiltColor: 0x2a3a5a, accent: 'none' },
  },
  {
    id: 'codex_leiming',
    name: '雷鸣剑-坎亚',
    type: '短剑',
    rarity: 'ss',
    level: 55,
    physicalAtk: 523,
    magicalAtk: 636,
    independentAtk: 360,
    element: '光',
    special: '攻击时 3% 几率使敌人感电 10 秒；攻击感电状态的敌人每次附加 400 伤害；攻击时 3% 几率出现闪电',
    extraStats: '智力 +37~46 / 魔法暴击率 +2% / 施放速度 +2%',
    appearance: '蓝白短剑，剑身缠绕电弧',
    source: `S27 / S25（${DOC} §4）；物攻 / 魔攻取区间上沿`,
    confidence: '中',
    icon: { shape: 'shortsword', bladeColor: 0xb8c8ff, bladeColor2: 0x6a7fd8, hiltColor: 0x2a3a5a, accent: 'lightning' },
  },
  {
    id: 'codex_wanjian',
    name: '万剑之王-西方之焰',
    type: '短剑',
    rarity: 'ss',
    level: 55,
    physicalAtk: 530,
    magicalAtk: 650,
    independentAtk: 361,
    element: '无',
    special: '短剑精通 +1；快捷栏每放一把短剑，攻击速度 +0.5%（最多 +3%）',
    extraStats: '智力 +52 / 施放速度 +2% / 魔法暴击率 +2%',
    appearance: '火焰色短剑，剑柄呈多剑汇聚的扇形',
    source: `S25 / S100（${DOC} §4、§6.2 更正：55 SS 短剑，非 60 SS 巨剑）；基础攻击待确认，取 ※ 建议值 530 / 650`,
    confidence: '中',
    icon: { shape: 'shortsword', bladeColor: 0xffa040, bladeColor2: 0xc03818, hiltColor: 0x4a2218, accent: 'flame' },
  },
  {
    id: 'codex_anfulasi',
    name: '安佛拉斯的暴怒',
    type: '短剑',
    rarity: 'pink',
    level: 60,
    physicalAtk: 574,
    magicalAtk: 695,
    element: '无',
    special: '暴击伤害 +20%（PKC 10%）',
    extraStats: '抗魔 54 / 智力 +43 / 施放 +2% / 魔暴 +2%',
    appearance: '深红倒刺短剑，护手为兽爪',
    source: `${DOC} §4（60 级粉短剑）`,
    confidence: '高',
    icon: { shape: 'shortsword', bladeColor: 0xa01a2a, bladeColor2: 0x520810, hiltColor: 0xe8e0c8, accent: 'blood' },
  },
  {
    id: 'codex_xieying',
    name: '邪影之痕',
    type: '短剑',
    rarity: 'pink',
    level: 60,
    physicalAtk: 574,
    magicalAtk: 695,
    element: '无',
    special: '鬼影步 +1、波动爆发 +1（PK 向）',
    extraStats: '抗魔 54 / 智力 +43 / 施放 +2% / 魔暴 +2% / 攻速 +5% / 移速 +5%',
    appearance: '银白色西洋剑式细剑，剑柄细长',
    source: `${DOC} §4（60 级图纸粉短剑）`,
    confidence: '高',
    icon: { shape: 'shortsword', bladeColor: 0xd8dce8, bladeColor2: 0x8a93a8, hiltColor: 0x3a3a4a, accent: 'shadow' },
  },
  {
    id: 'codex_posui',
    name: '破碎之命运',
    type: '短剑',
    rarity: 'ss',
    level: 60,
    physicalAtk: 749,
    magicalAtk: 718,
    element: '无',
    special: '物理攻击力 +167、力量 +44（面板加成）',
    extraStats: '抗魔 78 / 力量 +44 / 智力 +44 / 施放 +2% / 魔暴 +2%',
    appearance: '金色短剑，剑身有破碎裂纹与光环',
    source: `${DOC} §4（60 级 SS 短剑，2011 专题）`,
    confidence: '高',
    icon: { shape: 'shortsword', bladeColor: 0xffd86b, bladeColor2: 0xa87a1a, glowColor: 0xfff0b0, hiltColor: 0x6a4a1a, accent: 'none' },
  },
  {
    id: 'codex_taitan_ciji',
    name: '泰坦的突刺剑',
    type: '短剑',
    rarity: 'pink',
    level: 65,
    physicalAtk: 600,
    magicalAtk: 720,
    independentAtk: 445,
    element: '无',
    special: '侵蚀之普戾蒙 +1；独立 +55（绿阵 Buff 刀）',
    extraStats: '抗魔 70 / 施放 +5% / 魔暴 +2%',
    appearance: '泰坦系列窄刃刺剑，灰钢色',
    source: `${DOC} §4（65 级粉短剑；物攻 / 魔攻为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'shortsword', bladeColor: 0x9aa3b2, bladeColor2: 0x525a68, hiltColor: 0xb08a3a, accent: 'none' },
  },
  {
    id: 'codex_qingtong',
    name: '远古遗骸的青铜剑',
    type: '短剑',
    rarity: 'pink',
    level: 65,
    physicalAtk: 621,
    magicalAtk: 752,
    element: '无',
    special: '刀魂之卡赞 +2、侵蚀之普戾蒙 +2、波动刻印 +2、不动明王阵 +1、鬼影闪 +1（觉醒 Buff 刀）',
    extraStats: '抗魔 70 / 智力 +39~46 / 施放 +5% / 魔暴 +2%',
    appearance: '青绿色锈蚀青铜短剑，剑柄缠古布',
    source: `${DOC} §4（65 级粉短剑；物攻 / 魔攻取区间上沿）`,
    confidence: '高',
    icon: { shape: 'shortsword', bladeColor: 0x5a9a7a, bladeColor2: 0x2e5a44, hiltColor: 0x8a7a5a, accent: 'none' },
  },
  {
    id: 'codex_bulu',
    name: '布鲁之怨灵短剑',
    type: '短剑',
    rarity: 'ss',
    level: 65,
    physicalAtk: 640,
    magicalAtk: 775,
    independentAtk: 411,
    element: '无',
    special: '攻击时 4% 几率出现布鲁的怨灵（幽灵影像，可打断技能）',
    extraStats: '抗魔 95 / 力量 +47 / 智力 +47 / 施放 +2% / 魔暴 +2%',
    appearance: '蓝白色半透明骨剑，像幽灵列车布鲁的骨刺',
    source: `${DOC} §4（65 级 SS 短剑）`,
    confidence: '中',
    icon: { shape: 'shortsword', bladeColor: 0xa8d8ff, bladeColor2: 0xe8f6ff, glowColor: 0x78c0ff, hiltColor: 0xd8e0e8, accent: 'none' },
  },
  {
    id: 'codex_lingya',
    name: '钢铁之鳞牙',
    type: '短剑',
    rarity: 'pink',
    level: 65,
    physicalAtk: 683,
    magicalAtk: 827,
    independentAtk: 427,
    element: '无',
    special: '攻击时 3% 几率使敌人眩晕 2s',
    extraStats: '智力 +46 / 施放 +2% / 魔暴 +5% / 命中 +1%',
    appearance: '钢灰带鳞甲纹的短刺剑，取自黑鳞莫贝尼的鳞片',
    source: `${DOC} §4（65 级领主粉短剑）`,
    confidence: '高',
    icon: { shape: 'shortsword', bladeColor: 0x7a8494, bladeColor2: 0x3c424e, hiltColor: 0x2a2e38, accent: 'none' },
  },
  {
    id: 'codex_xiuluo',
    name: '天道之修罗剑',
    type: '短剑',
    rarity: 'pink',
    level: 70,
    physicalAtk: 669,
    magicalAtk: 810,
    independentAtk: 420,
    element: '无',
    special: '邪光斩 +3、冥炎之卡洛 +3、死亡墓碑 +3；修罗邪光斩蓄气上限 +0.3s、蓄满攻击 +20%、大小 +20%、发射速度 +25%',
    extraStats: '智力 +49 / 施放 +5% / 魔暴 +2%',
    appearance: '紫金色短剑，剑身刻修罗火焰纹',
    source: `${DOC} §4（70 级末期扩展粉短剑）`,
    confidence: '低',
    icon: { shape: 'shortsword', bladeColor: 0x8a4ad8, bladeColor2: 0xffd86b, glowColor: 0xc88aff, hiltColor: 0x3a1a4a, accent: 'flame' },
  },

  // ———————————————————————— 钝器（11 把） ————————————————————————
  {
    id: 'codex_liyan',
    name: '戾眼灭魂槌',
    type: '钝器',
    rarity: 'pink',
    level: 50,
    classic: true,
    physicalAtk: 568,
    magicalAtk: 490,
    element: '无',
    special: '崩山裂地斩 +2、幻影剑舞 +1',
    extraStats: '抗魔 23 / HP MAX +240 / 力量 +57 / 攻速 −1% / 物暴 +4% / 命中 +4%',
    appearance: '独眼巨人的骨槌，槌头嵌一只闭合的巨眼',
    source: `${DOC} §5（50 级经典粉钝器）`,
    confidence: '中',
    icon: { shape: 'blunt', bladeColor: 0xe8e0c8, bladeColor2: 0xa89c78, hiltColor: 0x5a4a3a, accent: 'none' },
  },
  {
    id: 'codex_leishen',
    name: '雷神之怒',
    type: '钝器',
    rarity: 'pink',
    level: 55,
    physicalAtk: 590,
    magicalAtk: 505,
    element: '光',
    special: '攻击时 4% 几率施放红色闪电（约 5000 伤害）；幻影剑舞 +1、崩山裂地斩 +1',
    extraStats: '力量 +65 / 命中 +1%',
    appearance: '蓝色铁槌，槌身缠红色电弧',
    source: `${DOC} §5（55 级粉钝器）`,
    confidence: '高',
    icon: { shape: 'blunt', bladeColor: 0x3a5a9a, bladeColor2: 0x1e2c4e, glowColor: 0xff5a4a, hiltColor: 0x3a3430, accent: 'lightning' },
  },
  {
    id: 'codex_linghun',
    name: '灵魂伴侣-雷电',
    type: '钝器',
    rarity: 'ss',
    level: 55,
    physicalAtk: 610,
    magicalAtk: 530,
    independentAtk: 361,
    element: '光',
    special: '施放拔刀斩、幻影剑舞（EX）命中时发动闪电（约 1000~2000，受光抗影响）；拔刀斩 +2、幻影剑舞 +2',
    extraStats: '力量 +64 / 光强 +9 / 命中 +1% / 抗魔 74',
    appearance: '成对的雷之槌，槌头两侧悬浮雷球',
    source: `${DOC} §5（55 级 SS 钝器；物攻 / 魔攻 / 独立为 ※ 推算）`,
    confidence: '中',
    icon: { shape: 'blunt', bladeColor: 0x5a7ad8, bladeColor2: 0x2a3a7a, glowColor: 0x9ad7ff, hiltColor: 0x3a3430, accent: 'lightning' },
  },
  {
    id: 'codex_xiemyu',
    name: '地狱邪目',
    type: '钝器',
    rarity: 'ss',
    level: 55,
    physicalAtk: 690,
    magicalAtk: 590,
    independentAtk: 361,
    element: '无',
    special: '攻击时 5% 几率使自身失明 10s（视野 −80%、命中 −10%）；自身失明状态下攻击附加 50% 伤害',
    extraStats: '力量 +78 / 物暴 +3% / 命中 +1%',
    appearance: '猩红槌头嵌恶魔之眼，眼瞳发光',
    source: `${DOC} §5（55 级 SS 钝器；物攻 / 魔攻 / 独立为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'blunt', bladeColor: 0xb81a2a, bladeColor2: 0x5a0a12, glowColor: 0xffd86b, hiltColor: 0x2a1218, accent: 'none' },
  },
  {
    id: 'codex_huimie',
    name: '毁灭之本能',
    type: '钝器',
    rarity: 'pink',
    level: 60,
    physicalAtk: 664,
    magicalAtk: 574,
    element: '无',
    special: '攻击时 3% 几率使敌人出血 5s（235 / 0.5s）；对出血敌人伤害 +10%（PKC 5%，「缩水版屠戮」）',
    extraStats: '抗魔 54 / 力量 +65 / 命中 +1% / 攻速 −1%',
    appearance: '黑铁棘刺槌，槌头带血槽',
    source: `${DOC} §5（60 级粉钝器）`,
    confidence: '高',
    icon: { shape: 'blunt', bladeColor: 0x3a3e48, bladeColor2: 0x1a1c22, hiltColor: 0x2a1a1a, accent: 'blood' },
  },
  {
    id: 'codex_chixue',
    name: '赤血鬼影虫',
    type: '钝器',
    rarity: 'pink',
    level: 60,
    physicalAtk: 664,
    magicalAtk: 574,
    element: '火',
    special: '攻击时附加 10% 伤害（PKC 5%，「缩水版无影」）',
    extraStats: '抗魔 54 / 力量 +65 / 命中 +1%',
    appearance: '赤红巨槌，槌头裹火焰，柄缠红布',
    source: `${DOC} §5（60 级粉钝器）`,
    confidence: '高',
    icon: { shape: 'blunt', bladeColor: 0xd83a2a, bladeColor2: 0x7a1410, glowColor: 0xff9a3a, hiltColor: 0x8a2a2a, accent: 'flame' },
  },
  {
    id: 'codex_qilin',
    name: '怒雷麒麟',
    type: '钝器',
    rarity: 'ss',
    level: 60,
    physicalAtk: 686,
    magicalAtk: 593,
    element: '光',
    special: '攻击时 5% 几率使敌人感电 4s，攻击感电敌人每次附加 230 伤害；攻击时 5% 几率出现闪电',
    extraStats: '抗魔 78 / 力量 +66 / 命中 +1% / 攻速 −3%',
    appearance: '麒麟头形槌，槌身覆麟片，缠雷弧',
    source: `${DOC} §5（60 级 SS 钝器，2011 专题）`,
    confidence: '高',
    icon: { shape: 'blunt', bladeColor: 0x6a8ab8, bladeColor2: 0x3a4e6a, glowColor: 0xc8f0ff, hiltColor: 0x8a6a2a, accent: 'lightning' },
  },
  {
    id: 'codex_lazimaer',
    name: '拉兹玛尔的咆哮巨锤',
    type: '钝器',
    rarity: 'pink',
    level: 65,
    physicalAtk: 719,
    magicalAtk: 621,
    element: '无',
    special: '攻击时 3% 几率使敌人眩晕 3s（PKC 1s）；对眩晕敌人伤害 +10%（PKC 5%）；近距离武器攻击力 +5%',
    extraStats: '抗魔 70 / 力量 +69 / 攻速 −3% / 命中 +1%',
    appearance: '巨型双头战锤，锤面刻咆哮兽首',
    source: `S94 / S101（${DOC} §5、§6.2：65 粉钝器）`,
    confidence: '高',
    icon: { shape: 'blunt', bladeColor: 0x9aa3b2, bladeColor2: 0x5a6270, hiltColor: 0x3a2a1a },
  },
  {
    id: 'codex_huangjin',
    name: '矮人的巨力黄金锤',
    type: '钝器',
    rarity: 'ss',
    level: 65,
    physicalAtk: 898,
    magicalAtk: 648,
    element: '无',
    special: '钝器精通 +2；物理攻击力 +150；负重 +1.6kg、攻速 −10%',
    extraStats: '力量 +115 / 抗魔 95 / 命中 +1%',
    appearance: '巨大黄金锤，矮人风格铆钉，70 版本最重武器（6.6kg）',
    source: `${DOC} §5（65 级 SS 钝器）`,
    confidence: '中',
    icon: { shape: 'blunt', bladeColor: 0xffd86b, bladeColor2: 0xb8860b, glowColor: 0xfff0b0, hiltColor: 0x6a4a1a, accent: 'none' },
  },
  {
    id: 'codex_minghuo',
    name: '冥火钢牙',
    type: '钝器',
    rarity: 'pink',
    level: 65,
    physicalAtk: 725,
    magicalAtk: 625,
    independentAtk: 395,
    element: '火',
    special: '高几率眩晕；攻击时几率使敌人灼伤，期间造成更高伤害',
    extraStats: '力量 +68 / 命中 +1%',
    appearance: '钢制牙状槌头，燃着冥火',
    source: `${DOC} §5（65 级领主粉钝器；物攻 / 魔攻 / 独立为 ※ 推算）`,
    confidence: '低',
    icon: { shape: 'blunt', bladeColor: 0xb8bcc8, bladeColor2: 0x5a6270, glowColor: 0x7fe0c0, hiltColor: 0x2a2e38, accent: 'flame' },
  },
  {
    id: 'codex_nvshen',
    name: '战争女神之锤',
    type: '钝器',
    rarity: 'pink',
    level: 70,
    physicalAtk: 774,
    magicalAtk: 669,
    independentAtk: 420,
    element: '无',
    special: '跳跃攻击伤害 +10%；攻击时 3% 眩晕 2s；跳跃攻击 10% 眩晕 3s；银光落刃 +3',
    extraStats: '力量 +74~81 / 命中 +1%',
    appearance: '白金锤身带羽翼纹，女神战槌',
    source: `${DOC} §5（70 级末期扩展粉钝器）`,
    confidence: '低',
    icon: { shape: 'blunt', bladeColor: 0xe8ecf4, bladeColor2: 0xa8b4c8, glowColor: 0xfff4d8, hiltColor: 0xd8bf8c, accent: 'none' },
  },
];

/**
 * 统一按武器成长曲线（同品类每 +5 级基础面板复利 +5%，weapon-curve.ts）标准化全部 72 把图鉴武器面板，
 * 确保图鉴展示与实战穿戴的物攻 / 魔攻 / 独立 / 主属性完全一致、无跨等级断层。
 */
export const WEAPON_CODEX: readonly WeaponCodexEntry[] = Object.freeze(
  RAW_WEAPON_CODEX.map((entry) => {
    const std = standardWeaponStats(entry.type, entry.rarity, entry.level);
    return Object.freeze({
      ...entry,
      physicalAtk: std.weaponPhys,
      magicalAtk: std.weaponMag,
      independentAtk: std.independent,
    });
  }),
);

const EMPTY: readonly WeaponCodexEntry[] = Object.freeze([]);

const byType = new Map<WeaponCodexType, WeaponCodexEntry[]>();
for (const tab of WEAPON_CODEX_TABS) byType.set(tab, []);
for (const entry of WEAPON_CODEX) byType.get(entry.type)?.push(entry);

const BY_TYPE: Readonly<Record<WeaponCodexType, readonly WeaponCodexEntry[]>> = Object.freeze({
  太刀: Object.freeze(byType.get('太刀') ?? []),
  光剑: Object.freeze(byType.get('光剑') ?? []),
  巨剑: Object.freeze(byType.get('巨剑') ?? []),
  短剑: Object.freeze(byType.get('短剑') ?? []),
  钝器: Object.freeze(byType.get('钝器') ?? []),
});

/** 某类型的全部武器（按 WEAPON_CODEX 里的先后顺序；只读，改不动数据表） */
export function codexByType(type: WeaponCodexType): readonly WeaponCodexEntry[] {
  return BY_TYPE[type] ?? EMPTY;
}

// ———————————————————————— 派生可掉落 / 可穿戴装备目录 ————————————————————————

/** 已在 weapons.ts 中以独立 id 注册的 7 把同名神兵（避免目录与掉落池中出现重复同名武器） */
const existingItems: Readonly<Record<string, string>> = {
  codex_tulu: 'wp_tulu', codex_yueguang: 'ss_yueguang', codex_xuewu: 'wp_xuewu',
  codex_guangyan: 'ss_guangyan', codex_qiannian: 'ss_qiannian',
  codex_wuying: 'ss_wuying', codex_leiming: 'ss_leiming',
};

export function codexItemId(id: string): string {
  return existingItems[id] ?? id;
}

const ELEMENT_MAP: Readonly<Record<WeaponElement, Element | undefined>> = {
  光: 'light',
  暗: 'dark',
  火: 'fire',
  冰: 'ice',
  无: undefined,
};

const CONFIDENCE_MAP: Readonly<Record<WeaponConfidence, Confidence>> = {
  高: 'high',
  中: 'mid',
  低: 'low',
  待确认: 'tbc',
};

/** 从文案中提取单个数值（支持区间如 +46~50 取上沿、支持负号 − / -） */
function extractStatValue(text: string, pattern: RegExp): number | undefined {
  const m = text.match(pattern);
  if (!m) return undefined;
  const sign = m[1] === '-' || m[1] === '−' ? -1 : 1;
  const raw = m[3] ?? m[2];
  const val = Number(raw);
  return Number.isFinite(val) ? sign * val : undefined;
}

function buildCodexLayer(entry: WeaponCodexEntry): Readonly<Partial<Record<StatKey, number>>> {
  const std = standardWeaponStats(entry.type, entry.rarity, entry.level);
  const layer: Partial<Record<StatKey, number>> = {
    weaponPhys: std.weaponPhys,
    weaponMag: std.weaponMag,
    independent: std.independent,
    ...(std.str !== undefined ? { str: std.str } : {}),
    ...(std.int !== undefined ? { int: std.int } : {}),
  };
  const extra = entry.extraStats ?? '';
  const special = entry.special;

  const parseInto = (key: StatKey, text: string, pattern: RegExp): void => {
    const value = extractStatValue(text, pattern);
    if (value !== undefined && value !== 0) layer[key] = (layer[key] ?? 0) + value;
  };

  // 基础力量 / 智力由 standardWeaponStats 统一按每 +5 级 +5% 复利生成，这里只补充副属性与特色词条
  parseInto('vit', extra, /体力\s*([+−-])?(\d+)(?:~(\d+))?/);
  parseInto('spr', extra, /精神\s*([+−-])?(\d+)(?:~(\d+))?/);
  parseInto('hp', extra, /HP\s*MAX\s*([+−-])?(\d+)(?:~(\d+))?/i);
  parseInto('aspd', extra, /攻(?:击)?速(?:度)?\s*([+−-])(\d+)(?:~(\d+))?%/);
  parseInto('cast', extra, /施放(?:速度)?\s*([+−-])(\d+)(?:~(\d+))?%/);
  parseInto('mspd', extra, /移(?:动)?速(?:度)?\s*([+−-])(\d+)(?:~(\d+))?%/);
  parseInto('pcrit', extra, /物(?:理)?暴(?:击率)?\s*([+−-])(\d+)(?:~(\d+))?%/);
  parseInto('mcrit', extra, /魔(?:法)?暴(?:击率)?\s*([+−-])(\d+)(?:~(\d+))?%/);
  parseInto('hit', extra, /命中(?:率)?\s*([+−-])(\d+)(?:~(\d+))?%/);
  parseInto('antiMagic', extra, /抗魔\s*≈?\s*([+−-])?(\d+)(?:~(\d+))?/);
  parseInto('lightStrong', `${extra} ${special}`, /光(?:属性)?强(?:化)?\s*([+−-])?(\d+)(?:~(\d+))?/);
  parseInto('fireStrong', `${extra} ${special}`, /火(?:属性)?强(?:化)?\s*([+−-])?(\d+)(?:~(\d+))?/);
  parseInto('iceStrong', `${extra} ${special}`, /冰(?:属性)?强(?:化)?\s*([+−-])?(\d+)(?:~(\d+))?/);
  parseInto('darkStrong', `${extra} ${special}`, /暗(?:属性)?强(?:化)?\s*([+−-])?(\d+)(?:~(\d+))?/);
  parseInto('fireResist', extra, /火抗\s*([+−-])?(\d+)(?:~(\d+))?/);

  // 无条件常驻白字附加伤害（如邪灵饮血剑 30%、赤血鬼影虫 10%、电锯 5%）
  if (entry.id === 'codex_xieling') layer.additionalPct = 30;
  else if (entry.id === 'codex_chixue') layer.additionalPct = 10;
  else if (entry.id === 'codex_dianju') layer.additionalPct = 5;

  // 特殊词条中的静态面板增益（附加物攻 / 独立 / 精通比率 / HP 惩罚 / 攻速）
  const addStat = (key: StatKey, delta: number): void => {
    layer[key] = (layer[key] ?? 0) + delta;
  };
  switch (entry.id) {
    case 'codex_posui':
      addStat('otherPhys', 167);
      addStat('str', 44);
      break;
    case 'codex_huangjin':
      addStat('otherPhys', 150);
      addStat('str', 40);
      addStat('masteryPct', 2);
      addStat('aspd', -10);
      break;
    case 'codex_nuli':
      addStat('otherPhys', 20);
      break;
    case 'codex_emo_nuli':
      addStat('otherPhys', 30);
      break;
    case 'codex_taitan_ciji':
      addStat('independent', 55);
      break;
    case 'codex_apophis':
      addStat('hp', -450);
      break;
    case 'codex_xielong':
      addStat('otherPhys', 210);
      break;
    case 'codex_tianxingzhe':
      addStat('masteryPct', 2);
      break;
    case 'codex_moyan':
      addStat('masteryPct', 1);
      break;
    case 'codex_wange':
      addStat('masteryPct', 5);
      break;
    case 'codex_tianhen':
      addStat('masteryPct', 1);
      break;
    case 'codex_guoshang':
      addStat('masteryPct', 1);
      break;
    case 'codex_xingcunzhe':
      addStat('masteryPct', 2);
      break;
    case 'codex_wanjian':
      addStat('masteryPct', 1);
      addStat('aspd', 3);
      break;
    default:
      break;
  }

  return Object.freeze(layer);
}

function toCodexItemDef(entry: WeaponCodexEntry): ItemDef {
  const specials: readonly SpecialEffect[] = Object.freeze([{ id: `${entry.id}_sp`, text: entry.special }]);
  return Object.freeze({
    id: entry.id,
    name: entry.name,
    category: 'equipment' as const,
    slot: 'weapon' as const,
    rarity: entry.rarity,
    level: entry.level,
    weaponType: entry.type,
    ...(ELEMENT_MAP[entry.element] ? { weaponElement: ELEMENT_MAP[entry.element] } : {}),
    layer: buildCodexLayer(entry),
    specials,
    source: entry.source,
    confidence: CONFIDENCE_MAP[entry.confidence],
  });
}

/** 图鉴新增的 65 把可掉落 / 可穿戴 / 可强化鬼剑士粉与史诗武器（与 weapons.ts 合并即覆盖全部 72 把） */
export const CODEX_WEAPON_ITEMS: readonly ItemDef[] = Object.freeze(
  WEAPON_CODEX.filter((entry) => codexItemId(entry.id) === entry.id).map(toCodexItemDef),
);
