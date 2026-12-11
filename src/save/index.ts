/**
 * 存档层 · 纯规则部分（版本化存档）。
 *
 * 位置约定：src/save/** 是纯规则层，与 src/sim 同样的约束（不得 import Phaser、不得访问浏览器 API，
 * 有 purity 测试守护）。持久化存储的实际读写放在浏览器适配器（src/ui/storage.ts：loadSave / writeSave / clearSave / SaveStore）。
 * 必须持久化的数据清单、写入时机与迁移原则见 docs/design/70/main-design.md §7；接线清单见 docs/api/save.md。
 *
 * 目录：
 *   schema.ts      SaveData 结构 + validateSaveData()（结构校验，不修补）+ 面板快照工具
 *   normalize.ts   normalizeSaveData()：读档修补（逐字段补默认、引用完整性、孤儿归还、_legacy 保留），永不抛错
 *   migrations.ts  migrateSave()：版本识别 + vN → vN+1 迁移链（只升不降、迁移失败不覆盖）+ 旧键位档并入
 *   serialize.ts   toSaveData() / bagFromSave() 等：SaveData ⇄ EquipmentBag / 角色进度；通关记录 / 疲劳更新
 *   index.ts       统一出口（下面这些常量与键位快照工具是全队都要引用的）
 *
 * 键位按角色存档（main-design §7.1 2.12）：每个角色一份 keybinds + slots（§3.2，13 个技能槽 + 普攻），
 * 在 SaveData 的 characters[].keybinds / characters[].slots，不在全局 settings。
 * 读档后用 normalizeKeybinds() 修正脏数据；新建角色用 defaultCharacterKeybinds()。
 */

import { defaultKeybinds, normalizeKeybinds, type Keybinds } from '../sim/keybinds';
import { SLOT_COUNT } from '../sim/combat/skills';
import { SAVE_SCHEMA_VERSION } from './schema';

export * from './schema';
export * from './normalize';
export * from './migrations';
export * from './serialize';

/** Web 期持久化存储的主档 key（随 schemaVersion 升级换 key，旧档保留；真正的读写只在 src/ui/storage.ts） */
export const SAVE_STORAGE_KEY = `dnf70.save.v${SAVE_SCHEMA_VERSION}`;
export const PREVIOUS_SAVE_STORAGE_KEY = 'dnf70.save.v1';

/** 迁移 / 覆盖前的上一版本备份 key */
export const SAVE_BACKUP_KEY = 'dnf70.save.backup';

/** 某角色的键位 + 技能槽快照（随角色存档；slots 长度 = SLOT_COUNT，见 sim/combat/skills） */
export interface CharacterKeybindsSnapshot {
  characterId: string;
  keybinds: Keybinds;
  slots: readonly (string | null)[];
}

/** 新建角色的键位快照：原版默认键位 + 空技能槽（第 0 格普攻由角色数据填）；不足 SLOT_COUNT 的槽补空 */
export function defaultCharacterKeybinds(characterId: string, slots: readonly (string | null)[] = []): CharacterKeybindsSnapshot {
  return { characterId, keybinds: defaultKeybinds(), slots: [...slots].slice(0, SLOT_COUNT).concat(new Array<string | null>(Math.max(0, SLOT_COUNT - slots.length)).fill(null)) };
}

/** 从存档读入角色键位：永远返回合法对象 */
export function normalizeCharacterKeybinds(raw: unknown): CharacterKeybindsSnapshot {
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const slots = Array.isArray(source.slots)
    ? (source.slots.slice(0, SLOT_COUNT).map((id): string | null => (typeof id === 'string' && id.length > 0 ? id : null)) as (string | null)[])
    : [];
  return {
    characterId: typeof source.characterId === 'string' ? source.characterId : '',
    keybinds: normalizeKeybinds(source.keybinds),
    slots: [...slots, ...new Array<string | null>(Math.max(0, SLOT_COUNT - slots.length)).fill(null)],
  };
}
