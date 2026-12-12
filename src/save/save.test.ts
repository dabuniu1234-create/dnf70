/**
 * 存档结构校验 / 修补 / 迁移 / 序列化往返 · 规则层单测（不碰任何存储）。
 * 夹具：makeSave() 用真实的 EquipmentBag + 数据表配装造一份完整存档，各用例在它上面做破坏 / 改写。
 */

import { describe, expect, it } from 'vitest';
import { EQUIPMENT_REGISTRY, LOADOUT_PRESETS, MATERIAL } from '../data/equipment';
import { EquipmentBag, type BagState } from '../sim/equipment/inventory';
import { defaultKeybinds, rebind } from '../sim/keybinds';
import {
  MAX_FATIGUE,
  MIGRATIONS,
  SAVE_SCHEMA_VERSION,
  bagFromSave,
  bagStateFromSave,
  createNewSaveData,
  defaultCharacterKeybinds,
  detectSaveVersion,
  importLegacyKeybinds,
  migrateSave,
  migrateV0ToV1,
  migrateV1ToV2,
  normalizeSaveData,
  reconcileStats,
  recordDungeonAttempt,
  recordDungeonClear,
  spendFatigue,
  statsFromPanel,
  toSaveData,
  upsertCharacter,
  validateSaveData,
  type SaveData,
} from './index';

function starterBag(characterId: string, gold = 1_000_000): EquipmentBag {
  const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 }, { gold, materials: { [MATERIAL.luyan]: 120, [MATERIAL.wuse]: 300 }, uidPrefix: `bag_${characterId}` });
  for (const [slot, instance] of Object.entries(LOADOUT_PRESETS.blue60)) {
    bag.state.items.push(instance);
    bag.equipFromBag(instance.uid, slot as never);
  }
  bag.add('wp_tulu');
  bag.add('stone_purple65');
  return bag;
}

/** 一份完整存档：剑魂（有装备 / 背包 / 通关记录）+ 狂战士（空背包） */
function makeSave(): SaveData {
  const sword = starterBag('swordmaster');
  const berserker = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 }, { gold: 500, uidPrefix: 'bag_berserker' });
  return toSaveData({
    characters: [
      {
        id: 'swordmaster',
        name: '剑神小白',
        level: 70,
        exp: 12345,
        sp: 0,
        tp: 0,
        stats: { str: 1800, int: 700, vit: 450, spr: 350, hp: 18000, mp: 9000, physAtk: 6136, magAtk: 2000, independent: 1200, pCrit: 50, mCrit: 10 },
        skillLevels: { sm_basic_1: 5, sm_badao: 26 },
        bag: sword.toJSON(),
        dungeonRecords: { 'ghost-train': { clearCount: 2, bestTimeTicks: 9000, difficultiesCleared: ['normal', 'adventure'] } },
        fatigue: 150,
        slots: ['sm_basic_1', 'sm_uppercut', null, null, null, null, null, null, null, null, null, null, null],
        keybinds: rebind(defaultKeybinds(), 'jump', 'KeyB').next,
      },
      { id: 'berserker', name: '红眼', level: 70, exp: 0, sp: 0, tp: 0, stats: { str: 2300, int: 700, vit: 550, spr: 350, hp: 26000, mp: 8000, physAtk: 6936, magAtk: 2000, independent: 1500, pCrit: 35, mCrit: 5 }, skillLevels: {}, bag: berserker.toJSON(), dungeonRecords: {}, fatigue: MAX_FATIGUE, slots: [], keybinds: defaultKeybinds() },
    ],
    settings: { volume: 0.5, quality: 'low', showDamage: false },
    meta: { createdAt: 1000, lastSavedAt: 2000, playTimeSeconds: 42 },
  });
}

