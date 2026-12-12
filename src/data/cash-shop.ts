/**
 * 点券商城目录与试穿/衣柜状态（完整搬运 Dawnbreak 商城品类：推荐 / 时装 / 武器装扮 / 宠物 / 光环 / 消耗品 / 契约 / 礼包 / 魔盒，纯 TS）。
 *
 * - 全部图标路径使用 `./assets/cash/...`、`./assets/pet/...`、`./assets/aura/...`、`./assets/icons/items/...`
 * - 支持购买前试穿（时装套/单件、武器装扮、宠物 4 帧动态、光环脚底特效），购买后自动同步到个人面板与背包
 */

export type CashTab = 'rec' | 'avatar' | 'weapon' | 'pet' | 'aura' | 'consumable' | 'contract' | 'pack' | 'box' | 'admin';
export type AvatarSetId = 'spring' | 'summer' | 'academy' | 'sky1' | 'sky2';
export type AvatarSlotKey = 'hat' | 'hair' | 'face' | 'chest' | 'top' | 'belt' | 'bottom' | 'shoes';

export interface CashGoods {
  readonly id: string;
  readonly name: string;
  readonly tab: CashTab;
  readonly sub?: AvatarSetId | 'etc';
  readonly rarity: 'white' | 'blue' | 'purple' | 'pink' | 'ss';
  readonly price: number;
  /** 结算货币：缺省为点券（cera），管理员内部测试页签使用金币（gold） */
  readonly currency?: 'cera' | 'gold';
  readonly basePrice?: number;
  readonly tag?: string;
  readonly icon: string;
  readonly desc: string;
  readonly statHint: string;
  /** 是否在「推荐」页同时置顶展示 */
  readonly featured?: boolean;
  /** 时装整套 */
  readonly wholeSet?: AvatarSetId;
  /** 时装单件 */
  readonly avatarSlot?: AvatarSlotKey;
  readonly avatarSet?: AvatarSetId;
  /** 武器装扮 */
  readonly weaponCosmetic?: string;
  /** 宠物 id（对应 ./assets/pet/<petId>_0..3.webp） */
  readonly petId?: string;
  /** 光环 id（对应 ./assets/aura/<auraId>.webp） */
  readonly auraId?: string;
  /** 自选属性选项 */
  readonly statChoices?: readonly string[];
  /** 消耗品/礼包发放到背包的材料（可多项） */
  readonly grantMaterials?: readonly { readonly itemId: string; readonly count: number }[];
  /** 购买后发放金币数量 */
  readonly grantGold?: number;
  /** 购买后发放点券数量 */
  readonly grantCera?: number;
  /** 购买并立即使用后，直接将角色提升至指定等级 */
  readonly setLevel?: number;
  /** 礼包内额外附带穿戴外观（如节日礼包包含整套时装+宠物+光环+武器装扮） */
  readonly bundleSet?: AvatarSetId;
  readonly bundlePetId?: string;
  readonly bundleAuraId?: string;
  readonly bundleWeapon?: string;
}

export interface AvatarSetTheme {
  readonly id: AvatarSetId;
  readonly name: string;
  readonly badge: string;
  readonly filterCss: string;
  readonly accentColor: string;
  readonly glowColor: string;
}

export const AVATAR_SET_THEMES: Readonly<Record<AvatarSetId, AvatarSetTheme>> = Object.freeze({
  spring: {
    id: 'spring',
    name: '新春祥瑞装扮',
    badge: '新春装扮',
    filterCss: 'saturate(1.18) sepia(0.18) hue-rotate(-14deg)',
    accentColor: '#ff7a45',
    glowColor: 'rgba(255, 118, 64, 0.42)',
  },
  summer: {
    id: 'summer',
    name: '盛夏海滩装扮',
    badge: '夏日清凉',
    filterCss: 'saturate(1.2) hue-rotate(15deg) brightness(1.06)',
    accentColor: '#38bdf8',
    glowColor: 'rgba(56, 189, 248, 0.4)',
  },
  academy: {
    id: 'academy',
    name: '风华学院装扮',
    badge: '学院套装',
    filterCss: 'contrast(1.06) saturate(1.08) hue-rotate(4deg)',
    accentColor: '#a78bfa',
    glowColor: 'rgba(167, 139, 250, 0.38)',
  },
  sky1: {
    id: 'sky1',
    name: '苍穹之翼（天1）',
    badge: '稀有天空',
    filterCss: 'saturate(1.22) brightness(1.12) drop-shadow(0 0 12px rgba(255, 224, 112, 0.55))',
    accentColor: '#ffd24a',
    glowColor: 'rgba(255, 210, 74, 0.52)',
  },
  sky2: {
    id: 'sky2',
    name: '冥域天空（天2）',
    badge: '绝版天空',
    filterCss: 'saturate(1.18) hue-rotate(-24deg) contrast(1.08) drop-shadow(0 0 12px rgba(212, 108, 255, 0.55))',
    accentColor: '#d46cff',
    glowColor: 'rgba(212, 108, 255, 0.48)',
  },
});

export const AVATAR_SLOT_LABELS: Readonly<Record<AvatarSlotKey, string>> = Object.freeze({
  hat: '帽子',
  hair: '头部',
  face: '脸部',
  chest: '胸部',
  top: '上衣',
  belt: '腰部',
  bottom: '下装',
  shoes: '鞋子',
});

const AVATAR_PIECE_DEFS: readonly { slot: AvatarSlotKey; price: number; statChoices: readonly string[] }[] = [
  { slot: 'hat', price: 1400, statChoices: ['智力 +45', '精神 +45', '施放速度 +12%'] },
  { slot: 'hair', price: 1400, statChoices: ['智力 +45', '精神 +45', '施放速度 +12%'] },
  { slot: 'face', price: 1400, statChoices: ['攻击速度 +5%', '异常状态抗性 +15'] },
  { slot: 'chest', price: 1400, statChoices: ['攻击速度 +5%', '全属性抗性 +12'] },
  { slot: 'top', price: 2000, statChoices: ['破极兵刃 Lv +1', '暴走 Lv +1', '杀意波动 Lv +1'] },
  { slot: 'belt', price: 1400, statChoices: ['回避率 +4%', '负重上限 +10kg'] },
  { slot: 'bottom', price: 1800, statChoices: ['HP 上限 +280', '物理防御 +600'] },
  { slot: 'shoes', price: 1400, statChoices: ['力量 +45', '移动速度 +5%'] },
];

