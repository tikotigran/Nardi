import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { Dices, Undo2 } from 'lucide-react';
import {
  initAudioUnlock,
  playBearOffSound,
  playCheckerHitSound,
  playCheckerMoveSound,
  playDiceRollSound,
  playNoMovesSound,
  playVictorySound,
  setActiveCheckerSoundUrl,
  setActiveDiceDurationMs,
  setActiveDiceSoundUrl,
  unlockAudioNow,
} from './audio/soundEffects';
import { AccountPage } from './components/AccountPage';
import { AdminDashboard } from './components/AdminDashboard';
import { BackgammonBoard } from './components/BackgammonBoard';
import { CoinPackPaymentMethod } from './components/BalanceModal';
import { CoinsModal } from './components/CoinsModal';
import { CreditsModal } from './components/CreditsModal';
import { SplashScreen } from './components/SplashScreen';
import { DailyBonusModal } from './components/DailyBonusModal';
import { GameOverModal } from './components/GameOverModal';
import { GameSidebar } from './components/GameSidebar';
import { OnlineLobbyScreen } from './components/OnlineLobbyScreen';
import { OpponentProfileModal } from './components/OpponentProfileModal';
import { PlayerProfileModal } from './components/PlayerProfileModal';
import { ProfileModal } from './components/ProfileModal';
import { ReconnectMatchModal } from './components/ReconnectMatchModal';
import { RegistrationModal } from './components/RegistrationModal';
import { RulesModal } from './components/RulesModal';
import { SkinShopModal } from './components/SkinShopModal';
import { SurrenderChoiceModal } from './components/SurrenderChoiceModal';
import { createPlayerReaction } from './game/reactions';
import {
  cancelCoinPurchaseOrder,
  createCoinPurchaseOrder,
  listCoinPurchaseOrders,
  verifyAndCreditCoinOrder,
} from './services/coinPayments/coinPurchaseService';
import {
  CoinPaymentMethodId,
  CoinPurchaseOrder,
} from './services/coinPayments/types';
import {
  auth,
  signInWithGoogle,
  signInWithTelegramMiniApp,
  signOutFirebase,
  subscribeToAuth,
  waitForAuthReadyWithToken,
} from './firebase';
import { chooseAITurnMoves } from './game/ai';
import {
  DEFAULT_BOARD_THEME,
  computeBoardLayoutMetrics,
  deriveAppThemeCssVars,
} from './game/boardTheme';
import {
  DEFAULT_EQUIPPED_SKINS,
  SkinCatalogItem,
  applyEquippedSkinsToTheme,
  formatCredits,
  formatShopCoins,
  getShopCoinsBalance,
  getSkinCatalogItem,
  resolveEquippedSkinAssets,
} from './game/skinShop';
import { preloadSkinAssets } from './game/skinImagePreloader';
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
  submitOpeningDie,
  undoLastMoveStep,
} from './game/rules';
import {
  buildDiceRollEventKey,
  buildOpeningRollEventKey,
  classifyOnlineDiceTransition,
} from './game/soundEventGuard';
import {
  AIDifficulty,
  AppLanguage,
  BoardThemeConfig,
  CashierDepositMethod,
  CashierSettlementRail,
  DepositRequestDoc,
  EconomyConfigDoc,
  EquippedSkinsState,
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
  ShopCurrency,
  SkinCategory,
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
  clearPlayerDisconnected,
  closeOrDeleteFinishedFreeTable,
  closeStaleWaitingTable,
  createLobbyTable,
  fetchTableDoc,
  findActiveTableForUser,
  getLobbyTransportKind,
  getSessionActorId,
  inspectLobbyTableVisibility,
  isFirebaseConfigured,
  joinLobbyTable,
  listRawOpenTables,
  markPlayerDisconnected,
  markTableRematchTimeout,
  pushActiveTableHeartbeat,
  pushTableMove,
  pushTableNextRoundOrRematch,
  pushTableRoundResolution,
  pushWaitingTableHeartbeat,
  reopenFreeTableToWaiting,
  resetTableOpeningTie,
  sendTableReaction,
  setTableRematchNextRoomCode,
  submitTableOpeningDie,
  subscribeToOpenTables,
  subscribeToTable,
  voteTableRematch,
} from './services/lobbyService';
import {
  canSurrenderRoundOnly,
  createMatchRoom,
  forfeitMatchByLeave,
  startNextRoundInRoom,
  startRematchInRoom,
  surrenderCurrentRound,
  syncProfileToRoom,
  updateBoardInRoom,
} from './services/matchService';
import {
  DISCONNECT_WAIT_TIMEOUT_MS,
  REMATCH_OFFER_TIMEOUT_MS,
  ReconnectCleanupCandidate,
  classifyActiveRoomForReconnect,
  extractFirestoreFailureDetails,
  firestoreDocToRoomState,
  hasOpenGuestSlot,
  isRoomExpired,
  isRoomHostOnline,
  normalizeRoomCode,
  shouldIgnoreStaleRoomSnapshot,
} from './services/onlineRoomService';
import {
  clearPlayerProfile,
  createDefaultProfile,
  loadPlayerProfile,
  recordMatchOutcome,
  savePlayerProfile,
  shouldDiscardCachedProfileForAuthUid,
} from './services/profileService';
import {
  buildMatchRatingReceiptKey,
  resolveSeriesMarsCounts,
} from './services/playerStatsLogic';
import {
  buildDefaultProfileFromGoogleUser,
  buildDefaultProfileFromTelegramUser,
  fetchCloudUserProfile,
  isPermissionDeniedError,
  linkTelegramCloudSession,
  recordOnlineMatchOutcomeInFirestore,
  saveCloudUserProfile,
  setCloudUserActiveMatchId,
  subscribeToCloudUserProfile,
} from './services/userProfileService';
import { DEFAULT_ECONOMY_CONFIG } from './services/adminLogic';
import {
  checkUserIsAdmin,
  subscribeToEconomyConfig,
} from './services/adminService';
import {
  readLocalBoardThemeProfiles,
  subscribeToBoardThemeProfiles,
} from './services/boardThemeService';
import {
  CoinPack,
  computeDailyBonusStatus,
  computePaidTimerDisplay,
  computeRescueStatus,
  formatCoins,
  quoteCoinPackDeposit,
} from './services/walletLogic';
import { useI18n } from './i18n/I18nContext';
import {
  submitDepositRequest,
  submitWithdrawalRequest,
  subscribeToUserDeposits,
  subscribeToUserPayouts,
} from './services/cashierService';
import {
  claimDailyBonus,
  claimRescueRefill,
  claimTestFaucet,
  createInitialWalletDoc,
  ensureWalletInitialized,
  subscribeToWallet,
  subscribeToWalletTransactions,
  syncUserCoinsBalanceFromWallet,
} from './services/walletService';
import {
  computeAdRewardStatus,
  sanitizeCoinToCreditPackages,
} from './game/economyPackages';
import {
  claimAdRewardCredits,
  exchangeCoinsToCreditsPackage,
} from './services/economyExchangeService';
import {
  equipSkin,
  fetchOwnedSkinIds,
  loadLocalEquippedSkins,
  loadLocalOwnedSkinIds,
  loadMergedShopCatalog,
  purchaseSkin,
  subscribeToShopCatalog,
} from './services/skinShopService';
import {
  applyTelegramThemeColors,
  buildTelegramProfileSeed,
  getTelegramActorId,
  getTelegramUserContext,
  isTelegramActorId,
  isTelegramMiniApp,
  loadTelegramLocalProfile,
  notifyTelegramWebAppReady,
  saveTelegramLocalProfile,
} from './services/telegramAuth';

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
  const [cloudProfileSynced, setCloudProfileSynced] = useState(false);
  const [cloudProfileError, setCloudProfileError] = useState<string | null>(null);
  const [regBusy, setRegBusy] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [economyConfig, setEconomyConfig] = useState<EconomyConfigDoc>(
    DEFAULT_ECONOMY_CONFIG
  );
  const [boardThemeProfiles, setBoardThemeProfiles] = useState(() =>
    readLocalBoardThemeProfiles()
  );
  const [activeBoardDevice, setActiveBoardDevice] = useState<'desktop' | 'mobile'>(() => {
    return typeof window !== 'undefined' && window.innerWidth < 768
      ? 'mobile'
      : 'desktop';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      const next: 'desktop' | 'mobile' =
        window.innerWidth < 768 ? 'mobile' : 'desktop';
      setActiveBoardDevice((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const boardTheme = useMemo(
    () =>
      activeBoardDevice === 'mobile'
        ? boardThemeProfiles.mobile
        : boardThemeProfiles.desktop,
    [activeBoardDevice, boardThemeProfiles]
  );

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.body.style.backgroundColor = boardTheme.appBgColor;
    }
    applyTelegramThemeColors(boardTheme.appBgColor);
  }, [boardTheme.appBgColor]);

  useEffect(() => {
    setActiveDiceSoundUrl(boardTheme.diceSoundUrl);
  }, [boardTheme.diceSoundUrl]);

  useEffect(() => {
    setActiveCheckerSoundUrl(boardTheme.checkerSoundUrl);
  }, [boardTheme.checkerSoundUrl]);

  useEffect(() => {
    setActiveDiceDurationMs(boardTheme.diceAnimationDurationMs);
  }, [boardTheme.diceAnimationDurationMs]);

  const checkerAnimDurationRef = useRef(boardTheme.checkerAnimationDurationMs);
  checkerAnimDurationRef.current = boardTheme.checkerAnimationDurationMs;
  const diceRollDurationRef = useRef(boardTheme.diceAnimationDurationMs);
  diceRollDurationRef.current = boardTheme.diceAnimationDurationMs;

  const [lobbyTables, setLobbyTables] = useState<OnlineTableDoc[]>([]);
  const [lobbyLoading, setLobbyLoading] = useState(false);
  const [initialLobbySettled, setInitialLobbySettled] = useState(false);
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [lobbyLastSyncMs, setLobbyLastSyncMs] = useState<number | null>(null);
  const [lobbyLastSource, setLobbyLastSource] = useState<
    'snapshot' | 'refresh' | null
  >(null);
  const [lobbyQueryError, setLobbyQueryError] = useState<{
    code: string | null;
    message: string;
  } | null>(null);
  const [lobbyJoinError, setLobbyJoinError] = useState<{
    tableId: string;
    code: string | null;
    message: string;
    atMs: number;
  } | null>(null);
  const [matchRatingFeedback, setMatchRatingFeedback] = useState<{
    matchKey: string;
    status: 'saving' | 'saved' | 'already_recorded' | 'error';
    ratingDelta?: number;
    ratingAfter?: number;
    marsWinsDelta?: number;
    marsLossesDelta?: number;
    roundsPlayedDelta?: number;
    errorCode?: string;
    message?: string;
  } | null>(null);
  const [reconnectCandidate, setReconnectCandidate] =
    useState<OnlineTableDoc | null>(null);
  const [reconnectBusy, setReconnectBusy] = useState(false);
  const [reconnectError, setReconnectError] = useState<string | null>(null);
  const reconnectCheckedForRef = useRef<string | null>(null);
  const [rematchBusy, setRematchBusy] = useState(false);
  const rematchFinalizedKeyRef = useRef<string | null>(null);
  const rematchNextRoomJoinedRef = useRef<string | null>(null);
  const rematchTimedOutKeyRef = useRef<string | null>(null);
  const paidRematchCreatingKeyRef = useRef<string | null>(null);
  const timeoutRedirectedKeyRef = useRef<string | null>(null);
  const [accountInitialTab, setAccountInitialTab] = useState<
    'profile' | 'wallet'
  >('profile');

  const [selectedSource, setSelectedSource] = useState<number | 'bar' | null>(
    null
  );
  const [diceRolling, setDiceRolling] = useState(false);
  const [noMovesNoticeVisible, setNoMovesNoticeVisible] = useState(false);
  const [diceRollNonce, setDiceRollNonce] = useState(0);
  const [openingDiceRolling, setOpeningDiceRolling] = useState<{
    white: boolean;
    black: boolean;
  }>({ white: false, black: false });
  const [openingDiceNonce, setOpeningDiceNonce] = useState<{
    white: number;
    black: number;
  }>({ white: 0, black: 0 });
  const [isBoardAnimating, setIsBoardAnimating] = useState(false);
  const [autoRoll, setAutoRoll] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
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

  const [dailyBonusOpen, setDailyBonusOpen] = useState(false);
  const [dailyBonusBusy, setDailyBonusBusy] = useState(false);
  const [dailyBonusError, setDailyBonusError] = useState<string | null>(null);
  const [dailyBonusSuccess, setDailyBonusSuccess] = useState<string | null>(null);

  const [coinsModalOpen, setCoinsModalOpen] = useState(false);
  const [coinOrders, setCoinOrders] = useState<CoinPurchaseOrder[]>(() =>
    listCoinPurchaseOrders(currentActorId)
  );
  const [activeCoinOrder, setActiveCoinOrder] =
    useState<CoinPurchaseOrder | null>(null);
  const [coinOrderBusy, setCoinOrderBusy] = useState(false);
  const [coinOrderError, setCoinOrderError] = useState<string | null>(null);
  const [coinOrderNotice, setCoinOrderNotice] = useState<string | null>(null);

  const [creditsModalOpen, setCreditsModalOpen] = useState(false);
  const [balanceShortageStake, setBalanceShortageStake] = useState<number | null>(null);
  const [exchangeBusy, setExchangeBusy] = useState(false);
  const [exchangeError, setExchangeError] = useState<string | null>(null);
  const [exchangeNotice, setExchangeNotice] = useState<string | null>(null);

  const [shopCatalog, setShopCatalog] = useState<SkinCatalogItem[]>(() =>
    loadMergedShopCatalog()
  );
  const [shopCloudDocsCount, setShopCloudDocsCount] = useState(0);
  const [shopCloudError, setShopCloudError] = useState<string | null>(null);
  const [skinShopOpen, setSkinShopOpen] = useState(false);
  const [skinShopInitialTab, setSkinShopInitialTab] = useState<SkinCategory>('board');
  const [ownedSkinIds, setOwnedSkinIds] = useState<string[]>(() =>
    loadLocalOwnedSkinIds(currentActorId)
  );
  const [equippedSkins, setEquippedSkins] = useState<EquippedSkinsState>(() =>
    loadLocalEquippedSkins(currentActorId)
  );
  const [skinShopBusy, setSkinShopBusy] = useState(false);
  const [skinShopError, setSkinShopError] = useState<string | null>(null);
  const [skinShopNotice, setSkinShopNotice] = useState<string | null>(null);
  const [skinShopRulesUnavailable, setSkinShopRulesUnavailable] = useState(false);
  const effectiveBoardTheme = useMemo(
    () => applyEquippedSkinsToTheme(boardTheme, equippedSkins, ownedSkinIds, shopCatalog),
    [boardTheme, equippedSkins, ownedSkinIds, shopCatalog]
  );
  const activeSkinAssets = useMemo(
    () => resolveEquippedSkinAssets(equippedSkins, ownedSkinIds, shopCatalog),
    [equippedSkins, ownedSkinIds, shopCatalog]
  );
  const boardLayoutMetrics = useMemo(
    () => computeBoardLayoutMetrics(effectiveBoardTheme, activeBoardDevice),
    [effectiveBoardTheme, activeBoardDevice]
  );
  const lastCloudEquippedRef = useRef<{
    actorId: string;
    board: string | null;
    checkers: string | null;
    dice: string | null;
  }>({
    actorId: currentActorId,
    board: null,
    checkers: null,
    dice: null,
  });
  const pendingLocalEquippedRef = useRef<Partial<Record<SkinCategory, string>>>({});
  const lastLoggedSkinKeyRef = useRef<string>('');
  const appThemeVars = useMemo(
    () => deriveAppThemeCssVars(boardTheme),
    [boardTheme]
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    for (const [key, value] of Object.entries(appThemeVars)) {
      root.style.setProperty(key, value);
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta && appThemeVars['--color-bg']) {
      themeMeta.setAttribute('content', appThemeVars['--color-bg']);
    }
  }, [appThemeVars]);
  const [rescueBusy, setRescueBusy] = useState(false);
  const [rescueError, setRescueError] = useState<string | null>(null);
  const [rescueNotice, setRescueNotice] = useState<string | null>(null);
  const [adRewardBusy, setAdRewardBusy] = useState(false);
  const [adRewardError, setAdRewardError] = useState<string | null>(null);
  const [adRewardNotice, setAdRewardNotice] = useState<string | null>(null);
  const [packBusyId, setPackBusyId] = useState<string | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const [packNotice, setPackNotice] = useState<string | null>(null);
  const [playerProfileModalOpen, setPlayerProfileModalOpen] = useState(false);
  const [opponentProfileModalOpen, setOpponentProfileModalOpen] = useState(false);
  const [surrenderChoiceOpen, setSurrenderChoiceOpen] = useState(false);
  const [isSubmittingForfeit, setIsSubmittingForfeit] = useState(false);
  const [surrenderSyncError, setSurrenderSyncError] = useState<string | null>(null);
  const [pendingMove, setPendingMove] = useState<{
    roomCode: string;
    expectedStateVersion: number;
    boardState: GameState;
  } | null>(null);
  const [, setIsCommittingMove] = useState(false);
  const [roundResetNonce, setRoundResetNonce] = useState(0);
  const [roundNotice, setRoundNotice] = useState<string | null>(null);
  const [economyNowMs, setEconomyNowMs] = useState(() => Date.now());
  const didPromptDailyBonusForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!roundNotice) return;
    const timer = window.setTimeout(() => setRoundNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [roundNotice]);

  useEffect(() => {
    if (screen !== 'playing' || room.status !== 'playing') {
      setSurrenderChoiceOpen(false);
    }
  }, [room.status, screen]);

  const timersRef = useRef<number[]>([]);
  const normalDiceTimerRef = useRef<number | null>(null);
  const openingDiceTimersRef = useRef<{
    white: number | null;
    black: number | null;
  }>({ white: null, black: null });
  const lastOpeningRollKeyRef = useRef<string | null>(null);
  const lastDiceRollKeyRef = useRef<string | null>(null);
  const aiRunningTurnRef = useRef<number | null>(null);
  const recordedMatchIdRef = useRef<string | null>(null);
  const timeoutClaimedKeyRef = useRef<string | null>(null);
  const roomRef = useRef<RoomState>(room);
  const pendingMoveRef = useRef<{
    roomCode: string;
    expectedStateVersion: number;
    boardState: GameState;
  } | null>(null);
  const isCommittingMoveRef = useRef(false);
  const isSubmittingForfeitRef = useRef(false);
  const pendingSurrenderRoomRef = useRef<RoomState | null>(null);
  const profileRef = useRef<PlayerProfile>(profile);
  const screenRef = useRef(screen);
  const mutedRef = useRef(muted);
  const transportRef = useRef<LobbyTransportKind>(lobbyTransport);
  const onlineUnsubRef = useRef<(() => void) | null>(null);
  const activeOnlineCodeRef = useRef<string | null>(null);
  const activeOnlineKeyRef = useRef<string | null>(null);
  const joiningOrJoinedRoomCodeRef = useRef<string | null>(null);
  const resetDiceRollVisualsRef = useRef<() => void>(() => {});
  const startNormalDiceAnimationRef = useRef<(playSound: boolean) => void>(() => {});
  const startOpeningDiceAnimationRef = useRef<(sides: Player[], playSound: boolean) => void>(() => {});
  const didAutoJoinUrlRef = useRef(false);
  const isSigningInRef = useRef(false);
  const manualTelegramSignOutRef = useRef(false);
  const telegramAutoAuthStartedRef = useRef(false);
  const lastAuthUidRef = useRef<string | null>(null);
  const closedStaleTablesRef = useRef<Set<string>>(new Set());

  roomRef.current = room;
  pendingMoveRef.current = pendingMove;
  profileRef.current = profile;
  screenRef.current = screen;
  mutedRef.current = muted;
  transportRef.current = lobbyTransport;

  const gameState =
    pendingMove &&
    room.opponent === 'online' &&
    pendingMove.roomCode === (room.roomCode ?? '')
      ? pendingMove.boardState
      : room.boardState;

  const clearDiceTimers = useCallback(() => {
    if (normalDiceTimerRef.current !== null) {
      window.clearTimeout(normalDiceTimerRef.current);
      normalDiceTimerRef.current = null;
    }
    if (openingDiceTimersRef.current.white !== null) {
      window.clearTimeout(openingDiceTimersRef.current.white);
      openingDiceTimersRef.current.white = null;
    }
    if (openingDiceTimersRef.current.black !== null) {
      window.clearTimeout(openingDiceTimersRef.current.black);
      openingDiceTimersRef.current.black = null;
    }
  }, []);

  const resetDiceRollVisuals = useCallback(() => {
    clearDiceTimers();
    setDiceRolling(false);
    setOpeningDiceRolling({ white: false, black: false });
  }, [clearDiceTimers]);

  const startNormalDiceAnimation = useCallback((playSound: boolean) => {
    const dur = diceRollDurationRef.current;
    if (normalDiceTimerRef.current !== null) {
      window.clearTimeout(normalDiceTimerRef.current);
      normalDiceTimerRef.current = null;
    }
    setDiceRollNonce((n) => n + 1);
    setDiceRolling(true);
    if (playSound) {
      playDiceRollSound(mutedRef.current, undefined, { durationMs: dur });
    }
    normalDiceTimerRef.current = window.setTimeout(() => {
      normalDiceTimerRef.current = null;
      setDiceRolling(false);
    }, dur);
  }, []);

  const startOpeningDiceAnimation = useCallback(
    (sides: Player[], playSound: boolean) => {
      if (sides.length === 0) return;
      const dur = diceRollDurationRef.current;
      const rollWhite = sides.includes('white');
      const rollBlack = sides.includes('black');

      setOpeningDiceNonce((prev) => ({
        white: rollWhite ? prev.white + 1 : prev.white,
        black: rollBlack ? prev.black + 1 : prev.black,
      }));
      setOpeningDiceRolling((prev) => ({
        white: rollWhite ? true : prev.white,
        black: rollBlack ? true : prev.black,
      }));

      if (playSound) {
        playDiceRollSound(mutedRef.current, undefined, { durationMs: dur });
      }

      if (rollWhite) {
        if (openingDiceTimersRef.current.white !== null) {
          window.clearTimeout(openingDiceTimersRef.current.white);
        }
        openingDiceTimersRef.current.white = window.setTimeout(() => {
          openingDiceTimersRef.current.white = null;
          setOpeningDiceRolling((prev) =>
            prev.white ? { ...prev, white: false } : prev
          );
        }, dur);
      }

      if (rollBlack) {
        if (openingDiceTimersRef.current.black !== null) {
          window.clearTimeout(openingDiceTimersRef.current.black);
        }
        openingDiceTimersRef.current.black = window.setTimeout(() => {
          openingDiceTimersRef.current.black = null;
          setOpeningDiceRolling((prev) =>
            prev.black ? { ...prev, black: false } : prev
          );
        }, dur);
      }
    },
    []
  );

  resetDiceRollVisualsRef.current = resetDiceRollVisuals;
  startNormalDiceAnimationRef.current = startNormalDiceAnimation;
  startOpeningDiceAnimationRef.current = startOpeningDiceAnimation;

  const clearScheduledTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    clearDiceTimers();
  }, [clearDiceTimers]);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  const detachOnlineRoom = useCallback(() => {
    onlineUnsubRef.current?.();
    onlineUnsubRef.current = null;
    activeOnlineCodeRef.current = null;
    activeOnlineKeyRef.current = null;
    joiningOrJoinedRoomCodeRef.current = null;
    pendingMoveRef.current = null;
    setPendingMove(null);
    isCommittingMoveRef.current = false;
    setIsCommittingMove(false);
  }, []);

  const inMiniApp = useMemo(() => isTelegramMiniApp(), []);
  const initialAppBgColorRef = useRef(boardTheme.appBgColor);

  const showRegistrationGate =
    !getInitialAutostart() &&
    (authLoading || (authUser ? !cloudProfileLoaded : !guestEntered));

  const isLobbyViewportLocked =
    !showRegistrationGate &&
    (screen === 'lobby' || (screen === 'admin' && !isAdmin));

  const isWaitingForInitialApp =
    authLoading ||
    (Boolean(authUser) && !cloudProfileLoaded) ||
    (!showRegistrationGate && screen === 'lobby' && !initialLobbySettled);

  const showSplash = !splashDismissed && isWaitingForInitialApp;

  useEffect(() => {
    if (splashDismissed) return;
    if (!isWaitingForInitialApp) {
      setSplashDismissed(true);
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setSplashDismissed(true);
    }, 4000);
    return () => window.clearTimeout(timeoutId);
  }, [isWaitingForInitialApp, splashDismissed]);

  useEffect(() => {
    notifyTelegramWebAppReady(initialAppBgColorRef.current);
    const detachAudioUnlock = initAudioUnlock();
    return () => {
      detachAudioUnlock();
      clearScheduledTimers();
      detachOnlineRoom();
    };
  }, [clearScheduledTimers, detachOnlineRoom]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle(
      'app-playing-lock',
      screen === 'playing' || isLobbyViewportLocked
    );
    if (inMiniApp) {
      document.documentElement.classList.add('tg-mini-app');
    }
    return () => {
      document.documentElement.classList.remove('app-playing-lock');
    };
  }, [inMiniApp, isLobbyViewportLocked, screen]);

  const authenticateInTelegramMiniApp = useCallback(async () => {
    notifyTelegramWebAppReady();
    const tgUser = getTelegramUserContext();
    setAuthError(null);
    setRegBusy(true);
    isSigningInRef.current = true;

    const activateTelegramLocalFallback = () => {
      const localTgProfile = loadTelegramLocalProfile(tgUser, profileRef.current);
      savePlayerProfile(localTgProfile);
      setProfile(localTgProfile);
      syncProfileLanguage(localTgProfile.preferredLanguage);
      setAuthError(null);
      setCloudProfileLoaded(true);
      setGuestEntered(true);
      setScreen('lobby');
    };

    let signedInUser: User | null = null;
    let tgStage: 'auth' | 'sync' = 'auth';
    try {
      if (!firebaseEnabled) {
        setCloudProfileSynced(false);
        activateTelegramLocalFallback();
        return;
      }

      const user = await signInWithTelegramMiniApp();
      await waitForAuthReadyWithToken(user);
      signedInUser = user;
      lastAuthUidRef.current = user.uid;
      setAuthUser(user);
      tgStage = 'sync';
      const stableId = tgUser ? getTelegramActorId(tgUser.id) : user.uid;
      const [linkedProfile, adminFlag] = await Promise.all([
        tgUser
          ? linkTelegramCloudSession({
              profileId: stableId,
              authUid: user.uid,
              tgUser,
              fallbackProfile: profileRef.current,
              email: user.email,
            })
          : (async () => {
              const existingCloud = await fetchCloudUserProfile(user.uid);
              if (existingCloud) {
                void saveCloudUserProfile(user.uid, existingCloud, {
                  email: user.email,
                  touchLogin: true,
                }).catch(() => {});
                return existingCloud;
              }
              const autoProfile = buildDefaultProfileFromTelegramUser(
                user,
                tgUser,
                profileRef.current
              );
              return saveCloudUserProfile(user.uid, autoProfile, {
                email: user.email,
                touchLogin: true,
              });
            })(),
        checkUserIsAdmin(user).catch(() => false),
      ]);
      setIsAdmin(adminFlag);
      savePlayerProfile(linkedProfile);
      if (tgUser) saveTelegramLocalProfile(tgUser.id, linkedProfile);
      setProfile(linkedProfile);
      syncProfileLanguage(linkedProfile.preferredLanguage);
      setCloudProfileError(null);
      setCloudProfileSynced(true);
      setCloudProfileLoaded(true);
      setGuestEntered(false);
    } catch (err) {
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : 'unknown';
      const tgTargetPath = tgUser
        ? `users/${getTelegramActorId(tgUser.id)}`
        : signedInUser
        ? `users/${signedInUser.uid}`
        : 'auth/signInAnonymously';
      console.error('[telegramAuth] authenticateInTelegramMiniApp failed:', {
        stage: tgStage,
        path: tgTargetPath,
        code: errCode,
        authUid: signedInUser?.uid ?? auth.currentUser?.uid ?? null,
        isTelegramMiniApp: isTelegramMiniApp(),
        hasTelegramUser: Boolean(tgUser),
        message: err instanceof Error ? err.message : String(err),
      });
      setCloudProfileSynced(false);
      setCloudProfileError(
        isPermissionDeniedError(err) ? 'permission-denied' : 'sync-error'
      );
      if (signedInUser) {
        const localTgProfile = loadTelegramLocalProfile(tgUser, profileRef.current);
        const stableId = tgUser ? getTelegramActorId(tgUser.id) : signedInUser.uid;
        setProfile({ ...localTgProfile, id: stableId, authUid: signedInUser.uid });
        syncProfileLanguage(localTgProfile.preferredLanguage);
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Не удалось синхронизировать профиль Telegram.'
        );
        setCloudProfileLoaded(true);
        setGuestEntered(false);
      } else {
        activateTelegramLocalFallback();
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Не удалось выполнить вход через Telegram WebView.'
        );
      }
    } finally {
      isSigningInRef.current = false;
      setAuthLoading(false);
      setCloudProfileLoaded(true);
      setRegBusy(false);
    }
  }, [firebaseEnabled, syncProfileLanguage]);

  const resetLocalProfileStateForAuth = useCallback(
    (nextUser: User | null) => {
      clearPlayerProfile();
      didPromptDailyBonusForRef.current = null;
      const tgUser =
        nextUser && isTelegramMiniApp() ? getTelegramUserContext() : null;
      const freshProfile: PlayerProfile = !nextUser
        ? createDefaultProfile()
        : nextUser.isAnonymous && tgUser
        ? buildDefaultProfileFromTelegramUser(nextUser, tgUser)
        : buildDefaultProfileFromGoogleUser(nextUser);
      profileRef.current = freshProfile;
      setProfile(freshProfile);
      setRoom((prev) =>
        prev.opponent === 'online' ? prev : syncProfileToRoom(prev, freshProfile)
      );
      setWallet(createInitialWalletDoc(getSessionActorId(nextUser)));
      setWalletTxs([]);
      setDepositRequests([]);
      setPayoutRequests([]);
      setOwnedSkinIds([]);
      setEquippedSkins({ ...DEFAULT_EQUIPPED_SKINS });
    },
    []
  );

  // Subscribe to Firebase Auth state & auto-provision / sync cloud user profile
  useEffect(() => {
    let active = true;
    const fallbackTimer = window.setTimeout(() => {
      if (active && !isSigningInRef.current) {
        setAuthLoading(false);
        setCloudProfileLoaded(true);
      }
    }, 4000);

    const unsub = subscribeToAuth((user) => {
      if (!active) return;
      window.clearTimeout(fallbackTimer);

      const prevUid = lastAuthUidRef.current;
      const nextUid = user?.uid ?? null;
      const uidChanged = prevUid !== nextUid;
      lastAuthUidRef.current = nextUid;

      setAuthUser(user);

      if (!user) {
        if (prevUid !== null || Boolean(profileRef.current.email)) {
          resetLocalProfileStateForAuth(null);
        }
        setIsAdmin(false);
        setCloudProfileSynced(false);
        setCloudProfileError(null);
        if (screenRef.current === 'admin') {
          setScreen('lobby');
        }
        if (
          isTelegramMiniApp() &&
          !manualTelegramSignOutRef.current &&
          !telegramAutoAuthStartedRef.current
        ) {
          telegramAutoAuthStartedRef.current = true;
          void authenticateInTelegramMiniApp();
          return;
        }
        setAuthLoading(false);
        setCloudProfileLoaded(true);
        return;
      }

      setAuthLoading(false);

      const tgUserOnAuth = isTelegramMiniApp() ? getTelegramUserContext() : null;
      const shouldUseStableTgId = Boolean(user.isAnonymous && tgUserOnAuth);

      // Immediately clear stale local profile cache (e.g. previous account's name/stats)
      // when auth.currentUser.uid changes or doesn't match the cached profile.
      if (
        (prevUid !== null && uidChanged) ||
        shouldDiscardCachedProfileForAuthUid(
          profileRef.current,
          user.uid,
          shouldUseStableTgId
        )
      ) {
        resetLocalProfileStateForAuth(user);
      }

      void checkUserIsAdmin(user)
        .then((flag) => {
          if (active && auth.currentUser?.uid === user.uid) setIsAdmin(flag);
        })
        .catch(() => {
          if (active && auth.currentUser?.uid === user.uid) setIsAdmin(false);
        });

      // If explicit sign-in/register call is running, it handles cloud profile fetch/creation
      if (isSigningInRef.current) {
        return;
      }

      setCloudProfileLoaded(false);
      setCloudProfileSynced(false);
      setCloudProfileError(null);
      const profileSyncPromise = shouldUseStableTgId && tgUserOnAuth
        ? linkTelegramCloudSession({
            profileId: getTelegramActorId(tgUserOnAuth.id),
            authUid: user.uid,
            tgUser: tgUserOnAuth,
            fallbackProfile: profileRef.current,
            email: user.email,
          })
        : waitForAuthReadyWithToken(user)
            .then(() => fetchCloudUserProfile(user.uid))
            .then(async (cloudProfile) => {
              if (!active || auth.currentUser?.uid !== user.uid) {
                return null;
              }
              if (cloudProfile) {
                void saveCloudUserProfile(user.uid, cloudProfile, {
                  email: user.email,
                  touchLogin: true,
                }).catch(() => {});
                return cloudProfile;
              }
              const autoProfile = shouldUseStableTgId
                ? buildDefaultProfileFromTelegramUser(user, tgUserOnAuth)
                : buildDefaultProfileFromGoogleUser(user);
              return saveCloudUserProfile(user.uid, autoProfile, {
                email: user.email,
                ...(shouldUseStableTgId ? { provider: 'telegram' } : {}),
                touchLogin: true,
                knownExists: false,
              });
            });

      void profileSyncPromise
        .then((syncedProfile) => {
          if (!active || !syncedProfile || auth.currentUser?.uid !== user.uid) {
            return;
          }
          savePlayerProfile(syncedProfile);
          if (tgUserOnAuth) saveTelegramLocalProfile(tgUserOnAuth.id, syncedProfile);
          profileRef.current = syncedProfile;
          setProfile(syncedProfile);
          syncProfileLanguage(syncedProfile.preferredLanguage);
          setCloudProfileError(null);
          setCloudProfileSynced(true);
        })
        .catch((err) => {
          if (!active || auth.currentUser?.uid !== user.uid) return;
          setCloudProfileSynced(false);
          setCloudProfileError(
            isPermissionDeniedError(err) ? 'permission-denied' : 'sync-error'
          );
          console.error('Failed to sync user profile:', err);
        })
        .finally(() => {
          if (active && auth.currentUser?.uid === user.uid) {
            setCloudProfileLoaded(true);
          }
        });
    });
    return () => {
      active = false;
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, [authenticateInTelegramMiniApp, resetLocalProfileStateForAuth, syncProfileLanguage]);

  // Keep user profile rating and match statistics synchronized in real time via onSnapshot.
  useEffect(() => {
    if (!firebaseEnabled || !authUser || authLoading || !cloudProfileLoaded || !currentActorId) {
      return;
    }
    let active = true;
    const targetId = currentActorId;
    const unsub = subscribeToCloudUserProfile(
      targetId,
      (cloudProfile) => {
        if (!active || !cloudProfile) return;
        const prev = profileRef.current;
        const merged: PlayerProfile = {
          ...prev,
          ...cloudProfile,
          id: targetId,
        };
        profileRef.current = merged;
        savePlayerProfile(merged);
        const tgUser = getTelegramUserContext();
        if (tgUser && isTelegramActorId(targetId)) {
          saveTelegramLocalProfile(tgUser.id, merged);
        }
        setProfile(merged);
        setCloudProfileError(null);
        setCloudProfileSynced(true);
      },
      (err) => {
        if (!active) return;
        setCloudProfileError(
          isPermissionDeniedError(err) ? 'permission-denied' : 'sync-error'
        );
      }
    );
    return () => {
      active = false;
      unsub();
    };
  }, [firebaseEnabled, authUser, authLoading, cloudProfileLoaded, currentActorId]);

  // Also refresh cloud profile whenever the user opens the Account page or Profile modal.
  useEffect(() => {
    if (
      !firebaseEnabled ||
      !authUser ||
      authLoading ||
      !currentActorId ||
      (screen !== 'account' && !playerProfileModalOpen)
    ) {
      return;
    }
    let active = true;
    const targetId = currentActorId;
    void fetchCloudUserProfile(targetId)
      .then((freshProfile) => {
        if (!active || !freshProfile) return;
        profileRef.current = freshProfile;
        savePlayerProfile(freshProfile);
        const tgUser = getTelegramUserContext();
        if (tgUser && isTelegramActorId(targetId)) {
          saveTelegramLocalProfile(tgUser.id, freshProfile);
        }
        setProfile(freshProfile);
        setCloudProfileError(null);
        setCloudProfileSynced(true);
      })
      .catch((err) => {
        if (!active) return;
        console.error('[profileRefresh] Failed to fetch profile on open:', {
          path: `users/${targetId}`,
          uid: targetId,
          authUid: auth.currentUser?.uid ?? null,
          code: isPermissionDeniedError(err) ? 'permission-denied' : 'sync-error',
          message: err instanceof Error ? err.message : String(err),
        });
        setCloudProfileError(
          isPermissionDeniedError(err) ? 'permission-denied' : 'sync-error'
        );
      });
    return () => {
      active = false;
    };
  }, [firebaseEnabled, authUser, authLoading, currentActorId, screen, playerProfileModalOpen]);

  // Subscribe to global platform economy config (rake %, initial bonus, faucet)
  useEffect(() => {
    if (authLoading) return;
    return subscribeToEconomyConfig(lobbyTransport === 'firebase', (cfg) => {
      setEconomyConfig(cfg);
    });
  }, [authLoading, lobbyTransport]);

  // Subscribe to global board design theme profiles (config/boardTheme) once auth is ready
  useEffect(() => {
    if (authLoading) return;
    return subscribeToBoardThemeProfiles(lobbyTransport === 'firebase', (nextProfiles) => {
      setBoardThemeProfiles(nextProfiles);
    });
  }, [authLoading, lobbyTransport]);

  // Initialize & subscribe to player's coin wallet and ledger
  useEffect(() => {
    if (authLoading) return;
    if (lobbyTransport === 'firebase' && (!cloudProfileLoaded || !cloudProfileSynced)) return;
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
        if (!active) return;
        setWallet(nextWallet);
        setProfile((prev) =>
          prev.coinsBalance === nextWallet.balance
            ? prev
            : { ...prev, coinsBalance: nextWallet.balance }
        );
        if (
          lobbyTransport === 'firebase' &&
          typeof profileRef.current.coinsBalance === 'number' &&
          Math.floor(profileRef.current.coinsBalance) !== Math.floor(nextWallet.balance)
        ) {
          void syncUserCoinsBalanceFromWallet(currentActorId, nextWallet.balance);
        }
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
  }, [authLoading, cloudProfileLoaded, cloudProfileSynced, currentActorId, economyConfig, lobbyTransport]);

  // Subscribe to dynamic shop catalog (shop_items collection + built-in defaults)
  useEffect(() => {
    if (lobbyTransport === 'firebase' && authLoading) return;
    if (lobbyTransport === 'firebase' && !authUser) {
      setShopCatalog(loadMergedShopCatalog());
      return;
    }
    const unsub = subscribeToShopCatalog(
      lobbyTransport,
      (mergedAll, cloudCount) => {
        setShopCatalog(mergedAll);
        setShopCloudDocsCount(cloudCount);
        setShopCloudError(null);
      },
      (info) => {
        setShopCloudError(info.message);
      }
    );
    return () => unsub();
  }, [authLoading, authUser, lobbyTransport]);

  // Load owned & equipped skins when player identity changes
  useEffect(() => {
    lastCloudEquippedRef.current = {
      actorId: currentActorId,
      board: null,
      checkers: null,
      dice: null,
    };
    pendingLocalEquippedRef.current = {};
    setOwnedSkinIds(loadLocalOwnedSkinIds(currentActorId));
    setEquippedSkins(loadLocalEquippedSkins(currentActorId));
    setSkinShopRulesUnavailable(false);
    if (authLoading) return;
    if (lobbyTransport === 'firebase' && (!cloudProfileLoaded || !cloudProfileSynced)) return;
    let active = true;
    void fetchOwnedSkinIds(lobbyTransport, currentActorId, {
      catalog: shopCatalog,
      onPermissionDenied: () => {
        if (active) setSkinShopRulesUnavailable(true);
      },
      onSuccess: () => {
        if (active) setSkinShopRulesUnavailable(false);
      },
    }).then((ids) => {
      if (active) setOwnedSkinIds(ids);
    });
    return () => {
      active = false;
    };
  }, [authLoading, cloudProfileLoaded, cloudProfileSynced, currentActorId, lobbyTransport]);

  // Sync equipped skin IDs only when cloud values actually change (prevents stale snapshots from clobbering local equips)
  useEffect(() => {
    const prevCloud = lastCloudEquippedRef.current;
    if (prevCloud.actorId !== currentActorId) {
      lastCloudEquippedRef.current = {
        actorId: currentActorId,
        board: null,
        checkers: null,
        dice: null,
      };
    }

    const cloudBoard = profile.equippedBoardSkinId ?? null;
    const cloudCheckers = profile.equippedCheckerSkinId ?? null;
    const cloudDice = profile.equippedDiceSkinId ?? null;

    const updates: Partial<EquippedSkinsState> = {};

    const syncField = (
      category: SkinCategory,
      nextVal: string | null,
      prevVal: string | null
    ) => {
      if (!nextVal || nextVal === prevVal) return;
      const pending = pendingLocalEquippedRef.current[category];
      if (pending && pending !== nextVal) {
        return;
      }
      if (pending && pending === nextVal) {
        delete pendingLocalEquippedRef.current[category];
      }
      updates[category] = nextVal;
    };

    syncField('board', cloudBoard, lastCloudEquippedRef.current.board);
    syncField('checkers', cloudCheckers, lastCloudEquippedRef.current.checkers);
    syncField('dice', cloudDice, lastCloudEquippedRef.current.dice);

    lastCloudEquippedRef.current = {
      actorId: currentActorId,
      board: cloudBoard,
      checkers: cloudCheckers,
      dice: cloudDice,
    };

    if (Object.keys(updates).length > 0) {
      setEquippedSkins((prev) => ({
        board: updates.board ?? prev.board,
        checkers: updates.checkers ?? prev.checkers,
        dice: updates.dice ?? prev.dice,
      }));
    }
  }, [
    currentActorId,
    profile.equippedBoardSkinId,
    profile.equippedCheckerSkinId,
    profile.equippedDiceSkinId,
  ]);

  // Diagnostic summary for active equipped skins & image sources (never logs raw base64)
  useEffect(() => {
    const key = [
      currentActorId,
      activeSkinAssets.boardId,
      activeSkinAssets.boardImageSource,
      activeSkinAssets.boardSkippedReason ?? '',
      activeSkinAssets.checkersId,
      activeSkinAssets.checkerImageSource,
      activeSkinAssets.checkersSkippedReason ?? '',
      activeSkinAssets.diceId,
      activeSkinAssets.diceImageSource,
      activeSkinAssets.diceSkippedReason ?? '',
      ownedSkinIds.length,
      shopCatalog.length,
    ].join('|');
    if (lastLoggedSkinKeyRef.current === key) return;
    lastLoggedSkinKeyRef.current = key;
    preloadSkinAssets(activeSkinAssets);
    console.info('[skins:active]', {
      actorId: currentActorId,
      equipped: equippedSkins,
      ownedCount: ownedSkinIds.length,
      catalogCount: shopCatalog.length,
      assets: {
        board: {
          id: activeSkinAssets.boardId,
          source: activeSkinAssets.boardImageSource,
          ...(activeSkinAssets.boardSkippedReason
            ? { skipped: activeSkinAssets.boardSkippedReason }
            : {}),
        },
        checkers: {
          id: activeSkinAssets.checkersId,
          source: activeSkinAssets.checkerImageSource,
          ...(activeSkinAssets.checkersSkippedReason
            ? { skipped: activeSkinAssets.checkersSkippedReason }
            : {}),
        },
        dice: {
          id: activeSkinAssets.diceId,
          source: activeSkinAssets.diceImageSource,
          ...(activeSkinAssets.diceSkippedReason
            ? { skipped: activeSkinAssets.diceSkippedReason }
            : {}),
        },
      },
    });
  }, [activeSkinAssets, currentActorId, equippedSkins, ownedSkinIds.length, shopCatalog.length]);

  // Subscribe to open lobby tables when viewing the lobby screen
  useEffect(() => {
    if (screen !== 'lobby') return;
    setLobbyLoading(true);
    setNowMs(Date.now());
    const unsub = subscribeToOpenTables(
      lobbyTransport,
      (tables) => {
        const syncedAt = Date.now();
        setLobbyTables(tables);
        setNowMs(syncedAt);
        setLobbyLastSyncMs(syncedAt);
        setLobbyLastSource('snapshot');
        setLobbyQueryError(null);
        setLobbyLoading(false);
        setInitialLobbySettled(true);
        console.info('[lobby rooms snapshot]', {
          transport: lobbyTransport,
          actor: currentActorId,
          rawCount: tables.length,
          tables: tables.map((row) =>
            inspectLobbyTableVisibility(row, 'all', syncedAt)
          ),
        });
        setOnlineError((prev) =>
          prev &&
          (prev.startsWith('Нет доступа к облачному лобби') ||
            prev.startsWith('Не удалось загрузить список открытых столов'))
            ? null
            : prev
        );
      },
      (err) => {
        const details = extractFirestoreFailureDetails(err);
        console.error('[lobby rooms snapshot error]', details);
        setLobbyQueryError(details);
        setLobbyLastSource('snapshot');
        setLobbyLastSyncMs(Date.now());
        setLobbyLoading(false);
        setInitialLobbySettled(true);
        const codeSuffix = details.code ? ` [${details.code}]` : '';
        setOnlineError(
          details.code === 'permission-denied' ||
            details.message.includes('permission') ||
            details.message.includes('PERMISSION_DENIED')
            ? `Нет доступа к облачному лобби${codeSuffix}: ${details.message}`
            : `Не удалось загрузить список открытых столов${codeSuffix}: ${details.message}`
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
  }, [screen, lobbyTransport, currentActorId]);

  // Auto-close stale/expired waiting tables whose creator went offline
  useEffect(() => {
    if (screen !== 'lobby' || lobbyTables.length === 0) return;
    const OTHER_HOST_CLEANUP_GRACE_MS = 30_000;
    for (const table of lobbyTables) {
      const normalizedCode = normalizeRoomCode(table.roomCode);
      if (
        (activeOnlineCodeRef.current &&
          normalizeRoomCode(activeOnlineCodeRef.current) === normalizedCode) ||
        (joiningOrJoinedRoomCodeRef.current &&
          normalizeRoomCode(joiningOrJoinedRoomCodeRef.current) === normalizedCode) ||
        (roomRef.current.roomCode &&
          normalizeRoomCode(roomRef.current.roomCode) === normalizedCode)
      ) {
        continue;
      }
      const checkNowMs =
        table.hostUid === currentActorId
          ? nowMs
          : nowMs - OTHER_HOST_CLEANUP_GRACE_MS;
      if (
        table.status === 'waiting' &&
        hasOpenGuestSlot(table) &&
        (!isRoomHostOnline(table, checkNowMs) || isRoomExpired(table, checkNowMs)) &&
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
  }, [currentActorId, lobbyTables, lobbyTransport, nowMs, screen]);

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

    sendHeartbeat();
    const intervalId = window.setInterval(sendHeartbeat, 12_000);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };

    const onPageLeave = (event?: Event) => {
      if (
        event &&
        event.type === 'pagehide' &&
        (event as PageTransitionEvent).persisted
      ) {
        return;
      }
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

  // Keep active online matches alive with a lightweight TTL heartbeat
  useEffect(() => {
    const isActiveOnlineMatch =
      screen === 'playing' &&
      room.opponent === 'online' &&
      (room.status === 'playing' || room.status === 'round_over') &&
      Boolean(room.roomCode) &&
      Boolean(room.guestUid);

    if (!isActiveOnlineMatch || !room.roomCode) return;

    const code = room.roomCode;
    const roomSnapshot = {
      hostUid: room.hostUid,
      guestUid: room.guestUid,
      status: room.status,
    };
    const sendActiveHeartbeat = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      if (document.visibilityState !== 'visible') {
        return;
      }
      void pushActiveTableHeartbeat(
        transportRef.current,
        code,
        roomSnapshot,
        room.localSide ?? 'white'
      ).catch(() => {});
    };

    const intervalId = window.setInterval(sendActiveHeartbeat, 45_000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [room.guestUid, room.hostUid, room.localSide, room.opponent, room.roomCode, room.status, screen]);

  const updateLocalActiveMatchId = useCallback(
    (nextRoomCode: string | null) => {
      const current = profileRef.current;
      if ((current.activeMatchId ?? null) === nextRoomCode) return;
      const nextProfile: PlayerProfile = {
        ...current,
        activeMatchId: nextRoomCode,
      };
      profileRef.current = nextProfile;
      savePlayerProfile(nextProfile);
      const tgUser = getTelegramUserContext();
      if (tgUser) saveTelegramLocalProfile(tgUser.id, nextProfile);
      setProfile(nextProfile);
    },
    []
  );

  const persistActiveMatchId = useCallback(
    (targetRoomCode: string | null) => {
      updateLocalActiveMatchId(targetRoomCode);
      if (lobbyTransport === 'firebase' && authUser && currentActorId) {
        void setCloudUserActiveMatchId(currentActorId, targetRoomCode);
      }
    },
    [authUser, currentActorId, lobbyTransport, updateLocalActiveMatchId]
  );

  // Sync activeMatchId on profile for real online matches (never for bot/local matches).
  useEffect(() => {
    if (screen !== 'playing' || room.opponent !== 'online' || !room.roomCode) {
      return;
    }
    const isActiveOnline =
      (room.status === 'playing' || room.status === 'round_over') &&
      Boolean(room.guestUid);
    if (isActiveOnline) {
      if (profileRef.current.activeMatchId !== room.roomCode) {
        persistActiveMatchId(room.roomCode);
      }
      return;
    }
    if (
      (room.status === 'abandoned' || room.status === 'cancelled') &&
      profileRef.current.activeMatchId === room.roomCode
    ) {
      persistActiveMatchId(null);
    }
  }, [
    persistActiveMatchId,
    room.guestUid,
    room.opponent,
    room.roomCode,
    room.status,
    screen,
  ]);

  // Presence tracking during an active online match: mark disconnectedAt on tab close/offline
  // WITHOUT forfeiting immediately, and clear disconnectedAt when the player returns.
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.opponent !== 'online' ||
      !room.roomCode ||
      !room.guestUid ||
      (room.status !== 'playing' && room.status !== 'round_over')
    ) {
      return;
    }
    const code = room.roomCode;
    const localSide: Player = room.localSide ?? 'white';
    const roomSnapshot = {
      hostUid: room.hostUid,
      guestUid: room.guestUid,
      status: room.status,
    };

    if (room.disconnectedAt?.[localSide]) {
      void clearPlayerDisconnected(
        transportRef.current,
        code,
        localSide,
        roomSnapshot
      );
    }

    const markOffline = () => {
      void markPlayerDisconnected(
        transportRef.current,
        code,
        localSide,
        Date.now(),
        roomSnapshot
      );
    };

    const markOnline = () => {
      if (document.visibilityState === 'visible') {
        void clearPlayerDisconnected(
          transportRef.current,
          code,
          localSide,
          roomSnapshot
        );
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        markOffline();
      } else if (document.visibilityState === 'visible') {
        markOnline();
      }
    };

    window.addEventListener('pagehide', markOffline);
    window.addEventListener('beforeunload', markOffline);
    window.addEventListener('offline', markOffline);
    window.addEventListener('online', markOnline);
    window.addEventListener('focus', markOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('pagehide', markOffline);
      window.removeEventListener('beforeunload', markOffline);
      window.removeEventListener('offline', markOffline);
      window.removeEventListener('online', markOnline);
      window.removeEventListener('focus', markOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    room.disconnectedAt,
    room.guestUid,
    room.hostUid,
    room.localSide,
    room.opponent,
    room.roomCode,
    room.status,
    screen,
  ]);

  // Check once per session/account if the player has an unfinished online match to reconnect to.
  useEffect(() => {
    if (
      authLoading ||
      (authUser ? !cloudProfileLoaded : !guestEntered) ||
      !currentActorId
    ) {
      return;
    }
    if (
      screen === 'playing' &&
      roomRef.current.opponent === 'online' &&
      (roomRef.current.status === 'playing' ||
        roomRef.current.status === 'round_over')
    ) {
      return;
    }
    const checkKey = `${currentActorId}:${lobbyTransport}`;
    if (reconnectCheckedForRef.current === checkKey) {
      return;
    }
    reconnectCheckedForRef.current = checkKey;

    let cancelled = false;
    const cleanupExpiredOrDead = async (candidate: ReconnectCleanupCandidate) => {
      const targetCode = candidate.room.roomCode;
      const snapshot = {
        hostUid: candidate.room.hostUid,
        guestUid: candidate.room.guestUid,
        status: candidate.room.status,
      };
      try {
        if (candidate.kind === 'expired_timeout' && candidate.losingSide) {
          const settled = await claimTimeoutVictory(
            lobbyTransport,
            targetCode,
            candidate.losingSide
          );
          if (settled && settled.status === 'match_over') {
            if (lobbyTransport === 'firebase' && authUser) {
              const res = await recordOnlineMatchOutcomeInFirestore(
                currentActorId,
                targetCode
              );
              if (res && !cancelled) {
                const prevProfile = profileRef.current;
                const nextProfile: PlayerProfile = {
                  ...prevProfile,
                  rating: res.rating,
                  gamesPlayed: res.gamesPlayed,
                  wins: res.wins,
                  losses: res.losses,
                  currentWinStreak: res.currentWinStreak,
                  bestWinStreak: res.bestWinStreak,
                  stats: res.stats,
                  modeStats: res.modeStats,
                  lastRatedRoomCode: targetCode,
                  lastRatedMatchKey: res.matchKey,
                  activeMatchId: null,
                };
                profileRef.current = nextProfile;
                savePlayerProfile(nextProfile);
                const tgUser = getTelegramUserContext();
                if (tgUser) saveTelegramLocalProfile(tgUser.id, nextProfile);
                setProfile(nextProfile);
                setCloudProfileSynced(true);
              }
            }
            return;
          }
        }
        await abandonTable(lobbyTransport, targetCode, snapshot);
      } catch (err) {
        console.warn('[reconnect] Failed to auto-close expired/dead room:', {
          roomCode: targetCode,
          kind: candidate.kind,
          reason: candidate.reason,
          error: err instanceof Error ? err.message : String(err),
        });
        if (
          candidate.kind === 'expired_timeout' &&
          (candidate.room.stake ?? 0) === 0
        ) {
          await abandonTable(lobbyTransport, targetCode, snapshot).catch(() => {});
        }
      }
    };

    void findActiveTableForUser(
      lobbyTransport,
      currentActorId,
      profileRef.current.activeMatchId
    )
      .then((res) => {
        if (cancelled) return;
        for (const candidate of res.cleanupCandidates) {
          void cleanupExpiredOrDead(candidate);
        }
        if (res.staleActiveMatchId || (!res.room && res.cleanupCandidates.length > 0)) {
          persistActiveMatchId(null);
        }
        if (!res.room) return;
        // If user opened the matching invite link (?room=NRD-XXXX), let invite auto-join reconnect directly.
        if (
          initialRoomParam &&
          normalizeRoomCode(initialRoomParam) ===
            normalizeRoomCode(res.room.roomCode)
        ) {
          return;
        }
        setReconnectError(null);
        setReconnectCandidate(res.room);
      })
      .catch((err) => {
        console.warn('[reconnect] Failed to check active match:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [
    authLoading,
    authUser,
    cloudProfileLoaded,
    currentActorId,
    guestEntered,
    initialRoomParam,
    lobbyTransport,
    persistActiveMatchId,
    screen,
  ]);

  const attachOnlineRoom = useCallback(
    (
      code: string,
      actorId: string,
      transport: LobbyTransportKind,
      options?: { protectJoined?: boolean }
    ) => {
      const normalizedCode = normalizeRoomCode(code);
      const subscriptionKey = `${normalizedCode}|${actorId}|${transport}`;

      // Keep existing onSnapshot alive across UI/timer/reaction updates
      if (
        onlineUnsubRef.current &&
        activeOnlineKeyRef.current === subscriptionKey
      ) {
        if (options?.protectJoined) {
          joiningOrJoinedRoomCodeRef.current = normalizedCode;
        }
        return;
      }

      detachOnlineRoom();
      activeOnlineCodeRef.current = code;
      activeOnlineKeyRef.current = subscriptionKey;
      if (options?.protectJoined) {
        joiningOrJoinedRoomCodeRef.current = normalizedCode;
      }
      lastOpeningRollKeyRef.current = null;
      lastDiceRollKeyRef.current = null;

      onlineUnsubRef.current = subscribeToTable(
        transport,
        code,
        (docData, meta) => {
          const prevRoom = roomRef.current;
          const isProtectedJoin =
            joiningOrJoinedRoomCodeRef.current === normalizedCode;

          const ignored = shouldIgnoreStaleRoomSnapshot({
            docData,
            prevRoom,
            roomCode: code,
            actorId,
            meta,
            protectJoinedRoom: isProtectedJoin,
          });

          console.debug('[roomSnapshot]', {
            roomId: docData?.roomId ?? null,
            roomCode: normalizedCode,
            stateVersion: docData?.stateVersion ?? 0,
            moveSeq: docData?.moveSeq ?? 0,
            turnPlayerId: docData?.boardState?.currentPlayer ?? null,
            status: docData?.status ?? 'missing',
            fromCache: meta?.fromCache === true,
            hasPendingWrites: meta?.hasPendingWrites === true,
            ignored,
          });

          if (ignored) {
            return;
          }

          if (!docData) {
            detachOnlineRoom();
            if (
              screenRef.current === 'playing' &&
              roomRef.current.opponent === 'online'
            ) {
              if (roomRef.current.status === 'lobby') {
                screenRef.current = 'lobby';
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

          if (
            meta?.fromCache !== true &&
            docData.status !== 'waiting' &&
            (docData.guestUid === actorId || docData.hostUid === actorId) &&
            joiningOrJoinedRoomCodeRef.current === normalizedCode
          ) {
            joiningOrJoinedRoomCodeRef.current = null;
          }

          const nextRoom = firestoreDocToRoomState(docData, actorId);

          if (docData.status === 'waiting') {
            if (
              docData.hostUid !== actorId &&
              hasOpenGuestSlot(docData) &&
              meta?.fromCache !== true &&
              joiningOrJoinedRoomCodeRef.current !== normalizedCode
            ) {
              detachOnlineRoom();
              setMatchRatingFeedback(null);
              screenRef.current = 'lobby';
              setScreen('lobby');
              return;
            }
            if (prevRoom.status === 'match_over') {
              recordedMatchIdRef.current = null;
              timeoutClaimedKeyRef.current = null;
              setMatchRatingFeedback(null);
              setSurrenderSyncError(null);
              pendingSurrenderRoomRef.current = null;
              resetDiceRollVisualsRef.current();
            }
            pendingMoveRef.current = null;
            setPendingMove(null);
            roomRef.current = nextRoom;
            setRoom(nextRoom);
            if (screenRef.current !== 'playing') {
              screenRef.current = 'playing';
              setScreen('playing');
            }
            return;
          }

          const pending = pendingMoveRef.current;
          const matchesPendingRoom = Boolean(
            pending && pending.roomCode === (nextRoom.roomCode ?? '')
          );
          const incomingVersion = nextRoom.stateVersion ?? 0;
          const prevVersion = prevRoom.stateVersion ?? 0;

          const shouldClearPending = Boolean(
            matchesPendingRoom &&
              pending &&
              (incomingVersion >= pending.expectedStateVersion ||
                nextRoom.status !== 'playing' ||
                nextRoom.roundNumber !== prevRoom.roundNumber ||
                nextRoom.boardState.currentPlayer !==
                  pending.boardState.currentPlayer ||
                (meta?.fromCache !== true && incomingVersion > prevVersion))
          );

          const effectivePrevBoard =
            matchesPendingRoom && pending
              ? pending.boardState
              : prevRoom.boardState;

          const adminRollChanged = Boolean(
            nextRoom.adminDiceRoll &&
              nextRoom.adminDiceRoll.rollId !== prevRoom.adminDiceRoll?.rollId
          );

          let triggeredAnimationInThisSnapshot = false;

          if (
            screenRef.current === 'playing' &&
            prevRoom.roomCode === nextRoom.roomCode
          ) {
            if (
              prevRoom.status === 'match_over' &&
              nextRoom.status === 'playing'
            ) {
              recordedMatchIdRef.current = null;
              timeoutClaimedKeyRef.current = null;
              setMatchRatingFeedback(null);
              setSurrenderSyncError(null);
              pendingSurrenderRoomRef.current = null;
            }
            if (
              (nextRoom.status === 'round_over' ||
                nextRoom.status === 'match_over') &&
              prevRoom.status === 'playing'
            ) {
              playVictorySound(mutedRef.current);
            } else if (nextRoom.status === 'playing') {
              const decision = classifyOnlineDiceTransition({
                roomCode: nextRoom.roomCode ?? code,
                roundNumber: nextRoom.roundNumber,
                prevBoard: effectivePrevBoard,
                nextBoard: nextRoom.boardState,
                adminRollChanged,
                adminRollId: nextRoom.adminDiceRoll?.rollId ?? null,
                lastHandledOpeningRollKey: lastOpeningRollKeyRef.current,
                lastHandledDiceRollKey: lastDiceRollKeyRef.current,
              });

              lastOpeningRollKeyRef.current = decision.nextOpeningRollKey;
              lastDiceRollKeyRef.current = decision.nextDiceRollKey;

              if (decision.kind === 'opening_die') {
                triggeredAnimationInThisSnapshot = true;
                startOpeningDiceAnimationRef.current(
                  decision.animateOpeningSides,
                  decision.playDiceSound
                );
              } else if (decision.animateNormalDice) {
                triggeredAnimationInThisSnapshot = true;
                if (decision.kind === 'admin_roll') {
                  setSelectedSource(null);
                }
                startNormalDiceAnimationRef.current(decision.playDiceSound);
              } else if (decision.playNoMovesSound) {
                playNoMovesSound(mutedRef.current);
              }
            }
          }

          const isOpeningRollResult =
            effectivePrevBoard.turnPhase === 'opening_roll' &&
            (nextRoom.boardState.turnPhase === 'moving' ||
              Boolean(nextRoom.boardState.openingRoll?.isTie));

          const shouldResetRollVisual =
            prevRoom.roundNumber !== nextRoom.roundNumber ||
            prevRoom.status !== nextRoom.status ||
            nextRoom.status !== 'playing' ||
            effectivePrevBoard.openingRoll?.attempt !==
              nextRoom.boardState.openingRoll?.attempt ||
            (effectivePrevBoard.currentPlayer !==
              nextRoom.boardState.currentPlayer &&
              !isOpeningRollResult);

          if (
            shouldResetRollVisual ||
            effectivePrevBoard.currentPlayer !==
              nextRoom.boardState.currentPlayer ||
            effectivePrevBoard.openingRoll?.isTie !==
              nextRoom.boardState.openingRoll?.isTie
          ) {
            setSelectedSource(null);
          }

          if (shouldResetRollVisual && !triggeredAnimationInThisSnapshot) {
            resetDiceRollVisualsRef.current();
          }

          if (shouldClearPending) {
            pendingMoveRef.current = null;
            setPendingMove(null);
          }

          roomRef.current = nextRoom;
          setRoom(nextRoom);
          if (screenRef.current !== 'playing') {
            screenRef.current = 'playing';
            setNowMs(Date.now());
            setScreen('playing');
          }
        },
        (err) => {
          const details = extractFirestoreFailureDetails(err);
          console.error('[active room subscription error]', details);
          const codeSuffix = details.code ? ` [${details.code}]` : '';
          setOnlineError(
            details.code === 'permission-denied' ||
              details.message.includes('permission') ||
              details.message.includes('PERMISSION_DENIED')
              ? `Нет доступа к комнате${codeSuffix}: ${details.message}`
              : `Ошибка синхронизации онлайн-комнаты${codeSuffix}: ${details.message}`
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

  // Keep ticking clock while opponent is disconnected or surrender rematch offer is pending.
  useEffect(() => {
    if (screen !== 'playing' || room.opponent !== 'online') return;
    const localSide: Player = room.localSide ?? 'white';
    const oppSide: Player = localSide === 'white' ? 'black' : 'white';
    const waitingDisconnect =
      (room.status === 'playing' || room.status === 'round_over') &&
      Boolean(room.disconnectedAt?.[oppSide]);
    const waitingRematch =
      room.status === 'match_over' &&
      room.winReason === 'surrender' &&
      Boolean(room.rematchOffer?.expiresAtMs) &&
      (!room.rematchOffer?.outcome || room.rematchOffer.outcome === 'pending');
    if (!waitingDisconnect && !waitingRematch) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [
    room.disconnectedAt,
    room.localSide,
    room.opponent,
    room.rematchOffer?.expiresAtMs,
    room.rematchOffer?.outcome,
    room.status,
    room.winReason,
    screen,
  ]);

  // Claim technical timeout victory if disconnected opponent exceeds DISCONNECT_WAIT_TIMEOUT_MS.
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.opponent !== 'online' ||
      !room.roomCode ||
      !room.guestUid ||
      (room.status !== 'playing' && room.status !== 'round_over')
    ) {
      return;
    }
    const localSide: Player = room.localSide ?? 'white';
    const oppSide: Player = localSide === 'white' ? 'black' : 'white';
    const oppDisconnectedAt = room.disconnectedAt?.[oppSide] ?? null;
    if (!oppDisconnectedAt) return;
    if (nowMs - oppDisconnectedAt < DISCONNECT_WAIT_TIMEOUT_MS) return;

    const claimKey = `${room.roomCode}:disconnect_timeout:${oppSide}:${oppDisconnectedAt}`;
    if (timeoutClaimedKeyRef.current === claimKey) return;
    timeoutClaimedKeyRef.current = claimKey;

    void claimTimeoutVictory(lobbyTransport, room.roomCode, oppSide)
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
        }, 2000);
      });
  }, [
    currentActorId,
    lobbyTransport,
    nowMs,
    room.disconnectedAt,
    room.guestUid,
    room.localSide,
    room.opponent,
    room.roomCode,
    room.status,
    screen,
  ]);

  const finishMatchAndReopenOrRedirect = useCallback(
    async (
      finishedRoom: RoomState,
      guestNotice: string,
      options?: { stayWaiting?: boolean }
    ) => {
      const code = finishedRoom.roomCode;
      const isHost = Boolean(
        finishedRoom.hostUid && finishedRoom.hostUid === currentActorId
      );
      const stake = finishedRoom.stake ?? 0;
      const stayWaiting = options?.stayWaiting ?? false;

      persistActiveMatchId(null);
      if (
        typeof window !== 'undefined' &&
        window.location.search.includes('room=')
      ) {
        window.history.replaceState(null, '', window.location.pathname);
      }

      if (!stayWaiting || !isHost || !code) {
        if (code && stake === 0) {
          void closeOrDeleteFinishedFreeTable(transportRef.current, code, {
            hostUid: finishedRoom.hostUid,
            guestUid: finishedRoom.guestUid,
            status: finishedRoom.status,
          }).catch(() => {});
        }
        detachOnlineRoom();
        setMatchRatingFeedback(null);
        setOnlineError(guestNotice);
        setScreen('lobby');
        return;
      }

      clearScheduledTimers();
      aiRunningTurnRef.current = null;
      lastOpeningRollKeyRef.current = null;
      lastDiceRollKeyRef.current = null;
      resetDiceRollVisuals();
      setSelectedSource(null);
      setMatchRatingFeedback(null);
      recordedMatchIdRef.current = null;
      timeoutClaimedKeyRef.current = null;

      try {
        if (stake === 0) {
          const reopened = await reopenFreeTableToWaiting(
            transportRef.current,
            code,
            Date.now()
          );
          if (reopened) {
            const waitingRoom = firestoreDocToRoomState(reopened, currentActorId);
            roomRef.current = waitingRoom;
            setRoom(waitingRoom);
            setOnlineError(null);
            setScreen('playing');
            return;
          }
        } else {
          const created = await createLobbyTable({
            transport: lobbyTransport,
            mode: finishedRoom.mode,
            targetScore: finishedRoom.targetScore,
            scoringMode: finishedRoom.scoringMode,
            colorChoice: finishedRoom.colorChoice ?? 'auto',
            stake,
            rakePercent: finishedRoom.rakePercent,
            profile: profileRef.current,
            hostUid: currentActorId,
          });
          const waitingRoom = firestoreDocToRoomState(created, currentActorId);
          roomRef.current = waitingRoom;
          setRoom(waitingRoom);
          setOnlineError(null);
          setScreen('playing');
          attachOnlineRoom(created.roomCode, currentActorId, lobbyTransport);
          return;
        }
      } catch (err) {
        detachOnlineRoom();
        setOnlineError(
          err instanceof Error
            ? err.message
            : 'Не удалось заново открыть стол. Возвращаемся в лобби.'
        );
        setScreen('lobby');
        return;
      }

      detachOnlineRoom();
      setScreen('lobby');
    },
    [
      attachOnlineRoom,
      clearScheduledTimers,
      currentActorId,
      detachOnlineRoom,
      lobbyTransport,
      persistActiveMatchId,
      resetDiceRollVisuals,
    ]
  );

  // When a match finishes by timeout (disconnect grace period or turn timer),
  // close unused free rooms, clear activeMatchId, and return cleanly to lobby
  // so no zombie waiting table is created automatically.
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.opponent !== 'online' ||
      room.status !== 'match_over' ||
      room.winReason !== 'timeout' ||
      !room.roomCode
    ) {
      return;
    }
    const key = `${room.roomCode}:${room.seriesNumber ?? 1}:timeout`;
    if (timeoutRedirectedKeyRef.current === key) return;
    if (matchRatingFeedback?.status === 'saving') return;
    if ((room.stake ?? 0) > 0 && !room.payoutSettled) {
      const safetyTimer = window.setTimeout(() => {
        if (timeoutRedirectedKeyRef.current === key) return;
        timeoutRedirectedKeyRef.current = key;
        void finishMatchAndReopenOrRedirect(
          roomRef.current,
          'Матч завершён по истечении таймера. Вы возвращены в лобби.',
          { stayWaiting: false }
        );
      }, 3500);
      return () => window.clearTimeout(safetyTimer);
    }

    const timer = window.setTimeout(() => {
      if (timeoutRedirectedKeyRef.current === key) return;
      timeoutRedirectedKeyRef.current = key;
      void finishMatchAndReopenOrRedirect(
        roomRef.current,
        'Матч завершён по истечении таймера. Вы возвращены в лобби.',
        { stayWaiting: false }
      );
    }, 900);
    return () => window.clearTimeout(timer);
  }, [
    finishMatchAndReopenOrRedirect,
    matchRatingFeedback?.status,
    room.opponent,
    room.payoutSettled,
    room.roomCode,
    room.seriesNumber,
    room.stake,
    room.status,
    room.winReason,
    screen,
  ]);

  // Monitor post-surrender "Хотите сыграть ещё?" timer and outcome.
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.opponent !== 'online' ||
      room.status !== 'match_over' ||
      room.winReason !== 'surrender' ||
      !room.roomCode
    ) {
      return;
    }
    const code = room.roomCode;
    const offer = room.rematchOffer;
    const outcome = offer?.outcome ?? 'pending';
    const expiresAtMs = offer?.expiresAtMs ?? null;
    const matchKey = `${code}:${room.seriesNumber ?? 1}:surrender`;

    if (
      outcome === 'pending' &&
      expiresAtMs &&
      nowMs >= expiresAtMs &&
      rematchTimedOutKeyRef.current !== matchKey
    ) {
      rematchTimedOutKeyRef.current = matchKey;
      void markTableRematchTimeout(lobbyTransport, code, nowMs);
      return;
    }

    if (outcome === 'declined' || outcome === 'timeout') {
      if (rematchFinalizedKeyRef.current === matchKey) return;
      if (matchRatingFeedback?.status === 'saving') return;
      rematchFinalizedKeyRef.current = matchKey;
      void finishMatchAndReopenOrRedirect(
        roomRef.current,
        outcome === 'declined'
          ? 'Реванш отклонён. Вы возвращены в лобби.'
          : 'Время ожидания ответа истекло. Вы возвращены в лобби.',
        { stayWaiting: false }
      );
      return;
    }

    // Paid match rematch: host creates a brand-new room with same rules/stake; guest auto-joins it.
    if (outcome === 'accepted' && (room.stake ?? 0) > 0) {
      const isHost = Boolean(room.hostUid && room.hostUid === currentActorId);
      const nextCode = offer?.nextRoomCode ?? null;
      if (isHost && !nextCode) {
        if (paidRematchCreatingKeyRef.current === matchKey) return;
        if (matchRatingFeedback?.status === 'saving') return;
        paidRematchCreatingKeyRef.current = matchKey;
        void (async () => {
          try {
            const created = await createLobbyTable({
              transport: lobbyTransport,
              mode: roomRef.current.mode,
              targetScore: roomRef.current.targetScore,
              scoringMode: roomRef.current.scoringMode,
              colorChoice: roomRef.current.colorChoice ?? 'auto',
              stake: roomRef.current.stake ?? 0,
              rakePercent: roomRef.current.rakePercent,
              profile: profileRef.current,
              hostUid: currentActorId,
            });
            await setTableRematchNextRoomCode(
              lobbyTransport,
              code,
              created.roomCode
            );
            const nextRoom = firestoreDocToRoomState(created, currentActorId);
            clearScheduledTimers();
            resetDiceRollVisuals();
            setSelectedSource(null);
            setMatchRatingFeedback(null);
            recordedMatchIdRef.current = null;
            timeoutClaimedKeyRef.current = null;
            roomRef.current = nextRoom;
            setRoom(nextRoom);
            setNowMs(Date.now());
            setScreen('playing');
            attachOnlineRoom(created.roomCode, currentActorId, lobbyTransport);
          } catch (err) {
            setOnlineError(
              err instanceof Error
                ? err.message
                : 'Не удалось создать стол для реванша.'
            );
            detachOnlineRoom();
            setScreen('lobby');
          }
        })();
      } else if (!isHost && nextCode) {
        if (rematchNextRoomJoinedRef.current === nextCode) return;
        rematchNextRoomJoinedRef.current = nextCode;
        void (async () => {
          try {
            const res = await joinLobbyTable({
              transport: lobbyTransport,
              tableId: nextCode,
              profile: profileRef.current,
              guestUid: currentActorId,
            });
            const joinedCode = res.room.roomCode;
            const nextRoom = firestoreDocToRoomState(res.room, currentActorId);
            clearScheduledTimers();
            resetDiceRollVisuals();
            setSelectedSource(null);
            setMatchRatingFeedback(null);
            recordedMatchIdRef.current = null;
            timeoutClaimedKeyRef.current = null;
            joiningOrJoinedRoomCodeRef.current = normalizeRoomCode(joinedCode);
            roomRef.current = nextRoom;
            screenRef.current = 'playing';
            setRoom(nextRoom);
            setNowMs(Date.now());
            setScreen('playing');
            persistActiveMatchId(joinedCode);
            attachOnlineRoom(joinedCode, currentActorId, lobbyTransport, {
              protectJoined: true,
            });
          } catch (err) {
            setOnlineError(
              err instanceof Error
                ? err.message
                : 'Не удалось подключиться к реваншу.'
            );
            detachOnlineRoom();
            screenRef.current = 'lobby';
            setScreen('lobby');
          }
        })();
      }
    }
  }, [
    attachOnlineRoom,
    clearScheduledTimers,
    currentActorId,
    detachOnlineRoom,
    finishMatchAndReopenOrRedirect,
    lobbyTransport,
    matchRatingFeedback?.status,
    nowMs,
    persistActiveMatchId,
    resetDiceRollVisuals,
    room.hostUid,
    room.opponent,
    room.rematchOffer,
    room.roomCode,
    room.seriesNumber,
    room.stake,
    room.status,
    room.winReason,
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

  // Record completed online match stats once when match reaches match_over.
  // Bot (AI) and local matches must NOT affect the player's main rating.
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'match_over' ||
      !room.lastRoundResult ||
      room.opponent !== 'online'
    ) {
      return;
    }
    const matchKey = buildMatchRatingReceiptKey(
      room.roomCode ?? room.roomId,
      room.roundNumber,
      room.seriesNumber ?? 1
    );
    if (recordedMatchIdRef.current === matchKey) return;
    recordedMatchIdRef.current = matchKey;

    if (lobbyTransport === 'firebase' && authUser && room.roomCode) {
      const code = room.roomCode;
      const actorIdForMatch = currentActorId;
      let cancelled = false;
      setMatchRatingFeedback({ matchKey, status: 'saving' });

      const attemptRecord = (attempt: number) => {
        void recordOnlineMatchOutcomeInFirestore(actorIdForMatch, code)
          .then((res) => {
            if (cancelled) return;
            if (!res) {
              if (attempt < 5) {
                window.setTimeout(() => attemptRecord(attempt + 1), 900);
              } else {
                if (recordedMatchIdRef.current === matchKey) {
                  recordedMatchIdRef.current = null;
                }
                setMatchRatingFeedback({
                  matchKey,
                  status: 'error',
                  errorCode: 'room-not-ready',
                  message:
                    'Не удалось подтвердить завершение матча в Firestore для начисления рейтинга. Проверьте соединение и откройте профиль через несколько секунд.',
                });
              }
              return;
            }
            const prevProfile = profileRef.current;
            const nextProfile: PlayerProfile = {
              ...prevProfile,
              rating: res.rating,
              gamesPlayed: res.gamesPlayed,
              wins: res.wins,
              losses: res.losses,
              currentWinStreak: res.currentWinStreak,
              bestWinStreak: res.bestWinStreak,
              stats: res.stats,
              modeStats: res.modeStats,
              lastRatedRoomCode: code,
              lastRatedMatchKey: res.matchKey,
              activeMatchId: null,
            };
            profileRef.current = nextProfile;
            savePlayerProfile(nextProfile);
            const tgUser = getTelegramUserContext();
            if (tgUser) saveTelegramLocalProfile(tgUser.id, nextProfile);
            setProfile(nextProfile);
            setCloudProfileError(null);
            setCloudProfileSynced(true);
            setMatchRatingFeedback({
              matchKey,
              status: res.recorded ? 'saved' : 'already_recorded',
              ratingDelta: res.ratingDelta,
              ratingAfter: res.rating,
              marsWinsDelta: res.marsWinsDelta,
              marsLossesDelta: res.marsLossesDelta,
              roundsPlayedDelta: res.roundsPlayedDelta,
            });
            // Best-effort: if opponent is a Telegram profile (readable without leaking PII),
            // also record their match outcome atomically in case they surrendered/left early.
            const oppUid =
              room.hostUid === actorIdForMatch
                ? room.guestUid
                : room.guestUid === actorIdForMatch
                ? room.hostUid
                : null;
            if (oppUid && oppUid !== actorIdForMatch && isTelegramActorId(oppUid)) {
              void recordOnlineMatchOutcomeInFirestore(oppUid, code, {
                clearActiveMatchId: false,
              }).catch((oppErr) => {
                console.warn('[matchRating] Opponent outcome sync skipped:', {
                  roomCode: code,
                  oppUid,
                  code: isPermissionDeniedError(oppErr) ? 'permission-denied' : 'write-failed',
                  message: oppErr instanceof Error ? oppErr.message : String(oppErr),
                });
              });
            }
          })
          .catch((err) => {
            const isPermDenied = isPermissionDeniedError(err);
            console.error('Failed to record online match rating:', {
              matchKey,
              roomCode: code,
              actorId: actorIdForMatch,
              attempt,
              isPermDenied,
              error: err,
            });
            if (!cancelled && !isPermDenied && attempt < 3) {
              window.setTimeout(() => attemptRecord(attempt + 1), 1200);
              return;
            }
            if (recordedMatchIdRef.current === matchKey) {
              recordedMatchIdRef.current = null;
            }
            if (cancelled) return;
            setMatchRatingFeedback({
              matchKey,
              status: 'error',
              errorCode: isPermDenied ? 'permission-denied' : 'write-failed',
              message: isPermDenied
                ? 'Нет прав Firestore для записи рейтинга и статистики (permission-denied). Опубликуйте обновлённые firestore.rules в Firebase Console (Админ-панель → Магазин → «Скопировать firestore.rules»).'
                : 'Ошибка сохранения рейтинга и статистики матча в Firestore. Подробности записаны в консоль.',
            });
            persistActiveMatchId(null);
          });
      };
      attemptRecord(0);
      return () => {
        cancelled = true;
      };
    }

    const mySide = room.localSide ?? 'white';
    const oppSide = mySide === 'white' ? 'black' : 'white';
    const myWonMatch = room.scores[mySide] >= room.scores[oppSide];
    const marsCounts = resolveSeriesMarsCounts(room);
    const marsWinsDelta = marsCounts[mySide];
    const marsLossesDelta = marsCounts[oppSide];
    const roundsPlayedDelta = Math.max(1, Math.round(room.roundNumber || 1));
    const wonByMars = marsWinsDelta > 0 && myWonMatch;
    const prevProfile = profileRef.current;
    const nextProfile: PlayerProfile = {
      ...recordMatchOutcome(prevProfile, {
        won: myWonMatch,
        wonByMars,
        marsWinsDelta,
        marsLossesDelta,
        roundsPlayedDelta,
        mode: room.mode,
        isOnline: true,
      }),
      activeMatchId: null,
    };
    profileRef.current = nextProfile;
    savePlayerProfile(nextProfile);
    const tgUser = getTelegramUserContext();
    if (tgUser) saveTelegramLocalProfile(tgUser.id, nextProfile);
    setProfile(nextProfile);
    setMatchRatingFeedback({
      matchKey,
      status: 'saved',
      ratingDelta: nextProfile.rating - prevProfile.rating,
      ratingAfter: nextProfile.rating,
      marsWinsDelta,
      marsLossesDelta,
      roundsPlayedDelta,
    });
  }, [
    authUser,
    currentActorId,
    lobbyTransport,
    room.lastRoundResult,
    room.localSide,
    room.marsCount,
    room.mode,
    room.opponent,
    room.roomCode,
    room.roomId,
    room.roundNumber,
    room.scores,
    room.seriesNumber,
    room.status,
    persistActiveMatchId,
    screen,
  ]);

  const applyBoardUpdate = useCallback(
    (updater: (prev: GameState) => GameState) => {
      const currentRoom = roomRef.current;
      if (currentRoom.status !== 'playing') return;

      const isOnline =
        currentRoom.opponent === 'online' && Boolean(currentRoom.roomCode);

      if (isOnline && isCommittingMoveRef.current) {
        return;
      }

      const ts = Date.now();
      const baseBoard =
        isOnline &&
        pendingMoveRef.current &&
        pendingMoveRef.current.roomCode === (currentRoom.roomCode ?? '')
          ? pendingMoveRef.current.boardState
          : currentRoom.boardState;

      const nextBoard = updater(baseBoard);
      const nextRoom = updateBoardInRoom(currentRoom, nextBoard, ts);

      if (!isOnline) {
        roomRef.current = nextRoom;
        setRoom(nextRoom);
        return;
      }

      const roomCode = currentRoom.roomCode!;

      if (
        nextRoom.status === 'round_over' ||
        nextRoom.status === 'match_over'
      ) {
        pendingMoveRef.current = null;
        setPendingMove(null);
        roomRef.current = nextRoom;
        setRoom(nextRoom);
        isCommittingMoveRef.current = true;
        setIsCommittingMove(true);

        void pushTableRoundResolution(
          transportRef.current,
          roomCode,
          nextRoom
        )
          .catch((err) => {
            console.error('Failed to push round resolution:', err);
            const isPerm = isPermissionDeniedError(err);
            setOnlineError(
              isPerm
                ? 'Нет прав Firestore для завершения раунда (permission-denied).'
                : 'Не удалось сохранить итог раунда. Проверьте соединение.'
            );
          })
          .finally(() => {
            isCommittingMoveRef.current = false;
            setIsCommittingMove(false);
          });
        return;
      }

      const expectedStateVersion =
        Math.max(0, Math.round(currentRoom.stateVersion ?? 0)) + 1;
      const pendingEntry = {
        roomCode,
        expectedStateVersion,
        boardState: nextRoom.boardState,
      };
      pendingMoveRef.current = pendingEntry;
      setPendingMove(pendingEntry);
      isCommittingMoveRef.current = true;
      setIsCommittingMove(true);

      void pushTableMove(
        transportRef.current,
        roomCode,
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
      )
        .then((result) => {
          if (!result.applied) {
            if (pendingMoveRef.current === pendingEntry) {
              pendingMoveRef.current = null;
              setPendingMove(null);
            }
            setOnlineError(
              result.reason === 'not_found'
                ? 'Комната больше не существует.'
                : 'Ход не сохранён: матч уже завершён или закрыт.'
            );
            return;
          }
          if (
            typeof result.stateVersion === 'number' &&
            (roomRef.current.stateVersion ?? 0) >= result.stateVersion &&
            pendingMoveRef.current === pendingEntry
          ) {
            pendingMoveRef.current = null;
            setPendingMove(null);
          }
        })
        .catch((err) => {
          console.error('Failed to push online move:', err);
          if (pendingMoveRef.current === pendingEntry) {
            pendingMoveRef.current = null;
            setPendingMove(null);
          }
          const isPerm = isPermissionDeniedError(err);
          setOnlineError(
            isPerm
              ? 'Нет прав Firestore для сохранения хода (permission-denied). Возможно, матч уже завершён, либо не опубликованы актуальные firestore.rules.'
              : 'Не удалось сохранить ход. Проверьте соединение.'
          );
        })
        .finally(() => {
          isCommittingMoveRef.current = false;
          setIsCommittingMove(false);
        });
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
    if (isTelegramMiniApp()) {
      manualTelegramSignOutRef.current = false;
      await authenticateInTelegramMiniApp();
      return;
    }

    setAuthError(null);
    setCloudProfileError(null);
    setRegBusy(true);
    isSigningInRef.current = true;
    try {
      const user = await signInWithGoogle();
      await waitForAuthReadyWithToken(user);
      lastAuthUidRef.current = user.uid;
      resetLocalProfileStateForAuth(user);
      setCloudProfileSynced(false);
      const [existingCloud, adminFlag] = await Promise.all([
        fetchCloudUserProfile(user.uid),
        checkUserIsAdmin(user).catch(() => false),
      ]);
      setIsAdmin(adminFlag);
      if (existingCloud) {
        savePlayerProfile(existingCloud);
        profileRef.current = existingCloud;
        setProfile(existingCloud);
        syncProfileLanguage(existingCloud.preferredLanguage);
        void saveCloudUserProfile(user.uid, existingCloud, {
          email: user.email,
          touchLogin: true,
        }).catch(() => {});
      } else {
        const autoProfile = buildDefaultProfileFromGoogleUser(user);
        const saved = await saveCloudUserProfile(user.uid, autoProfile, {
          email: user.email,
          touchLogin: true,
          knownExists: false,
        });
        savePlayerProfile(saved);
        profileRef.current = saved;
        setProfile(saved);
        syncProfileLanguage(saved.preferredLanguage);
      }
      setCloudProfileError(null);
      setCloudProfileSynced(true);
      setCloudProfileLoaded(true);
      setGuestEntered(false);
    } catch (err) {
      setCloudProfileSynced(false);
      setCloudProfileError(
        isPermissionDeniedError(err) ? 'permission-denied' : 'sync-error'
      );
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
  }, [authenticateInTelegramMiniApp, resetLocalProfileStateForAuth, syncProfileLanguage]);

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
      } else if (
        currentRoom.status === 'match_over' &&
        (currentRoom.stake ?? 0) === 0
      ) {
        await closeOrDeleteFinishedFreeTable(
          transportRef.current,
          currentRoom.roomCode,
          roomSnapshot
        ).catch(() => {});
      }
      persistActiveMatchId(null);
    }
    detachOnlineRoom();
    if (isTelegramMiniApp()) {
      manualTelegramSignOutRef.current = true;
    }
    lastAuthUidRef.current = null;
    resetLocalProfileStateForAuth(null);
    setCloudProfileSynced(false);
    setCloudProfileError(null);
    setOnlineError(null);
    setIsAdmin(false);
    setGuestEntered(false);
    setScreen('lobby');
    await signOutFirebase();
  }, [detachOnlineRoom, resetLocalProfileStateForAuth]);

  const handleRefreshLobbyTables = useCallback(async () => {
    setLobbyLoading(true);
    setOnlineError(null);
    try {
      const rows = await listRawOpenTables(lobbyTransport);
      const syncedAt = Date.now();
      setLobbyTables(rows);
      setNowMs(syncedAt);
      setLobbyLastSyncMs(syncedAt);
      setLobbyLastSource('refresh');
      setLobbyQueryError(null);
      console.info('[lobby rooms refresh]', {
        transport: lobbyTransport,
        actor: currentActorId,
        rawCount: rows.length,
        tables: rows.map((row) =>
          inspectLobbyTableVisibility(row, 'all', syncedAt)
        ),
      });
    } catch (err) {
      const details = extractFirestoreFailureDetails(err);
      console.error('[lobby rooms refresh error]', details);
      setLobbyQueryError(details);
      setLobbyLastSource('refresh');
      setLobbyLastSyncMs(Date.now());
      const codeSuffix = details.code ? ` [${details.code}]` : '';
      setOnlineError(
        `Не удалось обновить список столов${codeSuffix}: ${details.message}`
      );
    } finally {
      setLobbyLoading(false);
    }
  }, [currentActorId, lobbyTransport]);

  const dailyBonusStatus = useMemo(
    () =>
      computeDailyBonusStatus({
        dailyBonusStreak: profile.dailyBonusStreak ?? 0,
        lastDailyBonusClaimAtMs: profile.lastDailyBonusClaimAtMs ?? null,
        nowMs: economyNowMs,
      }),
    [economyNowMs, profile.dailyBonusStreak, profile.lastDailyBonusClaimAtMs]
  );

  const rescueStatus = useMemo(
    () =>
      computeRescueStatus({
        coinsBalance: wallet.balance,
        lastRescueClaimAtMs: profile.lastRescueClaimAtMs ?? null,
        nowMs: economyNowMs,
      }),
    [economyNowMs, profile.lastRescueClaimAtMs, wallet.balance]
  );

  const coinToCreditPackages = useMemo(
    () => sanitizeCoinToCreditPackages(economyConfig.coinToCreditPackages),
    [economyConfig.coinToCreditPackages]
  );

  const adRewardStatus = useMemo(
    () =>
      computeAdRewardStatus({
        lastAdRewardClaimAtMs: profile.lastAdRewardClaimAtMs ?? null,
        adRewardDailyCount: profile.adRewardDailyCount ?? 0,
        adRewardDailyKey: profile.adRewardDailyKey ?? null,
        rewardCredits: economyConfig.adRewardCredits,
        cooldownSec: economyConfig.adRewardCooldownSec,
        dailyLimit: economyConfig.adRewardDailyLimit,
        nowMs: economyNowMs,
      }),
    [
      economyConfig.adRewardCooldownSec,
      economyConfig.adRewardCredits,
      economyConfig.adRewardDailyLimit,
      economyNowMs,
      profile.adRewardDailyCount,
      profile.adRewardDailyKey,
      profile.lastAdRewardClaimAtMs,
    ]
  );

  useEffect(() => {
    if (
      !dailyBonusOpen &&
      !creditsModalOpen &&
      !coinsModalOpen &&
      !skinShopOpen &&
      screen !== 'account'
    ) {
      return;
    }
    setEconomyNowMs(Date.now());
    const id = window.setInterval(() => {
      setEconomyNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [coinsModalOpen, creditsModalOpen, dailyBonusOpen, screen, skinShopOpen]);

  useEffect(() => {
    if (authLoading || screen !== 'lobby' || !authUser) return;
    if (lobbyTransport === 'firebase' && (!cloudProfileLoaded || !cloudProfileSynced)) {
      return;
    }
    if (profile.isBanned === true) return;
    if (didPromptDailyBonusForRef.current === currentActorId) return;
    const statusNow = computeDailyBonusStatus({
      dailyBonusStreak: profile.dailyBonusStreak ?? 0,
      lastDailyBonusClaimAtMs: profile.lastDailyBonusClaimAtMs ?? null,
      nowMs: Date.now(),
    });
    if (statusNow.canClaim) {
      didPromptDailyBonusForRef.current = currentActorId;
      setDailyBonusError(null);
      setDailyBonusSuccess(null);
      setEconomyNowMs(Date.now());
      setDailyBonusOpen(true);
    }
  }, [
    authLoading,
    authUser,
    cloudProfileLoaded,
    cloudProfileSynced,
    currentActorId,
    lobbyTransport,
    profile.dailyBonusStreak,
    profile.isBanned,
    profile.lastDailyBonusClaimAtMs,
    screen,
  ]);

  const handleOpenCoinsModal = useCallback(() => {
    setCreditsModalOpen(false);
    setSkinShopOpen(false);
    setCoinOrderError(null);
    setCoinOrderNotice(null);
    setCoinOrders(listCoinPurchaseOrders(currentActorId));
    setCoinsModalOpen(true);
  }, [currentActorId]);

  const handleOpenCreditsModal = useCallback((shortageStake?: number | null) => {
    setCoinsModalOpen(false);
    setSkinShopOpen(false);
    setRescueError(null);
    setRescueNotice(null);
    setExchangeError(null);
    setExchangeNotice(null);
    setAdRewardError(null);
    setAdRewardNotice(null);
    setBalanceShortageStake(
      typeof shortageStake === 'number' && shortageStake > 0 ? shortageStake : null
    );
    setEconomyNowMs(Date.now());
    setCreditsModalOpen(true);
  }, []);

  const handleOpenBalanceModal = handleOpenCreditsModal;

  const handleStartCoinPurchase = useCallback(
    async (packId: string, methodId: CoinPaymentMethodId) => {
      setCoinOrderBusy(true);
      setCoinOrderError(null);
      setCoinOrderNotice(null);
      try {
        const res = await createCoinPurchaseOrder({
          packId,
          methodId,
          context: {
            uid: currentActorId,
            playerName: profileRef.current.name,
            playerEmail: authUser?.email ?? profileRef.current.email ?? null,
            transport: lobbyTransport,
            isTelegramMiniApp: isTelegramMiniApp(),
          },
        });
        setCoinOrders(listCoinPurchaseOrders(currentActorId));
        setActiveCoinOrder(res.order);
        if (res.wallet) {
          setWallet(res.wallet);
        }
        if (res.tx && lobbyTransport !== 'firebase') {
          setWalletTxs((prev) =>
            [res.tx!, ...prev.filter((tx) => tx.txId !== res.tx!.txId)].slice(0, 100)
          );
        }
        setCoinOrderNotice(res.message);
      } catch (err) {
        setCoinOrderError(
          err instanceof Error ? err.message : 'Не удалось создать заказ на покупку монет.'
        );
      } finally {
        setCoinOrderBusy(false);
      }
    },
    [authUser?.email, currentActorId, lobbyTransport]
  );

  const handleCheckCoinOrderStatus = useCallback(
    async (
      order: CoinPurchaseOrder,
      options?: { txHash?: string; simulatePaidInLocal?: boolean }
    ) => {
      setCoinOrderBusy(true);
      setCoinOrderError(null);
      setCoinOrderNotice(null);
      try {
        const res = await verifyAndCreditCoinOrder({
          order,
          context: {
            uid: currentActorId,
            playerName: profileRef.current.name,
            playerEmail: authUser?.email ?? profileRef.current.email ?? null,
            transport: lobbyTransport,
            isTelegramMiniApp: isTelegramMiniApp(),
            txHash: options?.txHash,
            simulatePaidInLocal: options?.simulatePaidInLocal,
          },
        });
        setCoinOrders(listCoinPurchaseOrders(currentActorId));
        setActiveCoinOrder(res.order);
        if (res.wallet) {
          setWallet(res.wallet);
        }
        if (res.tx && lobbyTransport !== 'firebase') {
          setWalletTxs((prev) =>
            [res.tx!, ...prev.filter((tx) => tx.txId !== res.tx!.txId)].slice(0, 100)
          );
        }
        setCoinOrderNotice(res.message);
      } catch (err) {
        setCoinOrderError(
          err instanceof Error ? err.message : 'Не удалось проверить статус заказа.'
        );
      } finally {
        setCoinOrderBusy(false);
      }
    },
    [authUser?.email, currentActorId, lobbyTransport]
  );

  const handleCancelCoinOrder = useCallback(
    (orderId: string) => {
      const updated = cancelCoinPurchaseOrder(currentActorId, orderId);
      setCoinOrders(listCoinPurchaseOrders(currentActorId));
      setActiveCoinOrder((prev) =>
        prev?.orderId === orderId ? updated : prev
      );
      setCoinOrderNotice('Заказ отменён.');
    },
    [currentActorId]
  );

  const handleOpenSkinShop = useCallback(
    (tab: SkinCategory = 'board') => {
      setCoinsModalOpen(false);
      setCreditsModalOpen(false);
      setSkinShopError(
        skinShopRulesUnavailable
          ? 'Облачная синхронизация магазина недоступна: опубликуйте обновлённые правила firestore.rules в Firebase Console (проект inardi-df7fc, база (default) → Rules).'
          : null
      );
      setSkinShopNotice(null);
      setSkinShopInitialTab(tab);
      setSkinShopOpen(true);
      if (lobbyTransport === 'firebase' && cloudProfileSynced) {
        void fetchOwnedSkinIds(lobbyTransport, currentActorId, {
          onPermissionDenied: () => {
            setSkinShopRulesUnavailable(true);
            setSkinShopError(
              'Облачная синхронизация магазина недоступна: опубликуйте обновлённые правила firestore.rules в Firebase Console (проект inardi-df7fc, база (default) → Rules).'
            );
          },
          onSuccess: () => {
            setSkinShopRulesUnavailable(false);
            setSkinShopError(null);
          },
        }).then((ids) => setOwnedSkinIds(ids));
      }
    },
    [cloudProfileSynced, currentActorId, lobbyTransport, skinShopRulesUnavailable]
  );

  const handlePurchaseSkin = useCallback(
    async (skinId: string, selectedCurrency: ShopCurrency) => {
      setSkinShopBusy(true);
      setSkinShopError(null);
      setSkinShopNotice(null);
      try {
        const res = await purchaseSkin({
          transport: lobbyTransport,
          uid: currentActorId,
          skinId,
          selectedCurrency,
          ownedSkinIds,
          catalog: shopCatalog,
        });
        setWallet(res.wallet);
        setOwnedSkinIds(res.ownedSkinIds);
        if (lobbyTransport !== 'firebase') {
          setWalletTxs((prev) =>
            [res.tx, ...prev.filter((tx) => tx.txId !== res.tx.txId)].slice(0, 100)
          );
        }
        const item = getSkinCatalogItem(res.skinId, shopCatalog);
        setSkinShopNotice(
          item
            ? `Куплен скин «${item.name}» за ${formatShopCoins(res.priceCoins)}. Баланс комнат (${formatCredits(res.wallet.balance)}) не затронут.`
            : `Покупка завершена за ${formatShopCoins(res.priceCoins)}.`
        );
      } catch (err) {
        setSkinShopError(
          err instanceof Error ? err.message : 'Не удалось купить скин.'
        );
      } finally {
        setSkinShopBusy(false);
      }
    },
    [currentActorId, lobbyTransport, ownedSkinIds, shopCatalog]
  );

  const handleEquipSkin = useCallback(
    async (category: SkinCategory, skinId: string) => {
      setSkinShopBusy(true);
      setSkinShopError(null);
      setSkinShopNotice(null);
      try {
        const res = await equipSkin({
          transport: lobbyTransport,
          uid: currentActorId,
          category,
          skinId,
          currentEquipped: equippedSkins,
          ownedSkinIds,
          catalog: shopCatalog,
        });
        if (res.syncedToCloud) {
          delete pendingLocalEquippedRef.current[category];
          lastCloudEquippedRef.current = {
            ...lastCloudEquippedRef.current,
            actorId: currentActorId,
            [category]: skinId,
          };
        } else {
          pendingLocalEquippedRef.current[category] = skinId;
        }
        setEquippedSkins(res.equipped);
        setProfile((prev) => ({
          ...prev,
          ...(category === 'board'
            ? { equippedBoardSkinId: skinId }
            : category === 'checkers'
            ? { equippedCheckerSkinId: skinId }
            : { equippedDiceSkinId: skinId }),
        }));
        const item = getSkinCatalogItem(skinId, shopCatalog);
        if (res.cloudWarning) {
          setSkinShopNotice(
            item ? `Скин «${item.name}»: ${res.cloudWarning}` : res.cloudWarning
          );
        } else {
          setSkinShopNotice(
            item ? `Скин «${item.name}» применён к столу.` : 'Скин применён.'
          );
        }
      } catch (err) {
        setSkinShopError(
          err instanceof Error ? err.message : 'Не удалось применить скин.'
        );
      } finally {
        setSkinShopBusy(false);
      }
    },
    [currentActorId, equippedSkins, lobbyTransport, ownedSkinIds, shopCatalog]
  );

  const handleExchangeCoinsToCredits = useCallback(
    async (packageId: string) => {
      setExchangeBusy(true);
      setExchangeError(null);
      setExchangeNotice(null);
      try {
        const res = await exchangeCoinsToCreditsPackage({
          transport: lobbyTransport,
          uid: currentActorId,
          packageId,
          fallbackPackages: coinToCreditPackages,
        });
        setWallet(res.wallet);
        if (lobbyTransport !== 'firebase') {
          setWalletTxs((prev) =>
            [res.tx, ...prev.filter((tx) => tx.txId !== res.tx.txId)].slice(0, 100)
          );
        }
        setExchangeNotice(
          `Обмен выполнен: ${formatShopCoins(res.coinsSpent)} → +${formatCredits(res.creditsReceived)}.`
        );
      } catch (err) {
        setExchangeError(
          err instanceof Error ? err.message : 'Не удалось выполнить обмен.'
        );
      } finally {
        setExchangeBusy(false);
      }
    },
    [coinToCreditPackages, currentActorId, lobbyTransport]
  );

  const handleClaimAdReward = useCallback(async () => {
    setAdRewardBusy(true);
    setAdRewardError(null);
    setAdRewardNotice(null);
    try {
      const res = await claimAdRewardCredits({
        transport: lobbyTransport,
        uid: currentActorId,
        fallbackConfig: economyConfig,
        fallbackProfile: profileRef.current,
      });
      setWallet(res.wallet);
      setProfile((prev) => {
        const updated: PlayerProfile = {
          ...prev,
          coinsBalance: res.wallet.balance,
          lastAdRewardClaimAtMs: res.claimedAtMs,
          adRewardDailyCount: res.dailyCount,
          adRewardDailyKey: res.dayKey,
        };
        if (lobbyTransport !== 'firebase') {
          savePlayerProfile(updated);
        }
        return updated;
      });
      if (lobbyTransport !== 'firebase') {
        setWalletTxs((prev) =>
          [res.tx, ...prev.filter((tx) => tx.txId !== res.tx.txId)].slice(0, 100)
        );
      }
      setEconomyNowMs(Date.now());
      setAdRewardNotice(
        `Начислено +${formatCredits(res.creditsRewarded)} за просмотр рекламы!`
      );
    } catch (err) {
      setAdRewardError(
        err instanceof Error ? err.message : 'Не удалось получить награду за рекламу.'
      );
    } finally {
      setAdRewardBusy(false);
    }
  }, [currentActorId, economyConfig, lobbyTransport]);

  const handleOpenDailyBonus = useCallback(() => {
    setDailyBonusError(null);
    setDailyBonusSuccess(null);
    setEconomyNowMs(Date.now());
    setDailyBonusOpen(true);
  }, []);

  const handleClaimDailyBonus = useCallback(async () => {
    setDailyBonusBusy(true);
    setDailyBonusError(null);
    setDailyBonusSuccess(null);
    try {
      const tgUser = getTelegramUserContext();
      const fallbackProfile = isTelegramMiniApp()
        ? {
            ...buildTelegramProfileSeed(tgUser, profileRef.current),
            authUid: authUser?.uid ?? profileRef.current.authUid ?? null,
          }
        : profileRef.current;
      const result = await claimDailyBonus(lobbyTransport, currentActorId, {
        fallbackProfile,
        email: authUser?.email ?? null,
      });
      if (lobbyTransport === 'firebase') {
        setCloudProfileSynced(true);
      }
      setWallet(result.wallet);
      setProfile((prev) => {
        const next: PlayerProfile = {
          ...prev,
          coinsBalance: result.wallet.balance,
          dailyBonusStreak: result.streak,
          lastDailyBonusClaimAtMs: result.claimedAtMs,
        };
        if (lobbyTransport !== 'firebase') {
          savePlayerProfile(next);
          if (tgUser) saveTelegramLocalProfile(tgUser.id, next);
        }
        return next;
      });
      setEconomyNowMs(result.claimedAtMs);
      setDailyBonusSuccess(
        `Начислено +${formatCredits(result.reward)} (баланс ставок, credits) за День ${result.streak}!`
      );
    } catch (err) {
      setDailyBonusError(
        err instanceof Error ? err.message : 'Не удалось получить ежедневный бонус.'
      );
    } finally {
      setDailyBonusBusy(false);
    }
  }, [authUser?.email, authUser?.uid, currentActorId, lobbyTransport]);

  const handleClaimRescueRefill = useCallback(async () => {
    setRescueBusy(true);
    setRescueError(null);
    setRescueNotice(null);
    try {
      const tgUser = getTelegramUserContext();
      const fallbackProfile = isTelegramMiniApp()
        ? {
            ...buildTelegramProfileSeed(tgUser, profileRef.current),
            authUid: authUser?.uid ?? profileRef.current.authUid ?? null,
          }
        : profileRef.current;
      const result = await claimRescueRefill(lobbyTransport, currentActorId, {
        fallbackProfile,
        email: authUser?.email ?? null,
      });
      if (lobbyTransport === 'firebase') {
        setCloudProfileSynced(true);
      }
      setWallet(result.wallet);
      setProfile((prev) => {
        const next: PlayerProfile = {
          ...prev,
          coinsBalance: result.wallet.balance,
          lastRescueClaimAtMs: result.claimedAtMs,
        };
        if (lobbyTransport !== 'firebase') {
          savePlayerProfile(next);
          if (tgUser) saveTelegramLocalProfile(tgUser.id, next);
        }
        return next;
      });
      setEconomyNowMs(result.claimedAtMs);
      setRescueNotice(
        `Спасательный круг активирован: +${formatCredits(result.amount)} (баланс ставок, credits)!`
      );
    } catch (err) {
      setRescueError(
        err instanceof Error ? err.message : 'Не удалось получить бесплатное пополнение.'
      );
    } finally {
      setRescueBusy(false);
    }
  }, [authUser?.email, authUser?.uid, currentActorId, lobbyTransport]);

  const handleRequestCoinPack = useCallback(
    async (pack: CoinPack, paymentMethod: CoinPackPaymentMethod) => {
      setPackBusyId(pack.id);
      setPackError(null);
      setPackNotice(null);
      try {
        const isStars = paymentMethod === 'telegram_stars';
        const packQuote = quoteCoinPackDeposit(pack, paymentMethod);
        const req = await submitDepositRequest({
          transport: lobbyTransport,
          uid: currentActorId,
          playerName: profileRef.current.name,
          playerEmail: authUser?.email ?? profileRef.current.email ?? null,
          amountCoins: packQuote.amountCoins,
          method: packQuote.method,
          settlementRail: packQuote.settlementRail,
          stubOnly: true,
          overrideQuote: {
            settlementRail: packQuote.settlementRail,
            fiatChargeUsd: packQuote.fiatChargeUsd,
            gatewayFeeUsd: packQuote.gatewayFeeUsd,
            estimatedAssetAmount: packQuote.estimatedAssetAmount,
            estimatedAssetSymbol: packQuote.estimatedAssetSymbol,
          },
        });
        setPackNotice(
          `Тестовая заявка #${req.requestId.slice(-6)} на пакет «${pack.label}» (+${formatCoins(pack.coins)} — ${
            isStars ? `${pack.starsPrice} ★` : `${pack.usdtPrice.toFixed(2)} USDT`
          }) создана со статусом «ожидает оплаты».`
        );
      } catch (err) {
        setPackError(
          err instanceof Error ? err.message : 'Не удалось создать тестовую заявку.'
        );
      } finally {
        setPackBusyId(null);
      }
    },
    [authUser?.email, currentActorId, lobbyTransport]
  );

  const handleClaimFaucet = useCallback(async () => {
    if (lobbyTransport === 'firebase') {
      await handleClaimRescueRefill();
      return;
    }
    const updated = await claimTestFaucet(
      lobbyTransport,
      currentActorId,
      economyConfig
    );
    setWallet(updated);
  }, [currentActorId, economyConfig, handleClaimRescueRefill, lobbyTransport]);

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
      setMatchRatingFeedback(null);
      clearScheduledTimers();
      aiRunningTurnRef.current = null;
      recordedMatchIdRef.current = null;
      timeoutClaimedKeyRef.current = null;
      lastOpeningRollKeyRef.current = null;
      lastDiceRollKeyRef.current = null;
      resetDiceRollVisuals();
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
        screenRef.current = 'playing';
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
      resetDiceRollVisuals,
    ]
  );

  const handleJoinLobbyTable = useCallback(
    async (tableId: string) => {
      setOnlineBusy(true);
      setOnlineError(null);
      setMatchRatingFeedback(null);
      clearScheduledTimers();
      aiRunningTurnRef.current = null;
      recordedMatchIdRef.current = null;
      timeoutClaimedKeyRef.current = null;
      lastOpeningRollKeyRef.current = null;
      lastDiceRollKeyRef.current = null;
      resetDiceRollVisuals();
      setSelectedSource(null);

      let joinedResult: Awaited<ReturnType<typeof joinLobbyTable>>;
      try {
        joinedResult = await joinLobbyTable({
          transport: lobbyTransport,
          tableId,
          profile,
          guestUid: currentActorId,
        });
      } catch (err) {
        const details = extractFirestoreFailureDetails(err);
        setLobbyJoinError({
          tableId,
          code: details.code,
          message: details.message,
          atMs: Date.now(),
        });
        console.error('[handleJoinLobbyTable] failed:', {
          tableId,
          actor: currentActorId,
          code: details.code,
          message: details.message,
        });
        const codeSuffix = details.code ? ` [${details.code}]` : '';
        setOnlineError(
          details.message
            ? `Ошибка входа${codeSuffix}: ${details.message}`
            : 'Не удалось подключиться к столу'
        );
        screenRef.current = 'lobby';
        setScreen('lobby');
        void listRawOpenTables(lobbyTransport)
          .then((rows) => {
            setLobbyTables(rows);
            setNowMs(Date.now());
          })
          .catch(() => {});
        setOnlineBusy(false);
        return;
      }

      try {
        const joinedCode = joinedResult.room.roomCode;
        const nextRoom = firestoreDocToRoomState(joinedResult.room, currentActorId);
        joiningOrJoinedRoomCodeRef.current = normalizeRoomCode(joinedCode);
        activeOnlineCodeRef.current = joinedCode;
        roomRef.current = nextRoom;
        screenRef.current = 'playing';
        setRoom(nextRoom);
        setLobbyJoinError(null);
        setNowMs(Date.now());
        setScreen('playing');
        persistActiveMatchId(joinedCode);
        attachOnlineRoom(joinedCode, currentActorId, lobbyTransport, {
          protectJoined: true,
        });
      } finally {
        setOnlineBusy(false);
      }
    },
    [
      attachOnlineRoom,
      clearScheduledTimers,
      currentActorId,
      lobbyTransport,
      persistActiveMatchId,
      profile,
      resetDiceRollVisuals,
    ]
  );

  const handleCancelWaitingTable = useCallback(async () => {
    const currentRoom = roomRef.current;
    if (currentRoom.opponent === 'online' && currentRoom.status !== 'lobby') {
      return;
    }
    const code = currentRoom.roomCode;
    detachOnlineRoom();
    setOnlineError(null);
    screenRef.current = 'lobby';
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
      setMatchRatingFeedback(null);
      aiRunningTurnRef.current = null;
      recordedMatchIdRef.current = null;
      lastOpeningRollKeyRef.current = null;
      lastDiceRollKeyRef.current = null;
      resetDiceRollVisuals();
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
    [clearScheduledTimers, detachOnlineRoom, profile, resetDiceRollVisuals]
  );

  const handleBackToMenu = useCallback(() => {
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    lastOpeningRollKeyRef.current = null;
    lastDiceRollKeyRef.current = null;
    resetDiceRollVisuals();
    setSelectedSource(null);
    setSurrenderSyncError(null);
    pendingSurrenderRoomRef.current = null;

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
        persistActiveMatchId(null);
      } else if (
        (currentRoom.status === 'playing' || currentRoom.status === 'round_over') &&
        Boolean(currentRoom.guestUid)
      ) {
        // Keep the online match active so the player can reconnect instead of instantly forfeiting.
        void markPlayerDisconnected(
          transportRef.current,
          currentRoom.roomCode,
          currentRoom.localSide ?? 'white',
          Date.now(),
          roomSnapshot
        ).catch(() => {});
        if (profileRef.current.activeMatchId !== currentRoom.roomCode) {
          persistActiveMatchId(currentRoom.roomCode);
        }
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
        persistActiveMatchId(null);
      } else {
        if (
          currentRoom.status === 'match_over' &&
          (currentRoom.stake ?? 0) === 0
        ) {
          void closeOrDeleteFinishedFreeTable(
            transportRef.current,
            currentRoom.roomCode,
            roomSnapshot
          ).catch(() => {});
        }
        persistActiveMatchId(null);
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
    setMatchRatingFeedback(null);
    setScreen('lobby');
  }, [clearScheduledTimers, detachOnlineRoom, persistActiveMatchId, resetDiceRollVisuals]);

  const syncProfileAfterReconnectMatchEnd = useCallback(
    async (
      code: string,
      targetRoomState: RoomState,
      localSide: Player,
      won: boolean
    ) => {
      if (lobbyTransport === 'firebase' && authUser) {
        try {
          const res = await recordOnlineMatchOutcomeInFirestore(
            currentActorId,
            code
          );
          if (res) {
            const prevProfile = profileRef.current;
            const nextProfile: PlayerProfile = {
              ...prevProfile,
              rating: res.rating,
              gamesPlayed: res.gamesPlayed,
              wins: res.wins,
              losses: res.losses,
              currentWinStreak: res.currentWinStreak,
              bestWinStreak: res.bestWinStreak,
              stats: res.stats,
              modeStats: res.modeStats,
              lastRatedRoomCode: code,
              lastRatedMatchKey: res.matchKey,
              activeMatchId: null,
            };
            profileRef.current = nextProfile;
            savePlayerProfile(nextProfile);
            const tgUser = getTelegramUserContext();
            if (tgUser) saveTelegramLocalProfile(tgUser.id, nextProfile);
            setProfile(nextProfile);
            setCloudProfileSynced(true);
          }
        } catch (err) {
          const isPermDenied = isPermissionDeniedError(err);
          console.error('[reconnect] Failed to record match outcome:', err);
          setOnlineError(
            isPermDenied
              ? 'Матч завершён, но нет прав Firestore для записи рейтинга (permission-denied). Опубликуйте firestore.rules.'
              : 'Матч завершён, но не удалось обновить рейтинг в Firestore.'
          );
        }
      } else {
        const oppSide: Player = localSide === 'white' ? 'black' : 'white';
        const marsCounts = resolveSeriesMarsCounts(targetRoomState);
        const prevProfile = profileRef.current;
        const nextProfile: PlayerProfile = {
          ...recordMatchOutcome(prevProfile, {
            won,
            wonByMars: false,
            marsWinsDelta: marsCounts[localSide],
            marsLossesDelta: marsCounts[oppSide],
            roundsPlayedDelta: Math.max(
              1,
              Math.round(targetRoomState.roundNumber || 1)
            ),
            mode: targetRoomState.mode,
            isOnline: true,
          }),
          activeMatchId: null,
        };
        profileRef.current = nextProfile;
        savePlayerProfile(nextProfile);
        const tgUser = getTelegramUserContext();
        if (tgUser) saveTelegramLocalProfile(tgUser.id, nextProfile);
        setProfile(nextProfile);
      }

      persistActiveMatchId(null);
      if (
        typeof window !== 'undefined' &&
        window.location.search.includes('room=')
      ) {
        window.history.replaceState(null, '', window.location.pathname);
      }
      setReconnectCandidate(null);
      setReconnectError(null);
    },
    [authUser, currentActorId, lobbyTransport, persistActiveMatchId]
  );

  const handleReconnectToMatch = useCallback(async () => {
    if (!reconnectCandidate) return;
    setReconnectBusy(true);
    setReconnectError(null);
    const code = reconnectCandidate.roomCode;
    try {
      preloadSkinAssets(activeSkinAssets);
      const targetDoc = await fetchTableDoc(lobbyTransport, code);
      if (!targetDoc) {
        persistActiveMatchId(null);
        setReconnectCandidate(null);
        setOnlineError('Матч уже завершён или недоступен.');
        return;
      }

      const status = classifyActiveRoomForReconnect(
        targetDoc,
        currentActorId,
        Date.now()
      );
      if (status.kind !== 'reconnectable') {
        if (status.kind === 'expired_timeout') {
          const settled = await claimTimeoutVictory(
            lobbyTransport,
            code,
            status.losingSide
          ).catch(() => null);
          if (settled && settled.status === 'match_over') {
            const roomState = firestoreDocToRoomState(settled, currentActorId);
            const localSide: Player = roomState.localSide ?? 'white';
            await syncProfileAfterReconnectMatchEnd(
              code,
              roomState,
              localSide,
              status.losingSide !== localSide
            );
            setOnlineError('Время ожидания матча истекло — игра завершена.');
            return;
          }
        } else if (status.kind === 'dead_abandoned') {
          await abandonTable(lobbyTransport, code, {
            hostUid: targetDoc.hostUid,
            guestUid: targetDoc.guestUid,
            status: targetDoc.status,
          }).catch(() => {});
        } else if (targetDoc.status === 'match_over') {
          const roomState = firestoreDocToRoomState(targetDoc, currentActorId);
          const localSide: Player = roomState.localSide ?? 'white';
          const winnerSide =
            roomState.scores.white >= roomState.scores.black ? 'white' : 'black';
          await syncProfileAfterReconnectMatchEnd(
            code,
            roomState,
            localSide,
            winnerSide === localSide
          );
          return;
        }
        persistActiveMatchId(null);
        setReconnectCandidate(null);
        setOnlineError('Матч уже завершён или недоступен.');
        return;
      }

      const nextRoom = firestoreDocToRoomState(targetDoc, currentActorId);
      const localSide: Player = nextRoom.localSide ?? 'white';
      if (nextRoom.roomCode) {
        void clearPlayerDisconnected(
          lobbyTransport,
          nextRoom.roomCode,
          localSide,
          {
            hostUid: nextRoom.hostUid,
            guestUid: nextRoom.guestUid,
            status: nextRoom.status,
          }
        );
      }

      clearScheduledTimers();
      aiRunningTurnRef.current = null;
      lastOpeningRollKeyRef.current = null;
      lastDiceRollKeyRef.current = null;
      resetDiceRollVisuals();
      setSelectedSource(null);
      setMatchRatingFeedback(null);
      setOnlineError(null);

      roomRef.current = nextRoom;
      setRoom(nextRoom);
      setNowMs(Date.now());
      setReconnectCandidate(null);
      setScreen('playing');
      attachOnlineRoom(targetDoc.roomCode, currentActorId, lobbyTransport);
    } catch (err) {
      setReconnectError(
        err instanceof Error
          ? err.message
          : 'Не удалось вернуться в игру. Попробуйте ещё раз.'
      );
    } finally {
      setReconnectBusy(false);
    }
  }, [
    activeSkinAssets,
    attachOnlineRoom,
    clearScheduledTimers,
    currentActorId,
    lobbyTransport,
    persistActiveMatchId,
    reconnectCandidate,
    resetDiceRollVisuals,
    syncProfileAfterReconnectMatchEnd,
  ]);

  const handleSurrenderReconnectMatch = useCallback(async () => {
    if (!reconnectCandidate) return;
    setReconnectBusy(true);
    setReconnectError(null);
    const code = reconnectCandidate.roomCode;
    try {
      const targetDoc = await fetchTableDoc(lobbyTransport, code);
      if (!targetDoc || targetDoc.status === 'abandoned' || targetDoc.status === 'cancelled') {
        persistActiveMatchId(null);
        if (
          typeof window !== 'undefined' &&
          window.location.search.includes('room=')
        ) {
          window.history.replaceState(null, '', window.location.pathname);
        }
        setReconnectCandidate(null);
        return;
      }

      if (targetDoc.status === 'match_over') {
        const roomState = firestoreDocToRoomState(targetDoc, currentActorId);
        const localSide: Player = roomState.localSide ?? 'white';
        const winnerSide =
          roomState.scores.white >= roomState.scores.black ? 'white' : 'black';
        await syncProfileAfterReconnectMatchEnd(
          code,
          roomState,
          localSide,
          winnerSide === localSide
        );
        return;
      }

      const currentRoomState = firestoreDocToRoomState(targetDoc, currentActorId);
      const localSide: Player = currentRoomState.localSide ?? 'white';
      const forfeited = forfeitMatchByLeave(currentRoomState, localSide);
      await pushTableRoundResolution(lobbyTransport, code, forfeited);
      await syncProfileAfterReconnectMatchEnd(code, forfeited, localSide, false);
    } catch (err) {
      setReconnectError(
        isPermissionDeniedError(err)
          ? 'Недостаточно прав Firestore для завершения матча (permission-denied). Опубликуйте обновлённые firestore.rules в Firebase Console (проект inardi-df7fc).'
          : err instanceof Error
          ? err.message
          : 'Не удалось завершить матч. Проверьте соединение и попробуйте снова.'
      );
    } finally {
      setReconnectBusy(false);
    }
  }, [
    currentActorId,
    lobbyTransport,
    persistActiveMatchId,
    reconnectCandidate,
    syncProfileAfterReconnectMatchEnd,
  ]);

  const handleExpireReconnectMatch = useCallback(
    async (retried = false) => {
      if (!reconnectCandidate) return;
      setReconnectBusy(true);
      setReconnectError(null);
      const code = reconnectCandidate.roomCode;
      try {
        const targetDoc = await fetchTableDoc(lobbyTransport, code);
        if (
          !targetDoc ||
          targetDoc.status === 'abandoned' ||
          targetDoc.status === 'cancelled'
        ) {
          persistActiveMatchId(null);
          if (
            typeof window !== 'undefined' &&
            window.location.search.includes('room=')
          ) {
            window.history.replaceState(null, '', window.location.pathname);
          }
          setReconnectCandidate(null);
          return;
        }

        if (targetDoc.status === 'match_over') {
          const roomState = firestoreDocToRoomState(targetDoc, currentActorId);
          const localSide: Player = roomState.localSide ?? 'white';
          const winnerSide =
            roomState.scores.white >= roomState.scores.black ? 'white' : 'black';
          await syncProfileAfterReconnectMatchEnd(
            code,
            roomState,
            localSide,
            winnerSide === localSide
          );
          return;
        }

        const status = classifyActiveRoomForReconnect(
          targetDoc,
          currentActorId,
          Date.now()
        );
        const currentRoomState = firestoreDocToRoomState(
          targetDoc,
          currentActorId
        );
        const localSide: Player = currentRoomState.localSide ?? 'white';

        if (status.kind === 'dead_abandoned') {
          await abandonTable(lobbyTransport, code, {
            hostUid: targetDoc.hostUid,
            guestUid: targetDoc.guestUid,
            status: targetDoc.status,
          });
          persistActiveMatchId(null);
          setReconnectCandidate(null);
          return;
        }

        if (status.kind === 'expired_timeout') {
          const settled = await claimTimeoutVictory(
            lobbyTransport,
            code,
            status.losingSide
          );
          const finalState = settled
            ? firestoreDocToRoomState(settled, currentActorId)
            : currentRoomState;
          await syncProfileAfterReconnectMatchEnd(
            code,
            finalState,
            localSide,
            status.losingSide !== localSide
          );
          return;
        }

        // Countdown ended with no explicit expired_timeout (e.g. fallback timer): forfeit cleanly with no refund.
        const forfeited = forfeitMatchByLeave(currentRoomState, localSide);
        await pushTableRoundResolution(lobbyTransport, code, forfeited);
        await syncProfileAfterReconnectMatchEnd(code, forfeited, localSide, false);
      } catch (err) {
        if (isPermissionDeniedError(err) && !retried) {
          // Handle small client/server clock skew on request.time >= disconnectedAt + 180000
          window.setTimeout(() => {
            void handleExpireReconnectMatch(true);
          }, 3000);
          return;
        }
        setReconnectError(
          isPermissionDeniedError(err)
            ? 'Недостаточно прав Firestore для авто-завершения матча (permission-denied). Опубликуйте обновлённые firestore.rules в Firebase Console (проект inardi-df7fc).'
            : err instanceof Error
            ? err.message
            : 'Не удалось автоматически завершить матч по истечении времени.'
        );
      } finally {
        setReconnectBusy(false);
      }
    },
    [
      currentActorId,
      lobbyTransport,
      persistActiveMatchId,
      reconnectCandidate,
      syncProfileAfterReconnectMatchEnd,
    ]
  );

  const handleForceLeaveStuckMatch = useCallback(() => {
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    lastOpeningRollKeyRef.current = null;
    lastDiceRollKeyRef.current = null;
    resetDiceRollVisuals();
    setSelectedSource(null);
    persistActiveMatchId(null);
    detachOnlineRoom();
    if (
      typeof window !== 'undefined' &&
      window.location.search.includes('room=')
    ) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    setReconnectCandidate(null);
    setReconnectError(null);
    setOnlineError(null);
    setMatchRatingFeedback(null);
    setScreen('lobby');
  }, [clearScheduledTimers, detachOnlineRoom, persistActiveMatchId, resetDiceRollVisuals]);

  const handleNextRound = useCallback(() => {
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    lastOpeningRollKeyRef.current = null;
    lastDiceRollKeyRef.current = null;
    resetDiceRollVisuals();
    setSelectedSource(null);
    const currentRoom = roomRef.current;
    const nextRoom = startNextRoundInRoom(currentRoom, Date.now());
    setRoundResetNonce((n) => n + 1);
    roomRef.current = nextRoom;
    setRoom(nextRoom);
    setNowMs(Date.now());

    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      void pushTableNextRoundOrRematch(
        transportRef.current,
        currentRoom.roomCode,
        nextRoom
      ).catch((err) => {
        console.warn('Failed to start next online round:', err);
      });
    }
  }, [clearScheduledTimers, resetDiceRollVisuals]);

  const handleRematch = useCallback(() => {
    const currentRoom = roomRef.current;
    if (currentRoom.opponent === 'online' && (currentRoom.stake ?? 0) > 0) {
      return;
    }
    clearScheduledTimers();
    setMatchRatingFeedback(null);
    aiRunningTurnRef.current = null;
    recordedMatchIdRef.current = null;
    timeoutClaimedKeyRef.current = null;
    lastOpeningRollKeyRef.current = null;
    lastDiceRollKeyRef.current = null;
    resetDiceRollVisuals();
    setSelectedSource(null);
    const nextRoom = startRematchInRoom(currentRoom, Date.now());
    setRoundResetNonce((n) => n + 1);
    roomRef.current = nextRoom;
    setRoom(nextRoom);
    setNowMs(Date.now());

    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      void pushTableNextRoundOrRematch(
        transportRef.current,
        currentRoom.roomCode,
        nextRoom
      ).catch((err) => {
        console.warn('Failed to start online rematch:', err);
      });
    }
  }, [clearScheduledTimers, resetDiceRollVisuals]);

  const submitForfeitResolution = useCallback(
    async (roomCode: string, forfeitedRoom: RoomState) => {
      if (isSubmittingForfeitRef.current) return;
      isSubmittingForfeitRef.current = true;
      setIsSubmittingForfeit(true);
      setSurrenderSyncError(null);
      pendingSurrenderRoomRef.current = forfeitedRoom;
      try {
        const res = await pushTableRoundResolution(
          transportRef.current,
          roomCode,
          forfeitedRoom
        );
        if (res?.alreadyFinished) {
          console.info('[surrender] Match already finished on server:', res.serverStatus);
        }
        pendingSurrenderRoomRef.current = null;
        setSurrenderSyncError(null);
        setOnlineError(null);
      } catch (err) {
        console.warn('Failed to push match surrender (kept result screen open):', err);
        const message = isPermissionDeniedError(err)
          ? 'Не удалось сохранить сдачу партии (permission-denied). Нажмите «Повторить».'
          : 'Не удалось синхронизировать сдачу партии с сервером. Нажмите «Повторить».';
        setSurrenderSyncError(message);
        setOnlineError(message);
      } finally {
        isSubmittingForfeitRef.current = false;
        setIsSubmittingForfeit(false);
      }
    },
    [setOnlineError]
  );

  const handleRetrySurrenderSync = useCallback(() => {
    const targetRoom = pendingSurrenderRoomRef.current;
    if (!targetRoom || !targetRoom.roomCode) return;
    void submitForfeitResolution(targetRoom.roomCode, targetRoom);
  }, [submitForfeitResolution]);

  const executeSurrenderMatch = useCallback(() => {
    if (isSubmittingForfeitRef.current) return;
    setSurrenderChoiceOpen(false);
    const currentRoom = roomRef.current;
    if (currentRoom.status !== 'playing') {
      // Match already finished on server — keep/open result screen without rewriting
      return;
    }
    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    lastOpeningRollKeyRef.current = null;
    lastDiceRollKeyRef.current = null;
    pendingMoveRef.current = null;
    setPendingMove(null);
    resetDiceRollVisuals();
    setSelectedSource(null);
    const surrenderingSide =
      currentRoom.opponent === 'online'
        ? currentRoom.localSide ?? 'white'
        : currentRoom.opponent === 'local'
        ? currentRoom.boardState.currentPlayer
        : currentRoom.localSide ?? 'white';

    const forfeitedBase = forfeitMatchByLeave(currentRoom, surrenderingSide);
    const forfeited: RoomState =
      currentRoom.opponent === 'online' && currentRoom.roomCode
        ? {
            ...forfeitedBase,
            rematchOffer: {
              votes: { white: null, black: null },
              expiresAtMs: Date.now() + REMATCH_OFFER_TIMEOUT_MS,
              outcome: 'pending',
              nextRoomCode: null,
            },
          }
        : forfeitedBase;

    roomRef.current = forfeited;
    setRoom(forfeited);
    setNowMs(Date.now());

    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      void submitForfeitResolution(currentRoom.roomCode, forfeited);
    }
  }, [clearScheduledTimers, resetDiceRollVisuals, submitForfeitResolution]);

  const executeSurrenderRound = useCallback(() => {
    setSurrenderChoiceOpen(false);
    const currentRoom = roomRef.current;
    if (currentRoom.status !== 'playing') return;
    const surrenderingSide =
      currentRoom.opponent === 'online'
        ? currentRoom.localSide ?? 'white'
        : currentRoom.opponent === 'local'
        ? currentRoom.boardState.currentPlayer
        : currentRoom.localSide ?? 'white';

    clearScheduledTimers();
    aiRunningTurnRef.current = null;
    lastOpeningRollKeyRef.current = null;
    lastDiceRollKeyRef.current = null;
    resetDiceRollVisuals();
    setSelectedSource(null);

    const roundResolution = surrenderCurrentRound(currentRoom, surrenderingSide);
    if (roundResolution.status === 'match_over') {
      executeSurrenderMatch();
      return;
    }

    const awardedPoints = roundResolution.lastRoundResult?.pointsAwarded ?? 1;
    const nextRoom = startNextRoundInRoom(roundResolution, Date.now());
    setRoundResetNonce((n) => n + 1);
    roomRef.current = nextRoom;
    setRoom(nextRoom);
    setNowMs(Date.now());
    setRoundNotice(`Раунд сдан (+${awardedPoints} сопернику) · Раунд ${nextRoom.roundNumber}`);

    // Never record rating/stats when surrendering a single round.
    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      void pushTableNextRoundOrRematch(
        transportRef.current,
        currentRoom.roomCode,
        nextRoom
      ).catch((err) => {
        console.warn('Failed to sync surrendered round transition:', err);
      });
    }
  }, [clearScheduledTimers, executeSurrenderMatch, resetDiceRollVisuals]);

  const handleSurrender = useCallback(() => {
    const currentRoom = roomRef.current;
    if (screen !== 'playing' || currentRoom.status !== 'playing') return;
    const surrenderingSide =
      currentRoom.opponent === 'online'
        ? currentRoom.localSide ?? 'white'
        : currentRoom.opponent === 'local'
        ? currentRoom.boardState.currentPlayer
        : currentRoom.localSide ?? 'white';

    if (canSurrenderRoundOnly(currentRoom, surrenderingSide)) {
      setSurrenderChoiceOpen(true);
      return;
    }

    executeSurrenderMatch();
  }, [executeSurrenderMatch, screen]);

  const handleSendReaction = useCallback((emoji: string) => {
    const currentRoom = roomRef.current;
    if (screen !== 'playing') return;
    const localSide: Player = currentRoom.localSide ?? 'white';
    const reaction = createPlayerReaction(emoji, Date.now());
    const nextRoom: RoomState = {
      ...currentRoom,
      reactions: {
        ...(currentRoom.reactions ?? {}),
        [localSide]: reaction,
      },
    };
    roomRef.current = nextRoom;
    setRoom(nextRoom);

    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      void sendTableReaction(
        transportRef.current,
        currentRoom.roomCode,
        localSide,
        reaction
      ).catch((err) => {
        console.warn('Failed to send reaction:', err);
      });
    }
  }, [screen]);

  const handleRematchVote = useCallback(
    async (vote: 'yes' | 'no') => {
      const currentRoom = roomRef.current;
      if (
        currentRoom.opponent !== 'online' ||
        currentRoom.status !== 'match_over' ||
        !currentRoom.roomCode
      ) {
        return;
      }
      const localSide: Player = currentRoom.localSide ?? 'white';
      setRematchBusy(true);
      try {
        const updated = await voteTableRematch(
          lobbyTransport,
          currentRoom.roomCode,
          localSide,
          vote,
          Date.now()
        );
        if (updated) {
          const nextRoom = firestoreDocToRoomState(updated, currentActorId);
          roomRef.current = nextRoom;
          setRoom(nextRoom);
          setNowMs(Date.now());
          if (updated.status === 'playing') {
            clearScheduledTimers();
            resetDiceRollVisuals();
            setSelectedSource(null);
            setMatchRatingFeedback(null);
            recordedMatchIdRef.current = null;
            timeoutClaimedKeyRef.current = null;
          }
        }
      } catch (err) {
        console.error('Failed to submit rematch vote:', err);
        setOnlineError('Не удалось отправить ответ на реванш.');
      } finally {
        setRematchBusy(false);
      }
    },
    [clearScheduledTimers, currentActorId, lobbyTransport, resetDiceRollVisuals]
  );

  const handleSaveProfile = useCallback(
    (updated: PlayerProfile) => {
      const targetId =
        authUser && !isTelegramActorId(currentActorId) ? authUser.uid : currentActorId;
      const normalized: PlayerProfile = {
        ...updated,
        id: targetId,
        email:
          authUser && !isTelegramActorId(currentActorId)
            ? authUser.email?.trim() || ''
            : updated.email,
      };
      if (!authUser || cloudProfileSynced) {
        savePlayerProfile(normalized);
      }
      const tgUser = getTelegramUserContext();
      if (tgUser) saveTelegramLocalProfile(tgUser.id, normalized);
      profileRef.current = normalized;
      setProfile(normalized);
      setRoom((prev) => syncProfileToRoom(prev, normalized));
      if (authUser) {
        void saveCloudUserProfile(targetId, normalized, {
          email: authUser.email,
          ...(isTelegramActorId(targetId) ? { authUid: authUser.uid } : {}),
          touchSeen: true,
        })
          .then((saved) => {
            if (auth.currentUser?.uid !== authUser.uid) return;
            savePlayerProfile(saved);
            if (tgUser) saveTelegramLocalProfile(tgUser.id, saved);
            profileRef.current = saved;
            setProfile(saved);
            setCloudProfileError(null);
            setCloudProfileSynced(true);
          })
          .catch((err) => {
            if (auth.currentUser?.uid !== authUser.uid) return;
            setCloudProfileSynced(false);
            setCloudProfileError(
              isPermissionDeniedError(err) ? 'permission-denied' : 'sync-error'
            );
            console.error('Failed to update cloud profile:', err);
          });
      }
    },
    [authUser, cloudProfileSynced, currentActorId]
  );

  const handleLanguageChange = useCallback(
    (nextLang: AppLanguage) => {
      const nextProfile: PlayerProfile = {
        ...profileRef.current,
        preferredLanguage: nextLang,
      };
      savePlayerProfile(nextProfile);
      const tgUser = getTelegramUserContext();
      if (tgUser) saveTelegramLocalProfile(tgUser.id, nextProfile);
      setProfile(nextProfile);
      if (authUser) {
        void saveCloudUserProfile(currentActorId, nextProfile, {
          email: authUser.email,
          ...(isTelegramActorId(currentActorId) ? { authUid: authUser.uid } : {}),
          touchSeen: true,
        }).catch((err) => {
          console.error('Failed to sync preferred language:', err);
        });
      }
    },
    [authUser, currentActorId]
  );

  const handleCheckerLanded = useCallback(
    (info: { isHit: boolean; isBearOff: boolean }) => {
      if (mutedRef.current) return;
      if (info.isBearOff) {
        playBearOffSound(false);
      } else if (info.isHit) {
        playCheckerHitSound(false);
      } else {
        playCheckerMoveSound(false);
      }
    },
    []
  );

  const playSoundForOption = useCallback(
    (_option: MoveOption, nextWin: boolean) => {
      if (nextWin) {
        playVictorySound(muted);
      }
    },
    [muted]
  );

  const playSoundForStep = useCallback(
    (_step: MoveStep, nextWin: boolean) => {
      if (nextWin) {
        playVictorySound(muted);
      }
    },
    [muted]
  );

  const isLocalDiceRolling =
    gameState.turnPhase === 'opening_roll'
      ? room.opponent === 'online'
        ? diceRolling || openingDiceRolling[localOnlineSide]
        : diceRolling || openingDiceRolling.white || openingDiceRolling.black
      : diceRolling;

  const handleRollDice = useCallback(() => {
    unlockAudioNow();
    if (isLocalDiceRolling || isBoardAnimating || !canRollNow) {
      return;
    }

    if (gameState.turnPhase === 'opening_roll') {
      const currentRoom = roomRef.current;
      if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
        if (isCommittingMoveRef.current) return;
        const die = rollSingleDie();
        const optimisticBoard = submitOpeningDie(
          currentRoom.boardState,
          localOnlineSide,
          die
        );
        if (optimisticBoard === currentRoom.boardState) {
          return;
        }

        const prevOpeningKey = lastOpeningRollKeyRef.current;
        const prevDiceKey = lastDiceRollKeyRef.current;
        const roomCode = currentRoom.roomCode;

        lastOpeningRollKeyRef.current = buildOpeningRollEventKey(
          roomCode,
          currentRoom.roundNumber,
          optimisticBoard.openingRoll
        );
        if (optimisticBoard.turnPhase === 'moving') {
          lastDiceRollKeyRef.current = buildDiceRollEventKey(
            roomCode,
            currentRoom.roundNumber,
            optimisticBoard
          );
        }

        const expectedStateVersion =
          Math.max(0, Math.round(currentRoom.stateVersion ?? 0)) + 1;
        const pendingEntry = {
          roomCode,
          expectedStateVersion,
          boardState: optimisticBoard,
        };
        pendingMoveRef.current = pendingEntry;
        setPendingMove(pendingEntry);
        isCommittingMoveRef.current = true;
        setIsCommittingMove(true);

        if (optimisticBoard.turnPhase === 'opening_roll') {
          startOpeningDiceAnimation([localOnlineSide], true);
        } else {
          startNormalDiceAnimation(true);
        }

        void submitTableOpeningDie(
          transportRef.current,
          roomCode,
          localOnlineSide,
          die,
          {
            hostUid: currentRoom.hostUid,
            guestUid: currentRoom.guestUid,
            status: currentRoom.status,
          }
        )
          .catch((err) => {
            console.error('Failed to submit online opening die:', err);
            if (pendingMoveRef.current === pendingEntry) {
              lastOpeningRollKeyRef.current = prevOpeningKey;
              lastDiceRollKeyRef.current = prevDiceKey;
              pendingMoveRef.current = null;
              setPendingMove(null);
              resetDiceRollVisuals();
            }
          })
          .finally(() => {
            isCommittingMoveRef.current = false;
            setIsCommittingMove(false);
          });
        return;
      }

      const [wDie, bDie] = rollDicePair();
      if (wDie === bDie) {
        startOpeningDiceAnimation(['white', 'black'], true);
      } else {
        startNormalDiceAnimation(true);
      }
      applyBoardUpdate((prev) => resolveOpeningRollPair(prev, wDie, bDie));
      return;
    }

    const [d1, d2] = rollDicePair();
    const currentRoom = roomRef.current;
    const nextBoard = startTurnWithDice(currentRoom.boardState, d1, d2);
    if (currentRoom.opponent === 'online' && currentRoom.roomCode) {
      lastDiceRollKeyRef.current = buildDiceRollEventKey(
        currentRoom.roomCode,
        currentRoom.roundNumber,
        nextBoard
      );
    }
    startNormalDiceAnimation(true);
    applyBoardUpdate((prev) => startTurnWithDice(prev, d1, d2));
  }, [
    applyBoardUpdate,
    canRollNow,
    gameState.turnPhase,
    isBoardAnimating,
    isLocalDiceRolling,
    localOnlineSide,
    resetDiceRollVisuals,
    startNormalDiceAnimation,
    startOpeningDiceAnimation,
  ]);

  const handleExecuteOption = useCallback(
    (option: MoveOption) => {
      unlockAudioNow();
      if (!isHumanTurn || isBoardAnimating || gameState.turnPhase !== 'moving') return;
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
    [
      applyBoardUpdate,
      gameState.turnPhase,
      isBoardAnimating,
      isHumanTurn,
      playSoundForOption,
    ]
  );

  const handleUndo = useCallback(() => {
    unlockAudioNow();
    if (!isHumanTurn || isBoardAnimating || gameState.undoStack.length === 0) return;
    applyBoardUpdate((prev) => undoLastMoveStep(prev));
    setSelectedSource(null);
  }, [
    applyBoardUpdate,
    gameState.undoStack.length,
    isBoardAnimating,
    isHumanTurn,
  ]);

  const handleSelectSource = useCallback(
    (source: number | 'bar') => {
      unlockAudioNow();
      if (!isHumanTurn || isBoardAnimating || gameState.turnPhase !== 'moving') return;
      setSelectedSource((prev) => (prev === source ? null : source));
    },
    [gameState.turnPhase, isBoardAnimating, isHumanTurn]
  );

  // Reset tie state after displaying matching opening dice so players re-roll until a strict winner emerges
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
    const runReset = () => {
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

      resetDiceRollVisuals();
      applyBoardUpdate((prev) => resetOpeningTie(prev));
    };

    const tieResetDelayMs = Math.max(950, diceRollDurationRef.current + 350);
    const id = window.setTimeout(runReset, tieResetDelayMs);
    const retryId = window.setInterval(runReset, Math.max(2400, tieResetDelayMs + 1400));

    return () => {
      window.clearTimeout(id);
      window.clearInterval(retryId);
    };
  }, [
    applyBoardUpdate,
    gameState.openingRoll?.attempt,
    gameState.openingRoll?.isTie,
    gameState.turnPhase,
    resetDiceRollVisuals,
    room.status,
    screen,
  ]);

  // Auto-roll for human turn (or opening roll) when enabled
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'playing' ||
      !autoRoll ||
      !canRollNow ||
      isLocalDiceRolling ||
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
    handleRollDice,
    isLocalDiceRolling,
    profileOpen,
    room.status,
    rulesOpen,
    screen,
  ]);

  // Auto-pass when no_moves — strictly AFTER dice roll animation finishes.
  // Shows the notice in the bottom hint line for 1.35s (1.2-1.5s range), then passes turn.
  useEffect(() => {
    if (
      screen !== 'playing' ||
      room.status !== 'playing' ||
      gameState.turnPhase !== 'no_moves' ||
      diceRolling
    ) {
      setNoMovesNoticeVisible(false);
      return;
    }

    setNoMovesNoticeVisible(true);
    const shouldCommitAutoPass =
      room.opponent !== 'online' ||
      gameState.currentPlayer === (room.localSide ?? 'white');

    if (room.opponent !== 'online') {
      playNoMovesSound(muted);
    }

    if (!shouldCommitAutoPass) {
      return () => {
        setNoMovesNoticeVisible(false);
      };
    }

    const id = window.setTimeout(() => {
      setNoMovesNoticeVisible(false);
      setSelectedSource(null);
      applyBoardUpdate((prev) =>
        prev.turnPhase === 'no_moves' ? confirmTurn(prev) : prev
      );
    }, 1350);
    return () => {
      window.clearTimeout(id);
      setNoMovesNoticeVisible(false);
    };
  }, [
    applyBoardUpdate,
    diceRolling,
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
        startNormalDiceAnimation(true);
        applyBoardUpdate((prev) =>
          prev.turnPhase === 'waiting_roll' && prev.currentPlayer === aiSide
            ? startTurnWithDice(prev, d1, d2)
            : prev
        );
      }, 480);
      return;
    }

    if (
      gameState.turnPhase === 'moving' &&
      aiRunningTurnRef.current !== -gameState.turnNumber
    ) {
      const wonOpeningRoll = aiRunningTurnRef.current !== gameState.turnNumber;
      aiRunningTurnRef.current = -gameState.turnNumber;
      const initialPauseMs = wonOpeningRoll
        ? Math.max(900, diceRollDurationRef.current + 200)
        : Math.max(0, diceRollDurationRef.current - 260);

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

      const aiStepIntervalMs = Math.max(
        460,
        checkerAnimDurationRef.current + 180
      );

      plannedSteps.forEach((step, idx) => {
        scheduleTimer(() => {
          applyBoardUpdate((prev) => {
            if (prev.winInfo || prev.currentPlayer !== aiSide) return prev;
            const next = applyMoveStep(prev, step);
            playSoundForStep(step, Boolean(next.winInfo));
            return next;
          });
        }, initialPauseMs + aiStepIntervalMs * (idx + 1));
      });

      scheduleTimer(() => {
        applyBoardUpdate((prev) => {
          if (prev.winInfo || prev.currentPlayer !== aiSide) return prev;
          return confirmTurn(prev);
        });
      }, initialPauseMs + aiStepIntervalMs * plannedSteps.length + Math.max(380, checkerAnimDurationRef.current + 120));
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
    startNormalDiceAnimation,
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
        setSelectedSource(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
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

  const canClickBoardToRoll =
    canRollNow && !autoRoll && !isLocalDiceRolling && !isBoardAnimating;

  return (
    <div style={appThemeVars as React.CSSProperties}>
      <div
        className={
          screen === 'playing'
            ? 'match-playing-shell h-[var(--tg-viewport-height,100dvh)] max-h-[var(--tg-viewport-height,100dvh)] overflow-hidden overscroll-none touch-none select-none w-full wood-table-bg text-[var(--color-text)] flex flex-col pt-[var(--app-safe-top)] lg:pb-0'
            : isLobbyViewportLocked
              ? 'h-[var(--tg-viewport-height,100dvh)] max-h-[var(--tg-viewport-height,100dvh)] overflow-hidden overscroll-none w-full wood-table-bg text-[var(--color-text)] flex flex-col pt-[var(--app-safe-top)] pb-[var(--app-safe-bottom)]'
              : inMiniApp
                ? 'h-[var(--tg-viewport-height,100dvh)] max-h-[var(--tg-viewport-height,100dvh)] overflow-y-auto overscroll-contain touch-pan-y w-full wood-table-bg text-[var(--color-text)] flex flex-col pt-[var(--app-safe-top)] pb-[var(--app-safe-bottom)]'
                : 'min-h-screen w-full wood-table-bg text-[var(--color-text)] flex flex-col pt-[var(--app-safe-top)] pb-[var(--app-safe-bottom)]'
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
          boardThemeProfiles={boardThemeProfiles}
          skinAssets={activeSkinAssets}
          shopCatalog={shopCatalog}
          shopCloudDocsCount={shopCloudDocsCount}
          shopCloudError={shopCloudError}
          isFirebase={firebaseEnabled}
          onLanguageChange={handleLanguageChange}
          onEconomyConfigUpdated={setEconomyConfig}
          onBoardThemeUpdated={(next) =>
            setBoardThemeProfiles((prev) => ({ ...prev, desktop: next }))
          }
          onBoardThemeProfilesUpdated={setBoardThemeProfiles}
          onShopCatalogUpdated={setShopCatalog}
          onBackToLobby={() => setScreen('lobby')}
        />
      ) : screen === 'account' ? (
        <AccountPage
          profile={profile}
          wallet={wallet}
          transactions={walletTxs}
          rescueStatus={rescueStatus}
          rescueBusy={rescueBusy}
          rescueError={rescueError}
          rescueNotice={rescueNotice}
          adRewardStatus={adRewardStatus}
          adRewardBusy={adRewardBusy}
          adRewardError={adRewardError}
          adRewardNotice={adRewardNotice}
          packBusyId={packBusyId}
          packError={packError}
          packNotice={packNotice}
          initialTab={accountInitialTab}
          authUser={authUser}
          authError={authError}
          cloudProfileSynced={cloudProfileSynced}
          cloudProfileError={cloudProfileError}
          isAdmin={isAdmin}
          busy={regBusy}
          onBack={() => setScreen('lobby')}
          onOpenAdmin={() => setScreen('admin')}
          onOpenShop={() => handleOpenSkinShop('board')}
          onSaveProfile={handleSaveProfile}
          onLanguageChange={handleLanguageChange}
          onClaimRescue={() => void handleClaimRescueRefill()}
          onClaimAdReward={handleClaimAdReward}
          onRequestCoinPack={(pack, method) => void handleRequestCoinPack(pack, method)}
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
          debugInfo={{
            lastSyncMs: lobbyLastSyncMs,
            lastSource: lobbyLastSource,
            queryError: lobbyQueryError,
            joinError: lobbyJoinError,
          }}
          onLanguageChange={handleLanguageChange}
          onOpenAccount={() => {
            setAccountInitialTab('profile');
            setScreen('account');
          }}
          onOpenProfileModal={() => setPlayerProfileModalOpen(true)}
          onOpenWallet={() => {
            setAccountInitialTab('wallet');
            setScreen('account');
          }}
          onOpenBalanceModal={handleOpenBalanceModal}
          onOpenCoinsModal={handleOpenCoinsModal}
          onOpenCreditsModal={handleOpenCreditsModal}
          onOpenShop={() => handleOpenSkinShop('board')}
          onOpenDailyBonus={handleOpenDailyBonus}
          dailyBonusClaimable={dailyBonusStatus.canClaim}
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
        <main
          style={boardLayoutMetrics.cssVars as React.CSSProperties}
          data-board-height-mode={boardLayoutMetrics.isMaxHeightMode ? 'max' : 'custom'}
          className="relative flex-1 min-h-0 w-full max-w-[1140px] mx-auto px-1 py-1 sm:px-2 sm:py-1.5 md:p-3 lg:max-h-[var(--main-lg-max-h,695px)] lg:my-auto flex flex-col lg:flex-row items-stretch gap-1 md:gap-2 lg:gap-4 touch-none overscroll-none"
        >
          {/* Left Desktop Sidebar + Mobile Top/Bottom Panels */}
          <GameSidebar
            room={room}
            paidTimerDisplay={paidTimerDisplay}
            whitePip={whitePip}
            blackPip={blackPip}
            secondsLeft={secondsLeft}
            autoRoll={autoRoll}
            muted={muted}
            canUndo={isHumanTurn && !isBoardAnimating && gameState.undoStack.length > 0}
            canSurrender={room.status === 'playing'}
            onToggleAutoRoll={() => setAutoRoll((prev) => !prev)}
            onToggleMute={() => setMuted((m) => !m)}
            onUndo={handleUndo}
            onSurrender={handleSurrender}
            onOpenProfile={() => setPlayerProfileModalOpen(true)}
            onOpenOpponentProfile={() => setOpponentProfileModalOpen(true)}
            onSendReaction={handleSendReaction}
            onCancelWaiting={() => void handleCancelWaitingTable()}
            waitingBusy={onlineBusy}
          />

          {/* Right Main Zone: Adaptive Board + Status Row + Compact Action Bar */}
          <div className="relative flex-1 min-w-0 min-h-0 flex flex-col justify-between items-center gap-1 md:gap-2">
            {roundNotice && (
              <div
                data-testid="round-surrendered-notice"
                role="status"
                aria-live="polite"
                className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-40 rounded-full border border-[var(--color-accent-border)] bg-[#0b1d17]/95 px-4 py-2 text-xs font-semibold text-[var(--color-accent-bright)] shadow-2xl whitespace-nowrap"
              >
                {roundNotice}
              </div>
            )}
            {onlineError && (
              <div
                className="w-full max-w-[820px] shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#562925] bg-[#2a1513] px-3 py-2 text-xs text-[#f3cbc6] shadow-md"
                data-testid="playing-online-error"
              >
                <span className="flex-1 min-w-[180px]">{onlineError}</span>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {surrenderSyncError && (
                    <button
                      type="button"
                      data-testid="retry-surrender-sync-btn"
                      disabled={isSubmittingForfeit}
                      onClick={handleRetrySurrenderSync}
                      className="px-2.5 py-1 rounded-md border border-[#d4af37]/50 bg-[#1a332a] hover:bg-[#234539] disabled:opacity-60 text-[#f5e7b5] font-semibold whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isSubmittingForfeit ? 'Повтор…' : 'Повторить'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleForceLeaveStuckMatch}
                    className="px-2.5 py-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-[var(--color-text)] font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Выйти в лобби
                  </button>
                </div>
              </div>
            )}
            <div className="flex-1 min-h-0 min-w-0 w-full flex items-center justify-center">
              <BackgammonBoard
                state={gameState}
                viewerSide={room.localSide ?? 'white'}
                theme={effectiveBoardTheme}
                skinAssets={activeSkinAssets}
                layoutMode={activeBoardDevice}
                preferThemeBarWidth={
                  boardThemeProfiles.desktop.barWidthPx !==
                    boardThemeProfiles.mobile.barWidthPx ||
                  boardTheme.barWidthPx !== DEFAULT_BOARD_THEME.barWidthPx
                }
                legalSteps={legalSteps}
                moveOptionsForSelected={moveOptionsForSelected}
                selectedSource={selectedSource}
                isHumanTurn={isHumanTurn}
                diceRolling={diceRolling}
                diceRollNonce={diceRollNonce}
                roundResetNonce={roundResetNonce}
                openingDiceRolling={openingDiceRolling}
                openingDiceNonce={openingDiceNonce}
                canClickBoardToRoll={canClickBoardToRoll}
                onSelectSource={handleSelectSource}
                onExecuteOption={handleExecuteOption}
                onBoardRoll={handleRollDice}
                onAnimatingChange={setIsBoardAnimating}
                onCheckerLanded={handleCheckerLanded}
              />
            </div>

            {/* Desktop Action Bar */}
            <div className="hidden lg:flex w-full max-w-[820px] shrink-0 flex-col">
              <div className="w-full flex items-center justify-between gap-2 px-3 py-1 rounded-lg bg-[var(--color-surface)]/95 border border-[var(--color-border)] shadow-md">
                <div className="min-w-0 flex-1 text-left">
                  {noMovesNoticeVisible ? (
                    <span
                      role="status"
                      aria-live="polite"
                      data-testid="desktop-no-moves-hint"
                      className="text-xs font-semibold text-amber-300"
                    >
                      {t('boardNoMovesBanner')}
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={handleRollDice}
                  disabled={!canRollNow || isLocalDiceRolling || isBoardAnimating}
                  data-testid="roll-dice-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[var(--color-accent)] hover:brightness-110 disabled:bg-[var(--color-surface-elevated)] disabled:text-[var(--color-text-dim)] text-[var(--color-accent-text)] font-bold text-sm transition-all whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                >
                  <Dices className="w-4 h-4" />
                  <span>
                    {room.opponent === 'online' && room.status === 'lobby'
                      ? `${t('waitSlotTitle')}…`
                      : gameState.turnPhase === 'opening_roll'
                      ? t('boardRollBtnOpening')
                      : t('boardRollBtnNormal')}
                  </span>
                </button>
              </div>
            </div>

            {/* Mobile / Telegram Mini App Subtle Bottom Tap-to-Roll Hint */}
            <div
              className="mobile-bottom-hint lg:hidden w-full max-w-[820px] shrink-0 flex items-center justify-center pb-0.5"
              data-testid="mobile-bottom-hint"
            >
              {noMovesNoticeVisible ? (
                <span
                  role="status"
                  aria-live="polite"
                  data-testid="no-moves-bottom-hint"
                  className="w-full py-1 text-[12px] font-semibold text-amber-300 tracking-[0.01em] text-center"
                >
                  {t('boardNoMovesBanner')}
                </span>
              ) : room.opponent === 'online' && room.status === 'lobby' ? (
                <span className="text-[12px] text-white/45 tracking-[0.01em] text-center">
                  {t('turnWaitOpp')}
                </span>
              ) : canRollNow && !isLocalDiceRolling && !isBoardAnimating ? (
                <button
                  type="button"
                  onClick={handleRollDice}
                  data-testid="mobile-tap-roll-hint"
                  className="w-full py-1 text-[12px] font-medium text-white/60 hover:text-white/85 active:scale-[0.99] transition-all text-center cursor-pointer"
                >
                  {t('boardTapScreenToRoll')}
                </button>
              ) : (
                <span className="text-[12px] text-white/30 select-none">&nbsp;</span>
              )}
            </div>
          </div>
        </main>
      )}
      </div>

      <RulesModal
        open={rulesOpen}
        initialMode={screen === 'lobby' ? lobbyConfig.mode : room.mode}
        onClose={() => setRulesOpen(false)}
      />

      <ProfileModal
        open={profileOpen}
        profile={profile}
        cloudProfileSynced={!authUser || cloudProfileSynced}
        cloudProfileError={cloudProfileError}
        onLanguageChange={handleLanguageChange}
        onSave={handleSaveProfile}
        onClose={() => setProfileOpen(false)}
      />

      <PlayerProfileModal
        isOpen={playerProfileModalOpen}
        profile={profile}
        coinsBalance={wallet.balance}
        actorId={currentActorId}
        cloudProfileSynced={!authUser || cloudProfileSynced}
        cloudProfileError={cloudProfileError}
        onOpenBalance={() => handleOpenBalanceModal(null)}
        onEditProfile={() => {
          if (screen === 'playing') {
            setProfileOpen(true);
            return;
          }
          setAccountInitialTab('profile');
          setScreen('account');
        }}
        onClose={() => setPlayerProfileModalOpen(false)}
      />

      <OpponentProfileModal
        isOpen={opponentProfileModalOpen && screen === 'playing'}
        player={
          room.players[(room.localSide ?? 'white') === 'white' ? 'black' : 'white']
        }
        onClose={() => setOpponentProfileModalOpen(false)}
      />

      <DailyBonusModal
        isOpen={dailyBonusOpen}
        status={dailyBonusStatus}
        busy={dailyBonusBusy}
        error={dailyBonusError}
        successMessage={dailyBonusSuccess}
        onClaim={() => void handleClaimDailyBonus()}
        onClose={() => setDailyBonusOpen(false)}
      />

      <CoinsModal
        isOpen={coinsModalOpen}
        shopCoinsBalance={getShopCoinsBalance(wallet)}
        transport={lobbyTransport}
        isTelegramMiniApp={isTelegramMiniApp()}
        orders={coinOrders}
        activeOrder={activeCoinOrder}
        busy={coinOrderBusy}
        error={coinOrderError}
        notice={coinOrderNotice}
        onStartPurchase={handleStartCoinPurchase}
        onCheckOrderStatus={handleCheckCoinOrderStatus}
        onCancelOrder={handleCancelCoinOrder}
        onSelectActiveOrder={setActiveCoinOrder}
        onClose={() => setCoinsModalOpen(false)}
      />

      <CreditsModal
        isOpen={creditsModalOpen}
        roomCreditsBalance={wallet.balance}
        shopCoinsBalance={getShopCoinsBalance(wallet)}
        frozenCredits={wallet.frozen}
        shortageStake={balanceShortageStake}
        exchangePackages={coinToCreditPackages}
        exchangeBusy={exchangeBusy}
        exchangeError={exchangeError}
        exchangeNotice={exchangeNotice}
        adRewardStatus={adRewardStatus}
        adRewardBusy={adRewardBusy}
        adRewardError={adRewardError}
        adRewardNotice={adRewardNotice}
        rescueStatus={rescueStatus}
        rescueBusy={rescueBusy}
        rescueError={rescueError}
        rescueNotice={rescueNotice}
        onExchangeCoinsToCredits={handleExchangeCoinsToCredits}
        onClaimAdReward={handleClaimAdReward}
        onClaimRescue={() => void handleClaimRescueRefill()}
        onOpenBuyCoins={handleOpenCoinsModal}
        onClose={() => setCreditsModalOpen(false)}
      />

      <SkinShopModal
        isOpen={skinShopOpen}
        shopCoinsBalance={getShopCoinsBalance(wallet)}
        roomCreditsBalance={wallet.balance}
        ownedSkinIds={ownedSkinIds}
        equippedSkins={equippedSkins}
        catalog={shopCatalog}
        busy={skinShopBusy}
        error={skinShopError}
        notice={skinShopNotice}
        initialTab={skinShopInitialTab}
        onPurchaseSkin={handlePurchaseSkin}
        onEquipSkin={handleEquipSkin}
        onOpenCoins={handleOpenCoinsModal}
        onClose={() => setSkinShopOpen(false)}
      />

      <SurrenderChoiceModal
        isOpen={surrenderChoiceOpen && screen === 'playing' && room.status === 'playing'}
        isSubmitting={isSubmittingForfeit}
        onSurrenderRound={executeSurrenderRound}
        onSurrenderMatch={executeSurrenderMatch}
        onCancel={() => setSurrenderChoiceOpen(false)}
      />

      {screen === 'playing' &&
        (room.status === 'round_over' ||
          room.status === 'match_over' ||
          room.status === 'abandoned' ||
          room.status === 'cancelled') && (
          <GameOverModal
            room={room}
            syncError={surrenderSyncError}
            syncBusy={isSubmittingForfeit}
            onRetrySync={handleRetrySurrenderSync}
            ratingFeedback={
              matchRatingFeedback &&
              matchRatingFeedback.matchKey ===
                buildMatchRatingReceiptKey(
                  room.roomCode ?? room.roomId,
                  room.roundNumber,
                  room.seriesNumber ?? 1
                )
                ? matchRatingFeedback
                : null
            }
            rematchSecondsLeft={
              room.opponent === 'online' &&
              room.status === 'match_over' &&
              room.winReason === 'surrender' &&
              room.rematchOffer?.expiresAtMs
                ? Math.max(
                    0,
                    Math.ceil((room.rematchOffer.expiresAtMs - nowMs) / 1000)
                  )
                : null
            }
            rematchBusy={rematchBusy}
            onRematchYes={() => {
              void handleRematchVote('yes');
            }}
            onRematchNo={() => {
              void handleRematchVote('no');
            }}
            onNextRound={handleNextRound}
            onRematch={handleRematch}
            onBackToMenu={handleBackToMenu}
          />
        )}
      {reconnectCandidate &&
        screen === 'lobby' &&
        !showSplash &&
        !showRegistrationGate && (() => {
          const rcStatus = classifyActiveRoomForReconnect(
            reconnectCandidate,
            currentActorId
          );
          return (
            <ReconnectMatchModal
              room={firestoreDocToRoomState(reconnectCandidate, currentActorId)}
              busy={reconnectBusy}
              error={reconnectError}
              deadlineMs={
                rcStatus.kind === 'reconnectable' ? rcStatus.deadlineMs : null
              }
              timedSide={
                rcStatus.kind === 'reconnectable' ? rcStatus.timedSide : undefined
              }
              onReconnect={() => {
                void handleReconnectToMatch();
              }}
              onSurrender={() => {
                void handleSurrenderReconnectMatch();
              }}
              onExpired={() => {
                void handleExpireReconnectMatch();
              }}
            />
          );
        })()}
      <SplashScreen visible={showSplash} />
    </div>
  );
}
