import path from 'path';
import fs from 'fs';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  Menu,
  net,
  protocol,
  screen,
  session,
  Tray,
  nativeImage,
  type Rectangle,
} from 'electron';
import { pathToFileURL } from 'url';
import { AiraDatabase } from './db/database';
import { KeyVault } from './security/vault';
import { MemoryTriageScheduler } from './memory/triage';
import { EmbeddingService } from './memory/embeddingService';
import { ChatOrchestrator } from './core/orchestrator';
import { ProactiveManager } from './core/proactive';
import { LLM_PRESETS, listLocalModels, testLLMConnection } from './providers/llm';
import { streamGeminiTts, synthesizeSentenceCloud } from './providers/tts';
import { ttsAudioCache } from './providers/ttsCache';
import { ChromeSttSidecar } from './providers/sttChromeSidecar';
import { transcribeSpeechAudio } from './providers/stt';
import { getDesktopWindows, stopDesktopWindowsWorker } from './desktopWindows';
import type {
  AppSettings,
  BackupPayload,
  CharacterCardFile,
  CharacterProfile,
  LanguageCode,
  LLMSettings,
  MemoryKind,
  MemorySource,
  StreamEvent,
  TTSSettings,
  VaultKeyName,
} from '../shared/types';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'aira-asset',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

const IS_DEV = process.argv.includes('--dev') || !app.isPackaged;
const ASSETS_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'assets')
  : path.join(app.getAppPath(), 'assets');

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let db!: AiraDatabase;
let vault!: KeyVault;
let orchestrator!: ChatOrchestrator;
let proactive!: ProactiveManager;
let chromeStt!: ChromeSttSidecar;
let isOverlayMode = false;
let savedWindowBounds: Rectangle | null = null;

function getVrmCacheDir(): string {
  return path.join(app.getPath('userData'), 'vrm-cache');
}

function getAppIconPath(): string {
  return path.join(ASSETS_DIR, 'icon.png');
}

function toSafeAssetUrl(scope: 'assets' | 'cache', absPath: string): string {
  const root = scope === 'assets' ? ASSETS_DIR : getVrmCacheDir();
  const rel = path.relative(root, absPath).split(path.sep).map(encodeURIComponent).join('/');
  return `aira-asset://${scope}/${rel}`;
}