const SET_PIECES: CashGoods[] = [];
for (const setId of ['spring', 'summer', 'academy', 'sky1', 'sky2'] as const) {
  const theme = AVATAR_SET_THEMES[setId];
  const isSky = setId === 'sky1' || setId === 'sky2';
  SET_PIECES.push({
    id: `set_${setId}`,
    name: `${theme.name}（整套 8 件）`,
    tab: 'avatar',
    sub: setId,
    rarity: isSky ? 'pink' : 'purple',
    price: isSky ? 18800 : 11800,
    basePrice: isSky ? 24000 : 13200,
    tag: isSky ? '稀有天空' : '整套 9 折',
    icon: `./assets/cash/av_top_${setId}.webp`,
    desc: `包含 ${theme.name} 全 8 部位时装，穿戴即享套装光效与城镇移速提升。`,
    statHint: isSky ? '全属性 +45 · 三速 +8% · 城镇移速 +40%' : '全属性 +28 · 三速 +5% · 城镇移速 +25%',
    featured: setId === 'sky1',
    wholeSet: setId,
    statChoices: ['力量向搭配（剑魂/狂战）', '智力向搭配（阿修罗）'],
  });
  for (const piece of AVATAR_PIECE_DEFS) {
    SET_PIECES.push({
      id: `av_${piece.slot}_${setId}`,
      name: `${theme.badge} · ${AVATAR_SLOT_LABELS[piece.slot]}`,
      tab: 'avatar',
      sub: setId,
      rarity: isSky ? 'pink' : 'purple',
      price: isSky ? Math.round(piece.price * 1.6) : piece.price,
      tag: isSky ? '稀有' : undefined,
      icon: `./assets/cash/av_${piece.slot}_${setId}.webp`,
      desc: `${theme.name}的${AVATAR_SLOT_LABELS[piece.slot]}单件装扮，可自由混搭并自选附加属性。`,
      statHint: piece.statChoices[0] ?? '时装属性',
      avatarSlot: piece.slot,
      avatarSet: setId,
      statChoices: piece.statChoices,
    });
  }
}

const AVATAR_ETC_GOODS: CashGoods[] = [
  {
    id: 'tk_avopt',
    name: '装扮属性调整箱',
    tab: 'avatar',
    sub: 'etc',
    rarity: 'blue',
    price: 100,
    icon: './assets/cash/tk_avopt.webp',
    desc: '可重新选择已穿戴高级/稀有装扮的部位属性。',
    statHint: '装扮属性洗练券 ×1',
  },
  {
    id: 'box_avatar',
    name: '装扮合成礼盒',
    tab: 'avatar',
    sub: 'etc',
    rarity: 'purple',
    price: 900,
    tag: '合成材料',
    icon: './assets/cash/box_avatar.webp',
    desc: '开启可随机获得可合成用高级装扮部件。',
    statHint: '可用于合成稀有天空套',
  },
  {
    id: 'tk_sky',
    name: '稀有装扮兑换券',
    tab: 'avatar',
    sub: 'etc',
    rarity: 'ss',
    price: 9000,
    tag: '天空直兑',
    icon: './assets/cash/tk_sky.webp',
    desc: '可直接兑换苍穹之翼或冥域天空任意 1 个稀有装扮部位。',
    statHint: '稀有装扮（天空）任意部位兑换',
  },
];

const WEAPON_COSMETICS: CashGoods[] = [
  {
    id: 'av_weapon_holywing',
    name: '圣翼苍穹武器装扮',
    tab: 'weapon',
    rarity: 'pink',
    price: 3000,
    tag: '天空配套',
    icon: './assets/cash/av_weapon_holywing.webp',
    desc: '光翼流转的神圣剑装扮，适用于全部鬼剑士武器类型。',
    statHint: '攻击/施放速度 +4% · 三攻 +35',
    weaponCosmetic: '圣翼苍穹',
  },
  {
    id: 'av_weapon_flamedragon',
    name: '炎龙啸天武器装扮',
    tab: 'weapon',
    rarity: 'pink',
    price: 3000,
    tag: '天空配套',
    icon: './assets/cash/av_weapon_flamedragon.webp',
    desc: '赤炎缠绕的狂战巨刃装扮，挥砍自带焰光残影。',
    statHint: '攻击/施放速度 +4% · 火属性强化 +10',
    weaponCosmetic: '炎龙啸天',
  },
  {
    id: 'av_weapon_spring',
    name: '祥瑞金龙武器装扮',
    tab: 'weapon',
    rarity: 'purple',
    price: 2400,
    icon: './assets/cash/av_weapon_spring.webp',
    desc: '新春限定祥瑞剑鞘与剑身外观。',
    statHint: '攻击/施放速度 +3% · HP +200',
    weaponCosmetic: '祥瑞金龙',
  },
  {
    id: 'av_weapon_summer',
    name: '碧海冲浪武器装扮',
    tab: 'weapon',
    rarity: 'purple',
    price: 2400,
    icon: './assets/cash/av_weapon_summer.webp',
    desc: '夏日清凉风格的冰蓝剑外观。',
    statHint: '攻击/施放速度 +3% · 冰属性强化 +8',
    weaponCosmetic: '碧海冲浪',
  },
  {
    id: 'av_weapon_academy',
    name: '星辉学院武器装扮',
    tab: 'weapon',
    rarity: 'purple',
    price: 2400,
    icon: './assets/cash/av_weapon_academy.webp',
    desc: '风华学院礼仪配剑外观，剑身镌刻星纹徽章。',
    statHint: '攻击/施放速度 +3% · MP +200',
    weaponCosmetic: '星辉学院',
  },
  {
    id: 'av_weapon_gothic',
    name: '暗夜哥特武器装扮',
    tab: 'weapon',
    rarity: 'ss',
    price: 3600,
    tag: '限定',
    icon: './assets/cash/av_weapon_gothic.webp',
    desc: '来自神秘魔盒的紫黑蔷薇魔剑装扮。',
    statHint: '攻击/施放速度 +5% · 暗属性强化 +12',
    weaponCosmetic: '暗夜哥特',
  },
];

