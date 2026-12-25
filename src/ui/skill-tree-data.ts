/**
 * 技能窗口加点 / 指令锁 / 技能栏配置数据层（纯 TS：不碰 DOM、不 import phaser）。
 *
 * 参考 dawnbreak/src/ui/skillwin.js：
 * - 页签：`base` 基础技能 / `job` 转职技能
 * - SP 分配：升级 (+)、降级 (-)、一键加点、重置技能（返还全部 SP）
 * - 指令系统：每个技能提供经典手搓指令，支持「锁定指令 / 解锁指令」
 * - 技能栏配置：14 格（0 = 普攻，1..12 = 快捷栏，13 = Z 指令槽），支持放入/交换/清空并同步给表现层
 */

import { BASE_PROFESSION_DEFS, isBaseProfessionId, type CharacterId } from '../data/characters';
import { ASURA_PASSIVES, ASURA_SKILL_IDS, ASURA_SKILL_META } from '../data/characters/asura';
import { BERSERKER_PASSIVES, BERSERKER_SKILL_IDS, BERSERKER_SKILL_META } from '../data/characters/berserker';
import { SOUL_BENDER_PASSIVES, SOUL_BENDER_SKILL_IDS } from '../data/characters/soul-bender';
import { GHOSTBLADE_PASSIVES, GHOSTBLADE_SKILL_IDS } from '../data/characters/ghostblade';
import { LAUNCHER_PASSIVES, LAUNCHER_SKILL_IDS, LAUNCHER_SKILL_META } from '../data/characters/launcher';
import { ELEMENTALIST_PASSIVES, ELEMENTALIST_SKILL_IDS } from '../data/characters/elementalist';
import { skillIconFor } from '../data/icons';
import { getSkill } from '../data/skills';
import { SLOT_COUNT, type SkillDef, type SkillSlots, type SkillType } from '../sim/combat/skills';
import { DEFAULT_KEYMAP } from '../sim/input';
import { type Keybinds } from '../sim/keybinds';
import { SWORDMASTER_ACTIVE_SKILL_IDS, SWORDMASTER_PASSIVES } from '../sim/skills/swordmaster';
import { LEVEL_CAP } from '../sim/stats/types';
import { defaultSlotsFor, ELEMENT_LABELS, SKILL_TYPE_LABELS, skillRowOf, type SkillRow } from './skill-window-data';

export type SkillCategoryTab = 'base' | 'job';

export interface SkillNode {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly tab: SkillCategoryTab;
  readonly isPassive: boolean;
  readonly isAwaken: boolean;
  readonly isBasic: boolean;
  readonly type: SkillType;
  readonly typeLabel: string;
  readonly elementLabel?: string;
  readonly learnLv: number;
  readonly maxLv: number;
  readonly minLv: number;
  readonly spCost: number;
  readonly cooldownSec: number;
  readonly mpCost: number;
  readonly command: string;
  readonly desc: string;
  /** 1 级基础倍率（百分比技能为 %，固伤技能为系数） */
  readonly baseSummary: string;
  readonly perLvBoostPct: number;
}

export interface SkillTreeState {
  readonly characterId: CharacterId;
  sp: number;
  maxSp: number;
  levels: Record<string, number>;
  cmdLocked: Record<string, boolean>;
  /** 图内技能连发开关 {skillId: true}（勾选后按住按键 = 每秒敲击 4 次，全职业通用） */
  autoFire: Record<string, boolean>;
  slots: string[];
}

/** 70 级默认参考最大 SP（剑魂放弃一个 35/40 级技能后其余全满基准） */
export const DEFAULT_MAX_SP = 10320;

