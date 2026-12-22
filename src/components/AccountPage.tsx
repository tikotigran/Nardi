import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  Award,
  Banknote,
  Check,
  Flame,
  LogIn,
  LogOut,
  ShieldCheck,
  ShoppingBag,
  Trophy,
  UserCheck,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { AdRewardStatus } from '../game/economyPackages';
import {
  AppLanguage,
  PlayerAvatar,
  PlayerProfile,
  WalletDoc,
  WalletTransactionDoc,
} from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import {
  CoinPack,
  CoinPackPaymentMethod,
  RescueRefillStatus,
} from '../services/walletLogic';
import {
  formatCreditsAmount,
  formatShopCoins,
  getShopCoinsBalance,
} from '../game/skinShop';
import { getTelegramUserContext } from '../services/telegramAuth';
import { LanguageSwitcher } from './LanguageSwitcher';
import { WalletPanel } from './WalletPanel';

interface CompactUserAvatarProps {
  avatar: PlayerAvatar;
  photoUrl?: string | null;
  name?: string;
  size?: 'md' | 'lg';
}

const CompactUserAvatar: React.FC<CompactUserAvatarProps> = ({
  avatar,
  photoUrl,
  name = '',
  size = 'lg',
}) => {
  const [imgFailedUrl, setImgFailedUrl] = useState<string | null>(null);
  const candidateUrl =
    avatar.type === 'custom' && avatar.dataUrl
      ? avatar.dataUrl
      : photoUrl || null;
  const showImg = Boolean(candidateUrl) && imgFailedUrl !== candidateUrl;
  const initial = (name.trim().charAt(0) || 'И').toUpperCase();
  const sizeClass =
    size === 'lg' ? 'w-12 h-12 rounded-xl text-lg' : 'w-10 h-10 rounded-lg text-base';

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-[var(--color-accent)]/80 ring-1 ring-[var(--color-accent)]/35 bg-gradient-to-br from-[var(--color-surface-active)] to-[var(--color-bg-deep)] flex items-center justify-center font-bold text-[var(--color-accent-hover)] shadow-sm ${sizeClass}`}
      data-testid="account-compact-avatar"
    >
      {showImg && candidateUrl ? (
        <img
          src={candidateUrl}
          alt={name || 'Avatar'}
          referrerPolicy="no-referrer"
          onError={() => setImgFailedUrl(candidateUrl)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{initial}</span>
      )}
    </div>
  );
};

interface AccountPageProps {
  profile: PlayerProfile;
  wallet: WalletDoc;
  transactions: WalletTransactionDoc[];
  rescueStatus: RescueRefillStatus;
  rescueBusy: boolean;
  rescueError: string | null;
  rescueNotice: string | null;
  adRewardStatus?: AdRewardStatus;
  adRewardBusy?: boolean;
  adRewardError?: string | null;
  adRewardNotice?: string | null;
  packBusyId: string | null;
  packError: string | null;
  packNotice: string | null;
  initialTab?: 'profile' | 'wallet';
  authUser: User | null;
  authError: string | null;
  cloudProfileSynced?: boolean;
  cloudProfileError?: string | null;
  isAdmin?: boolean;
  busy: boolean;
  onBack: () => void;
  onOpenAdmin?: () => void;
  onOpenShop?: () => void;
  onSaveProfile: (updated: PlayerProfile) => void;
  onLanguageChange?: (lang: AppLanguage) => void;
  onClaimRescue: () => void;
  onClaimAdReward?: () => Promise<void> | void;
  onRequestCoinPack: (pack: CoinPack, method: CoinPackPaymentMethod) => void;
  onRegisterGoogle: () => Promise<void>;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
}

export const AccountPage: React.FC<AccountPageProps> = ({
  profile,
  wallet,
  transactions,
  rescueStatus,
  rescueBusy,
  rescueError,
  rescueNotice,
  adRewardStatus,
  adRewardBusy = false,
  adRewardError = null,
  adRewardNotice = null,
  packBusyId,
  packError,
  packNotice,
  initialTab = 'profile',
  authUser,
  authError,
  cloudProfileSynced = true,
  cloudProfileError = null,
  isAdmin = false,
  busy,
  onBack,
  onOpenAdmin,
  onOpenShop,
  onSaveProfile,
  onLanguageChange,
  onClaimRescue,
  onClaimAdReward,
  onRequestCoinPack,
  onRegisterGoogle,
  onSignInGoogle,
  onSignOutGoogle,
}) => {
  const { t, language } = useI18n();
  const [activeTab, setActiveTab] = useState<'profile' | 'wallet'>(initialTab);
  const [name, setName] = useState(profile.name);
  const [country, setCountry] = useState(profile.country);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setName(profile.name);
    setCountry(profile.country);
  }, [profile]);

  const tgUser = getTelegramUserContext();

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim().slice(0, 24) || t('playerDefaultName');
    const trimmedCountry = country.trim().slice(0, 24);
    onSaveProfile({
      ...profile,
      name: trimmedName,
      country: trimmedCountry,
      avatar: profile.avatar,
      preferredLanguage: language,
    });
    setSaveNotice(
      authUser
        ? cloudProfileSynced
          ? t('accountSavedCloud')
          : t('accountSavedPendingCloud')
        : t('accountSavedLocal')
    );
    window.setTimeout(() => setSaveNotice(null), 2600);
  };

  const statsReady = !authUser || cloudProfileSynced;

  const accountIdentifier = authUser
    ? authUser.email || (tgUser ? `Telegram ID: ${tgUser.id}` : null)
    : tgUser
    ? `Telegram ID: ${tgUser.id}`
    : null;

  const winRate =
    profile.stats.matchesPlayed > 0
      ? Math.round((profile.stats.wins / profile.stats.matchesPlayed) * 100)
      : 0;

  return (
    <main
      className="min-h-screen w-full wood-table-bg px-2.5 py-2.5 sm:px-5 sm:py-4"
      data-testid="account-page"
    >
      <div className="max-w-4xl mx-auto space-y-2.5 sm:space-y-3">
        {/* Top Navigation Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-3 py-2 sm:px-4 sm:py-2.5 shadow-lg">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              data-testid="account-back-btn"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[var(--color-accent)]" />
              <span>{t('backToLobby')}</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-[var(--color-text)] truncate leading-tight">
                {t('accountTitle')}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <LanguageSwitcher
              compact
              onLanguageChange={onLanguageChange}
              testId="account-language-switcher"
            />

            {isAdmin && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                data-testid="account-admin-panel-btn"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--color-accent-border)] bg-[var(--color-accent-soft)] hover:bg-[var(--color-surface-hover)] text-[11px] sm:text-xs font-bold text-[var(--color-accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{t('lobbyAdminPanel')}</span>
              </button>
            )}

            <div
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/45 bg-[var(--color-surface-elevated)] font-mono-tabular text-xs font-bold text-emerald-200 whitespace-nowrap shrink-0"
              data-testid="account-wallet-balance"
              title="Купюры для ставок в комнатах (credits)"
            >
              <Banknote className="w-3.5 h-3.5 text-emerald-400" />
              <span>{formatCreditsAmount(wallet.balance)}</span>
            </div>

            {onOpenShop && (
              <button
                type="button"
                onClick={onOpenShop}
                data-testid="account-shop-btn"
                title="Монеты магазина скинов (coins) — открыть магазин"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/50 bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] font-mono-tabular text-xs font-bold text-amber-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-amber-300" />
                <span>{formatShopCoins(getShopCoinsBalance(wallet))}</span>
              </button>
            )}

            {authUser ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSignOutGoogle()}
                data-testid="account-logout-btn"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] disabled:opacity-50 text-xs font-semibold text-[#fca5a5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('accountSignOutFull')}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSignInGoogle()}
                data-testid="account-header-login-btn"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 text-xs font-bold text-[var(--color-accent-text)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{t('authSignInGoogle')}</span>
              </button>
            )}
          </div>
        </header>

        {/* Sub-navigation Tabs */}
        <div
          className="inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 shadow-md"
          role="tablist"
          aria-label={t('accountTitle')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'profile'}
            onClick={() => setActiveTab('profile')}
            data-testid="account-tab-profile"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'profile'
                ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            <span>{t('accountTabProfile')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'wallet'}
            onClick={() => setActiveTab('wallet')}
            data-testid="account-tab-wallet"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'wallet'
                ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
            }`}
          >
            <Wallet className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            <span>{t('accountTabWallet')}</span>
          </button>
        </div>

        {activeTab === 'wallet' ? (
          <WalletPanel
            wallet={wallet}
            transactions={transactions}
            rescueStatus={rescueStatus}
            rescueBusy={rescueBusy}
            rescueError={rescueError}
            rescueNotice={rescueNotice}
            adRewardStatus={adRewardStatus}
            adRewardBusy={adRewardBusy}
            adRewardError={adRewardError}
            adRewardNotice={adRewardNotice}
            packBusyId={packBusyId}
            packError={packError}
            packNotice={packNotice}
            onClaimRescue={onClaimRescue}
            onClaimAdReward={onClaimAdReward}
            onRequestCoinPack={onRequestCoinPack}
            onOpenShop={onOpenShop}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
            {/* Left Column: Account Status + Match Stats */}
            <div className="lg:col-span-5 space-y-3">
              <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-3.5 space-y-2.5 shadow-xl">
                <div className="flex items-center gap-3">
                  <CompactUserAvatar
                    avatar={profile.avatar}
                    photoUrl={authUser?.photoURL}
                    name={name || profile.name || t('playerDefaultName')}
                    size="lg"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span className="text-base font-bold text-[var(--color-text)] truncate shrink-0 max-w-[55%] leading-tight">
                        {profile.name}
                      </span>
                      {accountIdentifier && (
                        <span
                          className="text-[11px] text-[var(--color-text-dim)] truncate min-w-0"
                          title={accountIdentifier}
                          data-testid="account-inline-email"
                        >
                          · {accountIdentifier}
                        </span>
                      )}
                    </div>
                    {profile.country && (
                      <div className="text-[11px] text-[var(--color-text-muted)] truncate mt-0.5">
                        {profile.country}
                      </div>
                    )}
                    <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--color-surface-elevated)] border border-[var(--color-border)] text-[11px] font-semibold text-[var(--color-accent)] font-mono-tabular">
                      <Trophy className="w-3 h-3" />
                      <span>
                        {t('accountRatingBadge', {
                          rating: statsReady ? profile.rating : '—',
                        })}
                      </span>
                    </div>
                  </div>
                </div>

                {profile.isBanned && (
                  <div
                    className="rounded-lg border border-[#6b342e] bg-[#2a1513] p-2.5 text-[11px] text-[#fca5a5]"
                    data-testid="account-banned-banner"
                  >
                    {t('accountBannedNotice', {
                      reason: profile.bannedReason
                        ? t('lobbyBanReasonPrefix', { reason: profile.bannedReason })
                        : '',
                    })}
                  </div>
                )}

                {!authUser && (
                  <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-accent)]">
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('accountGuestTitle')}</span>
                    </div>
                    <p className="text-[10px] text-[var(--color-text-muted)] leading-snug">
                      {t('accountGuestDesc')}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onRegisterGoogle()}
                        data-testid="account-register-google-btn"
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-xs font-bold text-[var(--color-accent-text)] transition-colors cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>{t('accountRegisterBtn')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onSignInGoogle()}
                        data-testid="account-login-google-btn"
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text)] transition-colors cursor-pointer"
                      >
                        <LogIn className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                        <span>{t('accountLoginGoogleShort')}</span>
                      </button>
                    </div>
                  </div>
                )}

                {authError && (
                  <p className="text-[11px] text-[#fca5a5] leading-snug">
                    {authError}
                  </p>
                )}
              </section>

              {/* Full Statistics Card */}
              <section
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-3.5 space-y-2.5 shadow-xl"
                data-testid="account-stats-card"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs sm:text-sm font-bold text-[var(--color-text)] tracking-wide">
                    {t('accountStatsTitle')}
                  </h2>
                  {statsReady ? (
                    <span
                      className="text-[11px] font-mono-tabular text-[var(--color-accent)]"
                      data-testid="account-winrate-badge"
                    >
                      {t('accountWinrate', { pct: winRate })}
                    </span>
                  ) : (
                    <span
                      className="text-[11px] font-medium text-[#fca5a5]"
                      data-testid="account-stats-status-badge"
                    >
                      {cloudProfileError === 'permission-denied'
                        ? t('accountProfileAccessDeniedShort')
                        : t('accountProfileSyncingShort')}
                    </span>
                  )}
                </div>

                {!statsReady && (
                  <p
                    className="rounded-lg border border-[#5d3a2c] bg-[#241611] px-2.5 py-2 text-[11px] leading-snug text-[#f1c4b2]"
                    data-testid="account-stats-unavailable-notice"
                  >
                    {cloudProfileError === 'permission-denied'
                      ? t('accountStatsUnavailablePermission')
                      : t('accountStatsUnavailableLoading')}
                  </p>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-2 text-center">
                    <div className="font-mono-tabular text-base sm:text-lg font-bold text-[var(--color-text)] leading-tight">
                      {statsReady ? profile.stats.matchesPlayed : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--color-text-dim)] mt-0.5 truncate">
                      {t('statMatches')}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-2 text-center">
                    <div className="font-mono-tabular text-base sm:text-lg font-bold text-[#4ade80] leading-tight">
                      {statsReady ? profile.stats.wins : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--color-text-dim)] mt-0.5 truncate">
                      {t('statWins')}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-2 text-center">
                    <div className="font-mono-tabular text-base sm:text-lg font-bold text-[#f87171] leading-tight">
                      {statsReady ? profile.stats.losses : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--color-text-dim)] mt-0.5 truncate">
                      {t('statLosses')}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-2 text-center">
                    <div className="font-mono-tabular text-base sm:text-lg font-bold text-[var(--color-text)] leading-tight">
                      {statsReady ? profile.stats.roundsPlayed ?? 0 : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--color-text-dim)] mt-0.5 truncate">
                      Раундов
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-2 text-center">
                    <div className="font-mono-tabular text-base sm:text-lg font-bold text-[var(--color-accent)] leading-tight">
                      {statsReady ? profile.stats.marsWins : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--color-text-dim)] mt-0.5 flex items-center justify-center gap-0.5 truncate">
                      <Award className="w-2.5 h-2.5 shrink-0" />
                      <span>{t('statMars')} +</span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-2 text-center">
                    <div className="font-mono-tabular text-base sm:text-lg font-bold text-[#f87171] leading-tight">
                      {statsReady ? profile.stats.marsLosses ?? 0 : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--color-text-dim)] mt-0.5 truncate">
                      {t('statMars')} −
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-2 text-center">
                    <div className="font-mono-tabular text-base sm:text-lg font-bold text-[var(--color-text)] leading-tight">
                      {statsReady ? profile.stats.currentStreak : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--color-text-dim)] mt-0.5 truncate">
                      {t('statStreak')}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-2 text-center">
                    <div className="font-mono-tabular text-base sm:text-lg font-bold text-[var(--color-accent)] leading-tight">
                      {statsReady ? profile.stats.bestStreak : '—'}
                    </div>
                    <div className="text-[10px] text-[var(--color-text-dim)] mt-0.5 flex items-center justify-center gap-0.5 truncate">
                      <Flame className="w-2.5 h-2.5 shrink-0" />
                      <span>{t('statRecord')}</span>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* Right Column: Compact Profile Settings Form */}
            <section className="lg:col-span-7 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-3.5 sm:p-4 shadow-xl">
              <h2 className="font-display text-base sm:text-lg font-bold text-[var(--color-text)] mb-2.5">
                {t('accountFormTitle')}
              </h2>

              <form onSubmit={handleSave} className="space-y-3">
                {/* Name & Country */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="account-name-input"
                      className="block text-[11px] font-semibold tracking-wider text-[var(--color-text-muted)] mb-1"
                    >
                      {t('accountNameLabel')}
                    </label>
                    <input
                      id="account-name-input"
                      type="text"
                      maxLength={24}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t('accountNamePlaceholder')}
                      data-testid="account-name-input"
                      className="w-full px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs sm:text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="account-country-input"
                      className="block text-[11px] font-semibold tracking-wider text-[var(--color-text-muted)] mb-1"
                    >
                      {t('accountCountryLabel')}
                    </label>
                    <input
                      id="account-country-input"
                      type="text"
                      maxLength={24}
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      placeholder={t('accountCountryPlaceholder')}
                      data-testid="account-country-input"
                      className="w-full px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs sm:text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)]"
                    />
                  </div>
                </div>

                {saveNotice && (
                  <div
                    className="text-xs font-semibold text-[#86efac]"
                    data-testid="account-save-notice"
                  >
                    {saveNotice}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--color-border-subtle)]">
                  <button
                    type="button"
                    onClick={onBack}
                    className="px-3.5 py-1.5 sm:py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs sm:text-sm font-semibold text-[var(--color-text-secondary)] transition-colors cursor-pointer"
                  >
                    {t('accountBackToGame')}
                  </button>
                  <button
                    type="submit"
                    data-testid="account-save-btn"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 sm:py-2 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-xs sm:text-sm font-bold text-[var(--color-accent-text)] transition-colors cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t('accountSaveChanges')}</span>
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}
      </div>
    </main>
  );
};
