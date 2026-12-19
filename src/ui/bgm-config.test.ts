import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bgmTrackUrl, parseBgmConfig, resolveBgmTrack, stripBracketSuffix } from './bgm-config';

describe('BGM配置.txt 解析与路由', () => {
  it('能正确解析分组、注释、空格与无后缀歌名', () => {
    const raw = `
# 注释
[系统与城镇]
标题界面 = DNF-风一样的勇士
城镇默认 = DNF-赫顿玛尔.mp3
商城 =

[副本普通图]
默认 = DNF-根特外围.mp3
幽灵列车 = DNF-悲鸣洞穴.mp3

[副本BOSS图]
默认 = DNF-根特外围领主.mp3
痛苦之村列瑟芬 = DNF-迷乱之村哈穆林.mp3
`;
    const cfg = parseBgmConfig(raw);
    expect(resolveBgmTrack(cfg, { kind: 'title' })).toBe('DNF-风一样的勇士.mp3');
    expect(resolveBgmTrack(cfg, { kind: 'town' })).toBe('DNF-赫顿玛尔.mp3');
    // 商城留空时回退背景城镇歌，不打断原音乐
    expect(resolveBgmTrack(cfg, { kind: 'shop', fallback: { kind: 'town' } })).toBe('DNF-赫顿玛尔.mp3');
    // 普通图精确命中与默认兜底
    expect(resolveBgmTrack(cfg, { kind: 'dungeon', dungeonId: 'ghost-train', dungeonName: '幽灵列车', isBoss: false })).toBe('DNF-悲鸣洞穴.mp3');
    expect(resolveBgmTrack(cfg, { kind: 'dungeon', dungeonId: 'new-map', dungeonName: '未来新副本', isBoss: false })).toBe('DNF-根特外围.mp3');
    // BOSS 图支持自动忽略全角括号备注
    expect(stripBracketSuffix('痛苦之村列瑟芬（真野猪）')).toBe('痛苦之村列瑟芬');
    expect(resolveBgmTrack(cfg, { kind: 'dungeon', dungeonId: 'painful-village', dungeonName: '痛苦之村列瑟芬（真野猪）', isBoss: true })).toBe('DNF-迷乱之村哈穆林.mp3');
    expect(resolveBgmTrack(cfg, { kind: 'dungeon', dungeonId: 'ghost-train', dungeonName: '幽灵列车', isBoss: true })).toBe('DNF-根特外围领主.mp3');
  });

  it('能正确编码含中文与空格、& 符号的曲目 URL（保留 & 兼容 Vite 静态服务）', () => {
    const url = bgmTrackUrl('DNF-列车上的海贼&特快列车追击战Boss.mp3');
    expect(url.startsWith('./assets/bgm/')).toBe(true);
    expect(url).toContain('&');
    expect(url).not.toContain('%26');
    expect(bgmTrackUrl('DNF- 商城.mp3')).toContain('%20');
    expect(bgmTrackUrl('a?b#c.mp3')).toContain('%3F');
    expect(bgmTrackUrl('a?b#c.mp3')).toContain('%23');
  });

  it('项目实际的 public/assets/bgm/BGM配置.txt 中所有曲目文件均存在', () => {
    const bgmDir = resolve(process.cwd(), 'public/assets/bgm');
    const txtPath = resolve(bgmDir, 'BGM配置.txt');
    expect(existsSync(txtPath)).toBe(true);
    const cfg = parseBgmConfig(readFileSync(txtPath, 'utf8'));
    const allTracks = [
      ...Object.values(cfg.system),
      ...Object.values(cfg.dungeonNormal),
      ...Object.values(cfg.dungeonBoss),
    ].filter((v): v is string => Boolean(v));
    expect(allTracks.length).toBeGreaterThan(0);
    for (const track of allTracks) {
      expect(existsSync(resolve(bgmDir, track)), `缺少音频文件: ${track}`).toBe(true);
    }
  });
});
