import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BookOpen,
  Coins,
  Cpu,
  Globe,
  Layers,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  AIDifficulty,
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
import { OnlineTableDoc, filterOpenTablesByMode } from '../services/lobbyService';
import {
  DEFAULT_RAKE_PERCENT,
  STAKE_PRESETS,
  calculateMatchSettlement,
  formatCoins,
  normalizeStake,
} from '../services/walletLogic';
import { AvatarDisplay } from './AvatarDisplay';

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
  onOpenAccount: () => void;
  onOpenWallet: () => void;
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

const TARGET_OPTIONS: { value: TargetScore; label: string }[] = [
  { value: 1, label: '1 игра' },
  { value: 3, label: 'До 3' },
  { value: 5, label: 'До 5' },
];

const COLOR_OPTIONS: { value: TableColorChoice; label: string }[] = [
  { value: 'auto', label: 'Авто' },
  { value: 'white', label: 'Белые' },
  { value: 'black', label: 'Чёрные' },
];

const AI_DIFFICULTY_OPTIONS: { value: AIDifficulty; label: string }[] = [
  { value: 'easy', label: 'Лёгкий' },
  { value: 'medium', label: 'Средний' },
  { value: 'hard', label: 'Высокий' },
];

function getFormatLabel(targetScore: TargetScore): string {
  if (targetScore === 1) return '1 игра';
  return `До ${targetScore}`;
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
  onOpenAccount,
  onOpenWallet,
  onOpenAdmin,
  onOpenAuth,
  onSignOutGoogle,
  onOpenRules,
  onRefreshTables,
  onCreateTable,
  onStartBotMatch,
  onJoinTable,
}) => {
  const [filter, setFilter] = useState<LobbyModeFilter>('all');
  const [setupTargetKind, setSetupTargetKind] = useState<'online' | 'ai' | null>(
    null
  );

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

  const visibleTables = useMemo(
    () => filterOpenTablesByMode(tables, filter, nowMs ?? Date.now()),
    [tables, filter, nowMs]
  );

  const activeRakePercent = economyConfig?.rakePercent ?? DEFAULT_RAKE_PERCENT;
  const isBanned = profile.isBanned === true;

  const normalizedStake = normalizeStake(newStake);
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
    setNewStake(0);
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

    if (insufficientCreateBalance) {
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
      className="min-h-screen w-full wood-table-bg px-4 py-5 sm:px-8 sm:py-7 flex flex-col"
      data-testid="online-lobby-screen"
    >
      <div className="max-w-5xl w-full mx-auto flex-1 flex flex-col gap-5">
        {/* Top Bar (3 zones: Brand — Nav/Cabinet — Primary CTA) */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 px-4 py-3 sm:px-5 shadow-lg">
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <svg
              viewBox="0 0 56 56"
              className="w-9 h-9 shrink-0"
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
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#faf2e4] whitespace-nowrap">
              НАРДЫ
            </h1>
          </div>

          <nav className="flex items-center gap-2 sm:gap-3 flex-wrap">
            <button
              type="button"
              onClick={onOpenRules}
              data-testid="lobby-rules-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#4b3320] bg-[#22170f] hover:bg-[#2d1e13] text-xs font-semibold text-[#ecdcc4] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#d4a359]" />
              <span>Правила</span>
            </button>

            <button
              type="button"
              onClick={onOpenWallet}
              data-testid="lobby-wallet-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#5f4124] bg-[#261a10] hover:bg-[#332215] text-xs font-bold text-[#f3d48c] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5 text-[#e5b869]" />
              <span className="font-mono-tabular" data-testid="lobby-wallet-balance">
                {formatCoins(wallet.balance)}
              </span>
              <span className="hidden lg:inline text-[11px] font-semibold text-[#bfa98a]">
                · Кошелёк
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenAccount}
              data-testid="lobby-account-shortcut-btn"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#4b3320] bg-[#22170f] hover:bg-[#2d1e13] text-xs font-semibold text-[#ecdcc4] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <AvatarDisplay
                avatar={profile.avatar}
                name={profile.name}
                size="sm"
              />
              <span className="max-w-[110px] truncate">{profile.name}</span>
              <span className="hidden sm:inline text-[#bfa98a] font-mono-tabular">
                · {profile.rating}
              </span>
              <UserCog className="w-3.5 h-3.5 text-[#d4a359]" />
              <span className="hidden md:inline text-[#e5b869]">Кабинет</span>
            </button>

            {isAdmin && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                data-testid="admin-panel-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#72512f] bg-[#2c1d11] hover:bg-[#3a2617] text-xs font-bold text-[#e5b869] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Админ-панель</span>
              </button>
            )}

            {authUser ? (
              <button
                type="button"
                onClick={() => void onSignOutGoogle()}
                data-testid="lobby-logout-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] text-xs font-semibold text-[#fca5a5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Выйти</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                data-testid="lobby-google-signin-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#72512f] bg-[#2e1f14] hover:bg-[#3c291b] text-xs font-semibold text-[#f5d597] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Войти</span>
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => openSetupModal('ai')}
              data-testid="open-bot-match-btn"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#624328] bg-[#2b1c12] hover:bg-[#3a2618] disabled:opacity-50 text-xs sm:text-sm font-semibold text-[#faf2e4] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Cpu className="w-4 h-4 text-[#d4a359]" />
              <span>Играть с ботом</span>
            </button>

            <button
              type="button"
              disabled={busy || isBanned}
              onClick={() => openSetupModal('online')}
              data-testid="open-create-table-btn"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-50 text-xs sm:text-sm font-bold text-[#1a1008] shadow-[0_8px_22px_rgba(212,163,89,0.24)] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" />
              <span>Создать стол</span>
            </button>
          </div>
        </header>

        {/* Lobby Workspace: Open Tables + Mode Filter */}
        <section className="rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-4 sm:p-5 space-y-4 shadow-xl flex-1 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-[#342215]">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#faf2e4] whitespace-nowrap">
                Онлайн-лобби
              </h2>

              {/* Mode Filters */}
              <div
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#120b07] border border-[#3a2618]"
                role="group"
                aria-label="Фильтр столов по режиму"
              >
                {(
                  [
                    { id: 'all', label: 'Все столы' },
                    { id: 'short', label: 'Короткие' },
                    { id: 'long', label: 'Длинные' },
                  ] as { id: LobbyModeFilter; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFilter(item.id)}
                    data-lobby-filter={item.id}
                    className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filter === item.id
                        ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
                        : 'text-[#bca587] hover:text-[#faf2e4] border border-transparent'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Clean Metadata & Refresh */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#bfa98a]">
              <span className="tabular-nums">
                Открыто столов: {visibleTables.length}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {transport === 'firebase'
                  ? 'Облачное лобби'
                  : 'Локальные вкладки'}
              </span>

              <button
                type="button"
                onClick={() => void onRefreshTables()}
                disabled={loadingTables}
                data-testid="lobby-refresh-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#4c3320] bg-[#241810] hover:bg-[#312016] text-xs font-semibold text-[#f3ead8] transition-colors whitespace-nowrap cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#d4a359] ${
                    loadingTables ? 'animate-spin' : ''
                  }`}
                />
                <span>Обновить</span>
              </button>
            </div>
          </div>

          {isBanned && (
            <div
              className="rounded-xl border border-[#6b342e] bg-[#2a1513] px-4 py-3 text-xs text-[#fca5a5]"
              data-testid="lobby-banned-banner"
            >
              Ваш аккаунт заблокирован для участия в онлайн-матчах.
              {profile.bannedReason ? ` Причина: ${profile.bannedReason}` : ''}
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

          {/* Open Tables Grid */}
          {visibleTables.length === 0 ? (
            <div
              className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4"
              data-testid="lobby-empty-state"
            >
              <div className="w-14 h-14 rounded-2xl bg-[#261910] border border-[#4c3422] flex items-center justify-center mb-3.5">
                <Users className="w-7 h-7 text-[#d4a359]" />
              </div>
              <h3 className="font-display text-2xl font-bold text-[#faf2e4]">
                {filter === 'all'
                  ? 'Свободных столов пока нет'
                  : 'Нет столов в этом режиме'}
              </h3>
              <p className="mt-1.5 text-sm text-[#bfa98a] max-w-md">
                Создайте онлайн-стол для игры с соперником или запустите партию против ИИ прямо сейчас.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={busy || isBanned}
                  onClick={() => openSetupModal('online')}
                  data-testid="empty-create-table-btn"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-50 text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                >
                  <Plus className="w-4 h-4" />
                  <span>Создать стол</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openSetupModal('ai')}
                  data-testid="empty-play-bot-btn"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#5d4024] bg-[#261910] hover:bg-[#332216] text-sm font-semibold text-[#faf2e4] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Cpu className="w-4 h-4 text-[#d4a359]" />
                  <span>Играть с ботом</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              className="grid grid-cols-1 md:grid-cols-2 gap-3.5"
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
                            Рейтинг {creator.rating}
                            {creator.country ? ` · ${creator.country}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0 whitespace-nowrap">
                        <div className="text-xs text-[#d4a359] font-semibold">
                          {hostSide === 'white'
                            ? 'Играет белыми'
                            : 'Играет чёрными'}
                        </div>
                        <div
                          className="mt-1 font-mono-tabular text-[11px] font-semibold tracking-wider text-[#bfa98a]"
                          data-testid="table-room-code"
                        >
                          Стол {table.roomCode}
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
                            ? `Ставка: ${formatCoins(tableStake)}`
                            : 'Бесплатный стол'}
                        </span>
                      </div>
                      {tableStake > 0 ? (
                        <div className="text-[11px] text-[#bfa98a] font-mono-tabular">
                          Банк: {formatCoins(tableStake * 2)} · 45с + 90с
                        </div>
                      ) : (
                        <div className="text-[11px] text-[#8e7456]">
                          Без списания монет
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[#362417]">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#dfd1bc]">
                        <span className="font-semibold text-[#faf2e4]">
                          {table.mode === 'short'
                            ? 'Короткие нарды'
                            : 'Длинные нарды'}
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
                                ? 'по победам'
                                : 'обычная / марс'}
                            </span>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={
                          busy || isBanned || isOwnTable || insufficientJoinBalance
                        }
                        onClick={() => void onJoinTable(table.roomCode)}
                        data-testid="join-table-btn"
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:bg-[#332216] disabled:text-[#9c8467] text-xs sm:text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>
                          {isOwnTable
                            ? 'Ваш стол'
                            : insufficientJoinBalance
                            ? `Нужно ${formatCoins(tableStake)}`
                            : tableStake > 0
                            ? `Войти за ${formatCoins(tableStake)}`
                            : 'Войти за стол'}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Unified Match Setup Modal (Create Online Table or Play vs Bot) */}
      {setupTargetKind !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-table-title"
          data-testid="create-table-modal"
        >
          <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl border border-[#6e4c2e] bg-[#1d130d] text-[#f3ead8] p-5 sm:p-6 shadow-2xl">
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
                  {setupTargetKind === 'ai' ? 'Игра с ботом' : 'Создать стол'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSetupTargetKind(null)}
                aria-label="Закрыть"
                className="p-1.5 rounded-lg border border-[#3e2919] bg-[#261910] hover:bg-[#332216] text-[#cbb699] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Switch between Online Table and Bot Match inside the modal */}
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
                <span>Онлайн-стол</span>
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
                <span>Против ИИ</span>
              </button>
            </div>

            <form
              onSubmit={(e) => void handleConfirmSetup(e)}
              className="mt-4 space-y-4"
            >
              {/* Game Mode */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  Режим игры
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
                    Короткие нарды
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
                    Длинные нарды
                  </button>
                </div>
              </div>

              {/* Match Format */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  Формат матча
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {TARGET_OPTIONS.map((opt) => (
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
                  Подсчёт очков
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
                    По победам (1 очко)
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
                    Обычная / Марс (1 / 2 очка)
                  </button>
                </div>
              </div>

              {/* AI Difficulty (for Bot match) */}
              {setupTargetKind === 'ai' && (
                <div>
                  <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                    Сложность ИИ
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {AI_DIFFICULTY_OPTIONS.map((opt) => (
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

              {/* Stake Selection (for Online Table) */}
              {setupTargetKind === 'online' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold tracking-wider text-[#b99f7d]">
                      Ставка на матч
                    </span>
                    <span className="text-xs font-mono-tabular text-[#e5b869]">
                      Доступно: {formatCoins(wallet.balance)}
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
                        {preset === 0 ? 'Без ставки' : formatCoins(preset)}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label
                      htmlFor="stake-custom-input"
                      className="block text-[11px] font-medium text-[#9c8467] mb-1"
                    >
                      Или введите свою ставку (монет)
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

                  {insufficientCreateBalance && (
                    <p
                      className="text-xs font-semibold text-[#f87171]"
                      data-testid="stake-balance-error"
                    >
                      Недостаточно монет на балансе (доступно{' '}
                      {formatCoins(wallet.balance)}).
                    </p>
                  )}

                  {normalizedStake > 0 && !insufficientCreateBalance && (
                    <div
                      className="rounded-xl border border-[#452e1d] bg-[#140d09] p-3 space-y-1 text-xs"
                      data-testid="stake-preview-box"
                    >
                      <div className="flex items-center justify-between text-[#dfd1bc]">
                        <span>Общий банк (x2):</span>
                        <span className="font-mono-tabular font-bold text-[#faf2e4]">
                          {formatCoins(stakeSettlementPreview.pot)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#bfa98a]">
                        <span>Комиссия платформы ({activeRakePercent}%):</span>
                        <span className="font-mono-tabular">
                          {formatCoins(stakeSettlementPreview.rake)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[#86efac] font-semibold">
                        <span>Выигрыш победителя:</span>
                        <span className="font-mono-tabular">
                          {formatCoins(stakeSettlementPreview.winAmount)}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-[#2d1e13] text-[11px] text-[#9c8467]">
                        Таймер: 45с на ход + 90с резервный банк на матч
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Color Choice */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  Сторона / цвет
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {COLOR_OPTIONS.map((opt) => (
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
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={busy || insufficientCreateBalance}
                  data-testid="confirm-create-table-btn"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {setupTargetKind === 'ai' ? (
                    <>
                      <Cpu className="w-4 h-4" />
                      <span>Начать игру</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>
                        {normalizedStake > 0
                          ? `Создать за ${formatCoins(normalizedStake)}`
                          : 'Создать и войти'}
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
