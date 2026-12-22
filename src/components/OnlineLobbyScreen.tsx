import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Banknote,
  BookOpen,
  ChevronDown,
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
  ShoppingBag,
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
import { SUPPORTED_LANGUAGES } from '../i18n/i18nLogic';
import {
  OnlineTableDoc,
  filterOpenTablesByMode,
  inspectLobbyTableVisibility,
} from '../services/lobbyService';
import {
  DEFAULT_RAKE_PERCENT,
  MIN_TABLE_STAKE,
  PLATFORM_FEE_ENABLED,
  STAKE_PRESETS,
  calculateMatchSettlement,
  normalizeStake,
  validateTableStake,
} from '../services/walletLogic';
import {
  formatCredits,
  getShopCoinsBalance,
} from '../game/skinShop';
import { AvatarDisplay } from './AvatarDisplay';

export interface LobbyDebugInfo {
  lastSyncMs: number | null;
  lastSource: 'snapshot' | 'refresh' | null;
  queryError: { code: string | null; message: string } | null;
  joinError: {
    tableId: string;
    code: string | null;
    message: string;
    atMs: number;
  } | null;
}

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
  debugInfo?: LobbyDebugInfo;
  onLanguageChange?: (lang: AppLanguage) => void;
  onOpenAccount: () => void;
  onOpenProfileModal?: () => void;
  onOpenWallet: () => void;
  onOpenBalanceModal?: (shortageStake?: number | null) => void;
  onOpenCoinsModal?: () => void;
  onOpenCreditsModal?: (shortageStake?: number | null) => void;
  onOpenShop?: () => void;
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
  debugInfo,
  onLanguageChange,
  onOpenAccount,
  onOpenProfileModal,
  onOpenWallet,
  onOpenBalanceModal,
  onOpenCoinsModal,
  onOpenCreditsModal,
  onOpenShop,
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
  const { t, language, setLanguage } = useI18n();
  const [filter, setFilter] = useState<LobbyModeFilter>('all');
  const [debugOpen, setDebugOpen] = useState(false);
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
  const [newStake, setNewStake] = useState<number>(MIN_TABLE_STAKE);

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

  const effectiveNowMs = nowMs ?? Date.now();
  const visibleTables = useMemo(
    () => filterOpenTablesByMode(tables, filter, effectiveNowMs),
    [tables, filter, effectiveNowMs]
  );

  const tableDiagnostics = useMemo(
    () =>
      tables.map((row) =>
        inspectLobbyTableVisibility(row, filter, effectiveNowMs)
      ),
    [tables, filter, effectiveNowMs]
  );

  const hasDebugAlert = Boolean(
    debugInfo?.queryError ||
      debugInfo?.joinError ||
      (tables.length > 0 && visibleTables.length === 0)
  );
  const showDebugBody = debugOpen || hasDebugAlert;

  const formatDiagTs = (ms: number | null): string => {
    if (!ms) return '—';
    const deltaSec = Math.round((effectiveNowMs - ms) / 1000);
    const iso = new Date(ms).toISOString().slice(11, 19);
    return `${iso} (${deltaSec >= 0 ? `${deltaSec}s ago` : `in ${-deltaSec}s`})`;
  };

  const activeRakePercent = PLATFORM_FEE_ENABLED
    ? economyConfig?.rakePercent ?? DEFAULT_RAKE_PERCENT
    : 0;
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
    setNewStake(MIN_TABLE_STAKE);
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

    if (
      insufficientCreateBalance ||
      stakeValidationError ||
      normalizedStake < MIN_TABLE_STAKE
    ) {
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
        <header className="shrink-0 touch-none flex items-center justify-between gap-2 sm:gap-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-2.5 py-1.5 sm:px-5 sm:py-3 shadow-lg">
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
                fill="var(--color-surface-elevated)"
                stroke="var(--color-accent)"
                strokeWidth="2"
              />
              <polygon points="12,10 22,10 17,32" fill="var(--color-accent-deep)" />
              <polygon points="34,46 44,46 39,24" fill="var(--color-accent)" />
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
            <h1 className="font-display text-sm sm:text-xl font-bold text-[var(--color-text)] whitespace-nowrap truncate">
              {t('nardeUpper')}
            </h1>
          </div>

          <div className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0">
            {onOpenDailyBonus && (
              <button
                type="button"
                onClick={onOpenDailyBonus}
                data-testid="lobby-daily-bonus-btn"
                aria-label="Ежедневный бонус"
                title="Ежедневный бонус"
                className={`relative inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl border leading-none transition-colors shrink-0 cursor-pointer ${
                  dailyBonusClaimable
                    ? 'border-[var(--color-accent-border)] bg-[var(--color-accent-soft)] text-[var(--color-accent)] hover:brightness-110'
                    : 'border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                <Gift className="w-4 h-4 shrink-0" aria-hidden="true" />
                {dailyBonusClaimable && (
                  <span
                    className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-[var(--color-surface)] bg-emerald-400"
                    aria-hidden="true"
                  />
                )}
              </button>
            )}

            {(onOpenCoinsModal || onOpenShop) && (
              <button
                type="button"
                onClick={() => (onOpenCoinsModal ? onOpenCoinsModal() : onOpenShop?.())}
                data-testid="lobby-coins-btn"
                aria-label="Монеты — покупка пакетов монет"
                title="Монеты (coins) — покупка монет"
                className="inline-flex items-center justify-center gap-1 h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl border border-amber-400/50 bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-[11px] sm:text-sm font-bold text-amber-200 leading-none transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="font-mono-tabular leading-none" data-testid="lobby-shop-coins-balance">
                  {getShopCoinsBalance(wallet).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}
                </span>
                <span className="text-xs sm:text-sm leading-none shrink-0" aria-hidden="true">
                  🪙
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onOpenCreditsModal
                  ? onOpenCreditsModal(null)
                  : onOpenBalanceModal
                  ? onOpenBalanceModal(null)
                  : onOpenWallet()
              }
              data-testid="lobby-wallet-btn"
              aria-label="Кредиты для ставок — реклама и обмен монет"
              title="Кредиты (credits) — бесплатная реклама и обмен"
              className="inline-flex items-center justify-center gap-1 h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl border border-emerald-400/50 bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-[11px] sm:text-sm font-bold text-emerald-200 leading-none transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="text-xs sm:text-sm leading-none shrink-0" aria-hidden="true">
                💵
              </span>
              <span className="font-mono-tabular leading-none" data-testid="lobby-wallet-balance">
                {wallet.balance.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}
              </span>
            </button>

            <div className="relative flex items-center" ref={profileMenuRef}>
              <div
                className={`inline-flex items-center h-9 sm:h-10 rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                  profileMenuOpen
                    ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)] text-[var(--color-text)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text)]'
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
                  className="inline-flex items-center gap-1.5 sm:gap-2 h-full pl-1 pr-2 sm:pl-1.5 sm:pr-2.5 rounded-l-xl hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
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
                  className="inline-flex items-center justify-center h-full px-1.5 sm:px-2 border-l border-[var(--color-border-subtle)] rounded-r-xl hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0 transition-transform duration-150 ${
                      profileMenuOpen ? 'rotate-180 text-[var(--color-accent)]' : ''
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
                  className="absolute right-0 top-[calc(100%+8px)] z-40 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] shadow-[0_18px_48px_rgba(0,0,0,0.7)] py-1.5"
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
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
                  >
                    <UserIcon className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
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
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
                  >
                    <Wallet className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="truncate">{t('lobbyMenuCashier')}</span>
                  </button>

                  {onOpenShop && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onOpenShop();
                      }}
                      data-testid="lobby-menu-shop-btn"
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-amber-200 hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
                    >
                      <ShoppingBag className="w-4 h-4 text-amber-300 shrink-0" />
                      <span className="truncate">Магазин</span>
                    </button>
                  )}

                  {/* 3. Game Rules */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onOpenRules();
                    }}
                    data-testid="lobby-rules-btn"
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
                    <span className="truncate">{t('lobbyMenuRules')}</span>
                  </button>

                  {/* 4. Language selector inside profile dropdown */}
                  <div
                    className="mt-1 pt-1.5 pb-1.5 px-3.5 border-t border-[var(--color-border-subtle)] flex items-center justify-between gap-2"
                    data-testid="lobby-language-switcher"
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--color-text-secondary)] shrink-0">
                      <Globe className="w-4 h-4 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
                      <span>Язык</span>
                    </span>
                    <div
                      className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-0.5"
                      role="group"
                      aria-label="Выбор языка"
                    >
                      {SUPPORTED_LANGUAGES.map((opt) => {
                        const active = language === opt.code;
                        return (
                          <button
                            key={opt.code}
                            type="button"
                            onClick={() => {
                              setLanguage(opt.code);
                              onLanguageChange?.(opt.code);
                            }}
                            aria-pressed={active}
                            title={opt.nativeLabel}
                            data-lang-option={opt.code}
                            className={`px-2 py-1 rounded-md text-[11px] font-bold tracking-wide leading-none transition-colors cursor-pointer ${
                              active
                                ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)]'
                                : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]'
                            }`}
                          >
                            {opt.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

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
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-bold text-[var(--color-accent)] bg-[var(--color-surface-elevated)]/85 hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
                      <span className="truncate">{t('lobbyAdminPanel')}</span>
                    </button>
                  )}

                  {/* 6. Divider + Sign Out / Sign In */}
                  <div className="mt-1 pt-1 border-t border-[var(--color-border-subtle)]">
                    {authUser ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void onSignOutGoogle();
                        }}
                        data-testid="lobby-logout-btn"
                        className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-rose-400 hover:bg-rose-950/35 transition-colors cursor-pointer"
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
                        className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs sm:text-sm font-semibold text-[var(--color-accent)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
                      >
                        <LogIn className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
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
        <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 p-3 sm:p-5 gap-2.5 sm:gap-3.5 shadow-xl flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Panel Header Row 1: Title + Meta on left, Bot & Create Table buttons on right */}
          <div className="shrink-0 touch-none flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className="font-display text-base sm:text-xl font-bold text-[var(--color-text)] whitespace-nowrap">
                {t('lobbyOnlineTitle')}
              </h2>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[var(--color-text-muted)]">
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
                className="inline-flex items-center justify-center gap-1.5 h-9 sm:h-10 px-2.5 sm:px-4 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50 text-xs sm:text-sm font-semibold text-[var(--color-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Cpu className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
                <span className="truncate">{t('lobbyPlayBot')}</span>
              </button>

              <button
                type="button"
                disabled={busy || isBanned}
                onClick={() => openSetupModal('online')}
                data-testid="open-create-table-btn"
                className="inline-flex items-center justify-center gap-1.5 h-9 sm:h-10 px-2.5 sm:px-4 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 text-xs sm:text-sm font-bold text-[var(--color-accent-text)] shadow-md transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="truncate">{t('lobbyCreateTable')}</span>
              </button>
            </div>
          </div>

          {/* Panel Header Row 2: Mode Filter + Refresh */}
          <div className="shrink-0 touch-none flex items-center justify-between gap-2 pb-2.5 sm:pb-3.5 border-b border-[var(--color-border-subtle)]">
            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] overflow-x-auto"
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
                      ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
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
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[var(--color-accent)] ${
                  loadingTables ? 'animate-spin' : ''
                }`}
              />
              <span className="hidden sm:inline">{t('lobbyRefresh')}</span>
            </button>
          </div>

          <div
            data-testid="lobby-debug-panel"
            className={`shrink-0 rounded-xl border px-3 py-1.5 text-[11px] leading-snug font-mono ${
              debugInfo?.queryError || debugInfo?.joinError
                ? 'border-[#7f332c] bg-[#241211] text-[#fecaca]'
                : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]'
            }`}
          >
            <button
              type="button"
              onClick={() => setDebugOpen((prev) => !prev)}
              className="w-full flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span>
                DEBUG rooms: raw={tables.length} · visible={visibleTables.length}{' '}
                · {transport}
                {debugInfo?.lastSource ? ` (${debugInfo.lastSource})` : ''}
              </span>
              <span className="text-[10px] opacity-80">
                uid={currentActorId.slice(0, 10)}…{' '}
                {showDebugBody ? '▾' : '▸'}
              </span>
            </button>

            {showDebugBody && (
              <div className="mt-1.5 pt-1.5 border-t border-white/10 space-y-1.5 max-h-40 overflow-y-auto">
                {debugInfo?.queryError && (
                  <div className="text-[#fca5a5] break-all">
                    QUERY ERROR [{debugInfo.queryError.code ?? 'unknown'}]:{' '}
                    {debugInfo.queryError.message}
                  </div>
                )}
                {debugInfo?.joinError && (
                  <div className="text-[#fca5a5] break-all">
                    JOIN ERROR ({debugInfo.joinError.tableId}) [
                    {debugInfo.joinError.code ?? 'unknown'}]:{' '}
                    {debugInfo.joinError.message}
                  </div>
                )}
                {tableDiagnostics.length === 0 ? (
                  <div className="opacity-75">
                    0 документов в ответе rooms (isPublic==true, status==waiting)
                  </div>
                ) : (
                  tableDiagnostics.map((d) => (
                    <div
                      key={d.id}
                      className={`rounded px-2 py-1 break-all ${
                        d.visible
                          ? 'bg-emerald-950/40 text-emerald-200'
                          : 'bg-amber-950/40 text-amber-200'
                      }`}
                    >
                      <strong>{d.id}</strong> | status={d.status} | isPrivate=
                      {String(d.isPrivate)} | opp={d.opponent} | mode={d.mode} |
                      slots={d.playersCount}/{d.maxPlayers} | host=
                      {d.creatorUid.slice(0, 8)}… | upd={formatDiagTs(d.updatedAtMs)}{' '}
                      | hb={formatDiagTs(d.heartbeatMs)} | exp=
                      {formatDiagTs(d.expiresAtMs)} |{' '}
                      {d.visible ? 'VISIBLE' : `HIDDEN: ${d.reasons.join(', ')}`}
                    </div>
                  ))
                )}
              </div>
            )}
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
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y flex flex-col theme-scrollbar">
          {visibleTables.length === 0 ? (
            <div
              className="flex-1 min-h-0 flex flex-col items-center justify-center text-center py-4 sm:py-10 px-2.5 sm:px-4 touch-none"
              data-testid="lobby-empty-state"
            >
              <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-[var(--color-surface-elevated)] border border-[var(--color-border)] flex items-center justify-center mb-2.5 sm:mb-3.5 shrink-0">
                <Users className="w-5 h-5 sm:w-7 sm:h-7 text-[var(--color-accent)]" />
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-[var(--color-text)] leading-tight">
                {filter === 'all' ? t('lobbyEmptyAll') : t('lobbyEmptyFiltered')}
              </h3>
              <p className="mt-1 sm:mt-1.5 text-xs sm:text-sm text-[var(--color-text-muted)] max-w-md leading-snug">
                {t('lobbyEmptyDesc')}
              </p>
              <div className="mt-3.5 sm:mt-5 grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-center gap-2 sm:gap-3 w-full max-w-sm sm:max-w-none">
                <button
                  type="button"
                  disabled={busy || isBanned}
                  onClick={() => openSetupModal('online')}
                  data-testid="empty-create-table-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:px-5 sm:py-2.5 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 text-xs sm:text-sm font-bold text-[var(--color-accent-text)] transition-all whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t('lobbyCreateTable')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openSetupModal('ai')}
                  data-testid="empty-play-bot-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:px-5 sm:py-2.5 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs sm:text-sm font-semibold text-[var(--color-text)] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Cpu className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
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
                    className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-4 flex flex-col justify-between gap-3.5 hover:border-[var(--color-border-strong)] transition-colors"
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
                          <h3 className="text-base font-bold text-[var(--color-text)] truncate">
                            {creator.name}
                          </h3>
                          <div className="text-xs text-[var(--color-text-muted)] tabular-nums truncate mt-0.5">
                            {t('lobbyRating', { rating: creator.rating })}
                            {creator.country ? ` · ${creator.country}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0 whitespace-nowrap">
                        <div className="text-xs text-[var(--color-accent)] font-semibold">
                          {hostSide === 'white'
                            ? t('lobbyPlaysWhite')
                            : t('lobbyPlaysBlack')}
                        </div>
                      </div>
                    </div>

                    {/* Stake & Pot Highlight Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-[var(--color-surface-subtle)] px-3 py-2 text-xs">
                      <div
                        className="inline-flex items-center gap-1.5 font-semibold"
                        data-testid="table-stake-badge"
                        title="Ставки в комнатах списываются только в зелёных купюрах (credits)"
                      >
                        <Banknote
                          className={`w-3.5 h-3.5 ${
                            tableStake > 0 ? 'text-emerald-400' : 'text-[var(--color-text-dim)]'
                          }`}
                        />
                        <span
                          className={
                            tableStake > 0
                              ? 'text-emerald-200 font-mono-tabular'
                              : 'text-[var(--color-text-muted)]'
                          }
                        >
                          {tableStake > 0
                            ? t('lobbyStakeValue', { stake: formatCredits(tableStake) })
                            : t('lobbyFreeTable')}
                        </span>
                      </div>
                      {tableStake > 0 ? (
                        <div className="text-[11px] text-emerald-300/80 font-mono-tabular">
                          {t('lobbyPotTimer', { pot: formatCredits(tableStake * 2) })}
                        </div>
                      ) : (
                        <div className="text-[11px] text-[var(--color-text-dim)]">
                          {t('lobbyNoCoinDeduction')}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[var(--color-border-subtle)]">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-secondary)]">
                        <span className="font-semibold text-[var(--color-text)]">
                          {table.mode === 'short'
                            ? t('backgammonShort')
                            : t('backgammonLong')}
                        </span>
                        <span aria-hidden="true" className="text-[var(--color-text-dim)]">
                          ·
                        </span>
                        <span className="tabular-nums">
                          {getFormatLabel(table.targetScore)}
                        </span>
                        {table.targetScore > 1 && (
                          <>
                            <span aria-hidden="true" className="text-[var(--color-text-dim)]">
                              ·
                            </span>
                            <span className="text-[var(--color-text-muted)]">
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
                            : 'bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:bg-[var(--color-surface-active)] disabled:text-[var(--color-text-dim)] text-[var(--color-accent-text)]'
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
                              ? `Пополнить (нужно ${formatCredits(tableStake)})`
                              : t('lobbyNeedCoins', { stake: formatCredits(tableStake) })
                            : tableStake > 0
                            ? t('lobbyJoinFor', { stake: formatCredits(tableStake) })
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
          <div className="w-full max-w-md max-h-[92vh] overflow-y-auto overscroll-contain touch-pan-y theme-scrollbar rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)] p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-[var(--color-border-subtle)]">
              <div className="flex items-center gap-2.5">
                {setupTargetKind === 'ai' ? (
                  <Cpu className="w-5 h-5 text-[var(--color-accent)]" />
                ) : (
                  <Layers className="w-5 h-5 text-[var(--color-accent)]" />
                )}
                <h2
                  id="create-table-title"
                  className="font-display text-2xl font-bold text-[var(--color-text)]"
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
                className="p-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-secondary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 mt-4 p-1 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)]">
              <button
                type="button"
                onClick={() => setSetupTargetKind('online')}
                data-setup-kind="online"
                className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  setupTargetKind === 'online'
                    ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                }`}
              >
                <Globe className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                <span>{t('setupOnlineTab')}</span>
              </button>
              <button
                type="button"
                onClick={() => setSetupTargetKind('ai')}
                data-setup-kind="ai"
                className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  setupTargetKind === 'ai'
                    ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                }`}
              >
                <Cpu className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                <span>{t('setupAiTab')}</span>
              </button>
            </div>

            <form
              onSubmit={(e) => void handleConfirmSetup(e)}
              className="mt-4 space-y-4"
            >
              {/* Game Mode */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[var(--color-text-muted)] mb-1.5">
                  {t('setupGameMode')}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setNewMode('short')}
                    data-create-mode="short"
                    className={`px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      newMode === 'short'
                        ? 'bg-[var(--color-surface-active)] border-[var(--color-accent)] text-[var(--color-text)]'
                        : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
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
                        ? 'bg-[var(--color-surface-active)] border-[var(--color-accent)] text-[var(--color-text)]'
                        : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                    }`}
                  >
                    {t('backgammonLong')}
                  </button>
                </div>
              </div>

              {/* Match Format */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[var(--color-text-muted)] mb-1.5">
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
                          ? 'bg-[var(--color-surface-active)] border-[var(--color-accent)] text-[var(--color-text)]'
                          : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scoring Mode */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[var(--color-text-muted)] mb-1.5">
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
                        ? 'opacity-45 bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-dim)] cursor-not-allowed'
                        : newScoring === 'wins'
                        ? 'bg-[var(--color-surface-active)] border-[var(--color-accent)] text-[var(--color-text)] cursor-pointer'
                        : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer'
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
                        ? 'opacity-45 bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-dim)] cursor-not-allowed'
                        : newScoring === 'points'
                        ? 'bg-[var(--color-surface-active)] border-[var(--color-accent)] text-[var(--color-text)] cursor-pointer'
                        : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer'
                    }`}
                  >
                    {t('setupScoringPointsFull')}
                  </button>
                </div>
              </div>

              {/* AI Difficulty */}
              {setupTargetKind === 'ai' && (
                <div>
                  <div className="text-xs font-semibold tracking-wider text-[var(--color-text-muted)] mb-1.5">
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
                            ? 'bg-[var(--color-surface-active)] border-[var(--color-accent)] text-[var(--color-text)]'
                            : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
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
                    <span className="text-xs font-semibold tracking-wider text-[var(--color-text-muted)]">
                      {t('setupStakeTitle')}
                    </span>
                    <span className="text-xs font-mono-tabular text-emerald-300">
                      {t('setupAvailableCoins', {
                        balance: formatCredits(wallet.balance),
                      })}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {STAKE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setNewStake(preset)}
                        data-create-stake={preset}
                        className={`px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          normalizedStake === preset
                            ? 'bg-emerald-950/60 border-emerald-400/70 text-emerald-100'
                            : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                        }`}
                      >
                        {formatCredits(preset)}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label
                      htmlFor="stake-custom-input"
                      className="block text-[11px] font-medium text-[var(--color-text-dim)] mb-1"
                    >
                      {t('setupStakeCustom')}
                    </label>
                    <input
                      id="stake-custom-input"
                      type="number"
                      min={MIN_TABLE_STAKE}
                      max={1000000}
                      step={1}
                      value={newStake === 0 ? '' : newStake}
                      placeholder={String(MIN_TABLE_STAKE)}
                      onChange={(e) =>
                        setNewStake(
                          e.target.value === ''
                            ? 0
                            : normalizeStake(Number(e.target.value))
                        )
                      }
                      data-testid="stake-custom-input"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] font-mono-tabular text-sm text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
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
                        className="text-xs font-semibold text-rose-300"
                        data-testid="stake-balance-error"
                      >
                        {t('setupInsufficientCoins', {
                          balance: formatCredits(wallet.balance),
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
                      className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 space-y-1 text-xs"
                      data-testid="stake-preview-box"
                    >
                      <div className="flex items-center justify-between text-[var(--color-text-secondary)]">
                        <span>{t('setupPotX2')}</span>
                        <span className="font-mono-tabular font-bold text-[var(--color-text)]">
                          {formatCredits(stakeSettlementPreview.pot)}
                        </span>
                      </div>
                      {PLATFORM_FEE_ENABLED && (
                        <div className="flex items-center justify-between text-[var(--color-text-muted)]">
                          <span>
                            {t('setupPlatformFee', { percent: activeRakePercent })}
                          </span>
                          <span className="font-mono-tabular">
                            {formatCredits(stakeSettlementPreview.rake)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-emerald-300 font-semibold">
                        <span>{t('setupWinnerPayout')}</span>
                        <span className="font-mono-tabular">
                          {formatCredits(stakeSettlementPreview.winAmount)}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-[var(--color-border-subtle)] text-[11px] text-[var(--color-text-dim)]">
                        {t('setupTimerRule')}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Color Choice */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[var(--color-text-muted)] mb-1.5">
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
                          ? 'bg-[var(--color-surface-active)] border-[var(--color-accent)] text-[var(--color-text)]'
                          : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--color-border-subtle)] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setSetupTargetKind(null)}
                  className="px-4 py-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs sm:text-sm font-semibold text-[var(--color-text-secondary)] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy || insufficientCreateBalance || Boolean(stakeValidationError)}
                  data-testid="confirm-create-table-btn"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm font-bold text-[var(--color-accent-text)] transition-colors whitespace-nowrap cursor-pointer"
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
                              stake: formatCredits(normalizedStake),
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
