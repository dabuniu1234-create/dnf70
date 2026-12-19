import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYMAP } from '../sim/input';
import { rebind } from '../sim/keybinds';
import { clearSave, MemoryStorage } from './storage';
import {
  getPersonalPresetEntry,
  loadPersonalPresetFile,
  mergePersonalPresetFile,
  parsePersonalPresetJson,
  PERSONAL_PRESET_STORAGE_KEY,
  savePersonalPresetEntry,
  serializePersonalPresetFile,
} from './personal-preset';

describe('personal-preset · 个人键位与加点方案独立备份与恢复', () => {
  it('保存的键位与加点方案独立于主存档，执行 clearSave 清档后仍完整保留', () => {
    const storage = new MemoryStorage();
    const customKeybinds = rebind(DEFAULT_KEYMAP, 'jump', 'Space').next;
    const saved = savePersonalPresetEntry(storage, {
      classId: 'swordmaster',
      keybinds: customKeybinds,
      slots: ['sm_basic_1', 'sm_badao', 'sm_jianwu', 'sm_menglong', null, null, null, null, null, null, null, null, null, null],
      skillLevels: { sm_badao: 26, sm_jianwu: 21, sm_wanjian: 1 },
      commandLocks: { sm_poji: true },
      savedAt: 1700000000000,
    });

    expect(storage.getItem(PERSONAL_PRESET_STORAGE_KEY)).not.toBeNull();
    // 清空游戏主存档不应清除个人预设备份
    clearSave(storage);
    const restored = getPersonalPresetEntry(storage, 'swordmaster');
    expect(restored).toBeDefined();
    expect(restored?.keybinds.jump).toContain('Space');
    expect(restored?.slots.slice(0, 4)).toEqual(['sm_basic_1', 'sm_badao', 'sm_jianwu', 'sm_menglong']);
    expect(restored?.skillLevels).toEqual({ sm_badao: 26, sm_jianwu: 21, sm_wanjian: 1 });
    expect(restored?.commandLocks).toEqual({ sm_poji: true });

    // 导出 JSON 再重新解析导入，数据完全一致
    const json = serializePersonalPresetFile(saved);
    const parsed = parsePersonalPresetJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const freshStorage = new MemoryStorage();
      mergePersonalPresetFile(freshStorage, parsed.file);
      expect(loadPersonalPresetFile(freshStorage).presets.swordmaster?.skillLevels.sm_badao).toBe(26);
    }
  });

  it('无浏览器备份时自动回退读取本机私有兜底预设，非法 JSON 优雅拒绝', () => {
    const emptyStorage = new MemoryStorage();
    const fallback = {
      schemaVersion: 1 as const,
      presets: {
        berserker: {
          classId: 'berserker',
          keybinds: DEFAULT_KEYMAP,
          slots: ['bz_basic_1', 'bz_bengshanji'],
          skillLevels: { bz_nuqi: 20 },
          commandLocks: {},
          savedAt: 1700000000000,
        },
      },
    };
    expect(getPersonalPresetEntry(emptyStorage, 'berserker', fallback)?.skillLevels.bz_nuqi).toBe(20);
    expect(parsePersonalPresetJson('{bad json').ok).toBe(false);
    expect(parsePersonalPresetJson('{}').ok).toBe(false);
  });

  it('当本机 personal-preset.local.json 的 savedAt 比浏览器旧缓存更新时，自动选用更新后的本机方案', () => {
    const storage = new MemoryStorage();
    savePersonalPresetEntry(storage, {
      classId: 'swordmaster',
      keybinds: DEFAULT_KEYMAP,
      slots: ['sm_basic_1', 'sm_uppercut', null, null, null, null, null, null, null, null, null, null, null, null],
      skillLevels: { sm_badao: 10 },
      commandLocks: {},
      savedAt: 1700000000000,
    });
    const newerFallback = {
      schemaVersion: 1 as const,
      presets: {
        swordmaster: {
          classId: 'swordmaster',
          keybinds: DEFAULT_KEYMAP,
          slots: ['sm_basic_1', 'sm_uppercut', 'sm_triple', 'sm_pojun', 'sm_badao', 'sm_shunzhan', 'sm_jianwu', 'sm_menglong', 'sm_liuxing', 'sm_shenkong', 'sm_zhanlong', 'sm_baofeng', 'sm_wanjian', 'sm_dabadao'],
          skillLevels: { sm_shunzhan: 20, sm_shenkong: 20 },
          commandLocks: {},
          savedAt: 1797720000000,
        },
      },
    };
    const picked = getPersonalPresetEntry(storage, 'swordmaster', newerFallback);
    expect(picked?.slots[5]).toBe('sm_shunzhan');
    expect(picked?.slots[13]).toBe('sm_dabadao');

    // 随后玩家在游戏内再次点击「保存方案」（savedAt 更晚）→ 严格以游戏内最新保存为准
    savePersonalPresetEntry(storage, {
      classId: 'swordmaster',
      keybinds: DEFAULT_KEYMAP,
      slots: ['sm_basic_1', 'sm_uppercut', 'sm_triple', 'sm_pojun', 'sm_badao', 'sm_jianwu', 'sm_shunzhan', null, null, null, null, null, null, 'sm_dabadao'],
      skillLevels: { sm_shunzhan: 20 },
      commandLocks: {},
      savedAt: 1797720005000,
    });
    const pickedAfterInGameSave = getPersonalPresetEntry(storage, 'swordmaster', newerFallback);
    expect(pickedAfterInGameSave?.slots[5]).toBe('sm_jianwu');
    expect(pickedAfterInGameSave?.slots[6]).toBe('sm_shunzhan');
  });
});
