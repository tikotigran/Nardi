import React, { useCallback, useEffect, useState } from 'react';
import { adjustHexColor, hexToRgba } from '../game/boardTheme';
import { preloadImageUrl } from '../game/skinImagePreloader';
import {
  DEFAULT_CHECKER_GLOW_COLOR,
  DEFAULT_CHECKER_GLOW_INTENSITY,
  DEFAULT_HIT_GLOW_COLOR,
  describeSkinImageSource,
} from '../game/skinShop';
import { CheckerStyle, Player } from '../game/types';

interface CheckerPieceProps {
  owner: Player;
  diameterPx?: number;
  shadowDirection?: 'down' | 'up';
  isSelectable?: boolean;
  isSelected?: boolean;
  isLastMoved?: boolean;
  isGhostHint?: boolean;
  isHitHint?: boolean;
  compact?: boolean;
  outerColor?: string;
  innerColor?: string;
  reliefDepth?: number; // 0..100
  checkerStyle?: CheckerStyle;
  imageUrl?: string;
  dedicatedImage?: boolean;
  glowEnabled?: boolean;
  glowColor?: string;
  glowIntensity?: number; // 0..100
}

const CheckerPieceComponent: React.FC<CheckerPieceProps> = ({
  owner,
  diameterPx,
  shadowDirection = 'down',
  isSelectable = false,
  isSelected = false,
  isLastMoved = false,
  isGhostHint = false,
  isHitHint = false,
  compact = false,
  outerColor,
  innerColor,
  reliefDepth = 65,
  checkerStyle = 'classic',
  imageUrl,
  dedicatedImage = false,
  glowEnabled = true,
  glowColor = DEFAULT_CHECKER_GLOW_COLOR,
  glowIntensity = DEFAULT_CHECKER_GLOW_INTENSITY,
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (imageUrl) {
      void preloadImageUrl(imageUrl);
    }
  }, [imageUrl]);

  const imgFailed = Boolean(imageUrl && failedUrl === imageUrl);
  const useCustomImage = Boolean(imageUrl && !imgFailed);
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

  const safeGlowColor = /^#[0-9a-fA-F]{6}$/.test(glowColor)
    ? glowColor
    : DEFAULT_CHECKER_GLOW_COLOR;
  const glowFactor = glowEnabled ? Math.max(0, Math.min(1, glowIntensity / 100)) : 0;
  const hasGlow = glowEnabled && glowFactor > 0.01;
  const hintColor = isHitHint ? DEFAULT_HIT_GLOW_COLOR : safeGlowColor;

  const boxShadow = isGhostHint
    ? hasGlow
      ? `0 0 0 ${(1.2 + glowFactor * 0.9).toFixed(2)}px ${hexToRgba(hintColor, 0.36 + glowFactor * 0.42)}, 0 0 ${Math.round(8 + glowFactor * 14)}px ${hexToRgba(hintColor, 0.2 + glowFactor * 0.38)}, 0 3px 10px rgba(0, 0, 0, 0.4)`
      : `0 0 0 1px ${hexToRgba(hintColor, 0.35)}, 0 3px 8px rgba(0, 0, 0, 0.36)`
    : isSelected
    ? hasGlow
      ? `0 0 0 ${(1.4 + glowFactor * 1.1).toFixed(2)}px ${hexToRgba(safeGlowColor, 0.45 + glowFactor * 0.45)}, 0 0 ${Math.round(10 + glowFactor * 16)}px ${hexToRgba(safeGlowColor, 0.25 + glowFactor * 0.42)}, 0 4px 14px rgba(0, 0, 0, 0.68), ${baseShadow}`
      : `0 4px 14px rgba(0, 0, 0, 0.68), ${baseShadow}`
    : isSelectable
    ? hasGlow
      ? `0 0 0 ${(1 + glowFactor * 0.7).toFixed(2)}px ${hexToRgba(safeGlowColor, 0.22 + glowFactor * 0.42)}, 0 0 ${Math.round(6 + glowFactor * 10)}px ${hexToRgba(safeGlowColor, 0.14 + glowFactor * 0.28)}, ${baseShadow}`
      : baseShadow
    : baseShadow;

  const outerBackground =
    checkerStyle === 'smooth'
      ? `radial-gradient(circle at 30% 24%, ${adjustHexColor(baseOuter, isWhite ? 32 : 46)} 0%, ${baseOuter} 54%, ${outerEdge} 100%)`
      : checkerStyle === 'premium'
      ? `conic-gradient(from 35deg at 50% 50%, ${outerSpec} 0deg, ${baseOuter} 90deg, ${outerMidDark} 180deg, ${baseOuter} 270deg, ${outerSpec} 360deg)`
      : `radial-gradient(circle at 34% 28%, ${outerSpec} 0%, ${baseOuter} 48%, ${outerMidDark} 86%, ${outerEdge} 100%)`;

  // Prevent blank white/black disc flashing underneath dedicated transparent medallion skins
  const outerStyle: React.CSSProperties = {
    ...(diameterPx
      ? { width: `${diameterPx}px`, height: `${diameterPx}px` }
      : undefined),
    background: useCustomImage && dedicatedImage ? 'transparent' : outerBackground,
    boxShadow,
    backfaceVisibility: 'hidden',
    WebkitBackfaceVisibility: 'hidden',
    ...(isGhostHint ? { opacity: hasGlow ? 0.66 : 0.56 } : undefined),
  };

  const dishStyle: React.CSSProperties = {
    background: `radial-gradient(circle at 66% 68%, ${innerLight} 0%, ${baseInner} 56%, ${innerDark} 100%)`,
    borderColor: dishBorderColor,
    boxShadow: isWhite
      ? `inset 1.5px 2px ${Math.round(4 * (0.4 + 0.6 * depthScale))}px rgba(84, 52, 22, ${insetAlpha}), inset -1px -1.5px 2px rgba(255, 255, 255, ${Math.min(0.95, 0.45 + 0.43 * depthScale)}), 0 0.75px 1px rgba(255, 255, 255, 0.65)`
      : `inset 1.5px 2.5px ${Math.round(5 * (0.4 + 0.6 * depthScale))}px rgba(0, 0, 0, ${insetAlpha}), inset -1px -1px 2px rgba(255, 218, 174, ${Math.min(0.4, 0.24 * depthScale)}), 0 0.75px 1px rgba(255, 220, 180, 0.14)`,
  };

  const handleImageError = useCallback(() => {
    if (!imageUrl) return;
    setFailedUrl(imageUrl);
    if (typeof console !== 'undefined') {
      console.warn('[skin:checkers] Failed to load custom image, falling back to preset:', {
        owner,
        source: describeSkinImageSource(imageUrl),
      });
    }
  }, [imageUrl, owner]);

  return (
    <div
      style={outerStyle}
      data-checker-style={checkerStyle}
      data-skin-image={useCustomImage ? 'custom' : imgFailed ? 'fallback' : 'preset'}
      data-owner={owner}
      data-glow-enabled={hasGlow ? 'true' : 'false'}
      data-glow-color={hasGlow ? safeGlowColor : undefined}
      className={`relative aspect-square rounded-full flex items-center justify-center select-none transition-transform duration-150 ${
        diameterPx ? '' : compact ? 'w-4 sm:w-5' : 'w-[82%] max-w-[44px]'
      } ${isSelected ? '-translate-y-0.5 scale-105' : ''} ${
        isLastMoved ? 'animate-checker-arrive' : ''
      }`}
    >
      {hasGlow && (isSelected || isGhostHint) && (
        <span
          aria-hidden="true"
          data-testid={isSelected ? 'checker-glow-cone' : 'hint-glow-cone'}
          className="pointer-events-none absolute -inset-[22%] rounded-full"
          style={{
            background: `radial-gradient(circle, ${hexToRgba(
              hintColor,
              (isSelected ? 0.34 : 0.28) * glowFactor
            )} 0%, ${hexToRgba(hintColor, 0.12 * glowFactor)} 48%, transparent 72%)`,
          }}
        />
      )}
      {useCustomImage && imageUrl ? (
        dedicatedImage ? (
          <div className="relative h-full w-full overflow-hidden rounded-full flex items-center justify-center pointer-events-none">
            <img
              src={imageUrl}
              alt=""
              draggable={false}
              loading="eager"
              decoding="sync"
              onError={handleImageError}
              className="h-full w-full object-cover rounded-full pointer-events-none"
            />
          </div>
        ) : (
        <>
          <div
            className="absolute inset-[7%] overflow-hidden rounded-full flex items-center justify-center"
            style={{
              backgroundColor: 'transparent',
              boxShadow: isWhite
                ? 'inset 0 0 0 1px rgba(255, 248, 232, 0.85), inset 0 -1.5px 3px rgba(84, 52, 22, 0.35)'
                : 'inset 0 0 0 1px rgba(212, 163, 89, 0.55), inset 0 1.5px 4px rgba(0, 0, 0, 0.75)',
            }}
          >
            <img
              src={imageUrl}
              alt=""
              draggable={false}
              loading="eager"
              decoding="sync"
              onError={handleImageError}
              className="h-full w-full object-cover rounded-full pointer-events-none"
              style={
                isWhite
                  ? { filter: 'brightness(1.06) contrast(1.04)' }
                  : { filter: 'brightness(0.64) contrast(1.14) saturate(0.8)' }
              }
            />
            {!isWhite && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle_at_35%_30%,rgba(0,0,0,0.08)_0%,rgba(0,0,0,0.48)_100%)]"
              />
            )}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                background: isWhite
                  ? 'linear-gradient(155deg, rgba(255,255,255,0.34) 0%, transparent 45%)'
                  : 'linear-gradient(155deg, rgba(255,228,185,0.18) 0%, transparent 42%)',
              }}
            />
          </div>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{
              border: isWhite
                ? '1.5px solid rgba(252, 244, 226, 0.92)'
                : '1.5px solid rgba(40, 31, 27, 0.96)',
              boxShadow: isWhite
                ? 'inset 0 0 0 0.75px rgba(132, 98, 56, 0.45)'
                : 'inset 0 0 0 0.75px rgba(212, 163, 89, 0.42)',
            }}
          />
        </>
        )
      ) : checkerStyle === 'smooth' ? (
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

export const CheckerPiece = React.memo(CheckerPieceComponent);
CheckerPiece.displayName = 'CheckerPiece';