const PETS_GOODS: CashGoods[] = [
  {
    id: 'pet_lion',
    name: '金鬃瑞狮',
    tab: 'pet',
    rarity: 'pink',
    price: 3800,
    tag: '热卖',
    icon: './assets/cash/pet_lion.webp',
    desc: '新春守护幼狮，陪伴冒险并大幅提升物理系爆发。',
    statHint: '力量 +55 · 暴击伤害 +10% · 物理暴击 +5%',
    petId: 'lion',
  },
  {
    id: 'pet_seal',
    name: '碧波海豹',
    tab: 'pet',
    rarity: 'purple',
    price: 3800,
    icon: './assets/cash/pet_seal.webp',
    desc: '来自夏日海岸的可爱海豹，擅长冰属性波动支援。',
    statHint: '智力 +55 · 冰属性强化 +15 · MP +350',
    petId: 'seal',
  },
  {
    id: 'pet_owl',
    name: '博学猫头鹰',
    tab: 'pet',
    rarity: 'purple',
    price: 3800,
    icon: './assets/cash/pet_owl.webp',
    desc: '风华学院的智慧使魔，加速技能咏唱与冷却运转。',
    statHint: '四维 +40 · 施放速度 +6% · 技能冷却 -5%',
    petId: 'owl',
  },
  {
    id: 'pet_panda',
    name: '功夫熊猫',
    tab: 'pet',
    rarity: 'purple',
    price: 3800,
    icon: './assets/cash/pet_panda.webp',
    desc: '力大无穷的武道熊猫，兼顾输出与生存。',
    statHint: '力量/体力 +48 · 独立攻击 +45',
    petId: 'panda',
  },
  {
    id: 'pet_fox',
    name: '九尾灵狐',
    tab: 'pet',
    rarity: 'ss',
    price: 5800,
    tag: '限定',
    icon: './assets/cash/pet_fox.webp',
    desc: '魔盒珍藏的青丘灵狐，全属性强化与双暴大幅提升。',
    statHint: '四维 +65 · 全属强 +18 · 物理/魔法暴击 +8%',
    petId: 'fox',
  },
  {
    id: 'pet_pegasus',
    name: '至尊·金翼天马',
    tab: 'pet',
    rarity: 'ss',
    price: 8800,
    tag: '至尊',
    icon: './assets/cash/pet_pegasus.webp',
    desc: '振翅凌空的圣域天马，提供全技能等级 +1 与顶级三攻加成。',
    statHint: '四维 +85 · 最终伤害 +12% · 1~50 技能 Lv +1',
    featured: true,
    petId: 'pegasus',
  },
  {
    id: 'egg_pet',
    name: '神秘宠物蛋',
    tab: 'pet',
    rarity: 'purple',
    price: 1800,
    tag: '惊喜',
    icon: './assets/cash/egg_pet.webp',
    desc: '孵化后可随机获得一款稀有宠物伙伴。',
    statHint: '随机开出瑞狮 / 海豹 / 熊猫 / 猫头鹰 / 灵狐',
  },
  {
    id: 'box_petgear',
    name: '宠物装备礼盒',
    tab: 'pet',
    rarity: 'purple',
    price: 1200,
    icon: './assets/cash/box_petgear.webp',
    desc: '开启可随机获得红、蓝或绿色宠物装备 1 件。',
    statHint: '宠物属性扩展装备',
  },
  {
    id: 'petR_1',
    name: '炽焰红宝石（红色宠物装备）',
    tab: 'pet',
    rarity: 'purple',
    price: 2000,
    icon: './assets/cash/petR_1.webp',
    desc: '镶嵌于宠物红槽的攻击宝石。',
    statHint: '附加伤害 +5% · 三攻 +25',
  },
  {
    id: 'petR_2',
    name: '圣焰神辉爪（神器宠物红装）',
    tab: 'pet',
    rarity: 'pink',
    price: 3200,
    tag: '神器',
    icon: './assets/cash/petR_2.webp',
    desc: '高阶红色宠物装备，大幅强化角色终伤。',
    statHint: '附加伤害 +8% · 力量/智力 +35',
  },
  {
    id: 'petB_1',
    name: '苍蓝魔晶石（蓝色宠物装备）',
    tab: 'pet',
    rarity: 'purple',
    price: 2000,
    icon: './assets/cash/petB_1.webp',
    desc: '提升三速与双暴的蓝色宠物装备。',
    statHint: '三速 +4% · 物理/魔法暴击 +4%',
  },
  {
    id: 'petG_1',
    name: '翡翠灵韵叶（绿色宠物装备）',
    tab: 'pet',
    rarity: 'purple',
    price: 2000,
    icon: './assets/cash/petG_1.webp',
    desc: '提供全属性强化的绿色宠物装备。',
    statHint: '全属性强化 +12 · HP +300',
  },
];

