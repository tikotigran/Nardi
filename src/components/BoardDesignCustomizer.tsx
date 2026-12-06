import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import {
  BOARD_THEME_BOUNDS,
  BOARD_THEME_PRESETS,
  DEFAULT_BOARD_THEME,
  areBoardThemesEqual,
  buildThemePreviewBoardState,
  deriveAppThemeCssVars,
  sanitizeBoardThemeConfig,
} from '../game/boardTheme';
import { BoardThemeConfig, CheckerStyle, DiceStyle, Player } from '../game/types';
import {
  fetchBoardThemeConfig,
  saveBoardThemeConfig,
} from '../services/boardThemeService';
import { BackgammonBoard } from './BackgammonBoard';
import { CheckerPiece } from './CheckerPiece';
import { DieFace } from './DiceTray';
import { useI18n } from '../i18n/I18nContext';

interface BoardDesignCustomizerProps {
  currentTheme: BoardThemeConfig;
  currentUid: string;
  isFirebase: boolean;
  onThemeApplied?: (theme: BoardThemeConfig) => void;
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

function formatFirestoreSaveError(err: unknown): string {
  const rulesHint =
    ' Убедитесь, что актуальные правила из firestore.rules опубликованы в Firebase Console (Firestore Database → Rules) для активного проекта и вы вошли как администратор.';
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

export const BoardDesignCustomizer: React.FC<BoardDesignCustomizerProps> = ({
  currentTheme,
  currentUid,
  isFirebase,
  onThemeApplied,
}) => {
  const { t } = useI18n();
  const [draftTheme, setDraftTheme] = useState<BoardThemeConfig>(() =>
    sanitizeBoardThemeConfig(currentTheme)
  );
  const [previewSide, setPreviewSide] = useState<Player>('white');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const hasLocalEditsRef = useRef(false);

  // Sync draft from Firestore when not actively editing locally
  useEffect(() => {
    if (!hasLocalEditsRef.current) {
      setDraftTheme(sanitizeBoardThemeConfig(currentTheme));
    }
  }, [currentTheme]);

  // Explicitly fetch latest config/boardTheme on mount (F5 reload hydration)
  useEffect(() => {
    if (!isFirebase) return;
    let active = true;
    void fetchBoardThemeConfig(true).then((fresh) => {
      if (!active) return;
      onThemeApplied?.(fresh);
      if (!hasLocalEditsRef.current) {
        setDraftTheme(fresh);
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirebase]);

  const previewState = useMemo(() => buildThemePreviewBoardState(), []);

  const hasUnsavedChanges = useMemo(
    () => !areBoardThemesEqual(draftTheme, sanitizeBoardThemeConfig(currentTheme)),
    [currentTheme, draftTheme]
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

  const previewEnvCssVars = useMemo(
    () => deriveAppThemeCssVars(draftTheme),
    [draftTheme]
  );

  const handleApplyPreset = (presetTheme: BoardThemeConfig, label: string) => {
    hasLocalEditsRef.current = true;
    setSaveError(null);
    setDraftTheme(sanitizeBoardThemeConfig(presetTheme));
    setSaveNotice(
      `Выбран пресет «${label}» в предпросмотре. Нажмите «Сохранить и применить для всех», чтобы записать в Firestore.`
    );
  };

  const handleResetDefault = () => {
    hasLocalEditsRef.current = true;
    setSaveError(null);
    setDraftTheme(DEFAULT_BOARD_THEME);
    setSaveNotice(
      'Установлены стандартные параметры в предпросмотре. Нажмите «Сохранить и применить для всех», чтобы сохранить.'
    );
  };

  const handleSaveAndApply = async () => {
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    try {
      const saved = await saveBoardThemeConfig({
        theme: draftTheme,
        adminUid: currentUid,
        isFirebase,
      });
      hasLocalEditsRef.current = false;
      setDraftTheme(saved);
      onThemeApplied?.(saved);
      setSaveNotice(
        isFirebase
          ? 'Сохранено в Firestore — настройки доски применены для всех игроков.'
          : 'Сохранено локально (Firebase не подключён).'
      );
    } catch (err) {
      setSaveError(formatFirestoreSaveError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="rounded-2xl border border-[#4a311e] bg-[#1a110b] p-4 sm:p-5 space-y-5"
      data-testid="admin-design-panel"
    >
      {/* Top Toolbar: Title, Presets & Primary Save/Reset */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#342215]">
        <div>
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5 text-[#e5b869] shrink-0" />
            <h2 className="font-display text-xl font-bold text-[#faf2e4]">
              {t('designTitle')}
            </h2>
          </div>
          <p className="text-xs text-[#9c8467] mt-0.5">
            {t('designSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetDefault}
            disabled={saving}
            data-testid="design-reset-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#4f3623] bg-[#241810] hover:bg-[#312116] disabled:opacity-50 text-xs font-semibold text-[#e6d7be] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#d4a359]" />
            <span>{t('designResetDefault')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSaveAndApply()}
            disabled={saving}
            data-testid="design-save-btn"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-50 text-xs sm:text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>
              {saving ? t('designSaving') : t('designSaveAll')}
            </span>
          </button>
        </div>
      </div>

      {/* 1-Click Presets Row */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#bfa98a]">
          <Sparkles className="w-3.5 h-3.5 text-[#e5b869]" />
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
                    ? 'border-[#d4a359] bg-[#2c1d13]'
                    : 'border-[#432d1c] bg-[#140d09] hover:border-[#6e4c2e]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-bold text-[#faf2e4]">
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
                <p className="text-[11px] text-[#9c8467] mt-1">{preset.subtitle}</p>
              </button>
            );
          })}
        </div>
      </div>

      {saveError && (
        <div
          className="rounded-xl border border-[#8e3b33] bg-[#2a1412] px-4 py-3 text-xs font-semibold text-[#fca5a5] flex items-start gap-2"
          role="alert"
          data-testid="design-error-banner"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#f87171]" />
          <span className="break-words">{saveError}</span>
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

      {/* Split Workspace: Controls (Left) + Live Sticky Preview (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_1.15fr] gap-5 items-start">
        {/* Controls Column */}
        <div className="space-y-4">
          {/* Card 1: Checker Stacking & Relief */}
          <div className="rounded-xl border border-[#3e2919] bg-[#140d09] p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#e5b869]">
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
                      className="font-medium text-[#e6d7be]"
                    >
                      {slider.label}
                    </label>
                    <span className="font-mono-tabular font-bold text-[#e5b869] shrink-0">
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
                    className="w-full accent-[#d4a359] cursor-pointer"
                  />
                  {slider.hint && (
                    <p className="text-[11px] text-[#8d7458]">{slider.hint}</p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Card 2: Points, Rail Groove & Frame Geometry */}
          <div className="rounded-xl border border-[#3e2919] bg-[#140d09] p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#e5b869]">
              Пункты, лунки и рамка доски
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pb-1">
              <label className="flex items-center justify-between gap-2 rounded-lg border border-[#352316] bg-[#1b120c] px-3 py-2 text-xs cursor-pointer">
                <span className="font-medium text-[#e6d7be]">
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
                  className="w-4 h-4 accent-[#d4a359] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 rounded-lg border border-[#352316] bg-[#1b120c] px-3 py-2 text-xs cursor-pointer">
                <span className="font-medium text-[#e6d7be]">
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
                  className="w-4 h-4 accent-[#d4a359] cursor-pointer"
                />
              </label>
            </div>

            {GEOMETRY_SLIDERS.map((slider) => {
              const bounds = BOARD_THEME_BOUNDS[slider.key];
              const value = draftTheme[slider.key];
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
                      className="font-medium text-[#e6d7be]"
                    >
                      {slider.label}
                    </label>
                    <span className="font-mono-tabular font-bold text-[#e5b869] shrink-0">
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
                    disabled={isGrooveDisabled}
                    value={value}
                    onChange={(e) =>
                      updateNumberField(slider.key, Number(e.target.value))
                    }
                    data-testid={`design-slider-${slider.key}`}
                    className="w-full accent-[#d4a359] cursor-pointer disabled:cursor-not-allowed"
                  />
                  {slider.hint && (
                    <p className="text-[11px] text-[#8d7458]">{slider.hint}</p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Card 3: Checker Style & Dice Style (3 options each with live previews) */}
          <div className="rounded-xl border border-[#3e2919] bg-[#140d09] p-4 space-y-4">
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#e5b869]">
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
                          ? 'border-[#d4a359] bg-[#2c1d13]'
                          : 'border-[#352316] bg-[#1b120c] hover:border-[#5b3d26]'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-2.5 py-1.5 rounded-lg bg-[#120b07]/80 border border-[#2c1d12]">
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
                        <div className="text-xs font-bold text-[#faf2e4]">
                          {t(opt.titleKey)}
                        </div>
                        <div className="text-[11px] text-[#9c8467] leading-snug mt-0.5">
                          {t(opt.descKey)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-[#2d1e12] space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#e5b869]">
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
                          ? 'border-[#d4a359] bg-[#2c1d13]'
                          : 'border-[#352316] bg-[#1b120c] hover:border-[#5b3d26]'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-2 py-2 rounded-lg bg-[#120b07]/80 border border-[#2c1d12]">
                        <DieFace value={5} compact diceStyle={opt.id} />
                        <DieFace value={1} compact diceStyle={opt.id} />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-[#faf2e4]">
                          {t(opt.titleKey)}
                        </div>
                        <div className="text-[11px] text-[#9c8467] leading-snug mt-0.5">
                          {t(opt.descKey)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Card 4: Global Background & Environment Colors */}
          <div className="rounded-xl border border-[#3e2919] bg-[#140d09] p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#e5b869]">
              {t('designEnvTitle')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {ENV_COLOR_PICKERS.map((item) => {
                const colorVal = draftTheme[item.key];
                return (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#352316] bg-[#1b120c] px-2.5 py-2 text-xs cursor-pointer hover:border-[#5b3d26]"
                  >
                    <span className="text-[#dfd1bc] truncate">{t(item.labelKey)}</span>
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      <span className="font-mono-tabular text-[11px] uppercase text-[#a88e6d]">
                        {colorVal}
                      </span>
                      <input
                        type="color"
                        value={colorVal}
                        onChange={(e) => updateColorField(item.key, e.target.value)}
                        data-testid={`design-color-${item.key}`}
                        className="w-7 h-6 rounded border border-[#5b3d26] bg-transparent cursor-pointer p-0"
                      />
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Card 5: Surface & Checker Color Pickers */}
          <div className="rounded-xl border border-[#3e2919] bg-[#140d09] p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#e5b869]">
              Палитра дерева и фишек
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {COLOR_PICKERS.map((item) => {
                const colorVal = draftTheme[item.key];
                return (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#352316] bg-[#1b120c] px-2.5 py-2 text-xs cursor-pointer hover:border-[#5b3d26]"
                  >
                    <span className="text-[#dfd1bc] truncate">{item.label}</span>
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      <span className="font-mono-tabular text-[11px] uppercase text-[#a88e6d]">
                        {colorVal}
                      </span>
                      <input
                        type="color"
                        value={colorVal}
                        onChange={(e) => updateColorField(item.key, e.target.value)}
                        data-testid={`design-color-${item.key}`}
                        className="w-7 h-6 rounded border border-[#5b3d26] bg-transparent cursor-pointer p-0"
                      />
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sticky Live Preview Column */}
        <div className="xl:sticky xl:top-4 rounded-2xl border border-[#5a3d24] bg-[#140d09] p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#faf2e4]">
                {t('designPreviewTitle')}
              </h3>
              <p className="text-[11px] text-[#9c8467]">
                Пункт 24: 15 · Points: 2–5
              </p>
            </div>

            <div className="inline-flex rounded-lg border border-[#4a311f] bg-[#1d130c] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPreviewSide('white')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  previewSide === 'white'
                    ? 'bg-[#362215] text-[#faf2e4]'
                    : 'text-[#9c8467] hover:text-[#faf2e4]'
                }`}
              >
                {t('designPreviewBottomWhite')}
              </button>
              <button
                type="button"
                onClick={() => setPreviewSide('black')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  previewSide === 'black'
                    ? 'bg-[#362215] text-[#faf2e4]'
                    : 'text-[#9c8467] hover:text-[#faf2e4]'
                }`}
              >
                {t('designPreviewBottomBlack')}
              </button>
            </div>
          </div>

          <div
            style={previewEnvCssVars as React.CSSProperties}
            className="w-full rounded-xl p-2.5 sm:p-3 wood-table-bg border border-[#3e2919]/80 flex flex-col gap-2"
            data-testid="design-live-preview-wrapper"
          >
            <BackgammonBoard
              state={previewState}
              viewerSide={previewSide}
              theme={draftTheme}
              previewMode
              legalSteps={EMPTY_STEPS}
              moveOptionsForSelected={EMPTY_OPTIONS}
              selectedSource={null}
              isHumanTurn={false}
              diceRolling={false}
              canClickBoardToRoll={false}
              onSelectSource={NOOP}
              onExecuteOption={NOOP}
              onBoardRoll={NOOP}
            />

            {/* Mini preview of surrounding panels & accent button */}
            <div
              className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border text-[11px]"
              style={{
                backgroundColor: draftTheme.panelBgColor,
                borderColor: previewEnvCssVars['--app-panel-border'],
              }}
            >
              <span className="text-[#dfd1bc] truncate">{t('turnPickChecker')}</span>
              <span
                className="px-2.5 py-1 rounded-md font-bold shrink-0"
                style={{
                  backgroundColor: draftTheme.accentColor,
                  color: previewEnvCssVars['--app-accent-text'],
                }}
              >
                {t('boardRollBtnNormal')}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#bfa98a] font-mono-tabular">
            <span>
              {draftTheme.checkerStepPercent}% · {draftTheme.maxStackHeightPercent}% ·{' '}
              {draftTheme.checkerSizePercent}% · H {draftTheme.boardMaxHeightPercent}%
            </span>
            <span
              className={
                hasUnsavedChanges ? 'text-[#f3d193] font-semibold' : 'text-[#86efac]'
              }
            >
              {hasUnsavedChanges ? t('designUnsaved') : t('designSynced')}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
