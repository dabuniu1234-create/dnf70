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
});
