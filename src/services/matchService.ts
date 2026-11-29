import { createInitialGameState, getPipCount } from '../game/rules';
import {
  AIDifficulty,
  GameConfig,
  GameMode,
  GameState,
  MatchPlayer,
  OnlineRoomStatus,
  OpponentType,
  Player,
  PlayerProfile,
  RoomState,
  RoundResult,
  ScoringMode,
  TargetScore,
  VictoryRank,
  WinInfo,
} from '../game/types';

export const DEFAULT_TURN_DURATION_SEC = 60;

export interface CreateMatchParams {
  mode: GameMode;
  opponent: OpponentType;
  aiDifficulty: AIDifficulty;
  targetScore: TargetScore;
  scoringMode: ScoringMode;
  profile: PlayerProfile;
  roomCode?: string | null;
  onlineStatus?: OnlineRoomStatus;
  opponentPlayerOverride?: Partial<MatchPlayer>;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `NRD-${code}`;
}

export function calculateRoundPoints(
  rank: VictoryRank,
  scoringMode: ScoringMode,
  targetScore: TargetScore = 1,
  bySurrender: boolean = false
): number {
  if (bySurrender) {
    if (targetScore <= 1) return 1;
    return rank === 'mars' ? 2 : 1;
  }
  if (scoringMode === 'wins') return 1;
  return rank === 'mars' ? 2 : 1;
}

export function isSurrenderMars(
  room: Pick<RoomState, 'targetScore' | 'boardState'>,
  surrenderingSide: Player
): boolean {
  if (room.targetScore <= 1) return false;
  const winner: Player = surrenderingSide === 'white' ? 'black' : 'white';
  const opponentBorneOff = room.boardState.borneOff[winner];
  const surrendererBorneOff = room.boardState.borneOff[surrenderingSide];
  return opponentBorneOff > 0 && surrendererBorneOff === 0;
}

export function buildMatchPlayers(
  params: CreateMatchParams
): Record<Player, MatchPlayer> {
  const whitePlayer: MatchPlayer = {
    id: params.profile.id,
    side: 'white',
    name: params.profile.name || 'Игрок',
    country: params.profile.country,
    avatar: params.profile.avatar,
    rating: params.profile.rating,
    isBot: false,
  };

  let blackPlayer: MatchPlayer;
  if (params.opponent === 'ai') {
    blackPlayer = {
      id: `bot_${params.aiDifficulty}`,
      side: 'black',
      name:
        params.aiDifficulty === 'easy'
          ? 'Нард-Бот (Лёгкий)'
          : 'Нард-Бот (Средний)',
      avatar: { type: 'preset', id: 'owl' },
      rating: params.aiDifficulty === 'easy' ? 1100 : 1380,
      isBot: true,
    };
  } else if (params.opponent === 'local') {
    blackPlayer = {
      id: 'local_player_2',
      side: 'black',
      name: 'Игрок 2',
      avatar: { type: 'preset', id: 'knight' },
      rating: 1200,
      isBot: false,
    };
  } else {
    blackPlayer = {
      id: params.opponentPlayerOverride?.id ?? 'online_opponent',
      side: 'black',
      name: params.opponentPlayerOverride?.name ?? 'Соперник (Онлайн)',
      country: params.opponentPlayerOverride?.country,
      avatar: params.opponentPlayerOverride?.avatar ?? {
        type: 'preset',
        id: 'falcon',
      },
      rating: params.opponentPlayerOverride?.rating ?? 1240,
      isBot: params.opponentPlayerOverride?.isBot ?? false,
    };
  }

  return {
    white: whitePlayer,
    black: blackPlayer,
  };
}

export function createMatchRoom(
  params: CreateMatchParams,
  nowMs: number = Date.now()
): RoomState {
  const effectiveOpponent: OpponentType =
    params.opponent === 'online' && params.opponentPlayerOverride?.isBot
      ? 'ai'
      : params.opponent;

  const gameConfig: GameConfig = {
    mode: params.mode,
    opponent: effectiveOpponent,
    aiDifficulty: params.aiDifficulty,
    targetScore: params.targetScore,
    scoringMode: params.scoringMode,
  };

  return {
    roomId: `room_${Math.random().toString(36).slice(2, 10)}`,
    roomCode: params.roomCode ?? null,
    status: 'playing',
    onlineStatus: params.onlineStatus ?? 'idle',
    mode: params.mode,
    opponent: effectiveOpponent,
    aiDifficulty: params.aiDifficulty,
    targetScore: params.targetScore,
    scoringMode: params.scoringMode,
    players: buildMatchPlayers(params),
    scores: { white: 0, black: 0 },
    roundNumber: 1,
    lastRoundResult: null,
    nextRoundStarter: null,
    boardState: createInitialGameState(gameConfig),
    turnDeadline: nowMs + DEFAULT_TURN_DURATION_SEC * 1000,
    turnDurationSec: DEFAULT_TURN_DURATION_SEC,
  };
}

