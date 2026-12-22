import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Banknote,
  BookOpen,
  ChevronDown,
  Cpu,
  Dices,
  Gift,
  Globe,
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
  MIN_TABLE_STAKE,
  STAKE_PRESETS,
  clampStakeSliderIndex,
  getMaxAffordableStakeIndex,
  normalizeStake,
  validateTableStake,
} from '../services/walletLogic';
import { resolveScoringModeForTarget } from '../services/matchService';
import {
  formatCreditsAmount,
  formatStakeStepLabel,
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
    defaultConfig.targetScore === 5 ? 5 : 1
  );
  const [newDifficulty, setNewDifficulty] = useState<AIDifficulty>(
    defaultConfig.aiDifficulty
  );
  const [stakeIndex, setStakeIndex] = useState<number>(0);

  const targetOptions: { value: TargetScore; label: string }[] = [
    { value: 1, label: t('lobbyFormat1Game') },
    { value: 5, label: t('lobbyFormatToN', { n: 5 }) },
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

  const isBanned = profile.isBanned === true;

  const maxAffordableStakeIndex = useMemo(
    () => getMaxAffordableStakeIndex(wallet.balance),
    [wallet.balance]
  );
  const effectiveStakeIndex = clampStakeSliderIndex(stakeIndex, wallet.balance);
  const selectedStake = STAKE_PRESETS[effectiveStakeIndex];
  const stakeValidationError =
    setupTargetKind === 'online' ? validateTableStake(selectedStake) : null;
  const insufficientCreateBalance =
    setupTargetKind === 'online' &&
    (maxAffordableStakeIndex < 0 || selectedStake > wallet.balance);
  const sliderFillPct =
    STAKE_PRESETS.length > 1
      ? (effectiveStakeIndex / (STAKE_PRESETS.length - 1)) * 100
      : 0;
  const sliderMaxAffordablePct =
    maxAffordableStakeIndex >= 0 && STAKE_PRESETS.length > 1
      ? (maxAffordableStakeIndex / (STAKE_PRESETS.length - 1)) * 100
      : 0;

  const openSetupModal = (kind: 'online' | 'ai') => {
    setNewMode(defaultConfig.mode);
    setNewTarget(defaultConfig.targetScore === 5 ? 5 : 1);
    setNewDifficulty(defaultConfig.aiDifficulty);
    setStakeIndex(0);
    setSetupTargetKind(kind);
  };

  const handleConfirmSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedScoring = resolveScoringModeForTarget(newTarget);
    if (setupTargetKind === 'ai') {
      setSetupTargetKind(null);
      onStartBotMatch({
        mode: newMode,
        targetScore: newTarget,
        scoringMode: resolvedScoring,
        colorChoice: 'auto',
        aiDifficulty: newDifficulty,
      });
      return;
    }

    if (
      insufficientCreateBalance ||
      stakeValidationError ||
      selectedStake < MIN_TABLE_STAKE
    ) {
      return;
    }

    await onCreateTable({
      mode: newMode,
      targetScore: newTarget,
      scoringMode: resolvedScoring,
      colorChoice: 'auto',
      stake: selectedStake,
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
        <header className="shrink-0 touch-none flex items-center justify-between gap-2 sm:gap-4 rounded-2xl emerald-panel px-2.5 py-1.5 sm:px-5 sm:py-3">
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
              className="inline-flex items-center justify-center gap-1.5 h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl border border-emerald-400/35 bg-emerald-950/35 hover:bg-emerald-900/40 text-[11px] sm:text-sm font-bold text-emerald-200 leading-none transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Banknote className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span className="font-mono-tabular leading-none" data-testid="lobby-wallet-balance">
                {formatCreditsAmount(wallet.balance)}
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
        <section className="rounded-2xl emerald-panel p-3 sm:p-5 gap-2.5 sm:gap-3.5 flex-1 min-h-0 flex flex-col overflow-hidden">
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
                className="inline-flex items-center justify-center gap-1.5 h-9 sm:h-10 px-2.5 sm:px-4 rounded-full border border-[var(--color-border-strong)] bg-white/[0.04] hover:bg-emerald-900/35 disabled:opacity-50 text-xs sm:text-sm font-semibold text-[var(--color-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Cpu className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
                <span className="truncate">{t('lobbyPlayBot')}</span>
              </button>

              <button
                type="button"
                disabled={busy || isBanned}
                onClick={() => openSetupModal('online')}
                data-testid="open-create-table-btn"
                className="gold-cta-btn inline-flex items-center justify-center gap-1.5 h-9 sm:h-10 px-3 sm:px-5 rounded-full disabled:opacity-50 text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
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
                  className="gold-cta-btn inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:px-6 sm:py-2.5 rounded-full disabled:opacity-50 text-xs sm:text-sm font-bold transition-all whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t('lobbyCreateTable')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openSetupModal('ai')}
                  data-testid="empty-play-bot-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:px-5 sm:py-2.5 rounded-full border border-[var(--color-border-strong)] bg-white/[0.04] hover:bg-emerald-900/35 text-xs sm:text-sm font-semibold text-[var(--color-text)] transition-colors whitespace-nowrap cursor-pointer"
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
                    className="rounded-2xl border border-[var(--color-border)] bg-white/[0.03] p-4 flex flex-col justify-between gap-3.5 hover:border-[var(--color-border-strong)] hover:bg-emerald-950/35 transition-colors"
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

                    {/* Stake & Pot Highlight Row (minimal hairline, single Banknote icon) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--color-border-subtle)] text-xs">
                      <div
                        className="inline-flex items-center gap-1.5 font-semibold"
                        data-testid="table-stake-badge"
                        title="Ставки в комнатах списываются только в зелёных купюрах (credits)"
                      >
                        <Banknote
                          className={`w-4 h-4 shrink-0 ${
                            tableStake > 0 ? 'text-emerald-400' : 'text-[var(--color-text-dim)]'
                          }`}
                          aria-hidden="true"
                        />
                        <span
                          className={
                            tableStake > 0
                              ? 'text-emerald-200 font-mono-tabular'
                              : 'text-[var(--color-text-muted)]'
                          }
                        >
                          {tableStake > 0
                            ? t('lobbyStakeValue', { stake: formatCreditsAmount(tableStake) })
                            : t('lobbyFreeTable')}
                        </span>
                      </div>
                      {tableStake > 0 ? (
                        <div className="inline-flex items-center gap-1 text-[11px] text-[var(--color-accent)] font-mono-tabular">
                          <span>{t('lobbyPotTimer', { pot: formatCreditsAmount(tableStake * 2) })}</span>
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
                        className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                          insufficientJoinBalance && onOpenBalanceModal
                            ? 'border border-amber-400/50 bg-amber-950/50 text-amber-100 hover:bg-amber-900/60'
                            : 'gold-cta-btn disabled:opacity-45 disabled:shadow-none'
                        }`}
                      >
                        {insufficientJoinBalance && onOpenBalanceModal ? (
                          <LifeBuoy className="w-3.5 h-3.5 text-amber-300" />
                        ) : tableStake > 0 ? (
                          <Banknote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Globe className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isOwnTable
                            ? t('lobbyYourTable')
                            : insufficientJoinBalance
                            ? onOpenBalanceModal
                              ? `Пополнить (${formatCreditsAmount(tableStake)})`
                              : t('lobbyNeedCoins', { stake: formatCreditsAmount(tableStake) })
                            : tableStake > 0
                            ? t('lobbyJoinFor', { stake: formatCreditsAmount(tableStake) })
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

      {/* Frameless Emerald-Gold Match Setup Modal */}
      {setupTargetKind !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-table-title"
          data-testid="create-table-modal"
          onClick={() => setSetupTargetKind(null)}
        >
          <div
            className="emerald-modal-frameless relative w-full max-w-[540px] max-h-[92vh] overflow-y-auto overscroll-contain touch-pan-y theme-scrollbar rounded-3xl text-[var(--color-text)] px-5 py-6 sm:px-8 sm:py-7"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header: Gold Dice Icon + Bold Uppercase Gold Title + Minimal Close */}
            <div className="flex items-center justify-between gap-3 pb-5 border-b border-white/[0.07]">
              <div className="flex items-center gap-3 min-w-0">
                {setupTargetKind === 'ai' ? (
                  <Cpu
                    className="w-6 h-6 sm:w-7 sm:h-7 text-[var(--color-accent-bright)] shrink-0 drop-shadow-[0_0_12px_rgba(240,207,125,0.45)]"
                    aria-hidden="true"
                  />
                ) : (
                  <Dices
                    className="w-6 h-6 sm:w-7 sm:h-7 text-[var(--color-accent-bright)] shrink-0 drop-shadow-[0_0_12px_rgba(240,207,125,0.45)]"
                    aria-hidden="true"
                  />
                )}
                <h2
                  id="create-table-title"
                  className="gold-title-text font-display text-2xl sm:text-[30px] font-bold uppercase tracking-[0.06em] leading-none truncate"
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
                className="p-2 rounded-full text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleConfirmSetup(e)}
              className="mt-6 space-y-7"
            >
              {/* Single-row Game Mode (left) & Match Format (right) — no inner boxes */}
              <div className="flex items-end justify-between gap-3 sm:gap-5">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-text-muted)] mb-2.5">
                    {t('setupGameMode')}
                  </div>
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setNewMode('short')}
                      data-create-mode="short"
                      className={`px-2.5 sm:px-3.5 py-2 rounded-full text-[11px] sm:text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                        newMode === 'short'
                          ? 'emerald-pill-active'
                          : 'emerald-pill-idle'
                      }`}
                    >
                      <span className="sm:hidden">{t('lobbyFilterShort')}</span>
                      <span className="hidden sm:inline">{t('backgammonShort')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewMode('long')}
                      data-create-mode="long"
                      className={`px-2.5 sm:px-3.5 py-2 rounded-full text-[11px] sm:text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                        newMode === 'long'
                          ? 'emerald-pill-active'
                          : 'emerald-pill-idle'
                      }`}
                    >
                      <span className="sm:hidden">{t('lobbyFilterLong')}</span>
                      <span className="hidden sm:inline">{t('backgammonLong')}</span>
                    </button>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-text-muted)] mb-2.5">
                    {t('setupMatchFormat')}
                  </div>
                  <div className="flex items-center justify-end gap-1.5 sm:gap-2">
                    {targetOptions.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setNewTarget(opt.value)}
                        data-create-target={opt.value}
                        className={`px-2.5 sm:px-3.5 py-2 rounded-full text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                          newTarget === opt.value
                            ? 'gold-pill-active'
                            : 'emerald-pill-idle'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* AI Difficulty (shown only when launched via Play vs Bot button) */}
              {setupTargetKind === 'ai' && (
                <div className="pt-5 border-t border-white/[0.06]">
                  <div className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-text-muted)] mb-2.5">
                    {t('setupAiDifficulty')}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {aiDifficultyOptions.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setNewDifficulty(opt.value)}
                        data-ai-difficulty={opt.value}
                        className={`px-3 py-2.5 rounded-full text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                          newDifficulty === opt.value
                            ? 'emerald-pill-active'
                            : 'emerald-pill-idle'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Frameless Stake Selector (Online Table only) */}
              {setupTargetKind === 'online' && (
                <div className="pt-5 border-t border-white/[0.06] space-y-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-text-muted)]">
                      {t('setupStakeTitle')}
                    </span>
                    <span
                      className="inline-flex items-center gap-1.5 text-xs font-mono-tabular text-[var(--color-text-secondary)]"
                      data-testid="stake-available-balance"
                    >
                      <span>
                        {t('setupAvailableCoins', {
                          balance: formatCreditsAmount(wallet.balance),
                        })}
                      </span>
                      <Banknote
                        className="w-4 h-4 text-emerald-400 shrink-0"
                        aria-hidden="true"
                      />
                    </span>
                  </div>

                  {/* Center hero stake amount + single Banknote icon */}
                  <div className="flex items-center justify-center gap-2.5 py-1">
                    <span
                      className="inline-flex items-center gap-2.5 font-mono-tabular text-4xl sm:text-[42px] font-extrabold leading-none tracking-tight"
                      data-testid="stake-selected-value"
                    >
                      <span className="gold-title-text">
                        {formatCreditsAmount(selectedStake)}
                      </span>
                      <Banknote
                        className="w-7 h-7 sm:w-8 sm:h-8 text-[var(--color-accent-bright)] shrink-0 drop-shadow-[0_0_12px_rgba(240,207,125,0.35)]"
                        aria-hidden="true"
                      />
                    </span>
                  </div>

                  {/* Custom Gradient Range Slider with 10 discrete step ticks & labels */}
                  <div className="px-2.5 pt-1">
                    <div className="relative flex items-center h-7">
                      {/* Base dark track */}
                      <div className="w-full h-[5px] rounded-full bg-white/[0.1] overflow-hidden">
                        {/* Affordable zone subtle emerald tint */}
                        <div
                          className="h-full bg-emerald-500/25"
                          style={{ width: `${sliderMaxAffordablePct}%` }}
                        />
                      </div>
                      {/* Active filled emerald → gold gradient track */}
                      <div
                        className="absolute left-0 h-[5px] rounded-full pointer-events-none"
                        style={{
                          width: `${sliderFillPct}%`,
                          background:
                            'linear-gradient(90deg, #1f6f54 0%, #3ca67f 48%, #f0cf7d 100%)',
                          boxShadow: '0 0 12px rgba(216, 178, 94, 0.28)',
                        }}
                      />
                      {/* Discrete step dots along the track */}
                      {STAKE_PRESETS.map((stepVal, idx) => {
                        const pct = (idx / (STAKE_PRESETS.length - 1)) * 100;
                        const isAffordable = idx <= maxAffordableStakeIndex;
                        const isReached = idx <= effectiveStakeIndex;
                        return (
                          <span
                            key={stepVal}
                            aria-hidden="true"
                            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-[7px] h-[7px] rounded-full pointer-events-none transition-colors ${
                              isReached
                                ? 'bg-[#f5dc93]'
                                : isAffordable
                                ? 'bg-emerald-300/45'
                                : 'bg-white/15'
                            }`}
                            style={{ left: `${pct}%` }}
                          />
                        );
                      })}
                      {/* Native accessible range input overlay */}
                      <input
                        type="range"
                        min={0}
                        max={STAKE_PRESETS.length - 1}
                        step={1}
                        value={effectiveStakeIndex}
                        disabled={maxAffordableStakeIndex < 0}
                        onChange={(e) => {
                          const next = clampStakeSliderIndex(
                            Number(e.target.value),
                            wallet.balance
                          );
                          setStakeIndex(next);
                        }}
                        aria-label={t('setupStakeTitle')}
                        data-testid="stake-range-slider"
                        className="absolute -inset-x-2.5 inset-y-0 w-[calc(100%+20px)] h-full opacity-0 cursor-pointer disabled:cursor-not-allowed z-10"
                      />
                      {/* Custom round gold thumb with soft ring */}
                      <div
                        className="stake-slider-thumb absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[22px] h-[22px] rounded-full pointer-events-none transition-[left] duration-75"
                        style={{ left: `${sliderFillPct}%` }}
                        aria-hidden="true"
                      />
                    </div>

                    {/* Step labels beneath ticks */}
                    <div className="relative h-4 mt-2 select-none">
                      {STAKE_PRESETS.map((stepVal, idx) => {
                        const pct = (idx / (STAKE_PRESETS.length - 1)) * 100;
                        const isSelected = idx === effectiveStakeIndex;
                        const isAffordable = idx <= maxAffordableStakeIndex;
                        return (
                          <span
                            key={stepVal}
                            style={{ left: `${pct}%` }}
                            className={`absolute top-0 -translate-x-1/2 font-mono-tabular text-[9px] sm:text-[10.5px] leading-none whitespace-nowrap transition-colors ${
                              isSelected
                                ? 'text-[var(--color-accent-bright)] font-bold'
                                : isAffordable
                                ? 'text-[var(--color-text-muted)]'
                                : 'text-[var(--color-text-dim)]/55'
                            }`}
                          >
                            {formatStakeStepLabel(stepVal)}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {stakeValidationError && (
                    <p
                      className="text-xs font-semibold text-amber-300 text-center"
                      data-testid="stake-min-error"
                    >
                      {stakeValidationError}
                    </p>
                  )}

                  {insufficientCreateBalance && (
                    <div className="flex flex-col items-center gap-2.5 pt-1 text-center">
                      <p
                        className="text-xs font-semibold text-rose-300"
                        data-testid="stake-balance-error"
                      >
                        {t('setupInsufficientCoins', {
                          balance: formatCreditsAmount(wallet.balance),
                        })}
                      </p>
                      {onOpenBalanceModal && (
                        <button
                          type="button"
                          onClick={() => {
                            setSetupTargetKind(null);
                            onOpenBalanceModal(selectedStake);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-900/35 px-4 py-1.5 text-xs font-bold text-amber-100 hover:bg-amber-900/60 transition-colors cursor-pointer"
                        >
                          <LifeBuoy className="h-3.5 w-3.5 text-amber-300" />
                          <span>Пополнить / Спасательный круг</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Footer: Plain unbordered Cancel left + Large gold pill CTA right */}
              <div className="pt-5 border-t border-white/[0.06] flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => setSetupTargetKind(null)}
                  className="px-2 py-2.5 text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy || insufficientCreateBalance || Boolean(stakeValidationError)}
                  data-testid="confirm-create-table-btn"
                  className="gold-cta-btn inline-flex items-center justify-center gap-2 px-6 sm:px-7 py-3 rounded-full disabled:opacity-45 disabled:shadow-none disabled:cursor-not-allowed text-sm sm:text-[15px] font-bold transition-all whitespace-nowrap cursor-pointer"
                >
                  {setupTargetKind === 'ai' ? (
                    <>
                      <Cpu className="w-4 h-4 shrink-0" />
                      <span>{t('setupStartGame')}</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4 stroke-[2.5] shrink-0" />
                      <span>
                        {t('setupCreateFor', {
                          stake: formatCreditsAmount(selectedStake),
                        })}
                      </span>
                      <Banknote className="w-4 h-4 shrink-0" aria-hidden="true" />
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
