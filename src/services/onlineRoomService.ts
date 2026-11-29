import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
  GameConfig,
  GameMode,
  GameState,
  MatchPlayer,
  Player,
  PlayerAvatar,
  PlayerProfile,
  RoomState,
  RoundResult,
  ScoringMode,
  TableColorChoice,
  TargetScore,
} from '../game/types';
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
} from './matchService';

export const HOST_ONLINE_TIMEOUT_MS = 90_000;

export interface LocalRoomStateSnapshot {
  hostUid?: string;
  guestUid?: string | null;
  status?: string;
  existingKeys?: string[];
  hostSide?: string;
}

function logRoomWrite(
  operation: 'setDoc' | 'updateDoc' | 'deleteDoc',
  path: string,
  payload: unknown,
  localRoomState?: LocalRoomStateSnapshot
): void {
  const diagnostic = {
    uid: auth.currentUser?.uid ?? null,
    path,
    operation,
    payload,
    localRoomState: localRoomState ?? null,
  };
  console.log('[Firestore rooms diagnostic]', diagnostic);
  try {
    console.log('[Firestore rooms diagnostic JSON]', JSON.stringify(diagnostic));
  } catch {
    // Ignore non-serializable values (e.g., FieldValue sentinels)
  }
}

export interface FirestoreRoomDoc {
  roomId: string;
  roomCode: string;
  hostUid: string;
  guestUid: string | null;
  hostSide: Player;
  colorChoice: TableColorChoice;
  isPublic: boolean;
  status: 'waiting' | 'playing' | 'round_over' | 'match_over' | 'abandoned';
  mode: GameMode;
  targetScore: TargetScore;
  scoringMode: ScoringMode;
  players: Record<Player, MatchPlayer>;
  scores: Record<Player, number>;
  roundNumber: number;
  lastRoundResult: RoundResult | null;
  nextRoundStarter?: Player | null;
  boardState: GameState;
  turnDeadline: number | null;
  turnDurationSec: number;
  hostLastSeenMs?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtMs?: number;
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

export function getRoomHostLastSeenMs(
  docData: Pick<FirestoreRoomDoc, 'hostLastSeenMs' | 'updatedAt' | 'createdAt' | 'createdAtMs'> & {
    updatedAtMs?: number;
  }
): number | null {
  return (
    extractTimestampMs(docData.updatedAt) ??
    extractTimestampMs(docData.hostLastSeenMs) ??
    extractTimestampMs(docData.updatedAtMs) ??
    extractTimestampMs(docData.createdAt) ??
    extractTimestampMs(docData.createdAtMs)
  );
}

export function isRoomHostOnline(
  docData: Pick<FirestoreRoomDoc, 'status' | 'hostLastSeenMs' | 'updatedAt' | 'createdAt' | 'createdAtMs'> & {
    updatedAtMs?: number;
  },
  nowMs: number = Date.now(),
  timeoutMs: number = HOST_ONLINE_TIMEOUT_MS
): boolean {
  if (docData.status !== 'waiting') {
    return docData.status !== 'abandoned';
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
    if (avatar.dataUrl && avatar.dataUrl.length > 0 && avatar.dataUrl.length <= 32768) {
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
  const cleanName = (profile.name || 'Игрок').trim().slice(0, 32) || 'Игрок';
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

  return {
    roomId: docData.roomId,
    roomCode: docData.roomCode,
    status: docData.status === 'waiting' ? 'lobby' : docData.status,
    onlineStatus:
      docData.status === 'waiting'
        ? 'waiting_code'
        : docData.status === 'abandoned'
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
    lastRoundResult: docData.lastRoundResult,
    nextRoundStarter:
      docData.nextRoundStarter ?? docData.lastRoundResult?.winner ?? null,
    boardState: docData.boardState,
    turnDeadline: docData.turnDeadline,
    turnDurationSec: docData.turnDurationSec,
    hostUid: docData.hostUid,
    guestUid: docData.guestUid,
    localSide,
    hostSide,
    colorChoice: docData.colorChoice ?? 'auto',
  };
}

export function buildNewOnlineRoomPayload(params: {
  mode: GameMode;
  targetScore: TargetScore;
  scoringMode: ScoringMode;
  colorChoice?: TableColorChoice;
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
    lastRoundResult: null,
    nextRoundStarter: null,
    boardState: sanitizeBoardStateForFirestore(
      createInitialGameState(gameConfig)
    ),
    turnDeadline: null,
    turnDurationSec: DEFAULT_TURN_DURATION_SEC,
    hostLastSeenMs: Date.now(),
  };
}

export async function createOnlineRoom(params: {
  mode: GameMode;
  targetScore: TargetScore;
  scoringMode: ScoringMode;
  colorChoice?: TableColorChoice;
  profile: PlayerProfile;
  hostUid: string;
  isPublic: boolean;
  customCode?: string;
}): Promise<FirestoreRoomDoc> {
  const docPayload = buildNewOnlineRoomPayload(params);
  const roomPath = `rooms/${docPayload.roomCode}`;
  const roomRef = doc(db, 'rooms', docPayload.roomCode);
  const payload = {
    ...docPayload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  logRoomWrite('setDoc', roomPath, payload, {
    hostUid: docPayload.hostUid,
    guestUid: docPayload.guestUid,
    status: docPayload.status,
  });

  try {
    await setDoc(roomRef, payload);
    return docPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, roomPath, payload);
  }
}

export async function listOpenOnlineRooms(): Promise<FirestoreRoomDoc[]> {
  const roomsPath = 'rooms';
  const q = query(
    collection(db, roomsPath),
    where('isPublic', '==', true),
    where('status', '==', 'waiting'),
    limit(30)
  );

  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FirestoreRoomDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, roomsPath);
  }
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
    limit(30)
  );