describe('validateSaveData · 结构校验（不修补）', () => {
  it('完整存档通过；不是对象 / 版本不对 / 不是数组 → 拒绝并给原因', () => {
    expect(validateSaveData(makeSave()).ok).toBe(true);
    expect(validateSaveData(null)).toMatchObject({ ok: false });
    expect(validateSaveData('save')).toMatchObject({ ok: false, reason: '存档不是对象' });
    expect(validateSaveData({ ...makeSave(), schemaVersion: 1 })).toMatchObject({ ok: false, reason: expect.stringContaining(`存档版本不是 ${SAVE_SCHEMA_VERSION}`) });
    expect(validateSaveData({ ...makeSave(), items: 'x' })).toMatchObject({ ok: false });
  });

  it('引用完整性：装备 / 背包引用不存在的实例、同一实例被两个角色持有 → 拒绝', () => {
    const dangling = makeSave();
    dangling.characters[0]!.equipment.weapon = 'it_missing';
    expect(validateSaveData(dangling)).toMatchObject({ ok: false, reason: expect.stringContaining('不存在的实例 it_missing') });

    const stolen = makeSave();
    const weapon = stolen.characters[0]!.equipment.weapon!;
    stolen.characters[1]!.inventory.push(weapon);
    expect(validateSaveData(stolen)).toMatchObject({ ok: false, reason: expect.stringContaining('已被角色 swordmaster 持有') });
  });

  it('uid 重复 / 角色 id 重复 / 键位非法 / 技能槽长度不对 → 拒绝；未知字段不碍事', () => {
    const dupItem = makeSave();
    dupItem.items.push({ ...dupItem.items[0]! });
    expect(validateSaveData(dupItem)).toMatchObject({ ok: false, reason: expect.stringContaining('uid 重复') });

    const dupCharacter = makeSave();
    dupCharacter.characters.push({ ...dupCharacter.characters[1]!, inventory: [], equipment: {} });
    expect(validateSaveData(dupCharacter)).toMatchObject({ ok: false, reason: expect.stringContaining('id 重复') });

    const badKeybinds = makeSave();
    (badKeybinds.characters[0]!.keybinds as Record<string, readonly string[]>).jump = [];
    expect(validateSaveData(badKeybinds)).toMatchObject({ ok: false, reason: expect.stringContaining('keybinds 非法') });

    const badSlots = makeSave();
    badSlots.characters[0]!.slots = ['sm_basic_1'];
    expect(validateSaveData(badSlots)).toMatchObject({ ok: false, reason: expect.stringContaining('slots 应为 14 格') });

    const extra = { ...makeSave(), whatever: { nested: 1 }, characters: [{ ...makeSave().characters[0]!, hobby: '钓鱼' }] } as unknown as SaveData;
    expect(validateSaveData(extra).ok).toBe(true);
    expect('whatever' in (validateSaveData(extra) as { data: SaveData }).data).toBe(false);
  });
});

