import React from 'react';
import { User } from 'firebase/auth';
import {
  BookOpen,
  Cpu,
  Globe,
  LogIn,
  LogOut,
  UserCog,
} from 'lucide-react';
import {
  AIDifficulty,
  GameConfig,
  GameMode,
  PlayerProfile,
  ScoringMode,
  TargetScore,
} from '../game/types';
import { AvatarDisplay } from './AvatarDisplay';
import { CheckerPiece } from './CheckerPiece';

interface TitleScreenProps {
  config: GameConfig;
  profile: PlayerProfile;
  authUser: User | null;
  onChangeConfig: (next: GameConfig) => void;
  onStartGame: () => void;
  onOpenLobby: () => void;
  onSignOutGoogle: () => Promise<void>;
  onOpenAuth: () => void;
  onOpenAccount: () => void;
  onOpenRules: () => void;
}

const TARGET_SCORE_OPTIONS: { value: TargetScore; label: string }[] = [
  { value: 1, label: '1 игра' },
  { value: 3, label: 'До 3' },
  { value: 5, label: 'До 5' },
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  config,
  profile,
  authUser,
  onChangeConfig,
  onStartGame,
  onOpenLobby,
  onSignOutGoogle,
  onOpenAuth,
  onOpenAccount,
  onOpenRules,
}) => {
  const targetScore: TargetScore = config.targetScore ?? 1;
  const scoringMode: ScoringMode = config.scoringMode ?? 'wins';

  const setMode = (mode: GameMode) => onChangeConfig({ ...config, mode });
  const setDifficulty = (aiDifficulty: AIDifficulty) =>
    onChangeConfig({ ...config, aiDifficulty });
  const setTargetScore = (nextTarget: TargetScore) =>
    onChangeConfig({ ...config, targetScore: nextTarget });
  const setScoringMode = (nextScoring: ScoringMode) =>
    onChangeConfig({ ...config, scoringMode: nextScoring });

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
                        <CheckerPiece owner="black" compact />
                        <CheckerPiece owner="black" compact stackLabel="×5" />
                      </div>
                      <div className="absolute bottom-1.5 left-[1%] w-[15%] flex flex-col items-center gap-0.5">
                        <CheckerPiece owner="white" compact />
                        <CheckerPiece owner="white" compact stackLabel="×5" />
                      </div>
                      <div className="absolute top-1.5 right-[18%] w-[15%] flex flex-col items-center gap-0.5">
                        <CheckerPiece owner="white" compact />
                        <CheckerPiece owner="white" compact stackLabel="×3" />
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

                {/* Bar */}
                <div className="wood-frame border-x border-[#593a22] flex flex-col items-center justify-center gap-3">
                  <div className="w-2 h-2 rounded-full bg-[#c99b52]/50" />
                  <div className="w-2 h-2 rounded-full bg-[#c99b52]/50" />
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
            <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-[#49301d] bg-[#1a110b]/95">
              <div className="flex items-center gap-3 min-w-0">
                <AvatarDisplay
                  avatar={profile.avatar}
                  name={profile.name}
                  size="md"
                  activeRing
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="text-sm font-bold text-[#faf2e4] truncate"
                      data-testid="lobby-profile-name"
                    >
                      {profile.name}
                    </span>
                    <span className="text-[11px] font-medium text-[#d4a359] shrink-0">
                      · {authUser ? 'Аккаунт' : 'Гость'}
                    </span>
                  </div>
                  <div className="text-xs text-[#bfa98a] tabular-nums truncate">
                    Рейтинг {profile.rating} · Побед: {profile.stats.wins}/
                    {profile.stats.matchesPlayed}
                    {profile.country ? ` · ${profile.country}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 sm:justify-end">
                {!authUser ? (
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    data-testid="lobby-register-btn"
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#72512f] bg-[#2e1f14] hover:bg-[#3c291b] text-xs font-semibold text-[#f5d597] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Вход / Регистрация</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onSignOutGoogle()}
                    data-testid="lobby-logout-btn"
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#6b342e] bg-[#2d1513] hover:bg-[#3d1c19] text-xs font-semibold text-[#fca5a5] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Выйти</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenAccount}
                  data-testid="lobby-profile-btn"
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#543823] bg-[#261910] hover:bg-[#332216] text-xs font-semibold text-[#f3ead8] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <UserCog className="w-3.5 h-3.5 text-[#e5b869]" />
                  <span>{authUser ? 'Кабинет' : 'Профиль'}</span>
                </button>
              </div>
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
                <div className="grid grid-cols-3 gap-2.5">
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

            {/* Opponent Selector (AI / Open Online Lobby) */}
            <div className="w-full">
              <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                Соперник
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onChangeConfig({ ...config, opponent: 'ai' })}
                  data-opponent-tab="ai"
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border bg-[#362215] border-[#d4a359] text-[#f8f0e0] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Cpu className="w-4 h-4 shrink-0 text-[#d4a359]" />
                  <span>Против ИИ</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenLobby}
                  data-opponent-tab="online"
                  data-testid="open-online-lobby-btn"
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border bg-[#1c130d] border-[#4b3320] hover:border-[#d4a359] text-[#f5d597] hover:bg-[#2a1b12] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Globe className="w-4 h-4 shrink-0 text-[#d4a359]" />
                  <span>Онлайн-лобби</span>
                </button>
              </div>
            </div>

            {/* AI Difficulty Selector */}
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

            {/* Primary CTA & Rules */}
            <div className="w-full pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={onStartGame}
                className="flex-1 min-w-[180px] px-6 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] active:scale-[0.99] text-[#1a1008] font-bold text-base shadow-[0_10px_28px_rgba(212,163,89,0.28)] transition-all whitespace-nowrap cursor-pointer"
              >
                Начать игру с ИИ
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