const AURA_GOODS: CashGoods[] = [
  {
    id: 'aura_spring',
    name: '祥瑞新春光环',
    tab: 'aura',
    rarity: 'purple',
    price: 3000,
    icon: './assets/cash/aura_spring.webp',
    desc: '脚下流转新春金红花纹，彰显节日气息。',
    statHint: '四维 +35 · 全属强 +12 · 城镇移速 +10%',
    auraId: 'spring',
  },
  {
    id: 'aura_summer',
    name: '碧海星浪光环',
    tab: 'aura',
    rarity: 'purple',
    price: 3000,
    icon: './assets/cash/aura_summer.webp',
    desc: '环绕身周的湛蓝水波星环，清凉灵动。',
    statHint: '四维 +35 · 物理/魔法暴击 +5% · 城镇移速 +10%',
    auraId: 'summer',
  },
  {
    id: 'aura_academy',
    name: '星耀学院光环',
    tab: 'aura',
    rarity: 'purple',
    price: 3000,
    icon: './assets/cash/aura_academy.webp',
    desc: '学院魔法阵光环，提供稳定的三攻与三速增幅。',
    statHint: '三攻 +30 · 攻击/施放/移动速度 +3%',
    auraId: 'academy',
  },
  {
    id: 'aura_box',
    name: '魔盒深渊圣环',
    tab: 'aura',
    rarity: 'pink',
    price: 4500,
    tag: '稀有',
    icon: './assets/cash/aura_box.webp',
    desc: '闪耀深渊紫金光辉的限定光环。',
    statHint: '四维 +45 · 伤害增加 +6% · 全属强 +15',
    auraId: 'box',
  },
  {
    id: 'aura_supreme',
    name: '至尊·天界圣环',
    tab: 'aura',
    rarity: 'ss',
    price: 6800,
    tag: '至尊',
    icon: './assets/cash/aura_supreme.webp',
    desc: '金耀双翼环绕脚底的至尊光环，带来顶级面板提升。',
    statHint: '四维 +70 · 1~45 技能 Lv +1 · 全属强 +20',
    featured: true,
    auraId: 'supreme',
  },
];

const CONSUMABLE_GOODS: CashGoods[] = [
  {
    id: 'cons_guard_1',
    name: '装备强化保护券 ×1',
    tab: 'consumable',
    rarity: 'pink',
    price: 400,
    tag: '热卖',
    icon: './assets/cash/guard.webp',
    desc: '勾选后，冲击 +8 及以上失败时消耗 1 张，保留当前强化等级。',
    statHint: '购买后存入物品栏「材料」',
    featured: true,
    grantMaterials: [{ itemId: 'mat_enhance_guard', count: 1 }],
  },
  {
    id: 'cons_guard_5',
    name: '强化保护券礼盒（5 张）',
    tab: 'consumable',
    rarity: 'pink',
    price: 1800,
    basePrice: 2000,
    tag: '9 折',
    icon: './assets/cash/guard.webp',
    desc: '冲击 +13 / +14 / +15 的高强护符礼包。',
    statHint: '获得 装备强化保护券 ×5',
    grantMaterials: [{ itemId: 'mat_enhance_guard', count: 5 }],
  },
  {
    id: 'tk_enh7',
    name: '+7 装备强化券',
    tab: 'consumable',
    rarity: 'purple',
    price: 1500,
    icon: './assets/cash/tk_enh7.webp',
    desc: '可直接将 +7 以下装备强化至 +7。',
    statHint: '辅助强化凭证',
  },
  {
    id: 'tk_enh10',
    name: '+10 装备强化券',
    tab: 'consumable',
    rarity: 'pink',
    price: 3600,
    tag: '高强',
    icon: './assets/cash/tk_enh10.webp',
    desc: '可直接将装备一步强化至 +10。',
    statHint: '附赠炉岩碳 ×100',
    featured: true,
    grantMaterials: [{ itemId: 'mat_luyan', count: 100 }],
  },
  {
    id: 'tk_amp7',
    name: '+7 装备增幅券',
    tab: 'consumable',
    rarity: 'purple',
    price: 1800,
    icon: './assets/cash/tk_amp7.webp',
    desc: '可直接将红字装备增幅至 +7。',
    statHint: '附赠矛盾的结晶体 ×15',
    grantMaterials: [{ itemId: 'mat_maodun', count: 15 }],
  },
  {
    id: 'tk_amp10',
    name: '+10 装备增幅券',
    tab: 'consumable',
    rarity: 'ss',
    price: 4500,
    tag: '极品',
    icon: './assets/cash/tk_amp10.webp',
    desc: '可直接将红字装备增幅至 +10。',
    statHint: '附赠矛盾的结晶体 ×30',
    grantMaterials: [{ itemId: 'mat_maodun', count: 30 }],
  },
  {
    id: 'cons_luyan_200',
    name: '高纯度炉岩碳礼袋（200 个）',
    tab: 'consumable',
    rarity: 'blue',
    price: 600,
    icon: './assets/icons/items/item_crystal_red.webp',
    desc: '装有大量装备强化所需的炉岩碳。',
    statHint: '获得 炉岩碳 ×200',
    grantMaterials: [{ itemId: 'mat_luyan', count: 200 }],
  },
  {
    id: 'cons_maodun_20',
    name: '矛盾的结晶体礼盒（20 个）',
    tab: 'consumable',
    rarity: 'purple',
    price: 800,
    icon: './assets/icons/items/item_crystal_black.webp',
    desc: '克伦特增幅炉专用材料礼盒。',
    statHint: '获得 矛盾的结晶体 ×20',
    grantMaterials: [{ itemId: 'mat_maodun', count: 20 }],
  },
  {
    id: 'synth_basic',
    name: '装扮合成器',
    tab: 'consumable',
    rarity: 'blue',
    price: 150,
    icon: './assets/cash/synth_basic.webp',
    desc: '合成两件普通/高级装扮，有几率获得稀有天空套部件。',
    statHint: '装扮合成基础道具',
  },
  {
    id: 'synth_gold',
    name: '黄金装扮合成器',
    tab: 'consumable',
    rarity: 'pink',
    price: 600,
    tag: '高概率',
    icon: './assets/cash/synth_gold.webp',
    desc: '大幅提高合成天空套部件成功率的黄金合成器。',
    statHint: '稀有天空合成推荐',
  },
  {
    id: 'synth_dream',
    name: '梦幻装扮合成器',
    tab: 'consumable',
    rarity: 'ss',
    price: 1200,
    tag: '必出',
    icon: './assets/cash/synth_dream.webp',
    desc: '必定合出指定职业稀有天空套部位的梦幻合成器。',
    statHint: '100% 合成天空部件',
  },
  {
    id: 'abyss_ticket',
    name: '深渊派对邀请函（10 张）',
    tab: 'consumable',
    rarity: 'purple',
    price: 300,
    icon: './assets/icons/items/item_abyss_ticket.webp',
    desc: '挑战深渊派对副本所需的通行证。',
    statHint: '地下城深渊入场券',
  },
];

