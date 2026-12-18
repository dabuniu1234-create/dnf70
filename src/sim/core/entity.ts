/**
 * 战斗实体（纯规则层）：玩家、怪物、木桩共用的数据结构。
 *
 * - pos/vel/onGround 与 PlayerState 同形，所以玩家实体可以直接喂给 stepPlayer() 做受控移动；
 * - 霸体 / 无敌是标记不是状态：superArmor（受击不打断）、invulnerableTicks（无视命中）、superArmorHits（可被打破的霸体值）；
 * - 受击框 body 以脚底为原点：横向半宽 hw、纵深半深 hd、高度区间 [z0, z1]。
 */

import type { RelicId } from '../combat/relic-effects';
import type { EntityState, EntityKind } from '../events';
import { box3, type Box3 } from '../hitbox';
import type { SkillRuntime } from '../combat/skills';
import { BuffRuntime } from './buffs';
import type { Vec3 } from './body';
import type { StatBlock } from '../stats/types';
import { AMPLIFY_DAMAGE_MAX } from '../stats/amplify-bonus';

export type Team = 'player' | 'enemy';
/** external = 位置由场景的受控移动推进（玩家）；world = 由 CombatWorld 推进（怪 / 木桩） */
export type EntityMotion = 'external' | 'world';
/** 怪物阶级（供万剑归宗等锁敌技能按 BOSS > 精英 > 小怪 排序） */
export type EntityRank = 'boss' | 'elite' | 'mob';

export interface BodySize {
  hw: number;
  hd: number;
  z0: number;
  z1: number;
}

export interface EntityStats {
  hp: number;
  maxHp: number;
  mp?: number;
  maxMp?: number;
  level?: number;
  physicalAtk?: number;
  magicalAtk?: number;
  /** 0..1 */
  critChance?: number;
  defense?: number;
  /**
   * 分层属性源（基础 / 装备 / buff，含属强 / 独立 / 无视 / 属抗 / 魔防…）。
   * 给了它，伤害就按 docs/design/70/formulas.md 全公式结算；缺省只用上面的扁平字段（简化公式）。
   */
  block?: StatBlock;
  /**
   * 武器部位进伤害乘区的等级（强化 / 红字增幅取较大者，0..25，上限 = AMPLIFY_DAMAGE_MAX）：最终伤害 × amplifyDamageMultiplier(weaponAmplify)（stats/amplify-bonus.ts）。
   * 规则层用 StatBlock 不含装备实例，所以由出生方（GameScene / 副本）从 Loadout 读出传入（loadout.weaponAmplifyOf）；
   * 非武器部位的强化 / 增幅不进伤害。缺省 = 0（无乘区）。
   */
  weaponAmplify?: number;
}

export interface CombatEntity {
  readonly id: number;
  kind: EntityKind;
  /** 怪物阶级（boss / elite / minion）；非怪物为 undefined */
  rank?: EntityRank;
  team: Team;
  motion: EntityMotion;
  name: string;
  pos: Vec3;
  vel: Vec3;
  facing: 1 | -1;
  onGround: boolean;
  barrier?: number;
  phaseFloor?: number;
  frontalGuard?: boolean;
  mirrorGuard?: 'near' | 'far';
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  level: number;
  physicalAtk: number;
  magicalAtk: number;
  critChance: number;
  defense: number;
  /** 分层属性源（出生时由 stats.block 带入）；伤害公式与面板重算用它 */
  block: StatBlock | undefined;
  /** 武器部位进伤害乘区的等级（出生时由 stats.weaponAmplify 带入，强化 / 红字增幅取较大者，夹在 0..AMPLIFY_DAMAGE_MAX（现 +25））：最终伤害的乘区只读它 */
  readonly weaponAmplify: number;
  /** 穿戴武器 id（来自装备栏 Loadout.weapon.itemId；武器特效引擎按此查表触发特殊效果） */
  weaponId?: string;
  relics?: readonly RelicId[];
  state: EntityState;
  /** 已处于当前状态的 tick 数 */
  stateTicks: number;
  /** 受击硬直剩余 tick（state = hit 时） */
  hitstunTicks: number;
  /** 倒地剩余 tick（state = down 时）；归零起身并获得起身无敌 */
  knockdownTicks: number;
  /** 无敌帧剩余 tick */
  invulnerableTicks: number;
  /** 霸体：受击不打断动作（由 superArmorBase / buff / 技能施放三者取或，每步重算） */
  superArmor: boolean;
  /** 固有霸体（出生自带；被破除后清零） */
  superArmorBase: boolean;
  /** 可被打破的霸体值；undefined = 不可破 */
  superArmorHits: number | undefined;
  /** 被谁抓取（抓取期间跟随抓取者） */
  grabbedById: number | undefined;
  body: BodySize;
  buffs: BuffRuntime;
  skills: SkillRuntime | undefined;
  /** 本步内最后一次受击的来源技能（表现层调试用） */
  lastHitSkillId: string | undefined;
}

