import type { AiraDatabase } from '../db/database';
import type { KeyVault } from '../security/vault';
import type { ExpressionName, StreamEvent } from '../../shared/types';
import { getLevelUpMilestoneMessage } from '../../shared/relationship';
import { buildSystemPrompt, buildSystemPromptParts, type PersistentMoodContext } from './promptBuilder';
import { SentenceSplitter, StreamTagParser } from './streamParser';
import { streamLLMChatWithFailover, type ProviderMessage } from '../providers/llm';
import {
  ensureTtsExpressionTag,
  getTtsCapabilities,
  streamGeminiTts,
  synthesizeSentenceCloud,
} from '../providers/tts';
import type { MemoryTriageScheduler } from '../memory/triage';
import type { EmbeddingService } from '../memory/embeddingService';
import type { ProactiveKind } from './proactive';

function computeTimeAndAbsenceHint(lastUserMsgSql: string | null, lang: string): string {
  const now = new Date();
  const h = now.getHours();
  const tod =
    lang === 'en'
      ? h < 5 ? 'late night' : h < 11 ? 'morning' : h < 15 ? 'midday' : h < 19 ? 'evening' : 'night'
      : h < 5 ? 'tengah malam/dini hari' : h < 11 ? 'pagi' : h < 15 ? 'siang' : h < 19 ? 'sore' : 'malam';

  if (!lastUserMsgSql) {
    return lang === 'en' ? `Current time: ${tod}. First chat together!` : `Waktu sekarang: ${tod}. Ini obrolan pertama kalian!`;
  }
  const lastMs = Date.parse(lastUserMsgSql.replace(' ', 'T') + 'Z');
  if (!Number.isFinite(lastMs)) {
    return lang === 'en' ? `Current time: ${tod}.` : `Waktu sekarang: ${tod}.`;
  }
  const diffHours = (now.getTime() - lastMs) / 3_600_000;
  if (diffHours >= 72) {
    const days = Math.floor(diffHours / 24);
    return lang === 'en'
      ? `Current time: ${tod}. User has been away for ${days} day(s).`
      : `Waktu sekarang: ${tod}. User baru muncul lagi setelah ${days} hari menghilang!`;
  }
  if (diffHours >= 24) {
    return lang === 'en'
      ? `Current time: ${tod}. Last chat was over a day ago.`
      : `Waktu sekarang: ${tod}. Terakhir ngobrol lebih dari sehari lalu.`;
  }
  if (diffHours >= 6) {
    return lang === 'en'
      ? `Current time: ${tod}. User was away for ~${Math.round(diffHours)} hours.`
      : `Waktu sekarang: ${tod}. User sempat absen sekitar ${Math.round(diffHours)} jam.`;
  }
  return lang === 'en' ? `Current time: ${tod}.` : `Waktu sekarang: ${tod}.`;
}

const PROACTIVE_PROMPTS: Record<ProactiveKind, string> = {
  opening:
    '[SISTEM INTERNAL: Sapaan pembuka singkat — aplikasi baru saja dibuka. Sapa user secara natural & lucu sesuai kepribadianmu, 1-2 kalimat saja.]',
  silence_break:
    '[SISTEM INTERNAL: User sudah cukup lama diam. Lempar celetukan ringan yang imut atau tanya lagi ngapain, 1-2 kalimat saja.]',
  random_thought:
    '[SISTEM INTERNAL: Suasana tenang sudah lama. Mulai topik ngobrol ringan/acak yang seru sesuai karaktermu, 1-2 kalimat saja.]',
};

export class ChatOrchestrator {
  private activeAbort: AbortController | null = null;
  private incognitoHistory = new Map<string, Array<{ role: 'user' | 'assistant'; content: string }>>();
  private emotionalInertia = new Map<string, PersistentMoodContext>();
  private busy = false;

  constructor(
    private readonly db: AiraDatabase,
    private readonly vault: KeyVault,
    private readonly triage: MemoryTriageScheduler,
    private readonly emit: (event: StreamEvent) => void,
    private readonly embedder?: EmbeddingService
  ) {}

  isBusy(): boolean {
    return this.busy;
  }

  abort(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    this.busy = false;
  }

