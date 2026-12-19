/**
 * 图标资源映射表（搬运自 dawnbreak/art/final/icon，纯 TS 数据，不碰 DOM/Phaser）。
 *
 * - 全部路径使用 `./assets/icons/...`（兼容 Vite `base: './'`）；
 * - 技能图标按技能 id（自动剥离 `@weapon` 与 `_kb` 后缀）映射到 `wm_*` / `bz_*` / `as_*`；
 * - 装备 / 材料 / 消耗品图标按 id、部位（slot）、武器类型、防具材质映射到 `item_*.webp`。
 */

import { ARMOR_TYPE_KEY, SLOT_FAMILY, type ArmorType, type EquipSlot, type SlotFamily, type WeaponType } from '../sim/equipment/types';

import equipmentFrames from './equipment-icon-ids.json';

export const EQUIPMENT_ART_BASE = './assets/icons/equipment/';
const frames = new Map(equipmentFrames.map((id, i) => [id, i]));
export function equipmentFrame(id?: string) {
  return id ? frames.get(id) : undefined;
}

const SKILL_ICON_BASE = './assets/icons/skills/';
const ITEM_ICON_BASE = './assets/icons/items/';
const CLASS_ICON_BASE = './assets/icons/classes/';

const CLASS_ICON_FILES: Readonly<Record<string, string>> = Object.freeze({
  sword: 'sword.webp',
  gun: 'gun.webp',
  mage: 'mage.webp',
  fighter: 'fighter.webp',
  priest: 'priest.webp',
});

export function professionIconFor(professionId: string): string {
  const file = CLASS_ICON_FILES[professionId] ?? 'sword.webp';
  return CLASS_ICON_BASE + file;
}