  return onSnapshot(
    q,
    (snap) => {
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
    handleFirestoreError(error, OperationType.GET, roomPath);
  }

  if (!snap.exists()) {
    throw new Error('Этот стол уже закрыт или удалён.');
  }

  const existing = snap.data() as FirestoreRoomDoc;

  if (existing.status === 'abandoned') {
    throw new Error('Этот стол уже закрыт.');
  }

  if (existing.hostUid === params.guestUid) {
    if (existing.status === 'waiting') {
      throw new Error('Нельзя войти за свой собственный стол с этого же аккаунта');
    }
    return { kind: 'reconnected', room: existing };
  }

  if (existing.guestUid === params.guestUid) {
    return { kind: 'reconnected', room: existing };
  }

  if (existing.status !== 'waiting' || existing.guestUid !== null) {
    throw new Error('За этим столом уже играют два игрока.');
  }

  if (!isRoomHostOnline(existing)) {
    await closeStaleWaitingRoom(code, {
      hostUid: existing.hostUid,
      guestUid: existing.guestUid,
      status: existing.status,
    });
    throw new Error('Создатель стола вышел из сети — стол закрыт.');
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
  const deadline = Math.round(Date.now() + turnDurationSec * 1000);

  const payload = {
    guestUid: params.guestUid,
    players: updatedPlayers,
    status: 'playing' as const,
    turnDeadline: deadline,
    updatedAt: serverTimestamp(),
  };

  logRoomWrite('updateDoc', roomPath, payload, {
    hostUid: existing.hostUid,
    guestUid: existing.guestUid,
    status: existing.status,
    hostSide: existing.hostSide,
    existingKeys: Object.keys(existing),
  });

  try {
    await updateDoc(roomRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }

  return {
    kind: 'joined',
    room: {
      ...existing,
      guestUid: params.guestUid,
      players: updatedPlayers,
      status: 'playing',
      turnDeadline: deadline,
    },
  };
}

export function subscribeToOnlineRoom(
  roomCode: string,
  onRoomUpdate: (room: FirestoreRoomDoc | null) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);

  return onSnapshot(
    roomRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onRoomUpdate(null);
        return;
      }
      onRoomUpdate(snapshot.data() as FirestoreRoomDoc);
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

export async function pushOnlineMove(
  roomCode: string,
  boardState: GameState,
  turnDeadline: number | null,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const payload = {
    boardState: sanitizeBoardStateForFirestore(boardState),
    turnDeadline: turnDeadline === null ? null : Math.round(turnDeadline),
    updatedAt: serverTimestamp(),
  };

  logRoomWrite('updateDoc', roomPath, payload, localRoomState);

  try {
    await updateDoc(doc(db, 'rooms', cleanCode), payload);
  } catch (error) {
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

      const nextDeadline =
        nextBoard.turnPhase === 'moving'
          ? Math.round(Date.now() + turnDurationSec * 1000)
          : existing.turnDeadline ?? null;

      const payload = {
        boardState: sanitizeBoardStateForFirestore(nextBoard),
        turnDeadline: nextDeadline === null ? null : Math.round(nextDeadline),
        updatedAt: serverTimestamp(),
      };
      logRoomWrite('updateDoc', roomPath, payload, localRoomState);
      tx.update(roomRef, payload);
      return nextBoard;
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
      const payload = {
        boardState: sanitizeBoardStateForFirestore(nextBoard),
        turnDeadline:
          existing.turnDeadline === null ? null : Math.round(existing.turnDeadline),
        updatedAt: serverTimestamp(),
      };
      logRoomWrite('updateDoc', roomPath, payload, localRoomState);
      tx.update(roomRef, payload);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, roomPath);
  }
}

export async function pushOnlineRoundResolution(
  roomCode: string,
  room: RoomState
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const payload = {
    boardState: sanitizeBoardStateForFirestore(room.boardState),
    turnDeadline:
      room.turnDeadline === null ? null : Math.round(room.turnDeadline),
    status: room.status,
    scores: {
      white: Math.round(room.scores.white),
      black: Math.round(room.scores.black),
    },
    lastRoundResult: room.lastRoundResult
      ? { ...room.lastRoundResult }
      : null,
    nextRoundStarter: room.nextRoundStarter ?? null,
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
      if (existing.status !== 'playing') return;
      tx.update(roomRef, payload);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export async function pushOnlineNextRoundOrRematch(
  roomCode: string,
  room: RoomState
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const roomRef = doc(db, 'rooms', cleanCode);
  const payload = {
    status: 'playing' as const,
    scores: {
      white: Math.round(room.scores.white),
      black: Math.round(room.scores.black),
    },
    roundNumber: Math.round(room.roundNumber),
    lastRoundResult: null,
    nextRoundStarter: room.nextRoundStarter ?? null,
    boardState: sanitizeBoardStateForFirestore(room.boardState),
    turnDeadline:
      room.turnDeadline === null ? null : Math.round(room.turnDeadline),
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
      if (existing.status === 'abandoned') return;
      if (
        existing.status === 'playing' &&
        existing.roundNumber === room.roundNumber
      ) {
        return;
      }
      tx.update(roomRef, payload);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export async function deleteWaitingOnlineRoom(
  roomCode: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  logRoomWrite('deleteDoc', roomPath, null, localRoomState);
  try {
    await deleteDoc(doc(db, 'rooms', cleanCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, roomPath);
  }
}

export async function abandonOnlineRoom(
  roomCode: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const payload = {
    status: 'abandoned' as const,
    turnDeadline: null,
    updatedAt: serverTimestamp(),
  };

  logRoomWrite('updateDoc', roomPath, payload, localRoomState);

  try {
    await updateDoc(doc(db, 'rooms', cleanCode), payload);
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export async function pushWaitingHostHeartbeat(
  roomCode: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  const payload = {
    hostLastSeenMs: Date.now(),
    updatedAt: serverTimestamp(),
  };

  logRoomWrite('updateDoc', roomPath, payload, localRoomState);

  try {
    await updateDoc(doc(db, 'rooms', cleanCode), payload);
  } catch (error) {
    logFirestoreError(error, OperationType.UPDATE, roomPath, payload);
  }
}

export async function closeStaleWaitingRoom(
  roomCode: string,
  localRoomState?: LocalRoomStateSnapshot
): Promise<void> {
  const cleanCode = normalizeRoomCode(roomCode);
  const roomPath = `rooms/${cleanCode}`;
  logRoomWrite('deleteDoc', roomPath, null, localRoomState);
  try {
    await deleteDoc(doc(db, 'rooms', cleanCode));
  } catch (error) {
    logFirestoreError(error, OperationType.DELETE, roomPath);
  }
}
