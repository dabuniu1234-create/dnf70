/**
 * 浏览器 BGM 播放器：
 * - 启动时读取 public/assets/bgm/BGM配置.txt（禁用缓存，记事本改完刷新立即生效）
 * - 单曲循环 + 切歌平滑淡出淡入（Crossfade）
 * - 同曲目不重播（例如副本普通房间切换时无缝续播，进 BOSS 房才切换）
 * - 自动处理浏览器首次交互解锁限制
 * - 联动游戏音量设置与快捷静音开关
 */

import {
  BGM_BASE_URL,
  BGM_CONFIG_FILENAME,
  bgmTrackUrl,
  createEmptyBgmConfig,
  parseBgmConfig,
  resolveBgmTrack,
  type BgmConfig,
  type BgmContext,
} from './bgm-config';

const MUTE_STORAGE_KEY = 'dnf70.bgm.muted';
const FADE_DURATION_MS = 500;
const FADE_STEP_MS = 35;

export interface BgmSnapshot {
  loaded: boolean;
  track: string | null;
  playing: boolean;
  muted: boolean;
  volume: number;
  context: BgmContext | null;
}

class BgmPlayer {
  private config: BgmConfig = createEmptyBgmConfig();
  private loaded = false;
  private loadingPromise: Promise<void> | null = null;
  private context: BgmContext | null = null;
  private currentTrack: string | null = null;
  private activeAudio: HTMLAudioElement | null = null;
  private fadingAudios = new Set<HTMLAudioElement>();
  private fadeTimers = new Map<HTMLAudioElement, ReturnType<typeof setInterval>>();
  private volume = 0.8;
  private muted = false;
  private unlockBound = false;
  private listeners = new Set<() => void>();

  constructor() {
    this.muted = this.readStoredMute();
  }

  private isBrowser(): boolean {
    return typeof window !== 'undefined' && typeof Audio !== 'undefined';
  }

