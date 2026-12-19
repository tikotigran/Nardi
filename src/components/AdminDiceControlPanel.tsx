import React, { useEffect, useState } from 'react';
import {
  Dices,
  GripHorizontal,
  Loader2,
  Pin,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { GameState, Player } from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import { pickRandomDoubleDieValue } from '../services/adminDiceLogic';
import { DieFace } from './DiceTray';

export interface AdminDiceControlPanelProps {
  isAdmin: boolean;
  stake?: number;
  boardState: GameState;
  roomStatus: string;
  compact?: boolean;
  busy?: boolean;
  error?: string | null;
  notice?: string | null;
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement> & {
    'data-testid'?: string;
  };
  isDragging?: boolean;
  isFloating?: boolean;
  onDockBack?: () => void;
  onClose?: () => void;
  onApplyDice: (
    die1: number,
    die2: number,
    openingWinnerSide?: Player
  ) => void | Promise<void>;
}

const DIE_VALUES = [1, 2, 3, 4, 5, 6] as const;

export const AdminDiceControlPanel: React.FC<AdminDiceControlPanelProps> = ({
  isAdmin,
  stake = 0,
  boardState,
  roomStatus,
  compact = false,
  busy = false,
  error = null,
  notice = null,
  dragHandleProps,
  isDragging = false,
  isFloating = false,
  onDockBack,
  onClose,
  onApplyDice,
}) => {
  const { t } = useI18n();
  const [die1, setDie1] = useState<number>(() => boardState.dice?.[0] ?? 6);
  const [die2, setDie2] = useState<number>(() => boardState.dice?.[1] ?? 5);
  const [openingWinnerSide, setOpeningWinnerSide] = useState<Player>('white');

  useEffect(() => {
    if (boardState.dice) {
      setDie1(boardState.dice[0]);
      setDie2(boardState.dice[1]);
    }
  }, [boardState.dice]);

  // Security & visibility guard: never render for non-admins or on paid tables (stake > 0)
  if (isAdmin !== true || stake > 0) {
    return null;
  }

  const isDisabled =
    busy ||
    roomStatus !== 'playing' ||
    boardState.turnPhase === 'game_over' ||
    Boolean(boardState.winInfo);

  const isOpeningRoll = boardState.turnPhase === 'opening_roll';
  const activeSideLabel =
    boardState.currentPlayer === 'white' ? t('white') : t('black');
  const isDoubleSelected = die1 === die2;

  const handleApplySelected = () => {
    if (isDisabled) return;
    void onApplyDice(
      die1,
      die2,
      isOpeningRoll ? openingWinnerSide : undefined
    );
  };

  const handleApplySpecificDouble = (val: number) => {
    if (isDisabled) return;
    setDie1(val);
    setDie2(val);
    void onApplyDice(
      val,
      val,
      isOpeningRoll ? openingWinnerSide : undefined
    );
  };

  const handleApplyRandomDouble = () => {
    if (isDisabled) return;
    const val = pickRandomDoubleDieValue();
    setDie1(val);
    setDie2(val);
    void onApplyDice(
      val,
      val,
      isOpeningRoll ? openingWinnerSide : undefined
    );
  };

  return (
    <section
      className={`rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)] shadow-xl ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
      }`}
      data-testid="admin-dice-control-panel"
      aria-label={t('adminDiceTitle')}
    >
      {/* Header / Drag Handle */}
      <div
        {...dragHandleProps}
        className={`flex items-center justify-between gap-2 pb-2 border-b border-[var(--color-border-subtle)] ${
          dragHandleProps
            ? isDragging
              ? 'cursor-grabbing select-none touch-none'
              : 'cursor-grab select-none touch-none'
            : ''
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {dragHandleProps && (
            <GripHorizontal
              className="w-3.5 h-3.5 text-[var(--color-text-dim)] shrink-0"
              aria-hidden="true"
            />
          )}
          <ShieldCheck className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
          <span className="text-xs font-bold text-[var(--color-text)] truncate">
            {t('adminDiceTitle')}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] font-semibold text-[var(--color-accent)] whitespace-nowrap">
            {isOpeningRoll
              ? t('adminDiceOpeningLabel')
              : t('adminDiceTurnLabel', { side: activeSideLabel })}
          </span>
          {isFloating && onDockBack && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onDockBack}
              data-testid="admin-dice-dock-btn"
              aria-label="Dock"
              className="p-1 rounded-md text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
            >
              <Pin className="w-3.5 h-3.5" />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onClose}
              data-testid="admin-dice-close-btn"
              aria-label={t('close')}
              className="p-1 rounded-md text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Opening roll winner side helper */}
      {isOpeningRoll && (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-[var(--color-text-muted)]">{t('adminDiceOpeningLabel')}:</span>
          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)]">
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => setOpeningWinnerSide('white')}
              className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                openingWinnerSide === 'white'
                  ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                  : 'text-[var(--color-text-muted)] border border-transparent'
              }`}
            >
              {t('white')}
            </button>
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => setOpeningWinnerSide('black')}
              className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                openingWinnerSide === 'black'
                  ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                  : 'text-[var(--color-text-muted)] border border-transparent'
              }`}
            >
              {t('black')}
            </button>
          </div>
        </div>
      )}

      {/* Visual preview */}
      <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] px-2.5 py-2">
        <div className="flex items-center gap-2">
          <DieFace value={die1} compact />
          <DieFace value={die2} compact />
        </div>
        <div className="text-right">
          <div
            className="font-mono-tabular text-sm font-bold text-[var(--color-text)]"
            data-testid="admin-dice-selected-preview"
          >
            {die1} – {die2}
          </div>
          <div className="text-[10px] font-semibold text-[var(--color-text-muted)]">
            {isDoubleSelected ? t('adminDiceDoubleInfo') : t('adminDiceNormalInfo')}
          </div>
        </div>
      </div>

      {/* Die 1 Selector */}
      <div className="space-y-1">
        <div className="text-[11px] font-semibold text-[var(--color-text-muted)]">
          {t('adminDiceDie1')}
        </div>
        <div className="grid grid-cols-6 gap-1">
          {DIE_VALUES.map((val) => {
            const active = die1 === val;
            return (
              <button
                key={val}
                type="button"
                disabled={isDisabled}
                aria-pressed={active}
                data-testid={`admin-die1-${val}`}
                onClick={() => setDie1(val)}
                className={`h-8 rounded-lg font-mono-tabular text-xs font-bold border transition-colors cursor-pointer disabled:opacity-45 ${
                  active
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent-hover)] shadow-sm'
                    : 'bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                {val}
              </button>
            );
          })}
        </div>
      </div>

      {/* Die 2 Selector */}
      <div className="space-y-1">
        <div className="text-[11px] font-semibold text-[var(--color-text-muted)]">
          {t('adminDiceDie2')}
        </div>
        <div className="grid grid-cols-6 gap-1">
          {DIE_VALUES.map((val) => {
            const active = die2 === val;
            return (
              <button
                key={val}
                type="button"
                disabled={isDisabled}
                aria-pressed={active}
                data-testid={`admin-die2-${val}`}
                onClick={() => setDie2(val)}
                className={`h-8 rounded-lg font-mono-tabular text-xs font-bold border transition-colors cursor-pointer disabled:opacity-45 ${
                  active
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent-hover)] shadow-sm'
                    : 'bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                {val}
              </button>
            );
          })}
        </div>
      </div>

      {/* Throw selected dice button */}
      <button
        type="button"
        disabled={isDisabled}
        onClick={handleApplySelected}
        data-testid="admin-roll-selected-btn"
        className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:bg-[var(--color-surface-active)] disabled:text-[var(--color-text-dim)] text-[var(--color-accent-text)] font-bold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
      >
        {busy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Dices className="w-3.5 h-3.5" />
        )}
        <span>{t('adminDiceRollSelected')}</span>
      </button>

      {/* Quick Doubles */}
      <div className="pt-2 border-t border-[var(--color-border-subtle)] space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[var(--color-accent)]">
            {t('adminDiceQuickDoubles')}
          </span>
        </div>

        <div className="grid grid-cols-6 gap-1">
          {DIE_VALUES.map((val) => (
            <button
              key={val}
              type="button"
              disabled={isDisabled}
              data-testid={`admin-double-${val}`}
              onClick={() => handleApplySpecificDouble(val)}
              className="h-7 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] hover:border-[var(--color-accent)] disabled:opacity-45 font-mono-tabular text-[11px] font-bold text-[var(--color-accent)] transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {val}-{val}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={isDisabled}
          onClick={handleApplyRandomDouble}
          data-testid="admin-random-double-btn"
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-[var(--color-accent-border)] bg-[var(--color-accent-soft)] hover:bg-[var(--color-surface-hover)] disabled:opacity-45 text-xs font-bold text-[var(--color-accent)] transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--color-accent)]" />
          <span>{t('adminDiceRandomDouble')}</span>
        </button>
      </div>

      {error && (
        <div
          className="rounded-lg border border-[#74342d] bg-[#2a1513] px-2.5 py-1.5 text-[11px] font-semibold text-[#fca5a5]"
          data-testid="admin-dice-error"
          role="alert"
        >
          {error}
        </div>
      )}

      {notice && !error && (
        <div
          className="rounded-lg border border-[#2d4932] bg-[#142017] px-2.5 py-1.5 text-[11px] font-semibold text-[#86efac]"
          data-testid="admin-dice-notice"
        >
          {notice}
        </div>
      )}
    </section>
  );
};
