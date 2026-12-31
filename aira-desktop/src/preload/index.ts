import { contextBridge, ipcRenderer } from 'electron';
import type { AiraAPI, StreamEvent } from '../shared/types';

const api: AiraAPI = {
  // Assets
  getBuiltinAssets: () => Promise.resolve(ipcRenderer.invoke('assets:builtin')),
  getOverlayImageUrls: () => ipcRenderer.invoke('assets:overlays'),
  getDefaultWallpaperUrl: () => ipcRenderer.invoke('assets:defaultWallpaper'),
  getSplashImageUrl: () => ipcRenderer.invoke('assets:splashImage'),
  saveCustomVrm: (fileName, bytes) => ipcRenderer.invoke('assets:saveCustomVrm', fileName, bytes),
  saveCustomWallpaper: (fileName, bytes) => ipcRenderer.invoke('assets:saveCustomWallpaper', fileName, bytes),

  // Vision (Screen Awareness)
  captureScreenFrame: () => ipcRenderer.invoke('vision:captureScreen'),

  // Speech-to-Text (Desktop Mic / Chrome Sidecar)
  transcribeSpeech: (params) => ipcRenderer.invoke('stt:transcribe', params),
  startChromeStt: (language) => ipcRenderer.invoke('stt:chromeStart', language),
  stopChromeStt: () => ipcRenderer.invoke('stt:chromeStop'),
  onChromeSttEvent: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, ev: { type: 'partial' | 'final' | 'error' | 'status'; text?: string; message?: string }) => cb(ev);
    ipcRenderer.on('stt:chromeEvent', listener);
    return () => ipcRenderer.removeListener('stt:chromeEvent', listener);
  },

  // Chat
  sendMessage: (params) => ipcRenderer.invoke('chat:send', params),
  sendEventReaction: (params) => ipcRenderer.invoke('chat:eventReaction', params),
  abortChat: () => ipcRenderer.invoke('chat:abort'),
  notifyPlaybackDone: () => ipcRenderer.invoke('chat:playbackDone'),
  onStreamEvent: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, event: StreamEvent) => cb(event);
    ipcRenderer.on('chat:stream', listener);
    return () => ipcRenderer.removeListener('chat:stream', listener);
  },

  // Sessions & Messages
  getPrimarySession: (characterId) => ipcRenderer.invoke('sessions:getPrimary', characterId),
  listSessions: (characterId) => ipcRenderer.invoke('sessions:list', characterId),
  createSession: (characterId, title) => ipcRenderer.invoke('sessions:create', characterId, title),
  renameSession: (sessionId, title) => ipcRenderer.invoke('sessions:rename', sessionId, title),
  pinSession: (sessionId, pinned) => ipcRenderer.invoke('sessions:pin', sessionId, pinned),
  archiveSession: (sessionId, archived) => ipcRenderer.invoke('sessions:archive', sessionId, archived),
  deleteSession: (sessionId) => ipcRenderer.invoke('sessions:delete', sessionId),
  clearAllSessions: (characterId) => ipcRenderer.invoke('sessions:clearAll', characterId),
  listMessages: (sessionId, limit) => ipcRenderer.invoke('messages:list', sessionId, limit),

  // Characters
  listCharacters: () => ipcRenderer.invoke('characters:list'),
  upsertCharacter: (character) => ipcRenderer.invoke('characters:upsert', character),
  resetCharacterToDefault: (characterId) => ipcRenderer.invoke('characters:resetDefault', characterId),
  deleteCharacter: (characterId) => ipcRenderer.invoke('characters:delete', characterId),
  addBondXp: (characterId, xpDelta) => ipcRenderer.invoke('characters:addBondXp', characterId, xpDelta),
  exportCharacterCard: (characterId) => ipcRenderer.invoke('characters:exportCard', characterId),
  importCharacterCard: (card) => ipcRenderer.invoke('characters:importCard', card),

  // Memories & Privacy
  listMemories: (characterId, query) => ipcRenderer.invoke('memories:list', characterId, query),
  upsertMemory: (mem) => ipcRenderer.invoke('memories:upsert', mem),
  deleteMemory: (id) => ipcRenderer.invoke('memories:delete', id),
  exportBackup: () => ipcRenderer.invoke('privacy:export'),
  importBackup: (payload) => ipcRenderer.invoke('privacy:import', payload),
  wipeAllData: () => ipcRenderer.invoke('privacy:wipeAll'),

  // Settings & Unlimited Multi-Key Vault (Round-Robin)
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  resetOnboarding: () => ipcRenderer.invoke('settings:resetOnboarding'),
  getVaultStatus: () => ipcRenderer.invoke('vault:status'),
  addApiKeys: (name, rawKeysText) => ipcRenderer.invoke('vault:addKeys', name, rawKeysText),
  removeApiKey: (name, keyId) => ipcRenderer.invoke('vault:removeKey', name, keyId),
  clearProviderKeys: (name) => ipcRenderer.invoke('vault:clearProvider', name),
  testLlmConnection: (override) => ipcRenderer.invoke('llm:test', override),
  listLocalModels: (provider, baseUrl) => ipcRenderer.invoke('llm:listLocalModels', provider, baseUrl),
  testTtsVoice: (override) => ipcRenderer.invoke('tts:test', override),
  clearTtsCache: () => ipcRenderer.invoke('tts:clearCache'),

  // Window & Overlay
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
  close: () => ipcRenderer.invoke('window:close'),
  setOverlayMode: (enabled) => ipcRenderer.invoke('window:setOverlay', enabled),
  setIgnoreMouse: (ignore) => ipcRenderer.invoke('window:setIgnoreMouse', ignore),
  getDesktopWindows: () => ipcRenderer.invoke('desktop:windows'),
  onQuickSummon: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('window:quickSummon', listener);
    return () => ipcRenderer.removeListener('window:quickSummon', listener);
  },
};

contextBridge.exposeInMainWorld('airaAPI', api);
