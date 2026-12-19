/**
 * 地下城地面掉落系统（纯规则层，零浏览器/Phaser 依赖）。
 *
 * - 击杀小怪 / 精英 / 领主时按权重掉落金币、HP/MP 药水、随机材料与装备；
 * - 装备掉落采用「先定品级权重 → 再控部位比例（防具/首饰/武器/特殊）」两段抽样：
 *   - 控制单把总件数（避免满包），压低普通图粉/SS 爆率以保留惊喜感与深渊空间；
 *   - 压低武器占比，避免 70%+ 全是武器；
 *   - 异界本（蠕动之城 / 哥布林王国）大幅提高异界勇者装掉率，且优先防具与本职业套装；
 * - 地面掉落带抛物线弹跳物理（stepGroundDrops）；
 * - 靠近后自动拾取（collectNearbyDrops）。
 */

import type { EquipmentRegistry } from './equipment/registry';
import type { ItemDef, Rarity, SlotFamily } from './equipment/types';
import type { Rng } from './rng';
import type { MonsterRole } from './monster-ai';

export type DropKind = 'gold' | 'hp_potion' | 'mp_potion' | 'material' | 'equipment';
export type LootDungeonCategory = 'normal' | 'otherworld';
export type EquipSlotGroup = 'armor' | 'weapon' | 'accessory' | 'special';

export interface MonsterDropOptions {
  /** 副本类型：normal（普通/远古）或 otherworld（异界）；不传时按 bossDungeon 自动推断或默认 normal */
  readonly dungeonCategory?: LootDungeonCategory;
  /** 当前角色职业（用于异界勇者装优先掉落本职业套装） */
  readonly characterId?: string;
}

/** 单次击杀最高同时掉落装备件数 */
export const MAX_EQUIP_DROPS_PER_KILL = 3;

export interface GroundDrop {
  readonly id: number;
  readonly kind: DropKind;
  readonly label: string;
  readonly rarity: Rarity;
  readonly itemId?: string;
  readonly slot?: SlotFamily;
  readonly amount: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ageTicks: number;
  collected: boolean;
}

const GRAVITY = 960;

/** 异界地下城 id 集合（用于未显式传 dungeonCategory 时按 bossDungeon 推断） */
const OTHERWORLD_DUNGEON_IDS: ReadonlySet<string> = new Set(['creeping-city', 'goblin-kingdom']);

/** 各怪物身份的连续装备掉落概率表（第 1 / 2 / 3 件条件触发；单把控制总量防爆仓） */
const EQUIP_CHAIN_CHANCES: Readonly<Record<MonsterRole, readonly [number, number, number]>> = {
  boss: [0.85, 0.12, 0.02], // 85% 掉 >=1 件；约 10.2% 掉 >=2 件；约 0.2% 三连爆
  elite: [0.18, 0.02, 0], // 18% 掉 >=1 件；约 0.36% 掉 2 件
  mob: [0.035, 0, 0], // 3.5% 掉 1 件，不连爆
};

/** 领主专属 3 件掉落概率（仅在对应领主首件装备判定时触发） */
const BOSS_EXCLUSIVE_CHANCE = 0.08;

/** 普通 / 远古图品级权重（粉较低、SS 极低，为后续深渊模式留空间） */
const NORMAL_RARITY_WEIGHTS: Readonly<Record<MonsterRole, Readonly<Partial<Record<Rarity, number>>>>> = {
  mob: { white: 45, blue: 38, purple: 15.5, brave: 1.0, pink: 0.45, ss: 0.05 },
  elite: { blue: 38, purple: 48, inherit: 6, brave: 4.5, pink: 3.0, ss: 0.5 },
  boss: { purple: 48, inherit: 14, brave: 18, pink: 16, ss: 4 },
};

/** 异界图品级权重（大幅提高异界勇者装掉率，且优先异界防具） */
const OTHERWORLD_RARITY_WEIGHTS: Readonly<Record<MonsterRole, Readonly<Partial<Record<Rarity, number>>>>> = {
  mob: { white: 35, blue: 35, purple: 22, brave: 7.5, pink: 0.45, ss: 0.05 },
  elite: { blue: 20, purple: 45, brave: 32, pink: 2.5, ss: 0.5 },
  boss: { purple: 20, brave: 66, pink: 10, ss: 4 },
};

/** 常规装备（非异界）部位族权重：严控武器占比，防具/首饰为主 */
export const STANDARD_SLOT_GROUP_WEIGHTS: Readonly<Record<EquipSlotGroup, number>> = {
  armor: 48,
  weapon: 24,
  accessory: 20,
  special: 8,
};

