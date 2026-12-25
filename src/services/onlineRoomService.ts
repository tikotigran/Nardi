import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  createInitialGameState,
  resetOpeningTie,
  submitOpeningDie,
} from '../game/rules';
import {
  AdminDiceRollMeta,
  GameConfig,
  GameMode,
  GameState,
  MatchPlayer,
  MatchWinReason,
  Player,
  PlayerAvatar,
  PlayerProfile,
  RematchOfferState,
  RematchVote,
  RoomState,
  RoundResult,
  ScoringMode,
  TableColorChoice,
  TargetScore,
  WalletDoc,
} from '../game/types';
import {
  PlayerReaction,
  RoomReactionsMap,
  sanitizeRoomReactions,
} from '../game/reactions';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  logFirestoreError,
} from '../firebase';
import {
  DEFAULT_TURN_DURATION_SEC,
  generateRoomCode,
  timeoutCurrentMatch,
} from './matchService';
import {
  DEFAULT_RAKE_PERCENT,
  PLATFORM_FEE_ENABLED,
  calculateMatchSettlement,
  createInitialReserveBankMs,
  formatCoins,
  getTurnDurationSecForStake,
  normalizeStake,
  validateTableStake,
} from './walletLogic';
import {
  getTelegramActorId,
  getTelegramUserContext,
  isTelegramActorId,
  resolveCurrentCanonicalActorId,
  resolvePlayerDisplayName,
} from './telegramAuth';
import {
  normalizeSeriesNumber,
  sanitizeMarsCount,
} from './playerStatsLogic';
import { ensureWalletInitialized } from './walletService';

export const HOST_ONLINE_TIMEOUT_MS = 90_000;
export const WAITING_ROOM_TTL_MS = 2 * 60 * 1000;
export const ACTIVE_ROOM_TTL_MS = 30 * 60 * 1000;
export const FINISHED_FREE_ROOM_TTL_MS = 5 * 60 * 1000;
export const STALE_ROOM_INACTIVITY_MS = 30 * 60 * 1000;
export const DISCONNECT_WAIT_TIMEOUT_MS = 3 * 60 * 1000;
export const RECONNECT_GRACE_PERIOD_MS = DISCONNECT_WAIT_TIMEOUT_MS;
export const REMATCH_OFFER_TIMEOUT_MS = 30 * 1000;

export interface LocalRoomStateSnapshot {
  hostUid?: string;
  guestUid?: string | null;
  status?: string;
  existingKeys?: string[];
  hostSide?: string;
}

export interface FirestoreFailureDetails {
  code: string | null;
  message: string;
}

export function extractFirestoreFailureDetails(
  error: unknown
): FirestoreFailureDetails {
  if (error && typeof error === 'object') {
    const rawCode =
      'code' in error && (error as { code?: unknown }).code != null
        ? String((error as { code?: unknown }).code)
        : null;
    if (error instanceof Error) {
      const trimmed = error.message.trim();
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try {
          const parsed = JSON.parse(trimmed) as {
            code?: unknown;
            error?: unknown;
          };
          const parsedCode =
            typeof parsed.code === 'string' && parsed.code.trim()
              ? parsed.code.trim()
              : rawCode;
          const parsedMsg =
            typeof parsed.error === 'string' && parsed.error.trim()
              ? parsed.error.trim()
              : error.message;
          return { code: parsedCode, message: parsedMsg };
        } catch {
          // Fall through to raw Error message
        }
      }
      return { code: rawCode, message: error.message };
    }
    return { code: rawCode, message: String(error) };
  }
  return { code: null, message: String(error) };
}

function logRoomWrite(
  _operation: 'setDoc' | 'updateDoc' | 'deleteDoc',
  _path: string,
  _payload: unknown,
  _localRoomState?: LocalRoomStateSnapshot
): void {
  // Structured error diagnostics are logged on actual failures via logFirestoreError.
}

export interface FirestoreRoomDoc {
  roomId: string;
  roomCode: string;
  hostUid: string;
  guestUid: string | null;
  hostSide: Player;
  colorChoice: TableColorChoice;
  isPublic: boolean;
  status:
    | 'waiting'
    | 'playing'
    | 'round_over'
    | 'match_over'
    | 'abandoned'
    | 'cancelled';
  mode: GameMode;
  targetScore: TargetScore;
  scoringMode: ScoringMode;
  players: Record<Player, MatchPlayer>;
  scores: Record<Player, number>;
  roundNumber: number;
  seriesNumber?: number;
  marsCount?: Record<Player, number>;
  lastRoundResult: RoundResult | null;
  nextRoundStarter?: Player | null;
  boardState: GameState;
  turnDeadline: number | null;
  turnDurationSec: number;
  turnStartedAt?: unknown;
  turnStartedAtMs?: number | null;
  reserveBankMs?: Record<Player, number>;
  stake?: number;
  pot?: number;
  rakePercent?: number;
  rakeAmount?: number;
  winAmount?: number;
  payoutSettled?: boolean;
  payoutWinnerUid?: string | null;
  winReason?: MatchWinReason;
  hostLastSeenMs?: number;
  playerLastSeenMs?: Partial<Record<Player, number | null>>;
  lastHeartbeatAt?: unknown;
  lastHeartbeatAtMs?: number;
  expiresAt?: unknown;
  expiresAtMs?: number | null;
  disconnectedAt?: Partial<Record<Player, number | null>>;
  rematchOffer?: RematchOfferState | null;
  reactions?: RoomReactionsMap;
  lastMoveAt?: unknown;
  adminDiceRoll?: AdminDiceRollMeta | null;
  closedByAdmin?: boolean;
  endedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedAtMs?: number;
  createdAtMs?: number;
  stateVersion?: number;
  moveSeq?: number;
}

export function extractTimestampMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (value && typeof value === 'object') {
    const maybe = value as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') {
      const ms = maybe.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof maybe.seconds === 'number' && Number.isFinite(maybe.seconds)) {
      return maybe.seconds * 1000;
    }
  }
  return null;
}

export function getRoomLastActivityMs(
  docData: Pick<
    FirestoreRoomDoc,
    | 'hostLastSeenMs'
    | 'playerLastSeenMs'
    | 'lastHeartbeatAt'
    | 'lastHeartbeatAtMs'
    | 'lastMoveAt'
    | 'turnStartedAt'
    | 'turnStartedAtMs'
    | 'updatedAt'
    | 'updatedAtMs'
    | 'createdAt'
    | 'createdAtMs'
  >
): number {
  const candidates = [
    extractTimestampMs(docData.updatedAt),
    extractTimestampMs(docData.lastHeartbeatAt),
    extractTimestampMs(docData.lastHeartbeatAtMs),
    extractTimestampMs(docData.lastMoveAt),
    extractTimestampMs(docData.turnStartedAt),
    extractTimestampMs(docData.turnStartedAtMs),
    extractTimestampMs(docData.hostLastSeenMs),
    extractTimestampMs(docData.playerLastSeenMs?.white),
    extractTimestampMs(docData.playerLastSeenMs?.black),
    extractTimestampMs(docData.updatedAtMs),
    extractTimestampMs(docData.createdAt),
    extractTimestampMs(docData.createdAtMs),
  ].filter((v): v is number => v !== null && v > 0);
  if (candidates.length === 0) return 0;
  return Math.max(...candidates);
}

export function isRoomExpired(
  docData: Pick<
    FirestoreRoomDoc,
    'status' | 'expiresAt' | 'expiresAtMs'
  >,
  nowMs: number = Date.now()
): boolean {
  if (
    docData.status !== 'waiting' &&
    docData.status !== 'playing' &&
    docData.status !== 'round_over'
  ) {
    return false;
  }
  const expiresMs =
    extractTimestampMs(docData.expiresAt) ??
    extractTimestampMs(docData.expiresAtMs);
  if (expiresMs === null || expiresMs <= 0) {
    return false;
  }
  return nowMs >= expiresMs;
}

export function isRoomStale(
  docData: Pick<
    FirestoreRoomDoc,
    | 'status'
    | 'hostLastSeenMs'
    | 'lastHeartbeatAt'
    | 'lastHeartbeatAtMs'
    | 'expiresAt'
    | 'expiresAtMs'
    | 'lastMoveAt'
    | 'turnStartedAt'
    | 'turnStartedAtMs'
    | 'updatedAt'
    | 'updatedAtMs'
    | 'createdAt'
    | 'createdAtMs'
  >,
  nowMs: number = Date.now(),
  thresholdMs: number = STALE_ROOM_INACTIVITY_MS
): boolean {
  if (
    docData.status !== 'waiting' &&
    docData.status !== 'playing' &&
    docData.status !== 'round_over'
  ) {
    return false;
  }
  if (isRoomExpired(docData, nowMs)) {
    return true;
  }
  const lastActivityMs = getRoomLastActivityMs(docData);
  if (lastActivityMs <= 0) {
    return false;
  }
  return nowMs - lastActivityMs > thresholdMs;
}

export function hasOpenGuestSlot(docData: {
  guestUid?: string | null;
}): boolean {
  return docData.guestUid == null || docData.guestUid.trim().length === 0;
}

export function getRoomHostLastSeenMs(
  docData: Pick<
    FirestoreRoomDoc,
    | 'hostLastSeenMs'
    | 'lastHeartbeatAt'
    | 'lastHeartbeatAtMs'
    | 'updatedAt'
    | 'createdAt'
    | 'createdAtMs'
  > & {
    updatedAtMs?: number;
  }
): number | null {
  const candidates = [
    extractTimestampMs(docData.updatedAt),
    extractTimestampMs(docData.lastHeartbeatAt),
    extractTimestampMs(docData.lastHeartbeatAtMs),
    extractTimestampMs(docData.hostLastSeenMs),
    extractTimestampMs(docData.updatedAtMs),
    extractTimestampMs(docData.createdAt),
    extractTimestampMs(docData.createdAtMs),
  ].filter((v): v is number => v !== null && v > 0);
  if (candidates.length === 0) return null;
  return Math.max(...candidates);
}

export function isRoomHostOnline(
  docData: Pick<
    FirestoreRoomDoc,
    | 'status'
    | 'hostLastSeenMs'
    | 'lastHeartbeatAt'
    | 'lastHeartbeatAtMs'
    | 'expiresAt'
    | 'expiresAtMs'
    | 'lastMoveAt'
    | 'turnStartedAt'
    | 'turnStartedAtMs'
    | 'updatedAt'
    | 'updatedAtMs'
    | 'createdAt'
    | 'createdAtMs'
  >,
  nowMs: number = Date.now(),
  timeoutMs: number = HOST_ONLINE_TIMEOUT_MS
): boolean {
  if (docData.status === 'abandoned' || docData.status === 'cancelled') {
    return false;
  }
  if (docData.status !== 'waiting') {
    return !isRoomStale(docData, nowMs);
  }
  if (isRoomStale(docData, nowMs)) {
    return false;
  }
  const lastSeen = getRoomHostLastSeenMs(docData);
  if (lastSeen === null) {
    return false;
  }
  return nowMs - lastSeen <= timeoutMs;
}

export function resolveHostSide(colorChoice: TableColorChoice): Player {
  if (colorChoice === 'white' || colorChoice === 'black') {
    return colorChoice;
  }
  return Math.random() < 0.5 ? 'white' : 'black';
}

export function getOppositeSide(side: Player): Player {
  return side === 'white' ? 'black' : 'white';
}

export function sanitizeAvatarForFirestore(avatar: PlayerAvatar): PlayerAvatar {
  if (avatar.type === 'custom') {
    if (
      avatar.dataUrl &&
      avatar.dataUrl.length > 0 &&
      avatar.dataUrl.length <= 32768
    ) {
      return { type: 'custom', dataUrl: avatar.dataUrl };
    }
    return { type: 'preset', id: 'crown' };
  }
  const allowed: Record<string, true> = {
    crown: true,
    knight: true,
    dice: true,
    owl: true,
    lion: true,
    falcon: true,
    lotus: true,
    compass: true,
  };
  return {
    type: 'preset',
    id: avatar.id && allowed[avatar.id] ? avatar.id : 'crown',
  };
}

export function buildSanitizedPlayer(
  profile: PlayerProfile,
  side: Player,
  uid: string
): MatchPlayer {
  const liveTg = typeof window !== 'undefined' ? getTelegramUserContext() : null;
  const liveTgMatchesPlayer = Boolean(
    liveTg &&
      (!isTelegramActorId(uid) || getTelegramActorId(liveTg.id) === uid) &&
      (profile.telegramId == null || Number(profile.telegramId) === liveTg.id)
  );
  const cleanName = resolvePlayerDisplayName({
    profile,
    uid,
    liveTgUser: liveTgMatchesPlayer ? liveTg : null,
    maxLength: 32,
  });
  const entry: MatchPlayer = {
    id: uid,
    side,
    name: cleanName,
    avatar: sanitizeAvatarForFirestore(profile.avatar),
    rating: Math.max(0, Math.min(10000, Math.round(profile.rating || 1200))),
    isBot: false,
  };
  if (profile.country && profile.country.trim()) {
    entry.country = profile.country.trim().slice(0, 32);
  }
  return entry;
}

export function buildWaitingPlayerSlot(side: Player): MatchPlayer {
  return {
    id: 'waiting_guest',
    side,
    name: 'Ждём соперника…',
    avatar: { type: 'preset', id: 'falcon' },
    rating: 1200,
    isBot: false,
  };
}

