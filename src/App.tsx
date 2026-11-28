import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dices, Undo2 } from 'lucide-react';
import {
  playBearOffSound,
  playCheckerHitSound,
  playCheckerMoveSound,
  playDiceRollSound,
  playNoMovesSound,
  playVictorySound,
} from './audio/soundEffects';
import { BackgammonBoard } from './components/BackgammonBoard';
import { DiceTray } from './components/DiceTray';
import { GameOverModal } from './components/GameOverModal';
import { GameSidebar } from './components/GameSidebar';
import { ProfileModal } from './components/ProfileModal';
import { RulesModal } from './components/RulesModal';
import { TitleScreen } from './components/TitleScreen';
import { chooseAITurnMoves } from './game/ai';
import {
  applyMoveSequence,
  applyMoveStep,
  confirmTurn,
  getLegalMoveOptionsForSource,
  getLegalNextSteps,
  getPipCount,
  rollDicePair,
  startTurnWithDice,
  undoLastMoveStep,
} from './game/rules';
import {
  GameConfig,
  GameState,
  MoveOption,
  MoveStep,
  PlayerProfile,
  RoomState,
} from './game/types';
import {
  createMatchRoom,
  startNextRoundInRoom,
  startRematchInRoom,
  surrenderCurrentRound,
  syncProfileToRoom,
  updateBoardInRoom,
} from './services/matchService';
import {
  loadPlayerProfile,
  recordMatchOutcome,
  savePlayerProfile,
} from './services/profileService';

function getInitialAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

