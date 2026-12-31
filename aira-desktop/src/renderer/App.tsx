import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Minus, RotateCcw, Square, X, Footprints } from 'lucide-react';
import type {
  AppSettings,
  BuiltinAssetsPayload,
  CharacterProfile,
  ChatMessage,
  ExpressionName,
  StreamEvent,
} from '../shared/types';
import { resolveCharacterAvatar } from '../shared/avatar';
import { incrementDailyMission } from '../shared/dailyMissions';
import { computeRelationshipInfo } from '../shared/relationship';
import { VrmStage, type VrmStageHandle } from './stage/VrmStage';
import type { ScreenBounds } from './stage/vrmEngine';
import { UnifiedChatPanel } from './components/UnifiedChatPanel';
import { OverlayMiniDock } from './components/OverlayMiniDock';
import { TypingIndicator } from './components/TypingIndicator';
import type { GameArenaTab } from './components/GameArenaOverlay';
import { FloatingTimerPill } from './components/FloatingTimerPill';
import {
  IconAiraFi,
  IconAiraLogo,
  IconBondHeart,
  IconCharacter,
  IconChatBubble,
  IconMiniPet,
  IconMusic,
  IconOutfitVrm,
  IconPhoneMic,
  IconScreenVision,
  IconSettings,
  IconStreakFlame,
  IconTimer,
  IconView,
} from './components/CuteIcons';
import { UiAssetsProvider } from './components/UiAssetsContext';
import { ConfirmDialog } from './components/ConfirmDialog';
import type { SettingsTab } from './components/SettingsModal';
import { audioEngine } from './audio/audioEngine';
import { DesktopMicController } from './audio/micController';
import { captureSingleCameraFrame } from './vision/visionHelper';

