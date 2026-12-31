import fs from 'fs';
import http from 'http';
import path from 'path';
import { execFileSync, spawn, type ChildProcess } from 'child_process';
import type { LanguageCode } from '../../shared/types';

export interface ChromeSttEvent {
  type: 'partial' | 'final' | 'error' | 'status';
  text?: string;
  message?: string;
}

const BCP47: Record<LanguageCode, string> = {
  id: 'id-ID',
  ja: 'ja-JP',
  en: 'en-US',
};

function findChromeExecutable(): string | null {
  const explicit = process.env.AIRA_CHROME_PATH;
  if (explicit && fs.existsSync(explicit)) return explicit;

  if (process.platform === 'win32') {
    for (const regKey of [
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe',
      'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe',
    ]) {
      try {
        const out = execFileSync('reg', ['query', regKey, '/ve'], {
          encoding: 'utf-8',
          timeout: 3000,
          windowsHide: true,
        });
        for (const line of out.split(/\r?\n/)) {
          const idx = line.indexOf('REG_SZ');
          if (idx !== -1) {
            const p = line.slice(idx + 6).trim();
            if (p && fs.existsSync(p)) return p;
          }
        }
      } catch {
        /* lanjut ke kandidat berikutnya */
      }
    }

    const candidates = [
      path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.PROGRAMFILES || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ];
    for (const c of candidates) {
      if (c && fs.existsSync(c)) return c;
    }
    return null;
  }

  if (process.platform === 'darwin') {
    const c = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    return fs.existsSync(c) ? c : null;
  }

  for (const c of [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function buildSidecarHtml(langTag: string): string {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Open-Aira STT</title></head>
<body>
<script>
const post = (payload) => fetch('/event', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload)
}).catch(() => {});

const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
let running = true;
let rec = null;

function startRec() {
  if (!running || !Ctor) {
    if (!Ctor) post({ type: 'error', message: 'SpeechRecognition tidak tersedia di Chrome ini.' });
    return;
  }
  try {
    rec = new Ctor();
    rec.lang = ${JSON.stringify(langTag)};
    rec.continuous = true;
    rec.interimResults = true;
    rec.onstart = () => post({ type: 'status', message: 'listening' });
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const txt = (res[0] && res[0].transcript) ? res[0].transcript.trim() : '';
        if (!txt) continue;
        if (res.isFinal) post({ type: 'final', text: txt });
        else interim += (interim ? ' ' : '') + txt;
      }
      if (interim) post({ type: 'partial', text: interim });
    };
    rec.onerror = (ev) => {
      const err = ev && ev.error ? String(ev.error) : 'unknown';
      if (err === 'no-speech' || err === 'aborted') return;
      post({ type: 'error', message: err });
    };
    rec.onend = () => {
      if (running) setTimeout(startRec, 250);
    };
    rec.start();
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
}

const es = new EventSource('/stream');
es.onmessage = (ev) => {
  if (ev.data === 'stop') {
    running = false;
    try { rec && rec.stop(); } catch {}
    window.close();
  }
};

startRec();
</script>
</body>
</html>`;
}

/**
 * Chrome Sidecar STT (Port TypeScript murni dari stt_chrome_sidecar.py):
 * - Memakai Google Chrome asli milik user secara offscreen (-32000) untuk
 *   menjalankan Web Speech API gratis & realtime tanpa API key.
 * - Zero npm dependencies (`http` + `child_process`).
 */
export class ChromeSttSidecar {
  private server: http.Server | null = null;
  private sseRes: http.ServerResponse | null = null;
  private child: ChildProcess | null = null;
  private running = false;

  constructor(
    private readonly userDataDir: string,
    private readonly onEvent: (ev: ChromeSttEvent) => void
  ) {}

  isRunning(): boolean {
    return this.running;
  }

  async start(language: LanguageCode): Promise<{ ok: boolean; error?: string }> {
    await this.stop();

    const chromePath = findChromeExecutable();
    if (!chromePath) {
      return {
        ok: false,
        error: 'Google Chrome tidak ditemukan. Install Google Chrome atau pilih Groq/Gemini STT.',
      };
    }

    const langTag = BCP47[language] ?? 'id-ID';
    const profileDir = path.join(this.userDataDir, 'chrome-stt-profile');
    fs.mkdirSync(path.join(profileDir, 'Default'), { recursive: true });

    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];

      if (req.method === 'GET' && urlPath === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(buildSidecarHtml(langTag));
        return;
      }

      if (req.method === 'GET' && urlPath === '/stream') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(': ok\n\n');
        this.sseRes = res;
        req.on('close', () => {
          if (this.sseRes === res) this.sseRes = null;
        });
        return;
      }

      if (req.method === 'POST' && urlPath === '/event') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > 64_000) req.destroy();
        });
        req.on('end', () => {
          res.writeHead(204);
          res.end();
          try {
            const ev = JSON.parse(body) as ChromeSttEvent;
            this.onEvent(ev);
          } catch {
            /* ignore malformed payload */
          }
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    const port = await new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') resolve(addr.port);
        else reject(new Error('Gagal binding port loopback STT.'));
      });
    });

    // Pra-izinkan akses mikrofon untuk origin loopback di profil sidecar Chrome
    const origin = `http://127.0.0.1:${port}`;
    try {
      const prefsPath = path.join(profileDir, 'Default', 'Preferences');
      const prefs = {
        profile: {
          content_settings: {
            exceptions: {
              media_stream_mic: {
                [`${origin},*`]: { setting: 1 },
              },
            },
          },
        },
      };
      fs.writeFileSync(prefsPath, JSON.stringify(prefs), 'utf-8');
    } catch {
      /* lanjut dengan --use-fake-ui-for-media-stream */
    }

    const args = [
      `--user-data-dir=${profileDir}`,
      '--use-fake-ui-for-media-stream',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-timer-throttling',
      '--window-position=-32000,-32000',
      '--window-size=10,10',
      `--app=${origin}/`,
    ];

    const child = spawn(chromePath, args, {
      stdio: 'ignore',
      detached: false,
      windowsHide: false,
    });
    child.on('exit', () => {
      if (this.child === child) {
        this.running = false;
        this.child = null;
      }
    });

    this.server = server;
    this.child = child;
    this.running = true;
    return { ok: true };
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.sseRes) {
      try {
        this.sseRes.write('data: stop\n\n');
        this.sseRes.end();
      } catch {
        /* ignore */
      }
      this.sseRes = null;
    }
    if (this.child) {
      const proc = this.child;
      this.child = null;
      try {
        proc.kill();
      } catch {
        /* ignore */
      }
    }
    if (this.server) {
      const srv = this.server;
      this.server = null;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
}
