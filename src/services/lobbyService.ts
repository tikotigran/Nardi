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
import { PlayerReaction, sanitizeRoomReactions } from '../game/reactions';
import { timeoutCurrentMatch } from './matchService';
import {
  ACTIVE_ROOM_TTL_MS,
  FirestoreRoomDoc,
  HOST_ONLINE_TIMEOUT_MS,
  LocalRoomStateSnapshot,
  OnlineMovePushResult,
  OnlineRoundResolutionResult,
  REMATCH_OFFER_TIMEOUT_MS,
  ReconnectCleanupCandidate,
  RoomSnapshotMeta,
  WAITING_ROOM_TTL_MS,
  abandonOnlineRoom,
  buildNewOnlineRoomPayload,
  buildReopenedWaitingRoomPatch,
  buildSanitizedPlayer,
  claimOnlineTimeoutVictory,
  classifyActiveRoomForReconnect,
  clearOnlinePlayerDisconnected,
  closeOrDeleteFinishedFreeOnlineRoom,
  closeStaleWaitingRoom,
  createOnlineRoom,
  deleteWaitingOnlineRoom,
  extractTimestampMs,
  fetchOnlineRoomDoc,
  findActiveOnlineRoomForUser,
  firestoreDocToRoomState,
  getOppositeSide,
  getRoomHostLastSeenMs,
  hasOpenGuestSlot,
  isRoomExpired,
  isRoomHostOnline,
  isRoomStale,
  joinOnlineRoomByCode,
  listOpenOnlineRooms,
  listRawOpenOnlineRooms,
  markOnlinePlayerDisconnected,
  markOnlineRematchTimeout,
  pickMostRecentActiveRoom,
  pushActiveOnlineRoomHeartbeat,
  pushOnlineMove,
  pushOnlineNextRoundOrRematch,
  pushOnlineRoundResolution,
  pushWaitingHostHeartbeat,
  reopenFreeOnlineRoomToWaiting,
  resetOnlineOpeningTie,
  sanitizeRematchOffer,
  sendOnlineRoomReaction,
  setOnlineRematchNextRoomCode,
  submitOnlineOpeningDie,
  subscribeToOnlineRoom,
  subscribeToOpenOnlineRooms,
  voteOnlineRematch,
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

export function isTableOpenInLobby(
  table: OnlineTableDoc,
  nowMs: number = Date.now()
): boolean {
  return (
    table.status === 'waiting' &&
    table.isPublic !== false &&
    hasOpenGuestSlot(table) &&
    !isRoomExpired(table, nowMs) &&
    !isRoomStale(table, nowMs) &&
    isRoomHostOnline(table, nowMs)
  );
}

function getTableOrderTimestampMs(table: OnlineTableDoc): number {
  return (
    extractTimestampMs(table.createdAt) ??
    extractTimestampMs(table.createdAtMs) ??
    extractTimestampMs(table.updatedAt) ??
    getRoomHostLastSeenMs(table) ??
    0
  );
}

export interface LobbyTableDiagnostic {
  id: string;
  status: string;
  isPrivate: boolean;
  isPublic: boolean;
  opponent: string;
  mode: string;
  playersCount: number;
  maxPlayers: number;
  creatorUid: string;
  guestUid: string | null;
  updatedAtMs: number | null;
  heartbeatMs: number | null;
  expiresAtMs: number | null;
  visible: boolean;
  reasons: string[];
}

export function inspectLobbyTableVisibility(
  table: OnlineTableDoc,
  filter: LobbyModeFilter,
  nowMs: number = Date.now()
): LobbyTableDiagnostic {
  const reasons: string[] = [];
  if (table.status !== 'waiting') {
    reasons.push(`status=${table.status}`);
  }
  if (table.isPublic === false) {
    reasons.push('isPrivate=true');
  }
  if (!hasOpenGuestSlot(table)) {
    reasons.push(`guest_occupied(${table.guestUid})`);
  }
  const expiresAtMs =
    extractTimestampMs(table.expiresAt) ??
    extractTimestampMs(table.expiresAtMs);
  if (isRoomExpired(table, nowMs)) {
    const pastSec =
      expiresAtMs !== null ? Math.round((nowMs - expiresAtMs) / 1000) : null;
    reasons.push(pastSec !== null ? `expired(${pastSec}s ago)` : 'expired');
  }
  const heartbeatMs = getRoomHostLastSeenMs(table);
  const updatedAtMs =
    extractTimestampMs(table.updatedAt) ??
    extractTimestampMs(table.updatedAtMs);
  if (isRoomStale(table, nowMs)) {
    const ageSec =
      heartbeatMs !== null ? Math.round((nowMs - heartbeatMs) / 1000) : null;
    reasons.push(ageSec !== null ? `stale(${ageSec}s)` : 'stale');
  } else if (!isRoomHostOnline(table, nowMs)) {
    const ageSec =
      heartbeatMs !== null ? Math.round((nowMs - heartbeatMs) / 1000) : null;
    reasons.push(
      ageSec !== null ? `host_offline(${ageSec}s)` : 'host_offline(no_ts)'
    );
  }
  if (filter !== 'all' && table.mode !== filter) {
    reasons.push(`mode=${table.mode}!=${filter}`);
  }
  const hostPresent = table.hostUid ? 1 : 0;
  const guestPresent = hasOpenGuestSlot(table) ? 0 : 1;
  return {
    id: table.roomCode || table.roomId || 'unknown',
    status: String(table.status ?? 'unknown'),
    isPrivate: table.isPublic === false,
    isPublic: table.isPublic !== false,
    opponent: String(table.boardState?.config?.opponent ?? 'online'),
    mode: String(table.mode ?? 'unknown'),
    playersCount: hostPresent + guestPresent,
    maxPlayers: 2,
    creatorUid: String(table.hostUid ?? ''),
    guestUid: table.guestUid ?? null,
    updatedAtMs,
    heartbeatMs,
    expiresAtMs,
    visible: reasons.length === 0,
    reasons,
  };
}

export function filterOpenTablesByMode(
  tables: OnlineTableDoc[],
  filter: LobbyModeFilter,
  nowMs: number = Date.now()
): OnlineTableDoc[] {
  const open = tables.filter((t) => isTableOpenInLobby(t, nowMs));
  const sorted = [...open].sort(
    (a, b) => getTableOrderTimestampMs(b) - getTableOrderTimestampMs(a)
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
      table.lastHeartbeatAtMs ??
      table.hostLastSeenMs ??
      table.updatedAtMs ??
      table.createdAtMs ??
      nowMs;
    const isExpiredWaiting =
      table.status === 'waiting' &&
      (nowMs - updated > WAITING_TTL_MS || isRoomExpired(table, nowMs));
    if (isExpiredWaiting) {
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
    lastHeartbeatAtMs: nowMs,
    expiresAtMs: nowMs + WAITING_ROOM_TTL_MS,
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
  if (existing.status !== 'waiting' || !hasOpenGuestSlot(existing)) {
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
    lastHeartbeatAtMs: nowMs,
    expiresAtMs: nowMs + ACTIVE_ROOM_TTL_MS,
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
      lastHeartbeatAtMs: nowMs,
      expiresAtMs: nowMs + WAITING_ROOM_TTL_MS,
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

export async function listRawOpenTables(
  transport: LobbyTransportKind
): Promise<OnlineTableDoc[]> {
  if (transport === 'firebase') {
    return listRawOpenOnlineRooms();
  }
  const map = readLocalTableMap();
  return Object.values(map);
}

export async function listOpenTables(
  transport: LobbyTransportKind
): Promise<OnlineTableDoc[]> {
  if (transport === 'firebase') {
    return listOpenOnlineRooms();
  }
  const map = readLocalTableMap();
  return Object.values(map).filter(
    (t) =>
      t.status === 'waiting' &&
      t.isPublic !== false &&
      hasOpenGuestSlot(t)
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
      (t) =>
        t.status === 'waiting' &&
        t.isPublic !== false &&
        hasOpenGuestSlot(t)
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
  onUpdate: (table: OnlineTableDoc | null, meta?: RoomSnapshotMeta) => void,
  onError?: (err: Error) => void
): () => void {
  if (transport === 'firebase') {
    return subscribeToOnlineRoom(tableId, onUpdate, onError);
  }

  const emit = () => {
    const map = readLocalTableMap();
    onUpdate(map[tableId] ?? null, { fromCache: false, hasPendingWrites: false });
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
): Promise<OnlineMovePushResult> {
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
  if (!existing) {
    return { applied: false, reason: 'not_found', serverStatus: null };
  }
  if (existing.status !== 'playing') {
    return { applied: false, reason: 'room_inactive', serverStatus: existing.status };
  }
  const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
  const nextMoveSeq = Math.max(
    Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
    Math.max(0, Math.round(boardState.moveSeq ?? 0))
  );
  const boardWithSeq: GameState = { ...boardState, moveSeq: nextMoveSeq };
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState: boardWithSeq,
      turnDeadline,
      turnStartedAtMs: clockMeta?.resetTurnClock
        ? clockMeta.turnStartedAtMs ?? Date.now()
        : existing.turnStartedAtMs ?? null,
      reserveBankMs: clockMeta?.reserveBankMs ?? existing.reserveBankMs,
      stateVersion: nextStateVersion,
      moveSeq: nextMoveSeq,
      updatedAtMs: Date.now(),
    },
  });
  return {
    applied: true,
    serverStatus: existing.status,
    stateVersion: nextStateVersion,
    moveSeq: nextMoveSeq,
  };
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

  const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
  const nextMoveSeq = Math.max(
    Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
    Math.max(0, Math.round(nextBoard.moveSeq ?? 0))
  );
  const boardWithSeq: GameState = { ...nextBoard, moveSeq: nextMoveSeq };
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState: boardWithSeq,
      turnDeadline: nextDeadline,
      turnStartedAtMs: shouldResetClock ? nowMs : existing.turnStartedAtMs ?? null,
      stateVersion: nextStateVersion,
      moveSeq: nextMoveSeq,
      updatedAtMs: nowMs,
    },
  });
  return boardWithSeq;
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
  const nextBoard = resetOpeningTie(curBoard);
  const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
  const nextMoveSeq = Math.max(
    Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
    Math.max(0, Math.round(nextBoard.moveSeq ?? 0))
  );
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState: { ...nextBoard, moveSeq: nextMoveSeq },
      turnDeadline: null,
      turnStartedAtMs: null,
      stateVersion: nextStateVersion,
      moveSeq: nextMoveSeq,
      updatedAtMs: Date.now(),
    },
  });
}