const CONTRACT_GOODS: CashGoods[] = [
  {
    id: 'contract_conqueror_7',
    name: '征服者契约 · 7 天',
    tab: 'contract',
    rarity: 'pink',
    price: 700,
    tag: '账号共享',
    icon: './assets/cash/contract_conqueror_7.webp',
    desc: '全技能 Lv +1，全装备可跨 10 级穿戴，全账号角色共享生效。',
    statHint: '技能 Lv +1 · 装备穿戴等级 -10',
  },
  {
    id: 'contract_conqueror_15',
    name: '征服者契约 · 15 天',
    tab: 'contract',
    rarity: 'pink',
    price: 1400,
    tag: '账号共享',
    icon: './assets/cash/contract_conqueror_15.webp',
    desc: '全技能 Lv +1，全装备可跨 10 级穿戴，持续 15 天。',
    statHint: '技能 Lv +1 · 装备穿戴等级 -10',
  },
  {
    id: 'contract_vip_7',
    name: 'VIP 高级契约 · 7 天',
    tab: 'contract',
    rarity: 'ss',
    price: 700,
    tag: '账号共享',
    icon: './assets/cash/contract_vip_7.webp',
    desc: '地下城经验 +20%、金币 +20%、通关翻牌奖励增加。',
    statHint: '经验/金币 +20% · 通关额外翻牌',
  },
];

const PACK_GOODS: CashGoods[] = [
  {
    id: 'pkg_spring',
    name: '2026 新春豪华礼包',
    tab: 'pack',
    rarity: 'ss',
    price: 15800,
    basePrice: 22800,
    tag: '超值套装',
    icon: './assets/cash/pkg_spring.webp',
    desc: '内含新春祥瑞时装 8 件 + 金鬃瑞狮宠物 + 祥瑞新春光环 + 祥瑞金龙武器装扮 + 保护券 ×2。',
    statHint: '购买后立即穿戴整套新春外观并赠送强化保护券 ×2',
    featured: true,
    bundleSet: 'spring',
    bundlePetId: 'lion',
    bundleAuraId: 'spring',
    bundleWeapon: '祥瑞金龙',
    grantMaterials: [{ itemId: 'mat_enhance_guard', count: 2 }],
  },
  {
    id: 'pkg_summer',
    name: '盛夏清凉尊享礼包',
    tab: 'pack',
    rarity: 'pink',
    price: 15800,
    basePrice: 21800,
    tag: '夏日限定',
    icon: './assets/cash/pkg_summer.webp',
    desc: '内含盛夏海滩时装 8 件 + 碧波海豹宠物 + 碧海星浪光环 + 碧海冲浪武器装扮 + 炉岩碳 ×200。',
    statHint: '购买后立即穿戴整套夏日外观并赠送炉岩碳 ×200',
    bundleSet: 'summer',
    bundlePetId: 'seal',
    bundleAuraId: 'summer',
    bundleWeapon: '碧海冲浪',
    grantMaterials: [{ itemId: 'mat_luyan', count: 200 }],
  },
  {
    id: 'pkg_academy',
    name: '风华学院特惠礼包',
    tab: 'pack',
    rarity: 'pink',
    price: 13800,
    basePrice: 19800,
    tag: '学院套装',
    icon: './assets/cash/pkg_academy.webp',
    desc: '内含风华学院时装 8 件 + 博学猫头鹰宠物 + 星耀学院光环 + 星辉学院武器装扮 + 矛盾 ×20。',
    statHint: '购买后立即穿戴整套学院外观并赠送矛盾 ×20',
    bundleSet: 'academy',
    bundlePetId: 'owl',
    bundleAuraId: 'academy',
    bundleWeapon: '星辉学院',
    grantMaterials: [{ itemId: 'mat_maodun', count: 20 }],
  },
  {
    id: 'pkg_ltd',
    name: '每周限时强化补给包',
    tab: 'pack',
    rarity: 'pink',
    price: 3980,
    basePrice: 5600,
    tag: '限时',
    icon: './assets/cash/pkg_ltd.webp',
    desc: '强化冲级专用礼包：内含强化保护券 ×3 + 炉岩碳 ×300 + 无色小晶块 ×500。',
    statHint: '保护券 ×3 · 炉岩碳 ×300 · 无色 ×500',
    grantMaterials: [
      { itemId: 'mat_enhance_guard', count: 3 },
      { itemId: 'mat_luyan', count: 300 },
      { itemId: 'mat_wuse', count: 500 },
    ],
  },
  {
    id: 'pkg_newbie',
    name: '冒险家启程免费礼包',
    tab: 'pack',
    rarity: 'blue',
    price: 0,
    tag: '免费',
    icon: './assets/cash/pkg_newbie.webp',
    desc: '免费领取冒险补给，幸运符可使单次强化成功率提高 5 个百分点。',
    statHint: '幸运符 ×5 · 保护券 ×1 · 炉岩碳 ×100',
    grantMaterials: [
      { itemId: 'mat_enhance_luck', count: 5 },
      { itemId: 'mat_enhance_guard', count: 1 },
      { itemId: 'mat_luyan', count: 100 },
    ],
  },
  {
    id: 'pkg_lv30',
    name: '满级纪念补给礼包',
    tab: 'pack',
    rarity: 'purple',
    price: 0,
    tag: '免费',
    icon: './assets/cash/pkg_lv.webp',
    desc: 'Lv.70 专属免费纪念礼：矛盾的结晶体 ×15 + 无色小晶块 ×300。',
    statHint: '矛盾 ×15 · 无色 ×300',
    grantMaterials: [
      { itemId: 'mat_maodun', count: 15 },
      { itemId: 'mat_wuse', count: 300 },
    ],
  },
];

