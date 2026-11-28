import React from 'react';
import { DieSlot } from '../game/types';

interface DiceFaceProps {
  value: number;
  used: boolean;
  rolling: boolean;
  compact?: boolean;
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

const DieFace: React.FC<DiceFaceProps> = ({ value, used, rolling, compact }) => {
  const pips = PIP_POSITIONS[value] || PIP_POSITIONS[1];

  return (
    <div
      className={`relative rounded-lg transition-all duration-200 select-none ${
        compact ? 'w-8 h-8' : 'w-8 h-8 sm:w-9 sm:h-9'
      } ${rolling ? 'animate-dice-tumble' : ''} ${
        used
          ? 'opacity-35 scale-90 grayscale-[35%]'
          : 'opacity-100 scale-100 shadow-[0_4px_10px_rgba(0,0,0,0.48),inset_0_1px_1px_rgba(255,255,255,0.95)]'
      }`}
      style={{
        background:
          'linear-gradient(145deg, #fbf7ef 0%, #ede3cf 65%, #d6c6aa 100%)',
        border: '1px solid #b59e79',
      }}
      aria-label={`Кубик ${value}${used ? ' (использован)' : ''}`}
    >
      {pips.map(([x, y], idx) => (
        <span
          key={idx}
          className="absolute w-1.5 h-1.5 rounded-full -translate-x-1/2 -translate-y-1/2"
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
}

export const DiceTray: React.FC<DiceTrayProps> = ({
  dice,
  diceSlots,
  rolling,
}) => {
  if (!dice) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-[#bfa98a]">
        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-dashed border-[#6e4f34]/70 flex items-center justify-center text-[#8f7454]">
          ?
        </div>
        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-dashed border-[#6e4f34]/70 flex items-center justify-center text-[#8f7454]">
          ?
        </div>
      </div>
    );
  }

  const isDouble = dice[0] === dice[1];

  return (
    <div className="flex items-center gap-2" data-testid="dice-tray">
      {isDouble ? (
        <>
          <DieFace
            value={diceSlots[0]?.value ?? dice[0]}
            used={diceSlots.every((s) => s.used)}
            rolling={rolling}
          />
          <DieFace
            value={diceSlots[1]?.value ?? dice[1]}
            used={diceSlots.filter((s) => !s.used).length <= 1}
            rolling={rolling}
          />
          <div className="flex flex-col gap-1 pl-0.5" aria-label="Ходы дубля">
            {diceSlots.map((slot, i) => (
              <span
                key={i}
                className={`w-2 h-2 rounded-full transition-opacity ${
                  slot.used
                    ? 'bg-[#6e5640]/40'
                    : 'bg-[#e5b869] shadow-[0_0_4px_rgba(229,184,105,0.6)]'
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
          />
        ))
      )}
    </div>
  );
};
