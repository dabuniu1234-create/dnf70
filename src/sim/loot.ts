/**
 * 地下城地面掉落系统（纯规则层，零浏览器/Phaser 依赖）。
 *
 * 参考 dawnbreak 刷图掉落循环：
 * - 击杀小怪 / 精英 / 领主时按权重掉落金币、HP/MP 药水、材料与各品级装备；
 * - 地面掉落带抛物线弹跳物理（stepGroundDrops）；
 * - 靠近后自动拾取（collectNearbyDrops）。
 */

import type { EquipmentRegistry } from './equipment/registry';
import type { Rarity, SlotFamily } from './equipment/types';
import type { Rng } from './rng';
import type { MonsterRole } from './monster-ai';

export type DropKind = 'gold' | 'hp_potion' | 'mp_potion' | 'material' | 'equipment';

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

export function rollMonsterDrops(
  rng: Rng,
  role: MonsterRole,
  x: number,
  y: number,
  registry: EquipmentRegistry,
  nextId: () => number,
): GroundDrop[] {
  const out: GroundDrop[] = [];
  const spawnDrop = (
    kind: DropKind,
    label: string,
    rarity: Rarity,
    amount: number,
    opts: { itemId?: string; slot?: SlotFamily } = {},
  ): void => {
    const angle = (rng.next() - 0.5) * Math.PI * 1.4;
    const speed = 32 + rng.next() * 65;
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

  // 1. 金币必掉（Boss / 精英掉得多）
  const baseGold = role === 'boss' ? 3600 : role === 'elite' ? 1400 : 420;
  const goldAmt = Math.round(baseGold * (0.85 + rng.next() * 0.4));
  spawnDrop('gold', `${goldAmt} 金币`, 'white', goldAmt, { itemId: 'gold' });

  // 2. 药水（小怪 35% 掉 1 瓶，精英 80%，Boss 必掉 2 瓶）
  const potionChance = role === 'boss' ? 1 : role === 'elite' ? 0.8 : 0.35;
  if (rng.chance(potionChance)) {
    const isHp = rng.chance(0.6);
    spawnDrop(isHp ? 'hp_potion' : 'mp_potion', isHp ? '雷米之吻' : '魔力果汁', 'blue', 1, {
      itemId: isHp ? 'hp_potion' : 'mp_potion',
    });
  }
  if (role === 'boss') {
    spawnDrop('mp_potion', '魔力果汁', 'blue', 1, { itemId: 'mp_potion' });
  }

  // 3. 养成材料（炉岩碳 / 矛盾的结晶体 / 无色小晶块）
  const matChance = role === 'boss' ? 1 : role === 'elite' ? 0.75 : 0.3;
  if (rng.chance(matChance)) {
    const matIds = ['mat_wuse', 'mat_luyan', 'mat_maodun'] as const;
    const pick = role === 'boss' ? 'mat_maodun' : rng.pick(matIds);
    const def = registry.items.get(pick);
    const count = role === 'boss' ? 4 : role === 'elite' ? 2 : 1;
    spawnDrop('material', `${def?.name ?? pick}${count > 1 ? ` ×${count}` : ''}`, def?.rarity ?? 'white', count, {
      itemId: pick,
    });
  }

  // 4. 装备掉落（领主高概率出粉/远古/史诗，小怪掉蓝/紫）
  const equipChance = role === 'boss' ? 1 : role === 'elite' ? 0.7 : 0.22;
  if (rng.chance(equipChance)) {
    const allEquip = [...registry.items.values()].filter((it) => it.category === 'equipment' && it.slot !== 'title');
    const desiredRarities: ReadonlySet<Rarity> =
      role === 'boss'
        ? new Set<Rarity>(['pink', 'brave', 'ss', 'inherit'])
        : role === 'elite'
          ? new Set<Rarity>(['purple', 'pink', 'inherit'])
          : new Set<Rarity>(['white', 'blue', 'purple']);
    const pool = allEquip.filter((it) => desiredRarities.has(it.rarity));
    const list = pool.length > 0 ? pool : allEquip;
    const chosen = list.length > 0 ? rng.pick(list) : undefined;
    if (chosen) {
      spawnDrop('equipment', chosen.name, chosen.rarity, 1, { itemId: chosen.id, slot: chosen.slot });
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
