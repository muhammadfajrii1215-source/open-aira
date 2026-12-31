export type AppTheme = 'lavender-light' | 'warm-stationery' | 'lavender-night' | 'system';
export type TypingIndicatorStyle = 'pen' | 'dots' | 'ink' | 'heart';
export type QualityTier = 'low' | 'balanced' | 'high';
export type LanguageCode = 'id' | 'en' | 'ja';
export type MemoryKind = 'fact' | 'episode';
export type MemorySource = 'user_fact' | 'shared_moment' | 'joke_or_roleplay' | 'manual_user';
export type ExpressionName = 'neutral' | 'happy' | 'angry' | 'sad' | 'relaxed' | 'surprised';

export type LLMProviderId = 'gemini' | 'openai' | 'groq' | 'openrouter' | 'ollama' | 'custom';
export type TTSProviderId = 'gemini' | 'native' | 'fish' | 'elevenlabs';
export type STTProviderId = 'auto' | 'chrome-sidecar' | 'gemini' | 'groq' | 'openai';
export type MicInputMode = 'vad' | 'toggle' | 'ptt';
export type BackgroundMode = 'wallpaper' | 'lavender' | 'solid' | 'transparent';
export type EmbeddingProviderId = 'auto' | 'local' | 'gemini' | 'openai' | 'ollama';

export interface LLMProviderFallbackSlot {
  provider: LLMProviderId;
  model: string;
  baseUrl?: string;
  enabled: boolean;
}

