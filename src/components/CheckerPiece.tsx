import React from 'react';
import { Player } from '../game/types';

interface CheckerPieceProps {
  owner: Player;
  stackLabel?: string;
  isSelectable?: boolean;
  isSelected?: boolean;
  isLastMoved?: boolean;
  compact?: boolean;
}

export const CheckerPiece: React.FC<CheckerPieceProps> = ({
  owner,
  stackLabel,
  isSelectable = false,
  isSelected = false,
  isLastMoved = false,
  compact = false,
}) => {
  const isWhite = owner === 'white';

  const baseStyle: React.CSSProperties = isWhite
    ? {
        background:
          'radial-gradient(circle at 35% 30%, #fcf8ee 0%, #ede0c8 56%, #cbb795 100%)',
        boxShadow: isSelected
          ? '0 0 0 2.5px #e5b869, 0 6px 12px rgba(0,0,0,0.55)'
          : isSelectable
          ? '0 0 0 2px rgba(229,184,105,0.85), 0 3px 6px rgba(0,0,0,0.45)'
          : '0 2px 4px rgba(0,0,0,0.48), inset 0 1px 1px rgba(255,255,255,0.8)',
      }
    : {
        background:
          'radial-gradient(circle at 35% 28%, #3c302c 0%, #1d1614 58%, #0d0908 100%)',
        boxShadow: isSelected
          ? '0 0 0 2.5px #e5b869, 0 6px 12px rgba(0,0,0,0.65)'
          : isSelectable
          ? '0 0 0 2px rgba(229,184,105,0.85), 0 3px 6px rgba(0,0,0,0.55)'
          : '0 2px 5px rgba(0,0,0,0.65), inset 0 1px 1px rgba(255,255,255,0.18)',
      };

  return (
    <div
      style={baseStyle}
      className={`relative aspect-square rounded-full flex items-center justify-center select-none transition-transform duration-150 ${
        compact ? 'w-4 sm:w-5' : 'w-[86%] md:w-[76%] max-w-[36px]'
      } ${isSelected ? '-translate-y-0.5 scale-105' : ''} ${
        isLastMoved ? 'animate-checker-arrive' : ''
      }`}
    >
      {/* Concentric lathe groove */}
      <div
        className={`w-[72%] h-[72%] rounded-full border pointer-events-none flex items-center justify-center ${
          isWhite
            ? 'border-[#b9a17b]/70 shadow-[inset_0_1px_2px_rgba(0,0,0,0.16)]'
            : 'border-[#5a4741]/60 shadow-[inset_0_1px_2px_rgba(0,0,0,0.7)]'
        }`}
      >
        <div
          className={`w-[58%] h-[58%] rounded-full border pointer-events-none ${
            isWhite ? 'border-[#d8c4a2]/75' : 'border-[#3a2d28]/70'
          }`}
        />
      </div>

      {stackLabel && (
        <span
          className={`absolute inset-0 flex items-center justify-center font-mono-tabular text-[11px] sm:text-xs font-bold tracking-tight ${
            isWhite
              ? 'text-[#2c1b0e] drop-shadow-[0_1px_0_rgba(255,255,255,0.75)]'
              : 'text-[#f3ead8] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
          }`}
        >
          {stackLabel}
        </span>
      )}
    </div>
  );
};
