import React, { useCallback, useRef, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Clock,
  Dices,
  Palette,
  RotateCcw,
  Save,
  Shield,
  SlidersHorizontal,
} from 'lucide-react';
import { BoardThemeConfig, BoardThemeProfiles } from '../game/types';
import {
  DEFAULT_TURN_DURATION_SEC,
  resolveScoringModeForTarget,
} from '../services/matchService';
import {
  MIN_TABLE_STAKE,
  PAID_RESERVE_BANK_MS,
  PAID_TURN_DURATION_SEC,
  STAKE_PRESETS,
} from '../services/walletLogic';
import { ActiveSkinAssets, formatCreditsAmount } from '../game/skinShop';
import {
  BoardDesignCustomizer,
  BoardDesignCustomizerHandle,
  BoardDesignExternalState,
} from './BoardDesignCustomizer';

interface AdminGameSettingsPanelProps {
  currentUid: string;
  isFirebase: boolean;
  boardTheme: BoardThemeConfig;
  boardThemeProfiles?: BoardThemeProfiles;
  skinAssets?: ActiveSkinAssets;
  economyDirty: boolean;
  economyBusy: boolean;
  economyError: string | null;
  economyNotice: string | null;
  renderEconomyFields: React.ReactNode;
  onSaveEconomy: () => Promise<boolean>;
  onBoardThemeApplied?: (theme: BoardThemeConfig) => void;
  onBoardThemeProfilesApplied?: (profiles: BoardThemeProfiles) => void;
}

const SETTINGS_SECTIONS = [
  { id: 'modes', label: 'Режимы', targetId: 'game-settings-group-modes' },
  { id: 'rules', label: 'Правила и марс', targetId: 'game-settings-group-rules' },
  { id: 'timers', label: 'Таймеры', targetId: 'game-settings-group-timers' },
  { id: 'stakes', label: 'Ставки', targetId: 'game-settings-group-stakes' },
  { id: 'visual', label: 'Визуал и звук', targetId: 'game-settings-group-visual' },
] as const;

