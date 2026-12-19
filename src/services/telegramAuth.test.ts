import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTelegramProfileSeed,
  detectTelegramEnvironment,
  getTelegramActorId,
  getTelegramUserContext,
  initializeTelegramWebApp,
  isTelegramActorId,
  loadTelegramLocalProfile,
  normalizeTelegramHexColor,
  parseTelegramUserFromInitData,
  resolveCanonicalPlayerId,
  saveTelegramLocalProfile,
  type TelegramWebAppLike,
} from './telegramAuth';

test('detectTelegramEnvironment returns false for regular browsers and empty WebApp stubs', () => {
  assert.equal(detectTelegramEnvironment(undefined).isMiniApp, false);
  assert.equal(detectTelegramEnvironment({}).isMiniApp, false);
  assert.equal(
    detectTelegramEnvironment({
      Telegram: {
        WebApp: {
          initData: '',
          initDataUnsafe: {},
        },
      },
      location: { hash: '', search: '' },
    }).isMiniApp,
    false
  );
});

test('detectTelegramEnvironment detects Mini App via initData, initDataUnsafe.user.id, or URL tgWebAppData', () => {
  const byUnsafeUser = detectTelegramEnvironment({
    Telegram: {
      WebApp: {
        initData: '',
        initDataUnsafe: {
          user: { id: 123456789, first_name: 'Aram', username: 'aram_narde' },
        },
      },
    },
  });
  assert.equal(byUnsafeUser.isMiniApp, true);
  assert.equal(byUnsafeUser.user?.id, 123456789);

  const encodedInitData = new URLSearchParams({
    user: JSON.stringify({
      id: 987654321,
      first_name: 'Tigran',
      last_name: 'A',
      language_code: 'ru',
    }),
    auth_date: '1700000000',
    hash: 'abc',
  }).toString();

  const byInitData = detectTelegramEnvironment({
    Telegram: {
      WebApp: {
        initData: encodedInitData,
      },
    },
  });
  assert.equal(byInitData.isMiniApp, true);
  assert.equal(byInitData.user?.id, 987654321);

  const byUrlHash = detectTelegramEnvironment({
    location: {
      hash: `#tgWebAppData=${encodeURIComponent(encodedInitData)}&tgWebAppVersion=7.0`,
    },
  });
  assert.equal(byUrlHash.isMiniApp, true);
  assert.equal(byUrlHash.user?.id, 987654321);
});

test('parseTelegramUserFromInitData validates user id strictly', () => {
  assert.equal(parseTelegramUserFromInitData(''), null);
  assert.equal(parseTelegramUserFromInitData('user=%7B%22id%22%3A0%7D'), null);
  assert.equal(
    parseTelegramUserFromInitData('user=%7B%22id%22%3A42%2C%22first_name%22%3A%22Ana%22%7D')?.id,
    42
  );
});

test('getTelegramUserContext and buildTelegramProfileSeed build valid constrained profile bound to Telegram ID', () => {
  const ctx = getTelegramUserContext({
    Telegram: {
      WebApp: {
        initData: 'query_id=AAHdF6IQAAAAAN0XohDhrOrc',
        initDataUnsafe: {
          user: {
            id: 555777999,
            first_name: 'VeryLongFirstName',
            last_name: 'LastNameExtra',
            username: 'narde_pro',
            language_code: 'hy',
            photo_url: 'https://t.me/i/userpic/320/narde_pro.jpg',
          },
        },
      },
    },
  });

  assert.ok(ctx);
  assert.equal(ctx.id, 555777999);
  assert.equal(ctx.displayName.length <= 24, true);
  assert.equal(ctx.languageCode, 'hy');
  assert.equal(ctx.photoUrl, 'https://t.me/i/userpic/320/narde_pro.jpg');

  const profile = buildTelegramProfileSeed(ctx);
  assert.equal(profile.id, getTelegramActorId(555777999));
  assert.equal(profile.id, 'tg_555777999');
  assert.equal(profile.name, ctx.displayName);
  assert.equal(profile.preferredLanguage, 'hy');
  assert.deepEqual(profile.avatar, {
    type: 'custom',
    dataUrl: 'https://t.me/i/userpic/320/narde_pro.jpg',
  });
});

