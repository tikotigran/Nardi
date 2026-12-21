import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Banknote,
  Check,
  Copy,
  Crown,
  Flame,
  Pencil,
  Plus,
  Shield,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { PlayerProfile } from '../game/types';
import {
  PlayerRankId,
  ProfileStatsTab,
  deriveNumericPlayerId,
  getPlayerRank,
  resolveProfileDisplayStats,
} from '../services/playerStatsLogic';
import { formatCredits } from '../game/skinShop';
import { AvatarDisplay } from './AvatarDisplay';

interface PlayerProfileModalProps {
  isOpen: boolean;
  profile: PlayerProfile;
  coinsBalance: number;
  actorId: string;
  cloudProfileSynced?: boolean;
  cloudProfileError?: string | null;
  onOpenBalance: () => void;
  onEditProfile: () => void;
  onClose: () => void;
}

const RANK_STYLES: Record<
  PlayerRankId,
  { badgeClass: string; iconClass: string; barClass: string }
> = {
  novice: {
    badgeClass: 'border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)]',
    iconClass: 'text-[var(--color-text-muted)]',
    barClass: 'from-[var(--color-accent-deep)] to-[var(--color-accent)]',
  },
  player: {
    badgeClass: 'border-[#a5773c]/70 bg-[#362413] text-[#f3d18d]',
    iconClass: 'text-[#e5b869]',
    barClass: 'from-[#b57e33] to-[#e9bd6a]',
  },
  master: {
    badgeClass: 'border-[#d4a359]/80 bg-[#3f2812] text-[#ffe19b]',
    iconClass: 'text-[#f6cb70]',
    barClass: 'from-[#c99235] to-[#f7d581]',
  },
  legend: {
    badgeClass:
      'border-[#f2cc78]/90 bg-gradient-to-r from-[#4b2f10] via-[#5e3a14] to-[#4b2f10] text-[#fff0c2] shadow-[0_0_16px_rgba(240,200,121,0.28)]',
    iconClass: 'text-[#ffe184]',
    barClass: 'from-[#e2a93f] via-[#ffe294] to-[#d99d34]',
  },
};

function RankIcon({ rankId, className }: { rankId: PlayerRankId; className: string }) {
  switch (rankId) {
    case 'legend':
      return <Crown className={className} aria-hidden="true" />;
    case 'master':
      return <Award className={className} aria-hidden="true" />;
    case 'player':
      return <Shield className={className} aria-hidden="true" />;
    default:
      return <Sparkles className={className} aria-hidden="true" />;
  }
}

