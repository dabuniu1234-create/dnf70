/**
 * 规则层统一出口。
 * 表现层 / UI 只从这里 import 规则类型与纯函数；
 * src/sim 内部不得引入 Phaser，也不得访问任何浏览器全局对象（有测试守护）。
 */
export * from './loop';
export * from './rng';
export * from './events';
export * from './input';
export * from './locomotion';
export * from './player';
export * from './hitbox';
export * from './monster-ai';
export * from './dungeon-run';
export * from './loot';
export * from './tuning';
export * from './stats';
export * from './core';
export * from './combat';
export * from './equipment';
