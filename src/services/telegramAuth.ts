import { AppLanguage, PlayerAvatar, PlayerProfile } from '../game/types';
import { isSupportedLanguage } from '../i18n/i18nLogic';
import { createDefaultProfile } from './profileService';

export interface TelegramWebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
}

export interface TelegramSafeAreaInsets {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

export interface TelegramWebAppLike {
  initData?: string;
  initDataUnsafe?: {
    user?: TelegramWebAppUser;
  };
  version?: string;
  isExpanded?: boolean;
  isFullscreen?: boolean;
  viewportHeight?: number;
  viewportStableHeight?: number;
  safeAreaInset?: TelegramSafeAreaInsets;
  contentSafeAreaInset?: TelegramSafeAreaInsets;
  ready?: () => void;
  expand?: () => void;
  requestFullscreen?: () => unknown;
  disableVerticalSwipes?: () => unknown;
  setHeaderColor?: (color: string) => unknown;
  setBackgroundColor?: (color: string) => unknown;
  onEvent?: (eventType: string, callback: () => void) => void;
  offEvent?: (eventType: string, callback: () => void) => void;
}

export interface TelegramWebAppInitOptions {
  backgroundColor?: string;
  requestFullscreen?: boolean;
}

export interface TelegramEnvironmentSource {
  Telegram?: {
    WebApp?: TelegramWebAppLike;
  };
  location?: {
    hash?: string;
    search?: string;
  };
}

export interface TelegramUserContext {
  id: number;
  displayName: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  photoUrl?: string;
  languageCode?: AppLanguage;
  rawLanguageCode?: string;
}

export interface TelegramEnvironmentDetection {
  isMiniApp: boolean;
  webApp: TelegramWebAppLike | null;
  initData: string;
  user: TelegramWebAppUser | null;
}

const TG_PROFILE_STORAGE_PREFIX = 'narde_tg_profile_v1_';

function isValidTelegramUser(raw: unknown): raw is TelegramWebAppUser {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as { id?: unknown };
  return (
    typeof candidate.id === 'number' &&
    Number.isFinite(candidate.id) &&
    candidate.id > 0
  );
}

export function parseTelegramUserFromInitData(
  initData: string
): TelegramWebAppUser | null {
  const trimmed = initData.trim();
  if (!trimmed) return null;
  try {
    const params = new URLSearchParams(trimmed);
    const rawUser = params.get('user');
    if (!rawUser) return null;
    const parsed = JSON.parse(rawUser) as unknown;
    return isValidTelegramUser(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractRawTgWebAppDataFromLocation(location?: {
  hash?: string;
  search?: string;
}): string {
  if (!location) return '';
  const candidates = [location.hash ?? '', location.search ?? ''];
  for (const rawPart of candidates) {
    const cleaned = rawPart.replace(/^[?#]/, '');
    if (!cleaned) continue;
    try {
      const params = new URLSearchParams(cleaned);
      const val = params.get('tgWebAppData');
      if (val && val.trim()) {
        return val.trim();
      }
    } catch {
      // Ignore malformed query/hash strings
    }
  }
  return '';
}

export function detectTelegramEnvironment(
  source?: TelegramEnvironmentSource | null
): TelegramEnvironmentDetection {
  if (!source) {
    return {
      isMiniApp: false,
      webApp: null,
      initData: '',
      user: null,
    };
  }

  const webApp = source.Telegram?.WebApp ?? null;
  const webAppInitData =
    typeof webApp?.initData === 'string' ? webApp.initData.trim() : '';
  const unsafeUser = isValidTelegramUser(webApp?.initDataUnsafe?.user)
    ? webApp!.initDataUnsafe!.user!
    : null;

  const urlInitData = extractRawTgWebAppDataFromLocation(source.location);
  const initData = webAppInitData || urlInitData;
  const parsedUser =
    unsafeUser ??
    (initData ? parseTelegramUserFromInitData(initData) : null);

  const isMiniApp = Boolean(initData.length > 0 || parsedUser?.id);

  return {
    isMiniApp,
    webApp,
    initData,
    user: parsedUser,
  };
}

export function isTelegramMiniApp(): boolean {
  if (typeof window === 'undefined') return false;
  return detectTelegramEnvironment(
    window as unknown as TelegramEnvironmentSource
  ).isMiniApp;
}

export function getTelegramUserContext(
  source?: TelegramEnvironmentSource | null
): TelegramUserContext | null {
  const target =
    source ??
    (typeof window !== 'undefined'
      ? (window as unknown as TelegramEnvironmentSource)
      : null);
  const detected = detectTelegramEnvironment(target);
  if (!detected.isMiniApp || !detected.user) {
    return null;
  }

  const u = detected.user;
  const fullName = [u.first_name, u.last_name]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim())
    .join(' ');
  const handle =
    typeof u.username === 'string' && u.username.trim()
      ? `@${u.username.trim()}`
      : '';
  const displayName =
    (fullName || handle || `TG #${u.id}`).slice(0, 24) || `TG #${u.id}`;

  const photoUrl =
    typeof u.photo_url === 'string' &&
    u.photo_url.trim().startsWith('https://') &&
    u.photo_url.trim().length <= 2048
      ? u.photo_url.trim()
      : undefined;

  const rawLang =
    typeof u.language_code === 'string'
      ? u.language_code.trim().toLowerCase().slice(0, 2)
      : '';
  const languageCode = isSupportedLanguage(rawLang) ? rawLang : undefined;

  const firstName =
    typeof u.first_name === 'string' && u.first_name.trim()
      ? u.first_name.trim().slice(0, 64)
      : undefined;
  const lastName =
    typeof u.last_name === 'string' && u.last_name.trim()
      ? u.last_name.trim().slice(0, 64)
      : undefined;
  const rawLanguageCode =
    typeof u.language_code === 'string' && u.language_code.trim()
      ? u.language_code.trim().slice(0, 16)
      : undefined;

  return {
    id: u.id,
    displayName,
    ...(firstName ? { firstName } : {}),
    ...(lastName ? { lastName } : {}),
    ...(typeof u.username === 'string' && u.username.trim()
      ? { username: u.username.trim().slice(0, 64) }
      : {}),
    ...(photoUrl ? { photoUrl } : {}),
    ...(languageCode ? { languageCode } : {}),
    ...(rawLanguageCode ? { rawLanguageCode } : {}),
  };
}

const DEFAULT_TELEGRAM_BG_COLOR = '#140f0b';
let hasRequestedFullscreen = false;
let hasSubscribedSafeAreaEvents = false;
let pendingScriptLoadListener = false;
let latestBgColor = DEFAULT_TELEGRAM_BG_COLOR;

export function normalizeTelegramHexColor(color?: string | null): string {
  if (typeof color !== 'string') return DEFAULT_TELEGRAM_BG_COLOR;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return DEFAULT_TELEGRAM_BG_COLOR;
}

export function syncTelegramSafeAreaCssVars(
  webApp: TelegramWebAppLike | null | undefined
): void {
  if (typeof document === 'undefined' || !webApp) return;
  try {
    const rootStyle = document.documentElement.style;
    const safeTop = webApp.safeAreaInset?.top;
    const safeBottom = webApp.safeAreaInset?.bottom;
    const contentTop = webApp.contentSafeAreaInset?.top;
    const contentBottom = webApp.contentSafeAreaInset?.bottom;

    if (typeof safeTop === 'number' && Number.isFinite(safeTop) && safeTop >= 0) {
      rootStyle.setProperty(
        '--tg-js-safe-area-inset-top',
        `${Math.round(safeTop)}px`
      );
    }
    if (
      typeof safeBottom === 'number' &&
      Number.isFinite(safeBottom) &&
      safeBottom >= 0
    ) {
      rootStyle.setProperty(
        '--tg-js-safe-area-inset-bottom',
        `${Math.round(safeBottom)}px`
      );
    }
    if (
      typeof contentTop === 'number' &&
      Number.isFinite(contentTop) &&
      contentTop >= 0
    ) {
      rootStyle.setProperty(
        '--tg-js-content-safe-area-inset-top',
        `${Math.round(contentTop)}px`
      );
    }
    if (
      typeof contentBottom === 'number' &&
      Number.isFinite(contentBottom) &&
      contentBottom >= 0
    ) {
      rootStyle.setProperty(
        '--tg-js-content-safe-area-inset-bottom',
        `${Math.round(contentBottom)}px`
      );
    }

    const needsFullscreenFallbackTop =
      webApp.isFullscreen === true &&
      !(typeof contentTop === 'number' && contentTop > 0);
    rootStyle.setProperty(
      '--tg-js-fullscreen-min-top',
      needsFullscreenFallbackTop ? '44px' : '0px'
    );

    const tgViewportHeight =
      typeof webApp.viewportHeight === 'number' &&
      Number.isFinite(webApp.viewportHeight) &&
      webApp.viewportHeight > 0
        ? webApp.viewportHeight
        : typeof webApp.viewportStableHeight === 'number' &&
            Number.isFinite(webApp.viewportStableHeight) &&
            webApp.viewportStableHeight > 0
          ? webApp.viewportStableHeight
          : null;
    if (tgViewportHeight !== null) {
      rootStyle.setProperty(
        '--tg-viewport-height',
        `${Math.round(tgViewportHeight)}px`
      );
    }
  } catch {
    // Ignore DOM styling errors
  }
}

export function initializeTelegramWebApp(
  webApp: TelegramWebAppLike | null | undefined,
  options: TelegramWebAppInitOptions = {}
): void {
  if (!webApp) return;
  const bgColor = normalizeTelegramHexColor(options.backgroundColor);

  try {
    webApp.ready?.();
  } catch {
    // Ignore WebView bridge errors
  }

  try {
    webApp.expand?.();
  } catch {
    // Ignore WebView bridge errors
  }

  try {
    if (typeof webApp.disableVerticalSwipes === 'function') {
      webApp.disableVerticalSwipes();
    }
  } catch {
    // Ignore WebView bridge errors
  }

  try {
    if (typeof webApp.setHeaderColor === 'function') {
      webApp.setHeaderColor(bgColor);
    }
  } catch {
    // Ignore WebView bridge errors
  }

  try {
    if (typeof webApp.setBackgroundColor === 'function') {
      webApp.setBackgroundColor(bgColor);
    }
  } catch {
    // Ignore WebView bridge errors
  }

  if (options.requestFullscreen !== false) {
    try {
      if (typeof webApp.requestFullscreen === 'function') {
        const result = webApp.requestFullscreen();
        if (result && typeof (result as Promise<unknown>).then === 'function') {
          void (result as Promise<unknown>)
            .then(() => {
              try {
                if (typeof webApp.disableVerticalSwipes === 'function') {
                  webApp.disableVerticalSwipes();
                }
              } catch {
                // Ignore WebView bridge errors
              }
            })
            .catch(() => {});
        }
      }
    } catch {
      // Ignore WebView bridge errors
    }
  }
}

export function applyTelegramThemeColors(backgroundColor?: string): void {
  latestBgColor = normalizeTelegramHexColor(backgroundColor);
  if (typeof window === 'undefined') return;
  try {
    const { isMiniApp, webApp } = detectTelegramEnvironment(
      window as unknown as TelegramEnvironmentSource
    );
    if (!isMiniApp || !webApp) return;
    if (typeof webApp.setHeaderColor === 'function') {
      webApp.setHeaderColor(latestBgColor);
    }
    if (typeof webApp.setBackgroundColor === 'function') {
      webApp.setBackgroundColor(latestBgColor);
    }
  } catch {
    // Ignore WebView bridge errors
  }
}

export function notifyTelegramWebAppReady(backgroundColor?: string): void {
  if (backgroundColor) {
    latestBgColor = normalizeTelegramHexColor(backgroundColor);
  }
  if (typeof window === 'undefined') return;
  try {
    const { isMiniApp, webApp } = detectTelegramEnvironment(
      window as unknown as TelegramEnvironmentSource
    );
    if (!isMiniApp) return;

    if (typeof document !== 'undefined') {
      document.documentElement.classList.add('tg-mini-app');
    }

    if (!webApp) {
      if (!pendingScriptLoadListener && typeof document !== 'undefined') {
        const tgScript = document.querySelector(
          'script[src*="telegram-web-app.js"]'
        );
        if (tgScript) {
          pendingScriptLoadListener = true;
          tgScript.addEventListener(
            'load',
            () => {
              notifyTelegramWebAppReady(latestBgColor);
            },
            { once: true }
          );
        }
      }
      return;
    }

    const shouldRequestFullscreen = !hasRequestedFullscreen;
    hasRequestedFullscreen = true;
    initializeTelegramWebApp(webApp, {
      backgroundColor: latestBgColor,
      requestFullscreen: shouldRequestFullscreen,
    });
    syncTelegramSafeAreaCssVars(webApp);

    if (
      !hasSubscribedSafeAreaEvents &&
      typeof webApp.onEvent === 'function'
    ) {
      hasSubscribedSafeAreaEvents = true;
      const handleViewportOrInsetUpdate = () => {
        syncTelegramSafeAreaCssVars(webApp);
        try {
          if (typeof webApp.disableVerticalSwipes === 'function') {
            webApp.disableVerticalSwipes();
          }
        } catch {
          // Ignore WebView bridge errors
        }
      };
      webApp.onEvent('safeAreaChanged', handleViewportOrInsetUpdate);
      webApp.onEvent('contentSafeAreaChanged', handleViewportOrInsetUpdate);
      webApp.onEvent('fullscreenChanged', handleViewportOrInsetUpdate);
      webApp.onEvent('viewportChanged', handleViewportOrInsetUpdate);
    }
  } catch {
    // Ignore WebView bridge errors
  }
}

export function getTelegramActorId(tgUserId: number): string {
  return `tg_${Math.max(1, Math.trunc(tgUserId))}`;
}

export function isTelegramActorId(id?: string | null): boolean {
  return typeof id === 'string' && /^tg_[0-9]+$/.test(id);
}

/**
 * Resolves the canonical Firestore document/actor ID for the active session:
 * - In Telegram Mini App with an anonymous Firebase session (or no Firebase user),
 *   returns the stable `tg_${telegramId}` key so profile, balance, rating, and stats
 *   persist across anonymous Auth UID rotations.
 * - For Google (non-anonymous) or regular browser sessions, returns `authUid`.
 */
export function resolveCanonicalPlayerId(params: {
  authUid?: string | null;
  isAnonymous?: boolean;
  isMiniApp?: boolean;
  telegramUserId?: number | null;
}): string | null {
  const tgId =
    typeof params.telegramUserId === 'number' &&
    Number.isFinite(params.telegramUserId) &&
    params.telegramUserId > 0
      ? Math.trunc(params.telegramUserId)
      : null;

  if (params.isMiniApp && tgId !== null && params.isAnonymous !== false) {
    return getTelegramActorId(tgId);
  }
  return params.authUid || null;
}

export function resolveCurrentCanonicalActorId(
  authUser: { uid: string; isAnonymous?: boolean } | null | undefined
): string | null {
  const miniApp = isTelegramMiniApp();
  const tgUser = miniApp ? getTelegramUserContext() : null;
  return resolveCanonicalPlayerId({
    authUid: authUser?.uid ?? null,
    isAnonymous: authUser?.isAnonymous,
    isMiniApp: miniApp,
    telegramUserId: tgUser?.id ?? null,
  });
}

export function isPlaceholderPlayerName(name?: string | null): boolean {
  if (typeof name !== 'string') return true;
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (/^(игрок|player|гость|guest)$/i.test(trimmed)) return true;
  if (/^tg\s*#\s*\d+$/i.test(trimmed)) return true;
  if (/^id\s+[a-z0-9_-]{1,16}$/i.test(trimmed)) return true;
  return false;
}

export function resolvePlayerDisplayName(params: {
  profile?: Partial<PlayerProfile> | null;
  uid?: string | null;
  liveTgUser?: TelegramUserContext | null;
  maxLength?: number;
}): string {
  const { profile, uid, liveTgUser, maxLength = 32 } = params;
  const clamp = (value: string) => value.trim().slice(0, maxLength);

  // 1. Explicit non-placeholder profile.name (e.g. displayName or user-edited name)
  if (profile?.name && !isPlaceholderPlayerName(profile.name)) {
    return clamp(profile.name);
  }

  // 2. profile firstName + lastName
  const profileFullName = [profile?.firstName, profile?.lastName]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim())
    .join(' ');
  if (profileFullName) {
    return clamp(profileFullName);
  }

  // 3. profile username
  const profileUsername =
    typeof profile?.username === 'string'
      ? profile.username.trim().replace(/^@+/, '')
      : '';
  if (profileUsername) {
    return clamp(`@${profileUsername}`);
  }

  // 4. Live Telegram WebApp context (caller ensures it matches the target player)
  if (liveTgUser) {
    const tgFullName = [liveTgUser.firstName, liveTgUser.lastName]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
      .join(' ');
    if (tgFullName) {
      return clamp(tgFullName);
    }
    const tgUsername =
      typeof liveTgUser.username === 'string'
        ? liveTgUser.username.trim().replace(/^@+/, '')
        : '';
    if (tgUsername) {
      return clamp(`@${tgUsername}`);
    }
    if (
      liveTgUser.displayName &&
      !isPlaceholderPlayerName(liveTgUser.displayName)
    ) {
      return clamp(liveTgUser.displayName);
    }
  }

  // 5. Fallback to TG #<id> ONLY if all real name fields are completely missing
  if (isTelegramActorId(uid)) {
    return clamp(`TG #${uid!.slice(3)}`);
  }
  if (
    profile?.telegramId !== undefined &&
    profile?.telegramId !== null &&
    String(profile.telegramId).trim()
  ) {
    return clamp(`TG #${String(profile.telegramId).trim()}`);
  }
  if (liveTgUser?.id) {
    return clamp(`TG #${liveTgUser.id}`);
  }
  if (profile?.provider === 'telegram' && uid) {
    return clamp(`ID ${uid.slice(0, 8)}`);
  }
  return 'Игрок';
}

export function buildTelegramProfileSeed(
  tgUser: TelegramUserContext | null,
  fallback?: PlayerProfile
): PlayerProfile {
  const base = fallback ?? createDefaultProfile();
  if (!tgUser) return base;

  const resolvedName = resolvePlayerDisplayName({
    profile: {
      ...base,
      name: isPlaceholderPlayerName(tgUser.displayName)
        ? base.name
        : tgUser.displayName,
      firstName: tgUser.firstName ?? base.firstName ?? '',
      lastName: tgUser.lastName ?? base.lastName ?? '',
      username: tgUser.username ?? base.username ?? '',
      telegramId: tgUser.id,
      provider: 'telegram',
    },
    uid: getTelegramActorId(tgUser.id),
    liveTgUser: tgUser,
    maxLength: 24,
  });

  const resolvedAvatar: PlayerAvatar = tgUser.photoUrl
    ? { type: 'custom', dataUrl: tgUser.photoUrl }
    : base.avatar;

  return {
    ...base,
    id: getTelegramActorId(tgUser.id),
    telegramId: tgUser.id,
    username: tgUser.username ?? base.username ?? '',
    firstName: tgUser.firstName ?? base.firstName ?? '',
    lastName: tgUser.lastName ?? base.lastName ?? '',
    languageCode: tgUser.rawLanguageCode ?? tgUser.languageCode ?? base.languageCode ?? '',
    provider: 'telegram',
    name: resolvedName,
    avatar: resolvedAvatar,
    preferredLanguage: base.preferredLanguage ?? tgUser.languageCode,
  };
}

export function loadTelegramLocalProfile(
  tgUser: TelegramUserContext | null,
  fallback?: PlayerProfile
): PlayerProfile {
  const seeded = buildTelegramProfileSeed(tgUser, fallback);
  if (!tgUser || typeof window === 'undefined' || !window.localStorage) {
    return seeded;
  }
  try {
    const raw = window.localStorage.getItem(
      `${TG_PROFILE_STORAGE_PREFIX}${tgUser.id}`
    );
    if (!raw) {
      saveTelegramLocalProfile(tgUser.id, seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const parsedName =
      typeof parsed.name === 'string' && parsed.name.trim()
        ? parsed.name.trim().slice(0, 24)
        : '';
    const effectiveName =
      parsedName &&
      (!isPlaceholderPlayerName(parsedName) ||
        isPlaceholderPlayerName(seeded.name))
        ? parsedName
        : seeded.name;
    return {
      ...seeded,
      name: effectiveName,
      country:
        typeof parsed.country === 'string'
          ? parsed.country.trim().slice(0, 24)
          : seeded.country,
      preferredLanguage: isSupportedLanguage(parsed.preferredLanguage)
        ? parsed.preferredLanguage
        : seeded.preferredLanguage,
      avatar: parsed.avatar ?? seeded.avatar,
      rating: typeof parsed.rating === 'number' ? parsed.rating : seeded.rating,
      stats: parsed.stats ?? seeded.stats,
      gamesPlayed:
        typeof parsed.gamesPlayed === 'number' ? parsed.gamesPlayed : seeded.gamesPlayed,
      wins: typeof parsed.wins === 'number' ? parsed.wins : seeded.wins,
      losses: typeof parsed.losses === 'number' ? parsed.losses : seeded.losses,
      currentWinStreak:
        typeof parsed.currentWinStreak === 'number'
          ? parsed.currentWinStreak
          : seeded.currentWinStreak,
      bestWinStreak:
        typeof parsed.bestWinStreak === 'number'
          ? parsed.bestWinStreak
          : seeded.bestWinStreak,
      modeStats: parsed.modeStats ?? seeded.modeStats,
      coinsBalance:
        typeof parsed.coinsBalance === 'number' && Number.isFinite(parsed.coinsBalance)
          ? Math.max(0, Math.floor(parsed.coinsBalance))
          : seeded.coinsBalance,
      initial1000Granted:
        typeof parsed.initial1000Granted === 'boolean'
          ? parsed.initial1000Granted
          : seeded.initial1000Granted,
      initial1000GrantedAtMs:
        typeof parsed.initial1000GrantedAtMs === 'number' ||
        parsed.initial1000GrantedAtMs === null
          ? parsed.initial1000GrantedAtMs
          : seeded.initial1000GrantedAtMs,
      dailyBonusStreak:
        typeof parsed.dailyBonusStreak === 'number' &&
        Number.isFinite(parsed.dailyBonusStreak)
          ? Math.max(0, Math.min(7, Math.floor(parsed.dailyBonusStreak)))
          : seeded.dailyBonusStreak,
      lastDailyBonusClaimAtMs:
        typeof parsed.lastDailyBonusClaimAtMs === 'number' &&
        Number.isFinite(parsed.lastDailyBonusClaimAtMs) &&
        parsed.lastDailyBonusClaimAtMs > 0
          ? parsed.lastDailyBonusClaimAtMs
          : seeded.lastDailyBonusClaimAtMs,
      lastRescueClaimAtMs:
        typeof parsed.lastRescueClaimAtMs === 'number' &&
        Number.isFinite(parsed.lastRescueClaimAtMs) &&
        parsed.lastRescueClaimAtMs > 0
          ? parsed.lastRescueClaimAtMs
          : seeded.lastRescueClaimAtMs,
    };
  } catch {
    return seeded;
  }
}

export function saveTelegramLocalProfile(
  tgUserId: number,
  profile: PlayerProfile
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      `${TG_PROFILE_STORAGE_PREFIX}${tgUserId}`,
      JSON.stringify(profile)
    );
  } catch {
    // Ignore storage errors in restricted WebViews
  }
}
