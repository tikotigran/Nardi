import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  Dices,
  ExternalLink,
  Flag,
  Monitor,
  MoveRight,
  Palette,
  Play,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Undo2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  BOARD_THEME_BOUNDS,
  BOARD_THEME_PRESETS,
  MAX_CHECKER_SOUND_FILE_BYTES,
  MAX_DICE_SOUND_FILE_BYTES,
  areBoardThemeProfilesEqual,
  areBoardThemesEqual,
  buildThemePreviewBoardState,
  computeBoardLayoutMetrics,
  deriveAppThemeCssVars,
  getDefaultBoardThemeForDevice,
  isValidCheckerSoundUrl,
  isValidDiceSoundUrl,
  sanitizeBoardThemeConfig,
} from '../game/boardTheme';
import {
  BoardThemeConfig,
  BoardThemeDevice,
  BoardThemeProfiles,
  CheckerStyle,
  DiceAnimationType,
  DiceStyle,
  GameState,
  Player,
} from '../game/types';
import { rollDicePair } from '../game/rules';
import { ActiveSkinAssets } from '../game/skinShop';
import {
  fetchBoardThemeProfiles,
  saveBoardThemeProfile,
  saveBoardThemeProfiles,
} from '../services/boardThemeService';
import {
  previewCheckerPlaceSound,
  previewDiceRollSound,
  stopActiveDiceSound,
  unlockAudioNow,
} from '../audio/soundEffects';
import { AvatarDisplay } from './AvatarDisplay';
import { BackgammonBoard } from './BackgammonBoard';
import { CheckerPiece } from './CheckerPiece';
import { DieFace } from './DiceTray';
import { useI18n } from '../i18n/I18nContext';
import { auth } from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';

export type BoardRuleFlagKey =
  | 'showMoveBadges'
  | 'showPointNumbers'
  | 'showRailGroove';

export interface BoardDesignExternalState {
  dirty: boolean;
  desktopDirty: boolean;
  mobileDirty: boolean;
  activeDevice: BoardThemeDevice;
  saving: boolean;
  showMoveBadges: boolean;
  showPointNumbers: boolean;
  showRailGroove: boolean;
  saveError: string | null;
  saveNotice: string | null;
}

export interface BoardDesignCustomizerHandle {
  save: () => Promise<boolean>;
  reset: () => void;
  setBooleanFlag: (key: BoardRuleFlagKey, value: boolean) => void;
  setActiveDevice: (device: BoardThemeDevice) => void;
}

interface BoardDesignCustomizerProps {
  currentTheme: BoardThemeConfig;
  currentProfiles?: BoardThemeProfiles;
  skinAssets?: ActiveSkinAssets;
  currentUid: string;
  isFirebase: boolean;
  embedded?: boolean;
  onThemeApplied?: (theme: BoardThemeConfig) => void;
  onProfilesApplied?: (profiles: BoardThemeProfiles) => void;
  onExternalStateChange?: (state: BoardDesignExternalState) => void;
}

const NOOP = () => {};
const EMPTY_STEPS: never[] = [];
const EMPTY_OPTIONS: never[] = [];

type NumericThemeKey = keyof typeof BOARD_THEME_BOUNDS;
type ColorThemeKey =
  | 'frameColor'
  | 'barColor'
  | 'grooveColor'
  | 'fieldColor'
  | 'evenPointColor'
  | 'oddPointColor'
  | 'pointBorderColor'
  | 'whiteCheckerColor'
  | 'whiteCheckerInnerColor'
  | 'blackCheckerColor'
  | 'blackCheckerInnerColor'
  | 'appBgColor'
  | 'panelBgColor'
  | 'accentColor';

interface SliderDef {
  key: NumericThemeKey;
  label: string;
  unit: '%' | 'px' | '';
  hint?: string;
}

const CHECKER_SLIDERS: SliderDef[] = [
  {
    key: 'checkerStepPercent',
    label: 'Шаг посадки фишек (перекрытие)',
    unit: '%',
    hint: 'Больше значение — свободнее стопка',
  },
  {
    key: 'maxStackHeightPercent',
    label: 'Макс. высота стопки (15 фишек)',
    unit: '%',
    hint: 'Предел от высоты половины поля',
  },
  {
    key: 'checkerSizePercent',
    label: 'Размер фишек',
    unit: '%',
    hint: 'Доля от ширины одного пункта',
  },
  {
    key: 'firstCheckerOffsetPx',
    label: 'Отступ первой фишки от борта',
    unit: 'px',
  },
  {
    key: 'checkerReliefDepth',
    label: 'Объём, фаска и глубина тени',
    unit: '',
  },
];

const GEOMETRY_SLIDERS: SliderDef[] = [
  {
    key: 'triangleHeightPercent',
    label: 'Высота треугольников',
    unit: '%',
  },
  {
    key: 'triangleCornerRadiusPx',
    label: 'Закругление основания лунок',
    unit: 'px',
  },
  {
    key: 'railGrooveHeightPx',
    label: 'Высота тёмной полосы-паза у борта',
    unit: 'px',
  },
  {
    key: 'frameWidthPx',
    label: 'Толщина внешней рамки',
    unit: 'px',
  },
  {
    key: 'barWidthPx',
    label: 'Ширина центрального бара',
    unit: 'px',
  },
  {
    key: 'boardBorderRadiusPx',
    label: 'Скругление углов доски',
    unit: 'px',
  },
  {
    key: 'boardMaxHeightPercent',
    label: 'Высота (длина) доски',
    unit: '%',
    hint: 'Больше значение — выше игровая доска; при 98–100% занимает максимум экрана',
  },
  {
    key: 'borneOffTrayHeight',
    label: 'Толщина полосы снятых фишек',
    unit: 'px',
    hint: 'Высота нижней полосы снятых фишек (24–72 px); учитывается в единой формуле высоты доски',
  },
];

const COLOR_PICKERS: { key: ColorThemeKey; label: string }[] = [
  { key: 'frameColor', label: 'Внешняя рамка' },
  { key: 'barColor', label: 'Центральный бар' },
  { key: 'grooveColor', label: 'Тёмный паз у борта' },
  { key: 'fieldColor', label: 'Фон игрового поля' },
  { key: 'evenPointColor', label: 'Чётные пункты' },
  { key: 'oddPointColor', label: 'Нечётные пункты' },
  { key: 'pointBorderColor', label: 'Окантовка пунктов' },
  { key: 'whiteCheckerColor', label: 'Белые фишки (обод)' },
  { key: 'whiteCheckerInnerColor', label: 'Белые фишки (центр)' },
  { key: 'blackCheckerColor', label: 'Чёрные фишки (обод)' },
  { key: 'blackCheckerInnerColor', label: 'Чёрные фишки (центр)' },
];

const ENV_COLOR_PICKERS: {
  key: 'appBgColor' | 'panelBgColor' | 'accentColor';
  labelKey: 'designAppBgColor' | 'designPanelBgColor' | 'designAccentColor';
}[] = [
  { key: 'appBgColor', labelKey: 'designAppBgColor' },
  { key: 'panelBgColor', labelKey: 'designPanelBgColor' },
  { key: 'accentColor', labelKey: 'designAccentColor' },
];

const CHECKER_STYLE_OPTIONS: {
  id: CheckerStyle;
  titleKey:
    | 'designCheckerStyleClassic'
    | 'designCheckerStyleSmooth'
    | 'designCheckerStylePremium';
  descKey:
    | 'designCheckerStyleClassicDesc'
    | 'designCheckerStyleSmoothDesc'
    | 'designCheckerStylePremiumDesc';
}[] = [
  {
    id: 'classic',
    titleKey: 'designCheckerStyleClassic',
    descKey: 'designCheckerStyleClassicDesc',
  },
  {
    id: 'smooth',
    titleKey: 'designCheckerStyleSmooth',
    descKey: 'designCheckerStyleSmoothDesc',
  },
  {
    id: 'premium',
    titleKey: 'designCheckerStylePremium',
    descKey: 'designCheckerStylePremiumDesc',
  },
];

const DICE_STYLE_OPTIONS: {
  id: DiceStyle;
  titleKey:
    | 'designDiceStyleClassic'
    | 'designDiceStyleDarkGold'
    | 'designDiceStyleTactile3d';
  descKey:
    | 'designDiceStyleClassicDesc'
    | 'designDiceStyleDarkGoldDesc'
    | 'designDiceStyleTactile3dDesc';
}[] = [
  {
    id: 'classic',
    titleKey: 'designDiceStyleClassic',
    descKey: 'designDiceStyleClassicDesc',
  },
  {
    id: 'dark_gold',
    titleKey: 'designDiceStyleDarkGold',
    descKey: 'designDiceStyleDarkGoldDesc',
  },
  {
    id: 'tactile_3d',
    titleKey: 'designDiceStyleTactile3d',
    descKey: 'designDiceStyleTactile3dDesc',
  },
];

const DICE_ANIMATION_OPTIONS: {
  id: DiceAnimationType;
  title: string;
  desc: string;
}[] = [
  {
    id: 'spin',
    title: 'Плавное вращение на месте',
    desc: 'Классический спин и смена граней',
  },
  {
    id: 'bounce',
    title: 'Бросок с подлётом и отскоком',
    desc: 'Вылет на доску с 3D-прыжками и затуханием',
  },
  {
    id: 'shake',
    title: 'Интенсивная тряска / перекат',
    desc: 'Быстрые смещения, повороты и вибрация',
  },
];

const PREVIEW_CHECKER_ROUTE: readonly number[] = [24, 21, 15, 8];