const BOX_GOODS: CashGoods[] = [
  {
    id: 'box_magic',
    name: '神秘魔盒 ×1',
    tab: 'box',
    rarity: 'pink',
    price: 300,
    tag: '保底',
    icon: './assets/cash/box_magic.webp',
    desc: '几率开出稀有天空兑换券、65 史诗装备、九尾灵狐宠物、限定光环与高强券。',
    statHint: '赠送强化保护券 ×1',
    featured: true,
    grantMaterials: [{ itemId: 'mat_enhance_guard', count: 1 }],
  },
  {
    id: 'box_magic2',
    name: '璀璨魔盒（十连）',
    tab: 'box',
    rarity: 'ss',
    price: 2800,
    basePrice: 3000,
    tag: '十连特惠',
    icon: './assets/cash/box_magic2.webp',
    desc: '高概率出货版本魔盒，直接附赠大量强化/增幅核心材料。',
    statHint: '获得 保护券 ×2 · 炉岩碳 ×150',
    grantMaterials: [
      { itemId: 'mat_enhance_guard', count: 2 },
      { itemId: 'mat_luyan', count: 150 },
    ],
  },
  {
    id: 'box_epic',
    name: '65 史诗武器自选礼盒',
    tab: 'box',
    rarity: 'ss',
    price: 8800,
    tag: '史诗',
    icon: './assets/cash/box_epic.webp',
    desc: '可从全职业 65 级毕业史诗武器中任选一把。',
    statHint: '毕业级史诗礼盒',
  },
  {
    id: 'box_equip',
    name: '神器装备随机礼盒',
    tab: 'box',
    rarity: 'pink',
    price: 500,
    icon: './assets/cash/box_equip.webp',
    desc: '随机开出 55~65 级神器装备或稀有传承部件。',
    statHint: '神器装备盲盒',
  },
  {
    id: 'box_orb',
    name: '顶级附魔宝珠礼盒',
    tab: 'box',
    rarity: 'pink',
    price: 800,
    icon: './assets/cash/box_orb.webp',
    desc: '可开出武器属性攻击卡、全属强宝珠与高额力量/智力宝珠。',
    statHint: '毕业附魔礼盒',
  },
  {
    id: 'box_mystery',
    name: '幸运神秘礼袋',
    tab: 'box',
    rarity: 'purple',
    price: 600,
    tag: '惊喜',
    icon: './assets/cash/box_mystery.webp',
    desc: '开出各类稀有强化券、矛盾结晶与点券代币。',
    statHint: '获得 矛盾 ×10',
    grantMaterials: [{ itemId: 'mat_maodun', count: 10 }],
  },
  {
    id: 'box_supply',
    name: '地下城战斗补给箱',
    tab: 'box',
    rarity: 'blue',
    price: 300,
    icon: './assets/cash/box_supply.webp',
    desc: '内含无色小晶块 ×200 与日常补给药剂。',
    statHint: '获得 无色小晶块 ×200',
    grantMaterials: [{ itemId: 'mat_wuse', count: 200 }],
  },
  {
    id: 'box_gold',
    name: '金砖福袋',
    tab: 'box',
    rarity: 'purple',
    price: 400,
    icon: './assets/cash/box_gold.webp',
    desc: '开启可获得大量游戏金币用于装备强化与附魔。',
    statHint: '金币礼袋',
  },
];

const ADMIN_SUPPLY_AMOUNT = 500_000_000;

const ADMIN_GOODS: CashGoods[] = [
  {
    id: 'admin_all_in_one',
    name: '管理员一键全满补给箱',
    tab: 'admin',
    rarity: 'ss',
    price: 1,
    currency: 'gold',
    tag: '一键全满',
    icon: './assets/cash/box_supply.webp',
    desc: '内部测试专用：仅需 1 金币，一次性发放 5 亿金币、5 亿点券、5 亿炉岩碳、5 亿矛盾、5 亿无色与 999 张保护券。',
    statHint: '金币/点券/炉岩碳/矛盾/无色 各 +5亿 · 保护券 +999',
    grantGold: ADMIN_SUPPLY_AMOUNT,
    grantCera: ADMIN_SUPPLY_AMOUNT,
    grantMaterials: [
      { itemId: 'mat_luyan', count: ADMIN_SUPPLY_AMOUNT },
      { itemId: 'mat_maodun', count: ADMIN_SUPPLY_AMOUNT },
      { itemId: 'mat_wuse', count: ADMIN_SUPPLY_AMOUNT },
      { itemId: 'mat_enhance_guard', count: 999 },
    ],
  },
  {
    id: 'admin_level_70',
    name: '70 级满级升级胶囊',
    tab: 'admin',
    rarity: 'ss',
    price: 1,
    currency: 'gold',
    tag: '直达满级',
    icon: './assets/icons/items/item_elixir.webp',
    desc: '内部测试专用：仅需 1 金币，购买后立即使用，直接将当前角色升至 Lv.70 并解锁全等级装备穿戴。',
    statHint: '立即升至 Lv.70 · 解锁全等级装备',
    setLevel: 70,
  },
  {
    id: 'admin_gold_500m',
    name: '5 亿金币补给箱',
    tab: 'admin',
    rarity: 'pink',
    price: 1,
    currency: 'gold',
    tag: '测试',
    icon: './assets/cash/box_gold.webp',
    desc: '内部测试专用：1 金币兑换 5 亿游戏金币，可用于商店购物、强化、增幅与修理。',
    statHint: '金币 +500,000,000 G',
    grantGold: ADMIN_SUPPLY_AMOUNT,
  },
  {
    id: 'admin_cera_500m',
    name: '5 亿点券充值卡',
    tab: 'admin',
    rarity: 'pink',
    price: 1,
    currency: 'gold',
    tag: '测试',
    icon: './assets/cash/cera_l.webp',
    desc: '内部测试专用：1 金币兑换 5 亿商城点券，畅购全套天空时装、宠物、光环与魔盒。',
    statHint: '点券 +500,000,000',
    grantCera: ADMIN_SUPPLY_AMOUNT,
  },
  {
    id: 'admin_luyan_500m',
    name: '5 亿炉岩碳补给箱',
    tab: 'admin',
    rarity: 'purple',
    price: 1,
    currency: 'gold',
    tag: '测试',
    icon: './assets/icons/items/item_crystal_red.webp',
    desc: '内部测试专用：1 金币获得 5 亿炉岩碳，用于凯丽装备强化测试。',
    statHint: '炉岩碳 +500,000,000',
    grantMaterials: [{ itemId: 'mat_luyan', count: ADMIN_SUPPLY_AMOUNT }],
  },
  {
    id: 'admin_maodun_500m',
    name: '5 亿矛盾的结晶体',
    tab: 'admin',
    rarity: 'purple',
    price: 1,
    currency: 'gold',
    tag: '测试',
    icon: './assets/icons/items/item_crystal_black.webp',
    desc: '内部测试专用：1 金币获得 5 亿矛盾的结晶体，用于克伦特增幅炉与赋红字测试。',
    statHint: '矛盾的结晶体 +500,000,000',
    grantMaterials: [{ itemId: 'mat_maodun', count: ADMIN_SUPPLY_AMOUNT }],
  },
  {
    id: 'admin_wuse_500m',
    name: '5 亿无色小晶块',
    tab: 'admin',
    rarity: 'blue',
    price: 1,
    currency: 'gold',
    tag: '测试',
    icon: './assets/icons/items/item_crystal_white.webp',
    desc: '内部测试专用：1 金币获得 5 亿无色小晶块，用于强化、技能消耗与副本测试。',
    statHint: '无色小晶块 +500,000,000',
    grantMaterials: [{ itemId: 'mat_wuse', count: ADMIN_SUPPLY_AMOUNT }],
  },
  {
    id: 'admin_guard_999',
    name: '装备强化保护券 ×999',
    tab: 'admin',
    rarity: 'pink',
    price: 1,
    currency: 'gold',
    tag: '测试',
    icon: './assets/cash/guard.webp',
    desc: '内部测试专用：1 金币获得 999 张装备强化保护券。',
    statHint: '装备强化保护券 +999',
    grantMaterials: [{ itemId: 'mat_enhance_guard', count: 999 }],
  },
];