export function sanitizeBoardStateForFirestore(board: GameState): GameState {
  return {
    config: {
      mode: board.config.mode,
      opponent: 'online',
      aiDifficulty: board.config.aiDifficulty,
      targetScore: board.config.targetScore ?? 1,
      scoringMode: board.config.scoringMode ?? 'wins',
    },
    points: board.points.map((pt) => ({
      owner: pt.owner ?? null,
      count: pt.count,
    })),
    bar: { white: board.bar.white, black: board.bar.black },
    borneOff: { white: board.borneOff.white, black: board.borneOff.black },
    currentPlayer: board.currentPlayer,
    turnPhase: board.turnPhase,
    dice: board.dice ? [board.dice[0], board.dice[1]] : null,
    diceSlots: board.diceSlots.slice(0, 4).map((s) => ({
      value: s.value,
      used: s.used,
    })),
    diceSeed:
      typeof board.diceSeed === 'number' && Number.isFinite(board.diceSeed)
        ? Math.max(0, Math.round(board.diceSeed))
        : null,
    moveSeq:
      typeof board.moveSeq === 'number' && Number.isFinite(board.moveSeq)
        ? Math.max(0, Math.round(board.moveSeq))
        : 0,
    openingRoll: board.openingRoll
      ? {
          whiteDie: board.openingRoll.whiteDie ?? null,
          blackDie: board.openingRoll.blackDie ?? null,
          isTie: Boolean(board.openingRoll.isTie),
          attempt: Math.max(1, Math.round(board.openingRoll.attempt ?? 1)),
        }
      : null,
    isFirstTurnForPlayer: {
      white: board.isFirstTurnForPlayer.white,
      black: board.isFirstTurnForPlayer.black,
    },
    headMovesThisTurn: board.headMovesThisTurn,
    undoStack: board.undoStack.slice(-4).map((snap) => ({
      points: snap.points.map((pt) => ({
        owner: pt.owner ?? null,
        count: pt.count,
      })),
      bar: { white: snap.bar.white, black: snap.bar.black },
      borneOff: { white: snap.borneOff.white, black: snap.borneOff.black },
      diceSlots: snap.diceSlots.slice(0, 4).map((s) => ({
        value: s.value,
        used: s.used,
      })),
      headMovesThisTurn: snap.headMovesThisTurn,
      lastMove: snap.lastMove ? { ...snap.lastMove } : null,
    })),
    turnNumber: board.turnNumber,
    lastMove: board.lastMove ? { ...board.lastMove } : null,
    winInfo: board.winInfo ? { ...board.winInfo } : null,
  };
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidRoomCodeFormat(code: string): boolean {
  return /^[A-Z0-9-]{4,16}$/.test(code);
}

export function firestoreDocToRoomState(
  docData: FirestoreRoomDoc,
  currentUid: string
): RoomState {
  const hostSide: Player = docData.hostSide === 'black' ? 'black' : 'white';
  const localSide: Player =
    docData.hostUid === currentUid ? hostSide : getOppositeSide(hostSide);
  const stake = normalizeStake(docData.stake ?? 0);
  const reserveBankMs =
    docData.reserveBankMs ?? createInitialReserveBankMs(stake);
  const turnStartedAtMs =
    extractTimestampMs(docData.turnStartedAt) ?? docData.turnStartedAtMs ?? null;

  return {
    roomId: docData.roomId,
    roomCode: docData.roomCode,
    status: docData.status === 'waiting' ? 'lobby' : docData.status,
    onlineStatus:
      docData.status === 'waiting'
        ? 'waiting_code'
        : docData.status === 'abandoned' || docData.status === 'cancelled'
        ? 'disconnected'
        : 'connected',
    mode: docData.mode,
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: docData.targetScore,
    scoringMode: docData.scoringMode,
    players: docData.players,
    scores: docData.scores,
    roundNumber: docData.roundNumber,
    seriesNumber: normalizeSeriesNumber(docData.seriesNumber),
    marsCount: sanitizeMarsCount(docData.marsCount),
    lastRoundResult: docData.lastRoundResult,
    nextRoundStarter:
      docData.nextRoundStarter ?? docData.lastRoundResult?.winner ?? null,
    boardState: docData.boardState,
    turnDeadline: docData.turnDeadline,
    turnDurationSec: docData.turnDurationSec,
    turnStartedAtMs,
    reserveBankMs,
    stake,
    pot: docData.pot ?? stake,
    rakePercent: PLATFORM_FEE_ENABLED
      ? docData.rakePercent ?? (stake > 0 ? DEFAULT_RAKE_PERCENT : 0)
      : 0,
    rakeAmount: PLATFORM_FEE_ENABLED ? docData.rakeAmount ?? 0 : 0,
    winAmount: docData.winAmount ?? 0,
    payoutSettled: Boolean(docData.payoutSettled),
    payoutWinnerUid: docData.payoutWinnerUid ?? null,
    winReason: docData.winReason ?? null,
    hostUid: docData.hostUid,
    guestUid: docData.guestUid,
    localSide,
    hostSide,
    colorChoice: docData.colorChoice ?? 'auto',
    disconnectedAt: sanitizeDisconnectedAt(docData.disconnectedAt),
    rematchOffer: sanitizeRematchOffer(docData.rematchOffer),
    reactions: sanitizeRoomReactions(docData.reactions),
    adminDiceRoll: docData.adminDiceRoll ?? null,
    stateVersion:
      typeof docData.stateVersion === 'number' && Number.isFinite(docData.stateVersion)
        ? Math.max(0, Math.round(docData.stateVersion))
        : 0,
    moveSeq:
      typeof docData.moveSeq === 'number' && Number.isFinite(docData.moveSeq)
        ? Math.max(0, Math.round(docData.moveSeq))
        : Math.max(0, Math.round(docData.boardState?.moveSeq ?? 0)),
  };
}

export function sanitizeDisconnectedAt(
  raw: unknown
): { white: number | null; black: number | null } {
  if (!raw || typeof raw !== 'object') {
    return { white: null, black: null };
  }
  const obj = raw as Record<string, unknown>;
  const white = extractTimestampMs(obj.white);
  const black = extractTimestampMs(obj.black);
  return { white, black };
}

export function sanitizeRematchOffer(raw: unknown): RematchOfferState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const votesRaw =
    obj.votes && typeof obj.votes === 'object'
      ? (obj.votes as Record<string, unknown>)
      : {};
  const normalizeVote = (v: unknown): RematchVote =>
    v === 'yes' || v === 'no' ? v : null;
  const outcomeRaw = obj.outcome;
  const outcome: RematchOfferState['outcome'] =
    outcomeRaw === 'pending' ||
    outcomeRaw === 'accepted' ||
    outcomeRaw === 'declined' ||
    outcomeRaw === 'timeout'
      ? outcomeRaw
      : null;
  const nextRoomCode =
    typeof obj.nextRoomCode === 'string' && obj.nextRoomCode.trim()
      ? normalizeRoomCode(obj.nextRoomCode)
      : null;
  return {
    votes: {
      white: normalizeVote(votesRaw.white),
      black: normalizeVote(votesRaw.black),
    },
    expiresAtMs: extractTimestampMs(obj.expiresAtMs),
    outcome,
    nextRoomCode,
  };
}

export type RoomReconnectStatus =
  | {
      kind: 'reconnectable';
      deadlineMs: number;
      remainingMs: number;
      timedSide: Player;
    }
  | {
      kind: 'expired_timeout';
      losingSide: Player;
      reason: 'local_disconnected' | 'opponent_disconnected' | 'turn_timeout';
    }
  | {
      kind: 'dead_abandoned';
      reason: 'both_offline' | 'stale_activity' | 'expired_ttl';
    }
  | {
      kind: 'not_active';
    };

export interface ReconnectCleanupCandidate {
  room: FirestoreRoomDoc;
  kind: 'expired_timeout' | 'dead_abandoned';
  losingSide?: Player;
  reason: string;
}

function getRoomTurnExpireAtMs(docData: FirestoreRoomDoc): number | null {
  if (docData.status !== 'playing') return null;
  const turnStartedAtMs =
    extractTimestampMs(docData.turnStartedAt) ??
    extractTimestampMs(docData.turnStartedAtMs);
  if (turnStartedAtMs === null || turnStartedAtMs <= 0) return null;
  const turnDurationMs = Math.max(0, (docData.turnDurationSec ?? 0) * 1000);
  if (turnDurationMs <= 0) return null;
  const currentPlayer = docData.boardState?.currentPlayer;
  if (currentPlayer !== 'white' && currentPlayer !== 'black') return null;
  const bankMs = Math.max(0, docData.reserveBankMs?.[currentPlayer] ?? 0);
  return turnStartedAtMs + turnDurationMs + bankMs;
}

export function classifyActiveRoomForReconnect(
  docData: FirestoreRoomDoc | null | undefined,
  actorId: string,
  nowMs: number = Date.now(),
  graceMs: number = RECONNECT_GRACE_PERIOD_MS
): RoomReconnectStatus {
  if (!docData || !actorId) return { kind: 'not_active' };
  if (docData.status !== 'playing' && docData.status !== 'round_over') {
    return { kind: 'not_active' };
  }
  if (!docData.guestUid) return { kind: 'not_active' };
  if (docData.hostUid !== actorId && docData.guestUid !== actorId) {
    return { kind: 'not_active' };
  }
  const hostSide: Player = docData.hostSide === 'black' ? 'black' : 'white';
  const localSide: Player =
    docData.hostUid === actorId ? hostSide : getOppositeSide(hostSide);
  const oppSide: Player = getOppositeSide(localSide);
  if (docData.players?.[oppSide]?.isBot) {
    return { kind: 'not_active' };
  }

  if (isRoomExpired(docData, nowMs)) {
    return { kind: 'dead_abandoned', reason: 'expired_ttl' };
  }

  const disc = sanitizeDisconnectedAt(docData.disconnectedAt);
  const localDiscMs = disc[localSide];
  const oppDiscMs = disc[oppSide];
  const localLastSeenMs = extractTimestampMs(docData.playerLastSeenMs?.[localSide]);
  const oppLastSeenMs = extractTimestampMs(docData.playerLastSeenMs?.[oppSide]);
  const lastActivityMs = getRoomLastActivityMs(docData);

  const isSideStaleOffline = (sideDisc: number | null, sideSeen: number | null): boolean => {
    if (sideDisc !== null && nowMs - sideDisc >= graceMs) return true;
    if (sideSeen !== null && nowMs - sideSeen > graceMs) return true;
    return false;
  };

  const localStaleOffline = isSideStaleOffline(localDiscMs, localLastSeenMs);
  const oppStaleOffline = isSideStaleOffline(oppDiscMs, oppLastSeenMs);
  const hasExplicitBothLastSeen =
    localLastSeenMs !== null && oppLastSeenMs !== null;

  // Both players are offline with no fresh heartbeat/lastSeen -> dead room.
  if (
    (localStaleOffline && oppStaleOffline) ||
    (hasExplicitBothLastSeen &&
      nowMs - localLastSeenMs > graceMs &&
      nowMs - oppLastSeenMs > graceMs)
  ) {
    return { kind: 'dead_abandoned', reason: 'both_offline' };
  }

  // No heartbeat, move, or update at all within grace period -> dead room.
  if (lastActivityMs > 0 && nowMs - lastActivityMs > graceMs) {
    return { kind: 'dead_abandoned', reason: 'stale_activity' };
  }

  // Explicit single-player disconnect exceeded grace period -> timeout loss/win.
  if (localDiscMs !== null && nowMs - localDiscMs >= graceMs) {
    return {
      kind: 'expired_timeout',
      losingSide: localSide,
      reason: 'local_disconnected',
    };
  }
  if (oppDiscMs !== null && nowMs - oppDiscMs >= graceMs) {
    return {
      kind: 'expired_timeout',
      losingSide: oppSide,
      reason: 'opponent_disconnected',
    };
  }

  const turnExpireAtMs = getRoomTurnExpireAtMs(docData);
  const turnSide: Player | null =
    docData.boardState?.currentPlayer === 'black'
      ? 'black'
      : docData.boardState?.currentPlayer === 'white'
      ? 'white'
      : null;

  if (turnExpireAtMs !== null && turnSide !== null && nowMs >= turnExpireAtMs) {
    if (nowMs - turnExpireAtMs > graceMs) {
      return { kind: 'dead_abandoned', reason: 'stale_activity' };
    }
    return {
      kind: 'expired_timeout',
      losingSide: turnSide,
      reason: 'turn_timeout',
    };
  }

  // Active reconnectable room: compute visible countdown deadline.
  const deadlineMs =
    localDiscMs !== null
      ? localDiscMs + graceMs
      : oppDiscMs !== null
      ? oppDiscMs + graceMs
      : turnExpireAtMs !== null
      ? turnExpireAtMs
      : (lastActivityMs > 0 ? lastActivityMs : nowMs) + graceMs;

  const timedSide: Player =
    localDiscMs !== null
      ? localSide
      : oppDiscMs !== null
      ? oppSide
      : turnSide ?? localSide;

  return {
    kind: 'reconnectable',
    deadlineMs,
    remainingMs: Math.max(0, deadlineMs - nowMs),
    timedSide,
  };
}

export function isRoomReconnectable(
  docData: FirestoreRoomDoc | null | undefined,
  actorId: string,
  nowMs: number = Date.now(),
  graceMs: number = RECONNECT_GRACE_PERIOD_MS
): boolean {
  return (
    classifyActiveRoomForReconnect(docData, actorId, nowMs, graceMs).kind ===
    'reconnectable'
  );
}

export function pickMostRecentActiveRoom(
  rooms: FirestoreRoomDoc[],
  actorId: string,
  nowMs: number = Date.now()
): FirestoreRoomDoc | null {
  const candidates = rooms.filter((r) => isRoomReconnectable(r, actorId, nowMs));
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => getRoomLastActivityMs(b) - getRoomLastActivityMs(a));
  return candidates[0];
}

