import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { Dices, Undo2 } from 'lucide-react';
import {
  playBearOffSound,
  playCheckerHitSound,
  playCheckerMoveSound,
  playDiceRollSound,
  playNoMovesSound,
  playVictorySound,
} from './audio/soundEffects';
import { AccountPage } from './components/AccountPage';
import { BackgammonBoard } from './components/BackgammonBoard';
import { DiceTray } from './components/DiceTray';
import { GameOverModal } from './components/GameOverModal';
import { GameSidebar } from './components/GameSidebar';
import { ProfileModal } from './components/ProfileModal';
import {
  RegistrationFormValues,
  RegistrationModal,
} from './components/RegistrationModal';
import { RulesModal } from './components/RulesModal';
import { TitleScreen } from './components/TitleScreen';
import {
  signInWithGoogle,
  signOutFirebase,
  subscribeToAuth,
} from './firebase';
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
  FirestoreRoomDoc,
  abandonOnlineRoom,
  createOnlineRoom,
  deleteWaitingOnlineRoom,
  findOrCreateQuickMatch,
  firestoreDocToRoomState,
  joinOnlineRoomByCode,
  normalizeRoomCode,
  pushOnlineMove,
  pushOnlineNextRoundOrRematch,
  pushOnlineRoundResolution,
  subscribeToOnlineRoom,
} from './services/onlineRoomService';
import {
  loadPlayerProfile,
  recordMatchOutcome,
  savePlayerProfile,
} from './services/profileService';
import {
  fetchCloudUserProfile,
  saveCloudUserProfile,
} from './services/userProfileService';

function getInitialAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

function getInitialRoomParam(): string {
  if (typeof window === 'undefined') return '';
  const raw = new URLSearchParams(window.location.search).get('room');
  return raw ? normalizeRoomCode(raw) : '';
}