  private readStoredMute(): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private writeStoredMute(muted: boolean): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
      }
    } catch {
      // 忽略隐私模式禁用 localStorage
    }
  }

  private effectiveVolume(): number {
    if (this.muted) return 0;
    return Math.max(0, Math.min(1, this.volume));
  }

  private notify(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // 单个监听异常不影响其他监听
      }
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 读取 public/assets/bgm/BGM配置.txt（每次刷新都拿最新文件） */
  async loadConfig(): Promise<void> {
    if (!this.isBrowser()) return;
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      try {
        const url = `${BGM_BASE_URL}${encodeURIComponent(BGM_CONFIG_FILENAME)}?t=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return;
        const text = await res.text();
        this.config = parseBgmConfig(text);
        this.loaded = true;
        if (this.context) {
          this.applyContext(this.context);
        }
      } catch {
        // 静默兜底：无音频配置不影响游戏运行
      } finally {
        this.notify();
      }
    })();
    return this.loadingPromise;
  }

  /** 设置当前游戏场景并按配置切歌 */
  setContext(ctx: BgmContext): void {
    this.context = ctx;
    if (!this.isBrowser()) return;
    if (!this.loaded) {
      void this.loadConfig();
      return;
    }
    this.applyContext(ctx);
  }

  setVolume(volume: number): void {
    const next = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.8;
    this.volume = next;
    if (this.activeAudio && !this.fadeTimers.has(this.activeAudio)) {
      this.activeAudio.volume = this.effectiveVolume();
    }
    this.notify();
  }

  getVolume(): number {
    return this.volume;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    this.writeStoredMute(muted);
    if (this.activeAudio) {
      this.clearFade(this.activeAudio);
      this.activeAudio.volume = this.effectiveVolume();
      if (!muted && this.activeAudio.paused) {
        this.tryPlay(this.activeAudio);
      }
    }
    this.notify();
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  snapshot(): BgmSnapshot {
    return {
      loaded: this.loaded,
      track: this.currentTrack,
      playing: Boolean(this.activeAudio && !this.activeAudio.paused && !this.muted),
      muted: this.muted,
      volume: this.volume,
      context: this.context,
    };
  }

  private applyContext(ctx: BgmContext): void {
    const nextTrack = resolveBgmTrack(this.config, ctx);
    // 同曲目无缝续播，不重头放
    if (nextTrack === this.currentTrack) {
      if (this.activeAudio && this.activeAudio.paused && !this.muted) {
        this.tryPlay(this.activeAudio);
      }
      return;
    }
    this.currentTrack = nextTrack;
    const prevAudio = this.activeAudio;
    this.activeAudio = null;

    if (prevAudio) {
      this.fadeOutAndStop(prevAudio);
    }

    if (!nextTrack) {
      this.notify();
      return;
    }

    const audio = new Audio(bgmTrackUrl(nextTrack));
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0;
    audio.addEventListener('error', () => {
      console.warn(`[BGM] 音频加载失败：${nextTrack} (${audio.src})`);
    });
    this.activeAudio = audio;
    this.tryPlay(audio, true);
    this.notify();
  }

  private tryPlay(audio: HTMLAudioElement, fadeIn = false): void {
    const playPromise = audio.play();
    const onStarted = () => {
      if (this.activeAudio !== audio) return;
      if (fadeIn) this.fadeTo(audio, this.effectiveVolume());
      else audio.volume = this.effectiveVolume();
      this.notify();
    };
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.then(onStarted).catch(() => {
        // 浏览器拦截首次自动播放：等待用户任意点击或按键后立即恢复
        this.bindUnlockOnce();
      });
    } else {
      onStarted();
    }
  }

  private bindUnlockOnce(): void {
    if (this.unlockBound || !this.isBrowser()) return;
    this.unlockBound = true;
    const unlock = () => {
      this.unlockBound = false;
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      if (this.activeAudio && this.activeAudio.paused) {
        this.tryPlay(this.activeAudio, true);
      }
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  private clearFade(audio: HTMLAudioElement): void {
    const timer = this.fadeTimers.get(audio);
    if (timer !== undefined) {
      clearInterval(timer);
      this.fadeTimers.delete(audio);
    }
  }

  private fadeTo(audio: HTMLAudioElement, target: number): void {
    this.clearFade(audio);
    const start = audio.volume;
    const steps = Math.max(1, Math.round(FADE_DURATION_MS / FADE_STEP_MS));
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      if (this.activeAudio !== audio) {
        this.clearFade(audio);
        return;
      }
      const ratio = Math.min(1, step / steps);
      audio.volume = Math.max(0, Math.min(1, start + (target - start) * ratio));
      if (ratio >= 1) {
        this.clearFade(audio);
      }
    }, FADE_STEP_MS);
    this.fadeTimers.set(audio, timer);
  }

  private fadeOutAndStop(audio: HTMLAudioElement): void {
    this.clearFade(audio);
    this.fadingAudios.add(audio);
    const start = audio.volume;
    if (start <= 0.01 || audio.paused) {
      audio.pause();
      audio.src = '';
      this.fadingAudios.delete(audio);
      return;
    }
    const steps = Math.max(1, Math.round(FADE_DURATION_MS / FADE_STEP_MS));
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      const ratio = Math.min(1, step / steps);
      audio.volume = Math.max(0, start * (1 - ratio));
      if (ratio >= 1) {
        this.clearFade(audio);
        audio.pause();
        audio.src = '';
        this.fadingAudios.delete(audio);
      }
    }, FADE_STEP_MS);
    this.fadeTimers.set(audio, timer);
  }
}

export const bgm = new BgmPlayer();

declare global {
  interface Window {
    __DNF70_BGM__?: {
      snapshot: () => BgmSnapshot;
      setMuted: (muted: boolean) => void;
      setVolume: (volume: number) => void;
    };
  }
}

export function installBgmBridge(): void {
  if (typeof window === 'undefined') return;
  window.__DNF70_BGM__ = {
    snapshot: () => bgm.snapshot(),
    setMuted: (muted) => bgm.setMuted(muted),
    setVolume: (volume) => bgm.setVolume(volume),
  };
}
