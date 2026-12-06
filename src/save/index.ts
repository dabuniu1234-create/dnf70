/**
 * 存档层 · 纯规则部分（版本化存档）。
 *
 * 位置约定：src/save/** 是纯规则层，与 src/sim 同样的约束（不得 import Phaser、不得访问浏览器 API，
 * 有 purity 测试守护）。localStorage / 文件的实际读写放在浏览器适配器（src/ui/storage.ts，由存档成员实现）。
 * 必须持久化的数据清单、写入时机与迁移原则见 docs/design/70/main-design.md §7。
 *
 * 这里只放全队都要引用的常量；SaveData 结构、校验与迁移链由存档成员在本目录实现。
 *
 * 键位按角色存档（main-design §7.1 2.12）：每个角色一份 keybinds + slots（§3.2，13 个技能槽 + 普攻），
 * SaveData 实现时放进 characters[].keybinds / characters[].slots，不要放进全局 settings。
 * 读档后用 normalizeKeybinds() 修正脏数据；新建角色用 defaultCharacterKeybinds()。
 */

import { defaultKeybinds, normalizeKeybinds, type Keybinds } from '../sim/keybinds';
import { SLOT_COUNT } from '../sim/combat/skills';

export const SAVE_SCHEMA_VERSION = 1;

/** Web 期 localStorage 主档 key（随 schemaVersion 升级换 key，旧档保留） */
export const SAVE_STORAGE_KEY = `dnf70.save.v${SAVE_SCHEMA_VERSION}`;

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