export default function App() {
  const initialRoomParam = useMemo(() => getInitialRoomParam(), []);

  const [profile, setProfile] = useState<PlayerProfile>(() =>
    loadPlayerProfile()
  );

  const [lobbyConfig, setLobbyConfig] = useState<GameConfig>(() => ({
    mode: loadPlayerProfile().preferredMode,
    opponent: getInitialRoomParam() ? 'online' : 'ai',
    aiDifficulty: 'medium',
    targetScore: 1,
    scoringMode: 'wins',
  }));

  const [screen, setScreen] = useState<'title' | 'playing' | 'account'>(() =>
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

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [guestEntered, setGuestEntered] = useState<boolean>(() =>
    getInitialAutostart()
  );
  const [cloudProfileLoaded, setCloudProfileLoaded] = useState(false);
  const [needsCloudRegistration, setNeedsCloudRegistration] = useState(false);
  const [regBusy, setRegBusy] = useState(false);
  const [waitingOnlineRoom, setWaitingOnlineRoom] =
    useState<FirestoreRoomDoc | null>(null);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);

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
  const roomRef = useRef<RoomState>(room);
  const screenRef = useRef(screen);
  const mutedRef = useRef(muted);
  const onlineUnsubRef = useRef<(() => void) | null>(null);
  const activeOnlineCodeRef = useRef<string | null>(null);
  const didAutoJoinUrlRef = useRef(false);
  const pendingRegistrationRef = useRef<RegistrationFormValues | null>(null);

  roomRef.current = room;
  screenRef.current = screen;
  mutedRef.current = muted;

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

  const detachOnlineRoom = useCallback(() => {
    onlineUnsubRef.current?.();
    onlineUnsubRef.current = null;
    activeOnlineCodeRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearScheduledTimers();
      detachOnlineRoom();
    };
  }, [clearScheduledTimers, detachOnlineRoom]);

  // Subscribe to Firebase Auth state & sync cloud user profile
  useEffect(() => {
    let active = true;
    const unsub = subscribeToAuth((user) => {
      if (!active) return;
      setAuthUser(user);
      setAuthLoading(false);

      if (!user) {
        setCloudProfileLoaded(true);
        setNeedsCloudRegistration(false);
        return;
      }

      // If registration form explicitly triggered sign-in, let handleRegisterGoogle handle persistence
      if (pendingRegistrationRef.current) {
        return;
      }

      setCloudProfileLoaded(false);
      void fetchCloudUserProfile(user.uid)
        .then((cloudProfile) => {
          if (!active) return;
          if (cloudProfile) {
            savePlayerProfile(cloudProfile);
            setProfile(cloudProfile);
            setLobbyConfig((prev) => ({
              ...prev,
              mode: cloudProfile.preferredMode,
            }));
            setNeedsCloudRegistration(false);
          } else {
            setNeedsCloudRegistration(true);
          }
        })
        .catch((err) => {
          if (!active) return;
          console.error('Failed to fetch user profile:', err);
          setNeedsCloudRegistration(false);
        })
        .finally(() => {
          if (active) {
            setCloudProfileLoaded(true);
          }
        });
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const attachOnlineRoom = useCallback(
    (code: string, currentUid: string) => {
      detachOnlineRoom();
      activeOnlineCodeRef.current = code;

      onlineUnsubRef.current = subscribeToOnlineRoom(
        code,
        (docData) => {
          if (!docData) {
            setWaitingOnlineRoom(null);
            detachOnlineRoom();
            if (
              screenRef.current === 'playing' &&
              roomRef.current.opponent === 'online'
            ) {
              const abandonedRoom: RoomState = {
                ...roomRef.current,
                status: 'abandoned',
                onlineStatus: 'disconnected',
                turnDeadline: null,
              };
              roomRef.current = abandonedRoom;
              setRoom(abandonedRoom);
            }
            return;
          }

          if (docData.status === 'waiting') {
            setWaitingOnlineRoom(docData);
            return;
          }

          setWaitingOnlineRoom(null);
          const nextRoom = firestoreDocToRoomState(docData, currentUid);
          const prevRoom = roomRef.current;

          if (
            screenRef.current === 'playing' &&
            prevRoom.roomCode === nextRoom.roomCode
          ) {
            if (
              (nextRoom.status === 'round_over' ||
                nextRoom.status === 'match_over') &&
              prevRoom.status === 'playing'
            ) {
              playVictorySound(mutedRef.current);
            } else if (nextRoom.status === 'playing') {
              const prevBoard = prevRoom.boardState;
              const nextBoard = nextRoom.boardState;
              if (
                nextBoard.turnPhase === 'no_moves' &&
                (prevBoard.turnPhase !== 'no_moves' ||
                  prevBoard.turnNumber !== nextBoard.turnNumber)
              ) {
                playNoMovesSound(mutedRef.current);
              } else if (
                nextBoard.dice &&
                nextBoard.turnPhase === 'moving' &&
                (prevBoard.turnPhase === 'waiting_roll' ||
                  prevBoard.turnNumber !== nextBoard.turnNumber)
              ) {
                playDiceRollSound(mutedRef.current);
              } else if (
                nextBoard.lastMove &&
                JSON.stringify(nextBoard.lastMove) !==
                  JSON.stringify(prevBoard.lastMove)
              ) {
                if (nextBoard.lastMove.to === 'off') {
                  playBearOffSound(mutedRef.current);
                } else if (nextBoard.lastMove.isHit) {
                  playCheckerHitSound(mutedRef.current);
                } else {
                  playCheckerMoveSound(mutedRef.current);
                }
              }
            }
          }

          if (
            prevRoom.boardState.currentPlayer !==
              nextRoom.boardState.currentPlayer ||
            nextRoom.status !== 'playing'
          ) {
            setSelectedSource(null);
            setDiceRolling(false);
          }

          roomRef.current = nextRoom;
          setRoom(nextRoom);
          if (screenRef.current !== 'playing') {
            setNowMs(Date.now());
            setScreen('playing');
          }
        },
        (err) => {
          setOnlineError(
            err.message.includes('permission') ||
              err.message.includes('PERMISSION_DENIED')
              ? 'Нет доступа к комнате. Проверьте авторизацию Google.'
              : 'Ошибка синхронизации онлайн-комнаты.'
          );
        }
      );
    },
    [detachOnlineRoom]
  );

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
    if (screen === 'title' || screen === 'account') {
      document.body.dataset.state = 'title';
    } else if (
      room.status === 'round_over' ||
      room.status === 'match_over' ||
      room.status === 'abandoned'
    ) {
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
      const mySide = room.localSide ?? 'white';
      const oppSide = mySide === 'white' ? 'black' : 'white';
      const myWonMatch = room.scores[mySide] >= room.scores[oppSide];
      const wonByMars =
        myWonMatch && room.lastRoundResult.rank === 'mars';
      setProfile((prev) => {
        const updated = recordMatchOutcome(prev, {
          won: myWonMatch,
          wonByMars,
        });
        if (authUser && !needsCloudRegistration) {
          void saveCloudUserProfile(authUser.uid, updated).catch((err) => {
            console.error('Failed to sync match stats to cloud profile:', err);
          });
        }
        return updated;
      });
    }
  }, [
    authUser,
    needsCloudRegistration,
    room.lastRoundResult,
    room.localSide,
    room.opponent,
    room.roomId,
    room.roundNumber,
    room.scores,
    room.status,
    screen,
  ]);

  const applyBoardUpdate = useCallback(
    (updater: (prev: GameState) => GameState) => {
      const currentRoom = roomRef.current;
      if (currentRoom.status !== 'playing') return;
      const ts = Date.now();
      const nextBoard = updater(currentRoom.boardState);
      const nextRoom = updateBoardInRoom(currentRoom, nextBoard, ts);
      roomRef.current = nextRoom;
      setRoom(nextRoom);

      if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
        if (
          nextRoom.status === 'round_over' ||
          nextRoom.status === 'match_over'
        ) {
          void pushOnlineRoundResolution(currentRoom.roomCode, nextRoom).catch(
            (err) => {
              console.error('Failed to push round resolution:', err);
            }
          );
        } else {
          void pushOnlineMove(
            currentRoom.roomCode,
            nextRoom.boardState,
            nextRoom.turnDeadline
          ).catch((err) => {
            console.error('Failed to push online move:', err);
          });
        }
      }
    },
    []
  );

  const isAITurn =
    screen === 'playing' &&
    room.status === 'playing' &&
    gameState.config.opponent === 'ai' &&
    gameState.currentPlayer === 'black' &&
    !gameState.winInfo;

  const localOnlineSide = room.localSide ?? 'white';
  const isOnlineOpponentTurn =
    screen === 'playing' &&
    room.status === 'playing' &&
    room.opponent === 'online' &&
    gameState.currentPlayer !== localOnlineSide &&
    !gameState.winInfo;

  const isHumanTurn =
    screen === 'playing' &&
    room.status === 'playing' &&
    !isAITurn &&
    !isOnlineOpponentTurn &&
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

  const handleSignInGoogle = useCallback(async () => {
    setAuthError(null);
    setRegBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Не удалось войти через Google'
      );
    } finally {
      setRegBusy(false);
    }
  }, []);

  const handleRegisterGoogle = useCallback(
    async (values: RegistrationFormValues) => {
      setAuthError(null);
      setRegBusy(true);
      pendingRegistrationRef.current = values;
      try {
        const user = await signInWithGoogle();
        const existingCloud = await fetchCloudUserProfile(user.uid);
        const mergedProfile: PlayerProfile = {
          ...(existingCloud ?? profile),
          id: user.uid,
          name: values.name,
          country: values.country,
          preferredMode: values.preferredMode,
          avatar: values.avatar,
        };
        const saved = await saveCloudUserProfile(user.uid, mergedProfile);
        savePlayerProfile(saved);
        setProfile(saved);
        setLobbyConfig((prev) => ({
          ...prev,
          mode: saved.preferredMode,
        }));
        setNeedsCloudRegistration(false);
        setCloudProfileLoaded(true);
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Не удалось завершить регистрацию'
        );
      } finally {
        pendingRegistrationRef.current = null;
        setRegBusy(false);
      }
    },
    [profile]
  );

  const handleCompleteCloudRegistration = useCallback(
    async (values: RegistrationFormValues) => {
      if (!authUser) return;
      setAuthError(null);
      setRegBusy(true);
      try {
        const nextProfile: PlayerProfile = {
          ...profile,
          id: authUser.uid,
          name: values.name,
          country: values.country,
          preferredMode: values.preferredMode,
          avatar: values.avatar,
        };
        const saved = await saveCloudUserProfile(authUser.uid, nextProfile);
        savePlayerProfile(saved);
        setProfile(saved);
        setLobbyConfig((prev) => ({
          ...prev,
          mode: saved.preferredMode,
        }));
        setNeedsCloudRegistration(false);
        setCloudProfileLoaded(true);
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Не удалось сохранить профиль'
        );
      } finally {
        setRegBusy(false);
      }
    },
    [authUser, profile]
  );

  const handleContinueAsGuest = useCallback(
    (values: RegistrationFormValues) => {
      setAuthError(null);
      if (values.name && values.name !== 'Игрок') {
        const updated: PlayerProfile = {
          ...profile,
          name: values.name,
          country: values.country,
          preferredMode: values.preferredMode,
          avatar: values.avatar,
        };
        savePlayerProfile(updated);
        setProfile(updated);
        setLobbyConfig((prev) => ({
          ...prev,
          mode: updated.preferredMode,
        }));
      }
      setGuestEntered(true);
    },
    [profile]
  );

  const handleSignOutGoogle = useCallback(async () => {
    if (waitingOnlineRoom) {
      const code = waitingOnlineRoom.roomCode;
      detachOnlineRoom();
      setWaitingOnlineRoom(null);
      await deleteWaitingOnlineRoom(code).catch(() => {});
    }
    setOnlineError(null);
    setGuestEntered(false);
    setScreen('title');
    await signOutFirebase();
  }, [detachOnlineRoom, waitingOnlineRoom]);

  const handleCreateOnlineRoom = useCallback(async () => {
    if (!authUser) return;
    setOnlineBusy(true);
    setOnlineError(null);
    try {
      if (waitingOnlineRoom) {
        detachOnlineRoom();
        await deleteWaitingOnlineRoom(waitingOnlineRoom.roomCode).catch(
          () => {}
        );
        setWaitingOnlineRoom(null);
      }
      const created = await createOnlineRoom({
        mode: lobbyConfig.mode,
        targetScore: lobbyConfig.targetScore ?? 1,
        scoringMode: lobbyConfig.scoringMode ?? 'wins',
        profile,
        hostUid: authUser.uid,
        isPublic: false,
      });
      setWaitingOnlineRoom(created);
      attachOnlineRoom(created.roomCode, authUser.uid);
    } catch (err) {
      setOnlineError(
        err instanceof Error ? err.message : 'Не удалось создать комнату'
      );
    } finally {
      setOnlineBusy(false);
    }
  }, [
    attachOnlineRoom,
    authUser,
    detachOnlineRoom,
    lobbyConfig.mode,
    lobbyConfig.scoringMode,
    lobbyConfig.targetScore,
    profile,
    waitingOnlineRoom,
  ]);

  const handleJoinOnlineRoom = useCallback(
    async (rawCode: string) => {
      if (!authUser) return;
      setOnlineBusy(true);
      setOnlineError(null);
      try {
        const res = await joinOnlineRoomByCode({
          roomCode: rawCode,
          profile,
          guestUid: authUser.uid,
        });
        if (res.kind === 'waiting_own') {
          setWaitingOnlineRoom(res.room);
          attachOnlineRoom(res.room.roomCode, authUser.uid);
          setOnlineError(
            'Это ваша собственная комната — она ждёт подключения друга.'
          );
          return;
        }
        setWaitingOnlineRoom(null);
        const nextRoom = firestoreDocToRoomState(res.room, authUser.uid);
        roomRef.current = nextRoom;
        setRoom(nextRoom);
        setNowMs(Date.now());
        setScreen('playing');
        attachOnlineRoom(res.room.roomCode, authUser.uid);
      } catch (err) {
        setOnlineError(
          err instanceof Error
            ? err.message
            : 'Не удалось подключиться к комнате'
        );
      } finally {
        setOnlineBusy(false);
      }
    },
    [attachOnlineRoom, authUser, profile]
  );

  const handleQuickSearchOnline = useCallback(async () => {
    if (!authUser) return;
    setOnlineBusy(true);
    setOnlineError(null);
    try {
      if (waitingOnlineRoom) {
        detachOnlineRoom();
        await deleteWaitingOnlineRoom(waitingOnlineRoom.roomCode).catch(
          () => {}
        );
        setWaitingOnlineRoom(null);
      }
      const res = await findOrCreateQuickMatch({
        mode: lobbyConfig.mode,
        targetScore: lobbyConfig.targetScore ?? 1,
        scoringMode: lobbyConfig.scoringMode ?? 'wins',
        profile,
        uid: authUser.uid,
      });
      if (res.kind === 'waiting') {
        setWaitingOnlineRoom(res.room);
        attachOnlineRoom(res.room.roomCode, authUser.uid);
      } else {
        setWaitingOnlineRoom(null);
        const nextRoom = firestoreDocToRoomState(res.room, authUser.uid);
        roomRef.current = nextRoom;
        setRoom(nextRoom);
        setNowMs(Date.now());
        setScreen('playing');
        attachOnlineRoom(res.room.roomCode, authUser.uid);
      }
    } catch (err) {
      setOnlineError(
        err instanceof Error ? err.message : 'Ошибка быстрого поиска'
      );
    } finally {
      setOnlineBusy(false);
    }
  }, [
    attachOnlineRoom,
    authUser,
    detachOnlineRoom,
    lobbyConfig.mode,
    lobbyConfig.scoringMode,
    lobbyConfig.targetScore,
    profile,
    waitingOnlineRoom,
  ]);

  const handleCancelWaitingOnline = useCallback(async () => {
    const code = waitingOnlineRoom?.roomCode;
    detachOnlineRoom();
    setWaitingOnlineRoom(null);
    setOnlineError(null);
    if (code) {
      await deleteWaitingOnlineRoom(code).catch(() => {});
    }
  }, [detachOnlineRoom, waitingOnlineRoom]);

  // Auto-join invite link (?room=NRD-XXXX) once user is signed in and registered
  useEffect(() => {
    if (
      !initialRoomParam ||
      !authUser ||
      !cloudProfileLoaded ||
      needsCloudRegistration ||
      didAutoJoinUrlRef.current ||
      screen !== 'title'
    ) {
      return;
    }
    didAutoJoinUrlRef.current = true;
    void handleJoinOnlineRoom(initialRoomParam);
  }, [
    authUser,
    cloudProfileLoaded,
    handleJoinOnlineRoom,
    initialRoomParam,
    needsCloudRegistration,
    screen,
  ]);

  const handleStartMatch = useCallback(
    (options?: { roomCode?: string; onlineSparringBot?: boolean }) => {
      clearScheduledTimers();
      aiRunningTurnRef.current = null;
      recordedMatchIdRef.current = null;
      setDiceRolling(false);
      setSelectedSource(null);

      if (waitingOnlineRoom) {
        const waitingCode = waitingOnlineRoom.roomCode;
        detachOnlineRoom();
        setWaitingOnlineRoom(null);
        void deleteWaitingOnlineRoom(waitingCode).catch(() => {});
      }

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

      roomRef.current = newRoom;
      setRoom(newRoom);
      setNowMs(Date.now());
      setScreen('playing');

      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    [
      clearScheduledTimers,
      detachOnlineRoom,
      lobbyConfig,
      profile,
      waitingOnlineRoom,
    ]
  );

  const handleBackToMenu = useCallback(() => {
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    setDiceRolling(false);
    setSelectedSource(null);

    const currentRoom = roomRef.current;
    if (
      currentRoom.opponent === 'online' &&
      currentRoom.roomCode &&
      currentRoom.status !== 'abandoned'
    ) {
      void abandonOnlineRoom(currentRoom.roomCode);
    }
    detachOnlineRoom();
    setWaitingOnlineRoom(null);

    if (
      typeof window !== 'undefined' &&
      window.location.search.includes('room=')
    ) {
      window.history.replaceState(null, '', window.location.pathname);
    }

    setScreen('title');
  }, [clearScheduledTimers, detachOnlineRoom]);

  const handleNextRound = useCallback(() => {
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    setDiceRolling(false);
    setSelectedSource(null);
    const currentRoom = roomRef.current;
    const nextRoom = startNextRoundInRoom(currentRoom, Date.now());
    roomRef.current = nextRoom;
    setRoom(nextRoom);
    setNowMs(Date.now());

    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      void pushOnlineNextRoundOrRematch(currentRoom.roomCode, nextRoom).catch(
        (err) => {
          console.error('Failed to start next online round:', err);
        }
      );
    }
  }, [clearScheduledTimers]);

  const handleRematch = useCallback(() => {
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    recordedMatchIdRef.current = null;
    setDiceRolling(false);
    setSelectedSource(null);
    const currentRoom = roomRef.current;
    const nextRoom = startRematchInRoom(currentRoom, Date.now());
    roomRef.current = nextRoom;
    setRoom(nextRoom);
    setNowMs(Date.now());

    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      void pushOnlineNextRoundOrRematch(currentRoom.roomCode, nextRoom).catch(
        (err) => {
          console.error('Failed to start online rematch:', err);
        }
      );
    }
  }, [clearScheduledTimers]);

  const handleSurrender = useCallback(() => {
    const currentRoom = roomRef.current;
    if (screen !== 'playing' || currentRoom.status !== 'playing') return;
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    setDiceRolling(false);
    setSelectedSource(null);
    const surrenderingSide =
      currentRoom.opponent === 'online'
        ? currentRoom.localSide ?? 'white'
        : currentRoom.opponent === 'local'
        ? currentRoom.boardState.currentPlayer
        : 'white';
    const nextRoom = surrenderCurrentRound(currentRoom, surrenderingSide);
    roomRef.current = nextRoom;
    setRoom(nextRoom);

    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      void pushOnlineRoundResolution(currentRoom.roomCode, nextRoom).catch(
        (err) => {
          console.error('Failed to push surrender:', err);
        }
      );
    }
  }, [clearScheduledTimers, screen]);

  const handleSaveProfile = useCallback(
    (updated: PlayerProfile) => {
      savePlayerProfile(updated);
      setProfile(updated);
      setRoom((prev) => syncProfileToRoom(prev, updated));
      if (authUser && !needsCloudRegistration) {
        void saveCloudUserProfile(authUser.uid, updated).catch((err) => {
          console.error('Failed to update cloud profile:', err);
        });
      }
    },
    [authUser, needsCloudRegistration]
  );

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
  // In online mode, only the active player commits confirmTurn to avoid concurrent writes
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'playing' ||
      gameState.turnPhase !== 'no_moves'
    ) {
      return;
    }
    const shouldCommitAutoPass =
      room.opponent !== 'online' ||
      gameState.currentPlayer === (room.localSide ?? 'white');

    if (room.opponent !== 'online') {
      playNoMovesSound(muted);
    }

    if (!shouldCommitAutoPass) return;

    const id = window.setTimeout(() => {
      setSelectedSource(null);
      applyBoardUpdate((prev) =>
        prev.turnPhase === 'no_moves' ? confirmTurn(prev) : prev
      );
    }, 1150);
    return () => window.clearTimeout(id);
  }, [
    applyBoardUpdate,
    gameState.currentPlayer,
    gameState.turnPhase,
    muted,
    room.localSide,
    room.opponent,
    room.status,
    screen,
  ]);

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

  const showRegistrationGate =
    !getInitialAutostart() &&
    screen === 'title' &&
    (authLoading ||
      (authUser
        ? !cloudProfileLoaded || needsCloudRegistration
        : !guestEntered));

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

      if (screen === 'account') {
        if (e.key === 'Escape') setScreen('title');
        return;
      }

      if (screen === 'title') {
        if (showRegistrationGate) return;
        if (e.key === 'Enter') {
          if (
            lobbyConfig.opponent === 'online' ||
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
    lobbyConfig.opponent,
    profileOpen,
    room.status,
    rulesOpen,
    screen,
    showRegistrationGate,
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
    if (room.status === 'abandoned') {
      return 'Соперник покинул игру';
    }
    if (room.status === 'round_over' || room.status === 'match_over') {
      return 'Партия завершена';
    }
    if (gameState.turnPhase === 'no_moves') return 'Нет доступных ходов';
    if (isAITurn) return 'Соперник думает…';
    if (isOnlineOpponentTurn) return 'Ход соперника…';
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
  }, [
    autoRoll,
    gameState,
    isAITurn,
    isOnlineOpponentTurn,
    room.status,
    selectedSource,
  ]);

  return (
    <div
      className={
        screen === 'playing'
          ? 'min-h-[100dvh] lg:h-[100dvh] lg:max-h-[100dvh] lg:overflow-hidden w-full wood-table-bg text-[#f3ead8] flex flex-col'
          : 'min-h-screen w-full wood-table-bg text-[#f3ead8] flex flex-col'
      }
    >
      {showRegistrationGate ? (
        <RegistrationModal
          authUser={authUser}
          authLoading={authLoading || (Boolean(authUser) && !cloudProfileLoaded)}
          authError={authError}
          busy={regBusy}
          initialProfile={profile}
          inviteRoomCode={initialRoomParam || undefined}
          onRegisterGoogle={handleRegisterGoogle}
          onSignInGoogle={handleSignInGoogle}
          onCompleteCloudRegistration={handleCompleteCloudRegistration}
          onContinueAsGuest={handleContinueAsGuest}
        />
      ) : screen === 'account' ? (
        <AccountPage
          profile={profile}
          authUser={authUser}
          authError={authError}
          busy={regBusy}
          onBack={() => setScreen('title')}
          onSaveProfile={handleSaveProfile}
          onRegisterGoogle={handleRegisterGoogle}
          onSignInGoogle={handleSignInGoogle}
          onSignOutGoogle={handleSignOutGoogle}
        />
      ) : screen === 'title' ? (
        <TitleScreen
          config={lobbyConfig}
          profile={profile}
          authUser={authUser}
          authLoading={authLoading}
          authError={authError}
          waitingOnlineRoom={waitingOnlineRoom}
          initialJoinCode={initialRoomParam}
          onlineBusy={onlineBusy}
          onlineError={onlineError}
          onChangeConfig={setLobbyConfig}
          onStartGame={handleStartMatch}
          onSignInGoogle={handleSignInGoogle}
          onSignOutGoogle={handleSignOutGoogle}
          onCreateOnlineRoom={handleCreateOnlineRoom}
          onJoinOnlineRoom={handleJoinOnlineRoom}
          onQuickSearchOnline={handleQuickSearchOnline}
          onCancelWaitingOnline={handleCancelWaitingOnline}
          onOpenAuth={() => setGuestEntered(false)}
          onOpenAccount={() => setScreen('account')}
          onOpenRules={() => setRulesOpen(true)}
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
        (room.status === 'round_over' ||
          room.status === 'match_over' ||
          room.status === 'abandoned') && (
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