const SKILL_COMMANDS: Readonly<Record<string, string>> = Object.freeze({
  // 剑魂
  sm_basic_1: 'X',
  sm_uppercut: 'Z',
  sm_wave: '↓ → + Z',
  sm_ghostslash: '↑ + Z',
  sm_silver: '空中 X / ↓ + Z',
  sm_triple: '→ → + Z',
  sm_badao: '← → + Z',
  sm_dabadao: '→ ↓ → + Z',
  sm_menglong: '↑ → → + Z',
  sm_jianwu: '← → ↓ + Z',
  sm_pojun: '→ → + Space',
  sm_zhanlong: '↑ ↓ + Z',
  sm_baofeng: '↑ ↑ ↓ ↓ + Z',
  sm_liuxing: '↑ ↓ ↑ + Z',
  sm_shunzhan: '→ ↑ → + Z',
  sm_wanjian: '↓ ↑ → + Z',
  sm_pokong: '↓ → + Space',
  sm_shenkong: '← ↑ → + Z',
  sm_poji: '→ → + Space',
  sm_kazan: '↓ ↓ + Z',
  // 狂战士
  bz_basic_1: 'X',
  bz_bengshan: '↓ + Z',
  bz_shizijian: '→ + Z',
  bz_xuezhi_kuangbao: '↓ ↓ + Space',
  bz_siwang_kangju: '↑ + Space',
  bz_shihun_zhishou: '→ → + Z',
  bz_baozou: '↑ ↑ + Space',
  bz_shixue: '↓ ↑ + Space',
  bz_nuqi: '↑ ↓ + Z',
  bz_daxi: '← → + Z',
  bz_xuejian: '→ → + Space',
  bz_dabeng: '↑ → + Z',
  bz_moyu_xuesha: '↑ ↑ ↓ ↓ + Z',
  bz_miehun_zhishou: '← ↓ → + Z',
  bz_xueqi_baofa: '↓ → + Z',
  bz_yuxue_zhinu: '→ ↓ → + Z',
  bz_mosha_xueyun: '↑ ↓ ↑ + Z',
  bz_xuemo_shitian: '↓ ↑ → + Z',
  // 阿修罗
  as_basic_1: 'X',
  as_backstep: '↓ + C',
  as_triple: '→ → + Z',
  as_kazan: '→ + Space',
  as_dilie: '↓ + Z',
  as_bingren: '↓ → + Z',
  as_baoyan: '↑ → + Z',
  as_xieguang: '→ → + X',
  as_jiyan: '↑ ↓ → + Z',
  as_bodong_baofa: '↑ + Z',
  as_tianlei_bodong: '→ ↓ → + Z',
  as_xieguang_bodong: '↑ ↓ + Z',
  as_budong: '← ↓ → + Z',
  as_leishen_jiangshi: '↓ ↑ → + Z',
  as_guiyin: '→ + Z',
  as_antian: '← → + Space',
  as_tianlei_jiangmo: '↓ + Space',
  as_jibing: '← → + Z',
  as_wushuang: '↑ ↓ ↑ + Z',
});

const SWORDMASTER_BASE_IDS = new Set(['sm_basic_1', 'sm_uppercut', 'sm_ghostslash', 'sm_silver', 'sm_triple', 'sm_wave']);
const BERSERKER_BASE_IDS = new Set(['bz_basic_1', 'bz_bengshan', 'bz_shizijian', 'bz_zhongjia']);
const ASURA_BASE_IDS = new Set(['as_basic_1', 'as_backstep', 'as_triple', 'as_kazan', 'as_dilie', 'as_banjia']);

function summarizeDef(def: SkillDef): string {
  const parts: string[] = [];
  if (def.hit?.damagePercent) parts.push(`技能倍率 ${Math.round(def.hit.damagePercent)}%`);
  if (def.hit?.damageFlat) parts.push(`独立固伤 ×${(def.hit.damageFlat / 1000).toFixed(1)}`);
  if (def.area) parts.push(`持续 ${Math.round(def.area.ticks / 60)} 秒 · 范围 ${def.area.radius}px`);
  if (def.projectile?.count && def.projectile.count > 1) parts.push(`${def.projectile.count} 发投射`);
  if (def.selfBuffId) parts.push('自身增益效果');
  if (def.dash) parts.push(`突进 ${def.dash.distance}px`);
  return parts.join(' · ') || (SKILL_TYPE_LABELS[def.type] ?? def.type);
}

