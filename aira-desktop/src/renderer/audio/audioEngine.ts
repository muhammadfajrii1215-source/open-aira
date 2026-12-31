/**
 * Audio Engine Open-Aira:
 * 1. Streaming PCM 16-bit LE 24kHz via AudioWorklet (`./ring-processor.js`) —
 *    satu aliran audio kontinu bebas kresek/gap untuk Gemini TTS, dengan RMS
 *    lipsync akurat langsung dari audio thread.
 * 2. Cloud MP3 (Fish Audio / ElevenLabs) via WebAudio API.
 * 3. OS/Web Native Speech Synthesis (gratis, offline fallback).
 */
const RING_PROCESSOR_SOURCE = `
class RingProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._queue = [];
    this._offset = 0;
    this._queuedSamples = 0;
    this._started = false;
    this._prebufferSamples = Math.max(1, Math.round(sampleRate * 0.16));
    this._endRequested = false;
    this._drainedSignaled = false;
    this._winSize = Math.max(1, Math.round(sampleRate * 0.033));
    this._winBuf = new Float32Array(this._winSize);
    this._winPos = 0;

    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.type === 'chunk') {
        this._queue.push(d.samples);
        this._queuedSamples += d.samples.length;
        this._endRequested = false;
        this._drainedSignaled = false;
      } else if (d.type === 'flush') {
        this._queue = [];
        this._offset = 0;
        this._queuedSamples = 0;
        this._started = false;
        this._winPos = 0;
        this._endRequested = false;
        this._drainedSignaled = false;
      } else if (d.type === 'end') {
        this._endRequested = true;
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0][0];
    if (!this._started) {
      if (this._queuedSamples >= this._prebufferSamples || (this._endRequested && this._queuedSamples > 0)) {
        this._started = true;
        this.port.postMessage({ type: 'started', at: currentTime });
      }
    }
    for (let i = 0; i < out.length; i++) {
      let s = 0;
      if (this._started && this._queue.length > 0) {
        const cur = this._queue[0];
        s = cur[this._offset++];
        this._queuedSamples = Math.max(0, this._queuedSamples - 1);
        if (this._offset >= cur.length) {
          this._queue.shift();
          this._offset = 0;
        }
      }
      out[i] = s;
      this._winBuf[this._winPos++] = s;
      if (this._winPos >= this._winSize) {
        let sum = 0;
        for (let j = 0; j < this._winSize; j++) {
          sum += this._winBuf[j] * this._winBuf[j];
        }
        const rms = Math.sqrt(sum / this._winSize);
        this.port.postMessage({ type: 'rms', rms, heardAt: currentTime });
        this._winPos = 0;
      }
    }
    if (this._endRequested && this._queue.length === 0 && !this._drainedSignaled) {
      this._drainedSignaled = true;
      this._started = false;
      this.port.postMessage({ type: 'drained' });
    }
    return true;
  }
}
registerProcessor('ring-processor', RingProcessor);
`;

export class AudioEngine {
  // Jalur 1: AudioWorklet PCM (Gemini TTS)
  private pcmCtx: AudioContext | null = null;
  private pcmNode: AudioWorkletNode | null = null;
  private pcmReady: Promise<void> | null = null;
  private pcmLevel = 0;
  private pcmPlaying = false;
  private startedCallbacks = new Set<() => void>();
  private drainedCallbacks = new Set<() => void>();

  onPlaybackStart(cb: () => void): () => void {
    this.startedCallbacks.add(cb);
    return () => this.startedCallbacks.delete(cb);
  }

  onPlaybackDrained(cb: () => void): () => void {
    this.drainedCallbacks.add(cb);
    return () => this.drainedCallbacks.delete(cb);
  }

  private fireStarted(): void {
    for (const cb of this.startedCallbacks) cb();
  }

  private fireDrained(): void {
    for (const cb of this.drainedCallbacks) cb();
  }

  // Jalur 2: MP3 cloud & Native TTS
  private mp3Ctx: AudioContext | null = null;
  private mp3Analyser: AnalyserNode | null = null;
  private freqData = new Uint8Array(64);
  private currentSource: AudioBufferSourceNode | null = null;
  private queue: Array<() => Promise<void>> = [];
  private draining = false;
  private mp3Playing = false;
  private nativeSpeaking = false;
  private stopped = false;

