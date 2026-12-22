import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Ban,
  Banknote,
  CheckCircle2,
  Coins,
  Eye,
  Layers,
  Loader2,
  Palette,
  Percent,
  Plus,
  RotateCcw,
  Search,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  CoinToCreditPackage,
  CoinToCreditPackageBadge,
  DEFAULT_AD_REWARD_COOLDOWN_SEC,
  DEFAULT_AD_REWARD_CREDITS,
  DEFAULT_AD_REWARD_DAILY_LIMIT,
  MAX_COIN_TO_CREDIT_PACKAGES,
  cloneDefaultPackages,
  sanitizeCoinToCreditPackages,
} from '../game/economyPackages';
import {
  AdminAuditAction,
  AdminAuditLogEntry,
  AdminUserRecord,
  AppLanguage,
  BoardThemeConfig,
  DepositRequestDoc,
  EconomyConfigDoc,
  PayoutRequestDoc,
  PlatformLedgerEntry,
  ShopCurrency,
  WalletDoc,
  WalletTransactionDoc,
} from '../game/types';
import {
  AdminPlayerSortField,
  computePlatformKpis,
  extractAnyTimestampMs,
  filterAndSortAdminPlayers,
  isAdminRoomStale,
  sanitizeEconomyConfig,
} from '../services/adminLogic';
import {
  adminAdjustPlayerBalance,
  adminCleanupStaleRooms,
  adminForceCloseRoom,
  adminSetPlayerBan,
  fetchPlayerTransactionsAdmin,
  saveEconomyConfig,
  subscribeToAdminAuditLog,
  subscribeToAllRoomsAdmin,
  subscribeToAllUsersAdmin,
  subscribeToAllWalletsAdmin,
  subscribeToPlatformLedger,
} from '../services/adminService';
import {
  adminProcessDepositRequest,
  adminProcessPayoutRequest,
  subscribeToAllDepositsAdmin,
  subscribeToAllPayoutsAdmin,
} from '../services/cashierService';
import { FirestoreRoomDoc } from '../services/onlineRoomService';
import {
  ActiveSkinAssets,
  SkinCatalogItem,
  formatCredits,
  formatShopCoins,
  getShopCoinsBalance,
} from '../game/skinShop';
import { calculateMatchSettlement, formatCoins } from '../services/walletLogic';
import { useI18n } from '../i18n/I18nContext';
import { TranslationKey } from '../i18n/translations';
import { AdminGameSettingsPanel } from './AdminGameSettingsPanel';
import { AdminShopManager } from './AdminShopManager';
import { AvatarDisplay } from './AvatarDisplay';
import { BoardDesignCustomizer } from './BoardDesignCustomizer';
import { LanguageSwitcher } from './LanguageSwitcher';
import { SpectatorBoardView } from './SpectatorBoardView';

interface AdminDashboardProps {
  currentUid: string;
  currentEmail?: string | null;
  economyConfig: EconomyConfigDoc;
  boardTheme: BoardThemeConfig;
  boardThemeProfiles?: import('../game/types').BoardThemeProfiles;
  skinAssets?: ActiveSkinAssets;
  shopCatalog: readonly SkinCatalogItem[];
  shopCloudDocsCount: number;
  shopCloudError: string | null;
  isFirebase: boolean;
  onLanguageChange?: (lang: AppLanguage) => void;
  onEconomyConfigUpdated?: (config: EconomyConfigDoc) => void;
  onBoardThemeUpdated?: (theme: BoardThemeConfig) => void;
  onBoardThemeProfilesUpdated?: (profiles: import('../game/types').BoardThemeProfiles) => void;
  onShopCatalogUpdated: (items: SkinCatalogItem[]) => void;
  onBackToLobby: () => void;
}

type AdminTab =
  | 'ledger'
  | 'cashier'
  | 'players'
  | 'tables'
  | 'game'
  | 'design'
  | 'shop'
  | 'economy'
  | 'audit';

function getAuditActionMeta(
  action: AdminAuditAction,
  t: (key: TranslationKey) => string
): {
  label: string;
  className: string;
} {
  switch (action) {
    case 'force_dice':
      return {
        label: t('adminAuditForceDice'),
        className: 'bg-[var(--color-accent-soft)] text-[var(--color-accent)] border-[var(--color-accent-border)]',
      };
    case 'balance_adjust':
      return {
        label: t('adminAuditBalance'),
        className: 'bg-[#142318] text-[#86efac] border-[#2d4e34]',
      };
    case 'player_ban':
      return {
        label: t('adminAuditBan'),
        className: 'bg-[#2a1514] text-[#fca5a5] border-[#5a2c29]',
      };
    case 'player_unban':
      return {
        label: t('adminAuditUnban'),
        className: 'bg-[#142318] text-[#86efac] border-[#2d4e34]',
      };
    case 'room_force_close':
      return {
        label: t('adminAuditCloseRoom'),
        className: 'bg-[#291e10] text-[#fbbf24] border-[#573f1e]',
      };
    case 'economy_update':
      return {
        label: t('adminAuditEconomy'),
        className: 'bg-[#141f2e] text-[#93c5fd] border-[#2b4464]',
      };
    case 'board_theme_update':
      return {
        label: t('adminAuditDesign'),
        className: 'bg-[#24182a] text-[#d8b4fe] border-[#523266]',
      };
    case 'shop_item_update':
      return {
        label: t('adminAuditShop'),
        className: 'bg-[#291e10] text-amber-300 border-amber-500/45',
      };
    case 'payout_approve':
      return {
        label: t('adminAuditPayoutApprove'),
        className: 'bg-[#141f2e] text-[#93c5fd] border-[#2b4464]',
      };
    case 'payout_paid':
      return {
        label: t('adminAuditPayoutPaid'),
        className: 'bg-[#142318] text-[#86efac] border-[#2d4e34]',
      };
    case 'payout_reject':
      return {
        label: t('adminAuditPayoutReject'),
        className: 'bg-[#2a1514] text-[#fca5a5] border-[#5a2c29]',
      };
    case 'deposit_confirm':
      return {
        label: t('adminAuditDepositConfirm'),
        className: 'bg-[#142318] text-[#86efac] border-[#2d4e34]',
      };
    case 'deposit_reject':
      return {
        label: t('adminAuditDepositReject'),
        className: 'bg-[#2a1514] text-[#fca5a5] border-[#5a2c29]',
      };
  }
}