const LEARN_LV_SM: Readonly<Record<string, number>> = {
  sm_basic_1: 1,
  sm_uppercut: 1,
  sm_ghostslash: 5,
  sm_silver: 10,
  sm_triple: 15,
  sm_wave: 15,
  sm_poji: 20,
  sm_badao: 30,
  sm_pojun: 35,
  sm_menglong: 40,
  sm_jianwu: 45,
  sm_baofeng: 50,
  sm_dabadao: 60,
  sm_liuxing: 65,
  sm_zhanlong: 60,
  sm_shenkong: 70,
  sm_shunzhan: 70,
  sm_wanjian: 70,
};

function isAwakenSkill(id: string): boolean {
  return (
    id.includes('awaken') ||
    id === 'sm_baofeng' ||
    id === 'sm_wanjian' ||
    id === 'bz_moyu_xuesha' ||
    id === 'bz_xuemo_shitian' ||
    id === 'as_antian' ||
    id === 'as_leishen_jiangshi' ||
    id === 'as_xinyan' ||
    id === 'as_leishen_zhixi' ||
    id === 'sb_blache' ||
    id === 'sb_zig' ||
    id === 'gb_yadaoshen' ||
    id === 'gb_liehun' ||
    id === 'ln_satellite_beam' ||
    id === 'ln_buster_beam' ||
    id === 'el_astral_storm' ||
    id === 'el_sixth_element'
  );
}

