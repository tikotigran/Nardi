export type GameMode = 'short' | 'long';
export type Player = 'white' | 'black';
export type OpponentType = 'ai' | 'local' | 'online';
export type AIDifficulty = 'easy' | 'medium' | 'hard';
export type TargetScore = 1 | 3 | 5;
export type ScoringMode = 'wins' | 'points';
export type TableColorChoice = 'auto' | 'white' | 'black';
export type LobbyModeFilter = 'all' | 'short' | 'long';
export type LobbyTransportKind = 'firebase' | 'local-tabs';
export type AppLanguage = 'hy' | 'ru' | 'fr' | 'en';

export type PresetAvatarId =
  | 'crown'
  | 'knight'
  | 'dice'
  | 'owl'
  | 'lion'
  | 'falcon'
  | 'lotus'
  | 'compass';

export type PlayerAvatar =
  | { type: 'preset'; id: PresetAvatarId }
  | { type: 'custom'; dataUrl: string };

export interface PlayerStats {
  matchesPlayed: number;
  wins: number;
  losses: number;
  marsWins: number;
  marsLosses?: number;
  roundsPlayed?: number;
  currentStreak: number;
  bestStreak: number;
}

export interface ModeWinLossStats {
  gamesPlayed: number;
  wins: number;
  losses: number;
  marsWins?: number;
  marsLosses?: number;
  roundsPlayed?: number;
  currentWinStreak: number;
  bestWinStreak: number;
}

export interface PlayerModeStats {
  short: ModeWinLossStats;
  long: ModeWinLossStats;
}

export interface PlayerProfile {
  id: string;
  name: string;
  country: string;
  email?: string;
  preferredMode?: GameMode;
  preferredLanguage?: AppLanguage;
  avatar: PlayerAvatar;
  rating: number;
  stats: PlayerStats;
  gamesPlayed?: number;
  wins?: number;
  losses?: number;
  currentWinStreak?: number;
  bestWinStreak?: number;
  modeStats?: PlayerModeStats;
  lastRatedRoomCode?: string | null;
  lastRatedMatchKey?: string | null;
  activeMatchId?: string | null;
  coinsBalance?: number;
  shopCoinsBalance?: number;
  equippedBoardSkinId?: string | null;
  equippedCheckerSkinId?: string | null;
  equippedDiceSkinId?: string | null;
  initial1000Granted?: boolean;
  initial1000GrantedAtMs?: number | null;
  dailyBonusStreak?: number;
  lastDailyBonusClaimAtMs?: number | null;
  lastRescueClaimAtMs?: number | null;
  lastAdRewardClaimAtMs?: number | null;
  adRewardDailyCount?: number;
  adRewardDailyKey?: string | null;
  isBanned?: boolean;
  bannedReason?: string | null;
  telegramId?: number | string | null;
  authUid?: string | null;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  languageCode?: string | null;
  provider?: string | null;
  createdAtMs?: number;
  lastLoginAtMs?: number;
  lastSeenAtMs?: number | null;
}

export interface PointData {
  owner: Player | null;
  count: number;
}

export interface DieSlot {
  value: number;
  used: boolean;
}

export interface MoveStep {
  from: number | 'bar';
  to: number | 'off';
  dieValue: number;
  dieSlotIndex: number;
  isHit: boolean;
}

export interface MoveOption {
  from: number | 'bar';
  to: number | 'off';
  steps: MoveStep[];
  totalDieValue: number;
  hitsCount: number;
}

export interface TurnSnapshot {
  points: PointData[];
  bar: Record<Player, number>;
  borneOff: Record<Player, number>;
  diceSlots: DieSlot[];
  headMovesThisTurn: number;
  lastMove: MoveStep | null;
}

export type VictoryRank = 'oin' | 'mars';

export interface WinInfo {
  winner: Player;
  rank: VictoryRank;
  loserBorneOff: number;
  loserPipCount: number;
}

export interface OpeningRollState {
  whiteDie: number | null;
  blackDie: number | null;
  isTie: boolean;
  attempt: number;
}

export type TurnPhase =
  | 'opening_roll'
  | 'waiting_roll'
  | 'moving'
  | 'no_moves'
  | 'game_over';

