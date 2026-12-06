/**
 * 存档层 · 纯规则部分（版本化存档）。
 *
 * 位置约定：src/save/** 是纯规则层，与 src/sim 同样的约束（不得 import Phaser、不得访问浏览器 API，
 * 有 purity 测试守护）。localStorage / 文件的实际读写放在浏览器适配器（src/ui/storage.ts，由存档成员实现）。
 * 必须持久化的数据清单、写入时机与迁移原则见 docs/design/70/main-design.md §7。
 *
 * 这里只放全队都要引用的常量；SaveData 结构、校验与迁移链由存档成员在本目录实现。
 */

export const SAVE_SCHEMA_VERSION = 1;

/** Web 期 localStorage 主档 key（随 schemaVersion 升级换 key，旧档保留） */
export const SAVE_STORAGE_KEY = `dnf70.save.v${SAVE_SCHEMA_VERSION}`;

/** 迁移 / 覆盖前的上一版本备份 key */
export const SAVE_BACKUP_KEY = 'dnf70.save.backup';