const GameArenaOverlay = lazy(() =>
  import('./components/GameArenaOverlay').then((m) => ({ default: m.GameArenaOverlay }))
);
const CharacterRosterModal = lazy(() =>
  import('./components/CharacterRosterModal').then((m) => ({ default: m.CharacterRosterModal }))
);
const WardrobeModal = lazy(() =>
  import('./components/WardrobeModal').then((m) => ({ default: m.WardrobeModal }))
);
const BondProfileModal = lazy(() =>
  import('./components/BondProfileModal').then((m) => ({ default: m.BondProfileModal }))
);
const VoiceCallOverlay = lazy(() =>
  import('./components/VoiceCallOverlay').then((m) => ({ default: m.VoiceCallOverlay }))
);
const OnboardingWizard = lazy(() =>
  import('./components/OnboardingWizard').then((m) => ({ default: m.OnboardingWizard }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);

const MOOD_DOT_COLOR: Record<ExpressionName, string> = {
  neutral: '#31b36b',
  happy: '#ff6ba9',
  angry: '#e03152',
  sad: '#5c8dff',
  relaxed: '#2fb89a',
  surprised: '#f5a623',
};

export const App: React.FC = () => {
  const stageRef = useRef<VrmStageHandle>(null);

  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [characters, setCharacters] = useState<CharacterProfile[]>([]);
  const [builtinAssets, setBuiltinAssets] = useState<BuiltinAssetsPayload>({
    vrmUrl: '',
    akariVrmUrl: '',
    vrmaUrls: {},
    backgrounds: { aira: null, akari: null },
    avatars: { aira: null, akari: null },
    splashLogoUrl: null,
    splashCutoutUrl: null,
    uiIcons: {},
    uiSprites: {},
  });
  const [overlayUrls, setOverlayUrls] = useState<Record<string, string>>({});
  const [defaultWallpaperUrl, setDefaultWallpaperUrl] = useState<string | null>(null);
  const [splashImageUrl, setSplashImageUrl] = useState<string | null>(null);
  const [splashMinDone, setSplashMinDone] = useState(false);
  const [splashLineIdx, setSplashLineIdx] = useState(0);
  const [vrmLoading, setVrmLoading] = useState(true);
  const [splashDismissed, setSplashDismissed] = useState(false);

  const pendingReplyRef = useRef<{
    turnId: string;
    fullText: string;
    expression: ExpressionName;
    action: string;
    userMessage?: ChatMessage;
    assistantMessage?: ChatMessage;
    isProactive?: boolean;
    revealed: boolean;
    fallbackTimer: ReturnType<typeof setTimeout> | null;
  } | null>(null);

  // 1 sesi kontinu per karakter
  const [primarySessionId, setPrimarySessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [draftAppend, setDraftAppend] = useState<{ text: string; nonce: number } | null>(null);
  const [subtitlePreview, setSubtitlePreview] = useState('');
  const [streaming, setStreaming] = useState(false);

  // UI & layout
  const [chatOpen, setChatOpen] = useState(true);
  const [homeMode, setHomeMode] = useState(false);
  const [callMode, setCallMode] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [gameMode, setGameMode] = useState(false);
  const [gameTab, setGameTab] = useState<GameArenaTab>('connect4');
  const [gameReactionText, setGameReactionText] = useState('');
  const [gameReactionLoading, setGameReactionLoading] = useState(false);
  const eventTurnIdRef = useRef<string | null>(null);
  // Global Focus Timer — tetap hidup walau drawer ditutup atau masuk Mode Mini / Transparan!
  const [timerDurationMin, setTimerDurationMin] = useState(25);
  const [timerSecondsLeft, setTimerSecondsLeft] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const timerDoneRef = useRef<((minutes: number) => void) | null>(null);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [bondModalOpen, setBondModalOpen] = useState(false);
  const [bondModalTab, setBondModalTab] = useState<'profile' | 'flowers'>('profile');
  const [switchSplash, setSwitchSplash] = useState<{ name: string; avatar: string | null; accent: string } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const musicCtxRef = useRef<AudioContext | null>(null);
  const musicTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const switchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('ai');
  const [overlayMode, setOverlayMode] = useState(false);
  const [ghostMode, setGhostMode] = useState(false);
  const [ghostHoverFade, setGhostHoverFade] = useState(false);
  const [cameraMenuOpen, setCameraMenuOpen] = useState(false);
  const [, setSitting] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [micSpeaking, setMicSpeaking] = useState(false);
  const [micTranscribing, setMicTranscribing] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [mood, setMood] = useState<ExpressionName>('neutral');
  const [emotionEvent, setEmotionEvent] = useState<{ expression: ExpressionName; action: string; nonce: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Pet reaction / Mode Mini Smart Head Speech Bubble & 3s User Echo
  const [bounds, setBounds] = useState<ScreenBounds | null>(null);
  const boundsRef = useRef<ScreenBounds | null>(null);
  const [reactionBubble, setReactionBubble] = useState<string | null>(null);
  const [headBubbleSource, setHeadBubbleSource] = useState<'none' | 'chat' | 'interact'>('none');
  const [headBubbleHovered, setHeadBubbleHovered] = useState(false);
  const [overlayUserEcho, setOverlayUserEcho] = useState<string | null>(null);
  const [miniExpandTrigger, setMiniExpandTrigger] = useState(0);
  const reactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userEchoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const micRef = useRef<DesktopMicController | null>(null);
  const activeCharLangRef = useRef<'id' | 'en' | 'ja'>('id');
  const voiceTranscriptHandlerRef = useRef<(text: string) => void>(() => {});
  const overlayModeRef = useRef(false);
  overlayModeRef.current = overlayMode;
  const gameModeRef = useRef(false);
  gameModeRef.current = gameMode;
  const headBubbleHoveredRef = useRef(false);
  headBubbleHoveredRef.current = headBubbleHovered;
  const headBubbleSourceRef = useRef<'none' | 'chat' | 'interact'>('none');
  headBubbleSourceRef.current = headBubbleSource;
  const streamingRef = useRef(false);
  streamingRef.current = streaming;
  const chatOpenRef = useRef(true);
  chatOpenRef.current = chatOpen;
  const charactersRef = useRef<CharacterProfile[]>([]);
  charactersRef.current = characters;
  const settingsRef = useRef<AppSettings | null>(null);
  settingsRef.current = settings;
  const reactionBubbleRef = useRef<string | null>(null);
  reactionBubbleRef.current = reactionBubble;
  const lastHeadpatXpAtRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const scheduleHeadBubbleHide = useCallback((delayMs = 7500) => {
    if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
    reactionTimerRef.current = setTimeout(() => {
      if (headBubbleHoveredRef.current || streamingRef.current || audioEngine.isSpeaking()) {
        scheduleHeadBubbleHide(3500);
        return;
      }
      setReactionBubble(null);
      setHeadBubbleSource('none');
    }, delayMs);
  }, []);

  const showReaction = useCallback(
    (text: string, delayMs = 7500, source: 'chat' | 'interact' = 'interact') => {
      // Aturan Prioritas Mutlak: Chat SELALU menang atas teks interaksi (poke/headpat/angkat)!
      if (
        source === 'interact' &&
        (streamingRef.current || audioEngine.isSpeaking() || headBubbleSourceRef.current === 'chat')
      ) {
        return;
      }
      setHeadBubbleSource(source);
      setReactionBubble(text);
      scheduleHeadBubbleHide(delayMs);
    },
    [scheduleHeadBubbleHide]
  );

  const flashUserEcho = useCallback((text: string) => {
    setOverlayUserEcho(text);
    if (userEchoTimerRef.current) clearTimeout(userEchoTimerRef.current);
    userEchoTimerRef.current = setTimeout(() => setOverlayUserEcho(null), 3000);
  }, []);

  const loadPrimaryChatFor = useCallback(async (charId: string) => {
    const primary = await window.airaAPI.getPrimarySession(charId);
    setPrimarySessionId(primary.id);
    const msgs = await window.airaAPI.listMessages(primary.id, 150);
    setMessages(msgs);
  }, []);

  useEffect(() => {
    void (async () => {
      const [s, chars, assets, overlays, wallpaper, splash] = await Promise.all([
        window.airaAPI.getSettings(),
        window.airaAPI.listCharacters(),
        window.airaAPI.getBuiltinAssets(),
        window.airaAPI.getOverlayImageUrls(),
        window.airaAPI.getDefaultWallpaperUrl(),
        window.airaAPI.getSplashImageUrl(),
      ]);
      setSettings(s);
      setGhostMode(s.overlayGhostMode);
      setCharacters(chars);
      setBuiltinAssets(assets);
      setOverlayUrls(overlays);
      setDefaultWallpaperUrl(wallpaper);
      setSplashImageUrl(splash);
      await loadPrimaryChatFor(s.activeCharacterId);
    })();
  }, [loadPrimaryChatFor]);

  // Splash min duration (650ms) + rotating playful tsundere loading message
  useEffect(() => {
    const minT = setTimeout(() => setSplashMinDone(true), 750);
    const rot = setInterval(() => setSplashLineIdx((n) => (n + 1) % 3), 1800);
    return () => {
      clearTimeout(minT);
      clearInterval(rot);
    };
  }, []);

  // Dismiss cute splash screen gracefully after initial VRM load & min duration
  useEffect(() => {
    if (!vrmLoading && splashMinDone) {
      const t = setTimeout(() => setSplashDismissed(true), 360);
      return () => clearTimeout(t);
    }
    const safety = setTimeout(() => setSplashDismissed(true), 5000);
    return () => clearTimeout(safety);
  }, [vrmLoading, splashMinDone]);

  // Tema warna (termasuk Warm Stationery ala NariYume & Lavender Glossy Aira)
  useEffect(() => {
    if (!settings) return;
    let resolved = settings.theme;
    if (resolved === 'system') {
      resolved = window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'lavender-night'
        : 'lavender-light';
    }
    document.documentElement.setAttribute('data-theme', resolved);
  }, [settings?.theme]);

  // Sambungkan PNG 9-slice sprites & cursor headpat (shared dengan Unity!) ke CSS variables
  useEffect(() => {
    const sp = builtinAssets.uiSprites;
    const rootStyle = document.documentElement.style;
    if (sp && Object.keys(sp).length > 0) {
      const mapping: Record<string, string> = {
        'btn-rail-tile': '--sprite-rail-tile',
        'btn-rail-tile-active': '--sprite-rail-tile-active',
        'btn-pill-cream': '--sprite-pill-cream',
        'btn-pill-active': '--sprite-pill-active',
        'btn-pill-amber': '--sprite-pill-amber',
        'btn-pill-pink': '--sprite-pill-pink',
        'btn-circle-pink': '--sprite-circle-pink',
        'btn-circle-green': '--sprite-circle-green',
        'btn-circle-red': '--sprite-circle-red',
        'panel-composer': '--sprite-composer',
        'bubble-assistant': '--sprite-bubble-assistant',
        'bubble-user': '--sprite-bubble-user',
      };
      for (const [key, cssVar] of Object.entries(mapping)) {
        if (sp[key]) rootStyle.setProperty(cssVar, `url("${sp[key]}")`);
      }
    }
    const icons = builtinAssets.uiIcons;
    if (icons?.['headpat-hand']) {
      rootStyle.setProperty('--cursor-headpat', `url("${icons['headpat-hand']}") 20 38`);
    }
    if (icons?.['headpat-hand-pat']) {
      rootStyle.setProperty('--cursor-headpat-pat', `url("${icons['headpat-hand-pat']}") 20 40`);
    }
    if (icons?.['grab-hand']) {
      rootStyle.setProperty('--cursor-grab-hand', `url("${icons['grab-hand']}") 38 56`);
    }
  }, [builtinAssets.uiSprites, builtinAssets.uiIcons]);

  // ── Hit-Test & Ghost Hover-Fade (rAF-throttled + deduplicated IPC!) ──
  useEffect(() => {
    if (!overlayMode) {
      setGhostHoverFade(false);
      void window.airaAPI.setIgnoreMouse(false);
      return;
    }

    let lastIgnore: boolean | null = null;
    let lastFade: boolean | null = null;
    let rafPending = false;
    let latestX = 0;
    let latestY = 0;

    const setIgnoreDedup = (ignore: boolean) => {
      if (ignore === lastIgnore) return;
      lastIgnore = ignore;
      void window.airaAPI.setIgnoreMouse(ignore);
    };

    const setFadeDedup = (fade: boolean) => {
      if (fade === lastFade) return;
      lastFade = fade;
      setGhostHoverFade(fade);
    };

    const runHitTest = () => {
      rafPending = false;
      const targetEl = document.elementFromPoint(latestX, latestY);
      const overUi = Boolean(
        targetEl?.closest('[data-overlay-ui="true"]') ||
        targetEl?.closest('.modal-backdrop')
      );

      const b = boundsRef.current;
      const overAira = Boolean(
        b &&
          latestX >= b.left &&
          latestX <= b.right &&
          latestY >= b.top &&
          latestY <= b.bottom
      );

      if (overUi) {
        setFadeDedup(false);
        setIgnoreDedup(false);
      } else if (ghostMode) {
        setFadeDedup(overAira);
        setIgnoreDedup(true);
      } else {
        setFadeDedup(false);
        setIgnoreDedup(!overAira);
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      latestX = e.clientX;
      latestY = e.clientY;
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(runHitTest);
      }
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      setGhostHoverFade(false);
    };
  }, [overlayMode, ghostMode]);

  // Sinkronisasi kemunculan teks dengan audio + notifikasi playbackDone untuk Proactive Manager
  const revealPendingReply = useCallback(() => {
    const p = pendingReplyRef.current;
    if (!p || p.revealed) return;
    p.revealed = true;
    if (p.fallbackTimer) {
      clearTimeout(p.fallbackTimer);
      p.fallbackTimer = null;
    }
    setStreaming(false);
    setSubtitlePreview('');
    if (!chatOpen || overlayMode || p.isProactive) {
      setOverlayUserEcho(null);
      showReaction(p.fullText, 7500, 'chat');
    }

    if (p.isProactive) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          sessionId: primarySessionId ?? 'proactive',
          characterId: settings?.activeCharacterId ?? 'aira-default',
          role: 'assistant',
          content: p.fullText,
          expression: p.expression,
          action: p.action,
          createdAt: new Date().toISOString(),
        },
      ]);
    } else if (p.assistantMessage) {
      setMessages((prev) => {
        const pendingPhoto = prev.find((m) => m.role === 'user' && m.id < 0 && m.imagePreview)?.imagePreview;
        const cleaned = prev.filter((m) => !(m.role === 'user' && m.id < 0));
        const resolvedUserMsg =
          p.userMessage && pendingPhoto ? { ...p.userMessage, imagePreview: pendingPhoto } : p.userMessage;
        const hasUser = resolvedUserMsg ? cleaned.some((m) => m.id === resolvedUserMsg.id) : true;
        const next = hasUser || !resolvedUserMsg ? [...cleaned] : [...cleaned, resolvedUserMsg];
        if (!next.some((m) => m.id === p.assistantMessage!.id)) next.push(p.assistantMessage!);
        return next;
      });
    }
    pendingReplyRef.current = null;
  }, [primarySessionId, chatOpen, overlayMode, settings?.activeCharacterId, showReaction]);

  useEffect(() => {
    const unsubStart = audioEngine.onPlaybackStart(() => revealPendingReply());
    const unsubDrain = audioEngine.onPlaybackDrained(() => {
      void window.airaAPI.notifyPlaybackDone();
      if (overlayModeRef.current) scheduleHeadBubbleHide(7500);
    });
    return () => {
      unsubStart();
      unsubDrain();
    };
  }, [revealPendingReply, scheduleHeadBubbleHide]);

  const clearPendingReply = useCallback(() => {
    if (pendingReplyRef.current?.fallbackTimer) {
      clearTimeout(pendingReplyRef.current.fallbackTimer);
    }
    pendingReplyRef.current = null;
  }, []);

  const revealPendingReplyRef = useRef<() => void>(() => {});
  revealPendingReplyRef.current = revealPendingReply;
  const showToastRef = useRef<(msg: string) => void>(() => {});
  showToastRef.current = showToast;
  const showReactionRef = useRef<(text: string, delayMs?: number, source?: 'chat' | 'interact') => void>(() => {});
  showReactionRef.current = showReaction;

  // Listener Stream dari Main Process — didaftarkan 1× saja (bebas unsubscribe/resubscribe churn!)
  useEffect(() => {
    const unsub = window.airaAPI.onStreamEvent((ev: StreamEvent) => {
      const curSettings = settingsRef.current;
      const curChars = charactersRef.current;
      const ttsOn = Boolean(curSettings?.tts.enabled);

      if (ev.type === 'start') {
        if (ev.turnId.startsWith('evt-')) {
          eventTurnIdRef.current = ev.turnId;
          setGameReactionLoading(true);
          return;
        }
        eventTurnIdRef.current = null;
        clearPendingReply();
        setStreaming(true);
        setSubtitlePreview('');
        setHeadBubbleSource('chat');
      } else if (ev.type === 'emotion') {
        setMood(ev.expression);
        setEmotionEvent({ expression: ev.expression, action: ev.action, nonce: Date.now() });
      } else if (ev.type === 'textDelta') {
        if (eventTurnIdRef.current === ev.turnId) return;
        if (!ttsOn) {
          setSubtitlePreview((prev) => {
            const next = prev + ev.delta;
            if (!chatOpenRef.current || overlayModeRef.current) {
              showReactionRef.current(next, 7500, 'chat');
            }
            return next;
          });
        }
      } else if (ev.type === 'ttsPcmChunk') {
        void audioEngine.addPcmChunk(ev.pcmBase64, ev.sampleRate);
      } else if (ev.type === 'ttsPcmEnd') {
        void audioEngine.finishPcmStream();
      } else if (ev.type === 'ttsSentence') {
        if (ev.provider === 'native') {
          const ch = curChars.find((c) => c.id === curSettings?.activeCharacterId);
          audioEngine.enqueueNativeSpeech(
            ev.text,
            ch?.language ?? 'id',
            ch?.voiceConfig.rate ?? 1.05,
            ch?.voiceConfig.pitch ?? 1.1
          );
        } else if (ev.audioBase64) {
          audioEngine.enqueueCloudAudio(ev.audioBase64, ev.mimeType);
        }
      } else if (ev.type === 'ttsWarning') {
        showToastRef.current(ev.message);
      } else if (ev.type === 'memoriesSaved') {
        showToastRef.current(`${ev.count} memori baru tersimpan`);
      } else if (ev.type === 'relationshipUpdate') {
        setCharacters((prev) =>
          prev.map((c) =>
            c.id === ev.characterId
              ? { ...c, bondXp: ev.bondXp, streakDays: ev.streakDays }
              : c
          )
        );
        if (ev.levelUp) {
          const info = computeRelationshipInfo(ev.bondXp, ev.streakDays);
          showToastRef.current(`✨ Hubungan naik ke Lv.${info.level} — ${info.stageName}!`);
        }
      } else if (ev.type === 'eventReaction') {
        if (eventTurnIdRef.current === ev.turnId) eventTurnIdRef.current = null;
        setGameReactionLoading(false);
        setGameReactionText(ev.text);
        if (!gameModeRef.current) {
          showReactionRef.current(ev.text, 6500, 'interact');
        }
      } else if (ev.type === 'proactive') {
        pendingReplyRef.current = {
          turnId: ev.turnId,
          fullText: ev.text,
          expression: ev.expression,
          action: ev.action,
          isProactive: true,
          revealed: false,
          fallbackTimer: ttsOn ? setTimeout(() => revealPendingReplyRef.current(), 2600) : null,
        };
        if (!ttsOn || audioEngine.isSpeaking()) revealPendingReplyRef.current();
      } else if (ev.type === 'llmDone') {
        pendingReplyRef.current = {
          turnId: ev.turnId,
          fullText: ev.fullText,
          expression: ev.expression,
          action: ev.action,
          userMessage: ev.userMessage,
          assistantMessage: ev.assistantMessage,
          revealed: false,
          fallbackTimer: ttsOn ? setTimeout(() => revealPendingReplyRef.current(), 2400) : null,
        };
        if (!ttsOn || audioEngine.isSpeaking()) revealPendingReplyRef.current();
      } else if (ev.type === 'done') {
        if (pendingReplyRef.current && pendingReplyRef.current.turnId === ev.turnId && !pendingReplyRef.current.revealed) {
          revealPendingReplyRef.current();
        } else if (!pendingReplyRef.current) {
          setStreaming(false);
          setSubtitlePreview('');
        }
      } else if (ev.type === 'error') {
        if (eventTurnIdRef.current === ev.turnId) {
          eventTurnIdRef.current = null;
          setGameReactionLoading(false);
          showToastRef.current(ev.message);
          return;
        }
        clearPendingReply();
        setStreaming(false);
        setSubtitlePreview('');
        if (!reactionBubbleRef.current) setHeadBubbleSource('none');
        setMessages((prev) => prev.filter((m) => m.id >= 0));
        showToastRef.current(ev.message);
      }
    });

    const unsubSummon = window.airaAPI.onQuickSummon(() => {
      if (overlayModeRef.current) {
        setMiniExpandTrigger((n) => n + 1);
      } else {
        setChatOpen(true);
        setFocusTrigger((n) => n + 1);
      }
    });

    const unsubChromeStt = window.airaAPI.onChromeSttEvent((ev) => {
      if (ev.type === 'status' && ev.message === 'listening') {
        setMicActive(true);
      } else if (ev.type === 'final' && ev.text) {
        voiceTranscriptHandlerRef.current(ev.text);
      } else if (ev.type === 'error') {
        setMicActive(false);
        showToastRef.current(`Chrome STT: ${ev.message || 'error'}`);
      }
    });

    return () => {
      unsub();
      unsubSummon();
      unsubChromeStt();
    };
  }, [clearPendingReply]);

  const handleBoundsUpdate = useCallback((b: ScreenBounds | null) => {
    boundsRef.current = b;
    // Hindari full-app React re-render 10×/detik saat chat panel terbuka di Mode Jendela!
    if (overlayModeRef.current || !chatOpenRef.current) {
      setBounds(b);
    }
  }, []);

  const handleHeadpatXp = useCallback(() => {
    const charId = settingsRef.current?.activeCharacterId;
    if (!charId) return;
    incrementDailyMission(charId, 'headpat1', 1);
    const now = Date.now();
    if (now - lastHeadpatXpAtRef.current < 180_000) return;
    lastHeadpatXpAtRef.current = now;
    void window.airaAPI.addBondXp(charId, 3).then(({ character, levelUp }) => {
      setCharacters((prev) => prev.map((c) => (c.id === character.id ? character : c)));
      if (levelUp) {
        const info = computeRelationshipInfo(character.bondXp, character.streakDays);
        showToastRef.current(`✨ Hubungan naik ke Lv.${info.level} — ${info.stageName}!`);
      }
    });
  }, []);

  const handlePetReaction = useCallback(
    (text: string, expr: ExpressionName) => {
      if (!streamingRef.current && !audioEngine.isSpeaking()) {
        setMood(expr);
      }
      showReaction(text, 3400, 'interact');
    },
    [showReaction]
  );

  // Inisialisasi kontroler mikrofon desktop
  useEffect(() => {
    const controller = new DesktopMicController({
      isAiraSpeaking: () => audioEngine.isSpeaking(),
      onStateChange: (st) => {
        setMicActive(st.active);
        setMicSpeaking(st.speaking);
        setMicLevel(st.level);
      },
      onError: (msg) => showToast(msg),
      onUtterance: (wavBase64) => {
        void (async () => {
          setMicTranscribing(true);
          try {
            const res = await window.airaAPI.transcribeSpeech({
              wavBase64,
              language: activeCharLangRef.current,
            });
            if (!res.ok) {
              showToast(res.error || 'Gagal mentranskripsi suara.');
              return;
            }
            const cleanText = (res.text ?? '').trim();
            if (!cleanText) return;
            voiceTranscriptHandlerRef.current(cleanText);
          } catch (err) {
            showToast(`STT error: ${err instanceof Error ? err.message : String(err)}`);
          } finally {
            setMicTranscribing(false);
          }
        })();
      },
    });
    micRef.current = controller;
    return () => {
      controller.stop(false);
      micRef.current = null;
    };
  }, [showToast]);

  useEffect(() => {
    micRef.current?.stop(false);
  }, [settings?.stt.micMode]);

  const handleLoadStateChange = useCallback((loading: boolean) => {
    setVrmLoading(loading);
  }, []);

  // Global Focus Timer interval — hidup terus lintas mode Jendela & Transparan
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          const doneMins = timerDurationMin;
          window.setTimeout(() => timerDoneRef.current?.(doneMins), 0);
          return timerDurationMin * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, timerDurationMin]);

  const handleSelectTimerDuration = useCallback((min: number) => {
    setTimerDurationMin(min);
    setTimerSecondsLeft(min * 60);
  }, []);

  const handleResetTimer = useCallback(() => {
    setTimerRunning(false);
    setTimerSecondsLeft(timerDurationMin * 60);
  }, [timerDurationMin]);

  const toggleMusic = useCallback((enable: boolean) => {
    setMusicOn(enable);
    stageRef.current?.setDanceMode(enable);
    if (musicTimerRef.current) {
      clearInterval(musicTimerRef.current);
      musicTimerRef.current = null;
    }
    if (!enable) return;
    try {
      const ctx = musicCtxRef.current ?? new AudioContext();
      musicCtxRef.current = ctx;
      if (ctx.state === 'suspended') void ctx.resume();
      const notes = [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 349.23];
      let step = 0;
      const playChime = () => {
        if (!musicCtxRef.current) return;
        const t = musicCtxRef.current.currentTime;
        const osc = musicCtxRef.current.createOscillator();
        const gain = musicCtxRef.current.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(notes[step % notes.length], t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.04, t + 0.06);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
        osc.connect(gain);
        gain.connect(musicCtxRef.current.destination);
        osc.start(t);
        osc.stop(t + 0.95);
        step++;
      };
      playChime();
      musicTimerRef.current = setInterval(playChime, 680);
    } catch {
      /* ignore WebAudio errors */
    }
  }, []);

  useEffect(() => {
    return () => {
      if (musicTimerRef.current) clearInterval(musicTimerRef.current);
      if (switchTimerRef.current) clearTimeout(switchTimerRef.current);
      void musicCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const switchToCharacter = useCallback(
    (target: CharacterProfile) => {
      if (!settings || target.id === settings.activeCharacterId) return;
      audioEngine.stop();
      clearPendingReply();
      setStreaming(false);
      setSubtitlePreview('');
      setReactionBubble(null);
      setHeadBubbleSource('none');
      setCallMode(false);
      toggleMusic(false);
      setGameMode(false);
      setGameReactionText('');
      setGameReactionLoading(false);
      setSwitchSplash({
        name: target.name,
        avatar: resolveCharacterAvatar(target, builtinAssets.avatars),
        accent: target.accentColor || '#ff8bc2',
      });
      if (switchTimerRef.current) clearTimeout(switchTimerRef.current);
      switchTimerRef.current = setTimeout(() => setSwitchSplash(null), 680);

      void window.airaAPI.updateSettings({ activeCharacterId: target.id }).then((s) => {
        setSettings(s);
        void loadPrimaryChatFor(target.id);
      });
    },
    [settings, builtinAssets.avatars, clearPendingReply, loadPrimaryChatFor, toggleMusic]
  );

  if (!settings) return null;

  const activeChar = characters.find((c) => c.id === settings.activeCharacterId) ?? characters[0] ?? null;
  const activeVrmUrl = activeChar?.avatarVrmPath || builtinAssets.vrmUrl;
  activeCharLangRef.current = activeChar?.language ?? 'id';
  const rel = computeRelationshipInfo(activeChar?.bondXp ?? 0, activeChar?.streakDays ?? 0);

  const handleSend = async (overrideText?: string, opts?: { skipAttachment?: boolean }) => {
    if (!activeChar) return;
    if (streaming) {
      if (!overrideText) return;
      audioEngine.stop();
      await window.airaAPI.abortChat();
    }
    const useAttachment = !opts?.skipAttachment && Boolean(attachedImage);
    const text = (overrideText ?? input).trim() || (useAttachment ? 'Apa yang ada di gambar ini?' : '');
    if (!text) return;

    clearPendingReply();
    audioEngine.stop();
    if (!overrideText) setInput('');
    if (overlayMode) flashUserEcho(text);
    let frameToSend = useAttachment ? attachedImage ?? undefined : undefined;
    const sentPhotoPreview = useAttachment ? attachedImage ?? undefined : undefined;
    if (useAttachment) setAttachedImage(null);

    if (!frameToSend && settings.screenVisionEnabled) {
      const screenShot = await window.airaAPI.captureScreenFrame();
      if (screenShot) frameToSend = screenShot;
    }

    incrementDailyMission(activeChar.id, 'chat5', 1);

    const tempId = -Date.now();
    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        sessionId: primarySessionId ?? 'pending',
        characterId: activeChar.id,
        role: 'user',
        content: text,
        imagePreview: sentPhotoPreview,
        createdAt: new Date().toISOString(),
      },
    ]);

    const res = await window.airaAPI.sendMessage({
      sessionId: primarySessionId,
      characterId: activeChar.id,
      text,
      incognito: false,
      visionImageBase64: frameToSend,
    });
    if (res.sessionId && res.sessionId !== primarySessionId) {
      setPrimarySessionId(res.sessionId);
    }
  };

  voiceTranscriptHandlerRef.current = (text: string) => {
    if (settings.stt.autoSend) {
      void handleSend(text, { skipAttachment: true });
    } else if (overlayModeRef.current) {
      setInput((prev) => (prev ? `${prev} ${text}` : text));
      setFocusTrigger((n) => n + 1);
    } else {
      setDraftAppend({ text, nonce: Date.now() });
      setFocusTrigger((n) => n + 1);
    }
  };

  const handleStop = () => {
    clearPendingReply();
    audioEngine.stop();
    void window.airaAPI.abortChat();
    setStreaming(false);
    setSubtitlePreview('');
    setHeadBubbleSource('none');
  };

  const handlePickImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 1024;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('no 2d ctx');
          ctx.drawImage(img, 0, 0, w, h);
          setAttachedImage(canvas.toDataURL('image/jpeg', 0.85));
        } catch {
          setAttachedImage(rawDataUrl);
        }
        showToast('Foto siap dikirim.');
      };
      img.onerror = () => {
        setAttachedImage(rawDataUrl);
        showToast('Foto siap dikirim.');
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleToggleScreenVision = () => {
    const next = !settings.screenVisionEnabled;
    void window.airaAPI.updateSettings({ screenVisionEnabled: next }).then(setSettings);
    showToast(next ? 'Mode Lihat Layar aktif.' : 'Mode Lihat Layar mati.');
  };

  const handleCaptureWebcam = async () => {
    try {
      const b64 = await captureSingleCameraFrame(512);
      setAttachedImage(b64);
      showToast('Foto siap dikirim.');
    } catch {
      showToast('Kamera tidak dapat diakses.');
    }
  };

  const handleToggleMic = () => {
    if (settings.stt.provider === 'chrome-sidecar') {
      if (micActive) {
        void window.airaAPI.stopChromeStt();
        setMicActive(false);
        return;
      }
      void window.airaAPI.startChromeStt(activeChar?.language ?? 'id').then((res) => {
        if (!res.ok) showToast(res.error || 'Gagal mengaktifkan mikrofon.');
        else {
          setMicActive(true);
          showToast('Mikrofon aktif — silakan bicara.');
        }
      });
      return;
    }

    const mic = micRef.current;
    if (!mic) return;
    if (mic.isActive()) {
      mic.stop(true);
      return;
    }
    const kind = settings.stt.micMode === 'toggle' ? 'manual' : 'vad';
    void mic.start(kind).then((ok) => {
      if (ok && kind === 'vad') showToast('Mikrofon aktif — silakan bicara.');
    });
  };

  const enterGameMode = (initial: GameArenaTab = 'connect4') => {
    setGameTab(initial);
    setGameMode(true);
    setHomeMode(false);
    setCallMode(false);
    setCameraMenuOpen(false);
    setGameReactionLoading(false);
    stageRef.current?.setCameraPreset('game');
  };

  const exitGameMode = () => {
    setGameMode(false);
    setGameReactionLoading(false);
    stageRef.current?.setCameraPreset('half');
  };

  const handleEnterOverlay = async () => {
    setOverlayMode(true);
    setGameMode(false);
    setReactionBubble(null);
    setHeadBubbleSource('none');
    await window.airaAPI.setOverlayMode(true);
    showToast('Mode Transparan aktif · Alt+Space untuk chat cepat');
  };

  const handleExitOverlay = async () => {
    setOverlayMode(false);
    setGhostHoverFade(false);
    await window.airaAPI.setOverlayMode(false);
    setChatOpen(true);
  };

  const handleCycleCharacter = () => {
    if (characters.length <= 1) {
      setRosterOpen(true);
      return;
    }
    const idx = characters.findIndex((c) => c.id === activeChar?.id);
    const next = characters[(idx + 1) % characters.length];
    switchToCharacter(next);
  };

  const handleStartCall = () => {
    setCallMode(true);
    setHomeMode(false);
    setChatOpen(false);
    setGameMode(false);
    toggleMusic(false);
    stageRef.current?.setCameraPreset('closeup');
    if (!micActive) handleToggleMic();
  };

  const handleEndCall = () => {
    setCallMode(false);
    setHomeMode(false);
    setChatOpen(true);
    stageRef.current?.setCameraPreset('half');
    if (micActive) handleToggleMic();
  };

  const handleGameEventReaction = (
    eventPrompt: string,
    xpReward: number,
    toastMsg?: string,
    source: 'game' | 'activity' = 'game'
  ) => {
    if (activeChar) {
      incrementDailyMission(activeChar.id, 'activity1', 1);
      if (xpReward > 0) {
        void window.airaAPI.addBondXp(activeChar.id, xpReward).then(({ character, levelUp }) => {
          setCharacters((prev) => prev.map((c) => (c.id === character.id ? character : c)));
          if (levelUp) {
            const info = computeRelationshipInfo(character.bondXp, character.streakDays);
            showToast(`✨ Hubungan naik ke Lv.${info.level} — ${info.stageName}!`);
          }
        });
      }
      audioEngine.stop();
      if (typeof window.airaAPI.sendEventReaction === 'function') {
        setGameReactionLoading(true);
        void window.airaAPI
          .sendEventReaction({
            characterId: activeChar.id,
            eventPrompt,
            source,
          })
          .catch((err) => {
            setGameReactionLoading(false);
            const msg = err instanceof Error ? err.message : String(err);
            showToast(`Reaksi gagal: ${msg.slice(0, 72)}`);
          });
      } else {
        setGameReactionLoading(false);
        showToast('Restart aplikasi (npm run dev) agar suara & reaksi Mode Game aktif.');
      }
    }
    if (toastMsg) showToast(toastMsg);
  };

  timerDoneRef.current = (doneMins: number) => {
    handleGameEventReaction(
      `User baru saja menyelesaikan Timer Fokus ${doneMins} menit! Beri komentar singkat sesuai kepribadianmu.`,
      15,
      `Timer fokus selesai! +15 XP`,
      'activity'
    );
  };

  const handleToggleTimer = () => {
    const shouldGreet = !timerRunning && timerSecondsLeft === timerDurationMin * 60;
    setTimerRunning((v) => !v);
    if (shouldGreet) {
      handleGameEventReaction(
        `User baru saja memulai Timer Fokus ${timerDurationMin} menit bersamamu. Beri semangat singkat sesuai karaktermu!`,
        0,
        undefined,
        'activity'
      );
    }
  };

  const timerActive = timerRunning || timerSecondsLeft < timerDurationMin * 60;
  const timerLabel = `${String(Math.floor(timerSecondsLeft / 60)).padStart(2, '0')}:${String(timerSecondsLeft % 60).padStart(2, '0')}`;

  const bubbleLeft = bounds
    ? bounds.right + 290 <= window.innerWidth
      ? Math.max(10, bounds.right + 10)
      : Math.max(10, bounds.left - 284)
    : 12;
  const bubbleTop = bounds
    ? Math.min(Math.max(18, bounds.headY - 48), window.innerHeight - 170)
    : 86;

  const headBubbleHasText = Boolean(subtitlePreview || reactionBubble);
  const showHeadBubble = Boolean(
    bounds &&
      !gameMode &&
      (overlayMode
        ? streaming || headBubbleHasText
        : !chatOpen && headBubbleHasText)
  );

  const resolvedBgUrl =
    activeChar?.backgroundPath === 'theme:lavender'
      ? null
      : activeChar?.backgroundPath ||
        (activeChar?.id === 'akari-default' ? builtinAssets.backgrounds.akari : null) ||
        defaultWallpaperUrl ||
        builtinAssets.backgrounds.aira;

  const stageStyle: React.CSSProperties | undefined =
    !overlayMode && settings.backgroundMode === 'wallpaper' && resolvedBgUrl
      ? {
          backgroundImage: `url("${resolvedBgUrl}")`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }
      : !overlayMode && settings.backgroundMode === 'solid'
        ? { background: 'var(--bg-canvas)' }
        : undefined;

  const nextSwitchChar =
    characters.length > 1
      ? characters[(characters.findIndex((c) => c.id === activeChar?.id) + 1) % characters.length]
      : null;
  const nextSwitchAvatar = nextSwitchChar ? resolveCharacterAvatar(nextSwitchChar, builtinAssets.avatars) : null;
  const activeAvatar = activeChar ? resolveCharacterAvatar(activeChar, builtinAssets.avatars) : null;
  const activeAccent = activeChar?.accentColor || '#ff8bc2';

  return (
    <UiAssetsProvider value={{ uiIcons: builtinAssets.uiIcons, uiSprites: builtinAssets.uiSprites }}>
    <div className={`companion-shell ${overlayMode ? 'overlay-mode' : ''}`}>
      {/* Full-bleed 3D VRM Stage (mengisi 100% jendela tanpa kotak pembatas!) */}
      <main className={`companion-stage ${gameMode && !overlayMode && !callMode ? 'game-scene-active' : ''}`} style={stageStyle}>
        <VrmStage
          ref={stageRef}
          vrmUrl={activeVrmUrl}
          vrmaUrls={builtinAssets.vrmaUrls}
          overlayImageUrls={overlayUrls}
          emotion={emotionEvent}
          overlayMode={overlayMode}
          interactiveEnabled={!ghostMode}
          ghostFade={ghostHoverFade}
          fpsCap={settings.fpsCap}
          qualityTier={settings.qualityTier}
          cursorLookAt={settings.cursorLookAt}
          autoBlink={settings.autoBlink}
          petWanderEnabled={settings.petWanderEnabled}
          bondLevel={rel.level}
          onPetReaction={handlePetReaction}
          onSitStateChange={setSitting}
          onBoundsUpdate={handleBoundsUpdate}
          onHeadpatXp={handleHeadpatXp}
          onLoadStateChange={handleLoadStateChange}
        />

        {/* Pop-Zine / Anime Key-Art Intro Splash — Frameless Real 3D Aira Cutout + Graffiti Logo */}
        {!splashDismissed && (
          <div className={`popzine-splash ${!vrmLoading && splashMinDone ? 'fade-out' : ''}`}>
            {/* Subtle slanted background marquee tape */}
            <div className="popzine-marquee-wrap" aria-hidden="true">
              <div className="popzine-marquee-track">
                {'OPEN-AIRA ✦ COMPANION ✦ READY ✦ OPEN-AIRA ✦ COMPANION ✦ READY ✦ OPEN-AIRA ✦ COMPANION ✦ READY ✦'}
              </div>
            </div>

            {/* Minimal floating geometric sparkles */}
            <div className="popzine-accents" aria-hidden="true">
              <span className="pz-star s1">✦</span>
              <span className="pz-star s2">✦</span>
              <span className="pz-dot d1" />
              <span className="pz-dot d2" />
            </div>

            {/* Left Hero Column: Broadcast Tag + Graffiti Wordmark + Playful Speech + Beat Loader */}
            <div className="popzine-hero">
              <div className="popzine-status-tag">
                <span className="popzine-live-dot" />
                <span>MEMUAT · OPEN-AIRA</span>
              </div>

              {builtinAssets.splashLogoUrl ? (
                <img
                  src={builtinAssets.splashLogoUrl}
                  alt="Open-Aira"
                  className="popzine-logo-img"
                  loading="eager"
                  decoding="async"
                  draggable={false}
                />
              ) : (
                <span className="splash-logo-fallback">OPEN-AIRA</span>
              )}

              <div className="popzine-speech">
                <span className="popzine-speech-tail" aria-hidden="true" />
                <span>
                  {[
                    'Sabar bentar, lagi rapihin poni nih!',
                    'Jangan bengong dulu, aku baru mau muncul!',
                    'Siap-siap ya, sebentar lagi nyala~',
                  ][splashLineIdx]}
                </span>
              </div>

              <div className="popzine-loader">
                <div className="popzine-eq" aria-hidden="true">
                  <i /><i /><i />
                </div>
                <div className="popzine-track">
                  <div className="popzine-track-bar" />
                </div>
              </div>
            </div>

            {/* Right Frameless Full-Height Cutout of Real 3D Aira */}
            <div className="popzine-character-wrap">
              {(builtinAssets.splashCutoutUrl || splashImageUrl) ? (
                <img
                  src={builtinAssets.splashCutoutUrl || splashImageUrl || ''}
                  alt={activeChar?.name ?? 'Aira'}
                  className="popzine-character-img"
                  loading="eager"
                  decoding="async"
                  draggable={false}
                />
              ) : (
                <IconAiraLogo size={140} />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Studio Chrome (HANYA muncul saat Mode Jendela & bukan sedang Voice Call / Game Scene!) */}
      {!overlayMode && !callMode && !gameMode && (
        <>
          <div className="window-drag-strip" />

          {/* TOP FLOATING HUD ROW */}
          <header className="hud-top-row" data-overlay-ui="true">
            <div className="hud-top-left">
              <button
                type="button"
                className="hud-bond-pill"
                onClick={() => {
                  setBondModalTab('profile');
                  setBondModalOpen(true);
                }}
                title={`${activeChar?.name ?? 'Aira'} · Lv.${rel.level} (${rel.stageName}) · ${rel.xp} XP`}
              >
                <IconBondHeart size={18} />
                <div className="hud-bond-meta">
                  <div className="hud-bond-title">
                    <span className="hud-mood-dot" style={{ background: MOOD_DOT_COLOR[mood] }} />
                    <strong>{activeChar?.name ?? 'Aira'}</strong>
                    <span className="hud-level-tag" style={{ background: activeAccent }}>Lv.{rel.level}</span>
                  </div>
                  <div className="hud-xp-track">
                    <div className="hud-xp-fill" style={{ width: `${rel.progressPct}%` }} />
                  </div>
                </div>
              </button>

              <button
                type="button"
                className={`hud-vision-pill ${settings.screenVisionEnabled ? 'active' : ''}`}
                onClick={handleToggleScreenVision}
                title="Aktifkan/matikan mode Lihat Layar"
              >
                <IconScreenVision size={17} active={settings.screenVisionEnabled} />
                <span>{settings.screenVisionEnabled ? 'Layar Aktif' : 'Lihat Layar'}</span>
              </button>

              {timerActive && (
                <button
                  type="button"
                  className="hud-timer-pill"
                  onClick={() => enterGameMode('timer')}
                  title="Buka Timer Fokus"
                >
                  <IconTimer size={16} />
                  <span>{timerLabel}</span>
                </button>
              )}
            </div>

            <div className="hud-top-right">
              <button
                type="button"
                className="hud-streak-pill"
                style={{ cursor: 'pointer', fontFamily: 'inherit' }}
                onClick={() => {
                  setBondModalTab('flowers');
                  setBondModalOpen(true);
                }}
                title="Streak harian"
              >
                <IconStreakFlame size={17} />
                <strong>{rel.streakDays}</strong>
                <span>hari</span>
              </button>

              <div className="hud-window-controls">
                <button
                  type="button"
                  className="hud-win-btn"
                  onClick={() => void window.airaAPI.minimize()}
                  title="Perkecil"
                >
                  <Minus size={14} />
                </button>
                <button
                  type="button"
                  className="hud-win-btn"
                  onClick={() => void window.airaAPI.toggleMaximize()}
                  title="Perbesar"
                >
                  <Square size={11} />
                </button>
                <button
                  type="button"
                  className="hud-win-btn close"
                  onClick={() => void window.airaAPI.close()}
                  title="Tutup"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          </header>

          {/* LEFT FLOATING CLEAN RAIL (ramping & ikon besar proporsional!) */}
          <nav className="hud-side-rail left" data-overlay-ui="true" aria-label="Menu kiri">
            <button
              type="button"
              className="hud-rail-btn"
              onClick={() => setWardrobeOpen(true)}
              title="Outfit & latar"
            >
              <IconOutfitVrm size={31} />
              <span className="hud-rail-label">Outfit</span>
            </button>

            <button
              type="button"
              className="hud-rail-btn"
              onClick={() => enterGameMode('connect4')}
              title="Game & timer fokus"
            >
              <IconAiraFi size={31} />
              <span className="hud-rail-label">Game</span>
            </button>

            <button
              type="button"
              className="hud-rail-btn"
              onClick={() => {
                setSettingsTab('ai');
                setSettingsOpen(true);
              }}
              title="Pengaturan"
            >
              <IconSettings size={31} />
              <span className="hud-rail-label">Setelan</span>
            </button>

            <div className="hud-camera-wrap">
              <button
                type="button"
                className={`hud-rail-btn ${cameraMenuOpen ? 'active' : ''}`}
                onClick={() => setCameraMenuOpen((v) => !v)}
                title="Sudut kamera & gerakan"
              >
                <IconView size={31} />
                <span className="hud-rail-label">Kamera</span>
              </button>
              {cameraMenuOpen && (
                <div className="hud-camera-popover">
                  <button type="button" onClick={() => stageRef.current?.setCameraPreset('half')}>Setengah</button>
                  <button type="button" onClick={() => stageRef.current?.setCameraPreset('full')}>Penuh</button>
                  <button type="button" onClick={() => stageRef.current?.resetPosition()} title="Reset posisi">
                    <RotateCcw size={12} />
                  </button>
                  <button
                    type="button"
                    className={settings.petWanderEnabled ? 'active' : ''}
                    onClick={() =>
                      void window.airaAPI
                        .updateSettings({ petWanderEnabled: !settings.petWanderEnabled })
                        .then(setSettings)
                    }
                    title="Jalan otomatis"
                  >
                    <Footprints size={12} />
                  </button>
                </div>
              )}
            </div>
          </nav>

          {/* RIGHT FLOATING CLEAN RAIL */}
          <nav className="hud-side-rail right" data-overlay-ui="true" aria-label="Menu kanan">
            {nextSwitchChar && (
              <button
                type="button"
                className="hud-rail-btn"
                onClick={handleCycleCharacter}
                title={`Ganti ke ${nextSwitchChar.name}`}
              >
                <div className="hud-switch-thumb-wrap" style={{ borderColor: nextSwitchChar.accentColor || '#4a3059' }}>
                  {nextSwitchAvatar ? (
                    <img src={nextSwitchAvatar} alt={nextSwitchChar.name} className="hud-switch-thumb" />
                  ) : (
                    <IconAiraLogo size={24} />
                  )}
                  <span className="hud-switch-dot" />
                </div>
                <span className="hud-rail-label">⇄ {nextSwitchChar.name}</span>
              </button>
            )}

            <button
              type="button"
              className="hud-rail-btn"
              onClick={() => setRosterOpen(true)}
              title="Pilih atau tambah karakter"
            >
              <IconCharacter size={31} />
              <span className="hud-rail-label">Karakter</span>
            </button>

            <button
              type="button"
              className="hud-rail-btn"
              onClick={() => void handleEnterOverlay()}
              title="Mode transparan di atas layar"
            >
              <IconMiniPet size={31} />
              <span className="hud-rail-label">Transparan</span>
            </button>

            <button
              type="button"
              className={`hud-rail-btn ${chatOpen && !homeMode ? 'active' : ''}`}
              onClick={() => {
                if (homeMode) {
                  setHomeMode(false);
                  setChatOpen(true);
                  stageRef.current?.setCameraPreset('half');
                } else {
                  setChatOpen((v) => !v);
                }
              }}
              title={chatOpen && !homeMode ? 'Sembunyikan chat' : 'Tampilkan chat'}
            >
              <IconChatBubble size={31} />
              <span className="hud-rail-label">Chat</span>
            </button>
          </nav>

          {/* Twin Beranda Full-Body Bottom Docks */}
          {homeMode && (
            <div className="beranda-docks" data-overlay-ui="true">
              <div className="beranda-dock">
                <button
                  type="button"
                  className="beranda-dock-btn primary"
                  onClick={() => {
                    setHomeMode(false);
                    setChatOpen(true);
                    stageRef.current?.setCameraPreset('half');
                  }}
                >
                  <IconChatBubble size={22} />
                  <span>Pesan</span>
                </button>
                <button
                  type="button"
                  className="beranda-dock-btn"
                  onClick={handleStartCall}
                >
                  <IconPhoneMic size={22} variant="phone" />
                  <span>Telepon</span>
                </button>
              </div>
              <div className="beranda-dock">
                <button
                  type="button"
                  className={`beranda-dock-btn ${musicOn ? 'gold' : ''}`}
                  onClick={() => {
                    toggleMusic(!musicOn);
                    showToast(!musicOn ? 'Musik dimulai.' : 'Musik dihentikan.');
                  }}
                >
                  <IconMusic size={22} />
                  <span>{musicOn ? 'Stop' : 'Musik'}</span>
                </button>
                <button
                  type="button"
                  className="beranda-dock-btn"
                  onClick={() => enterGameMode('connect4')}
                >
                  <IconAiraFi size={22} />
                  <span>Game</span>
                </button>
              </div>
            </div>
          )}

          {/* Hybrid Responsive Transparent Top-Fade Chat + Floating Pill Composer */}
          <UnifiedChatPanel
            open={chatOpen && !homeMode}
            characterName={activeChar?.name ?? 'Aira'}
            messages={messages}
            subtitlePreview={subtitlePreview}
            externalDraftAppend={draftAppend}
            streaming={streaming}
            typingStyle={settings.typingStyle ?? 'pen'}
            micMode={settings.stt.micMode}
            micActive={micActive}
            micSpeaking={micSpeaking}
            micTranscribing={micTranscribing}
            micLevel={micLevel}
            screenVisionOn={settings.screenVisionEnabled}
            attachedImage={attachedImage}
            focusTrigger={focusTrigger}
            onSend={(override, opts) => void handleSend(override, opts)}
            onStop={handleStop}
            onPickImageFile={handlePickImageFile}
            onCaptureWebcam={() => void handleCaptureWebcam()}
            onToggleScreenVision={handleToggleScreenVision}
            onRemoveAttachment={() => setAttachedImage(null)}
            onToggleMic={handleToggleMic}
            onPttStart={() => {
              audioEngine.stop();
              void micRef.current?.start('manual');
            }}
            onPttEnd={() => micRef.current?.stop(true)}
            onPttSingleClickHint={() =>
              showToast('Mode PTT: klik 2x sambil tahan klik kedua untuk bicara (ubah di Setelan → Voice).')
            }
            onEnterHomeMode={() => {
              setHomeMode(true);
              setChatOpen(false);
              stageRef.current?.setCameraPreset('full');
            }}
            onCopy={(txt) => {
              void navigator.clipboard.writeText(txt);
              showToast('Teks disalin.');
            }}
          />
        </>
      )}

      {/* Immersive Full-Scene Game Arena (HUD lain disembunyikan penuh!) */}
      <Suspense fallback={null}>
        <GameArenaOverlay
          open={gameMode && !overlayMode && !callMode}
          initialTab={gameTab}
          characterName={activeChar?.name ?? 'Aira'}
          accentColor={activeAccent}
          reactionText={gameReactionText}
          reactionLoading={gameReactionLoading}
          typingStyle={settings.typingStyle ?? 'pen'}
          timerDurationMin={timerDurationMin}
          timerSecondsLeft={timerSecondsLeft}
          timerRunning={timerRunning}
          onSelectTimerDuration={handleSelectTimerDuration}
          onToggleTimer={handleToggleTimer}
          onResetTimer={handleResetTimer}
          onClose={exitGameMode}
          onGameEventReaction={handleGameEventReaction}
        />
      </Suspense>

      {/* Voice Call Close-Up Mode */}
      <Suspense fallback={null}>
        <VoiceCallOverlay
          open={callMode && !overlayMode}
          characterName={activeChar?.name ?? 'Aira'}
          accentColor={activeAccent}
          micActive={micActive}
          micSpeaking={micSpeaking}
          micTranscribing={micTranscribing}
          aiSpeaking={audioEngine.isSpeaking()}
          streaming={streaming}
          subtitle={subtitlePreview || reactionBubble || ''}
          typingStyle={settings.typingStyle ?? 'pen'}
          onToggleMic={handleToggleMic}
          onEndCall={handleEndCall}
        />
      </Suspense>

      {/* Character Switch Splash Card (ala NariYume saat ganti karakter!) */}
      {switchSplash && (
        <div className="char-switch-splash">
          <div className="char-switch-card" style={{ borderColor: switchSplash.accent }}>
            <div className="char-switch-avatar" style={{ borderColor: switchSplash.accent }}>
              {switchSplash.avatar ? (
                <img src={switchSplash.avatar} alt={switchSplash.name} />
              ) : (
                <IconAiraLogo size={64} />
              )}
            </div>
            <strong style={{ color: switchSplash.accent }}>{switchSplash.name}</strong>
            <span>Beralih ke {switchSplash.name}…</span>
          </div>
        </div>
      )}

      {/* Floating Timer Pill saat Mode Mini / Transparan */}
      {overlayMode && timerActive && (
        <FloatingTimerPill
          durationMin={timerDurationMin}
          secondsLeft={timerSecondsLeft}
          running={timerRunning}
          onToggle={handleToggleTimer}
          onReset={handleResetTimer}
        />
      )}

      {/* Mode Mini Zero-Chrome: Hanya 1 Morphing Orb ↔ Mini Input Pill! */}
      {overlayMode && (
        <OverlayMiniDock
          characterName={activeChar?.name ?? 'Aira'}
          inputValue={input}
          streaming={streaming}
          ghostMode={ghostMode}
          screenVisionOn={settings.screenVisionEnabled}
          micMode={settings.stt.micMode}
          micActive={micActive}
          micSpeaking={micSpeaking}
          micTranscribing={micTranscribing}
          micLevel={micLevel}
          attachedImage={attachedImage}
          expandTrigger={miniExpandTrigger}
          userEchoText={overlayUserEcho}
          timerRunning={timerRunning}
          timerLabel={timerLabel}
          onInputChange={setInput}
          onSend={(override) => void handleSend(override)}
          onStop={handleStop}
          onPickImageFile={handlePickImageFile}
          onRemoveAttachment={() => setAttachedImage(null)}
          onToggleMic={handleToggleMic}
          onPttStart={() => {
            audioEngine.stop();
            void micRef.current?.start('manual');
          }}
          onPttEnd={() => micRef.current?.stop(true)}
          onPttSingleClickHint={() =>
            showToast('Klik 2x lalu tahan untuk bicara.')
          }
          onToggleGhost={() => {
            const next = !ghostMode;
            setGhostMode(next);
            void window.airaAPI.updateSettings({ overlayGhostMode: next }).then(setSettings);
            showToast(next ? 'Tembus klik aktif.' : 'Tembus klik mati.');
          }}
          onToggleScreenVision={handleToggleScreenVision}
          onToggleTimer={handleToggleTimer}
          onOpenSettings={() => {
            setSettingsTab('ai');
            setSettingsOpen(true);
          }}
          onExitOverlay={() => void handleExitOverlay()}
        />
      )}

      {/* Single Smart Speech Bubble di Dekat Kepala (dipakai penuh di Mode Mini) */}
      {showHeadBubble && bounds && (
        <div
          className={`aira-head-bubble ${ghostMode && overlayMode ? 'pass-through' : ''}`}
          style={{ left: `${bubbleLeft}px`, top: `${bubbleTop}px` }}
          data-overlay-ui={overlayMode && !ghostMode ? 'true' : undefined}
          onMouseEnter={() => setHeadBubbleHovered(true)}
          onMouseLeave={() => {
            setHeadBubbleHovered(false);
            if (overlayMode) scheduleHeadBubbleHide(4500);
          }}
        >
          {streaming && !subtitlePreview ? (
            <TypingIndicator style={settings.typingStyle ?? 'pen'} />
          ) : (
            <span>{subtitlePreview || reactionBubble}</span>
          )}
        </div>
      )}

      {toast && <div className={`toast-banner ${overlayMode ? 'overlay-toast' : ''}`}>{toast}</div>}

      <ConfirmDialog
        open={confirmClearAll}
        title="Hapus Riwayat Obrolan?"
        message={`Seluruh riwayat percakapan dengan ${activeChar?.name ?? 'Aira'} akan dibersihkan. Memori jangka panjang & level hubungan tetap aman kecuali dihapus permanen di Setelan → Memory.`}
        confirmLabel="Hapus Riwayat"
        onCancel={() => setConfirmClearAll(false)}
        onConfirm={async () => {
          if (!activeChar) return;
          await window.airaAPI.clearAllSessions(activeChar.id);
          await loadPrimaryChatFor(activeChar.id);
          setConfirmClearAll(false);
          showToast('Riwayat obrolan dibersihkan.');
        }}
      />

      <Suspense fallback={null}>
        <SettingsModal
          open={settingsOpen}
          initialTab={settingsTab}
          settings={settings}
          characters={characters}
          activeCharacterId={settings.activeCharacterId}
          onClose={() => setSettingsOpen(false)}
          onSettingsChange={(next) => {
            const prevChar = settings.activeCharacterId;
            setSettings(next);
            if (next.activeCharacterId !== prevChar) {
              void loadPrimaryChatFor(next.activeCharacterId);
            }
          }}
          onCharactersChange={(all, selectId) => {
            setCharacters(all);
            if (selectId && selectId !== settings.activeCharacterId) {
              void window.airaAPI.updateSettings({ activeCharacterId: selectId }).then((s) => {
                setSettings(s);
                void loadPrimaryChatFor(selectId);
              });
            }
          }}
          onClearAllSessions={() => setConfirmClearAll(true)}
          onWipeAllDone={() => {
            void (async () => {
              const chars = await window.airaAPI.listCharacters();
              setCharacters(chars);
              await loadPrimaryChatFor('aira-default');
              showToast('Seluruh data lokal berhasil dihapus permanen.');
            })();
          }}
        />

        <CharacterRosterModal
          open={rosterOpen}
          characters={characters}
          activeCharacterId={settings.activeCharacterId}
          builtinAvatars={builtinAssets.avatars}
          onClose={() => setRosterOpen(false)}
          onSelectCharacter={(ch) => switchToCharacter(ch)}
          onCharactersChange={(all, activateId) => {
            setCharacters(all);
            if (activateId) {
              const target = all.find((c) => c.id === activateId);
              if (target && activateId !== settings.activeCharacterId) {
                switchToCharacter(target);
              }
            }
          }}
          onNotify={showToast}
        />

        <WardrobeModal
          open={wardrobeOpen}
          character={activeChar}
          presetBackgrounds={builtinAssets.backgrounds}
          onClose={() => setWardrobeOpen(false)}
          onCharacterUpdated={(updated, notice) => {
            setCharacters((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            if (notice) showToast(notice);
          }}
          onNotify={showToast}
        />

        <BondProfileModal
          open={bondModalOpen}
          initialTab={bondModalTab}
          character={activeChar}
          avatarUrl={activeAvatar}
          totalMessages={messages.length}
          onClose={() => setBondModalOpen(false)}
          onOpenSettings={() => {
            setSettingsTab('characters');
            setSettingsOpen(true);
          }}
          onClaimMissionXp={(xpReward, missionTitle) => {
            if (!activeChar) return;
            void window.airaAPI.addBondXp(activeChar.id, xpReward).then(({ character, levelUp }) => {
              setCharacters((prev) => prev.map((c) => (c.id === character.id ? character : c)));
              showToast(`🎉 Misi selesai: ${missionTitle} (+${xpReward} XP)`);
              if (levelUp) {
                const info = computeRelationshipInfo(character.bondXp, character.streakDays);
                showToast(`✨ Hubungan naik ke Lv.${info.level} — ${info.stageName}!`);
              }
            });
          }}
        />

        {!settings.onboardingCompleted && (
          <OnboardingWizard settings={settings} onComplete={(next) => setSettings(next)} />
        )}
      </Suspense>
    </div>
    </UiAssetsProvider>
  );
};
