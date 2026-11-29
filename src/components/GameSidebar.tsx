import React from 'react';
import {
  BookOpen,
  Flag,
  Home,
  Undo2,
  UserCog,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Player, RoomState } from '../game/types';
import { AvatarDisplay } from './AvatarDisplay';

interface GameSidebarProps {
  room: RoomState;
  whitePip: number;
  blackPip: number;
  secondsLeft: number | null;
  autoRoll: boolean;
  muted: boolean;
  canUndo: boolean;
  canSurrender: boolean;
  onToggleAutoRoll: () => void;
  onToggleMute: () => void;
  onUndo: () => void;
  onSurrender: () => void;
  onBackToMenu: () => void;
  onOpenProfile: () => void;
  onOpenRules: () => void;
}

function formatSeconds(sec: number | null): string {
  if (sec === null) return '--:--';
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const GameSidebar: React.FC<GameSidebarProps> = ({
  room,
  whitePip,
  blackPip,
  secondsLeft,
  autoRoll,
  muted,
  canUndo,
  canSurrender,
  onToggleAutoRoll,
  onToggleMute,
  onUndo,
  onSurrender,
  onBackToMenu,
  onOpenProfile,
  onOpenRules,
}) => {
  const { boardState, players, scores, targetScore, mode, scoringMode } = room;
  const localSide: Player = room.localSide ?? 'white';
  const activePlayer: Player = boardState.currentPlayer;
  const isOnline = room.opponent === 'online';
  const isBlackTurn = activePlayer === 'black' && room.status === 'playing';
  const isWhiteTurn = activePlayer === 'white' && room.status === 'playing';

  const getSideStatusText = (side: Player) => {
    const isTurn = side === 'black' ? isBlackTurn : isWhiteTurn;
    const player = players[side];
    if (room.status === 'lobby' && isOnline && side !== localSide) {
      return 'Ждём соперника...';
    }
    if (room.status === 'abandoned') {
      return isOnline && side !== localSide ? 'Вышел из игры' : 'Матч завершён';
    }
    if (isTurn) {
      if (player.isBot) return 'Думает…';
      return side === localSide ? 'Ваш ход' : 'Ходит';
    }
    if (player.isBot) return 'Бот';
    return 'Ждёт хода';
  };

  const blackStatusText = getSideStatusText('black');
  const whiteStatusText = getSideStatusText('white');

  const formatLabel =
    targetScore === 1
      ? '1 игра'
      : `До ${targetScore} (${
          scoringMode === 'wins' ? 'по победам' : 'обычная / марс'
        })`;

  return (
    <>
      {/* Desktop Left Sidebar (fixed ~264px, fits 100dvh without scrolling) */}
      <aside
        className="hidden lg:flex lg:flex-col lg:w-[264px] h-full min-h-0 shrink-0 rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-2.5 justify-between gap-2 shadow-xl overflow-y-auto"
        data-testid="desktop-sidebar"
      >
        {/* Top Block — Black Player Card */}
        <section
          className={`rounded-xl border p-2.5 transition-colors ${
            isBlackTurn
              ? 'border-[#d4a359] bg-[#2a1b12]'
              : 'border-[#3a2618] bg-[#20150e]'
          }`}
          data-testid="opponent-card"
        >
          <div className="flex items-center gap-2.5">
            <AvatarDisplay
              avatar={players.black.avatar}
              name={players.black.name}
              size="md"
              activeRing={isBlackTurn}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1a1310] border border-[#725b4c] shrink-0" />
                <span className="text-sm font-bold text-[#faf2e4] truncate">
                  {players.black.name}
                  {isOnline && localSide === 'black' ? ' (Вы)' : ''}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 mt-0.5 text-xs">
                <span
                  className={
                    isBlackTurn
                      ? 'text-[#e5b869] font-semibold'
                      : 'text-[#a89073]'
                  }
                >
                  {blackStatusText}
                </span>
                <span className="font-mono-tabular text-[#8f775b]">
                  {players.black.rating}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-[#372417] flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-[#a89073]">Pip:</span>
              <span
                className="font-mono-tabular font-bold text-[#faf2e4]"
                data-testid="pip-black"
              >
                {blackPip}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[#a89073]">Таймер:</span>
              <span
                className={`font-mono-tabular font-semibold ${
                  isBlackTurn && secondsLeft !== null && secondsLeft <= 10
                    ? 'text-[#f87171]'
                    : isBlackTurn
                    ? 'text-[#e5b869]'
                    : 'text-[#846e54]'
                }`}
                data-testid="turn-timer-black"
              >
                {isBlackTurn ? formatSeconds(secondsLeft) : '—'}
              </span>
            </div>
          </div>

          {localSide === 'black' && (
            <button
              type="button"
              onClick={onOpenProfile}
              data-testid="sidebar-profile-btn"
              className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#4d3421] bg-[#241810] hover:bg-[#322116] text-xs font-semibold text-[#ecdcc4] transition-colors cursor-pointer"
            >
              <UserCog className="w-3.5 h-3.5 text-[#e5b869]" />
              <span>Профиль / Анкета</span>
            </button>
          )}
        </section>

        {/* Center Block — Match Score & Controls */}
        <section className="rounded-xl border border-[#422c1b] bg-[#150e09] p-2.5 flex flex-col gap-2">
          <div className="text-center">
            <div className="text-[11px] font-semibold tracking-wider uppercase text-[#b59b79]">
              {mode === 'short' ? 'Короткие нарды' : 'Длинные нарды'}
            </div>
            <div className="text-[11px] text-[#91785b]">
              {formatLabel}
            </div>
            {isOnline && room.roomCode && (
              <div
                className="mt-0.5 font-mono-tabular text-[11px] font-semibold tracking-wider text-[#d4a359]"
                data-testid="sidebar-room-code"
              >
                Стол {room.roomCode}
              </div>
            )}
          </div>

          {/* Series Score */}
          <div
            className="flex items-center justify-center gap-4 py-1.5 rounded-lg bg-[#20150e] border border-[#362417]"
            data-testid="match-score"
          >
            <div className="flex flex-col items-center">
              <span className="text-[10px] uppercase tracking-wider text-[#b59b79]">
                Белые
              </span>
              <span className="font-mono-tabular text-2xl font-bold text-[#faf2e4] leading-tight">
                {scores.white}
              </span>
            </div>
            <span className="font-mono-tabular text-xl font-bold text-[#8d7253]">
              :
            </span>
            <div className="flex flex-col items-center">
              <span className="text-[10px] uppercase tracking-wider text-[#b59b79]">
                Чёрные
              </span>
              <span className="font-mono-tabular text-2xl font-bold text-[#faf2e4] leading-tight">
                {scores.black}
              </span>
            </div>
          </div>

          {/* Auto-Roll & Sound Row */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              role="switch"
              aria-checked={autoRoll}
              onClick={onToggleAutoRoll}
              data-testid="autoroll-toggle"
              className={`flex-1 inline-flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                autoRoll
                  ? 'border-[#d4a359] bg-[#312014] text-[#faf2e4]'
                  : 'border-[#3d281a] bg-[#21160f] text-[#bca587] hover:text-[#ebdec9]'
              }`}
            >
              <span>Автобросок</span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  autoRoll ? 'bg-[#d4a359]' : 'bg-[#4b3525]'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full bg-[#1a1008] transition-transform ${
                    autoRoll ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Включить звук' : 'Выключить звук'}
              title={muted ? 'Включить звук' : 'Выключить звук'}
              className="p-1.5 rounded-lg border border-[#3d281a] bg-[#21160f] hover:bg-[#2d1e14] text-[#dfd1bc] transition-colors cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-[#9f8669]" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#d4a359]" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenRules}
              aria-label="Правила игры"
              title="Правила игры"
              className="p-1.5 rounded-lg border border-[#3d281a] bg-[#21160f] hover:bg-[#2d1e14] text-[#dfd1bc] transition-colors cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-[#d4a359]" />
            </button>
          </div>

          {/* Undo, Surrender & Menu */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg border border-[#4a311f] bg-[#261911] hover:bg-[#332217] disabled:opacity-40 text-[#ebdec9] font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3.5 h-3.5 text-[#e5b869]" />
              <span>Отменить ход</span>
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onSurrender}
                disabled={!canSurrender}
                data-testid="surrender-btn"
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#562925] bg-[#2a1513] hover:bg-[#3a1c19] disabled:opacity-40 text-[#f3cbc6] font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Flag className="w-3.5 h-3.5 text-[#f87171]" />
                <span>Сдаться</span>
              </button>

              <button
                type="button"
                onClick={onBackToMenu}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#3d281a] bg-[#21160f] hover:bg-[#2d1e14] text-[#dfd1bc] font-semibold text-xs transition-colors cursor-pointer"
              >
                <Home className="w-3.5 h-3.5 text-[#cbb699]" />
                <span>{isOnline ? 'Лобби' : 'Меню'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Bottom Block — White Player Card */}
        <section
          className={`rounded-xl border p-2.5 transition-colors ${
            isWhiteTurn
              ? 'border-[#d4a359] bg-[#2a1b12]'
              : 'border-[#3a2618] bg-[#20150e]'
          }`}
          data-testid="player-card"
        >
          <div className="flex items-center gap-2.5">
            <AvatarDisplay
              avatar={players.white.avatar}
              name={players.white.name}
              size="md"
              activeRing={isWhiteTurn}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#f4ebd9] border border-[#a88e67] shrink-0" />
                <span className="text-sm font-bold text-[#faf2e4] truncate">
                  {players.white.name}
                  {isOnline && localSide === 'white' ? ' (Вы)' : ''}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 mt-0.5 text-xs">
                <span
                  className={
                    isWhiteTurn
                      ? 'text-[#e5b869] font-semibold'
                      : 'text-[#a89073]'
                  }
                >
                  {whiteStatusText}
                </span>
                <span className="font-mono-tabular text-[#8f775b]">
                  {players.white.rating}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-[#372417] flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-[#a89073]">Pip:</span>
              <span
                className="font-mono-tabular font-bold text-[#faf2e4]"
                data-testid="pip-white"
              >
                {whitePip}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[#a89073]">Таймер:</span>
              <span
                className={`font-mono-tabular font-semibold ${
                  isWhiteTurn && secondsLeft !== null && secondsLeft <= 10
                    ? 'text-[#f87171]'
                    : isWhiteTurn
                    ? 'text-[#e5b869]'
                    : 'text-[#846e54]'
                }`}
                data-testid="turn-timer-white"
              >
                {isWhiteTurn ? formatSeconds(secondsLeft) : '—'}
              </span>
            </div>
          </div>

          {localSide === 'white' && (
            <button
              type="button"
              onClick={onOpenProfile}
              data-testid="sidebar-profile-btn"
              className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#4d3421] bg-[#241810] hover:bg-[#322116] text-xs font-semibold text-[#ecdcc4] transition-colors cursor-pointer"
            >
              <UserCog className="w-3.5 h-3.5 text-[#e5b869]" />
              <span>Профиль / Анкета</span>
            </button>
          )}
        </section>
      </aside>

      {/* Mobile Top Strip (< lg) — Black Player + Match Score + Quick Icons */}
      <div
        className="lg:hidden flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#1b120c]/95 border border-[#49301d] shadow-md"
        data-testid="mobile-top-hud"
      >
        <div className="flex items-center gap-2 min-w-0">
          <AvatarDisplay
            avatar={players.black.avatar}
            name={players.black.name}
            size="sm"
            activeRing={isBlackTurn}
          />
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#faf2e4] truncate">
              {players.black.name}
              {isOnline && localSide === 'black' ? ' (Вы)' : ''}
            </div>
            <div className="text-[11px] text-[#bfa98a] font-mono-tabular">
              Pip {blackPip} ·{' '}
              {isBlackTurn ? formatSeconds(secondsLeft) : blackStatusText}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#241810] border border-[#452e1d] font-mono-tabular text-sm font-bold text-[#faf2e4] shrink-0">
          <span>{scores.white}</span>
          <span className="text-[#8e7456]">:</span>
          <span>{scores.black}</span>
          {targetScore > 1 && (
            <span className="text-[10px] font-normal text-[#b59b79] ml-0.5">
              /{targetScore}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Включить звук' : 'Выключить звук'}
            className="p-1.5 rounded-lg border border-[#3e2919] bg-[#241810] text-[#dfd1bc]"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-[#9f8669]" />
            ) : (
              <Volume2 className="w-4 h-4 text-[#d4a359]" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenRules}
            aria-label="Правила"
            className="p-1.5 rounded-lg border border-[#3e2919] bg-[#241810] text-[#dfd1bc]"
          >
            <BookOpen className="w-4 h-4 text-[#d4a359]" />
          </button>
          <button
            type="button"
            onClick={onBackToMenu}
            aria-label="Выход в меню"
            className="p-1.5 rounded-lg border border-[#3e2919] bg-[#241810] text-[#dfd1bc]"
          >
            <Home className="w-4 h-4 text-[#cbb699]" />
          </button>
        </div>
      </div>

      {/* Mobile Bottom White Player Strip (< lg) */}
      <div
        className="lg:hidden order-last flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#1b120c]/95 border border-[#49301d] shadow-md"
        data-testid="mobile-bottom-hud"
      >
        <button
          type="button"
          onClick={onOpenProfile}
          className="flex items-center gap-2 min-w-0 text-left"
        >
          <AvatarDisplay
            avatar={players.white.avatar}
            name={players.white.name}
            size="sm"
            activeRing={isWhiteTurn}
          />
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#faf2e4] truncate">
              {players.white.name}
              {isOnline && localSide === 'white' ? ' (Вы)' : ''}
            </div>
            <div className="text-[11px] text-[#bfa98a] font-mono-tabular">
              Pip {whitePip} ·{' '}
              {isWhiteTurn ? formatSeconds(secondsLeft) : whiteStatusText}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={autoRoll}
            onClick={onToggleAutoRoll}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap ${
              autoRoll
                ? 'border-[#d4a359] bg-[#312014] text-[#faf2e4]'
                : 'border-[#3d281a] bg-[#21160f] text-[#bca587]'
            }`}
          >
            Авто: {autoRoll ? 'Вкл' : 'Выкл'}
          </button>
          <button
            type="button"
            onClick={onSurrender}
            disabled={!canSurrender}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#562925] bg-[#2a1513] disabled:opacity-40 text-[#f3cbc6] text-[11px] font-semibold"
          >
            <Flag className="w-3 h-3 text-[#f87171]" />
            <span>Сдаться</span>
          </button>
        </div>
      </div>
    </>
  );
};
