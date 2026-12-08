/**
 * 异界套（勇者）· 数据表（docs/design/70/equipment.md §2 剑魂 / §3 狂战士 / §4 阿修罗 / §8 散件）。
 *
 * 3/6/9 全文取自 52pk 2014「大转移异界套改版属性一览」等（S05–S10、S38/S39），属改版后数据，70 版本末期可能略有差异（置信度「中」）。
 * 本文件只做两件事：把每条效果翻译成 SetEffect（数值被动 / 技能修改 / 技能等级 / 特效记录），并生成 9 个部位的勇者散件模板。
 * - 「攻击 +X%」→ skill.damagePct（同一技能的多个来源乘算，formulas §2.3）；「CD −X%」→ cooldownPct；「CD −Ns」→ cooldownFixedSec；
 * - 「多段 / 次数 +N」→ hitsAdd；「范围 +X%」→ rangePct；「Lv +N」→ skillLevel；「双刀下 …」→ requiresBuff；
 * - 无色消耗、Buff 数值改动、形态改动等无法用 StatLayer / SkillModifiers 表达的 → special（只记录文字）。
 * 技能 id：剑魂 / 狂战士用现有注册表 id；阿修罗按 asura.md §2 的 id（as_*），技能成员实现后自动生效。
 * 2026-12-08 剑魂重构：流心系列已删除，原本引用流心的两条（Mr.根之源 9 件 CD −20%、苍鹰之眸 3 件 CD/攻击 +10%）
 * 改为引用仍存在的拔刀斩 / 幻影剑舞，3/6/9 件套条目数量不变。
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）。
 */

import type { ItemDef, SetDef, SetEffect, SkillModSpec, SlotFamily } from '../../sim/equipment/types';
import type { StatLayer } from '../../sim/stats/types';

const SRC = 'equipment.md §2–§4（S05–S10 / S38 / S39，中）';

// ———————————————— 效果构造器 ————————————————
const atk = (skillId: string, damagePct: number, requiresBuff?: string): SetEffect => ({ kind: 'skill', skillId, mod: { damagePct, requiresBuff } });
const cd = (skillId: string, cooldownPct: number): SetEffect => ({ kind: 'skill', skillId, mod: { cooldownPct: -Math.abs(cooldownPct) } });
const cdS = (skillId: string, cooldownFixedSec: number): SetEffect => ({ kind: 'skill', skillId, mod: { cooldownFixedSec } });
const mp = (skillId: string, mpPct: number): SetEffect => ({ kind: 'skill', skillId, mod: { mpPct: -Math.abs(mpPct) } });
const hits = (skillId: string, hitsAdd: number): SetEffect => ({ kind: 'skill', skillId, mod: { hitsAdd } });
const range = (skillId: string, rangePct: number): SetEffect => ({ kind: 'skill', skillId, mod: { rangePct } });
const lv = (skillId: string, add: number): SetEffect => ({ kind: 'skillLevel', skillId, add });
const stat = (layer: StatLayer): SetEffect => ({ kind: 'stat', layer });
const sp = (id: string, text: string): SetEffect => ({ kind: 'special', id, text });
const each = (skillIds: readonly string[], make: (id: string) => SetEffect): SetEffect[] => skillIds.map(make);

/** 剑魂里·鬼剑术（普攻链）各段 */
const SM_BASIC = ['sm_basic_1', 'sm_basic_2', 'sm_basic_3', 'sm_basic_4'] as const;

export const OTHERVERSE_SLOTS: readonly SlotFamily[] = ['top', 'shoulder', 'bottom', 'shoes', 'belt', 'necklace', 'bracelet', 'ring', 'support'];