export interface GameConfig {
  mode: GameMode;
  opponent: OpponentType;
  aiDifficulty: AIDifficulty;
  targetScore?: TargetScore;
  scoringMode?: ScoringMode;
}

export interface GameState {
  config: GameConfig;
  points: PointData[]; // 1-indexed: length 25 (indices 1..24)
  bar: Record<Player, number>;
  borneOff: Record<Player, number>;
  currentPlayer: Player;
  turnPhase: TurnPhase;
  dice: [number, number] | null;
  diceSlots: DieSlot[];
  diceSeed?: number | null;
  moveSeq?: number;
  openingRoll?: OpeningRollState | null;
  isFirstTurnForPlayer: Record<Player, boolean>;
  headMovesThisTurn: number;
  undoStack: TurnSnapshot[];
  turnNumber: number;
  lastMove: MoveStep | null;
  winInfo: WinInfo | null;
}

export interface MatchPlayer {
  id: string;
  side: Player;
  name: string;
  country?: string;
  avatar: PlayerAvatar;
  rating: number;
  isBot: boolean;
}

export interface RoundResult {
  roundNumber: number;
  winner: Player;
  rank: VictoryRank;
  pointsAwarded: number;
  bySurrender: boolean;
  byTimeout?: boolean;
  loserBorneOff: number;
}

export type OnlineRoomStatus =
  | 'idle'
  | 'searching'
  | 'waiting_code'
  | 'connected'
  | 'disconnected';

export type RoomMatchStatus =
  | 'lobby'
  | 'playing'
  | 'round_over'
  | 'match_over'
  | 'abandoned'
  | 'cancelled';

export type MatchWinReason = 'board_win' | 'surrender' | 'timeout' | null;

export type ShopCurrency = 'coins' | 'credits';
export type SkinCategory = 'board' | 'checkers' | 'dice';

export interface OwnedSkinDoc {
  skinId: string;
  uid: string;
  category: SkinCategory;
  currency: 'coins';
  priceCoins: number;
  txId: string;
  purchasedAt?: unknown;
  purchasedAtMs?: number;
}

export interface EquippedSkinsState {
  board: string;
  checkers: string;
  dice: string;
}

export interface ShopItemDoc {
  id: string;
  category: SkinCategory;
  name: string;
  description: string;
  priceCoins: number;
  currency: 'coins';
  isActive: boolean;
  sortOrder: number;
  previewImageUrl?: string;
  isDefault?: boolean;
  boardPatch?: Partial<
    Pick<
      BoardThemeConfig,
      | 'frameColor'
      | 'barColor'
      | 'grooveColor'
      | 'fieldColor'
      | 'evenPointColor'
      | 'oddPointColor'
      | 'pointBorderColor'
    >
  >;
  checkerStyle?: CheckerStyle;
  checkerColors?: Partial<
    Pick<
      BoardThemeConfig,
      | 'whiteCheckerColor'
      | 'whiteCheckerInnerColor'
      | 'blackCheckerColor'
      | 'blackCheckerInnerColor'
    >
  >;
  diceStyle?: DiceStyle;
  previewSwatches?: [string, string, string];
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtMs?: number;
  updatedAtMs?: number;
  updatedBy?: string | null;
}

export type WalletTransactionType =
  | 'initial_bonus'
  | 'initial_1000_migration'
  | 'daily_bonus'
  | 'rescue_refill'
  | 'faucet'
  | 'stake_lock'
  | 'stake_refund'
  | 'win'
  | 'loss'
  | 'rake'
  | 'admin_adjustment'
  | 'deposit_confirm'
  | 'withdraw_hold'
  | 'withdraw_paid'
  | 'withdraw_refund'
  | 'skin_purchase'
  | 'currency_exchange'
  | 'coins_to_credits_exchange'
  | 'ad_reward'
  | 'coin_purchase';

export type WalletLastAction =
  | 'init'
  | 'initial_1000_migration'
  | 'daily_bonus'
  | 'rescue_refill'
  | 'faucet'
  | 'stake_lock_host'
  | 'stake_lock_guest'
  | 'stake_refund'
  | 'settle_win'
  | 'settle_loss'
  | 'admin_adjustment'
  | 'deposit_confirm'
  | 'withdraw_hold'
  | 'withdraw_paid'
  | 'withdraw_refund'
  | 'skin_purchase'
  | 'exchange_to_coins'
  | 'exchange_to_credits'
  | 'ad_reward'
  | 'coin_purchase';