export function buildNewOnlineRoomPayload(params: {
  mode: GameMode;
  targetScore: TargetScore;
  scoringMode: ScoringMode;
  colorChoice?: TableColorChoice;
  stake?: number;
  rakePercent?: number;
  profile: PlayerProfile;
  hostUid: string;
  isPublic?: boolean;
  customCode?: string;
}): FirestoreRoomDoc {
  const code = params.customCode
    ? normalizeRoomCode(params.customCode)
    : generateRoomCode();
  const colorChoice: TableColorChoice = params.colorChoice ?? 'auto';
  const hostSide = resolveHostSide(colorChoice);
  const oppSide = getOppositeSide(hostSide);
  const stake = normalizeStake(params.stake ?? 0);
  const turnDurationSec = getTurnDurationSecForStake(stake);
  const configuredRake =
    typeof params.rakePercent === 'number' && Number.isFinite(params.rakePercent)
      ? Math.max(0, Math.min(30, Math.round(params.rakePercent)))
      : DEFAULT_RAKE_PERCENT;
  const rakePercent = PLATFORM_FEE_ENABLED && stake > 0 ? configuredRake : 0;

  const gameConfig: GameConfig = {
    mode: params.mode,
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: params.targetScore,
    scoringMode: params.scoringMode,
  };

  const hostPlayer = buildSanitizedPlayer(params.profile, hostSide, params.hostUid);
  const waitingPlayer = buildWaitingPlayerSlot(oppSide);

  const players: Record<Player, MatchPlayer> =
    hostSide === 'white'
      ? { white: hostPlayer, black: waitingPlayer }
      : { white: waitingPlayer, black: hostPlayer };

  return {
    roomId: `room_${Math.random().toString(36).slice(2, 10)}`,
    roomCode: code,
    hostUid: params.hostUid,
    guestUid: null,
    hostSide,
    colorChoice,
    isPublic: params.isPublic ?? true,
    status: 'waiting',
    mode: params.mode,
    targetScore: params.targetScore,
    scoringMode: params.scoringMode,
    players,
    scores: { white: 0, black: 0 },
    roundNumber: 1,
    seriesNumber: 1,
    marsCount: { white: 0, black: 0 },
    lastRoundResult: null,
    nextRoundStarter: null,
    boardState: sanitizeBoardStateForFirestore(
      createInitialGameState(gameConfig)
    ),
    turnDeadline: null,
    turnDurationSec,
    turnStartedAtMs: null,
    reserveBankMs: createInitialReserveBankMs(stake),
    stake,
    pot: stake,
    rakePercent,
    rakeAmount: 0,
    winAmount: 0,
    payoutSettled: false,
    payoutWinnerUid: null,
    winReason: null,
    hostLastSeenMs: Date.now(),
    playerLastSeenMs: {
      [hostSide]: Date.now(),
      [getOppositeSide(hostSide)]: null,
    },
    lastHeartbeatAtMs: Date.now(),
    expiresAtMs: Date.now() + WAITING_ROOM_TTL_MS,
    stateVersion: 0,
    moveSeq: 0,
  };
}

export async function createOnlineRoom(params: {
  mode: GameMode;
  targetScore: TargetScore;
  scoringMode: ScoringMode;
  colorChoice?: TableColorChoice;
  stake?: number;
  rakePercent?: number;
  profile: PlayerProfile;
  hostUid: string;
  isPublic: boolean;
  customCode?: string;
}): Promise<FirestoreRoomDoc> {
  const requestedStake = normalizeStake(params.stake ?? 0);
  const stakeError = validateTableStake(requestedStake);
  if (stakeError) {
    throw new Error(stakeError);
  }
  let resolvedRakePercent = PLATFORM_FEE_ENABLED ? params.rakePercent : 0;
  if (PLATFORM_FEE_ENABLED && requestedStake > 0 && resolvedRakePercent === undefined) {
    try {
      const econSnap = await getDoc(doc(db, 'config', 'economy'));
      if (econSnap.exists()) {
        const econData = econSnap.data() as { rakePercent?: number };
        if (typeof econData.rakePercent === 'number') {
          resolvedRakePercent = econData.rakePercent;
        }
      }
    } catch {
      // Fall back to default rake percent
    }
  }
  const docPayload = buildNewOnlineRoomPayload({
    ...params,
    rakePercent: resolvedRakePercent,
  });
  const stake = docPayload.stake ?? 0;
  const roomPath = `rooms/${docPayload.roomCode}`;
  const roomRef = doc(db, 'rooms', docPayload.roomCode);
  const nowMs = Date.now();
  const payload = {
    ...docPayload,
    lastHeartbeatAt: serverTimestamp(),
    lastHeartbeatAtMs: nowMs,
    expiresAt: Timestamp.fromMillis(nowMs + WAITING_ROOM_TTL_MS),
    expiresAtMs: nowMs + WAITING_ROOM_TTL_MS,
    turnStartedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  logRoomWrite('setDoc', roomPath, payload, {
    hostUid: docPayload.hostUid,
    guestUid: docPayload.guestUid,
    status: docPayload.status,
  });

  if (stake <= 0) {
    try {
      await setDoc(roomRef, payload);
      return docPayload;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, roomPath, payload);
    }
  }

  await ensureWalletInitialized('firebase', params.hostUid);
  const walletRef = doc(db, 'wallets', params.hostUid);
  const userRef = doc(db, 'users', params.hostUid);
  const lockTxId = `${docPayload.roomCode}_lock_host`;
  const lockTxRef = doc(db, 'wallets', params.hostUid, 'transactions', lockTxId);

  try {
    await runTransaction(db, async (tx) => {
      const [walletSnap, userSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
      ]);
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан.');
      }
      const wallet = walletSnap.data() as WalletDoc;
      if (wallet.balance < stake) {
        throw new Error(
          `Недостаточно монет на балансе. Нужно ${formatCoins(stake)}, доступно ${formatCoins(wallet.balance)}.`
        );
      }

      const nextBalance = wallet.balance - stake;
      const nextFrozen = wallet.frozen + stake;

      tx.set(roomRef, payload);
      tx.update(walletRef, {
        balance: nextBalance,
        frozen: nextFrozen,
        lastRoomCode: docPayload.roomCode,
        lastTxId: lockTxId,
        lastAction: 'stake_lock_host',
        updatedAt: serverTimestamp(),
      });
      if (userSnap.exists()) {
        tx.update(userRef, {
          coinsBalance: nextBalance,
          updatedAt: serverTimestamp(),
        });
      }
      tx.set(lockTxRef, {
        txId: lockTxId,
        uid: params.hostUid,
        type: 'stake_lock',
        amount: stake,
        signedDelta: -stake,
        roomCode: docPayload.roomCode,
        stake,
        pot: stake,
        rakeAmount: 0,
        balanceAfter: nextBalance,
        description: `Ставка за создание стола ${docPayload.roomCode}`,
        createdAt: serverTimestamp(),
      });
    });
    return docPayload;
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Недостаточно монет') || error.message.includes('Минимальная ставка'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, roomPath, payload);
  }
}

export async function listRawOpenOnlineRooms(): Promise<FirestoreRoomDoc[]> {
  const roomsPath = 'rooms';
  const q = query(
    collection(db, roomsPath),
    where('isPublic', '==', true),
    where('status', '==', 'waiting'),
    limit(100)
  );

  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as FirestoreRoomDoc),
      roomCode: (d.data() as FirestoreRoomDoc).roomCode || d.id,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, roomsPath);
  }
}

export async function listOpenOnlineRooms(): Promise<FirestoreRoomDoc[]> {
  const raw = await listRawOpenOnlineRooms();
  const nowMs = Date.now();
  return raw
    .filter(
      (r) =>
        r.isPublic !== false &&
        r.status === 'waiting' &&
        hasOpenGuestSlot(r) &&
        !isRoomExpired(r, nowMs) &&
        !isRoomStale(r, nowMs) &&
        isRoomHostOnline(r, nowMs)
    )
    .sort((a, b) => {
      const aTime =
        extractTimestampMs(a.createdAt) ??
        extractTimestampMs(a.createdAtMs) ??
        extractTimestampMs(a.updatedAt) ??
        getRoomHostLastSeenMs(a) ??
        0;
      const bTime =
        extractTimestampMs(b.createdAt) ??
        extractTimestampMs(b.createdAtMs) ??
        extractTimestampMs(b.updatedAt) ??
        getRoomHostLastSeenMs(b) ??
        0;
      return bTime - aTime;
    });
}