test('initializeTelegramWebApp invokes ready, expand, disableVerticalSwipes, colors, and requestFullscreen safely', async () => {
  const calls: string[] = [];
  const webApp: TelegramWebAppLike = {
    ready: () => calls.push('ready'),
    expand: () => calls.push('expand'),
    disableVerticalSwipes: () => calls.push('disableVerticalSwipes'),
    setHeaderColor: (c) => calls.push(`header:${c}`),
    setBackgroundColor: (c) => calls.push(`bg:${c}`),
    requestFullscreen: () => {
      calls.push('requestFullscreen');
      return Promise.resolve();
    },
  };

  initializeTelegramWebApp(webApp, { backgroundColor: '#1E140D' });
  await Promise.resolve();
  assert.deepEqual(calls, [
    'ready',
    'expand',
    'disableVerticalSwipes',
    'header:#1e140d',
    'bg:#1e140d',
    'requestFullscreen',
    'disableVerticalSwipes',
  ]);

  // Rejected requestFullscreen and older clients without 8.0+ methods must not throw
  initializeTelegramWebApp({
    requestFullscreen: () => Promise.reject(new Error('unsupported')),
  });
  const legacyCalls: string[] = [];
  initializeTelegramWebApp({
    ready: () => legacyCalls.push('ready'),
    expand: () => {
      throw new Error('bridge error');
    },
  });
  assert.deepEqual(legacyCalls, ['ready']);
  assert.equal(normalizeTelegramHexColor('#abc'), '#aabbcc');
  assert.equal(normalizeTelegramHexColor('invalid'), '#140f0b');
});

test('loadTelegramLocalProfile preserves daily bonus, rescue, balance, and mode stats', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
    },
  };
  try {
    const tgUser = { id: 777123, displayName: 'Arman' };
    const seeded = buildTelegramProfileSeed(tgUser);
    saveTelegramLocalProfile(tgUser.id, {
      ...seeded,
      coinsBalance: 1250,
      initial1000Granted: true,
      initial1000GrantedAtMs: 1_700_000_000_000,
      dailyBonusStreak: 3,
      lastDailyBonusClaimAtMs: 1_700_000_100_000,
      lastRescueClaimAtMs: 1_700_000_200_000,
      gamesPlayed: 5,
      wins: 3,
      losses: 2,
      currentWinStreak: 2,
      bestWinStreak: 3,
    });

    const loaded = loadTelegramLocalProfile(tgUser);
    assert.equal(loaded.coinsBalance, 1250);
    assert.equal(loaded.initial1000Granted, true);
    assert.equal(loaded.initial1000GrantedAtMs, 1_700_000_000_000);
    assert.equal(loaded.dailyBonusStreak, 3);
    assert.equal(loaded.lastDailyBonusClaimAtMs, 1_700_000_100_000);
    assert.equal(loaded.lastRescueClaimAtMs, 1_700_000_200_000);
    assert.equal(loaded.gamesPlayed, 5);
    assert.equal(loaded.wins, 3);
    assert.equal(loaded.losses, 2);
    assert.equal(loaded.currentWinStreak, 2);
    assert.equal(loaded.bestWinStreak, 3);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('isTelegramActorId and resolveCanonicalPlayerId keep stable tg_ key for Telegram anonymous sessions only', () => {
  assert.equal(isTelegramActorId('tg_123456'), true);
  assert.equal(isTelegramActorId('tg_0'), true);
  assert.equal(isTelegramActorId('tg_abc'), false);
  assert.equal(isTelegramActorId('anonUid123'), false);
  assert.equal(isTelegramActorId(null), false);

  // Telegram Mini App + anonymous Firebase user -> stable tg_<id>
  assert.equal(
    resolveCanonicalPlayerId({
      authUid: 'anon_uid_1',
      isAnonymous: true,
      isMiniApp: true,
      telegramUserId: 99887766,
    }),
    'tg_99887766'
  );
  // Different anonymous UID rotation -> same stable tg_<id>
  assert.equal(
    resolveCanonicalPlayerId({
      authUid: 'anon_uid_2',
      isAnonymous: true,
      isMiniApp: true,
      telegramUserId: 99887766,
    }),
    'tg_99887766'
  );
  // Telegram Mini App before Firebase Auth completes -> stable tg_<id>
  assert.equal(
    resolveCanonicalPlayerId({
      authUid: null,
      isMiniApp: true,
      telegramUserId: 99887766,
    }),
    'tg_99887766'
  );
  // Google (non-anonymous) inside Telegram WebApp -> keep authUid
  assert.equal(
    resolveCanonicalPlayerId({
      authUid: 'google_uid_abc',
      isAnonymous: false,
      isMiniApp: true,
      telegramUserId: 99887766,
    }),
    'google_uid_abc'
  );
  // Regular browser -> keep authUid
  assert.equal(
    resolveCanonicalPlayerId({
      authUid: 'browser_uid_xyz',
      isAnonymous: true,
      isMiniApp: false,
      telegramUserId: null,
    }),
    'browser_uid_xyz'
  );
});

