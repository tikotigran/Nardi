import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  Award,
  Check,
  Coins,
  Flame,
  LogIn,
  LogOut,
  ShieldCheck,
  Trophy,
  Upload,
  UserCheck,
  UserPlus,
  Wallet,
} from 'lucide-react';
import {
  AppLanguage,
  CashierDepositMethod,
  CashierSettlementRail,
  DepositRequestDoc,
  EconomyConfigDoc,
  PayoutDestinationType,
  PayoutRequestDoc,
  PlayerAvatar,
  PlayerProfile,
  WalletDoc,
  WalletTransactionDoc,
} from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import {
  PRESET_AVATARS,
  compressAvatarImage,
} from '../services/profileService';
import { FAUCET_AMOUNT, formatCoins } from '../services/walletLogic';
import { getTelegramUserContext } from '../services/telegramAuth';
import { AvatarDisplay } from './AvatarDisplay';
import { LanguageSwitcher } from './LanguageSwitcher';
import { WalletPanel } from './WalletPanel';

interface AccountPageProps {
  uid: string;
  profile: PlayerProfile;
  wallet: WalletDoc;
  transactions: WalletTransactionDoc[];
  depositRequests?: DepositRequestDoc[];
  payoutRequests?: PayoutRequestDoc[];
  initialTab?: 'profile' | 'wallet';
  authUser: User | null;
  authError: string | null;
  isAdmin?: boolean;
  isRealAccount?: boolean;
  economyConfig?: EconomyConfigDoc;
  busy: boolean;
  onBack: () => void;
  onOpenAdmin?: () => void;
  onSaveProfile: (updated: PlayerProfile) => void;
  onLanguageChange?: (lang: AppLanguage) => void;
  onClaimFaucet: () => Promise<void>;
  onSubmitDeposit?: (params: {
    amountCoins: number;
    method: CashierDepositMethod;
    settlementRail: CashierSettlementRail;
  }) => Promise<DepositRequestDoc>;
  onSubmitWithdraw?: (params: {
    amountCoins: number;
    destinationType: PayoutDestinationType;
    destination: string;
  }) => Promise<PayoutRequestDoc>;
  onRegisterGoogle: () => Promise<void>;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
}

