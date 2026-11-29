import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  Globe,
  Layers,
  LogIn,
  Plus,
  RefreshCw,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import {
  GameConfig,
  GameMode,
  LobbyModeFilter,
  LobbyTransportKind,
  PlayerProfile,
  ScoringMode,
  TableColorChoice,
  TargetScore,
} from '../game/types';
import { OnlineTableDoc, filterOpenTablesByMode } from '../services/lobbyService';
import { AvatarDisplay } from './AvatarDisplay';

interface OnlineLobbyScreenProps {
  profile: PlayerProfile;
  authUser: User | null;
  authError: string | null;
  transport: LobbyTransportKind;
  currentActorId: string;
  tables: OnlineTableDoc[];
  loadingTables: boolean;
  busy: boolean;
  error: string | null;
  nowMs?: number;
  defaultConfig: GameConfig;
  onBackToMenu: () => void;
  onOpenAccount: () => void;
  onSignInGoogle: () => Promise<void>;
  onRefreshTables: () => Promise<void>;
  onCreateTable: (params: {
    mode: GameMode;
    targetScore: TargetScore;
    scoringMode: ScoringMode;
    colorChoice: TableColorChoice;
  }) => Promise<void>;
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

function getFormatLabel(targetScore: TargetScore): string {
  if (targetScore === 1) return '1 игра';
  return `До ${targetScore}`;
}

export const OnlineLobbyScreen: React.FC<OnlineLobbyScreenProps> = ({
  profile,
  authUser,
  authError,
  transport,
  currentActorId,
  tables,
  loadingTables,
  busy,
  error,
  nowMs,
  defaultConfig,
  onBackToMenu,
  onOpenAccount,
  onSignInGoogle,
  onRefreshTables,
  onCreateTable,
  onJoinTable,
}) => {
  const [filter, setFilter] = useState<LobbyModeFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);

  const [newMode, setNewMode] = useState<GameMode>(defaultConfig.mode);
  const [newTarget, setNewTarget] = useState<TargetScore>(
    defaultConfig.targetScore ?? 1
  );
  const [newScoring, setNewScoring] = useState<ScoringMode>(
    defaultConfig.scoringMode ?? 'wins'
  );
  const [newColor, setNewColor] = useState<TableColorChoice>('auto');

  const visibleTables = useMemo(
    () => filterOpenTablesByMode(tables, filter, nowMs ?? Date.now()),
    [tables, filter, nowMs]
  );

  const handleOpenCreate = () => {
    setNewMode(defaultConfig.mode);
    setNewTarget(defaultConfig.targetScore ?? 1);
    setNewScoring(defaultConfig.scoringMode ?? 'wins');
    setCreateOpen(true);
  };

  const handleConfirmCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreateTable({
      mode: newMode,
      targetScore: newTarget,
      scoringMode: newScoring,
      colorChoice: newColor,
    });
    setCreateOpen(false);
  };

  return (
    <main
      className="min-h-screen w-full wood-table-bg px-4 py-5 sm:px-8 sm:py-7 flex flex-col"
      data-testid="online-lobby-screen"
    >
      <div className="max-w-5xl w-full mx-auto flex-1 flex flex-col gap-5">
        {/* Top Bar (3 zones) */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 px-4 py-3 sm:px-5 shadow-lg">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToMenu}
              data-testid="lobby-back-menu-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#4e3421] bg-[#241810] hover:bg-[#322116] text-xs sm:text-sm font-semibold text-[#f3ead8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-[#d4a359]" />
              <span>В меню</span>
            </button>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#faf2e4] whitespace-nowrap">
              Лобби столов
            </h1>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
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
              <span className="max-w-[120px] truncate">{profile.name}</span>
              <UserCog className="w-3.5 h-3.5 text-[#d4a359]" />
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleOpenCreate}
              data-testid="open-create-table-btn"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-50 text-xs sm:text-sm font-bold text-[#1a1008] shadow-[0_8px_22px_rgba(212,163,89,0.24)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Создать стол</span>
            </button>
          </div>
        </header>

        {/* Connection Mode Notice + Filters Toolbar */}
        <section className="rounded-2xl border border-[#4a311e] bg-[#1a110b]/95 p-4 sm:p-5 space-y-4 shadow-xl flex-1 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-[#342215]">
            {/* Mode Filters */}
            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#120b07] border border-[#3a2618] self-start"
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

              {!authUser && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => void onSignInGoogle()}
                    data-testid="lobby-google-signin-btn"
                    className="inline-flex items-center gap-1 font-semibold text-[#e5b869] hover:text-[#f5d597] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Войти через Google</span>
                  </button>
                </>
              )}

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
              <h2 className="font-display text-2xl font-bold text-[#faf2e4]">
                {filter === 'all'
                  ? 'Свободных столов пока нет'
                  : 'Нет столов в этом режиме'}
              </h2>
              <p className="mt-1.5 text-sm text-[#bfa98a] max-w-md">
                Создайте свой стол — он сразу появится в списке у других
                игроков{transport === 'local-tabs' ? ' (в соседних вкладках)' : ''}.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={handleOpenCreate}
                data-testid="empty-create-table-btn"
                className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Создать стол</span>
              </button>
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

                return (
                  <article
                    key={table.roomCode}
                    data-testid="open-table-card"
                    data-table-mode={table.mode}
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
                          {hostSide === 'white' ? 'Играет белыми' : 'Играет чёрными'}
                        </div>
                        <div
                          className="mt-1 font-mono-tabular text-[11px] font-semibold tracking-wider text-[#bfa98a]"
                          data-testid="table-room-code"
                        >
                          Стол {table.roomCode}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#362417]">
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
                        disabled={busy || isOwnTable}
                        onClick={() => void onJoinTable(table.roomCode)}
                        data-testid="join-table-btn"
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:bg-[#332216] disabled:text-[#9c8467] text-xs sm:text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>
                          {isOwnTable ? 'Ваш стол' : 'Войти за стол'}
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

      {/* Create Table Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-table-title"
          data-testid="create-table-modal"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#6e4c2e] bg-[#1d130d] text-[#f3ead8] p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-[#342215]">
              <div className="flex items-center gap-2.5">
                <Layers className="w-5 h-5 text-[#e5b869]" />
                <h2
                  id="create-table-title"
                  className="font-display text-2xl font-bold text-[#faf2e4]"
                >
                  Создать стол
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Закрыть"
                className="p-1.5 rounded-lg border border-[#3e2919] bg-[#261910] hover:bg-[#332216] text-[#cbb699] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleConfirmCreate(e)} className="mt-4 space-y-4">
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
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-[#4a311f] bg-[#241810] hover:bg-[#312016] text-xs sm:text-sm font-semibold text-[#dfcfae] transition-colors whitespace-nowrap cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="confirm-create-table-btn"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-50 text-xs sm:text-sm font-bold text-[#1a1008] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Создать и войти</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
};
