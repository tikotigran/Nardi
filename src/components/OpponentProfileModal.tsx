import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Bot,
  Check,
  Copy,
  Crown,
  Shield,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { MatchPlayer } from '../game/types';
import {
  PlayerRankId,
  deriveNumericPlayerId,
  getPlayerRank,
} from '../services/playerStatsLogic';
import { AvatarDisplay } from './AvatarDisplay';

interface OpponentProfileModalProps {
  isOpen: boolean;
  player: MatchPlayer | null;
  onClose: () => void;
}

const RANK_STYLES: Record<
  PlayerRankId,
  { badgeClass: string; iconClass: string; barClass: string }
> = {
  novice: {
    badgeClass:
      'border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)]',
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

function RankIcon({
  rankId,
  className,
}: {
  rankId: PlayerRankId;
  className: string;
}) {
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

export const OpponentProfileModal: React.FC<OpponentProfileModalProps> = ({
  isOpen,
  player,
  onClose,
}) => {
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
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
    () => (player ? deriveNumericPlayerId(player.id) : ''),
    [player]
  );

  const rating = Math.max(0, Math.round(player?.rating ?? 0));
  const rank = useMemo(() => getPlayerRank(rating), [rating]);
  const rankStyle = RANK_STYLES[rank.id];

  if (!isOpen || !player) return null;

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(numericId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard API may be unavailable in some embedded contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-4"
      onClick={onClose}
      data-testid="opponent-profile-modal"
      role="dialog"
      aria-modal="true"
      aria-label={`Профиль соперника: ${player.name}`}
    >
      <div
        className="relative w-full max-w-sm rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть профиль соперника"
          className="absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-muted)] transition hover:border-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex items-start gap-3.5 pr-8">
          <div className="relative shrink-0">
            <AvatarDisplay
              avatar={player.avatar}
              name={player.name}
              size="xl"
              activeRing
            />
            <span
              className={`absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] shadow ${rankStyle.iconClass}`}
            >
              {player.isBot ? (
                <Bot className="h-3.5 w-3.5 text-[var(--color-accent)]" aria-hidden="true" />
              ) : (
                <RankIcon rankId={rank.id} className="h-3.5 w-3.5" />
              )}
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="truncate text-lg font-bold text-[var(--color-text)]">
              {player.name}
            </div>
            {player.country && (
              <div className="truncate text-xs text-[var(--color-text-muted)]">
                {player.country}
              </div>
            )}

            {!player.isBot && numericId && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyId()}
                  title="Скопировать ID соперника"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-2 py-1 font-mono-tabular text-[11px] font-semibold text-[var(--color-text-secondary)] transition hover:border-[var(--color-accent)] hover:text-[var(--color-text)] cursor-pointer"
                >
                  <span>ID {numericId}</span>
                  {copiedId ? (
                    <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3 text-[var(--color-accent)]" aria-hidden="true" />
                  )}
                </button>
              </div>
            )}

            <div className="mt-2">
              {player.isBot ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] px-2.5 py-1 text-xs font-bold text-[var(--color-text-secondary)]">
                  <Bot className="h-3.5 w-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                  <span>Бот</span>
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold tracking-wide ${rankStyle.badgeClass}`}
                >
                  <RankIcon rankId={rank.id} className="h-3.5 w-3.5" />
                  <span>{rank.label}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-[var(--color-border)] bg-gradient-to-br from-[var(--color-surface-elevated)] to-[var(--color-surface-subtle)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              Рейтинг (ELO)
            </span>
            <Trophy className="h-4 w-4 text-[var(--color-accent)]" aria-hidden="true" />
          </div>
          <div className="mt-1 font-mono-tabular text-2xl font-bold text-[var(--color-accent)]">
            {rating}
          </div>
          {!player.isBot && (
            <div className="mt-2">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-active)]">
                <div
                  className={`h-full rounded-full bg-gradient-to-r transition-all duration-300 ${rankStyle.barClass}`}
                  style={{ width: `${rank.progressPercent}%` }}
                />
              </div>
              <div className="mt-1.5 text-[11px] text-[var(--color-text-muted)]">
                {rank.nextRating !== null
                  ? `До следующего ранга: ${rank.pointsToNext}`
                  : 'Высший ранг клуба достигнут'}
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex justify-end">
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