function registerAssetProtocol(): void {
  protocol.handle('aira-asset', (req) => {
    try {
      const url = new URL(req.url);
      const scope = url.hostname;
      const baseDir = scope === 'cache' ? getVrmCacheDir() : ASSETS_DIR;
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const target = path.normalize(path.join(baseDir, rel));

      if (target !== baseDir && !target.startsWith(baseDir + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        return new Response('Not Found', { status: 404 });
      }
      return net.fetch(pathToFileURL(target).toString());
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });
}

function emitToRenderer(event: StreamEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('chat:stream', event);
  }
}

function createWindow(): void {
  const iconPath = getAppIconPath();
  const appIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 420,
    minHeight: 560,
    title: 'Open-Aira',
    icon: appIcon,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.setMenu(null);

  if (IS_DEV && process.argv.includes('--dev')) {
    void mainWindow.loadURL('http://localhost:5173');
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray(): void {
  try {
    const iconPath = getAppIconPath();
    const rawIcon = fs.existsSync(iconPath)
      ? nativeImage.createFromPath(iconPath)
      : nativeImage.createEmpty();
    const trayIcon = rawIcon.isEmpty() ? rawIcon : rawIcon.resize({ width: 16, height: 16 });
    tray = new Tray(trayIcon);
    tray.setToolTip('Open-Aira');
    const menu = Menu.buildFromTemplate([
      {
        label: 'Tampilkan / Fokus Open-Aira',
        click: () => {
          if (!mainWindow) createWindow();
          mainWindow?.show();
          mainWindow?.focus();
        },
      },
      {
        label: 'Toggle Mode Desktop Overlay',
        click: () => setOverlayMode(!isOverlayMode),
      },
      { type: 'separator' },
      { label: 'Keluar', click: () => app.quit() },
    ]);
    tray.setContextMenu(menu);
    tray.on('click', () => {
      if (!mainWindow) createWindow();
      mainWindow?.show();
      mainWindow?.focus();
    });
  } catch {
    // Abaikan jika OS headless tidak mendukung tray
  }
}

function setOverlayMode(enabled: boolean): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (enabled === isOverlayMode) return;
  isOverlayMode = enabled;

  if (enabled) {
    savedWindowBounds = mainWindow.getBounds();
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    const workArea = screen.getPrimaryDisplay().workArea;
    mainWindow.setResizable(false);
    mainWindow.setSkipTaskbar(false);
    mainWindow.setBounds(workArea);
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  } else {
    mainWindow.setIgnoreMouseEvents(false);
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setResizable(true);
    if (savedWindowBounds) {
      mainWindow.setBounds(savedWindowBounds);
      savedWindowBounds = null;
    }
  }
}

function registerIpcHandlers(): void {
  // Assets
  ipcMain.handle('assets:builtin', () => {
    const vrmPath = path.join(ASSETS_DIR, 'vrm', 'aira.vrm');
    const vrmUrl = fs.existsSync(vrmPath) ? toSafeAssetUrl('assets', vrmPath) : '';
    const akariPath = path.join(ASSETS_DIR, 'vrm', 'akari.vrm');
    const akariVrmUrl = fs.existsSync(akariPath) ? toSafeAssetUrl('assets', akariPath) : '';
    const vrmaDir = path.join(ASSETS_DIR, 'vrma');
    const vrmaUrls: Record<string, string> = {};
    if (fs.existsSync(vrmaDir)) {
      for (const file of fs.readdirSync(vrmaDir)) {
        if (file.toLowerCase().endsWith('.vrma')) {
          const key = path.basename(file, '.vrma');
          vrmaUrls[key] = toSafeAssetUrl('assets', path.join(vrmaDir, file));
        }
      }
    }
    const resolveAsset = (sub: string, names: string[]): string | null => {
      for (const name of names) {
        const p = path.join(ASSETS_DIR, sub, name);
        if (fs.existsSync(p)) return toSafeAssetUrl('assets', p);
      }
      return null;
    };
    const loadSpriteMap = (subDir: string): Record<string, string> => {
      const dir = path.join(ASSETS_DIR, subDir);
      const map: Record<string, string> = {};
      if (fs.existsSync(dir)) {
        for (const file of fs.readdirSync(dir)) {
          const ext = path.extname(file).toLowerCase();
          if (ext === '.png' || ext === '.webp') {
            map[path.basename(file, ext)] = toSafeAssetUrl('assets', path.join(dir, file));
          }
        }
      }
      return map;
    };
    const uiIcons = loadSpriteMap('ui-icons');
    const uiSprites = loadSpriteMap('ui-sprites');
    return {
      vrmUrl,
      akariVrmUrl,
      vrmaUrls,
      backgrounds: {
        aira: resolveAsset('backgrounds', ['default-background.jpg', 'default-background.png']),
        akari: resolveAsset('backgrounds', ['akari-background.jpg', 'akari-background.png', 'akari-background.webp']),
      },
      avatars: {
        aira: resolveAsset('splash', ['aira-splash.webp', 'aira-splash.png', 'aira-splash.jpg']),
        akari: resolveAsset('splash', ['akari-avatar.webp', 'akari-avatar.png', 'akari-avatar.jpg']),
      },
      splashLogoUrl: resolveAsset('splash', ['open-aira-logo.png', 'open-aira-logo.webp']),
      splashCutoutUrl: resolveAsset('splash', ['aira-cutout.webp', 'aira-cutout.png']),
      uiIcons,
      uiSprites,
    };
  });

  ipcMain.handle('assets:overlays', () => {
    const dir = path.join(ASSETS_DIR, 'overlay-ekspresi');
    const result: Record<string, string> = {};
    if (fs.existsSync(dir)) {
      for (const file of fs.readdirSync(dir)) {
        const ext = path.extname(file).toLowerCase();
        if (ext === '.png' || ext === '.jpg' || ext === '.webp') {
          result[path.basename(file, ext)] = toSafeAssetUrl('assets', path.join(dir, file));
        }
      }
    }
    return result;
  });

  ipcMain.handle('assets:defaultWallpaper', () => {
    const wp = path.join(ASSETS_DIR, 'backgrounds', 'default-background.jpg');
    return fs.existsSync(wp) ? toSafeAssetUrl('assets', wp) : null;
  });

  ipcMain.handle('assets:splashImage', () => {
    const dir = path.join(ASSETS_DIR, 'splash');
    for (const ext of ['webp', 'png', 'jpg', 'jpeg']) {
      const candidate = path.join(dir, `aira-splash.${ext}`);
      if (fs.existsSync(candidate)) return toSafeAssetUrl('assets', candidate);
    }
    return null;
  });

  ipcMain.handle('assets:saveCustomVrm', (_e, fileName: string, bytes: ArrayBuffer) => {
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const finalName = `${Date.now().toString(36)}-${safeName.endsWith('.vrm') ? safeName : safeName + '.vrm'}`;
    const cacheDir = getVrmCacheDir();
    fs.mkdirSync(cacheDir, { recursive: true });
    const absPath = path.join(cacheDir, finalName);
    fs.writeFileSync(absPath, Buffer.from(bytes));
    return { cachedUrl: toSafeAssetUrl('cache', absPath), relativePath: finalName };
  });

  ipcMain.handle('assets:saveCustomWallpaper', (_e, fileName: string, bytes: ArrayBuffer) => {
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const finalName = `${Date.now().toString(36)}-${safeName}`;
    const wpDir = path.join(getVrmCacheDir(), 'wallpapers');
    fs.mkdirSync(wpDir, { recursive: true });
    const absPath = path.join(wpDir, finalName);
    fs.writeFileSync(absPath, Buffer.from(bytes));
    return { cachedUrl: toSafeAssetUrl('cache', absPath), relativePath: `wallpapers/${finalName}` };
  });

  // Screen Vision (RAM only — tidak pernah disimpan ke disk)
  ipcMain.handle('vision:captureScreen', async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 960, height: 540 },
      });
      const primary = sources[0];
      if (!primary || primary.thumbnail.isEmpty()) return null;
      const jpegBuf = primary.thumbnail.toJPEG(75);
      return `data:image/jpeg;base64,${jpegBuf.toString('base64')}`;
    } catch {
      return null;
    }
  });

  // Speech-to-Text (Desktop Mic → WAV → Multi-Key Cloud STT / Chrome Sidecar)
  ipcMain.handle('stt:transcribe', async (_e, params: { wavBase64: string; language: LanguageCode }) => {
    const cur = db.getSettings();
    return transcribeSpeechAudio({
      wavBase64: params.wavBase64,
      language: params.language || 'id',
      sttSettings: cur.stt,
      llmSettings: cur.llm,
      vault,
    });
  });
  ipcMain.handle('stt:chromeStart', (_e, language: LanguageCode) => chromeStt.start(language));
  ipcMain.handle('stt:chromeStop', () => chromeStt.stop());

  // Desktop Window rects (untuk duduk/berpegangan di tab Windows ala Kyndred)
  ipcMain.handle('desktop:windows', () => {
    const display = screen.getPrimaryDisplay();
    return getDesktopWindows({
      excludePid: process.pid,
      scaleFactor: display.scaleFactor || 1,
      workAreaX: display.workArea.x,
      workAreaY: display.workArea.y,
    });
  });

  // Chat
  ipcMain.handle(
    'chat:send',
    (_e, params: { sessionId: string | null; characterId: string; text: string; incognito: boolean; visionImageBase64?: string; visionLabels?: string[] }) => {
      proactive.notifyUserInput();
      return orchestrator.sendMessage(params);
    }
  );
  ipcMain.handle(
    'chat:eventReaction',
    (_e, params: { characterId: string; eventPrompt: string; source: 'game' | 'activity' }) => {
      proactive.notifyUserInput();
      return orchestrator.sendEventReaction(params);
    }
  );
  ipcMain.handle('chat:abort', () => {
    orchestrator.abort();
  });
  ipcMain.handle('chat:playbackDone', () => {
    proactive.notifyPlaybackDone();
  });

  // Sessions & Messages
  ipcMain.handle('sessions:getPrimary', (_e, characterId: string) => db.getOrCreatePrimarySession(characterId));
  ipcMain.handle('sessions:list', (_e, characterId: string) => db.listSessions(characterId));
  ipcMain.handle('sessions:create', (_e, characterId: string, title?: string) => db.createSession(characterId, title));
  ipcMain.handle('sessions:rename', (_e, sessionId: string, title: string) => db.renameSession(sessionId, title));
  ipcMain.handle('sessions:pin', (_e, sessionId: string, pinned: boolean) => db.pinSession(sessionId, pinned));
  ipcMain.handle('sessions:archive', (_e, sessionId: string, archived: boolean) => db.archiveSession(sessionId, archived));
  ipcMain.handle('sessions:delete', (_e, sessionId: string) => db.deleteSession(sessionId));
  ipcMain.handle('sessions:clearAll', (_e, characterId: string) => db.clearAllSessions(characterId));
  ipcMain.handle('messages:list', (_e, sessionId: string, limit?: number) => db.listMessages(sessionId, limit));

  // Characters
  ipcMain.handle('characters:list', () => db.listCharacters());
  ipcMain.handle('characters:upsert', (_e, char: Partial<CharacterProfile> & { name: string }) => db.upsertCharacter(char));
  ipcMain.handle('characters:resetDefault', (_e, id: string) => db.resetCharacterToDefault(id));
  ipcMain.handle('characters:delete', (_e, id: string) => db.deleteCharacter(id));
  ipcMain.handle('characters:addBondXp', (_e, id: string, xpDelta: number) => db.recordRelationshipInteraction(id, xpDelta));
  ipcMain.handle('characters:exportCard', (_e, id: string) => db.exportCharacterCard(id));
  ipcMain.handle('characters:importCard', (_e, card: CharacterCardFile) => db.importCharacterCard(card));

  // Memories & Privacy
  ipcMain.handle('memories:list', (_e, characterId: string, query?: string) => db.listMemories(characterId, query));
  ipcMain.handle(
    'memories:upsert',
    (_e, mem: { id?: number; characterId: string; kind: MemoryKind; source: MemorySource; canonicalKey?: string | null; content: string; importance: number; emotionalWeight?: number }) =>
      db.upsertMemory(mem)
  );
  ipcMain.handle('memories:delete', (_e, id: number) => db.deleteMemory(id));
  ipcMain.handle('privacy:export', () => db.exportBackup());
  ipcMain.handle('privacy:import', (_e, payload: BackupPayload) => db.importBackup(payload));
  ipcMain.handle('privacy:wipeAll', () => {
    db.wipeAllData();
    ttsAudioCache.clearAll();
    const cacheDir = getVrmCacheDir();
    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
    }
  });
  ipcMain.handle('tts:clearCache', () => {
    ttsAudioCache.clearAll();
  });
  ipcMain.handle('llm:listLocalModels', (_e, provider: 'ollama' | 'custom', baseUrl: string) =>
    listLocalModels(provider, baseUrl)
  );

  // Settings & Unlimited Multi-Key Vault (Round-Robin)
  ipcMain.handle('settings:get', () => db.getSettings());
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => db.updateSettings(patch));
  ipcMain.handle('settings:resetOnboarding', () => db.resetToInitialOnboarding());
  ipcMain.handle('vault:status', () => vault.getStatus());
  ipcMain.handle('vault:addKeys', (_e, name: VaultKeyName, rawKeysText: string) => vault.addKeys(name, rawKeysText));
  ipcMain.handle('vault:removeKey', (_e, name: VaultKeyName, keyId: string) => vault.removeKey(name, keyId));
  ipcMain.handle('vault:clearProvider', (_e, name: VaultKeyName) => vault.clearProvider(name));
  ipcMain.handle('llm:test', (_e, override?: Partial<LLMSettings> & { apiKey?: string }) => {
    const cur = db.getSettings().llm;
    const merged: LLMSettings = {
      provider: override?.provider ?? cur.provider,
      model: override?.model ?? cur.model,
      baseUrl: override?.baseUrl ?? cur.baseUrl,
      temperature: override?.temperature ?? cur.temperature,
    };
    const preset = LLM_PRESETS[merged.provider];
    const inlineKeys =
      override?.apiKey && override.apiKey.trim()
        ? override.apiKey
            .split(/[\r\n,;]+/)
            .map((k) => k.trim())
            .filter((k) => k.length >= 6)
            .map((key, i) => ({ id: `inline-${i}`, key }))
        : [];
    const keys = inlineKeys.length > 0 ? inlineKeys : preset.keyVaultName ? vault.getOrderedKeys(preset.keyVaultName) : [];
    return testLLMConnection(merged, keys, vault);
  });
  ipcMain.handle('tts:test', async (_e, override?: Partial<TTSSettings>) => {
    const cur = db.getSettings();
    const tts: TTSSettings = { ...cur.tts, ...(override ?? {}), enabled: true };
    const sample = 'Halo! Aku Aira, senang bisa ketemu kamu hari ini!';
    const controller = new AbortController();
    const turnId = `tts-test-${Date.now()}`;
    try {
      if (tts.provider === 'native') {
        emitToRenderer({ type: 'ttsSentence', turnId, text: sample, provider: 'native' });
        return { ok: true };
      }
      if (tts.provider === 'gemini') {
        const keys = vault.getOrderedKeys('gemini');
        if (keys.length === 0) return { ok: false, error: 'Tambahkan minimal 1 API key Gemini dulu.' };
        let got = false;
        for await (const pcm of streamGeminiTts(sample, 'id', tts, keys, vault, controller.signal)) {
          got = true;
          emitToRenderer({ type: 'ttsPcmChunk', turnId, pcmBase64: pcm.pcmBase64, sampleRate: pcm.sampleRate });
        }
        emitToRenderer({ type: 'ttsPcmEnd', turnId });
        return got ? { ok: true } : { ok: false, error: 'Tidak ada audio diterima dari Gemini TTS.' };
      }
      const keyName = tts.provider === 'fish' ? 'fish' : 'elevenlabs';
      const keys = vault.getOrderedKeys(keyName);
      if (keys.length === 0) return { ok: false, error: `Tambahkan minimal 1 API key ${tts.provider} dulu.` };
      const audio = await synthesizeSentenceCloud(sample, tts, keys, vault, controller.signal);
      if (!audio) return { ok: false, error: 'Sintesis suara kosong.' };
      emitToRenderer({
        type: 'ttsSentence',
        turnId,
        text: sample,
        provider: tts.provider,
        audioBase64: audio.audioBase64,
        mimeType: audio.mimeType,
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message.slice(0, 200) : String(err) };
    }
  });

  // Window & Overlay
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:toggleMaximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:setOverlay', (_e, enabled: boolean) => setOverlayMode(enabled));
  ipcMain.handle('window:setIgnoreMouse', (_e, ignore: boolean) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setIgnoreMouseEvents(ignore, ignore ? { forward: true } : undefined);
  });
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.openaira.desktop');
}

