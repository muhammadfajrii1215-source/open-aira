import {
  TARGET_SAMPLE_RATE,
  computeRms,
  concatFloat32Arrays,
  downsampleTo16k,
  encodeWav16BitBase64,
  hasMeaningfulSpeechEnergy,
} from './wavUtils';

export interface MicState {
  active: boolean;
  speaking: boolean;
  level: number;
  mutedByTts: boolean;
}

export interface DesktopMicCallbacks {
  onStateChange: (state: MicState) => void;
  onUtterance: (wavBase64: string) => void;
  onError: (message: string) => void;
  isAiraSpeaking: () => boolean;
}

const VAD_WINDOW_SAMPLES = 1280; // 80ms @ 16kHz
const VAD_PREROLL_WINDOWS = 3; // 240ms
const VAD_CALIB_WINDOWS = 6; // 480ms
const VAD_END_SILENCE_WINDOWS = 11; // ~880ms
const VAD_MAX_SPEECH_SEC = 15;
const MANUAL_MAX_SEC = 45;
const POST_TTS_MUTE_MS = 450;

/**
 * Kontroler Mikrofon Desktop berbasis WebAudio (pengganti Web Speech API yang
 * tidak tersedia di Electron):
 * - Mode 'vad': Hands-Free Auto-VAD (default desktop), kalibrasi noise floor
 *   otomatis, anti-feedback mute saat Aira bicara.
 * - Mode 'manual': Perekaman penuh untuk mode Toggle Manual & Push-to-Talk.
 */
export class DesktopMicController {
  private readonly callbacks: DesktopMicCallbacks;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;

  private active = false;
  private captureKind: 'vad' | 'manual' = 'vad';
  private sessionToken = 0;

  // Buffer mode manual (toggle / ptt)
  private manualChunks: Float32Array[] = [];
  private manualSampleCount = 0;

  // Buffer & state mode Auto-VAD
  private pending: Float32Array = new Float32Array(0);
  private preroll: Float32Array[] = [];
  private segment: Float32Array[] = [];
  private segmentSampleCount = 0;
  private vadSpeaking = false;
  private startStreak = 0;
  private silenceWindows = 0;
  private calibCount = 0;
  private noiseFloor = 0.004;
  private muteUntil = 0;
  private lastEmitMs = 0;

  constructor(callbacks: DesktopMicCallbacks) {
    this.callbacks = callbacks;
  }

  isActive(): boolean {
    return this.active;
  }

  async start(captureKind: 'vad' | 'manual'): Promise<boolean> {
    if (this.active) {
      if (this.captureKind === captureKind) return true;
      this.stop(false);
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onError('Mikrofon tidak didukung di perangkat ini.');
      return false;
    }

    const token = ++this.sessionToken;
    this.captureKind = captureKind;
    this.resetBuffers();

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      if (token !== this.sessionToken) return false;
      const msg = err instanceof Error ? err.message : String(err);
      if (/denied|NotAllowed/i.test(msg)) {
        this.callbacks.onError('Izin mikrofon ditolak. Aktifkan izin mic untuk Open-Aira di sistem.');
      } else if (/NotFound|device/i.test(msg)) {
        this.callbacks.onError('Mikrofon tidak ditemukan. Pastikan perangkat mic terpasang.');
      } else {
        this.callbacks.onError(`Gagal membuka mikrofon: ${msg}`);
      }
      return false;
    }