export const AdminGameSettingsPanel: React.FC<AdminGameSettingsPanelProps> = ({
  currentUid,
  isFirebase,
  boardTheme,
  boardThemeProfiles,
  skinAssets,
  economyDirty,
  economyBusy,
  economyError,
  economyNotice,
  renderEconomyFields,
  onSaveEconomy,
  onBoardThemeApplied,
  onBoardThemeProfilesApplied,
}) => {
  const boardRef = useRef<BoardDesignCustomizerHandle | null>(null);
  const [boardState, setBoardState] = useState<BoardDesignExternalState>({
    dirty: false,
    desktopDirty: false,
    mobileDirty: false,
    activeDevice: 'desktop',
    saving: false,
    showMoveBadges: Boolean(boardTheme.showMoveBadges),
    showPointNumbers: Boolean(boardTheme.showPointNumbers),
    showRailGroove: Boolean(boardTheme.showRailGroove),
    saveError: null,
    saveNotice: null,
  });
  const [unifiedNotice, setUnifiedNotice] = useState<string | null>(null);
  const [unifiedError, setUnifiedError] = useState<string | null>(null);
  const [unifiedSaving, setUnifiedSaving] = useState(false);

  const handleBoardStateChange = useCallback((next: BoardDesignExternalState) => {
    setBoardState(next);
  }, []);

  const hasAnyUnsaved = economyDirty || boardState.dirty;
  const isBusy = unifiedSaving || economyBusy || boardState.saving;

  const handleJumpToSection = (targetId: string) => {
    if (typeof document === 'undefined') return;
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleSaveAll = async () => {
    setUnifiedSaving(true);
    setUnifiedError(null);
    setUnifiedNotice(null);
    try {
      const saveBoard = boardRef.current?.save;
      let econOk = true;
      let boardOk = true;

      if (economyDirty) {
        econOk = await onSaveEconomy();
      }
      if (boardState.dirty && saveBoard) {
        boardOk = await saveBoard();
      }
      if (!economyDirty && !boardState.dirty) {
        // Explicit click when synced re-saves both cleanly for confidence
        econOk = await onSaveEconomy();
        if (saveBoard) {
          boardOk = await saveBoard();
        }
      }

      if (econOk && boardOk) {
        setUnifiedNotice(
          isFirebase
            ? 'Все настройки игры сохранены в Firestore и применены для всех устройств.'
            : 'Все настройки игры сохранены локально и синхронизированы.'
        );
      } else {
        setUnifiedError(
          'Часть настроек не удалось сохранить — проверьте сообщения об ошибках выше.'
        );
      }
    } finally {
      setUnifiedSaving(false);
    }
  };

  const handleResetVisual = () => {
    setUnifiedNotice(null);
    setUnifiedError(null);
    boardRef.current?.reset();
  };

  const singleGameScoring = resolveScoringModeForTarget(1);
  const seriesScoring = resolveScoringModeForTarget(5);
  const paidReserveSec = Math.round(PAID_RESERVE_BANK_MS / 1000);

  return (
    <section
      className="space-y-4 sm:space-y-5 pb-4"
      data-testid="admin-game-settings-panel"
    >
      {/* Header & Quick Section Jump Pills */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-5 h-5 text-[var(--color-accent)] shrink-0" />
              <h2 className="font-display text-lg sm:text-xl font-bold text-[var(--color-text)]">
                Настройка игры / Нарды
              </h2>
            </div>
            <p className="text-xs text-[var(--color-text-dim)] mt-1 leading-relaxed">
              Единая конфигурация для телефона (Telegram Mini App) и ПК. Все изменения
              сохраняются в общие настройки{' '}
              {isFirebase ? 'Firestore (config/economy и config/boardTheme)' : 'браузера'}.
            </p>
          </div>
          <span
            className={`self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 border ${
              hasAnyUnsaved
                ? 'border-[var(--color-accent-border)] bg-[var(--color-surface-active)] text-[var(--color-accent)]'
                : 'border-[#2c5e3b] bg-[#132619] text-[#86efac]'
            }`}
            data-testid="game-settings-sync-badge"
          >
            {hasAnyUnsaved ? (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{hasAnyUnsaved ? 'Есть изменения' : 'Синхронизировано'}</span>
          </span>
        </div>

        <nav
          aria-label="Группы настроек игры"
          className="flex flex-nowrap sm:flex-wrap items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1"
        >
          {SETTINGS_SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => handleJumpToSection(sec.targetId)}
              className="px-3.5 min-h-[40px] rounded-full border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:border-[var(--color-accent)] hover:text-[var(--color-text)] text-xs font-semibold text-[var(--color-text-secondary)] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              {sec.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Group 1: Режимы и форматы */}
      <article
        id="game-settings-group-modes"
        data-testid="game-settings-group-modes"
        className="scroll-mt-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex items-center gap-2 pb-2.5 border-b border-[var(--color-border-subtle)]">
          <Dices className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
          <h3 className="text-sm sm:text-base font-bold text-[var(--color-text)]">
            Режимы и форматы
          </h3>
        </div>

        <div className="divide-y divide-white/[0.06] text-xs sm:text-sm">
          <div className="flex items-center justify-between gap-3 py-3 min-h-[48px]">
            <div className="min-w-0">
              <div className="font-semibold text-[var(--color-text)]">Короткие нарды</div>
              <div className="text-[11px] sm:text-xs text-[var(--color-text-dim)]">
                Классические правила с выбиванием (бар)
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full border border-emerald-500/40 bg-emerald-950/40 text-emerald-200 text-xs font-semibold shrink-0">
              Активен
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 py-3 min-h-[48px]">
            <div className="min-w-0">
              <div className="font-semibold text-[var(--color-text)]">Длинные нарды</div>
              <div className="text-[11px] sm:text-xs text-[var(--color-text-dim)]">
                Классическая голова, 1 шашка с головы за ход (кроме дублей 3/4/6 на 1-м ходе)
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full border border-emerald-500/40 bg-emerald-950/40 text-emerald-200 text-xs font-semibold shrink-0">
              Активен
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 py-3 min-h-[48px]">
            <div className="min-w-0">
              <div className="font-semibold text-[var(--color-text)]">Формат «1 игра»</div>
              <div className="text-[11px] sm:text-xs text-[var(--color-text-dim)]">
                Подсчёт: {singleGameScoring === 'wins' ? 'по победам (1 очко)' : 'по очкам'}
              </div>
            </div>
            <span className="font-mono-tabular text-xs font-semibold text-[var(--color-accent)] shrink-0">
              1 игра
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 py-3 min-h-[48px]">
            <div className="min-w-0">
              <div className="font-semibold text-[var(--color-text)]">Формат «До 5»</div>
              <div className="text-[11px] sm:text-xs text-[var(--color-text-dim)]">
                Подсчёт: {seriesScoring === 'points' ? 'по очкам (обычная 1, марс 2)' : 'по победам'}
              </div>
            </div>
            <span className="font-mono-tabular text-xs font-semibold text-[var(--color-accent)] shrink-0">
              До 5
            </span>
          </div>
        </div>
      </article>

      {/* Group 2: Правила / марс */}
      <article
        id="game-settings-group-rules"
        data-testid="game-settings-group-rules"
        className="scroll-mt-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex items-center gap-2 pb-2.5 border-b border-[var(--color-border-subtle)]">
          <Shield className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
          <h3 className="text-sm sm:text-base font-bold text-[var(--color-text)]">
            Правила / марс и подсказки
          </h3>
        </div>

        <div className="space-y-2.5">
          <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] px-4 py-3 min-h-[52px] cursor-pointer">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--color-text)]">
                Цифры шага (+3 / +5)
              </div>
              <div className="text-[11px] text-[var(--color-text-dim)]">
                Синхронизировано с config/boardTheme
              </div>
            </div>
            <input
              type="checkbox"
              checked={boardState.showMoveBadges}
              onChange={(e) =>
                boardRef.current?.setBooleanFlag('showMoveBadges', e.target.checked)
              }
              data-testid="game-rule-toggle-move-badges"
              className="w-5 h-5 shrink-0 accent-[var(--color-accent)] cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] px-4 py-3 min-h-[52px] cursor-pointer">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--color-text)]">
                Номера пунктов (1–24)
              </div>
              <div className="text-[11px] text-[var(--color-text-dim)]">
                Показывать нумерацию лунок на доске
              </div>
            </div>
            <input
              type="checkbox"
              checked={boardState.showPointNumbers}
              onChange={(e) =>
                boardRef.current?.setBooleanFlag('showPointNumbers', e.target.checked)
              }
              data-testid="game-rule-toggle-numbers"
              className="w-5 h-5 shrink-0 accent-[var(--color-accent)] cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] px-4 py-3 min-h-[52px] cursor-pointer">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--color-text)]">
                Тёмная полоса-паз у борта
              </div>
              <div className="text-[11px] text-[var(--color-text-dim)]">
                Визуальная полоса вдоль края поля
              </div>
            </div>
            <input
              type="checkbox"
              checked={boardState.showRailGroove}
              onChange={(e) =>
                boardRef.current?.setBooleanFlag('showRailGroove', e.target.checked)
              }
              data-testid="game-rule-toggle-groove"
              className="w-5 h-5 shrink-0 accent-[var(--color-accent)] cursor-pointer"
            />
          </label>
        </div>

        <div className="divide-y divide-white/[0.06] pt-1 text-xs sm:text-sm">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-[var(--color-text-secondary)]">
              Марс в сериях (0 выведенных у соперника)
            </span>
            <span className="font-mono-tabular font-bold text-[var(--color-accent)] shrink-0">
              ×2 очка
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-[var(--color-text-secondary)]">
              Сдача при 0 выведенных в серии
            </span>
            <span className="font-semibold text-[var(--color-text)] shrink-0">
              Марс (×2)
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-[var(--color-text-secondary)]">
              Партия «1 игра»
            </span>
            <span className="font-semibold text-[var(--color-text)] shrink-0">
              Всегда 1 победа
            </span>
          </div>
        </div>
      </article>

      {/* Group 3: Таймеры */}
      <article
        id="game-settings-group-timers"
        data-testid="game-settings-group-timers"
        className="scroll-mt-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex items-center gap-2 pb-2.5 border-b border-[var(--color-border-subtle)]">
          <Clock className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
          <h3 className="text-sm sm:text-base font-bold text-[var(--color-text)]">
            Таймеры
          </h3>
        </div>

        <div className="divide-y divide-white/[0.06] text-xs sm:text-sm">
          <div className="flex items-center justify-between gap-3 py-3 min-h-[48px]">
            <span className="text-[var(--color-text-secondary)]">
              Обычный стол — время на ход
            </span>
            <span className="font-mono-tabular font-bold text-[var(--color-accent)] shrink-0">
              {DEFAULT_TURN_DURATION_SEC} с
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-3 min-h-[48px]">
            <span className="text-[var(--color-text-secondary)]">
              Платный стол — основной таймер хода
            </span>
            <span className="font-mono-tabular font-bold text-emerald-300 shrink-0">
              {PAID_TURN_DURATION_SEC} с
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-3 min-h-[48px]">
            <span className="text-[var(--color-text-secondary)]">
              Платный стол — резервный банк на матч
            </span>
            <span className="font-mono-tabular font-bold text-emerald-300 shrink-0">
              {paidReserveSec} с
            </span>
          </div>
        </div>
        <p className="text-[11px] text-[var(--color-text-dim)]">
          Таймеры применяются одинаково на ПК и в Telegram Mini App и проверяются правилами
          онлайн-комнат.
        </p>
      </article>

      {/* Group 4: Ставки и экономика (shared 1-в-1 with Economy tab) */}
      <article
        id="game-settings-group-stakes"
        data-testid="game-settings-group-stakes"
        className="scroll-mt-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center gap-2 pb-2.5 border-b border-[var(--color-border-subtle)]">
          <Banknote className="w-4 h-4 text-emerald-400 shrink-0" />
          <h3 className="text-sm sm:text-base font-bold text-[var(--color-text)]">
            Ставки и экономика
          </h3>
        </div>

        <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-3.5 text-xs space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--color-text-muted)]">Минимальная ставка за столом</span>
            <span className="font-mono-tabular font-bold text-emerald-300">
              {formatCreditsAmount(MIN_TABLE_STAKE)}
            </span>
          </div>
          <div className="text-[11px] text-[var(--color-text-dim)] leading-relaxed">
            Шаги ползунка: {STAKE_PRESETS.map((v) => formatCreditsAmount(v)).join(' · ')}
          </div>
        </div>

        {renderEconomyFields}
      </article>

      {/* Group 5: Визуал доски и фишек (full 1-в-1 BoardDesignCustomizer) */}
      <article
        id="game-settings-group-visual"
        data-testid="game-settings-group-visual"
        className="scroll-mt-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border-subtle)]">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-[var(--color-text)]">
              Визуал доски, фишек и звук
            </h3>
          </div>
          <button
            type="button"
            onClick={handleResetVisual}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50 text-xs font-semibold text-[var(--color-text-secondary)] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            <span>
              {`Сбросить визуал (${boardState.activeDevice === 'mobile' ? 'Mobile' : 'ПК'})`}
            </span>
          </button>
        </div>

        <BoardDesignCustomizer
          ref={boardRef}
          currentTheme={boardTheme}
          currentProfiles={boardThemeProfiles}
          skinAssets={skinAssets}
          currentUid={currentUid}
          isFirebase={isFirebase}
          embedded
          onThemeApplied={onBoardThemeApplied}
          onProfilesApplied={onBoardThemeProfilesApplied}
          onExternalStateChange={handleBoardStateChange}
        />
      </article>

      {/* Unified feedback banners */}
      {(unifiedError || economyError || boardState.saveError) && (
        <div
          className="rounded-xl border border-[#8e3b33] bg-[#2a1412] px-4 py-3 text-xs font-semibold text-[#fca5a5] flex items-start gap-2"
          role="alert"
          data-testid="game-settings-error"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#f87171]" />
          <span className="break-words">
            {unifiedError || economyError || boardState.saveError}
          </span>
        </div>
      )}

      {(unifiedNotice || (!hasAnyUnsaved && (economyNotice || boardState.saveNotice))) && (
        <div
          className="rounded-xl border border-[#2c5e3b] bg-[#132619] px-4 py-3 text-xs font-semibold text-[#86efac] flex items-center gap-2"
          role="status"
          data-testid="game-settings-notice"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{unifiedNotice || economyNotice || boardState.saveNotice}</span>
        </div>
      )}

      {/* Single Sticky Bottom Save Bar (Mobile Telegram Mini App + Desktop) */}
      <div
        className="sticky bottom-0 z-30 rounded-2xl border border-[var(--color-accent-border)]/70 bg-[var(--color-surface)]/95 backdrop-blur-md px-3.5 sm:px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] shadow-[0_-10px_28px_rgba(0,0,0,0.45)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        data-testid="game-settings-sticky-save-bar"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              hasAnyUnsaved ? 'bg-[var(--color-accent)] animate-pulse' : 'bg-emerald-400'
            }`}
            aria-hidden="true"
          />
          <span
            className={`text-xs font-semibold truncate ${
              hasAnyUnsaved ? 'text-[var(--color-accent)]' : 'text-[#86efac]'
            }`}
          >
            {hasAnyUnsaved
              ? 'Есть несохранённые изменения — нажмите «Сохранить»'
              : 'Все настройки синхронизированы'}
          </span>
        </div>

        <button
          type="button"
          disabled={isBusy}
          onClick={() => void handleSaveAll()}
          data-testid="game-settings-save-btn"
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 min-h-[48px] rounded-xl gold-cta-btn disabled:opacity-50 text-sm font-bold whitespace-nowrap cursor-pointer"
        >
          <Save className="w-4 h-4 shrink-0" />
          <span>{isBusy ? 'Сохранение…' : 'Сохранить все настройки'}</span>
        </button>
      </div>
    </section>
  );
};