export const CASH_CATALOG: readonly CashGoods[] = Object.freeze([
  ...PACK_GOODS,
  ...SET_PIECES,
  ...AVATAR_ETC_GOODS,
  ...WEAPON_COSMETICS,
  ...PETS_GOODS,
  ...AURA_GOODS,
  ...CONSUMABLE_GOODS,
  ...CONTRACT_GOODS,
  ...BOX_GOODS,
  ...ADMIN_GOODS,
]);

export const CASH_TAB_DEFS: readonly { readonly id: CashTab; readonly label: string }[] = Object.freeze([
  { id: 'rec', label: '推荐' },
  { id: 'avatar', label: '时装' },
  { id: 'weapon', label: '武器装扮' },
  { id: 'pet', label: '宠物' },
  { id: 'aura', label: '光环' },
  { id: 'consumable', label: '消耗品' },
  { id: 'contract', label: '契约' },
  { id: 'pack', label: '礼包' },
  { id: 'box', label: '魔盒' },
  { id: 'admin', label: '管理员' },
]);

export interface CashWardrobeState {
  cera: number;
  ownedIds: string[];
  equippedAvatarSet: AvatarSetId | null;
  equippedSlots: Partial<Record<AvatarSlotKey, AvatarSetId>>;
  equippedWeaponCosmetic: string | null;
  equippedPetId: string | null;
  equippedAuraId: string | null;
  selectedOptions: Record<string, string>;
}

export const INITIAL_CERA = 50_000;

export function createInitialWardrobeState(): CashWardrobeState {
  return {
    cera: INITIAL_CERA,
    ownedIds: [],
    equippedAvatarSet: null,
    equippedSlots: {},
    equippedWeaponCosmetic: null,
    equippedPetId: null,
    equippedAuraId: null,
    selectedOptions: {},
  };
}

export function findCashGoods(id: string): CashGoods | undefined {
  return CASH_CATALOG.find((item) => item.id === id);
}

export function isEquipableCashGoods(item: CashGoods): boolean {
  return !!(item.wholeSet || item.avatarSlot || item.weaponCosmetic || item.petId || item.auraId || item.bundleSet);
}

export function isCashItemEquipped(state: CashWardrobeState, item: CashGoods): boolean {
  if (item.bundleSet) return state.equippedAvatarSet === item.bundleSet;
  if (item.wholeSet) return state.equippedAvatarSet === item.wholeSet;
  if (item.avatarSlot && item.avatarSet) return state.equippedSlots[item.avatarSlot] === item.avatarSet;
  if (item.weaponCosmetic) return state.equippedWeaponCosmetic === item.weaponCosmetic;
  if (item.petId) return state.equippedPetId === item.petId;
  if (item.auraId) return state.equippedAuraId === item.auraId;
  return false;
}

