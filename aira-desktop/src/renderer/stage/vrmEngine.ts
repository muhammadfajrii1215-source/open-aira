import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import {
  VRMAnimationLoaderPlugin,
  createVRMAnimationClip,
  type VRMAnimation,
} from '@pixiv/three-vrm-animation';
import type { ExpressionName, QualityTier, WindowRect } from '../../shared/types';
import { audioEngine } from '../audio/audioEngine';
import {
  ACTION_MATRIX,
  FALLBACK_IDLE,
  IDLE_MATRIX,
  IDLE_TIMEOUT_MS,
  ONE_SHOT_EXCEPTIONS,
  PLAY_TO_COMPLETION,
  buildDefaultIdlePool,
  stripHorizontalRootMotion,
} from './vrmaMatrix';

export interface ScreenBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  headX: number;
  headY: number;
}

class ShuffleBag {
  private bag: string[] = [];
  private last: string | null = null;
  constructor(private readonly items: string[]) {
    this.refill();
  }
  private refill(): void {
    this.bag = [...this.items];
    for (let i = this.bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
    }
    if (this.last && this.bag.length > 1 && this.bag[this.bag.length - 1] === this.last) {
      const mid = Math.floor(this.bag.length / 2);
      [this.bag[this.bag.length - 1], this.bag[mid]] = [this.bag[mid], this.bag[this.bag.length - 1]];
    }
  }
  next(): string | null {
    if (this.items.length === 0) return null;
    if (this.bag.length === 0) this.refill();
    this.last = this.bag.pop() ?? null;
    return this.last;
  }
  setPool(items: string[]): void {
    (this as unknown as { items: string[] }).items = [...items];
    this.bag = [];
    this.refill();
  }
}

const EXPRESSION_INTENSITY: Record<ExpressionName, number> = {
  neutral: 0.0,
  happy: 0.9,
  angry: 1.0,
  sad: 0.85,
  surprised: 0.95,
  relaxed: 0.75,
};

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

const OVERLAY_CFG: Record<string, { pos: [number, number, number]; scale: [number, number]; maxOpacity: number }> = {
  'blush-pink': { pos: [0.0, 0.012, -0.056], scale: [0.16, 0.052], maxOpacity: 0.4 },
  'overlay-marah': { pos: [-0.065, 0.095, -0.1], scale: [0.13, 0.13], maxOpacity: 1.0 },
  'overlay-jijik': { pos: [0.0, 0.04, -0.13], scale: [0.2, 0.14], maxOpacity: 1.0 },
};

const EXPR_TO_OVERLAY: Record<string, string[]> = {
  happy: ['blush-pink'],
  relaxed: ['blush-pink'],
  surprised: ['blush-pink'],
  angry: ['overlay-marah'],
  neutral: [],
  sad: [],
};

const LIFT_TIERS: Record<'low' | 'mid' | 'high', string[]> = {
  low: [
    'Eh—?! Jangan asal angkat dong!',
    'Woi, bajuku ketarik nih! Turunin!',
    'H-hei! Aku bukan barang yang bisa dipindah seenaknya!',
    'Ehh melayang! Pegangin yang bener jangan sampai jatuh!',
    'Kaget tau! Izin dulu kek kalau mau ngangkat!',
    'Turunin aku sekarang… tapi jangan dilempar ya!',
  ],
  mid: [
    'Eh—?! Pelan-pelan dong ngangkatnya!',
    'Woi, bajuku ketarik nih! Kamu iseng banget sih!',
    'Turunin aku… eh bentar, jangan kenceng-kenceng muternya!',
    'Ehh melayang! Pegangin yang bener dong!',
    'Hmph, hobi banget ngangkat orang tanpa aba-aba.',
    'Awas aja kalau tanganmu licin terus aku jatuh!',
  ],
  high: [
    'Ehehe, diangkat lagi… tapi pelan-pelan ya~',
    'Hup! Kalau kamu yang pegang sih lumayan aman deh.',
    'Waa melayang! Jangan dilempar ya, nanti aku ngambek beneran!',
    'Bentar-bentar, mau dipindah ke mana lagi aku nih?',
    'Hmm… kadang diangkat kayak gini nggak seburuk itu juga sih.',
    'Pegangan yang kuat ya! Aku percaya sama kamu kok.',
  ],
};

const SHAKE_LINES = [
  'Waaah jangan digoyang-goyang gitu, pusing tau!',
  'Hentikaan! Rambutku nanti acak-acakan!',
  'Eeh cukup dong, aku bukan boneka gantungan!',
];

const HEADPAT_TIERS: Record<'low' | 'mid' | 'high', string[]> = {
  low: [
    'H-hei! Jangan asal pegang rambutku dong!',
    'Eh, apaan nih tiba-tiba ngelus? Nggak sopan tau!',
    'Woi, nanti poniku berantakan! Udah ah!',
    'H-hmm… cuma sebentar doang ya, bukan karena aku suka!',
    'Apaan sih… tanganmu aneh banget di kepala orang.',
    'Jangan senyum-senyum sendiri gitu sambil ngelus!',
  ],
  mid: [
    'H-hmm… ya udah boleh diusap bentar.',
    'Bukan berarti aku suka dielus ya… tapi jangan berhenti dulu.',
    'Ehehe… tanganmu lumayan hangat sih.',
    'Hmm… ya lumayan lah buat nenangin rambutku.',
    'Kamu hobi banget ya ngusap kepalaku kayak kucing…',
    'Iya-iya, lanjutin bentar lagi. Cuma bentar lho!',
  ],
  high: [
    'Mmm… hangat banget tanganmu. Jangan buru-buru udahan ya~',
    'Ehehe… rasanya tenang banget kalau dielus kayak gini.',
    'Ngg… pas banget di situ… boleh agak lamaan dikit?',
    'K-kalau kamu yang ngelus sih, aku nggak pernah bosen…',
    'Mmm~ kayaknya aku mulai ketagihan dielus kamu nih.',
    'Tetep di sini bentar ya… rasanya nyaman banget.',
  ],
};

const ANGRY_PAT_REJECT_LINES = [
  'H-hei! Jangan sentuh-sentuh dulu, aku lagi kesel tau!',
  'Apaan sih ngelus-ngelus? Nggak mempan!',
  'Singkirin tanganmu! Aku belum selesai marah!',
  'Ish! Jangan asal pegang rambutku pas aku lagi ngambek!',
];

const ANGRY_PAT_FLUSTERED_LINES = [
  'I-ish… curang banget sih langsung ngelus pas aku lagi marah!',
  'Jangan kira aku bakal langsung luluh cuma gara-gara dielus ya!',
  'H-hmph! Tanganmu nggak bisa bikin aku salah tingkah… kayaknya!',
];

const ANGRY_PAT_CALM_LINES = [
  'Hmph… ya udah deh, marahnya aku diskon setengah. Tapi jangan diulangin!',
  'Mmm… nyebelin banget sih kamu, tau aja cara bikin aku nggak jadi marah…',
  'Huh… untung tanganmu hangat. Lain kali jangan bikin aku kesel lagi ya.',
];

const SAD_PAT_CALM_LINES = [
  'Makasih ya… rasanya agak lebih tenang sekarang.',
  'Jangan berhenti dulu bentar… tanganmu hangat.',
  'Hmm… aku lumayan baikan kok kalau ditemenin gini.',
];

const FLUSTERED_PAT_LINES = [
  'E-eh?! Tiba-tiba banget sih ngelusnya…!',
  'Jangan ngelus sambil liatin gitu dong, aku jadi malu tau!',
  'H-hmph! Bukannya aku senang ya… cuma kaget aja!',
];

const POKE_TIERS: Record<'low' | 'mid' | 'high', string[]> = {
  low: [
    'Eh, kenapa nyolek-nyolek?',
    'Kaget tau! Panggil aja kan bisa.',
    'Hmph, iseng banget sih kamu.',
    'Jangan asal colek! Emangnya aku tombol?',
    'Apa sih? Kalau ada perlu ngomong aja!',
    'Tanganmu nggak bisa diem banget ya.',
  ],
  mid: [
    'Eh, nyolek-nyolek lagi? Kangen ya?',
    'Kaget tau! Pake suara kan bisa manggilnya.',
    'Hmph, iseng banget sih kamu hari ini.',
    'Colek sekali lagi, nanti aku bales lho!',
    'Ada apa nih, kok nyolek-nyolek terus?',
    'Ehehe, geli tau jangan di pinggang!',
  ],
  high: [
    'Ehehe, nyolek-nyolek biar diperhatiin ya?',
    'Iyaa aku dengerin kok, nggak usah dicolek juga~',
    'Iseng banget sih kamu… untung aku nggak gampang marah.',
    'Hmm? Mau ngobrol atau cuma mau ganggu aku nih?',
    'Colek terus… lama-lama kamu nyuruh aku ngapain sih?',
    'Hihi, lucu juga kebiasaan isengmu itu.',
  ],
};

const DOUBLE_TAP_LINES = [
  'Eh-eh! Jangan ditotok-totok dua kali dong, geli tau!',
  'Woi, berisik banget tangannya! Sekali aja nggak cukup ya?',
  'Hmph! Kamu sengaja nyari gara-gara ya ngetuk-ngetuk terus!',
];

const DROP_LINES = [
  'Fiuh… akhirnya nyentuh lantai lagi.',
  'Hampir aja! Lain kali pelan-pelan ya.',
];

const BRUKK_LINES = [
  'BRUKK!! Aduh pantatku sakit tau! Kamu sengaja ngejatuhin aku ya?!',
  'Aduh—!! Brukk banget! Emang aku karung beras dilempar dari atas?!',
  'Kyaa— BRUKK! Tunggu aja ya, nanti aku bales!',
];

const SIT_LINES = [
  'Oke, aku duduk manis di sini nemenin kamu.',
  'Enak juga duduk di sini~',
];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Mesin VRM Open-Aira dengan:
 * - Lighting & ToneMapping asli Aira (warna asli tajam, tidak putih/pudar)
 * - Load-generation mutex (anti duplicate body / zero T-pose)
 * - MangaOverlayManager (blush-pink, overlay-marah, overlay-jijik)
 * - Sistem Fisika & Pergerakan Desktop Pet ala Kyndred:
 *   Collar Grab, Spring-Damper Pendulum, Velocity-Driven Dangling Limbs,
 *   Floor Slide, Gravity Drop + Landing Bounce, Sit on Taskbar, Headpat, Poke, Wander.
 */
export class AiraVrmEngine {
  private renderer: THREE.WebGLRenderer;
  private resizeObserver: ResizeObserver;
  private lastW = 0;
  private lastH = 0;
  private canvasRect = { left: 0, top: 0, width: 1, height: 1 };
  private windowFocused = typeof document !== 'undefined' ? document.hasFocus() : true;
  private lastInteractionAt = performance.now();
  private qualityTier: QualityTier = 'balanced';
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private vrmRoot = new THREE.Group();
  private vrm: VRM | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private clips: Record<string, THREE.AnimationClip> = {};
  private currentAction: THREE.AnimationAction | null = null;
  private currentClipKey: string | null = null;
  private currentActionLoopOnce = false;
  private oneShotFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private lastBodyTapAt = 0;
  private lastPokeAnimAt = 0;
  private idleBag = new ShuffleBag(['stand-idle-1', 'stand-idle-2', 'stand_breath-idle-4', 'neutral-idle']);
  private ctxBag: ShuffleBag | null = null;
  private inCtxMode = false;
  private inDefaultMode = true;
  private idleCycle = 1;
  private lastArmStretchAt = Date.now();
  private lastActionName = 'diam';
  private gltfLoader = new GLTFLoader();
  private clock = new THREE.Clock();
  private rafId = 0;
  private lastRenderTime = 0;
  private loadGeneration = 0;
  private overlayMeshes = new Map<string, { mesh: THREE.Mesh; maxOpacity: number; cur: number; target: number }>();
  private overlayUrls: Record<string, string> = {};

  // Pengaturan dinamis
  public fpsCap: 30 | 60 = 60;
  public cursorLookAt = true;
  public autoBlink = true;
  public petWanderEnabled = false;
  public overlayMode = false;
  public interactiveEnabled = true;
  public bondLevel = 1;
  public onPetReaction?: (text: string, expression: ExpressionName) => void;
  public onSitStateChange?: (sitting: boolean) => void;
  public onBoundsUpdate?: (bounds: ScreenBounds | null) => void;
  public onHeadpatCursorChange?: (mode: 'none' | 'hover' | 'pat' | 'grab') => void;
  public onHeadpatXp?: () => void;

  // Simpan quaternion tulang sebelum offset prosedural tiap frame (pool reusable = 0 GC!)
  private savedBonePool = new Map<THREE.Object3D, THREE.Quaternion>();
  private usedSavedBones: THREE.Object3D[] = [];
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpQuat = new THREE.Quaternion();
  private lookAtTarget = new THREE.Object3D();

  // State Headpat interaktif (hover di Mode Jendela) & Double-Click Lift
  private headpatHover = false;
  private headpatIntensity = 0;
  private headpatStrokeDir = 0;
  private headpatCursorMode: 'none' | 'hover' | 'pat' | 'grab' = 'none';
  private patReactionMode: 'cozy' | 'reject' | 'flustered' | 'calm_down' = 'cozy';
  private patBoutActive = false;
  private angryPatAttempts = 0;
  private patEyeCloseRem = 0;
  private patEyeNextCheck = 0.7;
  private lastAiraDownAt = 0;
  private doubleClickLiftArmed = false;
  private headpatBags = {
    low: new ShuffleBag(HEADPAT_TIERS.low),
    mid: new ShuffleBag(HEADPAT_TIERS.mid),
    high: new ShuffleBag(HEADPAT_TIERS.high),
  };
  private angryRejectBag = new ShuffleBag(ANGRY_PAT_REJECT_LINES);
  private angryFlusteredBag = new ShuffleBag(ANGRY_PAT_FLUSTERED_LINES);
  private angryCalmBag = new ShuffleBag(ANGRY_PAT_CALM_LINES);
  private sadCalmBag = new ShuffleBag(SAD_PAT_CALM_LINES);
  private flusteredPatBag = new ShuffleBag(FLUSTERED_PAT_LINES);
  private pokeBags = {
    low: new ShuffleBag(POKE_TIERS.low),
    mid: new ShuffleBag(POKE_TIERS.mid),
    high: new ShuffleBag(POKE_TIERS.high),
  };
  private liftBags = {
    low: new ShuffleBag(LIFT_TIERS.low),
    mid: new ShuffleBag(LIFT_TIERS.mid),
    high: new ShuffleBag(LIFT_TIERS.high),
  };

