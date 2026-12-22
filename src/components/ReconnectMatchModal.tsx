import React, { useEffect, useRef, useState } from 'react';
import { Banknote, Clock, Flag, RotateCcw, WifiOff } from 'lucide-react';
import { Player, RoomState } from '../game/types';
import { formatCredits } from '../game/skinShop';
import { AvatarDisplay } from './AvatarDisplay';

interface ReconnectMatchModalProps {
  room: RoomState;
  busy?: boolean;
  error?: string | null;
  deadlineMs?: number | null;
  timedSide?: Player;
  onReconnect: () => void;
  onSurrender: () => void;
  onExpired?: () => void;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ReconnectMatchModal: React.FC<ReconnectMatchModalProps> = ({
  room,
  busy = false,
  error = null,
  deadlineMs = null,
  timedSide,
  onReconnect,
  onSurrender,
  onExpired,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const expiredKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    if (!deadlineMs || deadlineMs <= 0) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => {
      window.clearInterval(id);
    };
  }, [deadlineMs, room.roomCode]);

  const remainingMs =
    deadlineMs && deadlineMs > 0 ? Math.max(0, deadlineMs - nowMs) : null;

  useEffect(() => {
    if (remainingMs === null || remainingMs > 0 || !onExpired) return;
    const key = `${room.roomCode ?? room.roomId}:${deadlineMs}`;
    if (expiredKeyRef.current === key) return;
    expiredKeyRef.current = key;
    onExpired();
  }, [deadlineMs, onExpired, remainingMs, room.roomCode, room.roomId]);

  const localSide: Player = room.localSide ?? 'white';
  const oppSide: Player = localSide === 'white' ? 'black' : 'white';
  const opponent = room.players[oppSide];
  const modeLabel = room.mode === 'short' ? 'Короткие нарды' : 'Длинные нарды';
  const stake = room.stake ?? 0;
  const formatLabel =
    room.targetScore === 1
      ? 'До 1 победы'
      : `До ${room.targetScore} (${room.scoringMode === 'wins' ? 'побед' : 'очков'})`;
  const isUrgent = remainingMs !== null && remainingMs <= 30_000;
  const isLocalTimer = !timedSide || timedSide === localSide;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reconnect-modal-title"
      data-testid="reconnect-match-modal"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)] p-6 sm:p-7 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="w-14 h-14 rounded-full bg-[var(--color-surface-active)] border border-[var(--color-accent)] flex items-center justify-center mb-3.5">
            <WifiOff className="w-7 h-7 text-[var(--color-accent)]" />
          </div>

          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
            {modeLabel}
            {room.roomCode ? ` · ${room.roomCode}` : ''}
          </div>
          <h2
            id="reconnect-modal-title"
            className="font-display text-2xl sm:text-3xl font-bold text-[var(--color-text)] mt-1"
          >
            Незавершённая игра
          </h2>
          <p className="mt-1.5 text-sm text-[var(--color-text-secondary)]">
            У вас есть незавершённая игра. Хотите вернуться?
          </p>

          {remainingMs !== null && (
            <div
              data-testid="reconnect-countdown"
              className={`w-full mt-3.5 inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                isUrgent
                  ? 'border-[#7a2e28] bg-[#2f1513] text-[#fecaca]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)]'
              }`}
            >
              <Clock className={`w-4 h-4 shrink-0 ${isUrgent ? 'text-[#f87171]' : 'text-[var(--color-accent)]'}`} />
              <span>
                {remainingMs <= 0
                  ? 'Время вышло — завершение матча...'
                  : isLocalTimer
                  ? 'До авто-поражения:'
                  : 'Ожидание соперника:'}
              </span>
              {remainingMs > 0 && (
                <span className="font-mono-tabular text-sm font-bold text-[var(--color-text)]">
                  {formatCountdown(remainingMs)}
                </span>
              )}
            </div>
          )}

          <div className="w-full mt-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <AvatarDisplay
                avatar={opponent.avatar}
                name={opponent.name}
                size="md"
              />
              <div className="min-w-0 text-left">
                <div className="text-xs text-[var(--color-text-muted)]">
                  Соперник
                </div>
                <div className="text-sm font-bold text-[var(--color-text)] truncate">
                  {opponent.name}
                </div>
                <div className="text-[11px] text-[var(--color-text-dim)] truncate">
                  {formatLabel}
                </div>
              </div>
            </div>

            <div className="text-right shrink-0">
              <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-muted)]">
                Счёт серии
              </div>
              <div className="font-mono-tabular text-xl font-bold text-[var(--color-text)]">
                {room.scores.white} : {room.scores.black}
              </div>
              {stake > 0 && (
                <div className="inline-flex items-center gap-1 text-[11px] font-mono-tabular font-semibold text-emerald-200 mt-0.5">
                  <Banknote className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>{formatCredits(stake)}</span>
                </div>
              )}
            </div>
          </div>

          {error && (
            <div
              className="w-full mt-3 rounded-lg border border-[#562925] bg-[#2a1513] px-3 py-2 text-xs text-[#f3cbc6] text-left"
              data-testid="reconnect-error"
            >
              {error}
            </div>
          )}

          <div className="w-full mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onReconnect}
              disabled={busy || remainingMs === 0}
              data-testid="reconnect-resume-btn"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 text-[var(--color-accent-text)] font-bold text-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{busy ? 'Подключение...' : 'Вернуться в игру'}</span>
            </button>

            <button
              type="button"
              onClick={onSurrender}
              disabled={busy}
              data-testid="reconnect-surrender-btn"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#562925] bg-[#2a1513] hover:bg-[#3a1c19] disabled:opacity-50 text-[#f3cbc6] font-semibold text-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Flag className="w-4 h-4 text-[#f87171]" />
              <span>Выйти / Сдаться</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