/** 异界勇者装部位族权重：75% 优先出防具 5 件套，18% 首饰，7% 左槽 */
export const BRAVE_SLOT_GROUP_WEIGHTS: Readonly<Record<EquipSlotGroup, number>> = {
  armor: 75,
  weapon: 0,
  accessory: 18,
  special: 7,
};

/** 异界勇者装优先掉落当前角色职业套装的概率 */
const BRAVE_OWN_CLASS_PREF = 0.75;

export function slotGroupOf(slot: SlotFamily | undefined): EquipSlotGroup {
  if (slot === 'weapon') return 'weapon';
  if (slot === 'top' || slot === 'shoulder' || slot === 'bottom' || slot === 'shoes' || slot === 'belt') return 'armor';
  if (slot === 'necklace' || slot === 'bracelet' || slot === 'ring') return 'accessory';
  return 'special';
}

function pickWeightedKey<K extends string>(rng: Rng, entries: readonly (readonly [K, number])[]): K | undefined {
  let total = 0;
  for (const [, w] of entries) if (w > 0) total += w;
  if (total <= 0) return entries[0]?.[0];
  let cursor = rng.next() * total;
  for (const [key, w] of entries) {
    if (w <= 0) continue;
    cursor -= w;
    if (cursor < 0) return key;
  }
  return entries[entries.length - 1]?.[0];
}

function pickUnique(rng: Rng, pool: readonly ItemDef[], exclude: ReadonlySet<string>): ItemDef | undefined {
  const candidates = pool.filter((item) => !exclude.has(item.id));
  if (candidates.length === 0) return undefined;
  return rng.pick(candidates);
}

/**
 * 按「品级权重 → 部位族权重（防具/首饰/武器/特殊）→ 异界本职业倾向」抽取一件未重复装备。
 * 地面掉落与通关翻牌共用同一套平衡抽样规则。
 */
export function pickBalancedEquipment(
  rng: Rng,
  pool: readonly ItemDef[],
  rarityWeights: Readonly<Partial<Record<Rarity, number>>>,
  registry: EquipmentRegistry,
  exclude: ReadonlySet<string>,
  characterId?: string,
): ItemDef | undefined {
  const available = pool.filter((item) => !exclude.has(item.id));
  if (available.length === 0) return undefined;

  // 1. 按品级加权抽样（只考虑当前有货的品级）
  const byRarity = new Map<Rarity, ItemDef[]>();
  for (const item of available) {
    const list = byRarity.get(item.rarity);
    if (list) list.push(item);
    else byRarity.set(item.rarity, [item]);
  }
  const weightedRarities: [Rarity, number][] = [];
  for (const [rarity, list] of byRarity) {
    if (list.length === 0) continue;
    const w = rarityWeights[rarity] ?? 0;
    if (w > 0) weightedRarities.push([rarity, w]);
  }
  let rarityPool: ItemDef[];
  if (weightedRarities.length > 0) {
    const pickedRarity = pickWeightedKey(rng, weightedRarities)!;
    rarityPool = byRarity.get(pickedRarity)!;
  } else {
    rarityPool = available;
  }

  // 2. 异界勇者装：优先当前角色职业套装（并压低未实装阿修罗板甲占比）
  const sampleRarity = rarityPool[0]?.rarity;
  if (sampleRarity === 'brave') {
    const ownClass: ItemDef[] = [];
    const activeClasses: ItemDef[] = [];
    for (const item of rarityPool) {
      const setChar = item.setId ? registry.sets.get(item.setId)?.character : undefined;
      if (characterId && setChar === characterId) ownClass.push(item);
      if (setChar === 'swordmaster' || setChar === 'berserker') activeClasses.push(item);
    }
    if (ownClass.length > 0 && rng.chance(BRAVE_OWN_CLASS_PREF)) {
      rarityPool = ownClass;
    } else if (activeClasses.length > 0 && rng.chance(0.85)) {
      rarityPool = activeClasses;
    }
  }

  // 3. 按部位族加权抽样（常规压低武器占比；异界 75% 优先防具）
  const groupWeights = sampleRarity === 'brave' ? BRAVE_SLOT_GROUP_WEIGHTS : STANDARD_SLOT_GROUP_WEIGHTS;
  const byGroup = new Map<EquipSlotGroup, ItemDef[]>();
  for (const item of rarityPool) {
    const g = slotGroupOf(item.slot);
    const list = byGroup.get(g);
    if (list) list.push(item);
    else byGroup.set(g, [item]);
  }
  const weightedGroups: [EquipSlotGroup, number][] = [];
  for (const [g, list] of byGroup) {
    if (list.length === 0) continue;
    const w = groupWeights[g] ?? 0;
    if (w > 0) weightedGroups.push([g, w]);
  }
  const finalPool = weightedGroups.length > 0 ? byGroup.get(pickWeightedKey(rng, weightedGroups)!)! : rarityPool;
  return rng.pick(finalPool);
}