export function dominantAvatarSet(slots: Partial<Record<AvatarSlotKey, AvatarSetId>>): AvatarSetId | null {
  const counts = new Map<AvatarSetId, number>();
  const bodyOrder: readonly AvatarSlotKey[] = ['top', 'bottom', 'shoes', 'chest', 'belt', 'hat', 'hair', 'face'];
  for (const key of bodyOrder) {
    const setId = slots[key];
    if (!setId) continue;
    const weight = key === 'top' ? 3 : key === 'bottom' ? 2 : 1;
    counts.set(setId, (counts.get(setId) ?? 0) + weight);
  }
  let best: AvatarSetId | null = null;
  let bestScore = 0;
  for (const [id, score] of counts) {
    if (score > bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

export function unequipAvatarSlot(state: CashWardrobeState, slot: AvatarSlotKey): string {
  delete state.equippedSlots[slot];
  state.equippedAvatarSet = dominantAvatarSet(state.equippedSlots);
  return `已卸下「${AVATAR_SLOT_LABELS[slot]}」装扮`;
}

export function unequipCashCosmetic(
  state: CashWardrobeState,
  kind: 'weapon' | 'pet' | 'aura' | 'avatar' | 'all',
): string {
  if (kind === 'weapon' || kind === 'all') state.equippedWeaponCosmetic = null;
  if (kind === 'pet' || kind === 'all') state.equippedPetId = null;
  if (kind === 'aura' || kind === 'all') state.equippedAuraId = null;
  if (kind === 'avatar' || kind === 'all') {
    state.equippedSlots = {};
    state.equippedAvatarSet = null;
  }
  const labels = { weapon: '武器装扮', pet: '宠物', aura: '光环', avatar: '全部时装', all: '全部装扮与随行' } as const;
  return `已卸下${labels[kind]}`;
}

export function equipCashGoods(state: CashWardrobeState, item: CashGoods, option?: string): string {
  if (option) state.selectedOptions[item.id] = option;
  if (item.bundleSet) {
    state.equippedAvatarSet = item.bundleSet;
    for (const slot of Object.keys(AVATAR_SLOT_LABELS) as AvatarSlotKey[]) {
      state.equippedSlots[slot] = item.bundleSet;
    }
    if (item.bundlePetId) state.equippedPetId = item.bundlePetId;
    if (item.bundleAuraId) state.equippedAuraId = item.bundleAuraId;
    if (item.bundleWeapon) state.equippedWeaponCosmetic = item.bundleWeapon;
    return `已穿戴「${item.name}」全套外观`;
  }
  if (item.wholeSet) {
    state.equippedAvatarSet = item.wholeSet;
    for (const slot of Object.keys(AVATAR_SLOT_LABELS) as AvatarSlotKey[]) {
      state.equippedSlots[slot] = item.wholeSet;
    }
    return `已穿戴「${item.name}」`;
  }
  if (item.avatarSlot && item.avatarSet) {
    state.equippedSlots[item.avatarSlot] = item.avatarSet;
    state.equippedAvatarSet = dominantAvatarSet(state.equippedSlots);
    return `已穿戴「${item.name}」`;
  }
  if (item.weaponCosmetic) {
    state.equippedWeaponCosmetic = item.weaponCosmetic;
    return `已装备武器装扮「${item.weaponCosmetic}」`;
  }
  if (item.petId) {
    state.equippedPetId = item.petId;
    return `已携带宠物「${item.name}」`;
  }
  if (item.auraId) {
    state.equippedAuraId = item.auraId;
    return `已佩戴光环「${item.name}」`;
  }
  return `已获得「${item.name}」`;
}

export interface BuyCashGoodsOptions {
  readonly option?: string;
  readonly gold?: number;
  readonly onSpendGold?: (amount: number) => boolean;
  readonly onGrantGold?: (amount: number) => void;
  readonly onGrantMaterial?: (itemId: string, count: number) => void;
  readonly onSetLevel?: (level: number) => void;
}

export function buyCashGoods(
  state: CashWardrobeState,
  goodsId: string,
  options: BuyCashGoodsOptions = {},
): { ok: boolean; message: string } {
  const item = findCashGoods(goodsId);
  if (!item) return { ok: false, message: '商品不存在' };
  const isPermanent = isEquipableCashGoods(item) && !item.bundleSet;
  if (isPermanent && state.ownedIds.includes(item.id)) {
    const msg = equipCashGoods(state, item, options.option);
    return { ok: true, message: `已拥有，${msg}` };
  }

  if (item.currency === 'gold') {
    const heldGold = options.gold ?? 0;
    if (options.onSpendGold) {
      if (!options.onSpendGold(item.price)) {
        return { ok: false, message: `金币不足（需要 ${item.price.toLocaleString('zh-CN')} G，持有 ${heldGold.toLocaleString('zh-CN')} G）` };
      }
    } else if (heldGold < item.price) {
      return { ok: false, message: `金币不足（需要 ${item.price.toLocaleString('zh-CN')} G，持有 ${heldGold.toLocaleString('zh-CN')} G）` };
    }
  } else {
    if (state.cera < item.price) {
      return { ok: false, message: `点券不足（需要 ${item.price.toLocaleString('zh-CN')}，持有 ${state.cera.toLocaleString('zh-CN')}）` };
    }
    state.cera -= item.price;
  }

  if (item.grantGold && options.onGrantGold) {
    options.onGrantGold(item.grantGold);
  }
  if (item.grantCera) {
    state.cera += item.grantCera;
  }
  if (item.grantMaterials && options.onGrantMaterial) {
    for (const grant of item.grantMaterials) {
      options.onGrantMaterial(grant.itemId, grant.count);
    }
  }
  if (item.setLevel && options.onSetLevel) {
    options.onSetLevel(item.setLevel);
    return { ok: true, message: `购买成功！已使用「${item.name}」，角色已升至 Lv.${item.setLevel}` };
  }

  if (isEquipableCashGoods(item)) {
    if (!state.ownedIds.includes(item.id)) state.ownedIds.push(item.id);
    const setToOwn = item.wholeSet ?? item.bundleSet;
    if (setToOwn) {
      if (!state.ownedIds.includes(`set_${setToOwn}`)) state.ownedIds.push(`set_${setToOwn}`);
      for (const slot of Object.keys(AVATAR_SLOT_LABELS) as AvatarSlotKey[]) {
        const pieceId = `av_${slot}_${setToOwn}`;
        if (!state.ownedIds.includes(pieceId)) state.ownedIds.push(pieceId);
      }
    }
    if (item.bundlePetId && !state.ownedIds.includes(`pet_${item.bundlePetId}`)) state.ownedIds.push(`pet_${item.bundlePetId}`);
    if (item.bundleAuraId && !state.ownedIds.includes(`aura_${item.bundleAuraId}`)) state.ownedIds.push(`aura_${item.bundleAuraId}`);
    const equipMsg = equipCashGoods(state, item, options.option);
    return { ok: true, message: `购买成功！${equipMsg}` };
  }

  return { ok: true, message: `购买成功！已获得 ${item.name}` };
}
