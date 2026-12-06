import React from 'react';
import { DiceStyle, DieSlot } from '../game/types';

export interface DiceFaceProps {
  value: number;
  used?: boolean;
  rolling?: boolean;
  compact?: boolean;
  onBoard?: boolean;
  tiltClass?: string;
  diceStyle?: DiceStyle;
}

const PIP_POSITIONS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

export const DieFace: React.FC<DiceFaceProps> = ({
  value,
  used = false,
  rolling = false,
  compact = false,
  onBoard = false,
  tiltClass = '',
  diceStyle = 'classic',
}) => {
  const pips = PIP_POSITIONS[value] || PIP_POSITIONS[1];

  const sizeClass = onBoard
    ? 'w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10'
    : compact
    ? 'w-8 h-8'
    : 'w-8 h-8 sm:w-9 sm:h-9';

  const isDarkGold = diceStyle === 'dark_gold';
  const isTactile3d = diceStyle === 'tactile_3d';

  const radiusClass = isTactile3d ? 'rounded-xl' : 'rounded-lg';

  const faceStyle: React.CSSProperties = isDarkGold
    ? {
        background:
          'linear-gradient(145deg, #2d231d 0%, #191310 56%, #0d0907 100%)',
        border: '1px solid #b88c46',
      }
    : isTactile3d
    ? {
        background:
          'linear-gradient(145deg, #ffffff 0%, #eaedf3 58%, #cbd3df 100%)',
        border: '1.5px solid #8a95a5',
      }
    : {
        background:
          'linear-gradient(145deg, #fcf8f0 0%, #efe4cf 62%, #d4c2a4 100%)',
        border: '1px solid #8f744f',
      };

  const shadowClass = used
    ? 'opacity-40 scale-90 grayscale-[40%] shadow-[0_2px_4px_rgba(0,0,0,0.35)]'
    : isDarkGold
    ? onBoard
      ? 'opacity-100 scale-100 shadow-[0_6px_14px_rgba(0,0,0,0.68),0_2px_4px_rgba(0,0,0,0.5),inset_0_1px_1px_rgba(244,203,120,0.3)]'
      : 'opacity-100 scale-100 shadow-[0_4px_10px_rgba(0,0,0,0.55),inset_0_1px_1px_rgba(244,203,120,0.28)]'
    : isTactile3d
    ? onBoard
      ? 'opacity-100 scale-100 shadow-[0_7px_16px_rgba(12,18,28,0.55),0_2px_0_#94a0b2,inset_0_2px_2px_rgba(255,255,255,0.98)]'
      : 'opacity-100 scale-100 shadow-[0_5px_12px_rgba(12,18,28,0.45),0_2px_0_#94a0b2,inset_0_2px_2px_rgba(255,255,255,0.98)]'
    : onBoard
    ? 'opacity-100 scale-100 shadow-[0_6px_14px_rgba(20,10,4,0.58),0_2px_4px_rgba(0,0,0,0.45),inset_0_1px_1px_rgba(255,255,255,0.95)]'
    : 'opacity-100 scale-100 shadow-[0_4px_10px_rgba(0,0,0,0.48),inset_0_1px_1px_rgba(255,255,255,0.95)]';

  const pipBg = isDarkGold
    ? value === 1
      ? '#fbbf24'
      : '#f3d285'
    : isTactile3d
    ? value === 1
      ? '#dc2626'
      : '#111827'
    : value === 1
    ? '#8b261d'
    : '#1f1510';

  const pipShadow = isDarkGold
    ? '0 0 3px rgba(244, 203, 120, 0.55), inset 0 -1px 1px rgba(120, 74, 16, 0.6)'
    : isTactile3d
    ? 'inset 0 1.5px 2px rgba(0, 0, 0, 0.72), 0 0.5px 0 rgba(255, 255, 255, 0.75)'
    : 'inset 0 1px 1px rgba(0,0,0,0.6)';

  return (
    <div
      data-dice-style={diceStyle}
      className={`relative ${radiusClass} transition-all duration-200 select-none ${sizeClass} ${
        rolling ? (onBoard ? 'animate-dice-throw-board' : 'animate-dice-tumble') : tiltClass
      } ${shadowClass}`}
      style={faceStyle}
      aria-label={`Кубик ${value}${used ? ' (использован)' : ''}`}
    >
      {isTactile3d && (
        <span
          aria-hidden="true"
          className="absolute inset-[10%] rounded-full border border-[#bcc5d3]/65 bg-gradient-to-br from-white/50 to-transparent pointer-events-none"
        />
      )}
      {pips.map(([x, y], idx) => (
        <span
          key={idx}
          className={`absolute rounded-full -translate-x-1/2 -translate-y-1/2 ${
            onBoard ? 'w-1.5 h-1.5 sm:w-[7px] sm:h-[7px]' : 'w-1.5 h-1.5'
          }`}
          style={{
            left: `${x}%`,
            top: `${y}%`,
            background: pipBg,
            boxShadow: pipShadow,
          }}
        />
      ))}
    </div>
  );
};

interface DiceTrayProps {
  dice: [number, number] | null;
  diceSlots: DieSlot[];
  rolling: boolean;
  onBoard?: boolean;
  diceStyle?: DiceStyle;
}

export const DiceTray: React.FC<DiceTrayProps> = ({
  dice,
  diceSlots,
  rolling,
  onBoard = false,
  diceStyle = 'classic',
}) => {
  if (!dice) {
    return null;
  }

  const isDouble = dice[0] === dice[1];

  return (
    <div
      className={`inline-flex items-center ${
        onBoard ? 'gap-2 sm:gap-2.5' : 'gap-2'
      }`}
      data-testid="dice-tray"
    >
      {isDouble ? (
        <>
          <DieFace
            value={diceSlots[0]?.value ?? dice[0]}
            used={diceSlots.every((s) => s.used)}
            rolling={rolling}
            onBoard={onBoard}
            diceStyle={diceStyle}
            tiltClass={onBoard ? '-rotate-3' : ''}
          />
          <DieFace
            value={diceSlots[1]?.value ?? dice[1]}
            used={diceSlots.filter((s) => !s.used).length <= 1}
            rolling={rolling}
            onBoard={onBoard}
            diceStyle={diceStyle}
            tiltClass={onBoard ? 'rotate-3 translate-y-0.5' : ''}
          />
          <div
            className={`flex flex-col gap-1 pl-1 py-1 px-1 rounded-md ${
              onBoard ? 'bg-[#1c1008]/65 border border-[#5f3d23]/70' : ''
            }`}
            aria-label="Ходы дубля"
          >
            {diceSlots.map((slot, i) => (
              <span
                key={i}
                className={`w-2 h-2 rounded-full transition-opacity ${
                  slot.used
                    ? 'bg-[#6e5640]/45'
                    : 'bg-[#e5b869] shadow-[0_0_4px_rgba(229,184,105,0.75)]'
                }`}
              />
            ))}
          </div>
        </>
      ) : (
        diceSlots.map((slot, idx) => (
          <DieFace
            key={idx}
            value={slot.value}
            used={slot.used}
            rolling={rolling}
            onBoard={onBoard}
            diceStyle={diceStyle}
            tiltClass={
              onBoard
                ? idx === 0
                  ? '-rotate-3'
                  : 'rotate-2 translate-y-0.5'
                : ''
            }
          />
        ))
      )}
    </div>
  );
};

