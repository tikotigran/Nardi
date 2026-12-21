import { User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  PlatformLedgerEntry,
  GameMode,
  GameState,
  LobbyModeFilter,
  LobbyTransportKind,
  MatchPlayer,
  Player,
  PlayerProfile,
  RoomState,
  ScoringMode,
  TableColorChoice,
  TargetScore,
} from '../game/types';
import { resetOpeningTie, submitOpeningDie } from '../game/rules';
import { timeoutCurrentMatch } from './matchService';
import {
  FirestoreRoomDoc,
  HOST_ONLINE_TIMEOUT_MS,
  LocalRoomStateSnapshot,
  abandonOnlineRoom,
  buildNewOnlineRoomPayload,
  buildSanitizedPlayer,
  claimOnlineTimeoutVictory,
  closeStaleWaitingRoom,
  createOnlineRoom,
  deleteWaitingOnlineRoom,
  firestoreDocToRoomState,
  getOppositeSide,
  isRoomHostOnline,
  isRoomStale,
  joinOnlineRoomByCode,
  listOpenOnlineRooms,
  pushOnlineMove,
  pushOnlineNextRoundOrRematch,
  pushOnlineRoundResolution,
  pushWaitingHostHeartbeat,
  resetOnlineOpeningTie,
  submitOnlineOpeningDie,
  subscribeToOnlineRoom,
  subscribeToOpenOnlineRooms,
} from './onlineRoomService';
import {
  DEFAULT_RAKE_PERCENT,
  calculateMatchSettlement,
  normalizeStake,
  validateTableStake,
} from './walletLogic';
import {
  lockLocalWalletStake,
  readLocalEconomyConfig,
  refundLocalWalletStake,
  settleLocalMatchWallets,
} from './walletService';
import {
  getTelegramActorId,
  getTelegramUserContext,
  isTelegramMiniApp,
  resolveCanonicalPlayerId,
} from './telegramAuth';

export type OnlineTableDoc = FirestoreRoomDoc;

const LOCAL_TABLES_KEY = 'narde_lobby_tables_v1';
const LOCAL_PLATFORM_LEDGER_KEY = 'narde_platform_ledger_v1';
const TAB_ACTOR_KEY = 'narde_tab_actor_v1';
const BROADCAST_CHANNEL_NAME = 'narde_lobby_channel_v1';
const WAITING_TTL_MS = HOST_ONLINE_TIMEOUT_MS;
const ABANDONED_TTL_MS = 2 * 60 * 1000;
let inMemoryFallbackActorId: string | null = null;

function appendLocalPlatformLedger(entry: PlatformLedgerEntry): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(LOCAL_PLATFORM_LEDGER_KEY);
    const list: PlatformLedgerEntry[] = raw ? JSON.parse(raw) : [];
    if (list.some((item) => item.entryId === entry.entryId)) return;
    window.localStorage.setItem(
      LOCAL_PLATFORM_LEDGER_KEY,
      JSON.stringify([entry, ...list].slice(0, 200))
    );
  } catch {
    // Ignore storage errors
  }
}

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig &&
      firebaseConfig.apiKey &&
      firebaseConfig.projectId &&
      firebaseConfig.firestoreDatabaseId
  );
}

export function getLobbyTransportKind(
  authUser: User | null
): LobbyTransportKind {
  if (isFirebaseConfigured() && authUser) {
    return 'firebase';
  }
  return 'local-tabs';
}

