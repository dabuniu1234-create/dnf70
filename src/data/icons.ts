/**
 * 图标资源映射表（搬运自 dawnbreak/art/final/icon，纯 TS 数据，不碰 DOM/Phaser）。
 *
 * - 全部路径使用 `./assets/icons/...`（兼容 Vite `base: './'`）；
 * - 技能图标按技能 id（自动剥离 `@weapon` 与 `_kb` 后缀）映射到 `wm_*` / `bz_*` / `as_*`；
 * - 装备 / 材料 / 消耗品图标按 id、部位（slot）、武器类型、防具材质映射到 `item_*.webp`。
 */

import { ARMOR_TYPE_KEY, SLOT_FAMILY, type ArmorType, type EquipSlot, type SlotFamily, type WeaponType } from '../sim/equipment/types';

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
  // —— 剑魂（wm_*）——
  sm_basic_1: 'wm_saber.webp',
  sm_basic_2: 'wm_saber.webp',
  sm_basic_3: 'wm_saber.webp',
  sm_basic_4: 'wm_saber.webp',
  sm_uppercut: 'wm_arcana.webp',
  sm_wave: 'as_burst.webp',
  sm_ghostslash: 'as_evil.webp',
  sm_silver: 'wm_kuubatto.webp',
  sm_triple: 'wm_shunzan.webp',
  sm_badao: 'wm_hakuu.webp',
  sm_dabadao: 'wm_hakuu.webp',
  sm_menglong: 'wm_dragonrush.webp',
  sm_jianwu: 'wm_shinken.webp',
  sm_pojun: 'wm_dragonrush.webp',
  sm_zhanlong: 'wm_zantetsu.webp',
  sm_baofeng: 'wm_awaken2.webp',
  sm_liuxing: 'wm_meteor.webp',
  sm_wanjian: 'wm_awaken3.webp',
  sm_pokong: 'wm_edge.webp',
  sm_shenkong: 'wm_mukei.webp',
  sm_poji: 'wm_reverse.webp',
  sm_kazan: 'bz_memory.webp',
  sm_block: 'wm_autoguard.webp',
  sm_autoblock: 'wm_autoguard.webp',
  sm_backstep: 'wm_reverse.webp',
  sm_backstep_slash: 'wm_kuubatto.webp',
  sm_mastery: 'wm_mind.webp',
  sm_zhantie: 'wm_formless.webp',
  sm_quickhand: 'wm_swap.webp',
  sm_shenying: 'wm_swap2.webp',
  sm_jixian: 'wm_awaken2.webp',
  sm_aircombo: 'wm_saber.webp',

  // —— 狂战士（bz_*）——
  bz_basic_1: 'bz_scratch.webp',
  bz_basic_2: 'bz_scratch.webp',
  bz_basic_3: 'bz_scratch.webp',
  bz_basic_4: 'bz_scratch.webp',
  bz_bengshan: 'bz_crusher.webp',
  bz_shizijian: 'bz_scratch.webp',
  bz_xuezhi_kuangbao: 'bz_madness.webp',
  bz_siwang_kangju: 'bz_defy.webp',
  bz_shihun_zhishou: 'bz_snatch.webp',
  bz_baozou: 'bz_enrage.webp',
  bz_shixue: 'bz_thirst.webp',
  bz_nuqi: 'bz_boom.webp',
  bz_daxi: 'bz_whirl.webp',
  bz_xuejian: 'bz_fatal.webp',
  bz_dabeng: 'bz_twister.webp',
  bz_moyu_xuesha: 'bz_awaken.webp',
  bz_miehun_zhishou: 'bz_surge.webp',
  bz_xueqi_baofa: 'bz_rampant.webp',
  bz_yuxue_zhinu: 'bz_awaken2.webp',
  bz_mosha_xueyun: 'bz_incarnate.webp',
  bz_xuemo_shitian: 'bz_awaken3.webp',
  bz_xueqi_wangsheng: 'bz_vigor.webp',
  bz_xueqi_huanxing: 'bz_limit.webp',
  bz_xianxue_zhiyi: 'bz_memory.webp',
  bz_jixue_zhili: 'bz_thirst.webp',
  bz_zhongjia: 'bz_vigor.webp',
  bz_juxue_jingtong: 'bz_madness.webp',

  // —— 阿修罗（as_*）——
  as_basic_1: 'as_indra.webp',
  as_basic_2: 'as_indra.webp',
  as_basic_3: 'as_indra.webp',
  as_wave: 'as_wing.webp',
  as_orb: 'as_orb.webp',
  as_evil: 'as_evil.webp',
  as_evil_c: 'as_evil_c.webp',
  as_burst: 'as_burst.webp',
  as_ice: 'as_ice.webp',
  as_fire: 'as_fire.webp',
  as_mark: 'as_mark.webp',
  as_musou: 'as_musou.webp',
  as_array: 'as_array.webp',
  as_fudo: 'as_fudo.webp',
  as_ice2: 'as_ice2.webp',
  as_fire2: 'as_fire2.webp',
  as_thunder: 'as_thunder.webp',
  as_awaken: 'as_awaken.webp',
  as_awaken2: 'as_awaken2.webp',
  as_awaken3: 'as_awaken3.webp',
  as_sense: 'as_sense.webp',
  as_will: 'as_will.webp',
  as_mind: 'as_mind.webp',
  as_eye: 'as_eye.webp',

  // —— 创角基础职业展示 & 基础职业战斗技能 ——
  base_sword_atk: 'w_sword.webp',
  base_sword_upslash: 'upslash.webp',
  base_sword_guard: 'guard.webp',
  base_sword_ghost: 'ghost.webp',
  base_sword_silver: 'silver.webp',
  sw_basic_1: 'w_sword.webp',
  sw_basic_2: 'w_sword.webp',
  sw_basic_3: 'w_sword.webp',
  sw_upslash: 'upslash.webp',
  sw_guard: 'guard.webp',
  sw_ghost: 'ghost.webp',
  sw_silver: 'silver.webp',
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
  if (clean.startsWith('bz_')) return SKILL_ICON_BASE + 'bz_scratch.webp';
  if (clean.startsWith('as_')) return SKILL_ICON_BASE + 'as_indra.webp';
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

const EPIC_TOP_ICONS = ['item_ep_top_borodin.webp', 'item_ep_top_earthsoul.webp', 'item_ep_top_gurad.webp', 'item_ep_top_hes.webp'] as const;
const EPIC_BELT_ICONS = ['item_ep_belt_bandit.webp', 'item_ep_belt_earthsoul.webp', 'item_ep_belt_gurad.webp', 'item_ep_belt_monica.webp'] as const;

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
    if ((item.rarity === 'ss' || item.rarity === 'brave') && family === 'top') {
      const idx = Math.abs((item.id ?? '').length) % EPIC_TOP_ICONS.length;
      return ITEM_ICON_BASE + EPIC_TOP_ICONS[idx]!;
    }
    if ((item.rarity === 'ss' || item.rarity === 'brave') && family === 'belt') {
      const idx = Math.abs((item.id ?? '').length) % EPIC_BELT_ICONS.length;
      return ITEM_ICON_BASE + EPIC_BELT_ICONS[idx]!;
    }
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
