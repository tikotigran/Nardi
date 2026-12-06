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
      <div className="w-full max-w-md rounded-2xl border border-[var(--app-panel-border,#6e4b2d)] bg-[var(--app-panel-bg,#1a110b)]/95 text-[#f3ead8] shadow-[0_28px_70px_rgba(0,0,0,0.75)] overflow-hidden">
        {/* Header with Classic Narde Emblem & Language Switcher */}
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-[#3a2618] bg-[#140d08]/90">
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
                  fill="#29180e"
                  stroke="#d4a359"
                  strokeWidth="2"
                />
                <polygon points="12,10 22,10 17,32" fill="#9c4828" />
                <polygon points="34,46 44,46 39,24" fill="#d4a359" />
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
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#faf2e4] leading-tight">
                  {t('nardeTitle')}
                </h1>
                <p className="text-xs text-[#bfa98a] mt-0.5">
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
            className="grid grid-cols-2 gap-1.5 mt-4 p-1 rounded-xl bg-[#110b07] border border-[#3a2618]"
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
                  ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
                  : 'text-[#bca587] hover:text-[#f3ead8] border border-transparent'
              }`}
            >
              <LogIn className="w-4 h-4 text-[#d4a359]" />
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
                  ? 'bg-[#362215] text-[#faf2e4] border border-[#d4a359]/60'
                  : 'text-[#bca587] hover:text-[#f3ead8] border border-transparent'
              }`}
            >
              <UserPlus className="w-4 h-4 text-[#d4a359]" />
              <span>{t('authTabRegister')}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4">
          {authLoading ? (
            <div className="flex flex-col items-center justify-center py-8 gap-3 text-xs text-[#cbb699]">
              <Loader2 className="w-6 h-6 animate-spin text-[#d4a359]" />
              <span>{t('authCheckingAccount')}</span>
            </div>
          ) : tab === 'login' ? (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-[#cbb699] leading-relaxed">
                {t('authLoginDesc')}
              </p>

              <button
                type="button"
                disabled={busy}
                onClick={() => void onSignInGoogle()}
                data-testid="entry-google-login-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--app-accent,#d4a359)] hover:brightness-110 disabled:opacity-55 text-[var(--app-accent-text,#1a1008)] font-bold text-sm shadow-[0_10px_24px_rgba(212,163,89,0.24)] transition-all whitespace-nowrap cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span>{t('authSignInGoogle')}</span>
              </button>

              <div className="pt-3 border-t border-[#322115] flex items-center justify-between gap-3">
                <span className="text-xs text-[#9e8669]">
                  {t('authQuickGuestHint')}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onContinueAsGuest}
                  data-testid="continue-guest-btn"
                  className="px-3.5 py-2 rounded-lg border border-[#4e3421] bg-[#241810] hover:bg-[#322116] text-xs font-semibold text-[#e5b869] hover:text-[#f5d597] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {t('authContinueGuest')}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-[#cbb699] leading-relaxed">
                {t('authRegisterDesc')}
              </p>

              <button
                type="button"
                disabled={busy}
                onClick={() => void onRegisterGoogle()}
                data-testid="reg-submit-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--app-accent,#d4a359)] hover:brightness-110 disabled:opacity-55 text-[var(--app-accent-text,#1a1008)] font-bold text-sm shadow-[0_10px_24px_rgba(212,163,89,0.24)] transition-all whitespace-nowrap cursor-pointer"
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
