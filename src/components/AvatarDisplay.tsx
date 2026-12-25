import React from 'react';
import { PlayerAvatar, PresetAvatarId } from '../game/types';

interface AvatarDisplayProps {
  avatar: PlayerAvatar;
  name?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'fill';
  activeRing?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarDisplayProps['size']>, string> = {
  sm: 'w-8 h-8 rounded-lg',
  md: 'w-11 h-11 rounded-xl',
  lg: 'w-14 h-14 rounded-xl',
  xl: 'w-16 h-16 rounded-2xl',
  fill: 'w-full h-full',
};

const PRESET_PALETTES: Record<
  PresetAvatarId,
  { bg: string; accent: string; secondary: string }
> = {
  crown: { bg: '#2f1e12', accent: '#e5b869', secondary: '#9f6a28' },
  knight: { bg: '#1d242c', accent: '#d9c6a3', secondary: '#7f93a8' },
  dice: { bg: '#2c1715', accent: '#f3ead8', secondary: '#b94836' },
  owl: { bg: '#1e211b', accent: '#d8b468', secondary: '#7b8c64' },
  lion: { bg: '#311c11', accent: '#ebb056', secondary: '#a45424' },
  falcon: { bg: '#182129', accent: '#e2d2b5', secondary: '#557d9a' },
  lotus: { bg: '#291a24', accent: '#e9c5a0', secondary: '#9e5c7b' },
  compass: { bg: '#182420', accent: '#e5b869', secondary: '#548b78' },
};

function renderPresetSvg(id: PresetAvatarId) {
  const p = PRESET_PALETTES[id] || PRESET_PALETTES.crown;

  switch (id) {
    case 'crown':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill={p.bg} />
          <path
            d="M9 34L12 17L20 25L24 14L28 25L36 17L39 34H9Z"
            fill={p.accent}
            stroke={p.secondary}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <rect x="10" y="35" width="28" height="3.5" rx="1.5" fill={p.secondary} />
          <circle cx="24" cy="12" r="2" fill={p.accent} />
        </svg>
      );
    case 'knight':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill={p.bg} />
          <path
            d="M15 37V32L19 27C16 25 14 22 15 18L20 12L25 11L27 14C32 16 34 22 33 37H15Z"
            fill={p.accent}
            stroke={p.secondary}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="22" cy="17" r="1.5" fill={p.bg} />
          <rect x="13" y="36" width="22" height="3.5" rx="1.5" fill={p.secondary} />
        </svg>
      );
    case 'dice':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill={p.bg} />
          <rect
            x="10"
            y="16"
            width="17"
            height="17"
            rx="3.5"
            transform="rotate(-10 18 24)"
            fill={p.accent}
            stroke={p.secondary}
            strokeWidth="1.5"
          />
          <rect
            x="22"
            y="14"
            width="17"
            height="17"
            rx="3.5"
            transform="rotate(8 30 22)"
            fill={p.accent}
            stroke={p.secondary}
            strokeWidth="1.5"
          />
          <circle cx="17" cy="24" r="2" fill={p.secondary} />
          <circle cx="28" cy="20" r="1.7" fill={p.bg} />
          <circle cx="33" cy="25" r="1.7" fill={p.bg} />
        </svg>
      );
    case 'owl':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill={p.bg} />
          <path
            d="M13 14L18 18H30L35 14C36 23 35 34 24 38C13 34 12 23 13 14Z"
            fill={p.secondary}
          />
          <circle cx="19" cy="23" r="4.5" fill={p.accent} />
          <circle cx="29" cy="23" r="4.5" fill={p.accent} />
          <circle cx="19" cy="23" r="2" fill={p.bg} />
          <circle cx="29" cy="23" r="2" fill={p.bg} />
          <polygon points="24,25 21.5,29 26.5,29" fill="#e5b869" />
        </svg>
      );
    case 'lion':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill={p.bg} />
          <polygon
            points="24,8 29,13 36,12 35,19 40,24 35,29 36,36 29,35 24,40 19,35 12,36 13,29 8,24 13,19 12,12 19,13"
            fill={p.secondary}
          />
          <circle cx="24" cy="24" r="9.5" fill={p.accent} />
          <circle cx="20.5" cy="22.5" r="1.5" fill={p.bg} />
          <circle cx="27.5" cy="22.5" r="1.5" fill={p.bg} />
          <polygon points="24,24.5 22,27.5 26,27.5" fill={p.bg} />
        </svg>
      );
    case 'falcon':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill={p.bg} />
          <path
            d="M11 33C14 21 21 13 34 12L30 20L36 22L28 28L25 36L11 33Z"
            fill={p.accent}
            stroke={p.secondary}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="26" cy="18" r="1.6" fill={p.bg} />
        </svg>
      );
    case 'lotus':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill={p.bg} />
          <path
            d="M24 11C28 17 29 24 24 33C19 24 20 17 24 11Z"
            fill={p.accent}
          />
          <path
            d="M24 33C16 30 12 23 13 17C18 19 22 25 24 33Z"
            fill={p.secondary}
          />
          <path
            d="M24 33C32 30 36 23 35 17C30 19 26 25 24 33Z"
            fill={p.secondary}
          />
          <rect x="14" y="34" width="20" height="3" rx="1.5" fill={p.accent} />
        </svg>
      );
    case 'compass':
      return (
        <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden="true">
          <rect width="48" height="48" fill={p.bg} />
          <circle
            cx="24"
            cy="24"
            r="14"
            fill="none"
            stroke={p.secondary}
            strokeWidth="2"
          />
          <polygon points="24,11 28,24 24,22 20,24" fill={p.accent} />
          <polygon points="24,37 28,24 24,26 20,24" fill={p.secondary} />
          <circle cx="24" cy="24" r="2" fill={p.bg} />
        </svg>
      );
  }
}

const AvatarDisplayComponent: React.FC<AvatarDisplayProps> = ({
  avatar,
  name = 'Аватар',
  size = 'md',
  activeRing = false,
  className = '',
}) => {
  const [imgFailedUrl, setImgFailedUrl] = React.useState<string | null>(null);
  const showCustomImg =
    avatar.type === 'custom' &&
    Boolean(avatar.dataUrl) &&
    imgFailedUrl !== avatar.dataUrl;

  return (
    <div
      className={`relative shrink-0 overflow-hidden border transition-[border-color,box-shadow,opacity] duration-150 ${SIZE_CLASSES[size]} ${
        activeRing
          ? 'border-[var(--color-accent)] ring-2 ring-[var(--color-accent)]/45 shadow-[0_0_12px_var(--color-accent-soft)]'
          : 'border-[var(--color-border-strong)]'
      } ${className}`}
    >
      {showCustomImg && avatar.type === 'custom' ? (
        <img
          src={avatar.dataUrl}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailedUrl(avatar.dataUrl)}
          className="w-full h-full object-cover"
        />
      ) : (
        renderPresetSvg(avatar.type === 'preset' ? avatar.id : 'crown')
      )}
    </div>
  );
};

export const AvatarDisplay = React.memo(AvatarDisplayComponent);
AvatarDisplay.displayName = 'AvatarDisplay';