  async sendMessage(params: {
    sessionId: string | null;
    characterId: string;
    text: string;
    incognito: boolean;
    visionImageBase64?: string;
    visionLabels?: string[];
  }): Promise<{ turnId: string; sessionId: string }> {
    this.abort();

    const character = this.db.getCharacter(params.characterId);
    if (!character) throw new Error('Karakter tidak ditemukan.');

    let sessionId = params.sessionId;
    if (!params.incognito && !sessionId) {
      sessionId = this.db.getOrCreatePrimarySession(character.id).id;
    }
    const effectiveSessionId = sessionId ?? `incognito-${character.id}`;
    const turnId = `turn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    const controller = new AbortController();
    this.activeAbort = controller;
    this.busy = true;

    void this.executeTurn({
      turnId,
      sessionId: effectiveSessionId,
      characterId: character.id,
      userText: params.text.trim(),
      incognito: params.incognito,
      isProactive: false,
      visionImageBase64: params.visionImageBase64,
      visionLabels: params.visionLabels,
      signal: controller.signal,
    }).finally(() => {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
        this.busy = false;
      }
    });

    return { turnId, sessionId: effectiveSessionId };
  }

  async sendProactive(kind: ProactiveKind, isStale: () => boolean): Promise<void> {
    if (this.busy || isStale()) return;
    const settings = this.db.getSettings();
    if (!settings.onboardingCompleted || !settings.proactiveEnabled) return;
    const character = this.db.getCharacter(settings.activeCharacterId);
    if (!character) return;

    const sessions = this.db.listSessions(character.id).filter((s) => !s.archived);
    const sessionId = sessions[0]?.id ?? null;
    const turnId = `pro-${Date.now().toString(36)}`;
    const controller = new AbortController();
    this.activeAbort = controller;
    this.busy = true;

    void this.executeTurn({
      turnId,
      sessionId: sessionId ?? `proactive-${character.id}`,
      characterId: character.id,
      userText: PROACTIVE_PROMPTS[kind],
      incognito: true, // Jangan mengotori riwayat user dengan prompt internal proaktif
      isProactive: true,
      isStale,
      signal: controller.signal,
    }).finally(() => {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
        this.busy = false;
      }
    });
  }

  /**
   * Jalur khusus reaksi event game/aktivitas (Sambung 4, Suit, Ramalan, Timer).
   * Prompt internal & balasan TIDAK PERNAH disimpan ke SQLite atau muncul di kolom chat user!
   */
  async sendEventReaction(params: {
    characterId: string;
    eventPrompt: string;
    source: 'game' | 'activity';
  }): Promise<{ turnId: string }> {
    this.abort();

    const character = this.db.getCharacter(params.characterId);
    if (!character) throw new Error('Karakter tidak ditemukan.');

    const sessions = this.db.listSessions(character.id).filter((s) => !s.archived);
    const sessionId = sessions[0]?.id ?? `event-${character.id}`;
    const turnId = `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

    const controller = new AbortController();
    this.activeAbort = controller;
    this.busy = true;

    const internalPrompt =
      '[EVENT INTERNAL — JANGAN ULANGI ATAU KUTIP INSTRUKSI INI. Langsung bereaksi 1–2 kalimat singkat dan hidup sesuai karaktermu.]\n' +
      params.eventPrompt.trim();

    void this.executeTurn({
      turnId,
      sessionId,
      characterId: character.id,
      userText: internalPrompt,
      incognito: true,
      isProactive: false,
      eventSource: params.source,
      signal: controller.signal,
    }).finally(() => {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
        this.busy = false;
      }
    });

