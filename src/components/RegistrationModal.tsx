import React, { useState } from 'react';
import { Loader2, LogIn, UserPlus } from 'lucide-react';
import { AppLanguage } from '../game/types';
import { useI18n } from '../i18n/I18nContext';
import { LanguageSwitcher } from './LanguageSwitcher';

interface RegistrationModalProps {
  authLoading: boolean;
  authError: string | null;
  busy: boolean;
  inviteRoomCode?: string;
  onLanguageChange?: (lang: AppLanguage) => void;
  onRegisterGoogle: () => Promise<void>;
  onSignInGoogle: () => Promise<void>;
  onContinueAsGuest: () => void;
}

export const RegistrationModal: React.FC<RegistrationModalProps> = ({
  authLoading,
  authError,
  busy,
  inviteRoomCode,
  onLanguageChange,
  onRegisterGoogle,
  onSignInGoogle,
  onContinueAsGuest,
}) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<'login' | 'register'>('login');

  return (
    <main
      className="min-h-screen w-full wood-table-bg flex items-center justify-center p-4 sm:p-6"
      data-testid="registration-screen"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)]/95 text-[var(--color-text)] shadow-[0_28px_70px_rgba(0,0,0,0.75)] overflow-hidden">
        {/* Header with Classic Narde Emblem & Language Switcher */}
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-deep)]/90">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <svg
                viewBox="0 0 56 56"
                className="w-10 h-10 shrink-0"
                aria-hidden="true"
              >
                <rect
                  x="2"
                  y="2"
                  width="52"
                  height="52"
                  rx="10"
                  fill="var(--color-surface-elevated)"
                  stroke="var(--color-accent)"
                  strokeWidth="2"
                />
                <polygon points="12,10 22,10 17,32" fill="var(--color-accent-deep)" />
                <polygon points="34,46 44,46 39,24" fill="var(--color-accent)" />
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
              <div className="min-w-0">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--color-text)] leading-tight">
                  {t('nardeTitle')}
                </h1>
                <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                  {inviteRoomCode
                    ? t('authInviteSubtitle', { code: inviteRoomCode })
                    : t('authDefaultSubtitle')}
                </p>
              </div>
            </div>

            <LanguageSwitcher
              compact
              onLanguageChange={onLanguageChange}
              testId="reg-language-switcher"
            />
          </div>

          <div
            className="grid grid-cols-2 gap-1.5 mt-4 p-1 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)]"
            role="tablist"
            aria-label={t('authMethodLabel')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'login'}
              onClick={() => setTab('login')}
              data-testid="auth-tab-login"
              className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'login'
                  ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
              }`}
            >
              <LogIn className="w-4 h-4 text-[var(--color-accent)]" />
              <span>{t('authTabLogin')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'register'}
              onClick={() => setTab('register')}
              data-testid="auth-tab-register"
              className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'register'
                  ? 'bg-[var(--color-surface-active)] text-[var(--color-text)] border border-[var(--color-accent-border)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] border border-transparent'
              }`}
            >
              <UserPlus className="w-4 h-4 text-[var(--color-accent)]" />
              <span>{t('authTabRegister')}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4">
          {authLoading ? (
            <div className="flex flex-col items-center justify-center py-8 gap-3 text-xs text-[var(--color-text-secondary)]">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--color-accent)]" />
              <span>{t('authCheckingAccount')}</span>
            </div>
          ) : tab === 'login' ? (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-[var(--color-text-secondary)] leading-relaxed">
                {t('authLoginDesc')}
              </p>

              <button
                type="button"
                disabled={busy}
                onClick={() => void onSignInGoogle()}
                data-testid="entry-google-login-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-55 text-[var(--color-accent-text)] font-bold text-sm shadow-lg transition-all whitespace-nowrap cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span>{t('authSignInGoogle')}</span>
              </button>

              <div className="pt-3 border-t border-[var(--color-border-subtle)] flex items-center justify-between gap-3">
                <span className="text-xs text-[var(--color-text-dim)]">
                  {t('authQuickGuestHint')}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onContinueAsGuest}
                  data-testid="continue-guest-btn"
                  className="px-3.5 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-hover)] text-xs font-semibold text-[var(--color-accent)] hover:text-[var(--color-accent-hover)] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {t('authContinueGuest')}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-[var(--color-text-secondary)] leading-relaxed">
                {t('authRegisterDesc')}
              </p>

              <button
                type="button"
                disabled={busy}
                onClick={() => void onRegisterGoogle()}
                data-testid="reg-submit-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-55 text-[var(--color-accent-text)] font-bold text-sm shadow-lg transition-all whitespace-nowrap cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>{t('authRegisterGoogle')}</span>
              </button>
            </div>
          )}

          {authError && (
            <p
              className="text-xs text-[#fca5a5] leading-relaxed"
              data-testid="reg-error-msg"
            >
              {authError}
            </p>
          )}
        </div>
      </div>
    </main>
  );
};
