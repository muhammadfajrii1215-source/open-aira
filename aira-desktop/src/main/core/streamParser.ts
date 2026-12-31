import type { ExpressionName } from '../../shared/types';
import { TTS_EXPRESSION_TAG_SET } from '../providers/tts';

const VALID_EXPRESSIONS = new Set<ExpressionName>([
  'neutral',
  'happy',
  'angry',
  'sad',
  'relaxed',
  'surprised',
]);

export interface TagParseResult {
  emotionEvent?: { expression: ExpressionName; action: string };
  /** Teks BERSIH untuk ditampilkan di bubble chat & disimpan ke SQLite (tanpa tag apa pun). */
  textDelta: string;
  /** Teks untuk TTS (mempertahankan tag ekspresi whitelist jika TTS mendukungnya). */
  ttsDelta: string;
}

/**
 * Parser streaming dual-channel:
 * 1. Mem-parsing prefix tag `[expression|action]` di awal respons LLM untuk animasi 3D.
 * 2. Memisahkan output menjadi 2 jalur:
 *    - `textDelta`: 100% bersih tanpa tag `[...]` untuk UI & riwayat chat.
 *    - `ttsDelta`: mempertahankan tag ekspresi whitelist (mis. `[giggles]`, `[flustered]`)
 *      bila TTS aktif mendukung inline tags (seperti Gemini 3.8 TTS).
 */
export class StreamTagParser {
  private decided = false;
  private buffer = '';
  private inlineBuffer = '';
  private readonly allowTtsTags: boolean;
  private readonly ttsWhitelist: ReadonlySet<string>;
  public expression: ExpressionName = 'neutral';
  public action = 'ngobrol';

  constructor(allowTtsTags = false, ttsWhitelist: ReadonlySet<string> = TTS_EXPRESSION_TAG_SET) {
    this.allowTtsTags = allowTtsTags;
    this.ttsWhitelist = ttsWhitelist;
  }

  private splitInline(chunk: string): { textDelta: string; ttsDelta: string } {
    if (!chunk) return { textDelta: '', ttsDelta: '' };
    const src = this.inlineBuffer + chunk;
    this.inlineBuffer = '';

    let textOut = '';
    let ttsOut = '';
    let i = 0;

    while (i < src.length) {
      const openIdx = src.indexOf('[', i);
      if (openIdx === -1) {
        const rest = src.slice(i);
        textOut += rest;
        ttsOut += rest;
        break;
      }

      const before = src.slice(i, openIdx);
      textOut += before;
      ttsOut += before;

      const closeIdx = src.indexOf(']', openIdx + 1);
      if (closeIdx === -1) {
        const pending = src.slice(openIdx);
        if (pending.length <= 28) {
          this.inlineBuffer = pending;
          break;
        }
        // Terlalu panjang tanpa penutup -> anggap teks biasa
        textOut += pending;
        ttsOut += pending;
        break;
      }

      const inside = src.slice(openIdx + 1, closeIdx).trim().toLowerCase();
      if (this.ttsWhitelist.has(inside)) {
        if (this.allowTtsTags) {
          ttsOut += `[${inside}]`;
        }
        // Jangan tinggalkan spasi ganda / spasi di awal di UI setelah tag dihapus
        if (textOut.endsWith(' ') && src[closeIdx + 1] === ' ') {
          textOut = textOut.slice(0, -1);
        } else if (textOut.length === 0 && src[closeIdx + 1] === ' ') {
          if (this.allowTtsTags) ttsOut += ' ';
          i = closeIdx + 2;
          continue;
        }
      } else {
        // Bukan tag ekspresi whitelist: biarkan apa adanya sebagai teks biasa
        const rawTag = src.slice(openIdx, closeIdx + 1);
        textOut += rawTag;
        ttsOut += rawTag;
      }
      i = closeIdx + 1;
    }

    return { textDelta: textOut, ttsDelta: ttsOut };
  }

