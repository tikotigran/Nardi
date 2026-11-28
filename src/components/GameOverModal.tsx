import React from 'react';
import { ArrowRight, Home, RotateCcw, Trophy } from 'lucide-react';
import { getVictoryRankLabel } from '../game/rules';
import { RoomState } from '../game/types';
import { AvatarDisplay } from './AvatarDisplay';

interface GameOverModalProps {
  room: RoomState;
  onNextRound: () => void;
  onRematch: () => void;
  onBackToMenu: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  room,
  onNextRound,
  onRematch,
  onBackToMenu,
}) => {
  const { status, lastRoundResult, players, scores, targetScore, mode, boardState } =
    room;

  if (!lastRoundResult || (status !== 'round_over' && status !== 'match_over')) {
    return null;
  }

  const isMatchOver = status === 'match_over';
  const roundWinnerPlayer = players[lastRoundResult.winner];
  const matchWinnerSide = scores.white >= scores.black ? 'white' : 'black';
  const matchWinnerPlayer = players[matchWinnerSide];

  const rankDescription = lastRoundResult.bySurrender
    ? 'Соперник сдался'
    : getVictoryRankLabel(lastRoundResult.rank);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-title"
      data-testid="gameover-modal"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#724e2f] bg-[#1e140e] text-[#f3ead8] p-6 sm:p-7 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="w-14 h-14 rounded-full bg-[#362416] border border-[#d4a359] flex items-center justify-center mb-3.5">
            <Trophy className="w-7 h-7 text-[#e5b869]" />
          </div>

          {isMatchOver ? (
            <>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#d4a359]">
                {targetScore === 1 ? 'Партия завершена' : 'Матч завершён'}
              </div>
              <h2
                id="gameover-title"
                className="font-display text-3xl font-bold text-[#faf2e4] mt-1"
              >
                Победил {matchWinnerPlayer.name}
              </h2>
            </>
          ) : (
            <>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#d4a359]">
                Партия №{lastRoundResult.roundNumber} завершена
              </div>
              <h2
                id="gameover-title"
                className="font-display text-3xl font-bold text-[#faf2e4] mt-1"
              >
                Выиграл {roundWinnerPlayer.name}
              </h2>
            </>
          )}

          <p className="mt-1.5 text-sm font-medium text-[#e5b869]">
            {rankDescription} (+{lastRoundResult.pointsAwarded}{' '}
            {lastRoundResult.pointsAwarded === 1
              ? 'очко'
              : lastRoundResult.pointsAwarded < 5
              ? 'очка'
              : 'очков'}
            )
          </p>
        </div>

        {/* Series Scoreboard */}
        <div className="mt-5 rounded-xl bg-[#160f0a] border border-[#3a2618] p-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <AvatarDisplay
              avatar={players.white.avatar}
              name={players.white.name}
              size="sm"
            />
            <span className="text-xs font-semibold text-[#faf2e4] truncate">
              {players.white.name}
            </span>
          </div>

          <div className="px-3 py-1 rounded-lg bg-[#241810] border border-[#49301e] font-mono-tabular text-lg font-bold text-[#faf2e4] shrink-0">
            {scores.white} : {scores.black}
            {targetScore > 1 && (
              <span className="text-xs font-normal text-[#a99173] ml-1.5">
                до {targetScore}
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 min-w-0 flex-1">
            <span className="text-xs font-semibold text-[#faf2e4] truncate text-right">
              {players.black.name}
            </span>
            <AvatarDisplay
              avatar={players.black.avatar}
              name={players.black.name}
              size="sm"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3 border-y border-[#3b2718] py-3.5 text-center">
          <div>
            <div className="text-[11px] text-[#a99173]">Режим</div>
            <div className="text-sm font-semibold text-[#f3ead8] mt-0.5">
              {mode === 'short' ? 'Короткие' : 'Длинные'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#a99173]">Сброс проигр.</div>
            <div className="font-mono-tabular text-sm font-semibold text-[#f3ead8] mt-0.5">
              {lastRoundResult.loserBorneOff}/15
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#a99173]">Ходов в партии</div>
            <div className="font-mono-tabular text-sm font-semibold text-[#f3ead8] mt-0.5">
              {boardState.turnNumber}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-col sm:flex-row gap-3">
          {isMatchOver ? (
            <>
              <button
                type="button"
                data-start="true"
                data-testid="rematch-btn"
                onClick={onRematch}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] text-[#1a1008] font-bold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Реванш</span>
              </button>
              <button
                type="button"
                data-testid="back-to-settings-btn"
                onClick={onBackToMenu}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#4c3320] bg-[#261911] hover:bg-[#322116] text-[#e8d9c3] font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                <Home className="w-4 h-4" />
                <span>Новые настройки</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-start="true"
                data-testid="next-round-btn"
                onClick={onNextRound}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] text-[#1a1008] font-bold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Следующая партия</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onBackToMenu}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[#4c3320] bg-[#261911] hover:bg-[#322116] text-[#e8d9c3] font-semibold text-sm transition-colors whitespace-nowrap cursor-pointer"
              >
                <Home className="w-4 h-4" />
                <span>Меню</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