function buildCatalogFor(characterId: CharacterId): SkillNode[] {
  const out: SkillNode[] = [];
  const seen = new Set<string>();

  const pushActive = (id: string, tab: SkillCategoryTab, learnLv: number, maxLv: number, spCost: number) => {
    if (seen.has(id)) return;
    if (/^.._basic_[234]$/.test(id) || id.includes('@')) return;
    const def = getSkill(id);
    if (!def) return;
    seen.add(id);
    const isBasic = id.endsWith('_basic_1');
    const isAwaken = isAwakenSkill(id);
    out.push({
      id,
      name: def.name,
      icon: skillIconFor(id, def.type),
      tab,
      isPassive: false,
      isAwaken,
      isBasic,
      type: def.type,
      typeLabel: SKILL_TYPE_LABELS[def.type] ?? def.type,
      elementLabel: def.hit?.element ? `${ELEMENT_LABELS[def.hit.element]}属性` : undefined,
      learnLv,
      maxLv,
      minLv: isBasic ? 1 : 0,
      spCost,
      cooldownSec: Number((def.cooldownTicks / 60).toFixed(1)),
      mpCost: def.mpCost,
      command: SKILL_COMMANDS[id] ?? '',
      desc:
        id === 'sm_shenkong'
          ? '75级主力（护石）：斩击时生成 2 个使用破空斩的残像脱手三路齐爆，X 轴攻击范围 +25% · 支持蓄力强化'
          : id === 'sm_shunzhan'
            ? '80级主力（护石）：拔剑准备时间 -40%，穿刺一闪命中后可强制中断后摇并自动转身施放任意转职技能'
            : `${def.name}：${summarizeDef(def)}${def.charge ? ' · 支持蓄力强化' : ''}${def.airOk ? ' · 空中可施放' : ''}`,
      baseSummary: summarizeDef(def),
      perLvBoostPct: isAwaken ? 12 : 6,
    });
  };

  if (isBaseProfessionId(characterId)) {
    const def = BASE_PROFESSION_DEFS[characterId];
    for (const id of def.skillIds) pushActive(id, 'base', 1, id === def.basicAttackId ? 1 : 20, 25);
  } else if (characterId === 'swordmaster') {
    for (const id of SWORDMASTER_ACTIVE_SKILL_IDS) {
      const tab: SkillCategoryTab = SWORDMASTER_BASE_IDS.has(id) ? 'base' : 'job';
      const learnLv = LEARN_LV_SM[id] ?? 25;
      const awaken = isAwakenSkill(id);
      pushActive(id, tab, learnLv, awaken ? 5 : id.endsWith('_basic_1') ? 1 : 20, awaken ? 80 : 25);
    }
    for (const p of SWORDMASTER_PASSIVES) {
      out.push({
        id: p.id,
        name: p.name,
        icon: skillIconFor(p.id),
        tab: p.id === 'sm_mastery' ? 'base' : 'job',
        isPassive: true,
        isAwaken: false,
        isBasic: false,
        type: 'buff',
        typeLabel: '被动',
        learnLv: 15,
        maxLv: p.maxLevel,
        minLv: 0,
        spCost: 20,
        cooldownSec: 0,
        mpCost: 0,
        command: '',
        desc: p.effect || '被动强化对应武器与剑术性能',
        baseSummary: p.effect || '被动加成',
        perLvBoostPct: 5,
      });
    }
  } else if (characterId === 'berserker') {
    for (const id of BERSERKER_SKILL_IDS) {
      if (BERSERKER_PASSIVES.some((p) => p.id === id)) continue;
      const meta = BERSERKER_SKILL_META[id];
      const tab: SkillCategoryTab = BERSERKER_BASE_IDS.has(id) ? 'base' : 'job';
      const awaken = isAwakenSkill(id);
      pushActive(id, tab, meta?.learnLv ?? 1, meta?.maxLv ?? (id.endsWith('_basic_1') ? 1 : 20), meta?.sp ?? (awaken ? 100 : 30));
    }
    for (const p of BERSERKER_PASSIVES) {
      out.push({
        id: p.id,
        name: p.name,
        icon: skillIconFor(p.id),
        tab: BERSERKER_BASE_IDS.has(p.id) ? 'base' : 'job',
        isPassive: true,
        isAwaken: false,
        isBasic: false,
        type: 'buff',
        typeLabel: '被动',
        learnLv: p.learnLv,
        maxLv: p.maxLv,
        minLv: 0,
        spCost: p.spPerLv,
        cooldownSec: 0,
        mpCost: 0,
        command: '',
        desc: `Lv.${p.learnLv} 可学被动 · 血气与重甲/巨剑专精加成`,
        baseSummary: '被动提升力量、血气与防御性能',
        perLvBoostPct: 5,
      });
    }
  } else if (characterId === 'asura') {
    for (const id of ASURA_SKILL_IDS) {
      const meta = ASURA_SKILL_META[id];
      const tab: SkillCategoryTab = ASURA_BASE_IDS.has(id) ? 'base' : 'job';
      const awaken = isAwakenSkill(id);
      pushActive(id, tab, meta?.learnLv ?? 1, awaken ? 5 : id.endsWith('_basic_1') ? 1 : 20, awaken ? 80 : 25);
    }
    for (const p of ASURA_PASSIVES) {
      out.push({
        id: p.id,
        name: p.name,
        icon: skillIconFor(p.id),
        tab: ASURA_BASE_IDS.has(p.id) ? 'base' : 'job',
        isPassive: true,
        isAwaken: false,
        isBasic: false,
        type: 'buff',
        typeLabel: '被动',
        learnLv: p.learnLv,
        maxLv: p.maxLv,
        minLv: 0,
        spCost: 25,
        cooldownSec: 0,
        mpCost: 0,
        command: '',
        desc: p.effect,
        baseSummary: p.effect,
        perLvBoostPct: 5,
      });
    }
  } else if (characterId === 'soul-bender') {
    const baseIds = new Set(['sb_basic_1', 'sb_uppercut', 'sb_backstep', 'sb_triple', 'sb_kazan', 'sb_cloth_mastery']);
    for (const id of SOUL_BENDER_SKILL_IDS) {
      if (SOUL_BENDER_PASSIVES.some((p) => p.id === id)) continue;
      const tab: SkillCategoryTab = baseIds.has(id) ? 'base' : 'job';
      const awaken = isAwakenSkill(id);
      pushActive(id, tab, tab === 'base' ? 1 : awaken ? 50 : 25, awaken ? 5 : id.endsWith('_basic_1') ? 1 : 20, awaken ? 80 : 25);
    }
    for (const p of SOUL_BENDER_PASSIVES) {
      out.push({
        id: p.id,
        name: p.name,
        icon: skillIconFor(p.id),
        tab: baseIds.has(p.id) ? 'base' : 'job',
        isPassive: true,
        isAwaken: false,
        isBasic: false,
        type: 'buff',
        typeLabel: '被动',
        learnLv: 15,
        maxLv: 10,
        minLv: 0,
        spCost: 25,
        cooldownSec: 0,
        mpCost: 0,
        command: '',
        desc: p.source,
        baseSummary: p.source,
        perLvBoostPct: 5,
      });
    }
  } else if (characterId === 'ghostblade') {
    const baseIds = new Set(['gb_basic_1', 'gb_uppercut', 'gb_backstep', 'gb_leather_mastery', 'gb_physcrit']);
    for (const id of GHOSTBLADE_SKILL_IDS) {
      if (GHOSTBLADE_PASSIVES.some((p) => p.id === id)) continue;
      const tab: SkillCategoryTab = baseIds.has(id) ? 'base' : 'job';
      const awaken = isAwakenSkill(id);
      pushActive(id, tab, tab === 'base' ? 1 : awaken ? 50 : 25, awaken ? 5 : id.endsWith('_basic_1') ? 1 : 20, awaken ? 80 : 25);
    }
    for (const p of GHOSTBLADE_PASSIVES) {
      out.push({
        id: p.id,
        name: p.name,
        icon: skillIconFor(p.id),
        tab: baseIds.has(p.id) ? 'base' : 'job',
        isPassive: true,
        isAwaken: false,
        isBasic: false,
        type: 'buff',
        typeLabel: '被动',
        learnLv: p.learnLv,
        maxLv: p.maxLv,
        minLv: 0,
        spCost: 25,
        cooldownSec: 0,
        mpCost: 0,
        command: '',
        desc: p.effect,
        baseSummary: p.effect,
        perLvBoostPct: 5,
      });
    }
  } else if (characterId === 'launcher') {
    const baseIds = new Set(['ln_basic_1', 'ln_backstep', 'ln_bbq', 'ln_heavy_armor']);
    for (const id of LAUNCHER_SKILL_IDS) {
      if (LAUNCHER_PASSIVES.some((p) => p.id === id)) continue;
      const meta = LAUNCHER_SKILL_META[id];
      const tab: SkillCategoryTab = baseIds.has(id) ? 'base' : 'job';
      const awaken = isAwakenSkill(id);
      pushActive(id, tab, meta?.learnLv ?? (tab === 'base' ? 1 : 25), awaken ? 5 : id.endsWith('_basic_1') ? 1 : 20, awaken ? 80 : 25);
    }
    for (const p of LAUNCHER_PASSIVES) {
      out.push({
        id: p.id,
        name: p.name,
        icon: skillIconFor(p.id),
        tab: baseIds.has(p.id) ? 'base' : 'job',
        isPassive: true,
        isAwaken: false,
        isBasic: false,
        type: 'buff',
        typeLabel: '被动',
        learnLv: p.learnLv,
        maxLv: p.maxLv,
        minLv: 0,
        spCost: 25,
        cooldownSec: 0,
        mpCost: 0,
        command: '',
        desc: p.effect,
        baseSummary: p.effect,
        perLvBoostPct: 5,
      });
    }
  } else {
    const baseIds = new Set(['el_basic_1', 'el_backstep', 'el_phase', 'el_shield', 'el_cloth_mastery']);
    for (const id of ELEMENTALIST_SKILL_IDS) {
      if (ELEMENTALIST_PASSIVES.some((p) => p.id === id)) continue;
      const tab: SkillCategoryTab = baseIds.has(id) ? 'base' : 'job';
      const awaken = isAwakenSkill(id);
      pushActive(id, tab, tab === 'base' ? 1 : awaken ? 50 : 25, awaken ? 5 : id.endsWith('_basic_1') ? 1 : 20, awaken ? 80 : 25);
    }
    for (const p of ELEMENTALIST_PASSIVES) {
      out.push({
        id: p.id,
        name: p.name,
        icon: skillIconFor(p.id),
        tab: baseIds.has(p.id) ? 'base' : 'job',
        isPassive: true,
        isAwaken: false,
        isBasic: false,
        type: 'buff',
        typeLabel: '被动',
        learnLv: p.learnLv,
        maxLv: p.maxLv,
        minLv: 0,
        spCost: 25,
        cooldownSec: 0,
        mpCost: 0,
        command: '',
        desc: p.effect,
        baseSummary: p.effect,
        perLvBoostPct: 5,
      });
    }
  }
  return out.sort((a, b) => a.learnLv - b.learnLv);
}