export function rollMonsterDrops(
  rng: Rng,
  role: MonsterRole,
  x: number,
  y: number,
  registry: EquipmentRegistry,
  nextId: () => number,
  characterLevel = 70,
  bossDungeon?: string,
  options?: MonsterDropOptions,
): GroundDrop[] {
  const out: GroundDrop[] = [];
  const spawnDrop = (
    kind: DropKind,
    label: string,
    rarity: Rarity,
    amount: number,
    opts: { itemId?: string; slot?: SlotFamily; angleOverride?: number; speedBoost?: number } = {},
  ): void => {
    const angle = opts.angleOverride ?? (rng.next() - 0.5) * Math.PI * 1.4;
    const speed = (32 + rng.next() * 65) + (opts.speedBoost ?? 0);
    out.push({
      id: nextId(),
      kind,
      label,
      rarity,
      itemId: opts.itemId,
      slot: opts.slot,
      amount,
      x,
      y,
      z: 10,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.45,
      vz: 165 + rng.next() * 85,
      ageTicks: 0,
      collected: false,
    });
  };

  // 1. 金币必掉（Boss / 精英掉得多，范围随机波动）
  const baseGold = role === 'boss' ? 3600 : role === 'elite' ? 1400 : 420;
  const goldAmt = Math.round(baseGold * (0.75 + rng.next() * 0.6));
  spawnDrop('gold', `${goldAmt} 金币`, 'white', goldAmt, { itemId: 'gold' });

  // 2. 药水（小怪 35% 掉 1 瓶，精英 80%，Boss 必掉 1~2 瓶随机红/蓝）
  const potionChance = role === 'boss' ? 1 : role === 'elite' ? 0.8 : 0.35;
  if (rng.chance(potionChance)) {
    const isHp = rng.chance(0.55);
    spawnDrop(isHp ? 'hp_potion' : 'mp_potion', isHp ? '雷米之吻' : '魔力果汁', 'blue', 1, {
      itemId: isHp ? 'hp_potion' : 'mp_potion',
    });
  }
  if (role === 'boss' && rng.chance(0.75)) {
    const isHp = rng.chance(0.45);
    spawnDrop(isHp ? 'hp_potion' : 'mp_potion', isHp ? '雷米之吻' : '魔力果汁', 'blue', 1, {
      itemId: isHp ? 'hp_potion' : 'mp_potion',
    });
  }

  // 3. 养成材料（炉岩碳 / 矛盾的结晶体 / 无色小晶块：种类与数量均随机，不再固定）
  const matChance = role === 'boss' ? 1 : role === 'elite' ? 0.78 : 0.35;
  if (rng.chance(matChance)) {
    const matIds = ['mat_wuse', 'mat_luyan', 'mat_maodun'] as const;
    const matStacks = role === 'boss' ? (rng.chance(0.55) ? 2 : 1) : 1;
    const usedMats = new Set<string>();
    for (let i = 0; i < matStacks; i++) {
      const avail = matIds.filter((id) => !usedMats.has(id));
      const pick = avail.length > 0 ? rng.pick(avail) : rng.pick(matIds);
      usedMats.add(pick);
      const def = registry.items.get(pick);
      const count =
        role === 'boss'
          ? rng.int(3, 7)
          : role === 'elite'
            ? rng.int(1, 3)
            : rng.int(1, 2);
      spawnDrop('material', `${def?.name ?? pick}${count > 1 ? ` ×${count}` : ''}`, def?.rarity ?? 'white', count, {
        itemId: pick,
      });
    }
  }

  // 4. 装备随机掉落（按副本类型与怪物身份控制总量、品级梯度与部位平衡）
  // 成长阶段掉落当前十级档可穿的装备。高等级保留原图鉴池，不混入低级散件。
  const tier = Math.min(60, Math.floor(characterLevel / 10) * 10);
  const exclusive: ItemDef[] = [];
  const allEquip = [...registry.items.values()].filter((it) => {
    if (it.category !== 'equipment' || it.slot === 'title' || it.level > characterLevel) return false;
    if (it.bossDungeon) {
      if (role === 'boss' && it.bossDungeon === bossDungeon) exclusive.push(it);
      return false;
    }
    return tier < 60 ? it.level >= tier : !it.progression || it.level >= tier;
  });
  if (allEquip.length || exclusive.length) {
    const dungeonCategory: LootDungeonCategory =
      options?.dungeonCategory ?? (bossDungeon && OTHERWORLD_DUNGEON_IDS.has(bossDungeon) ? 'otherworld' : 'normal');
    const rarityWeights =
      dungeonCategory === 'otherworld' ? OTHERWORLD_RARITY_WEIGHTS[role] : NORMAL_RARITY_WEIGHTS[role];

    const chances = EQUIP_CHAIN_CHANCES[role];
    const pickedEquips: ItemDef[] = [];
    const pickedIds = new Set<string>();

    for (let slotIdx = 0; slotIdx < MAX_EQUIP_DROPS_PER_KILL; slotIdx++) {
      const prob = chances[slotIdx] ?? 0;
      if (!(prob > 0) || !rng.chance(prob)) break;

      const chosen =
        (slotIdx === 0 && exclusive.length && (!allEquip.length || rng.chance(BOSS_EXCLUSIVE_CHANCE))
          ? pickUnique(rng, exclusive, pickedIds)
          : undefined) ??
        pickBalancedEquipment(rng, allEquip, rarityWeights, registry, pickedIds, options?.characterId);

      if (!chosen) break;
      pickedIds.add(chosen.id);
      pickedEquips.push(chosen);
    }

    // 多件装备用扇形错开抛射角度，避免地面光柱与名字叠在一起
    const total = pickedEquips.length;
    for (let i = 0; i < total; i++) {
      const chosen = pickedEquips[i]!;
      const spreadAngle =
        total === 1
          ? (rng.next() - 0.5) * Math.PI * 1.1
          : -Math.PI * 0.72 + (i / (total - 1)) * Math.PI * 1.44 + (rng.next() - 0.5) * 0.28;
      spawnDrop('equipment', chosen.name, chosen.rarity, 1, {
        itemId: chosen.id,
        slot: chosen.slot,
        angleOverride: spreadAngle,
        speedBoost: total > 1 ? 26 : 0,
      });
    }
  }

  return out;
}