describe('normalizeSaveData · 读档修补（永不抛错）', () => {
  it('按装备保留强化充能，旧存档不要求充能字段', () => {
    const save = makeSave();
    const uid = save.characters[0]!.equipment.weapon!;
    const item = save.items.find(entry => entry.uid === uid)!;
    expect(item.enhanceCharge).toBeUndefined();
    const charged = { ...save, items: save.items.map(entry => entry.uid === uid ? { ...entry, enhanceCharge: 75 } : entry) };
    expect(validateSaveData(charged).ok).toBe(true);
    expect(normalizeSaveData(JSON.parse(JSON.stringify(charged)))!.data.items.find(entry => entry.uid === uid)?.enhanceCharge).toBe(75);
  });

  it('缺字段补默认；悬空引用删除；孤儿实例归还第一个角色背包；注册表外的 itemId 保留', () => {
    const save = makeSave();
    const sparse = JSON.parse(JSON.stringify(save)) as Record<string, unknown>;
    const characters = sparse.characters as Record<string, unknown>[];
    const first = characters[0]!;
    const second = characters[1]!;
    first.gold = -5;
    first.level = 999;
    first.fatigue = '很多';
    first.equipment = { weapon: first.equipment && typeof first.equipment === 'object' ? Object.values(first.equipment as object)[0] : '', necklace: 'it_nope', bogus_slot: 'it_nope' };
    first.inventory = [...(first.inventory as string[]), 'it_nope', (first.inventory as string[])[0]];
    (second as { keybinds: unknown }).keybinds = { jump: ['KeyB', 'F13'], bogus: ['KeyQ'] };
    const result = normalizeSaveData(sparse)!;
    const fixed = result.data.characters[0]!;
    expect(fixed.gold).toBe(0);
    expect(fixed.level).toBe(70);
    expect(fixed.fatigue).toBe(MAX_FATIGUE);
    expect(fixed.equipment.necklace).toBeUndefined();
    expect(Object.keys(fixed.equipment)).not.toContain('bogus_slot');
    expect(fixed.inventory).not.toContain('it_nope');
    expect(new Set(fixed.inventory).size).toBe(fixed.inventory.length);
    // 第二个角色的键位：非法键丢弃，其余按默认补齐
    expect(result.data.characters[1]!.keybinds.jump).toEqual(['KeyB']);
    expect('bogus' in result.data.characters[1]!.keybinds).toBe(false);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(validateSaveData(result.data).ok).toBe(true);

    // 孤儿：实例表里多出一件没人引用的 → 归还第一个角色
    const orphan = JSON.parse(JSON.stringify(save)) as SaveData;
    orphan.items.push({ uid: 'orphan_1', itemId: 'mat_wuse', enhance: 0, amplify: 0, durability: 0, count: 7, bound: false });
    const withOrphan = normalizeSaveData(orphan)!;
    expect(withOrphan.data.characters[0]!.inventory).toContain('orphan_1');
    expect(withOrphan.warnings.join('\n')).toContain('归还');

    // 数据表里没有的 itemId：保留不删（补表后自动可用）
    const unknown = JSON.parse(JSON.stringify(save)) as SaveData;
    unknown.items.push({ uid: 'future_1', itemId: 'wp_not_in_table_yet', enhance: 0, amplify: 0, durability: 100, count: 1, bound: false });
    unknown.characters[1]!.inventory.push('future_1');
    expect(validateSaveData(normalizeSaveData(unknown)!.data).ok).toBe(true);
    expect(normalizeSaveData(unknown)!.data.items.some((item) => item.itemId === 'wp_not_in_table_yet')).toBe(true);
  });

  it('uid 重复保留先出现的；nextUid 抬到该角色前缀最大序号 + 1；认不出的字段进 _legacy', () => {
    const save = JSON.parse(JSON.stringify(makeSave())) as SaveData & { surprise?: unknown };
    (save as { surprise?: unknown }).surprise = { from: 'future-version' };
    save.characters[0]!.nextUid = 1;
    save.items.push({ ...save.items[0]! });
    const result = normalizeSaveData(save)!;
    expect(result.data.items.filter((item) => item.uid === save.items[0]!.uid)).toHaveLength(1);
    const maxSerial = Math.max(...result.data.items.filter((item) => item.uid.startsWith('bag_swordmaster_')).map((item) => Number(item.uid.slice('bag_swordmaster_'.length))));
    expect(result.data.characters[0]!.nextUid).toBe(maxSerial + 1);
    expect(result.data._legacy?.surprise).toEqual({ from: 'future-version' });
  });

  it('不是当前版本对象 → null；当前版本的空对象能修成合法空档', () => {
    expect(normalizeSaveData({ foo: 1 })).toBeNull();
    expect(normalizeSaveData(null)).toBeNull();
    const empty = normalizeSaveData({ schemaVersion: SAVE_SCHEMA_VERSION })!;
    expect(empty.data).toMatchObject({ characters: [], items: [] });
    expect(validateSaveData(empty.data).ok).toBe(true);
  });
});

