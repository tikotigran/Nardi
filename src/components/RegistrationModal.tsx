import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  Loader2,
  LogIn,
  Upload,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { GameMode, PlayerAvatar, PlayerProfile } from '../game/types';
import {
  PRESET_AVATARS,
  compressAvatarImage,
} from '../services/profileService';
import { AvatarDisplay } from './AvatarDisplay';

export interface RegistrationFormValues {
  name: string;
  country: string;
  preferredMode: GameMode;
  avatar: PlayerAvatar;
}

interface RegistrationModalProps {
  authUser: User | null;
  authLoading: boolean;
  authError: string | null;
  busy: boolean;
  initialProfile: PlayerProfile;
  inviteRoomCode?: string;
  onRegisterGoogle: (values: RegistrationFormValues) => Promise<void>;
  onSignInGoogle: () => Promise<void>;
  onCompleteCloudRegistration: (values: RegistrationFormValues) => Promise<void>;
  onContinueAsGuest: (values: RegistrationFormValues) => void;
}

export const RegistrationModal: React.FC<RegistrationModalProps> = ({
  authUser,
  authLoading,
  authError,
  busy,
  initialProfile,
  inviteRoomCode,
  onRegisterGoogle,
  onSignInGoogle,
  onCompleteCloudRegistration,
  onContinueAsGuest,
}) => {
  const [tab, setTab] = useState<'register' | 'login'>(
    inviteRoomCode ? 'login' : 'register'
  );
  const [name, setName] = useState(() =>
    initialProfile.name === 'Игрок' ? '' : initialProfile.name
  );
  const [country, setCountry] = useState(initialProfile.country);
  const [preferredMode, setPreferredMode] = useState<GameMode>(
    initialProfile.preferredMode
  );
  const [avatar, setAvatar] = useState<PlayerAvatar>(initialProfile.avatar);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (authUser?.displayName && !name.trim()) {
      setName(authUser.displayName.trim().slice(0, 24));
    }
  }, [authUser, name]);

  const isCompletingGoogleRegistration = Boolean(authUser);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Выберите изображение (PNG, JPG или WebP)');
      return;
    }

    setUploading(true);
    setUploadError(null);
    try {
      const dataUrl = await compressAvatarImage(file);
      setAvatar({ type: 'custom', dataUrl });
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Не удалось загрузить фото'
      );
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const collectValues = (): RegistrationFormValues => ({
    name: name.trim().slice(0, 24) || 'Игрок',
    country: country.trim().slice(0, 24),
    preferredMode,
    avatar,
  });

  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setFormError('Введите имя или никнейм (минимум 2 символа).');
      return;
    }

    const values = collectValues();
    if (isCompletingGoogleRegistration) {
      void onCompleteCloudRegistration(values);
    } else {
      void onRegisterGoogle(values);
    }
  };

  return (
    <main
      className="min-h-screen w-full wood-table-bg flex items-center justify-center p-4 sm:p-6"
      data-testid="registration-screen"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#6e4b2d] bg-[#1a110b]/95 text-[#f3ead8] shadow-[0_28px_70px_rgba(0,0,0,0.75)] overflow-hidden">
        {/* Header with Classic Narde Emblem */}
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-[#3a2618] bg-[#140d08]/90">
          <div className="flex items-center gap-3">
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
                {isCompletingGoogleRegistration
                  ? 'Завершение регистрации'
                  : 'Добро пожаловать в Нарды'}
              </h1>
              <p className="text-xs text-[#bfa98a] mt-0.5">
                {inviteRoomCode
                  ? `Приглашение в комнату ${inviteRoomCode} — войдите, чтобы начать матч`
                  : isCompletingGoogleRegistration
                  ? 'Задайте имя игрока и выберите аватар для вашего профиля'
                  : 'Зарегистрируйте профиль игрока для онлайн-матчей и сохранения рейтинга'}
              </p>
            </div>
          </div>

          {!isCompletingGoogleRegistration && (
            <div className="grid grid-cols-2 gap-2 mt-4">
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setFormError(null);
                }}
                data-testid="auth-tab-register"
                className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  tab === 'register'
                    ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                    : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:text-[#f3ead8]'
                }`}
              >
                <UserPlus className="w-4 h-4 text-[#d4a359]" />
                <span>Регистрация</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setFormError(null);
                }}
                data-testid="auth-tab-login"
                className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  tab === 'login'
                    ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                    : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:text-[#f3ead8]'
                }`}
              >
                <LogIn className="w-4 h-4 text-[#d4a359]" />
                <span>Войти</span>
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4">
          {authLoading ? (
            <div className="flex flex-col items-center justify-center py-8 gap-3 text-xs text-[#cbb699]">
              <Loader2 className="w-6 h-6 animate-spin text-[#d4a359]" />
              <span>Проверка аккаунта…</span>
            </div>
          ) : tab === 'login' && !isCompletingGoogleRegistration ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#3d291a] bg-[#22160e] p-4 space-y-2">
                <div className="text-sm font-semibold text-[#faf2e4]">
                  Вход в существующий аккаунт
                </div>
                <p className="text-xs text-[#bfa98a] leading-relaxed">
                  Войдите через Google, чтобы загрузить сохранённый профиль, рейтинг, статистику побед и играть онлайн с друзьями.
                </p>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void onSignInGoogle()}
                data-testid="entry-google-login-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-55 text-[#1a1008] font-bold text-sm shadow-[0_10px_24px_rgba(212,163,89,0.24)] transition-all cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span>Войти через Google</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              {isCompletingGoogleRegistration && authUser && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#231911] border border-[#563b22] text-xs text-[#e5b869]">
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    Аккаунт Google подключён ({authUser.email})
                  </span>
                </div>
              )}

              {/* Avatar Selection */}
              <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#241810] border border-[#3d291a]">
                <AvatarDisplay
                  avatar={avatar}
                  name={name || 'Игрок'}
                  size="lg"
                  activeRing
                />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-[#faf2e4]">
                    Аватар игрока
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#593c26] bg-[#302015] hover:bg-[#3c281b] text-xs font-semibold text-[#f3ead8] transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#e5b869]" />
                      <span>{uploading ? 'Загрузка…' : 'Своё фото'}</span>
                    </button>
                    {avatar.type === 'custom' && (
                      <button
                        type="button"
                        onClick={() =>
                          setAvatar({ type: 'preset', id: 'crown' })
                        }
                        className="px-2 py-1 text-xs text-[#cbb699] hover:text-[#faf2e4]"
                      >
                        Сбросить
                      </button>
                    )}
                  </div>
                  {uploadError && (
                    <p className="text-[11px] text-[#f87171] mt-1">
                      {uploadError}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                {PRESET_AVATARS.map((item) => {
                  const isSelected =
                    avatar.type === 'preset' && avatar.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAvatar({ type: 'preset', id: item.id })}
                      title={item.label}
                      aria-label={`Выбрать аватар ${item.label}`}
                      className={`flex flex-col items-center p-1 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#e5b869] bg-[#362315] ring-1 ring-[#e5b869]'
                          : 'border-[#3a2618] bg-[#21160f] hover:border-[#6a482d]'
                      }`}
                    >
                      <AvatarDisplay
                        avatar={{ type: 'preset', id: item.id }}
                        name={item.label}
                        size="sm"
                      />
                    </button>
                  );
                })}
              </div>

              {/* Name & Country */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="reg-name-input"
                    className="block text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5"
                  >
                    Имя / Никнейм *
                  </label>
                  <input
                    id="reg-name-input"
                    type="text"
                    maxLength={24}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Например, Артём"
                    data-testid="reg-name-input"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#4a311f] bg-[#140d09] text-sm text-[#faf2e4] placeholder:text-[#7c644c] focus:outline-none focus:border-[#d4a359]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-country-input"
                    className="block text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5"
                  >
                    Город / Страна
                  </label>
                  <input
                    id="reg-country-input"
                    type="text"
                    maxLength={24}
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="Необязательно"
                    data-testid="reg-country-input"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#4a311f] bg-[#140d09] text-sm text-[#faf2e4] placeholder:text-[#7c644c] focus:outline-none focus:border-[#d4a359]"
                  />
                </div>
              </div>

              {/* Preferred Mode */}
              <div>
                <div className="text-xs font-semibold tracking-wider text-[#b99f7d] mb-1.5">
                  Предпочитаемый режим
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPreferredMode('short')}
                    className={`px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                      preferredMode === 'short'
                        ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                        : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:text-[#f3ead8]'
                    }`}
                  >
                    Короткие нарды
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreferredMode('long')}
                    className={`px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                      preferredMode === 'long'
                        ? 'bg-[#362215] border-[#d4a359] text-[#faf2e4]'
                        : 'bg-[#1c130d] border-[#3d281a] text-[#bca587] hover:text-[#f3ead8]'
                    }`}
                  >
                    Длинные нарды
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                data-testid="reg-submit-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#d4a359] hover:bg-[#e1b46c] disabled:opacity-55 text-[#1a1008] font-bold text-sm shadow-[0_10px_24px_rgba(212,163,89,0.24)] transition-all cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isCompletingGoogleRegistration ? (
                  <Check className="w-4 h-4" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>
                  {isCompletingGoogleRegistration
                    ? 'Завершить регистрацию'
                    : 'Зарегистрироваться через Google'}
                </span>
              </button>
            </form>
          )}

          {(formError || authError) && (
            <p
              className="text-xs text-[#fca5a5] leading-relaxed"
              data-testid="reg-error-msg"
            >
              {formError || authError}
            </p>
          )}

          {!authLoading && !isCompletingGoogleRegistration && (
            <div className="pt-2 border-t border-[#322115] flex items-center justify-between gap-3">
              <span className="text-[11px] text-[#9e8669]">
                Без регистрации доступна игра против ИИ.
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => onContinueAsGuest(collectValues())}
                data-testid="continue-guest-btn"
                className="text-xs font-semibold text-[#e5b869] hover:text-[#f5d597] underline underline-offset-4 shrink-0 cursor-pointer"
              >
                Войти как гость
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
};