export function subscribeToOpenOnlineRooms(
  onRoomsUpdate: (rooms: FirestoreRoomDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const roomsPath = 'rooms';
  const q = query(
    collection(db, roomsPath),
    where('isPublic', '==', true),
    where('status', '==', 'waiting'),
    limit(100)
  );

  return onSnapshot(
    q,
    (snap) => {
      // Deliver all waiting docs so the lobby cleanup effect can delete/refund
      // stale or expired tables while OnlineLobbyScreen hides them via filterOpenTablesByMode.
      const rows = snap.docs.map((d) => d.data() as FirestoreRoomDoc);
      onRoomsUpdate(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, roomsPath);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    }
  );
}

export async function joinOnlineRoomByCode(params: {
  roomCode: string;
  profile: PlayerProfile;
  guestUid: string;
}): Promise<{ kind: 'joined' | 'reconnected' | 'waiting_own'; room: FirestoreRoomDoc }> {
  const code = normalizeRoomCode(params.roomCode);
  if (!isValidRoomCodeFormat(code)) {
    throw new Error('Некорректный идентификатор стола.');
  }

  const roomPath = `rooms/${code}`;
  const roomRef = doc(db, 'rooms', code);

  let snap;
  try {
    snap = await getDoc(roomRef);
  } catch (error) {
    const codeStr =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    const msgStr = error instanceof Error ? error.message.toLowerCase() : '';
    if (codeStr.includes('permission-denied') || msgStr.includes('permission')) {
      throw new Error('Этот стол приватный, уже закрыт или не найден.');
    }
    handleFirestoreError(error, OperationType.GET, roomPath);
  }

  if (!snap.exists()) {
    throw new Error('Этот стол уже закрыт или удалён.');
  }

  const initialData = snap.data() as FirestoreRoomDoc;
  if (initialData.status === 'abandoned' || initialData.status === 'cancelled') {
    throw new Error('Этот стол уже закрыт.');
  }
  if (initialData.hostUid === params.guestUid) {
    if (initialData.status === 'waiting') {
      throw new Error('Нельзя войти за свой собственный стол с этого же аккаунта');
    }
    return { kind: 'reconnected', room: initialData };
  }
  if (initialData.guestUid === params.guestUid) {
    return { kind: 'reconnected', room: initialData };
  }

  const initialStake = normalizeStake(initialData.stake ?? 0);
  if (initialStake > 0) {
    await ensureWalletInitialized('firebase', params.guestUid);
  }

  const walletRef = doc(db, 'wallets', params.guestUid);
  const userRef = doc(db, 'users', params.guestUid);
  const lockTxId = `${code}_lock_guest`;
  const lockTxRef = doc(db, 'wallets', params.guestUid, 'transactions', lockTxId);

  try {
    return await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) {
        throw new Error('Этот стол уже закрыт или удалён.');
      }
      const existing = roomSnap.data() as FirestoreRoomDoc;

      if (existing.status === 'abandoned' || existing.status === 'cancelled') {
        throw new Error('Этот стол уже закрыт.');
      }
      if (existing.hostUid === params.guestUid) {
        if (existing.status === 'waiting') {
          throw new Error(
            'Нельзя войти за свой собственный стол с этого же аккаунта'
          );
        }
        return { kind: 'reconnected' as const, room: existing };
      }
      if (existing.guestUid === params.guestUid) {
        return { kind: 'reconnected' as const, room: existing };
      }
      if (existing.status !== 'waiting' || !hasOpenGuestSlot(existing)) {
        throw new Error('За этим столом уже играют два игрока.');
      }

      if (!isRoomHostOnline(existing)) {
        throw new Error('Создатель стола вышел из сети — стол закрыт.');
      }

      const stake = normalizeStake(existing.stake ?? 0);
      let wallet: WalletDoc | null = null;
      let userExists = false;
      if (stake > 0) {
        const [walletSnap, userSnap] = await Promise.all([
          tx.get(walletRef),
          tx.get(userRef),
        ]);
        if (!walletSnap.exists()) {
          throw new Error('Кошелёк игрока ещё не создан.');
        }
        wallet = walletSnap.data() as WalletDoc;
        userExists = userSnap.exists();
        if (wallet.balance < stake) {
          throw new Error(
            `Недостаточно монет на балансе. Нужно ${formatCoins(stake)}, доступно ${formatCoins(wallet.balance)}.`
          );
        }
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

      const turnDurationSec =
        typeof existing.turnDurationSec === 'number' &&
        Number.isFinite(existing.turnDurationSec)
          ? existing.turnDurationSec
          : DEFAULT_TURN_DURATION_SEC;
      const nowMs = Date.now();
      const deadline = Math.round(nowMs + turnDurationSec * 1000);
      const pot = stake * 2;

      const roomPayload = {
        guestUid: params.guestUid,
        players: updatedPlayers,
        status: 'playing' as const,
        pot,
        turnDeadline: deadline,
        turnStartedAt: serverTimestamp(),
        turnStartedAtMs: nowMs,
        lastHeartbeatAt: serverTimestamp(),
        lastHeartbeatAtMs: nowMs,
        playerLastSeenMs: {
          [existing.hostSide === 'black' ? 'black' : 'white']:
            extractTimestampMs(existing.playerLastSeenMs?.[existing.hostSide === 'black' ? 'black' : 'white']) ??
            extractTimestampMs(existing.hostLastSeenMs) ??
            nowMs,
          [guestSide]: nowMs,
        },
        expiresAt: Timestamp.fromMillis(nowMs + ACTIVE_ROOM_TTL_MS),
        expiresAtMs: nowMs + ACTIVE_ROOM_TTL_MS,
        updatedAt: serverTimestamp(),
      };

      logRoomWrite('updateDoc', roomPath, roomPayload, {
        hostUid: existing.hostUid,
        guestUid: existing.guestUid,
        status: existing.status,
      });

      tx.update(roomRef, roomPayload);

      if (stake > 0 && wallet) {
        const nextBalance = wallet.balance - stake;
        const nextFrozen = wallet.frozen + stake;
        tx.update(walletRef, {
          balance: nextBalance,
          frozen: nextFrozen,
          lastRoomCode: code,
          lastTxId: lockTxId,
          lastAction: 'stake_lock_guest',
          updatedAt: serverTimestamp(),
        });
        if (userExists) {
          tx.update(userRef, {
            coinsBalance: nextBalance,
            updatedAt: serverTimestamp(),
          });
        }
        tx.set(lockTxRef, {
          txId: lockTxId,
          uid: params.guestUid,
          type: 'stake_lock',
          amount: stake,
          signedDelta: -stake,
          roomCode: code,
          stake,
          pot,
          rakeAmount: 0,
          balanceAfter: nextBalance,
          description: `Ставка за вход за стол ${code}`,
          createdAt: serverTimestamp(),
        });
      }

      return {
        kind: 'joined' as const,
        room: {
          ...existing,
          guestUid: params.guestUid,
          players: updatedPlayers,
          status: 'playing',
          pot,
          turnDeadline: deadline,
          turnStartedAtMs: nowMs,
        },
      };
    });
  } catch (error) {
    const details = extractFirestoreFailureDetails(error);
    console.error('[joinOnlineRoomByCode] failed:', {
      roomCode: code,
      guestUid: params.guestUid,
      code: details.code,
      message: details.message,
    });
    if (
      error instanceof Error &&
      (error.message.includes('Недостаточно монет') ||
        error.message.includes('уже') ||
        error.message.includes('приватный') ||
        error.message.includes('Нельзя') ||
        error.message.includes('вышел из сети'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, roomPath);
  }
}

export interface RoomSnapshotMeta {
  fromCache?: boolean;
  hasPendingWrites?: boolean;
}

export function shouldIgnoreStaleRoomSnapshot(params: {
  docData:
    | (Pick<FirestoreRoomDoc, 'status' | 'hostUid' | 'guestUid'> &
        Partial<
          Pick<FirestoreRoomDoc, 'stateVersion' | 'roundNumber' | 'seriesNumber'>
        >)
    | null;
  prevRoom: Pick<RoomState, 'roomCode' | 'status' | 'guestUid' | 'hostUid' | 'opponent'> &
    Partial<Pick<RoomState, 'stateVersion' | 'roundNumber' | 'seriesNumber'>>;
  roomCode: string;
  actorId: string;
  meta?: RoomSnapshotMeta;
  protectJoinedRoom?: boolean;
}): boolean {
  const { docData, prevRoom, roomCode, actorId, meta, protectJoinedRoom } = params;
  const normalizedTarget = normalizeRoomCode(roomCode);
  const samePrevRoom =
    Boolean(prevRoom.roomCode) &&
    normalizeRoomCode(prevRoom.roomCode ?? '') === normalizedTarget;
  const isFromCache = meta?.fromCache === true;

  if (!docData) {
    return Boolean(
      isFromCache &&
        (protectJoinedRoom ||
          (samePrevRoom &&
            (prevRoom.status === 'lobby' ||
              prevRoom.status === 'playing' ||
              prevRoom.status === 'round_over')))
    );
  }

  if (docData.status === 'waiting' && hasOpenGuestSlot(docData)) {
    if (
      isFromCache &&
      samePrevRoom &&
      (prevRoom.status === 'playing' || prevRoom.status === 'round_over')
    ) {
      return true;
    }
    if (docData.hostUid !== actorId) {
      if (isFromCache || protectJoinedRoom) {
        return true;
      }
      if (
        samePrevRoom &&
        (prevRoom.status === 'playing' || prevRoom.status === 'round_over') &&
        prevRoom.guestUid === actorId
      ) {
        return true;
      }
    }
  }

  if (samePrevRoom) {
    const prevVersion =
      typeof prevRoom.stateVersion === 'number' && Number.isFinite(prevRoom.stateVersion)
        ? Math.max(0, Math.round(prevRoom.stateVersion))
        : 0;
    const incomingVersion =
      typeof docData.stateVersion === 'number' && Number.isFinite(docData.stateVersion)
        ? Math.max(0, Math.round(docData.stateVersion))
        : 0;

    const prevSeries = prevRoom.seriesNumber ?? 1;
    const incomingSeries = docData.seriesNumber ?? 1;
    const prevRound = prevRoom.roundNumber ?? 1;
    const incomingRound = docData.roundNumber ?? 1;

    const isNewerSeriesOrRound =
      incomingSeries > prevSeries ||
      (incomingSeries === prevSeries && incomingRound > prevRound);

    const prevIsTerminal =
      prevRoom.status === 'match_over' ||
      prevRoom.status === 'abandoned' ||
      prevRoom.status === 'cancelled';
    const incomingIsTerminal =
      docData.status === 'match_over' ||
      docData.status === 'abandoned' ||
      docData.status === 'cancelled';
    const isPhaseTransitionToTerminal = !prevIsTerminal && incomingIsTerminal;

    const isPhaseTransitionToRoundOver =
      prevRoom.status === 'playing' && docData.status === 'round_over';

    if (
      !isNewerSeriesOrRound &&
      !isPhaseTransitionToTerminal &&
      !isPhaseTransitionToRoundOver &&
      prevVersion > 0 &&
      incomingVersion < prevVersion
    ) {
      return true;
    }
  }

  return false;
}

export function subscribeToOnlineRoom(
  roomCode: string,
  onRoomUpdate: (room: FirestoreRoomDoc | null, meta?: RoomSnapshotMeta) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  return onSnapshot(
    roomRef,
    (snapshot) => {
      const meta: RoomSnapshotMeta = {
        fromCache: snapshot.metadata?.fromCache === true,
        hasPendingWrites: snapshot.metadata?.hasPendingWrites === true,
      };
      if (!snapshot.exists()) {
        onRoomUpdate(null, meta);
        return;
      }
      onRoomUpdate(snapshot.data() as FirestoreRoomDoc, meta);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, roomPath);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    }
  );
}

export interface OnlineMovePushResult {
  applied: boolean;
  reason?: 'not_found' | 'room_inactive';
  serverStatus?: FirestoreRoomDoc['status'] | null;
  stateVersion?: number;
  moveSeq?: number;
}

export interface OnlineRoundResolutionResult {
  applied: boolean;
  alreadyFinished?: boolean;
  serverStatus?: FirestoreRoomDoc['status'] | null;
  stateVersion?: number;
}

const WALLET_REQUIRED_KEYS = [
  'uid',
  'balance',
  'frozen',
  'lastAction',
  'createdAt',
  'updatedAt',
] as const;

const WALLET_ALLOWED_KEYS = new Set<string>([
  'uid',
  'balance',
  'frozen',
  'shopCoinsBalance',
  'lastRoomCode',
  'lastRequestId',
  'lastTxId',
  'lastAction',
  'createdAt',
  'updatedAt',
]);

const WALLET_ALLOWED_ACTIONS = new Set<string>([
  'init',
  'initial_1000_migration',
  'daily_bonus',
  'rescue_refill',
  'stake_lock_host',
  'stake_lock_guest',
  'stake_refund',
  'settle_win',
  'settle_loss',
  'admin_adjustment',
  'deposit_confirm',
  'withdraw_hold',
  'withdraw_paid',
  'withdraw_refund',
  'skin_purchase',
  'exchange_to_coins',
  'exchange_to_credits',
  'ad_reward',
  'coin_purchase',
]);

function describeFirestoreFieldType(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'boolean') return 'bool';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'nan';
    return Number.isInteger(value) ? 'int' : 'float';
  }
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object') {
    const maybe = value as { toMillis?: unknown; seconds?: unknown };
    if (typeof maybe.toMillis === 'function' || typeof maybe.seconds === 'number') {
      return 'timestamp';
    }
    return 'map';
  }
  return typeof value;
}

function summarizeWalletForDiag(
  w: Record<string, unknown>,
  expectedUid: string,
  stakeNum: number
): { summary: Record<string, unknown>; issues: string[] } {
  const keys = Object.keys(w);
  const missingKeys = WALLET_REQUIRED_KEYS.filter((k) => !(k in w));
  const extraKeys = keys.filter((k) => !WALLET_ALLOWED_KEYS.has(k));
  const balanceOk =
    typeof w.balance === 'number' && Number.isInteger(w.balance) && w.balance >= 0;
  const frozenOk =
    typeof w.frozen === 'number' && Number.isInteger(w.frozen) && w.frozen >= 0;
  const frozenEnough =
    typeof w.frozen === 'number' && Number.isFinite(w.frozen) && w.frozen >= stakeNum;
  const shopOk =
    !('shopCoinsBalance' in w) ||
    (typeof w.shopCoinsBalance === 'number' &&
      Number.isInteger(w.shopCoinsBalance) &&
      w.shopCoinsBalance >= 0);
  const createdAtType = describeFirestoreFieldType(w.createdAt);
  const updatedAtType = describeFirestoreFieldType(w.updatedAt);
  const createdAtOk = createdAtType === 'timestamp';
  const lastActionOk =
    typeof w.lastAction === 'string' && WALLET_ALLOWED_ACTIONS.has(w.lastAction);
  const lastRoomCodeOk =
    !('lastRoomCode' in w) ||
    w.lastRoomCode === null ||
    (typeof w.lastRoomCode === 'string' && isValidRoomCodeFormat(w.lastRoomCode));
  const idRegex = /^[a-zA-Z0-9_-]{1,128}$/;
  const lastRequestIdOk =
    !('lastRequestId' in w) ||
    w.lastRequestId === null ||
    (typeof w.lastRequestId === 'string' && idRegex.test(w.lastRequestId));
  const lastTxIdOk =
    !('lastTxId' in w) ||
    w.lastTxId === null ||
    (typeof w.lastTxId === 'string' && idRegex.test(w.lastTxId));
  const uidOk = w.uid === expectedUid;

  const issues: string[] = [];
  if (!uidOk) issues.push('uidMismatch');
  if (missingKeys.length > 0) issues.push(`missing:${missingKeys.join(',')}`);
  if (extraKeys.length > 0) issues.push(`extra:${extraKeys.join(',')}`);
  if (!balanceOk) issues.push('badBalance');
  if (!frozenOk) issues.push('badFrozen');
  if (stakeNum > 0 && !frozenEnough) issues.push(`frozen<stake(${String(w.frozen)}<${stakeNum})`);
  if (!shopOk) issues.push('badShopCoins');
  if (!createdAtOk) issues.push(`badCreatedAt:${createdAtType}`);
  if (!lastActionOk) issues.push(`badLastAction:${String(w.lastAction)}`);
  if (!lastRoomCodeOk) issues.push(`badLastRoomCode:${String(w.lastRoomCode)}`);
  if (!lastRequestIdOk) issues.push(`badLastRequestId:${String(w.lastRequestId)}`);
  if (!lastTxIdOk) issues.push(`badLastTxId:${String(w.lastTxId)}`);

  return {
    summary: {
      bal: w.balance ?? null,
      frz: w.frozen ?? null,
      act: w.lastAction ?? null,
      room: w.lastRoomCode ?? null,
      cAt: createdAtType,
      uAt: updatedAtType,
      ...(extraKeys.length > 0 ? { extra: extraKeys } : {}),
      issues,
    },
    issues,
  };
}