describe('migrateSave · 迁移链（只升不降，失败不覆盖）', () => {
  const legacy = { schemaVersion: 1, characters: { swordmaster: { characterId: 'swordmaster', keybinds: { jump: ['KeyB'] }, slots: ['sm_basic_1'] }, bogus: 1 } };

  it('旧键位档迁移到当前版本并保留键位、技能槽和 _legacy.v0', () => {
    expect(detectSaveVersion(legacy)).toBe(0);
    expect(MIGRATIONS[0]).toBe(migrateV0ToV1);
    const outcome = migrateSave(JSON.stringify(legacy));
    expect(outcome).toMatchObject({ ok: true, fromVersion: 0, migrated: true });
    if (!outcome.ok) return;
    expect(outcome.data.meta.legacyKeybindsImported).toBeUndefined();
    expect(outcome.data.characters).toHaveLength(1);
    expect(outcome.data.characters[0]).toMatchObject({ id: 'swordmaster', level: 1, keybinds: { jump: ['KeyB'] } });
    expect(outcome.data.characters[0]!.slots.slice(0, 2)).toEqual(['sm_basic_1', null]);
    expect(outcome.data.characters[0]!.slots).toHaveLength(14);
    expect(outcome.data._legacy?.v0).toEqual({ 'character:bogus': 1 });
    expect(validateSaveData(outcome.data).ok).toBe(true);
  });

  it('当前版本原样通过（migrated=false）；高于当前版本 → 拒绝且不许覆盖', () => {
    const current = JSON.stringify(makeSave());
    expect(migrateSave(current)).toMatchObject({ ok: true, fromVersion: SAVE_SCHEMA_VERSION, migrated: false });
    const newer = JSON.stringify({ ...makeSave(), schemaVersion: SAVE_SCHEMA_VERSION + 1 });
    expect(migrateSave(newer)).toMatchObject({ ok: false, overwriteAllowed: false, fromVersion: SAVE_SCHEMA_VERSION + 1 });
    expect(migrateSave('{not json')).toMatchObject({ ok: false, overwriteAllowed: false, reason: expect.stringContaining('JSON') });
    expect(migrateSave(JSON.stringify({ hello: 1 }))).toMatchObject({ ok: false, overwriteAllowed: false });
    expect(migrateSave('   ')).toMatchObject({ ok: false, overwriteAllowed: true });
  });

  it('迁移前先备份原档：备份失败 → 中止且不跑迁移；迁移函数抛错 → 拒绝覆盖；两步链按顺序执行', () => {
    const seen: string[] = [];
    const refused = migrateSave(JSON.stringify(legacy), {
      backup: (text) => {
        seen.push(text.slice(0, 5));
        return false;
      },
    });
    expect(refused).toMatchObject({ ok: false, overwriteAllowed: false, reason: expect.stringContaining('备份失败') });
    expect(seen).toHaveLength(1);

    const failing = migrateSave(JSON.stringify(legacy), { migrations: { 0: () => { throw new Error('disk on fire'); } } });
    expect(failing).toMatchObject({ ok: false, overwriteAllowed: false, reason: expect.stringContaining('disk on fire') });

    // 注入自定义链，确认步骤按版本号顺序运行。
    const order: number[] = [];
    const chain = {
      0: (raw: Record<string, unknown>) => {
        order.push(0);
        return migrateV0ToV1(raw);
      },
      1: (raw: Record<string, unknown>) => {
        order.push(1);
        return migrateV1ToV2(raw);
      },
    };
    const stepped = migrateSave(JSON.stringify(legacy), { migrations: chain });
    expect(order).toEqual([0, 1]);
    expect(stepped).toMatchObject({ ok: true, migrated: true, fromVersion: 0 });
    // 链里缺步骤 → 拒绝覆盖
    expect(migrateSave(JSON.stringify(legacy), { migrations: {} })).toMatchObject({ ok: false, overwriteAllowed: false, reason: expect.stringContaining('缺少 v0') });
  });

  it('importLegacyKeybinds：已有角色以旧档键位为准、技能槽全空时保留存档里的；没有的角色新建；只导一次', () => {
    const save = makeSave();
    const first = importLegacyKeybinds(save, legacy);
    expect(first.imported).toEqual(['swordmaster']);
    expect(first.data.characters[0]!.keybinds.jump).toEqual(['KeyB']);
    expect(first.data.characters[0]!.slots[0]).toBe('sm_basic_1');
    expect(first.data.meta.legacyKeybindsImported).toBe(true);
    expect(first.data.items).toHaveLength(save.items.length);
    // 再导一次：不再改动
    expect(importLegacyKeybinds(first.data, { characters: { berserker: { keybinds: { jump: ['KeyN'] } } } }).data).toBe(first.data);
    // 存档里没有的角色 → 新建一条空进度（键位照搬；KeyV 是宠物键的默认键，会被「冲突交换」规则换掉，所以用空闲的 KeyB）
    const fresh = importLegacyKeybinds(createNewSaveData([]), { characters: { asura: { characterId: 'asura', keybinds: { attack: ['KeyB'] } } } });
    expect(fresh.data.characters.map((character) => character.id)).toEqual(['asura']);
    expect(fresh.data.characters[0]!.keybinds.attack).toEqual(['KeyB']);
    expect(fresh.data.characters[0]!.fatigue).toBe(MAX_FATIGUE);
    expect(validateSaveData(fresh.data).ok).toBe(true);
  });
});