export function stepGroundDrops(drops: GroundDrop[], dt: number): void {
  for (const drop of drops) {
    if (drop.collected) continue;
    drop.ageTicks++;
    if (drop.z > 0 || drop.vz > 0) {
      drop.x += drop.vx * dt;
      drop.y = Math.max(18, Math.min(132, drop.y + drop.vy * dt));
      drop.z += drop.vz * dt;
      drop.vz -= GRAVITY * dt;
      if (drop.z <= 0) {
        drop.z = 0;
        if (Math.abs(drop.vz) > 95) {
          drop.vz = Math.abs(drop.vz) * 0.36;
          drop.vx *= 0.45;
          drop.vy *= 0.45;
        } else {
          drop.vz = 0;
          drop.vx = 0;
          drop.vy = 0;
        }
      }
    }
  }
}

/**
 * 靠近后自动拾取：仅自动拾取金币、药水与材料；
 * 装备类物品改为手动拾取（见 pickupNearbyEquipment / findNearestEquipmentDrop）。
 */
export function collectNearbyDrops(drops: GroundDrop[], x: number, y: number, pickupRadius = 60): GroundDrop[] {
  const picked: GroundDrop[] = [];
  for (const drop of drops) {
    if (drop.collected || drop.kind === 'equipment' || drop.ageTicks < 16 || drop.z > 18) continue;
    if (Math.hypot(drop.x - x, (drop.y - y) * 1.4) <= pickupRadius) {
      drop.collected = true;
      picked.push(drop);
    }
  }
  return picked;
}

const EQUIP_PICKUP_PRIORITY: Readonly<Record<Rarity, number>> = {
  ss: 6,
  pink: 5,
  brave: 4,
  inherit: 3,
  purple: 2,
  blue: 1,
  white: 0,
};

/** 查找玩家身边（已落地）最近的一件可手动拾取装备；同距离优先高品级 */
export function findNearestEquipmentDrop(
  drops: readonly GroundDrop[],
  x: number,
  y: number,
  pickupRadius = 76,
): GroundDrop | undefined {
  let best: GroundDrop | undefined;
  let bestDist = Infinity;
  let bestPriority = -1;
  for (const drop of drops) {
    if (drop.collected || drop.kind !== 'equipment' || drop.ageTicks < 12 || drop.z > 18) continue;
    const dist = Math.hypot(drop.x - x, (drop.y - y) * 1.4);
    if (dist > pickupRadius) continue;
    const prio = EQUIP_PICKUP_PRIORITY[drop.rarity] ?? 0;
    if (dist < bestDist - 8 || (Math.abs(dist - bestDist) <= 8 && prio > bestPriority)) {
      best = drop;
      bestDist = dist;
      bestPriority = prio;
    }
  }
  return best;
}

/** 手动拾取玩家身边最近的一件装备（按 X 键触发，每次拾取 1 件） */
export function pickupNearbyEquipment(
  drops: GroundDrop[],
  x: number,
  y: number,
  pickupRadius = 76,
): GroundDrop | undefined {
  const target = findNearestEquipmentDrop(drops, x, y, pickupRadius);
  if (!target) return undefined;
  target.collected = true;
  return target;
}