async function logRoomPermissionDiagnostics(
  roomCode: string,
  operation: string,
  payloadKeys: string[],
  error: unknown,
  extraMeta?: Record<string, unknown>
): Promise<string> {
  const authUid = auth.currentUser?.uid ?? null;
  const actorId = resolveCurrentCanonicalActorId(auth.currentUser);
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const roomDiag: Record<string, unknown> = {
    op: operation,
    room: roomCode,
    code,
    actor: actorId,
    ...(extraMeta
      ? {
          winUid: extraMeta.winnerUid ?? null,
          loseUid: extraMeta.loserUid ?? null,
          stake: extraMeta.stake ?? null,
          pot: extraMeta.pot ?? null,
          rakePct: extraMeta.rakePercent ?? null,
          winReason: extraMeta.winReason ?? null,
          meWin: extraMeta.myUidIsWinner ?? null,
        }
      : {}),
  };
  const walletDiag: Record<string, unknown> = { room: roomCode };
  const ledgerDiag: Record<string, unknown> = { room: roomCode };
  const suspected: string[] = [];

  if (code.includes('permission-denied')) {
    try {
      const snap = await getDoc(doc(db, 'rooms', roomCode));
      if (!snap.exists()) {
        roomDiag.docExists = false;
        suspected.push('room_missing');
      } else {
        const d = snap.data() as Record<string, unknown>;
        const hostUid = typeof d.hostUid === 'string' ? d.hostUid : null;
        const guestUid = typeof d.guestUid === 'string' ? d.guestUid : null;
        const stakeNum = typeof d.stake === 'number' ? d.stake : 0;
        const potNum = typeof d.pot === 'number' ? d.pot : 0;
        const hostSide = d.hostSide === 'black' ? 'black' : 'white';
        const guestSide = hostSide === 'white' ? 'black' : 'white';
        const players =
          d.players && typeof d.players === 'object'
            ? (d.players as Record<string, unknown>)
            : null;
        const hostPlayer =
          players?.[hostSide] && typeof players[hostSide] === 'object'
            ? (players[hostSide] as Record<string, unknown>)
            : null;
        const guestPlayer =
          players?.[guestSide] && typeof players[guestSide] === 'object'
            ? (players[guestSide] as Record<string, unknown>)
            : null;
        roomDiag.status = d.status ?? null;
        roomDiag.settled = d.payoutSettled ?? null;
        roomDiag.stake = d.stake ?? null;
        roomDiag.pot = d.pot ?? null;
        roomDiag.rakePct = d.rakePercent ?? null;
        roomDiag.roomIdOk = typeof d.roomId === 'string' && d.roomId.length > 0;
        roomDiag.isPublic = d.isPublic ?? null;
        roomDiag.mode = d.mode ?? null;
        roomDiag.cAt = describeFirestoreFieldType(d.createdAt);
        roomDiag.uAt = describeFirestoreFieldType(d.updatedAt);
        roomDiag.hostUid = hostUid;
        roomDiag.guestUid = guestUid;
        roomDiag.isMeHost = Boolean(actorId && actorId === hostUid);
        roomDiag.isMeGuest = Boolean(actorId && actorId === guestUid);
        roomDiag.hasRematchKey = payloadKeys.includes('rematchOffer');
        if (extraMeta && typeof extraMeta.winnerUsesInc === 'boolean') {
          roomDiag.winInc = extraMeta.winnerUsesInc;
        }
        if (extraMeta && typeof extraMeta.loserUsesInc === 'boolean') {
          roomDiag.loseInc = extraMeta.loserUsesInc;
        }
        roomDiag.hNameLen =
          typeof hostPlayer?.name === 'string' ? hostPlayer.name.length : null;
        roomDiag.gNameLen =
          typeof guestPlayer?.name === 'string' ? guestPlayer.name.length : null;

        if (d.status !== 'playing' && d.status !== 'round_over') {
          suspected.push(`room_status:${String(d.status)}`);
        }
        if (d.payoutSettled === true) suspected.push('room_already_settled');
        if (stakeNum > 0 && potNum !== stakeNum * 2) {
          suspected.push(`room_pot_mismatch:${potNum}!=${stakeNum * 2}`);
        }
        if (!Number.isInteger(stakeNum) || !Number.isInteger(potNum)) {
          suspected.push('room_non_int_money');
        }
        if (typeof d.rakePercent !== 'number' || !Number.isInteger(d.rakePercent)) {
          suspected.push(`room_bad_rakePct:${describeFirestoreFieldType(d.rakePercent)}`);
        }
        if (typeof d.roomId !== 'string' || d.roomId.length === 0) {
          suspected.push('room_missing_roomId');
        }
        if (typeof d.isPublic !== 'boolean') {
          suspected.push(`room_bad_isPublic:${describeFirestoreFieldType(d.isPublic)}`);
        }
        if (d.mode !== 'short' && d.mode !== 'long') {
          suspected.push(`room_bad_mode:${String(d.mode)}`);
        }
        if (d.closedByAdmin === true) suspected.push('room_closed_by_admin');
        if (d.roomId === undefined || d.roomCode !== roomCode) {
          suspected.push('room_id_or_code_mismatch');
        }
        if (
          typeof hostPlayer?.name !== 'string' ||
          hostPlayer.name.trim().length === 0 ||
          typeof guestPlayer?.name !== 'string' ||
          guestPlayer.name.trim().length === 0
        ) {
          suspected.push('room_bad_player_name');
        }

        if (actorId && (actorId === hostUid || actorId === guestUid)) {
          try {
            const myWalletSnap = await getDoc(doc(db, 'wallets', actorId));
            if (!myWalletSnap.exists()) {
              walletDiag.my = 'missing';
              suspected.push('myWallet_missing');
            } else {
              const res = summarizeWalletForDiag(
                myWalletSnap.data() as Record<string, unknown>,
                actorId,
                operation === 'pushOnlineMove' ? 0 : stakeNum
              );
              walletDiag.my = res.summary;
              if (res.issues.length > 0) {
                suspected.push(`myWallet:${res.issues.join('|')}`);
              }
            }
          } catch (wErr) {
            walletDiag.myErr = wErr instanceof Error ? wErr.message : String(wErr);
          }
        }

        if (stakeNum > 0 && operation !== 'pushOnlineMove') {
          const otherUid =
            actorId === hostUid ? guestUid : actorId === guestUid ? hostUid : null;
          if (otherUid) {
            try {
              const ws = await getDoc(doc(db, 'wallets', otherUid));
              if (!ws.exists()) {
                walletDiag.other = 'missing';
                suspected.push('otherWallet_missing');
              } else {
                const res = summarizeWalletForDiag(
                  ws.data() as Record<string, unknown>,
                  otherUid,
                  stakeNum
                );
                walletDiag.other = res.summary;
                if (res.issues.length > 0) {
                  suspected.push(`otherWallet:${res.issues.join('|')}`);
                }
              }
            } catch {
              walletDiag.other = 'unreadable';
            }
          }

          for (const [label, path] of [
            ['ledger', `platformLedger/${roomCode}`],
            ...(hostUid
              ? [
                  ['hWin', `wallets/${hostUid}/transactions/${roomCode}_win`],
                  ['hLoss', `wallets/${hostUid}/transactions/${roomCode}_loss`],
                ]
              : []),
            ...(guestUid
              ? [
                  ['gWin', `wallets/${guestUid}/transactions/${roomCode}_win`],
                  ['gLoss', `wallets/${guestUid}/transactions/${roomCode}_loss`],
                ]
              : []),
          ] as [string, string][]) {
            try {
              const s = await getDoc(doc(db, path));
              ledgerDiag[label] = s.exists();
              if (s.exists()) {
                suspected.push(`${label}_already_exists`);
              }
            } catch {
              ledgerDiag[label] = 'unreadable';
            }
          }
        }
      }
    } catch (probeErr) {
      roomDiag.probeErr =
        probeErr instanceof Error ? probeErr.message : String(probeErr);
    }

    if (suspected.length === 0) {
      suspected.push('no_client_anomaly_check_published_firestore_rules');
    }
    ledgerDiag.suspected = suspected;

    console.error(`[${operation}] diag(1/3) room:`, JSON.stringify(roomDiag));
    console.error(`[${operation}] diag(2/3) wallets:`, JSON.stringify(walletDiag));
    console.error(`[${operation}] diag(3/3) ledger:`, JSON.stringify(ledgerDiag));
  }

  return JSON.stringify({ authUid, roomDiag, walletDiag, ledgerDiag });
}

export async function pushOnlineMove(
  roomCode: string,
  boardState: GameState,
  turnDeadline: number | null,
  localRoomState?: LocalRoomStateSnapshot,
  clockMeta?: {
    resetTurnClock?: boolean;
    turnStartedAtMs?: number | null;
    reserveBankMs?: Record<Player, number>;
  }
): Promise<OnlineMovePushResult> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const moveNowMs = Date.now();
  const payload: Record<string, unknown> = {
    boardState: sanitizeBoardStateForFirestore(boardState),
    turnDeadline: turnDeadline === null ? null : Math.round(turnDeadline),
    lastMoveAt: serverTimestamp(),
    lastHeartbeatAt: serverTimestamp(),
    lastHeartbeatAtMs: moveNowMs,
    expiresAt: Timestamp.fromMillis(moveNowMs + ACTIVE_ROOM_TTL_MS),
    expiresAtMs: moveNowMs + ACTIVE_ROOM_TTL_MS,
    updatedAt: serverTimestamp(),
  };

  if (clockMeta?.resetTurnClock) {
    payload.turnStartedAt = serverTimestamp();
    payload.turnStartedAtMs = clockMeta.turnStartedAtMs ?? Date.now();
  }
  if (clockMeta?.reserveBankMs) {
    payload.reserveBankMs = {
      white: Math.max(0, Math.round(clockMeta.reserveBankMs.white)),
      black: Math.max(0, Math.round(clockMeta.reserveBankMs.black)),
    };
  }

  logRoomWrite('updateDoc', roomPath, payload, localRoomState);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        return { applied: false, reason: 'not_found' as const, serverStatus: null };
      }
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'playing') {
        console.warn('[pushOnlineMove] Skipped move write because room is no longer playing:', {
          roomCode: cleanCode,
          serverStatus: existing.status,
        });
        return {
          applied: false,
          reason: 'room_inactive' as const,
          serverStatus: existing.status,
        };
      }
      const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
      const nextMoveSeq = Math.max(
        Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
        Math.max(0, Math.round(boardState.moveSeq ?? 0))
      );
      const boardPayload = sanitizeBoardStateForFirestore({
        ...boardState,
        moveSeq: nextMoveSeq,
      });
      const txPayload: Record<string, unknown> = {
        ...payload,
        boardState: boardPayload,
        stateVersion: nextStateVersion,
        moveSeq: nextMoveSeq,
      };
      tx.update(roomRef, txPayload);
      return {
        applied: true,
        serverStatus: existing.status,
        stateVersion: nextStateVersion,
        moveSeq: nextMoveSeq,
      };
    });
  } catch (error) {
    await logRoomPermissionDiagnostics(
      cleanCode,
      'pushOnlineMove',
      Object.keys(payload),
      error
    );
    handleFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export async function submitOnlineOpeningDie(
  roomCode: string,
  side: Player,
  dieValue: number,
  localRoomState?: LocalRoomStateSnapshot
): Promise<GameState | null> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return null;
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'playing') return null;

      const currentBoard = existing.boardState;
      const nextBoard = submitOpeningDie(currentBoard, side, dieValue);
      if (nextBoard === currentBoard) {
        return currentBoard;
      }

      const turnDurationSec =
        typeof existing.turnDurationSec === 'number' &&
        Number.isFinite(existing.turnDurationSec)
          ? existing.turnDurationSec
          : DEFAULT_TURN_DURATION_SEC;

      const prevOpening = currentBoard.openingRoll;
      const nextOpening = nextBoard.openingRoll;
      const openingClockStarted =
        currentBoard.turnPhase === 'opening_roll' &&
        nextBoard.turnPhase === 'opening_roll' &&
        Boolean(nextOpening) &&
        !nextOpening?.isTie &&
        (prevOpening?.whiteDie ?? null) === null &&
        (prevOpening?.blackDie ?? null) === null &&
        ((nextOpening?.whiteDie ?? null) !== null ||
          (nextOpening?.blackDie ?? null) !== null);

      const shouldResetClock =
        nextBoard.turnPhase === 'moving' || openingClockStarted;

      const nowMs = Date.now();
      const nextDeadline = shouldResetClock
        ? Math.round(nowMs + turnDurationSec * 1000)
        : existing.turnDeadline ?? null;

      const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
      const nextMoveSeq = Math.max(
        Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
        Math.max(0, Math.round(nextBoard.moveSeq ?? 0))
      );
      const boardWithSeq: GameState = {
        ...nextBoard,
        moveSeq: nextMoveSeq,
      };

      const payload: Record<string, unknown> = {
        boardState: sanitizeBoardStateForFirestore(boardWithSeq),
        turnDeadline: nextDeadline === null ? null : Math.round(nextDeadline),
        stateVersion: nextStateVersion,
        moveSeq: nextMoveSeq,
        updatedAt: serverTimestamp(),
      };
      if (shouldResetClock) {
        payload.turnStartedAt = serverTimestamp();
        payload.turnStartedAtMs = nowMs;
      }

      logRoomWrite('updateDoc', roomPath, payload, localRoomState);
      tx.update(roomRef, payload);
      return boardWithSeq;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, roomPath);
  }
}

export async function resetOnlineOpeningTie(
  roomCode: string,
  expectedAttempt: number,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'playing') return;

      const currentBoard = existing.boardState;
      if (
        currentBoard.turnPhase !== 'opening_roll' ||
        !currentBoard.openingRoll?.isTie ||
        (currentBoard.openingRoll.attempt ?? 1) !== expectedAttempt
      ) {
        return;
      }

      const nextBoard = resetOpeningTie(currentBoard);
      const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
      const nextMoveSeq = Math.max(
        Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
        Math.max(0, Math.round(nextBoard.moveSeq ?? 0))
      );
      const payload = {
        boardState: sanitizeBoardStateForFirestore({
          ...nextBoard,
          moveSeq: nextMoveSeq,
        }),
        turnDeadline: null,
        turnStartedAt: null,
        turnStartedAtMs: null,
        stateVersion: nextStateVersion,
        moveSeq: nextMoveSeq,
        updatedAt: serverTimestamp(),
      };
      logRoomWrite('updateDoc', roomPath, payload, localRoomState);
      tx.update(roomRef, payload);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, roomPath);
  }
}

function sanitizeLedgerName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 32) : fallback;
}