describe('序列化往返：EquipmentBag ⇄ SaveData', () => {
  it('toSaveData → bagFromSave → toSaveData 与原档深相等；养成状态（增幅 / 红字 / 附魔 / 耐久）不丢', () => {
    const data = makeSave();
    expect(validateSaveData(data).ok).toBe(true);
    const again = toSaveData({
      characters: data.characters.map((character) => ({ ...character, skillLevels: character.skillLevels, bag: bagStateFromSave(data, character.id)! })),
      settings: data.settings,
      meta: data.meta,
    });
    expect(again).toEqual(data);
    const weapon = data.items.find((item) => item.uid === data.characters[0]!.equipment.weapon)!;
    expect(weapon).toMatchObject({ itemId: 'wp_wanren', amplify: 0, durability: 100 });
  });

  it('重进后新增的实例不会与旧 uid 撞号；背包里的装备能穿上、能交易', () => {
    const data = makeSave();
    const bag = bagFromSave(data, 'swordmaster', EQUIPMENT_REGISTRY, { characterLevel: 70 })!;
    const added = bag.add('wp_kelaier', { redStat: 'str', amplify: 10, enchantId: 'ench_weapon_str_30' });
    expect(data.items.some((item) => item.uid === added.uid)).toBe(false);
    expect(added.uid.startsWith('bag_swordmaster_')).toBe(true);
    expect(bag.find(added.uid)).toBe(added);
    // 存档里的蓝武器在身上、屠戮之刃在背包：穿上屠戮之刃 → 蓝武器互换回背包
    const tulu = bag.list().find((item) => item.itemId === 'wp_tulu')!;
    bag.equipFromBag(tulu.uid, 'weapon');
    expect(bag.loadout.weapon?.itemId).toBe('wp_tulu');
    expect(bag.list().some((item) => item.itemId === 'wp_wanren')).toBe(true);
    // 再存一次：增幅 / 红字 / 附魔都在实例表里
    const stored = toSaveData({ characters: [{ ...data.characters[0]!, skillLevels: data.characters[0]!.skillLevels, bag: bag.toJSON() }] });
    expect(stored.items.find((item) => item.uid === added.uid)).toMatchObject({ itemId: 'wp_kelaier', amplify: 10, redStat: 'str', enchantId: 'ench_weapon_str_30' });
    expect(stored.items.find((item) => item.itemId === 'wp_wanren')?.uid).toBe(data.characters[0]!.equipment.weapon);
  });

  it('upsertCharacter：原位替换角色记录；别的角色的实例与没人引用的实例保留；只被旧记录引用的实例移除', () => {
    const data = makeSave();
    const bag = bagFromSave(data, 'berserker', EQUIPMENT_REGISTRY)!;
    const added = bag.add('acc_blue60_ring');
    const runtime = { ...data.characters[1]!, skillLevels: data.characters[1]!.skillLevels, bag: bag.toJSON() as BagState };
    const next = upsertCharacter(data, runtime);
    expect(next.characters.map((character) => character.id)).toEqual(['swordmaster', 'berserker']);
    expect(next.items.find((item) => item.uid === added.uid)?.itemId).toBe('acc_blue60_ring');
    expect(next.items.find((item) => item.uid === data.characters[0]!.equipment.weapon)).toBeDefined();
    // 剑仙卖掉了屠戮之刃再存：实例表里不再有它
    const swordBag = bagFromSave(data, 'swordmaster', EQUIPMENT_REGISTRY)!;
    swordBag.remove(swordBag.list().find((item) => item.itemId === 'wp_tulu')!.uid);
    const sold = upsertCharacter(next, { ...data.characters[0]!, skillLevels: data.characters[0]!.skillLevels, bag: swordBag.toJSON() });
    expect(sold.items.some((item) => item.itemId === 'wp_tulu')).toBe(false);
    expect(sold.items.find((item) => item.uid === added.uid)).toBeDefined();
    expect(validateSaveData(sold).ok).toBe(true);
  });

  it('createNewSaveData：新角色默认 70 级 / 满疲劳 / 默认键位；空背包合法', () => {
    const fresh = createNewSaveData([{ id: 'asura', name: '天帝', slots: defaultCharacterKeybinds('asura').slots }, { id: 'berserker', bag: starterBag('berserker').toJSON() }], 5000);
    expect(validateSaveData(fresh).ok).toBe(true);
    expect(fresh.meta).toMatchObject({ createdAt: 5000, lastSavedAt: 5000, playTimeSeconds: 0 });
    expect(fresh.characters[0]).toMatchObject({ id: 'asura', name: '天帝', level: 70, fatigue: MAX_FATIGUE, gold: 0, inventory: [] });
    expect(fresh.characters[0]!.slots).toHaveLength(14);
    expect(fresh.characters[0]!.keybinds.attack).toEqual(['KeyX']);
    expect(fresh.characters[1]!.inventory.length).toBeGreaterThan(0);
  });
});

