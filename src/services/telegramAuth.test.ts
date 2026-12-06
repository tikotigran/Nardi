import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTelegramProfileSeed,
  detectTelegramEnvironment,
  getTelegramActorId,
  getTelegramUserContext,
  parseTelegramUserFromInitData,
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