export const OTHERVERSE_SETS: readonly SetDef[] = [
  // ================= 剑魂 =================
  {
    id: 'set_sm_genzhiyuan',
    name: 'Mr.根之源',
    tier: 2,
    character: 'swordmaster',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [atk('sm_triple', 20), atk('sm_uppercut', 30), atk('sm_backstep_slash', 50), atk('sm_pojun', 20)],
      6: [cd('sm_triple', 30), cd('sm_uppercut', 30), cd('sm_backstep_slash', 50), sp('wuse_badao', '拔刀斩 无色 −1'), sp('wuse_menglong', '猛龙断空斩 无色 −1'), cdS('sm_menglong', 5), cdS('sm_pojun', 3.5)],
      9: [...each(SM_BASIC, (id) => atk(id, 30)), atk('sm_pojun', 30), cd('sm_badao', 20), sp('poji_buff', '破极兵刃 60s 内攻速 +5%、移速 +5%、攻击 +20%'), cd('sm_jianwu', 20), sp('wuse_jianwu', '幻影剑舞 无色 −2')],
    },
    source: `${SRC} S06 Mr.根之源`,
    confidence: 'mid',
  },
  {
    id: 'set_sm_cangying',
    name: '苍鹰之眸',
    tier: 2,
    character: 'swordmaster',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [cd('sm_quickhand', 30), lv('sm_mastery', 1), cd('sm_jianwu', 10), atk('sm_jianwu', 10), stat({ pcrit: 5 }), atk('sm_badao', 20)],
      6: [sp('quickhand_6', '疾影手 攻击 +15%、持续 +2s'), lv('sm_mastery', 2), stat({ pcrit: 5 }), atk('sm_menglong', 20)],
      9: [sp('quickhand_9', '疾影手 攻击 +20%、持续 +3s'), lv('sm_mastery', 3), stat({ pcrit: 5 }), atk('sm_jianwu', 30)],
    },
    source: `${SRC} S05/S06 苍鹰之眸（3 件隐藏：拔刀斩 +20%）`,
    confidence: 'mid',
  },
  {
    id: 'set_sm_qishang',
    name: '七伤剑气',
    tier: 3,
    character: 'swordmaster',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [range('sm_badao', 30), atk('sm_badao', 20)],
      6: [cd('sm_badao', 30), atk('sm_badao', 20), sp('badao_mob', '拔刀斩 怪物数量增伤固定为 30%'), cd('sm_dabadao', 30), atk('sm_dabadao', 40), sp('dabadao_dist', '破空拔刀斩 剑气移动距离 +20%')],
      9: [sp('dabadao_charge', '破空拔刀斩 蓄力时间 −100%'), atk('sm_dabadao', 60), sp('dabadao_reset', '破空拔刀斩 使用后拔刀斩 CD 重置')],
    },
    source: `${SRC} S06 七伤剑气`,
    confidence: 'mid',
  },
  {
    id: 'set_sm_miji',
    name: '秘技传授者',
    tier: 3,
    character: 'swordmaster',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [hits('sm_menglong', 1), sp('menglong_cd', '猛龙断空斩 CD 减少（数值待确认）')],
      6: [cd('sm_zhanlong', 40)],
      9: [sp('jianwu_big', '幻影剑舞 大幅加成并减 CD（全文待确认）'), atk('sm_zhanlong', 20)],
    },
    source: `${SRC} S05 秘技传授者（9 件全文待确认）`,
    confidence: 'low',
    stub: true,
  },
  {
    id: 'set_sm_liefeng',
    name: '冽风之痕',
    tier: 3,
    character: 'swordmaster',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [hits('sm_pojun', 1), sp('pojun_cd', '破军升龙击 CD 减少（数值待确认）')],
      6: [sp('jianwu_slash', '幻影剑舞 斩击部分大加成（全文待确认）'), sp('menglong', '猛龙断空斩 加成（全文待确认）')],
      9: [sp('jianwu_qi', '幻影剑舞 剑气部分强化、CD 减少（全文待确认）'), sp('jianwu_qi_hits', '剑气多段 +2')],
    },
    source: `${SRC} S05 冽风之痕（全文待确认）`,
    confidence: 'low',
    stub: true,
  },

  // ================= 狂战士 =================
  {
    id: 'set_bz_wuxian',
    name: '无限猛袭',
    tier: 2,
    character: 'berserker',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [
        atk('bz_xuezhi_kuangbao', 30),
        atk('bz_shizijian', 50, 'bz_xuezhi_kuangbao'),
        atk('bz_nuqi', 50, 'bz_xuezhi_kuangbao'),
        atk('bz_shihun_zhishou', 50, 'bz_xuezhi_kuangbao'),
        sp('cancel_db', '强制中断二刀流 伤害 +5%（加算）、2s 内攻速 +20%'),
        atk('bz_shizijian', 15),
        range('bz_shizijian', 20),
        cd('bz_bengshan', 25),
        cd('bz_shihun_zhishou', 25),
      ],
      9: [sp('shixue_bleed', '嗜血 对出血单位攻击增加率 +50%（乘算）'), sp('baozou_9', '暴走 力量 +15%、攻速移动 +4%、物防魔防减少率 +15%（乘算）、持续 +5s'), cd('bz_nuqi', 30), cd('bz_xuejian', 30), cd('bz_dabeng', 30)],
    },
    source: `${SRC} S09/S07 无限猛袭（6 件待确认）`,
    confidence: 'mid',
  },
  {
    id: 'set_bz_luman',
    name: '终极鲁莽',
    tier: 2,
    character: 'berserker',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [atk('bz_shihun_zhishou', -30), sp('shihun_str', '噬魂之手 力量 +50'), atk('bz_nuqi', 10, 'bz_xuezhi_kuangbao'), sp('db_hp', '双刀每 10s HP 消耗 +100%'), cdS('bz_nuqi', 6)],
      6: [sp('shixue_dur', '嗜血 持续 +6s'), cdS('bz_shixue', 5), atk('bz_xuejian', 30), cd('bz_xuejian', 20), atk('bz_nuqi', 25)],
      9: [cdS('bz_baozou', 18), sp('baozou_9', '暴走 力量 +20%、攻速移动 +5%、双防减少率 +18%'), atk('bz_dabeng', 20), hits('bz_dabeng', 2), cd('bz_dabeng', 25), sp('wuse_dabeng', '崩山裂地斩 无色 +1')],
    },
    source: `${SRC} S07/S09 终极鲁莽`,
    confidence: 'mid',
  },
  {
    id: 'set_bz_yongsheng',
    name: '永生谋杀',
    tier: 2,
    character: 'berserker',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [atk('bz_nuqi', 25), sp('cancel_db', '强制中断二刀流 技能攻击 +5%'), sp('kangju_hp', '死亡抗拒/双刀 HP 相关（全文待确认）')],
      6: [sp('shixue_charge', '嗜血 蓄力 HP 消耗 +50%'), cdS('bz_shixue', 10), atk('bz_xuejian', 30), range('bz_xuejian', 20), atk('bz_nuqi', 25)],
      9: [atk('bz_xueqi_baofa', 45), sp('baofa_9', '血气爆发 攻击间隔 −60%、持续 −60%、每秒 HP 消耗 +100%'), sp('kangju_heal', '死亡抗拒 恢复 +10%')],
    },
    source: `${SRC} S09/S07 永生谋杀（期数与全文待确认）`,
    confidence: 'low',
    stub: true,
  },
  {
    id: 'set_bz_anxue',
    name: '暗之血迹',
    tier: 3,
    character: 'berserker',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [sp('daxi_pull', '嗜魂封魔斩 达到最大伤害的吸附要求 −50%')],
      6: [cdS('bz_nuqi', 4), atk('bz_nuqi', 25), cdS('bz_dabeng', 10), atk('bz_dabeng', 25)],
      9: [sp('baofa_interval', '血气爆发 多段攻击间隔 −40%'), cd('bz_xueqi_baofa', 30), sp('wuse_baofa', '血气爆发 无色 +1')],
    },
    source: `${SRC} S02/S39 暗之血迹`,
    confidence: 'mid',
  },
  {
    id: 'set_bz_eyun',
    name: '厄运之忆',
    tier: 3,
    character: 'berserker',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [atk('bz_daxi', 40), cd('bz_daxi', 50), mp('bz_daxi', 50), sp('wuse_daxi', '嗜魂封魔斩 无色 −1'), cdS('bz_bengshan', 1), sp('bengshan_aspd', '崩山击 攻速 +30%')],
      6: [sp('baozou_str', '暴走 力量 +30%（另说 +25%）、持续 +5s'), sp('shixue_bleed', '嗜血 对出血单位伤害增加（数值待确认）')],
      9: [cd('bz_dabeng', 50), range('bz_dabeng', 30), atk('bz_dabeng', 100), sp('dabeng_lava', '崩山裂地斩 冲击波攻击 +100%、岩浆 +20%、起跳高度调整')],
    },
    source: `${SRC} S07/S02/S39 厄运之忆`,
    confidence: 'mid',
  },
  {
    id: 'set_bz_fanlan',
    name: '血之泛滥',
    tier: 3,
    character: 'berserker',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [sp('shihun_bleed', '噬魂之手 对出血怪物抓取追加 40%')],
      6: [sp('daxi_bleed', '嗜魂封魔斩 出血 Lv +6、出血伤害 +200%')],
      9: [sp('daxi_interval', '嗜魂封魔斩 多段攻击间隔 −50%（待确认）')],
    },
    source: `${SRC} S39/S02 血之泛滥`,
    confidence: 'low',
    stub: true,
  },
  {
    id: 'set_bz_shixue',
    name: '嗜血恶灵',
    tier: 3,
    character: 'berserker',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [sp('shihun_xuejian', '噬魂之手/血气之刃 加成并减 CD（全文待确认）')],
      6: [atk('bz_xuejian', 30), cd('bz_xuejian', 25)],
      9: [sp('miehun_str', '灭魂之手 力量 +35%、Buff 时间 +50%'), cdS('bz_miehun_zhishou', 9), hits('bz_miehun_zhishou', 2), sp('wuse_miehun', '灭魂之手 无色 +1')],
    },
    source: `${SRC} S02/S39 嗜血恶灵`,
    confidence: 'mid',
  },

  // ================= 阿修罗（as_* 为 asura.md §2 的 id） =================
  {
    id: 'set_as_heishan',
    name: '黑山流波',
    tier: 2,
    character: 'asura',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [range('as_dilie', 20), atk('as_dilie', 30)],
      6: [cdS('as_bingren', 2), hits('as_bingren', 4), sp('bingren_6', '冰刃·波动剑 释放僵直 −50%、发射速度 +10%、持续 +100%、生成间隔 −30%、冰冻 Lv +6'), cdS('as_baoyan', 5), sp('baoyan_6', '爆炎·波动剑 爆炸间隔 −30%、灼伤 Lv +6')],
      9: [range('as_jibing', 50), atk('as_jibing', 20), sp('jibing_9', '极冰·裂波剑 无色 +2、冰柱间隔 −30%、冰冻 Lv +6'), atk('as_jiyan', 20), sp('jiyan_9', '极炎·裂波剑 多段间隔 −20%、灼伤 Lv +6')],
    },
    source: `${SRC} S08 黑山流波`,
    confidence: 'mid',
  },
  {
    id: 'set_as_anying',
    name: '暗影之怒',
    tier: 2,
    character: 'asura',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [atk('as_xieguang', 25), range('as_xiuluo_xieguang', 20), sp('xiuluo_3', '修罗邪光斩 蓄力时间 −50%、发射速度 +30%、距离 +30%、多段间隔减少')],
      6: [cd('as_xieguang', 15), sp('xiuluo_6', '修罗邪光斩 蓄气 −50%'), hits('as_guiyin', 4), range('as_guiyin', 20), atk('as_guiyin', 30), sp('guiyin_6', '鬼印珠 持续 +1s、间隔减少')],
      9: [atk('as_xieguang', 40), cd('as_xieguang', 30), sp('xiuluo_9', '修罗邪光斩 剑气 +20%'), cd('as_xieguang_bodong', 20), hits('as_xieguang_bodong', 4), sp('wuse_zhare', '邪光波动阵 无色 +1')],
    },
    source: `${SRC} S08 暗影之怒`,
    confidence: 'mid',
  },
  {
    id: 'set_as_xukong',
    name: '虚空之怒波',
    tier: 3,
    character: 'asura',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [sp('zhare_dur', '邪光波动阵 持续 +2s'), hits('as_xieguang_bodong', 4)],
      6: [sp('zhare_move', '邪光波动阵 释放后可移动'), atk('as_xieguang_bodong', 20), cd('as_xieguang_bodong', 20), sp('wuse_zhare', '邪光波动阵 无色 +1'), atk('as_wushuang', 20), cd('as_wushuang', 25)],
      9: [sp('budong_cast', '不动明王阵 释放时间 −100%、焰珠旋转一圈时间 −50%'), cd('as_budong', 30), sp('wuse_budong', '不动明王阵 无色 +1')],
    },
    source: `${SRC} S08/S10 虚空之怒波`,
    confidence: 'high',
  },
  {
    id: 'set_as_zhongjie',
    name: '终结之波动',
    tier: 3,
    character: 'asura',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [atk('as_dilie', 25), cd('as_dilie', 15)],
      6: [cd('as_baoyan', 30), sp('baoyan_6', '爆炎·波动剑 其余效果待确认')],
    },
    source: `${SRC} S08/S38 终结之波动（9 件待确认）`,
    confidence: 'mid',
    stub: true,
  },
  {
    id: 'set_as_dadi',
    name: '大地之裂波',
    tier: 3,
    character: 'asura',
    slots: OTHERVERSE_SLOTS,
    effects: {
      3: [sp('guiyin_interval', '鬼印珠 多段间隔 −0.01s'), sp('zhare_mark', '邪光波动阵 使用时刻印 +1'), cd('as_xieguang_bodong', 20)],
      9: [sp('keyin_9', '波动刻印 数量上限 +2、生成间隔 −30%')],
    },
    source: `${SRC} S08/S38 大地之裂波（6 件待确认）`,
    confidence: 'mid',
  },
  // ================= 狂战士散件：神之怒击 =================
  {
    id: 'set_bz_shenzhi',
    name: '神之怒击（散件）',
    tier: 2,
    slots: ['top', 'shoulder', 'bottom'],
    effects: {},
    source: `${SRC} S02 神之怒击：技能攻击力 +9%/件，多件乘算（1.09×1.09）`,
    confidence: 'mid',
    stub: true,
  },
];

