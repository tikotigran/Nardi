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
import {
  DEFAULT_RAKE_PERCENT,
  calculateMatchSettlement,
  consumeTurnTimeFromReserve,
} from './walletLogic';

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
  colorChoice?: 'auto' | 'white' | 'black';
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `NRD-${code}`;
}

export function resolveScoringModeForTarget(
  targetScore: TargetScore
): ScoringMode {
  return targetScore <= 1 ? 'wins' : 'points';
}

export function calculateRoundPoints(
  rank: VictoryRank,
  scoringMode: ScoringMode,
  targetScore: TargetScore = 1,
  bySurrender: boolean = false
): number {
  if (targetScore <= 1) return 1;
  if (bySurrender) {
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

function resolvePlayerSide(choice?: 'auto' | 'white' | 'black'): Player {
  if (choice === 'white' || choice === 'black') return choice;
  return Math.random() < 0.5 ? 'white' : 'black';
}

export function buildMatchPlayers(
  params: CreateMatchParams,
  humanSide: Player = 'white'
): Record<Player, MatchPlayer> {
  const botOrOppSide: Player = humanSide === 'white' ? 'black' : 'white';
  const humanPlayer: MatchPlayer = {
    id: params.profile.id,
    side: humanSide,
    name: params.profile.name || 'Игрок',
    country: params.profile.country,
    avatar: params.profile.avatar,
    rating: params.profile.rating,
    isBot: false,
  };

  let secondPlayer: MatchPlayer;
  if (params.opponent === 'ai') {
    secondPlayer = {
      id: `bot_${params.aiDifficulty}`,
      side: botOrOppSide,
      name:
        params.aiDifficulty === 'easy'
          ? 'Нард-Бот (Лёгкий)'
          : params.aiDifficulty === 'hard'
          ? 'Нард-Бот (Высокий)'
          : 'Нард-Бот (Средний)',
      avatar: { type: 'preset', id: 'owl' },
      rating:
        params.aiDifficulty === 'easy'
          ? 1100
          : params.aiDifficulty === 'hard'
          ? 1720
          : 1380,
      isBot: true,
    };
  } else if (params.opponent === 'local') {
    secondPlayer = {
      id: 'local_player_2',
      side: botOrOppSide,
      name: 'Игрок 2',
      avatar: { type: 'preset', id: 'knight' },
      rating: 1200,
      isBot: false,
    };
  } else {
    secondPlayer = {
      id: params.opponentPlayerOverride?.id ?? 'online_opponent',
      side: botOrOppSide,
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

  return humanSide === 'white'
    ? { white: humanPlayer, black: secondPlayer }
    : { white: secondPlayer, black: humanPlayer };
}

export function createMatchRoom(
  params: CreateMatchParams,
  nowMs: number = Date.now()
): RoomState {
  const effectiveOpponent: OpponentType =
    params.opponent === 'online' && params.opponentPlayerOverride?.isBot
      ? 'ai'
      : params.opponent;

  const humanSide: Player =
    effectiveOpponent === 'ai' && params.colorChoice
      ? resolvePlayerSide(params.colorChoice)
      : 'white';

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
    players: buildMatchPlayers(params, humanSide),
    scores: { white: 0, black: 0 },
    roundNumber: 1,
    seriesNumber: 1,
    marsCount: { white: 0, black: 0 },
    lastRoundResult: null,
    nextRoundStarter: null,
    localSide: humanSide,
    colorChoice: params.colorChoice ?? 'white',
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
  const prevOpening = room.boardState.openingRoll;
  const nextOpening = nextBoardState.openingRoll;
  const openingClockStarted =
    room.boardState.turnPhase === 'opening_roll' &&
    nextBoardState.turnPhase === 'opening_roll' &&
    Boolean(nextOpening) &&
    !nextOpening?.isTie &&
    (prevOpening?.whiteDie ?? null) === null &&
    (prevOpening?.blackDie ?? null) === null &&
    ((nextOpening?.whiteDie ?? null) !== null ||
      (nextOpening?.blackDie ?? null) !== null);

  const turnChanged =
    nextBoardState.currentPlayer !== room.boardState.currentPlayer ||
    nextBoardState.turnNumber !== room.boardState.turnNumber ||
    (room.boardState.turnPhase === 'opening_roll' &&
      nextBoardState.turnPhase !== 'opening_roll');

  let nextReserveBank = room.reserveBankMs;
  if (
    turnChanged &&
    (room.stake ?? 0) > 0 &&
    room.boardState.turnPhase !== 'opening_roll'
  ) {
    const prevSide = room.boardState.currentPlayer;
    const baseReserve = room.reserveBankMs ?? { white: 0, black: 0 };
    const startMs =
      room.turnStartedAtMs ??
      (room.turnDeadline !== null
        ? room.turnDeadline - room.turnDurationSec * 1000
        : nowMs);
    const consumed = consumeTurnTimeFromReserve({
      turnDurationSec: room.turnDurationSec,
      turnStartedAtMs: startMs,
      nowMs,
      currentReserveMs: baseReserve[prevSide] ?? 0,
    });
    nextReserveBank = {
      ...baseReserve,
      [prevSide]: consumed.nextReserveMs,
    };
  }

  const shouldResetClock = turnChanged || openingClockStarted;

  const nextStartedAtMs = nextBoardState.winInfo
    ? null
    : shouldResetClock
    ? nowMs
    : room.turnStartedAtMs ?? null;

  const nextDeadline = nextBoardState.winInfo
    ? null
    : shouldResetClock
    ? nowMs + room.turnDurationSec * 1000
    : room.turnDeadline;

  if (nextBoardState.winInfo && room.status === 'playing') {
    return resolveRoundWin(
      {
        ...room,
        boardState: nextBoardState,
        turnDeadline: null,
        turnStartedAtMs: null,
        reserveBankMs: nextReserveBank,
      },
      nextBoardState.winInfo,
      false
    );
  }

  return {
    ...room,
    boardState: nextBoardState,
    turnDeadline: nextDeadline,
    turnStartedAtMs: nextStartedAtMs,
    reserveBankMs: nextReserveBank,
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

  const prevMars = room.marsCount ?? { white: 0, black: 0 };
  const nextMarsCount =
    room.targetScore > 1 && winInfo.rank === 'mars'
      ? {
          ...prevMars,
          [winInfo.winner]: (prevMars[winInfo.winner] ?? 0) + 1,
        }
      : { white: prevMars.white ?? 0, black: prevMars.black ?? 0 };

  const matchOver = nextScores[winInfo.winner] >= room.targetScore;
  const roundResult: RoundResult = {
    roundNumber: room.roundNumber,
    winner: winInfo.winner,
    rank: winInfo.rank,
    pointsAwarded: pts,
    bySurrender,
    loserBorneOff: winInfo.loserBorneOff,
  };

  const stake = room.stake ?? 0;
  const pot = room.pot ?? stake * 2;
  const rakePercent = room.rakePercent ?? (stake > 0 ? DEFAULT_RAKE_PERCENT : 0);
  const settlement =
    matchOver && stake > 0
      ? calculateMatchSettlement(pot, rakePercent)
      : { pot, rake: 0, winAmount: 0 };

  const payoutWinnerUid = matchOver
    ? room.players[winInfo.winner]?.id ?? null
    : null;

  return {
    ...room,
    status: matchOver ? 'match_over' : 'round_over',
    scores: nextScores,
    marsCount: nextMarsCount,
    lastRoundResult: roundResult,
    nextRoundStarter: winInfo.winner,
    turnDeadline: null,
    turnStartedAtMs: null,
    winReason: bySurrender ? 'surrender' : 'board_win',
    rakeAmount: matchOver && stake > 0 ? settlement.rake : room.rakeAmount,
    winAmount: matchOver && stake > 0 ? settlement.winAmount : room.winAmount,
    payoutWinnerUid,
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

export function forfeitMatchByLeave(
  room: RoomState,
  leavingSide: Player
): RoomState {
  if (room.status !== 'playing' && room.status !== 'round_over') return room;
  const winner: Player = leavingSide === 'white' ? 'black' : 'white';
  const mars = isSurrenderMars(room, leavingSide);
  const needed = Math.max(1, room.targetScore - room.scores[winner]);
  const nextScores = {
    ...room.scores,
    [winner]: room.scores[winner] + needed,
  };
  const stake = room.stake ?? 0;
  const pot = room.pot ?? stake * 2;
  const rakePercent = room.rakePercent ?? (stake > 0 ? DEFAULT_RAKE_PERCENT : 0);
  const settlement =
    stake > 0
      ? calculateMatchSettlement(pot, rakePercent)
      : { pot, rake: 0, winAmount: 0 };

  const prevMars = room.marsCount ?? { white: 0, black: 0 };
  const nextMarsCount = mars
    ? {
        ...prevMars,
        [winner]: (prevMars[winner] ?? 0) + 1,
      }
    : { white: prevMars.white ?? 0, black: prevMars.black ?? 0 };

  return {
    ...room,
    status: 'match_over',
    scores: nextScores,
    marsCount: nextMarsCount,
    lastRoundResult: {
      roundNumber: room.roundNumber,
      winner,
      rank: mars ? 'mars' : 'oin',
      pointsAwarded: needed,
      bySurrender: true,
      loserBorneOff: room.boardState.borneOff[leavingSide],
    },
    nextRoundStarter: winner,
    turnDeadline: null,
    turnStartedAtMs: null,
    winReason: 'surrender',
    rakeAmount: stake > 0 ? settlement.rake : room.rakeAmount,
    winAmount: stake > 0 ? settlement.winAmount : room.winAmount,
    payoutWinnerUid: room.players[winner]?.id ?? null,
  };
}

export function timeoutCurrentMatch(
  room: RoomState,
  losingSide: Player
): RoomState {
  if (room.status !== 'playing' && room.status !== 'round_over') return room;
  const winner: Player = losingSide === 'white' ? 'black' : 'white';
  const needed = Math.max(1, room.targetScore - room.scores[winner]);
  const nextScores = {
    ...room.scores,
    [winner]: room.scores[winner] + needed,
  };
  const stake = room.stake ?? 0;
  const pot = room.pot ?? stake * 2;
  const rakePercent = room.rakePercent ?? (stake > 0 ? DEFAULT_RAKE_PERCENT : 0);
  const settlement =
    stake > 0
      ? calculateMatchSettlement(pot, rakePercent)
      : { pot, rake: 0, winAmount: 0 };

  return {
    ...room,
    status: 'match_over',
    scores: nextScores,
    lastRoundResult: {
      roundNumber: room.roundNumber,
      winner,
      rank: 'oin',
      pointsAwarded: needed,
      bySurrender: false,
      byTimeout: true,
      loserBorneOff: room.boardState.borneOff[losingSide],
    },
    nextRoundStarter: winner,
    turnDeadline: null,
    turnStartedAtMs: null,
    winReason: 'timeout',
    rakeAmount: stake > 0 ? settlement.rake : room.rakeAmount,
    winAmount: stake > 0 ? settlement.winAmount : room.winAmount,
    payoutWinnerUid: room.players[winner]?.id ?? null,
  };
}

export function canSurrenderRoundOnly(
  room: RoomState,
  surrenderingSide: Player
): boolean {
  if (room.status !== 'playing') return false;
  if (room.targetScore <= 1) return false;
  const winner: Player = surrenderingSide === 'white' ? 'black' : 'white';
  const mars = isSurrenderMars(room, surrenderingSide);
  const points =
    room.scoringMode === 'wins' ? 1 : mars ? 2 : 1;
  return room.scores[winner] + points < room.targetScore;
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
    winReason: null,
    nextRoundStarter: starter,
    boardState: createInitialGameState(gameConfig, {
      startingPlayer: starter,
    }),
    turnDeadline: nowMs + room.turnDurationSec * 1000,
    turnStartedAtMs: nowMs,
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
    seriesNumber: (room.seriesNumber ?? 1) + 1,
    marsCount: { white: 0, black: 0 },
    lastRoundResult: null,
    nextRoundStarter: null,
    boardState: createInitialGameState(gameConfig),
    turnDeadline: nowMs + room.turnDurationSec * 1000,
    turnStartedAtMs: nowMs,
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
