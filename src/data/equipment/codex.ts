/**
 * 武器图鉴 · 数据表（契约：docs/design/weapon-codex-contract.md §1 / §2）。
 *
 * ⚠ 占位：当前只录入任务点名的 10 把（数值 / 特效 / 外观已按 docs/design/70/weapons-55-70.md 的查证结果填写），
 *   该文档已落地共 72 把（太刀 17 / 光剑 16 / 巨剑 15 / 短剑 13 / 钝器 11），其余 62 把待按同一格式补全；
 *   补全后把 WEAPON_CODEX_STUB 改为 false（面板顶部的「占位数据」角标随之消失）。已录入的 id 保持不变。
 *
 * 口径（weapons-55-70.md 文首 + §6.3）：
 * - 国服 70 版本末期（重点 2012 年）游戏内实际属性；基础攻击力取 2011 专题 / 2012 数据库值，后期改版值不取；
 * - 文档写「待确认」的基础攻击力用 ※ 建议值 / 同级推算值补位，并在 source 里注明；
 * - 等级 50 的「经典」武器标 classic: true；置信度取文档「来源与置信度」列的首个评级；
 * - 名称取文档写法（国服百度百科译名，连字符两侧不加空格）；
 * - 图标参数与 src/phaser/pixel/weapon-icon.ts 的 WEAPON_ICON_PRESETS 同色（键 = 条目 id 去掉 codex_ 前缀，月之光芒 = moonlight、
 *   光炎剑 = blazing-sun、无影剑 = wuying、雷鸣剑 = thunder-kanya）；形状必须与类型对应，所以 万剑之王-西方之焰 用短剑形状配 western-flame 的颜色。
 *
 * 与仓库既有数据表的差异（留给数据成员处理，图鉴以 weapons-55-70.md 为准）：equipment/weapons.ts 里 wp_tulu 把屠戮之刃
 * 记成 55 粉、ss_qiannian / ss_yueguang 按 65 级反推、wp_xuewu 把血舞旋月刀记成 65 粉——文档 §6.2 已查证更正。
 *
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（purity.test.ts 守护）；图标参数 WeaponIconSpec 只描述、不绘制
 * （绘制在 src/phaser/pixel/weapon-icon.ts，由 src/ui/codex-icon-bridge.ts 惰性调用）。
 */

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
};

/** 图鉴数据仍是占位（72 把只录了 10 把；补全后改为 false） */
export const WEAPON_CODEX_STUB = true;

const DOC = 'weapons-55-70.md';