function applySettlementWritesInTx(params: {
  tx: Parameters<Parameters<typeof runTransaction>[1]>[0];
  cleanCode: string;
  existing: FirestoreRoomDoc;
  roomRef: ReturnType<typeof doc>;
  roomPayload: Record<string, unknown>;
  winnerUid: string;
  loserUid: string;
  stake: number;
  pot: number;
  rakePercent: number;
  myUid: string | null;
  myWallet?: WalletDoc | null;
  myWalletBalanceAfterWin: number | null;
  myWalletBalanceAfterLoss: number | null;
}): void {
  const {
    tx,
    cleanCode,
    roomRef,
    roomPayload,
    winnerUid,
    loserUid,
    myUid,
    myWallet,
    myWalletBalanceAfterWin,
    myWalletBalanceAfterLoss,
  } = params;

  const stake = Math.round(params.stake);
  const pot = Math.round(params.pot);
  const effectiveRakePercent = PLATFORM_FEE_ENABLED
    ? Math.round(params.rakePercent)
    : 0;
  const { rake, winAmount } = calculateMatchSettlement(pot, effectiveRakePercent);

  tx.update(roomRef, {
    ...roomPayload,
    rakeAmount: rake,
    winAmount,
    payoutSettled: true,
    payoutWinnerUid: winnerUid,
    turnStartedAt: null,
    turnStartedAtMs: null,
  });

  const winnerWalletRef = doc(db, 'wallets', winnerUid);
  const loserWalletRef = doc(db, 'wallets', loserUid);
  const winTxId = `${cleanCode}_win`;
  const rakeTxId = `${cleanCode}_rake`;
  const lossTxId = `${cleanCode}_loss`;

  tx.update(winnerWalletRef, {
    balance:
      myUid === winnerUid && myWallet
        ? Math.round(myWallet.balance) + winAmount
        : increment(winAmount),
    frozen:
      myUid === winnerUid && myWallet
        ? Math.round(myWallet.frozen) - stake
        : increment(-stake),
    lastRoomCode: cleanCode,
    lastTxId: winTxId,
    lastAction: 'settle_win',
    updatedAt: serverTimestamp(),
  });

  tx.set(doc(db, 'wallets', winnerUid, 'transactions', winTxId), {
    txId: winTxId,
    uid: winnerUid,
    type: 'win',
    amount: winAmount,
    signedDelta: winAmount,
    roomCode: cleanCode,
    stake,
    pot,
    rakeAmount: rake,
    balanceAfter:
      myUid === winnerUid && myWalletBalanceAfterWin !== null
        ? myWalletBalanceAfterWin
        : null,
    description:
      rake > 0
        ? `Выигрыш за столом ${cleanCode} (банк ${pot}, комиссия ${rake})`
        : `Выигрыш за столом ${cleanCode} (банк ${pot})`,
    createdAt: serverTimestamp(),
  });

  if (PLATFORM_FEE_ENABLED && rake > 0) {
    tx.set(doc(db, 'wallets', winnerUid, 'transactions', rakeTxId), {
      txId: rakeTxId,
      uid: winnerUid,
      type: 'rake',
      amount: rake,
      signedDelta: 0,
      roomCode: cleanCode,
      stake,
      pot,
      rakeAmount: rake,
      balanceAfter:
        myUid === winnerUid && myWalletBalanceAfterWin !== null
          ? myWalletBalanceAfterWin
          : null,
      description: `Комиссия платформы (${effectiveRakePercent}%) со стола ${cleanCode}`,
      createdAt: serverTimestamp(),
    });
  }

  tx.update(loserWalletRef, {
    frozen:
      myUid === loserUid && myWallet
        ? Math.round(myWallet.frozen) - stake
        : increment(-stake),
    lastRoomCode: cleanCode,
    lastTxId: lossTxId,
    lastAction: 'settle_loss',
    updatedAt: serverTimestamp(),
  });

  tx.set(doc(db, 'wallets', loserUid, 'transactions', lossTxId), {
    txId: lossTxId,
    uid: loserUid,
    type: 'loss',
    amount: stake,
    signedDelta: -stake,
    roomCode: cleanCode,
    stake,
    pot,
    rakeAmount: 0,
    balanceAfter:
      myUid === loserUid && myWalletBalanceAfterLoss !== null
        ? myWalletBalanceAfterLoss
        : null,
    description: `Поражение за столом ${cleanCode}`,
    createdAt: serverTimestamp(),
  });

  const existingDoc = params.existing;
  const hostSide: Player = existingDoc.hostSide === 'black' ? 'black' : 'white';
  const guestSide = getOppositeSide(hostSide);
  const hostName = sanitizeLedgerName(existingDoc.players?.[hostSide]?.name, 'Игрок 1');
  const guestName = sanitizeLedgerName(existingDoc.players?.[guestSide]?.name, 'Игрок 2');
  const winnerName = winnerUid === existingDoc.hostUid ? hostName : guestName;
  const rawReason = roomPayload.winReason;
  const winReason =
    rawReason === 'timeout' || rawReason === 'surrender'
      ? rawReason
      : 'board_win';

  tx.set(doc(db, 'platformLedger', cleanCode), {
    entryId: cleanCode,
    roomCode: cleanCode,
    mode: existingDoc.mode === 'long' ? 'long' : 'short',
    stake,
    pot,
    rakePercent: effectiveRakePercent,
    rakeAmount: rake,
    winAmount,
    hostUid: existingDoc.hostUid,
    guestUid: existingDoc.guestUid ?? loserUid,
    hostName,
    guestName,
    winnerUid,
    winnerName,
    winReason,
    createdAt: serverTimestamp(),
  });
}

export async function pushOnlineRoundResolution(
  roomCode: string,
  room: RoomState
): Promise<OnlineRoundResolutionResult> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const basePayload: Record<string, unknown> = {
    boardState: sanitizeBoardStateForFirestore(room.boardState),
    turnDeadline:
      room.turnDeadline === null ? null : Math.round(room.turnDeadline),
    status: room.status,
    roundNumber: Math.max(1, Math.round(room.roundNumber)),
    seriesNumber: normalizeSeriesNumber(room.seriesNumber),
    marsCount: sanitizeMarsCount(room.marsCount),
    scores: {
      white: Math.round(room.scores.white),
      black: Math.round(room.scores.black),
    },
    lastRoundResult: room.lastRoundResult
      ? { ...room.lastRoundResult }
      : null,
    nextRoundStarter: room.nextRoundStarter ?? null,
    winReason: room.winReason ?? null,
    updatedAt: serverTimestamp(),
  };

  if (room.reserveBankMs) {
    basePayload.reserveBankMs = {
      white: Math.max(0, Math.round(room.reserveBankMs.white)),
      black: Math.max(0, Math.round(room.reserveBankMs.black)),
    };
  }

  const requestedRematchOffer =
    room.rematchOffer !== undefined
      ? room.rematchOffer
        ? { ...room.rematchOffer }
        : null
      : undefined;

  logRoomWrite('updateDoc', roomPath, {
    ...basePayload,
    ...(requestedRematchOffer !== undefined
      ? { rematchOffer: requestedRematchOffer }
      : {}),
  }, {
    hostUid: room.hostUid,
    guestUid: room.guestUid,
    status: room.status,
  });

  const myUid = resolveCurrentCanonicalActorId(auth.currentUser);
  const myWalletRef = myUid ? doc(db, 'wallets', myUid) : null;
  let lastPayload: Record<string, unknown> = basePayload;
  let settlementMeta: Record<string, unknown> | undefined;
  let validationError: Error | null = null;
  let shouldWriteRematchAfterSettle = false;

  try {
    const txResult = await runTransaction(db, async (tx): Promise<OnlineRoundResolutionResult> => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        return { applied: false, alreadyFinished: true, serverStatus: null };
      }
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'playing' && existing.status !== 'round_over') {
        return {
          applied: false,
          alreadyFinished: true,
          serverStatus: existing.status,
          stateVersion: Math.max(0, Math.round(existing.stateVersion ?? 0)),
        };
      }
      if (existing.payoutSettled) {
        return {
          applied: false,
          alreadyFinished: true,
          serverStatus: existing.status,
          stateVersion: Math.max(0, Math.round(existing.stateVersion ?? 0)),
        };
      }

      const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
      const nextMoveSeq = Math.max(
        Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
        Math.max(0, Math.round(room.boardState.moveSeq ?? 0))
      );

      const stake = normalizeStake(existing.stake ?? 0);
      const isPaidMatchOver = room.status === 'match_over' && stake > 0;
      const includeRematchInTx =
        !isPaidMatchOver &&
        requestedRematchOffer !== undefined &&
        (requestedRematchOffer !== null || existing.rematchOffer != null);

      const roomPayload: Record<string, unknown> = {
        ...basePayload,
        boardState: sanitizeBoardStateForFirestore({
          ...room.boardState,
          moveSeq: nextMoveSeq,
        }),
        stateVersion: nextStateVersion,
        moveSeq: nextMoveSeq,
        ...(includeRematchInTx ? { rematchOffer: requestedRematchOffer } : {}),
      };
      lastPayload = roomPayload;
      shouldWriteRematchAfterSettle =
        isPaidMatchOver && requestedRematchOffer != null;

      if (!isPaidMatchOver) {
        tx.update(roomRef, roomPayload);
        return {
          applied: true,
          alreadyFinished: false,
          serverStatus: room.status === 'lobby' ? 'playing' : room.status,
          stateVersion: nextStateVersion,
        };
      }

      if (!existing.guestUid) {
        validationError = new Error(
          'Невозможно завершить платный стол без второго игрока. Используйте отмену стола.'
        );
        throw validationError;
      }

      const myWalletSnap = myWalletRef ? await tx.get(myWalletRef) : null;
      const myWallet = myWalletSnap?.exists()
        ? (myWalletSnap.data() as WalletDoc)
        : null;

      const hostSide: Player = existing.hostSide === 'black' ? 'black' : 'white';
      const winnerSide: Player =
        room.scores.white >= room.scores.black ? 'white' : 'black';
      const winnerUid =
        winnerSide === hostSide ? existing.hostUid : existing.guestUid;
      const loserUid =
        winnerUid === existing.hostUid ? existing.guestUid : existing.hostUid;

      if (!winnerUid || !loserUid || winnerUid === loserUid) {
        validationError = new Error(
          'Некорректные участники комнаты для расчёта ставки.'
        );
        throw validationError;
      }

      const pot = existing.pot ?? stake * 2;
      if (pot !== stake * 2) {
        validationError = new Error(
          `Несовпадение банка стола (${pot} вместо ${stake * 2}). Закройте стол через админ-панель.`
        );
        throw validationError;
      }

      if (
        myWallet &&
        (myUid === winnerUid || myUid === loserUid) &&
        myWallet.frozen < stake
      ) {
        validationError = new Error(
          `Недостаточно замороженных средств для расчёта стола (заморожено ${formatCoins(myWallet.frozen)}, ставка ${formatCoins(stake)}). Закройте стол через админ-панель.`
        );
        throw validationError;
      }

      const rakePercent = PLATFORM_FEE_ENABLED
        ? existing.rakePercent ?? DEFAULT_RAKE_PERCENT
        : 0;
      const { rake, winAmount } = calculateMatchSettlement(pot, rakePercent);

      settlementMeta = {
        winnerSide,
        winnerUid,
        loserUid,
        stake,
        pot,
        rakePercent,
        rake,
        winAmount,
        winReason: roomPayload.winReason ?? null,
        myUidIsWinner: myUid === winnerUid,
        winnerUsesInc: !(myUid === winnerUid && myWallet),
        loserUsesInc: !(myUid === loserUid && myWallet),
      };

      applySettlementWritesInTx({
        tx,
        cleanCode,
        existing,
        roomRef,
        roomPayload,
        winnerUid,
        loserUid,
        stake,
        pot,
        rakePercent,
        myUid,
        myWallet,
        myWalletBalanceAfterWin:
          myWallet && myUid === winnerUid ? Math.round(myWallet.balance) + winAmount : null,
        myWalletBalanceAfterLoss:
          myWallet && myUid === loserUid ? Math.round(myWallet.balance) : null,
      });

      return {
        applied: true,
        alreadyFinished: false,
        serverStatus: 'match_over',
        stateVersion: nextStateVersion,
      };
    });

    if (shouldWriteRematchAfterSettle && requestedRematchOffer) {
      await updateDoc(roomRef, {
        rematchOffer: requestedRematchOffer,
        updatedAt: serverTimestamp(),
      }).catch((rematchErr) => {
        console.warn('[pushOnlineRoundResolution] follow-up rematchOffer skipped:', rematchErr);
      });
    }

    return txResult;
  } catch (error) {
    if (validationError && error === validationError) {
      throw validationError;
    }
    await logRoomPermissionDiagnostics(
      cleanCode,
      'pushOnlineRoundResolution',
      Object.keys(lastPayload),
      error,
      settlementMeta
    );
    handleFirestoreError(error, OperationType.UPDATE, roomPath, lastPayload);
  }
}