  // Ekspresi & procedural (port penuh AiraVrmFace.cs + AiraEyeGaze.cs)
  private pointerNdc = { x: 0, y: 0 };
  private pointerPx = { x: 0, y: 0 };
  private lastCursorMoveAt = 0;
  private smoothGazeX = 0;
  private smoothGazeY = 0;
  private gazeYaw = 0;
  private gazePitch = 0;
  private gazeYawVel = 0;
  private gazePitchVel = 0;
  private saccadeTimer = 0;
  private saccadePeriod = 1.2;
  private saccadeYaw = 0;
  private saccadePitch = 0;
  private headYaw = 0;
  private headYawVel = 0;
  private headPitch = 0;
  private headPitchVel = 0;
  private headRoll = 0;
  private headRollVel = 0;
  private patSwayAmount = 0;
  private speechSmooth = 0;
  private talkNodTimer = 1.4;
  private talkNodPhase = 0;
  private tmpHeadWorld = new THREE.Vector3();

  // Dual-lerp crossfade ekspresi
  private prevExpr: ExpressionName | null = null;
  private prevExprWeight = 0;
  private exprWeight = 0;
  private targetExprWeight = 0;
  private activeExpression: ExpressionName = 'neutral';
  private expressionTimer = 0;
  private forceBlushTimer = 0;

  // Blink state machine + double-blink 20%
  private blinkTimer = 0;
  private nextBlinkTime = 2.0 + Math.random() * 3.0;
  private blinkState: 'idle' | 'closing' | 'opening' = 'idle';
  private blinkPhase = 0;
  private blinkCloseDur = 0.06;
  private blinkOpenDur = 0.08;
  private doubleBlink = Math.random() < 0.2;
  private didDoubleBlink = false;

  // Squint internal + episode mata sayu (AiraEyeGaze)
  private internalSquintTimer = 2 + Math.random() * 3;
  private internalSquintTarget = 0;
  private internalSquintCurrent = 0;
  private squintPhase: 'idle' | 'squinting' | 'holding' | 'opening' = 'idle';
  private squintTimer = 0;
  private squintPeriod = 8 + Math.random() * 10;
  private squintHoldTimer = 0;
  private squintTarget = 0;
  private squintWeight = 0;
  private squintInSpeed = 1;
  private squintOutSpeed = 1;

  // Lipsync AIUEO 3-tahap + Idle Mouth Micro-Expressions
  private lipsyncCurrent = 0;
  private idleMouthState: 'off' | 'fadeIn' | 'hold' | 'fadeOut' = 'off';
  private idleMouthTimer = 0;
  private idleMouthNextCheck = 8;
  private idleMouthPhaseTimer = 0;
  private idleMouthWeightCurrent = 0;
  private idleMouthWeightTarget = 0;
  private idleMouthKey: 'ih' | 'aa' | 'ou' | 'oh' = 'ih';

  private idleTimeout: ReturnType<typeof setTimeout> | null = null;
  private vrmaLoadQueueToken = 0;
  private vrmaUrlsMap: Record<string, string> = {};
  private loadingClipKeys = new Set<string>();
  private lastEmittedBounds: ScreenBounds | null = null;
  private tmpFeetVec = new THREE.Vector3();
  private tmpCrownVec = new THREE.Vector3();
  private tmpHeadFallbackVec = new THREE.Vector3();

  // ── State Fisika Interaksi Ala Kyndred + Window-Edge Perching ────
  private petState: 'idle' | 'sliding' | 'lifted' | 'falling' | 'brukk_impact' | 'getting_up' | 'landing' | 'sitting' | 'clinging' | 'wandering' = 'idle';
  private modelPos = new THREE.Vector3(0, 0, 0);
  private floorY = 0;
  private floorOverrideY: number | null = null;
  private fallVelY = 0;
  private dropStartY = 0;
  private brukkTimer = 0;
  private brukkDuration = 1.65;
  private brukkDir = 1;
  private brukkUsedClip = false;
  private lastFallClip: string | null = null;
  private getUpTimer = 0;
  private getUpDuration = 1.1;
  private getUpUsedClip = false;
  private landingTimer = 0;
  private isSitting = false;
  private perchedWindowHwnd: number | null = null;
  private perchedSide: 'top' | 'left' | 'right' | null = null;
  private cachedWinRects: WindowRect[] = [];
  private lastWinFetchAt = 0;
  private lastPerchCheckAt = 0;

  // 2nd-order spring-damper pendulum saat diangkat/digeser
  private swayAngleZ = 0;
  private swayVelZ = 0;
  private swayAngleX = 0;
  private swayVelX = 0;
  private shakeIntensity = 0;
  private danglePhase = 0;

  // Pointer drag & right-click rotate / move-floor tracking
  private pointerDown = false;
  private rightRotating = false;
  private rightMovingFloor = false;
  private lastRotateX = 0;
  private customYaw = 0;
  private dragMode: 'none' | 'pending' | 'drag' = 'none';
  private wasSittingBeforeDrag = false;
  private downPx = { x: 0, y: 0 };
  private lastDragPx = { x: 0, y: 0 };
  private grabOffsetWorld = new THREE.Vector3();
  private lastReactionAt = 0;
  private headpatAccum = 0;
  private headpatCooldown = 0;

  // Wander state
  private wanderTimer = 35;
  private wanderTargetX = 0;
  private danceMode = false;

  // Projected screen bounds
  private cachedBounds: ScreenBounds | null = null;
  private lastBoundsEmit = 0;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'default',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.LinearToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    container.appendChild(this.renderer.domElement);

    this.scene.background = null;
    this.scene.add(this.vrmRoot);
    this.lookAtTarget.position.set(0, 1.2, 2.2);
    this.scene.add(this.lookAtTarget);

    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    this.camera.position.set(0, 1.18, 2.55);
    this.syncSizeIfNeeded();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.0, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = true;
    this.controls.minDistance = 0.7;
    this.controls.maxDistance = 6.5;
    this.controls.update();

