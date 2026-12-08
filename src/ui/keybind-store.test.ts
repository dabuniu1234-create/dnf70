import { describe, expect, it } from 'vitest';
import { validateKeybinds } from '../sim/keybinds';
import { SLOT_COUNT } from '../sim/combat/skills';
import { createKeybindStore, KEYBIND_STORAGE_KEY } from './keybind-store';
import { MemoryStorage, type StorageLike } from './storage';

describe('键位按角色存取（keybind-store.ts）', () => {
  it('没有记录 = 原版默认键位 + 默认技能槽（补齐到 SLOT_COUNT）', () => {
    const store = createKeybindStore({ storage: new MemoryStorage(), defaultSlots: (id) => (id === 'swordmaster' ? ['sm_basic_1'] : []) });
    const snapshot = store.get('swordmaster');
    expect(snapshot.characterId).toBe('swordmaster');
    expect(validateKeybinds(snapshot.keybinds)).toEqual([]);
    expect(snapshot.keybinds.jump).toEqual(['KeyC']);
    expect(snapshot.slots).toHaveLength(SLOT_COUNT);
    expect(snapshot.slots[0]).toBe('sm_basic_1');
    expect(store.get('berserker').slots.every((slot) => slot === null)).toBe(true);
  });

  it('改键：冲突交换并给出对方动作；订阅者收到通知', () => {
    const storage = new MemoryStorage();
    const store = createKeybindStore({ storage });
    const seen: string[] = [];
    const off = store.subscribe((characterId) => seen.push(characterId));
    const result = store.rebind('swordmaster', 'jump', 'KeyX');
    expect(result.swappedWith).toBe('attack');
    expect(result.snapshot.keybinds.jump).toEqual(['KeyX']);
    expect(result.snapshot.keybinds.attack).toEqual(['KeyC']);
    expect(store.get('swordmaster').keybinds.jump).toEqual(['KeyX']);
    expect(seen).toEqual(['swordmaster']);
    off();
    store.rebind('swordmaster', 'jump', 'KeyB');
    expect(seen).toEqual(['swordmaster']);
  });

  it('持久化：新实例从同一份存储读回；重启不丢；按角色互不影响', () => {
    const storage = new MemoryStorage();
    const first = createKeybindStore({ storage });
    first.rebind('swordmaster', 'skill7', 'KeyP');
    first.rebind('berserker', 'skill7', 'KeyO');
    expect(JSON.parse(storage.getItem(KEYBIND_STORAGE_KEY) ?? '{}')).toMatchObject({ schemaVersion: 1 });

    const second = createKeybindStore({ storage });
    expect(second.get('swordmaster').keybinds.skill7).toEqual(['KeyP']);
    expect(second.get('berserker').keybinds.skill7).toEqual(['KeyO']);
    expect(second.get('asura').keybinds.skill7).toEqual(['Digit7']);
  });

  it('恢复默认只重置键位，技能槽摆放不动', () => {
    const store = createKeybindStore({ storage: new MemoryStorage() });
    store.setSlots('swordmaster', ['a', 'b']);
    store.rebind('swordmaster', 'attack', 'KeyZ'); // 与指令槽交换
    const snapshot = store.resetKeybinds('swordmaster');
    expect(snapshot.keybinds.attack).toEqual(['KeyX']);
    expect(snapshot.keybinds.command).toEqual(['KeyZ']);
    expect(snapshot.slots.slice(0, 2)).toEqual(['a', 'b']);
  });

  it('setSlots：长度补齐 / 截断到 SLOT_COUNT，非字符串清空', () => {
    const store = createKeybindStore({ storage: new MemoryStorage() });
    const snapshot = store.setSlots('swordmaster', ['a', 'b', ...new Array<string>(SLOT_COUNT + 5).fill('x')]);
    expect(snapshot.slots).toHaveLength(SLOT_COUNT);
    expect(snapshot.slots.slice(0, 2)).toEqual(['a', 'b']);
  });

  it('存储不可用（null）：仍可在本局改键，只是不持久化', () => {
    const store = createKeybindStore({ storage: null });
    store.rebind('swordmaster', 'jump', 'KeyB');
    expect(store.get('swordmaster').keybinds.jump).toEqual(['KeyB']);
    const fresh = createKeybindStore({ storage: null });
    expect(fresh.get('swordmaster').keybinds.jump).toEqual(['KeyC']);
  });

  it('坏档（非法 JSON / 版本不对 / 脏键位）：退回默认或修正，不抛异常', () => {
    const broken = new MemoryStorage();
    broken.setItem(KEYBIND_STORAGE_KEY, '{not json');
    expect(createKeybindStore({ storage: broken }).get('swordmaster').keybinds.jump).toEqual(['KeyC']);

    const wrongVersion = new MemoryStorage();
    wrongVersion.setItem(KEYBIND_STORAGE_KEY, JSON.stringify({ schemaVersion: 99, characters: { swordmaster: { keybinds: { jump: ['KeyB'] } } } }));
    expect(createKeybindStore({ storage: wrongVersion }).get('swordmaster').keybinds.jump).toEqual(['KeyC']);

    const dirty = new MemoryStorage();
    dirty.setItem(KEYBIND_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, characters: { swordmaster: { keybinds: { jump: ['KeyB', 'F13'], bogus: ['KeyQ'] } } } }));
    const snapshot = createKeybindStore({ storage: dirty }).get('swordmaster');
    expect(snapshot.keybinds.jump).toEqual(['KeyB']);
    expect('bogus' in snapshot.keybinds).toBe(false);
    expect(validateKeybinds(snapshot.keybinds)).toEqual([]);
  });

  it('只读存储（setItem 抛错）：改键照常生效，不抛异常', () => {
    const readOnly: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceeded');
      },
      removeItem: () => {},
    };
    const store = createKeybindStore({ storage: readOnly });
    expect(() => store.rebind('swordmaster', 'jump', 'KeyB')).not.toThrow();
    expect(store.get('swordmaster').keybinds.jump).toEqual(['KeyB']);
  });
});
