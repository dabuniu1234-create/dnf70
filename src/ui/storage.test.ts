/**
 * 存档的持久化适配器（src/ui/storage.ts）：写入顺序（先备份后主档）、损坏 / 新版本不覆盖、从备份恢复、
 * 旧键位档并入、SaveStore 的「背包 → 存档 → 重进读回」。全部用 MemoryStorage，不碰真实浏览器存储。
 */

import { describe, expect, it } from 'vitest';
import { EQUIPMENT_REGISTRY, LOADOUT_PRESETS, MATERIAL } from '../data/equipment';
import { EquipmentBag, type BagState } from '../sim/equipment/inventory';
import { SLOT_COUNT } from '../sim/combat/skills';
import { MAX_CHARACTERS, PREVIOUS_SAVE_STORAGE_KEY, SAVE_BACKUP_KEY, SAVE_SCHEMA_VERSION, SAVE_STORAGE_KEY, validateSaveData, type SaveData } from '../save';
import { createEpic12Bag } from './inventory-data';
import { createInitialWardrobeState } from '../data/cash-shop';
import { createKeybindStore } from './keybind-store';
import {
  MemoryStorage,
  SAVE_CORRUPT_KEY,
  SaveStore,
  clearSave,
  loadSave,
  writeSave,
  type SaveLoadResult,
  type SaveWriteResult,
  type StorageLike,
} from './storage';

const LEGACY_KEY = 'dnf70.keybinds.v2';
const NOW = 1_700_000_000_000;

describe('本地角色位', () => {
  const open = (storage: MemoryStorage) => new SaveStore({ storage, registry: EQUIPMENT_REGISTRY, now: () => NOW });
  const spec = (name: string) => (id: string) => ({ id, name, classId: 'berserker', bag: createEpic12Bag('berserker', id).toJSON() });

  it('读取 v1 浏览器存档，保留旧的角色 ID、装备、金币和通关记录', () => {
    const storage = new MemoryStorage();
    const current = sampleSave();
    const old = JSON.stringify({
      ...current,
      schemaVersion: 1,
      characters: current.characters.map(({ classId: _classId, ...profile }) => profile),
    });
    storage.setItem(PREVIOUS_SAVE_STORAGE_KEY, old);
    const store = open(storage);
    expect(store.load).toMatchObject({ status: 'loaded', fromVersion: 1, migrated: true });
    expect(store.data.characters).toEqual(current.characters);
    expect(store.data.items).toEqual(current.items);
    expect(storage.getItem(PREVIOUS_SAVE_STORAGE_KEY)).toBe(old);
    expect(open(storage).load).toMatchObject({ status: 'loaded', migrated: false });
  });

  it('分开保存同职业角色的背包、疲劳和扩展进度，并拒绝第六个角色和重名', () => {
    const storage = new MemoryStorage();
    const store = open(storage);
    for (let n = 1; n <= MAX_CHARACTERS; n++) expect(store.createProfile(spec(`角色${n}`)).ok).toBe(true);
    const [first, second] = store.characterIds() as [string, string, ...string[]];
    expect(store.bagFor(first).loadout.weapon?.uid).not.toBe(store.bagFor(second).loadout.weapon?.uid);
    store.bagFor(first).spendGold(123);
    store.setFatigue(first, 126);
    store.patch(first, {
      quests: { active: { q_selia_linus: { progress: [1] } }, completed: {}, exp: 20 },
      wardrobe: { ...createInitialWardrobeState(), cera: 1234 },
      skillLevels: { bz_bengshan: 5 }, commandLocks: { bz_bengshan: true },
    });
    expect(store.flushIfDirty()?.ok).toBe(true);

    const reloaded = open(storage);
    expect(reloaded.characterIds()).toHaveLength(5);
    expect(reloaded.bagFor(second).wallet.gold - reloaded.bagFor(first).wallet.gold).toBe(123);
    expect(reloaded.progressOf(first)).toMatchObject({ fatigue: 126, quests: { exp: 20 }, wardrobe: { cera: 1234 }, skillLevels: { bz_bengshan: 5 }, commandLocks: { bz_bengshan: true } });
    expect(reloaded.progressOf(second)).toMatchObject({ fatigue: 156, skillLevels: {} });
    expect(reloaded.createProfile(spec('第六人'))).toMatchObject({ ok: false, reason: expect.stringContaining('已满') });
    const empty = open(new MemoryStorage());
    empty.createProfile(spec('角色A'));
    expect(empty.createProfile(spec('角色ａ'))).toMatchObject({ ok: false, reason: expect.stringContaining('同名') });
  });

  it('旧页面不能覆盖另一页面建立的角色，写入失败也不占用角色位', () => {
    const storage = new MemoryStorage();
    const first = open(storage);
    const stale = open(storage);
    expect(first.createProfile(spec('先写角色')).ok).toBe(true);
    expect(stale.createProfile(spec('旧页角色'))).toMatchObject({ ok: false, reason: expect.stringContaining('另一个游戏页面') });
    expect(stale.characterIds()).toHaveLength(0);
    expect(open(storage).data.characters.map((character) => character.name)).toEqual(['先写角色']);
  });
});

