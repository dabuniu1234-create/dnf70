import { EquipmentBag } from '../sim/equipment/inventory';
import { describe, expect, it } from 'vitest';
import { createDungeonRun } from '../sim/dungeon-run';
import { DUNGEON_LIST, getDungeon } from '../data/dungeons';
import { EQUIPMENT_REGISTRY } from '../data/equipment/catalog';
import { createRng } from '../sim/rng';
import {
  FLOW_SCENE,
  launchFor,
  listDungeonEntries,
  MAX_FATIGUE,
  objectiveFor,
  readGameLaunch,
  prepareClearRewards,
  rollClearRewards,
  rollDrops,
  resultGrade,
  scoreRun,
  TOWN_NPCS,
  TRAINING_ENTRY,
  TRAINING_LAUNCH,
  type DungeonEntry,
} from './flow-data';

describe('flow-data（UI 流程占位数据）', () => {
  it('进本条目 = 训练场 + 数据表里的全部地下城；名称 / 等级 / 疲劳 / Boss 都来自数据表', () => {
    const entries = listDungeonEntries();
    expect(entries.length).toBe(1 + DUNGEON_LIST.length);
    expect(entries[0]).toBe(TRAINING_ENTRY);
    for (const dungeon of DUNGEON_LIST) {
      const entry = entries.find((e) => e.id === dungeon.id);
      expect(entry?.name).toBe(dungeon.name);
      expect(entry?.fatigue).toBe(dungeon.fatigue);
      expect(entry?.recommendedLevel).toBe(dungeon.recommendedLevel);
      expect(entry?.bossName).toBe(dungeon.bossName);
      expect(entry?.roomCount).toBe(createDungeonRun(dungeon.id).rooms.length);
    }
  });

  it('readGameLaunch：缺省回退训练场；非法字段逐项回退；合法字段保留', () => {
    expect(readGameLaunch(undefined)).toBe(TRAINING_LAUNCH);
    const ghost = getDungeon('ghost-train');
    const launch = readGameLaunch({ characterId: 'berserker', characterName: '红眼', dungeonId: 'ghost-train', roomCount: -3, clearKills: 'x' });
    expect(launch.characterId).toBe('berserker');
    expect(launch.characterName).toBe('红眼');
    expect(launch.mode).toBe('dungeon');
    expect(launch.dungeonName).toBe(ghost?.name);
    expect(launch.fatigueCost).toBe(ghost?.fatigue);
    expect(launch.roomCount).toBe(1);
    expect(launch.clearKills).toBe(10);
    const bad = readGameLaunch({ characterId: 'nope', dungeonId: 'nope', category: 'weird' });
    expect(bad.characterId).toBe('swordmaster');
    expect(bad.dungeonId).toBe(TRAINING_ENTRY.id);
    expect(bad.category).toBe('training');
  });

  it('launchFor：副本扣疲劳、训练场不扣；目标文案带击倒数', () => {
    const entry: DungeonEntry = listDungeonEntries()[1]!;
    const launch = launchFor(entry, 'asura', '天帝');
    expect(launch.mode).toBe('dungeon');
    expect(launch.fatigueCost).toBe(entry.fatigue);
    expect(launch.objective).toBe(objectiveFor(entry));
    const training = launchFor(TRAINING_ENTRY, 'asura', '天帝');
    expect(training.fatigueCost).toBe(0);
    expect(training.objective).toContain(String(TRAINING_ENTRY.clearKills));
  });

  it('评分：未通关 F；通关按用时 / 连击加分定级', () => {
    expect(scoreRun({ cleared: false, elapsedTicks: 600, maxCombo: 99 }).grade).toBe('F');
    expect(scoreRun({ cleared: true, elapsedTicks: 60 * 30, maxCombo: 40 })).toMatchObject({ grade: 'S', total: 100 });
    expect(scoreRun({ cleared: true, elapsedTicks: 60 * 100, maxCombo: 20 })).toMatchObject({ grade: 'A', total: 82 });
    expect(scoreRun({ cleared: true, elapsedTicks: 60 * 200, maxCombo: 8 })).toMatchObject({ grade: 'B', total: 66 });
    expect(scoreRun({ cleared: true, elapsedTicks: 60 * 500, maxCombo: 1 })).toMatchObject({ grade: 'C', total: 50 });
  });

  it('掉落：失败无掉落，S 三倍、A 两倍', () => {
    expect(rollDrops('normal', 'F')).toEqual([]);
    expect(rollDrops('otherworld', 'S')[0]?.count).toBe(3);
    expect(rollDrops('otherworld', 'A')[0]?.count).toBe(2);
    expect(rollDrops('otherworld', 'B')[0]?.count).toBe(1);
  });

  it('通关随机翻牌奖励：失败无掉落，通关含随机材料与 0~2 件平衡装备（异界图高概率出异界防具）', () => {
    const rng = createRng(777);
    expect(rollClearRewards('normal', 'F', rng, EQUIPMENT_REGISTRY)).toEqual([]);
    let maxEquip = 0;
    let doubleCount = 0;
    let normalSs = 0;
    const seenEquips = new Set<string>();
    for (let i = 0; i < 600; i++) {
      const rewards = rollClearRewards('normal', 'S', rng, EQUIPMENT_REGISTRY, 'berserker');
      const equips = rewards.filter((r) => r.kind === 'equipment');
      expect(equips.length).toBeLessThanOrEqual(2);
      if (equips.length > maxEquip) maxEquip = equips.length;
      if (equips.length === 2) doubleCount++;
      const ids = equips.map((r) => r.itemId);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) {
        if (!id) continue;
        seenEquips.add(id);
        if (EQUIPMENT_REGISTRY.items.get(id)?.rarity === 'ss') normalSs++;
      }
    }
    expect(maxEquip).toBe(2);
    expect(doubleCount / 600).toBeLessThan(0.1);
    expect(normalSs / 600).toBeLessThan(0.04);
    expect(seenEquips.size).toBeGreaterThan(40);

    // 异界图翻牌应以异界防具/散件为主
    let ovEquip = 0;
    let ovBrave = 0;
    for (let i = 0; i < 300; i++) {
      const rewards = rollClearRewards('otherworld', 'S', rng, EQUIPMENT_REGISTRY, 'berserker');
      for (const r of rewards.filter((x) => x.kind === 'equipment')) {
        ovEquip++;
        if (EQUIPMENT_REGISTRY.items.get(r.itemId!)?.rarity === 'brave') ovBrave++;
      }
    }
    expect(ovBrave / ovEquip).toBeGreaterThan(0.5);
  });

  it('场景键与疲劳上限是稳定常量', () => {
    expect(FLOW_SCENE).toEqual({ menu: 'Menu', town: 'Town', game: 'Game' });
    expect(MAX_FATIGUE).toBeGreaterThan(0);
  });

  it('城镇 NPC 清单包含 8 位且 id 唯一', () => {
    expect(TOWN_NPCS.length).toBe(8);
    expect(new Set(TOWN_NPCS.map((n) => n.id)).size).toBe(8);
  });
});

