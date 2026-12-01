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
import { pickRandomDoubleDieValue } from '../services/adminDiceLogic';
import { DieFace } from './DiceTray';

export interface AdminDiceControlPanelProps {
  isAdmin: boolean;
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
  const [die1, setDie1] = useState<number>(() => boardState.dice?.[0] ?? 6);
  const [die2, setDie2] = useState<number>(() => boardState.dice?.[1] ?? 5);
  const [openingWinnerSide, setOpeningWinnerSide] = useState<Player>('white');

  useEffect(() => {
    if (boardState.dice) {
      setDie1(boardState.dice[0]);
      setDie2(boardState.dice[1]);
    }
  }, [boardState.dice]);

  // Security & visibility guard: never render anything for non-admin users
  if (isAdmin !== true) {
    return null;
  }

  const isDisabled =
    busy ||
    roomStatus !== 'playing' ||
    boardState.turnPhase === 'game_over' ||
    Boolean(boardState.winInfo);

  const isOpeningRoll = boardState.turnPhase === 'opening_roll';
  const activeSideLabel =
    boardState.currentPlayer === 'white' ? 'Белые' : 'Чёрные';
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
      className={`rounded-xl border border-[#72512b] bg-[#1a110b] text-[#f4ead8] shadow-xl ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
      }`}
      data-testid="admin-dice-control-panel"
      aria-label="Управление зарами для администратора"
    >
      {/* Header / Drag Handle */}
      <div
        {...dragHandleProps}
        className={`flex items-center justify-between gap-2 pb-2 border-b border-[#342215] ${
          dragHandleProps
            ? isDragging
              ? 'cursor-grabbing select-none touch-none'
              : 'cursor-grab select-none touch-none'
            : ''
        }`}
        title={dragHandleProps ? 'Перетащите окно в любое место экрана' : undefined}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {dragHandleProps && (
            <GripHorizontal
              className="w-3.5 h-3.5 text-[#9c8467] shrink-0"
              aria-hidden="true"
            />
          )}
          <ShieldCheck className="w-4 h-4 text-[#e5b869] shrink-0" />
          <span className="text-xs font-bold text-[#faf2e4] truncate">
            Управление зарами
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] font-semibold text-[#e5b869] whitespace-nowrap">
            {isOpeningRoll ? 'Жребий 1-го хода' : `Ход: ${activeSideLabel}`}
          </span>
          {isFloating && onDockBack && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onDockBack}
              data-testid="admin-dice-dock-btn"
              aria-label="Закрепить окно обратно в панели"
              title="Закрепить обратно в боковой панели"
              className="p-1 rounded-md text-[#bfa98a] hover:text-[#faf2e4] hover:bg-[#2a1b10] cursor-pointer"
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
              aria-label="Закрыть панель управления зарами"
              className="p-1 rounded-md text-[#bfa98a] hover:text-[#faf2e4] hover:bg-[#2a1b10] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Opening roll winner side helper (for forced doubles on turn 0) */}
      {isOpeningRoll && (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-[#bfa98a]">При дубле ходит:</span>
          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#120b07] border border-[#3a2618]">
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => setOpeningWinnerSide('white')}
              className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                openingWinnerSide === 'white'
                  ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
                  : 'text-[#bfa98a] border border-transparent'
              }`}
            >
              Белые
            </button>
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => setOpeningWinnerSide('black')}
              className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                openingWinnerSide === 'black'
                  ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
                  : 'text-[#bfa98a] border border-transparent'
              }`}
            >
              Чёрные
            </button>
          </div>
        </div>
      )}

      {/* Visual preview + selected label */}
      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#3a2618] bg-[#140d09] px-2.5 py-2">
        <div className="flex items-center gap-2">
          <DieFace value={die1} compact />
          <DieFace value={die2} compact />
        </div>
        <div className="text-right">
          <div
            className="font-mono-tabular text-sm font-bold text-[#faf2e4]"
            data-testid="admin-dice-selected-preview"
          >
            {die1} – {die2}
          </div>
          <div className="text-[10px] font-semibold text-[#bfa98a]">
            {isDoubleSelected ? 'Дубль · 4 хода' : 'Обычный бросок · 2 хода'}
          </div>
        </div>
      </div>

      {/* Die 1 Selector (1-6) */}
      <div className="space-y-1">
        <div className="text-[11px] font-semibold text-[#bfa98a]">
          Первый зар (1–6)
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
                    ? 'bg-[#d4a359] text-[#1a1008] border-[#f0ca86] shadow-sm'
                    : 'bg-[#241810] text-[#ebdec9] border-[#4a311f] hover:bg-[#322116]'
                }`}
              >
                {val}
              </button>
            );
          })}
        </div>
      </div>

      {/* Die 2 Selector (1-6) */}
      <div className="space-y-1">
        <div className="text-[11px] font-semibold text-[#bfa98a]">
          Второй зар (1–6)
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
                    ? 'bg-[#d4a359] text-[#1a1008] border-[#f0ca86] shadow-sm'
                    : 'bg-[#241810] text-[#ebdec9] border-[#4a311f] hover:bg-[#322116]'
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
        className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#d4a359] hover:bg-[#e1b46c] disabled:bg-[#332216] disabled:text-[#7c654d] text-[#1a1008] font-bold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
      >
        {busy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Dices className="w-3.5 h-3.5" />
        )}
        <span>Бросить выбранные зары</span>
      </button>

      {/* Quick Doubles ("Близнецы") */}
      <div className="pt-2 border-t border-[#342215] space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[#e5b869]">
            Быстрые дубли («Близнецы»)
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
              className="h-7 rounded-md border border-[#5a3b22] bg-[#2a1b10] hover:bg-[#3b2617] hover:border-[#d4a359] disabled:opacity-45 font-mono-tabular text-[11px] font-bold text-[#f3d193] transition-colors cursor-pointer disabled:cursor-not-allowed"
              title={`Бросить дубль ${val}-${val} (4 хода)`}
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
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-[#d4a359]/60 bg-[#2a1b10] hover:bg-[#382416] disabled:opacity-45 text-xs font-bold text-[#f3d193] transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#e5b869]" />
          <span>Дубль (Близнецы)</span>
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