// ———————————————— 勇者散件模板 ————————————————

type ArmorProfile = 'light' | 'heavy' | 'plate';

/** 勇者散件的单件属性（※ 设计值：原版勇者装基础属性未整理；抗魔值 9 件合计 115 ≥ 地狱门槛 110） */
const BRAVE_BASE: Readonly<Partial<Record<SlotFamily, StatLayer>>> = Object.freeze({
  top: { str: 30, int: 15, vit: 22, hp: 320 },
  shoulder: { str: 20, int: 10, vit: 15, hp: 220 },
  bottom: { str: 28, int: 14, vit: 20, hp: 300 },
  shoes: { str: 16, int: 8, vit: 12, mspd: 1 },
  belt: { str: 18, int: 9, vit: 13, hp: 160 },
  necklace: { str: 18, int: 18, vit: 10, spr: 10, hp: 200 },
  bracelet: { str: 16, int: 16, vit: 9, spr: 9 },
  ring: { str: 16, int: 16, vit: 9, spr: 9 },
  support: { str: 12, int: 12, independent: 50 },
});

const ARMOR_ANTI_MAGIC: Readonly<Partial<Record<SlotFamily, number>>> = Object.freeze({ top: 15, shoulder: 15, bottom: 15, shoes: 15, belt: 15, necklace: 10, bracelet: 10, ring: 10, support: 10 });