const CATALOG_CACHE = new Map<CharacterId, readonly SkillNode[]>();

export function skillCatalogFor(characterId: CharacterId): readonly SkillNode[] {
  let list = CATALOG_CACHE.get(characterId);
  if (!list) {
    list = Object.freeze(buildCatalogFor(characterId));
    CATALOG_CACHE.set(characterId, list);
  }
  return list;
}

/** 统计某职业全部技能从初始点满所需的总 SP */
export function totalFullSkillSp(characterId: CharacterId): number {
  return skillCatalogFor(characterId).reduce((sum, node) => sum + Math.max(0, node.maxLv - node.minLv) * node.spCost, 0);
}

/**
 * 按「70 级满级时放弃一个 35 或 40 级技能、其余所有技能均可点满」计算总 SP，
 * 并随角色等级（1..70）线性成长，70 级达到最大。
 */
export function maxSpForLevel(characterId: CharacterId, level: number = LEVEL_CAP): number {
  const catalog = skillCatalogFor(characterId);
  const fullCost = totalFullSkillSp(characterId);
  const dropCandidates = catalog
    .filter((node) => !node.isPassive && (node.learnLv === 35 || node.learnLv === 40))
    .map((node) => Math.max(0, node.maxLv - node.minLv) * node.spCost);
  const dropOneCost = dropCandidates.length > 0 ? Math.max(...dropCandidates) : 0;
  const maxAtCap = Math.max(500, fullCost - dropOneCost);

  const clampedLv = Math.max(1, Math.min(LEVEL_CAP, Math.floor(level)));
  if (clampedLv >= LEVEL_CAP) return maxAtCap;
  const ratio = (clampedLv - 1) / (LEVEL_CAP - 1);
  // 1 级给 4% 起步 SP，每升一级稳定增加至 70 级达满值（5 的倍数对齐）
  return Math.max(200, Math.round((maxAtCap * (0.04 + 0.96 * ratio)) / 5) * 5);
}