function formatDateTime(
  ms: number | null | undefined,
  intlLocale = 'ru-RU'
): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Date(ms).toLocaleString(intlLocale, {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

function getRoomStatusLabel(status: FirestoreRoomDoc['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'waiting':
      return { label: 'Ожидание', className: 'text-[var(--color-accent)]' };
    case 'playing':
      return { label: 'Идёт матч', className: 'text-[#4ade80]' };
    case 'round_over':
      return { label: 'Пауза раунда', className: 'text-[#60a5fa]' };
    case 'match_over':
      return { label: 'Завершён', className: 'text-[var(--color-text-muted)]' };
    case 'abandoned':
      return { label: 'Закрыт', className: 'text-[#f87171]' };
    case 'cancelled':
      return { label: 'Отменён админом', className: 'text-[#f87171]' };
  }
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUid,
  currentEmail,
  economyConfig,
  boardTheme,
  boardThemeProfiles,
  skinAssets,
  shopCatalog,
  shopCloudDocsCount,
  shopCloudError,
  isFirebase,
  onLanguageChange,
  onEconomyConfigUpdated,
  onBoardThemeUpdated,
  onBoardThemeProfilesUpdated,
  onShopCatalogUpdated,
  onBackToLobby,
}) => {
  const { t, intlLocale } = useI18n();
  const [activeTab, setActiveTab] = useState<AdminTab>('ledger');

  const [ledger, setLedger] = useState<PlatformLedgerEntry[]>([]);
  const [auditLog, setAuditLog] = useState<AdminAuditLogEntry[]>([]);
  const [auditActionFilter, setAuditActionFilter] = useState<'all' | AdminAuditAction>('all');
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [wallets, setWallets] = useState<WalletDoc[]>([]);
  const [rooms, setRooms] = useState<FirestoreRoomDoc[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequestDoc[]>([]);
  const [deposits, setDeposits] = useState<DepositRequestDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  // Cashier Admin Review state
  const [cashierSubTab, setCashierSubTab] = useState<'payouts' | 'deposits'>('payouts');
  const [cashierStatusFilter, setCashierStatusFilter] = useState<'pending' | 'all'>('pending');
  const [cashierAdminNote, setCashierAdminNote] = useState('');
  const [cashierBusyId, setCashierBusyId] = useState<string | null>(null);
  const [cashierError, setCashierError] = useState<string | null>(null);
  const [cashierNotice, setCashierNotice] = useState<string | null>(null);

  // Ledger filters
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerMode, setLedgerMode] = useState<'all' | 'short' | 'long'>('all');

  // Player filters
  const [playerSearch, setPlayerSearch] = useState('');
  const [playerSort, setPlayerSort] = useState<AdminPlayerSortField>('balance');

  // Table filters, spectator & close state
  const [tableScope, setTableScope] = useState<'active' | 'stale' | 'all'>('active');
  const [closingRoomCode, setClosingRoomCode] = useState<string | null>(null);
  const [cleaningStale, setCleaningStale] = useState(false);
  const [spectatingRoomCode, setSpectatingRoomCode] = useState<string | null>(null);
  const [tableNotice, setTableNotice] = useState<string | null>(null);
  const [tableError, setTableError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Player detail drawer/modal
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [playerModalTab, setPlayerModalTab] = useState<'finance' | 'matches'>('finance');
  const [playerTxs, setPlayerTxs] = useState<WalletTransactionDoc[]>([]);
  const [playerTxsLoading, setPlayerTxsLoading] = useState(false);
  const [playerTxsError, setPlayerTxsError] = useState<string | null>(null);

  // Balance adjustment form
  const [adjustCurrency, setAdjustCurrency] = useState<ShopCurrency>('credits');
  const [adjustDirection, setAdjustDirection] = useState<'credit' | 'debit'>('credit');
  const [adjustAmount, setAdjustAmount] = useState<string>('100');
  const [adjustComment, setAdjustComment] = useState<string>('');
  const [adjustBusy, setAdjustBusy] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustNotice, setAdjustNotice] = useState<string | null>(null);

  // Ban form
  const [banReason, setBanReason] = useState<string>('');
  const [banBusy, setBanBusy] = useState(false);
  const [banError, setBanError] = useState<string | null>(null);

  // Economy settings form
  const [econRake, setEconRake] = useState<string>(String(economyConfig.rakePercent));
  const [econInitBal, setEconInitBal] = useState<string>(String(economyConfig.initialBalance));
  const [econThreshold, setEconThreshold] = useState<string>(
    String(economyConfig.faucetThreshold)
  );
  const [econFaucetAmount, setEconFaucetAmount] = useState<string>(
    String(economyConfig.faucetAmount)
  );
  const [econPackages, setEconPackages] = useState<CoinToCreditPackage[]>(() =>
    sanitizeCoinToCreditPackages(economyConfig.coinToCreditPackages)
  );
  const [econAdReward, setEconAdReward] = useState<string>(
    String(economyConfig.adRewardCredits ?? DEFAULT_AD_REWARD_CREDITS)
  );
  const [econAdCooldownSec, setEconAdCooldownSec] = useState<string>(
    String(economyConfig.adRewardCooldownSec ?? DEFAULT_AD_REWARD_COOLDOWN_SEC)
  );
  const [econAdDailyLimit, setEconAdDailyLimit] = useState<string>(
    String(economyConfig.adRewardDailyLimit ?? DEFAULT_AD_REWARD_DAILY_LIMIT)
  );
  const [econBusy, setEconBusy] = useState(false);
  const [econError, setEconError] = useState<string | null>(null);
  const [econNotice, setEconNotice] = useState<string | null>(null);

  useEffect(() => {
    setEconRake(String(economyConfig.rakePercent));
    setEconInitBal(String(economyConfig.initialBalance));
    setEconThreshold(String(economyConfig.faucetThreshold));
    setEconFaucetAmount(String(economyConfig.faucetAmount));
    setEconPackages(sanitizeCoinToCreditPackages(economyConfig.coinToCreditPackages));
    setEconAdReward(String(economyConfig.adRewardCredits ?? DEFAULT_AD_REWARD_CREDITS));
    setEconAdCooldownSec(
      String(economyConfig.adRewardCooldownSec ?? DEFAULT_AD_REWARD_COOLDOWN_SEC)
    );
    setEconAdDailyLimit(
      String(economyConfig.adRewardDailyLimit ?? DEFAULT_AD_REWARD_DAILY_LIMIT)
    );
  }, [economyConfig]);

  useEffect(() => {
    setLoading(true);
    setFeedError(null);
    let settledFeeds = 0;
    const markFeedReady = () => {
      settledFeeds += 1;
      if (settledFeeds >= 4) {
        setLoading(false);
      }
    };
    const handleErr = (err: Error) => {
      setFeedError(err.message || 'Ошибка загрузки административных данных.');
      setLoading(false);
    };

    const unsubLedger = subscribeToPlatformLedger((rows) => {
      setLedger(rows);
      markFeedReady();
    }, handleErr);
    const unsubUsers = subscribeToAllUsersAdmin((rows) => {
      setUsers(rows);
      markFeedReady();
    }, handleErr);
    const unsubWallets = subscribeToAllWalletsAdmin((rows) => {
      setWallets(rows);
      markFeedReady();
    }, handleErr);
    const unsubRooms = subscribeToAllRoomsAdmin((rows) => {
      setRooms(rows);
      markFeedReady();
    }, handleErr);
    const unsubAudit = subscribeToAdminAuditLog((rows) => {
      setAuditLog(rows);
    }, handleErr);
    const unsubPayouts = isFirebase
      ? subscribeToAllPayoutsAdmin((rows) => {
          setPayouts(rows);
        }, handleErr)
      : () => {};
    const unsubDeposits = isFirebase
      ? subscribeToAllDepositsAdmin((rows) => {
          setDeposits(rows);
        }, handleErr)
      : () => {};

    const fallback = window.setTimeout(() => setLoading(false), 1800);
    const staleTimer = window.setInterval(() => setNowMs(Date.now()), 30_000);

    return () => {
      window.clearTimeout(fallback);
      window.clearInterval(staleTimer);
      unsubLedger();
      unsubUsers();
      unsubWallets();
      unsubRooms();
      unsubAudit();
      unsubPayouts();
      unsubDeposits();
    };
  }, [isFirebase]);

  const walletMap = useMemo(() => {
    const map: Record<string, WalletDoc> = {};
    for (const w of wallets) {
      map[w.uid] = w;
    }
    return map;
  }, [wallets]);

  const kpis = useMemo(
    () =>
      computePlatformKpis({
        ledger,
        wallets,
        rooms,
        usersCount: users.length,
        nowMs,
      }),
    [ledger, nowMs, rooms, users.length, wallets]
  );

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return ledger.filter((entry) => {
      if (ledgerMode !== 'all' && entry.mode !== ledgerMode) return false;
      if (!q) return true;
      return (
        entry.roomCode.toLowerCase().includes(q) ||
        entry.winnerName.toLowerCase().includes(q) ||
        entry.hostName.toLowerCase().includes(q) ||
        entry.guestName.toLowerCase().includes(q) ||
        entry.winnerUid.toLowerCase().includes(q) ||
        entry.hostUid.toLowerCase().includes(q) ||
        entry.guestUid.toLowerCase().includes(q)
      );
    });
  }, [ledger, ledgerMode, ledgerSearch]);

  const filteredAuditLog = useMemo(() => {
    if (auditActionFilter === 'all') return auditLog;
    return auditLog.filter((item) => item.action === auditActionFilter);
  }, [auditActionFilter, auditLog]);

  const pendingPayoutsCount = useMemo(
    () => payouts.filter((p) => p.status === 'pending' || p.status === 'approved').length,
    [payouts]
  );
  const pendingDepositsCount = useMemo(
    () => deposits.filter((d) => d.status === 'pending').length,
    [deposits]
  );
  const totalPendingCashierCount = pendingPayoutsCount + pendingDepositsCount;

  const filteredPayouts = useMemo(() => {
    if (cashierStatusFilter === 'all') return payouts;
    return payouts.filter((p) => p.status === 'pending' || p.status === 'approved');
  }, [cashierStatusFilter, payouts]);

  const filteredDeposits = useMemo(() => {
    if (cashierStatusFilter === 'all') return deposits;
    return deposits.filter((d) => d.status === 'pending');
  }, [cashierStatusFilter, deposits]);

  const sortedPlayers = useMemo(
    () => filterAndSortAdminPlayers(users, walletMap, playerSearch, playerSort),
    [playerSearch, playerSort, users, walletMap]
  );

  const staleRooms = useMemo(
    () => rooms.filter((r) => isAdminRoomStale(r, nowMs)),
    [nowMs, rooms]
  );

  const visibleRooms = useMemo(() => {
    if (tableScope === 'active') {
      return rooms.filter(
        (r) =>
          (r.status === 'waiting' ||
            r.status === 'playing' ||
            r.status === 'round_over') &&
          !isAdminRoomStale(r, nowMs)
      );
    }
    if (tableScope === 'stale') {
      return staleRooms;
    }
    return rooms;
  }, [nowMs, rooms, staleRooms, tableScope]);

  const selectedPlayer = useMemo(
    () => (selectedUid ? users.find((u) => u.uid === selectedUid) ?? null : null),
    [selectedUid, users]
  );

  const selectedWallet = selectedPlayer ? walletMap[selectedPlayer.uid] : undefined;

  const selectedPlayerRooms = useMemo(() => {
    if (!selectedPlayer) return [];
    return rooms.filter(
      (r) => r.hostUid === selectedPlayer.uid || r.guestUid === selectedPlayer.uid
    );
  }, [rooms, selectedPlayer]);

  const openPlayerDetail = (uid: string) => {
    setSelectedUid(uid);
    setPlayerModalTab('finance');
    setAdjustError(null);
    setAdjustCurrency('credits');
    setAdjustNotice(null);
    setAdjustAmount('100');
    setAdjustComment('');
    setBanError(null);
    const target = users.find((u) => u.uid === uid);
    setBanReason(target?.bannedReason ?? '');
    setPlayerTxs([]);
    setPlayerTxsError(null);
    setPlayerTxsLoading(true);
    void fetchPlayerTransactionsAdmin(uid)
      .then((rows) => {
        setPlayerTxs(rows);
      })
      .catch((err) => {
        setPlayerTxsError(
          err instanceof Error ? err.message : 'Не удалось загрузить историю операций.'
        );
      })
      .finally(() => {
        setPlayerTxsLoading(false);
      });
  };

  const handleBalanceAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlayer) return;
    const rawAmount = Math.round(Number(adjustAmount));
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      setAdjustError('Введите сумму больше нуля.');
      return;
    }
    const delta = adjustDirection === 'credit' ? rawAmount : -rawAmount;

    setAdjustBusy(true);
    setAdjustError(null);
    setAdjustNotice(null);
    try {
      await adminAdjustPlayerBalance({
        targetUid: selectedPlayer.uid,
        delta,
        comment: adjustComment,
        currency: adjustCurrency,
      });
      const formattedDelta =
        adjustCurrency === 'coins'
          ? formatShopCoins(rawAmount)
          : formatCredits(rawAmount);
      const currencyLabel =
        adjustCurrency === 'coins' ? 'монеты (coins)' : 'купюры (credits)';
      setAdjustNotice(
        delta > 0
          ? `Начислено +${formattedDelta} (${currencyLabel}).`
          : `Списано -${formattedDelta} (${currencyLabel}).`
      );
      setAdjustComment('');
      const refreshedTxs = await fetchPlayerTransactionsAdmin(selectedPlayer.uid);
      setPlayerTxs(refreshedTxs);
    } catch (err) {
      setAdjustError(
        err instanceof Error ? err.message : 'Не удалось изменить баланс.'
      );
    } finally {
      setAdjustBusy(false);
    }
  };

  const handleToggleBan = async () => {
    if (!selectedPlayer) return;
    if (selectedPlayer.uid === currentUid) {
      setBanError('Нельзя заблокировать собственный аккаунт администратора.');
      return;
    }
    setBanBusy(true);
    setBanError(null);
    try {
      await adminSetPlayerBan({
        targetUid: selectedPlayer.uid,
        isBanned: !selectedPlayer.isBanned,
        reason: banReason,
      });
    } catch (err) {
      setBanError(
        err instanceof Error ? err.message : 'Не удалось обновить статус аккаунта.'
      );
    } finally {
      setBanBusy(false);
    }
  };

  const handleForceCloseRoom = async (roomCode: string) => {
    setClosingRoomCode(roomCode);
    setTableNotice(null);
    setTableError(null);
    try {
      const res = await adminForceCloseRoom(roomCode);
      setTableNotice(
        res.refundedStake
          ? `Стол ${roomCode} закрыт, замороженные ставки возвращены игрокам.`
          : `Стол ${roomCode} закрыт.`
      );
      window.setTimeout(() => setTableNotice(null), 5000);
    } catch (err) {
      setTableError(
        err instanceof Error ? err.message : 'Не удалось закрыть комнату.'
      );
    } finally {
      setClosingRoomCode(null);
    }
  };

  const handleCleanupStaleRooms = async () => {
    if (staleRooms.length === 0) return;
    setCleaningStale(true);
    setTableNotice(null);
    setTableError(null);
    try {
      const res = await adminCleanupStaleRooms(staleRooms.map((r) => r.roomCode));
      if (res.closed > 0) {
        setTableNotice(
          `Очищено зависших столов: ${res.closed}${
            res.refundedCount > 0
              ? ` (возврат ставок по ${res.refundedCount} столам)`
              : ''
          }.`
        );
        window.setTimeout(() => setTableNotice(null), 5000);
      }
      if (res.errors.length > 0) {
        setTableError(`Не удалось закрыть: ${res.errors.join('; ')}`);
      }
    } catch (err) {
      setTableError(
        err instanceof Error ? err.message : 'Ошибка очистки зависших столов.'
      );
    } finally {
      setCleaningStale(false);
    }
  };

  const persistEconomyConfig = async (): Promise<boolean> => {
    setEconBusy(true);
    setEconError(null);
    setEconNotice(null);
    try {
      const nextCfg = sanitizeEconomyConfig({
        rakePercent: Number(econRake),
        initialBalance: Number(econInitBal),
        faucetThreshold: Number(econThreshold),
        faucetAmount: Number(econFaucetAmount),
        coinToCreditPackages: econPackages,
        adRewardCredits: Number(econAdReward),
        adRewardCooldownSec: Number(econAdCooldownSec),
        adRewardDailyLimit: Number(econAdDailyLimit),
      });
      const saved = await saveEconomyConfig({
        config: nextCfg,
        adminUid: currentUid,
        isFirebase,
      });
      onEconomyConfigUpdated?.(saved);
      setEconNotice('Настройки экономики, пакеты обмена и реклама сохранены.');
      window.setTimeout(() => setEconNotice(null), 3500);
      return true;
    } catch (err) {
      setEconError(
        err instanceof Error ? err.message : 'Не удалось сохранить настройки экономики.'
      );
      return false;
    } finally {
      setEconBusy(false);
    }
  };

  const handleSaveEconomy = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistEconomyConfig();
  };

  const isEconomyDirty = useMemo(() => {
    const basePkgs = sanitizeCoinToCreditPackages(economyConfig.coinToCreditPackages);
    const samePkgs =
      basePkgs.length === econPackages.length &&
      basePkgs.every((b, idx) => {
        const cur = econPackages[idx];
        return (
          cur &&
          cur.id === b.id &&
          cur.coinsCost === b.coinsCost &&
          cur.creditsReward === b.creditsReward &&
          (cur.badge ?? null) === (b.badge ?? null)
        );
      });
    return (
      Number(econRake) !== economyConfig.rakePercent ||
      Number(econInitBal) !== economyConfig.initialBalance ||
      Number(econThreshold) !== economyConfig.faucetThreshold ||
      Number(econFaucetAmount) !== economyConfig.faucetAmount ||
      Number(econAdReward) !==
        (economyConfig.adRewardCredits ?? DEFAULT_AD_REWARD_CREDITS) ||
      Number(econAdCooldownSec) !==
        (economyConfig.adRewardCooldownSec ?? DEFAULT_AD_REWARD_COOLDOWN_SEC) ||
      Number(econAdDailyLimit) !==
        (economyConfig.adRewardDailyLimit ?? DEFAULT_AD_REWARD_DAILY_LIMIT) ||
      !samePkgs
    );
  }, [
    econAdCooldownSec,
    econAdDailyLimit,
    econAdReward,
    econFaucetAmount,
    econInitBal,
    econPackages,
    econRake,
    econThreshold,
    economyConfig,
  ]);

  const handleAdminPayoutAction = async (
    requestId: string,
    nextStatus: 'approved' | 'paid' | 'rejected'
  ) => {
    setCashierBusyId(requestId);
    setCashierError(null);
    setCashierNotice(null);
    try {
      await adminProcessPayoutRequest({
        requestId,
        nextStatus,
        adminNote: cashierAdminNote,
      });
      setCashierAdminNote('');
      setCashierNotice(t('adminCashierActionSuccess'));
      window.setTimeout(() => setCashierNotice(null), 4000);
    } catch (err) {
      setCashierError(
        err instanceof Error ? err.message : 'Ошибка обработки заявки на вывод.'
      );
    } finally {
      setCashierBusyId(null);
    }
  };

  const handleAdminDepositAction = async (
    requestId: string,
    nextStatus: 'confirmed' | 'rejected'
  ) => {
    setCashierBusyId(requestId);
    setCashierError(null);
    setCashierNotice(null);
    try {
      await adminProcessDepositRequest({
        requestId,
        nextStatus,
        adminNote: cashierAdminNote,
      });
      setCashierAdminNote('');
      setCashierNotice(t('adminCashierActionSuccess'));
      window.setTimeout(() => setCashierNotice(null), 4000);
    } catch (err) {
      setCashierError(
        err instanceof Error ? err.message : 'Ошибка обработки заявки на пополнение.'
      );
    } finally {
      setCashierBusyId(null);
    }
  };

  const previewRakePct = sanitizeEconomyConfig({ rakePercent: Number(econRake) }).rakePercent;
  const previewSample = calculateMatchSettlement(200, previewRakePct);

  const economyFieldsNode = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="econ-rake-input"
            className="block text-xs font-semibold text-[var(--color-text-muted)] mb-1.5"
          >
            Комиссия (рейк), % (0–30)
          </label>
          <input
            id="econ-rake-input"
            type="number"
            min={0}
            max={30}
            step={1}
            value={econRake}
            onChange={(e) => setEconRake(e.target.value)}
            data-testid="admin-econ-rake"
            className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] font-mono-tabular text-sm text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
          />
        </div>

        <div>
          <label
            htmlFor="econ-initial-balance-input"
            className="block text-xs font-semibold text-[var(--color-text-muted)] mb-1.5"
          >
            Стартовый баланс в Демо-режиме
          </label>
          <input
            id="econ-initial-balance-input"
            type="number"
            min={0}
            max={100000}
            step={50}
            value={econInitBal}
            onChange={(e) => setEconInitBal(e.target.value)}
            data-testid="admin-econ-initial-balance"
            className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] font-mono-tabular text-sm text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
          />
        </div>

        <div>
          <label
            htmlFor="econ-threshold-input"
            className="block text-xs font-semibold text-[var(--color-text-muted)] mb-1.5"
          >
            Порог демо-пополнения (&lt; монет)
          </label>
          <input
            id="econ-threshold-input"
            type="number"
            min={0}
            max={10000}
            step={10}
            value={econThreshold}
            onChange={(e) => setEconThreshold(e.target.value)}
            data-testid="admin-econ-threshold"
            className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] font-mono-tabular text-sm text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
          />
        </div>

        <div>
          <label
            htmlFor="econ-faucet-amount-input"
            className="block text-xs font-semibold text-[var(--color-text-muted)] mb-1.5"
          >
            Сумма демо-пополнения (монет)
          </label>
          <input
            id="econ-faucet-amount-input"
            type="number"
            min={0}
            max={50000}
            step={50}
            value={econFaucetAmount}
            onChange={(e) => setEconFaucetAmount(e.target.value)}
            data-testid="admin-econ-faucet-amount"
            className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] font-mono-tabular text-sm text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
          />
        </div>
      </div>

      <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-3.5 text-xs space-y-1">
        <div className="font-semibold text-[var(--color-accent)]">
          Пример расчёта для стола со ставкой 100 (банк 200):
        </div>
        <div className="text-[var(--color-text-muted)] font-mono-tabular">
          Комиссия ({previewRakePct}%): {formatCredits(previewSample.rake)} · Выплата
          победителю: {formatCredits(previewSample.winAmount)}
        </div>
      </div>

      {/* Coins -> Credits Exchange Packages Grid Editor */}
      <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--color-text)]">
              Сетка обмена: монеты (coins) → кредиты (credits)
            </h3>
            <p className="text-[11px] text-[var(--color-text-dim)]">
              Хранится в config/economy и проверяется правилами Firestore в атомарной транзакции.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setEconPackages(cloneDefaultPackages())}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 min-h-[38px] text-[11px] font-semibold text-[var(--color-text-secondary)] hover:border-[var(--color-accent)] hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Сбросить</span>
            </button>
            <button
              type="button"
              disabled={econPackages.length >= MAX_COIN_TO_CREDIT_PACKAGES}
              onClick={() => {
                const nextIdx = econPackages.length + 1;
                setEconPackages((prev) => [
                  ...prev,
                  {
                    id: `pkg_custom_${Date.now().toString(36).slice(-4)}_${nextIdx}`,
                    coinsCost: 50,
                    creditsReward: 17000,
                    badge: null,
                    order: prev.length,
                  },
                ]);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-950/35 px-3 min-h-[38px] text-[11px] font-semibold text-emerald-200 hover:bg-emerald-900/50 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Добавить</span>
            </button>
          </div>
        </div>

        <div className="space-y-2" data-testid="admin-econ-packages-list">
          {econPackages.map((pkg, idx) => (
            <div
              key={pkg.id}
              className="grid grid-cols-12 items-center gap-2 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface)] p-2.5"
            >
              <div className="col-span-5 sm:col-span-3">
                <label className="block text-[10px] text-[var(--color-text-dim)]">Монеты</label>
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  value={pkg.coinsCost}
                  onChange={(e) => {
                    const val = Math.max(1, Math.round(Number(e.target.value) || 0));
                    setEconPackages((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, coinsCost: val } : p))
                    );
                  }}
                  className="w-full min-h-[38px] rounded border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-2.5 py-1.5 font-mono text-xs text-amber-200 focus:border-[var(--color-accent)] focus:outline-none"
                />
              </div>

              <div className="col-span-7 sm:col-span-4">
                <label className="block text-[10px] text-[var(--color-text-dim)]">Кредиты</label>
                <input
                  type="number"
                  min={1}
                  max={100000000}
                  value={pkg.creditsReward}
                  onChange={(e) => {
                    const val = Math.max(1, Math.round(Number(e.target.value) || 0));
                    setEconPackages((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, creditsReward: val } : p))
                    );
                  }}
                  className="w-full min-h-[38px] rounded border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-2.5 py-1.5 font-mono text-xs text-emerald-200 focus:border-[var(--color-accent)] focus:outline-none"
                />
              </div>

              <div className="col-span-9 sm:col-span-3">
                <label className="block text-[10px] text-[var(--color-text-dim)]">Метка</label>
                <select
                  value={pkg.badge ?? ''}
                  onChange={(e) => {
                    const badgeVal = (e.target.value || null) as CoinToCreditPackageBadge;
                    setEconPackages((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, badge: badgeVal } : p))
                    );
                  }}
                  className="w-full min-h-[38px] rounded border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-2.5 py-1.5 text-xs text-[var(--color-text)] focus:border-[var(--color-accent)] focus:outline-none"
                >
                  <option value="">Без метки</option>
                  <option value="popular">Хит</option>
                  <option value="best">Выгодно</option>
                </select>
              </div>

              <div className="col-span-3 sm:col-span-2 flex justify-end pt-3 sm:pt-3.5">
                <button
                  type="button"
                  disabled={econPackages.length <= 1}
                  aria-label={`Удалить пакет ${pkg.id}`}
                  onClick={() =>
                    setEconPackages((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg border border-rose-500/35 bg-rose-950/30 p-2 text-rose-300 hover:bg-rose-900/50 disabled:opacity-30 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rewarded Ad Credits Settings */}
      <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-3.5 sm:p-4 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-[var(--color-text)]">
            Награда за просмотр рекламы (credits)
          </h3>
          <p className="text-[11px] text-[var(--color-text-dim)]">
            Кулдаун и дневной лимит синхронизируются с проверками Firestore Rules.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="econ-ad-reward-input"
              className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1"
            >
              Награда (credits)
            </label>
            <input
              id="econ-ad-reward-input"
              type="number"
              min={100}
              max={50000}
              step={50}
              value={econAdReward}
              onChange={(e) => setEconAdReward(e.target.value)}
              data-testid="admin-econ-ad-reward"
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] font-mono-tabular text-sm text-emerald-200 focus:outline-none focus:border-[var(--color-accent)]"
            />
          </div>

          <div>
            <label
              htmlFor="econ-ad-cooldown-input"
              className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1"
            >
              Кулдаун (сек, 60–86400)
            </label>
            <input
              id="econ-ad-cooldown-input"
              type="number"
              min={60}
              max={86400}
              step={60}
              value={econAdCooldownSec}
              onChange={(e) => setEconAdCooldownSec(e.target.value)}
              data-testid="admin-econ-ad-cooldown"
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] font-mono-tabular text-sm text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
            />
          </div>

          <div>
            <label
              htmlFor="econ-ad-daily-limit-input"
              className="block text-[11px] font-semibold text-[var(--color-text-muted)] mb-1"
            >
              Лимит в день (1–50)
            </label>
            <input
              id="econ-ad-daily-limit-input"
              type="number"
              min={1}
              max={50}
              step={1}
              value={econAdDailyLimit}
              onChange={(e) => setEconAdDailyLimit(e.target.value)}
              data-testid="admin-econ-ad-daily-limit"
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] font-mono-tabular text-sm text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
            />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <main
      className="min-h-screen w-full overflow-x-clip wood-table-bg px-3 py-3 sm:px-5 sm:py-4"
      data-testid="admin-dashboard"
    >
      <div className="max-w-[1360px] mx-auto space-y-3 sm:space-y-3.5">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 sm:px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBackToLobby}
              data-testid="admin-back-btn"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[var(--color-accent)]" />
              <span>{t('backToLobby')}</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
                <h1 className="font-display text-base sm:text-lg font-bold text-[var(--color-text)] truncate">
                  {t('adminTitle')}
                </h1>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[var(--color-text-muted)]">
            <LanguageSwitcher
              compact
              testId="admin-language-switcher"
              onLanguageChange={onLanguageChange}
            />
            <span className="inline-flex items-center gap-1 font-semibold text-[#86efac]">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t('adminVerified')}</span>
            </span>
            {currentEmail && (
              <span className="hidden md:inline font-mono-tabular text-[var(--color-text-secondary)]">
                · {currentEmail}
              </span>
            )}
          </div>
        </header>

        {feedError && (
          <div
            className="rounded-xl border border-[#6b342e] bg-[#2a1513] px-4 py-3 text-xs sm:text-sm text-[#fca5a5]"
            data-testid="admin-error-banner"
          >
            {feedError}
          </div>
        )}

        {/* Compact Executive KPI Summary Strip */}
        <section
          className="grid grid-cols-2 xl:grid-cols-4 gap-2.5"
          aria-label={t('adminTitle')}
        >
          <article className="rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              <span className="truncate">{t('adminKpiRake')}</span>
              <Percent className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
            </div>
            <div
              className="mt-1 font-mono-tabular text-lg sm:text-xl font-bold text-[var(--color-text)] leading-tight"
              data-testid="admin-kpi-total-rake"
            >
              {formatCredits(kpis.totalRake)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--color-text-dim)] font-mono-tabular truncate">
              24h: {formatCredits(kpis.todayRake)} · 7d: {formatCredits(kpis.last7dRake)}
            </div>
          </article>

          <article className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              <span className="truncate">{t('adminKpiTurnover')}</span>
              <TrendingUp className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
            </div>
            <div
              className="mt-1 font-mono-tabular text-lg sm:text-xl font-bold text-[var(--color-text)] leading-tight"
              data-testid="admin-kpi-turnover"
            >
              {formatCredits(kpis.totalTurnover)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--color-text-dim)] font-mono-tabular truncate">
              {t('statMatches')}: {kpis.settledMatchesCount} · {economyConfig.rakePercent}%
            </div>
          </article>

          <article className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              <span className="truncate">{t('adminKpiBalances')}</span>
              <Wallet className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
            </div>
            <div
              className="mt-1 font-mono-tabular text-lg sm:text-xl font-bold text-[#86efac] leading-tight"
              data-testid="admin-kpi-system-coins"
            >
              {formatCredits(kpis.totalSystemCoins)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--color-text-dim)] font-mono-tabular flex flex-wrap gap-x-1.5 truncate">
              <span>{formatCredits(kpis.totalPlayerAvailable)}</span>
              <span>· {formatCredits(kpis.totalPlayerFrozen)}</span>
              <span className="text-amber-300">
                · {formatShopCoins(kpis.totalSystemShopCoins)}
              </span>
            </div>
          </article>

          <article className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 sm:px-4 sm:py-3">
            <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              <span className="truncate">{t('adminKpiTables')}</span>
              <Activity className="w-3.5 h-3.5 text-[#60a5fa] shrink-0" />
            </div>
            <div
              className="mt-1 font-mono-tabular text-lg sm:text-xl font-bold text-[var(--color-text)] leading-tight"
              data-testid="admin-kpi-tables"
            >
              {kpis.waitingTablesCount + kpis.activePlayingTablesCount}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--color-text-dim)] font-mono-tabular truncate">
              {kpis.waitingTablesCount} / {kpis.activePlayingTablesCount} ·{' '}
              {kpis.activePlayersCount}
              {kpis.staleTablesCount > 0 ? ` · !${kpis.staleTablesCount}` : ''}
            </div>
          </article>
        </section>

        {/* Navigation Tabs — clean single row with horizontal scroll when narrow */}
        <div
          className="flex flex-nowrap items-center gap-1 p-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] w-full max-w-full overflow-x-auto no-scrollbar"
          role="tablist"
          aria-label={t('adminTitle')}
        >
          {(
            [
              { id: 'ledger', label: t('adminTabLedger'), Icon: Coins },
              {
                id: 'cashier',
                label: t('adminTabCashier'),
                Icon: ArrowUpRight,
                badge: totalPendingCashierCount,
              },
              { id: 'players', label: t('adminTabPlayers'), Icon: Users },
              { id: 'tables', label: t('adminTabTables'), Icon: Layers },
              { id: 'game', label: t('adminTabGame'), Icon: SlidersHorizontal },
              { id: 'design', label: t('adminTabDesign'), Icon: Palette },
              { id: 'shop', label: t('adminTabShop'), Icon: ShoppingBag },
              { id: 'economy', label: t('adminTabEconomy'), Icon: Settings },
              { id: 'audit', label: t('adminTabAudit'), Icon: ScrollText },
            ] as {
              id: AdminTab;
              label: string;
              Icon: React.FC<{ className?: string }>;
              badge?: number;
            }[]
          ).map((tab) => {
            const Icon = tab.Icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                data-testid={`admin-tab-${tab.id}`}
                className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selected
                    ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--color-accent)] text-[var(--color-accent-text)] font-mono-tabular text-[10px] font-bold leading-none">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        {activeTab === 'ledger' && (
          <section
            className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-4"
            data-testid="admin-ledger-panel"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--color-border-subtle)]">
              <div>
                <h2 className="font-display text-xl font-bold text-[var(--color-text)]">
                  История начислений комиссии
                </h2>
                <p className="text-xs text-[var(--color-text-dim)] mt-0.5">
                  Автоматический учёт удержанного рейка по всем завершённым платным матчам
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--color-text-dim)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    placeholder="Комната или игрок…"
                    data-testid="admin-ledger-search"
                    className="pl-8 pr-3 py-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)]"
                  />
                </div>
                <select
                  value={ledgerMode}
                  onChange={(e) =>
                    setLedgerMode(e.target.value as 'all' | 'short' | 'long')
                  }
                  aria-label="Фильтр по режиму"
                  className="px-3 py-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
                >
                  <option value="all">Все режимы</option>
                  <option value="short">Короткие</option>
                  <option value="long">Длинные</option>
                </select>
              </div>
            </div>

            {loading ? (
              <div className="py-10 text-center text-xs text-[var(--color-text-dim)]">
                Загрузка кассы комиссии…
              </div>
            ) : filteredLedger.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--color-text-dim)]">
                Записей о начислении комиссии пока нет.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border-subtle)] text-[11px] uppercase tracking-wider text-[var(--color-text-dim)]">
                      <th className="py-2.5 pr-3 font-semibold">Дата и время</th>
                      <th className="py-2.5 px-3 font-semibold">Комната</th>
                      <th className="py-2.5 px-3 font-semibold">Режим</th>
                      <th className="py-2.5 px-3 font-semibold">Участники (Победитель / Соперник)</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Банк</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Рейк %</th>
                      <th className="py-2.5 pl-3 font-semibold text-right">Комиссия</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {filteredLedger.map((entry) => {
                      const ts = extractAnyTimestampMs(entry.createdAt, entry.createdAtMs);
                      const loserName =
                        entry.winnerUid === entry.hostUid
                          ? entry.guestName
                          : entry.hostName;
                      return (
                        <tr
                          key={entry.entryId || entry.roomCode}
                          className="hover:bg-[var(--color-surface-hover)]/70 transition-colors"
                        >
                          <td className="py-3 pr-3 font-mono-tabular text-[var(--color-text-muted)] whitespace-nowrap">
                            {formatDateTime(ts, intlLocale)}
                          </td>
                          <td className="py-3 px-3 font-mono-tabular font-semibold text-[var(--color-accent)] whitespace-nowrap">
                            {entry.roomCode}
                          </td>
                          <td className="py-3 px-3 text-[var(--color-text-secondary)] whitespace-nowrap">
                            {entry.mode === 'short' ? t('shortLabel') : t('longLabel')}
                          </td>
                          <td className="py-3 px-3">
                            <span className="font-semibold text-[#86efac]">
                              {entry.winnerName}
                            </span>
                            <span className="text-[var(--color-text-dim)] mx-1.5">vs</span>
                            <span className="text-[var(--color-text-secondary)]">{loserName}</span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular text-[var(--color-text)] whitespace-nowrap">
                            {formatCredits(entry.pot)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular text-[var(--color-text-muted)] whitespace-nowrap">
                            {entry.rakePercent}%
                          </td>
                          <td className="py-3 pl-3 text-right font-mono-tabular font-bold text-[#4ade80] whitespace-nowrap">
                            +{formatCredits(entry.rakeAmount)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {activeTab === 'cashier' && (
          <section
            className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-4"
            data-testid="admin-cashier-panel"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[var(--color-border-subtle)]">
              <div>
                <h2 className="font-display text-xl font-bold text-[var(--color-text)]">
                  {t('adminCashierTitle')}
                </h2>
                <p className="text-xs text-[var(--color-text-dim)] mt-0.5">
                  {t('adminCashierSubtitle')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)]">
                  <button
                    type="button"
                    onClick={() => setCashierSubTab('payouts')}
                    data-testid="admin-cashier-payouts-subtab"
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      cashierSubTab === 'payouts'
                        ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                    }`}
                  >
                    {t('adminCashierPayoutsTab', { count: payouts.length })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCashierSubTab('deposits')}
                    data-testid="admin-cashier-deposits-subtab"
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      cashierSubTab === 'deposits'
                        ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                    }`}
                  >
                    {t('adminCashierDepositsTab', { count: deposits.length })}
                  </button>
                </div>

                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)]">
                  <button
                    type="button"
                    onClick={() => setCashierStatusFilter('pending')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      cashierStatusFilter === 'pending'
                        ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                    }`}
                  >
                    {t('adminCashierFilterPending', {
                      count:
                        cashierSubTab === 'payouts'
                          ? pendingPayoutsCount
                          : pendingDepositsCount,
                    })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCashierStatusFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      cashierStatusFilter === 'all'
                        ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                    }`}
                  >
                    {t('adminCashierFilterAll')}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <input
                type="text"
                maxLength={200}
                value={cashierAdminNote}
                onChange={(e) => setCashierAdminNote(e.target.value)}
                placeholder={t('adminCashierNotePlaceholder')}
                data-testid="admin-cashier-note-input"
                className="w-full max-w-xl px-3.5 py-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)]"
              />
            </div>

            {cashierError && (
              <div
                className="rounded-xl border border-[#74342d] bg-[#2a1513] px-4 py-2.5 text-xs font-semibold text-[#fca5a5]"
                role="alert"
              >
                {cashierError}
              </div>
            )}
            {cashierNotice && (
              <div
                className="rounded-xl border border-[#2d4932] bg-[#142017] px-4 py-2.5 text-xs font-semibold text-[#86efac]"
                role="status"
              >
                {cashierNotice}
              </div>
            )}

            {cashierSubTab === 'payouts' ? (
              filteredPayouts.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--color-text-dim)]">
                  {t('adminCashierEmptyPayouts')}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--color-border-subtle)] text-[11px] uppercase tracking-wider text-[var(--color-text-dim)]">
                        <th className="py-2.5 pr-3 font-semibold">{t('playerDefaultName')}</th>
                        <th className="py-2.5 px-3 font-semibold">{t('adminCashierDestination')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('adminCashierGross')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('adminCashierFee')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('adminCashierNet')}</th>
                        <th className="py-2.5 px-3 font-semibold">Status</th>
                        <th className="py-2.5 pl-3 font-semibold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {filteredPayouts.map((req) => {
                        const busy = cashierBusyId === req.requestId;
                        const statusText =
                          req.status === 'pending'
                            ? t('cashierStatusPending')
                            : req.status === 'approved'
                            ? t('cashierStatusApproved')
                            : req.status === 'paid'
                            ? t('cashierStatusPaid')
                            : t('cashierStatusRejected');
                        return (
                          <tr
                            key={req.requestId}
                            data-testid={`admin-payout-row-${req.requestId}`}
                            className="hover:bg-[var(--color-surface-hover)]/70"
                          >
                            <td className="py-3 pr-3">
                              <div className="font-semibold text-[var(--color-text)]">
                                {req.playerName}
                              </div>
                              <div className="text-[11px] text-[var(--color-text-dim)] font-mono-tabular">
                                {formatDateTime(
                                  extractAnyTimestampMs(req.createdAt, req.createdAtMs),
                                  intlLocale
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="uppercase text-[11px] font-bold text-[var(--color-accent)]">
                                {req.method}
                              </div>
                              <div className="font-mono-tabular text-[var(--color-text-secondary)] break-all max-w-[220px]">
                                {req.destination}
                              </div>
                              {req.adminNote && (
                                <div className="text-[11px] text-[var(--color-text-dim)] mt-0.5">
                                  {req.adminNote}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right font-mono-tabular text-[var(--color-text)] whitespace-nowrap">
                              {formatCoins(req.amountCoins)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono-tabular text-[var(--color-text-muted)] whitespace-nowrap">
                              -{formatCoins(req.feeCoins)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono-tabular font-bold text-[#86efac] whitespace-nowrap">
                              {req.netCoins} 🪙 ({req.estimatedAssetAmount}{' '}
                              {req.estimatedAssetSymbol})
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                                  req.status === 'paid'
                                    ? 'text-[#4ade80] border-[#2d4e34] bg-[#142318]'
                                    : req.status === 'approved'
                                    ? 'text-[#60a5fa] border-[#2b4464] bg-[#141f2e]'
                                    : req.status === 'rejected'
                                    ? 'text-[#fca5a5] border-[#6b342e] bg-[#2d1513]'
                                    : 'text-[var(--color-accent)] border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)]'
                                }`}
                              >
                                {statusText}
                              </span>
                            </td>
                            <td className="py-3 pl-3 text-right whitespace-nowrap">
                              {req.status === 'pending' || req.status === 'approved' ? (
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {req.status === 'pending' && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleAdminPayoutAction(
                                          req.requestId,
                                          'approved'
                                        )
                                      }
                                      data-testid="admin-payout-approve-btn"
                                      className="px-2.5 py-1.5 rounded-lg border border-[#2b4464] bg-[#141f2e] hover:bg-[#1d2c42] disabled:opacity-50 text-[11px] font-semibold text-[#93c5fd] cursor-pointer"
                                    >
                                      {t('adminCashierApprove')}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleAdminPayoutAction(req.requestId, 'paid')
                                    }
                                    data-testid="admin-payout-paid-btn"
                                    className="px-2.5 py-1.5 rounded-lg border border-[#2d4e34] bg-[#142318] hover:bg-[#1c3322] disabled:opacity-50 text-[11px] font-semibold text-[#86efac] cursor-pointer"
                                  >
                                    {t('adminCashierMarkPaid')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleAdminPayoutAction(
                                        req.requestId,
                                        'rejected'
                                      )
                                    }
                                    data-testid="admin-payout-reject-btn"
                                    className="px-2.5 py-1.5 rounded-lg border border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] disabled:opacity-50 text-[11px] font-semibold text-[#fca5a5] cursor-pointer"
                                  >
                                    {t('adminCashierRejectRefund')}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-[var(--color-text-dim)]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredDeposits.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--color-text-dim)]">
                {t('adminCashierEmptyDeposits')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border-subtle)] text-[11px] uppercase tracking-wider text-[var(--color-text-dim)]">
                      <th className="py-2.5 pr-3 font-semibold">{t('playerDefaultName')}</th>
                      <th className="py-2.5 px-3 font-semibold">{t('cashierMethodLabel')}</th>
                      <th className="py-2.5 px-3 font-semibold text-right">{t('adminCashierGross')}</th>
                      <th className="py-2.5 px-3 font-semibold text-right">{t('cashierQuoteTitle')}</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 pl-3 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {filteredDeposits.map((req) => {
                      const busy = cashierBusyId === req.requestId;
                      const statusText =
                        req.status === 'pending'
                          ? t('cashierStatusPending')
                          : req.status === 'confirmed'
                          ? t('cashierStatusConfirmed')
                          : t('cashierStatusRejected');
                      return (
                        <tr
                          key={req.requestId}
                          data-testid={`admin-deposit-row-${req.requestId}`}
                          className="hover:bg-[var(--color-surface-hover)]/70"
                        >
                          <td className="py-3 pr-3">
                            <div className="font-semibold text-[var(--color-text)]">
                              {req.playerName}
                            </div>
                            <div className="text-[11px] text-[var(--color-text-dim)] font-mono-tabular">
                              {formatDateTime(
                                extractAnyTimestampMs(req.createdAt, req.createdAtMs),
                                intlLocale
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="uppercase text-[11px] font-bold text-[var(--color-accent)]">
                              {req.method} → {req.settlementRail}
                            </div>
                            {req.memo && (
                              <div className="font-mono-tabular text-[11px] text-[var(--color-text-secondary)]">
                                Memo: {req.memo}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular font-bold text-[#4ade80] whitespace-nowrap">
                            +{formatCoins(req.amountCoins)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular text-[var(--color-text-muted)] whitespace-nowrap">
                            ${req.fiatChargeUsd.toFixed(2)} · {req.estimatedAssetAmount}{' '}
                            {req.estimatedAssetSymbol}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                                req.status === 'confirmed'
                                  ? 'text-[#4ade80] border-[#2d4e34] bg-[#142318]'
                                  : req.status === 'rejected'
                                  ? 'text-[#fca5a5] border-[#6b342e] bg-[#2d1513]'
                                  : 'text-[var(--color-accent)] border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)]'
                              }`}
                            >
                              {statusText}
                            </span>
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            {req.status === 'pending' ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleAdminDepositAction(
                                      req.requestId,
                                      'confirmed'
                                    )
                                  }
                                  data-testid="admin-deposit-confirm-btn"
                                  className="px-2.5 py-1.5 rounded-lg border border-[#2d4e34] bg-[#142318] hover:bg-[#1c3322] disabled:opacity-50 text-[11px] font-semibold text-[#86efac] cursor-pointer"
                                >
                                  {t('adminCashierConfirmDeposit')}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleAdminDepositAction(
                                      req.requestId,
                                      'rejected'
                                    )
                                  }
                                  data-testid="admin-deposit-reject-btn"
                                  className="px-2.5 py-1.5 rounded-lg border border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] disabled:opacity-50 text-[11px] font-semibold text-[#fca5a5] cursor-pointer"
                                >
                                  {t('adminCashierRejectDeposit')}
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-[var(--color-text-dim)]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {activeTab === 'players' && (
          <section
            className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-4"
            data-testid="admin-players-panel"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--color-border-subtle)]">
              <div>
                <h2 className="font-display text-xl font-bold text-[var(--color-text)]">
                  Игроки и балансы
                </h2>
                <p className="text-xs text-[var(--color-text-dim)] mt-0.5">
                  Нажмите на строку игрока, чтобы открыть полную анкету, историю и управление балансом
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--color-text-dim)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={playerSearch}
                    onChange={(e) => setPlayerSearch(e.target.value)}
                    placeholder="Ник, email, UID или город…"
                    data-testid="admin-players-search"
                    className="pl-8 pr-3 py-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)] min-w-[210px]"
                  />
                </div>
                <select
                  value={playerSort}
                  onChange={(e) =>
                    setPlayerSort(e.target.value as AdminPlayerSortField)
                  }
                  aria-label="Сортировка игроков"
                  data-testid="admin-players-sort"
                  className="px-3 py-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
                >
                  <option value="balance">По доступным купюрам (credits)</option>
                  <option value="totalBalance">По сумме купюр (credits)</option>
                  <option value="shopCoins">По монетам (coins)</option>
                  <option value="rating">По рейтингу</option>
                  <option value="lastLogin">По последнему входу</option>
                  <option value="createdAt">По дате регистрации</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] px-3.5 py-2 text-[11px] text-[var(--color-text-secondary)] flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <Banknote className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>
                  <strong className="text-emerald-300">Доступно / В ставках</strong> — купюры для ставок (credits). Ежедневный бонус (daily_bonus) начисляется только в credits.
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  <strong className="text-amber-300">Монеты</strong> — валюта магазина скинов (coins, по умолчанию 0).
                </span>
              </span>
            </div>

            {sortedPlayers.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--color-text-dim)]">
                Игроки по заданному фильтру не найдены.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border-subtle)] text-[11px] uppercase tracking-wider text-[var(--color-text-dim)]">
                      <th className="py-2.5 pr-3 font-semibold">Игрок</th>
                      <th className="py-2.5 px-3 font-semibold">Email</th>
                      <th className="py-2.5 px-3 font-semibold">Город / Страна</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Рейтинг</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Матчи / Победы</th>
                      <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                        <span className="inline-flex items-center justify-end gap-1 text-emerald-300">
                          <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Доступно</span>
                        </span>
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                        <span className="inline-flex items-center justify-end gap-1 text-emerald-400/80">
                          <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>В ставках</span>
                        </span>
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                        <span className="inline-flex items-center justify-end gap-1 text-amber-300">
                          <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Монеты</span>
                        </span>
                      </th>
                      <th className="py-2.5 px-3 font-semibold">Последний вход</th>
                      <th className="py-2.5 pl-3 font-semibold">Статус</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {sortedPlayers.map((player) => {
                      const w = walletMap[player.uid];
                      return (
                        <tr
                          key={player.uid}
                          onClick={() => openPlayerDetail(player.uid)}
                          data-testid={`admin-player-row-${player.uid}`}
                          className="hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
                        >
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <AvatarDisplay
                                avatar={player.avatar}
                                name={player.name}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="font-semibold text-[var(--color-text)] truncate max-w-[160px]">
                                  {player.name}
                                </div>
                                <div className="font-mono-tabular text-[10px] text-[var(--color-text-dim)] truncate max-w-[160px]">
                                  {player.username ? `@${player.username} · ` : ''}
                                  {player.uid}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-[var(--color-text-secondary)] max-w-[180px] truncate">
                            {player.email || (player.telegramId ? `TG ${player.telegramId}` : '—')}
                          </td>
                          <td className="py-3 px-3 text-[var(--color-text-muted)] whitespace-nowrap">
                            {player.country || '—'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[var(--color-accent)] whitespace-nowrap">
                            {player.rating}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular text-[var(--color-text-secondary)] whitespace-nowrap">
                            {player.stats.matchesPlayed} / {player.stats.wins}
                          </td>
                          <td
                            className="py-3 px-3 text-right font-mono-tabular font-bold text-emerald-300 whitespace-nowrap"
                            data-testid={`admin-player-credits-${player.uid}`}
                          >
                            {w ? formatCredits(w.balance) : '—'}
                          </td>
                          <td
                            className="py-3 px-3 text-right font-mono-tabular text-emerald-400/80 whitespace-nowrap"
                            data-testid={`admin-player-frozen-${player.uid}`}
                          >
                            {w ? formatCredits(w.frozen) : '—'}
                          </td>
                          <td
                            className="py-3 px-3 text-right font-mono-tabular font-bold text-amber-300 whitespace-nowrap"
                            data-testid={`admin-player-shop-coins-${player.uid}`}
                          >
                            {formatShopCoins(getShopCoinsBalance(w))}
                          </td>
                          <td className="py-3 px-3 font-mono-tabular text-[var(--color-text-muted)] whitespace-nowrap">
                            {formatDateTime(player.lastLoginAtMs ?? player.updatedAtMs)}
                          </td>
                          <td className="py-3 pl-3 whitespace-nowrap">
                            {player.isBanned ? (
                              <span className="inline-flex items-center gap-1 text-[#f87171] font-semibold">
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Заблокирован</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#86efac] font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Активен</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {activeTab === 'tables' && (
          <section
            className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-4"
            data-testid="admin-tables-panel"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[var(--color-border-subtle)]">
              <div>
                <h2 className="font-display text-xl font-bold text-[var(--color-text)]">
                  Мониторинг столов и матчей
                </h2>
                <p className="text-xs text-[var(--color-text-dim)] mt-0.5">
                  Принудительное закрытие комнат и автоматический поиск зависших (&gt; 30 мин без активности)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {staleRooms.length > 0 && (
                  <button
                    type="button"
                    disabled={cleaningStale}
                    onClick={() => void handleCleanupStaleRooms()}
                    data-testid="admin-cleanup-stale-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#74342d] bg-[#2a1513] hover:bg-[#3a1c19] disabled:opacity-50 text-xs font-semibold text-[#fca5a5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {cleaningStale ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {cleaningStale
                        ? 'Очистка…'
                        : `Очистить все зависшие столы (${staleRooms.length})`}
                    </span>
                  </button>
                )}

                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)]">
                  <button
                    type="button"
                    onClick={() => setTableScope('active')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      tableScope === 'active'
                        ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                    }`}
                  >
                    Активные ({kpis.waitingTablesCount + kpis.activePlayingTablesCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableScope('stale')}
                    data-testid="admin-tables-stale-tab"
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      tableScope === 'stale'
                        ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                    }`}
                  >
                    Зависшие ({staleRooms.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableScope('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      tableScope === 'all'
                        ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
                    }`}
                  >
                    Все ({rooms.length})
                  </button>
                </div>
              </div>
            </div>

            {tableError && (
              <div
                className="rounded-xl border border-[#74342d] bg-[#2a1513] px-4 py-2.5 text-xs font-semibold text-[#fca5a5] flex items-center justify-between gap-2"
                role="alert"
                data-testid="admin-table-error"
              >
                <span>Ошибка закрытия стола: {tableError}</span>
                <button
                  type="button"
                  onClick={() => setTableError(null)}
                  className="text-[#fca5a5]/80 hover:text-white cursor-pointer"
                  aria-label="Скрыть ошибку"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {tableNotice && (
              <div
                className="rounded-xl border border-[#2d4932] bg-[#142017] px-4 py-2.5 text-xs font-semibold text-[#86efac]"
                data-testid="admin-table-notice"
              >
                {tableNotice}
              </div>
            )}

            {visibleRooms.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--color-text-dim)]">
                {tableScope === 'active'
                  ? 'Открытых или активных столов сейчас нет.'
                  : tableScope === 'stale'
                  ? 'Зависших комнат (> 30 мин без активности) не найдено.'
                  : 'Комнат пока не найдено.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border-subtle)] text-[11px] uppercase tracking-wider text-[var(--color-text-dim)]">
                      <th className="py-2.5 pr-3 font-semibold">Стол</th>
                      <th className="py-2.5 px-3 font-semibold">Режим / Формат</th>
                      <th className="py-2.5 px-3 font-semibold">Игроки</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Ставка / Банк</th>
                      <th className="py-2.5 px-3 font-semibold">Статус</th>
                      <th className="py-2.5 pl-3 font-semibold text-right">Действие</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {visibleRooms.map((r) => {
                      const statusMeta = getRoomStatusLabel(r.status);
                      const isStale = isAdminRoomStale(r, nowMs);
                      const canClose =
                        r.status === 'waiting' ||
                        r.status === 'playing' ||
                        r.status === 'round_over';
                      const stake = Math.max(0, Math.floor(r.stake ?? 0));
                      const pot = Math.max(0, Math.floor(r.pot ?? 0));
                      const hostSide = r.hostSide === 'black' ? 'black' : 'white';
                      const guestSide = hostSide === 'white' ? 'black' : 'white';

                      return (
                        <tr key={r.roomCode} className="hover:bg-[var(--color-surface-hover)]/70">
                          <td className="py-3 pr-3 font-mono-tabular font-bold text-[var(--color-accent)] whitespace-nowrap">
                            {r.roomCode}
                          </td>
                          <td className="py-3 px-3 text-[var(--color-text-secondary)] whitespace-nowrap">
                            {r.mode === 'short' ? 'Короткие' : 'Длинные'} ·{' '}
                            {r.targetScore === 1 ? '1 игра' : `До ${r.targetScore}`}
                          </td>
                          <td className="py-3 px-3">
                            <span className="text-[var(--color-text)] font-semibold">
                              {r.players[hostSide]?.name ?? 'Хост'}
                            </span>
                            <span className="text-[var(--color-text-dim)] mx-1.5">vs</span>
                            <span className="text-[var(--color-text-muted)]">
                              {r.guestUid
                                ? r.players[guestSide]?.name ?? 'Соперник'
                                : 'ожидание…'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono-tabular text-[var(--color-text)] whitespace-nowrap">
                            {stake > 0
                              ? `${formatCredits(stake)} (банк ${formatCredits(pot)})`
                              : 'Бесплатный'}
                          </td>
                          <td className={`py-3 px-3 font-semibold whitespace-nowrap ${statusMeta.className}`}>
                            <span>{statusMeta.label}</span>
                            {isStale && (
                              <span className="ml-1.5 text-[10px] text-[#fbbf24]">
                                · зависший (&gt;30 мин)
                              </span>
                            )}
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            {canClose ? (
                              <div className="inline-flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setSpectatingRoomCode(r.roomCode)}
                                  data-testid={`admin-spectate-room-${r.roomCode}`}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-accent-soft)] hover:bg-[var(--color-surface-hover)] text-[11px] font-semibold text-[var(--color-accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Смотреть игру</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={closingRoomCode === r.roomCode || cleaningStale}
                                  onClick={() => void handleForceCloseRoom(r.roomCode)}
                                  data-testid={`admin-close-room-${r.roomCode}`}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] disabled:opacity-50 text-[11px] font-semibold text-[#fca5a5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  {closingRoomCode === r.roomCode ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <XCircle className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    {closingRoomCode === r.roomCode
                                      ? 'Закрытие…'
                                      : stake > 0
                                      ? 'Закрыть и вернуть ставки'
                                      : 'Закрыть стол'}
                                  </span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-[var(--color-text-dim)]">Архив</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {activeTab === 'game' && (
          <AdminGameSettingsPanel
            currentUid={currentUid}
            isFirebase={isFirebase}
            boardTheme={boardTheme}
            boardThemeProfiles={boardThemeProfiles}
            skinAssets={skinAssets}
            economyDirty={isEconomyDirty}
            economyBusy={econBusy}
            economyError={econError}
            economyNotice={econNotice}
            renderEconomyFields={economyFieldsNode}
            onSaveEconomy={persistEconomyConfig}
            onBoardThemeApplied={onBoardThemeUpdated}
            onBoardThemeProfilesApplied={onBoardThemeProfilesUpdated}
          />
        )}

        {activeTab === 'economy' && (
          <section
            className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6 max-w-2xl space-y-5"
            data-testid="admin-economy-panel"
          >
            <div className="pb-3 border-b border-[var(--color-border-subtle)]">
              <h2 className="font-display text-xl font-bold text-[var(--color-text)]">
                Настройки экономики платформы
              </h2>
              <p className="text-xs text-[var(--color-text-dim)] mt-1">
                Рейк (%) применяется к новым платным столам. Стартовый баланс и пополнение работают только в локальном демо-режиме — реальные аккаунты Firebase стартуют с 0 без крана.
              </p>
            </div>

            <form onSubmit={(e) => void handleSaveEconomy(e)} className="space-y-4">
              {economyFieldsNode}

              {econError && (
                <p className="text-xs font-semibold text-[#f87171]">{econError}</p>
              )}
              {econNotice && (
                <p
                  className="text-xs font-semibold text-[#86efac]"
                  data-testid="admin-econ-notice"
                >
                  {econNotice}
                </p>
              )}

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={econBusy}
                  data-testid="admin-econ-save-btn"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[46px] rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 text-xs sm:text-sm font-bold text-[var(--color-accent-text)] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>{econBusy ? 'Сохранение…' : 'Сохранить настройки'}</span>
                </button>
              </div>
            </form>
          </section>
        )}

        {activeTab === 'design' && (
          <BoardDesignCustomizer
            currentTheme={boardTheme}
            currentProfiles={boardThemeProfiles}
            skinAssets={skinAssets}
            currentUid={currentUid}
            isFirebase={isFirebase}
            onThemeApplied={onBoardThemeUpdated}
            onProfilesApplied={onBoardThemeProfilesUpdated}
          />
        )}

        {activeTab === 'shop' && (
          <AdminShopManager
            catalog={shopCatalog}
            cloudDocsCount={shopCloudDocsCount}
            cloudError={shopCloudError}
            currentUid={currentUid}
            currentEmail={currentEmail}
            isFirebase={isFirebase}
            boardTheme={boardTheme}
            onCatalogUpdated={onShopCatalogUpdated}
          />
        )}

        {activeTab === 'audit' && (
          <section
            className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-4"
            data-testid="admin-audit-panel"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--color-border-subtle)]">
              <div>
                <h2 className="font-display text-xl font-bold text-[var(--color-text)]">
                  Журнал действий администратора
                </h2>
                <p className="text-xs text-[var(--color-text-dim)] mt-0.5">
                  Неизменяемый аудит всех операций: балансы, баны, закрытие столов, зары, экономика и дизайн
                </p>
              </div>

              <select
                value={auditActionFilter}
                onChange={(e) =>
                  setAuditActionFilter(e.target.value as 'all' | AdminAuditAction)
                }
                aria-label={t('adminTabAudit')}
                data-testid="admin-audit-filter"
                className="px-3 py-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
              >
                <option value="all">{t('adminCashierFilterAll')} ({auditLog.length})</option>
                <option value="payout_approve">{t('adminAuditPayoutApprove')}</option>
                <option value="payout_paid">{t('adminAuditPayoutPaid')}</option>
                <option value="payout_reject">{t('adminAuditPayoutReject')}</option>
                <option value="deposit_confirm">{t('adminAuditDepositConfirm')}</option>
                <option value="deposit_reject">{t('adminAuditDepositReject')}</option>
                <option value="balance_adjust">{t('adminAuditBalance')}</option>
                <option value="player_ban">{t('adminAuditBan')}</option>
                <option value="player_unban">{t('adminAuditUnban')}</option>
                <option value="room_force_close">{t('adminAuditCloseRoom')}</option>
                <option value="force_dice">{t('adminAuditForceDice')}</option>
                <option value="economy_update">{t('adminAuditEconomy')}</option>
                <option value="board_theme_update">{t('adminAuditDesign')}</option>
                <option value="shop_item_update">{t('adminAuditShop')}</option>
              </select>
            </div>

            {filteredAuditLog.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--color-text-dim)]">
                Записей аудита пока нет.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border-subtle)] text-[11px] uppercase tracking-wider text-[var(--color-text-dim)]">
                      <th className="py-2.5 pr-3 font-semibold">Время</th>
                      <th className="py-2.5 px-3 font-semibold">Действие</th>
                      <th className="py-2.5 px-3 font-semibold">Администратор</th>
                      <th className="py-2.5 px-3 font-semibold">Объект</th>
                      <th className="py-2.5 pl-3 font-semibold">Детали</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {filteredAuditLog.map((entry) => {
                      const ts = extractAnyTimestampMs(entry.createdAt, entry.createdAtMs);
                      const meta = getAuditActionMeta(entry.action, t);
                      return (
                        <tr key={entry.logId} className="hover:bg-[var(--color-surface-hover)]/70">
                          <td className="py-3 pr-3 font-mono-tabular text-[var(--color-text-muted)] whitespace-nowrap">
                            {formatDateTime(ts, intlLocale)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${meta.className}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-[var(--color-text-secondary)] whitespace-nowrap max-w-[180px] truncate">
                            {entry.adminEmail || entry.adminUid}
                          </td>
                          <td className="py-3 px-3 font-mono-tabular text-[var(--color-accent)] whitespace-nowrap">
                            {entry.roomCode || entry.targetUid || '—'}
                          </td>
                          <td className="py-3 pl-3 text-[var(--color-text)]">
                            {entry.details}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Player Detail & Balance Management Modal */}
      {selectedPlayer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-player-modal-title"
          data-testid="admin-player-modal"
        >
          <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)] p-5 sm:p-6 space-y-5 shadow-2xl">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-[var(--color-border-subtle)]">
              <div className="flex items-center gap-3.5 min-w-0">
                <AvatarDisplay
                  avatar={selectedPlayer.avatar}
                  name={selectedPlayer.name}
                  size="lg"
                  activeRing
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2
                      id="admin-player-modal-title"
                      className="font-display text-xl sm:text-2xl font-bold text-[var(--color-text)] truncate"
                    >
                      {selectedPlayer.name}
                    </h2>
                    {selectedPlayer.isBanned ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#f87171]">
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Заблокирован</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#86efac]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Активен</span>
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--color-text-muted)] truncate mt-0.5">
                    {selectedPlayer.email ||
                      (selectedPlayer.telegramId
                        ? `Telegram ID: ${selectedPlayer.telegramId}${
                            selectedPlayer.username ? ` (@${selectedPlayer.username})` : ''
                          }${
                            selectedPlayer.firstName || selectedPlayer.lastName
                              ? ` · ${[selectedPlayer.firstName, selectedPlayer.lastName]
                                  .filter(Boolean)
                                  .join(' ')}`
                              : ''
                          }`
                        : 'Email не указан')}
                    {selectedPlayer.country ? ` · ${selectedPlayer.country}` : ''}
                  </div>
                  <div className="font-mono-tabular text-[11px] text-[var(--color-text-dim)] mt-0.5">
                    UID: {selectedPlayer.uid}
                    {selectedPlayer.authUid ? ` · Auth: ${selectedPlayer.authUid}` : ''} · Регистрация:{' '}
                    {formatDateTime(selectedPlayer.createdAtMs)} · Вход:{' '}
                    {formatDateTime(
                      selectedPlayer.lastSeenAtMs ??
                        selectedPlayer.lastLoginAtMs ??
                        selectedPlayer.updatedAtMs
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedUid(null)}
                aria-label="Закрыть карточку игрока"
                className="p-1.5 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text-secondary)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Balance & Match Stats Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3">
                <div className="flex items-center gap-1 text-[11px] text-emerald-200/90">
                  <Banknote className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Доступно (credits)</span>
                </div>
                <div
                  className="font-mono-tabular text-lg font-bold text-emerald-200 mt-0.5"
                  data-testid="admin-detail-credits"
                >
                  {selectedWallet ? formatCredits(selectedWallet.balance) : 'Нет кошелька'}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-500/25 bg-[var(--color-surface-subtle)] p-3">
                <div className="flex items-center gap-1 text-[11px] text-emerald-300/80">
                  <Banknote className="w-3.5 h-3.5 text-emerald-400/80 shrink-0" />
                  <span>В ставках (credits)</span>
                </div>
                <div
                  className="font-mono-tabular text-lg font-bold text-emerald-300/90 mt-0.5"
                  data-testid="admin-detail-frozen"
                >
                  {selectedWallet ? formatCredits(selectedWallet.frozen) : '0 💵'}
                </div>
              </div>
              <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3">
                <div className="flex items-center gap-1 text-[11px] text-amber-200/90">
                  <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Монеты (coins)</span>
                </div>
                <div
                  className="font-mono-tabular text-lg font-bold text-amber-200 mt-0.5"
                  data-testid="admin-detail-shop-coins"
                >
                  {formatShopCoins(getShopCoinsBalance(selectedWallet))}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                <div className="text-[11px] text-[var(--color-text-dim)]">Рейтинг</div>
                <div className="font-mono-tabular text-lg font-bold text-[var(--color-text)] mt-0.5">
                  {selectedPlayer.rating}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                <div className="text-[11px] text-[var(--color-text-dim)]">Матчи / Победы / Марс</div>
                <div className="font-mono-tabular text-lg font-bold text-[var(--color-text)] mt-0.5">
                  {selectedPlayer.stats.matchesPlayed} / {selectedPlayer.stats.wins} /{' '}
                  {selectedPlayer.stats.marsWins}
                </div>
              </div>
            </div>

            {/* Admin Actions: Balance Adjustment + Ban/Unban */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Balance Adjustment */}
              <form
                onSubmit={(e) => void handleBalanceAdjust(e)}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-4 space-y-3"
              >
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--color-accent)]">
                  Корректировка баланса
                </div>

                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Валюта корректировки">
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustCurrency('credits');
                      setAdjustError(null);
                      setAdjustNotice(null);
                    }}
                    data-testid="admin-adjust-currency-credits"
                    className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                      adjustCurrency === 'credits'
                        ? 'bg-emerald-950/60 border-emerald-400 text-emerald-200'
                        : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    <Banknote className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Купюры (credits)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustCurrency('coins');
                      setAdjustError(null);
                      setAdjustNotice(null);
                    }}
                    data-testid="admin-adjust-currency-coins"
                    className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                      adjustCurrency === 'coins'
                        ? 'bg-amber-950/60 border-amber-400 text-amber-200'
                        : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    <Coins className="w-3.5 h-3.5 text-amber-400" />
                    <span>Монеты (coins)</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustDirection('credit')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                      adjustDirection === 'credit'
                        ? 'bg-[#142318] border-[#4ade80] text-[#86efac]'
                        : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>Начислить (+)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustDirection('debit')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                      adjustDirection === 'debit'
                        ? 'bg-[#2a1514] border-[#f87171] text-[#fca5a5]'
                        : 'bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Списать (-)</span>
                  </button>
                </div>

                <div className="space-y-2">
                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                    placeholder={
                      adjustCurrency === 'coins'
                        ? 'Сумма монет (coins)'
                        : 'Сумма купюр (credits)'
                    }
                    data-testid="admin-adjust-amount"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] font-mono-tabular text-xs text-[var(--color-text)] focus:outline-none focus:border-[var(--color-accent)]"
                  />
                  <input
                    type="text"
                    maxLength={140}
                    value={adjustComment}
                    onChange={(e) => setAdjustComment(e.target.value)}
                    placeholder="Причина корректировки (обязательно)"
                    data-testid="admin-adjust-comment"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)]"
                  />
                </div>

                {adjustError && (
                  <p className="text-xs text-[#f87171]">{adjustError}</p>
                )}
                {adjustNotice && (
                  <p className="text-xs text-[#86efac]">{adjustNotice}</p>
                )}

                <button
                  type="submit"
                  disabled={adjustBusy || !selectedWallet}
                  data-testid="admin-adjust-submit"
                  className={`w-full py-2 rounded-lg disabled:opacity-50 text-xs font-bold transition-colors cursor-pointer ${
                    adjustCurrency === 'coins'
                      ? 'bg-amber-400 hover:bg-amber-300 text-[#1b1205]'
                      : 'bg-emerald-500 hover:bg-emerald-400 text-[#052012]'
                  }`}
                >
                  {adjustBusy
                    ? 'Выполнение…'
                    : adjustCurrency === 'coins'
                    ? adjustDirection === 'credit'
                      ? 'Начислить монеты (coins)'
                      : 'Списать монеты (coins)'
                    : adjustDirection === 'credit'
                    ? 'Начислить купюры (credits)'
                    : 'Списать купюры (credits)'}
                </button>
              </form>

              {/* Ban / Unban */}
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-4 space-y-3 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#fca5a5]">
                    Блокировка аккаунта
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
                    Заблокированный игрок не может создавать столы и подключаться к новым онлайн-матчам.
                  </p>
                  {!selectedPlayer.isBanned && (
                    <input
                      type="text"
                      maxLength={200}
                      value={banReason}
                      onChange={(e) => setBanReason(e.target.value)}
                      placeholder="Причина блокировки (необязательно)"
                      data-testid="admin-ban-reason"
                      className="w-full px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)]"
                    />
                  )}
                  {selectedPlayer.isBanned && selectedPlayer.bannedReason && (
                    <div className="text-xs text-[#fca5a5]">
                      Причина: {selectedPlayer.bannedReason}
                    </div>
                  )}
                  {banError && <p className="text-xs text-[#f87171]">{banError}</p>}
                </div>

                <button
                  type="button"
                  disabled={banBusy || selectedPlayer.uid === currentUid}
                  onClick={() => void handleToggleBan()}
                  data-testid="admin-ban-toggle-btn"
                  className={`w-full inline-flex items-center justify-center gap-2 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    selectedPlayer.isBanned
                      ? 'border-[#2d4932] bg-[#142017] hover:bg-[#1c2e20] text-[#86efac]'
                      : 'border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] text-[#fca5a5]'
                  }`}
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>
                    {selectedPlayer.uid === currentUid
                      ? 'Текущий администратор'
                      : banBusy
                      ? 'Обновление…'
                      : selectedPlayer.isBanned
                      ? 'Разблокировать игрока'
                      : 'Заблокировать игрока'}
                  </span>
                </button>
              </div>
            </div>

            {/* Player Financial History & Match History */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 border-b border-[var(--color-border-subtle)] pb-2">
                <button
                  type="button"
                  onClick={() => setPlayerModalTab('finance')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    playerModalTab === 'finance'
                      ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  Финансовые операции ({playerTxs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPlayerModalTab('matches')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    playerModalTab === 'matches'
                      ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  Матчи игрока ({selectedPlayerRooms.length})
                </button>
              </div>

              {playerModalTab === 'finance' ? (
                playerTxsLoading ? (
                  <div className="py-6 text-center text-xs text-[var(--color-text-dim)]">
                    Загрузка операций…
                  </div>
                ) : playerTxsError ? (
                  <div className="py-4 text-xs text-[#fca5a5]">{playerTxsError}</div>
                ) : playerTxs.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--color-text-dim)]">
                    Финансовых операций пока нет.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--color-border-subtle)] max-h-60 overflow-y-auto">
                    {playerTxs.map((tx) => {
                      const ts = extractAnyTimestampMs(tx.createdAt, tx.createdAtMs);
                      const isCoinTx =
                        tx.currency === 'coins' ||
                        tx.type === 'skin_purchase' ||
                        tx.type === 'coins_to_credits_exchange' ||
                        tx.type === 'coin_purchase';
                      const fmtTx = (val: number) =>
                        isCoinTx ? formatShopCoins(val) : formatCredits(val);
                      const afterBalanceLabel = isCoinTx
                        ? tx.shopCoinsBalanceAfter !== null && tx.shopCoinsBalanceAfter !== undefined
                          ? `Монеты: ${formatShopCoins(tx.shopCoinsBalanceAfter)}`
                          : null
                        : tx.balanceAfter !== null && tx.balanceAfter !== undefined
                        ? `Купюры: ${formatCredits(tx.balanceAfter)}`
                        : null;
                      return (
                        <div
                          key={tx.txId}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--color-text)] truncate flex items-center gap-1.5">
                              <span className="truncate">{tx.description}</span>
                              {tx.type === 'daily_bonus' && (
                                <span className="text-[10px] font-mono-tabular font-semibold text-emerald-300 shrink-0">
                                  [daily_bonus · credits]
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--color-text-dim)] font-mono-tabular">
                              {formatDateTime(ts)}
                              {tx.roomCode ? ` · Стол ${tx.roomCode}` : ''}
                              {' · '}
                              <span className={isCoinTx ? 'text-amber-300' : 'text-emerald-300/90'}>
                                {isCoinTx ? 'coins' : 'credits'}
                              </span>
                            </div>
                          </div>
                          <div className="text-right shrink-0 font-mono-tabular">
                            <div
                              className={`font-bold ${
                                tx.signedDelta > 0
                                  ? isCoinTx
                                    ? 'text-amber-300'
                                    : 'text-[#4ade80]'
                                  : tx.signedDelta < 0
                                  ? 'text-[#f87171]'
                                  : 'text-[var(--color-text-secondary)]'
                              }`}
                            >
                              {tx.signedDelta > 0
                                ? `+${fmtTx(tx.signedDelta)}`
                                : fmtTx(tx.signedDelta)}
                            </div>
                            {afterBalanceLabel && (
                              <div className="text-[11px] text-[var(--color-text-dim)]">
                                {afterBalanceLabel}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : selectedPlayerRooms.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--color-text-dim)]">
                  Онлайн-матчей у этого игрока пока не найдено.
                </div>
              ) : (
                <div className="divide-y divide-[var(--color-border-subtle)] max-h-60 overflow-y-auto">
                  {selectedPlayerRooms.map((r) => {
                    const statusMeta = getRoomStatusLabel(r.status);
                    const roomStake = r.stake ?? 0;
                    return (
                      <div
                        key={r.roomCode}
                        className="py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-[var(--color-text)]">
                            <span className="font-mono-tabular text-[var(--color-accent)]">
                              {r.roomCode}
                            </span>{' '}
                            · {r.mode === 'short' ? 'Короткие' : 'Длинные'} ·{' '}
                            {roomStake > 0 ? `Ставка ${formatCredits(roomStake)}` : 'Бесплатный'}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)]">
                            Счёт: Белые {r.scores.white} : {r.scores.black} Чёрные
                          </div>
                        </div>
                        <span className={`font-semibold ${statusMeta.className}`}>
                          {statusMeta.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {spectatingRoomCode && (
        <SpectatorBoardView
          roomCode={spectatingRoomCode}
          initialRoom={rooms.find((r) => r.roomCode === spectatingRoomCode) ?? null}
          walletMap={walletMap}
          defaultRakePercent={economyConfig.rakePercent}
          boardTheme={boardTheme}
          isAdmin={true}
          adminUid={currentUid}
          onBackToAdmin={() => setSpectatingRoomCode(null)}
        />
      )}
    </main>
  );
};