export interface WindowRect {
  hwnd: number;
  title: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface STTSettings {
  provider: STTProviderId;
  micMode: MicInputMode;
  autoSend: boolean;
}

export interface VoiceConfig {
  provider: TTSProviderId;
  voiceId: string;
  model?: string;
  styleInstruction?: string;
  rate: number;
  pitch: number;
}

export interface PersonalitySliders {
  /** 0 = tsundere/gengsi, 100 = hangat/suportif */
  warmth: number;
  /** 0 = kalem/serius, 100 = ceria/jahil */
  energy: number;
  /** 0 = singkat padat, 100 = bercerita panjang */
  verbosity: number;
  /** 0 = pasif menunggu, 100 = aktif bertanya/menggoda */
  initiative: number;
}

export interface CharacterOutfit {
  id: string;
  name: string;
  vrmPath: string | null;
}

export interface CharacterProfile {
  id: string;
  name: string;
  avatarVrmPath: string | null;
  thumbnailPath: string | null;
  language: LanguageCode;
  sliders: PersonalitySliders;
  traitTags: string[];
  customPrompt: string;
  voiceConfig: VoiceConfig;
  outfits: CharacterOutfit[];
  backgroundPath: string | null;
  accentColor: string | null;
  memoryEnabled: boolean;
  familiarityScore: number;
  bondXp: number;
  streakDays: number;
  lastChatDate: string | null;
  isBuiltin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CharacterCardFile {
  schemaVersion: 1;
  name: string;
  language: LanguageCode;
  sliders: PersonalitySliders;
  traitTags: string[];
  customPrompt: string;
  voiceConfig: VoiceConfig;
}

export interface ChatSession {
  id: string;
  characterId: string;
  title: string;
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: number;
  sessionId: string;
  characterId: string;
  role: 'user' | 'assistant';
  content: string;
  expression?: string | null;
  action?: string | null;
  imagePreview?: string;
  createdAt: string;
}

export interface MemoryItem {
  id: number;
  characterId: string;
  kind: MemoryKind;
  source: MemorySource;
  canonicalKey: string | null;
  content: string;
  importance: number;
  emotionalWeight: number;
  embeddingModel: string | null;
  referencedCount: number;
  createdAt: string;
  updatedAt: string;
  score?: number;
}

export interface LLMSettings {
  provider: LLMProviderId;
  model: string;
  baseUrl: string;
  temperature: number;
  fallbackChain?: LLMProviderFallbackSlot[];
  enableContextCache?: boolean;
}

export interface TTSSettings {
  provider: TTSProviderId;
  model: string;
  voiceId: string;
  styleInstruction: string;
  useStylePrompt: boolean;
  enableAudioCache?: boolean;
  rate: number;
  pitch: number;
  enabled: boolean;
}

export interface AppSettings {
  onboardingCompleted: boolean;
  privacyConsentAccepted: boolean;
  activeCharacterId: string;
  theme: AppTheme;
  typingStyle: TypingIndicatorStyle;
  memoryPaused?: boolean;
  backgroundMode: BackgroundMode;
  wallpaperDefaultMigrated?: boolean;
  customWallpaperPath?: string | null;
  chatDockSide: 'right' | 'left';
  sessionSidebarOpen: boolean;
  screenVisionEnabled: boolean;
  petWanderEnabled: boolean;
  proactiveEnabled: boolean;
  noCodingRuleEnabled?: boolean;
  overlayGhostMode: boolean;
  fpsCap: 30 | 60;
  qualityTier: QualityTier;
  cursorLookAt: boolean;
  autoBlink: boolean;
  autoRemember: boolean;
  visionEnabled: boolean;
  embeddingProvider: EmbeddingProviderId;
  llm: LLMSettings;
  tts: TTSSettings;
  stt: STTSettings;
}

export interface VaultKeyEntry {
  id: string;
  masked: string;
  cooldownUntil?: number;
}

export type VaultKeyName = 'gemini' | 'openai' | 'groq' | 'openrouter' | 'fish' | 'elevenlabs' | 'custom';
export type VaultStatus = Record<VaultKeyName, VaultKeyEntry[]>;

export type StreamEvent =
  | { type: 'start'; turnId: string }
  | { type: 'emotion'; turnId: string; expression: ExpressionName; action: string }
  | { type: 'textDelta'; turnId: string; delta: string }
  | { type: 'llmDone'; turnId: string; fullText: string; expression: ExpressionName; action: string; userMessage?: ChatMessage; assistantMessage?: ChatMessage }
  | { type: 'proactive'; turnId: string; text: string; expression: ExpressionName; action: string }
  | { type: 'eventReaction'; turnId: string; text: string; expression: ExpressionName; action: string; source: 'game' | 'activity' }
  | { type: 'ttsPcmChunk'; turnId: string; pcmBase64: string; sampleRate: number }
  | { type: 'ttsPcmEnd'; turnId: string }
  | { type: 'ttsSentence'; turnId: string; text: string; provider: TTSProviderId; audioBase64?: string; mimeType?: string }
  | { type: 'ttsWarning'; turnId: string; message: string }
  | { type: 'memoriesSaved'; turnId: string; count: number }
  | { type: 'relationshipUpdate'; characterId: string; bondXp: number; streakDays: number; levelUp?: boolean }
  | { type: 'done'; turnId: string; fullText: string; expression: ExpressionName; action: string; userMessage?: ChatMessage; assistantMessage?: ChatMessage }
  | { type: 'error'; turnId: string; message: string };

export interface VrmOptimizeReport {
  fileName: string;
  vrmVersion: '0.x' | '1.0' | 'unknown';
  fileSizeBytes: number;
  triangles: number;
  materials: number;
  textures: number;
  maxTextureSize: number;
  springBones: number;
  recommendedTier: QualityTier;
  expressionMap: Record<string, string>;
  warnings: string[];
  cachedUrl?: string;
}

export interface BackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  characters: CharacterProfile[];
  sessions: ChatSession[];
  messages: ChatMessage[];
  memories: Omit<MemoryItem, 'score'>[];
  settings: Partial<AppSettings>;
}

export interface BuiltinAssetsPayload {
  vrmUrl: string;
  akariVrmUrl: string;
  vrmaUrls: Record<string, string>;
  backgrounds: { aira: string | null; akari: string | null };
  avatars: { aira: string | null; akari: string | null };
  splashLogoUrl: string | null;
  splashCutoutUrl: string | null;
  uiIcons: Record<string, string>;
  uiSprites: Record<string, string>;
}

export interface AiraAPI {
  // Assets
  getBuiltinAssets: () => Promise<BuiltinAssetsPayload>;
  getOverlayImageUrls: () => Promise<Record<string, string>>;
  getDefaultWallpaperUrl: () => Promise<string | null>;
  getSplashImageUrl: () => Promise<string | null>;
  saveCustomVrm: (fileName: string, bytes: ArrayBuffer) => Promise<{ cachedUrl: string; relativePath: string }>;
  saveCustomWallpaper: (fileName: string, bytes: ArrayBuffer) => Promise<{ cachedUrl: string; relativePath: string }>;

  // Vision (Screen Awareness via desktopCapturer — RAM only)
  captureScreenFrame: () => Promise<string | null>;

