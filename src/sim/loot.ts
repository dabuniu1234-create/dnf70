/**
 * 地下城地面掉落系统（纯规则层，零浏览器/Phaser 依赖）。
 *
 * - 击杀小怪 / 精英 / 领主时按权重掉落金币、HP/MP 药水、随机材料与装备（含全部 72 把武器图谱）；
 * - 单次击杀最高同时掉落 3 件装备（几率逐级递减，三连爆为较低几率），同怪不放回防重名；
 * - 地面掉落带抛物线弹跳物理（stepGroundDrops）；
 * - 靠近后自动拾取（collectNearbyDrops）。
 */

import type { EquipmentRegistry } from './equipment/registry';
import type { ItemDef, Rarity, SlotFamily } from './equipment/types';
import type { Rng } from './rng';
import type { MonsterRole } from './monster-ai';

export type DropKind = 'gold' | 'hp_potion' | 'mp_potion' | 'material' | 'equipment';

/** 单次击杀最高同时掉落装备件数（含武器图谱） */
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

/** 各怪物身份的连续装备掉落概率表（第 1 / 2 / 3 件条件触发；三连爆为低几率） */
const EQUIP_CHAIN_CHANCES: Readonly<Record<MonsterRole, readonly [number, number, number]>> = {
  boss: [1, 0.24, 0.18], // 100% 掉 >=1 件；24% 掉 >=2 件；约 4.3% 掉满 3 件
  elite: [0.68, 0.14, 0.15], // 68% 掉 >=1 件；约 9.5% 掉 >=2 件；约 1.4% 掉满 3 件
  mob: [0.26, 0.1, 0.12], // 26% 掉 >=1 件；约 2.6% 掉 >=2 件；约 0.3% 掉满 3 件
};

/** 装备掉落时优先从粉 / 史诗武器图谱池抽取的概率（按第 1 / 2 / 3 件递增，多爆更爽） */
const WEAPON_CODEX_POOL_WEIGHT: Readonly<Record<MonsterRole, readonly [number, number, number]>> = {
  boss: [0.72, 0.82, 0.88],
  elite: [0.55, 0.72, 0.85],
  mob: [0.38, 0.65, 0.85],
};

function isWeaponCodexDrop(item: ItemDef): boolean {
  return (
    item.category === 'equipment' &&
    item.slot === 'weapon' &&
    (item.rarity === 'pink' || item.rarity === 'ss') &&
    item.level >= 50
  );
}

function pickUnique(rng: Rng, pool: readonly ItemDef[], exclude: ReadonlySet<string>): ItemDef | undefined {
  const candidates = pool.filter((item) => !exclude.has(item.id));
  if (candidates.length === 0) return undefined;
  return rng.pick(candidates);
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

  // 4. 装备 & 武器图谱随机掉落（单次最多同时掉落 3 件，三连爆为低几率）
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
    const weaponCodexPool = allEquip.filter(isWeaponCodexDrop);
    const desiredRarities: ReadonlySet<Rarity> =
      role === 'boss'
        ? new Set<Rarity>(['pink', 'brave', 'ss', 'inherit'])
        : role === 'elite'
          ? new Set<Rarity>(['purple', 'pink', 'inherit', 'ss'])
          : new Set<Rarity>(['white', 'blue', 'purple', 'pink']);
    const rolePool = allEquip.filter((it) => desiredRarities.has(it.rarity));
    const fallbackPool = rolePool.length > 0 ? rolePool : allEquip;

    const chances = EQUIP_CHAIN_CHANCES[role];
    const codexWeights = WEAPON_CODEX_POOL_WEIGHT[role];
    const pickedEquips: ItemDef[] = [];
    const pickedIds = new Set<string>();

    for (let slotIdx = 0; slotIdx < MAX_EQUIP_DROPS_PER_KILL; slotIdx++) {
      const prob = chances[slotIdx] ?? 0;
      if (!rng.chance(prob)) break;

      const preferCodex = weaponCodexPool.length > 0 && rng.chance(codexWeights[slotIdx] ?? 0.7);
      const chosen =
        (slotIdx === 0 && exclusive.length && (!allEquip.length || rng.chance(0.3)) ? pickUnique(rng, exclusive, pickedIds) : undefined) ??
        (preferCodex ? pickUnique(rng, weaponCodexPool, pickedIds) : undefined) ??
        pickUnique(rng, fallbackPool, pickedIds) ??
        pickUnique(rng, allEquip, pickedIds);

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

export function collectNearbyDrops(drops: GroundDrop[], x: number, y: number, pickupRadius = 60): GroundDrop[] {
  const picked: GroundDrop[] = [];
  for (const drop of drops) {
    if (drop.collected || drop.ageTicks < 16 || drop.z > 18) continue;
    if (Math.hypot(drop.x - x, (drop.y - y) * 1.4) <= pickupRadius) {
      drop.collected = true;
      picked.push(drop);
    }
  }
  return picked;
}