export default function App() {
  const [profile, setProfile] = useState<PlayerProfile>(() =>
    loadPlayerProfile()
  );

  const [lobbyConfig, setLobbyConfig] = useState<GameConfig>(() => ({
    mode: loadPlayerProfile().preferredMode,
    opponent: 'ai',
    aiDifficulty: 'medium',
    targetScore: 1,
    scoringMode: 'wins',
  }));

  const [screen, setScreen] = useState<'title' | 'playing'>(() =>
    getInitialAutostart() ? 'playing' : 'title'
  );

  const [room, setRoom] = useState<RoomState>(() =>
    createMatchRoom({
      mode: lobbyConfig.mode,
      opponent: lobbyConfig.opponent,
      aiDifficulty: lobbyConfig.aiDifficulty,
      targetScore: lobbyConfig.targetScore ?? 1,
      scoringMode: lobbyConfig.scoringMode ?? 'wins',
      profile,
    })
  );

  const [selectedSource, setSelectedSource] = useState<number | 'bar' | null>(
    null
  );
  const [diceRolling, setDiceRolling] = useState(false);
  const [autoRoll, setAutoRoll] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const timersRef = useRef<number[]>([]);
  const aiRunningTurnRef = useRef<number | null>(null);
  const recordedMatchIdRef = useRef<string | null>(null);

  const gameState = room.boardState;

  const clearScheduledTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => clearScheduledTimers();
  }, [clearScheduledTimers]);

  // Live 1s countdown clock for active turn timer
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'playing' ||
      room.turnDeadline === null
    ) {
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [screen, room.status, room.turnDeadline]);

  const secondsLeft = useMemo(() => {
    if (room.status !== 'playing' || room.turnDeadline === null) return null;
    return Math.max(0, Math.ceil((room.turnDeadline - nowMs) / 1000));
  }, [nowMs, room.status, room.turnDeadline]);

  // Sync document.body.dataset.state
  useEffect(() => {
    if (screen === 'title') {
      document.body.dataset.state = 'title';
    } else if (room.status === 'round_over' || room.status === 'match_over') {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [screen, room.status]);

  // Record completed match stats once when match reaches match_over
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'match_over' ||
      !room.lastRoundResult
    ) {
      return;
    }
    const matchKey = `${room.roomId}:${room.roundNumber}`;
    if (recordedMatchIdRef.current === matchKey) return;
    recordedMatchIdRef.current = matchKey;

    if (room.opponent !== 'local') {
      const whiteWonMatch = room.scores.white >= room.scores.black;
      const wonByMars = room.lastRoundResult.rank === 'mars';
      setProfile((prev) => {
        const updated = recordMatchOutcome(prev, {
          won: whiteWonMatch,
          wonByMars,
        });
        return updated;
      });
    }
  }, [
    room.lastRoundResult,
    room.opponent,
    room.roomId,
    room.roundNumber,
    room.scores.black,
    room.scores.white,
    room.status,
    screen,
  ]);

  const applyBoardUpdate = useCallback(
    (updater: (prev: GameState) => GameState) => {
      const ts = Date.now();
      setRoom((prevRoom) => {
        if (prevRoom.status !== 'playing') return prevRoom;
        const nextBoard = updater(prevRoom.boardState);
        return updateBoardInRoom(prevRoom, nextBoard, ts);
      });
    },
    []
  );

  const isAITurn =
    screen === 'playing' &&
    room.status === 'playing' &&
    gameState.config.opponent === 'ai' &&
    gameState.currentPlayer === 'black' &&
    !gameState.winInfo;

  const isHumanTurn =
    screen === 'playing' &&
    room.status === 'playing' &&
    !isAITurn &&
    !gameState.winInfo;

  const legalSteps = useMemo(
    () =>
      screen === 'playing' && room.status === 'playing'
        ? getLegalNextSteps(gameState)
        : [],
    [screen, room.status, gameState]
  );

  const moveOptionsForSelected = useMemo(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'playing' ||
      !isHumanTurn ||
      selectedSource === null ||
      gameState.turnPhase !== 'moving'
    ) {
      return [];
    }
    return getLegalMoveOptionsForSource(gameState, selectedSource);
  }, [screen, room.status, isHumanTurn, selectedSource, gameState]);

  // Auto-select Bar when human has checkers on Bar
  useEffect(() => {
    if (!isHumanTurn || gameState.turnPhase !== 'moving') {
      return;
    }
    if (gameState.bar[gameState.currentPlayer] > 0) {
      setSelectedSource('bar');
    } else if (selectedSource === 'bar') {
      setSelectedSource(null);
    }
  }, [
    isHumanTurn,
    gameState.turnPhase,
    gameState.bar,
    gameState.currentPlayer,
    selectedSource,
  ]);

  const handleStartMatch = useCallback(
    (options?: { roomCode?: string; onlineSparringBot?: boolean }) => {
      clearScheduledTimers();
      aiRunningTurnRef.current = null;
      recordedMatchIdRef.current = null;
      setDiceRolling(false);
      setSelectedSource(null);

      const newRoom = createMatchRoom({
        mode: lobbyConfig.mode,
        opponent: lobbyConfig.opponent,
        aiDifficulty: lobbyConfig.aiDifficulty,
        targetScore: lobbyConfig.targetScore ?? 1,
        scoringMode: lobbyConfig.scoringMode ?? 'wins',
        profile,
        roomCode: options?.roomCode ?? null,
        onlineStatus:
          lobbyConfig.opponent === 'online' ? 'connected' : 'idle',
        opponentPlayerOverride: options?.onlineSparringBot
          ? {
              id: 'online_sparring_bot',
              name: `Спарринг-Бот (${options.roomCode ?? 'Комната'})`,
              avatar: { type: 'preset', id: 'falcon' },
              rating: 1260,
              isBot: true,
            }
          : undefined,
      });

      setRoom(newRoom);
      setNowMs(Date.now());
      setScreen('playing');

      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    [clearScheduledTimers, lobbyConfig, profile]
  );

  const handleBackToMenu = useCallback(() => {
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    setDiceRolling(false);
    setSelectedSource(null);
    setScreen('title');
  }, [clearScheduledTimers]);

  const handleNextRound = useCallback(() => {
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    setDiceRolling(false);
    setSelectedSource(null);
    setRoom((prev) => startNextRoundInRoom(prev, Date.now()));
    setNowMs(Date.now());
  }, [clearScheduledTimers]);

  const handleRematch = useCallback(() => {
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    recordedMatchIdRef.current = null;
    setDiceRolling(false);
    setSelectedSource(null);
    setRoom((prev) => startRematchInRoom(prev, Date.now()));
    setNowMs(Date.now());
  }, [clearScheduledTimers]);

  const handleSurrender = useCallback(() => {
    if (screen !== 'playing' || room.status !== 'playing') return;
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    setDiceRolling(false);
    setSelectedSource(null);
    const surrenderingSide =
      room.opponent === 'local' ? room.boardState.currentPlayer : 'white';
    setRoom((prev) => surrenderCurrentRound(prev, surrenderingSide));
  }, [clearScheduledTimers, room.boardState.currentPlayer, room.opponent, room.status, screen]);

  const handleSaveProfile = useCallback((updated: PlayerProfile) => {
    savePlayerProfile(updated);
    setProfile(updated);
    setRoom((prev) => syncProfileToRoom(prev, updated));
  }, []);

  const playSoundForOption = useCallback(
    (option: MoveOption, nextWin: boolean) => {
      if (nextWin) {
        playVictorySound(muted);
        return;
      }
      if (option.to === 'off') {
        playBearOffSound(muted);
      } else if (option.hitsCount > 0) {
        playCheckerHitSound(muted);
      } else {
        playCheckerMoveSound(muted);
      }
    },
    [muted]
  );

  const playSoundForStep = useCallback(
    (step: MoveStep, nextWin: boolean) => {
      if (nextWin) {
        playVictorySound(muted);
        return;
      }
      if (step.to === 'off') {
        playBearOffSound(muted);
      } else if (step.isHit) {
        playCheckerHitSound(muted);
      } else {
        playCheckerMoveSound(muted);
      }
    },
    [muted]
  );

  const handleRollDice = useCallback(() => {
    if (!isHumanTurn || gameState.turnPhase !== 'waiting_roll' || diceRolling) {
      return;
    }
    const [d1, d2] = rollDicePair();
    setDiceRolling(true);
    playDiceRollSound(muted);
    applyBoardUpdate((prev) => startTurnWithDice(prev, d1, d2));

    scheduleTimer(() => {
      setDiceRolling(false);
    }, 380);
  }, [
    applyBoardUpdate,
    diceRolling,
    gameState.turnPhase,
    isHumanTurn,
    muted,
    scheduleTimer,
  ]);

  const handleExecuteOption = useCallback(
    (option: MoveOption) => {
      if (!isHumanTurn || gameState.turnPhase !== 'moving') return;
      if (option.steps.length === 0) return;

      setSelectedSource(null);
      applyBoardUpdate((prev) => {
        const next = applyMoveSequence(prev, option.steps);
        playSoundForOption(option, Boolean(next.winInfo));

        if (next.winInfo) {
          return next;
        }

        const remainingLegal = getLegalNextSteps(next);
        if (remainingLegal.length === 0) {
          return confirmTurn(next);
        }

        return next;
      });
    },
    [applyBoardUpdate, gameState.turnPhase, isHumanTurn, playSoundForOption]
  );

  const handleUndo = useCallback(() => {
    if (!isHumanTurn || gameState.undoStack.length === 0) return;
    playCheckerMoveSound(muted);
    applyBoardUpdate((prev) => undoLastMoveStep(prev));
    setSelectedSource(null);
  }, [applyBoardUpdate, gameState.undoStack.length, isHumanTurn, muted]);

  const handleSelectSource = useCallback(
    (source: number | 'bar') => {
      if (!isHumanTurn || gameState.turnPhase !== 'moving') return;
      setSelectedSource((prev) => (prev === source ? null : source));
    },
    [gameState.turnPhase, isHumanTurn]
  );

  // Auto-roll for human turn when enabled
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'playing' ||
      !autoRoll ||
      !isHumanTurn ||
      gameState.turnPhase !== 'waiting_roll' ||
      diceRolling ||
      rulesOpen ||
      profileOpen
    ) {
      return;
    }

    const id = window.setTimeout(() => {
      handleRollDice();
    }, 480);

    return () => window.clearTimeout(id);
  }, [
    autoRoll,
    diceRolling,
    gameState.turnPhase,
    handleRollDice,
    isHumanTurn,
    profileOpen,
    room.status,
    rulesOpen,
    screen,
  ]);

  // Auto-pass when no_moves right after dice roll
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'playing' ||
      gameState.turnPhase !== 'no_moves'
    ) {
      return;
    }
    playNoMovesSound(muted);
    const id = window.setTimeout(() => {
      setSelectedSource(null);
      applyBoardUpdate((prev) =>
        prev.turnPhase === 'no_moves' ? confirmTurn(prev) : prev
      );
    }, 1150);
    return () => window.clearTimeout(id);
  }, [applyBoardUpdate, gameState.turnPhase, muted, room.status, screen]);

  // AI turn orchestration
  useEffect(() => {
    if (!isAITurn || room.status !== 'playing') return;

    if (gameState.turnPhase === 'waiting_roll') {
      if (aiRunningTurnRef.current === gameState.turnNumber) return;
      aiRunningTurnRef.current = gameState.turnNumber;

      scheduleTimer(() => {
        const [d1, d2] = rollDicePair();
        setDiceRolling(true);
        playDiceRollSound(muted);
        applyBoardUpdate((prev) => startTurnWithDice(prev, d1, d2));

        scheduleTimer(() => {
          setDiceRolling(false);
        }, 380);
      }, 480);
      return;
    }

    if (
      gameState.turnPhase === 'moving' &&
      aiRunningTurnRef.current === gameState.turnNumber
    ) {
      aiRunningTurnRef.current = -gameState.turnNumber;

      const plannedSteps = chooseAITurnMoves(
        gameState,
        gameState.config.aiDifficulty
      );

      if (plannedSteps.length === 0) {
        scheduleTimer(() => {
          applyBoardUpdate((prev) => confirmTurn(prev));
        }, 550);
        return;
      }

      plannedSteps.forEach((step, idx) => {
        scheduleTimer(() => {
          applyBoardUpdate((prev) => {
            if (prev.winInfo || prev.currentPlayer !== 'black') return prev;
            const next = applyMoveStep(prev, step);
            playSoundForStep(step, Boolean(next.winInfo));
            return next;
          });
        }, 620 * (idx + 1));
      });

      scheduleTimer(() => {
        applyBoardUpdate((prev) => {
          if (prev.winInfo || prev.currentPlayer !== 'black') return prev;
          return confirmTurn(prev);
        });
      }, 620 * plannedSteps.length + 520);
    }
  }, [
    applyBoardUpdate,
    gameState,
    isAITurn,
    muted,
    playSoundForStep,
    room.status,
    scheduleTimer,
  ]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (profileOpen) {
        if (e.key === 'Escape') setProfileOpen(false);
        return;
      }

      if (rulesOpen) {
        if (e.key === 'Escape') setRulesOpen(false);
        return;
      }

      if (screen === 'title') {
        if (e.key === 'Enter') {
          if (
            e.target instanceof HTMLInputElement ||
            (e.target instanceof HTMLButtonElement &&
              e.target.dataset.start !== 'true')
          ) {
            return;
          }
          e.preventDefault();
          handleStartMatch();
        }
        return;
      }

      if (room.status !== 'playing' || gameState.winInfo) return;

      if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
        handleRollDice();
      } else if (
        e.key === 'z' ||
        e.key === 'Z' ||
        e.key === 'я' ||
        e.key === 'Я'
      ) {
        handleUndo();
      } else if (e.key === 'Escape') {
        setSelectedSource(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    gameState.winInfo,
    handleRollDice,
    handleStartMatch,
    handleUndo,
    profileOpen,
    room.status,
    rulesOpen,
    screen,
  ]);

  const whitePip = useMemo(
    () => getPipCount(gameState, 'white'),
    [gameState]
  );
  const blackPip = useMemo(
    () => getPipCount(gameState, 'black'),
    [gameState]
  );

  const canClickBoardToRoll =
    isHumanTurn &&
    gameState.turnPhase === 'waiting_roll' &&
    !autoRoll &&
    !diceRolling;

  const turnStatusMessage = useMemo(() => {
    if (room.status === 'round_over' || room.status === 'match_over') {
      return 'Партия завершена';
    }
    if (gameState.turnPhase === 'no_moves') return 'Нет доступных ходов';
    if (isAITurn) return 'Соперник думает…';
    if (gameState.turnPhase === 'waiting_roll') {
      return autoRoll
        ? 'Автобросок кубиков…'
        : 'Бросьте кубики или нажмите на доску';
    }
    if (gameState.bar[gameState.currentPlayer] > 0) {
      return 'Выведите шашку с центрального бара';
    }
    if (selectedSource !== null) {
      return 'Выберите подсвеченный пункт назначения';
    }
    return 'Выберите подсвеченную шашку для хода';
  }, [autoRoll, gameState, isAITurn, room.status, selectedSource]);

  return (
    <div
      className={
        screen === 'playing'
          ? 'min-h-[100dvh] lg:h-[100dvh] lg:max-h-[100dvh] lg:overflow-hidden w-full wood-table-bg text-[#f3ead8] flex flex-col'
          : 'min-h-screen w-full wood-table-bg text-[#f3ead8] flex flex-col'
      }
    >
      {screen === 'title' ? (
        <TitleScreen
          config={lobbyConfig}
          profile={profile}
          onChangeConfig={setLobbyConfig}
          onStartGame={handleStartMatch}
          onOpenRules={() => setRulesOpen(true)}
          onOpenProfile={() => setProfileOpen(true)}
        />
      ) : (
        <main className="flex-1 min-h-0 w-full max-w-[1140px] mx-auto p-2 sm:p-3 lg:max-h-[680px] lg:my-auto flex flex-col lg:flex-row items-stretch gap-2 lg:gap-4">
          {/* Left Desktop Sidebar + Mobile Top/Bottom Panels */}
          <GameSidebar
            room={room}
            whitePip={whitePip}
            blackPip={blackPip}
            secondsLeft={secondsLeft}
            autoRoll={autoRoll}
            muted={muted}
            canUndo={isHumanTurn && gameState.undoStack.length > 0}
            canSurrender={room.status === 'playing'}
            onToggleAutoRoll={() => setAutoRoll((prev) => !prev)}
            onToggleMute={() => setMuted((m) => !m)}
            onUndo={handleUndo}
            onSurrender={handleSurrender}
            onBackToMenu={handleBackToMenu}
            onOpenProfile={() => setProfileOpen(true)}
            onOpenRules={() => setRulesOpen(true)}
          />

          {/* Right Main Zone: Adaptive Board + Compact Dice Dock */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col justify-between items-center gap-2">
            <BackgammonBoard
              state={gameState}
              legalSteps={legalSteps}
              moveOptionsForSelected={moveOptionsForSelected}
              selectedSource={selectedSource}
              isHumanTurn={isHumanTurn}
              canClickBoardToRoll={canClickBoardToRoll}
              onSelectSource={handleSelectSource}
              onExecuteOption={handleExecuteOption}
              onBoardRoll={handleRollDice}
            />

            {/* Compact Dice & Primary Roll Strip under the Board */}
            <div className="w-full max-w-[820px] shrink-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 py-1.5 sm:h-12 rounded-xl bg-[#1b120c]/95 border border-[#49301d] shadow-md">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <DiceTray
                  dice={gameState.dice}
                  diceSlots={gameState.diceSlots}
                  rolling={diceRolling}
                />
                <div
                  className={`text-xs sm:text-sm font-medium truncate ${
                    gameState.turnPhase === 'no_moves'
                      ? 'text-[#f87171]'
                      : 'text-[#d8c7ae]'
                  }`}
                  data-testid="turn-status"
                >
                  {turnStatusMessage}
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!isHumanTurn || gameState.undoStack.length === 0}
                  className="lg:hidden inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#4a311f] bg-[#261911] hover:bg-[#332217] disabled:opacity-40 text-[#ebdec9] font-semibold text-xs transition-colors whitespace-nowrap"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Отменить</span>
                </button>

                <button
                  type="button"
                  onClick={handleRollDice}
                  disabled={
                    !isHumanTurn ||
                    gameState.turnPhase !== 'waiting_roll' ||
                    diceRolling
                  }
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#d4a359] hover:bg-[#e1b46c] disabled:bg-[#332216] disabled:text-[#7c654d] text-[#1a1008] font-bold text-xs sm:text-sm transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                >
                  <Dices className="w-4 h-4" />
                  <span>Бросить кубики</span>
                </button>
              </div>
            </div>
          </div>
        </main>
      )}

      <RulesModal
        open={rulesOpen}
        initialMode={screen === 'title' ? lobbyConfig.mode : room.mode}
        onClose={() => setRulesOpen(false)}
      />

      <ProfileModal
        open={profileOpen}
        profile={profile}
        onSave={handleSaveProfile}
        onClose={() => setProfileOpen(false)}
      />

      {screen === 'playing' &&
        (room.status === 'round_over' || room.status === 'match_over') && (
          <GameOverModal
            room={room}
            onNextRound={handleNextRound}
            onRematch={handleRematch}
            onBackToMenu={handleBackToMenu}
          />
        )}
    </div>
  );
}
