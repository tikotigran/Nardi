import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BookOpen,
  ChevronDown,
  Coins,
  Cpu,
  Gift,
  Globe,
  Layers,
  LifeBuoy,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  AIDifficulty,
  AppLanguage,
  EconomyConfigDoc,
  GameConfig,
  GameMode,
  LobbyModeFilter,
  LobbyTransportKind,
  PlayerProfile,
  ScoringMode,
  TableColorChoice,
  TargetScore,
  WalletDoc,
} from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import { OnlineTableDoc, filterOpenTablesByMode } from '../services/lobbyService';
import {
  DEFAULT_RAKE_PERCENT,
  MIN_TABLE_STAKE,
  STAKE_PRESETS,
  calculateMatchSettlement,
  formatCoins,
  normalizeStake,
  validateTableStake,
} from '../services/walletLogic';
import { AvatarDisplay } from './AvatarDisplay';
import { LanguageSwitcher } from './LanguageSwitcher';

interface OnlineLobbyScreenProps {
  profile: PlayerProfile;
  wallet: WalletDoc;
  authUser: User | null;
  authError: string | null;
  isAdmin?: boolean;
  economyConfig?: EconomyConfigDoc;
  transport: LobbyTransportKind;
  currentActorId: string;
  tables: OnlineTableDoc[];
  loadingTables: boolean;
  busy: boolean;
  error: string | null;
  nowMs?: number;
  defaultConfig: GameConfig;
  onLanguageChange?: (lang: AppLanguage) => void;
  onOpenAccount: () => void;
  onOpenProfileModal?: () => void;
  onOpenWallet: () => void;
  onOpenBalanceModal?: (shortageStake?: number | null) => void;
  onOpenDailyBonus?: () => void;
  dailyBonusClaimable?: boolean;
  onOpenAdmin?: () => void;
  onOpenAuth: () => void;
  onSignOutGoogle: () => Promise<void>;
  onOpenRules: () => void;
  onRefreshTables: () => Promise<void>;
  onCreateTable: (params: {
    mode: GameMode;
    targetScore: TargetScore;
    scoringMode: ScoringMode;
    colorChoice: TableColorChoice;
    stake: number;
  }) => Promise<void>;
  onStartBotMatch: (params: {
    mode: GameMode;
    targetScore: TargetScore;
    scoringMode: ScoringMode;
    colorChoice: TableColorChoice;
    aiDifficulty: AIDifficulty;
  }) => void;
  onJoinTable: (tableId: string) => Promise<void>;
}

