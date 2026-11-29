import React from 'react';
import { Dices } from 'lucide-react';
import { GameState, MoveOption, MoveStep, Player } from '../game/types';
import { getBoardViewLayout } from '../game/boardView';
import { CheckerPiece } from './CheckerPiece';
import { DiceTray, DieFace } from './DiceTray';

interface BackgammonBoardProps {
  state: GameState;
  viewerSide?: Player;
  legalSteps: MoveStep[];
  moveOptionsForSelected: MoveOption[];
  selectedSource: number | 'bar' | null;
  isHumanTurn: boolean;
  diceRolling: boolean;
  canClickBoardToRoll: boolean;
  onSelectSource: (source: number | 'bar') => void;
  onExecuteOption: (option: MoveOption) => void;
  onBoardRoll: () => void;
}

export const BackgammonBoard: React.FC<BackgammonBoardProps> = ({
  state,
  viewerSide = 'white',
  legalSteps,
  moveOptionsForSelected,
  selectedSource,
  isHumanTurn,
  diceRolling,
  canClickBoardToRoll,
  onSelectSource,
  onExecuteOption,
  onBoardRoll,
}) => {
  const { points, bar, borneOff, currentPlayer, config, lastMove, turnPhase, openingRoll } =
    state;
  const boardLayout = getBoardViewLayout(config.mode, viewerSide);
  const topSide: Player = boardLayout.topBearOffSide;
  const bottomSide: Player = boardLayout.bottomBearOffSide;

  const legalSources = new Set<number | 'bar'>(legalSteps.map((s) => s.from));

  const getOptionForTarget = (target: number | 'off'): MoveOption | undefined =>
    moveOptionsForSelected.find((opt) => opt.to === target);

  const renderPoint = (pointNum: number, isTop: boolean) => {
    const pt = points[pointNum];
    const isSourceLegal = isHumanTurn && legalSources.has(pointNum);
    const isSelected = selectedSource === pointNum;
    const targetOption = isHumanTurn ? getOptionForTarget(pointNum) : undefined;
    const isTargetLegal = Boolean(targetOption);
    const isOdd = pointNum % 2 === 1;

    const visibleCount = Math.min(pt.count, 5);
    const stackLabel = pt.count > 5 ? `×${pt.count}` : undefined;
    const isLastDest = lastMove?.to === pointNum;

    const isWhiteHead = config.mode === 'long' && pointNum === 24;
    const isBlackHead = config.mode === 'long' && pointNum === 12;

    const handleClick = () => {
      if (!isHumanTurn) return;
      if (targetOption) {
        onExecuteOption(targetOption);
        return;
      }
      if (isSourceLegal) {
        onSelectSource(pointNum);
      }
    };

    const ownerText =
      pt.count > 0
        ? `${pt.count} ${pt.owner === 'white' ? 'бел.' : 'чёрн.'}`
        : 'пусто';

    const ariaLabel = targetOption
      ? `Пункт ${pointNum}: пойти сюда (+${targetOption.totalDieValue})${
          targetOption.hitsCount > 0 ? ', со сбиванием' : ''
        }`
      : isSourceLegal
      ? `Пункт ${pointNum}: ${ownerText}, выбрать для хода`
      : `Пункт ${pointNum}: ${ownerText}`;

    return (
      <button
        key={pointNum}
        type="button"
        onClick={handleClick}
        disabled={!isSourceLegal && !isTargetLegal}
        data-point={pointNum}
        aria-label={ariaLabel}
        className={`relative h-full w-full flex flex-col items-center group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5b869] ${
          isTop ? 'justify-start pt-1.5 pb-1' : 'justify-end pb-1.5 pt-1'
        } ${
          isSourceLegal || isTargetLegal ? 'cursor-pointer' : 'cursor-default'
        }`}
      >
        {/* Point Triangle SVG */}
        <svg
          viewBox="0 0 60 180"
          preserveAspectRatio="none"
          className={`absolute inset-x-0.5 pointer-events-none h-[84%] w-[calc(100%-4px)] ${
            isTop ? 'top-0' : 'bottom-0'
          }`}
        >
          <polygon
            points={isTop ? '4,0 56,0 30,174' : '4,180 56,180 30,6'}
            fill={isOdd ? '#863c20' : '#2c1a10'}
            stroke={isTargetLegal ? '#22c55e' : isSelected ? '#e5b869' : '#1b0f08'}
            strokeWidth={isTargetLegal || isSelected ? '2.5' : '0.8'}
          />
        </svg>

        {/* Point Number & Long-Narde Head Indicator */}
        <span
          className={`relative z-20 font-mono-tabular text-[9px] sm:text-[10px] leading-none px-1 py-0.5 rounded ${
            isTop ? 'mb-1' : 'mt-1 order-last'
          } ${
            isWhiteHead || isBlackHead
              ? 'text-[#f3d193] font-bold bg-[#1c1008]/85'
              : 'text-[#5b3f27]/95 font-semibold bg-[#e5d0ab]/85'
          }`}
        >
          {pointNum}
        </span>

        {/* Checkers Stack */}
        <div
          className={`relative z-10 w-full flex items-center flex-1 overflow-visible ${
            isTop ? 'flex-col justify-start' : 'flex-col-reverse justify-start'
          }`}
        >
          {Array.from({ length: visibleCount }).map((_, idx) => {
            const isTopChecker = idx === visibleCount - 1;
            const overlapMargin =
              visibleCount >= 4
                ? isTop
                  ? idx === 0
                    ? ''
                    : '-mt-2 sm:-mt-2.5'
                  : idx === 0
                  ? ''
                  : '-mb-2 sm:-mb-2.5'
                : isTop
                ? idx === 0
                  ? ''
                  : '-mt-1 sm:-mt-1.5'
                : idx === 0
                ? ''
                : '-mb-1 sm:-mb-1.5';

            return (
              <div
                key={idx}
                className={`w-full flex justify-center ${overlapMargin}`}
              >
                <CheckerPiece
                  owner={pt.owner as Player}
                  stackLabel={isTopChecker ? stackLabel : undefined}
                  isSelectable={isTopChecker && isSourceLegal && !isSelected}
                  isSelected={isTopChecker && isSelected}
                  isLastMoved={isTopChecker && isLastDest}
                />
              </div>
            );
          })}

          {/* Legal Destination Marker (supports single & multi-step totals) */}
          {isTargetLegal && targetOption && (
            <div
              className={`relative z-30 mt-1 mb-1 min-w-[26px] h-6 sm:min-w-[28px] sm:h-7 px-1 rounded-full border-2 flex items-center justify-center text-[10px] font-mono-tabular font-bold shadow-md transition-transform group-hover:scale-110 ${
                targetOption.hitsCount > 0
                  ? 'bg-[#b91c1c]/90 border-[#fca5a5] text-white'
                  : 'bg-[#15803d]/90 border-[#86efac] text-white'
              }`}
            >
              {targetOption.hitsCount > 0
                ? `+${targetOption.totalDieValue}!`
                : `+${targetOption.totalDieValue}`}
            </div>
          )}
        </div>
      </button>
    );
  };

  const renderBarSlot = (side: Player) => {
    const canSelectSideBar =
      isHumanTurn && currentPlayer === side && legalSources.has('bar');
    const count = bar[side];

    return (
      <button
        type="button"
        disabled={!canSelectSideBar}
        onClick={() => canSelectSideBar && onSelectSource('bar')}
        aria-label={side === 'black' ? `Бар чёрных: ${count}` : `Бар белых: ${count}`}
        className={`flex flex-col items-center gap-1 py-1 px-0.5 rounded-lg transition-colors ${
          canSelectSideBar
            ? 'cursor-pointer ring-2 ring-[#e5b869] bg-[#e5b869]/10'
            : 'cursor-default'
        }`}
      >
        {count > 0 && (
          <div className="w-8 sm:w-9 flex flex-col items-center">
            <CheckerPiece
              owner={side}
              stackLabel={count > 1 ? `×${count}` : undefined}
              isSelectable={canSelectSideBar && selectedSource !== 'bar'}
              isSelected={canSelectSideBar && selectedSource === 'bar'}
            />
          </div>
        )}
      </button>
    );
  };

  const renderBarSection = () => (
    <div className="wood-bar border-x-2 border-[#1a0e07] flex flex-col items-center justify-between py-3 px-1 relative">
      {/* Brass Hinge Top */}
      <div className="w-3.5 h-2 rounded-sm bg-gradient-to-b from-[#e1b96f] to-[#8a6128] border border-[#593d16] opacity-85" />

      {renderBarSlot(boardLayout.topBarSide)}

      {/* Center Label */}
      <span className="text-[9px] font-semibold tracking-widest uppercase text-[#9b7a52] select-none [writing-mode:vertical-rl] rotate-180">
        БАР
      </span>

      {renderBarSlot(boardLayout.bottomBarSide)}

      {/* Brass Hinge Bottom */}
      <div className="w-3.5 h-2 rounded-sm bg-gradient-to-b from-[#e1b96f] to-[#8a6128] border border-[#593d16] opacity-85" />
    </div>
  );

  const bearOffOption = isHumanTurn ? getOptionForTarget('off') : undefined;

  const renderBearOffTray = (side: Player, position: 'top' | 'bottom') => {
    const canBearOffSide = Boolean(bearOffOption && currentPlayer === side);
    const count = borneOff[side];
    const sideLabel = side === 'white' ? 'Белые' : 'Чёрн.';
    const countColor = side === 'white' ? 'text-[#f3ead8]' : 'text-[#c7b192]';
    const checkerBarClass =
      side === 'white'
        ? 'bg-gradient-to-r from-[#f8f2e4] via-[#e2d3b8] to-[#c4b08e] border border-[#9d8763]/60'
        : 'bg-gradient-to-r from-[#2e2320] via-[#171210] to-[#0c0908] border border-[#4f3d37]/60';
    const ariaPrefix =
      side === 'white' ? 'Сброшенные белые' : 'Сброшенные чёрные';

    const countEl = (
      <span className={`font-mono-tabular text-[10px] sm:text-xs font-bold ${countColor}`}>
        {count}/15
      </span>
    );

    const labelEl = (
      <span className="text-[9px] sm:text-[10px] font-semibold text-[#9a8265]">
        {canBearOffSide && bearOffOption
          ? `Сброс +${bearOffOption.totalDieValue}`
          : sideLabel}
      </span>
    );

    return (
      <button
        type="button"
        disabled={!canBearOffSide}
        onClick={() =>
          canBearOffSide && bearOffOption && onExecuteOption(bearOffOption)
        }
        data-testid={`bearoff-${side}`}
        data-tray-position={position}
        aria-label={`${ariaPrefix}: ${count} из 15${
          canBearOffSide && bearOffOption
            ? ` — нажмите, чтобы сбросить (+${bearOffOption.totalDieValue})`
            : ''
        }`}
        className={`flex-1 rounded-lg border p-1.5 flex flex-col items-center justify-between transition-all ${
          canBearOffSide
            ? 'bg-[#173620] border-[#4ade80] ring-2 ring-[#4ade80]/60 cursor-pointer hover:bg-[#1e462a]'
            : 'bg-[#1b1009] border-[#4b311d] cursor-default'
        }`}
      >
        {position === 'top' ? countEl : labelEl}
        <div
          className={`w-full flex-1 flex flex-col gap-0.5 py-1 overflow-hidden ${
            position === 'top' ? 'justify-start' : 'justify-end'
          }`}
        >
          {Array.from({ length: count }).map((_, i) => (
            <div key={i} className={`w-full h-1.5 sm:h-2 rounded-[2px] ${checkerBarClass}`} />
          ))}
        </div>
        {position === 'top' ? labelEl : countEl}
      </button>
    );
  };

  const renderHorizontalBearOffTray = (
    side: Player,
    position: 'top' | 'bottom'
  ) => {
    const canBearOffSide = Boolean(bearOffOption && currentPlayer === side);
    const count = borneOff[side];
    const sideLabel = side === 'white' ? 'Белые' : 'Чёрн.';
    const countColor = side === 'white' ? 'text-[#f3ead8]' : 'text-[#c7b192]';
    const checkerEdgeClass =
      side === 'white'
        ? 'bg-gradient-to-b from-[#f8f2e4] via-[#e2d3b8] to-[#c4b08e] border border-[#9d8763]/75'
        : 'bg-gradient-to-b from-[#3d302b] via-[#1c1513] to-[#0c0908] border border-[#655048]/75';
    const ariaPrefix =
      side === 'white' ? 'Сброшенные белые' : 'Сброшенные чёрные';

    return (
      <button
        type="button"
        disabled={!canBearOffSide}
        onClick={() =>
          canBearOffSide && bearOffOption && onExecuteOption(bearOffOption)
        }
        data-testid={`bearoff-mobile-${side}`}
        data-tray-position={position}
        aria-label={`${ariaPrefix}: ${count} из 15${
          canBearOffSide && bearOffOption
            ? ` — нажмите, чтобы сбросить (+${bearOffOption.totalDieValue})`
            : ''
        }`}
        className={`md:hidden w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border flex items-center justify-between gap-2.5 shrink-0 transition-all ${
          canBearOffSide
            ? 'bg-[#173620] border-[#4ade80] ring-2 ring-[#4ade80]/60 cursor-pointer hover:bg-[#1e462a]'
            : 'bg-[#1b1009]/95 border-[#4b311d] cursor-default'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 shrink-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              side === 'white'
                ? 'bg-[#f4ebd9] border border-[#a88e67]'
                : 'bg-[#1a1310] border border-[#725b4c]'
            }`}
          />
          <span
            className={`text-[11px] font-semibold whitespace-nowrap ${
              canBearOffSide ? 'text-[#bbf7d0]' : 'text-[#bfa98a]'
            }`}
          >
            {canBearOffSide && bearOffOption
              ? `Сброс +${bearOffOption.totalDieValue}`
              : sideLabel}
          </span>
        </span>

        <div
          className="flex-1 min-w-0 flex items-center justify-center gap-[3px]"
          aria-hidden="true"
        >
          {Array.from({ length: 15 }).map((_, i) => (
            <div
              key={i}
              className={`flex-1 max-w-[10px] h-4 rounded-[2px] transition-colors ${
                i < count
                  ? checkerEdgeClass
                  : 'bg-[#120a05] border border-[#322013]/70'
              }`}
            />
          ))}
        </div>

        <span
          className={`font-mono-tabular text-xs font-bold shrink-0 ${countColor}`}
        >
          {count}/15
        </span>
      </button>
    );
  };

  return (
    <div
      className="relative w-full max-w-[820px] flex-1 min-h-0 mx-auto flex flex-col gap-1.5 md:gap-0"
      data-testid="backgammon-board"
      data-rotated={boardLayout.rotated ? 'true' : 'false'}
    >
      {/* Mobile Top Horizontal Bear-off Tray (< 768px) */}
      {renderHorizontalBearOffTray(boardLayout.topBearOffSide, 'top')}

      {/* Wooden Board Frame */}
      <div className="relative flex-1 min-h-0 rounded-xl md:rounded-2xl p-1 sm:p-1.5 md:p-2.5 wood-frame shadow-[0_24px_65px_rgba(0,0,0,0.72)] border border-[#5f3d23] flex flex-col">
        {state.turnPhase === 'no_moves' && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4"
          >
            <div className="px-5 py-3 rounded-xl bg-[#1b110b]/95 border border-[#d4a359] text-[#faf2e4] font-semibold text-sm sm:text-base shadow-2xl">
              Нет доступных ходов — передача хода
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[1fr_52px] lg:grid-cols-[1fr_58px] md:gap-2">
          {/* Main Playing Field: Left 6 | Bar | Right 6 */}
          <div className="relative h-full min-h-[340px] sm:min-h-[400px] md:min-h-[380px] lg:min-h-0 rounded-lg wood-field border-2 border-[#27160b] shadow-inner overflow-hidden grid grid-cols-[6fr_22px_6fr] sm:grid-cols-[6fr_28px_6fr] md:grid-cols-[6fr_40px_6fr]">
            {/* Clickable board area to roll dice when waiting_roll or opening_roll */}
            {canClickBoardToRoll && (
              <button
                type="button"
                onClick={onBoardRoll}
                data-testid="board-roll-surface"
                aria-label={
                  turnPhase === 'opening_roll'
                    ? 'Нажмите на доску, чтобы бросить кубик для розыгрыша'
                    : 'Нажмите на доску, чтобы бросить кубики'
                }
                className="absolute inset-0 z-25 flex items-center justify-center bg-transparent hover:bg-black/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#e5b869]"
              >
                <span className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1c120c]/90 border border-[#b98947]/70 text-[#f5ead6] text-xs sm:text-sm font-semibold shadow-lg">
                  <Dices className="w-4 h-4 text-[#e5b869]" />
                  <span>
                    {turnPhase === 'opening_roll'
                      ? 'Нажмите на доску, чтобы разыграть ход'
                      : 'Нажмите на доску, чтобы бросить кубики'}
                  </span>
                </span>
              </button>
            )}

            {/* Left Quadrant (Opponent's Half for dice placement) */}
            <div className="relative grid grid-rows-2 h-full min-h-0" data-testid="quadrant-left">
              <div
                className="grid grid-cols-6 h-full min-h-0 border-b border-[#b99c70]/45"
                data-testid="quadrant-top-left"
              >
                {boardLayout.topLeft.map((p) => renderPoint(p, true))}
              </div>
              <div
                className="grid grid-cols-6 h-full min-h-0"
                data-testid="quadrant-bottom-left"
              >
                {boardLayout.bottomLeft.map((p) => renderPoint(p, false))}
              </div>

              {/* On-Board Dice: Left Half (Opponent's roll or Opponent's opening die) */}
              {turnPhase === 'opening_roll' && openingRoll ? (
                (() => {
                  const leftDie =
                    topSide === 'white' ? openingRoll.whiteDie : openingRoll.blackDie;
                  if (leftDie === null && !openingRoll.isTie) return null;
                  return (
                    <div
                      className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center justify-center gap-1"
                      data-testid="board-opening-die-left"
                    >
                      {leftDie !== null && (
                        <DieFace
                          value={leftDie}
                          rolling={diceRolling}
                          onBoard
                          tiltClass="-rotate-3"
                        />
                      )}
                      <span className="px-2 py-0.5 rounded bg-[#1b1008]/80 text-[10px] font-semibold text-[#ecdcc4] shadow">
                        {topSide === 'white' ? 'Белые' : 'Чёрные'}
                      </span>
                    </div>
                  );
                })()
              ) : (
                state.dice &&
                currentPlayer !== viewerSide && (
                  <div
                    className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 flex items-center justify-center"
                    data-testid="board-dice-left"
                  >
                    <DiceTray
                      dice={state.dice}
                      diceSlots={state.diceSlots}
                      rolling={diceRolling}
                      onBoard
                    />
                  </div>
                )
              )}
            </div>

            {/* Center Bar */}
            {renderBarSection()}

            {/* Right Quadrant (Viewer's Half for dice placement) */}
            <div className="relative grid grid-rows-2 h-full min-h-0" data-testid="quadrant-right">
              <div
                className="grid grid-cols-6 h-full min-h-0 border-b border-[#b99c70]/45"
                data-testid="quadrant-top-right"
              >
                {boardLayout.topRight.map((p) => renderPoint(p, true))}
              </div>
              <div
                className="grid grid-cols-6 h-full min-h-0"
                data-testid="quadrant-bottom-right"
              >
                {boardLayout.bottomRight.map((p) => renderPoint(p, false))}
              </div>

              {/* On-Board Dice: Right Half (Viewer's roll or Viewer's opening die) */}
              {turnPhase === 'opening_roll' && openingRoll ? (
                (() => {
                  const rightDie =
                    bottomSide === 'white'
                      ? openingRoll.whiteDie
                      : openingRoll.blackDie;
                  if (rightDie === null && !openingRoll.isTie) return null;
                  return (
                    <div
                      className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center justify-center gap-1"
                      data-testid="board-opening-die-right"
                    >
                      {rightDie !== null && (
                        <DieFace
                          value={rightDie}
                          rolling={diceRolling}
                          onBoard
                          tiltClass="rotate-2"
                        />
                      )}
                      <span className="px-2 py-0.5 rounded bg-[#1b1008]/80 text-[10px] font-semibold text-[#ecdcc4] shadow">
                        {bottomSide === 'white' ? 'Белые' : 'Чёрные'}
                      </span>
                    </div>
                  );
                })()
              ) : (
                state.dice &&
                currentPlayer === viewerSide && (
                  <div
                    className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 flex items-center justify-center"
                    data-testid="board-dice-right"
                  >
                    <DiceTray
                      dice={state.dice}
                      diceSlots={state.diceSlots}
                      rolling={diceRolling}
                      onBoard
                    />
                  </div>
                )
              )}
            </div>
          </div>

          {/* Desktop/Tablet Right Side Bear-off Trays (>= 768px) */}
          <div className="hidden md:flex flex-col gap-2 h-full min-h-[380px] lg:min-h-0">
            {renderBearOffTray(boardLayout.topBearOffSide, 'top')}
            {renderBearOffTray(boardLayout.bottomBearOffSide, 'bottom')}
          </div>
        </div>
      </div>

      {/* Mobile Bottom Horizontal Bear-off Tray (< 768px) */}
      {renderHorizontalBearOffTray(boardLayout.bottomBearOffSide, 'bottom')}
    </div>
  );
};