function starterBag(characterId: string): BagState {
  const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 }, { gold: 1_000_000, materials: { [MATERIAL.luyan]: 120 }, uidPrefix: `bag_${characterId}` });
  for (const [slot, instance] of Object.entries(LOADOUT_PRESETS.blue60)) {
    bag.state.items.push(instance);
    bag.equipFromBag(instance.uid, slot as never);
  }
  return bag.toJSON();
}

function sampleSave(): SaveData {
  const store = new SaveStore({ storage: new MemoryStorage(), registry: EQUIPMENT_REGISTRY, now: () => NOW, newCharacter: (id) => ({ id, bag: starterBag(id) }) });
  store.bagFor('swordmaster').add('wp_tulu');
  store.bagFor('swordmaster').spendGold(250);
  store.recordDungeonRun('swordmaster', { dungeonId: 'ghost-train', difficulty: 'normal', ticks: 8000, cleared: true });
  const flushed = store.flush();
  expect(flushed.ok).toBe(true);
  return flushed.data;
}

const read = (storage: StorageLike, key: string): unknown => JSON.parse(storage.getItem(key) ?? 'null');

describe('writeSave · 先备份后写主档', () => {
  it('第一次写：没有旧档 → 不产生备份；第二次写：备份 = 上一次的主档原文', () => {
    const storage = new MemoryStorage();
    const first = writeSave(sampleSave(), storage, NOW);
    expect(first).toMatchObject({ ok: true, backupWritten: false });
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBeNull();
    expect(read(storage, SAVE_STORAGE_KEY)).toMatchObject({ schemaVersion: SAVE_SCHEMA_VERSION, meta: { lastSavedAt: NOW } });

    const changed: SaveData = { ...first.data, settings: { ...first.data.settings, volume: 0.1 } };
    const second = writeSave(changed, storage, NOW + 1000);
    expect(second).toMatchObject({ ok: true, backupWritten: true });
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBe(JSON.stringify(first.data));
    expect(read(storage, SAVE_STORAGE_KEY)).toMatchObject({ settings: { volume: 0.1 }, meta: { lastSavedAt: NOW + 1000 } });
  });

  it('备份写不进去 → 不写主档（原档不变）；主档写失败 → 返回失败，原档与备份都在', () => {
    const original = sampleSave();
    const prepared = new MemoryStorage();
    writeSave(original, prepared, NOW);

    const backupFails: StorageLike = {
      getItem: (key) => prepared.getItem(key),
      setItem: (key, value) => {
        if (key === SAVE_BACKUP_KEY) throw new Error('QuotaExceeded');
        prepared.setItem(key, value);
      },
      removeItem: (key) => prepared.removeItem(key),
    };
    const refused = writeSave({ ...original, meta: { ...original.meta, playTimeSeconds: 99 } }, backupFails, NOW + 1);
    expect(refused).toMatchObject({ ok: false, backupWritten: false, reason: expect.stringContaining('备份') });
    expect(read(prepared, SAVE_STORAGE_KEY)).toMatchObject({ meta: { playTimeSeconds: 0 } });

    const mainFails: StorageLike = {
      getItem: (key) => prepared.getItem(key),
      setItem: (key, value) => {
        if (key === SAVE_STORAGE_KEY) throw new Error('QuotaExceeded');
        prepared.setItem(key, value);
      },
      removeItem: (key) => prepared.removeItem(key),
    };
    const failed = writeSave({ ...original, meta: { ...original.meta, playTimeSeconds: 99 } }, mainFails, NOW + 1);
    expect(failed).toMatchObject({ ok: false, backupWritten: true, reason: expect.stringContaining('写入存档失败') });
    expect(read(prepared, SAVE_STORAGE_KEY)).toMatchObject({ meta: { playTimeSeconds: 0 } });
    expect(read(prepared, SAVE_BACKUP_KEY)).toMatchObject({ meta: { playTimeSeconds: 0 } });
  });

  it('现有主档损坏 → 原文隔离到 dnf70.save.corrupt，已有的好备份不动；来自更新版本 → 拒绝覆盖；不合法的数据不写', () => {
    const storage = new MemoryStorage();
    const good = sampleSave();
    writeSave(good, storage, NOW);
    writeSave({ ...good, meta: { ...good.meta, playTimeSeconds: 5 } }, storage, NOW + 1);
    const goodBackup = storage.getItem(SAVE_BACKUP_KEY);
    storage.setItem(SAVE_STORAGE_KEY, '{{{ 坏档');

    const result: SaveWriteResult = writeSave({ ...good, meta: { ...good.meta, playTimeSeconds: 9 } }, storage, NOW + 2);
    expect(result.ok).toBe(true);
    expect(storage.getItem(SAVE_CORRUPT_KEY)).toBe('{{{ 坏档');
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBe(goodBackup);
    expect(read(storage, SAVE_STORAGE_KEY)).toMatchObject({ meta: { playTimeSeconds: 9 } });

    const invalid = writeSave({ ...good, items: 'nope' } as unknown as SaveData, storage, NOW + 3);
    expect(invalid).toMatchObject({ ok: false, reason: expect.stringContaining('不合法') });
    expect(writeSave(good, null, NOW)).toMatchObject({ ok: false, reason: expect.stringContaining('本地存储') });

    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify({ ...good, schemaVersion: SAVE_SCHEMA_VERSION + 1 }));
    const newer = writeSave(good, storage, NOW + 4);
    expect(newer).toMatchObject({ ok: false, reason: expect.stringContaining('更新的版本') });
    expect(read(storage, SAVE_STORAGE_KEY)).toMatchObject({ schemaVersion: SAVE_SCHEMA_VERSION + 1 });
  });

  it('clearSave 清掉主档 / 备份 / 隔离档，旧键位档不动', () => {
    const storage = new MemoryStorage();
    writeSave(sampleSave(), storage, NOW);
    storage.setItem(SAVE_CORRUPT_KEY, 'x');
    storage.setItem(LEGACY_KEY, '{}');
    clearSave(storage);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBeNull();
    expect(storage.getItem(SAVE_CORRUPT_KEY)).toBeNull();
    expect(storage.getItem(LEGACY_KEY)).toBe('{}');
  });
});