    // Lighting persis kalibrasi asli Aira agar warna kulit & hoodie hitam akurat
    const ambient = new THREE.AmbientLight(0xffffff, 0.95);
    this.scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.28);
    keyLight.position.set(1.2, 2.5, 2.0);
    this.scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xa8c8ff, 0.35);
    fillLight.position.set(-2.0, 1.5, 1.0);
    this.scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0xff9cce, 0.55);
    rimLight.position.set(-1.0, 2.0, -2.0);
    this.scene.add(rimLight);

    this.gltfLoader.register((parser) => new VRMLoaderPlugin(parser));
    this.gltfLoader.register((parser) => new VRMAnimationLoaderPlugin(parser));

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('focus', this.handleWindowFocus);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('mousemove', this.handleMouseMove);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.loop(0);
  }

  private getBondTierKey(): 'low' | 'mid' | 'high' {
    if (this.bondLevel >= 5) return 'high';
    if (this.bondLevel >= 3) return 'mid';
    return 'low';
  }

  private setHeadpatCursor(mode: 'none' | 'hover' | 'pat' | 'grab'): void {
    if (mode === this.headpatCursorMode) return;
    this.headpatCursorMode = mode;
    this.onHeadpatCursorChange?.(mode);
  }

  private pickPatReactionMode(): 'cozy' | 'reject' | 'flustered' | 'calm_down' {
    if (this.activeExpression === 'angry') {
      this.angryPatAttempts++;
      const r = Math.random();
      const rejectChance = this.bondLevel <= 2 ? 0.65 : this.bondLevel <= 4 ? 0.35 : 0.15;
      const calmChance = this.angryPatAttempts >= 2 ? 0.45 : this.bondLevel >= 4 ? 0.3 : 0.12;
      if (r < rejectChance && this.angryPatAttempts < 3) return 'reject';
      if (r < rejectChance + calmChance) return 'calm_down';
      return 'flustered';
    }
    if (this.activeExpression === 'sad') {
      return 'calm_down';
    }
    this.angryPatAttempts = 0;
    const flusteredChance = this.bondLevel <= 3 ? 0.35 : 0.2;
    return Math.random() < flusteredChance ? 'flustered' : 'cozy';
  }

  private triggerMoodAwarePatReaction(): void {
    this.patReactionMode = this.pickPatReactionMode();
    this.patEyeCloseRem = 0;
    this.patEyeNextCheck = 0.6 + Math.random() * 0.8;

    if (this.patReactionMode === 'reject') {
      this.forceBlushTimer = 0;
      this.expressionTimer = 3.6;
      const line = this.angryRejectBag.next();
      if (line) this.emitReaction(line, 'angry', 2200);
      return;
    }
    if (this.patReactionMode === 'calm_down') {
      const wasSad = this.activeExpression === 'sad';
      this.angryPatAttempts = 0;
      this.forceBlushTimer = 2.8;
      this.setFaceExpression('relaxed');
      this.expressionTimer = 4.2;
      const line = wasSad ? this.sadCalmBag.next() : this.angryCalmBag.next();
      if (line) this.emitReaction(line, 'relaxed', 2600);
      this.onHeadpatXp?.();
      return;
    }
    if (this.patReactionMode === 'flustered') {
      this.forceBlushTimer = 3.0;
      const expr: ExpressionName = this.activeExpression === 'angry' ? 'angry' : 'surprised';
      const line =
        this.activeExpression === 'angry'
          ? this.angryFlusteredBag.next()
          : this.flusteredPatBag.next();
      if (line) this.emitReaction(line, expr, 2600);
      this.onHeadpatXp?.();
      return;
    }
    // Cozy
    this.forceBlushTimer = 2.6;
    const line = this.headpatBags[this.getBondTierKey()].next();
    if (line) this.emitReaction(line, 'relaxed', 2800);
    this.onHeadpatXp?.();
  }

  private handleWindowFocus = (): void => {
    this.windowFocused = true;
    this.lastInteractionAt = performance.now();
  };

  private handleWindowBlur = (): void => {
    this.windowFocused = false;
    this.headpatHover = false;
    this.patBoutActive = false;
    this.doubleClickLiftArmed = false;
    this.setHeadpatCursor('none');
  };

  private handleMouseMove = (e: MouseEvent): void => {
    const rect = this.canvasRect;
    const moveDist = Math.hypot(e.clientX - this.pointerPx.x, e.clientY - this.pointerPx.y);
    this.pointerPx = { x: e.clientX, y: e.clientY };
    this.pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    if (moveDist > 1.5) {
      const now = performance.now();
      this.lastCursorMoveAt = now;
      this.lastInteractionAt = now;
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private emitReaction(text: string, expr: ExpressionName, cooldownMs = 2200): void {
    const now = performance.now();
    if (now - this.lastReactionAt < cooldownMs) return;
    this.lastReactionAt = now;
    this.activeExpression = expr;
    this.expressionTimer = 3.2;
    this.onPetReaction?.(text, expr);
  }

  private syncSizeIfNeeded(): void {
    const rect = this.container.getBoundingClientRect();
    this.canvasRect = {
      left: rect.left,
      top: rect.top,
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
    };
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (w === this.lastW && h === this.lastH) return;
    this.lastW = w;
    this.lastH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.recomputeFloorForMode();
  }

  private handleResize = (): void => {
    this.syncSizeIfNeeded();
  };

  setOverlayMode(enabled: boolean): void {
    this.overlayMode = enabled;
    if (enabled) {
      this.headpatHover = false;
      this.patBoutActive = false;
      this.doubleClickLiftArmed = false;
      this.setHeadpatCursor('none');
      // Kamera lebih lebar agar Aira bisa digeser/berjalan bebas di seluruh desktop
      this.camera.position.set(0, 1.05, 4.1);
      this.controls.target.set(0, 0.9, 0);
      this.controls.enableRotate = false;
      this.controls.enablePan = false;
      this.controls.update();
      this.refreshDesktopWindowsIfNeeded();
    } else {
      this.controls.enableRotate = true;
      this.controls.enablePan = true;
      this.floorOverrideY = null;
      this.perchedWindowHwnd = null;
      this.perchedSide = null;
      this.isSitting = false;
      this.onSitStateChange?.(false);
      this.brukkTimer = 0;
      this.getUpTimer = 0;
      this.brukkUsedClip = false;
      this.getUpUsedClip = false;
      this.petState = 'idle';
      this.modelPos.set(0, 0, 0);
      this.vrmRoot.position.set(0, 0, 0);
      this.vrmRoot.scale.set(1, 1, 1);
      this.setCameraPreset('half');
      this.playNextIdle();
    }
    this.recomputeFloorForMode();
  }

  private getSafeHorizontalHalfWidth(): number {
    const dist = Math.max(0.5, this.camera.position.z - this.modelPos.z);
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const visH = 2 * Math.tan(vFov / 2) * dist;
    const visW = visH * (this.camera.aspect || 1);
    return Math.max(0.35, visW / 2 - 0.52);
  }

  private recomputeFloorForMode(): void {
    if (!this.overlayMode) {
      this.floorY = 0;
      return;
    }
    // Hitung koordinat Y world tepat di dasar layar (di atas Taskbar Windows)
    const dist = this.camera.position.z - this.modelPos.z;
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const visH = 2 * Math.tan(vFov / 2) * dist;
    const bottomWorldY = this.camera.position.y - visH / 2;
    this.floorY = this.floorOverrideY !== null ? this.floorOverrideY : bottomWorldY + 0.02;
    const maxX = this.getSafeHorizontalHalfWidth();
    this.modelPos.x = THREE.MathUtils.clamp(this.modelPos.x, -maxX, maxX);
    if (this.petState !== 'lifted' && this.petState !== 'falling' && this.petState !== 'clinging') {
      this.modelPos.y = this.floorY;
    }
    this.vrmRoot.position.copy(this.modelPos);
  }

  private screenYToWorldY(screenY: number): number {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ny = -((screenY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0, ny), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -this.modelPos.z);
    const hit = new THREE.Vector3();
    ray.ray.intersectPlane(plane, hit);
    return hit.y;
  }

  private screenXToWorldX(screenX: number): number {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((screenX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, 0), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -this.modelPos.z);
    const hit = new THREE.Vector3();
    ray.ray.intersectPlane(plane, hit);
    return hit.x;
  }

  private refreshDesktopWindowsIfNeeded(): void {
    if (!this.overlayMode || !window.airaAPI?.getDesktopWindows) return;
    const now = performance.now();
    if (now - this.lastWinFetchAt < 500) return;
    this.lastWinFetchAt = now;
    void window.airaAPI.getDesktopWindows().then((wins) => {
      this.cachedWinRects = wins ?? [];
    });
  }

  setCameraPreset(preset: 'half' | 'full' | 'closeup' | 'game'): void {
    if (this.overlayMode) return;
    if (preset === 'closeup') {
      this.camera.position.set(0, 1.32, 0.96);
      this.controls.target.set(0, 1.24, 0);
    } else if (preset === 'game') {
      // Geser kamera sedikit ke kanan supaya Aira tampil rapi di sisi kiri sementara papan game di kanan!
      this.camera.position.set(0.48, 1.18, 2.08);
      this.controls.target.set(0.48, 1.04, 0);
    } else if (preset === 'half') {
      this.camera.position.set(0, 1.24, 1.52);
      this.controls.target.set(0, 1.08, 0);
    } else {
      this.camera.position.set(0, 0.92, 3.05);
      this.controls.target.set(0, 0.85, 0);
    }
    this.controls.update();
  }

  setDanceMode(enabled: boolean): void {
    this.danceMode = enabled;
    if (enabled) {
      for (const k of ['happy-idle-6', 'tepuktangan', 'laughing-1']) this.ensureClipLoaded(k);
      const chosen = ['happy-idle-6', 'tepuktangan', 'laughing-1'].find((k) => Boolean(this.clips[k]));
      if (chosen) this.playClip(chosen, false);
      this.setFaceExpression('happy');
    } else {
      this.setFaceExpression('neutral');
      this.playNextIdle();
    }
  }

  resetPosition(): void {
    this.floorOverrideY = null;
    this.perchedWindowHwnd = null;
    this.perchedSide = null;
    this.isSitting = false;
    this.onSitStateChange?.(false);
    this.petState = 'idle';
    this.recomputeFloorForMode();
    this.modelPos.set(0, this.floorY, 0);
    this.vrmRoot.position.copy(this.modelPos);
    this.vrmRoot.rotation.set(0, 0, 0);
    this.customYaw = 0;
    this.swayAngleZ = 0;
    this.swayAngleX = 0;
    this.swayVelZ = 0;
    this.swayVelX = 0;
    if (!this.overlayMode) this.setCameraPreset('half');
    else this.playNextIdle();
  }

  setQualityTier(tier: QualityTier): void {
    this.qualityTier = tier;
    const dpr = window.devicePixelRatio || 1;
    if (tier === 'low') this.renderer.setPixelRatio(Math.min(dpr, 1.0));
    else if (tier === 'balanced') this.renderer.setPixelRatio(Math.min(dpr, 1.25));
    else this.renderer.setPixelRatio(Math.min(dpr, 1.75));
  }

  /**
   * Auto-downscale tekstur VRM > maxDim (default 1024px) via offscreen canvas.
   * Aman untuk wajah/mata/bulu mata aira.vrm karena semuanya sudah ≤ 1024px —
   * hanya tekstur 2K badan/sweater yang diperkecil (~70 MB VRAM hemat!).
   */
  private optimizeVrmTextures(vrm: VRM, maxDim: number): void {
    if (maxDim <= 0 || this.qualityTier === 'high') return;
    const visited = new Set<THREE.Texture>();
    const downscale = (tex: THREE.Texture | null | undefined) => {
      if (!tex || visited.has(tex)) return;
      visited.add(tex);
      const img = tex.image as (HTMLImageElement | HTMLCanvasElement | ImageBitmap) | undefined;
      if (!img || !('width' in img) || !('height' in img)) return;
      const w = img.width;
      const h = img.height;
      if (!w || !h || Math.max(w, h) <= maxDim) return;
      try {
        const scale = maxDim / Math.max(w, h);
        const tw = Math.max(1, Math.round(w * scale));
        const th = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img as CanvasImageSource, 0, 0, tw, th);
        tex.image = canvas;
        tex.needsUpdate = true;
      } catch {
        /* biarkan tekstur asli bila browser menolak drawImage */
      }
    };

    vrm.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const anyMat = m as unknown as Record<string, unknown>;
        downscale(anyMat.map as THREE.Texture | undefined);
        downscale(anyMat.shadeMultiplyTexture as THREE.Texture | undefined);
        downscale(anyMat.normalMap as THREE.Texture | undefined);
        downscale(anyMat.emissiveMap as THREE.Texture | undefined);
      }
    });
  }

  setOverlayImageUrls(urls: Record<string, string>): void {
    this.overlayUrls = urls;
    if (this.vrm) void this.initMangaOverlays();
  }

  private async initMangaOverlays(): Promise<void> {
    if (!this.vrm) return;
    const head = this.vrm.humanoid?.getNormalizedBoneNode('head');
    if (!head) return;

    for (const entry of this.overlayMeshes.values()) {
      entry.mesh.parent?.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      (entry.mesh.material as THREE.Material).dispose();
    }
    this.overlayMeshes.clear();

    const loader = new THREE.TextureLoader();
    for (const [key, cfg] of Object.entries(OVERLAY_CFG)) {
      const url = this.overlayUrls[key];
      if (!url) continue;
      try {
        const tex = await loader.loadAsync(url);
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          depthTest: false,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
        mesh.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
        mesh.scale.set(cfg.scale[0], cfg.scale[1], 1);
        mesh.renderOrder = 9999;
        mesh.visible = false;
        head.add(mesh);
        this.overlayMeshes.set(key, { mesh, maxOpacity: cfg.maxOpacity, cur: 0, target: 0 });
      } catch {
        /* abaikan bila gambar overlay tidak tersedia */
      }
    }
  }

  private screenToWorldOnModelPlane(clientX: number, clientY: number): THREE.Vector3 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -this.modelPos.z);
    const hit = new THREE.Vector3();
    ray.ray.intersectPlane(plane, hit);
    return hit;
  }

  private isPointOverHeadEllipse(clientX: number, clientY: number): boolean {
    const b = this.cachedBounds;
    if (!b) return false;
    const rect = this.canvasRect;
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    const height = Math.max(80, b.bottom - b.top);
    const cx = b.headX;
    const cy = b.headY - height * 0.025;
    const rx = Math.max(30, height * 0.145);
    const ry = Math.max(28, height * 0.135);
    const dx = (lx - cx) / rx;
    const dy = (ly - cy) / ry;
    return dx * dx + dy * dy <= 1.0;
  }

  private isPointInsideAira(clientX: number, clientY: number): 'none' | 'head' | 'body' {
    const b = this.cachedBounds;
    if (!b) return 'none';
    if (this.isPointOverHeadEllipse(clientX, clientY)) return 'head';
    const rect = this.canvasRect;
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    if (lx < b.left || lx > b.right || ly < b.top || ly > b.bottom) return 'none';
    const height = b.bottom - b.top;
    if (ly <= b.top + height * 0.28) return 'head';
    return 'body';
  }

  private getPitchSign(): number {
    return this.vrm?.meta?.metaVersion === '1' ? -1 : 1;
  }

  private getCursorOffsetRelativeToHead(): { x: number; y: number } {
    const b = this.cachedBounds;
    if (!b) return { x: this.pointerNdc.x, y: this.pointerNdc.y };
    const rect = this.canvasRect;
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const lx = this.pointerPx.x - rect.left;
    const ly = this.pointerPx.y - rect.top;
    return {
      x: THREE.MathUtils.clamp((lx - b.headX) / (w * 0.42), -1, 1),
      y: THREE.MathUtils.clamp((b.headY - ly) / (h * 0.42), -1, 1),
    };
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.lastInteractionAt = performance.now();
    if (!this.interactiveEnabled || !this.vrm) return;

    const zone = this.isPointInsideAira(e.clientX, e.clientY);
    if (zone === 'none') return;

    // Bersihkan state jatuh/bangun jika langsung diangkat ulang user
    if (this.petState === 'brukk_impact' || this.petState === 'getting_up') {
      this.brukkTimer = 0;
      this.getUpTimer = 0;
      this.brukkUsedClip = false;
      this.getUpUsedClip = false;
      this.vrmRoot.scale.set(1, 1, 1);
    }

    // Shift + Klik kanan -> putar badan Aira
    // Klik kanan + geser -> pindah bebas SEKALIGUS memindahkan tanah/floorY!
    if (e.button === 2) {
      if (e.shiftKey) {
        this.rightRotating = true;
        this.lastRotateX = e.clientX;
        this.controls.enabled = false;
        return;
      }
      this.rightMovingFloor = true;
      this.perchedWindowHwnd = null;
      this.perchedSide = null;
      this.pointerDown = true;
      this.dragMode = 'drag';
      this.wasSittingBeforeDrag = this.isSitting;
      this.downPx = { x: e.clientX, y: e.clientY };
      this.lastDragPx = { x: e.clientX, y: e.clientY };
      const worldPt = this.screenToWorldOnModelPlane(e.clientX, e.clientY);
      this.grabOffsetWorld.set(this.modelPos.x - worldPt.x, this.modelPos.y - worldPt.y, 0);
      this.controls.enabled = false;
      this.setHeadpatCursor('grab');
      return;
    }

    if (e.button !== 0) return;

    // Deteksi klik 2× lalu tahan & geser untuk ANGKAT dari mana saja (termasuk kepala!)
    const now = performance.now();
    this.doubleClickLiftArmed = now - this.lastAiraDownAt <= 450;
    this.lastAiraDownAt = now;

    this.rightMovingFloor = false;
    this.perchedWindowHwnd = null;
    this.perchedSide = null;
    this.pointerDown = true;
    this.dragMode = 'pending';
    this.wasSittingBeforeDrag = this.isSitting;
    this.downPx = { x: e.clientX, y: e.clientY };
    this.lastDragPx = { x: e.clientX, y: e.clientY };

    const worldPt = this.screenToWorldOnModelPlane(e.clientX, e.clientY);
    this.grabOffsetWorld.set(this.modelPos.x - worldPt.x, this.modelPos.y - worldPt.y, 0);
    this.controls.enabled = false;
    if (this.doubleClickLiftArmed) {
      this.setHeadpatCursor('grab');
    }
    if (this.overlayMode) this.refreshDesktopWindowsIfNeeded();
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const rect = this.canvasRect;
    const moveDist = Math.hypot(e.clientX - this.pointerPx.x, e.clientY - this.pointerPx.y);
    this.pointerPx = { x: e.clientX, y: e.clientY };
    this.pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    if (moveDist > 2.5) {
      const now = performance.now();
      this.lastCursorMoveAt = now;
      this.lastInteractionAt = now;
    }

    // Putar badan Aira saat klik kanan ditekan
    if (this.rightRotating) {
      const dx = e.clientX - this.lastRotateX;
      this.lastRotateX = e.clientX;
      this.customYaw += dx * 0.012;
      this.vrmRoot.rotation.y = this.customYaw;
      return;
    }

    // ── Headpat System (MURNI HOVER tanpa klik — tidak bentrok dengan Angkat!) ──
    if (!this.pointerDown && !this.rightRotating && this.interactiveEnabled && this.vrm && this.petState !== 'lifted') {
      const overHead = !this.overlayMode
        ? this.isPointOverHeadEllipse(e.clientX, e.clientY)
        : this.isPointInsideAira(e.clientX, e.clientY) === 'head';

      if (overHead) {
        this.headpatHover = true;
        const absMx = Math.abs(e.movementX);
        const activelyRubbing = absMx > 1.0 && absMx < 60;
        if (!this.overlayMode) {
          this.setHeadpatCursor(activelyRubbing ? 'pat' : 'hover');
        }
        if (activelyRubbing) {
          const startingBout = !this.patBoutActive || this.headpatCooldown <= 0;
          this.patBoutActive = true;
          this.headpatCooldown = 0.65;
          if (absMx > 0.8) {
            this.headpatStrokeDir = THREE.MathUtils.lerp(
              this.headpatStrokeDir,
              Math.sign(e.movementX),
              0.45
            );
            this.headpatAccum += absMx;
          }
          if (startingBout || this.headpatAccum > 165) {
            this.headpatAccum = 0;
            this.triggerMoodAwarePatReaction();
          }
        }
      } else {
        this.headpatHover = false;
        this.patBoutActive = false;
        if (!this.overlayMode) this.setHeadpatCursor('none');
      }
    }

    if (!this.pointerDown) return;

    const totalDx = e.clientX - this.downPx.x;
    const totalDy = e.clientY - this.downPx.y;
    const stepDx = e.clientX - this.lastDragPx.x;
    const stepDy = e.clientY - this.lastDragPx.y;
    this.lastDragPx = { x: e.clientX, y: e.clientY };

    const dragThreshold = this.doubleClickLiftArmed ? 4 : 6;
    if (this.dragMode === 'pending' && Math.hypot(totalDx, totalDy) > dragThreshold) {
      this.dragMode = 'drag';
      this.setHeadpatCursor('grab');
    }

    if (this.dragMode === 'drag') {
      this.setHeadpatCursor('grab');
      if (this.overlayMode) this.refreshDesktopWindowsIfNeeded();
      const worldPt = this.screenToWorldOnModelPlane(e.clientX, e.clientY);
      const maxX = this.overlayMode ? this.getSafeHorizontalHalfWidth() : 1.6;
      const nextX = THREE.MathUtils.clamp(worldPt.x + this.grabOffsetWorld.x, -maxX, maxX);
      const minY = this.rightMovingFloor ? -1.4 : this.floorY;
      const nextY = THREE.MathUtils.clamp(worldPt.y + this.grabOffsetWorld.y, minY, 2.5);
      this.modelPos.x = nextX;
      this.modelPos.y = nextY;
      this.vrmRoot.position.copy(this.modelPos);

      // Klik kanan geser = tanah ikut pindah bersama Aira!
      if (this.rightMovingFloor) {
        this.floorOverrideY = nextY;
        this.floorY = nextY;
        this.petState = this.wasSittingBeforeDrag ? 'sitting' : 'sliding';
        return;
      }

      // Klik 2× lalu tahan & geser -> langsung angkat di mana saja (termasuk kepala!)
      const isAboveFloor = this.doubleClickLiftArmed || nextY > this.floorY + 0.12;
      if (isAboveFloor) {
        if (this.wasSittingBeforeDrag || this.isSitting || this.perchedWindowHwnd !== null) {
          this.releasePerchToStand(false);
          this.wasSittingBeforeDrag = false;
        }
        if (this.petState !== 'lifted') {
          this.petState = 'lifted';
          this.forceBlushTimer = 2.4;
          const liftLine = this.liftBags[this.getBondTierKey()].next();
          if (liftLine) this.emitReaction(liftLine, 'surprised', 2800);
        }
        // Ayunan bandul responsif namun tetap halus & natural
        this.swayVelZ += THREE.MathUtils.clamp(-stepDx * 0.06, -1.4, 1.4);
        this.swayVelX += THREE.MathUtils.clamp(stepDy * 0.03, -0.7, 0.7);

        const speed = Math.hypot(stepDx, stepDy);
        this.shakeIntensity = Math.min(1.0, this.shakeIntensity + speed * 0.018);
        if (speed > 45) {
          this.forceBlushTimer = 2.2;
          this.emitReaction(pick(SHAKE_LINES), 'surprised', 3200);
        }
      } else {
        // Geser ke samping saat duduk: kalau keluar dari lebar jendela, lepas kursi agar berdiri/turun
        if (this.perchedWindowHwnd !== null && this.perchedSide === 'top') {
          const w = this.cachedWinRects.find((win) => win.hwnd === this.perchedWindowHwnd);
          const b = this.cachedBounds;
          const seatX = b ? (b.left + b.right) / 2 : e.clientX;
          if (!w || seatX < w.left + 8 || seatX > w.right - 8) {
            this.releasePerchToStand(false);
            this.wasSittingBeforeDrag = false;
          }
        }
        // Geser mulus di lantai tanpa berjalan — pertahankan pose saat ini!
        this.petState = this.wasSittingBeforeDrag ? 'sitting' : 'sliding';
        this.modelPos.y = this.floorY;
        this.vrmRoot.position.y = this.floorY;
      }
    }
  };

  private handlePointerUp = (): void => {
    if (this.rightRotating) {
      this.rightRotating = false;
      this.controls.enabled = true;
      return;
    }
    if (!this.pointerDown) return;
    this.pointerDown = false;
    const wasDoubleLift = this.doubleClickLiftArmed;
    this.doubleClickLiftArmed = false;
    this.controls.enabled = true;

    if (!this.overlayMode) {
      this.setHeadpatCursor(this.headpatHover ? 'hover' : 'none');
    } else {
      this.setHeadpatCursor('none');
    }

    if (this.dragMode === 'pending') {
      // Klik singkat: tetap lembut, tidak menghalangi klik 2× angkat
      if (wasDoubleLift) return;
      const zone = this.isPointInsideAira(this.downPx.x, this.downPx.y);
      const now = performance.now();
      if (zone === 'head') {
        this.triggerMoodAwarePatReaction();
      } else {
        const isDoubleTap = now - this.lastBodyTapAt <= 420;
        this.lastBodyTapAt = now;
        this.forceBlushTimer = 2.4;

        if (!this.isSitting && this.petState !== 'lifted' && (isDoubleTap || now - this.lastPokeAnimAt >= 550)) {
          this.lastPokeAnimAt = now;
          this.playBodyTapReaction(isDoubleTap);
        }

        if (isDoubleTap) {
          const pitchSign = this.getPitchSign();
          const dir = Math.random() < 0.5 ? 1 : -1;
          this.headRollVel += dir * 2.4;
          this.headYawVel += dir * 1.8;
          this.headPitchVel -= 0.6 * pitchSign;
          this.emitReaction(pick(DOUBLE_TAP_LINES), 'angry', 1200);
        } else {
          const pitchSign = this.getPitchSign();
          const rel = this.getCursorOffsetRelativeToHead();
          this.headRollVel += (Math.random() < 0.5 ? 1 : -1) * 1.6;
          this.headPitchVel += 0.7 * pitchSign;
          this.headYawVel += rel.x * 1.1;
          const pokeLine = this.pokeBags[this.getBondTierKey()].next();
          if (pokeLine) this.emitReaction(pokeLine, 'surprised', 1800);
        }
      }
    } else if (this.dragMode === 'drag') {
      if (this.rightMovingFloor) {
        // Selesai pindah lantai manual — menetap di ketinggian baru!
        this.rightMovingFloor = false;
        this.floorOverrideY = this.modelPos.y;
        this.floorY = this.modelPos.y;
        this.petState = this.wasSittingBeforeDrag ? 'sitting' : 'idle';
        this.ensureAnimationAlive();
        this.emitReaction('Oke, aku pindah ke sini deh~', 'relaxed', 2200);
      } else if (
        this.overlayMode &&
        !(this.downPx.y - this.lastDragPx.y > 42 && this.petState === 'lifted') &&
        this.trySnapToWindowEdge()
      ) {
        // Berhasil bertengger duduk di tab atas jendela atau berpegangan di pinggir jendela!
      } else if (this.petState === 'lifted' && this.modelPos.y > this.floorY + 0.06) {
        // Jatuh gravitasi ke lantai / Taskbar (catat ketinggian awal jatuh!)
        this.dropStartY = this.modelPos.y;
        this.petState = 'falling';
        this.fallVelY = 0;
        this.shakeIntensity = 0.1;
        if (this.modelPos.y > this.floorY + 0.45) {
          this.emitReaction(pick(DROP_LINES), 'relaxed', 2800);
        }
      } else {
        // Ditaruh dekat lantai: diam tenang dengan postur terakhir (tanpa jalan)
        this.modelPos.y = this.floorY;
        this.vrmRoot.position.y = this.floorY;
        this.petState = this.wasSittingBeforeDrag ? 'sitting' : 'idle';
        this.ensureAnimationAlive();
      }
    }

    this.rightMovingFloor = false;
    this.dragMode = 'none';
  };

  private releasePerchToStand(startFall: boolean): void {
    this.perchedWindowHwnd = null;
    this.perchedSide = null;
    this.floorOverrideY = null;
    this.recomputeFloorForMode();
    if (this.isSitting) {
      this.isSitting = false;
      this.onSitStateChange?.(false);
    }
    if (startFall) {
      this.dropStartY = this.modelPos.y;
      this.petState = 'falling';
      this.fallVelY = 0;
      if (this.clips['sit-to-stand']) {
        this.playClip('sit-to-stand', true);
      } else {
        this.playNextIdle();
      }
    }
  }

  /**
   * Deteksi tepi atas / samping jendela aplikasi Windows (ala Kyndred):
   * - Dekat titlebar atas -> duduk manis di atas jendela (`stand-to-sit` -> `sitting-idle`).
   * - Dekat tepi kiri/kanan -> berpegangan/mengintip di samping jendela.
   */
  private trySnapToWindowEdge(): boolean {
    const b = this.cachedBounds;
    if (!b || this.cachedWinRects.length === 0) return false;
    const footX = (b.left + b.right) / 2;
    const footY = b.bottom;
    const midY = (b.top + b.bottom) / 2;

    for (const w of this.cachedWinRects) {
      // 1. Duduk di atas tab / titlebar jendela (turunkan -0.43 unit agar pinggul/paha duduk di tepi atas tab & kaki menjuntai)
      if (
        footX >= w.left + 14 &&
        footX <= w.right - 14 &&
        (Math.abs(footY - w.top) <= 68 || Math.abs(midY - w.top) <= 52)
      ) {
        this.perchedWindowHwnd = w.hwnd;
        this.perchedSide = 'top';
        const anchorY = this.screenYToWorldY(w.top + 8) - 0.43;
        this.floorOverrideY = anchorY;
        this.floorY = anchorY;
        this.modelPos.y = anchorY;
        this.vrmRoot.position.copy(this.modelPos);
        void this.setSitting(true);
        return true;
      }

      // 2. Berpegangan di tepi kiri/kanan jendela
      if (midY >= w.top + 20 && midY <= w.bottom - 20) {
        if (Math.abs(footX - w.left) <= 56) {
          this.perchedWindowHwnd = w.hwnd;
          this.perchedSide = 'left';
          this.modelPos.x = this.screenXToWorldX(w.left - 18);
          this.vrmRoot.position.copy(this.modelPos);
          this.isSitting = false;
          this.onSitStateChange?.(false);
          this.petState = 'clinging';
          this.emitReaction('Hup! Aku pegangan di sini ya~', 'happy', 2200);
          return true;
        }
        if (Math.abs(footX - w.right) <= 56) {
          this.perchedWindowHwnd = w.hwnd;
          this.perchedSide = 'right';
          this.modelPos.x = this.screenXToWorldX(w.right + 18);
          this.vrmRoot.position.copy(this.modelPos);
          this.isSitting = false;
          this.onSitStateChange?.(false);
          this.petState = 'clinging';
          this.emitReaction('Ehehe, aku ngintip dari pinggir sini!', 'relaxed', 2200);
          return true;
        }
      }
    }
    return false;
  }

  private playWalkClip(): void {
    if (this.clips['happy-walk']) this.playClip('happy-walk', false);
    else if (this.clips['walk-1']) this.playClip('walk-1', false);
  }

  private pickSitIdleClip(): string | null {
    for (const k of ['pose-sit-chair', 'sitting-idle', 'sitting-base', 'pose-sitting-2']) {
      if (this.clips[k]) return k;
    }
    return this.clips['pose-sitting-1'] ? 'pose-sitting-1' : null;
  }

  private pickFallImpactClip(): string | null {
    const candidates = [
      'hard-landing',
      'falling-down',
      'pose-sitting-1',
    ].filter((k) => Boolean(this.clips[k]));
    if (candidates.length === 0) return null;
    const nonRepeat = candidates.filter((k) => k !== this.lastFallClip);
    const pool = nonRepeat.length > 0 ? nonRepeat : candidates;
    const chosen = pool[Math.floor(Math.random() * pool.length)]!;
    this.lastFallClip = chosen;
    return chosen;
  }

  async setSitting(sit: boolean): Promise<void> {
    if (!this.vrm) return;
    this.isSitting = sit;
    this.onSitStateChange?.(sit);

    if (sit) {
      this.petState = 'sitting';
      this.emitReaction(pick(SIT_LINES), 'relaxed', 2000);
      for (const k of ['stand-to-sit', 'pose-sit-chair', 'sitting-idle', 'sitting-base', 'pose-sitting-2']) {
        this.ensureClipLoaded(k);
      }
      if (this.clips['stand-to-sit']) {
        this.playClip('stand-to-sit', true);
        setTimeout(() => {
          if (this.isSitting && this.petState === 'sitting') {
            const sitIdle = this.pickSitIdleClip();
            if (sitIdle) this.playClip(sitIdle, false);
          }
        }, 1250);
      } else {
        const sitIdle = this.pickSitIdleClip();
        if (sitIdle) this.playClip(sitIdle, false);
      }
    } else {
      this.petState = 'idle';
      if (this.clips['sit-to-stand']) {
        this.playClip('sit-to-stand', true);
        setTimeout(() => {
          if (!this.isSitting && this.petState === 'idle') this.playNextIdle();
        }, 1100);
      } else {
        this.playNextIdle();
      }
    }
  }

  /**
   * Memuat VRM dengan load-generation mutex (anti 2 tubuh!) dan menyembunyikan
   * model sampai klip stand-idle-1 selesai dimuat (zero T-Pose!).
   */
  async loadVrm(url: string, vrmaUrls?: Record<string, string>): Promise<void> {
    if (!url) return;
    const gen = ++this.loadGeneration;
    this.vrmaLoadQueueToken++;

    // Bersihkan seluruh model lama segera
    this.clearCurrentVrm();

    const gltf = await this.gltfLoader.loadAsync(url);
    if (gen !== this.loadGeneration) {
      const stale = gltf.userData.vrm as VRM | undefined;
      if (stale) VRMUtils.deepDispose(stale.scene);
      return;
    }

    const vrm = gltf.userData.vrm as VRM | undefined;
    if (!vrm) throw new Error('Model VRM tidak valid.');

    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(vrm);
    this.optimizeVrmTextures(vrm, 1024);
    vrm.scene.visible = false; // Tahan visibilitas hingga pose idle pertama siap!

    this.vrm = vrm;
    if (vrm.lookAt) {
      vrm.lookAt.target = this.lookAtTarget;
    }
    this.vrmRoot.add(vrm.scene);
    this.mixer = new THREE.AnimationMixer(vrm.scene);
    this.mixer.addEventListener('loop', (ev: { action: THREE.AnimationAction }) => {
      if (ev.action !== this.currentAction) return;
      if (this.petState !== 'idle' || this.isSitting) return;
      if (this.inCtxMode && this.ctxBag) {
        const next = this.ctxBag.next();
        if (next && this.clips[next]) {
          this.playClip(next, false);
          return;
        }
      }
      this.playNextIdle();
    });
    this.mixer.addEventListener('finished', (ev: { action: THREE.AnimationAction }) => {
      if (ev.action !== this.currentAction) return;
      if (this.isSitting) {
        const sitIdle = this.pickSitIdleClip();
        if (sitIdle) this.playClip(sitIdle, false);
        return;
      }
      if (this.petState === 'idle') {
        this.startContextualIdle(this.lastActionName);
      }
    });

    // Muat overlay ekspresi manga
    void this.initMangaOverlays();

    // Muat stand-idle-1 lebih dulu agar langsung tampil tanpa T-pose, sisanya lazy-load!
    if (vrmaUrls) {
      this.vrmaUrlsMap = { ...vrmaUrls };
      const firstKey = vrmaUrls['stand-idle-1']
        ? 'stand-idle-1'
        : vrmaUrls['stand_breath-idle-4']
          ? 'stand_breath-idle-4'
          : Object.keys(vrmaUrls)[0];

      if (firstKey && vrmaUrls[firstKey]) {
        await this.loadSingleVrma(firstKey, vrmaUrls[firstKey], gen);
        if (gen !== this.loadGeneration) return;
        this.playClip(firstKey, false);
        this.mixer?.update(0.016);
      }

      vrm.scene.visible = true;
      this.recomputeFloorForMode();

      // Hanya preload 8 klip inti secara perlahan satu per satu (hemat CPU & RAM!)
      const token = this.vrmaLoadQueueToken;
      const coreKeys = [
        'stand-idle-2',
        'stand_breath-idle-4',
        'malu-1',
        'angry-2',
        'laughing-1',
        'pose-sit-chair',
        'sitting-idle',
        'stand-to-sit',
        'sit-to-stand',
        'hard-landing',
        'falling-down',
        'pose-sitting-1',
        'happy-walk',
      ].filter((k) => k !== firstKey && Boolean(vrmaUrls[k]));
      void this.loadCoreVrmasGently(coreKeys, gen, token);
    } else {
      this.vrmaUrlsMap = {};
      vrm.scene.visible = true;
    }
  }

  private clearCurrentVrm(): void {
    this.savedBonePool.clear();
    this.usedSavedBones.length = 0;
    this.overlayMeshes.clear();
    this.loadingClipKeys.clear();
    this.lastEmittedBounds = null;
    if (this.oneShotFallbackTimer) {
      clearTimeout(this.oneShotFallbackTimer);
      this.oneShotFallbackTimer = null;
    }
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.currentAction = null;
    this.currentClipKey = null;
    this.currentActionLoopOnce = false;
    this.clips = {};
    if (this.vrm) {
      this.vrmRoot.remove(this.vrm.scene);
      VRMUtils.deepDispose(this.vrm.scene);
      this.vrm = null;
    }
    while (this.vrmRoot.children.length > 0) {
      this.vrmRoot.remove(this.vrmRoot.children[0]);
    }
  }

  private async loadSingleVrma(key: string, url: string, gen: number): Promise<void> {
    if (this.clips[key] || this.loadingClipKeys.has(key)) return;
    this.loadingClipKeys.add(key);
    try {
      const gltf = await this.gltfLoader.loadAsync(url);
      if (gen !== this.loadGeneration || !this.vrm) return;
      const vrmAnims = gltf.userData.vrmAnimations as VRMAnimation[] | undefined;
      if (vrmAnims?.[0]) {
        const clip = createVRMAnimationClip(vrmAnims[0], this.vrm);
        stripHorizontalRootMotion(clip, /walk|run/i.test(key));
        this.clips[key] = clip;
      }
    } catch {
      /* lewati klip tidak kompatibel */
    } finally {
      this.loadingClipKeys.delete(key);
    }
  }

  private ensureClipLoaded(key: string): void {
    const url = this.vrmaUrlsMap[key];
    if (!url || this.clips[key] || this.loadingClipKeys.has(key)) return;
    void this.loadSingleVrma(key, url, this.loadGeneration);
  }

  private async loadCoreVrmasGently(
    keys: string[],
    gen: number,
    token: number
  ): Promise<void> {
    for (const k of keys) {
      if (gen !== this.loadGeneration || token !== this.vrmaLoadQueueToken) return;
      const url = this.vrmaUrlsMap[k];
      if (!url) continue;
      await this.loadSingleVrma(k, url, gen);
      await new Promise((r) => setTimeout(r, 160));
    }
  }

  private scheduleOneShotFallback(action: THREE.AnimationAction, durationSec: number): void {
    if (this.oneShotFallbackTimer) {
      clearTimeout(this.oneShotFallbackTimer);
      this.oneShotFallbackTimer = null;
    }
    const ms = Math.max(900, Math.round(durationSec * 1000) + 180);
    this.oneShotFallbackTimer = setTimeout(() => {
      this.oneShotFallbackTimer = null;
      if (this.currentAction !== action || !this.currentActionLoopOnce) return;
      if (this.isSitting) {
        const sitIdle = this.pickSitIdleClip();
        if (sitIdle) this.playClip(sitIdle, false);
        return;
      }
      if (this.petState === 'idle') {
        this.startContextualIdle(this.lastActionName);
      }
    }, ms);
  }

  private ensureAnimationAlive(): void {
    if (!this.currentAction || !this.currentActionLoopOnce || this.petState !== 'idle' || this.isSitting) return;
    const dur = this.currentAction.getClip().duration;
    if (dur > 0 && this.currentAction.time >= dur - 0.02) {
      this.startContextualIdle(this.lastActionName);
    }
  }

  /**
   * Memainkan klip VRM dengan jaminan total weight selalu 1.0 (bebas T-pose & bebas beku).
   */
  private playClip(key: string, loopOnce = false): boolean {
    if (!this.mixer || !this.clips[key]) return false;
    if (this.oneShotFallbackTimer) {
      clearTimeout(this.oneShotFallbackTimer);
      this.oneShotFallbackTimer = null;
    }

    const clip = this.clips[key];

    // Kasus klip sama dengan yang sedang aktif
    if (this.currentClipKey === key && this.currentAction) {
      if (!loopOnce) {
        this.currentAction.stopFading();
        this.currentAction.setLoop(THREE.LoopRepeat, Infinity);
        this.currentAction.clampWhenFinished = false;
        this.currentAction.paused = false;
        this.currentAction.enabled = true;
        this.currentAction.setEffectiveTimeScale(1);
        this.currentAction.setEffectiveWeight(1);
        this.currentAction.play();
        this.currentActionLoopOnce = false;
        return true;
      }

      // Re-trigger one-shot klip yang sama: jangan fadeIn dari weight 0 (penyebab T-pose!)
      if (clip.duration > 0 && this.currentAction.time < clip.duration * 0.65) {
        this.currentAction.stopFading();
        this.currentAction.enabled = true;
        this.currentAction.paused = false;
        this.currentAction.setEffectiveWeight(1);
        this.scheduleOneShotFallback(this.currentAction, Math.max(0.25, clip.duration - this.currentAction.time));
        return true;
      }
      this.currentAction.stopFading();
      this.currentAction.stopWarping();
      this.currentAction.reset();
      this.currentAction.enabled = true;
      this.currentAction.paused = false;
      this.currentAction.setEffectiveTimeScale(1);
      this.currentAction.setEffectiveWeight(1);
      this.currentAction.setLoop(THREE.LoopOnce, 1);
      this.currentAction.clampWhenFinished = true;
      this.currentAction.play();
      this.currentActionLoopOnce = true;
      this.scheduleOneShotFallback(this.currentAction, clip.duration);
      return true;
    }

    const nextAction = this.mixer.clipAction(clip);

    // Hentikan semua aksi lama ke-3 dst agar tidak ada fadeOut basi yang mematikan tulang
    for (const [k, c] of Object.entries(this.clips)) {
      if (k === key || k === this.currentClipKey) continue;
      const stale = this.mixer.existingAction(c);
      if (stale) {
        stale.stopFading();
        stale.stop();
      }
    }

    nextAction.stopFading();
    nextAction.stopWarping();
    nextAction.reset();
    nextAction.enabled = true;
    nextAction.paused = false;
    nextAction.setEffectiveTimeScale(1);
    nextAction.setEffectiveWeight(1);
    nextAction.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity);
    nextAction.clampWhenFinished = loopOnce;

    if (this.currentAction && this.currentAction !== nextAction) {
      this.currentAction.stopFading();
      this.currentAction.enabled = true;
      this.currentAction.setEffectiveWeight(1);
      nextAction.play();
      this.currentAction.crossFadeTo(nextAction, 0.28, false);
    } else {
      nextAction.play();
    }

    this.currentAction = nextAction;
    this.currentClipKey = key;
    this.currentActionLoopOnce = loopOnce;

    if (loopOnce) {
      this.scheduleOneShotFallback(nextAction, clip.duration);
    }
    return true;
  }

  private startContextualIdle(actionName: string): void {
    const rawPool = IDLE_MATRIX[actionName] ?? IDLE_MATRIX.diam;
    for (const k of rawPool) this.ensureClipLoaded(k);
    const list = rawPool.filter((k) => Boolean(this.clips[k]));
    if (list.length === 0) {
      this.playNextIdle();
      return;
    }
    this.inCtxMode = true;
    this.inDefaultMode = false;
    this.ctxBag = new ShuffleBag(list);
    const chosen = this.ctxBag.next();
    if (chosen) this.playClip(chosen, false);
    if (this.idleTimeout) clearTimeout(this.idleTimeout);
    this.idleTimeout = setTimeout(() => {
      if (this.petState === 'idle' && !this.isSitting) {
        this.inCtxMode = false;
        this.inDefaultMode = true;
        this.playNextIdle();
      }
    }, IDLE_TIMEOUT_MS);
  }

  playNextIdle(): void {
    if (this.isSitting) {
      const sitKey = this.pickSitIdleClip();
      if (sitKey) {
        this.playClip(sitKey, false);
        return;
      }
    }
    this.inCtxMode = false;
    this.inDefaultMode = true;
    const elapsedStretchSec = (Date.now() - this.lastArmStretchAt) / 1000;
    const rawCyclePool = buildDefaultIdlePool(this.idleCycle++, elapsedStretchSec);
    for (const k of rawCyclePool) this.ensureClipLoaded(k);
    const cyclePool = rawCyclePool.filter((k) => Boolean(this.clips[k]));
    const pool = cyclePool.length > 0 ? cyclePool : Object.keys(this.clips).filter((k) => k === FALLBACK_IDLE);
    if (pool.length === 0) return;

    this.idleBag.setPool(pool);
    const chosen = this.idleBag.next();
    const key = chosen && this.clips[chosen] ? chosen : pool[0];
    if (key === 'arm-streching-idle') {
      this.lastArmStretchAt = Date.now();
    }
    this.playClip(key, false);
  }

  private playBodyTapReaction(isDoubleTap: boolean): void {
    const preferred = isDoubleTap
      ? ['angry-2', 'malu-1', 'laughing-1', 'hands-forward']
      : ['malu-1', 'hands-forward', 'head-nod-yes', 'laughing-1', 'angry-2'];
    for (const k of preferred) this.ensureClipLoaded(k);
    const loaded = preferred.filter((k) => Boolean(this.clips[k]));
    if (loaded.length === 0) {
      this.playActionPool('tsundere_malu', true);
      return;
    }
    const distinct = loaded.filter((k) => k !== this.currentClipKey);
    const chosen = pick(distinct.length > 0 ? distinct : loaded);
    this.lastActionName = isDoubleTap ? 'marah' : 'tsundere_malu';
    this.playClip(chosen, true);
  }

  private playActionPool(action: string, loopOnce: boolean): void {
    const pool = ACTION_MATRIX[action] ?? ACTION_MATRIX.ngobrol;
    for (const k of pool) {
      if (!this.clips[k]) this.ensureClipLoaded(k);
    }
    const candidates = pool.filter((k) => Boolean(this.clips[k]));
    if (candidates.length === 0) return;
    const distinct = candidates.filter((k) => k !== this.currentClipKey);
    const key = pick(distinct.length > 0 ? distinct : candidates);
    const forceOnce = loopOnce || ONE_SHOT_EXCEPTIONS.has(key) || PLAY_TO_COMPLETION.has(key);
    this.lastActionName = action;
    if (key === 'arm-streching-idle') this.lastArmStretchAt = Date.now();
    this.playClip(key, forceOnce);
  }

  setEmotionAndAction(expression: ExpressionName, action: string): void {
    this.setFaceExpression(expression);
    this.expressionTimer = 5.5;
    this.lastActionName = action || 'ngobrol';
    if (this.petState !== 'lifted' && this.petState !== 'clinging' && !this.isSitting) {
      this.inCtxMode = false;
      this.inDefaultMode = false;
      this.playActionPool(this.lastActionName, true);
      if (this.idleTimeout) clearTimeout(this.idleTimeout);
      this.idleTimeout = setTimeout(() => {
        if (this.petState === 'idle' && !this.isSitting) {
          this.startContextualIdle(this.lastActionName);
        }
      }, 11_000);
    }
  }

  private setFaceExpression(next: ExpressionName): void {
    const targetWeight = EXPRESSION_INTENSITY[next] ?? 0;
    if (next === this.activeExpression) {
      this.targetExprWeight = targetWeight;
      return;
    }
    this.prevExpr = this.activeExpression;
    this.prevExprWeight = this.exprWeight;
    this.activeExpression = next;
    this.targetExprWeight = targetWeight;
    this.exprWeight = 0;
  }

  /**
   * Terapkan offset Euler ke tulang relatif terhadap pose animasi frame ini.
   * Quaternion asli disimpan dulu dan dipulihkan sebelum mixer.update(dt)
   * pada frame berikutnya agar rotasi TIDAK pernah menumpuk antar-frame.
   */
  private applyBoneEulerOffset(
    bone: THREE.Object3D | null | undefined,
    rx: number,
    ry: number,
    rz: number
  ): void {
    if (!bone) return;
    let saved = this.savedBonePool.get(bone);
    if (!saved) {
      saved = bone.quaternion.clone();
      this.savedBonePool.set(bone, saved);
      this.usedSavedBones.push(bone);
    } else if (!this.usedSavedBones.includes(bone)) {
      saved.copy(bone.quaternion);
      this.usedSavedBones.push(bone);
    }
    this.tmpEuler.set(rx, ry, rz);
    this.tmpQuat.setFromEuler(this.tmpEuler);
    bone.quaternion.multiply(this.tmpQuat);
  }

  private updatePhysicsAndPetMotion(dt: number, elapsed: number): void {
    // 1. Decay shake intensity lebih cepat agar tenang saat tidak digoyang
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.8);

    // 2. Spring-Damper Pendulum halus saat diangkat / mendarat
    const k = 38.0;
    const damping = 7.8;
    const accelZ = -k * this.swayAngleZ - damping * this.swayVelZ;
    const accelX = -k * this.swayAngleX - damping * this.swayVelX;
    this.swayVelZ += accelZ * dt;
    this.swayAngleZ = THREE.MathUtils.clamp(this.swayAngleZ + this.swayVelZ * dt, -0.16, 0.16);
    this.swayVelX += accelX * dt;
    this.swayAngleX = THREE.MathUtils.clamp(this.swayAngleX + this.swayVelX * dt, -0.08, 0.08);

    // 3. Jatuh gravitasi & transisi "BRUKK!" bila jatuh dari ketinggian
    const pitchSign = this.getPitchSign();
    if (this.petState === 'falling') {
      this.fallVelY -= 13.5 * dt;
      this.modelPos.y += this.fallVelY * dt;
      if (this.modelPos.y <= this.floorY) {
        this.modelPos.y = this.floorY;
        const dropHeight = this.dropStartY - this.floorY;
        this.fallVelY = 0;
        if (dropHeight >= 0.42) {
          this.petState = 'brukk_impact';
          this.brukkTimer = this.brukkDuration;
          this.brukkDir = Math.random() < 0.5 ? 1 : -1;
          this.headPitchVel += 3.2 * pitchSign;
          this.headRollVel += this.brukkDir * 2.6;
          this.swayVelZ += this.brukkDir * 2.2;
          this.forceBlushTimer = 3.5;
          this.emitReaction(pick(BRUKK_LINES), 'angry', 500);
          const fallClip = this.pickFallImpactClip();
          this.brukkUsedClip = Boolean(fallClip && this.playClip(fallClip, false));
        } else {
          this.petState = 'landing';
          this.landingTimer = 0.18;
        }
      }
      this.vrmRoot.position.copy(this.modelPos);
    }

    // 4. Landing squash-bounce / BRUKK impact collapse / bangun sendiri
    let squashY = 1;
    let stretchXZ = 1;
    let impactShakeX = 0;
    let brukkPoseBlend = 0;

    if (this.petState === 'brukk_impact') {
      this.brukkTimer -= dt;
      const elapsedBrukk = this.brukkDuration - Math.max(0, this.brukkTimer);
      if (elapsedBrukk < 0.28) {
        const t = elapsedBrukk / 0.28;
        const bump = Math.sin(t * Math.PI);
        squashY = 1 - bump * 0.11;
        stretchXZ = 1 + bump * 0.08;
        impactShakeX = Math.sin(elapsedBrukk * 48) * (1 - t) * 0.045;
      }
      brukkPoseBlend = this.brukkUsedClip ? 0.25 : 1.0;
      if (this.brukkTimer <= 0) {
        this.petState = 'getting_up';
        this.getUpTimer = this.getUpDuration;
        this.getUpUsedClip = Boolean(this.clips['sit-to-stand'] && this.playClip('sit-to-stand', true));
      }
    } else if (this.petState === 'getting_up') {
      this.getUpTimer -= dt;
      const rem = Math.max(0, this.getUpTimer / this.getUpDuration);
      brukkPoseBlend = this.getUpUsedClip ? 0 : easeInOutSine(rem);
      if (this.getUpTimer <= 0) {
        this.petState = 'idle';
        this.isSitting = false;
        this.onSitStateChange?.(false);
        this.brukkUsedClip = false;
        this.getUpUsedClip = false;
        this.modelPos.y = this.floorY;
        this.vrmRoot.position.copy(this.modelPos);
        this.vrmRoot.scale.set(1, 1, 1);
        this.lastActionName = 'marah';
        this.startContextualIdle('marah');
      }
    } else if (this.petState === 'landing') {
      this.landingTimer -= dt;
      const p = Math.max(0, this.landingTimer / 0.18);
      const bounce = Math.sin(p * Math.PI);
      squashY = 1 - bounce * 0.025;
      stretchXZ = 1 + bounce * 0.015;
      if (this.landingTimer <= 0) {
        this.vrmRoot.scale.set(1, 1, 1);
        if (this.wasSittingBeforeDrag) {
          this.petState = 'sitting';
        } else {
          this.petState = 'idle';
          this.ensureAnimationAlive();
        }
      }
    }
    this.vrmRoot.scale.set(stretchXZ, squashY, stretchXZ);
    this.vrmRoot.position.set(this.modelPos.x + impactShakeX, this.modelPos.y, this.modelPos.z);

    // 5. Terapkan sudut pendulum halus ke root
    this.vrmRoot.rotation.z = this.swayAngleZ;
    this.vrmRoot.rotation.x = this.swayAngleX;

    // 5b. Pantau jendela yang ditumpangi Aira (duduk/berpegangan) — bila ditutup/minimize, keluar tab, atau ditimpa window lain, langsung berdiri & turun!
    if (this.overlayMode && this.perchedWindowHwnd !== null && performance.now() - this.lastPerchCheckAt > 350) {
      this.lastPerchCheckAt = performance.now();
      this.refreshDesktopWindowsIfNeeded();
      const targetIdx = this.cachedWinRects.findIndex((w) => w.hwnd === this.perchedWindowHwnd);
      const targetWin = targetIdx >= 0 ? this.cachedWinRects[targetIdx] : undefined;
      const b = this.cachedBounds;
      const seatX = b ? (b.left + b.right) / 2 : null;
      const outOfTabWidth =
        Boolean(targetWin && this.perchedSide === 'top' && seatX !== null) &&
        (seatX! < targetWin!.left + 8 || seatX! > targetWin!.right - 8);
      const coveredByFrontWindow =
        Boolean(targetWin && this.perchedSide === 'top' && seatX !== null) &&
        this.cachedWinRects.slice(0, targetIdx).some(
          (front) =>
            front.left <= seatX! &&
            seatX! <= front.right &&
            front.top <= targetWin!.top + 20 &&
            front.bottom >= targetWin!.top + 8,
        );

      if (!targetWin || outOfTabWidth || coveredByFrontWindow) {
        this.releasePerchToStand(true);
      } else if (this.perchedSide === 'top') {
        const nextY = this.screenYToWorldY(targetWin.top + 8) - 0.43;
        this.floorOverrideY = nextY;
        this.floorY = nextY;
        this.modelPos.y = nextY;
        this.vrmRoot.position.y = nextY;
      }
    }

    // 6. Desktop Wander santai saat mode Overlay (hanya jika diaktifkan user)
    const safeHalfW = this.getSafeHorizontalHalfWidth();
    if (this.overlayMode && this.petWanderEnabled && this.petState === 'idle' && !this.isSitting) {
      this.wanderTimer -= dt;
      if (this.wanderTimer <= 0) {
        this.wanderTimer = 38 + Math.random() * 28;
        const target = (Math.random() * 2 - 1) * safeHalfW * 0.85;
        this.wanderTargetX = THREE.MathUtils.clamp(target, -safeHalfW, safeHalfW);
        if (Math.abs(this.wanderTargetX - this.modelPos.x) > 0.35) {
          this.petState = 'wandering';
          this.playWalkClip();
        }
      }
    } else if (this.petState === 'wandering' && (!this.overlayMode || !this.petWanderEnabled || this.isSitting)) {
      this.petState = this.isSitting ? 'sitting' : 'idle';
      this.vrmRoot.rotation.y = this.customYaw;
      this.playNextIdle();
    }

    if (this.petState === 'wandering') {
      const clampedTarget = THREE.MathUtils.clamp(this.wanderTargetX, -safeHalfW, safeHalfW);
      const diff = clampedTarget - this.modelPos.x;
      const step = 0.52 * dt;
      if (Math.abs(diff) <= step) {
        this.modelPos.x = clampedTarget;
        this.vrmRoot.position.copy(this.modelPos);
        this.petState = 'idle';
        this.wanderTimer = 38 + Math.random() * 28;
        this.vrmRoot.rotation.y = this.customYaw;
        this.playNextIdle();
      } else {
        const dir = Math.sign(diff);
        this.modelPos.x = THREE.MathUtils.clamp(this.modelPos.x + dir * step, -safeHalfW, safeHalfW);
        this.vrmRoot.position.copy(this.modelPos);
        this.vrmRoot.rotation.y = THREE.MathUtils.lerp(this.vrmRoot.rotation.y, dir * 1.12, Math.min(1, dt * 6));
      }
    } else {
      if (this.overlayMode && (this.modelPos.x < -safeHalfW || this.modelPos.x > safeHalfW)) {
        this.modelPos.x = THREE.MathUtils.clamp(this.modelPos.x, -safeHalfW, safeHalfW);
        this.vrmRoot.position.copy(this.modelPos);
      }
      if (!this.rightRotating) {
        this.vrmRoot.rotation.y = THREE.MathUtils.lerp(this.vrmRoot.rotation.y, this.customYaw, Math.min(1, dt * 7));
      }
    }

    // Update target pandangan mata relatif terhadap kepala asli Aira di layar + center bias saat idle
    const cursorIdleMs = performance.now() - this.lastCursorMoveAt;
    const isCursorActive = this.cursorLookAt && this.lastCursorMoveAt > 0 && cursorIdleMs < 2800;
    this.saccadeTimer += dt;
    if (this.saccadeTimer >= this.saccadePeriod) {
      this.saccadeTimer = 0;
      this.saccadePeriod = 0.7 + Math.random() * 1.4;
      this.saccadeYaw = (Math.random() - 0.5) * 0.045;
      this.saccadePitch = (Math.random() - 0.5) * 0.025;
    }

    const relCursor = this.getCursorOffsetRelativeToHead();
    const idleDriftX = Math.sin(elapsed * 0.55) * 0.04 + this.saccadeYaw;
    const idleDriftY = Math.cos(elapsed * 0.41) * 0.025 + this.saccadePitch;
    const speakingNow = audioEngine.isSpeaking();
    const desiredGazeX = isCursorActive
      ? relCursor.x + this.saccadeYaw * (speakingNow ? 0.25 : 0.45)
      : idleDriftX;
    const desiredGazeY = isCursorActive
      ? relCursor.y + this.saccadePitch * (speakingNow ? 0.25 : 0.45)
      : idleDriftY;

    // Underdamped spring physics untuk bola mata
    const eyeStiff = 32.0;
    const eyeDamp = 2 * Math.sqrt(eyeStiff) * 0.72;
    this.gazeYawVel += (eyeStiff * (desiredGazeX - this.gazeYaw) - eyeDamp * this.gazeYawVel) * dt;
    this.gazePitchVel += (eyeStiff * (desiredGazeY - this.gazePitch) - eyeDamp * this.gazePitchVel) * dt;
    this.gazeYaw = THREE.MathUtils.clamp(this.gazeYaw + this.gazeYawVel * dt, -1, 1);
    this.gazePitch = THREE.MathUtils.clamp(this.gazePitch + this.gazePitchVel * dt, -1, 1);
    this.smoothGazeX = this.gazeYaw;
    this.smoothGazeY = this.gazePitch;

    const hum = this.vrm?.humanoid;
    const headBone = hum?.getNormalizedBoneNode('head');
    if (headBone) {
      headBone.getWorldPosition(this.tmpHeadWorld);
    } else {
      this.tmpHeadWorld.set(this.modelPos.x, this.modelPos.y + 1.25, this.modelPos.z);
    }
    this.lookAtTarget.position.set(
      this.tmpHeadWorld.x + this.smoothGazeX * 1.45,
      this.tmpHeadWorld.y + this.smoothGazeY * 0.95,
      this.tmpHeadWorld.z + 1.85
    );
    this.lookAtTarget.updateMatrixWorld();

    // 7. Procedural Bones (tanpa akumulasi!)
    if (!hum) return;

    const chest = hum.getNormalizedBoneNode('chest') ?? hum.getNormalizedBoneNode('spine');
    const danceRoll = this.danceMode ? Math.sin(elapsed * 4.4) * 0.055 : 0;
    const dancePitch = this.danceMode ? Math.sin(elapsed * 8.8) * 0.025 : 0;
    this.applyBoneEulerOffset(chest, Math.sin(elapsed * 1.9) * 0.012 + dancePitch, 0, danceRoll);

    // Pose jatuh BRUKK & sempoyongan di lantai
    if (brukkPoseBlend > 0.005) {
      const dizzy = Math.sin(elapsed * 7.5) * 0.08 * brukkPoseBlend;
      const lArm = hum.getNormalizedBoneNode('leftUpperArm');
      const rArm = hum.getNormalizedBoneNode('rightUpperArm');
      const lUpper = hum.getNormalizedBoneNode('leftUpperLeg');
      const rUpper = hum.getNormalizedBoneNode('rightUpperLeg');
      const lLower = hum.getNormalizedBoneNode('leftLowerLeg');
      const rLower = hum.getNormalizedBoneNode('rightLowerLeg');
      this.applyBoneEulerOffset(chest, 0.28 * brukkPoseBlend * pitchSign, dizzy, this.brukkDir * 0.14 * brukkPoseBlend);
      if (!this.brukkUsedClip) {
        this.applyBoneEulerOffset(lArm, 0, 0, -0.52 * brukkPoseBlend);
        this.applyBoneEulerOffset(rArm, 0, 0, 0.52 * brukkPoseBlend);
        this.applyBoneEulerOffset(lUpper, -0.45 * brukkPoseBlend, 0, 0);
        this.applyBoneEulerOffset(rUpper, -0.35 * brukkPoseBlend, 0, 0);
        this.applyBoneEulerOffset(lLower, 0.55 * brukkPoseBlend, 0, 0);
        this.applyBoneEulerOffset(rLower, 0.45 * brukkPoseBlend, 0, 0);
        this.vrmRoot.position.y = this.modelPos.y - 0.18 * brukkPoseBlend;
      }
    }

    // Pose berpegangan/mengintip di pinggir jendela Windows (ala Kyndred)
    if (this.petState === 'clinging' && (this.perchedSide === 'left' || this.perchedSide === 'right')) {
      const sideSign = this.perchedSide === 'left' ? 1 : -1;
      const lArm = hum.getNormalizedBoneNode('leftUpperArm');
      const rArm = hum.getNormalizedBoneNode('rightUpperArm');
      this.applyBoneEulerOffset(lArm, 0, 0, sideSign > 0 ? -0.45 : -0.95);
      this.applyBoneEulerOffset(rArm, 0, 0, sideSign > 0 ? 0.95 : 0.45);
      this.applyBoneEulerOffset(chest, 0, sideSign * 0.14, sideSign * -0.06);
    }

    if (this.petState === 'lifted' || this.petState === 'falling') {
      const speedMul = 1 + this.shakeIntensity * 1.4;
      this.danglePhase += dt * 3.8 * speedMul;
      const legAmp = 0.14 + this.shakeIntensity * 0.12;
      const kneeBend = 0.16 + this.shakeIntensity * 0.1;
      const armLift = 0.15 + Math.sin(this.danglePhase * 1.1) * (0.05 + this.shakeIntensity * 0.05);

      const lUpper = hum.getNormalizedBoneNode('leftUpperLeg');
      const rUpper = hum.getNormalizedBoneNode('rightUpperLeg');
      const lLower = hum.getNormalizedBoneNode('leftLowerLeg');
      const rLower = hum.getNormalizedBoneNode('rightLowerLeg');
      const lArm = hum.getNormalizedBoneNode('leftUpperArm');
      const rArm = hum.getNormalizedBoneNode('rightUpperArm');

      this.applyBoneEulerOffset(lUpper, Math.sin(this.danglePhase) * legAmp, 0, 0);
      this.applyBoneEulerOffset(rUpper, -Math.sin(this.danglePhase) * legAmp, 0, 0);
      this.applyBoneEulerOffset(lLower, -kneeBend - Math.abs(Math.cos(this.danglePhase)) * 0.1, 0, 0);
      this.applyBoneEulerOffset(rLower, -kneeBend - Math.abs(Math.sin(this.danglePhase)) * 0.1, 0, 0);
      this.applyBoneEulerOffset(lArm, 0, 0, -armLift);
      this.applyBoneEulerOffset(rArm, 0, 0, armLift);
    }

    // Spring-damper halus untuk leher (40%) + kepala (60%) — tidak pernah kaku!
    // Mood-aware headpat: reject (menghindar tajam), flustered (salting), calm_down/cozy (menunduk & goyang halus)!
    const headpatTarget = this.headpatCooldown > 0 && this.petState !== 'lifted' ? 1 : 0;
    this.headpatIntensity = THREE.MathUtils.lerp(
      this.headpatIntensity,
      headpatTarget,
      Math.min(1, dt * (headpatTarget > 0 ? 5.5 : 3.0))
    );
    this.headpatStrokeDir = THREE.MathUtils.lerp(this.headpatStrokeDir, 0, Math.min(1, dt * 3.5));

    // Pulsa merem singkat & tidak wajib (hanya cozy/calm_down, 0.55–0.90s lalu buka lagi!)
    if (
      this.headpatIntensity > 0.25 &&
      (this.patReactionMode === 'cozy' || this.patReactionMode === 'calm_down')
    ) {
      if (this.patEyeCloseRem > 0) {
        this.patEyeCloseRem = Math.max(0, this.patEyeCloseRem - dt);
      } else {
        this.patEyeNextCheck -= dt;
        if (this.patEyeNextCheck <= 0) {
          this.patEyeNextCheck = 2.2 + Math.random() * 1.6;
          if (Math.random() < 0.45) {
            this.patEyeCloseRem = 0.55 + Math.random() * 0.35;
          }
        }
      }
    } else {
      this.patEyeCloseRem = 0;
    }

    const neck = hum.getNormalizedBoneNode('neck');
    if (headBone || neck) {
      this.patSwayAmount = THREE.MathUtils.lerp(
        this.patSwayAmount,
        this.headpatIntensity,
        Math.min(1, dt * 6)
      );

      // Gerak kepala natural saat bicara (BUKAN naik-turun tiap kata/bobblehead!):
      // Low-pass smoothed speech energy + anggukan penekanan frasa halus setiap 2.2–3.8 detik.
      const rawSpeech = audioEngine.getCurrentLevel();
      this.speechSmooth = THREE.MathUtils.lerp(
        this.speechSmooth,
        rawSpeech > 0.03 ? Math.min(1, rawSpeech * 1.15) : 0,
        Math.min(1, dt * (rawSpeech > 0.03 ? 3.2 : 2.2))
      );
      if (this.speechSmooth > 0.14) {
        if (this.talkNodPhase > 0) {
          this.talkNodPhase += dt / 0.45;
          if (this.talkNodPhase >= 1) {
            this.talkNodPhase = 0;
            this.talkNodTimer = 2.2 + Math.random() * 1.6;
          }
        } else {
          this.talkNodTimer -= dt;
          if (this.talkNodTimer <= 0) this.talkNodPhase = 0.001;
        }
      } else {
        this.talkNodPhase = 0;
        this.talkNodTimer = 1.2;
      }
      const phraseNod =
        this.talkNodPhase > 0
          ? Math.sin(this.talkNodPhase * Math.PI) * 0.03 * pitchSign * this.speechSmooth
          : 0;
      const talkRoll = Math.sin(elapsed * 1.15) * 0.022 * this.speechSmooth;
      const talkYaw = Math.sin(elapsed * 0.85) * 0.025 * this.speechSmooth;

      let patRoll = 0;
      let patYaw = 0;
      let patPitch = 0;
      if (this.patReactionMode === 'reject') {
        // Menarik / memalingkan kepala tajam dari tangan (kesal!)
        patYaw = this.patSwayAmount * (this.headpatStrokeDir >= 0 ? -0.24 : 0.24);
        patRoll = this.patSwayAmount * (this.headpatStrokeDir >= 0 ? 0.1 : -0.1) + Math.sin(elapsed * 9) * 0.02 * this.patSwayAmount;
        patPitch = -0.07 * pitchSign * this.patSwayAmount;
      } else if (this.patReactionMode === 'flustered') {
        // Salting gengsi: sedikit nunduk gugup + goyang kecil cepat
        patRoll = this.patSwayAmount * (Math.sin(elapsed * 6.5) * 0.055 + this.headpatStrokeDir * 0.04);
        patYaw = this.patSwayAmount * (Math.sin(elapsed * 4.2) * 0.08);
        patPitch = this.patSwayAmount * 0.09 * pitchSign;
      } else {
        // Cozy / calm_down: menunduk lembut & goyang halus
        patRoll = this.patSwayAmount * (Math.sin(elapsed * 4.8) * 0.085 + this.headpatStrokeDir * 0.05);
        patYaw = this.patSwayAmount * Math.sin(elapsed * 3.2) * 0.06;
        patPitch = this.patSwayAmount * 0.13 * pitchSign;
      }

      const desiredHeadYaw = THREE.MathUtils.clamp(this.smoothGazeX * 0.28 * (1 - this.patSwayAmount * 0.65) + patYaw + talkYaw, -0.34, 0.34);
      const desiredHeadPitch = THREE.MathUtils.clamp(this.smoothGazeY * 0.17 * pitchSign * (1 - this.patSwayAmount * 0.7) + patPitch + phraseNod, -0.22, 0.22);
      const desiredHeadRoll = THREE.MathUtils.clamp(-this.smoothGazeX * 0.06 * (1 - this.patSwayAmount * 0.6), -0.07, 0.07) + patRoll + talkRoll;

      const hStiff = 28.0;
      const hDamp = 2 * Math.sqrt(hStiff) * 0.8;
      this.headYawVel += (hStiff * (desiredHeadYaw - this.headYaw) - hDamp * this.headYawVel) * dt;
      this.headPitchVel += (hStiff * (desiredHeadPitch - this.headPitch) - hDamp * this.headPitchVel) * dt;
      this.headRollVel += (hStiff * (desiredHeadRoll - this.headRoll) - hDamp * this.headRollVel) * dt;

      this.headYaw = THREE.MathUtils.clamp(this.headYaw + this.headYawVel * dt, -0.38, 0.38);
      this.headPitch = THREE.MathUtils.clamp(this.headPitch + this.headPitchVel * dt, -0.26, 0.26);
      this.headRoll = THREE.MathUtils.clamp(this.headRoll + this.headRollVel * dt, -0.22, 0.22);

      this.applyBoneEulerOffset(neck, this.headPitch * 0.4, this.headYaw * 0.4, this.headRoll * 0.4);
      this.applyBoneEulerOffset(headBone, this.headPitch * 0.6, this.headYaw * 0.6, this.headRoll * 0.6);
    }

    if (this.headpatIntensity > 0.02 && this.patReactionMode !== 'reject') {
      this.applyBoneEulerOffset(chest, 0.025 * this.headpatIntensity * pitchSign, 0, Math.sin(elapsed * 4.8) * 0.018 * this.headpatIntensity);
    }

    if (this.headpatCooldown > 0) {
      this.headpatCooldown -= dt;
      if (this.headpatCooldown <= 0) this.patBoutActive = false;
    }
  }

  private applyExpressionWeights(dt: number, elapsed: number): void {
    const mgr = this.vrm?.expressionManager;
    if (!mgr) return;

    if (this.expressionTimer > 0) {
      this.expressionTimer -= dt;
      if (this.expressionTimer <= 0 && this.petState !== 'lifted') {
        this.setFaceExpression('neutral');
      }
    }
    if (this.forceBlushTimer > 0) this.forceBlushTimer -= dt;

    const targetExpr: ExpressionName = this.petState === 'lifted' ? 'surprised' : this.activeExpression;
    if (targetExpr !== this.activeExpression && this.petState === 'lifted') {
      mgr.setValue('surprised', THREE.MathUtils.lerp(mgr.getValue('surprised') ?? 0, 0.95, Math.min(1, dt * 8)));
    } else {
      // 1. Dual-lerp crossfade ekspresi (port persis dari AiraVrmFace.cs)
      const moods: ExpressionName[] = ['happy', 'angry', 'sad', 'relaxed', 'surprised'];
      if (this.prevExpr && this.prevExpr !== this.activeExpression) {
        if (this.prevExprWeight > 0.005) {
          this.prevExprWeight = THREE.MathUtils.lerp(this.prevExprWeight, 0, Math.min(1, dt * 5));
          if (this.prevExpr !== 'neutral') mgr.setValue(this.prevExpr, this.prevExprWeight);
        } else {
          if (this.prevExpr !== 'neutral') mgr.setValue(this.prevExpr, 0);
          this.prevExpr = null;
          this.prevExprWeight = 0;
        }
      }
      this.exprWeight = THREE.MathUtils.lerp(this.exprWeight, this.targetExprWeight, Math.min(1, dt * 5));
      for (const m of moods) {
        if (m === this.activeExpression) mgr.setValue(m, this.exprWeight);
        else if (m !== this.prevExpr) mgr.setValue(m, THREE.MathUtils.lerp(mgr.getValue(m) ?? 0, 0, Math.min(1, dt * 6)));
      }
    }

    // Manga Overlays (blush-pink, overlay-marah, overlay-jijik)
    const activeOverlays = new Set(EXPR_TO_OVERLAY[targetExpr] ?? []);
    if (this.headpatIntensity > 0.12 && this.patReactionMode === 'reject') {
      activeOverlays.add('overlay-marah');
    } else if (this.forceBlushTimer > 0 || this.petState === 'lifted' || this.headpatIntensity > 0.12) {
      activeOverlays.add('blush-pink');
    }
    for (const [key, ov] of this.overlayMeshes) {
      ov.target = activeOverlays.has(key) ? ov.maxOpacity : 0;
      ov.cur = THREE.MathUtils.lerp(ov.cur, ov.target, Math.min(1, dt * 6));
      (ov.mesh.material as THREE.MeshBasicMaterial).opacity = ov.cur;
      ov.mesh.visible = ov.cur > 0.01;
    }

    // Soft mood-aware blend saat sedang di-headpat (tidak menimpa saat reject/bicara)
    if (this.headpatIntensity > 0.05 && this.petState !== 'lifted' && !audioEngine.isSpeaking()) {
      if (this.patReactionMode === 'cozy' || this.patReactionMode === 'calm_down') {
        mgr.setValue('relaxed', Math.max(mgr.getValue('relaxed') ?? 0, 0.55 * this.headpatIntensity));
        mgr.setValue('happy', Math.max(mgr.getValue('happy') ?? 0, 0.35 * this.headpatIntensity));
      } else if (this.patReactionMode === 'flustered') {
        mgr.setValue('surprised', Math.max(mgr.getValue('surprised') ?? 0, 0.32 * this.headpatIntensity));
      }
    }

    // 2. Episode Mata Sayu (Squint dari AiraEyeGaze.cs)
    switch (this.squintPhase) {
      case 'idle':
        this.squintTimer += dt;
        if (this.squintTimer >= this.squintPeriod) {
          this.squintTimer = 0;
          this.squintPhase = 'squinting';
          this.squintTarget = Math.random() * 0.3 + 0.25;
          this.squintInSpeed = 1 / (0.8 + Math.random() * 0.7);
          this.squintOutSpeed = 1 / (0.6 + Math.random() * 0.6);
          this.squintPeriod = 8 + Math.random() * 12;
        }
        break;
      case 'squinting':
        this.squintWeight += this.squintInSpeed * dt;
        if (this.squintWeight >= this.squintTarget) {
          this.squintWeight = this.squintTarget;
          this.squintPhase = 'holding';
          this.squintHoldTimer = 0;
        }
        break;
      case 'holding':
        this.squintHoldTimer += dt;
        if (this.squintHoldTimer >= 1.2 + Math.random() * 2.0) {
          this.squintPhase = 'opening';
        }
        break;
      case 'opening':
        this.squintWeight -= this.squintOutSpeed * dt;
        if (this.squintWeight <= 0) {
          this.squintWeight = 0;
          this.squintPhase = 'idle';
          this.squintTimer = 0;
        }
        break;
    }

    // 3. Auto-blink state machine + double-blink 20% + EaseInOutSine (dilewati saat sedih)
    if (this.autoBlink && targetExpr !== 'sad') {
      this.blinkTimer += dt;
      if (this.blinkState === 'idle' && this.blinkTimer >= this.nextBlinkTime) {
        this.blinkState = 'closing';
        this.blinkTimer = 0;
        this.blinkPhase = 0;
      }
      if (this.blinkState === 'closing') {
        this.blinkPhase += dt / this.blinkCloseDur;
        if (this.blinkPhase >= 1) {
          this.blinkPhase = 1;
          this.blinkState = 'opening';
          this.blinkTimer = 0;
        }
      } else if (this.blinkState === 'opening') {
        this.blinkPhase -= dt / this.blinkOpenDur;
        if (this.blinkPhase <= 0) {
          this.blinkPhase = 0;
          if (this.doubleBlink && !this.didDoubleBlink) {
            this.didDoubleBlink = true;
            this.blinkState = 'closing';
            this.blinkCloseDur = 0.04;
            this.blinkOpenDur = 0.06;
            this.blinkTimer = 0;
          } else {
            this.blinkState = 'idle';
            this.blinkTimer = 0;
            this.didDoubleBlink = false;
            this.doubleBlink = Math.random() < 0.2;
            this.blinkCloseDur = 0.06;
            this.blinkOpenDur = 0.08;
            this.nextBlinkTime = 2.0 + Math.random() * 4.0;
          }
        }
      }

      const blinkW = easeInOutSine(this.blinkPhase);
      this.internalSquintTimer -= dt;
      const strongExpr = targetExpr === 'angry' || targetExpr === 'happy' || targetExpr === 'surprised';
      if (this.internalSquintTimer <= 0) {
        this.internalSquintTarget = strongExpr ? 0 : Math.random() < 0.35 ? Math.random() * 0.2 + 0.05 : 0;
        this.internalSquintTimer = 2 + Math.random() * 4;
      }
      this.internalSquintCurrent = THREE.MathUtils.lerp(this.internalSquintCurrent, this.internalSquintTarget, Math.min(1, dt * 2));
      const extSquint = strongExpr ? 0 : this.squintWeight;
      const totalSquint = this.blinkState === 'idle' ? Math.min(1, this.internalSquintCurrent + extSquint) : 0;
      // Merem singkat & tidak wajib: hanya saat cozy/calm_down & pulse aktif (0.55–0.90s); reject/flustered mata tetap terbuka!
      const patBriefClose =
        this.patEyeCloseRem > 0 &&
        (this.patReactionMode === 'cozy' || this.patReactionMode === 'calm_down')
          ? 0.58 * Math.min(1, this.patEyeCloseRem / 0.18)
          : 0;
      const baseBlink = patBriefClose > 0.25 ? totalSquint : blinkW + totalSquint;
      mgr.setValue('blink', Math.min(1, Math.max(baseBlink, patBriefClose)));
    } else if (!this.autoBlink) {
      const patBriefClose =
        this.patEyeCloseRem > 0 &&
        (this.patReactionMode === 'cozy' || this.patReactionMode === 'calm_down')
          ? 0.58 * Math.min(1, this.patEyeCloseRem / 0.18)
          : 0;
      mgr.setValue('blink', patBriefClose);
    }

    // 4. Lipsync AIUEO 3-Tahap + Asymmetric Envelope + Idle Mouth Micro-Expressions
    const rawLevel = audioEngine.getCurrentLevel();
    if (rawLevel > 0.01) {
      this.idleMouthState = 'off';
      this.idleMouthWeightCurrent = 0;
      this.idleMouthPhaseTimer = 0;
    } else {
      switch (this.idleMouthState) {
        case 'off':
          this.idleMouthTimer += dt;
          if (this.idleMouthTimer >= this.idleMouthNextCheck) {
            this.idleMouthTimer = 0;
            this.idleMouthNextCheck = 6 + Math.random() * 6;
            if (Math.random() < 0.3) {
              const pool: Array<'ih' | 'aa' | 'ou' | 'oh'> = ['ih', 'ih', 'aa', 'ou', 'oh'];
              this.idleMouthKey = pool[Math.floor(Math.random() * pool.length)];
              this.idleMouthWeightTarget = 0.06 + Math.random() * 0.12;
              this.idleMouthState = 'fadeIn';
              this.idleMouthPhaseTimer = 0;
            }
          }
          break;
        case 'fadeIn':
          this.idleMouthPhaseTimer += dt;
          this.idleMouthWeightCurrent = THREE.MathUtils.lerp(0, this.idleMouthWeightTarget, Math.min(1, this.idleMouthPhaseTimer / 0.8));
          if (this.idleMouthPhaseTimer >= 0.8) {
            this.idleMouthState = 'hold';
            this.idleMouthPhaseTimer = 0;
          }
          break;
        case 'hold':
          this.idleMouthPhaseTimer += dt;
          if (this.idleMouthPhaseTimer >= 3.4) {
            this.idleMouthState = 'fadeOut';
            this.idleMouthPhaseTimer = 0;
          }
          break;
        case 'fadeOut':
          this.idleMouthPhaseTimer += dt;
          this.idleMouthWeightCurrent = THREE.MathUtils.lerp(this.idleMouthWeightTarget, 0, Math.min(1, this.idleMouthPhaseTimer / 0.8));
          if (this.idleMouthPhaseTimer >= 0.8) {
            this.idleMouthWeightCurrent = 0;
            this.idleMouthState = 'off';
            this.idleMouthPhaseTimer = 0;
          }
          break;
      }
    }

    const rate = rawLevel > this.lipsyncCurrent ? 28 : 12;
    this.lipsyncCurrent = THREE.MathUtils.lerp(this.lipsyncCurrent, rawLevel, Math.min(1, dt * rate));

    mgr.setValue('aa', 0);
    mgr.setValue('ih', 0);
    mgr.setValue('ou', 0);
    mgr.setValue('ee', 0);
    mgr.setValue('oh', 0);

    if (this.lipsyncCurrent <= 0.01) {
      if (this.idleMouthWeightCurrent > 0.001) {
        mgr.setValue(this.idleMouthKey, this.idleMouthWeightCurrent);
      }
    } else {
      let aa = 0;
      let oh = 0;
      let ih = 0;
      if (this.lipsyncCurrent < 0.3) {
        ih = this.lipsyncCurrent / 0.3;
      } else if (this.lipsyncCurrent < 0.6) {
        const t = (this.lipsyncCurrent - 0.3) / 0.3;
        ih = 1 - t;
        oh = t;
      } else {
        const t = (this.lipsyncCurrent - 0.6) / 0.4;
        oh = 1 - t;
        aa = t;
      }
      const wobble = Math.sin(elapsed * 15) * 0.1;
      mgr.setValue('aa', THREE.MathUtils.clamp(aa + wobble, 0, 1) * 0.8);
      mgr.setValue('oh', THREE.MathUtils.clamp(oh + wobble, 0, 1) * 0.8);
      mgr.setValue('ih', THREE.MathUtils.clamp(ih + wobble, 0, 1) * 0.8);
    }
  }

  private computeScreenBounds(): ScreenBounds | null {
    if (!this.vrm) return null;
    const w = this.lastW;
    const h = this.lastH;
    if (w <= 0 || h <= 0) return null;

    const project = (worldPos: THREE.Vector3) => {
      const v = worldPos.project(this.camera);
      return { x: ((v.x + 1) / 2) * w, y: ((-v.y + 1) / 2) * h };
    };

    this.tmpFeetVec.set(this.modelPos.x, this.modelPos.y, this.modelPos.z);
    const feet = project(this.tmpFeetVec);
    const headBone = this.vrm.humanoid?.getNormalizedBoneNode('head');
    if (headBone) {
      headBone.getWorldPosition(this.tmpHeadWorld);
    } else {
      this.tmpHeadWorld.set(this.modelPos.x, this.modelPos.y + (this.isSitting ? 0.96 : 1.28), this.modelPos.z);
    }
    this.tmpHeadFallbackVec.copy(this.tmpHeadWorld);
    const head = project(this.tmpHeadFallbackVec);
    this.tmpCrownVec.set(this.tmpHeadWorld.x, this.tmpHeadWorld.y + 0.16, this.tmpHeadWorld.z);
    const crown = project(this.tmpCrownVec);
    const heightPx = Math.max(80, Math.abs(feet.y - crown.y));
    const halfW = heightPx * 0.26;

    return {
      left: Math.round(head.x - halfW),
      right: Math.round(head.x + halfW),
      top: Math.round(Math.min(crown.y, feet.y) - 6),
      bottom: Math.round(Math.max(head.y, feet.y) + 8),
      headX: Math.round(head.x),
      headY: Math.round(head.y),
    };
  }

  private boundsChangedEnough(a: ScreenBounds | null, b: ScreenBounds | null): boolean {
    if (a === b) return false;
    if (!a || !b) return true;
    return (
      Math.abs(a.left - b.left) >= 2 ||
      Math.abs(a.right - b.right) >= 2 ||
      Math.abs(a.top - b.top) >= 2 ||
      Math.abs(a.bottom - b.bottom) >= 2 ||
      Math.abs(a.headX - b.headX) >= 2 ||
      Math.abs(a.headY - b.headY) >= 2
    );
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    if (document.hidden) {
      this.clock.getDelta();
      return;
    }
    // Smart Adaptive FPS: hemat GPU saat idle/unfocused tanpa membuat Mode Mini patah!
    const isActive =
      audioEngine.isSpeaking() ||
      this.headpatIntensity > 0.02 ||
      this.pointerDown ||
      this.rightRotating ||
      this.petState === 'lifted' ||
      this.petState === 'falling' ||
      this.petState === 'brukk_impact' ||
      now - this.lastInteractionAt < 2500;
    const effectiveFps = isActive
      ? this.fpsCap
      : !this.overlayMode && !this.windowFocused
        ? 20
        : Math.min(this.fpsCap, 30);
    const minInterval = 1000 / effectiveFps;
    if (now - this.lastRenderTime < minInterval) return;
    this.lastRenderTime = now;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    this.controls.update();

    // Pulihkan quaternion tulang dari frame sebelumnya SEBELUM mixer.update(dt) (0 alokasi GC!)
    for (let i = 0; i < this.usedSavedBones.length; i++) {
      const bone = this.usedSavedBones[i];
      const saved = this.savedBonePool.get(bone);
      if (saved) bone.quaternion.copy(saved);
    }
    this.usedSavedBones.length = 0;

    if (this.mixer) this.mixer.update(dt);
    if (this.vrm) {
      this.applyExpressionWeights(dt, elapsed);
      this.updatePhysicsAndPetMotion(dt, elapsed);
      this.vrm.update(dt);

      const bounds = this.computeScreenBounds();
      this.cachedBounds = bounds;
      if (now - this.lastBoundsEmit > 100 && this.boundsChangedEnough(this.lastEmittedBounds, bounds)) {
        this.lastBoundsEmit = now;
        this.lastEmittedBounds = bounds;
        this.onBoundsUpdate?.(bounds);
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.loadGeneration++;
    this.vrmaLoadQueueToken++;
    cancelAnimationFrame(this.rafId);
    if (this.idleTimeout) clearTimeout(this.idleTimeout);
    if (this.oneShotFallbackTimer) {
      clearTimeout(this.oneShotFallbackTimer);
      this.oneShotFallbackTimer = null;
    }
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('focus', this.handleWindowFocus);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('mousemove', this.handleMouseMove);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.controls.dispose();
    this.clearCurrentVrm();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