const SKILL_ICON_FILES: Readonly<Record<string, string>> = Object.freeze({
  // —— 剑魂专有 & 鬼剑士通用（端游原版图标：dnf_*.webp）——
  sm_basic_1: 'dnf_sm_ligui.webp',
  sm_basic_2: 'dnf_sm_ligui.webp',
  sm_basic_3: 'dnf_sm_ligui.webp',
  sm_basic_4: 'dnf_sm_ligui.webp',
  sm_uppercut: 'dnf_slayer_uppercut.webp',
  sm_wave: 'dnf_slayer_wave.webp',
  sm_ghostslash: 'dnf_slayer_ghost.webp',
  sm_silver: 'dnf_slayer_silver.webp',
  sm_triple: 'dnf_slayer_triple.webp',
  sm_badao: 'dnf_sm_badao.webp',
  sm_dabadao: 'dnf_sm_dabadao.webp',
  sm_menglong: 'dnf_sm_menglong.webp',
  sm_jianwu: 'dnf_sm_jianwu.webp',
  sm_pojun: 'dnf_sm_pojun.webp',
  sm_zhanlong: 'dnf_sm_zhanlong.webp',
  sm_baofeng: 'dnf_sm_baofeng.webp',
  sm_liuxing: 'dnf_sm_liuxing.webp',
  sm_shunzhan: 'dnf_sm_shunzhan.webp',
  sm_wanjian: 'dnf_sm_wanjian.webp',
  sm_wanjian_aura: 'dnf_sm_wanjian.webp',
  sm_pokong: 'dnf_sm_shenkong.webp',
  sm_shenkong: 'dnf_sm_shenkong.webp',
  sm_poji: 'dnf_sm_poji.webp',
  sm_kazan: 'dnf_slayer_kazan.webp',
  sm_block: 'dnf_slayer_guard.webp',
  sm_autoblock: 'dnf_sm_autoblock.webp',
  sm_backstep: 'dnf_slayer_backstep.webp',
  sm_backstep_slash: 'dnf_sm_backstep_slash.webp',
  sm_mastery: 'dnf_sm_mastery.webp',
  sm_zhantie: 'dnf_sm_zhantie.webp',
  sm_quickhand: 'dnf_sm_quickhand.webp',
  sm_shenying: 'dnf_sm_shenying.webp',
  sm_jixian: 'dnf_sm_jixian.webp',
  sm_aircombo: 'dnf_slayer_aircombo.webp',
  sm_physcrit: 'dnf_common_physcrit.webp',
  sm_crouch: 'dnf_common_crouch.webp',

  // —— 狂战士（端游原版技能图标：bz_dnf_*.png）——
  bz_basic_1: 'bz_dnf_basic.png',
  bz_basic_2: 'bz_dnf_basic.png',
  bz_basic_3: 'bz_dnf_basic.png',
  bz_basic_4: 'bz_dnf_basic.png',
  bz_uppercut: 'bz_dnf_uppercut.png',
  bz_triple: 'bz_dnf_triple.png',
  bz_silver: 'bz_dnf_silver.png',
  bz_backstep: 'bz_dnf_backstep.png',
  bz_block: 'bz_dnf_block.png',
  bz_bengshan: 'bz_dnf_bengshan.png',
  bz_shizijian: 'bz_dnf_shizijian.png',
  bz_xuezhi_kuangbao: 'bz_dnf_xuezhi_kuangbao.png',
  bz_siwang_kangju: 'bz_dnf_siwang_kangju.png',
  bz_shihun_zhishou: 'bz_dnf_shihun_zhishou.png',
  bz_baozou: 'bz_dnf_baozou.png',
  bz_shixue: 'bz_dnf_shixue.png',
  bz_nuqi: 'bz_dnf_nuqi.png',
  bz_daxi: 'bz_dnf_daxi.png',
  bz_xuejian: 'bz_dnf_xuejian.png',
  bz_dabeng: 'bz_dnf_dabeng.png',
  bz_moyu_xuesha: 'bz_dnf_moyu_xuesha.png',
  bz_miehun_zhishou: 'bz_dnf_miehun_zhishou.png',
  bz_xueqi_baofa: 'bz_dnf_xueqi_baofa.png',
  bz_yuxue_zhinu: 'bz_dnf_yuxue_zhinu.png',
  bz_mosha_xueyun: 'bz_dnf_mosha_xueyun.png',
  bz_xuemo_shitian: 'bz_dnf_xuemo_shitian.png',
  bz_xueqi_wangsheng: 'bz_dnf_xueqi_wangsheng.png',
  bz_xueqi_huanxing: 'bz_dnf_xueqi_huanxing.png',
  bz_xianxue_zhiyi: 'bz_dnf_xianxue_zhiyi.png',
  bz_jixue_zhili: 'bz_dnf_jixue_zhili.png',
  bz_zhongjia: 'bz_dnf_zhongjia.png',
  bz_juxue_jingtong: 'bz_dnf_juxue_jingtong.png',
  bz_physcrit: 'bz_dnf_physcrit.png',
  bz_crouch: 'bz_dnf_crouch.png',

  // —— 阿修罗（端游原版技能图标：as_dnf_*.png，统一拼音 ID + 兼容旧别名）——
  as_basic_1: 'as_dnf_basic.png',
  as_basic_2: 'as_dnf_basic.png',
  as_basic_3: 'as_dnf_basic.png',
  as_backstep: 'as_dnf_backstep.png',
  as_triple: 'as_dnf_triple.png',
  as_kazan: 'as_dnf_kazan.png',
  as_dilie: 'as_dnf_dilie.png',
  as_dilie_eye: 'as_dnf_dilie.png',
  as_guiyin: 'as_dnf_guiyin.png',
  as_xieguang: 'as_dnf_xieguang_base.png',
  as_xiuluo_xieguang: 'as_dnf_xieguang.png',
  as_bodong_baofa: 'as_dnf_bodong_baofa.png',
  as_bingren: 'as_dnf_bingren.png',
  as_bingren_eye: 'as_dnf_bingren.png',
  as_baoyan: 'as_dnf_baoyan.png',
  as_baoyan_eye: 'as_dnf_baoyan.png',
  as_bodong_keyin: 'as_dnf_bodong_keyin.png',
  as_wushuang: 'as_dnf_wushuang.png',
  as_xieguang_bodong: 'as_dnf_xieguang_bodong.png',
  as_budong: 'as_dnf_budong.png',
  as_jibing: 'as_dnf_jibing.png',
  as_jiyan: 'as_dnf_jiyan.png',
  as_tianlei_bodong: 'as_dnf_tianlei_bodong.png',
  as_tianlei_jiangmo: 'as_dnf_tianlei_jiangmo.png',
  as_antian: 'as_dnf_antian.png',
  as_leishen_jiangshi: 'as_dnf_leishen_jiangshi.png',
  as_juedui_ganzhi: 'as_dnf_hostility.png',
  as_cuozhe: 'as_dnf_cuozhe.png',
  as_shayi: 'as_dnf_shayi.png',
  as_xinyan: 'as_dnf_xinyan.png',
  as_leishen_zhixi: 'as_dnf_leishen_zhixi.png',
  as_banjia: 'as_dnf_banjia.png',
  // 兼容旧英文别名
  as_wave: 'as_dnf_dilie.png',
  as_orb: 'as_dnf_guiyin.png',
  as_evil: 'as_dnf_xieguang_base.png',
  as_evil_c: 'as_dnf_xieguang.png',
  as_burst: 'as_dnf_bodong_baofa.png',
  as_ice: 'as_dnf_bingren.png',
  as_fire: 'as_dnf_baoyan.png',
  as_mark: 'as_dnf_bodong_keyin.png',
  as_musou: 'as_dnf_wushuang.png',
  as_array: 'as_dnf_xieguang_bodong.png',
  as_fudo: 'as_dnf_budong.png',
  as_ice2: 'as_dnf_jibing.png',
  as_fire2: 'as_dnf_jiyan.png',
  as_thunder: 'as_dnf_tianlei_bodong.png',
  as_awaken: 'as_dnf_antian.png',
  as_awaken2: 'as_dnf_tianlei_jiangmo.png',
  as_awaken3: 'as_dnf_leishen_jiangshi.png',
  as_sense: 'as_dnf_hostility.png',
  as_will: 'as_dnf_cuozhe.png',
  as_mind: 'as_dnf_shayi.png',
  as_eye: 'as_dnf_xinyan.png',

  // —— 创角基础职业展示 & 基础职业战斗技能（鬼剑士通用采用端游原版图标） ——
  base_sword_atk: 'dnf_slayer_basic.webp',
  base_sword_upslash: 'dnf_slayer_uppercut.webp',
  base_sword_guard: 'dnf_slayer_guard.webp',
  base_sword_ghost: 'dnf_slayer_ghost.webp',
  base_sword_silver: 'dnf_slayer_silver.webp',
  sw_basic_1: 'dnf_slayer_basic.webp',
  sw_basic_2: 'dnf_slayer_basic.webp',
  sw_basic_3: 'dnf_slayer_basic.webp',
  sw_upslash: 'dnf_slayer_uppercut.webp',
  sw_guard: 'dnf_slayer_guard.webp',
  sw_ghost: 'dnf_slayer_ghost.webp',
  sw_silver: 'dnf_slayer_silver.webp',
  base_gun_knee: 'g_knee.webp',
  base_gun_launch: 'g_launch.webp',
  base_gun_stomp: 'g_stomp.webp',
  base_gun_flash: 'g_flash.webp',
  base_gun_spin: 'g_spin.webp',
  gn_basic_1: 'w_gun.webp',
  gn_basic_2: 'w_gun.webp',
  gn_basic_3: 'w_gun.webp',
  gn_basic_4: 'w_gun.webp',
  gn_knee: 'g_knee.webp',
  gn_launch: 'g_launch.webp',
  gn_stomp: 'g_stomp.webp',
  gn_flash: 'g_flash.webp',
  gn_spin: 'g_spin.webp',
  base_mage_atk: 'w_mage.webp',
  base_mage_orb: 'mg_orb.webp',
  base_mage_sky: 'mg_sky.webp',
  base_mage_shield: 'mg_shield.webp',
  base_mage_phase: 'mg_phase.webp',
  mg_basic_1: 'w_mage.webp',
  mg_basic_2: 'w_mage.webp',
  mg_basic_3: 'w_mage.webp',
  mg_orb: 'mg_orb.webp',
  mg_sky: 'mg_sky.webp',
  mg_shield: 'mg_shield.webp',
  mg_phase: 'mg_phase.webp',
  base_fighter_atk: 'w_fighter.webp',
  base_fighter_highkick: 'f_highkick.webp',
  base_fighter_hammer: 'f_hammer.webp',
  base_fighter_lowkick: 'f_lowkick.webp',
  base_fighter_flash: 'f_flash.webp',
  fg_basic_1: 'w_fighter.webp',
  fg_basic_2: 'w_fighter.webp',
  fg_basic_3: 'w_fighter.webp',
  fg_basic_4: 'w_fighter.webp',
  fg_highkick: 'f_highkick.webp',
  fg_hammer: 'f_hammer.webp',
  fg_lowkick: 'f_lowkick.webp',
  fg_flash: 'f_flash.webp',
  base_priest_atk: 'p_crest.webp',
  base_priest_launcher: 'p_launcher.webp',
  base_priest_smasher: 'p_smasher.webp',
  base_priest_lucky: 'p_lucky.webp',
  base_priest_slowheal: 'p_slowheal.webp',
  pr_basic_1: 'p_crest.webp',
  pr_basic_2: 'p_crest.webp',
  pr_basic_3: 'p_crest.webp',
  pr_basic_4: 'p_crest.webp',
  pr_launcher: 'p_launcher.webp',
  pr_smasher: 'p_smasher.webp',
  pr_lucky: 'p_lucky.webp',
  pr_slowheal: 'p_slowheal.webp',
});

