import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { Dices, ShieldCheck, Undo2 } from 'lucide-react';
import {
  playBearOffSound,
  playCheckerHitSound,
  playCheckerMoveSound,
  playDiceRollSound,
  playNoMovesSound,
  playVictorySound,
} from './audio/soundEffects';
import { AccountPage } from './components/AccountPage';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminDiceControlPanel } from './components/AdminDiceControlPanel';
import { BackgammonBoard } from './components/BackgammonBoard';
import { DraggableFloatingWindow } from './components/DraggableFloatingWindow';
import { GameOverModal } from './components/GameOverModal';
import { GameSidebar } from './components/GameSidebar';
import { OnlineLobbyScreen } from './components/OnlineLobbyScreen';
import { ProfileModal } from './components/ProfileModal';
import { RegistrationModal } from './components/RegistrationModal';
import { RulesModal } from './components/RulesModal';
import { WaitingOpponentOverlay } from './components/WaitingOpponentOverlay';
import {
  signInWithGoogle,
  signOutFirebase,
  subscribeToAuth,
} from './firebase';
import { chooseAITurnMoves } from './game/ai';
import { deriveAppThemeCssVars } from './game/boardTheme';
import {
  applyMoveSequence,
  applyMoveStep,
  confirmTurn,
  getLegalMoveOptionsForSource,
  getLegalNextSteps,
  getPipCount,
  resetOpeningTie,
  resolveOpeningRollPair,
  rollDicePair,
  rollSingleDie,
  startTurnWithDice,
  undoLastMoveStep,
} from './game/rules';
import {
  AIDifficulty,
  AppLanguage,
  BoardThemeConfig,
  CashierDepositMethod,
  CashierSettlementRail,
  DepositRequestDoc,
  EconomyConfigDoc,
  GameConfig,
  GameMode,
  GameState,
  LobbyTransportKind,
  MoveOption,
  MoveStep,
  PayoutDestinationType,
  PayoutRequestDoc,
  Player,
  PlayerProfile,
  RoomState,
  ScoringMode,
  TableColorChoice,
  TargetScore,
  WalletDoc,
  WalletTransactionDoc,
} from './game/types';
import {
  OnlineTableDoc,
  abandonTable,
  cancelWaitingTable,
  claimTimeoutVictory,
  closeStaleWaitingTable,
  createLobbyTable,
  getLobbyTransportKind,
  getSessionActorId,
  isFirebaseConfigured,
  joinLobbyTable,
  listOpenTables,
  pushTableMove,
  pushTableNextRoundOrRematch,
  pushTableRoundResolution,
  pushWaitingTableHeartbeat,
  resetTableOpeningTie,
  submitTableOpeningDie,
  subscribeToOpenTables,
  subscribeToTable,
} from './services/lobbyService';
import {
  createMatchRoom,
  forfeitMatchByLeave,
  startNextRoundInRoom,
  startRematchInRoom,
  surrenderCurrentRound,
  syncProfileToRoom,
  updateBoardInRoom,
} from './services/matchService';
import {
  firestoreDocToRoomState,
  isRoomHostOnline,
  normalizeRoomCode,
} from './services/onlineRoomService';
import {
  loadPlayerProfile,
  recordMatchOutcome,
  savePlayerProfile,
} from './services/profileService';
import {
  buildDefaultProfileFromGoogleUser,
  fetchCloudUserProfile,
  saveCloudUserProfile,
} from './services/userProfileService';
import {
  applyAdminForcedDiceToBoard,
  assertAdminDiceAccess,
  assertAdminDiceAllowedForStake,
} from './services/adminDiceLogic';
import { DEFAULT_ECONOMY_CONFIG } from './services/adminLogic';
import {
  adminForceRoomDice,
  checkUserIsAdmin,
  subscribeToEconomyConfig,
} from './services/adminService';
import {
  readLocalBoardTheme,
  subscribeToBoardTheme,
} from './services/boardThemeService';
import { computePaidTimerDisplay } from './services/walletLogic';
import { useI18n } from './i18n/I18nContext';
import {
  submitDepositRequest,
  submitWithdrawalRequest,
  subscribeToUserDeposits,
  subscribeToUserPayouts,
} from './services/cashierService';
import {
  claimTestFaucet,
  createInitialWalletDoc,
  ensureWalletInitialized,
  subscribeToWallet,
  subscribeToWalletTransactions,
} from './services/walletService';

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
  const { t, syncProfileLanguage } = useI18n();
  const initialRoomParam = useMemo(() => getInitialRoomParam(), []);

  const [profile, setProfile] = useState<PlayerProfile>(() =>
    loadPlayerProfile()
  );

  const [lobbyConfig, setLobbyConfig] = useState<GameConfig>(() => ({
    mode: 'short',
    opponent: 'ai',
    aiDifficulty: 'medium',
    targetScore: 1,
    scoringMode: 'wins',
  }));

  const [screen, setScreen] = useState<
    'lobby' | 'playing' | 'account' | 'admin'
  >(() => (getInitialAutostart() ? 'playing' : 'lobby'));

  const [room, setRoom] = useState<RoomState>(() =>
    createMatchRoom({
      mode: lobbyConfig.mode,
      opponent: 'ai',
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
  const [regBusy, setRegBusy] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [economyConfig, setEconomyConfig] = useState<EconomyConfigDoc>(
    DEFAULT_ECONOMY_CONFIG
  );
  const [boardTheme, setBoardTheme] = useState<BoardThemeConfig>(() =>
    readLocalBoardTheme()
  );
  const appThemeVars = useMemo(
    () => deriveAppThemeCssVars(boardTheme),
    [boardTheme]
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.body.style.backgroundColor = boardTheme.appBgColor;
  }, [boardTheme.appBgColor]);

  const [lobbyTables, setLobbyTables] = useState<OnlineTableDoc[]>([]);
  const [lobbyLoading, setLobbyLoading] = useState(false);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [accountInitialTab, setAccountInitialTab] = useState<
    'profile' | 'wallet'
  >('profile');

  const [selectedSource, setSelectedSource] = useState<number | 'bar' | null>(
    null
  );
  const [diceRolling, setDiceRolling] = useState(false);
  const [autoRoll, setAutoRoll] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [adminDiceOpen, setAdminDiceOpen] = useState(false);
  const [adminDiceBusy, setAdminDiceBusy] = useState(false);
  const [adminDiceError, setAdminDiceError] = useState<string | null>(null);
  const [adminDiceNotice, setAdminDiceNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const firebaseEnabled = useMemo(() => isFirebaseConfigured(), []);
  const lobbyTransport: LobbyTransportKind = useMemo(
    () => getLobbyTransportKind(authUser),
    [authUser]
  );
  const currentActorId = useMemo(
    () => getSessionActorId(authUser),
    [authUser]
  );

  const [wallet, setWallet] = useState<WalletDoc>(() =>
    createInitialWalletDoc(currentActorId)
  );
  const [walletTxs, setWalletTxs] = useState<WalletTransactionDoc[]>([]);
  const [depositRequests, setDepositRequests] = useState<DepositRequestDoc[]>([]);
  const [payoutRequests, setPayoutRequests] = useState<PayoutRequestDoc[]>([]);

  const timersRef = useRef<number[]>([]);
  const aiRunningTurnRef = useRef<number | null>(null);
  const recordedMatchIdRef = useRef<string | null>(null);
  const timeoutClaimedKeyRef = useRef<string | null>(null);
  const roomRef = useRef<RoomState>(room);
  const profileRef = useRef<PlayerProfile>(profile);
  const screenRef = useRef(screen);
  const mutedRef = useRef(muted);
  const transportRef = useRef<LobbyTransportKind>(lobbyTransport);
  const onlineUnsubRef = useRef<(() => void) | null>(null);
  const activeOnlineCodeRef = useRef<string | null>(null);
  const didAutoJoinUrlRef = useRef(false);
  const isSigningInRef = useRef(false);
  const closedStaleTablesRef = useRef<Set<string>>(new Set());
  const adminDiceBtnRef = useRef<HTMLButtonElement | null>(null);

  roomRef.current = room;
  profileRef.current = profile;
  screenRef.current = screen;
  mutedRef.current = muted;
  transportRef.current = lobbyTransport;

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

  // Subscribe to Firebase Auth state & auto-provision / sync cloud user profile
  useEffect(() => {
    let active = true;
    const fallbackTimer = window.setTimeout(() => {
      if (active) {
        setAuthLoading(false);
        setCloudProfileLoaded(true);
      }
    }, 1500);

    const unsub = subscribeToAuth((user) => {
      if (!active) return;
      window.clearTimeout(fallbackTimer);
      setAuthUser(user);
      setAuthLoading(false);

      if (!user) {
        setIsAdmin(false);
        if (screenRef.current === 'admin') {
          setScreen('lobby');
        }
        setCloudProfileLoaded(true);
        return;
      }

      void checkUserIsAdmin(user)
        .then((flag) => {
          if (active) setIsAdmin(flag);
        })
        .catch(() => {
          if (active) setIsAdmin(false);
        });

      // If explicit sign-in/register call is running, it handles cloud profile fetch/creation
      if (isSigningInRef.current) {
        return;
      }

      setCloudProfileLoaded(false);
      void fetchCloudUserProfile(user.uid)
        .then(async (cloudProfile) => {
          if (!active) return;
          if (cloudProfile) {
            savePlayerProfile(cloudProfile);
            setProfile(cloudProfile);
            syncProfileLanguage(cloudProfile.preferredLanguage);
            void saveCloudUserProfile(user.uid, cloudProfile, {
              email: user.email,
              touchLogin: true,
            }).catch(() => {});
          } else {
            const autoProfile = buildDefaultProfileFromGoogleUser(
              user,
              profileRef.current
            );
            const saved = await saveCloudUserProfile(user.uid, autoProfile, {
              email: user.email,
              touchLogin: true,
              knownExists: false,
            });
            if (!active) return;
            savePlayerProfile(saved);
            setProfile(saved);
            syncProfileLanguage(saved.preferredLanguage);
          }
        })
        .catch((err) => {
          if (!active) return;
          console.error('Failed to sync user profile:', err);
        })
        .finally(() => {
          if (active) {
            setCloudProfileLoaded(true);
          }
        });
    });
    return () => {
      active = false;
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, [syncProfileLanguage]);

  // Subscribe to global platform economy config (rake %, initial bonus, faucet)
  useEffect(() => {
    if (authLoading) return;
    return subscribeToEconomyConfig(lobbyTransport === 'firebase', (cfg) => {
      setEconomyConfig(cfg);
    });
  }, [authLoading, lobbyTransport]);

  // Subscribe to global board design theme (config/boardTheme) once auth is ready
  useEffect(() => {
    if (authLoading) return;
    return subscribeToBoardTheme(lobbyTransport === 'firebase', (nextTheme) => {
      setBoardTheme(nextTheme);
    });
  }, [authLoading, lobbyTransport]);

  // Initialize & subscribe to player's coin wallet and ledger
  useEffect(() => {
    if (authLoading) return;
    let active = true;
    void ensureWalletInitialized(lobbyTransport, currentActorId, economyConfig)
      .then((docData) => {
        if (active) setWallet(docData);
      })
      .catch((err) => {
        console.error('Failed to initialize wallet:', err);
      });

    const unsubWallet = subscribeToWallet(
      lobbyTransport,
      currentActorId,
      (nextWallet) => {
        if (active) setWallet(nextWallet);
      },
      (err) => {
        console.error('Wallet subscription error:', err);
      }
    );

    const unsubTxs = subscribeToWalletTransactions(
      lobbyTransport,
      currentActorId,
      (txs) => {
        if (active) setWalletTxs(txs);
      },
      (err) => {
        console.error('Wallet transactions error:', err);
      }
    );

    const unsubDeposits = subscribeToUserDeposits(
      lobbyTransport,
      currentActorId,
      (rows) => {
        if (active) setDepositRequests(rows);
      },
      (err) => {
        console.error('Deposit requests error:', err);
      }
    );

    const unsubPayouts = subscribeToUserPayouts(
      lobbyTransport,
      currentActorId,
      (rows) => {
        if (active) setPayoutRequests(rows);
      },
      (err) => {
        console.error('Payout requests error:', err);
      }
    );

    return () => {
      active = false;
      unsubWallet();
      unsubTxs();
      unsubDeposits();
      unsubPayouts();
    };
  }, [authLoading, currentActorId, economyConfig, lobbyTransport]);

  // Subscribe to open lobby tables when viewing the lobby screen
  useEffect(() => {
    if (screen !== 'lobby') return;
    setLobbyLoading(true);
    setNowMs(Date.now());
    const unsub = subscribeToOpenTables(
      lobbyTransport,
      (tables) => {
        setLobbyTables(tables);
        setNowMs(Date.now());
        setLobbyLoading(false);
      },
      (err) => {
        setLobbyLoading(false);
        setOnlineError(
          err.message.includes('permission') ||
            err.message.includes('PERMISSION_DENIED')
            ? 'Нет доступа к облачному лобби. Проверьте авторизацию Google.'
            : 'Не удалось загрузить список открытых столов.'
        );
      }
    );
    const tickId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 5000);
    return () => {
      unsub();
      window.clearInterval(tickId);
    };
  }, [screen, lobbyTransport]);

  // Auto-close stale waiting tables whose creator went offline
  useEffect(() => {
    if (screen !== 'lobby' || lobbyTables.length === 0) return;
    for (const table of lobbyTables) {
      if (
        table.status === 'waiting' &&
        table.guestUid === null &&
        !isRoomHostOnline(table, nowMs) &&
        !closedStaleTablesRef.current.has(table.roomCode)
      ) {
        closedStaleTablesRef.current.add(table.roomCode);
        void closeStaleWaitingTable(lobbyTransport, table.roomCode, {
          hostUid: table.hostUid,
          guestUid: table.guestUid,
          status: table.status,
        }).catch(() => {});
      }
    }
  }, [lobbyTables, lobbyTransport, nowMs, screen]);

  // Host presence heartbeat & tab-close cleanup while waiting for opponent
  useEffect(() => {
    const isHostingWaitingTable =
      screen === 'playing' &&
      room.opponent === 'online' &&
      room.status === 'lobby' &&
      Boolean(room.roomCode) &&
      room.hostUid === currentActorId;

    if (!isHostingWaitingTable || !room.roomCode) return;

    const code = room.roomCode;
    const roomSnapshot = {
      hostUid: room.hostUid,
      guestUid: room.guestUid,
      status: room.status,
    };
    const sendHeartbeat = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      void pushWaitingTableHeartbeat(
        transportRef.current,
        code,
        roomSnapshot
      ).catch(() => {});
    };

    const intervalId = window.setInterval(sendHeartbeat, 12_000);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };

    const onPageLeave = () => {
      void cancelWaitingTable(transportRef.current, code, roomSnapshot).catch(
        () => {}
      );
    };

    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('online', sendHeartbeat);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('pagehide', onPageLeave);
    window.addEventListener('beforeunload', onPageLeave);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('online', sendHeartbeat);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('pagehide', onPageLeave);
      window.removeEventListener('beforeunload', onPageLeave);
    };
  }, [
    currentActorId,
    room.guestUid,
    room.hostUid,
    room.opponent,
    room.roomCode,
    room.status,
    screen,
  ]);

  const attachOnlineRoom = useCallback(
    (code: string, actorId: string, transport: LobbyTransportKind) => {
      detachOnlineRoom();
      activeOnlineCodeRef.current = code;

      onlineUnsubRef.current = subscribeToTable(
        transport,
        code,
        (docData) => {
          if (!docData) {
            detachOnlineRoom();
            if (
              screenRef.current === 'playing' &&
              roomRef.current.opponent === 'online'
            ) {
              if (roomRef.current.status === 'lobby') {
                setScreen('lobby');
              } else {
                const abandonedRoom: RoomState = {
                  ...roomRef.current,
                  status: 'abandoned',
                  onlineStatus: 'disconnected',
                  turnDeadline: null,
                };
                roomRef.current = abandonedRoom;
                setRoom(abandonedRoom);
              }
            }
            return;
          }

          const nextRoom = firestoreDocToRoomState(docData, actorId);
          const prevRoom = roomRef.current;

          if (docData.status === 'waiting') {
            roomRef.current = nextRoom;
            setRoom(nextRoom);
            if (screenRef.current !== 'playing') {
              setScreen('playing');
            }
            return;
          }

          const adminRollChanged = Boolean(
            nextRoom.adminDiceRoll &&
              nextRoom.adminDiceRoll.rollId !== prevRoom.adminDiceRoll?.rollId
          );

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
              if (adminRollChanged) {
                playDiceRollSound(mutedRef.current);
              } else if (
                nextBoard.turnPhase === 'opening_roll' &&
                (prevBoard.openingRoll?.whiteDie !==
                  nextBoard.openingRoll?.whiteDie ||
                  prevBoard.openingRoll?.blackDie !==
                    nextBoard.openingRoll?.blackDie)
              ) {
                playDiceRollSound(mutedRef.current);
              } else if (
                nextBoard.turnPhase === 'no_moves' &&
                (prevBoard.turnPhase !== 'no_moves' ||
                  prevBoard.turnNumber !== nextBoard.turnNumber)
              ) {
                playNoMovesSound(mutedRef.current);
              } else if (
                nextBoard.dice &&
                nextBoard.turnPhase === 'moving' &&
                (prevBoard.turnPhase === 'waiting_roll' ||
                  prevBoard.turnPhase === 'opening_roll' ||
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
            prevRoom.roundNumber !== nextRoom.roundNumber ||
            prevRoom.status !== nextRoom.status ||
            nextRoom.status !== 'playing'
          ) {
            setSelectedSource(null);
            setDiceRolling(false);
          }

          if (adminRollChanged && nextRoom.status === 'playing') {
            setSelectedSource(null);
            setDiceRolling(true);
            scheduleTimer(() => {
              setDiceRolling(false);
            }, 480);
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
    [detachOnlineRoom, scheduleTimer]
  );

  // Live 1s countdown clock for active turn timer
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'playing' ||
      (room.turnDeadline === null && !room.turnStartedAtMs)
    ) {
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [screen, room.status, room.turnDeadline, room.turnStartedAtMs]);

  const paidTimerDisplay = useMemo(
    () =>
      computePaidTimerDisplay({
        status: room.status,
        stake: room.stake ?? 0,
        turnDurationSec: room.turnDurationSec,
        turnStartedAtMs: room.turnStartedAtMs,
        turnDeadline: room.turnDeadline,
        reserveBankMs: room.reserveBankMs,
        boardState: gameState,
        nowMs,
      }),
    [
      gameState,
      nowMs,
      room.reserveBankMs,
      room.stake,
      room.status,
      room.turnDeadline,
      room.turnDurationSec,
      room.turnStartedAtMs,
    ]
  );

  const secondsLeft = useMemo(() => {
    if (room.status !== 'playing') return null;
    if ((room.stake ?? 0) > 0 && room.opponent === 'online') {
      return paidTimerDisplay.turnSecondsLeft;
    }
    if (room.turnDeadline === null) return null;
    return Math.max(0, Math.ceil((room.turnDeadline - nowMs) / 1000));
  }, [
    nowMs,
    paidTimerDisplay.turnSecondsLeft,
    room.opponent,
    room.stake,
    room.status,
    room.turnDeadline,
  ]);

  // Claim technical timeout victory when stalling opponent exhausts turn + reserve bank
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.opponent !== 'online' ||
      room.status !== 'playing' ||
      (room.stake ?? 0) <= 0 ||
      !room.roomCode ||
      !paidTimerDisplay.isTimedOut ||
      !paidTimerDisplay.activeSide
    ) {
      return;
    }
    const localSide = room.localSide ?? 'white';
    const stallingSide = paidTimerDisplay.activeSide;
    if (stallingSide === localSide) {
      return;
    }

    const claimKey = `${room.roomCode}:${room.roundNumber}:${gameState.turnNumber}:${stallingSide}`;
    if (timeoutClaimedKeyRef.current === claimKey) {
      return;
    }
    timeoutClaimedKeyRef.current = claimKey;

    const code = room.roomCode;
    void claimTimeoutVictory(lobbyTransport, code, stallingSide)
      .then((updatedDoc) => {
        if (updatedDoc && updatedDoc.status === 'match_over') {
          const settledRoom = firestoreDocToRoomState(
            updatedDoc,
            currentActorId
          );
          roomRef.current = settledRoom;
          setRoom(settledRoom);
        }
      })
      .catch(() => {
        window.setTimeout(() => {
          if (timeoutClaimedKeyRef.current === claimKey) {
            timeoutClaimedKeyRef.current = null;
          }
        }, 1500);
      });
  }, [
    currentActorId,
    gameState.turnNumber,
    lobbyTransport,
    paidTimerDisplay.activeSide,
    paidTimerDisplay.isTimedOut,
    room.localSide,
    room.opponent,
    room.roomCode,
    room.roundNumber,
    room.stake,
    room.status,
    screen,
  ]);

  // Sync document.body.dataset.state
  useEffect(() => {
    const gating =
      !getInitialAutostart() &&
      (authLoading || (authUser ? !cloudProfileLoaded : !guestEntered));
    if (
      gating ||
      screen === 'lobby' ||
      screen === 'account' ||
      screen === 'admin'
    ) {
      document.body.dataset.state = 'title';
    } else if (
      room.status === 'round_over' ||
      room.status === 'match_over' ||
      room.status === 'abandoned' ||
      room.status === 'cancelled'
    ) {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [authLoading, authUser, cloudProfileLoaded, guestEntered, screen, room.status]);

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
      setProfile((prev) =>
        recordMatchOutcome(prev, {
          won: myWonMatch,
          wonByMars,
        })
      );
    }
  }, [
    authUser,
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
          void pushTableRoundResolution(
            transportRef.current,
            currentRoom.roomCode,
            nextRoom
          ).catch((err) => {
            console.error('Failed to push round resolution:', err);
          });
        } else {
          void pushTableMove(
            transportRef.current,
            currentRoom.roomCode,
            nextRoom.boardState,
            nextRoom.turnDeadline,
            {
              hostUid: currentRoom.hostUid,
              guestUid: currentRoom.guestUid,
              status: currentRoom.status,
            },
            {
              resetTurnClock:
                nextRoom.turnStartedAtMs !== currentRoom.turnStartedAtMs,
              turnStartedAtMs: nextRoom.turnStartedAtMs,
              reserveBankMs: nextRoom.reserveBankMs,
            }
          ).catch((err) => {
            console.error('Failed to push online move:', err);
          });
        }
      }
    },
    []
  );

  const localPlayerSide: Player = room.localSide ?? 'white';
  const aiSide: Player = localPlayerSide === 'white' ? 'black' : 'white';

  const isAITurn =
    screen === 'playing' &&
    room.status === 'playing' &&
    gameState.config.opponent === 'ai' &&
    gameState.turnPhase !== 'opening_roll' &&
    gameState.currentPlayer === aiSide &&
    !gameState.winInfo;

  const localOnlineSide = room.localSide ?? 'white';
  const isOnlineOpponentTurn =
    screen === 'playing' &&
    room.status === 'playing' &&
    room.opponent === 'online' &&
    gameState.turnPhase !== 'opening_roll' &&
    gameState.currentPlayer !== localOnlineSide &&
    !gameState.winInfo;

  const isHumanTurn =
    screen === 'playing' &&
    room.status === 'playing' &&
    !isAITurn &&
    !isOnlineOpponentTurn &&
    gameState.turnPhase !== 'opening_roll' &&
    !gameState.winInfo;

  const canLocalRollOpening =
    screen === 'playing' &&
    room.status === 'playing' &&
    gameState.turnPhase === 'opening_roll' &&
    !gameState.openingRoll?.isTie &&
    (room.opponent !== 'online' ||
      (localOnlineSide === 'white'
        ? (gameState.openingRoll?.whiteDie ?? null) === null
        : (gameState.openingRoll?.blackDie ?? null) === null));

  const canRollNow =
    canLocalRollOpening ||
    (isHumanTurn && gameState.turnPhase === 'waiting_roll');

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

  const authenticateWithGoogle = useCallback(async (isRegisterFlow: boolean) => {
    setAuthError(null);
    setRegBusy(true);
    isSigningInRef.current = true;
    try {
      const user = await signInWithGoogle();
      const [existingCloud, adminFlag] = await Promise.all([
        fetchCloudUserProfile(user.uid),
        checkUserIsAdmin(user).catch(() => false),
      ]);
      setIsAdmin(adminFlag);
      if (existingCloud) {
        savePlayerProfile(existingCloud);
        setProfile(existingCloud);
        syncProfileLanguage(existingCloud.preferredLanguage);
        void saveCloudUserProfile(user.uid, existingCloud, {
          email: user.email,
          touchLogin: true,
        }).catch(() => {});
      } else {
        const autoProfile = buildDefaultProfileFromGoogleUser(
          user,
          profileRef.current
        );
        const saved = await saveCloudUserProfile(user.uid, autoProfile, {
          email: user.email,
          touchLogin: true,
          knownExists: false,
        });
        savePlayerProfile(saved);
        setProfile(saved);
        syncProfileLanguage(saved.preferredLanguage);
      }
      setCloudProfileLoaded(true);
      setGuestEntered(false);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : isRegisterFlow
          ? 'Не удалось завершить регистрацию через Google'
          : 'Не удалось войти через Google'
      );
    } finally {
      isSigningInRef.current = false;
      setRegBusy(false);
    }
  }, [syncProfileLanguage]);

  const handleSignInGoogle = useCallback(async () => {
    await authenticateWithGoogle(false);
  }, [authenticateWithGoogle]);

  const handleRegisterGoogle = useCallback(async () => {
    await authenticateWithGoogle(true);
  }, [authenticateWithGoogle]);

  const handleContinueAsGuest = useCallback(() => {
    setAuthError(null);
    setGuestEntered(true);
    setScreen('lobby');
  }, []);

  const handleSignOutGoogle = useCallback(async () => {
    const currentRoom = roomRef.current;
    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      const roomSnapshot = {
        hostUid: currentRoom.hostUid,
        guestUid: currentRoom.guestUid,
        status: currentRoom.status,
      };
      if (currentRoom.status === 'lobby') {
        await cancelWaitingTable(
          transportRef.current,
          currentRoom.roomCode,
          roomSnapshot
        ).catch(() => {});
      } else if (
        (currentRoom.stake ?? 0) > 0 &&
        (currentRoom.status === 'playing' || currentRoom.status === 'round_over')
      ) {
        const forfeited = forfeitMatchByLeave(
          currentRoom,
          currentRoom.localSide ?? 'white'
        );
        await pushTableRoundResolution(
          transportRef.current,
          currentRoom.roomCode,
          forfeited
        ).catch(() => {});
      } else if (
        currentRoom.status !== 'abandoned' &&
        currentRoom.status !== 'cancelled' &&
        currentRoom.status !== 'match_over'
      ) {
        await abandonTable(
          transportRef.current,
          currentRoom.roomCode,
          roomSnapshot
        ).catch(() => {});
      }
    }
    detachOnlineRoom();
    setOnlineError(null);
    setIsAdmin(false);
    setGuestEntered(false);
    setScreen('lobby');
    await signOutFirebase();
  }, [detachOnlineRoom]);

  const handleRefreshLobbyTables = useCallback(async () => {
    setLobbyLoading(true);
    setOnlineError(null);
    try {
      const rows = await listOpenTables(lobbyTransport);
      setLobbyTables(rows);
    } catch (err) {
      setOnlineError(
        err instanceof Error
          ? err.message
          : 'Не удалось обновить список столов'
      );
    } finally {
      setLobbyLoading(false);
    }
  }, [lobbyTransport]);

  const handleClaimFaucet = useCallback(async () => {
    const updated = await claimTestFaucet(
      lobbyTransport,
      currentActorId,
      economyConfig
    );
    setWallet(updated);
  }, [currentActorId, economyConfig, lobbyTransport]);

  const handleSubmitDeposit = useCallback(
    async (params: {
      amountCoins: number;
      method: CashierDepositMethod;
      settlementRail: CashierSettlementRail;
    }) => {
      return submitDepositRequest({
        transport: lobbyTransport,
        uid: currentActorId,
        playerName: profileRef.current.name,
        playerEmail: authUser?.email ?? profileRef.current.email ?? null,
        amountCoins: params.amountCoins,
        method: params.method,
        settlementRail: params.settlementRail,
      });
    },
    [authUser?.email, currentActorId, lobbyTransport]
  );

  const handleSubmitWithdraw = useCallback(
    async (params: {
      amountCoins: number;
      destinationType: PayoutDestinationType;
      destination: string;
    }) => {
      return submitWithdrawalRequest({
        transport: lobbyTransport,
        uid: currentActorId,
        playerName: profileRef.current.name,
        playerEmail: authUser?.email ?? profileRef.current.email ?? null,
        amountCoins: params.amountCoins,
        destinationType: params.destinationType,
        destination: params.destination,
      });
    },
    [authUser?.email, currentActorId, lobbyTransport]
  );

  const handleCreateLobbyTable = useCallback(
    async (params: {
      mode: GameMode;
      targetScore: TargetScore;
      scoringMode: ScoringMode;
      colorChoice: TableColorChoice;
      stake: number;
    }) => {
      setOnlineBusy(true);
      setOnlineError(null);
      clearScheduledTimers();
      aiRunningTurnRef.current = null;
      recordedMatchIdRef.current = null;
      timeoutClaimedKeyRef.current = null;
      setDiceRolling(false);
      setSelectedSource(null);

      try {
        const created = await createLobbyTable({
          transport: lobbyTransport,
          mode: params.mode,
          targetScore: params.targetScore,
          scoringMode: params.scoringMode,
          colorChoice: params.colorChoice,
          stake: params.stake,
          rakePercent: economyConfig.rakePercent,
          profile,
          hostUid: currentActorId,
        });
        const nextRoom = firestoreDocToRoomState(created, currentActorId);
        roomRef.current = nextRoom;
        setRoom(nextRoom);
        setNowMs(Date.now());
        setScreen('playing');
        attachOnlineRoom(created.roomCode, currentActorId, lobbyTransport);
      } catch (err) {
        setOnlineError(
          err instanceof Error ? err.message : 'Не удалось создать стол'
        );
      } finally {
        setOnlineBusy(false);
      }
    },
    [
      attachOnlineRoom,
      clearScheduledTimers,
      currentActorId,
      economyConfig.rakePercent,
      lobbyTransport,
      profile,
    ]
  );

  const handleJoinLobbyTable = useCallback(
    async (tableId: string) => {
      setOnlineBusy(true);
      setOnlineError(null);
      clearScheduledTimers();
      aiRunningTurnRef.current = null;
      recordedMatchIdRef.current = null;
      timeoutClaimedKeyRef.current = null;
      setDiceRolling(false);
      setSelectedSource(null);

      try {
        const res = await joinLobbyTable({
          transport: lobbyTransport,
          tableId,
          profile,
          guestUid: currentActorId,
        });
        const nextRoom = firestoreDocToRoomState(res.room, currentActorId);
        roomRef.current = nextRoom;
        setRoom(nextRoom);
        setNowMs(Date.now());
        setScreen('playing');
        attachOnlineRoom(res.room.roomCode, currentActorId, lobbyTransport);
      } catch (err) {
        setOnlineError(
          err instanceof Error
            ? err.message
            : 'Не удалось подключиться к столу'
        );
        setScreen('lobby');
        void listOpenTables(lobbyTransport)
          .then((rows) => {
            setLobbyTables(rows);
            setNowMs(Date.now());
          })
          .catch(() => {});
      } finally {
        setOnlineBusy(false);
      }
    },
    [
      attachOnlineRoom,
      clearScheduledTimers,
      currentActorId,
      lobbyTransport,
      profile,
    ]
  );

  const handleCancelWaitingTable = useCallback(async () => {
    const currentRoom = roomRef.current;
    const code = currentRoom.roomCode;
    detachOnlineRoom();
    setOnlineError(null);
    setScreen('lobby');
    if (code) {
      await cancelWaitingTable(lobbyTransport, code, {
        hostUid: currentRoom.hostUid,
        guestUid: currentRoom.guestUid,
        status: currentRoom.status,
      }).catch(() => {});
    }
  }, [detachOnlineRoom, lobbyTransport]);

  // Auto-join invite link (?room=NRD-XXXX) once user is ready
  useEffect(() => {
    if (
      !initialRoomParam ||
      authLoading ||
      (authUser && !cloudProfileLoaded) ||
      (!authUser && !guestEntered) ||
      didAutoJoinUrlRef.current ||
      screen !== 'lobby'
    ) {
      return;
    }
    didAutoJoinUrlRef.current = true;
    void handleJoinLobbyTable(initialRoomParam);
  }, [
    authLoading,
    authUser,
    cloudProfileLoaded,
    guestEntered,
    handleJoinLobbyTable,
    initialRoomParam,
    screen,
  ]);

  const handleStartBotMatch = useCallback(
    (params: {
      mode: GameMode;
      targetScore: TargetScore;
      scoringMode: ScoringMode;
      colorChoice: TableColorChoice;
      aiDifficulty: AIDifficulty;
    }) => {
      clearScheduledTimers();
      aiRunningTurnRef.current = null;
      recordedMatchIdRef.current = null;
      setDiceRolling(false);
      setSelectedSource(null);
      detachOnlineRoom();

      setLobbyConfig({
        mode: params.mode,
        opponent: 'ai',
        aiDifficulty: params.aiDifficulty,
        targetScore: params.targetScore,
        scoringMode: params.scoringMode,
      });

      const newRoom = createMatchRoom({
        mode: params.mode,
        opponent: 'ai',
        aiDifficulty: params.aiDifficulty,
        targetScore: params.targetScore,
        scoringMode: params.scoringMode,
        colorChoice: params.colorChoice,
        profile,
      });

      roomRef.current = newRoom;
      setRoom(newRoom);
      setNowMs(Date.now());
      setScreen('playing');

      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    [clearScheduledTimers, detachOnlineRoom, profile]
  );

  const handleBackToMenu = useCallback(() => {
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    setDiceRolling(false);
    setSelectedSource(null);

    const currentRoom = roomRef.current;
    const wasOnline = currentRoom.opponent === 'online';
    if (wasOnline && currentRoom.roomCode) {
      const roomSnapshot = {
        hostUid: currentRoom.hostUid,
        guestUid: currentRoom.guestUid,
        status: currentRoom.status,
      };
      if (currentRoom.status === 'lobby') {
        void cancelWaitingTable(
          transportRef.current,
          currentRoom.roomCode,
          roomSnapshot
        ).catch(() => {});
      } else if (
        (currentRoom.stake ?? 0) > 0 &&
        (currentRoom.status === 'playing' || currentRoom.status === 'round_over')
      ) {
        const forfeited = forfeitMatchByLeave(
          currentRoom,
          currentRoom.localSide ?? 'white'
        );
        void pushTableRoundResolution(
          transportRef.current,
          currentRoom.roomCode,
          forfeited
        ).catch(() => {});
      } else if (
        currentRoom.status !== 'abandoned' &&
        currentRoom.status !== 'cancelled' &&
        currentRoom.status !== 'match_over'
      ) {
        void abandonTable(
          transportRef.current,
          currentRoom.roomCode,
          roomSnapshot
        ).catch(() => {});
      }
    }
    detachOnlineRoom();

    if (
      typeof window !== 'undefined' &&
      window.location.search.includes('room=')
    ) {
      window.history.replaceState(null, '', window.location.pathname);
    }

    setOnlineError(null);
    setScreen('lobby');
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
      void pushTableNextRoundOrRematch(
        transportRef.current,
        currentRoom.roomCode,
        nextRoom
      ).catch((err) => {
        console.error('Failed to start next online round:', err);
      });
    }
  }, [clearScheduledTimers]);

  const handleRematch = useCallback(() => {
    const currentRoom = roomRef.current;
    if (currentRoom.opponent === 'online' && (currentRoom.stake ?? 0) > 0) {
      return;
    }
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    recordedMatchIdRef.current = null;
    timeoutClaimedKeyRef.current = null;
    setDiceRolling(false);
    setSelectedSource(null);
    const nextRoom = startRematchInRoom(currentRoom, Date.now());
    roomRef.current = nextRoom;
    setRoom(nextRoom);
    setNowMs(Date.now());

    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      void pushTableNextRoundOrRematch(
        transportRef.current,
        currentRoom.roomCode,
        nextRoom
      ).catch((err) => {
        console.error('Failed to start online rematch:', err);
      });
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
        : currentRoom.localSide ?? 'white';
    const nextRoom = surrenderCurrentRound(currentRoom, surrenderingSide);
    roomRef.current = nextRoom;
    setRoom(nextRoom);

    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      void pushTableRoundResolution(
        transportRef.current,
        currentRoom.roomCode,
        nextRoom
      ).catch((err) => {
        console.error('Failed to push surrender:', err);
      });
    }
  }, [clearScheduledTimers, screen]);

  const handleSaveProfile = useCallback(
    (updated: PlayerProfile) => {
      savePlayerProfile(updated);
      setProfile(updated);
      setRoom((prev) => syncProfileToRoom(prev, updated));
      if (authUser) {
        void saveCloudUserProfile(authUser.uid, updated, {
          email: authUser.email,
        }).catch((err) => {
          console.error('Failed to update cloud profile:', err);
        });
      }
    },
    [authUser]
  );

  const handleLanguageChange = useCallback(
    (nextLang: AppLanguage) => {
      const nextProfile: PlayerProfile = {
        ...profileRef.current,
        preferredLanguage: nextLang,
      };
      savePlayerProfile(nextProfile);
      setProfile(nextProfile);
      if (authUser) {
        void saveCloudUserProfile(authUser.uid, nextProfile, {
          email: authUser.email,
        }).catch((err) => {
          console.error('Failed to sync preferred language:', err);
        });
      }
    },
    [authUser]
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
    if (diceRolling || !canRollNow) {
      return;
    }

    if (gameState.turnPhase === 'opening_roll') {
      const currentRoom = roomRef.current;
      if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
        const die = rollSingleDie();
        setDiceRolling(true);
        playDiceRollSound(muted);
        void submitTableOpeningDie(
          transportRef.current,
          currentRoom.roomCode,
          localOnlineSide,
          die,
          {
            hostUid: currentRoom.hostUid,
            guestUid: currentRoom.guestUid,
            status: currentRoom.status,
          }
        ).catch((err) => {
          console.error('Failed to submit online opening die:', err);
        });
        scheduleTimer(() => {
          setDiceRolling(false);
        }, 380);
        return;
      }

      const [wDie, bDie] = rollDicePair();
      setDiceRolling(true);
      playDiceRollSound(muted);
      applyBoardUpdate((prev) => resolveOpeningRollPair(prev, wDie, bDie));
      scheduleTimer(() => {
        setDiceRolling(false);
      }, 380);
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
    canRollNow,
    diceRolling,
    gameState.turnPhase,
    localOnlineSide,
    muted,
    scheduleTimer,
  ]);

  // Close admin dice popover whenever admin status, paid-table state, or active match state changes
  useEffect(() => {
    if (
      !isAdmin ||
      screen !== 'playing' ||
      room.status !== 'playing' ||
      (room.stake ?? 0) > 0
    ) {
      setAdminDiceOpen(false);
      setAdminDiceError(null);
      setAdminDiceNotice(null);
    }
  }, [isAdmin, room.stake, room.status, screen]);

  const handleAdminForceDice = useCallback(
    async (die1: number, die2: number, openingWinnerSide?: Player) => {
      if (isAdmin !== true) return;
      const currentRoom = roomRef.current;
      if (screenRef.current !== 'playing' || currentRoom.status !== 'playing') {
        return;
      }

      setAdminDiceError(null);
      setAdminDiceNotice(null);
      setSelectedSource(null);

      try {
        assertAdminDiceAccess(isAdmin);
        assertAdminDiceAllowedForStake(currentRoom.stake ?? 0);
      } catch (err) {
        setAdminDiceError(
          err instanceof Error ? err.message : 'Доступ запрещён.'
        );
        return;
      }

      if (
        currentRoom.opponent === 'online' &&
        currentRoom.roomCode &&
        transportRef.current === 'firebase'
      ) {
        setAdminDiceBusy(true);
        try {
          await adminForceRoomDice({
            roomCode: currentRoom.roomCode,
            die1,
            die2,
            adminUid: currentActorId,
            isAdmin,
            openingWinnerSide,
          });
          setDiceRolling(true);
          playDiceRollSound(mutedRef.current);
          scheduleTimer(() => {
            setDiceRolling(false);
          }, 480);
          setAdminDiceNotice(
            die1 === die2
              ? `Выставлен дубль ${die1}–${die2} (4 хода)`
              : `Выставлены зары ${die1}–${die2}`
          );
          scheduleTimer(() => setAdminDiceNotice(null), 2800);
        } catch (err) {
          setAdminDiceError(
            err instanceof Error ? err.message : 'Не удалось задать зары.'
          );
        } finally {
          setAdminDiceBusy(false);
        }
        return;
      }

      clearScheduledTimers();
      aiRunningTurnRef.current = null;

      try {
        const nextBoard = applyAdminForcedDiceToBoard(
          currentRoom.boardState,
          die1,
          die2,
          { isAdmin, stake: currentRoom.stake ?? 0, openingWinnerSide }
        );
        setDiceRolling(true);
        playDiceRollSound(mutedRef.current);
        applyBoardUpdate(() => nextBoard);
        scheduleTimer(() => {
          setDiceRolling(false);
        }, 480);
        setAdminDiceNotice(
          die1 === die2
            ? `Выставлен дубль ${die1}–${die2} (4 хода)`
            : `Выставлены зары ${die1}–${die2}`
        );
        scheduleTimer(() => setAdminDiceNotice(null), 2800);
      } catch (err) {
        setAdminDiceError(
          err instanceof Error ? err.message : 'Не удалось задать зары.'
        );
      }
    },
    [
      applyBoardUpdate,
      clearScheduledTimers,
      currentActorId,
      isAdmin,
      scheduleTimer,
    ]
  );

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

  // Automatic tie re-roll during opening_roll
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'playing' ||
      gameState.turnPhase !== 'opening_roll' ||
      !gameState.openingRoll?.isTie
    ) {
      return;
    }

    const attempt = gameState.openingRoll.attempt ?? 1;
    const id = window.setTimeout(() => {
      const currentRoom = roomRef.current;
      if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
        void resetTableOpeningTie(
          transportRef.current,
          currentRoom.roomCode,
          attempt,
          {
            hostUid: currentRoom.hostUid,
            guestUid: currentRoom.guestUid,
            status: currentRoom.status,
          }
        ).catch((err) => {
          console.error('Failed to reset opening roll tie:', err);
        });
        return;
      }

      const [wDie, bDie] = rollDicePair();
      setDiceRolling(true);
      playDiceRollSound(muted);
      applyBoardUpdate((prev) =>
        resolveOpeningRollPair(resetOpeningTie(prev), wDie, bDie)
      );
      scheduleTimer(() => {
        setDiceRolling(false);
      }, 380);
    }, 1050);

    return () => window.clearTimeout(id);
  }, [
    applyBoardUpdate,
    gameState.openingRoll?.attempt,
    gameState.openingRoll?.isTie,
    gameState.turnPhase,
    muted,
    room.status,
    scheduleTimer,
    screen,
  ]);

  // Auto-roll for human turn (or opening roll) when enabled
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'playing' ||
      !autoRoll ||
      !canRollNow ||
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
    canRollNow,
    diceRolling,
    handleRollDice,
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

  // AI turn orchestration (supports both normal waiting_roll and opening_roll wins)
  useEffect(() => {
    if (!isAITurn || room.status !== 'playing') return;

    if (gameState.turnPhase === 'waiting_roll') {
      if (aiRunningTurnRef.current === gameState.turnNumber) return;
      aiRunningTurnRef.current = gameState.turnNumber;

      scheduleTimer(() => {
        const [d1, d2] = rollDicePair();
        setDiceRolling(true);
        playDiceRollSound(muted);
        applyBoardUpdate((prev) =>
          prev.turnPhase === 'waiting_roll' && prev.currentPlayer === aiSide
            ? startTurnWithDice(prev, d1, d2)
            : prev
        );

        scheduleTimer(() => {
          setDiceRolling(false);
        }, 380);
      }, 480);
      return;
    }

    if (
      gameState.turnPhase === 'moving' &&
      aiRunningTurnRef.current !== -gameState.turnNumber
    ) {
      const wonOpeningRoll = aiRunningTurnRef.current !== gameState.turnNumber;
      aiRunningTurnRef.current = -gameState.turnNumber;
      const initialPauseMs = wonOpeningRoll ? 900 : 0;

      const plannedSteps = chooseAITurnMoves(
        gameState,
        gameState.config.aiDifficulty
      );

      if (plannedSteps.length === 0) {
        scheduleTimer(() => {
          applyBoardUpdate((prev) => confirmTurn(prev));
        }, initialPauseMs + 550);
        return;
      }

      plannedSteps.forEach((step, idx) => {
        scheduleTimer(() => {
          applyBoardUpdate((prev) => {
            if (prev.winInfo || prev.currentPlayer !== aiSide) return prev;
            const next = applyMoveStep(prev, step);
            playSoundForStep(step, Boolean(next.winInfo));
            return next;
          });
        }, initialPauseMs + 620 * (idx + 1));
      });

      scheduleTimer(() => {
        applyBoardUpdate((prev) => {
          if (prev.winInfo || prev.currentPlayer !== aiSide) return prev;
          return confirmTurn(prev);
        });
      }, initialPauseMs + 620 * plannedSteps.length + 520);
    }
  }, [
    aiSide,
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
    (authLoading || (authUser ? !cloudProfileLoaded : !guestEntered));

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

      if (screen === 'account' || screen === 'admin') {
        if (e.key === 'Escape') setScreen('lobby');
        return;
      }

      if (screen === 'lobby') {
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
        if (adminDiceOpen) {
          setAdminDiceOpen(false);
        } else {
          setSelectedSource(null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    adminDiceOpen,
    gameState.winInfo,
    handleRollDice,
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

  const canClickBoardToRoll = canRollNow && !autoRoll && !diceRolling;

  const turnStatusMessage = useMemo(() => {
    if (room.status === 'lobby') {
      return t('turnWaitOpp');
    }
    if (room.status === 'abandoned' || room.status === 'cancelled') {
      return room.status === 'cancelled'
        ? t('turnAdminClosed')
        : t('turnOppLeft');
    }
    if (room.status === 'round_over' || room.status === 'match_over') {
      return t('turnMatchDone');
    }
    if (gameState.turnPhase === 'opening_roll') {
      const opening = gameState.openingRoll;
      if (opening?.isTie) {
        return t('turnTie', {
          w: opening.whiteDie ?? '—',
          b: opening.blackDie ?? '—',
        });
      }
      if (room.opponent === 'online') {
        const myDie =
          localOnlineSide === 'white'
            ? opening?.whiteDie ?? null
            : opening?.blackDie ?? null;
        if (myDie !== null) {
          return t('turnOpeningYourDie', { die: myDie });
        }
        return t('turnOpeningSingle');
      }
      return autoRoll ? t('turnOpeningAuto') : t('turnOpeningPair');
    }
    if (gameState.turnPhase === 'no_moves') return t('turnNoMoves');
    if (isAITurn) {
      if (gameState.turnNumber === 1 && gameState.openingRoll) {
        const aiDie =
          aiSide === 'black'
            ? gameState.openingRoll.blackDie
            : gameState.openingRoll.whiteDie;
        const humanDie =
          aiSide === 'black'
            ? gameState.openingRoll.whiteDie
            : gameState.openingRoll.blackDie;
        return t('turnAiWonOpening', {
          ai: aiDie ?? '—',
          human: humanDie ?? '—',
        });
      }
      return t('turnAiThinking');
    }
    if (isOnlineOpponentTurn) {
      if (gameState.turnNumber === 1 && gameState.openingRoll) {
        return t('turnOppWonOpening');
      }
      return t('turnOppTurn');
    }
    if (gameState.turnPhase === 'waiting_roll') {
      return autoRoll ? t('turnAutoRoll') : t('turnRollOrClick');
    }
    if (gameState.bar[gameState.currentPlayer] > 0) {
      return t('turnBarFirst');
    }
    if (selectedSource !== null) {
      return t('turnPickDest');
    }
    if (
      gameState.turnNumber === 1 &&
      gameState.openingRoll &&
      gameState.undoStack.length === 0
    ) {
      const w = gameState.openingRoll.whiteDie ?? '—';
      const b = gameState.openingRoll.blackDie ?? '—';
      const winnerLabel =
        gameState.currentPlayer === 'white' ? t('white') : t('black');
      return t('turnOpeningResultPick', { w, b, winner: winnerLabel });
    }
    return t('turnPickChecker');
  }, [
    aiSide,
    autoRoll,
    gameState,
    isAITurn,
    isOnlineOpponentTurn,
    localOnlineSide,
    room.opponent,
    room.status,
    selectedSource,
    t,
  ]);

  return (
    <div
      style={appThemeVars as React.CSSProperties}
      className={
        screen === 'playing'
          ? 'h-[100dvh] max-h-[100dvh] overflow-hidden w-full wood-table-bg text-[#f3ead8] flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
          : 'min-h-screen w-full wood-table-bg text-[#f3ead8] flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
      }
    >
      {showRegistrationGate ? (
        <RegistrationModal
          authLoading={authLoading || (Boolean(authUser) && !cloudProfileLoaded)}
          authError={authError}
          busy={regBusy}
          inviteRoomCode={initialRoomParam || undefined}
          onLanguageChange={handleLanguageChange}
          onRegisterGoogle={handleRegisterGoogle}
          onSignInGoogle={handleSignInGoogle}
          onContinueAsGuest={handleContinueAsGuest}
        />
      ) : screen === 'admin' && isAdmin ? (
        <AdminDashboard
          currentUid={currentActorId}
          currentEmail={authUser?.email}
          economyConfig={economyConfig}
          boardTheme={boardTheme}
          isFirebase={firebaseEnabled}
          onLanguageChange={handleLanguageChange}
          onBoardThemeUpdated={setBoardTheme}
          onBackToLobby={() => setScreen('lobby')}
        />
      ) : screen === 'account' ? (
        <AccountPage
          uid={currentActorId}
          profile={profile}
          wallet={wallet}
          transactions={walletTxs}
          depositRequests={depositRequests}
          payoutRequests={payoutRequests}
          initialTab={accountInitialTab}
          authUser={authUser}
          authError={authError}
          isAdmin={isAdmin}
          isRealAccount={lobbyTransport === 'firebase'}
          economyConfig={economyConfig}
          busy={regBusy}
          onBack={() => setScreen('lobby')}
          onOpenAdmin={() => setScreen('admin')}
          onSaveProfile={handleSaveProfile}
          onLanguageChange={handleLanguageChange}
          onClaimFaucet={handleClaimFaucet}
          onSubmitDeposit={handleSubmitDeposit}
          onSubmitWithdraw={handleSubmitWithdraw}
          onRegisterGoogle={handleRegisterGoogle}
          onSignInGoogle={handleSignInGoogle}
          onSignOutGoogle={handleSignOutGoogle}
        />
      ) : screen === 'lobby' || screen === 'admin' ? (
        <OnlineLobbyScreen
          profile={profile}
          wallet={wallet}
          authUser={authUser}
          authError={authError}
          isAdmin={isAdmin}
          economyConfig={economyConfig}
          transport={lobbyTransport}
          currentActorId={currentActorId}
          tables={lobbyTables}
          loadingTables={lobbyLoading}
          busy={onlineBusy}
          error={onlineError}
          nowMs={nowMs}
          defaultConfig={lobbyConfig}
          onLanguageChange={handleLanguageChange}
          onOpenAccount={() => {
            setAccountInitialTab('profile');
            setScreen('account');
          }}
          onOpenWallet={() => {
            setAccountInitialTab('wallet');
            setScreen('account');
          }}
          onOpenAdmin={() => setScreen('admin')}
          onOpenAuth={() => {
            setAuthError(null);
            setGuestEntered(false);
          }}
          onSignOutGoogle={handleSignOutGoogle}
          onOpenRules={() => setRulesOpen(true)}
          onRefreshTables={handleRefreshLobbyTables}
          onCreateTable={handleCreateLobbyTable}
          onStartBotMatch={handleStartBotMatch}
          onJoinTable={handleJoinLobbyTable}
        />
      ) : (
        <main className="relative flex-1 min-h-0 w-full max-w-[1140px] mx-auto px-1 py-1 sm:px-2 sm:py-1.5 md:p-3 lg:max-h-[680px] lg:my-auto flex flex-col lg:flex-row items-stretch gap-1 md:gap-2 lg:gap-4">
          {/* Left Desktop Sidebar + Mobile Top/Bottom Panels */}
          <GameSidebar
            room={room}
            wallet={wallet}
            paidTimerDisplay={paidTimerDisplay}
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

          {/* Right Main Zone: Adaptive Board + Status Row + Compact Action Bar */}
          <div className="relative flex-1 min-w-0 min-h-0 flex flex-col justify-between items-center gap-1 md:gap-2">
            <BackgammonBoard
              state={gameState}
              viewerSide={room.localSide ?? 'white'}
              theme={boardTheme}
              legalSteps={legalSteps}
              moveOptionsForSelected={moveOptionsForSelected}
              selectedSource={selectedSource}
              isHumanTurn={isHumanTurn}
              diceRolling={diceRolling}
              canClickBoardToRoll={canClickBoardToRoll}
              onSelectSource={handleSelectSource}
              onExecuteOption={handleExecuteOption}
              onBoardRoll={handleRollDice}
            />

            {/* Short Status Prompt Line directly above Compact Action Bar */}
            <div className="w-full max-w-[820px] shrink-0 flex flex-col gap-1">
              <div
                className={`w-full px-2.5 py-0.5 rounded-md bg-[var(--app-panel-bg,#1b120c)]/90 border border-[var(--app-panel-border,#49301d)] text-center text-[11px] sm:text-xs font-medium truncate ${
                  gameState.turnPhase === 'no_moves' ||
                  gameState.openingRoll?.isTie
                    ? 'text-[#f87171]'
                    : 'text-[#d8c7ae]'
                }`}
                data-testid="turn-status"
              >
                {turnStatusMessage}
              </div>

              <div className="w-full flex items-center justify-end gap-1.5 px-2 py-1 rounded-lg bg-[var(--app-panel-bg,#1b120c)]/95 border border-[var(--app-panel-border,#49301d)] shadow-md">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!isHumanTurn || gameState.undoStack.length === 0}
                  className="lg:hidden inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--app-panel-border,#4a311f)] bg-[var(--app-panel-surface,#261911)] hover:bg-[var(--app-panel-surface-hover,#332217)] disabled:opacity-40 text-[#ebdec9] font-semibold text-xs transition-colors whitespace-nowrap"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>{t('boardUndoShort')}</span>
                </button>

                {isAdmin === true &&
                  (room.stake ?? 0) <= 0 &&
                  room.status === 'playing' &&
                  gameState.turnPhase !== 'game_over' &&
                  !gameState.winInfo && (
                    <button
                      ref={adminDiceBtnRef}
                      type="button"
                      onClick={() => setAdminDiceOpen((prev) => !prev)}
                      data-testid="admin-dice-toggle-btn"
                      aria-expanded={adminDiceOpen}
                      className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md border font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer ${
                        adminDiceOpen
                          ? 'bg-[var(--app-panel-surface-hover,#362215)] border-[var(--app-accent,#e5b869)] text-[#faf2e4]'
                          : 'bg-[var(--app-panel-surface,#261911)] border-[var(--app-panel-border,#6e4c2e)] hover:bg-[var(--app-panel-surface-hover,#332217)] text-[var(--app-accent,#e5b869)]'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('boardAdminDiceBtn')}</span>
                    </button>
                  )}

                <button
                  type="button"
                  onClick={handleRollDice}
                  disabled={!canRollNow || diceRolling}
                  data-testid="roll-dice-btn"
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-1 sm:py-1.5 rounded-md bg-[var(--app-accent,#d4a359)] hover:brightness-110 disabled:bg-[var(--app-panel-surface,#332216)] disabled:text-[#7c654d] text-[var(--app-accent-text,#1a1008)] font-bold text-xs sm:text-sm transition-all whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                >
                  <Dices className="w-4 h-4" />
                  <span>
                    {gameState.turnPhase === 'opening_roll'
                      ? t('boardRollBtnOpening')
                      : t('boardRollBtnNormal')}
                  </span>
                </button>
              </div>
            </div>

            <DraggableFloatingWindow
              isOpen={
                isAdmin === true &&
                (room.stake ?? 0) <= 0 &&
                adminDiceOpen &&
                room.status === 'playing' &&
                gameState.turnPhase !== 'game_over' &&
                !gameState.winInfo
              }
              docked={false}
              anchorRef={adminDiceBtnRef}
              storageKey="narde_admin_dice_pos_v1"
              testId="admin-dice-popover"
            >
              {({ dragHandleProps, isDragging, isFloating }) => (
                <AdminDiceControlPanel
                  isAdmin={isAdmin}
                  stake={room.stake ?? 0}
                  boardState={gameState}
                  roomStatus={room.status}
                  compact
                  busy={adminDiceBusy}
                  error={adminDiceError}
                  notice={adminDiceNotice}
                  dragHandleProps={dragHandleProps}
                  isDragging={isDragging}
                  isFloating={isFloating}
                  onClose={() => setAdminDiceOpen(false)}
                  onApplyDice={handleAdminForceDice}
                />
              )}
            </DraggableFloatingWindow>

            {room.opponent === 'online' && room.status === 'lobby' && (
              <WaitingOpponentOverlay
                room={room}
                onCancelWaiting={() => void handleCancelWaitingTable()}
              />
            )}
          </div>
        </main>
      )}

      <RulesModal
        open={rulesOpen}
        initialMode={screen === 'lobby' ? lobbyConfig.mode : room.mode}
        onClose={() => setRulesOpen(false)}
      />

      <ProfileModal
        open={profileOpen}
        profile={profile}
        onLanguageChange={handleLanguageChange}
        onSave={handleSaveProfile}
        onClose={() => setProfileOpen(false)}
      />

      {screen === 'playing' &&
        (room.status === 'round_over' ||
          room.status === 'match_over' ||
          room.status === 'abandoned' ||
          room.status === 'cancelled') && (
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