export async function pushTableRoundResolution(
  transport: LobbyTransportKind,
  tableId: string,
  room: RoomState
): Promise<OnlineRoundResolutionResult> {
  if (transport === 'firebase') {
    return pushOnlineRoundResolution(tableId, room);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing) {
    return { applied: false, alreadyFinished: true, serverStatus: null };
  }
  if (
    (existing.status !== 'playing' && existing.status !== 'round_over') ||
    existing.payoutSettled
  ) {
    return {
      applied: false,
      alreadyFinished: true,
      serverStatus: existing.status,
      stateVersion: Math.max(0, Math.round(existing.stateVersion ?? 0)),
    };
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

  const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
  const nextMoveSeq = Math.max(
    Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
    Math.max(0, Math.round(room.boardState.moveSeq ?? 0))
  );
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState: { ...room.boardState, moveSeq: nextMoveSeq },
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
      ...(room.rematchOffer !== undefined
        ? { rematchOffer: room.rematchOffer ? { ...room.rematchOffer } : null }
        : {}),
      rakeAmount,
      winAmount,
      payoutSettled,
      payoutWinnerUid,
      stateVersion: nextStateVersion,
      moveSeq: nextMoveSeq,
      updatedAtMs: Date.now(),
    },
  });
  return {
    applied: true,
    alreadyFinished: false,
    serverStatus: nextStatus,
    stateVersion: nextStateVersion,
  };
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
  if (
    !existing ||
    (existing.status !== 'playing' && existing.status !== 'round_over') ||
    existing.payoutSettled
  ) {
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

  const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
  const nextMoveSeq = Math.max(
    Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
    Math.max(0, Math.round(nextRoom.boardState.moveSeq ?? 0))
  );
  const updated: OnlineTableDoc & { updatedAtMs?: number } = {
    ...existing,
    boardState: { ...nextRoom.boardState, moveSeq: nextMoveSeq },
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
    stateVersion: nextStateVersion,
    moveSeq: nextMoveSeq,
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
  const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
  const nextMoveSeq = Math.max(
    Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
    Math.max(0, Math.round(room.boardState.moveSeq ?? 0))
  );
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
      boardState: { ...room.boardState, moveSeq: nextMoveSeq },
      turnDeadline: room.turnDeadline,
      turnStartedAtMs: room.turnStartedAtMs ?? nowMs,
      stateVersion: nextStateVersion,
      moveSeq: nextMoveSeq,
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

export async function pushActiveTableHeartbeat(
  transport: LobbyTransportKind,
  tableId: string,
  localRoomState?: LocalRoomStateSnapshot,
  side?: Player
): Promise<void> {
  if (transport === 'firebase') {
    return pushActiveOnlineRoomHeartbeat(tableId, localRoomState, side);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || (existing.status !== 'playing' && existing.status !== 'round_over')) {
    return;
  }
  const nowMs = Date.now();
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      ...(side === 'white' || side === 'black'
        ? {
            playerLastSeenMs: {
              white: existing.playerLastSeenMs?.white ?? null,
              black: existing.playerLastSeenMs?.black ?? null,
              [side]: nowMs,
            },
          }
        : {}),
      lastHeartbeatAtMs: nowMs,
      expiresAtMs: nowMs + ACTIVE_ROOM_TTL_MS,
      updatedAtMs: nowMs,
    },
  });
}