export async function claimOnlineTimeoutVictory(
  roomCode: string,
  losingSide: Player
): Promise<FirestoreRoomDoc | null> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const myUid = resolveCurrentCanonicalActorId(auth.currentUser);
  const myWalletRef = myUid ? doc(db, 'wallets', myUid) : null;
  let lastPayloadKeys: string[] = [];
  let settlementMeta: Record<string, unknown> | undefined;
  let validationError: Error | null = null;

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return null;
      const existing = snap.data() as FirestoreRoomDoc;
      if (
        (existing.status !== 'playing' && existing.status !== 'round_over') ||
        existing.payoutSettled
      ) {
        return existing;
      }

      const myWalletSnap = myWalletRef ? await tx.get(myWalletRef) : null;
      const myWallet = myWalletSnap?.exists()
        ? (myWalletSnap.data() as WalletDoc)
        : null;

      const roomState = firestoreDocToRoomState(
        existing,
        myUid ?? existing.hostUid
      );
      const nextRoom = timeoutCurrentMatch(roomState, losingSide);
      if (nextRoom.status !== 'match_over') {
        return existing;
      }

      const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
      const nextMoveSeq = Math.max(
        Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
        Math.max(0, Math.round(nextRoom.boardState.moveSeq ?? 0))
      );

      const payload: Record<string, unknown> = {
        boardState: sanitizeBoardStateForFirestore({
          ...nextRoom.boardState,
          moveSeq: nextMoveSeq,
        }),
        turnDeadline: null,
        turnStartedAt: null,
        turnStartedAtMs: null,
        status: 'match_over' as const,
        roundNumber: Math.max(1, Math.round(nextRoom.roundNumber)),
        seriesNumber: normalizeSeriesNumber(nextRoom.seriesNumber),
        marsCount: sanitizeMarsCount(nextRoom.marsCount),
        scores: {
          white: Math.round(nextRoom.scores.white),
          black: Math.round(nextRoom.scores.black),
        },
        lastRoundResult: nextRoom.lastRoundResult
          ? { ...nextRoom.lastRoundResult }
          : null,
        nextRoundStarter: nextRoom.nextRoundStarter ?? null,
        winReason: 'timeout' as const,
        stateVersion: nextStateVersion,
        moveSeq: nextMoveSeq,
        updatedAt: serverTimestamp(),
      };
      lastPayloadKeys = Object.keys(payload);

      const stake = normalizeStake(existing.stake ?? 0);
      if (stake <= 0) {
        tx.update(roomRef, payload);
        return {
          ...existing,
          ...payload,
          status: 'match_over',
        };
      }

      if (!existing.guestUid) {
        validationError = new Error(
          'Невозможно завершить платный стол без второго игрока.'
        );
        throw validationError;
      }

      const hostSide: Player = existing.hostSide === 'black' ? 'black' : 'white';
      const winnerSide: Player = losingSide === 'white' ? 'black' : 'white';
      const winnerUid =
        winnerSide === hostSide ? existing.hostUid : existing.guestUid;
      const loserUid =
        winnerUid === existing.hostUid ? existing.guestUid : existing.hostUid;
      const pot = existing.pot ?? stake * 2;
      if (pot !== stake * 2) {
        validationError = new Error(
          `Несовпадение банка стола (${pot} вместо ${stake * 2}). Закройте стол через админ-панель.`
        );
        throw validationError;
      }
      if (
        myWallet &&
        (myUid === winnerUid || myUid === loserUid) &&
        myWallet.frozen < stake
      ) {
        validationError = new Error(
          `Недостаточно замороженных средств для расчёта стола (заморожено ${formatCoins(myWallet.frozen)}, ставка ${formatCoins(stake)}). Закройте стол через админ-панель.`
        );
        throw validationError;
      }
      const rakePercent = PLATFORM_FEE_ENABLED
        ? existing.rakePercent ?? DEFAULT_RAKE_PERCENT
        : 0;
      const { rake, winAmount } = calculateMatchSettlement(pot, rakePercent);

      settlementMeta = {
        winnerSide,
        winnerUid,
        loserUid,
        stake,
        pot,
        rakePercent,
        rake,
        winAmount,
        winReason: 'timeout',
        myUidIsWinner: myUid === winnerUid,
      };

      applySettlementWritesInTx({
        tx,
        cleanCode,
        existing,
        roomRef,
        roomPayload: payload,
        winnerUid,
        loserUid,
        stake,
        pot,
        rakePercent,
        myUid,
        myWallet,
        myWalletBalanceAfterWin:
          myWallet && myUid === winnerUid ? Math.round(myWallet.balance) + winAmount : null,
        myWalletBalanceAfterLoss:
          myWallet && myUid === loserUid ? Math.round(myWallet.balance) : null,
      });

      return {
        ...existing,
        ...payload,
        status: 'match_over',
        rakeAmount: rake,
        winAmount,
        payoutSettled: true,
        payoutWinnerUid: winnerUid,
      };
    });
  } catch (error) {
    if (validationError && error === validationError) {
      throw validationError;
    }
    await logRoomPermissionDiagnostics(
      cleanCode,
      'claimOnlineTimeoutVictory',
      lastPayloadKeys,
      error,
      settlementMeta
    );
    handleFirestoreError(error, OperationType.UPDATE, roomPath);
  }
}