export const PlayerProfileModal: React.FC<PlayerProfileModalProps> = ({
  isOpen,
  profile,
  coinsBalance,
  actorId,
  cloudProfileSynced = true,
  cloudProfileError = null,
  onOpenBalance,
  onEditProfile,
  onClose,
}) => {
  const [statsTab, setStatsTab] = useState<ProfileStatsTab>('all');
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStatsTab('all');
    setCopiedId(false);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const numericId = useMemo(
    () => deriveNumericPlayerId(actorId || profile.id),
    [actorId, profile.id]
  );

  const rank = useMemo(() => getPlayerRank(profile.rating), [profile.rating]);
  const rankStyle = RANK_STYLES[rank.id];

  const stats = useMemo(
    () => resolveProfileDisplayStats(profile, statsTab),
    [profile, statsTab]
  );

  if (!isOpen) return null;

  const handleCopyId = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(numericId);
      } else {
        const input = document.createElement('textarea');
        input.value = numericId;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      setCopiedId(false);
    }
  };

  const tabs: { id: ProfileStatsTab; label: string }[] = [
    { id: 'all', label: 'Общая' },
    { id: 'short', label: 'Короткие' },
    { id: 'long', label: 'Длинные' },
  ];

  const statsReady = cloudProfileSynced;
  const isModeEmpty =
    statsReady && (statsTab === 'short' || statsTab === 'long') && stats.gamesPlayed === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-profile-modal-title"
      data-testid="player-profile-modal"
      onClick={onClose}
    >
      <div
        className="relative max-h-[92vh] w-full max-w-xl overflow-y-auto overscroll-contain theme-scrollbar rounded-2xl border border-[var(--color-border-strong)] bg-gradient-to-b from-[var(--color-surface-elevated)] via-[var(--color-surface)] to-[var(--color-bg-deep)] p-5 text-[var(--color-text)] shadow-[0_24px_64px_rgba(0,0,0,0.72)] sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть профиль"
          data-testid="player-profile-close-btn"
          className="absolute right-3.5 top-3.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-1.5 text-[var(--color-text-secondary)] transition hover:border-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Modal Title */}
        <div className="pr-8">
          <h2
            id="player-profile-modal-title"
            className="font-display text-2xl font-bold tracking-wide text-[var(--color-text)]"
          >
            Анкета игрока
          </h2>
        </div>

        {/* Identity Header Card */}
        <div className="mt-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/90 p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="relative shrink-0">
                <AvatarDisplay
                  avatar={profile.avatar}
                  name={profile.name}
                  size="xl"
                  activeRing
                />
                <span
                  className={`absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] shadow ${rankStyle.iconClass}`}
                >
                  <RankIcon rankId={rank.id} className="h-3.5 w-3.5" />
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="truncate text-lg font-bold text-[var(--color-text)]">
                  {profile.name}
                </div>
                {profile.country && (
                  <div className="truncate text-xs text-[var(--color-text-muted)]">
                    {profile.country}
                  </div>
                )}

                {/* Numeric ID with Copy Button */}
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyId()}
                    data-testid="profile-copy-id-btn"
                    title="Скопировать ID игрока"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-2 py-1 font-mono-tabular text-[11px] font-semibold text-[var(--color-text-secondary)] transition hover:border-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
                  >
                    <span>ID {numericId}</span>
                    {copiedId ? (
                      <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3 text-[var(--color-accent)]" aria-hidden="true" />
                    )}
                  </button>
                  {copiedId && (
                    <span className="text-[11px] font-medium text-emerald-300">
                      Скопировано
                    </span>
                  )}
                </div>

                {/* Rank Badge */}
                <div className="mt-2">
                  <span
                    data-testid="profile-rank-badge"
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold tracking-wide ${rankStyle.badgeClass}`}
                  >
                    <RankIcon rankId={rank.id} className="h-3.5 w-3.5" />
                    <span>{rank.label}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Balance with + button */}
            <div className="flex items-center justify-between gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-950/20 px-3.5 py-2.5 sm:flex-col sm:items-end sm:justify-center sm:min-w-[140px]">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-200/90">
                <Banknote className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>Ставки (credits)</span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  data-testid="profile-coins-balance"
                  className="font-mono-tabular text-lg font-bold text-emerald-200"
                >
                  {formatCredits(coinsBalance)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBalance();
                  }}
                  aria-label="Пополнить баланс"
                  title="Пополнить баланс"
                  data-testid="profile-balance-plus-btn"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--color-accent-border)] bg-[var(--color-accent-soft)] text-[var(--color-accent)] transition hover:brightness-110 cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Mode Switcher Tabs */}
        <div
          className="mt-4 grid grid-cols-3 gap-1 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-1"
          role="tablist"
          aria-label="Режим статистики"
        >
          {tabs.map((tab) => {
            const active = statsTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-profile-stats-tab={tab.id}
                onClick={() => setStatsTab(tab.id)}
                className={`rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border border-[var(--color-accent-border)] bg-[var(--color-surface-active)] text-[var(--color-text)] shadow-sm'
                    : 'border border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Stats Grid */}
        {!statsReady && (
          <div
            className="mt-3 rounded-xl border border-rose-500/35 bg-rose-950/30 px-3.5 py-2.5 text-center text-xs text-rose-200"
            data-testid="player-profile-stats-unavailable"
          >
            {cloudProfileError === 'permission-denied'
              ? 'Профиль в облаке не загружен (permission-denied). Статистика скрыта до подтверждения доступа.'
              : 'Загружаем сохранённый профиль из облака… Статистика появится после синхронизации.'}
          </div>
        )}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* Card 1: Rating */}
          <div className="rounded-xl border border-[var(--color-border)] bg-gradient-to-br from-[var(--color-surface-elevated)] to-[var(--color-surface-subtle)] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                Рейтинг (ELO)
              </span>
              <Trophy className="h-4 w-4 text-[var(--color-accent)]" aria-hidden="true" />
            </div>
            <div
              data-testid="profile-rating-value"
              className="mt-1.5 font-mono-tabular text-3xl font-bold text-[var(--color-accent)]"
            >
              {statsReady ? Math.max(0, Math.round(profile.rating)) : '—'}
            </div>
            <div className="mt-2.5">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-active)]">
                <div
                  className={`h-full rounded-full bg-gradient-to-r transition-all duration-300 ${rankStyle.barClass}`}
                  style={{ width: `${statsReady ? rank.progressPercent : 0}%` }}
                />
              </div>
              <div className="mt-1.5 text-[11px] text-[var(--color-text-muted)]">
                {!statsReady
                  ? 'Ожидание данных профиля'
                  : rank.nextRating !== null
                  ? `До следующего ранга: ${rank.pointsToNext} (цель ${rank.nextRating})`
                  : 'Высший ранг клуба достигнут'}
              </div>
            </div>
          </div>

          {/* Card 2: Played / Wins / Losses */}
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/95 p-4 flex flex-col justify-between">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              Сыграно / Победы / Поражения
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] px-2 py-2.5">
                <div
                  data-testid="profile-games-played"
                  className="font-mono-tabular text-xl font-bold text-[var(--color-text)]"
                >
                  {statsReady ? stats.gamesPlayed : '—'}
                </div>
                <div className="mt-0.5 text-[10px] font-medium text-[var(--color-text-muted)]">
                  Сыграно
                </div>
              </div>
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/25 px-2 py-2.5">
                <div
                  data-testid="profile-wins"
                  className="font-mono-tabular text-xl font-bold text-emerald-400"
                >
                  {statsReady ? stats.wins : '—'}
                </div>
                <div className="mt-0.5 text-[10px] font-medium text-emerald-300/80">
                  Победы
                </div>
              </div>
              <div className="rounded-lg border border-rose-500/25 bg-rose-950/25 px-2 py-2.5">
                <div
                  data-testid="profile-losses"
                  className="font-mono-tabular text-xl font-bold text-rose-400"
                >
                  {statsReady ? stats.losses : '—'}
                </div>
                <div className="mt-0.5 text-[10px] font-medium text-rose-300/80">
                  Поражения
                </div>
              </div>
            </div>
          </div>

          {/* Card 3: Win Rate with Progress Bar */}
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/95 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                % побед
              </span>
              <span
                data-testid="profile-winrate"
                className="font-mono-tabular text-xl font-bold text-[var(--color-text)]"
              >
                {statsReady ? `${stats.winRatePercent}%` : '—'}
              </span>
            </div>
            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[var(--color-accent-deep)] via-[var(--color-accent)] to-[#4ade80] transition-all duration-300"
                style={{ width: `${statsReady ? stats.winRatePercent : 0}%` }}
              />
            </div>
            <div className="mt-2 text-[11px] text-[var(--color-text-muted)]">
              {!statsReady
                ? 'Статистика появится после загрузки профиля'
                : stats.gamesPlayed > 0
                ? `${stats.wins} побед из ${stats.gamesPlayed} матчей`
                : 'Сыграйте онлайн-матч для расчёта процента побед'}
            </div>
          </div>

          {/* Card 4: Best Win Streak */}
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/95 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                Лучшая серия побед
              </span>
              <Flame className="h-4 w-4 text-amber-500" aria-hidden="true" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span
                data-testid="profile-best-streak"
                className="font-mono-tabular text-3xl font-bold text-[var(--color-accent)]"
              >
                {statsReady ? stats.bestWinStreak : '—'}
              </span>
              <span className="text-xs text-[var(--color-text-muted)]">подряд</span>
            </div>
            <div className="mt-2 text-[11px] text-[var(--color-text-muted)]">
              Текущая серия:{' '}
              <span className="font-mono-tabular font-semibold text-[var(--color-text)]">
                {statsReady ? stats.currentWinStreak : '—'}
              </span>
            </div>
          </div>

          {/* Card 5: Mars Made / Conceded & Rounds */}
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/95 p-4 sm:col-span-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              Марсы и раунды
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-[var(--color-accent-border)]/50 bg-[var(--color-surface-elevated)] px-2 py-2.5">
                <div
                  data-testid="profile-mars-wins"
                  className="font-mono-tabular text-xl font-bold text-[var(--color-accent)]"
                >
                  {statsReady ? stats.marsWins : '—'}
                </div>
                <div className="mt-0.5 text-[10px] font-medium text-[var(--color-text-muted)]">
                  Марсов сделано
                </div>
              </div>
              <div className="rounded-lg border border-rose-500/25 bg-rose-950/25 px-2 py-2.5">
                <div
                  data-testid="profile-mars-losses"
                  className="font-mono-tabular text-xl font-bold text-rose-400"
                >
                  {statsReady ? stats.marsLosses : '—'}
                </div>
                <div className="mt-0.5 text-[10px] font-medium text-rose-300/80">
                  Марсов получено
                </div>
              </div>
              <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] px-2 py-2.5">
                <div
                  data-testid="profile-rounds-played"
                  className="font-mono-tabular text-xl font-bold text-[var(--color-text)]"
                >
                  {statsReady ? stats.roundsPlayed : '—'}
                </div>
                <div className="mt-0.5 text-[10px] font-medium text-[var(--color-text-muted)]">
                  Раундов
                </div>
              </div>
            </div>
          </div>
        </div>

        {isModeEmpty && (
          <div className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/80 px-3.5 py-2.5 text-center text-xs text-[var(--color-text-muted)]">
            В режиме «{statsTab === 'short' ? 'Короткие' : 'Длинные'}» пока нет завершённых онлайн-матчей.
          </div>
        )}

        <p className="mt-3 text-center text-[11px] text-[var(--color-text-dim)]">
          Рейтинг начисляется только за онлайн-матчи (+20 за победу, −15 за поражение, не ниже 0). Матчи против бота не влияют на рейтинг.
        </p>

        {/* Footer */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border-subtle)] pt-3.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onEditProfile();
            }}
            data-testid="profile-edit-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text)] transition hover:border-[var(--color-accent)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5 text-[var(--color-accent)]" aria-hidden="true" />
            <span>Редактировать анкету</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-4 py-2 text-xs font-semibold text-[var(--color-text-secondary)] transition hover:bg-[var(--color-surface-hover)] cursor-pointer"
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
};
