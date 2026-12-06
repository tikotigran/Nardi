import React from 'react';
import { adjustHexColor } from '../game/boardTheme';
import { CheckerStyle, Player } from '../game/types';

interface CheckerPieceProps {
  owner: Player;
  diameterPx?: number;
  shadowDirection?: 'down' | 'up';
  isSelectable?: boolean;
  isSelected?: boolean;
  isLastMoved?: boolean;
  compact?: boolean;
  outerColor?: string;
  innerColor?: string;
  reliefDepth?: number; // 0..100
  checkerStyle?: CheckerStyle;
}

export const CheckerPiece: React.FC<CheckerPieceProps> = ({
  owner,
  diameterPx,
  shadowDirection = 'down',
  isSelectable = false,
  isSelected = false,
  isLastMoved = false,
  compact = false,
  outerColor,
  innerColor,
  reliefDepth = 65,
  checkerStyle = 'classic',
}) => {
  const isWhite = owner === 'white';
  const depthScale = Math.max(0, Math.min(1.5, reliefDepth / 65));
  const yDrop = Math.round((shadowDirection === 'up' ? -3 : 3) * (0.45 + 0.55 * depthScale) * 10) / 10;
  const yRim = shadowDirection === 'up' ? -1 : 1;
  const dropBlur = Math.round((4 + 3 * depthScale) * 10) / 10;
  const dropAlpha = Math.round(Math.min(0.95, (isWhite ? 0.58 : 0.82) * (0.35 + 0.65 * depthScale)) * 100) / 100;
  const insetAlpha = Math.round(Math.min(0.95, (isWhite ? 0.34 : 0.92) * (0.25 + 0.75 * depthScale)) * 100) / 100;

  const baseOuter = outerColor ?? (isWhite ? '#f1e4cb' : '#2b211e');
  const outerSpec = adjustHexColor(baseOuter, isWhite ? 26 : 36);
  const outerMidDark = adjustHexColor(baseOuter, isWhite ? -26 : -22);
  const outerEdge = adjustHexColor(baseOuter, isWhite ? -54 : -34);

  const baseInner = innerColor ?? (isWhite ? '#e7d4b1' : '#1d1614');
  const innerLight = adjustHexColor(baseInner, isWhite ? 22 : 28);
  const innerDark = adjustHexColor(baseInner, isWhite ? -24 : -18);
  const dishBorderColor = adjustHexColor(baseInner, isWhite ? -42 : 42);
  const ringBorderColor = adjustHexColor(baseInner, isWhite ? -18 : 20);

  const baseShadow = isWhite
    ? `0 ${yDrop}px ${dropBlur}px rgba(18, 9, 3, ${dropAlpha}), 0 ${yRim}px 2px rgba(18, 9, 3, ${Math.min(0.85, dropAlpha * 0.8)}), 0 0 3.5px rgba(18, 9, 3, ${Math.min(0.7, dropAlpha * 0.65)}), 0 0 0 0.75px rgba(96, 70, 40, 0.58), inset 0 1px 1.5px rgba(255, 255, 255, ${Math.min(0.96, 0.55 + 0.37 * depthScale)}), inset 0 -1px 2px rgba(145, 114, 72, ${Math.min(0.75, 0.48 * depthScale)})`
    : `0 ${yDrop}px ${dropBlur + 1}px rgba(0, 0, 0, ${dropAlpha}), 0 ${yRim}px 2.5px rgba(0, 0, 0, ${Math.min(0.9, dropAlpha * 0.85)}), 0 0 4px rgba(0, 0, 0, ${Math.min(0.8, dropAlpha * 0.65)}), 0 0 0 0.75px rgba(6, 4, 3, 0.92), inset 0 1px 1.5px rgba(255, 224, 184, ${Math.min(0.45, 0.28 * depthScale)}), inset 0 -1px 2px rgba(0, 0, 0, ${Math.min(0.95, 0.85 * depthScale)})`;

  const boxShadow = isSelected
    ? `0 0 0 2.5px #e5b869, 0 4px 14px rgba(0, 0, 0, 0.72), ${baseShadow}`
    : isSelectable
    ? `0 0 0 2px rgba(229, 184, 105, 0.92), ${baseShadow}`
    : baseShadow;

  const outerBackground =
    checkerStyle === 'smooth'
      ? `radial-gradient(circle at 30% 24%, ${adjustHexColor(baseOuter, isWhite ? 32 : 46)} 0%, ${baseOuter} 54%, ${outerEdge} 100%)`
      : checkerStyle === 'premium'
      ? `conic-gradient(from 35deg at 50% 50%, ${outerSpec} 0deg, ${baseOuter} 90deg, ${outerMidDark} 180deg, ${baseOuter} 270deg, ${outerSpec} 360deg)`
      : `radial-gradient(circle at 34% 28%, ${outerSpec} 0%, ${baseOuter} 48%, ${outerMidDark} 86%, ${outerEdge} 100%)`;

  const outerStyle: React.CSSProperties = {
    ...(diameterPx
      ? { width: `${diameterPx}px`, height: `${diameterPx}px` }
      : undefined),
    background: outerBackground,
    boxShadow,
  };

  const dishStyle: React.CSSProperties = {
    background: `radial-gradient(circle at 66% 68%, ${innerLight} 0%, ${baseInner} 56%, ${innerDark} 100%)`,
    borderColor: dishBorderColor,
    boxShadow: isWhite
      ? `inset 1.5px 2px ${Math.round(4 * (0.4 + 0.6 * depthScale))}px rgba(84, 52, 22, ${insetAlpha}), inset -1px -1.5px 2px rgba(255, 255, 255, ${Math.min(0.95, 0.45 + 0.43 * depthScale)}), 0 0.75px 1px rgba(255, 255, 255, 0.65)`
      : `inset 1.5px 2.5px ${Math.round(5 * (0.4 + 0.6 * depthScale))}px rgba(0, 0, 0, ${insetAlpha}), inset -1px -1px 2px rgba(255, 218, 174, ${Math.min(0.4, 0.24 * depthScale)}), 0 0.75px 1px rgba(255, 220, 180, 0.14)`,
  };

  return (
    <div
      style={outerStyle}
      data-checker-style={checkerStyle}
      className={`relative aspect-square rounded-full flex items-center justify-center select-none transition-transform duration-150 ${
        diameterPx ? '' : compact ? 'w-4 sm:w-5' : 'w-[82%] max-w-[44px]'
      } ${isSelected ? '-translate-y-0.5 scale-105' : ''} ${
        isLastMoved ? 'animate-checker-arrive' : ''
      }`}
    >
      {checkerStyle === 'smooth' ? (
        /* Smooth glossy dome with subtle satin hairline ring & specular glint */
        <>
          <div
            style={{
              background: `linear-gradient(155deg, rgba(255,255,255,${isWhite ? 0.48 : 0.2}) 0%, transparent 48%)`,
            }}
            className="absolute inset-[6%] rounded-full pointer-events-none"
          />
          <div
            style={{
              borderColor: isWhite ? 'rgba(130, 96, 56, 0.34)' : 'rgba(255, 226, 188, 0.2)',
            }}
            className="w-[74%] h-[74%] rounded-full border pointer-events-none"
          />
        </>
      ) : checkerStyle === 'premium' ? (
        /* Engraved Double-Contour Medallion */
        <>
          <div
            style={{
              borderColor: isWhite ? '#a57c45' : '#c89b54',
            }}
            className="w-[84%] h-[84%] rounded-full border-[1.5px] pointer-events-none flex items-center justify-center"
          >
            <div
              style={{
                background: `radial-gradient(circle at 38% 34%, ${innerLight} 0%, ${baseInner} 62%, ${innerDark} 100%)`,
                borderColor: isWhite ? '#8b6332' : '#9c773e',
                boxShadow: isWhite
                  ? `inset 0 1px 3px rgba(84,52,22,${insetAlpha}), 0 0 0 1px rgba(255,255,255,0.45)`
                  : `inset 0 1px 4px rgba(0,0,0,${insetAlpha}), 0 0 0 1px rgba(212,163,89,0.22)`,
              }}
              className="w-[72%] h-[72%] rounded-full border pointer-events-none flex items-center justify-center"
            >
              <div
                style={{
                  background: isWhite ? '#b98d4b' : '#d4a359',
                }}
                className="w-[26%] h-[26%] rounded-full opacity-85 shadow-inner pointer-events-none"
              />
            </div>
          </div>
        </>
      ) : (
        /* Classic: Recessed turned central dish */
        <div
          style={dishStyle}
          className="w-[68%] h-[68%] rounded-full border pointer-events-none flex items-center justify-center"
        >
          {/* Subtle inner lathe ring */}
          <div
            style={{ borderColor: ringBorderColor }}
            className="w-[56%] h-[56%] rounded-full border pointer-events-none opacity-75"
          />
        </div>
      )}
    </div>
  );
};

