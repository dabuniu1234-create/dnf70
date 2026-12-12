/**
 * 剑魂专属 Web Audio 程序化打击音效引擎（零外部音频依赖，纯原创合成）。
 *
 * - 还原清脆出鞘「锵」、高频光剑斩切、拔刀破空风啸、碎镜剑痕齐鸣、插地剑阵叮叮声、流星落地爆裂声与觉醒剑吟；
 * - 兼容无头测试 / 禁用音频策略，任何异常静默忽略不阻断渲染。
 */

class SwordmasterSfxEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    try {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      if (!this.ctx) this.ctx = new Ctor();
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        const len = Math.floor(this.ctx.sampleRate * 0.4);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.noiseBuffer = buf;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(freq0: number, freq1: number, durSec: number, gainPeak: number, type: OscillatorType = 'sine', delaySec = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, freq0), t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq1), t0 + durSec);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.012, durSec * 0.2));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + durSec + 0.01);
    } catch {
      // 忽略自动播放限制
    }
  }

  private noiseSweep(freq0: number, freq1: number, durSec: number, gainPeak: number, q = 2.4, delaySec = 0): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    try {
      const t0 = ctx.currentTime + delaySec;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(q, t0);
      filter.frequency.setValueAtTime(freq0, t0);
      filter.frequency.exponentialRampToValueAtTime(Math.max(120, freq1), t0 + durSec);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.015, durSec * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t0);
      src.stop(t0 + durSec + 0.02);
    } catch {
      // 静默忽略
    }
  }

  /** 清脆出鞘「锵——」 */
  unsheathe(): void {
    this.tone(2400, 3200, 0.18, 0.055, 'sine');
    this.tone(3600, 2950, 0.22, 0.032, 'triangle', 0.01);
    this.noiseSweep(4800, 1800, 0.1, 0.045, 3.2);
  }

  /** 轻盈斩击 + 光剑高频电光 */
  slash(heavy = false): void {
    this.noiseSweep(heavy ? 2400 : 3400, heavy ? 520 : 900, heavy ? 0.16 : 0.1, heavy ? 0.08 : 0.055, 1.8);
    this.tone(heavy ? 1100 : 1800, heavy ? 320 : 640, heavy ? 0.12 : 0.075, heavy ? 0.045 : 0.032, 'sawtooth');
  }

  /** 拔刀 / 大拔刀破空满月斩 */
  badao(big = false): void {
    this.unsheathe();
    this.noiseSweep(big ? 4200 : 3600, 380, big ? 0.3 : 0.22, big ? 0.11 : 0.085, 1.5, 0.02);
    this.tone(big ? 2100 : 2500, 520, big ? 0.24 : 0.18, 0.055, 'triangle', 0.02);
  }

  /** 大拔刀全屏碎镜剑痕齐鸣 */
  screenCrack(): void {
    this.tone(3200, 1400, 0.16, 0.05, 'sine', 0);
    this.tone(4200, 1900, 0.19, 0.04, 'triangle', 0.04);
    this.tone(2800, 980, 0.22, 0.045, 'sine', 0.09);
    this.noiseSweep(6200, 1600, 0.24, 0.075, 2.8, 0.03);
  }

  /** 幻影剑舞高速连斩 */
  jianwuTick(index: number): void {
    const base = 1700 + (index % 5) * 260;
    this.noiseSweep(base + 1400, 720, 0.075, 0.045, 2.2);
    this.tone(base, base * 0.45, 0.06, 0.028, 'triangle');
  }

  /** 暴风式 16 把神剑插地「叮当」金属齐鸣 */
  swordPlant(index: number): void {
    const pitch = 1550 + (index % 7) * 190;
    this.tone(pitch, pitch * 0.92, 0.14, 0.032, 'sine');
    this.tone(pitch * 1.5, pitch * 1.38, 0.1, 0.018, 'triangle');
  }

  /** 流星落触地爆裂 */
  meteorImpact(finalDrop = false): void {
    this.tone(finalDrop ? 210 : 340, 55, finalDrop ? 0.34 : 0.14, finalDrop ? 0.11 : 0.055, 'sawtooth');
    this.noiseSweep(finalDrop ? 2200 : 3200, 260, finalDrop ? 0.32 : 0.14, finalDrop ? 0.1 : 0.055, 1.4);
  }

  /** 觉醒水墨 Cut-in 悠远剑吟 */
  awakenCutin(): void {
    this.tone(880, 1320, 0.42, 0.05, 'sine');
    this.tone(1760, 2200, 0.36, 0.032, 'triangle', 0.03);
    this.noiseSweep(3600, 880, 0.26, 0.05, 2.0, 0.02);
  }
}

export const swordmasterSfx = new SwordmasterSfxEngine();