export function getSessionActorId(authUser: User | null): string {
  const miniApp = typeof window !== 'undefined' && isTelegramMiniApp();
  const tgUser = miniApp ? getTelegramUserContext() : null;
  const canonical = resolveCanonicalPlayerId({
    authUid: authUser?.uid ?? null,
    isAnonymous: authUser?.isAnonymous,
    isMiniApp: miniApp,
    telegramUserId: tgUser?.id ?? null,
  });
  if (canonical) {
    return canonical;
  }
  if (typeof window === 'undefined') {
    return 'guest_ssr';
  }
  if (miniApp) {
    if (tgUser?.id) {
      return getTelegramActorId(tgUser.id);
    }
    if (!inMemoryFallbackActorId) {
      inMemoryFallbackActorId = `tg_guest_${Math.random().toString(36).slice(2, 10)}`;
    }
    return inMemoryFallbackActorId;
  }
  try {
    const existing = window.sessionStorage.getItem(TAB_ACTOR_KEY);
    if (existing) return existing;
    const created = `guest_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(TAB_ACTOR_KEY, created);
    return created;
  } catch {
    if (!inMemoryFallbackActorId) {
      inMemoryFallbackActorId = `guest_${Math.random().toString(36).slice(2, 10)}`;
    }
    return inMemoryFallbackActorId;
  }
}

export function filterOpenTablesByMode(
  tables: OnlineTableDoc[],
  filter: LobbyModeFilter,
  nowMs: number = Date.now()
): OnlineTableDoc[] {
  const open = tables.filter(
    (t) =>
      t.status === 'waiting' &&
      t.guestUid === null &&
      !isRoomStale(t, nowMs) &&
      isRoomHostOnline(t, nowMs)
  );
  const sorted = [...open].sort(
    (a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0)
  );
  if (filter === 'all') return sorted;
  return sorted.filter((t) => t.mode === filter);
}

export type LocalTableMap = Record<
  string,
  OnlineTableDoc & { updatedAtMs?: number }
>;

export function pruneStaleLocalTables(
  map: LocalTableMap,
  nowMs: number = Date.now(),
  onPrunedWaitingTable?: (table: OnlineTableDoc) => void
): LocalTableMap {
  const next: LocalTableMap = {};
  for (const [id, table] of Object.entries(map)) {
    const updated =
      table.hostLastSeenMs ?? table.updatedAtMs ?? table.createdAtMs ?? nowMs;
    if (table.status === 'waiting' && nowMs - updated > WAITING_TTL_MS) {
      if (onPrunedWaitingTable) {
        onPrunedWaitingTable(table);
      }
      continue;
    }
    if (
      (table.status === 'abandoned' || table.status === 'cancelled') &&
      nowMs - updated > ABANDONED_TTL_MS
    ) {
      continue;
    }
    next[id] = table;
  }
  return next;
}

export function createLocalTableInMap(
  map: LocalTableMap,
  params: {
    mode: GameMode;
    targetScore: TargetScore;
    scoringMode: ScoringMode;
    colorChoice: TableColorChoice;
    stake?: number;
    rakePercent?: number;
    profile: PlayerProfile;
    hostUid: string;
  },
  nowMs: number = Date.now()
): { nextMap: LocalTableMap; table: OnlineTableDoc } {
  const cleaned = pruneStaleLocalTables(map, nowMs);
  const payload: OnlineTableDoc & { updatedAtMs?: number } = {
    ...buildNewOnlineRoomPayload({
      mode: params.mode,
      targetScore: params.targetScore,
      scoringMode: params.scoringMode,
      colorChoice: params.colorChoice,
      stake: params.stake,
      rakePercent: params.rakePercent,
      profile: params.profile,
      hostUid: params.hostUid,
      isPublic: true,
    }),
    hostLastSeenMs: nowMs,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  return {
    nextMap: {
      ...cleaned,
      [payload.roomCode]: payload,
    },
    table: payload,
  };
}

export function joinLocalTableInMap(
  map: LocalTableMap,
  params: {
    tableId: string;
    profile: PlayerProfile;
    guestUid: string;
  },
  nowMs: number = Date.now()
): {
  nextMap: LocalTableMap;
  result: { kind: 'joined' | 'reconnected' | 'waiting_own'; room: OnlineTableDoc };
} {
  const existing = map[params.tableId];
  if (!existing) {
    throw new Error('Этот стол уже закрыт или удалён.');
  }
  if (existing.status === 'abandoned' || existing.status === 'cancelled') {
    throw new Error('Этот стол уже закрыт.');
  }
  if (
    existing.status === 'waiting' &&
    existing.hostUid !== params.guestUid &&
    !isRoomHostOnline(existing, nowMs)
  ) {
    throw new Error('Создатель стола вышел из сети — стол закрыт.');
  }
  const cleaned = pruneStaleLocalTables(map, nowMs);
  if (existing.hostUid === params.guestUid) {
    if (existing.status === 'waiting') {
      throw new Error('Нельзя войти за свой собственный стол с этого же аккаунта');
    }
    return {
      nextMap: cleaned,
      result: {
        kind: 'reconnected',
        room: existing,
      },
    };
  }
  if (existing.guestUid === params.guestUid) {
    return {
      nextMap: cleaned,
      result: { kind: 'reconnected', room: existing },
    };
  }
  if (existing.status !== 'waiting' || existing.guestUid !== null) {
    throw new Error('За этим столом уже играют два игрока.');
  }

  const hostSide: Player = existing.hostSide === 'black' ? 'black' : 'white';
  const guestSide: Player = getOppositeSide(hostSide);
  const guestPlayer = buildSanitizedPlayer(
    params.profile,
    guestSide,
    params.guestUid
  );
  const updatedPlayers: Record<Player, MatchPlayer> =
    guestSide === 'black'
      ? { white: existing.players.white, black: guestPlayer }
      : { white: guestPlayer, black: existing.players.black };

  const stake = normalizeStake(existing.stake ?? 0);
  const updated: OnlineTableDoc & { updatedAtMs?: number } = {
    ...existing,
    guestUid: params.guestUid,
    players: updatedPlayers,
    status: 'playing',
    pot: stake * 2,
    turnDeadline: nowMs + existing.turnDurationSec * 1000,
    turnStartedAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  return {
    nextMap: {
      ...cleaned,
      [params.tableId]: updated,
    },
    result: { kind: 'joined', room: updated },
  };
}

export function removeOrAbandonLocalTableInMap(
  map: LocalTableMap,
  tableId: string,
  mode: 'delete_waiting' | 'abandon_active',
  nowMs: number = Date.now()
): LocalTableMap {
  const cleaned = pruneStaleLocalTables(map, nowMs);
  const existing = cleaned[tableId];
  if (!existing) return cleaned;

  if (mode === 'delete_waiting' || existing.status === 'waiting') {
    const copy = { ...cleaned };
    delete copy[tableId];
    return copy;
  }

  return {
    ...cleaned,
    [tableId]: {
      ...existing,
      status: 'abandoned',
      turnDeadline: null,
      turnStartedAtMs: null,
      updatedAtMs: nowMs,
    },
  };
}

export function touchLocalTableHeartbeatInMap(
  map: LocalTableMap,
  tableId: string,
  nowMs: number = Date.now()
): LocalTableMap {
  const existing = map[tableId];
  if (!existing || existing.status !== 'waiting') return map;
  return {
    ...map,
    [tableId]: {
      ...existing,
      hostLastSeenMs: nowMs,
      updatedAtMs: nowMs,
    },
  };
}

// --- Local browser storage & BroadcastChannel bus ---

const localTabListeners = new Set<() => void>();
let sharedChannel: BroadcastChannel | null = null;

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!sharedChannel) {
    sharedChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    sharedChannel.onmessage = () => {
      localTabListeners.forEach((cb) => cb());
    };
  }
  return sharedChannel;
}

function readLocalTableMap(): LocalTableMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_TABLES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as LocalTableMap;
    if (!parsed || typeof parsed !== 'object') return {};
    return pruneStaleLocalTables(parsed, Date.now(), (expiredTable) => {
      const stake = normalizeStake(expiredTable.stake ?? 0);
      if (stake > 0) {
        refundLocalWalletStake({
          uid: expiredTable.hostUid,
          stake,
          roomCode: expiredTable.roomCode,
        });
      }
    });
  } catch {
    return {};
  }
}

function writeLocalTableMap(map: LocalTableMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_TABLES_KEY, JSON.stringify(map));
    getBroadcastChannel()?.postMessage({ type: 'tables_updated', ts: Date.now() });
    localTabListeners.forEach((cb) => cb());
  } catch {
    // Ignore storage quota errors
  }
}

function subscribeLocalBus(listener: () => void): () => void {
  localTabListeners.add(listener);
  getBroadcastChannel();

  const onStorage = (e: StorageEvent) => {
    if (e.key === LOCAL_TABLES_KEY) {
      listener();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    localTabListeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

// --- Unified Lobby & Table API ---

export async function listOpenTables(
  transport: LobbyTransportKind
): Promise<OnlineTableDoc[]> {
  if (transport === 'firebase') {
    return listOpenOnlineRooms();
  }
  const map = readLocalTableMap();
  return Object.values(map).filter(
    (t) => t.status === 'waiting' && t.guestUid === null
  );
}

export function subscribeToOpenTables(
  transport: LobbyTransportKind,
  onUpdate: (tables: OnlineTableDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (transport === 'firebase') {
    return subscribeToOpenOnlineRooms(onUpdate, onError);
  }

  const emit = () => {
    const map = readLocalTableMap();
    const open = Object.values(map).filter(
      (t) => t.status === 'waiting' && t.guestUid === null
    );
    onUpdate(open);
  };

  emit();
  return subscribeLocalBus(emit);
}

export async function createLobbyTable(params: {
  transport: LobbyTransportKind;
  mode: GameMode;
  targetScore: TargetScore;
  scoringMode: ScoringMode;
  colorChoice: TableColorChoice;
  stake?: number;
  rakePercent?: number;
  profile: PlayerProfile;
  hostUid: string;
}): Promise<OnlineTableDoc> {
  const stake = normalizeStake(params.stake ?? 0);
  const stakeError = validateTableStake(stake);
  if (stakeError) {
    throw new Error(stakeError);
  }
  if (params.transport === 'firebase') {
    return createOnlineRoom({
      mode: params.mode,
      targetScore: params.targetScore,
      scoringMode: params.scoringMode,
      colorChoice: params.colorChoice,
      stake,
      rakePercent: params.rakePercent,
      profile: params.profile,
      hostUid: params.hostUid,
      isPublic: true,
    });
  }

  const current = readLocalTableMap();
  const resolvedRake = params.rakePercent ?? readLocalEconomyConfig().rakePercent;
  const { nextMap, table } = createLocalTableInMap(current, {
    mode: params.mode,
    targetScore: params.targetScore,
    scoringMode: params.scoringMode,
    colorChoice: params.colorChoice,
    stake,
    rakePercent: resolvedRake,
    profile: params.profile,
    hostUid: params.hostUid,
  });
  if (stake > 0) {
    lockLocalWalletStake({
      uid: params.hostUid,
      stake,
      roomCode: table.roomCode,
      role: 'host',
    });
  }
  writeLocalTableMap(nextMap);
  return table;
}

export async function joinLobbyTable(params: {
  transport: LobbyTransportKind;
  tableId: string;
  profile: PlayerProfile;
  guestUid: string;
}): Promise<{ kind: 'joined' | 'reconnected' | 'waiting_own'; room: OnlineTableDoc }> {
  if (params.transport === 'firebase') {
    return joinOnlineRoomByCode({
      roomCode: params.tableId,
      profile: params.profile,
      guestUid: params.guestUid,
    });
  }

  const current = readLocalTableMap();
  try {
    const { nextMap, result } = joinLocalTableInMap(current, {
      tableId: params.tableId,
      profile: params.profile,
      guestUid: params.guestUid,
    });
    const stake = normalizeStake(result.room.stake ?? 0);
    if (result.kind === 'joined' && stake > 0) {
      lockLocalWalletStake({
        uid: params.guestUid,
        stake,
        roomCode: result.room.roomCode,
        role: 'guest',
      });
    }
    writeLocalTableMap(nextMap);
    return result;
  } catch (err) {
    const pruned = pruneStaleLocalTables(current, Date.now(), (expired) => {
      const stake = normalizeStake(expired.stake ?? 0);
      if (stake > 0) {
        refundLocalWalletStake({
          uid: expired.hostUid,
          stake,
          roomCode: expired.roomCode,
        });
      }
    });
    if (Object.keys(pruned).length !== Object.keys(current).length) {
      writeLocalTableMap(pruned);
    }
    throw err;
  }
}

export function subscribeToTable(
  transport: LobbyTransportKind,
  tableId: string,
  onUpdate: (table: OnlineTableDoc | null) => void,
  onError?: (err: Error) => void
): () => void {
  if (transport === 'firebase') {
    return subscribeToOnlineRoom(tableId, onUpdate, onError);
  }

  const emit = () => {
    const map = readLocalTableMap();
    onUpdate(map[tableId] ?? null);
  };
  emit();
  return subscribeLocalBus(emit);
}

export async function pushTableMove(
  transport: LobbyTransportKind,
  tableId: string,
  boardState: GameState,
  turnDeadline: number | null,
  localRoomState?: LocalRoomStateSnapshot,
  clockMeta?: {
    resetTurnClock?: boolean;
    turnStartedAtMs?: number | null;
    reserveBankMs?: Record<Player, number>;
  }
): Promise<void> {
  if (transport === 'firebase') {
    return pushOnlineMove(
      tableId,
      boardState,
      turnDeadline,
      localRoomState,
      clockMeta
    );
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || existing.status === 'abandoned' || existing.status === 'cancelled') return;
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState,
      turnDeadline,
      turnStartedAtMs: clockMeta?.resetTurnClock
        ? clockMeta.turnStartedAtMs ?? Date.now()
        : existing.turnStartedAtMs ?? null,
      reserveBankMs: clockMeta?.reserveBankMs ?? existing.reserveBankMs,
      updatedAtMs: Date.now(),
    },
  });
}

export async function submitTableOpeningDie(
  transport: LobbyTransportKind,
  tableId: string,
  side: Player,
  dieValue: number,
  localRoomState?: LocalRoomStateSnapshot
): Promise<GameState | null> {
  if (transport === 'firebase') {
    return submitOnlineOpeningDie(tableId, side, dieValue, localRoomState);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || existing.status !== 'playing') return null;

  const prevOpening = existing.boardState.openingRoll;
  const nextBoard = submitOpeningDie(existing.boardState, side, dieValue);
  if (nextBoard === existing.boardState) {
    return existing.boardState;
  }

  const nextOpening = nextBoard.openingRoll;
  const openingClockStarted =
    existing.boardState.turnPhase === 'opening_roll' &&
    nextBoard.turnPhase === 'opening_roll' &&
    Boolean(nextOpening) &&
    !nextOpening?.isTie &&
    (prevOpening?.whiteDie ?? null) === null &&
    (prevOpening?.blackDie ?? null) === null &&
    ((nextOpening?.whiteDie ?? null) !== null ||
      (nextOpening?.blackDie ?? null) !== null);

  const shouldResetClock = nextBoard.turnPhase === 'moving' || openingClockStarted;
  const nowMs = Date.now();
  const nextDeadline = shouldResetClock
    ? Math.round(nowMs + existing.turnDurationSec * 1000)
    : existing.turnDeadline;

  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState: nextBoard,
      turnDeadline: nextDeadline,
      turnStartedAtMs: shouldResetClock ? nowMs : existing.turnStartedAtMs ?? null,
      updatedAtMs: nowMs,
    },
  });
  return nextBoard;
}

export async function resetTableOpeningTie(
  transport: LobbyTransportKind,
  tableId: string,
  expectedAttempt: number,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  if (transport === 'firebase') {
    return resetOnlineOpeningTie(tableId, expectedAttempt, localRoomState);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || existing.status !== 'playing') return;
  const curBoard = existing.boardState;
  if (
    curBoard.turnPhase !== 'opening_roll' ||
    !curBoard.openingRoll?.isTie ||
    (curBoard.openingRoll.attempt ?? 1) !== expectedAttempt
  ) {
    return;
  }
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState: resetOpeningTie(curBoard),
      turnDeadline: null,
      turnStartedAtMs: null,
      updatedAtMs: Date.now(),
    },
  });
}

export async function pushTableRoundResolution(
  transport: LobbyTransportKind,
  tableId: string,
  room: RoomState
): Promise<void> {
  if (transport === 'firebase') {
    return pushOnlineRoundResolution(tableId, room);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (
    !existing ||
    (existing.status !== 'playing' && existing.status !== 'round_over') ||
    existing.payoutSettled
  ) {
    return;
  }
  const nextStatus =
    room.status === 'round_over' || room.status === 'match_over'
      ? room.status
      : existing.status;

  const stake = normalizeStake(existing.stake ?? 0);
  const pot = existing.pot ?? stake * 2;
  const rakePercent = existing.rakePercent ?? DEFAULT_RAKE_PERCENT;

  let rakeAmount = existing.rakeAmount ?? 0;
  let winAmount = existing.winAmount ?? 0;
  let payoutSettled = Boolean(existing.payoutSettled);
  let payoutWinnerUid = existing.payoutWinnerUid ?? null;

  if (nextStatus === 'match_over' && stake > 0 && existing.guestUid) {
    const winnerSide: Player =
      room.scores.white >= room.scores.black ? 'white' : 'black';
    const winnerUid =
      winnerSide === existing.hostSide ? existing.hostUid : existing.guestUid;
    const loserUid =
      winnerUid === existing.hostUid ? existing.guestUid : existing.hostUid;
    const settled = settleLocalMatchWallets({
      roomCode: existing.roomCode,
      winnerUid,
      loserUid,
      stake,
      pot,
      rakePercent,
    });
    rakeAmount = settled.rake;
    winAmount = settled.winAmount;
    payoutSettled = true;
    payoutWinnerUid = winnerUid;
    const hostSide: Player = existing.hostSide === 'black' ? 'black' : 'white';
    const guestSide = getOppositeSide(hostSide);
    const hostName = existing.players?.[hostSide]?.name || 'Игрок 1';
    const guestName = existing.players?.[guestSide]?.name || 'Игрок 2';
    appendLocalPlatformLedger({
      entryId: existing.roomCode,
      roomCode: existing.roomCode,
      mode: existing.mode,
      stake,
      pot,
      rakePercent,
      rakeAmount: settled.rake,
      winAmount: settled.winAmount,
      hostUid: existing.hostUid,
      guestUid: existing.guestUid,
      hostName,
      guestName,
      winnerUid,
      winnerName: winnerUid === existing.hostUid ? hostName : guestName,
      winReason:
        room.winReason === 'timeout' || room.winReason === 'surrender'
          ? room.winReason
          : 'board_win',
      createdAtMs: Date.now(),
    });
  }

  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState: room.boardState,
      turnDeadline: room.turnDeadline,
      turnStartedAtMs: null,
      reserveBankMs: room.reserveBankMs ?? existing.reserveBankMs,
      status: nextStatus,
      roundNumber: Math.max(1, Math.round(room.roundNumber)),
      seriesNumber: Math.max(1, Math.round(room.seriesNumber ?? existing.seriesNumber ?? 1)),
      marsCount: room.marsCount ?? existing.marsCount ?? { white: 0, black: 0 },
      scores: room.scores,
      lastRoundResult: room.lastRoundResult
        ? { ...room.lastRoundResult }
        : null,
      nextRoundStarter: room.nextRoundStarter ?? null,
      winReason: room.winReason ?? null,
      rakeAmount,
      winAmount,
      payoutSettled,
      payoutWinnerUid,
      updatedAtMs: Date.now(),
    },
  });
}

export async function claimTimeoutVictory(
  transport: LobbyTransportKind,
  tableId: string,
  losingSide: Player
): Promise<OnlineTableDoc | null> {
  if (transport === 'firebase') {
    return claimOnlineTimeoutVictory(tableId, losingSide);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || existing.status !== 'playing' || existing.payoutSettled) {
    return existing ?? null;
  }

  const roomState = firestoreDocToRoomState(existing, existing.hostUid);
  const nextRoom = timeoutCurrentMatch(roomState, losingSide);
  if (nextRoom.status !== 'match_over') {
    return existing;
  }

  const stake = normalizeStake(existing.stake ?? 0);
  const pot = existing.pot ?? stake * 2;
  const rakePercent = existing.rakePercent ?? DEFAULT_RAKE_PERCENT;

  let rakeAmount = 0;
  let winAmount = 0;
  let payoutSettled = false;
  let payoutWinnerUid: string | null = null;

  if (stake > 0 && existing.guestUid) {
    const winnerSide: Player = losingSide === 'white' ? 'black' : 'white';
    const winnerUid =
      winnerSide === existing.hostSide ? existing.hostUid : existing.guestUid;
    const loserUid =
      winnerUid === existing.hostUid ? existing.guestUid : existing.hostUid;
    const settled = settleLocalMatchWallets({
      roomCode: existing.roomCode,
      winnerUid,
      loserUid,
      stake,
      pot,
      rakePercent,
    });
    rakeAmount = settled.rake;
    winAmount = settled.winAmount;
    payoutSettled = true;
    payoutWinnerUid = winnerUid;
    const hostSide: Player = existing.hostSide === 'black' ? 'black' : 'white';
    const guestSide = getOppositeSide(hostSide);
    const hostName = existing.players?.[hostSide]?.name || 'Игрок 1';
    const guestName = existing.players?.[guestSide]?.name || 'Игрок 2';
    appendLocalPlatformLedger({
      entryId: existing.roomCode,
      roomCode: existing.roomCode,
      mode: existing.mode,
      stake,
      pot,
      rakePercent,
      rakeAmount: settled.rake,
      winAmount: settled.winAmount,
      hostUid: existing.hostUid,
      guestUid: existing.guestUid,
      hostName,
      guestName,
      winnerUid,
      winnerName: winnerUid === existing.hostUid ? hostName : guestName,
      winReason: 'timeout',
      createdAtMs: Date.now(),
    });
  } else {
    const settlement = calculateMatchSettlement(pot, 0);
    rakeAmount = settlement.rake;
    winAmount = settlement.winAmount;
  }

  const updated: OnlineTableDoc & { updatedAtMs?: number } = {
    ...existing,
    boardState: nextRoom.boardState,
    turnDeadline: null,
    turnStartedAtMs: null,
    status: 'match_over',
    roundNumber: Math.max(1, Math.round(nextRoom.roundNumber)),
    seriesNumber: Math.max(1, Math.round(nextRoom.seriesNumber ?? existing.seriesNumber ?? 1)),
    marsCount: nextRoom.marsCount ?? existing.marsCount ?? { white: 0, black: 0 },
    scores: nextRoom.scores,
    lastRoundResult: nextRoom.lastRoundResult
      ? { ...nextRoom.lastRoundResult }
      : null,
    nextRoundStarter: nextRoom.nextRoundStarter ?? null,
    winReason: 'timeout',
    rakeAmount,
    winAmount,
    payoutSettled,
    payoutWinnerUid,
    updatedAtMs: Date.now(),
  };

  writeLocalTableMap({
    ...current,
    [tableId]: updated,
  });
  return updated;
}

export async function pushTableNextRoundOrRematch(
  transport: LobbyTransportKind,
  tableId: string,
  room: RoomState
): Promise<void> {
  if (transport === 'firebase') {
    return pushOnlineNextRoundOrRematch(tableId, room);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || existing.status === 'abandoned' || existing.status === 'cancelled') return;
  if ((existing.stake ?? 0) > 0 && existing.status === 'match_over') {
    return;
  }
  if (
    existing.status === 'playing' &&
    existing.roundNumber === room.roundNumber
  ) {
    return;
  }
  const nowMs = Date.now();
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      status: 'playing',
      scores: room.scores,
      roundNumber: room.roundNumber,
      seriesNumber: Math.max(1, Math.round(room.seriesNumber ?? existing.seriesNumber ?? 1)),
      marsCount: room.marsCount ?? { white: 0, black: 0 },
      lastRoundResult: null,
      nextRoundStarter: room.nextRoundStarter ?? null,
      boardState: room.boardState,
      turnDeadline: room.turnDeadline,
      turnStartedAtMs: room.turnStartedAtMs ?? nowMs,
      updatedAtMs: nowMs,
    },
  });
}

export async function cancelWaitingTable(
  transport: LobbyTransportKind,
  tableId: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  if (transport === 'firebase') {
    return deleteWaitingOnlineRoom(tableId, localRoomState);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (existing && existing.status === 'waiting') {
    const stake = normalizeStake(existing.stake ?? 0);
    if (stake > 0) {
      refundLocalWalletStake({
        uid: existing.hostUid,
        stake,
        roomCode: existing.roomCode,
      });
    }
  }
  const nextMap = removeOrAbandonLocalTableInMap(
    current,
    tableId,
    'delete_waiting'
  );
  writeLocalTableMap(nextMap);
}

export async function abandonTable(
  transport: LobbyTransportKind,
  tableId: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  if (transport === 'firebase') {
    return abandonOnlineRoom(tableId, localRoomState);
  }
  const current = readLocalTableMap();
  const nextMap = removeOrAbandonLocalTableInMap(
    current,
    tableId,
    'abandon_active'
  );
  writeLocalTableMap(nextMap);
}

export async function pushWaitingTableHeartbeat(
  transport: LobbyTransportKind,
  tableId: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  if (transport === 'firebase') {
    return pushWaitingHostHeartbeat(tableId, localRoomState);
  }
  const current = readLocalTableMap();
  const nextMap = touchLocalTableHeartbeatInMap(current, tableId);
  writeLocalTableMap(nextMap);
}

export async function closeStaleWaitingTable(
  transport: LobbyTransportKind,
  tableId: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  if (transport === 'firebase') {
    return closeStaleWaitingRoom(tableId, localRoomState);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (existing && existing.status === 'waiting') {
    const stake = normalizeStake(existing.stake ?? 0);
    if (stake > 0) {
      refundLocalWalletStake({
        uid: existing.hostUid,
        stake,
        roomCode: existing.roomCode,
      });
    }
  }
  const nextMap = removeOrAbandonLocalTableInMap(
    current,
    tableId,
    'delete_waiting'
  );
  writeLocalTableMap(nextMap);
}