const FIRESTORE_RULES_CONSOLE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/rules`;

function getCurrentAuthNote(): string {
  const email = auth.currentUser?.email;
  return email
    ? ` (текущий вход: ${email}${auth.currentUser?.emailVerified ? '' : ', email не подтверждён'})`
    : ' (пользователь не авторизован в Firebase Auth)';
}

function formatFirestoreSaveError(err: unknown): string {
  const authNote = getCurrentAuthNote();
  const rulesHint =
    ` Проверьте, что в Firebase Console (${firebaseConfig.projectId} → ${firebaseConfig.firestoreDatabaseId} → Rules) обновлён компактный блок isValidBoardThemeProfileMap / isValidBoardThemeConfig из firestore.rules${authNote}.`;
  if (err instanceof Error) {
    const msg = err.message.trim();
    if (msg.startsWith('{')) {
      try {
        const parsed = JSON.parse(msg) as { code?: string; error?: string };
        const isDenied =
          parsed.code === 'permission-denied' ||
          (parsed.error ?? '').includes('permission-denied');
        if (parsed.code && parsed.error && !parsed.error.includes(parsed.code)) {
          return `Ошибка Firestore (${parsed.code}): ${parsed.error}${isDenied ? rulesHint : ''}`;
        }
        if (parsed.error) {
          return `Ошибка Firestore: ${parsed.error}${isDenied ? rulesHint : ''}`;
        }
      } catch {
        // Fallback to raw message
      }
    }
    const code =
      'code' in err && typeof (err as { code?: unknown }).code === 'string'
        ? (err as { code: string }).code
        : '';
    const isDenied =
      code === 'permission-denied' || msg.includes('permission-denied');
    if (code && !msg.includes(code)) {
      return `Ошибка (${code}): ${msg}${isDenied ? rulesHint : ''}`;
    }
    return (msg || 'Не удалось сохранить дизайн в Firestore.') + (isDenied ? rulesHint : '');
  }
  return String(err || 'Неизвестная ошибка при сохранении в Firestore.');
}

function normalizeProfilesProp(
  currentTheme: BoardThemeConfig,
  currentProfiles?: BoardThemeProfiles
): BoardThemeProfiles {
  if (currentProfiles) {
    return {
      desktop: sanitizeBoardThemeConfig(currentProfiles.desktop),
      mobile: sanitizeBoardThemeConfig(currentProfiles.mobile),
    };
  }
  const fallback = sanitizeBoardThemeConfig(currentTheme);
  return {
    desktop: fallback,
    mobile: fallback,
  };
}

export const BoardDesignCustomizer = forwardRef<
  BoardDesignCustomizerHandle,
  BoardDesignCustomizerProps
>(({
  currentTheme,
  currentProfiles,
  skinAssets,
  currentUid,
  isFirebase,
  embedded = false,
  onThemeApplied,
  onProfilesApplied,
  onExternalStateChange,
}, ref) => {
  const { t } = useI18n();
  const baseProfiles = useMemo(
    () => normalizeProfilesProp(currentTheme, currentProfiles),
    [currentTheme, currentProfiles]
  );
  const [activeDevice, setActiveDevice] = useState<BoardThemeDevice>('desktop');
  const [draftProfiles, setDraftProfiles] = useState<BoardThemeProfiles>(() => baseProfiles);
  const draftTheme = draftProfiles[activeDevice];
  const activeDeviceLabel =
    activeDevice === 'mobile' ? t('designDeviceMobile') : t('designDeviceDesktop');

  const setDraftTheme = (
    updater:
      | BoardThemeConfig
      | ((prev: BoardThemeConfig) => BoardThemeConfig),
    options?: { shareAudio?: boolean }
  ) => {
    setDraftProfiles((prevProfiles) => {
      const current = prevProfiles[activeDevice];
      const nextActive =
        typeof updater === 'function' ? updater(current) : updater;
      if (options?.shareAudio) {
        const otherKey: BoardThemeDevice =
          activeDevice === 'desktop' ? 'mobile' : 'desktop';
        return {
          ...prevProfiles,
          [activeDevice]: nextActive,
          [otherKey]: {
            ...prevProfiles[otherKey],
            diceSoundUrl: nextActive.diceSoundUrl,
            checkerSoundUrl: nextActive.checkerSoundUrl,
          },
        };
      }
      return {
        ...prevProfiles,
        [activeDevice]: nextActive,
      };
    });
  };

  const [previewSide, setPreviewSide] = useState<Player>('white');
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [rulesCopyBusy, setRulesCopyBusy] = useState(false);
  const [rulesCopied, setRulesCopied] = useState(false);
  const [rulesFallbackText, setRulesFallbackText] = useState<string | null>(null);
  const [soundUrlInput, setSoundUrlInput] = useState<string>(() =>
    baseProfiles.desktop.diceSoundUrl &&
    baseProfiles.desktop.diceSoundUrl.startsWith('https://')
      ? baseProfiles.desktop.diceSoundUrl
      : ''
  );
  const [soundError, setSoundError] = useState<string | null>(null);
  const [uploadedSoundName, setUploadedSoundName] = useState<string | null>(null);
  const soundFileInputRef = useRef<HTMLInputElement | null>(null);

  const [checkerSoundUrlInput, setCheckerSoundUrlInput] = useState<string>(() =>
    baseProfiles.desktop.checkerSoundUrl &&
    baseProfiles.desktop.checkerSoundUrl.startsWith('https://')
      ? baseProfiles.desktop.checkerSoundUrl
      : ''
  );
  const [checkerSoundError, setCheckerSoundError] = useState<string | null>(null);
  const [uploadedCheckerSoundName, setUploadedCheckerSoundName] = useState<
    string | null
  >(null);
  const checkerSoundFileInputRef = useRef<HTMLInputElement | null>(null);
  const hasLocalEditsRef = useRef(false);

  useEffect(() => {
    if (!hasLocalEditsRef.current) {
      const next = baseProfiles.desktop;
      setSoundUrlInput(
        next.diceSoundUrl.startsWith('https://') ? next.diceSoundUrl : ''
      );
      if (!next.diceSoundUrl.startsWith('data:audio/')) {
        setUploadedSoundName(null);
      }
      setCheckerSoundUrlInput(
        next.checkerSoundUrl.startsWith('https://') ? next.checkerSoundUrl : ''
      );
      if (!next.checkerSoundUrl.startsWith('data:audio/')) {
        setUploadedCheckerSoundName(null);
      }
    }
  }, [baseProfiles]);

  // Sync draft profiles from Firestore when not actively editing locally
  useEffect(() => {
    if (!hasLocalEditsRef.current) {
      setDraftProfiles(baseProfiles);
    }
  }, [baseProfiles]);

  // Explicitly fetch latest config/boardTheme on mount (F5 reload hydration)
  useEffect(() => {
    if (!isFirebase) return;
    let active = true;
    void fetchBoardThemeProfiles(true).then((fresh) => {
      if (!active) return;
      onProfilesApplied?.(fresh);
      onThemeApplied?.(fresh.desktop);
      if (!hasLocalEditsRef.current) {
        setDraftProfiles(fresh);
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirebase]);

  const [previewState, setPreviewState] = useState<GameState>(() =>
    buildThemePreviewBoardState()
  );
  const [previewDiceRolling, setPreviewDiceRolling] = useState(false);
  const [previewDiceNonce, setPreviewDiceNonce] = useState(0);
  const [previewCheckerAnimating, setPreviewCheckerAnimating] = useState(false);
  const previewCheckerStepRef = useRef(0);
  const previewDiceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (previewDiceTimerRef.current !== null) {
        window.clearTimeout(previewDiceTimerRef.current);
      }
      stopActiveDiceSound();
    };
  }, []);

  const desktopDirty = useMemo(
    () => !areBoardThemesEqual(draftProfiles.desktop, baseProfiles.desktop),
    [baseProfiles.desktop, draftProfiles.desktop]
  );
  const mobileDirty = useMemo(
    () => !areBoardThemesEqual(draftProfiles.mobile, baseProfiles.mobile),
    [baseProfiles.mobile, draftProfiles.mobile]
  );
  const hasUnsavedChanges = useMemo(
    () => !areBoardThemeProfilesEqual(draftProfiles, baseProfiles),
    [baseProfiles, draftProfiles]
  );

  const updateNumberField = (key: NumericThemeKey, value: number) => {
    hasLocalEditsRef.current = true;
    setSaveError(null);
    setSaveNotice(null);
    setDraftTheme((prev) =>
      sanitizeBoardThemeConfig({
        ...prev,
        [key]: value,
      })
    );
  };

  const updateSharedAvatarSize = (
    key: 'desktopAvatarSizePx' | 'mobileAvatarSizePx',
    value: number
  ) => {
    hasLocalEditsRef.current = true;
    setSaveError(null);
    setSaveNotice(null);
    setDraftProfiles((prev) => ({
      desktop: sanitizeBoardThemeConfig({
        ...prev.desktop,
        [key]: value,
      }),
      mobile: sanitizeBoardThemeConfig({
        ...prev.mobile,
        [key]: value,
      }),
    }));
  };

  const updateColorField = (key: ColorThemeKey, value: string) => {
    hasLocalEditsRef.current = true;
    setSaveError(null);
    setSaveNotice(null);
    setDraftTheme((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const updateCheckerStyle = (checkerStyle: CheckerStyle) => {
    hasLocalEditsRef.current = true;
    setSaveError(null);
    setSaveNotice(null);
    setDraftTheme((prev) => ({
      ...prev,
      checkerStyle,
    }));
  };

  const updateDiceStyle = (diceStyle: DiceStyle) => {
    hasLocalEditsRef.current = true;
    setSaveError(null);
    setSaveNotice(null);
    setDraftTheme((prev) => ({
      ...prev,
      diceStyle,
    }));
  };

  const updateDiceAnimationType = (diceAnimationType: DiceAnimationType) => {
    hasLocalEditsRef.current = true;
    setSaveError(null);
    setSaveNotice(null);
    setDraftTheme((prev) => ({
      ...prev,
      diceAnimationType,
    }));
  };

  const handleTestCheckerMove = () => {
    if (previewCheckerAnimating) return;
    unlockAudioNow();
    const stepIdx = previewCheckerStepRef.current;
    const fromPt = PREVIEW_CHECKER_ROUTE[stepIdx % PREVIEW_CHECKER_ROUTE.length];
    const toPt = PREVIEW_CHECKER_ROUTE[(stepIdx + 1) % PREVIEW_CHECKER_ROUTE.length];
    previewCheckerStepRef.current = (stepIdx + 1) % PREVIEW_CHECKER_ROUTE.length;

    setPreviewState((prev) => {
      const nextPoints = prev.points.map((p) => ({ ...p }));
      const src = nextPoints[fromPt];
      if (!src || src.owner !== 'white' || src.count < 1) {
        return buildThemePreviewBoardState();
      }
      src.count -= 1;
      if (src.count <= 0) {
        src.owner = null;
        src.count = 0;
      }
      const dst = nextPoints[toPt];
      if (dst.owner === 'white') {
        dst.count += 1;
      } else {
        dst.owner = 'white';
        dst.count = 1;
      }
      return {
        ...prev,
        points: nextPoints,
      };
    });
  };

  const handleTestDiceRoll = () => {
    if (previewDiceTimerRef.current !== null) {
      window.clearTimeout(previewDiceTimerRef.current);
      previewDiceTimerRef.current = null;
    }

    const [d1, d2] = rollDicePair();
    const durationMs = draftTheme.diceAnimationDurationMs;
    const slots =
      d1 === d2
        ? [
            { value: d1, used: false },
            { value: d1, used: false },
            { value: d1, used: false },
            { value: d1, used: false },
          ]
        : [
            { value: d1, used: false },
            { value: d2, used: false },
          ];

    setPreviewState((prev) => ({
      ...prev,
      currentPlayer: previewSide,
      dice: [d1, d2],
      diceSlots: slots,
    }));
    setPreviewDiceNonce((n) => n + 1);
    setPreviewDiceRolling(true);
    previewDiceRollSound(draftTheme.diceSoundUrl, durationMs);

    previewDiceTimerRef.current = window.setTimeout(() => {
      setPreviewDiceRolling(false);
      previewDiceTimerRef.current = null;
    }, durationMs);
  };

  const previewLayoutMetrics = useMemo(
    () => computeBoardLayoutMetrics(draftTheme, activeDevice),
    [draftTheme, activeDevice]
  );

  const previewDesktopAvatarPx =
    draftProfiles.desktop.desktopAvatarSizePx ??
    BOARD_THEME_BOUNDS.desktopAvatarSizePx.defaultVal;
  const previewMobileAvatarPx =
    draftProfiles.mobile.mobileAvatarSizePx ??
    BOARD_THEME_BOUNDS.mobileAvatarSizePx.defaultVal;

  const previewEnvCssVars = useMemo<Record<string, string>>(
    () => ({
      ...deriveAppThemeCssVars(draftTheme),
      ...previewLayoutMetrics.cssVars,
      '--avatar-size-desktop': `${previewDesktopAvatarPx}px`,
      '--avatar-size-mobile': `${previewMobileAvatarPx}px`,
      '--avatar-size':
        activeDevice === 'mobile'
          ? `${previewMobileAvatarPx}px`
          : `${previewDesktopAvatarPx}px`,
    }),
    [
      activeDevice,
      draftTheme,
      previewDesktopAvatarPx,
      previewLayoutMetrics,
      previewMobileAvatarPx,
    ]
  );

  const handleDiceSoundUrlChange = (rawUrl: string) => {
    setSoundUrlInput(rawUrl);
    setSoundError(null);
    setSaveError(null);
    setSaveNotice(null);
    const trimmed = rawUrl.trim();
    if (trimmed === '') {
      hasLocalEditsRef.current = true;
      setUploadedSoundName(null);
      setDraftTheme((prev) => ({ ...prev, diceSoundUrl: '' }), { shareAudio: true });
      return;
    }
    if (!trimmed.toLowerCase().startsWith('https://')) {
      setSoundError('Укажите корректную HTTPS-ссылку (https://...) на аудиофайл.');
      return;
    }
    if (!isValidDiceSoundUrl(trimmed)) {
      setSoundError('Некорректный или слишком длинный URL аудиофайла.');
      return;
    }
    hasLocalEditsRef.current = true;
    setUploadedSoundName(null);
    setDraftTheme((prev) => ({ ...prev, diceSoundUrl: trimmed }), { shareAudio: true });
  };

  const handleDiceSoundFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSoundError(null);
    setSaveError(null);
    setSaveNotice(null);

    const ext = file.name.toLowerCase().split('.').pop() ?? '';
    const allowedExt = ['mp3', 'wav', 'ogg', 'webm', 'm4a', 'aac'];
    const isAudioMime =
      file.type.startsWith('audio/') || allowedExt.includes(ext);
    if (!isAudioMime) {
      setSoundError('Поддерживаются аудиофайлы .mp3, .wav и .ogg.');
      return;
    }
    if (file.size > MAX_DICE_SOUND_FILE_BYTES) {
      setSoundError(
        `Файл слишком большой (${Math.round(file.size / 1024)} КБ). Максимум — ${Math.round(
          MAX_DICE_SOUND_FILE_BYTES / 1024
        )} КБ для сохранения в Firestore, либо укажите HTTPS-ссылку.`
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result || !isValidDiceSoundUrl(result)) {
        setSoundError(
          'Не удалось подготовить аудиофайл. Используйте .mp3, .wav или .ogg до 450 КБ.'
        );
        return;
      }
      hasLocalEditsRef.current = true;
      setSoundUrlInput('');
      setUploadedSoundName(`${file.name} (${Math.max(1, Math.round(file.size / 1024))} КБ)`);
      setDraftTheme((prev) => ({ ...prev, diceSoundUrl: result }), { shareAudio: true });
    };
    reader.onerror = () => {
      setSoundError('Ошибка чтения аудиофайла.');
    };
    reader.readAsDataURL(file);
  };

  const handleResetDiceSound = () => {
    hasLocalEditsRef.current = true;
    setSoundUrlInput('');
    setUploadedSoundName(null);
    setSoundError(null);
    setSaveError(null);
    setSaveNotice(null);
    setDraftTheme((prev) => ({ ...prev, diceSoundUrl: '' }), { shareAudio: true });
  };

  const handleCheckerSoundUrlChange = (rawUrl: string) => {
    setCheckerSoundUrlInput(rawUrl);
    setCheckerSoundError(null);
    setSaveError(null);
    setSaveNotice(null);
    const trimmed = rawUrl.trim();
    if (trimmed === '') {
      hasLocalEditsRef.current = true;
      setUploadedCheckerSoundName(null);
      setDraftTheme((prev) => ({ ...prev, checkerSoundUrl: '' }), { shareAudio: true });
      return;
    }
    if (!trimmed.toLowerCase().startsWith('https://')) {
      setCheckerSoundError(
        'Укажите корректную HTTPS-ссылку (https://...) на аудиофайл.'
      );
      return;
    }
    if (!isValidCheckerSoundUrl(trimmed)) {
      setCheckerSoundError('Некорректный или слишком длинный URL аудиофайла.');
      return;
    }
    hasLocalEditsRef.current = true;
    setUploadedCheckerSoundName(null);
    setDraftTheme((prev) => ({ ...prev, checkerSoundUrl: trimmed }), { shareAudio: true });
  };

  const handleCheckerSoundFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCheckerSoundError(null);
    setSaveError(null);
    setSaveNotice(null);

    const ext = file.name.toLowerCase().split('.').pop() ?? '';
    const allowedExt = ['mp3', 'wav', 'ogg', 'webm', 'm4a', 'aac'];
    const isAudioMime =
      file.type.startsWith('audio/') || allowedExt.includes(ext);
    if (!isAudioMime) {
      setCheckerSoundError('Поддерживаются аудиофайлы .mp3, .wav и .ogg.');
      return;
    }
    if (file.size > MAX_CHECKER_SOUND_FILE_BYTES) {
      setCheckerSoundError(
        `Файл слишком большой (${Math.round(file.size / 1024)} КБ). Максимум — ${Math.round(
          MAX_CHECKER_SOUND_FILE_BYTES / 1024
        )} КБ для сохранения в Firestore, либо укажите HTTPS-ссылку.`
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result || !isValidCheckerSoundUrl(result)) {
        setCheckerSoundError(
          'Не удалось подготовить аудиофайл. Используйте .mp3, .wav или .ogg до 200 КБ.'
        );
        return;
      }
      hasLocalEditsRef.current = true;
      setCheckerSoundUrlInput('');
      setUploadedCheckerSoundName(
        `${file.name} (${Math.max(1, Math.round(file.size / 1024))} КБ)`
      );
      setDraftTheme((prev) => ({ ...prev, checkerSoundUrl: result }), { shareAudio: true });
    };
    reader.onerror = () => {
      setCheckerSoundError('Ошибка чтения аудиофайла.');
    };
    reader.readAsDataURL(file);
  };

  const handleResetCheckerSound = () => {
    hasLocalEditsRef.current = true;
    setCheckerSoundUrlInput('');
    setUploadedCheckerSoundName(null);
    setCheckerSoundError(null);
    setSaveError(null);
    setSaveNotice(null);
    setDraftTheme((prev) => ({ ...prev, checkerSoundUrl: '' }), { shareAudio: true });
  };

  const handleApplyPreset = (presetTheme: BoardThemeConfig, label: string) => {
    hasLocalEditsRef.current = true;
    setSaveError(null);
    setDraftTheme((prev) =>
      sanitizeBoardThemeConfig({
        ...presetTheme,
        diceSizePercent: prev.diceSizePercent,
        checkerAnimationDurationMs: prev.checkerAnimationDurationMs,
        diceAnimationType: prev.diceAnimationType,
        diceAnimationDurationMs: prev.diceAnimationDurationMs,
        diceSoundUrl: prev.diceSoundUrl,
        checkerSoundUrl: prev.checkerSoundUrl,
      })
    );
    setSaveNotice(
      `Выбран пресет «${label}» в предпросмотре. Нажмите «Сохранить и применить для всех», чтобы записать в Firestore.`
    );
  };

  const handleResetDefault = () => {
    hasLocalEditsRef.current = true;
    setSaveError(null);
    const defaultForDevice = getDefaultBoardThemeForDevice(activeDevice);
    setDraftProfiles((prev) => ({
      ...prev,
      [activeDevice]: {
        ...defaultForDevice,
        // Keep shared custom sounds intact when resetting layout geometry
        diceSoundUrl: prev.desktop.diceSoundUrl,
        checkerSoundUrl: prev.desktop.checkerSoundUrl,
      },
    }));
    const otherLabel =
      activeDevice === 'mobile' ? t('designDeviceDesktop') : t('designDeviceMobile');
    setSaveNotice(
      `Сброшен профиль «${activeDeviceLabel}» в предпросмотре (профиль «${otherLabel}» не изменён). Нажмите «Сохранить и применить для всех», чтобы записать.`
    );
  };

  const handleSaveAndApply = async (): Promise<boolean> => {
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    const audioChanged =
      draftProfiles.desktop.diceSoundUrl !== baseProfiles.desktop.diceSoundUrl ||
      draftProfiles.desktop.checkerSoundUrl !== baseProfiles.desktop.checkerSoundUrl ||
      draftProfiles.mobile.diceSoundUrl !== baseProfiles.mobile.diceSoundUrl ||
      draftProfiles.mobile.checkerSoundUrl !== baseProfiles.mobile.checkerSoundUrl;
    const onlyDesktopDirty = desktopDirty && !mobileDirty;
    const onlyMobileDirty = mobileDirty && !desktopDirty;
    const scopeLabel =
      desktopDirty && mobileDirty
        ? 'ПК + Mobile'
        : onlyMobileDirty
          ? 'Mobile'
          : onlyDesktopDirty
            ? 'ПК'
            : activeDeviceLabel;
    try {
      const savedProfiles = onlyMobileDirty || onlyDesktopDirty
        ? await saveBoardThemeProfile({
            profile: onlyMobileDirty ? 'mobile' : 'desktop',
            theme: onlyMobileDirty ? draftProfiles.mobile : draftProfiles.desktop,
            currentProfiles: draftProfiles,
            adminUid: currentUid,
            isFirebase,
            mergeWithLatest: true,
            syncSharedAudio: audioChanged,
          })
        : await saveBoardThemeProfiles({
            profiles: draftProfiles,
            adminUid: currentUid,
            isFirebase,
            updatedScopeLabel: scopeLabel,
          });
      hasLocalEditsRef.current = false;
      setDraftProfiles(savedProfiles);
      onProfilesApplied?.(savedProfiles);
      onThemeApplied?.(savedProfiles.desktop);
      setSaveNotice(
        isFirebase
          ? `Сохранено в Firestore [${scopeLabel}] — настройки ПК и Mobile применены без перезаписи другого профиля.`
          : `Сохранено локально [${scopeLabel}] (Firebase не подключён).`
      );
      return true;
    } catch (err) {
      setSaveError(formatFirestoreSaveError(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleCopyFirestoreRules = async () => {
    setRulesCopyBusy(true);
    setRulesCopied(false);
    try {
      const mod = await import('../../firestore.rules?raw');
      const rulesText = typeof mod.default === 'string' ? mod.default : '';
      if (!rulesText.startsWith("rules_version = '2';")) {
        throw new Error('Не удалось загрузить корректный файл firestore.rules.');
      }
      let copied = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(rulesText);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied && typeof document !== 'undefined') {
        try {
          const ta = document.createElement('textarea');
          ta.value = rulesText;
          ta.setAttribute('readonly', '');
          ta.className = 'fixed -left-[9999px] top-0';
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          copied = document.execCommand('copy');
          document.body.removeChild(ta);
        } catch {
          copied = false;
        }
      }
      if (copied) {
        setRulesCopied(true);
        setRulesFallbackText(null);
        setSaveNotice(
          'firestore.rules скопирован! В Firebase Console (inardi-df7fc → (default) → Rules) нажмите Ctrl+A → Delete → Ctrl+V → Publish.'
        );
        window.setTimeout(() => setRulesCopied(false), 3000);
      } else {
        setRulesFallbackText(rulesText);
        setSaveNotice(
          'Выделите весь текст в поле ниже (Ctrl+A → Ctrl+C) и вставьте в Firebase Console → (default) → Rules.'
        );
      }
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Не удалось прочитать файл firestore.rules.'
      );
    } finally {
      setRulesCopyBusy(false);
    }
  };

  useEffect(() => {
    onExternalStateChange?.({
      dirty: hasUnsavedChanges,
      desktopDirty,
      mobileDirty,
      activeDevice,
      saving,
      showMoveBadges: Boolean(draftTheme.showMoveBadges),
      showPointNumbers: Boolean(draftTheme.showPointNumbers),
      showRailGroove: Boolean(draftTheme.showRailGroove),
      saveError,
      saveNotice,
    });
  }, [
    activeDevice,
    desktopDirty,
    draftTheme.showMoveBadges,
    draftTheme.showPointNumbers,
    draftTheme.showRailGroove,
    hasUnsavedChanges,
    mobileDirty,
    onExternalStateChange,
    saveError,
    saveNotice,
    saving,
  ]);

  useImperativeHandle(
    ref,
    () => ({
      save: handleSaveAndApply,
      reset: handleResetDefault,
      setActiveDevice: (device: BoardThemeDevice) => {
        setActiveDevice(device);
        setSaveNotice(null);
        setSaveError(null);
      },
      setBooleanFlag: (key: BoardRuleFlagKey, value: boolean) => {
        hasLocalEditsRef.current = true;
        setSaveError(null);
        setSaveNotice(null);
        setDraftTheme((prev) => ({
          ...prev,
          [key]: value,
        }));
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeDevice, desktopDirty, draftProfiles, mobileDirty, currentUid, isFirebase]
  );

  return (
    <section
      className={
        embedded
          ? 'space-y-3.5'
          : 'rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 sm:p-4 space-y-3.5'
      }
      data-testid="admin-design-panel"
    >
      {/* Compact Single-Line Toolbar: Title + [ПК | Mobile] + Reset + Save */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-3 border-b border-[var(--color-border-subtle)]">
        {!embedded ? (
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
              <h2 className="font-display text-base sm:text-lg font-bold text-[var(--color-text)] truncate">
                {t('designTitle')}
              </h2>
            </div>
            <p className="text-[11px] text-[var(--color-text-dim)] mt-0.5 truncate">
              {t('designSubtitle')}
            </p>
          </div>
        ) : (
          <div className="text-xs text-[var(--color-text-muted)]">
            Профиль геометрии и посадки фишек:{' '}
            <span className="font-bold text-[var(--color-accent)]">
              {activeDevice === 'mobile' ? 'Mobile / Telegram Mini App' : 'ПК (десктоп)'}
            </span>
          </div>
        )}

        <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full shrink-0">
          {/* Segmented Device Profile Switcher: ПК | Mobile */}
          <div
            role="tablist"
            aria-label="Профиль устройства"
            data-testid="design-device-toggle"
            className="inline-flex items-center rounded-lg border border-[var(--color-accent-border)]/60 bg-[var(--color-surface-subtle)] p-0.5 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeDevice === 'desktop'}
              onClick={() => {
                setActiveDevice('desktop');
                setSaveNotice(null);
              }}
              data-testid="design-device-desktop"
              className={`inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeDevice === 'desktop'
                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] shadow-sm'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text)]'
              }`}
            >
              <Monitor className="w-3.5 h-3.5 shrink-0" />
              <span>{t('designDeviceDesktop')}</span>
              {desktopDirty && (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    activeDevice === 'desktop' ? 'bg-[var(--color-accent-text)]' : 'bg-[var(--color-accent)]'
                  }`}
                  aria-label="Есть изменения"
                />
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeDevice === 'mobile'}
              onClick={() => {
                setActiveDevice('mobile');
                setSaveNotice(null);
              }}
              data-testid="design-device-mobile"
              className={`inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeDevice === 'mobile'
                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] shadow-sm'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text)]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>{t('designDeviceMobile')}</span>
              {mobileDirty && (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    activeDevice === 'mobile' ? 'bg-[var(--color-accent-text)]' : 'bg-[var(--color-accent)]'
                  }`}
                  aria-label="Есть изменения"
                />
              )}
            </button>
          </div>

          {!embedded && (
            <>
              <button
                type="button"
                onClick={handleResetDefault}
                disabled={saving}
                data-testid="design-reset-btn"
                title={`${t('designResetDefault')} (${activeDeviceLabel})`}
                className="inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50 text-xs font-semibold text-[var(--color-text-secondary)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                <span>{`Сбросить (${activeDeviceLabel})`}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveAndApply()}
                disabled={saving}
                data-testid="design-save-btn"
                className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 text-xs font-bold text-[var(--color-accent-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {saving ? t('designSaving') : t('designSaveAll')}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Subtle PC vs Mobile Geometry Comparison Bar */}
      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] px-3 py-1.5 text-[11px] font-mono-tabular text-[var(--color-text-muted)]"
        data-testid="design-profile-comparison"
      >
        <span className={activeDevice === 'desktop' ? 'text-[var(--color-accent)] font-bold' : ''}>
          ПК: бар {draftProfiles.desktop.barWidthPx}px · шаг {draftProfiles.desktop.checkerStepPercent}% · стопка {draftProfiles.desktop.maxStackHeightPercent}% · рамка {draftProfiles.desktop.frameWidthPx}px
        </span>
        <span className="text-white/15 hidden sm:inline">|</span>
        <span className={activeDevice === 'mobile' ? 'text-[var(--color-accent)] font-bold' : ''}>
          Mobile: бар {draftProfiles.mobile.barWidthPx}px · шаг {draftProfiles.mobile.checkerStepPercent}% · стопка {draftProfiles.mobile.maxStackHeightPercent}% · рамка {draftProfiles.mobile.frameWidthPx}px
        </span>
      </div>

      {/* 1-Click Presets Row */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
          <Sparkles className="w-3.5 h-3.5 text-[var(--color-accent)]" />
          <span>{t('designPresetsTitle')}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {BOARD_THEME_PRESETS.map((preset) => {
            const isSelected = areBoardThemesEqual(draftTheme, preset.theme);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset.theme, preset.label)}
                data-testid={`design-preset-${preset.id}`}
                className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] hover:border-[var(--color-border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-bold text-[var(--color-text)]">
                    {preset.label}
                  </span>
                  <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
                    <span
                      className="w-3.5 h-3.5 rounded-sm border border-black/40"
                      style={{ backgroundColor: preset.theme.frameColor }}
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-sm border border-black/40"
                      style={{ backgroundColor: preset.theme.fieldColor }}
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-sm border border-black/40"
                      style={{ backgroundColor: preset.theme.oddPointColor }}
                    />
                  </div>
                </div>
                <p className="text-[11px] text-[var(--color-text-dim)] mt-1">{preset.subtitle}</p>
              </button>
            );
          })}
        </div>
      </div>

      {saveError && (
        <div
          className="rounded-xl border border-[#8e3b33] bg-[#2a1412] px-4 py-3 text-xs font-semibold text-[#fca5a5] space-y-2.5"
          role="alert"
          data-testid="design-error-banner"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#f87171]" />
            <span className="break-words">{saveError}</span>
          </div>
          {saveError.includes('permission-denied') && (
            <div className="flex flex-wrap items-center gap-2 pl-6">
              <button
                type="button"
                onClick={handleCopyFirestoreRules}
                disabled={rulesCopyBusy}
                data-testid="design-copy-rules-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6b36c]/45 bg-[#1d3126] px-3 py-1.5 text-[11px] font-bold text-[#f3dfb0] hover:bg-[#264132] disabled:opacity-60 cursor-pointer"
              >
                {rulesCopied ? (
                  <Check className="w-3.5 h-3.5 text-[#86efac]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {rulesCopied ? 'Скопировано!' : 'Скопировать firestore.rules'}
              </button>
              <a
                href={FIRESTORE_RULES_CONSOLE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6b36c]/30 bg-black/25 px-3 py-1.5 text-[11px] font-semibold text-[#f3dfb0] hover:bg-black/40"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Открыть Rules в Firebase Console
              </a>
            </div>
          )}
          {rulesFallbackText && (
            <div className="pl-6 space-y-1">
              <div className="text-[11px] text-[#f3dfb0]/80">
                Нажмите внутри поля → Ctrl+A → Ctrl+C:
              </div>
              <textarea
                readOnly
                value={rulesFallbackText}
                onFocus={(e) => e.currentTarget.select()}
                rows={4}
                className="w-full rounded-lg border border-[#d6b36c]/30 bg-black/40 p-2 font-mono text-[10px] text-[#f3dfb0]"
              />
            </div>
          )}
        </div>
      )}
      {saveNotice && (
        <div
          className="rounded-xl border border-[#2c5e3b] bg-[#132619] px-4 py-3 text-xs font-semibold text-[#86efac] flex items-center gap-2"
          role="status"
          data-testid="design-notice-banner"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{saveNotice}</span>
        </div>
      )}

      {/* Split Workspace: Live Preview (Top on mobile, Sticky Right on desktop) + Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_1.15fr] gap-4 sm:gap-5 items-start">
        {/* Controls Column */}
        <div className="space-y-4 order-2 xl:order-1 min-w-0">
          {/* Card 1: Checker Stacking & Relief */}
          <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--color-accent)]">
              Размеры и посадка фишек
            </h3>
            {CHECKER_SLIDERS.map((slider) => {
              const bounds = BOARD_THEME_BOUNDS[slider.key];
              const value = draftTheme[slider.key];
              return (
                <div key={slider.key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label
                      htmlFor={`slider-${slider.key}`}
                      className="font-medium text-[var(--color-text-secondary)]"
                    >
                      {slider.label}
                    </label>
                    <span className="font-mono-tabular font-bold text-[var(--color-accent)] shrink-0">
                      {value}
                      {slider.unit}
                    </span>
                  </div>
                  <input
                    id={`slider-${slider.key}`}
                    type="range"
                    min={bounds.min}
                    max={bounds.max}
                    step={1}
                    value={value}
                    onChange={(e) =>
                      updateNumberField(slider.key, Number(e.target.value))
                    }
                    data-testid={`design-slider-${slider.key}`}
                    className="admin-range w-full cursor-pointer"
                  />
                  {slider.hint && (
                    <p className="text-[11px] text-[var(--color-text-dim)]">{slider.hint}</p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Card 2: Points, Rail Groove & Frame Geometry */}
          <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--color-accent)]">
              Пункты, лунки и рамка доски
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pb-1">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5 min-h-[48px] text-xs sm:text-sm cursor-pointer">
                <span className="font-medium text-[var(--color-text-secondary)]">
                  Тёмная полоса-паз у борта
                </span>
                <input
                  type="checkbox"
                  checked={draftTheme.showRailGroove}
                  onChange={(e) => {
                    hasLocalEditsRef.current = true;
                    setSaveError(null);
                    setSaveNotice(null);
                    setDraftTheme((prev) => ({
                      ...prev,
                      showRailGroove: e.target.checked,
                    }));
                  }}
                  data-testid="design-toggle-groove"
                  className="w-5 h-5 shrink-0 accent-[var(--color-accent)] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5 min-h-[48px] text-xs sm:text-sm cursor-pointer">
                <span className="font-medium text-[var(--color-text-secondary)]">
                  Номера пунктов (1–24)
                </span>
                <input
                  type="checkbox"
                  checked={draftTheme.showPointNumbers}
                  onChange={(e) => {
                    hasLocalEditsRef.current = true;
                    setSaveError(null);
                    setSaveNotice(null);
                    setDraftTheme((prev) => ({
                      ...prev,
                      showPointNumbers: e.target.checked,
                    }));
                  }}
                  data-testid="design-toggle-numbers"
                  className="w-5 h-5 shrink-0 accent-[var(--color-accent)] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5 min-h-[48px] text-xs sm:text-sm cursor-pointer sm:col-span-2">
                <span className="font-medium text-[var(--color-text-secondary)]">
                  Цифры шага (+3 / +5)
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(draftTheme.showMoveBadges)}
                  onChange={(e) => {
                    hasLocalEditsRef.current = true;
                    setSaveError(null);
                    setSaveNotice(null);
                    setDraftTheme((prev) => ({
                      ...prev,
                      showMoveBadges: e.target.checked,
                    }));
                  }}
                  data-testid="design-toggle-move-badges"
                  className="w-5 h-5 shrink-0 accent-[var(--color-accent)] cursor-pointer"
                />
              </label>
            </div>

            {GEOMETRY_SLIDERS.map((slider) => {
              const bounds = BOARD_THEME_BOUNDS[slider.key];
              const value = draftTheme[slider.key] ?? bounds.defaultVal;
              const isGrooveDisabled =
                slider.key === 'railGrooveHeightPx' && !draftTheme.showRailGroove;
              return (
                <div
                  key={slider.key}
                  className={`space-y-1 ${isGrooveDisabled ? 'opacity-45' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label
                      htmlFor={`slider-${slider.key}`}
                      className="font-medium text-[var(--color-text-secondary)]"
                    >
                      {slider.label}
                    </label>
                    {slider.key === 'borneOffTrayHeight' ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <input
                          type="number"
                          min={bounds.min}
                          max={bounds.max}
                          step={1}
                          value={value}
                          onChange={(e) => {
                            const next = Number(e.target.value);
                            if (Number.isFinite(next)) {
                              updateNumberField(slider.key, next);
                            }
                          }}
                          aria-label={slider.label}
                          data-testid={`design-input-${slider.key}`}
                          className="w-14 px-1.5 py-0.5 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] text-right font-mono-tabular text-xs font-bold text-[var(--color-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
                        />
                        <span className="font-mono-tabular text-[11px] text-[var(--color-text-muted)]">
                          {slider.unit}
                        </span>
                      </div>
                    ) : (
                      <span className="font-mono-tabular font-bold text-[var(--color-accent)] shrink-0">
                        {value}
                        {slider.unit}
                      </span>
                    )}
                  </div>
                  <input
                    id={`slider-${slider.key}`}
                    type="range"
                    min={bounds.min}
                    max={bounds.max}
                    step={1}
                    disabled={isGrooveDisabled}
                    value={value}
                    onChange={(e) =>
                      updateNumberField(slider.key, Number(e.target.value))
                    }
                    data-testid={`design-slider-${slider.key}`}
                    className="admin-range w-full cursor-pointer disabled:cursor-not-allowed"
                  />
                  {slider.hint && (
                    <p className="text-[11px] text-[var(--color-text-dim)]">{slider.hint}</p>
                  )}
                </div>
              );
            })}

            <div className="pt-3 mt-1 border-t border-[var(--color-border-subtle)] space-y-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-accent)]">
                Размер аватаров игроков
              </div>
              {(
                [
                  {
                    key: 'desktopAvatarSizePx' as const,
                    label: 'Размер аватара (ПК / широкий экран)',
                    hint: 'Применяется на экранах от 1024 px (40–100 px)',
                  },
                  {
                    key: 'mobileAvatarSizePx' as const,
                    label: 'Размер аватара (Мобильный / Telegram Mini App)',
                    hint: 'Применяется на узких экранах и в Telegram Mini App (32–72 px)',
                  },
                ] as const
              ).map((item) => {
                const bounds = BOARD_THEME_BOUNDS[item.key];
                const value = draftProfiles.desktop[item.key] ?? bounds.defaultVal;
                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <label
                        htmlFor={`slider-${item.key}`}
                        className="font-medium text-[var(--color-text-secondary)]"
                      >
                        {item.label}
                      </label>
                      <div className="flex items-center gap-1 shrink-0">
                        <input
                          type="number"
                          min={bounds.min}
                          max={bounds.max}
                          step={1}
                          value={value}
                          onChange={(e) => {
                            const next = Number(e.target.value);
                            if (Number.isFinite(next)) {
                              updateSharedAvatarSize(item.key, next);
                            }
                          }}
                          aria-label={item.label}
                          data-testid={`design-input-${item.key}`}
                          className="w-14 px-1.5 py-0.5 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] text-right font-mono-tabular text-xs font-bold text-[var(--color-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
                        />
                        <span className="font-mono-tabular text-[11px] text-[var(--color-text-muted)]">
                          px
                        </span>
                      </div>
                    </div>
                    <input
                      id={`slider-${item.key}`}
                      type="range"
                      min={bounds.min}
                      max={bounds.max}
                      step={1}
                      value={value}
                      onChange={(e) =>
                        updateSharedAvatarSize(item.key, Number(e.target.value))
                      }
                      data-testid={`design-slider-${item.key}`}
                      className="admin-range w-full cursor-pointer"
                    />
                    <p className="text-[11px] text-[var(--color-text-dim)]">{item.hint}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Card 3: Checker Style & Dice Style (3 options each with live previews) */}
          <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-4 space-y-4">
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--color-accent)]">
                {t('designCheckerStyleTitle')}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {CHECKER_STYLE_OPTIONS.map((opt) => {
                  const selected = draftTheme.checkerStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateCheckerStyle(opt.id)}
                      data-testid={`design-checker-style-${opt.id}`}
                      className={`rounded-xl border p-3 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2.5 ${
                        selected
                          ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)]'
                          : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] hover:border-[var(--color-border-strong)]'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-2.5 py-1.5 rounded-lg bg-[var(--color-surface-subtle)]/80 border border-[var(--color-border-subtle)]">
                        <CheckerPiece
                          owner="white"
                          diameterPx={32}
                          outerColor={draftTheme.whiteCheckerColor}
                          innerColor={draftTheme.whiteCheckerInnerColor}
                          reliefDepth={draftTheme.checkerReliefDepth}
                          checkerStyle={opt.id}
                        />
                        <CheckerPiece
                          owner="black"
                          diameterPx={32}
                          outerColor={draftTheme.blackCheckerColor}
                          innerColor={draftTheme.blackCheckerInnerColor}
                          reliefDepth={draftTheme.checkerReliefDepth}
                          checkerStyle={opt.id}
                        />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-[var(--color-text)]">
                          {t(opt.titleKey)}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-dim)] leading-snug mt-0.5">
                          {t(opt.descKey)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-[var(--color-border-subtle)] space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--color-accent)]">
                {t('designDiceStyleTitle')}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {DICE_STYLE_OPTIONS.map((opt) => {
                  const selected = draftTheme.diceStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateDiceStyle(opt.id)}
                      data-testid={`design-dice-style-${opt.id}`}
                      className={`rounded-xl border p-3 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2.5 ${
                        selected
                          ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)]'
                          : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] hover:border-[var(--color-border-strong)]'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-2 py-2 rounded-lg bg-[var(--color-surface-subtle)]/80 border border-[var(--color-border-subtle)]">
                        <DieFace value={5} compact diceStyle={opt.id} />
                        <DieFace value={1} compact diceStyle={opt.id} />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-[var(--color-text)]">
                          {t(opt.titleKey)}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-dim)] leading-snug mt-0.5">
                          {t(opt.descKey)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Dice size slider (60%..160%, 100% = standard) */}
              <div className="pt-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label
                    htmlFor="slider-diceSizePercent"
                    className="font-medium text-[var(--color-text-secondary)]"
                  >
                    Размер заров (кубиков)
                  </label>
                  <span
                    className="font-mono-tabular font-bold text-[var(--color-accent)] shrink-0"
                    data-testid="design-dice-size-value"
                  >
                    {draftTheme.diceSizePercent}%
                  </span>
                </div>
                <input
                  id="slider-diceSizePercent"
                  type="range"
                  min={BOARD_THEME_BOUNDS.diceSizePercent.min}
                  max={BOARD_THEME_BOUNDS.diceSizePercent.max}
                  step={1}
                  value={draftTheme.diceSizePercent}
                  onChange={(e) =>
                    updateNumberField('diceSizePercent', Number(e.target.value))
                  }
                  data-testid="design-slider-diceSizePercent"
                  className="admin-range w-full cursor-pointer"
                />
                <p className="text-[11px] text-[var(--color-text-dim)]">
                  60% — компактные · 100% — стандарт · 160% — крупные (тень и разброс подстраиваются автоматически)
                </p>
              </div>
            </div>
          </div>

          {/* Card 3.5: Checker & Dice Animations + Synchronized Dice Sound */}
          <div
            className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-4 space-y-4"
            data-testid="design-animation-sound-card"
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--color-accent)]">
              Анимация фишек, заров и звук
            </h3>

            {/* Checker movement speed slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label
                  htmlFor="slider-checkerAnimationDurationMs"
                  className="font-medium text-[var(--color-text-secondary)]"
                >
                  Скорость движения фишек
                </label>
                <span
                  className="font-mono-tabular font-bold text-[var(--color-accent)] shrink-0"
                  data-testid="design-animation-speed-value"
                >
                  {draftTheme.checkerAnimationDurationMs} мс
                </span>
              </div>
              <input
                id="slider-checkerAnimationDurationMs"
                type="range"
                min={BOARD_THEME_BOUNDS.checkerAnimationDurationMs.min}
                max={BOARD_THEME_BOUNDS.checkerAnimationDurationMs.max}
                step={10}
                value={draftTheme.checkerAnimationDurationMs}
                onChange={(e) =>
                  updateNumberField(
                    'checkerAnimationDurationMs',
                    Number(e.target.value)
                  )
                }
                data-testid="design-slider-checkerAnimationDurationMs"
                className="admin-range w-full cursor-pointer"
              />
              <p className="text-[11px] text-[var(--color-text-dim)]">
                100 мс — очень быстро · 280 мс — оптимально · 1000 мс — плавно и медленно
              </p>
            </div>

            {/* Dice roll animation type (3 modes) & duration slider */}
            <div className="pt-3 border-t border-[var(--color-border-subtle)] space-y-3">
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--color-text-secondary)] inline-flex items-center gap-1.5">
                  <Dices className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  <span>Тип анимации броска заров</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {DICE_ANIMATION_OPTIONS.map((opt) => {
                    const selected = draftTheme.diceAnimationType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateDiceAnimationType(opt.id)}
                        data-testid={`design-dice-anim-${opt.id}`}
                        className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)]'
                            : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] hover:border-[var(--color-border-strong)]'
                        }`}
                      >
                        <div className="text-xs font-bold text-[var(--color-text)] leading-snug">
                          {opt.title}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-dim)] leading-snug mt-0.5">
                          {opt.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label
                    htmlFor="slider-diceAnimationDurationMs"
                    className="font-medium text-[var(--color-text-secondary)]"
                  >
                    Длительность прокручивания заров
                  </label>
                  <span
                    className="font-mono-tabular font-bold text-[var(--color-accent)] shrink-0"
                    data-testid="design-dice-duration-value"
                  >
                    {draftTheme.diceAnimationDurationMs} мс
                  </span>
                </div>
                <input
                  id="slider-diceAnimationDurationMs"
                  type="range"
                  min={BOARD_THEME_BOUNDS.diceAnimationDurationMs.min}
                  max={BOARD_THEME_BOUNDS.diceAnimationDurationMs.max}
                  step={50}
                  value={draftTheme.diceAnimationDurationMs}
                  onChange={(e) =>
                    updateNumberField(
                      'diceAnimationDurationMs',
                      Number(e.target.value)
                    )
                  }
                  data-testid="design-slider-diceAnimationDurationMs"
                  className="admin-range w-full cursor-pointer"
                />
                <p className="text-[11px] text-[var(--color-text-dim)]">
                  400 мс — резкий бросок · 750 мс — стандарт · 2500 мс — долгое вращение. Звук автоматически синхронизируется с этой длительностью.
                </p>
              </div>
            </div>

            {/* Dice roll sound customization */}
            <div className="pt-3 border-t border-[var(--color-border-subtle)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--color-text-secondary)] inline-flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  <span>Звук броска кубиков (заров)</span>
                </span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                    draftTheme.diceSoundUrl
                      ? 'border-[#4ade80]/50 bg-[#15311f] text-[#86efac]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]'
                  }`}
                  data-testid="design-dice-sound-status"
                >
                  {draftTheme.diceSoundUrl
                    ? draftTheme.diceSoundUrl.startsWith('data:audio/')
                      ? uploadedSoundName
                        ? `Файл: ${uploadedSoundName}`
                        : `Загруженный файл (${Math.max(
                            1,
                            Math.round((draftTheme.diceSoundUrl.length * 0.75) / 1024)
                          )} КБ)`
                      : 'Свой звук по URL'
                    : 'Стандартный (деревянные кости)'}
                </span>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="dice-sound-url-input"
                  className="block text-[11px] text-[var(--color-text-muted)]"
                >
                  Прямая HTTPS-ссылка на аудиофайл (.mp3 / .wav / .ogg)
                </label>
                <input
                  id="dice-sound-url-input"
                  type="url"
                  value={soundUrlInput}
                  onChange={(e) => handleDiceSoundUrlChange(e.target.value)}
                  placeholder="https://example.com/dice-roll.mp3"
                  data-testid="design-dice-sound-url-input"
                  className="w-full min-h-[44px] rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] px-3 py-2 text-sm sm:text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={soundFileInputRef}
                  type="file"
                  accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
                  onChange={handleDiceSoundFileUpload}
                  data-testid="design-dice-sound-file-input"
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => soundFileInputRef.current?.click()}
                  data-testid="design-upload-dice-sound-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text-secondary)] transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                  <span>Загрузить файл (.mp3 / .wav / .ogg)</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    previewDiceRollSound(
                      draftTheme.diceSoundUrl,
                      draftTheme.diceAnimationDurationMs
                    )
                  }
                  data-testid="design-preview-dice-sound-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-accent-hover)] transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                  <span>Прослушать</span>
                </button>

                {draftTheme.diceSoundUrl && (
                  <button
                    type="button"
                    onClick={handleResetDiceSound}
                    data-testid="design-reset-dice-sound-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] rounded-xl border border-[#562925] bg-[#2a1513] hover:bg-[#3a1c19] text-xs font-semibold text-[#fca5a5] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>Сбросить на стандартный</span>
                  </button>
                )}
              </div>

              <p className="text-[11px] text-[var(--color-text-dim)]">
                Загружаемый файл сохраняется прямо в настройках Firestore (до 450 КБ). Для более тяжёлых файлов вставьте прямую HTTPS-ссылку.
              </p>

              {soundError && (
                <div
                  className="flex items-start gap-2 rounded-lg border border-[#7f1d1d] bg-[#2a1111] px-2.5 py-2 text-[11px] text-[#fca5a5]"
                  data-testid="design-dice-sound-error"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{soundError}</span>
                </div>
              )}
            </div>

            {/* Checker placement sound customization */}
            <div className="pt-3 border-t border-[var(--color-border-subtle)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--color-text-secondary)] inline-flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  <span>Звук постановки фишки («щёлк» о доску)</span>
                </span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                    draftTheme.checkerSoundUrl
                      ? 'border-[#4ade80]/50 bg-[#15311f] text-[#86efac]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]'
                  }`}
                  data-testid="design-checker-sound-status"
                >
                  {draftTheme.checkerSoundUrl
                    ? draftTheme.checkerSoundUrl.startsWith('data:audio/')
                      ? uploadedCheckerSoundName
                        ? `Файл: ${uploadedCheckerSoundName}`
                        : `Загруженный файл (${Math.max(
                            1,
                            Math.round((draftTheme.checkerSoundUrl.length * 0.75) / 1024)
                          )} КБ)`
                      : 'Свой звук по URL'
                    : 'Стандартный (щёлк дерева)'}
                </span>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="checker-sound-url-input"
                  className="block text-[11px] text-[var(--color-text-muted)]"
                >
                  Прямая HTTPS-ссылка на аудиофайл (.mp3 / .wav / .ogg)
                </label>
                <input
                  id="checker-sound-url-input"
                  type="url"
                  value={checkerSoundUrlInput}
                  onChange={(e) => handleCheckerSoundUrlChange(e.target.value)}
                  placeholder="https://example.com/checker-clack.mp3"
                  data-testid="design-checker-sound-url-input"
                  className="w-full min-h-[44px] rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] px-3 py-2 text-sm sm:text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={checkerSoundFileInputRef}
                  type="file"
                  accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
                  onChange={handleCheckerSoundFileUpload}
                  data-testid="design-checker-sound-file-input"
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => checkerSoundFileInputRef.current?.click()}
                  data-testid="design-upload-checker-sound-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text-secondary)] transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                  <span>Загрузить файл (.mp3 / .wav / .ogg)</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    previewCheckerPlaceSound(draftTheme.checkerSoundUrl)
                  }
                  data-testid="design-preview-checker-sound-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-accent-hover)] transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                  <span>Прослушать</span>
                </button>

                {draftTheme.checkerSoundUrl && (
                  <button
                    type="button"
                    onClick={handleResetCheckerSound}
                    data-testid="design-reset-checker-sound-btn"
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] rounded-xl border border-[#562925] bg-[#2a1513] hover:bg-[#3a1c19] text-xs font-semibold text-[#fca5a5] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>Сбросить на стандартный</span>
                  </button>
                )}
              </div>

              <p className="text-[11px] text-[var(--color-text-dim)]">
                Воспроизводится в момент приземления шашки на пункт или сброса за доску. До 200 КБ при загрузке файла либо прямая HTTPS-ссылка.
              </p>

              {checkerSoundError && (
                <div
                  className="flex items-start gap-2 rounded-lg border border-[#7f1d1d] bg-[#2a1111] px-2.5 py-2 text-[11px] text-[#fca5a5]"
                  data-testid="design-checker-sound-error"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{checkerSoundError}</span>
                </div>
              )}
            </div>
          </div>

          {/* Card 4: Global Background & Environment Colors */}
          <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--color-accent)]">
              {t('designEnvTitle')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {ENV_COLOR_PICKERS.map((item) => {
                const colorVal = draftTheme[item.key];
                return (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] px-3 py-2 min-h-[46px] text-xs cursor-pointer hover:border-[var(--color-border-strong)]"
                  >
                    <span className="text-[var(--color-text-secondary)] truncate">{t(item.labelKey)}</span>
                    <span className="inline-flex items-center gap-2 shrink-0">
                      <span className="font-mono-tabular text-[11px] uppercase text-[var(--color-text-muted)]">
                        {colorVal}
                      </span>
                      <input
                        type="color"
                        value={colorVal}
                        onChange={(e) => updateColorField(item.key, e.target.value)}
                        data-testid={`design-color-${item.key}`}
                        className="w-9 h-7 rounded border border-[var(--color-border-strong)] bg-transparent cursor-pointer p-0"
                      />
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Card 5: Surface & Checker Color Pickers */}
          <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--color-accent)]">
              Палитра дерева и фишек
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {COLOR_PICKERS.map((item) => {
                const colorVal = draftTheme[item.key];
                return (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] px-3 py-2 min-h-[46px] text-xs cursor-pointer hover:border-[var(--color-border-strong)]"
                  >
                    <span className="text-[var(--color-text-secondary)] truncate">{item.label}</span>
                    <span className="inline-flex items-center gap-2 shrink-0">
                      <span className="font-mono-tabular text-[11px] uppercase text-[var(--color-text-muted)]">
                        {colorVal}
                      </span>
                      <input
                        type="color"
                        value={colorVal}
                        onChange={(e) => updateColorField(item.key, e.target.value)}
                        data-testid={`design-color-${item.key}`}
                        className="w-9 h-7 rounded border border-[var(--color-border-strong)] bg-transparent cursor-pointer p-0"
                      />
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sticky Live Preview Column (First on mobile with collapse toggle, sticky right on desktop) */}
        <div className="order-1 xl:order-2 xl:sticky xl:top-4 rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)] p-3.5 sm:p-4 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[var(--color-text)]">
                {t('designPreviewTitle')}
              </h3>
              <p className="text-[11px] text-[var(--color-text-dim)]">
                Пункт 24: 15 · Points: 2–5
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMobilePreviewOpen((open) => !open)}
                className="xl:hidden px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-xs font-semibold text-[var(--color-text-secondary)] cursor-pointer"
                data-testid="design-mobile-preview-toggle"
              >
                {mobilePreviewOpen ? 'Скрыть превью' : 'Показать превью'}
              </button>
              <div className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewSide('white')}
                  className={`px-2.5 py-1.5 rounded-md font-semibold transition-colors cursor-pointer ${
                    previewSide === 'white'
                      ? 'bg-[var(--color-surface-active)] text-[var(--color-text)]'
                      : 'text-[var(--color-text-dim)] hover:text-[var(--color-text)]'
                  }`}
                >
                  {t('designPreviewBottomWhite')}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSide('black')}
                  className={`px-2.5 py-1.5 rounded-md font-semibold transition-colors cursor-pointer ${
                    previewSide === 'black'
                      ? 'bg-[var(--color-surface-active)] text-[var(--color-text)]'
                      : 'text-[var(--color-text-dim)] hover:text-[var(--color-text)]'
                  }`}
                >
                  {t('designPreviewBottomBlack')}
                </button>
              </div>
            </div>
          </div>

          <div className={mobilePreviewOpen ? 'space-y-3' : 'hidden xl:block xl:space-y-3'}>
            {/* Interactive Animation Test Controls for Live Preview */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleTestCheckerMove}
                disabled={previewCheckerAnimating}
                data-testid="preview-test-checker-btn"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50 text-xs font-semibold text-[var(--color-text)] transition-colors cursor-pointer"
              >
                <MoveRight className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                <span className="truncate">Тест хода</span>
              </button>
              <button
                type="button"
                onClick={handleTestDiceRoll}
                data-testid="preview-test-dice-btn"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] rounded-xl border border-[var(--color-accent-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-accent-hover)] transition-colors cursor-pointer"
              >
                <Dices className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                <span className="truncate">Тест заров</span>
              </button>
            </div>

            {activeDevice === 'mobile' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Smartphone className="w-3 h-3 text-[var(--color-accent)]" />
                    <span>Mobile 390×844 / Telegram Mini App</span>
                  </span>
                  <span className="font-mono-tabular text-[var(--color-accent)]">
                    Бар {draftTheme.barWidthPx}px · Лоток {draftTheme.borneOffTrayHeight ?? 40}px · H {draftTheme.boardMaxHeightPercent}%
                  </span>
                </div>

                {/* Inner viewport is 390×844 CSS px (max-w-[394px] accounts for border-2) */}
                <div
                  style={
                    {
                      ...previewEnvCssVars,
                      '--avatar-size': `${previewMobileAvatarPx}px`,
                    } as React.CSSProperties
                  }
                  className="wood-table-bg w-full max-w-[394px] aspect-[390/844] mx-auto rounded-[28px] border-2 border-[var(--color-accent-border)]/60 p-1 pb-4 shadow-[0_18px_40px_rgba(0,0,0,0.5)] flex flex-col justify-start gap-1 overflow-hidden touch-none"
                  data-testid="design-live-preview-wrapper"
                  data-preview-device="mobile"
                >
                  {/* Mock mobile minimalist top HUD matching GameSidebar 1-to-1, centered vertically between top edge and board */}
                  <div
                    className="my-auto w-full shrink-0 flex flex-col justify-center items-center gap-2 py-1"
                    data-testid="preview-mobile-top-hud"
                  >
                    <div className="w-full grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 px-3">
                      <div className="flex flex-col items-center gap-1.5 pt-0.5">
                        <div
                          className="mobile-avatar-ring relative flex items-center justify-center shrink-0"
                          data-testid="preview-mobile-avatar-ring-player"
                        >
                          <svg
                            viewBox="0 0 80 80"
                            className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                            aria-hidden="true"
                          >
                            <circle
                              cx="40"
                              cy="40"
                              r={36.5}
                              fill="none"
                              stroke="rgba(242, 211, 127, 0.22)"
                              strokeWidth="3.8"
                            />
                            <circle
                              cx="40"
                              cy="40"
                              r={36.5}
                              fill="none"
                              stroke="#f2d37f"
                              strokeWidth="3.8"
                              strokeLinecap="round"
                              strokeDasharray={2 * Math.PI * 36.5}
                              strokeDashoffset={-(2 * Math.PI * 36.5) * (1 - 38 / 60)}
                              style={{ filter: 'drop-shadow(0 0 5px rgba(242,211,127,0.65))' }}
                            />
                          </svg>
                          <div className="mobile-avatar-inner relative rounded-full bg-[#0d1915] overflow-hidden flex items-center justify-center">
                            <AvatarDisplay
                              avatar={{ type: 'preset', id: 'crown' }}
                              name="Вы"
                              size="fill"
                              className="rounded-full border-0"
                            />
                          </div>
                          <span className="absolute -top-0.5 -right-2 font-mono-tabular text-[11px] font-bold leading-none px-1.5 py-[3px] rounded-full border border-[#dfc078]/70 bg-[#2a2416]/95 text-[#f8e7be]">
                            38s
                          </span>
                        </div>
                        <div className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#f8f5ef] leading-tight">
                          <span>Вы</span>
                          <span className="w-[11px] h-[11px] rounded-full bg-[#efe5d1] border border-white/70 shrink-0" />
                        </div>
                      </div>

                      <div className="flex flex-col items-center justify-center pt-2 min-w-[92px] text-center">
                        <div className="font-mono-tabular text-[26px] font-bold leading-none tracking-[0.04em] text-white">
                          0 : 0
                        </div>
                        <div className="mt-1.5 text-[11px] font-medium text-white/65 leading-tight whitespace-nowrap">
                          {t('lobbyFilterShort')}
                          <span className="mx-1 text-white/35">•</span>
                          <span className="font-mono-tabular">60s</span>
                        </div>
                        <div className="mt-1.5 inline-flex items-center justify-center gap-1.5 font-mono-tabular text-[13.5px] font-bold text-[#65df83] leading-none">
                          <span>200</span>
                          <Banknote className="w-4 h-4 text-[#65df83] shrink-0" aria-hidden="true" />
                        </div>
                      </div>

                      <div className="flex flex-col items-center gap-1.5 pt-0.5">
                        <div
                          className="mobile-avatar-ring relative flex items-center justify-center shrink-0"
                          data-testid="preview-mobile-avatar-ring-bot"
                        >
                          <svg
                            viewBox="0 0 80 80"
                            className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                            aria-hidden="true"
                          >
                            <circle
                              cx="40"
                              cy="40"
                              r={36.5}
                              fill="none"
                              stroke="rgba(255, 255, 255, 0.12)"
                              strokeWidth="3.8"
                            />
                            <circle
                              cx="40"
                              cy="40"
                              r={36.5}
                              fill="none"
                              stroke="rgba(255, 255, 255, 0.28)"
                              strokeWidth="3.8"
                            />
                          </svg>
                          <div className="mobile-avatar-inner relative rounded-full bg-[#0d1915] overflow-hidden flex items-center justify-center">
                            <AvatarDisplay
                              avatar={{ type: 'preset', id: 'owl' }}
                              name="Нард-Бот"
                              size="fill"
                              className="rounded-full border-0"
                            />
                          </div>
                          <span className="absolute -top-0.5 -right-2 font-mono-tabular text-[11px] font-bold leading-none px-1.5 py-[3px] rounded-full border border-white/15 bg-[#101c19]/92 text-white/75">
                            60s
                          </span>
                        </div>
                        <div className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-white/90 leading-tight">
                          <span>Нард-Бот</span>
                          <span className="w-[11px] h-[11px] rounded-full bg-[#242629] border border-white/35 shrink-0" />
                        </div>
                      </div>
                    </div>

                    <div className="w-full flex items-center justify-between gap-2 px-3.5">
                      <div className="flex items-center gap-2.5">
                        <span className="w-10 h-[36px] rounded-lg border border-white/[0.12] bg-[#14231f]/75 flex items-center justify-center text-[#e7c374]">
                          <Volume2 className="w-[17px] h-[17px]" aria-hidden="true" />
                        </span>
                        <span className="w-10 h-[36px] rounded-lg border border-white/[0.12] bg-[#14231f]/75 flex items-center justify-center text-white/70">
                          <Dices className="w-[17px] h-[17px]" aria-hidden="true" />
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="w-10 h-[36px] rounded-lg border border-white/[0.12] bg-[#14231f]/75 flex items-center justify-center text-white/50">
                          <Undo2 className="w-[17px] h-[17px]" aria-hidden="true" />
                        </span>
                        <span className="w-10 h-[36px] rounded-lg border border-white/[0.14] bg-[#14231f]/75 flex items-center justify-center text-white/95">
                          <Flag className="w-[17px] h-[17px]" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Real BackgammonBoard positioned with balanced auto bottom margin matching live screen */}
                  <div
                    className="relative flex-none mb-auto w-full min-w-0 min-h-0 flex flex-col justify-center items-center"
                    data-testid="preview-mobile-board-slot"
                  >
                    <BackgammonBoard
                      state={previewState}
                      viewerSide={previewSide}
                      theme={draftTheme}
                      skinAssets={skinAssets}
                      preferThemeBarWidth
                      layoutMode="mobile"
                      previewMode
                      legalSteps={EMPTY_STEPS}
                      moveOptionsForSelected={EMPTY_OPTIONS}
                      selectedSource={null}
                      isHumanTurn={false}
                      diceRolling={previewDiceRolling}
                      diceRollNonce={previewDiceNonce}
                      canClickBoardToRoll={false}
                      onSelectSource={NOOP}
                      onExecuteOption={NOOP}
                      onBoardRoll={NOOP}
                      onAnimatingChange={setPreviewCheckerAnimating}
                      onCheckerLanded={() =>
                        previewCheckerPlaceSound(draftTheme.checkerSoundUrl)
                      }
                    />
                  </div>

                  {/* Subtle bottom tap-to-roll hint matching live mobile screen */}
                  <button
                    type="button"
                    onClick={handleTestDiceRoll}
                    className="shrink-0 w-full min-h-[28px] py-1 text-[12px] font-medium text-white/60 hover:text-white/90 text-center cursor-pointer"
                  >
                    {t('boardTapScreenToRoll')}
                  </button>
                </div>
              </div>
            ) : (
              <div
                style={
                  {
                    ...previewEnvCssVars,
                    '--avatar-size': `${previewDesktopAvatarPx}px`,
                  } as React.CSSProperties
                }
                className="wood-table-bg flex flex-col gap-2 overflow-hidden w-full rounded-xl border border-[var(--color-border-subtle)]/80 p-2 sm:p-3"
                data-testid="design-live-preview-wrapper"
                data-preview-device="desktop"
              >
                <div className="flex items-center justify-between gap-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Monitor className="w-3 h-3 text-[var(--color-accent)]" />
                    <span>Пропорции ПК (широкий экран)</span>
                  </span>
                  <span className="font-mono-tabular text-[var(--color-accent)]">
                    Бар {draftTheme.barWidthPx}px · Аватар {previewDesktopAvatarPx}px
                  </span>
                </div>

                {/* Live Desktop Avatar Size Preview matching GameSidebar */}
                <div
                  className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-xl border border-[var(--color-border-subtle)]"
                  style={{ backgroundColor: draftTheme.panelBgColor }}
                  data-testid="preview-desktop-avatar-strip"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      style={{
                        width: 'var(--avatar-size, 48px)',
                        height: 'var(--avatar-size, 48px)',
                      }}
                      className="relative shrink-0 flex items-center justify-center"
                      data-testid="preview-desktop-avatar-player"
                    >
                      <AvatarDisplay
                        avatar={{ type: 'preset', id: 'crown' }}
                        name="Вы"
                        size="fill"
                        activeRing
                        className="rounded-xl"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--color-text)] truncate">Вы</div>
                      <div className="text-[10px] font-mono-tabular text-[var(--color-accent)]">
                        {previewDesktopAvatarPx}×{previewDesktopAvatarPx} px
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="min-w-0 text-right">
                      <div className="text-xs font-bold text-[var(--color-text)] truncate">Нард-Бот</div>
                      <div className="text-[10px] font-mono-tabular text-[var(--color-text-dim)]">
                        0 : 0
                      </div>
                    </div>
                    <div
                      style={{
                        width: 'var(--avatar-size, 48px)',
                        height: 'var(--avatar-size, 48px)',
                      }}
                      className="relative shrink-0 flex items-center justify-center"
                      data-testid="preview-desktop-avatar-bot"
                    >
                      <AvatarDisplay
                        avatar={{ type: 'preset', id: 'owl' }}
                        name="Нард-Бот"
                        size="fill"
                        className="rounded-xl"
                      />
                    </div>
                  </div>
                </div>

                <BackgammonBoard
                  state={previewState}
                  viewerSide={previewSide}
                  theme={draftTheme}
                  skinAssets={skinAssets}
                  preferThemeBarWidth
                  layoutMode="desktop"
                  previewMode
                  legalSteps={EMPTY_STEPS}
                  moveOptionsForSelected={EMPTY_OPTIONS}
                  selectedSource={null}
                  isHumanTurn={false}
                  diceRolling={previewDiceRolling}
                  diceRollNonce={previewDiceNonce}
                  canClickBoardToRoll={false}
                  onSelectSource={NOOP}
                  onExecuteOption={NOOP}
                  onBoardRoll={NOOP}
                  onAnimatingChange={setPreviewCheckerAnimating}
                  onCheckerLanded={() =>
                    previewCheckerPlaceSound(draftTheme.checkerSoundUrl)
                  }
                />

                {/* Mini preview of surrounding panels & interactive accent button */}
                <div
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border text-[11px]"
                  style={{
                    backgroundColor: draftTheme.panelBgColor,
                    borderColor: previewEnvCssVars['--app-panel-border'],
                  }}
                >
                  <span className="text-[var(--color-text-secondary)] truncate">
                    Фишки: {draftTheme.checkerAnimationDurationMs} мс · Зары:{' '}
                    {draftTheme.diceAnimationDurationMs} мс
                  </span>
                  <button
                    type="button"
                    onClick={handleTestDiceRoll}
                    className="px-2.5 py-1 rounded-md font-bold shrink-0 cursor-pointer hover:brightness-110 transition-all"
                    style={{
                      backgroundColor: draftTheme.accentColor,
                      color: previewEnvCssVars['--app-accent-text'],
                    }}
                  >
                    {t('boardRollBtnNormal')}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--color-text-muted)] font-mono-tabular">
            <span>
              {draftTheme.checkerStepPercent}% · {draftTheme.maxStackHeightPercent}% ·{' '}
              {draftTheme.checkerSizePercent}% · H {draftTheme.boardMaxHeightPercent}% ·{' '}
              Зары {draftTheme.diceSizePercent}%
            </span>
            <span
              className={
                hasUnsavedChanges ? 'text-[var(--color-accent)] font-semibold' : 'text-[#86efac]'
              }
            >
              {hasUnsavedChanges ? t('designUnsaved') : t('designSynced')}
            </span>
          </div>
        </div>
      </div>

      {/* Single Sticky Bottom Save Bar — shown ONLY when unsaved changes exist (avoids duplicate toolbar) */}
      {!embedded && hasUnsavedChanges && (
        <div
          className="sticky bottom-0 z-30 -mx-3 sm:-mx-4 -mb-3 sm:-mb-4 mt-2 px-3 sm:px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] rounded-b-xl border-t border-[var(--color-accent-border)]/60 bg-[var(--color-surface)]/95 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-2"
          data-testid="design-sticky-save-bar"
        >
          <span className="text-xs font-semibold text-[var(--color-accent)] truncate">
            {t('designUnsaved')}
          </span>
          <div className="flex items-center gap-1.5 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={handleResetDefault}
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50 text-xs font-semibold text-[var(--color-text-secondary)] whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[var(--color-accent)]" />
              <span>{`Сбросить (${activeDeviceLabel})`}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSaveAndApply()}
              disabled={saving}
              data-testid="design-sticky-save-btn"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 min-h-[38px] rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 text-xs font-bold text-[var(--color-accent-text)] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? t('designSaving') : t('designSaveAll')}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
});

BoardDesignCustomizer.displayName = 'BoardDesignCustomizer';