export interface EntitySpawn {
  kind: EntityKind;
  rank?: EntityRank;
  name: string;
  pos: Partial<Vec3>;
  team?: Team;
  facing?: 1 | -1;
  body?: Partial<BodySize>;
  stats?: EntityStats;
  motion?: EntityMotion;
  skills?: SkillRuntime;
  superArmor?: boolean;
  superArmorHits?: number;
  /** 穿戴武器 id（如 'codex_tianji_qiankun' / 'ss_guangyan' / 'wp_tulu'） */
  weaponId?: string;
  relics?: readonly RelicId[];
}

export const DEFAULT_BODY: BodySize = { hw: 16, hd: 8, z0: 0, z1: 56 };

export function createEntity(id: number, spawn: EntitySpawn): CombatEntity {
  const stats = spawn.stats ?? { hp: 1000, maxHp: 1000 };
  const maxHp = stats.maxHp ?? stats.hp;
  // 武器增幅等级：夹在 0..AMPLIFY_DAMAGE_MAX（现 +25，与增幅上限 / 伤害乘区同步；非有限值按 0）
  const rawAmplify = stats.weaponAmplify ?? 0;
  const weaponAmplify = Number.isFinite(rawAmplify) ? Math.max(0, Math.min(AMPLIFY_DAMAGE_MAX, Math.floor(rawAmplify))) : 0;
  return {
    id,
    kind: spawn.kind,
    rank: spawn.rank,
    team: spawn.team ?? (spawn.kind === 'player' ? 'player' : 'enemy'),
    motion: spawn.motion ?? (spawn.kind === 'player' ? 'external' : 'world'),
    name: spawn.name,
    pos: { x: spawn.pos.x ?? 0, y: spawn.pos.y ?? 0, z: spawn.pos.z ?? 0 },
    vel: { x: 0, y: 0, z: 0 },
    facing: spawn.facing ?? 1,
    onGround: (spawn.pos.z ?? 0) <= 0,
    hp: Math.min(stats.hp, maxHp),
    maxHp,
    mp: stats.mp ?? 0,
    maxMp: stats.maxMp ?? stats.mp ?? 0,
    level: stats.level ?? 70,
    physicalAtk: stats.physicalAtk ?? 0,
    magicalAtk: stats.magicalAtk ?? 0,
    critChance: Math.max(0, Math.min(1, stats.critChance ?? 0)),
    defense: stats.defense ?? 0,
    block: stats.block,
    weaponAmplify,
    weaponId: spawn.weaponId,
    relics: spawn.relics,
    state: 'idle',
    stateTicks: 0,
    hitstunTicks: 0,
    knockdownTicks: 0,
    invulnerableTicks: 0,
    superArmor: spawn.superArmor ?? false,
    superArmorBase: spawn.superArmor ?? false,
    superArmorHits: spawn.superArmorHits,
    grabbedById: undefined,
    body: { ...DEFAULT_BODY, ...spawn.body },
    buffs: new BuffRuntime(),
    skills: spawn.skills,
    lastHitSkillId: undefined,
  };
}

/** 受击框（世界坐标） */
export function hurtboxOf(entity: CombatEntity): Box3 {
  return box3(entity.pos.x, entity.pos.y, entity.body.hw, entity.body.hd, entity.pos.z + entity.body.z0, entity.pos.z + entity.body.z1);
}

export function isAlive(entity: CombatEntity): boolean {
  return entity.state !== 'dead' && entity.hp > 0;
}

/** 能否接受操作输入（受控状态且没被抓取） */
export function canAct(entity: CombatEntity): boolean {
  return (entity.state === 'idle' || entity.state === 'move' || entity.state === 'jump') && entity.hitstunTicks <= 0 && entity.grabbedById === undefined && isAlive(entity);
}

export function addVelocity(entity: CombatEntity, vx: number, vy: number, vz: number): void {
  entity.vel.x += vx;
  entity.vel.y += vy;
  entity.vel.z += vz;
  if (vz > 0) entity.onGround = false;
}
