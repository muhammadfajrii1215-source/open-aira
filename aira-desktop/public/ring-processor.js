/**
 * ring-processor.js — AudioWorkletProcessor: buffer cincin kontinu untuk
 * pemutaran PCM 16-bit 24kHz streaming (Gemini TTS), berjalan di audio thread.
 */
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

    // Jendela RMS ~33ms untuk lipsync akurat langsung dari audio thread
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
    // Jitter cushion: tahan sedikit (~160ms) sebelum mulai main agar stream SSE
    // tidak langsung kresek/putus-putus saat jeda jaringan singkat.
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