export const WEAPON_CODEX: readonly WeaponCodexEntry[] = [
  // ———————————————————————— 太刀 ————————————————————————
  {
    id: 'codex_tulu',
    name: '屠戮之刃',
    type: '太刀',
    rarity: 'ss',
    level: 55,
    physicalAtk: 624,
    magicalAtk: 579,
    element: '无',
    special: '攻击时 5% 几率使敌人出血；攻击出血状态的敌人时附加 30% 伤害（固伤技能同样生效）',
    extraStats: '力量 +46 / 智力 +69 / 施放速度 +4% / 物理暴击率 +2% / 命中率 −1%',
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
    id: 'codex_xuewu',
    name: '血舞旋月刀',
    type: '太刀',
    rarity: 'ss',
    level: 50,
    classic: true,
    physicalAtk: 505,
    magicalAtk: 559,
    element: '无',
    special: '施放拔刀斩时，刀刃轨迹生成 12 只血蝴蝶（视觉系特效，大转移前版本）',
    extraStats: '力量 +39~40 / 智力 +59~61 / 攻击速度 +8% / 施放速度 +4% / 物理暴击率 +2% / 命中率 −1%',
    appearance: '与流光星陨刀同轮廓但通体血红，刃面有暗色蝴蝶纹',
    source: `S96 / S113（${DOC} §1、§6.2 更正：50 SS 太刀，非 65 粉）`,
    confidence: '中',
    icon: { shape: 'katana', bladeColor: 0xd8304a, bladeColor2: 0x801020, hiltColor: 0x1a1218, accent: 'blood' },
  },

  // ———————————————————————— 光剑 ————————————————————————
  {
    id: 'codex_guangyan',
    name: '光炎剑-烈日裁决',
    type: '光剑',
    rarity: 'ss',
    level: 50,
    classic: true,
    physicalAtk: 606,
    magicalAtk: 480,
    element: '无',
    special: '普通攻击时发射光炎追踪敌人（普攻 / 里鬼剑术 / 上挑均可远程）；自身不带属性攻击',
    extraStats: '力量 +48 / 攻击速度 +10% / 光剑精通 +1',
    appearance: '直剑形光剑，光束炽白偏金，挥动时拖出火光尾迹',
    source: `S26（${DOC} §2）；魔攻文档待确认，※ 沿用 equipment/weapons.ts 的 480 占位`,
    confidence: '中',
    icon: { shape: 'lightsaber', bladeColor: 0xffd070, bladeColor2: 0xff7a2a, glowColor: 0xffb347, hiltColor: 0x5a2a1a, accent: 'flame' },
  },
  {
    id: 'codex_qiannian',
    name: '千年之光',
    type: '光剑',
    rarity: 'ss',
    level: 55,
    physicalAtk: 567,
    magicalAtk: 572,
    element: '光',
    special: '300px 内队员物理防御 +10%；光属性强化 +20~24；破极兵刃 +2',
    extraStats: '力量 +45 / 命中率 −1%',
    appearance: '金黄色光束剑身（「黄灯管」），剑柄细长',
    source: `S25 / S98（${DOC} §2）；光强 +20 / +24 两说`,
    confidence: '中',
    icon: { shape: 'lightsaber', bladeColor: 0xfff6d8, bladeColor2: 0xffd86b, glowColor: 0xffe9a8, hiltColor: 0x3a3f55 },
  },

  // ———————————————————————— 巨剑 ————————————————————————
  {
    id: 'codex_apophis',
    name: '魔剑-阿波菲斯',
    type: '巨剑',
    rarity: 'pink',
    level: 55,
    physicalAtk: 700,
    magicalAtk: 520,
    element: '暗',
    special: '攻击时 10% 几率附加 1200 点伤害；代价：HP 上限 −400~500、每分钟 HP 回复 −204',
    extraStats: '施放速度 −2% / 攻击速度 −8%；崩山裂地斩 +2、破极兵刃 +2、幻影剑舞 +2、血之狂暴 +1、刀魂之卡赞 +2、冥炎之卡洛 +2、波动刻印 +2、不动明王阵 +2',
    appearance: '暗紫黑巨剑，剑身缠绕黑雾状怨念，剑格似张开的恶魔之口',
    source: `S25 / S106 / S103（${DOC} §3、§6.2 更正：55 粉巨剑 · 远古粉，非 SS）；基础攻击待确认，取 ※ 建议值 700 / 520`,
    confidence: '中',
    icon: { shape: 'greatsword', bladeColor: 0x5a1a2a, bladeColor2: 0x2a0a12, hiltColor: 0x1e1620, accent: 'shadow' },
  },

  // ———————————————————————— 短剑 ————————————————————————
  {
    id: 'codex_wuying',
    name: '无影剑-艾雷诺',
    type: '短剑',
    rarity: 'ss',
    level: 50,
    classic: true,
    physicalAtk: 590,
    magicalAtk: 714,
    element: '无',
    special: '攻击时附加 30% 伤害（所有伤害，含固伤）；深渊掉落或 900 灿烂宇宙灵魂兑换',
    extraStats: '智力 +40~46 / 施放速度 +2% / 物理暴击率 +2% / 魔法暴击率 +2%',
    appearance: '极短的无形剑，剑身半透明呈淡蓝白光，几乎看不到实体',
    source: `S24（${DOC} §4）；物攻 / 魔攻取三版数据的第三版`,
    confidence: '中',
    icon: { shape: 'shortsword', bladeColor: 0x8aa8ff, bladeColor2: 0x4b5fb8, glowColor: 0xa0b8ff, hiltColor: 0x2a3050 },
  },
  {
    id: 'codex_leiming',
    name: '雷鸣剑-坎亚',
    type: '短剑',
    rarity: 'ss',
    level: 55,
    physicalAtk: 523,
    magicalAtk: 636,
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
    element: '无',
    special: '短剑精通 +1；快捷栏每放一把短剑，攻击速度 +0.5%（最多 +3%）',
    extraStats: '智力 +52 / 施放速度 +2% / 魔法暴击率 +2%',
    appearance: '火焰色短剑，剑柄呈多剑汇聚的扇形',
    source: `S25 / S100（${DOC} §4、§6.2 更正：55 SS 短剑，非 60 SS 巨剑）；基础攻击待确认，取 ※ 建议值 530 / 650`,
    confidence: '中',
    icon: { shape: 'shortsword', bladeColor: 0xffa040, bladeColor2: 0xc03818, hiltColor: 0x4a2218, accent: 'flame' },
  },

  // ———————————————————————— 钝器 ————————————————————————
  {
    id: 'codex_lazimaer',
    name: '拉兹玛尔的咆哮巨锤',
    type: '钝器',
    rarity: 'pink',
    level: 65,
    physicalAtk: 719,
    magicalAtk: 621,
    element: '无',
    special: '攻击时 3% 几率使敌人眩晕 3 秒；对眩晕状态的敌人伤害 +10%；近距离武器攻击力 +5%',
    extraStats: '力量 +69 / 攻击速度 −3% / 命中率 +1%',
    appearance: '巨型双头战锤，锤面刻咆哮兽首',
    source: `S94 / S101（${DOC} §5、§6.2：65 粉钝器）`,
    confidence: '高',
    icon: { shape: 'blunt', bladeColor: 0x9aa3b2, bladeColor2: 0x5a6270, hiltColor: 0x3a2a1a },
  },
];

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