/** 统计当前技能树已消耗的总 SP */
export function spentSpOf(state: Pick<SkillTreeState, 'characterId' | 'levels'>): number {
  let spent = 0;
  for (const node of skillCatalogFor(state.characterId)) {
    const lv = state.levels[node.id] ?? 0;
    if (lv > node.minLv) spent += (lv - node.minLv) * node.spCost;
  }
  return spent;
}

/** 角色等级变化（升级 / 满级胶囊 / 读取旧存档）时，按新等级同步最大 SP 与可用 SP */
export function syncSkillTreeLevel(state: SkillTreeState, level: number = LEVEL_CAP): void {
  const nextMax = maxSpForLevel(state.characterId, level);
  const spent = spentSpOf(state);
  state.maxSp = nextMax;
  state.sp = Math.max(0, nextMax - spent);
}

export function createInitialSkillTree(characterId: CharacterId, initialSlots?: SkillSlots, level: number = LEVEL_CAP): SkillTreeState {
  const catalog = skillCatalogFor(characterId);
  const rawSlots = initialSlots && initialSlots.length ? initialSlots : defaultSlotsFor(characterId);
  const slotList: string[] = rawSlots.map((s) => s ?? '');
  while (slotList.length < SLOT_COUNT) slotList.push('');
  const maxSp = maxSpForLevel(characterId, level);
  const levels: Record<string, number> = {};
  let sp = maxSp;
  for (const node of catalog) {
    if (node.isBasic) {
      levels[node.id] = 1;
      continue;
    }
    if ((slotList.includes(node.id) || node.isPassive) && node.learnLv <= level) {
      const targetLv = Math.min(node.maxLv, node.isAwaken ? 3 : 5);
      const affordable = node.spCost > 0 ? Math.floor(sp / node.spCost) : targetLv;
      const initLv = Math.min(targetLv, node.minLv + affordable);
      levels[node.id] = initLv;
      sp -= Math.max(0, initLv - node.minLv) * node.spCost;
    } else {
      levels[node.id] = node.minLv;
    }
  }
  return {
    characterId,
    sp: Math.max(0, sp),
    maxSp,
    levels,
    cmdLocked: {},
    autoFire: {},
    slots: slotList.slice(0, SLOT_COUNT),
  };
}