  push(chunk: string): TagParseResult {
    if (this.decided) {
      return this.splitInline(chunk);
    }

    this.buffer += chunk;
    const trimmedStart = this.buffer.trimStart();

    if (!trimmedStart) {
      return { textDelta: '', ttsDelta: '' };
    }

    if (!trimmedStart.startsWith('[')) {
      this.decided = true;
      const out = this.buffer;
      this.buffer = '';
      const split = this.splitInline(out);
      return {
        emotionEvent: { expression: 'neutral', action: 'ngobrol' },
        ...split,
      };
    }

    const closeIdx = trimmedStart.indexOf(']');
    if (closeIdx === -1) {
      if (trimmedStart.length > 36) {
        this.decided = true;
        const out = this.buffer;
        this.buffer = '';
        const split = this.splitInline(out);
        return {
          emotionEvent: { expression: 'neutral', action: 'ngobrol' },
          ...split,
        };
      }
      return { textDelta: '', ttsDelta: '' };
    }

    const inside = trimmedStart.slice(1, closeIdx).trim();
    const rest = trimmedStart.slice(closeIdx + 1).replace(/^\s+/, '');
    const parts = inside.split('|').map((p) => p.trim().toLowerCase());
    const rawExpr = parts[0] as ExpressionName;
    const rawAction = parts[1] || 'ngobrol';

    if (VALID_EXPRESSIONS.has(rawExpr)) {
      this.expression = rawExpr;
      this.action = rawAction.replace(/[^a-z0-9_-]/g, '') || 'ngobrol';
      this.decided = true;
      this.buffer = '';
      const split = this.splitInline(rest);
      return {
        emotionEvent: { expression: this.expression, action: this.action },
        ...split,
      };
    }

    // Jika ternyata tag pertama adalah inline TTS tag seperti `[giggles] Halo!`
    if (this.ttsWhitelist.has(inside.toLowerCase())) {
      this.decided = true;
      this.buffer = '';
      const split = this.splitInline(trimmedStart);
      return {
        emotionEvent: { expression: 'neutral', action: 'ngobrol' },
        ...split,
      };
    }

    // Tag tidak dikenali -> buang bila berbentuk meta (`[bingung|aneh]`), atau lepas sebagai teks.
    this.decided = true;
    this.buffer = '';
    const looksLikeMeta = parts.length === 2 || /^[a-z_]+$/.test(inside);
    const split = this.splitInline(looksLikeMeta ? rest : trimmedStart);
    return {
      emotionEvent: { expression: 'neutral', action: 'ngobrol' },
      ...split,
    };
  }

  flush(): TagParseResult {
    if (!this.decided && this.buffer) {
      this.decided = true;
      const out = this.buffer;
      this.buffer = '';
      const split = this.splitInline(out);
      const pending = this.inlineBuffer;
      this.inlineBuffer = '';
      return {
        emotionEvent: { expression: 'neutral', action: 'ngobrol' },
        textDelta: split.textDelta + pending,
        ttsDelta: split.ttsDelta + pending,
      };
    }
    if (this.inlineBuffer) {
      const pending = this.inlineBuffer;
      this.inlineBuffer = '';
      return { textDelta: pending, ttsDelta: pending };
    }
    return { textDelta: '', ttsDelta: '' };
  }
}

/**
 * Memecah delta teks menjadi kalimat utuh untuk Sentence-Chunked TTS.
 * Mencegah fragmen sangat pendek memicu request TTS terpisah yang boros.
 */
export class SentenceSplitter {
  private buffer = '';
  private readonly minChars: number;

  constructor(minChars = 18) {
    this.minChars = minChars;
  }

  push(delta: string): string[] {
    this.buffer += delta;
    const ready: string[] = [];

    while (true) {
      let splitAt = -1;
      for (let i = 0; i < this.buffer.length; i++) {
        const ch = this.buffer[i];
        const isEnd = ch === '.' || ch === '!' || ch === '?' || ch === '。' || ch === '！' || ch === '？' || ch === '\n';
        if (isEnd) {
          // Hindari memecah elipsis "..." di tengah
          if (ch === '.' && this.buffer[i + 1] === '.') continue;
          const candidate = this.buffer.slice(0, i + 1).trim();
          if (candidate.length >= this.minChars || ch === '\n') {
            splitAt = i + 1;
            break;
          }
        }
      }

      if (splitAt === -1) break;
      const sentence = this.buffer.slice(0, splitAt).trim();
      this.buffer = this.buffer.slice(splitAt).trimStart();
      if (sentence) ready.push(sentence);
    }

    return ready;
  }

  flush(): string[] {
    const rest = this.buffer.trim();
    this.buffer = '';
    return rest ? [rest] : [];
  }
}