function normalizeSkillId(skillId: string): string {
  const at = skillId.indexOf('@');
  const noWeapon = at >= 0 ? skillId.slice(0, at) : skillId;
  return noWeapon.endsWith('_kb') ? noWeapon.slice(0, -3) : noWeapon;
}

export function skillIconFor(skillId: string, _skillType?: string): string {
  const clean = normalizeSkillId(skillId);
  const direct = SKILL_ICON_FILES[clean];
  if (direct) return SKILL_ICON_BASE + direct;
  if (clean.startsWith('bz_')) return SKILL_ICON_BASE + 'bz_dnf_basic.png';
  if (clean.startsWith('as_')) return SKILL_ICON_BASE + 'as_dnf_basic.png';
  return SKILL_ICON_BASE + 'wm_saber.webp';
}

const WEAPON_TYPE_ICON: Readonly<Record<WeaponType, string>> = Object.freeze({
  // 鬼剑士
  光剑: 'item_w_lightsaber.webp',
  太刀: 'item_w_katana.webp',
  巨剑: 'item_w_greatsword.webp',
  短剑: 'item_w_shortsword.webp',
  钝器: 'item_w_club.webp',
  // 神枪手
  左轮枪: 'item_w_revolver.webp',
  手炮: 'item_w_hand_cannon.webp',
  自动手枪: 'item_w_automatic_pistol.webp',
  步枪: 'item_w_rifle.webp',
  手弩: 'item_w_hand_crossbow.webp',
  // 魔法师
  法杖: 'item_w_staff.webp',
  魔杖: 'item_w_wand.webp',
  矛: 'item_w_spear.webp',
  棍棒: 'item_w_rod.webp',
  扫把: 'item_w_broom.webp',
  // 格斗家
  手套: 'item_w_glove.webp',
  臂铠: 'item_w_gauntlet.webp',
  爪: 'item_w_claw.webp',
  拳套: 'item_w_boxing_glove.webp',
  东方棍: 'item_w_tonfa.webp',
  // 圣职者
  十字架: 'item_w_cross.webp',
  念珠: 'item_w_rosary.webp',
  图腾: 'item_w_totem.webp',
  战斧: 'item_w_battle_axe.webp',
  镰刀: 'item_w_scythe.webp',
});