const SLOT_NAME: Readonly<Record<SlotFamily, string>> = Object.freeze({ weapon: '武器', top: '战甲', shoulder: '护肩', bottom: '绑腿', shoes: '战靴', belt: '腰带', necklace: '项链', bracelet: '手镯', ring: '戒指', support: '左槽', stone: '魔法石', title: '称号' });

function braveLayer(slot: SlotFamily, armor: ArmorProfile): StatLayer {
  const base = BRAVE_BASE[slot] ?? {};
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(base)) {
    let v = value;
    if (armor === 'heavy' && (key === 'str' || key === 'vit')) v = Math.round(value * (key === 'str' ? 1.1 : 1.2));
    if (armor === 'heavy' && key === 'hp') v = Math.round(value * 1.3);
    if (armor === 'plate' && key === 'hp') v = Math.round(value * 1.1);
    out[key] = v;
  }
  if (armor === 'plate') {
    // 板甲：智力 / 精神为主
    const s = out.str ?? 0;
    const v = out.vit ?? 0;
    out.str = out.int ?? 0;
    out.vit = out.spr ?? 0;
    out.int = s;
    out.spr = v;
  }
  const anti = ARMOR_ANTI_MAGIC[slot];
  if (anti) out.antiMagic = anti;
  return out;
}

