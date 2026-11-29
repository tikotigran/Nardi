import React from 'react';
import { DieSlot } from '../game/types';

export interface DiceFaceProps {
  value: number;
  used?: boolean;
  rolling?: boolean;
  compact?: boolean;
  onBoard?: boolean;
  tiltClass?: string;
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
}) => {
  const pips = PIP_POSITIONS[value] || PIP_POSITIONS[1];

  const sizeClass = onBoard
    ? 'w-8 h-8 sm:w-9 sm:h-9 md:w-10 md:h-10'
    : compact
    ? 'w-8 h-8'
    : 'w-8 h-8 sm:w-9 sm:h-9';

  return (
    <div
      className={`relative rounded-lg transition-all duration-200 select-none ${sizeClass} ${
        rolling ? (onBoard ? 'animate-dice-throw-board' : 'animate-dice-tumble') : tiltClass
      } ${
        used
          ? 'opacity-40 scale-90 grayscale-[40%] shadow-[0_2px_4px_rgba(0,0,0,0.35)]'
          : onBoard
          ? 'opacity-100 scale-100 shadow-[0_6px_14px_rgba(20,10,4,0.58),0_2px_4px_rgba(0,0,0,0.45),inset_0_1px_1px_rgba(255,255,255,0.95)]'
          : 'opacity-100 scale-100 shadow-[0_4px_10px_rgba(0,0,0,0.48),inset_0_1px_1px_rgba(255,255,255,0.95)]'
      }`}
      style={{
        background:
          'linear-gradient(145deg, #fcf8f0 0%, #efe4cf 62%, #d4c2a4 100%)',
        border: '1px solid #8f744f',
      }}
      aria-label={`Кубик ${value}${used ? ' (использован)' : ''}`}
    >
      {pips.map(([x, y], idx) => (
        <span
          key={idx}
          className={`absolute rounded-full -translate-x-1/2 -translate-y-1/2 ${
            onBoard ? 'w-1.5 h-1.5 sm:w-[7px] sm:h-[7px]' : 'w-1.5 h-1.5'
          }`}
          style={{
            left: `${x}%`,
            top: `${y}%`,
            background: value === 1 ? '#8b261d' : '#1f1510',
            boxShadow: 'inset 0 1px 1px rgba(0,0,0,0.6)',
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
}

export const DiceTray: React.FC<DiceTrayProps> = ({
  dice,
  diceSlots,
  rolling,
  onBoard = false,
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
            tiltClass={onBoard ? '-rotate-3' : ''}
          />
          <DieFace
            value={diceSlots[1]?.value ?? dice[1]}
            used={diceSlots.filter((s) => !s.used).length <= 1}
            rolling={rolling}
            onBoard={onBoard}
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
