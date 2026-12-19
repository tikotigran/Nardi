import React, { useEffect, useRef, useState } from 'react';
import { Check, Upload, User, X } from 'lucide-react';
import { AppLanguage, PlayerAvatar, PlayerProfile } from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import {
  PRESET_AVATARS,
  compressAvatarImage,
} from '../services/profileService';
import { AvatarDisplay } from './AvatarDisplay';
import { LanguageSwitcher } from './LanguageSwitcher';

interface ProfileModalProps {
  open: boolean;
  profile: PlayerProfile;
  cloudProfileSynced?: boolean;
  cloudProfileError?: string | null;
  onLanguageChange?: (lang: AppLanguage) => void;
  onSave: (updated: PlayerProfile) => void;
  onClose: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  open,
  profile,
  cloudProfileSynced = true,
  cloudProfileError = null,
  onLanguageChange,
  onSave,
  onClose,
}) => {
  const { t, language } = useI18n();
  const [name, setName] = useState(profile.name);
  const [country, setCountry] = useState(profile.country);
  const [avatar, setAvatar] = useState<PlayerAvatar>(profile.avatar);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setName(profile.name);
      setCountry(profile.country);
      setAvatar(profile.avatar);
      setUploadError(null);
      setUploading(false);
    }
  }, [open, profile]);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('PNG / JPG / WebP');
      return;
    }

    setUploading(true);
    setUploadError(null);
    try {
      const dataUrl = await compressAvatarImage(file);
      setAvatar({ type: 'custom', dataUrl });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim().slice(0, 24) || t('playerDefaultName');
    const trimmedCountry = country.trim().slice(0, 24);
    onSave({
      ...profile,
      name: trimmedName,
      country: trimmedCountry,
      avatar,
      preferredLanguage: language,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto overscroll-contain touch-pan-y theme-scrollbar rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--color-border-subtle)]">
          <div className="flex items-center gap-2.5">
            <User className="w-5 h-5 text-[var(--color-accent)]" />
            <h2
              id="profile-modal-title"
              className="font-display text-2xl font-bold text-[var(--color-text)]"
            >
              {t('profileModalTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {/* Avatar Preview & Upload */}
          <div className="flex items-center gap-4 p-3.5 rounded-xl bg-[var(--color-surface-elevated)] border border-[var(--color-border)]">
            <AvatarDisplay avatar={avatar} name={name} size="xl" activeRing />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-[var(--color-text)] truncate">
                {name.trim() || t('playerDefaultName')}
              </div>
              <div className="text-xs text-[var(--color-text-muted)] mt-0.5 tabular-nums">
                {t('accountRatingBadge', {
                  rating: cloudProfileSynced ? profile.rating : '—',
                })}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                  data-testid="avatar-file-input"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface-active)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-text)] transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  <span>
                    {uploading ? t('accountUploading') : t('accountUploadPhoto')}
                  </span>
                </button>
                {avatar.type === 'custom' && (
                  <button
                    type="button"
                    onClick={() => setAvatar({ type: 'preset', id: 'crown' })}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
                  >
                    {t('accountResetAvatar')}
                  </button>
                )}
              </div>
              {uploadError && (
                <p className="text-xs text-rose-400 mt-1.5">{uploadError}</p>
              )}
            </div>
          </div>

          {/* Preset Avatars Grid */}
          <div>
            <div className="text-xs font-semibold tracking-wider text-[var(--color-text-muted)] mb-2">
              {t('accountAvatarCollection')}
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
              {PRESET_AVATARS.map((item) => {
                const isSelected =
                  avatar.type === 'preset' && avatar.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAvatar({ type: 'preset', id: item.id })}
                    title={item.label}
                    aria-label={item.label}
                    data-preset-avatar={item.id}
                    className={`relative flex flex-col items-center p-1 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[var(--color-accent)] bg-[var(--color-surface-active)] ring-1 ring-[var(--color-accent)]'
                        : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-elevated)] hover:border-[var(--color-border-strong)]'
                    }`}
                  >
                    <AvatarDisplay
                      avatar={{ type: 'preset', id: item.id }}
                      name={item.label}
                      size="md"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Name & Country Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="profile-name-input"
                className="block text-xs font-semibold tracking-wider text-[var(--color-text-muted)] mb-1.5"
              >
                {t('accountNameLabel')}
              </label>
              <input
                id="profile-name-input"
                type="text"
                maxLength={24}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('accountNamePlaceholder')}
                data-testid="profile-name-input"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="profile-country-input"
                className="block text-xs font-semibold tracking-wider text-[var(--color-text-muted)] mb-1.5"
              >
                {t('profileModalCountryOptional')}
              </label>
              <input
                id="profile-country-input"
                type="text"
                maxLength={24}
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder={t('accountCountryPlaceholder')}
                data-testid="profile-country-input"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-dim)] focus:outline-none focus:border-[var(--color-accent)]"
              />
            </div>
          </div>

          {/* Language Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5">
            <span className="text-xs font-semibold tracking-wider text-[var(--color-text-muted)]">
              {t('accountLanguageLabel')}
            </span>
            <LanguageSwitcher
              onLanguageChange={onLanguageChange}
              testId="profile-modal-language-switcher"
            />
          </div>

          {/* Player Statistics */}
          <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-3.5">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="text-xs font-semibold tracking-wider text-[var(--color-text-muted)]">
                {t('profileModalStatsTitle')}
              </div>
              {!cloudProfileSynced && (
                <span className="text-[11px] font-medium text-rose-300">
                  {cloudProfileError === 'permission-denied'
                    ? t('accountProfileAccessDeniedShort')
                    : t('accountProfileSyncingShort')}
                </span>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div>
                <div className="font-mono-tabular text-lg font-bold text-[var(--color-text)]">
                  {cloudProfileSynced ? profile.stats.matchesPlayed : '—'}
                </div>
                <div className="text-[11px] text-[var(--color-text-dim)]">
                  {t('statMatches')}
                </div>
              </div>
              <div>
                <div className="font-mono-tabular text-lg font-bold text-emerald-400">
                  {cloudProfileSynced ? profile.stats.wins : '—'}
                </div>
                <div className="text-[11px] text-[var(--color-text-dim)]">{t('statWins')}</div>
              </div>
              <div>
                <div className="font-mono-tabular text-lg font-bold text-[var(--color-accent)]">
                  {cloudProfileSynced ? profile.stats.marsWins : '—'}
                </div>
                <div className="text-[11px] text-[var(--color-text-dim)]">{t('statMars')}</div>
              </div>
              <div>
                <div className="font-mono-tabular text-lg font-bold text-[var(--color-text)]">
                  {cloudProfileSynced ? profile.stats.currentStreak : '—'}
                </div>
                <div className="text-[11px] text-[var(--color-text-dim)]">
                  {t('statStreak')}
                </div>
              </div>
            </div>
          </div>

          {/* Save / Cancel Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-sm font-semibold text-[var(--color-text-secondary)] transition-colors cursor-pointer"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              data-testid="profile-save-btn"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-sm font-bold text-[var(--color-accent-text)] transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{t('save')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