export const AccountPage: React.FC<AccountPageProps> = ({
  uid,
  profile,
  wallet,
  transactions,
  depositRequests = [],
  payoutRequests = [],
  initialTab = 'profile',
  authUser,
  authError,
  isAdmin = false,
  isRealAccount,
  economyConfig,
  busy,
  onBack,
  onOpenAdmin,
  onSaveProfile,
  onLanguageChange,
  onClaimFaucet,
  onSubmitDeposit,
  onSubmitWithdraw,
  onRegisterGoogle,
  onSignInGoogle,
  onSignOutGoogle,
}) => {
  const { t, language } = useI18n();
  const [activeTab, setActiveTab] = useState<'profile' | 'wallet'>(initialTab);
  const [name, setName] = useState(profile.name);
  const [country, setCountry] = useState(profile.country);
  const [avatar, setAvatar] = useState<PlayerAvatar>(profile.avatar);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [faucetError, setFaucetError] = useState<string | null>(null);
  const [faucetNotice, setFaucetNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setName(profile.name);
    setCountry(profile.country);
    setAvatar(profile.avatar);
  }, [profile]);

  const faucetAmount = economyConfig?.faucetAmount ?? FAUCET_AMOUNT;

  const handleClaimFaucet = async () => {
    setFaucetBusy(true);
    setFaucetError(null);
    setFaucetNotice(null);
    try {
      await onClaimFaucet();
      setFaucetNotice(t('cashierDepositDoneDemo', { coins: faucetAmount }));
      window.setTimeout(() => setFaucetNotice(null), 2600);
    } catch (err) {
      setFaucetError(err instanceof Error ? err.message : t('cashierErrInvalidInt'));
    } finally {
      setFaucetBusy(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('PNG / JPG / WebP');
      return;
    }

    setUploading(true);
    setUploadError(null);
    try {
      const dataUrl = await compressAvatarImage(file);
      setAvatar({ type: 'custom', dataUrl });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim().slice(0, 24) || t('playerDefaultName');
    const trimmedCountry = country.trim().slice(0, 24);
    onSaveProfile({
      ...profile,
      name: trimmedName,
      country: trimmedCountry,
      avatar,
      preferredLanguage: language,
    });
    setSaveNotice(authUser ? t('accountSavedCloud') : t('accountSavedLocal'));
    window.setTimeout(() => setSaveNotice(null), 2600);
  };

  const winRate =
    profile.stats.matchesPlayed > 0
      ? Math.round((profile.stats.wins / profile.stats.matchesPlayed) * 100)
      : 0;

  return (
    <main
      className="min-h-screen w-full wood-table-bg px-4 py-5 sm:px-8 sm:py-7"
      data-testid="account-page"
    >
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Top Navigation Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--app-panel-border,#4a311e)] bg-[var(--app-panel-bg,#1a110b)]/95 px-4 py-3 sm:px-5 shadow-lg">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              data-testid="account-back-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#4e3421] bg-[#241810] hover:bg-[#322116] text-xs sm:text-sm font-semibold text-[#f3ead8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-[#d4a359]" />
              <span>{t('backToLobby')}</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#faf2e4] truncate">
                {t('accountTitle')}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#72512f] bg-[#2c1d11] hover:bg-[#3a2617] text-xs font-bold text-[#e5b869] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{t('lobbyAdminPanel')}</span>
              </button>
            )}

            <div
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#5b3f25] bg-[#241810] font-mono-tabular text-xs sm:text-sm font-bold text-[#e5b869] whitespace-nowrap shrink-0"
              data-testid="account-wallet-balance"
            >
              <Coins className="w-4 h-4 text-[#e5b869]" />
              <span>{formatCoins(wallet.balance)}</span>
            </div>

            {authUser ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSignOutGoogle()}
                data-testid="account-logout-btn"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] disabled:opacity-50 text-xs sm:text-sm font-semibold text-[#fca5a5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{t('accountSignOutFull')}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSignInGoogle()}
                data-testid="account-header-login-btn"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--app-accent,#d4a359)] hover:brightness-110 disabled:opacity-50 text-xs sm:text-sm font-bold text-[var(--app-accent-text,#1a1008)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{t('authSignInGoogle')}</span>
              </button>
            )}
          </div>
        </header>

        {/* Sub-navigation Tabs */}
        <div
          className="inline-flex items-center gap-1.5 p-1.5 rounded-2xl border border-[var(--app-panel-border,#4a311e)] bg-[var(--app-panel-bg,#1a110b)]/95 shadow-md"
          role="tablist"
          aria-label={t('accountTitle')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'profile'}
            onClick={() => setActiveTab('profile')}
            data-testid="account-tab-profile"
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'profile'
                ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
                : 'text-[#bca587] hover:text-[#faf2e4] border border-transparent'
            }`}
          >
            <UserCheck className="w-4 h-4 text-[#d4a359]" />
            <span>{t('accountTabProfile')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'wallet'}
            onClick={() => setActiveTab('wallet')}
            data-testid="account-tab-wallet"
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'wallet'
                ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
                : 'text-[#bca587] hover:text-[#faf2e4] border border-transparent'
            }`}
          >
            <Wallet className="w-4 h-4 text-[#d4a359]" />
            <span>{t('accountTabWallet')}</span>
          </button>
        </div>

        {activeTab === 'wallet' ? (
          <WalletPanel
            uid={uid}
            wallet={wallet}
            transactions={transactions}
            depositRequests={depositRequests}
            payoutRequests={payoutRequests}
            isRealAccount={isRealAccount ?? Boolean(authUser)}
            faucetThreshold={economyConfig?.faucetThreshold}
            faucetAmount={economyConfig?.faucetAmount}
            faucetBusy={faucetBusy}
            faucetError={faucetError}
            faucetNotice={faucetNotice}
            onClaimFaucet={handleClaimFaucet}
            onSubmitDeposit={onSubmitDeposit}
            onSubmitWithdraw={onSubmitWithdraw}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column: Account Status + Match Stats */}
            <div className="lg:col-span-5 space-y-5">
              <section className="rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-5 space-y-4 shadow-xl">
                <div className="flex items-center gap-4">
                  <AvatarDisplay
                    avatar={avatar}
                    name={name || t('playerDefaultName')}
                    size="xl"
                    activeRing
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-lg font-bold text-[#faf2e4] truncate">
                      {profile.name}
                    </div>
                    {profile.country && (
                      <div className="text-xs text-[#bfa98a] truncate">
                        {profile.country}
                      </div>
                    )}
                    <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#261910] border border-[#4c3422] text-xs font-semibold text-[#e5b869] font-mono-tabular">
                      <Trophy className="w-3.5 h-3.5" />
                      <span>{t('accountRatingBadge', { rating: profile.rating })}</span>
                    </div>
                  </div>
                </div>

                {profile.isBanned && (
                  <div
                    className="rounded-xl border border-[#6b342e] bg-[#2a1513] p-3 text-xs text-[#fca5a5]"
                    data-testid="account-banned-banner"
                  >
                    {t('accountBannedNotice', {
                      reason: profile.bannedReason
                        ? t('lobbyBanReasonPrefix', { reason: profile.bannedReason })
                        : '',
                    })}
                  </div>
                )}

                {authUser ? (
                  <div className="rounded-xl border border-[#2d4932] bg-[#142017] p-3.5 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#86efac]">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>{t('accountGoogleConnected')}</span>
                    </div>
                    <div className="text-xs text-[#d6e5d9] truncate">
                      {authUser.email ||
                        (() => {
                          const tgUser = getTelegramUserContext();
                          return tgUser
                            ? `Telegram ID: ${tgUser.id}`
                            : profile.name;
                        })()}
                    </div>
                    <p className="text-[11px] text-[#9ebaa2] leading-relaxed">
                      {t('accountGoogleDesc')}
                    </p>
                    <div className="pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onSignOutGoogle()}
                        data-testid="account-card-logout-btn"
                        className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] text-xs font-semibold text-[#fca5a5] transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>{t('accountSignOutFull')}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#4c3422] bg-[#21160f] p-3.5 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#e5b869]">
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span>{t('accountGuestTitle')}</span>
                    </div>
                    <p className="text-[11px] text-[#bfa98a] leading-relaxed">
                      {t('accountGuestDesc')}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onRegisterGoogle()}
                        data-testid="account-register-google-btn"
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#d4a359] hover:bg-[#e1b46c] text-xs font-bold text-[#1a1008] transition-colors cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>{t('accountRegisterBtn')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onSignInGoogle()}
                        data-testid="account-login-google-btn"
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#5d4024] bg-[#2e1f14] hover:bg-[#3b281a] text-xs font-semibold text-[#faf2e4] transition-colors cursor-pointer"
                      >
                        <LogIn className="w-3.5 h-3.5 text-[#e5b869]" />
                        <span>{t('accountLoginGoogleShort')}</span>
                      </button>
                    </div>
                  </div>
                )}

                {authError && (
                  <p className="text-xs text-[#fca5a5] leading-relaxed">
                    {authError}
                  </p>
                )}
              </section>

              {/* Full Statistics Card */}
              <section className="rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-5 space-y-3.5 shadow-xl">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#faf2e4] tracking-wide">
                    {t('accountStatsTitle')}
                  </h2>
                  <span className="text-xs font-mono-tabular text-[#d4a359]">
                    {t('accountWinrate', { pct: winRate })}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-[#382517] bg-[#140d09] p-3 text-center">
                    <div className="font-mono-tabular text-xl font-bold text-[#faf2e4]">
                      {profile.stats.matchesPlayed}
                    </div>
                    <div className="text-[11px] text-[#9f8669] mt-0.5">
                      {t('statMatches')}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#382517] bg-[#140d09] p-3 text-center">
                    <div className="font-mono-tabular text-xl font-bold text-[#4ade80]">
                      {profile.stats.wins}
                    </div>
                    <div className="text-[11px] text-[#9f8669] mt-0.5">
                      {t('statWins')}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#382517] bg-[#140d09] p-3 text-center">
                    <div className="font-mono-tabular text-xl font-bold text-[#f87171]">
                      {profile.stats.losses}
                    </div>
                    <div className="text-[11px] text-[#9f8669] mt-0.5">
                      {t('statLosses')}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#382517] bg-[#140d09] p-3 text-center">
                    <div className="font-mono-tabular text-xl font-bold text-[#e5b869]">
                      {profile.stats.marsWins}
                    </div>
                    <div className="text-[11px] text-[#9f8669] mt-0.5 flex items-center justify-center gap-1">
                      <Award className="w-3 h-3" />
                      <span>{t('statMars')}</span>
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#382517] bg-[#140d09] p-3 text-center">
                    <div className="font-mono-tabular text-xl font-bold text-[#faf2e4]">
                      {profile.stats.currentStreak}
                    </div>
                    <div className="text-[11px] text-[#9f8669] mt-0.5">
                      {t('statStreak')}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#382517] bg-[#140d09] p-3 text-center">
                    <div className="font-mono-tabular text-xl font-bold text-[#e5b869]">
                      {profile.stats.bestStreak}
                    </div>
                    <div className="text-[11px] text-[#9f8669] mt-0.5 flex items-center justify-center gap-1">
                      <Flame className="w-3 h-3" />
                      <span>{t('statRecord')}</span>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* Right Column: Full Profile Customization Form */}
            <section className="lg:col-span-7 rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-5 sm:p-6 shadow-xl">
              <h2 className="font-display text-2xl font-bold text-[#faf2e4] mb-4">
                {t('accountFormTitle')}
              </h2>

              <form onSubmit={handleSave} className="space-y-5">
                {/* Avatar Upload & Preview */}
                <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-xl bg-[#241810] border border-[#3d291a]">
                  <AvatarDisplay
                    avatar={avatar}
                    name={name || t('playerDefaultName')}
                    size="xl"
                    activeRing
                  />
                  <div className="flex-1 min-w-[180px]">
                    <div className="text-sm font-semibold text-[#faf2e4]">
                      {t('accountAvatarTitle')}
                    </div>
                    <p className="text-xs text-[#bfa98a] mt-0.5">
                      {t('accountAvatarDesc')}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#593c26] bg-[#302015] hover:bg-[#3c281b] text-xs font-semibold text-[#f3ead8] transition-colors cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#e5b869]" />
                        <span>
                          {uploading ? t('accountUploading') : t('accountUploadPhoto')}
                        </span>
                      </button>
                      {avatar.type === 'custom' && (
                        <button
                          type="button"
                          onClick={() =>
                            setAvatar({ type: 'preset', id: 'crown' })
                          }
                          className="px-2.5 py-1.5 rounded-lg text-xs text-[#cbb699] hover:text-[#faf2e4] hover:bg-[#2d1e13] transition-colors cursor-pointer"
                        >
                          {t('accountResetAvatar')}
                        </button>
                      )}
                    </div>
                    {uploadError && (
                      <p className="text-xs text-[#f87171] mt-1.5">
                        {uploadError}
                      </p>
                    )}
                  </div>
                </div>

                {/* Preset Avatars Grid */}
                <div>
                  <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-2">
                    {t('accountAvatarCollection')}
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                    {PRESET_AVATARS.map((item) => {
                      const isSelected =
                        avatar.type === 'preset' && avatar.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            setAvatar({ type: 'preset', id: item.id })
                          }
                          title={item.label}
                          aria-label={item.label}
                          className={`flex flex-col items-center p-1 rounded-xl border transition-all cursor-pointer ${
                            isSelected
                              ? 'border-[#e5b869] bg-[#362315] ring-1 ring-[#e5b869]'
                              : 'border-[#3a2618] bg-[#21160f] hover:border-[#6a482d]'
                          }`}
                        >
                          <AvatarDisplay
                            avatar={{ type: 'preset', id: item.id }}
                            name={item.label}
                            size="md"
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Name & Country */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="account-name-input"
                      className="block text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5"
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
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#4a311f] bg-[#140d09] text-sm text-[#faf2e4] placeholder:text-[#7c644c] focus:outline-none focus:border-[#d4a359]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="account-country-input"
                      className="block text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5"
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
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#4a311f] bg-[#140d09] text-sm text-[#faf2e4] placeholder:text-[#7c644c] focus:outline-none focus:border-[#d4a359]"
                    />
                  </div>
                </div>

                {/* Interface Language Selector inside Profile Settings */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#3d291a] bg-[#241810] px-3.5 py-2.5">
                  <span className="text-xs font-semibold tracking-wider text-[#b99f7d]">
                    {t('accountLanguageLabel')}
                  </span>
                  <LanguageSwitcher
                    onLanguageChange={onLanguageChange}
                    testId="account-profile-language-switcher"
                  />
                </div>

                {saveNotice && (
                  <div
                    className="text-xs font-semibold text-[#86efac]"
                    data-testid="account-save-notice"
                  >
                    {saveNotice}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#322115]">
                  <button
                    type="button"
                    onClick={onBack}
                    className="px-4 py-2.5 rounded-xl border border-[#4a311f] bg-[#241810] hover:bg-[#312016] text-sm font-semibold text-[#dfcfae] transition-colors cursor-pointer"
                  >
                    {t('accountBackToGame')}
                  </button>
                  <button
                    type="submit"
                    data-testid="account-save-btn"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] text-sm font-bold text-[#1a1008] transition-colors cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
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