export function skillLevelStatsText(node: SkillNode, lv: number): readonly { label: string; value: string }[] {
  if (lv <= 0) return [{ label: '状态', value: '尚未学习' }];
  const scale = 1 + (lv - 1) * (node.perLvBoostPct / 100);
  const rows: { label: string; value: string }[] = [
    { label: '等级效果', value: `${Math.round(scale * 100)}% 基准威力` },
  ];
  if (!node.isPassive) {
    rows.push({ label: 'MP 消耗', value: `${Math.round(node.mpCost * (1 + (lv - 1) * 0.03))}` });
    rows.push({ label: '冷却时间', value: node.cooldownSec > 0 ? `${node.cooldownSec}s` : '无冷却' });
  }
  rows.push({ label: '核心效果', value: node.baseSummary });
  return rows;
}

export function canSkillUp(state: SkillTreeState, node: SkillNode): { ok: boolean; reason?: string } {
  const lv = state.levels[node.id] ?? 0;
  if (lv >= node.maxLv) return { ok: false, reason: '已满级' };
  if (state.sp < node.spCost) return { ok: false, reason: `SP 不足（需 ${node.spCost}）` };
  return { ok: true };
}

export function skillUp(state: SkillTreeState, skillId: string): { ok: boolean; message: string } {
  const node = skillCatalogFor(state.characterId).find((n) => n.id === skillId);
  if (!node) return { ok: false, message: '未找到技能' };
  const check = canSkillUp(state, node);
  if (!check.ok) return { ok: false, message: check.reason ?? '无法升级' };
  const lv = state.levels[skillId] ?? 0;
  state.levels[skillId] = lv + 1;
  state.sp -= node.spCost;
  if (lv === 0 && !node.isPassive && !state.slots.includes(skillId)) {
    const emptyIdx = state.slots.findIndex((s, i) => i > 0 && !s);
    if (emptyIdx > 0) state.slots[emptyIdx] = skillId;
  }
  return { ok: true, message: `${node.name} 升至 Lv.${lv + 1}` };
}

export function skillDown(state: SkillTreeState, skillId: string): { ok: boolean; message: string } {
  const node = skillCatalogFor(state.characterId).find((n) => n.id === skillId);
  if (!node) return { ok: false, message: '未找到技能' };
  const lv = state.levels[skillId] ?? 0;
  if (lv <= node.minLv) return { ok: false, message: lv > 0 ? '初始技能不可降至 0 级' : '尚未学习该技能' };
  state.levels[skillId] = lv - 1;
  state.sp += node.spCost;
  if (state.levels[skillId] === 0) {
    state.slots = state.slots.map((s) => (s === skillId ? '' : s));
  }
  return { ok: true, message: `${node.name} 降至 Lv.${lv - 1}（返还 SP ${node.spCost}）` };
}

export function skillAutoLearn(state: SkillTreeState): { count: number; spentSp: number; message: string } {
  const catalog = [...skillCatalogFor(state.characterId)].sort((a, b) => a.learnLv - b.learnLv);
  const spBefore = state.sp;
  let count = 0;
  let moved = true;
  while (moved) {
    moved = false;
    for (const node of catalog) {
      if (canSkillUp(state, node).ok) {
        skillUp(state, node.id);
        count++;
        moved = true;
      }
    }
  }
  const spentSp = spBefore - state.sp;
  return {
    count,
    spentSp,
    message: count > 0 ? `一键加点：提升 ${count} 级，消耗 SP ${spentSp}` : 'SP 不足或所有技能均已满级',
  };
}

export function resetSkillTree(state: SkillTreeState): { refundedSp: number; message: string } {
  const catalog = skillCatalogFor(state.characterId);
  let refunded = 0;
  for (const node of catalog) {
    const lv = state.levels[node.id] ?? 0;
    if (lv > node.minLv) {
      refunded += (lv - node.minLv) * node.spCost;
      state.levels[node.id] = node.minLv;
    }
  }
  state.sp += refunded;
  state.slots = state.slots.map((id, i) => (i === 0 || (id && (state.levels[id] ?? 0) > 0) ? id : ''));
  return { refundedSp: refunded, message: `技能已重置，返还 SP ${refunded}` };
}

