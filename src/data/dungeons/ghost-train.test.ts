/**
 * 副本数据自洽守护（幽灵列车 + 怪物表）：引用闭合、房间流程合法、门槛 / 难度 / 评分口径、可玩登记表与选图注册表一致。
 * 值本身（伤害 / 时长 / 平衡）由 src/sim/dungeon 的单测与无头回归守护，这里只查「数据不会让框架崩或卡死」。
 */

import { describe, expect, it } from 'vitest';
import { SLOT_COUNT } from '../../sim/combat/skills';
import { createDungeonRun } from '../../sim/dungeon-run';
import { DUNGEON_LIST, PLAYABLE_DUNGEONS, getPlayableDungeon } from './index';
import { GHOST_TRAIN } from './ghost-train';
import { ALL_MONSTER_SKILLS, GHOST_TRAIN_MONSTERS, MONSTER_REGISTRY, getMonster } from '../monsters';
import { MONSTER_ATK_SCALE } from '../monsters/ghost-train';
import { STATUS_BUFFS } from '../monsters/statuses';

const skillIds = new Set(ALL_MONSTER_SKILLS.map((skill) => skill.id));

describe('幽灵列车 · 副本数据', () => {
  it('实战与模拟路线等长，首房后均有精英，最后一房是 Boss 房且没有门', () => {
    expect(GHOST_TRAIN.rooms).toHaveLength(createDungeonRun('ghost-train').rooms.length);
    GHOST_TRAIN.rooms.forEach((room, index) => {
      const hasElite = room.waves.some(w => w.spawns.some(s => s.elite ?? (getMonster(s.monsterId)?.grade === 'named')));
      expect(hasElite, room.id).toBe(index > 0);
      expect(room.waves.length, room.id).toBeGreaterThan(0);
      expect(new Set(room.grid ? [`${room.grid.col},${room.grid.row}`] : []).size, room.id).toBe(1);
      if (index < GHOST_TRAIN.rooms.length - 1) {
        expect(room.kind, room.id).not.toBe('boss');
        const side = ['right', 'up', 'right', 'right', 'down', 'right'][index];
        expect(room.doors, room.id).toEqual([{ side, to: index + 1 }]);
      } else {
        expect(room.kind, room.id).toBe('boss');
        expect(room.doors, room.id).toEqual([]);
      }
    });
    const cells = GHOST_TRAIN.rooms.map((room) => `${room.grid.col},${room.grid.row}`);
    expect(new Set(cells).size).toBe(GHOST_TRAIN.rooms.length);
    // 每间房都要有雾（幽灵列车的标志性机制）
    for (const room of GHOST_TRAIN.rooms) expect(room.hazard?.type, room.id).toBe('fog');
  });

  it('引用闭合：刷怪 id / Boss 计划的怪物 id 都在怪物表里；怪物的技能 id 都在技能表里；技能槽 7 格且第 0 格之外的引用可解析', () => {
    for (const room of GHOST_TRAIN.rooms) {
      for (const wave of room.waves) {
        for (const spawn of wave.spawns) expect(MONSTER_REGISTRY.has(spawn.monsterId), `${room.id} 刷 ${spawn.monsterId}`).toBe(true);
      }
    }
    const bossId = GHOST_TRAIN.boss?.monsterId;
    expect(bossId).toBeDefined();
    expect(getMonster(bossId!)?.grade).toBe('boss');
    // Boss 房确实刷的是 Boss 计划里的那只
    const bossRoom = GHOST_TRAIN.rooms.at(-1)!;
    expect(bossRoom.waves.some((wave) => wave.spawns.some((spawn) => spawn.monsterId === bossId))).toBe(true);
    expect(GHOST_TRAIN.bossName).toBe(getMonster(bossId!)!.name);

    for (const monster of GHOST_TRAIN_MONSTERS) {
      // 怪物表沿用 7 格写法（普攻 + 6），SkillRuntime 建运行时自动补空到 SLOT_COUNT
      expect([7, SLOT_COUNT], monster.id).toContain(monster.skills.length);
      for (const slot of monster.skills) if (slot) expect(skillIds.has(slot), `${monster.id} 技能 ${slot}`).toBe(true);
      for (const value of Object.values(monster.resist ?? {})) expect(value, monster.id).toBeGreaterThanOrEqual(0);
      for (const value of Object.values(monster.resist ?? {})) expect(value, monster.id).toBeLessThanOrEqual(1);
      expect((monster.greybox.body >>> 0) <= 0xffffff, monster.id).toBe(true);
    }
    expect(new Set(GHOST_TRAIN_MONSTERS.map((monster) => monster.id)).size).toBe(GHOST_TRAIN_MONSTERS.length);
    for (const monster of GHOST_TRAIN_MONSTERS) expect(getMonster(monster.id)).toBe(monster);
  });

  it('行为参数齐全（缺了会走默认值甚至不触发）：自爆 / 尸爆 / 龙卷 / 召唤 / 回血 / 假死', () => {
    const need = (id: string, keys: readonly string[]): void => {
      const monster = getMonster(id);
      if (!monster) throw new Error(`怪物表缺少 ${id}`);
      for (const key of keys) expect(monster.behaviorParams?.[key], `${id}.${key}`).toBeDefined();
    };
    need('gt_bomb_ghost', ['fuseTicks', 'radius', 'damageFlat', 'z1']);
    need('gt_sarcophagus_nen', ['radius', 'telegraphTicks', 'damageFlat']);
    need('gt_sarcophagus_loli', ['radius', 'ticks', 'vx', 'damageFlat', 'hitInterval', 'telegraphTicks']);
    need('gt_sarcophagus_slayer', ['hpPct', 'delayTicks']);
    need('gt_captain', ['everyTicks', 'invulnTicks', 'counts', 'monsterId']);
    need('gt_seal_pillar', ['everyTicks', 'hpPct']);
    need('gt_dark_spirit', ['everyTicks', 'possessEveryTicks', 'possessSkillId']);
    // 召唤物存在且 noLoot；自爆 / 回血 / 假死行为各就各位
    const captain = getMonster('gt_captain')!;
    expect(MONSTER_REGISTRY.has(String(captain.behaviorParams?.monsterId))).toBe(true);
    expect(getMonster('gt_bomb_ghost')).toMatchObject({ noLoot: true, behaviors: expect.arrayContaining(['explode']) });
    expect(getMonster('gt_seal_pillar')).toMatchObject({ noLoot: true, behaviors: expect.arrayContaining(['stationary', 'healBoss']) });
    expect(getMonster('gt_sarcophagus_slayer')!.behaviors).toContain('reviveOnce');
    expect(String(captain.behaviorParams?.counts).split(',').map(Number)).toEqual([1, 3, 6]);
    // 船长召唤技的 id 是自己的附身技
    expect(skillIds.has(String(getMonster('gt_dark_spirit')!.behaviorParams?.possessSkillId))).toBe(true);
    // 给玩家上异常的技能 debuffId 都在异常 buff 表里
    const buffIds = new Set(STATUS_BUFFS.map((buff) => buff.id));
    for (const skill of ALL_MONSTER_SKILLS) if (skill.hit?.debuffId) expect(buffIds.has(skill.hit.debuffId), skill.id).toBe(true);
  });

  it('校准口径：布鲁 10 000 血 / 物防 20 000（与训练场木桩一致）；怪物攻击 = 基准 × 0.8；普通怪 HP 120~950、绿名 1600~1900', () => {
    const bru = getMonster('gt_bru')!;
    expect(bru.stats.hp).toBe(10_000);
    expect(bru.stats.defense).toBe(20_000);
    expect(MONSTER_ATK_SCALE).toBe(0.8);
    expect(bru.stats.physicalAtk).toBe(Math.round(1700 * MONSTER_ATK_SCALE));
    for (const monster of GHOST_TRAIN_MONSTERS) {
      if (monster.grade === 'normal') expect(monster.stats.hp, monster.id).toBeGreaterThanOrEqual(120);
      if (monster.grade === 'normal') expect(monster.stats.hp, monster.id).toBeLessThanOrEqual(950);
      if (monster.grade === 'named') expect(monster.stats.hp, monster.id).toBeGreaterThanOrEqual(1600);
    }
  });

  it('门槛 / 难度 / 评分：五档难度都有门槛（等级 65 / 疲劳 6 / 无抗魔）；评分阈值降序、最高档 ≤ 积分上限 140 且最低档 > 基础分 40', () => {
    expect(GHOST_TRAIN.entryLevel).toBe(65);
    expect(GHOST_TRAIN.difficulties).toEqual(['normal', 'adventure', 'warrior', 'king', 'hero']);
    for (const difficulty of GHOST_TRAIN.difficulties) {
      const gate = GHOST_TRAIN.gates[difficulty];
      expect(gate, difficulty).toBeDefined();
      expect(gate!.level).toBe(65);
      expect(gate!.fatigue).toBe(6);
      expect(gate!.antiMagic).toBeUndefined(); // 远古本无抗魔门槛
    }
    const points = GHOST_TRAIN.scoring.ranks.map((rank) => rank.points);
    expect(points[0]).toBeLessThanOrEqual(140);
    expect(points.at(-1)).toBeGreaterThan(40);
    expect(points).toEqual([...points].sort((a, b) => b - a));
    expect(GHOST_TRAIN.scoring.ranks.map((rank) => rank.grade)).toEqual(['SSS', 'SS', 'S', 'A', 'B']);
    expect(GHOST_TRAIN.scoring.parTimeTicks).toBe(8 * 60 * 60);
    expect(GHOST_TRAIN.lootTableId).toBe('ghost-train');
    expect(GHOST_TRAIN.mechanicId).toBe('ghost-train');
  });

  it('Boss 计划：两阶段（50% 换阶段）、封印柱只在阶段 1、冲击波只在阶段 2 且可破招；特殊技 id 不重复', () => {
    const boss = GHOST_TRAIN.boss!;
    expect(boss.phases.map((phase) => phase.untilHpPct)).toEqual([50, 0]);
    expect(boss.phases.at(-1)?.untilHpPct).toBe(0);
    const byId = new Map(boss.specials.map((special) => [special.id, special]));
    expect([...byId.keys()]).toEqual(['pillars', 'fist', 'shockwave']);
    expect(byId.get('pillars')?.phases).toEqual([0]);
    expect(byId.get('shockwave')?.phases).toEqual([1]);
    expect(byId.get('fist')?.phases).toEqual([0, 1]);
    for (const special of boss.specials) {
      expect(special.cooldownTicks, special.id).toBeGreaterThan(0);
      expect(special.skillId ?? special.effect, special.id).toBeTruthy();
      if (special.skillId) expect(skillIds.has(special.skillId), special.id).toBe(true);
    }
    expect((byId.get('shockwave')?.breakHits ?? 0)).toBeGreaterThan(0);
    expect(byId.get('shockwave')?.telegraphTicks).toBeGreaterThan(0);
  });
});