  private ensurePcmWorklet(sampleRate = 24000): Promise<void> {
    if (this.pcmReady && this.pcmCtx && this.pcmCtx.sampleRate === sampleRate) {
      return this.pcmReady;
    }
    this.pcmReady = (async () => {
      if (this.pcmCtx) {
        try {
          await this.pcmCtx.close();
        } catch {
          /* ignore */
        }
      }
      this.pcmCtx = new AudioContext({ sampleRate });
      const blobUrl = URL.createObjectURL(
        new Blob([RING_PROCESSOR_SOURCE], { type: 'application/javascript' })
      );
      try {
        await this.pcmCtx.audioWorklet.addModule(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
      this.pcmNode = new AudioWorkletNode(this.pcmCtx, 'ring-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      this.pcmNode.port.onmessage = (e: MessageEvent<{ type: string; rms?: number }>) => {
        if (e.data.type === 'started') {
          this.pcmPlaying = true;
          this.fireStarted();
        } else if (e.data.type === 'rms') {
          this.pcmLevel = Math.min(1, (e.data.rms ?? 0) * 14.0);
        } else if (e.data.type === 'drained') {
          this.pcmLevel = 0;
          this.pcmPlaying = false;
          this.fireDrained();
        }
      };
      this.pcmNode.connect(this.pcmCtx.destination);
    })();
    return this.pcmReady;
  }

  async addPcmChunk(base64: string, sampleRate = 24000): Promise<void> {
    this.stopped = false;
    try {
      await this.ensurePcmWorklet(sampleRate);
      if (this.stopped || !this.pcmCtx || !this.pcmNode) {
        this.pcmPlaying = false;
        return;
      }
      if (this.pcmCtx.state === 'suspended') {
        await this.pcmCtx.resume();
      }
      const bin = atob(base64);
      const n = Math.floor(bin.length / 2);
      if (n === 0) return;
      const f32 = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
        if (v >= 0x8000) v -= 0x10000;
        f32[i] = v / 32768;
      }
      this.pcmPlaying = true;
      this.pcmNode.port.postMessage({ type: 'chunk', samples: f32 }, [f32.buffer]);
    } catch {
      this.pcmPlaying = false;
      this.pcmLevel = 0;
    }
  }

  async finishPcmStream(): Promise<void> {
    if (!this.pcmReady || !this.pcmNode) {
      this.pcmPlaying = false;
      return;
    }
    try {
      await this.pcmReady;
      this.pcmNode.port.postMessage({ type: 'end' });
    } catch {
      this.pcmPlaying = false;
    }
  }

  private ensureMp3Context(): AudioContext {
    if (!this.mp3Ctx) {
      this.mp3Ctx = new AudioContext();
      this.mp3Analyser = this.mp3Ctx.createAnalyser();
      this.mp3Analyser.fftSize = 128;
      this.freqData = new Uint8Array(this.mp3Analyser.frequencyBinCount);
      this.mp3Analyser.connect(this.mp3Ctx.destination);
    }
    if (this.mp3Ctx.state === 'suspended') {
      void this.mp3Ctx.resume();
    }
    return this.mp3Ctx;
  }

  /** Benar saat suara Aira (PCM/MP3/Native) aktif diputar — tetap true selama jeda antar-kalimat hingga drained! */
  isSpeaking(): boolean {
    return this.pcmPlaying || this.mp3Playing || this.nativeSpeaking;
  }

  /** Level amplitudo 0..1 untuk viseme lipsync & anggukan kepala. */
  getCurrentLevel(): number {
    if (this.pcmLevel > 0.01) return this.pcmLevel;
    if (this.nativeSpeaking) {
      const t = performance.now() / 1000;
      return Math.max(0, 0.35 + 0.4 * Math.sin(t * 14) * Math.cos(t * 5.3));
    }
    if (!this.mp3Analyser || !this.mp3Playing) return 0;
    this.mp3Analyser.getByteFrequencyData(this.freqData);
    let sum = 0;
    const len = Math.min(20, this.freqData.length);
    for (let i = 0; i < len; i++) sum += this.freqData[i];
    return Math.min(1, sum / (len * 180));
  }

  enqueueCloudAudio(base64: string, _mimeType = 'audio/mpeg'): void {
    this.stopped = false;
    this.queue.push(async () => {
      if (this.stopped) return;
      const ctx = this.ensureMp3Context();
      const raw = atob(base64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
      if (this.stopped) return;

      await new Promise<void>((resolve) => {
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(this.mp3Analyser!);
        this.currentSource = src;
        this.mp3Playing = true;
        this.fireStarted();
        src.onended = () => {
          this.mp3Playing = false;
          this.currentSource = null;
          if (this.queue.length === 0) this.fireDrained();
          resolve();
        };
        src.start();
      });
    });
    void this.drain();
  }

  enqueueNativeSpeech(text: string, lang = 'id', rate = 1.05, pitch = 1.1): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    this.stopped = false;
    this.queue.push(
      () =>
        new Promise<void>((resolve) => {
          if (this.stopped) {
            resolve();
            return;
          }
          const utter = new SpeechSynthesisUtterance(text);
          const targetLang = lang === 'ja' ? 'ja-JP' : lang === 'en' ? 'en-US' : 'id-ID';
          utter.lang = targetLang;
          utter.rate = rate;
          utter.pitch = pitch;
          const voices = window.speechSynthesis.getVoices?.() ?? [];
          const preferred = voices.find((v) => v.lang.toLowerCase().startsWith(lang));
          if (preferred) utter.voice = preferred;
          utter.onstart = () => {
            this.nativeSpeaking = true;
            this.fireStarted();
          };
          utter.onend = () => {
            this.nativeSpeaking = false;
            if (this.queue.length === 0) this.fireDrained();
            resolve();
          };
          utter.onerror = () => {
            this.nativeSpeaking = false;
            if (this.queue.length === 0) this.fireDrained();
            resolve();
          };
          setTimeout(() => {
            if (this.stopped) {
              resolve();
              return;
            }
            window.speechSynthesis.speak(utter);
          }, 40);
        })
    );
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length > 0 && !this.stopped) {
        const task = this.queue.shift()!;
        try {
          await task();
        } catch {
          this.mp3Playing = false;
          this.nativeSpeaking = false;
        }
      }
    } finally {
      this.draining = false;
    }
  }

  stop(): void {
    this.stopped = true;
    this.queue = [];
    this.mp3Playing = false;
    this.nativeSpeaking = false;
    this.pcmPlaying = false;
    this.pcmLevel = 0;

    if (this.pcmNode) {
      try {
        this.pcmNode.port.postMessage({ type: 'flush' });
      } catch {
        /* ignore */
      }
    }
    if (this.currentSource) {
      try {
        this.currentSource.stop();
      } catch {
        /* ignore */
      }
      this.currentSource = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }
}

export const audioEngine = new AudioEngine();