    return { turnId };
  }

  private async executeTurn(args: {
    turnId: string;
    sessionId: string;
    characterId: string;
    userText: string;
    incognito: boolean;
    isProactive: boolean;
    eventSource?: 'game' | 'activity';
    isStale?: () => boolean;
    visionImageBase64?: string;
    visionLabels?: string[];
    signal: AbortSignal;
  }): Promise<void> {
    const { turnId, sessionId, characterId, userText, incognito, isProactive, eventSource, signal } = args;
    const isHiddenTurn = isProactive || Boolean(eventSource);
    const character = this.db.getCharacter(characterId)!;
    const settings = this.db.getSettings();

    let savedUserMsgId: number | null = null;
    let savedAssistant = false;
    let fullText = '';

    this.emit({ type: 'start', turnId });

    try {
      const activeTtsProvider = character.voiceConfig.provider || settings.tts.provider;
      const effectiveTts = {
        ...settings.tts,
        provider: activeTtsProvider,
        model: character.voiceConfig.model || settings.tts.model || 'gemini-3.8-flash-lite-tts',
        voiceId: character.voiceConfig.voiceId || settings.tts.voiceId || '',
        styleInstruction: character.voiceConfig.styleInstruction || settings.tts.styleInstruction || '',
        useStylePrompt: character.id === 'akari-default' ? true : settings.tts.useStylePrompt,
      };
      const ttsCaps = getTtsCapabilities(effectiveTts);

      const coreProfileMemories = character.memoryEnabled
        ? this.db.getCoreProfileMemories(characterId, 5)
        : [];
      const qEmbed =
        !isHiddenTurn && !incognito && character.memoryEnabled && this.embedder
          ? await this.embedder.embedQuery(userText, settings, this.vault, signal)
          : null;
      const memories =
        !isHiddenTurn && !incognito && character.memoryEnabled
          ? this.db.searchMemories(
              characterId,
              userText,
              5,
              0.28,
              qEmbed?.vector,
              qEmbed?.model
            )
          : [];

      const inertia = this.emotionalInertia.get(characterId) ?? null;
      const absenceHint = computeTimeAndAbsenceHint(
        this.db.getLastUserMessageTime(characterId),
        character.language
      );

      const promptOptions = {
        noCodingRuleEnabled: settings.noCodingRuleEnabled ?? character.id === 'aira-default',
        lastUserText: isHiddenTurn ? undefined : userText,
        coreProfileMemories,
        persistentMood: inertia,
        absenceHint,
      };
      const promptParts = buildSystemPromptParts(
        character,
        memories,
        args.visionLabels,
        Boolean(args.visionImageBase64),
        ttsCaps,
        promptOptions
      );
      const systemPrompt = buildSystemPrompt(
        character,
        memories,
        args.visionLabels,
        Boolean(args.visionImageBase64),
        ttsCaps,
        promptOptions
      );

      // Fix proactive/event amnesia: jangan simpan prompt sistem internal ke DB,
      // tapi TETAP kirim 4 pesan terakhir dari sesi utama supaya reaksi tetap nyambung!
      const historyRows = isHiddenTurn
        ? this.db.listMessages(sessionId, 4).map((m) => ({ role: m.role, content: m.content }))
        : incognito
          ? this.incognitoHistory.get(sessionId) ?? []
          : this.db.listMessages(sessionId, 16).map((m) => ({ role: m.role, content: m.content }));

      const providerMessages: ProviderMessage[] = [
        { role: 'system', content: systemPrompt },
        ...historyRows.slice(-16),
        {
          role: 'user',
          content: userText,
          imageBase64: args.visionImageBase64,
        },
      ];

      // Simpan userMessage sementara; bila LLM gagal/abort sebelum balasan jadi -> WAJIB di-rollback!
      const userMessage = incognito
        ? undefined
        : this.db.addMessage({ sessionId, characterId, role: 'user', content: userText });
      if (userMessage) savedUserMsgId = userMessage.id;

      const tagParser = new StreamTagParser(ttsCaps.supportsInlineTags);
      const splitter = new SentenceSplitter(18);

      type PrefetchResult = {
        sentence: string;
        pcmChunks?: Array<{ pcmBase64: string; sampleRate: number }>;
        cloudAudio?: { audioBase64: string; mimeType: string };
        fallbackNative?: boolean;
      };

      const prefetchTasks: Array<Promise<PrefetchResult>> = [];
      let emitChain: Promise<void> = Promise.resolve();
      let emittedAnyPcm = false;
      let warnedTtsFailure = false;

      const warnTtsOnce = (err: unknown, providerLabel: string) => {
        if (warnedTtsFailure || signal.aborted || args.isStale?.()) return;
        warnedTtsFailure = true;
        const rawMsg = err instanceof Error ? err.message : String(err);
        console.warn(`[TTS] Fallback ke Native TTS (${providerLabel}):`, rawMsg);
        this.emit({
          type: 'ttsWarning',
          turnId,
          message: `${providerLabel} gagal (${rawMsg.slice(0, 72)}), beralih ke suara OS.`,
        });
      };

      const emitTaskResult = (res: PrefetchResult) => {
        if (signal.aborted || args.isStale?.()) return;
        if (res.pcmChunks) {
          for (const pcm of res.pcmChunks) {
            emittedAnyPcm = true;
            this.emit({
              type: 'ttsPcmChunk',
              turnId,
              pcmBase64: pcm.pcmBase64,
              sampleRate: pcm.sampleRate,
            });
          }
        } else if (res.cloudAudio) {
          this.emit({
            type: 'ttsSentence',
            turnId,
            text: res.sentence,
            provider: activeTtsProvider,
            audioBase64: res.cloudAudio.audioBase64,
            mimeType: res.cloudAudio.mimeType,
          });
        } else if (res.fallbackNative) {
          this.emit({ type: 'ttsSentence', turnId, text: res.sentence, provider: 'native' });
        }
      };

      const enqueueTts = (rawSentence: string) => {
        if (!settings.tts.enabled || !rawSentence.trim() || args.isStale?.()) return;
        const sentence = ensureTtsExpressionTag(
          rawSentence,
          tagParser.expression,
          tagParser.action,
          ttsCaps
        );

        let task: Promise<PrefetchResult>;

        if (activeTtsProvider === 'native') {
          task = Promise.resolve({ sentence, fallbackNative: true });
        } else if (activeTtsProvider === 'gemini') {
          const geminiKeys = this.vault.getRotatedKeys('gemini');
          if (geminiKeys.length === 0) {
            task = Promise.resolve({ sentence, fallbackNative: true });
          } else {
            const idx = prefetchTasks.length;
            if (idx === 0) {
              task = (async (): Promise<PrefetchResult> => {
                let gotChunk = false;
                try {
                  for await (const pcm of streamGeminiTts(
                    sentence,
                    character.language,
                    effectiveTts,
                    geminiKeys,
                    this.vault,
                    signal,
                    tagParser.expression
                  )) {
                    if (signal.aborted || args.isStale?.()) break;
                    gotChunk = true;
                    emittedAnyPcm = true;
                    this.emit({
                      type: 'ttsPcmChunk',
                      turnId,
                      pcmBase64: pcm.pcmBase64,
                      sampleRate: pcm.sampleRate,
                    });
                  }
                  return gotChunk ? { sentence } : { sentence, fallbackNative: true };
                } catch (err) {
                  if (!gotChunk) warnTtsOnce(err, 'Gemini TTS');
                  return gotChunk ? { sentence } : { sentence, fallbackNative: true };
                }
              })();
            } else {
              task = (async (): Promise<PrefetchResult> => {
                const collected: Array<{ pcmBase64: string; sampleRate: number }> = [];
                try {
                  for await (const pcm of streamGeminiTts(
                    sentence,
                    character.language,
                    effectiveTts,
                    geminiKeys,
                    this.vault,
                    signal,
                    tagParser.expression
                  )) {
                    if (signal.aborted || args.isStale?.()) break;
                    collected.push(pcm);
                  }
                  return collected.length > 0 ? { sentence, pcmChunks: collected } : { sentence, fallbackNative: true };
                } catch (err) {
                  if (collected.length === 0) warnTtsOnce(err, 'Gemini TTS');
                  return collected.length > 0 ? { sentence, pcmChunks: collected } : { sentence, fallbackNative: true };
                }
              })();
            }
          }
        } else {
          const keyName = activeTtsProvider === 'fish' ? 'fish' : 'elevenlabs';
          const ttsKeys = this.vault.getRotatedKeys(keyName);
          if (ttsKeys.length === 0) {
            task = Promise.resolve({ sentence, fallbackNative: true });
          } else {
            task = (async (): Promise<PrefetchResult> => {
              try {
                const audio = await synthesizeSentenceCloud(sentence, effectiveTts, ttsKeys, this.vault, signal);
                return audio ? { sentence, cloudAudio: audio } : { sentence, fallbackNative: true };
              } catch (err) {
                warnTtsOnce(err, activeTtsProvider === 'fish' ? 'Fish Audio' : 'ElevenLabs');
                return { sentence, fallbackNative: true };
              }
            })();
          }
        }

        prefetchTasks.push(task);
        emitChain = emitChain.then(async () => {
          const res = await task;
          emitTaskResult(res);
        });
      };

      for await (const { chunk } of streamLLMChatWithFailover(
        settings.llm,
        this.vault,
        providerMessages,
        signal,
        promptParts
      )) {
        if (signal.aborted || args.isStale?.()) break;
        const parsed = tagParser.push(chunk);
        if (parsed.emotionEvent) {
          this.emit({
            type: 'emotion',
            turnId,
            expression: parsed.emotionEvent.expression,
            action: parsed.emotionEvent.action,
          });
        }
        if (parsed.textDelta) {
          fullText += parsed.textDelta;
          this.emit({ type: 'textDelta', turnId, delta: parsed.textDelta });
        }
        if (parsed.ttsDelta) {
          for (const sentence of splitter.push(parsed.ttsDelta)) {
            enqueueTts(sentence);
          }
        }
      }

      if (signal.aborted || args.isStale?.()) {
        if (savedUserMsgId !== null && !savedAssistant) {
          this.db.deleteMessage(savedUserMsgId);
        }
        return;
      }

      const tail = tagParser.flush();
      if (tail.emotionEvent) {
        this.emit({
          type: 'emotion',
          turnId,
          expression: tail.emotionEvent.expression,
          action: tail.emotionEvent.action,
        });
      }
      if (tail.textDelta) {
        fullText += tail.textDelta;
        this.emit({ type: 'textDelta', turnId, delta: tail.textDelta });
      }
      if (tail.ttsDelta) {
        for (const s of splitter.push(tail.ttsDelta)) enqueueTts(s);
      }
      for (const s of splitter.flush()) enqueueTts(s);

      const finalText = fullText.trim();
      if (!finalText) {
        if (savedUserMsgId !== null) this.db.deleteMessage(savedUserMsgId);
        throw new Error('Respons AI kosong. Coba ulangi.');
      }

      const assistantMessage = incognito
        ? undefined
        : this.db.addMessage({
            sessionId,
            characterId,
            role: 'assistant',
            content: finalText,
            expression: tagParser.expression,
            action: tagParser.action,
          });
      savedAssistant = true;

      if (incognito && !isHiddenTurn) {
        const list = this.incognitoHistory.get(sessionId) ?? [];
        list.push({ role: 'user', content: userText });
        list.push({ role: 'assistant', content: finalText });
        if (list.length > 20) list.splice(0, list.length - 20);
        this.incognitoHistory.set(sessionId, list);
      } else if (!incognito) {
        // Perbarui Emotional Inertia (mood bertahan 2-3 giliran agar terasa hidup!)
        if (tagParser.expression && tagParser.expression !== 'neutral') {
          this.emotionalInertia.set(characterId, {
            mood: tagParser.expression as ExpressionName,
            turnsLeft: 2,
          });
        } else {
          const prev = this.emotionalInertia.get(characterId);
          if (prev && prev.turnsLeft > 1) {
            this.emotionalInertia.set(characterId, { ...prev, turnsLeft: prev.turnsLeft - 1 });
          } else {
            this.emotionalInertia.delete(characterId);
          }
        }

        if (!settings.memoryPaused) {
          this.triage.maybeRunInBackground(characterId);
          this.embedder?.scheduleBackgroundBackfill(characterId, this.db, this.vault);
        }
        try {
          const bond = this.db.recordRelationshipInteraction(characterId, 10, 'chat');
          this.emit({
            type: 'relationshipUpdate',
            characterId,
            bondXp: bond.character.bondXp,
            streakDays: bond.character.streakDays,
            levelUp: bond.levelUp,
          });
          if (bond.levelUp) {
            const milestoneText = getLevelUpMilestoneMessage(
              character.name,
              bond.newLevel,
              character.language
            );
            this.emit({
              type: 'proactive',
              turnId: `lvlup-${Date.now().toString(36)}`,
              text: milestoneText,
              expression: 'happy',
              action: 'malu',
            });
          }
        } catch {
          /* Abaikan error XP agar tidak memutus alur chat */
        }
      }

      // Lepaskan UI SEGERA begitu LLM selesai (tidak tertahan oleh TTS!)
      if (eventSource) {
        this.emit({
          type: 'eventReaction',
          turnId,
          text: finalText,
          expression: tagParser.expression,
          action: tagParser.action,
          source: eventSource,
        });
      } else if (isProactive) {
        this.emit({
          type: 'proactive',
          turnId,
          text: finalText,
          expression: tagParser.expression,
          action: tagParser.action,
        });
      } else {
        this.emit({
          type: 'llmDone',
          turnId,
          fullText: finalText,
          expression: tagParser.expression,
          action: tagParser.action,
          userMessage,
          assistantMessage,
        });
      }

      // Selesaikan aliran emit TTS yang berjalan di latar belakang
      await emitChain;
      if (signal.aborted || args.isStale?.()) return;

      if (activeTtsProvider === 'gemini' && emittedAnyPcm) {
        this.emit({ type: 'ttsPcmEnd', turnId });
      }

      if (!isHiddenTurn) {
        this.emit({
          type: 'done',
          turnId,
          fullText: finalText,
          expression: tagParser.expression,
          action: tagParser.action,
          userMessage,
          assistantMessage,
        });
      }
    } catch (err) {
      // Rollback orphan user message supaya tidak menumpuk dan menyebabkan balasan ulang!
      if (savedUserMsgId !== null && !savedAssistant) {
        this.db.deleteMessage(savedUserMsgId);
      }
      if (signal.aborted || args.isStale?.()) return;
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat menghubungi AI.';
      this.emit({ type: 'error', turnId, message });
    }
  }
}