export async function closeOrDeleteFinishedFreeTable(
  transport: LobbyTransportKind,
  tableId: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  if (transport === 'firebase') {
    return closeOrDeleteFinishedFreeOnlineRoom(tableId, localRoomState);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || normalizeStake(existing.stake ?? 0) > 0) return;
  if (
    existing.status === 'waiting' ||
    existing.status === 'match_over' ||
    existing.status === 'abandoned' ||
    existing.status === 'cancelled'
  ) {
    const next = { ...current };
    delete next[tableId];
    writeLocalTableMap(next);
  }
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

export async function fetchTableDoc(
  transport: LobbyTransportKind,
  tableId: string
): Promise<OnlineTableDoc | null> {
  if (transport === 'firebase') {
    return fetchOnlineRoomDoc(tableId);
  }
  const map = readLocalTableMap();
  return map[tableId] ?? null;
}

export async function findActiveTableForUser(
  transport: LobbyTransportKind,
  actorId: string,
  profileActiveMatchId?: string | null
): Promise<{
  room: OnlineTableDoc | null;
  staleActiveMatchId: boolean;
  cleanupCandidates: ReconnectCleanupCandidate[];
}> {
  if (transport === 'firebase') {
    return findActiveOnlineRoomForUser(actorId, profileActiveMatchId);
  }
  const cleanUid = (actorId || '').trim();
  if (!cleanUid) {
    return { room: null, staleActiveMatchId: false, cleanupCandidates: [] };
  }
  const map = readLocalTableMap();
  const nowMs = Date.now();
  const hint = (profileActiveMatchId || '').trim().toUpperCase();
  const seen = new Set<string>();
  const reconnectable: OnlineTableDoc[] = [];
  const cleanupCandidates: ReconnectCleanupCandidate[] = [];

  const classify = (docData: OnlineTableDoc) => {
    const key = docData.roomCode.toUpperCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    const status = classifyActiveRoomForReconnect(docData, cleanUid, nowMs);
    if (status.kind === 'reconnectable') {
      reconnectable.push(docData);
    } else if (status.kind === 'expired_timeout') {
      cleanupCandidates.push({
        room: docData,
        kind: 'expired_timeout',
        losingSide: status.losingSide,
        reason: status.reason,
      });
    } else if (status.kind === 'dead_abandoned') {
      cleanupCandidates.push({
        room: docData,
        kind: 'dead_abandoned',
        reason: status.reason,
      });
    }
  };

  if (hint && map[hint]) {
    const hinted = map[hint];
    const hintStatus = classifyActiveRoomForReconnect(hinted, cleanUid, nowMs);
    classify(hinted);
    if (hintStatus.kind === 'reconnectable') {
      return { room: hinted, staleActiveMatchId: false, cleanupCandidates };
    }
  }
  for (const docData of Object.values(map)) {
    classify(docData);
  }
  const best = pickMostRecentActiveRoom(reconnectable, cleanUid, nowMs);
  return {
    room: best,
    staleActiveMatchId: Boolean(hint) && !best,
    cleanupCandidates,
  };
}

export async function markPlayerDisconnected(
  transport: LobbyTransportKind,
  tableId: string,
  side: Player,
  disconnectedAtMs: number = Date.now(),
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  if (transport === 'firebase') {
    return markOnlinePlayerDisconnected(tableId, side, disconnectedAtMs, localRoomState);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || (existing.status !== 'playing' && existing.status !== 'round_over')) {
    return;
  }
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      disconnectedAt: {
        white: existing.disconnectedAt?.white ?? null,
        black: existing.disconnectedAt?.black ?? null,
        [side]: Math.round(disconnectedAtMs),
      },
      updatedAtMs: Date.now(),
    },
  });
}