export async function pushOnlineNextRoundOrRematch(
  roomCode: string,
  room: RoomState
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const nowMs = Date.now();
  const payload = {
    status: 'playing' as const,
    scores: {
      white: Math.round(room.scores.white),
      black: Math.round(room.scores.black),
    },
    roundNumber: Math.round(room.roundNumber),
    seriesNumber: normalizeSeriesNumber(room.seriesNumber),
    marsCount: sanitizeMarsCount(room.marsCount),
    lastRoundResult: null,
    nextRoundStarter: room.nextRoundStarter ?? null,
    boardState: sanitizeBoardStateForFirestore(room.boardState),
    turnDeadline:
      room.turnDeadline === null ? null : Math.round(room.turnDeadline),
    turnStartedAt: serverTimestamp(),
    turnStartedAtMs: nowMs,
    updatedAt: serverTimestamp(),
  };

  logRoomWrite('updateDoc', roomPath, payload, {
    hostUid: room.hostUid,
    guestUid: room.guestUid,
    status: room.status,
  });

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status === 'abandoned' || existing.status === 'cancelled') return;
      if ((existing.stake ?? 0) > 0 && existing.status === 'match_over') {
        return;
      }
      if (
        existing.status === 'playing' &&
        existing.roundNumber === room.roundNumber
      ) {
        return;
      }
      const nextStateVersion = Math.max(0, Math.round(existing.stateVersion ?? 0)) + 1;
      const nextMoveSeq = Math.max(
        Math.max(0, Math.round(existing.moveSeq ?? 0)) + 1,
        Math.max(0, Math.round(room.boardState.moveSeq ?? 0))
      );
      tx.update(roomRef, {
        ...payload,
        boardState: sanitizeBoardStateForFirestore({
          ...room.boardState,
          moveSeq: nextMoveSeq,
        }),
        stateVersion: nextStateVersion,
        moveSeq: nextMoveSeq,
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export async function sendOnlineRoomReaction(
  roomCode: string,
  side: Player,
  reaction: PlayerReaction
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomRef = doc(db, 'rooms', cleanCode);
  try {
    await updateDoc(roomRef, {
      [`reactions.${side}`]: {
        emoji: reaction.emoji,
        sentAtMs: Math.round(reaction.sentAtMs),
        expiresAtMs: Math.round(reaction.expiresAtMs),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('[sendOnlineRoomReaction] skipped:', error);
  }
}

async function deleteWaitingRoomWithOptionalRefund(
  cleanCode: string,
  swallowErrors: boolean
): Promise<void> {
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const myUid = resolveCurrentCanonicalActorId(auth.currentUser);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'waiting') {
        return;
      }
      const stake = normalizeStake(existing.stake ?? 0);
      const hostWalletRef = doc(db, 'wallets', existing.hostUid);
      const hostUserRef = doc(db, 'users', existing.hostUid);
      const [hostWalletSnap, hostUserSnap] =
        stake > 0 && myUid === existing.hostUid
          ? await Promise.all([tx.get(hostWalletRef), tx.get(hostUserRef)])
          : [null, null];
      const hostWallet = hostWalletSnap?.exists()
        ? (hostWalletSnap.data() as WalletDoc)
        : null;

      tx.delete(roomRef);

      if (stake > 0) {
        const refundTxId = `${cleanCode}_refund`;
        tx.update(hostWalletRef, {
          balance: increment(stake),
          frozen: increment(-stake),
          lastRoomCode: cleanCode,
          lastTxId: refundTxId,
          lastAction: 'stake_refund',
          updatedAt: serverTimestamp(),
        });
        if (hostUserSnap?.exists() && hostWallet) {
          tx.update(hostUserRef, {
            coinsBalance: hostWallet.balance + stake,
            updatedAt: serverTimestamp(),
          });
        }
        tx.set(doc(db, 'wallets', existing.hostUid, 'transactions', refundTxId), {
          txId: refundTxId,
          uid: existing.hostUid,
          type: 'stake_refund',
          amount: stake,
          signedDelta: stake,
          roomCode: cleanCode,
          stake,
          pot: stake,
          rakeAmount: 0,
          balanceAfter: hostWallet ? hostWallet.balance + stake : null,
          description: `Возврат ставки (стол ${cleanCode} отменён)`,
          createdAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (swallowErrors) {
      logFirestoreError(error, OperationType.DELETE, roomPath);
      return;
    }
    handleFirestoreError(error, OperationType.DELETE, roomPath);
  }
}

export async function deleteWaitingOnlineRoom(
  roomCode: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  logRoomWrite('deleteDoc', `rooms/${cleanCode}`, null, localRoomState);
  await deleteWaitingRoomWithOptionalRefund(cleanCode, false);
}

export function canClientAbandonRoom(
  existing: Pick<
    FirestoreRoomDoc,
    'status' | 'stake' | 'expiresAt' | 'lastHeartbeatAtMs' | 'updatedAt'
  >,
  nowMs: number = Date.now()
): boolean {
  if (
    existing.status === 'abandoned' ||
    existing.status === 'cancelled' ||
    existing.status === 'match_over'
  ) {
    return false;
  }
  const stake = normalizeStake(existing.stake ?? 0);
  if (stake <= 0 || existing.status === 'waiting') {
    return true;
  }
  // Mirror firestore.rules isRoomInactiveExpired() with a small clock-skew margin
  const safetyBufferMs = 5_000;
  const expiresAtMs = extractTimestampMs(existing.expiresAt);
  if (expiresAtMs !== null && nowMs >= expiresAtMs + safetyBufferMs) {
    return true;
  }
  const hbMs = extractTimestampMs(existing.lastHeartbeatAtMs);
  if (hbMs !== null && hbMs > 0 && nowMs >= hbMs + 180_000 + safetyBufferMs) {
    return true;
  }
  const updatedMs = extractTimestampMs(existing.updatedAt);
  if (updatedMs !== null && nowMs >= updatedMs + 180_000 + safetyBufferMs) {
    return true;
  }
  return false;
}

export async function abandonOnlineRoom(
  roomCode: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const nowMs = Date.now();
  const payload = {
    status: 'abandoned' as const,
    turnDeadline: null,
    expiresAt: Timestamp.fromMillis(nowMs + FINISHED_FREE_ROOM_TTL_MS),
    expiresAtMs: nowMs + FINISHED_FREE_ROOM_TTL_MS,
    updatedAt: serverTimestamp(),
  };

  logRoomWrite('updateDoc', roomPath, payload, localRoomState);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const existing = snap.data() as FirestoreRoomDoc;
      if (!canClientAbandonRoom(existing, nowMs)) {
        return;
      }
      tx.update(roomRef, payload);
    });
  } catch (error) {
    const details = extractFirestoreFailureDetails(error);
    if (details.code === 'permission-denied') {
      console.warn('[abandonOnlineRoom] skipped by rules:', {
        roomCode: cleanCode,
        code: details.code,
        message: details.message,
      });
      return;
    }
    logFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export async function pushWaitingHostHeartbeat(
  roomCode: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const nowMs = Date.now();
  const payload = {
    hostLastSeenMs: nowMs,
    lastHeartbeatAt: serverTimestamp(),
    lastHeartbeatAtMs: nowMs,
    expiresAt: Timestamp.fromMillis(nowMs + WAITING_ROOM_TTL_MS),
    expiresAtMs: nowMs + WAITING_ROOM_TTL_MS,
    updatedAt: serverTimestamp(),
  };

  logRoomWrite('updateDoc', roomPath, payload, localRoomState);

  try {
    await updateDoc(doc(db, 'rooms', cleanCode), payload);
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export async function pushActiveOnlineRoomHeartbeat(
  roomCode: string,
  localRoomState?: LocalRoomStateSnapshot,
  side?: Player
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  if (!isValidRoomCodeFormat(cleanCode)) return;
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const nowMs = Date.now();
  const payload: Record<string, unknown> = {
    lastHeartbeatAt: serverTimestamp(),
    lastHeartbeatAtMs: nowMs,
    expiresAt: Timestamp.fromMillis(nowMs + ACTIVE_ROOM_TTL_MS),
    expiresAtMs: nowMs + ACTIVE_ROOM_TTL_MS,
    updatedAt: serverTimestamp(),
  };
  if (side === 'white' || side === 'black') {
    payload[`playerLastSeenMs.${side}`] = nowMs;
  }

  logRoomWrite('updateDoc', roomPath, payload, localRoomState);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'playing' && existing.status !== 'round_over') {
        return;
      }
      const nextPayload = { ...payload };
      if (
        !side &&
        (existing.hostUid === resolveCurrentCanonicalActorId(auth.currentUser) ||
          existing.guestUid === resolveCurrentCanonicalActorId(auth.currentUser))
      ) {
        const hostSide: Player = existing.hostSide === 'black' ? 'black' : 'white';
        const mySide: Player =
          existing.hostUid === resolveCurrentCanonicalActorId(auth.currentUser)
            ? hostSide
            : getOppositeSide(hostSide);
        nextPayload[`playerLastSeenMs.${mySide}`] = nowMs;
      }
      tx.update(roomRef, nextPayload);
    });
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export async function closeOrDeleteFinishedFreeOnlineRoom(
  roomCode: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  if (!isValidRoomCodeFormat(cleanCode)) return;
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const myUid = resolveCurrentCanonicalActorId(auth.currentUser);
  const nowMs = Date.now();

  logRoomWrite('deleteDoc', roomPath, { reason: 'finished_free_cleanup' }, localRoomState);

  try {
    let shouldDelete = false;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const existing = snap.data() as FirestoreRoomDoc;
      if (normalizeStake(existing.stake ?? 0) > 0) {
        return;
      }
      if (existing.status === 'waiting') {
        shouldDelete = true;
        return;
      }
      if (
        existing.status !== 'match_over' &&
        existing.status !== 'abandoned' &&
        existing.status !== 'cancelled'
      ) {
        return;
      }
      if (existing.hostUid === myUid) {
        if (existing.status === 'match_over') {
          tx.update(roomRef, {
            status: 'abandoned' as const,
            turnDeadline: null,
            rematchOffer: null,
            expiresAt: Timestamp.fromMillis(nowMs),
            expiresAtMs: nowMs,
            updatedAt: serverTimestamp(),
          });
        }
        shouldDelete = true;
      } else if (existing.status === 'match_over') {
        tx.update(roomRef, {
          status: 'abandoned' as const,
          turnDeadline: null,
          rematchOffer: null,
          expiresAt: Timestamp.fromMillis(nowMs + FINISHED_FREE_ROOM_TTL_MS),
          expiresAtMs: nowMs + FINISHED_FREE_ROOM_TTL_MS,
          updatedAt: serverTimestamp(),
        });
      }
    });

    if (shouldDelete) {
      const { deleteDoc } = await import('firebase/firestore');
      await deleteDoc(roomRef).catch(() => {});
    }
  } catch (error) {
    logFirestoreError(error, OperationType.DELETE, roomPath);
  }
}

export async function closeStaleWaitingRoom(
  roomCode: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  logRoomWrite('deleteDoc', `rooms/${cleanCode}`, null, localRoomState);
  await deleteWaitingRoomWithOptionalRefund(cleanCode, true);
}

export async function fetchOnlineRoomDoc(
  roomCode: string
): Promise<FirestoreRoomDoc | null> {
  const cleanCode = normalizeRoomCode(roomCode);
  if (!isValidRoomCodeFormat(cleanCode)) return null;
  const snap = await getDoc(doc(db, 'rooms', cleanCode));
  if (!snap.exists()) return null;
  return snap.data() as FirestoreRoomDoc;
}

/**
 * Finds an active unfinished online match for the player by first checking
 * `activeMatchId` on their profile, then falling back to bounded participant
 * queries on `rooms` (`status in ['playing', 'round_over']`).
 * Returns dead/expired rooms in `cleanupCandidates` so they can be auto-closed
 * instead of presenting a reconnect modal.
 */
export async function findActiveOnlineRoomForUser(
  actorId: string,
  profileActiveMatchId?: string | null
): Promise<{
  room: FirestoreRoomDoc | null;
  staleActiveMatchId: boolean;
  cleanupCandidates: ReconnectCleanupCandidate[];
}> {
  const cleanUid = (actorId || '').trim();
  if (!cleanUid) {
    return { room: null, staleActiveMatchId: false, cleanupCandidates: [] };
  }
  const nowMs = Date.now();
  const cleanHint = profileActiveMatchId
    ? normalizeRoomCode(profileActiveMatchId)
    : '';
  let staleActiveMatchId = false;
  const seenCodes = new Set<string>();
  const reconnectable: FirestoreRoomDoc[] = [];
  const cleanupCandidates: ReconnectCleanupCandidate[] = [];

  const classifyAndCollect = (docData: FirestoreRoomDoc) => {
    const code = normalizeRoomCode(docData.roomCode);
    if (!code || seenCodes.has(code)) return;
    seenCodes.add(code);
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

  if (cleanHint && isValidRoomCodeFormat(cleanHint)) {
    try {
      const hintSnap = await getDoc(doc(db, 'rooms', cleanHint));
      if (hintSnap.exists()) {
        const hintDoc = hintSnap.data() as FirestoreRoomDoc;
        const hintStatus = classifyActiveRoomForReconnect(hintDoc, cleanUid, nowMs);
        classifyAndCollect(hintDoc);
        if (hintStatus.kind === 'reconnectable') {
          return { room: hintDoc, staleActiveMatchId: false, cleanupCandidates };
        }
        staleActiveMatchId = true;
      } else {
        staleActiveMatchId = true;
      }
    } catch (error) {
      console.warn('[reconnect] Failed to read activeMatchId room:', {
        roomCode: cleanHint,
        uid: cleanUid,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const runParticipantQuery = async (field: 'hostUid' | 'guestUid') => {
    try {
      const q = query(
        collection(db, 'rooms'),
        where(field, '==', cleanUid),
        where('status', 'in', ['playing', 'round_over']),
        limit(5)
      );
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        classifyAndCollect(d.data() as FirestoreRoomDoc);
      }
    } catch (error) {
      console.warn(`[reconnect] Fallback query (${field}) skipped:`, {
        uid: cleanUid,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  await Promise.all([
    runParticipantQuery('hostUid'),
    runParticipantQuery('guestUid'),
  ]);

  const best = pickMostRecentActiveRoom(reconnectable, cleanUid, nowMs);
  return {
    room: best,
    staleActiveMatchId: staleActiveMatchId && !best,
    cleanupCandidates,
  };
}

export async function markOnlinePlayerDisconnected(
  roomCode: string,
  side: Player,
  disconnectedAtMs: number = Date.now(),
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  if (!isValidRoomCodeFormat(cleanCode)) return;
  if (
    localRoomState?.status &&
    localRoomState.status !== 'playing' &&
    localRoomState.status !== 'round_over'
  ) {
    return;
  }
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const payload = {
    [`disconnectedAt.${side}`]: Math.round(disconnectedAtMs),
    updatedAt: serverTimestamp(),
  };
  logRoomWrite('updateDoc', roomPath, payload, localRoomState);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'playing' && existing.status !== 'round_over') return;
      tx.update(roomRef, payload);
    });
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export async function clearOnlinePlayerDisconnected(
  roomCode: string,
  side: Player,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  if (!isValidRoomCodeFormat(cleanCode)) return;
  if (
    localRoomState?.status &&
    localRoomState.status !== 'playing' &&
    localRoomState.status !== 'round_over'
  ) {
    return;
  }
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const nowMs = Date.now();
  const payload = {
    [`disconnectedAt.${side}`]: null,
    [`playerLastSeenMs.${side}`]: nowMs,
    lastHeartbeatAt: serverTimestamp(),
    lastHeartbeatAtMs: nowMs,
    expiresAt: Timestamp.fromMillis(nowMs + ACTIVE_ROOM_TTL_MS),
    expiresAtMs: nowMs + ACTIVE_ROOM_TTL_MS,
    updatedAt: serverTimestamp(),
  };
  logRoomWrite('updateDoc', roomPath, payload, localRoomState);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'playing' && existing.status !== 'round_over') return;
      tx.update(roomRef, payload);
    });
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export function buildReopenedWaitingRoomPatch(
  existing: FirestoreRoomDoc,
  nowMs: number = Date.now()
): Partial<FirestoreRoomDoc> {
  const hostSide: Player = existing.hostSide === 'black' ? 'black' : 'white';
  const guestSide: Player = getOppositeSide(hostSide);
  const hostPlayer = existing.players?.[hostSide] ?? buildWaitingPlayerSlot(hostSide);
  const waitingGuest = buildWaitingPlayerSlot(guestSide);
  const players: Record<Player, MatchPlayer> =
    hostSide === 'white'
      ? { white: hostPlayer, black: waitingGuest }
      : { white: waitingGuest, black: hostPlayer };
  const gameConfig: GameConfig = {
    mode: existing.mode,
    opponent: 'online',
    aiDifficulty: 'medium',
    targetScore: existing.targetScore,
    scoringMode: existing.scoringMode,
  };
  return {
    guestUid: null,
    players,
    status: 'waiting',
    scores: { white: 0, black: 0 },
    roundNumber: 1,
    seriesNumber: normalizeSeriesNumber(existing.seriesNumber) + 1,
    marsCount: { white: 0, black: 0 },
    lastRoundResult: null,
    nextRoundStarter: null,
    boardState: sanitizeBoardStateForFirestore(createInitialGameState(gameConfig)),
    turnDeadline: null,
    turnStartedAtMs: null,
    reserveBankMs: createInitialReserveBankMs(normalizeStake(existing.stake ?? 0)),
    rakeAmount: 0,
    winAmount: 0,
    payoutSettled: false,
    payoutWinnerUid: null,
    winReason: null,
    disconnectedAt: { white: null, black: null },
    rematchOffer: null,
    hostLastSeenMs: nowMs,
    lastHeartbeatAtMs: nowMs,
    expiresAtMs: nowMs + WAITING_ROOM_TTL_MS,
  };
}

export async function voteOnlineRematch(
  roomCode: string,
  side: Player,
  vote: 'yes' | 'no',
  nowMs: number = Date.now()
): Promise<FirestoreRoomDoc | null> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomRef = doc(db, 'rooms', cleanCode);
  const roomPath = `rooms/${cleanCode}`;
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return null;
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'match_over') return existing;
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
      const nextOutcome: RematchOfferState['outcome'] = anyNo
        ? 'declined'
        : bothYes
        ? 'accepted'
        : 'pending';

      const stake = normalizeStake(existing.stake ?? 0);
      // For free matches, immediately restart when both vote yes.
      if (bothYes && stake === 0 && existing.guestUid) {
        const gameConfig: GameConfig = {
          mode: existing.mode,
          opponent: 'online',
          aiDifficulty: 'medium',
          targetScore: existing.targetScore,
          scoringMode: existing.scoringMode,
        };
        const restartedBoard = sanitizeBoardStateForFirestore(
          createInitialGameState(gameConfig)
        );
        const turnDurationSec =
          typeof existing.turnDurationSec === 'number' &&
          Number.isFinite(existing.turnDurationSec)
            ? existing.turnDurationSec
            : DEFAULT_TURN_DURATION_SEC;
        const patch = {
          status: 'playing' as const,
          scores: { white: 0, black: 0 },
          roundNumber: 1,
          seriesNumber: normalizeSeriesNumber(existing.seriesNumber) + 1,
          marsCount: { white: 0, black: 0 },
          lastRoundResult: null,
          nextRoundStarter: null,
          boardState: restartedBoard,
          turnDeadline: Math.round(nowMs + turnDurationSec * 1000),
          turnStartedAt: serverTimestamp(),
          turnStartedAtMs: nowMs,
          winReason: null,
          disconnectedAt: { white: null, black: null },
          rematchOffer: null,
          lastHeartbeatAt: serverTimestamp(),
          lastHeartbeatAtMs: nowMs,
          expiresAt: Timestamp.fromMillis(nowMs + ACTIVE_ROOM_TTL_MS),
          expiresAtMs: nowMs + ACTIVE_ROOM_TTL_MS,
          updatedAt: serverTimestamp(),
        };
        tx.update(roomRef, patch);
        return {
          ...existing,
          ...patch,
          rematchOffer: null,
          disconnectedAt: { white: null, black: null },
        };
      }

      const nextOffer: RematchOfferState = {
        votes: nextVotes,
        expiresAtMs: prevOffer.expiresAtMs ?? nowMs + REMATCH_OFFER_TIMEOUT_MS,
        outcome: nextOutcome,
        nextRoomCode: prevOffer.nextRoomCode ?? null,
      };
      tx.update(roomRef, {
        rematchOffer: nextOffer,
        updatedAt: serverTimestamp(),
      });
      return { ...existing, rematchOffer: nextOffer };
    });
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, roomPath);
    throw error;
  }
}

export async function markOnlineRematchTimeout(
  roomCode: string,
  nowMs: number = Date.now()
): Promise<FirestoreRoomDoc | null> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomRef = doc(db, 'rooms', cleanCode);
  const roomPath = `rooms/${cleanCode}`;
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return null;
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'match_over') return existing;
      const prevOffer = sanitizeRematchOffer(existing.rematchOffer);
      if (prevOffer?.outcome && prevOffer.outcome !== 'pending') {
        return existing;
      }
      const nextOffer: RematchOfferState = {
        votes: prevOffer?.votes ?? { white: null, black: null },
        expiresAtMs: prevOffer?.expiresAtMs ?? nowMs,
        outcome: 'timeout',
        nextRoomCode: prevOffer?.nextRoomCode ?? null,
      };
      tx.update(roomRef, {
        rematchOffer: nextOffer,
        updatedAt: serverTimestamp(),
      });
      return { ...existing, rematchOffer: nextOffer };
    });
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, roomPath);
    return null;
  }
}

export async function setOnlineRematchNextRoomCode(
  roomCode: string,
  nextRoomCode: string
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const cleanNext = normalizeRoomCode(nextRoomCode);
  const roomRef = doc(db, 'rooms', cleanCode);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const existing = snap.data() as FirestoreRoomDoc;
      if (existing.status !== 'match_over') return;
      const prevOffer = sanitizeRematchOffer(existing.rematchOffer) ?? {
        votes: { white: 'yes', black: 'yes' },
        expiresAtMs: null,
        outcome: 'accepted' as const,
        nextRoomCode: null,
      };
      tx.update(roomRef, {
        rematchOffer: {
          ...prevOffer,
          outcome: 'accepted',
          nextRoomCode: cleanNext,
        },
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, `rooms/${cleanCode}`);
  }
}

export async function reopenFreeOnlineRoomToWaiting(
  roomCode: string,
  nowMs: number = Date.now()
): Promise<FirestoreRoomDoc | null> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomRef = doc(db, 'rooms', cleanCode);
  const roomPath = `rooms/${cleanCode}`;
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return null;
      const existing = snap.data() as FirestoreRoomDoc;
      if (normalizeStake(existing.stake ?? 0) > 0) {
        return existing;
      }
      if (existing.status === 'waiting') {
        return existing;
      }
      if (existing.status !== 'match_over') {
        return existing;
      }
      const patch = buildReopenedWaitingRoomPatch(existing, nowMs);
      tx.update(roomRef, {
        ...patch,
        lastHeartbeatAt: serverTimestamp(),
        expiresAt: Timestamp.fromMillis(nowMs + WAITING_ROOM_TTL_MS),
        turnStartedAt: null,
        updatedAt: serverTimestamp(),
      });
      return { ...existing, ...patch };
    });
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, roomPath);
    throw error;
  }
}
