/**
 * 纯文本 BGM 配置表解析器（public/assets/bgm/BGM配置.txt）。
 * 纯 TS、无 DOM / Phaser 依赖，可直接单测。
 */

export type BgmSection = 'system' | 'dungeonNormal' | 'dungeonBoss';

export interface BgmConfig {
  /** 系统与城镇（如：标题界面、城镇默认、商城、修炼场、或具体城镇名） */
  system: Record<string, string | null>;
  /** 副本普通图（如：默认、幽灵列车、列车上的海贼…） */
  dungeonNormal: Record<string, string | null>;
  /** 副本 BOSS 图（如：默认、幽灵列车、列车上的海贼…） */
  dungeonBoss: Record<string, string | null>;
}

export type BgmContext =
  | { kind: 'title' }
  | { kind: 'shop'; fallback: BgmContext }
  | { kind: 'town'; townName?: string }
  | { kind: 'training' }
  | { kind: 'dungeon'; dungeonId: string; dungeonName: string; isBoss: boolean };

export const BGM_BASE_URL = './assets/bgm/';
export const BGM_CONFIG_FILENAME = 'BGM配置.txt';

export function createEmptyBgmConfig(): BgmConfig {
  return { system: {}, dungeonNormal: {}, dungeonBoss: {} };
}

function normalizeSection(header: string): BgmSection | null {
  const clean = header.trim().replace(/\s+/g, '');
  if (clean === '系统与城镇' || clean === '城镇' || clean === '系统') return 'system';
  if (clean === '副本普通图' || clean === '副本常规图' || clean === '普通图') return 'dungeonNormal';
  if (clean === '副本BOSS图' || clean === '副本Boss图' || clean === '副本boss图' || clean === 'BOSS图') return 'dungeonBoss';
  return null;
}

function normalizeTrackName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/\.(mp3|ogg|wav|m4a|flac|webm)$/i.test(trimmed)) return trimmed;
  return `${trimmed}.mp3`;
}

/** 去掉全角/半角括号备注，如“痛苦之村列瑟芬（真野猪）” → “痛苦之村列瑟芬” */
export function stripBracketSuffix(name: string): string {
  return name.replace(/[（(][^）)]*[）)]\s*$/g, '').trim();
}

/** 解析 BGM配置.txt 文本 */
export function parseBgmConfig(text: string): BgmConfig {
  const config = createEmptyBgmConfig();
  let current: BgmSection | null = null;
  const normalized = text.replace(/^\uFEFF/, '');
  for (const rawLine of normalized.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const secMatch = /^\[(.+)\]$/.exec(line);
    if (secMatch && secMatch[1]) {
      current = normalizeSection(secMatch[1]);
      continue;
    }
    if (!current) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1);
    if (!key) continue;
    config[current][key] = normalizeTrackName(val);
  }
  return config;
}

function lookupWithFallback(table: Record<string, string | null>, keys: readonly string[], defaultKey: string): string | null {
  for (const key of keys) {
    if (!key) continue;
    if (Object.prototype.hasOwnProperty.call(table, key)) {
      return table[key] ?? null;
    }
  }
  if (Object.prototype.hasOwnProperty.call(table, defaultKey)) {
    return table[defaultKey] ?? null;
  }
  return null;
}

/** 按当前游戏场景解析要播放的歌曲文件名（null = 静音） */
export function resolveBgmTrack(config: BgmConfig, ctx: BgmContext): string | null {
  switch (ctx.kind) {
    case 'title':
      return lookupWithFallback(config.system, ['标题界面', '标题'], '');
    case 'shop': {
      if (Object.prototype.hasOwnProperty.call(config.system, '商城')) {
        const shopTrack = config.system['商城'];
        // 商城留空时保持背景场景音乐不打断
        if (shopTrack) return shopTrack;
      }
      return resolveBgmTrack(config, ctx.fallback);
    }
    case 'town': {
      const keys = ctx.townName ? [ctx.townName, stripBracketSuffix(ctx.townName)] : [];
      return lookupWithFallback(config.system, keys, '城镇默认');
    }
    case 'training':
      return lookupWithFallback(config.system, ['修炼场', '训练场'], '城镇默认');
    case 'dungeon': {
      const table = ctx.isBoss ? config.dungeonBoss : config.dungeonNormal;
      const shortName = stripBracketSuffix(ctx.dungeonName);
      return lookupWithFallback(table, [ctx.dungeonName, shortName, ctx.dungeonId], '默认');
    }
  }
}

/** 将曲库文件名拼成可直接播放的相对 URL（使用 encodeURI 保留 & 等合法文件名字符以兼容 Vite 静态服务，并转义 ? / #） */
export function bgmTrackUrl(filename: string): string {
  const encoded = encodeURI(filename).replace(/\?/g, '%3F').replace(/#/g, '%23');
  return `${BGM_BASE_URL}${encoded}`;
}