describe('loadSave · 读档（永不抛错）', () => {
  it('没有存档 → empty；读回写进去的档；存储不可用 → unavailable', () => {
    expect(loadSave(new MemoryStorage()).status).toBe('empty');
    const storage = new MemoryStorage();
    const written = writeSave(sampleSave(), storage, NOW);
    const loaded: SaveLoadResult = loadSave(storage);
    expect(loaded).toMatchObject({ status: 'loaded', data: written.data, migrated: false, recoveredFromBackup: false, repaired: [] });
    const unavailable = loadSave(null);
    expect(unavailable).toMatchObject({ status: 'unavailable', data: null });
  });

  it('主档损坏 + 有备份 → 从备份恢复；没有备份 → corrupt（不当空档）', () => {
    const storage = new MemoryStorage();
    const first = writeSave(sampleSave(), storage, NOW).data;
    writeSave({ ...first, meta: { ...first.meta, playTimeSeconds: 7 } }, storage, NOW + 1);
    storage.setItem(SAVE_STORAGE_KEY, 'not json at all');
    const recovered = loadSave(storage);
    expect(recovered).toMatchObject({ status: 'loaded', recoveredFromBackup: true, reason: expect.stringContaining('备份恢复') });
    expect(recovered.data?.meta.playTimeSeconds).toBe(0);

    const lonely = new MemoryStorage();
    lonely.setItem(SAVE_STORAGE_KEY, 'garbage');
    expect(loadSave(lonely)).toMatchObject({ status: 'corrupt', data: null });
    // 损坏档的内容缺字段（是 JSON 但结构残缺）→ 同样走修补 / 拒绝，而不是抛错
    const sparse = new MemoryStorage();
    sparse.setItem(SAVE_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, characters: [{ id: 'swordmaster' }], items: [] }));
    const repaired = loadSave(sparse);
    expect(repaired.status).toBe('loaded');
    expect(repaired.data?.characters[0]).toMatchObject({ id: 'swordmaster', level: 70, gold: 0 });
    expect(repaired.repaired.length).toBeGreaterThan(0);
  });

  it('主档来自更新版本 → newer-version，原档一个字节不动', () => {
    const storage = new MemoryStorage();
    const newerText = JSON.stringify({ ...sampleSave(), schemaVersion: SAVE_SCHEMA_VERSION + 1 });
    storage.setItem(SAVE_STORAGE_KEY, newerText);
    expect(loadSave(storage)).toMatchObject({ status: 'newer-version', data: null, reason: expect.stringContaining('高于当前程序') });
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBe(newerText);
  });

  it('首次运行：旧键位档（v0）迁移并入主档并标记只导一次；迁移前把旧档原文写进备份', () => {
    const storage = new MemoryStorage();
    const legacyText = JSON.stringify({ schemaVersion: 1, characters: { swordmaster: { characterId: 'swordmaster', keybinds: { jump: ['KeyB'] }, slots: ['sm_basic_1'] } } });
    storage.setItem(LEGACY_KEY, legacyText);
    const first = loadSave(storage, { legacyKeybindsKey: LEGACY_KEY, now: () => NOW });
    expect(first).toMatchObject({ status: 'loaded', migrated: true, fromVersion: 0, importedLegacyKeybinds: ['swordmaster'] });
    expect(first.data?.characters[0]).toMatchObject({ keybinds: { jump: ['KeyB'] } });
    expect(first.data?.meta.legacyKeybindsImported).toBe(true);
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBe(legacyText);
    // 主档已有 → 不再导旧档（旧档里后来新增的键位不覆盖主档）
    storage.setItem(LEGACY_KEY, JSON.stringify({ schemaVersion: 1, characters: { berserker: { characterId: 'berserker', keybinds: { jump: ['KeyN'] } } } }));
    const second = loadSave(storage, { legacyKeybindsKey: LEGACY_KEY });
    expect(second).toMatchObject({ status: 'loaded', importedLegacyKeybinds: [], migrated: false });
    expect(second.data?.characters.map((character) => character.id)).toEqual(['swordmaster']);
    // 旧档迁移前备份失败 → 不生成主档
    const brokenBackup: StorageLike = {
      getItem: (key) => (key === LEGACY_KEY ? legacyText : null),
      setItem: (key) => {
        if (key === SAVE_BACKUP_KEY) throw new Error('QuotaExceeded');
      },
      removeItem: () => {},
    };
    expect(loadSave(brokenBackup, { legacyKeybindsKey: LEGACY_KEY })).toMatchObject({ status: 'corrupt', reason: expect.stringContaining('备份失败') });
  });
});

