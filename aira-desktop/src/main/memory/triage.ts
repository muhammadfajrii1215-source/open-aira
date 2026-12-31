import type { AiraDatabase } from '../db/database';
import type { KeyVault } from '../security/vault';
import { completeLLMOnceWithPool, LLM_PRESETS } from '../providers/llm';
import { parseMemoryExtractionJson } from './embedder';
import type { EmbeddingService } from './embeddingService';

const TRIAGE_THRESHOLD = 10;

export class MemoryTriageScheduler {
  private running = new Set<string>();

  constructor(
    private readonly db: AiraDatabase,
    private readonly vault: KeyVault,
    private readonly onSaved?: (characterId: string, count: number) => void,
    private readonly embedder?: EmbeddingService
  ) {}

  maybeRunInBackground(characterId: string): void {
    const settings = this.db.getSettings();
    if (!settings.autoRemember) return;
    const char = this.db.getCharacter(characterId);
    if (!char || !char.memoryEnabled) return;
    if (this.running.has(characterId)) return;

    const untriaged = this.db.getUntriagedMessages(characterId);
    if (untriaged.length < TRIAGE_THRESHOLD) return;

    this.running.add(characterId);
    void this.run(
      characterId,
      untriaged.map((m) => m.id),
      untriaged.map((m) => `${m.role === 'user' ? 'User' : char.name}: ${m.content}`).join('\n')
    )
      .catch(() => {
        // Kegagalan background triage tidak boleh mengganggu obrolan utama
      })
      .finally(() => {
        this.running.delete(characterId);
      });
  }

  private async run(characterId: string, messageIds: number[], transcript: string): Promise<void> {
    const settings = this.db.getSettings();
    const preset = LLM_PRESETS[settings.llm.provider];
    const keys = preset.keyVaultName ? this.vault.getOrderedKeys(preset.keyVaultName) : [];
    if (preset.requiresApiKey && keys.length === 0) return;

    const prompt = `Analisis percakapan singkat berikut dan ekstrak HANYA memori jangka panjang yang penting tentang User (abaikan basa-basi).
Balas HANYA dalam JSON valid tanpa teks tambahan:
{
  "facts": [{"key": "snake_case", "content": "kalimat fakta singkat", "source": "user_fact atau joke_or_roleplay", "importance": 0.1-1.0}],
  "episodes": [{"content": "1 kalimat momen penting sudut pandang karakter", "emotionalWeight": -1.0..1.0, "importance": 0.1-1.0}]
}
Jika tidak ada hal penting, kembalikan {"facts":[],"episodes":[]}.

Percakapan:
${transcript}`;

    const raw = await completeLLMOnceWithPool(
      { ...settings.llm, temperature: 0.1 },
      keys,
      this.vault,
      [{ role: 'user', content: prompt }]
    );

    const extracted = parseMemoryExtractionJson(raw);
    let neuralBatch: { vectors: Float32Array[]; model: string } | null = null;
    if (this.embedder && extracted.length > 0) {
      const texts = extracted.map(
        (item) => `${item.canonicalKey ? `${item.canonicalKey}: ` : ''}${item.content}`
      );
      neuralBatch = await this.embedder.embedDocumentsBatch(texts, settings, this.vault);
    }

    let saved = 0;
    for (let i = 0; i < extracted.length; i++) {
      const item = extracted[i];
      this.db.upsertMemory({
        characterId,
        kind: item.kind,
        source: item.source,
        canonicalKey: item.canonicalKey,
        content: item.content,
        importance: item.importance,
        emotionalWeight: item.emotionalWeight,
        embedding: neuralBatch?.vectors[i],
        embeddingModel: neuralBatch?.model,
      });
      saved++;
    }

    this.db.markMessagesTriaged(messageIds);
    if (saved > 0) {
      this.onSaved?.(characterId, saved);
    }
  }
}