  // Speech-to-Text (Desktop Mic → WAV → Multi-Key Cloud STT / Chrome Sidecar)
  transcribeSpeech: (params: {
    wavBase64: string;
    language: LanguageCode;
  }) => Promise<{ ok: boolean; text?: string; providerUsed?: string; error?: string }>;
  startChromeStt: (language: LanguageCode) => Promise<{ ok: boolean; error?: string }>;
  stopChromeStt: () => Promise<void>;
  onChromeSttEvent: (cb: (ev: { type: 'partial' | 'final' | 'error' | 'status'; text?: string; message?: string }) => void) => () => void;

  // Chat
  sendMessage: (params: {
    sessionId: string | null;
    characterId: string;
    text: string;
    incognito: boolean;
    visionImageBase64?: string;
    visionLabels?: string[];
  }) => Promise<{ turnId: string; sessionId: string }>;
  sendEventReaction: (params: {
    characterId: string;
    eventPrompt: string;
    source: 'game' | 'activity';
  }) => Promise<{ turnId: string }>;
  abortChat: () => Promise<void>;
  notifyPlaybackDone: () => Promise<void>;
  onStreamEvent: (cb: (event: StreamEvent) => void) => () => void;

  // Sessions & Messages
  getPrimarySession: (characterId: string) => Promise<ChatSession>;
  listSessions: (characterId: string) => Promise<ChatSession[]>;
  createSession: (characterId: string, title?: string) => Promise<ChatSession>;
  renameSession: (sessionId: string, title: string) => Promise<void>;
  pinSession: (sessionId: string, pinned: boolean) => Promise<void>;
  archiveSession: (sessionId: string, archived: boolean) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  clearAllSessions: (characterId: string) => Promise<void>;
  listMessages: (sessionId: string, limit?: number) => Promise<ChatMessage[]>;

  // Characters
  listCharacters: () => Promise<CharacterProfile[]>;
  upsertCharacter: (character: Partial<CharacterProfile> & { name: string }) => Promise<CharacterProfile>;
  resetCharacterToDefault: (characterId: string) => Promise<CharacterProfile | null>;
  deleteCharacter: (characterId: string) => Promise<void>;
  addBondXp: (characterId: string, xpDelta: number) => Promise<{ character: CharacterProfile; levelUp: boolean }>;
  exportCharacterCard: (characterId: string) => Promise<CharacterCardFile>;
  importCharacterCard: (card: CharacterCardFile) => Promise<CharacterProfile>;

  // Memories & Privacy
  listMemories: (characterId: string, query?: string) => Promise<MemoryItem[]>;
  upsertMemory: (mem: {
    id?: number;
    characterId: string;
    kind: MemoryKind;
    source: MemorySource;
    canonicalKey?: string | null;
    content: string;
    importance: number;
    emotionalWeight?: number;
  }) => Promise<MemoryItem>;
  deleteMemory: (id: number) => Promise<void>;
  exportBackup: () => Promise<BackupPayload>;
  importBackup: (payload: BackupPayload) => Promise<{ importedCharacters: number; importedMemories: number }>;
  wipeAllData: () => Promise<void>;

  // Settings & Unlimited Multi-Key Vault (Round-Robin)
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  resetOnboarding: () => Promise<AppSettings>;
  getVaultStatus: () => Promise<VaultStatus>;
  addApiKeys: (name: VaultKeyName, rawKeysText: string) => Promise<VaultStatus>;
  removeApiKey: (name: VaultKeyName, keyId: string) => Promise<VaultStatus>;
  clearProviderKeys: (name: VaultKeyName) => Promise<VaultStatus>;
  testLlmConnection: (override?: Partial<LLMSettings> & { apiKey?: string }) => Promise<{ ok: boolean; error?: string; latencyMs?: number }>;
  listLocalModels: (provider: 'ollama' | 'custom', baseUrl: string) => Promise<{ ok: boolean; models: string[]; error?: string }>;
  testTtsVoice: (override?: Partial<TTSSettings>) => Promise<{ ok: boolean; error?: string }>;
  clearTtsCache: () => Promise<void>;

  // Window & Overlay
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<void>;
  close: () => Promise<void>;
  setOverlayMode: (enabled: boolean) => Promise<void>;
  setIgnoreMouse: (ignore: boolean) => Promise<void>;
  getDesktopWindows: () => Promise<WindowRect[]>;
  onQuickSummon: (cb: () => void) => () => void;
}

declare global {
  interface Window {
    airaAPI: AiraAPI;
  }
}
