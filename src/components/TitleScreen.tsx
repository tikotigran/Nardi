import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Cpu,
  Globe,
  Loader2,
  Play,
  UserCog,
} from 'lucide-react';
import {
  AIDifficulty,
  GameConfig,
  GameMode,
  OnlineRoomStatus,
  OpponentType,
  PlayerProfile,
  ScoringMode,
  TargetScore,
} from '../game/types';
import { generateRoomCode, matchService } from '../services/matchService';
import { AvatarDisplay } from './AvatarDisplay';
import { CheckerPiece } from './CheckerPiece';

interface TitleScreenProps {
  config: GameConfig;
  profile: PlayerProfile;
  onChangeConfig: (next: GameConfig) => void;
  onStartGame: (options?: {
    roomCode?: string;
    onlineSparringBot?: boolean;
  }) => void;
  onOpenRules: () => void;
  onOpenProfile: () => void;
}

const TARGET_SCORE_OPTIONS: { value: TargetScore; label: string }[] = [
  { value: 1, label: '1 игра' },
  { value: 5, label: 'До 5' },
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  config,
  profile,
  onChangeConfig,
  onStartGame,
  onOpenRules,
  onOpenProfile,
}) => {
  const targetScore: TargetScore = config.targetScore ?? 1;
  const scoringMode: ScoringMode = config.scoringMode ?? 'wins';

  const [onlineStatus, setOnlineStatus] = useState<OnlineRoomStatus>('idle');
  const [roomCode, setRoomCode] = useState<string>(() => generateRoomCode());
  const [joinCode, setJoinCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [joinNotice, setJoinNotice] = useState<string | null>(null);

  const quickSearchCancelRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      quickSearchCancelRef.current?.();
    };
  }, []);

  const setMode = (mode: GameMode) => onChangeConfig({ ...config, mode });
  const setOpponent = (opponent: OpponentType) => {
    if (opponent !== 'online') {
      quickSearchCancelRef.current?.();
      quickSearchCancelRef.current = null;
      setOnlineStatus('idle');
      setJoinNotice(null);
    }
    onChangeConfig({ ...config, opponent });
  };
  const setDifficulty = (aiDifficulty: AIDifficulty) =>
    onChangeConfig({ ...config, aiDifficulty });
  const setTargetScore = (nextTarget: TargetScore) =>
    onChangeConfig({ ...config, targetScore: nextTarget });
  const setScoringMode = (nextScoring: ScoringMode) =>
    onChangeConfig({ ...config, scoringMode: nextScoring });

  const handleCreateRoom = () => {
    quickSearchCancelRef.current?.();
    const code = generateRoomCode();
    setRoomCode(code);
    setOnlineStatus('waiting_code');
    setJoinNotice(null);
    setCopiedCode(false);
  };

  const handleQuickSearch = () => {
    quickSearchCancelRef.current?.();
    setJoinNotice(null);
    const code = generateRoomCode();
    setRoomCode(code);
    const sub = matchService.connectQuickMatch(
      {
        mode: config.mode,
        opponent: 'online',
        aiDifficulty: config.aiDifficulty,
        targetScore,
        scoringMode,
        profile,
      },
      (status) => setOnlineStatus(status)
    );
    quickSearchCancelRef.current = sub.cancel;
  };

  const handleCancelSearch = () => {
    quickSearchCancelRef.current?.();
    quickSearchCancelRef.current = null;
    setOnlineStatus('idle');
  };

  const handleCopyCode = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(roomCode);
      }
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCopiedCode(true);
    }
  };

  const handleJoinByCode = () => {
    const clean = joinCode.trim().toUpperCase();
    if (clean.length < 4) {
      setJoinNotice('Введите корректный код комнаты (например, NRD-4K9A)');
      return;
    }
    setRoomCode(clean);
    setOnlineStatus('waiting_code');
    setJoinNotice(`Комната ${clean} подключена. Сервер онлайн-матчей в режиме ожидания.`);
  };

  return (
    <main className="min-h-screen w-full wood-table-bg flex flex-col justify-between px-4 py-5 sm:px-8 sm:py-7">
      <div className="flex-1 flex items-center justify-center">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-9 items-center">
          {/* Left: Wooden Centerpiece Board Preview + Crest */}
          <div className="lg:col-span-5 flex flex-col items-center justify-center">
            <div className="flex items-center gap-3.5 mb-5 self-start lg:self-center">
              <svg
                viewBox="0 0 56 56"
                className="w-11 h-11 shrink-0"
                aria-hidden="true"
              >
                <rect
                  x="2"
                  y="2"
                  width="52"
                  height="52"
                  rx="10"
                  fill="#29180e"
                  stroke="#d4a359"
                  strokeWidth="2"
                />
                <polygon points="12,10 22,10 17,32" fill="#9c4828" />
                <polygon points="34,46 44,46 39,24" fill="#d4a359" />
                <circle
                  cx="28"
                  cy="20"
                  r="6.5"
                  fill="#f3ead8"
                  stroke="#9e8560"
                  strokeWidth="1.2"
                />
                <circle
                  cx="28"
                  cy="36"
                  r="6.5"
                  fill="#1b1411"
                  stroke="#6d5648"
                  strokeWidth="1.2"
                />
              </svg>
              <div>
                <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#f8f0e0] leading-none">
                  НАРДЫ
                </h1>
                <p className="text-xs sm:text-sm text-[#bfa98a] mt-1">
                  Короткие и длинные · Классическая доска
                </p>
              </div>
            </div>

            <div className="w-full max-w-[440px] rounded-2xl p-2.5 sm:p-3 wood-frame shadow-[0_24px_60px_rgba(0,0,0,0.7)] border border-[#5f3d23]">
              <div className="rounded-lg wood-field border border-[#8d6b43] overflow-hidden aspect-[4/3] grid grid-cols-[6fr_1fr_6fr] relative">
                {/* Left 6 columns */}
                <div className="grid grid-cols-6 relative">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div
                      key={`top-l-${i}`}
                      className="relative h-full flex flex-col justify-between py-1"
                    >
                      <svg
                        viewBox="0 0 40 100"
                        preserveAspectRatio="none"
                        className="w-full h-[44%]"
                      >
                        <polygon
                          points="2,0 38,0 20,96"
                          fill={i % 2 === 0 ? '#7d3a20' : '#2d1c12'}
                        />
                      </svg>
                      <svg
                        viewBox="0 0 40 100"
                        preserveAspectRatio="none"
                        className="w-full h-[44%]"
                      >
                        <polygon
                          points="2,100 38,100 20,4"
                          fill={i % 2 === 1 ? '#7d3a20' : '#2d1c12'}
                        />
                      </svg>
                    </div>
                  ))}
                  {config.mode === 'short' ? (
                    <>
                      <div className="absolute top-1.5 left-[1%] w-[15%] flex flex-col items-center gap-0.5">
                        <CheckerPiece owner="white" compact />
                        <CheckerPiece owner="white" compact />
                        <CheckerPiece owner="white" compact stackLabel="×5" />
                      </div>
                      <div className="absolute bottom-1.5 left-[1%] w-[15%] flex flex-col items-center gap-0.5">
                        <CheckerPiece owner="black" compact />
                        <CheckerPiece owner="black" compact stackLabel="×5" />
                      </div>
                    </>
                  ) : (
                    <div className="absolute bottom-1.5 left-[1%] w-[15%] flex flex-col items-center gap-0.5">
                      <CheckerPiece owner="black" compact />
                      <CheckerPiece owner="black" compact />
                      <CheckerPiece owner="black" compact stackLabel="×15" />
                    </div>
                  )}
                </div>

                {/* Center Bar */}
                <div className="wood-bar border-x border-[#1c0f08] flex flex-col items-center justify-center gap-3">
                  <div className="w-1.5 h-6 rounded-full bg-[#b98947]/65" />
                  <div className="w-1.5 h-6 rounded-full bg-[#b98947]/65" />
                </div>

                {/* Right 6 columns */}
                <div className="grid grid-cols-6 relative">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div
                      key={`top-r-${i}`}
                      className="relative h-full flex flex-col justify-between py-1"
                    >
                      <svg
                        viewBox="0 0 40 100"
                        preserveAspectRatio="none"
                        className="w-full h-[44%]"
                      >
                        <polygon
                          points="2,0 38,0 20,96"
                          fill={i % 2 === 0 ? '#7d3a20' : '#2d1c12'}
                        />
                      </svg>
                      <svg
                        viewBox="0 0 40 100"
                        preserveAspectRatio="none"
                        className="w-full h-[44%]"
                      >
                        <polygon
                          points="2,100 38,100 20,4"
                          fill={i % 2 === 1 ? '#7d3a20' : '#2d1c12'}
                        />
                      </svg>
                    </div>
                  ))}
                  {config.mode === 'short' ? (
                    <>
                      <div className="absolute top-1.5 right-[1%] w-[15%] flex flex-col items-center gap-0.5">
                        <CheckerPiece owner="white" compact />
                        <CheckerPiece owner="white" compact />
                      </div>
                      <div className="absolute bottom-1.5 left-[1%] w-[15%] flex flex-col items-center gap-0.5">
                        <CheckerPiece owner="white" compact />
                        <CheckerPiece owner="white" compact stackLabel="×5" />
                      </div>
                      <div className="absolute bottom-1.5 right-[1%] w-[15%] flex flex-col items-center gap-0.5">
                        <CheckerPiece owner="black" compact />
                        <CheckerPiece owner="black" compact />
                      </div>
                    </>
                  ) : (
                    <div className="absolute top-1.5 right-[1%] w-[15%] flex flex-col items-center gap-0.5">
                      <CheckerPiece owner="white" compact />
                      <CheckerPiece owner="white" compact />
                      <CheckerPiece owner="white" compact stackLabel="×15" />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right: Player Profile Card + Match Configuration */}
          <div className="lg:col-span-7 flex flex-col items-start max-w-xl mx-auto lg:mx-0 w-full space-y-4">
            {/* Compact Player Profile Bar */}
            <div className="w-full flex items-center justify-between gap-3 p-3 rounded-xl border border-[#49301d] bg-[#1a110b]/95">
              <div className="flex items-center gap-3 min-w-0">
                <AvatarDisplay
                  avatar={profile.avatar}
                  name={profile.name}
                  size="md"
                  activeRing
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#faf2e4] truncate" data-testid="lobby-profile-name">
                    {profile.name}
                  </div>
                  <div className="text-xs text-[#bfa98a] tabular-nums truncate">
                    Рейтинг {profile.rating} · Побед: {profile.stats.wins}/
                    {profile.stats.matchesPlayed}
                    {profile.country ? ` · ${profile.country}` : ''}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenProfile}
                data-testid="lobby-profile-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#543823] bg-[#261910] hover:bg-[#332216] text-xs font-semibold text-[#f3ead8] transition-colors shrink-0 cursor-pointer"
              >
                <UserCog className="w-3.5 h-3.5 text-[#e5b869]" />
                <span>Профиль</span>
              </button>
            </div>

            {/* Game Mode Selector */}
            <div className="w-full">
              <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                Режим игры
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMode('short')}
                  className={`px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    config.mode === 'short'
                      ? 'bg-[#362215] border-[#d4a359] text-[#f8f0e0]'
                      : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:border-[#6e4b31] hover:text-[#f3ead8]'
                  }`}
                >
                  <div className="text-sm font-semibold">Короткие нарды</div>
                  <div className="text-xs opacity-75 truncate">
                    Со сбиванием шашек
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('long')}
                  className={`px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    config.mode === 'long'
                      ? 'bg-[#362215] border-[#d4a359] text-[#f8f0e0]'
                      : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:border-[#6e4b31] hover:text-[#f3ead8]'
                  }`}
                >
                  <div className="text-sm font-semibold">Длинные нарды</div>
                  <div className="text-xs opacity-75 truncate">
                    В одном направлении
                  </div>
                </button>
              </div>
            </div>

            {/* Match Format & Scoring Mode */}
            <div className="w-full space-y-3">
              <div>
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  Формат матча
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {TARGET_SCORE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setTargetScore(opt.value)}
                      data-target-score={opt.value}
                      className={`px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        targetScore === opt.value
                          ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                          : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:text-[#f3ead8]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  Подсчёт очков в серии
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={targetScore === 1}
                    onClick={() => setScoringMode('wins')}
                    data-scoring-mode="wins"
                    className={`px-3 py-2 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                      targetScore === 1
                        ? 'opacity-45 bg-[#18100b] border-[#2f2015] text-[#8d765c] cursor-not-allowed'
                        : scoringMode === 'wins'
                        ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4] cursor-pointer'
                        : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:text-[#f3ead8] cursor-pointer'
                    }`}
                  >
                    По победам (1 очко)
                  </button>
                  <button
                    type="button"
                    disabled={targetScore === 1}
                    onClick={() => setScoringMode('points')}
                    data-scoring-mode="points"
                    className={`px-3 py-2 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                      targetScore === 1
                        ? 'opacity-45 bg-[#18100b] border-[#2f2015] text-[#8d765c] cursor-not-allowed'
                        : scoringMode === 'points'
                        ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4] cursor-pointer'
                        : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:text-[#f3ead8] cursor-pointer'
                    }`}
                  >
                    Обычная / Марс (1 / 2 очка)
                  </button>
                </div>
              </div>
            </div>

            {/* Opponent Selector (AI / Online) */}
            <div className="w-full">
              <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                Соперник
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setOpponent('ai')}
                  data-opponent-tab="ai"
                  className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    config.opponent === 'ai'
                      ? 'bg-[#362215] border-[#d4a359] text-[#f8f0e0]'
                      : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:border-[#6e4b31] hover:text-[#f3ead8]'
                  }`}
                >
                  <Cpu className="w-4 h-4 shrink-0 text-[#d4a359]" />
                  <span>Против ИИ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpponent('online')}
                  data-opponent-tab="online"
                  className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    config.opponent === 'online'
                      ? 'bg-[#362215] border-[#d4a359] text-[#f8f0e0]'
                      : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:border-[#6e4b31] hover:text-[#f3ead8]'
                  }`}
                >
                  <Globe className="w-4 h-4 shrink-0 text-[#d4a359]" />
                  <span>Онлайн</span>
                </button>
              </div>
            </div>

            {/* AI Difficulty Selector */}
            {config.opponent === 'ai' && (
              <div className="w-full">
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  Сложность ИИ
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setDifficulty('easy')}
                    className={`px-4 py-2 rounded-xl border text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      config.aiDifficulty === 'easy'
                        ? 'bg-[#2c1c12] border-[#d4a359] text-[#f8f0e0]'
                        : 'bg-[#1a110c] border-[#382518] text-[#bca587] hover:text-[#f3ead8]'
                    }`}
                  >
                    Лёгкий
                  </button>
                  <button
                    type="button"
                    onClick={() => setDifficulty('medium')}
                    className={`px-4 py-2 rounded-xl border text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      config.aiDifficulty === 'medium'
                        ? 'bg-[#2c1c12] border-[#d4a359] text-[#f8f0e0]'
                        : 'bg-[#1a110c] border-[#382518] text-[#bca587] hover:text-[#f3ead8]'
                    }`}
                  >
                    Средний
                  </button>
                </div>
              </div>
            )}

            {/* Online Room / Quick Search Panel */}
            {config.opponent === 'online' && (
              <div
                className="w-full rounded-xl border border-[#4a321f] bg-[#19100b] p-3.5 space-y-3"
                data-testid="online-lobby-panel"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#e5b869]">
                    {onlineStatus === 'searching'
                      ? 'Поиск соперника в очереди…'
                      : onlineStatus === 'waiting_code'
                      ? `Комната ${roomCode} · ожидание игрока`
                      : 'Онлайн-комната (локальный предпросмотр)'}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCreateRoom}
                      className="px-2.5 py-1.5 rounded-lg border border-[#4e3421] bg-[#271a11] hover:bg-[#342317] text-xs font-semibold text-[#f3ead8] cursor-pointer"
                    >
                      Создать комнату
                    </button>
                    {onlineStatus === 'searching' ? (
                      <button
                        type="button"
                        onClick={handleCancelSearch}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#6b342e] bg-[#311714] text-xs font-semibold text-[#fca5a5] cursor-pointer"
                      >
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Отмена</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleQuickSearch}
                        className="px-2.5 py-1.5 rounded-lg border border-[#5d4024] bg-[#342214] hover:bg-[#432c19] text-xs font-semibold text-[#f5d597] cursor-pointer"
                      >
                        Быстрый поиск
                      </button>
                    )}
                  </div>
                </div>

                {/* Room Code Copy & Join */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#120b07] border border-[#3a2618]">
                    <span className="font-mono-tabular text-xs font-bold text-[#faf2e4] tracking-wider">
                      {roomCode}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#d4a359] hover:text-[#f1cb88] cursor-pointer"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Скопировано</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Код</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="Код (NRD-...)"
                      maxLength={10}
                      className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-[#120b07] border border-[#3a2618] text-xs font-mono-tabular text-[#faf2e4] placeholder:text-[#7c644c] focus:outline-none focus:border-[#d4a359]"
                    />
                    <button
                      type="button"
                      onClick={handleJoinByCode}
                      className="px-2.5 py-2 rounded-lg border border-[#4e3421] bg-[#271a11] hover:bg-[#342317] text-xs font-semibold text-[#f3ead8] shrink-0 cursor-pointer"
                    >
                      Войти
                    </button>
                  </div>
                </div>

                {joinNotice && (
                  <p className="text-[11px] text-[#cbb699]">{joinNotice}</p>
                )}

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#2f1f14] text-[11px] text-[#9e8669]">
                  <span>Для игры без ожидания запустите спарринг-бота в этой комнате.</span>
                  <button
                    type="button"
                    onClick={() =>
                      onStartGame({ roomCode, onlineSparringBot: true })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2e1f14] hover:bg-[#3b281a] border border-[#614228] text-[#f5d597] font-semibold shrink-0 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>С ботом</span>
                  </button>
                </div>
              </div>
            )}

            {/* Primary CTA & Rules */}
            <div className="w-full pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={() =>
                  onStartGame(
                    config.opponent === 'online'
                      ? { roomCode, onlineSparringBot: true }
                      : undefined
                  )
                }
                className="flex-1 min-w-[180px] px-6 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] active:scale-[0.99] text-[#1a1008] font-bold text-base shadow-[0_10px_28px_rgba(212,163,89,0.28)] transition-all whitespace-nowrap cursor-pointer"
              >
                {config.opponent === 'online'
                  ? 'Начать матч в комнате'
                  : 'Начать игру'}
              </button>
              <button
                type="button"
                onClick={onOpenRules}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#4c3320] bg-[#1e140e] hover:bg-[#2a1c13] text-[#e5d6c0] font-semibold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-[#d4a359]" />
                <span>Правила</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom flat control hint */}
      <div className="text-center text-xs text-[#9c8467] pt-3">
        Enter — начать игру · R — бросить кубики · Z — отменить ход
      </div>
    </main>
  );
};