export type CashierDepositMethod = 'card' | 'apple_pay' | 'google_pay' | 'ton_direct' | 'telegram_stars';
export type CashierSettlementRail = 'ton' | 'usdt' | 'stars';
export type PayoutDestinationType = 'card' | 'ton' | 'usdt';
export type DepositRequestStatus = 'pending' | 'confirmed' | 'rejected';
export type PayoutRequestStatus = 'pending' | 'approved' | 'paid' | 'rejected';

export interface DepositRequestDoc {
  requestId: string;
  uid: string;
  playerName: string;
  playerEmail?: string | null;
  method: CashierDepositMethod;
  settlementRail: CashierSettlementRail;
  amountCoins: number;
  fiatCurrency: 'USD';
  fiatChargeUsd: number;
  gatewayFeeUsd: number;
  estimatedAssetAmount: number;
  estimatedAssetSymbol: 'TON' | 'USDT' | 'STARS';
  tonAddress?: string | null;
  memo?: string | null;
  mode: 'preparatory' | 'demo';
  status: DepositRequestStatus;
  adminNote?: string | null;
  processedByUid?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface PayoutRequestDoc {
  requestId: string;
  uid: string;
  playerName: string;
  playerEmail?: string | null;
  method: PayoutDestinationType;
  destination: string;
  destinationMasked: string;
  amountCoins: number;
  feeCoins: number;
  netCoins: number;
  estimatedAssetAmount: number;
  estimatedAssetSymbol: 'USD' | 'TON' | 'USDT';
  mode: 'preparatory' | 'demo';
  status: PayoutRequestStatus;
  adminNote?: string | null;
  processedByUid?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface WalletDoc {
  uid: string;
  balance: number; // Green credits / banknotes used exclusively for room table stakes
  frozen: number; // Green credits escrowed in active rooms
  shopCoinsBalance?: number; // Yellow coins used exclusively for skin shop purchases
  lastRoomCode: string | null;
  lastRequestId?: string | null;
  lastTxId: string | null;
  lastAction: WalletLastAction;
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedAtMs?: number;
}

export interface WalletTransactionDoc {
  txId: string;
  uid: string;
  type: WalletTransactionType;
  currency?: ShopCurrency;
  amount: number;
  signedDelta: number;
  roomCode: string | null;
  stake: number;
  pot: number;
  rakeAmount: number;
  balanceAfter: number | null;
  shopCoinsBalanceAfter?: number | null;
  itemId?: string | null;
  description: string;
  createdAt?: unknown;
  createdAtMs?: number;
}

export interface PlatformLedgerEntry {
  entryId: string;
  roomCode: string;
  mode: GameMode;
  stake: number;
  pot: number;
  rakePercent: number;
  rakeAmount: number;
  winAmount: number;
  hostUid: string;
  guestUid: string;
  hostName: string;
  guestName: string;
  winnerUid: string;
  winnerName: string;
  winReason: Exclude<MatchWinReason, null>;
  createdAt?: unknown;
  createdAtMs?: number;
}

export interface EconomyConfigDoc {
  rakePercent: number;
  initialBalance: number;
  faucetThreshold: number;
  faucetAmount: number;
  coinToCreditPackages?: import('./economyPackages').CoinToCreditPackage[];
  adRewardCredits?: number;
  adRewardCooldownSec?: number;
  adRewardDailyLimit?: number;
  updatedAt?: unknown;
  updatedAtMs?: number;
  updatedByUid?: string | null;
}

export type CheckerStyle = 'classic' | 'smooth' | 'premium';
export type DiceStyle = 'classic' | 'dark_gold' | 'tactile_3d';
export type DiceAnimationType = 'spin' | 'bounce' | 'shake';

export interface BoardThemeConfig {
  checkerStepPercent: number; // 30..95
  maxStackHeightPercent: number; // 60..95
  checkerSizePercent: number; // 70..105
  firstCheckerOffsetPx: number; // 0..15
  checkerReliefDepth: number; // 0..100
  triangleHeightPercent: number; // 65..90
  triangleCornerRadiusPx: number; // 0..30
  showRailGroove: boolean;
  railGrooveHeightPx: number; // 0..40
  frameWidthPx: number; // 4..24
  barWidthPx: number; // 5..64
  boardBorderRadiusPx: number; // 0..28
  boardMaxHeightPercent: number; // 35..100
  borneOffTrayHeight?: number; // 24..72
  desktopAvatarSizePx?: number; // 40..100
  mobileAvatarSizePx?: number; // 32..72
  showPointNumbers: boolean;
  showMoveBadges?: boolean;
  frameColor: string;
  barColor: string;
  grooveColor: string;
  fieldColor: string;
  evenPointColor: string;
  oddPointColor: string;
  pointBorderColor: string;
  whiteCheckerColor: string;
  whiteCheckerInnerColor: string;
  blackCheckerColor: string;
  blackCheckerInnerColor: string;
  appBgColor: string;
  panelBgColor: string;
  accentColor: string;
  checkerStyle: CheckerStyle;
  diceStyle: DiceStyle;
  diceSizePercent: number; // 60..160
  checkerAnimationDurationMs: number; // 100..1000
  diceAnimationType: DiceAnimationType; // 'spin' | 'bounce' | 'shake'
  diceAnimationDurationMs: number; // 400..2500
  diceSoundUrl: string; // '' | https://... | data:audio/...;base64,...
  checkerSoundUrl: string; // '' | https://... | data:audio/...;base64,...
  updatedAt?: unknown;
  updatedAtMs?: number;
  updatedBy?: string | null;
  updatedByUid?: string | null;
}

export type BoardThemeDevice = 'desktop' | 'mobile';

export interface BoardThemeProfiles {
  desktop: BoardThemeConfig;
  mobile: BoardThemeConfig;
}

export interface AdminDiceRollMeta {
  rollId: string;
  dice: [number, number];
  isDouble: boolean;
  byUid: string;
  atMs: number;
}

export type AdminAuditAction =
  | 'force_dice'
  | 'balance_adjust'
  | 'player_ban'
  | 'player_unban'
  | 'room_force_close'
  | 'economy_update'
  | 'board_theme_update'
  | 'shop_item_update'
  | 'payout_approve'
  | 'payout_paid'
  | 'payout_reject'
  | 'deposit_confirm'
  | 'deposit_reject';

export interface AdminAuditLogEntry {
  logId: string;
  action: AdminAuditAction;
  adminUid: string;
  adminEmail?: string | null;
  targetUid?: string | null;
  roomCode?: string | null;
  details: string;
  metadata?: Record<string, unknown> | null;
  createdAt?: unknown;
  createdAtMs?: number;
}

export interface AdminUserRecord {
  uid: string;
  name: string;
  email: string;
  country: string;
  avatar: PlayerAvatar;
  rating: number;
  stats: PlayerStats;
  isBanned: boolean;
  bannedReason: string | null;
  telegramId?: number | string | null;
  authUid?: string | null;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  languageCode?: string | null;
  provider?: string | null;
  createdAtMs: number | null;
  lastLoginAtMs: number | null;
  lastSeenAtMs?: number | null;
  updatedAtMs: number | null;
}

export interface RoomState {
  roomId: string;
  roomCode: string | null;
  status: RoomMatchStatus;
  onlineStatus: OnlineRoomStatus;
  mode: GameMode;
  opponent: OpponentType;
  aiDifficulty: AIDifficulty;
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
  hostUid?: string;
  guestUid?: string | null;
  localSide?: Player;
  hostSide?: Player;
  colorChoice?: TableColorChoice;
  disconnectedAt?: Partial<Record<Player, number | null>>;
  rematchOffer?: RematchOfferState | null;
  reactions?: Partial<
    Record<Player, { emoji: string; sentAtMs: number; expiresAtMs: number } | null>
  >;
  adminDiceRoll?: AdminDiceRollMeta | null;
  stateVersion?: number;
  moveSeq?: number;
}

export type RematchVote = 'yes' | 'no' | null;

export interface RematchOfferState {
  votes?: Partial<Record<Player, RematchVote>>;
  expiresAtMs?: number | null;
  outcome?: 'pending' | 'accepted' | 'declined' | 'timeout' | null;
  nextRoomCode?: string | null;
}