const SLOT_ARMOR_SUFFIX: Readonly<Partial<Record<SlotFamily, string>>> = Object.freeze({
  shoulder: 'head',
  top: 'top',
  bottom: 'bottom',
  belt: 'belt',
  shoes: 'shoes',
});

const MATERIAL_ICON_FILES: Readonly<Record<string, string>> = Object.freeze({
  mat_wuse: 'item_crystal_white.webp',
  mat_luyan: 'item_crystal_red.webp',
  mat_maodun: 'item_crystal_black.webp',
  mat_enhance_guard: 'item_guard.webp',
  gold: 'item_coin.webp',
  hp_potion: 'item_hp_l.webp',
  mp_potion: 'item_mp_l.webp',
  elixir: 'item_elixir.webp',
  abyss_ticket: 'item_abyss_ticket.webp',
  amp_book: 'item_amp_book.webp',
});

export const POTION_ICONS = Object.freeze({
  hp: `${ITEM_ICON_BASE}item_hp_l.webp`,
  mp: `${ITEM_ICON_BASE}item_mp_l.webp`,
  elixir: `${ITEM_ICON_BASE}item_elixir.webp`,
  gold: `${ITEM_ICON_BASE}item_coin.webp`,
});

export interface ItemIconQuery {
  readonly id?: string;
  readonly category?: 'equipment' | 'material';
  readonly slot?: EquipSlot | SlotFamily;
  readonly weaponType?: WeaponType;
  readonly armorType?: ArmorType;
  readonly rarity?: string;
}