describe('可玩副本登记表', () => {
  it('PLAYABLE_DUNGEONS 的 id 都在选图注册表里，名称 / Boss / 等级一致；getPlayableDungeon 未实装的返回 undefined', () => {
    const listed = new Map(DUNGEON_LIST.map((dungeon) => [dungeon.id, dungeon]));
    expect(Object.keys(PLAYABLE_DUNGEONS)).toEqual(['ghost-train']);
    for (const [id, playable] of Object.entries(PLAYABLE_DUNGEONS)) {
      const entry = listed.get(id as Parameters<typeof listed.get>[0]);
      expect(entry, id).toBeDefined();
      expect(entry!.name, id).toBe(playable.name);
      expect(entry!.bossName, id).toBe(playable.bossName);
      expect(entry!.recommendedLevel, id).toBe(playable.entryLevel);
      expect(entry!.subtitle, id).toBe(playable.subtitle);
      expect(entry!.greybox, id).toEqual(playable.greybox);
    }
    expect(getPlayableDungeon('ghost-train')).toBe(GHOST_TRAIN);
    expect(getPlayableDungeon('pirates-train')).toBeUndefined();
    expect(getPlayableDungeon('nope')).toBeUndefined();
    // 选图注册表的 stub 状态由 registries.test.ts 守护；实装一本后在 PLAYABLE_DUNGEONS 登记，不要改那边的 id
    expect(listed.get('ghost-train')?.id).toBe('ghost-train');
  });
});
