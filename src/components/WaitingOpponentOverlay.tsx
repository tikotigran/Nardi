import React from 'react';
import { Loader2, LogOut, UserRoundSearch } from 'lucide-react';
import { Player, RoomState } from '../game/types';
import { AvatarDisplay } from './AvatarDisplay';

interface WaitingOpponentOverlayProps {
  room: RoomState;
  onCancelWaiting: () => void;
}

export const WaitingOpponentOverlay: React.FC<WaitingOpponentOverlayProps> = ({
  room,
  onCancelWaiting,
}) => {
  const localSide: Player = room.localSide ?? 'white';
  const oppSide: Player = localSide === 'white' ? 'black' : 'white';
  const me = room.players[localSide];

  const formatLabel =
    room.targetScore === 1
      ? '1 игра'
      : `До ${room.targetScore} (${
          room.scoringMode === 'wins' ? 'по победам' : 'обычная / марс'
        })`;

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-[#110a06]/80 backdrop-blur-[2px] rounded-2xl"
      data-testid="waiting-opponent-screen"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#6e4c2e] bg-[#1c120c]/98 p-5 sm:p-6 shadow-2xl text-center space-y-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center justify-center gap-2 text-xs font-semibold text-[#e5b869]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Стол открыт в лобби</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#faf2e4]">
            Ждём соперника...
          </h2>
          <p className="text-xs sm:text-sm text-[#bfa98a]">
            {room.mode === 'short' ? 'Короткие нарды' : 'Длинные нарды'} ·{' '}
            {formatLabel}
          </p>
        </div>

        {/* Two Seats Visual */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl border border-[#3a2618] bg-[#140d09] p-4">
          {/* Creator Seat */}
          <div className="flex flex-col items-center gap-2 min-w-0">
            <AvatarDisplay
              avatar={me.avatar}
              name={me.name}
              size="lg"
              activeRing
            />
            <div className="min-w-0 w-full">
              <div className="text-sm font-bold text-[#faf2e4] truncate">
                {me.name}
              </div>
              <div className="text-[11px] text-[#bfa98a]">
                {localSide === 'white' ? 'Белые' : 'Чёрные'} · {me.rating}
              </div>
            </div>
          </div>

          <div className="text-xs font-bold text-[#9c8467] px-1">VS</div>

          {/* Waiting Opponent Seat */}
          <div className="flex flex-col items-center gap-2 min-w-0">
            <div className="relative w-14 h-14 rounded-full border-2 border-dashed border-[#6d4b2d] bg-[#21150e] flex items-center justify-center">
              <UserRoundSearch className="w-6 h-6 text-[#d4a359] animate-pulse" />
            </div>
            <div className="min-w-0 w-full">
              <div className="text-sm font-semibold text-[#e5b869] truncate">
                Ждём соперника...
              </div>
              <div className="text-[11px] text-[#9c8467]">
                {oppSide === 'white' ? 'Белые' : 'Чёрные'}
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onCancelWaiting}
          data-testid="cancel-waiting-table-btn"
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] text-sm font-semibold text-[#fca5a5] transition-colors whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Отменить / Выйти в лобби</span>
        </button>
      </div>
    </div>
  );
};