it('四张暗牌只发放选中的一整组奖励，非法下标和重复翻牌不发奖', () => {
  const rng = createRng(777);
  const expected = Array.from({ length: 4 }, () => rollClearRewards('normal', 'S', rng, EQUIPMENT_REGISTRY));
  const bag = EquipmentBag.create(EQUIPMENT_REGISTRY);
  const deck = prepareClearRewards('normal', 'S', createRng(777), EQUIPMENT_REGISTRY);
  expect(deck.count).toBe(4);
  expect(deck.claim(-1, bag)).toEqual([]);
  expect(bag.list()).toHaveLength(0);
  expect(bag.wallet.materials).toEqual({});
  expect(deck.claim(2, bag)).toEqual(expected[2]);
  expect(deck.claim(2, bag)).toEqual([]);
  expect(deck.claim(1, bag)).toEqual([]);
  const chosen = expected[2]!;
  expect(bag.wallet.materials).toEqual(Object.fromEntries(chosen.filter((item) => item.kind === 'material').map((item) => [item.itemId, item.count])));
  expect(bag.list().map((item) => item.itemId)).toEqual(chosen.filter((item) => item.kind === 'equipment').map((item) => item.itemId));
  expect(prepareClearRewards('training', 'S', rng, EQUIPMENT_REGISTRY).count).toBe(1);
  expect(prepareClearRewards('normal', 'F', rng, EQUIPMENT_REGISTRY).count).toBe(0);
});

it('结算展示副本字母评级，旧翻牌档位不受影响', () => {
  const stats = { elapsedTicks: 3600, maxCombo: 30, hitsTaken: 5 };
  const score = scoreRun({ cleared: true, ...stats });
  expect(resultGrade('ghost-train', score, stats)).toBe('SSS');
  expect(resultGrade('ghost-train', score, { ...stats, hitsTaken: 6 })).toBe('SS');
  expect(resultGrade('ghost-train', score, { ...stats, maxCombo: 10, hitsTaken: 12 })).toBe('S');
  expect(resultGrade('pirates-train', score, stats)).toBe('SSS');
  expect(score.grade).toBe('S');
});