export async function clearPlayerDisconnected(
  transport: LobbyTransportKind,
  tableId: string,
  side: Player,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  if (transport === 'firebase') {
    return clearOnlinePlayerDisconnected(tableId, side, localRoomState);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || (existing.status !== 'playing' && existing.status !== 'round_over')) {
    return;
  }
  const nowMs = Date.now();
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      disconnectedAt: {
        white: existing.disconnectedAt?.white ?? null,
        black: existing.disconnectedAt?.black ?? null,
        [side]: null,
      },
      playerLastSeenMs: {
        white: existing.playerLastSeenMs?.white ?? null,
        black: existing.playerLastSeenMs?.black ?? null,
        [side]: nowMs,
      },
      lastHeartbeatAtMs: nowMs,
      expiresAtMs: nowMs + ACTIVE_ROOM_TTL_MS,
      updatedAtMs: nowMs,
    },
  });
}

export async function voteTableRematch(
  transport: LobbyTransportKind,
  tableId: string,
  side: Player,
  vote: 'yes' | 'no',
  nowMs: number = Date.now()
): Promise<OnlineTableDoc | null> {
  if (transport === 'firebase') {
    return voteOnlineRematch(tableId, side, vote, nowMs);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || existing.status !== 'match_over') return existing ?? null;
  const prevOffer = sanitizeRematchOffer(existing.rematchOffer) ?? {
    votes: { white: null, black: null },
    expiresAtMs: nowMs + REMATCH_OFFER_TIMEOUT_MS,
    outcome: 'pending' as const,
    nextRoomCode: null,
  };
  if (prevOffer.outcome && prevOffer.outcome !== 'pending') {
    return existing;
  }
  const nextVotes = {
    white: prevOffer.votes?.white ?? null,
    black: prevOffer.votes?.black ?? null,
    [side]: vote,
  };
  const bothYes = nextVotes.white === 'yes' && nextVotes.black === 'yes';
  const anyNo = nextVotes.white === 'no' || nextVotes.black === 'no';
  const stake = normalizeStake(existing.stake ?? 0);

  if (bothYes && stake === 0 && existing.guestUid) {
    const restarted: OnlineTableDoc & { updatedAtMs?: number } = {
      ...existing,
      status: 'playing',
      scores: { white: 0, black: 0 },
      roundNumber: 1,
      seriesNumber: Math.max(1, Math.round(existing.seriesNumber ?? 1)) + 1,
      marsCount: { white: 0, black: 0 },
      lastRoundResult: null,
      nextRoundStarter: null,
      boardState: buildReopenedWaitingRoomPatch(existing, nowMs).boardState!,
      turnDeadline: nowMs + existing.turnDurationSec * 1000,
      turnStartedAtMs: nowMs,
      winReason: null,
      disconnectedAt: { white: null, black: null },
      rematchOffer: null,
      updatedAtMs: nowMs,
    };
    writeLocalTableMap({ ...current, [tableId]: restarted });
    return restarted;
  }

  const nextOffer = {
    votes: nextVotes,
    expiresAtMs: prevOffer.expiresAtMs ?? nowMs + REMATCH_OFFER_TIMEOUT_MS,
    outcome: anyNo ? ('declined' as const) : bothYes ? ('accepted' as const) : ('pending' as const),
    nextRoomCode: prevOffer.nextRoomCode ?? null,
  };
  const updated: OnlineTableDoc & { updatedAtMs?: number } = {
    ...existing,
    rematchOffer: nextOffer,
    updatedAtMs: nowMs,
  };
  writeLocalTableMap({ ...current, [tableId]: updated });
  return updated;
}