export function toggleCommandLock(state: SkillTreeState, skillId: string): { locked: boolean; message: string } {
  const node = skillCatalogFor(state.characterId).find((n) => n.id === skillId);
  if (!node || !node.command) return { locked: false, message: '该技能无指令，无需锁定' };
  const next = !state.cmdLocked[skillId];
  state.cmdLocked[skillId] = next;
  return {
    locked: next,
    message: `${node.name}：${next ? '指令已锁定（仅限快捷栏施放）' : '指令已解锁'}`,
  };
}

/** 规范化技能 ID 用于连发匹配（剥离剑魂 @weapon 后缀与狂战士双刀 _kb 后缀，普攻 2..4 式归并至 _basic_1） */
export function canonicalAutoFireSkillId(skillId: string): string {
  const withoutWeapon = skillId.includes('@') ? skillId.slice(0, skillId.indexOf('@')) : skillId;
  const withoutKb = withoutWeapon.endsWith('_kb') ? withoutWeapon.slice(0, -3) : withoutWeapon;
  if (/^.+_basic_[234]$/.test(withoutKb)) return withoutKb.slice(0, -1) + '1';
  return withoutKb;
}

/** 切换某技能的图内连发开关（全职业通用；按住键位 = 每秒敲击 4 次键盘） */
export function toggleSkillAutoFire(state: SkillTreeState, skillId: string): { enabled: boolean; message: string } {
  const canonical = canonicalAutoFireSkillId(skillId);
  const node = skillCatalogFor(state.characterId).find((n) => n.id === canonical);
  if (!node) return { enabled: false, message: '未找到技能' };
  if (node.isPassive) return { enabled: false, message: '被动技能无需开启连发' };
  const next = !state.autoFire[canonical];
  if (next) state.autoFire[canonical] = true;
  else delete state.autoFire[canonical];
  return {
    enabled: next,
    message: `${node.name}：${next ? '已开启图内连发（按住 = 4次/秒）' : '已关闭图内连发'}`,
  };
}

/** 查询某技能是否开启了图内连发 */
export function isSkillAutoFireEnabled(state: Pick<SkillTreeState, 'autoFire'>, skillId: string): boolean {
  if (!skillId) return false;
  return Boolean(state.autoFire[canonicalAutoFireSkillId(skillId)]);
}

export function placeSkillInSlot(state: SkillTreeState, slotIndex: number, skillId: string, fromSlot?: number): { ok: boolean; message: string } {
  if (slotIndex <= 0 || slotIndex >= SLOT_COUNT) return { ok: false, message: '普攻槽位不可替换' };
  const node = skillCatalogFor(state.characterId).find((n) => n.id === skillId);
  if (!node) return { ok: false, message: '未知技能' };
  if (node.isPassive) return { ok: false, message: '被动技能无需放入技能栏' };
  if ((state.levels[skillId] ?? 0) <= 0) return { ok: false, message: '请先学习该技能后再放入技能栏' };

  const prevAtTarget = state.slots[slotIndex] ?? '';
  if (fromSlot !== undefined && fromSlot > 0 && fromSlot < SLOT_COUNT) {
    state.slots[fromSlot] = prevAtTarget;
  } else {
    const dupIdx = state.slots.findIndex((s, i) => i > 0 && s === skillId);
    if (dupIdx > 0) state.slots[dupIdx] = '';
  }
  state.slots[slotIndex] = skillId;
  return { ok: true, message: `已将「${node.name}」放入技能栏` };
}

export function clearSkillSlot(state: SkillTreeState, slotIndex: number): boolean {
  if (slotIndex <= 0 || slotIndex >= SLOT_COUNT) return false;
  if (!state.slots[slotIndex]) return false;
  state.slots[slotIndex] = '';
  return true;
}

export function buildBarRows(state: SkillTreeState, keybinds: Keybinds = DEFAULT_KEYMAP): (SkillRow | null)[] {
  return state.slots.slice(0, SLOT_COUNT).map((id, slot) => {
    if (!id) return null;
    const def = getSkill(id);
    return def ? skillRowOf(def, slot, keybinds) : null;
  });
}
