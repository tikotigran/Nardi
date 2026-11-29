import { User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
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
import {
  FirestoreRoomDoc,
  HOST_ONLINE_TIMEOUT_MS,
  LocalRoomStateSnapshot,
  abandonOnlineRoom,
  buildNewOnlineRoomPayload,
  buildSanitizedPlayer,
  closeStaleWaitingRoom,
  createOnlineRoom,
  deleteWaitingOnlineRoom,
  getOppositeSide,
  isRoomHostOnline,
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

export type OnlineTableDoc = FirestoreRoomDoc;

const LOCAL_TABLES_KEY = 'narde_lobby_tables_v1';
const TAB_ACTOR_KEY = 'narde_tab_actor_v1';
const BROADCAST_CHANNEL_NAME = 'narde_lobby_channel_v1';
const WAITING_TTL_MS = HOST_ONLINE_TIMEOUT_MS;
const ABANDONED_TTL_MS = 2 * 60 * 1000;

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
  if (authUser?.uid) {
    return authUser.uid;
  }
  if (typeof window === 'undefined') {
    return 'guest_ssr';
  }
  try {
    const existing = window.sessionStorage.getItem(TAB_ACTOR_KEY);
    if (existing) return existing;
    const created = `guest_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(TAB_ACTOR_KEY, created);
    return created;
  } catch {
    return `guest_${Math.random().toString(36).slice(2, 10)}`;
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
  nowMs: number = Date.now()
): LocalTableMap {
  const next: LocalTableMap = {};
  for (const [id, table] of Object.entries(map)) {
    const updated =
      table.hostLastSeenMs ?? table.updatedAtMs ?? table.createdAtMs ?? nowMs;
    if (table.status === 'waiting' && nowMs - updated > WAITING_TTL_MS) {
      continue;
    }
    if (table.status === 'abandoned' && nowMs - updated > ABANDONED_TTL_MS) {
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
  if (existing.status === 'abandoned') {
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

  const updated: OnlineTableDoc & { updatedAtMs?: number } = {
    ...existing,
    guestUid: params.guestUid,
    players: updatedPlayers,
    status: 'playing',
    turnDeadline: nowMs + existing.turnDurationSec * 1000,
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
    return pruneStaleLocalTables(parsed);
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
  profile: PlayerProfile;
  hostUid: string;
}): Promise<OnlineTableDoc> {
  if (params.transport === 'firebase') {
    return createOnlineRoom({
      mode: params.mode,
      targetScore: params.targetScore,
      scoringMode: params.scoringMode,
      colorChoice: params.colorChoice,
      profile: params.profile,
      hostUid: params.hostUid,
      isPublic: true,
    });
  }

  const current = readLocalTableMap();
  const { nextMap, table } = createLocalTableInMap(current, {
    mode: params.mode,
    targetScore: params.targetScore,
    scoringMode: params.scoringMode,
    colorChoice: params.colorChoice,
    profile: params.profile,
    hostUid: params.hostUid,
  });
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
    writeLocalTableMap(nextMap);
    return result;
  } catch (err) {
    const pruned = pruneStaleLocalTables(current);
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
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  if (transport === 'firebase') {
    return pushOnlineMove(tableId, boardState, turnDeadline, localRoomState);
  }
  const current = readLocalTableMap();
  const existing = current[tableId];
  if (!existing || existing.status === 'abandoned') return;
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState,
      turnDeadline,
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

  const nextBoard = submitOpeningDie(existing.boardState, side, dieValue);
  if (nextBoard === existing.boardState) {
    return existing.boardState;
  }

  const nextDeadline =
    nextBoard.turnPhase === 'moving'
      ? Math.round(Date.now() + existing.turnDurationSec * 1000)
      : existing.turnDeadline;

  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState: nextBoard,
      turnDeadline: nextDeadline,
      updatedAtMs: Date.now(),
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
  if (!existing || existing.status !== 'playing') return;
  const nextStatus =
    room.status === 'round_over' || room.status === 'match_over'
      ? room.status
      : existing.status;
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      boardState: room.boardState,
      turnDeadline: room.turnDeadline,
      status: nextStatus,
      scores: room.scores,
      lastRoundResult: room.lastRoundResult
        ? { ...room.lastRoundResult }
        : null,
      nextRoundStarter: room.nextRoundStarter ?? null,
      updatedAtMs: Date.now(),
    },
  });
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
  if (!existing || existing.status === 'abandoned') return;
  if (
    existing.status === 'playing' &&
    existing.roundNumber === room.roundNumber
  ) {
    return;
  }
  writeLocalTableMap({
    ...current,
    [tableId]: {
      ...existing,
      status: 'playing',
      scores: room.scores,
      roundNumber: room.roundNumber,
      lastRoundResult: null,
      nextRoundStarter: room.nextRoundStarter ?? null,
      boardState: room.boardState,
      turnDeadline: room.turnDeadline,
      updatedAtMs: Date.now(),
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
  const nextMap = removeOrAbandonLocalTableInMap(
    current,
    tableId,
    'delete_waiting'
  );
  writeLocalTableMap(nextMap);
}