describe('SaveStore · 内存主档（背包 / 键位 / 通关记录 → 写盘 → 重进读回）', () => {
  it('新角色按工厂建（演示配装）；改背包 → flush → 新实例读回同样的装备 / 背包 / 金币；uid 不撞号', () => {
    const storage = new MemoryStorage();
    const first = new SaveStore({ storage, registry: EQUIPMENT_REGISTRY, now: () => NOW, newCharacter: (id) => ({ id, bag: starterBag(id) }) });
    expect(first.load.status).toBe('empty');
    expect(first.persistent).toBe(true);
    const bag = first.bagFor('swordmaster');
    expect(bag.loadout.weapon?.itemId).toBe('wp_wanren');
    expect(first.isDirty).toBe(true);
    bag.add('wp_tulu');
    bag.spendGold(250);
    first.setFatigue('swordmaster', 150);
    first.recordDungeonRun('swordmaster', { dungeonId: 'ghost-train', difficulty: 'normal', ticks: 8000, cleared: true });
    first.recordDungeonRun('swordmaster', { dungeonId: 'ghost-train', difficulty: 'king', ticks: 9000, cleared: false });
    const flushed = first.flush();
    expect(flushed).toMatchObject({ ok: true, backupWritten: false });
    expect(first.isDirty).toBe(false);
    expect(first.flushIfDirty()).toBeUndefined();

    const second = new SaveStore({ storage, registry: EQUIPMENT_REGISTRY, now: () => NOW + 60_000 });
    expect(second.load.status).toBe('loaded');
    expect(second.progressOf('swordmaster')).toMatchObject({ level: 70, fatigue: 150, dungeonRecords: { 'ghost-train': { clearCount: 1, bestTimeTicks: 8000, difficultiesCleared: ['normal'] } } });
    const reloaded = second.bagFor('swordmaster');
    expect(reloaded.wallet.gold).toBe(1_000_000 - 250);
    expect(reloaded.wallet.materials[MATERIAL.luyan]).toBe(120);
    expect(reloaded.loadout.weapon?.itemId).toBe('wp_wanren');
    expect(reloaded.list().map((item) => item.itemId).sort()).toEqual(bag.list().map((item) => item.itemId).sort());
    const maxSerial = Math.max(...reloaded.list().map((item) => Number(item.uid.split('_').pop())));
    const added = reloaded.add('stone_purple65');
    expect(Number(added.uid.split('_').pop())).toBe(maxSerial + 1);
    expect([...reloaded.list(), ...(Object.values(reloaded.loadout) as { uid: string }[])].map((item) => item.uid).length).toBe(new Set([...reloaded.list(), ...Object.values(reloaded.loadout)].map((item) => item.uid)).size);
  });

  it('键位：keybind-store 以 SaveStore 为 backing → 改键进主档、重启不丢、按角色互不影响；订阅者收到通知', () => {
    const storage = new MemoryStorage();
    const store = new SaveStore({ storage, registry: EQUIPMENT_REGISTRY, now: () => NOW, defaultSlots: (id) => (id === 'swordmaster' ? ['sm_basic_1'] : []), legacyKeybindsKey: LEGACY_KEY });
    const seen: string[] = [];
    store.subscribe((id) => seen.push(id));
    const keybinds = createKeybindStore({ storage, backing: store, defaultSlots: (id) => (id === 'swordmaster' ? ['sm_basic_1'] : []) });
    const initial = keybinds.get('swordmaster');
    expect(initial.slots[0]).toBe('sm_basic_1');
    expect(initial.keybinds.jump).toEqual(['KeyC']);
    keybinds.rebind('swordmaster', 'skill7', 'KeyP');
    keybinds.setSlots('berserker', ['bz_basic_1']);
    expect(seen).toEqual(['swordmaster', 'berserker']);
    // backing 模式下不再写旧键位 key
    expect(storage.getItem(LEGACY_KEY)).toBeNull();
    expect(store.flush().ok).toBe(true);
    expect((read(storage, SAVE_STORAGE_KEY) as { characters: { id: string }[] }).characters.map((character) => character.id)).toEqual(['swordmaster', 'berserker']);

    const reopened = new SaveStore({ storage, registry: EQUIPMENT_REGISTRY, now: () => NOW + 1 });
    const keybinds2 = createKeybindStore({ storage, backing: reopened });
    expect(keybinds2.get('swordmaster').keybinds.skill7).toEqual(['KeyP']);
    expect(keybinds2.get('berserker').slots[0]).toBe('bz_basic_1');
    expect(keybinds2.get('asura').keybinds.skill7).toEqual(['Digit7']);
    expect(validateSaveData(reopened.data).ok).toBe(true);
  });

  it('主档损坏：persistent=false，flush 不覆盖坏档；startNewGame 后才重新可写', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_STORAGE_KEY, 'broken {{{');
    const store = new SaveStore({ storage, registry: EQUIPMENT_REGISTRY, now: () => NOW });
    expect(store.load.status).toBe('corrupt');
    expect(store.persistent).toBe(false);
    store.bagFor('berserker').addGold(500);
    const refused = store.flush();
    expect(refused.ok).toBe(false);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBe('broken {{{');
    expect(store.bagFor('berserker').wallet.gold).toBe(500);

    const restarted = store.startNewGame();
    expect(restarted.status).toBe('empty');
    expect(store.persistent).toBe(true);
    expect(storage.getItem(SAVE_STORAGE_KEY)).not.toBe('broken {{{');
    store.bagFor('swordmaster').addGold(1);
    expect(store.flush().ok).toBe(true);
  });

  it('存储不可用（null）：本局照常玩（内存主档），flush 返回失败；游戏时长按两次 flush 的间隔累计', () => {
    let now = NOW;
    const store = new SaveStore({ storage: null, registry: EQUIPMENT_REGISTRY, now: () => now });
    expect(store.load.status).toBe('unavailable');
    expect(store.persistent).toBe(false);
    store.bagFor('asura').addGold(42);
    expect(store.flush()).toMatchObject({ ok: false, reason: expect.stringContaining('本地存储') });
    expect(store.data.meta.playTimeSeconds).toBe(0);
    now += 90_000;
    store.patchSettings({ volume: 0.25 });
    store.flush();
    expect(store.data.meta.playTimeSeconds).toBe(90);
    expect(store.bagFor('asura').wallet.gold).toBe(42);
    expect(store.data.settings.volume).toBe(0.25);
    expect(store.progressOf('asura')?.slots).toHaveLength(SLOT_COUNT);
  });

  it('setWallet 测试补给：金币 / 材料 / 点券「设为」给定值并立即写盘，重开读回一致；没给的字段不动', () => {
    const storage = new MemoryStorage();
    const store = new SaveStore({ storage, registry: EQUIPMENT_REGISTRY, now: () => NOW });
    expect(store.createProfile((id) => ({ id, name: '土豪', classId: 'berserker', bag: createEpic12Bag('berserker', id).toJSON() })).ok).toBe(true);
    const id = store.characterIds()[0]!;
    store.bagFor(id).addMaterial(MATERIAL.wuse, 7);
    const wuseBefore = store.bagFor(id).wallet.materials[MATERIAL.wuse];
    const result = store.setWallet(id, { gold: 500_000_000, cera: 500_000_000, materials: { [MATERIAL.luyan]: 500_000_000, [MATERIAL.maodun]: 500_000_000 } });
    expect(result).toMatchObject({ saved: true, gold: 500_000_000, cera: 500_000_000 });
    expect(result.materials).toMatchObject({ [MATERIAL.wuse]: wuseBefore, [MATERIAL.luyan]: 500_000_000, [MATERIAL.maodun]: 500_000_000 });
    // 已落盘：重开读回同样的钱包，点券在角色的商城衣柜里
    const reopened = new SaveStore({ storage, registry: EQUIPMENT_REGISTRY, now: () => NOW });
    expect(reopened.bagFor(id).wallet).toMatchObject({ gold: 500_000_000, materials: { [MATERIAL.wuse]: wuseBefore, [MATERIAL.luyan]: 500_000_000, [MATERIAL.maodun]: 500_000_000 } });
    expect(reopened.progressOf(id)?.wardrobe?.cera).toBe(500_000_000);
    // 只改点券：金币 / 材料不动
    expect(store.setWallet(id, { cera: 1 })).toMatchObject({ gold: 500_000_000, cera: 1 });
    expect(store.bagFor(id).wallet.materials[MATERIAL.luyan]).toBe(500_000_000);
  });
});