export function materialIconFor(id: string): string {
  if (id === 'mat_enhance_luck') return './assets/cash/synth_gold.webp';
  const file = MATERIAL_ICON_FILES[id];
  if (file) return ITEM_ICON_BASE + file;
  if (id.startsWith('ench_')) {
    const icon = id.startsWith('ench_weapon_') ? 1 : id.startsWith('ench_acc_') ? 3 : id.startsWith('ench_support_') ? 4 : 2;
    return ITEM_ICON_BASE + 'item_card' + icon + '.webp';
  }
  if (id.includes('card')) return ITEM_ICON_BASE + 'item_card1.webp';
  return ITEM_ICON_BASE + 'item_crystal.webp';
}

export function itemIconFor(item: ItemIconQuery): string {
  if (equipmentFrame(item.id) !== undefined) return EQUIPMENT_ART_BASE + item.id + '.webp';
  if (item.id?.startsWith('badge_')) return ITEM_ICON_BASE + item.id + '.svg';
  if (item.category === 'material' || (!item.slot && item.id)) {
    if (item.id && MATERIAL_ICON_FILES[item.id]) return materialIconFor(item.id);
    if (item.category === 'material') return materialIconFor(item.id ?? '');
  }
  const family: SlotFamily | undefined = item.slot
    ? item.slot in SLOT_FAMILY
      ? SLOT_FAMILY[item.slot as EquipSlot]
      : (item.slot as SlotFamily)
    : undefined;

  if (family === 'weapon') {
    const file = (item.weaponType && WEAPON_TYPE_ICON[item.weaponType]) || 'item_w_lightsaber.webp';
    return ITEM_ICON_BASE + file;
  }

  const armorPart = family ? SLOT_ARMOR_SUFFIX[family] : undefined;
  if (armorPart) {
    const matKey = (item.armorType && ARMOR_TYPE_KEY[item.armorType]) || 'light';
    return `${ITEM_ICON_BASE}item_a_${matKey}_${armorPart}.webp`;
  }

  if (family === 'necklace') return ITEM_ICON_BASE + (item.rarity === 'pink' || item.rarity === 'ss' ? 'item_neck2.webp' : 'item_neck.webp');
  if (family === 'bracelet') return ITEM_ICON_BASE + (item.rarity === 'pink' || item.rarity === 'ss' ? 'item_bracelet2.webp' : 'item_bracelet.webp');
  if (family === 'ring') return ITEM_ICON_BASE + (item.rarity === 'pink' || item.rarity === 'ss' ? 'item_ring2.webp' : 'item_ring.webp');
  if (family === 'support') return ITEM_ICON_BASE + 'item_amp_book.webp';
  if (family === 'stone') return ITEM_ICON_BASE + 'item_crystal_blue.webp';
  if (family === 'title') return ITEM_ICON_BASE + 'item_card2.webp';
  return ITEM_ICON_BASE + 'item_crystal.webp';
}