function piecesOf(set: SetDef, armor: ArmorProfile, modsFor?: (slot: SlotFamily) => Record<string, SkillModSpec> | undefined): ItemDef[] {
  return set.slots.map((slot) => ({
    id: `${set.id}_${slot}`,
    name: `${set.name}·${SLOT_NAME[slot]}`,
    category: 'equipment' as const,
    slot,
    rarity: 'brave' as const,
    level: 70,
    layer: braveLayer(slot, armor),
    setId: set.id,
    mods: modsFor?.(slot),
    source: set.source,
    confidence: 'design' as const,
    stub: true,
  }));
}

export const OTHERVERSE_ITEMS: readonly ItemDef[] = [
  ...piecesOf(OTHERVERSE_SETS[0]!, 'light'),
  ...piecesOf(OTHERVERSE_SETS[1]!, 'light'),
  ...piecesOf(OTHERVERSE_SETS[2]!, 'light'),
  ...piecesOf(OTHERVERSE_SETS[3]!, 'light'),
  ...piecesOf(OTHERVERSE_SETS[4]!, 'light'),
  ...piecesOf(OTHERVERSE_SETS[5]!, 'heavy'),
  ...piecesOf(OTHERVERSE_SETS[6]!, 'heavy'),
  ...piecesOf(OTHERVERSE_SETS[7]!, 'heavy'),
  ...piecesOf(OTHERVERSE_SETS[8]!, 'heavy'),
  ...piecesOf(OTHERVERSE_SETS[9]!, 'heavy'),
  ...piecesOf(OTHERVERSE_SETS[10]!, 'heavy'),
  ...piecesOf(OTHERVERSE_SETS[11]!, 'heavy'),
  ...piecesOf(OTHERVERSE_SETS[12]!, 'plate'),
  ...piecesOf(OTHERVERSE_SETS[13]!, 'plate'),
  ...piecesOf(OTHERVERSE_SETS[14]!, 'plate'),
  ...piecesOf(OTHERVERSE_SETS[15]!, 'plate'),
  ...piecesOf(OTHERVERSE_SETS[16]!, 'plate'),
  // 神之怒击散件：每件技能攻击力 +9%（多件乘算）
  ...piecesOf(OTHERVERSE_SETS[17]!, 'heavy', () => ({ '*': { damagePct: 9 } })),
];