describe('通关记录 / 疲劳 / 面板快照', () => {
  it('通关：clearCount +1、最快用时、难度去重；失败 / 退出不改记录', () => {
    let record = recordDungeonClear(undefined, { difficulty: 'normal', ticks: 9000 });
    record = recordDungeonClear(record, { difficulty: 'normal', ticks: 12000 });
    record = recordDungeonClear(record, { difficulty: 'king', ticks: 7000 });
    record = recordDungeonAttempt(record, { difficulty: 'king', ticks: 100, cleared: false });
    expect(record).toEqual({ clearCount: 3, bestTimeTicks: 7000, difficultiesCleared: ['normal', 'king'] });
    expect(recordDungeonAttempt(undefined, { difficulty: 'king', ticks: 100, cleared: false })).toEqual({ clearCount: 0, bestTimeTicks: 0, difficultiesCleared: [] });
  });

  it('疲劳扣到 0 为止；面板快照与重算结果比对：以重算为准、列出不一致字段', () => {
    expect(spendFatigue(10, 6)).toBe(4);
    expect(spendFatigue(3, 6)).toBe(0);
    const saved = { str: 1800, int: 700, vit: 450, spr: 350, hp: 18000, mp: 9000, physAtk: 6136, magAtk: 2000, independent: 1200, pCrit: 50, mCrit: 10 };
    const recomputed = { ...saved, physAtk: 7000, hp: 18100 };
    const result = reconcileStats(saved, recomputed);
    expect(result.mismatched).toEqual(['physAtk']);
    expect(result.stats.physAtk).toBe(7000);
    expect(statsFromPanel({ str: 1800.4, int: 700, vit: 450, spr: 350, hp: 18000, mp: 9000, physicalAtk: 6136, magicalAtk: 2000, independent: 1200, pcrit: 0.5, mcrit: 0.1 } as never)).toMatchObject({ str: 1800, physAtk: 6136, pCrit: 50, mCrit: 10 });
  });
});