app.whenReady().then(async () => {
  const userData = app.getPath('userData');
  const dbPath = path.join(userData, 'aira.db');
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');

  db = await AiraDatabase.open(dbPath, wasmPath);
  vault = new KeyVault(userData);
  ttsAudioCache.configure(userData, 0.75);
  const embeddingService = new EmbeddingService();
  const triage = new MemoryTriageScheduler(
    db,
    vault,
    (_charId, count) => {
      emitToRenderer({ type: 'memoriesSaved', turnId: 'bg', count });
    },
    embeddingService
  );
  orchestrator = new ChatOrchestrator(db, vault, triage, emitToRenderer, embeddingService);
  proactive = new ProactiveManager(
    () => db.getSettings().proactiveEnabled,
    () => orchestrator.isBusy(),
    (kind, epoch) => {
      void orchestrator.sendProactive(kind, () => proactive.getInputEpoch() !== epoch);
    }
  );
  chromeStt = new ChromeSttSidecar(userData, (ev) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('stt:chromeEvent', ev);
    }
  });

  registerAssetProtocol();
  registerIpcHandlers();

  const isTrustedLocalOrigin = (rawUrl: string): boolean => {
    if (!rawUrl) return true;
    return (
      rawUrl.startsWith('file://') ||
      rawUrl.startsWith('aira-asset://') ||
      (IS_DEV && rawUrl.startsWith('http://localhost:5173'))
    );
  };
  session.defaultSession.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    const p = String(permission);
    if (p === 'media' || p === 'audioCapture' || p === 'videoCapture') {
      return isTrustedLocalOrigin(requestingOrigin);
    }
    return false;
  });
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const p = String(permission);
    const url = details?.requestingUrl || wc?.getURL() || '';
    if ((p === 'media' || p === 'audioCapture' || p === 'videoCapture') && isTrustedLocalOrigin(url)) {
      callback(true);
      return;
    }
    callback(false);
  });

  createWindow();
  createTray();
  proactive.start();

  globalShortcut.register('Alt+Space', () => {
    if (!mainWindow) {
      createWindow();
      return;
    }
    mainWindow.show();
    mainWindow.focus();
    mainWindow.setIgnoreMouseEvents(false);
    mainWindow.webContents.send('window:quickSummon');
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  proactive?.stop();
  stopDesktopWindowsWorker();
  void chromeStt?.stop();
  db?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
