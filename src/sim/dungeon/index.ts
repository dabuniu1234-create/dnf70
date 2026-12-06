/**
 * 副本框架统一出口（纯规则层）。接口文档：docs/api/dungeon.md。
 * 表现层 / 测试从这里 import；尚未并入 src/sim/index.ts（避免与战斗核心的名字冲突，由队长决定是否统一出口）。
 */

export * from './schema';
export * from './events';
export * from './gate';
export * from './score';
export * from './status';
export * from './zones';
export * from './hazard';
export * from './ai';
export * from './boss';
export * from './mechanics';
export * from './dungeon-run';
export * from './testing/autopilot';