export async function markTableRematchTimeout(
  transport: LobbyTransportKind,
  tableId: string,
  nowMs: number = Date.now()
): Promise<OnlineTableDoc | null> {
  if (transport === 'firebase') {
    return markOnlineRematchTimeout(tableId, nowMs);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || existing.status !== 'match_over') return existing ?? null;
  const prevOffer = sanitizeRematchOffer(existing.rematchOffer);
  if (prevOffer?.outcome && prevOffer.outcome !== 'pending') {
    return existing;
  }
  const nextOffer = {
    votes: prevOffer?.votes ?? { white: null, black: null },
    expiresAtMs: prevOffer?.expiresAtMs ?? nowMs,
    outcome: 'timeout' as const,
    nextRoomCode: prevOffer?.nextRoomCode ?? null,
  };
  const updated: OnlineTableDoc & { updatedAtMs?: number } = {
    ...existing,
    rematchOffer: nextOffer,
    updatedAtMs: nowMs,
  };
  writeLocalTableMap({ ...current, [tableId]: updated });
  return updated;
}

export async function setTableRematchNextRoomCode(
  transport: LobbyTransportKind,
  tableId: string,
  nextRoomCode: string
): Promise<void> {
  if (transport === 'firebase') {
    return setOnlineRematchNextRoomCode(tableId, nextRoomCode);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || existing.status !== 'match_over') return;
  const prevOffer = sanitizeRematchOffer(existing.rematchOffer) ?? {
    votes: { white: 'yes', black: 'yes' },
    expiresAtMs: null,
    outcome: 'accepted' as const,
    nextRoomCode: null,
  };
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      rematchOffer: {
        ...prevOffer,
        outcome: 'accepted',
        nextRoomCode: nextRoomCode.trim().toUpperCase(),
      },
      updatedAtMs: Date.now(),
    },
  });
}

export async function reopenFreeTableToWaiting(
  transport: LobbyTransportKind,
  tableId: string,
  nowMs: number = Date.now()
): Promise<OnlineTableDoc | null> {
  if (transport === 'firebase') {
    return reopenFreeOnlineRoomToWaiting(tableId, nowMs);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || normalizeStake(existing.stake ?? 0) > 0) {
    return existing ?? null;
  }
  if (existing.status !== 'match_over') {
    return existing;
  }
  const patch = buildReopenedWaitingRoomPatch(existing, nowMs);
  const updated: OnlineTableDoc & { updatedAtMs?: number } = {
    ...existing,
    ...patch,
    updatedAtMs: nowMs,
  };
  writeLocalTableMap({ ...current, [tableId]: updated });
  return updated;
}

export async function sendTableReaction(
  transport: LobbyTransportKind,
  tableId: string,
  side: Player,
  reaction: PlayerReaction
): Promise<void> {
  if (transport === 'firebase') {
    return sendOnlineRoomReaction(tableId, side, reaction);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing) return;
  const prevReactions = sanitizeRoomReactions(existing.reactions);
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      reactions: {
        ...prevReactions,
        [side]: reaction,
      },
      updatedAtMs: Date.now(),
    },
  });
}