    // Jika stop() dipanggil saat dialog izin masih terbuka, langsung tutup stream agar tidak bocor
    if (token !== this.sessionToken) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }

    try {
      const ctx = new AudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (token !== this.sessionToken) {
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
        return false;
      }

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = (ev) => {
        if (!this.active || token !== this.sessionToken) return;
        const input = ev.inputBuffer.getChannelData(0);
        const pcm16k = downsampleTo16k(input, ctx.sampleRate);
        if (this.captureKind === 'manual') {
          this.handleManualChunk(pcm16k);
        } else {
          this.handleVadChunk(pcm16k);
        }
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      this.stream = stream;
      this.ctx = ctx;
      this.source = source;
      this.processor = processor;
      this.silentGain = silentGain;
      this.active = true;

      this.callbacks.onStateChange({ active: true, speaking: false, level: 0, mutedByTts: false });
      return true;
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      this.callbacks.onError(
        `Gagal memulai perekam audio: ${err instanceof Error ? err.message : String(err)}`
      );
      return false;
    }
  }

  stop(flush = true): void {
    this.sessionToken++;
    const wasActive = this.active;
    const prevKind = this.captureKind;
    this.active = false;

    let wavToEmit: string | null = null;
    if (flush && wasActive) {
      if (prevKind === 'manual' && this.manualSampleCount > 0) {
        const merged = concatFloat32Arrays(this.manualChunks);
        if (
          hasMeaningfulSpeechEnergy(merged, 0.002, {
            sampleRate: TARGET_SAMPLE_RATE,
            minDurationSec: 0.22,
            minPeak: 0.012,
            minSnr: 1.2,
          })
        ) {
          wavToEmit = encodeWav16BitBase64(merged, TARGET_SAMPLE_RATE);
        }
      } else if (prevKind === 'vad' && this.vadSpeaking && this.segmentSampleCount > 0) {
        const merged = concatFloat32Arrays(this.segment);
        if (
          hasMeaningfulSpeechEnergy(merged, this.noiseFloor, {
            sampleRate: TARGET_SAMPLE_RATE,
            minDurationSec: 0.32,
            minPeak: 0.016,
            minSnr: 1.6,
            trimPrerollSec: 0.2,
            trimTailSec: 0.2,
          })
        ) {
          wavToEmit = encodeWav16BitBase64(merged, TARGET_SAMPLE_RATE);
        }
      }
    }

    this.resetBuffers();
    this.teardownAudio();

    if (wasActive) {
      this.callbacks.onStateChange({ active: false, speaking: false, level: 0, mutedByTts: false });
    }
    if (wavToEmit) {
      this.callbacks.onUtterance(wavToEmit);
    }
  }

  private handleManualChunk(pcm16k: Float32Array): void {
    const maxSamples = MANUAL_MAX_SEC * TARGET_SAMPLE_RATE;
    if (this.manualSampleCount < maxSamples) {
      const remaining = maxSamples - this.manualSampleCount;
      const chunk = pcm16k.length > remaining ? pcm16k.subarray(0, remaining) : pcm16k;
      this.manualChunks.push(chunk);
      this.manualSampleCount += chunk.length;
    }

    const rms = computeRms(pcm16k);
    const level = Math.min(1, rms * 10);
    this.emitStateThrottled({
      active: true,
      speaking: rms > 0.012,
      level,
      mutedByTts: false,
    });
  }

  private handleVadChunk(pcm16k: Float32Array): void {
    const now = performance.now();

    // Anti-feedback: bungkam mic selama Aira sedang bicara + ekor gema
    if (this.callbacks.isAiraSpeaking()) {
      this.muteUntil = now + POST_TTS_MUTE_MS;
    }
    if (now < this.muteUntil) {
      this.pending = new Float32Array(0);
      this.preroll = [];
      this.segment = [];
      this.segmentSampleCount = 0;
      this.vadSpeaking = false;
      this.startStreak = 0;
      this.silenceWindows = 0;
      this.emitStateThrottled({ active: true, speaking: false, level: 0, mutedByTts: true });
      return;
    }

    // Gabungkan ke buffer pending lalu potong per jendela 80ms
    const combined = new Float32Array(this.pending.length + pcm16k.length);
    combined.set(this.pending, 0);
    combined.set(pcm16k, this.pending.length);
    let offset = 0;

    while (combined.length - offset >= VAD_WINDOW_SAMPLES) {
      const win = combined.slice(offset, offset + VAD_WINDOW_SAMPLES);
      offset += VAD_WINDOW_SAMPLES;
      this.processVadWindow(win);
    }

    this.pending = combined.slice(offset);
  }

  private processVadWindow(win: Float32Array): void {
    const rms = computeRms(win);

    if (this.calibCount < VAD_CALIB_WINDOWS) {
      this.noiseFloor = (this.noiseFloor * this.calibCount + rms) / (this.calibCount + 1);
      this.calibCount++;
      this.emitStateThrottled({ active: true, speaking: false, level: 0, mutedByTts: false });
      return;
    }

    const startThreshold = Math.max(this.noiseFloor * 2.8, 0.013);
    const endThreshold = Math.max(this.noiseFloor * 1.7, 0.008);
    const level = Math.min(1, rms / Math.max(startThreshold * 2.2, 0.05));

    if (!this.vadSpeaking) {
      // Adaptasi noise floor pelan saat ruangan hening
      if (rms < this.noiseFloor * 1.8) {
        this.noiseFloor = this.noiseFloor * 0.96 + rms * 0.04;
      }

      this.preroll.push(win);
      if (this.preroll.length > VAD_PREROLL_WINDOWS) {
        this.preroll.shift();
      }

      if (rms > startThreshold) {
        this.startStreak++;
        if (this.startStreak >= 2) {
          this.vadSpeaking = true;
          this.startStreak = 0;
          this.silenceWindows = 0;
          this.segment = [...this.preroll];
          this.segmentSampleCount = this.segment.reduce((acc, c) => acc + c.length, 0);
          this.preroll = [];
        }
      } else {
        this.startStreak = 0;
      }

      this.emitStateThrottled({
        active: true,
        speaking: this.vadSpeaking,
        level,
        mutedByTts: false,
      });
      return;
    }

    // Sedang merekam segmen ucapan
    this.segment.push(win);
    this.segmentSampleCount += win.length;

    if (rms < endThreshold) {
      this.silenceWindows++;
    } else {
      this.silenceWindows = 0;
    }

    const durationSec = this.segmentSampleCount / TARGET_SAMPLE_RATE;
    if (this.silenceWindows >= VAD_END_SILENCE_WINDOWS || durationSec >= VAD_MAX_SPEECH_SEC) {
      const merged = concatFloat32Arrays(this.segment);
      const tailSec = Math.min(0.5, this.silenceWindows * 0.08);
      this.vadSpeaking = false;
      this.startStreak = 0;
      this.silenceWindows = 0;
      this.segment = [];
      this.segmentSampleCount = 0;

      if (
        hasMeaningfulSpeechEnergy(merged, this.noiseFloor, {
          sampleRate: TARGET_SAMPLE_RATE,
          minDurationSec: 0.32,
          minPeak: 0.016,
          minSnr: 1.6,
          trimPrerollSec: 0.2,
          trimTailSec: tailSec,
        })
      ) {
        const wavB64 = encodeWav16BitBase64(merged, TARGET_SAMPLE_RATE);
        this.callbacks.onUtterance(wavB64);
      }
    }

    this.emitStateThrottled({
      active: true,
      speaking: this.vadSpeaking,
      level,
      mutedByTts: false,
    });
  }

  private emitStateThrottled(state: MicState): void {
    const now = performance.now();
    if (now - this.lastEmitMs < 60 && state.speaking === this.vadSpeaking) return;
    this.lastEmitMs = now;
    this.callbacks.onStateChange(state);
  }

  private resetBuffers(): void {
    this.manualChunks = [];
    this.manualSampleCount = 0;
    this.pending = new Float32Array(0);
    this.preroll = [];
    this.segment = [];
    this.segmentSampleCount = 0;
    this.vadSpeaking = false;
    this.startStreak = 0;
    this.silenceWindows = 0;
    this.calibCount = 0;
    this.noiseFloor = 0.004;
    this.muteUntil = 0;
  }

  private teardownAudio(): void {
    if (this.processor) {
      this.processor.onaudioprocess = null;
      try {
        this.processor.disconnect();
      } catch {
        /* ignore */
      }
      this.processor = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        /* ignore */
      }
      this.source = null;
    }
    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        /* ignore */
      }
      this.silentGain = null;
    }
    if (this.ctx) {
      const c = this.ctx;
      this.ctx = null;
      void c.close().catch(() => {
        /* ignore */
      });
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
  }
}