export const OnlineLobbyScreen: React.FC<OnlineLobbyScreenProps> = ({
  profile,
  wallet,
  authUser,
  authError,
  isAdmin = false,
  economyConfig,
  transport,
  currentActorId,
  tables,
  loadingTables,
  busy,
  error,
  nowMs,
  defaultConfig,
  onLanguageChange,
  onOpenAccount,
  onOpenProfileModal,
  onOpenWallet,
  onOpenBalanceModal,
  onOpenDailyBonus,
  dailyBonusClaimable = false,
  onOpenAdmin,
  onOpenAuth,
  onSignOutGoogle,
  onOpenRules,
  onRefreshTables,
  onCreateTable,
  onStartBotMatch,
  onJoinTable,
}) => {
  const { t } = useI18n();
  const [filter, setFilter] = useState<LobbyModeFilter>('all');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const [setupTargetKind, setSetupTargetKind] = useState<'online' | 'ai' | null>(
    null
  );

  useEffect(() => {
    if (!profileMenuOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(e.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  const [newMode, setNewMode] = useState<GameMode>(defaultConfig.mode);
  const [newTarget, setNewTarget] = useState<TargetScore>(
    defaultConfig.targetScore ?? 1
  );
  const [newScoring, setNewScoring] = useState<ScoringMode>(
    defaultConfig.scoringMode ?? 'wins'
  );
  const [newColor, setNewColor] = useState<TableColorChoice>('auto');
  const [newDifficulty, setNewDifficulty] = useState<AIDifficulty>(
    defaultConfig.aiDifficulty
  );
  const [newStake, setNewStake] = useState<number>(0);

  const targetOptions: { value: TargetScore; label: string }[] = [
    { value: 1, label: t('lobbyFormat1Game') },
    { value: 3, label: t('lobbyFormatToN', { n: 3 }) },
    { value: 5, label: t('lobbyFormatToN', { n: 5 }) },
  ];

  const colorOptions: { value: TableColorChoice; label: string }[] = [
    { value: 'auto', label: t('colorAuto') },
    { value: 'white', label: t('white') },
    { value: 'black', label: t('black') },
  ];

  const aiDifficultyOptions: { value: AIDifficulty; label: string }[] = [
    { value: 'easy', label: t('aiEasy') },
    { value: 'medium', label: t('aiMedium') },
    { value: 'hard', label: t('aiHard') },
  ];

  const getFormatLabel = (targetScore: TargetScore): string =>
    targetScore === 1
      ? t('lobbyFormat1Game')
      : t('lobbyFormatToN', { n: targetScore });

  const visibleTables = useMemo(
    () => filterOpenTablesByMode(tables, filter, nowMs ?? Date.now()),
    [tables, filter, nowMs]
  );

  const activeRakePercent = economyConfig?.rakePercent ?? DEFAULT_RAKE_PERCENT;
  const isBanned = profile.isBanned === true;

  const normalizedStake = normalizeStake(newStake);
  const stakeValidationError =
    setupTargetKind === 'online' ? validateTableStake(normalizedStake) : null;
  const insufficientCreateBalance =
    setupTargetKind === 'online' && normalizedStake > wallet.balance;
  const stakeSettlementPreview = useMemo(
    () => calculateMatchSettlement(normalizedStake * 2, activeRakePercent),
    [activeRakePercent, normalizedStake]
  );

  const openSetupModal = (kind: 'online' | 'ai') => {
    setNewMode(defaultConfig.mode);
    setNewTarget(defaultConfig.targetScore ?? 1);
    setNewScoring(defaultConfig.scoringMode ?? 'wins');
    setNewDifficulty(defaultConfig.aiDifficulty);
    setNewStake(wallet.balance >= MIN_TABLE_STAKE ? MIN_TABLE_STAKE : 0);
    setSetupTargetKind(kind);
  };

  const handleConfirmSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (setupTargetKind === 'ai') {
      setSetupTargetKind(null);
      onStartBotMatch({
        mode: newMode,
        targetScore: newTarget,
        scoringMode: newScoring,
        colorChoice: newColor,
        aiDifficulty: newDifficulty,
      });
      return;
    }

    if (insufficientCreateBalance || stakeValidationError) {
      return;
    }

    await onCreateTable({
      mode: newMode,
      targetScore: newTarget,
      scoringMode: newScoring,
      colorChoice: newColor,
      stake: normalizedStake,
    });
    setSetupTargetKind(null);
  };

  return (
    <main
      className="flex-1 min-h-0 h-full w-full overflow-hidden overscroll-none wood-table-bg px-2.5 py-2 sm:px-6 sm:py-5 flex flex-col"
      data-testid="online-lobby-screen"
    >
      <div className="max-w-6xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-2.5 sm:gap-4">
        {/* Minimalist Single-Row Top Bar: Brand left, Balance + Profile Menu right */}
        <header className="shrink-0 touch-none flex items-center justify-between gap-2 sm:gap-4 rounded-2xl border border-[var(--app-panel-border,#4a311e)] bg-[var(--app-panel-bg,#1a110b)]/95 px-2.5 py-1.5 sm:px-5 sm:py-3 shadow-lg">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <svg
              viewBox="0 0 56 56"
              className="w-7 h-7 sm:w-9 sm:h-9 shrink-0"
              aria-hidden="true"
            >
              <rect
                x="2"
                y="2"
                width="52"
                height="52"
                rx="10"
                fill="#29180e"
                stroke="#d4a359"
                strokeWidth="2"
              />
              <polygon points="12,10 22,10 17,32" fill="#9c4828" />
              <polygon points="34,46 44,46 39,24" fill="#d4a359" />
              <circle
                cx="28"
                cy="20"
                r="6.5"
                fill="#f3ead8"
                stroke="#9e8560"
                strokeWidth="1.2"
              />
              <circle
                cx="28"
                cy="36"
                r="6.5"
                fill="#1b1411"
                stroke="#6d5648"
                strokeWidth="1.2"
              />
            </svg>
            <h1 className="font-display text-sm sm:text-xl font-bold text-[#faf2e4] whitespace-nowrap truncate">
              {t('nardeUpper')}
            </h1>
          </div>

          <div className="flex items-center justify-end gap-1.5 sm:gap-2.5 shrink-0">
            {onOpenDailyBonus && (
              <button
                type="button"
                onClick={onOpenDailyBonus}
                data-testid="lobby-daily-bonus-btn"
                aria-label="Ежедневный бонус"
                title="Ежедневный бонус"
                className={`relative inline-flex items-center gap-1.5 h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl border text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dailyBonusClaimable
                    ? 'border-[#e5b869]/80 bg-gradient-to-b from-[#d4a359]/30 to-[#7d501f]/25 text-[#ffe3a3] hover:brightness-110'
                    : 'border-[#4b3320] bg-[#22170f] text-[#ccb79a] hover:bg-[#2d1e13]'
                }`}
              >
                <Gift className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden md:inline">Ежедневный бонус</span>
                {dailyBonusClaimable && (
                  <span
                    className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-[#1a110b] bg-emerald-400"
                    aria-hidden="true"
                  />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onOpenBalanceModal ? onOpenBalanceModal(null) : onOpenWallet()
              }
              data-testid="lobby-wallet-btn"
              aria-label="Баланс и пополнение"
              title="Баланс и пополнение"
              className="inline-flex items-center gap-1.5 sm:gap-2 h-9 sm:h-10 pl-2.5 pr-1.5 sm:pl-3 sm:pr-2 rounded-xl border border-[#5f4124] bg-[#261a10] hover:bg-[#332215] text-[11px] sm:text-sm font-bold text-[#f3d48c] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="font-mono-tabular" data-testid="lobby-wallet-balance">
                {formatCoins(wallet.balance)}
              </span>
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#d4a359]/20 text-[#e5b869]">
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </button>

            <div className="relative flex items-center" ref={profileMenuRef}>
              <div
                className={`inline-flex items-center h-9 sm:h-10 rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                  profileMenuOpen
                    ? 'border-[#d4a359] bg-[#2e1f14] text-[#faf2e4]'
                    : 'border-[#4b3320] bg-[#22170f] text-[#ecdcc4]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    if (onOpenProfileModal) {
                      onOpenProfileModal();
                    } else {
                      setProfileMenuOpen((open) => !open);
                    }
                  }}
                  data-testid="lobby-player-profile-btn"
                  aria-label="Открыть профиль игрока"
                  title="Анкета и рейтинг игрока"
                  className="inline-flex items-center gap-1.5 sm:gap-2 h-full pl-1 pr-2 sm:pl-1.5 sm:pr-2.5 rounded-l-xl hover:bg-[#2d1e13] transition-colors cursor-pointer"
                >
                  <AvatarDisplay
                    avatar={profile.avatar}
                    name={profile.name}
                    size="sm"
                    className="!w-7 !h-7 sm:!w-8 sm:!h-8"
                  />
                  <span className="max-w-[60px] sm:max-w-[140px] truncate text-xs sm:text-sm font-semibold">
                    {profile.name}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((open) => !open)}
                  data-testid="lobby-profile-menu-btn"
                  aria-haspopup="menu"
                  aria-expanded={profileMenuOpen}
                  aria-label="Открыть меню игрока"
                  className="inline-flex items-center justify-center h-full px-1.5 sm:px-2 border-l border-[#3d291a] rounded-r-xl hover:bg-[#2d1e13] transition-colors cursor-pointer"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#bfa98a] shrink-0 transition-transform duration-150 ${
                      profileMenuOpen ? 'rotate-180 text-[#e5b869]' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              {profileMenuOpen && (
                <div
                  role="menu"
                  data-testid="lobby-profile-menu"
                  aria-label={profile.name}
                  className="absolute right-0 top-[calc(100%+8px)] z-40 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[#563a23] bg-[#1a110b] shadow-[0_18px_48px_rgba(0,0,0,0.7)] py-1.5"
                >
                  {/* 1. Account / Profile */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onOpenAccount();
                    }}
                    data-testid="lobby-account-shortcut-btn"
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-[#faf2e4] hover:bg-[#2a1c12] transition-colors cursor-pointer"
                  >
                    <UserIcon className="w-4 h-4 text-[#d4a359] shrink-0" />
                    <span className="truncate">{t('lobbyMenuProfile')}</span>
                  </button>

                  {/* 2. Cashier */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onOpenWallet();
                    }}
                    data-testid="lobby-menu-cashier-btn"
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-[#faf2e4] hover:bg-[#2a1c12] transition-colors cursor-pointer"
                  >
                    <Wallet className="w-4 h-4 text-[#4ade80] shrink-0" />
                    <span className="truncate">{t('lobbyMenuCashier')}</span>
                  </button>

                  {/* 3. Language Switcher */}
                  <div className="my-1 px-3.5 py-2.5 border-y border-[#2d1e13] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 text-xs font-semibold text-[#cbb699]">
                      <Globe className="w-3.5 h-3.5 text-[#d4a359] shrink-0" />
                      <span className="truncate">{t('lobbyMenuLanguage')}</span>
                    </div>
                    <LanguageSwitcher
                      compact
                      onLanguageChange={onLanguageChange}
                      testId="lobby-language-switcher"
                    />
                  </div>

                  {/* 4. Game Rules */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onOpenRules();
                    }}
                    data-testid="lobby-rules-btn"
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-[#faf2e4] hover:bg-[#2a1c12] transition-colors cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4 text-[#d4a359] shrink-0" />
                    <span className="truncate">{t('lobbyMenuRules')}</span>
                  </button>

                  {/* 5. Admin Panel (if isAdmin) */}
                  {isAdmin && onOpenAdmin && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onOpenAdmin();
                      }}
                      data-testid="admin-panel-btn"
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-bold text-[#e5b869] bg-[#25190f]/75 hover:bg-[#342214] transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4 text-[#e5b869] shrink-0" />
                      <span className="truncate">{t('lobbyAdminPanel')}</span>
                    </button>
                  )}

                  {/* 6. Divider + Sign Out / Sign In */}
                  <div className="mt-1 pt-1 border-t border-[#342215]">
                    {authUser ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void onSignOutGoogle();
                        }}
                        data-testid="lobby-logout-btn"
                        className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-[#f87171] hover:bg-[#2d1513] transition-colors cursor-pointer"
                      >
                        <LogOut className="w-4 h-4 shrink-0" />
                        <span className="truncate">{t('lobbySignOut')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onOpenAuth();
                        }}
                        data-testid="lobby-google-signin-btn"
                        className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-[#f5d597] hover:bg-[#2a1c12] transition-colors cursor-pointer"
                      >
                        <LogIn className="w-4 h-4 text-[#e5b869] shrink-0" />
                        <span className="truncate">{t('authSignInGoogle')}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Lobby Workspace: Title + Actions, Mode Filter + Refresh, Open Tables */}
        <section className="rounded-2xl border border-[var(--app-panel-border,#4a311e)] bg-[var(--app-panel-bg,#1a110b)]/95 p-3 sm:p-5 gap-2.5 sm:gap-3.5 shadow-xl flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Panel Header Row 1: Title + Meta on left, Bot & Create Table buttons on right */}
          <div className="shrink-0 touch-none flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className="font-display text-base sm:text-xl font-bold text-[#faf2e4] whitespace-nowrap">
                {t('lobbyOnlineTitle')}
              </h2>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[#bfa98a]">
                <span className="tabular-nums">
                  {t('lobbyOpenTablesCount', { count: visibleTables.length })}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {transport === 'firebase'
                    ? t('lobbyCloudTransport')
                    : t('lobbyLocalTransport')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busy}
                onClick={() => openSetupModal('ai')}
                data-testid="open-bot-match-btn"
                className="inline-flex items-center justify-center gap-1.5 h-9 sm:h-10 px-2.5 sm:px-4 rounded-xl border border-[#624328] bg-[#2b1c12] hover:bg-[#3a2618] disabled:opacity-50 text-xs sm:text-sm font-semibold text-[#faf2e4] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Cpu className="w-4 h-4 text-[#d4a359] shrink-0" />
                <span className="truncate">{t('lobbyPlayBot')}</span>
              </button>

              <button
                type="button"
                disabled={busy || isBanned}
                onClick={() => openSetupModal('online')}
                data-testid="open-create-table-btn"
                className="inline-flex items-center justify-center gap-1.5 h-9 sm:h-10 px-2.5 sm:px-4 rounded-xl bg-[var(--app-accent,#d4a359)] hover:brightness-110 disabled:opacity-50 text-xs sm:text-sm font-bold text-[var(--app-accent-text,#1a1008)] shadow-[0_6px_18px_rgba(212,163,89,0.2)] transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="truncate">{t('lobbyCreateTable')}</span>
              </button>
            </div>
          </div>

          {/* Panel Header Row 2: Mode Filter + Refresh */}
          <div className="shrink-0 touch-none flex items-center justify-between gap-2 pb-2.5 sm:pb-3.5 border-b border-[#342215]">
            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#120b07] border border-[#3a2618] overflow-x-auto"
              role="group"
              aria-label={t('lobbyOnlineTitle')}
            >
              {(
                [
                  { id: 'all', label: t('lobbyFilterAll') },
                  { id: 'short', label: t('lobbyFilterShort') },
                  { id: 'long', label: t('lobbyFilterLong') },
                ] as { id: LobbyModeFilter; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  data-lobby-filter={item.id}
                  className={`px-3 sm:px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filter === item.id
                      ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
                      : 'text-[#bca587] hover:text-[#faf2e4] border border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void onRefreshTables()}
              disabled={loadingTables}
              data-testid="lobby-refresh-btn"
              aria-label={t('lobbyRefresh')}
              title={t('lobbyRefresh')}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-[#4c3320] bg-[#241810] hover:bg-[#312016] text-xs font-semibold text-[#f3ead8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#d4a359] ${
                  loadingTables ? 'animate-spin' : ''
                }`}
              />
              <span className="hidden sm:inline">{t('lobbyRefresh')}</span>
            </button>
          </div>

          {isBanned && (
            <div
              className="rounded-xl border border-[#6b342e] bg-[#2a1513] px-4 py-3 text-xs text-[#fca5a5]"
              data-testid="lobby-banned-banner"
            >
              {t('lobbyBannedBanner', {
                reason: profile.bannedReason
                  ? t('lobbyBanReasonPrefix', { reason: profile.bannedReason })
                  : '',
              })}
            </div>
          )}

          {(error || authError) && (
            <div
              className="rounded-xl border border-[#6b342e] bg-[#2a1513] px-4 py-2.5 text-xs text-[#fca5a5]"
              data-testid="lobby-error-banner"
            >
              {error || authError}
            </div>
          )}

          {/* Open Tables Scrollable Area */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y flex flex-col">
          {visibleTables.length === 0 ? (
            <div
              className="flex-1 min-h-0 flex flex-col items-center justify-center text-center py-4 sm:py-10 px-2.5 sm:px-4 touch-none"
              data-testid="lobby-empty-state"
            >
              <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-[#261910] border border-[#4c3422] flex items-center justify-center mb-2.5 sm:mb-3.5 shrink-0">
                <Users className="w-5 h-5 sm:w-7 sm:h-7 text-[#d4a359]" />
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-[#faf2e4] leading-tight">
                {filter === 'all' ? t('lobbyEmptyAll') : t('lobbyEmptyFiltered')}
              </h3>
              <p className="mt-1 sm:mt-1.5 text-xs sm:text-sm text-[#bfa98a] max-w-md leading-snug">
                {t('lobbyEmptyDesc')}
              </p>
              <div className="mt-3.5 sm:mt-5 grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-center gap-2 sm:gap-3 w-full max-w-sm sm:max-w-none">
                <button
                  type="button"
                  disabled={busy || isBanned}
                  onClick={() => openSetupModal('online')}
                  data-testid="empty-create-table-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:px-5 sm:py-2.5 rounded-xl bg-[var(--app-accent,#d4a359)] hover:brightness-110 disabled:opacity-50 text-xs sm:text-sm font-bold text-[var(--app-accent-text,#1a1008)] transition-all whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t('lobbyCreateTable')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openSetupModal('ai')}
                  data-testid="empty-play-bot-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:px-5 sm:py-2.5 rounded-xl border border-[#5d4024] bg-[#261910] hover:bg-[#332216] text-xs sm:text-sm font-semibold text-[#faf2e4] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Cpu className="w-4 h-4 text-[#d4a359] shrink-0" />
                  <span className="truncate">{t('lobbyPlayBot')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              className="grid grid-cols-1 md:grid-cols-2 gap-3 pb-1"
              data-testid="open-tables-list"
            >
              {visibleTables.map((table) => {
                const hostSide = table.hostSide === 'black' ? 'black' : 'white';
                const creator = table.players[hostSide];
                const isOwnTable = table.hostUid === currentActorId;
                const tableStake = normalizeStake(table.stake ?? 0);
                const insufficientJoinBalance =
                  !isOwnTable && tableStake > wallet.balance;

                return (
                  <article
                    key={table.roomCode}
                    data-testid="open-table-card"
                    data-table-mode={table.mode}
                    data-table-stake={tableStake}
                    className="rounded-xl border border-[#46301e] bg-[#21160f] p-4 flex flex-col justify-between gap-3.5 hover:border-[#6c4a2e] transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <AvatarDisplay
                          avatar={creator.avatar}
                          name={creator.name}
                          size="lg"
                          activeRing
                        />
                        <div className="min-w-0">
                          <h3 className="text-base font-bold text-[#faf2e4] truncate">
                            {creator.name}
                          </h3>
                          <div className="text-xs text-[#bfa98a] tabular-nums truncate mt-0.5">
                            {t('lobbyRating', { rating: creator.rating })}
                            {creator.country ? ` · ${creator.country}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0 whitespace-nowrap">
                        <div className="text-xs text-[#d4a359] font-semibold">
                          {hostSide === 'white'
                            ? t('lobbyPlaysWhite')
                            : t('lobbyPlaysBlack')}
                        </div>
                        <div
                          className="mt-1 font-mono-tabular text-[11px] font-semibold tracking-wider text-[#bfa98a]"
                          data-testid="table-room-code"
                        >
                          {t('lobbyTableCode', { code: table.roomCode })}
                        </div>
                      </div>
                    </div>

                    {/* Stake & Pot Highlight Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#3a2618] bg-[#160f0a] px-3 py-2 text-xs">
                      <div
                        className="inline-flex items-center gap-1.5 font-semibold"
                        data-testid="table-stake-badge"
                      >
                        <Coins
                          className={`w-3.5 h-3.5 ${
                            tableStake > 0 ? 'text-[#e5b869]' : 'text-[#8e7456]'
                          }`}
                        />
                        <span
                          className={
                            tableStake > 0
                              ? 'text-[#f3d48c] font-mono-tabular'
                              : 'text-[#bfa98a]'
                          }
                        >
                          {tableStake > 0
                            ? t('lobbyStakeValue', { stake: formatCoins(tableStake) })
                            : t('lobbyFreeTable')}
                        </span>
                      </div>
                      {tableStake > 0 ? (
                        <div className="text-[11px] text-[#bfa98a] font-mono-tabular">
                          {t('lobbyPotTimer', { pot: formatCoins(tableStake * 2) })}
                        </div>
                      ) : (
                        <div className="text-[11px] text-[#8e7456]">
                          {t('lobbyNoCoinDeduction')}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[#362417]">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#dfd1bc]">
                        <span className="font-semibold text-[#faf2e4]">
                          {table.mode === 'short'
                            ? t('backgammonShort')
                            : t('backgammonLong')}
                        </span>
                        <span aria-hidden="true" className="text-[#8e7456]">
                          ·
                        </span>
                        <span className="tabular-nums">
                          {getFormatLabel(table.targetScore)}
                        </span>
                        {table.targetScore > 1 && (
                          <>
                            <span aria-hidden="true" className="text-[#8e7456]">
                              ·
                            </span>
                            <span className="text-[#bfa98a]">
                              {table.scoringMode === 'wins'
                                ? t('lobbyScoringWins')
                                : t('lobbyScoringPoints')}
                            </span>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={
                          busy ||
                          isBanned ||
                          isOwnTable ||
                          (insufficientJoinBalance && !onOpenBalanceModal)
                        }
                        onClick={() => {
                          if (insufficientJoinBalance && onOpenBalanceModal) {
                            onOpenBalanceModal(tableStake);
                            return;
                          }
                          void onJoinTable(table.roomCode);
                        }}
                        data-testid="join-table-btn"
                        className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                          insufficientJoinBalance && onOpenBalanceModal
                            ? 'border border-amber-500/60 bg-amber-950/60 text-amber-100 hover:bg-amber-900/60'
                            : 'bg-[var(--app-accent,#d4a359)] hover:brightness-110 disabled:bg-[var(--app-panel-surface,#332216)] disabled:text-[#9c8467] text-[var(--app-accent-text,#1a1008)]'
                        }`}
                      >
                        {insufficientJoinBalance && onOpenBalanceModal ? (
                          <LifeBuoy className="w-3.5 h-3.5 text-amber-300" />
                        ) : (
                          <Globe className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isOwnTable
                            ? t('lobbyYourTable')
                            : insufficientJoinBalance
                            ? onOpenBalanceModal
                              ? `Пополнить (нужно ${formatCoins(tableStake)})`
                              : t('lobbyNeedCoins', { stake: formatCoins(tableStake) })
                            : tableStake > 0
                            ? t('lobbyJoinFor', { stake: formatCoins(tableStake) })
                            : t('lobbyJoinTable')}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          </div>
        </section>
      </div>

      {/* Unified Match Setup Modal */}
      {setupTargetKind !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-table-title"
          data-testid="create-table-modal"
        >
          <div className="w-full max-w-md max-h-[92vh] overflow-y-auto overscroll-contain touch-pan-y rounded-2xl border border-[#6e4c2e] bg-[#1d130d] text-[#f3ead8] p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-[#342215]">
              <div className="flex items-center gap-2.5">
                {setupTargetKind === 'ai' ? (
                  <Cpu className="w-5 h-5 text-[#e5b869]" />
                ) : (
                  <Layers className="w-5 h-5 text-[#e5b869]" />
                )}
                <h2
                  id="create-table-title"
                  className="font-display text-2xl font-bold text-[#faf2e4]"
                >
                  {setupTargetKind === 'ai'
                    ? t('setupTitleBot')
                    : t('setupTitleOnline')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSetupTargetKind(null)}
                aria-label={t('close')}
                className="p-1.5 rounded-lg border border-[#3e2919] bg-[#261910] hover:bg-[#332216] text-[#cbb699] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 mt-4 p-1 rounded-xl bg-[#120b07] border border-[#3a2618]">
              <button
                type="button"
                onClick={() => setSetupTargetKind('online')}
                data-setup-kind="online"
                className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  setupTargetKind === 'online'
                    ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
                    : 'text-[#bca587] hover:text-[#faf2e4] border border-transparent'
                }`}
              >
                <Globe className="w-3.5 h-3.5 text-[#d4a359]" />
                <span>{t('setupOnlineTab')}</span>
              </button>
              <button
                type="button"
                onClick={() => setSetupTargetKind('ai')}
                data-setup-kind="ai"
                className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  setupTargetKind === 'ai'
                    ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
                    : 'text-[#bca587] hover:text-[#faf2e4] border border-transparent'
                }`}
              >
                <Cpu className="w-3.5 h-3.5 text-[#d4a359]" />
                <span>{t('setupAiTab')}</span>
              </button>
            </div>

            <form
              onSubmit={(e) => void handleConfirmSetup(e)}
              className="mt-4 space-y-4"
            >
              {/* Game Mode */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  {t('setupGameMode')}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setNewMode('short')}
                    data-create-mode="short"
                    className={`px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      newMode === 'short'
                        ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                        : 'bg-[#150e09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4]'
                    }`}
                  >
                    {t('backgammonShort')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewMode('long')}
                    data-create-mode="long"
                    className={`px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      newMode === 'long'
                        ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                        : 'bg-[#150e09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4]'
                    }`}
                  >
                    {t('backgammonLong')}
                  </button>
                </div>
              </div>

              {/* Match Format */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  {t('setupMatchFormat')}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {targetOptions.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setNewTarget(opt.value)}
                      data-create-target={opt.value}
                      className={`px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        newTarget === opt.value
                          ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                          : 'bg-[#150e09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scoring Mode */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  {t('setupScoringMode')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={newTarget === 1}
                    onClick={() => setNewScoring('wins')}
                    data-create-scoring="wins"
                    className={`px-3 py-2 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                      newTarget === 1
                        ? 'opacity-45 bg-[#150e09] border-[#2e1e13] text-[#8d765c] cursor-not-allowed'
                        : newScoring === 'wins'
                        ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4] cursor-pointer'
                        : 'bg-[#150e09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4] cursor-pointer'
                    }`}
                  >
                    {t('setupScoringWinsFull')}
                  </button>
                  <button
                    type="button"
                    disabled={newTarget === 1}
                    onClick={() => setNewScoring('points')}
                    data-create-scoring="points"
                    className={`px-3 py-2 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                      newTarget === 1
                        ? 'opacity-45 bg-[#150e09] border-[#2e1e13] text-[#8d765c] cursor-not-allowed'
                        : newScoring === 'points'
                        ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4] cursor-pointer'
                        : 'bg-[#150e09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4] cursor-pointer'
                    }`}
                  >
                    {t('setupScoringPointsFull')}
                  </button>
                </div>
              </div>

              {/* AI Difficulty */}
              {setupTargetKind === 'ai' && (
                <div>
                  <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                    {t('setupAiDifficulty')}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {aiDifficultyOptions.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setNewDifficulty(opt.value)}
                        data-ai-difficulty={opt.value}
                        className={`px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          newDifficulty === opt.value
                            ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                            : 'bg-[#150e09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Stake Selection */}
              {setupTargetKind === 'online' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold tracking-wider text-[#b99f7d]">
                      {t('setupStakeTitle')}
                    </span>
                    <span className="text-xs font-mono-tabular text-[#e5b869]">
                      {t('setupAvailableCoins', {
                        balance: formatCoins(wallet.balance),
                      })}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {STAKE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setNewStake(preset)}
                        data-create-stake={preset}
                        className={`px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          normalizedStake === preset
                            ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                            : 'bg-[#150e09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4]'
                        }`}
                      >
                        {preset === 0 ? t('setupStakeFree') : formatCoins(preset)}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label
                      htmlFor="stake-custom-input"
                      className="block text-[11px] font-medium text-[#9c8467] mb-1"
                    >
                      {t('setupStakeCustom')}
                    </label>
                    <input
                      id="stake-custom-input"
                      type="number"
                      min={0}
                      max={1000000}
                      step={1}
                      value={newStake}
                      onChange={(e) =>
                        setNewStake(
                          e.target.value === ''
                            ? 0
                            : normalizeStake(Number(e.target.value))
                        )
                      }
                      data-testid="stake-custom-input"
                      className="w-full px-3 py-2 rounded-xl border border-[#4a311f] bg-[#140d09] font-mono-tabular text-sm text-[#faf2e4] focus:outline-none focus:border-[#d4a359]"
                    />
                  </div>

                  {stakeValidationError && (
                    <p
                      className="text-xs font-semibold text-amber-300"
                      data-testid="stake-min-error"
                    >
                      {stakeValidationError}
                    </p>
                  )}

                  {insufficientCreateBalance && (
                    <div className="space-y-2 rounded-xl border border-rose-500/35 bg-rose-950/30 p-2.5">
                      <p
                        className="text-xs font-semibold text-[#fca5a5]"
                        data-testid="stake-balance-error"
                      >
                        {t('setupInsufficientCoins', {
                          balance: formatCoins(wallet.balance),
                        })}
                      </p>
                      {onOpenBalanceModal && (
                        <button
                          type="button"
                          onClick={() => {
                            const required = normalizedStake;
                            setSetupTargetKind(null);
                            onOpenBalanceModal(required);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/60 bg-amber-900/40 px-3 py-1.5 text-xs font-bold text-amber-100 hover:bg-amber-900/65 cursor-pointer"
                        >
                          <LifeBuoy className="h-3.5 w-3.5 text-amber-300" />
                          <span>Пополнить / Спасательный круг</span>
                        </button>
                      )}
                    </div>
                  )}

                  {normalizedStake > 0 && !insufficientCreateBalance && !stakeValidationError && (
                    <div
                      className="rounded-xl border border-[#452e1d] bg-[#140d09] p-3 space-y-1 text-xs"
                      data-testid="stake-preview-box"
                    >
                      <div className="flex items-center justify-between text-[#dfd1bc]">
                        <span>{t('setupPotX2')}</span>
                        <span className="font-mono-tabular font-bold text-[#faf2e4]">
                          {formatCoins(stakeSettlementPreview.pot)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#bfa98a]">
                        <span>
                          {t('setupPlatformFee', { percent: activeRakePercent })}
                        </span>
                        <span className="font-mono-tabular">
                          {formatCoins(stakeSettlementPreview.rake)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#86efac] font-semibold">
                        <span>{t('setupWinnerPayout')}</span>
                        <span className="font-mono-tabular">
                          {formatCoins(stakeSettlementPreview.winAmount)}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-[#2d1e13] text-[11px] text-[#9c8467]">
                        {t('setupTimerRule')}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Color Choice */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  {t('setupColorSide')}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {colorOptions.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setNewColor(opt.value)}
                      data-create-color={opt.value}
                      className={`px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        newColor === opt.value
                          ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                          : 'bg-[#150e09] border-[#3a2618] text-[#bca587] hover:text-[#faf2e4]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-[#342215] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setSetupTargetKind(null)}
                  className="px-4 py-2.5 rounded-xl border border-[#4a311f] bg-[#241810] hover:bg-[#312016] text-xs sm:text-sm font-semibold text-[#dfcfae] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy || insufficientCreateBalance || Boolean(stakeValidationError)}
                  data-testid="confirm-create-table-btn"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {setupTargetKind === 'ai' ? (
                    <>
                      <Cpu className="w-4 h-4" />
                      <span>{t('setupStartGame')}</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>
                        {normalizedStake > 0
                          ? t('setupCreateFor', {
                              stake: formatCoins(normalizedStake),
                            })
                          : t('setupCreateEnter')}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
};