export function updateBoardInRoom(
  room: RoomState,
  nextBoardState: GameState,
  nowMs: number = Date.now()
): RoomState {
  const turnChanged =
    nextBoardState.currentPlayer !== room.boardState.currentPlayer ||
    nextBoardState.turnNumber !== room.boardState.turnNumber;

  const nextDeadline = nextBoardState.winInfo
    ? null
    : turnChanged
    ? nowMs + room.turnDurationSec * 1000
    : room.turnDeadline;

  if (nextBoardState.winInfo && room.status === 'playing') {
    return resolveRoundWin(
      {
        ...room,
        boardState: nextBoardState,
        turnDeadline: null,
      },
      nextBoardState.winInfo,
      false
    );
  }

  return {
    ...room,
    boardState: nextBoardState,
    turnDeadline: nextDeadline,
  };
}

export function resolveRoundWin(
  room: RoomState,
  winInfo: WinInfo,
  bySurrender: boolean
): RoomState {
  const pts = calculateRoundPoints(
    winInfo.rank,
    room.scoringMode,
    room.targetScore,
    bySurrender
  );

  const nextScores = {
    ...room.scores,
    [winInfo.winner]: room.scores[winInfo.winner] + pts,
  };

  const matchOver = nextScores[winInfo.winner] >= room.targetScore;
  const roundResult: RoundResult = {
    roundNumber: room.roundNumber,
    winner: winInfo.winner,
    rank: winInfo.rank,
    pointsAwarded: pts,
    bySurrender,
    loserBorneOff: winInfo.loserBorneOff,
  };

  return {
    ...room,
    status: matchOver ? 'match_over' : 'round_over',
    scores: nextScores,
    lastRoundResult: roundResult,
    nextRoundStarter: winInfo.winner,
    turnDeadline: null,
  };
}

export function surrenderCurrentRound(
  room: RoomState,
  surrenderingSide: Player
): RoomState {
  if (room.status !== 'playing') return room;
  const winner: Player = surrenderingSide === 'white' ? 'black' : 'white';
  const mars = isSurrenderMars(room, surrenderingSide);
  const winInfo: WinInfo = {
    winner,
    rank: mars ? 'mars' : 'oin',
    loserBorneOff: room.boardState.borneOff[surrenderingSide],
    loserPipCount: getPipCount(room.boardState, surrenderingSide),
  };
  return resolveRoundWin(room, winInfo, true);
}

export function startNextRoundInRoom(
  room: RoomState,
  nowMs: number = Date.now()
): RoomState {
  const gameConfig: GameConfig = {
    mode: room.mode,
    opponent: room.opponent,
    aiDifficulty: room.aiDifficulty,
    targetScore: room.targetScore,
    scoringMode: room.scoringMode,
  };

  const starter: Player =
    room.lastRoundResult?.winner ?? room.nextRoundStarter ?? 'white';

  return {
    ...room,
    status: 'playing',
    roundNumber: room.roundNumber + 1,
    lastRoundResult: null,
    nextRoundStarter: starter,
    boardState: createInitialGameState(gameConfig, {
      startingPlayer: starter,
    }),
    turnDeadline: nowMs + room.turnDurationSec * 1000,
  };
}

export function startRematchInRoom(
  room: RoomState,
  nowMs: number = Date.now()
): RoomState {
  const gameConfig: GameConfig = {
    mode: room.mode,
    opponent: room.opponent,
    aiDifficulty: room.aiDifficulty,
    targetScore: room.targetScore,
    scoringMode: room.scoringMode,
  };

  return {
    ...room,
    status: 'playing',
    scores: { white: 0, black: 0 },
    roundNumber: 1,
    lastRoundResult: null,
    nextRoundStarter: null,
    boardState: createInitialGameState(gameConfig),
    turnDeadline: nowMs + room.turnDurationSec * 1000,
  };
}

export function syncProfileToRoom(
  room: RoomState,
  profile: PlayerProfile
): RoomState {
  const localSide = room.localSide ?? 'white';
  return {
    ...room,
    players: {
      ...room.players,
      [localSide]: {
        ...room.players[localSide],
        id: profile.id,
        name: profile.name || 'Игрок',
        country: profile.country,
        avatar: profile.avatar,
        rating: profile.rating,
      },
    },
  };
}

/**
 * Transport / Network adapter contract for future Firebase / WebSocket backend.
 * Local & AI modes run through the same RoomState model.
 */
export interface MatchTransportAdapter {
  readonly kind: 'local' | 'online-stub';
  createRoomCode(): string;
  connectQuickMatch(
    params: CreateMatchParams,
    onProgress: (status: OnlineRoomStatus) => void
  ): { cancel: () => void };
}

export const matchService: MatchTransportAdapter = {
  kind: 'online-stub',
  createRoomCode: generateRoomCode,
  connectQuickMatch(_params, onProgress) {
    onProgress('searching');
    const timer = window.setTimeout(() => {
      onProgress('waiting_code');
    }, 1400);
    return {
      cancel: () => {
        window.clearTimeout(timer);
        onProgress('idle');
      },
    };
  },
};
