import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildUserProfileCreateDoc } from './profileService';

const SERVER_TS = { __serverTimestamp: true } as const;

function parseRulesList(rules: string, regex: RegExp): string[] {
  const match = rules.match(regex);
  assert.ok(match, `Could not find rules pattern: ${regex}`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

test('Google create payload matches firestore.rules isValidUserProfileDoc and allow create invariants', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const hasAll = parseRulesList(
    rules,
    /function isValidUserProfileDoc[\s\S]*?hasAll\(\[([\s\S]*?)\]\)/
  );
  const hasOnly = parseRulesList(
    rules,
    /function isValidUserProfileDoc[\s\S]*?hasOnly\(\[([\s\S]*?)\]\)/
  );

  const uid = 'wNlh8aONmQcE7ZNWp7Wz3Qm6k462';
  const doc = buildUserProfileCreateDoc({
    uid,
    name: 'Victoria Leroy',
    country: '',
    preferredLanguage: 'ru',
    avatar: { type: 'custom', dataUrl: 'https://lh3.googleusercontent.com/a/photo' },
    email: 'victoria.leroy456@gmail.com',
    provider: 'telegram', // must be normalized away for non-tg_ Google accounts
    isTelegramProfile: false,
    telegramId: 123456,
    authUid: 'stale_anon_uid',
    username: 'stale_tg',
    firstName: 'Old',
    lastName: 'Name',
    languageCode: 'ru',
    touchSeen: false,
    serverTimestamp: () => SERVER_TS,
  });

  const keys = Object.keys(doc);
  for (const reqKey of hasAll) {
    assert.ok(keys.includes(reqKey), `Missing required key: ${reqKey}`);
  }
  for (const key of keys) {
    assert.ok(hasOnly.includes(key), `Key not allowed by hasOnly: ${key}`);
    assert.notEqual(doc[key], undefined, `Key must not be undefined: ${key}`);
  }

  // Telegram-only fields must NOT be present on Google profile create
  for (const tgKey of [
    'telegramId',
    'authUid',
    'username',
    'firstName',
    'lastName',
    'languageCode',
  ]) {
    assert.equal(tgKey in doc, false, `Google doc must omit ${tgKey}`);
  }

  // Exact initial values checked by allow create
  assert.equal(doc.uid, uid);
  assert.equal(doc.email, 'victoria.leroy456@gmail.com');
  assert.equal(doc.provider, 'google');
  assert.equal(doc.rating, 1000);
  assert.equal(doc.coinsBalance, 1000);
  assert.equal(doc.initial1000Granted, true);
  assert.equal(doc.initial1000GrantedAt, SERVER_TS);
  assert.equal(doc.dailyBonusStreak, 0);
  assert.equal(doc.lastDailyBonusClaimAt, null);
  assert.equal(doc.lastRescueClaimAt, null);
  assert.equal(doc.lastRatedRoomCode, null);
  assert.equal(doc.lastRatedMatchKey, null);
  assert.equal(doc.isBanned, false);
  assert.equal(doc.bannedReason, null);
  assert.equal(doc.lastLoginAt, SERVER_TS);
  assert.equal(doc.createdAt, SERVER_TS);
  assert.equal(doc.updatedAt, SERVER_TS);
  assert.deepEqual(doc.stats, {
    matchesPlayed: 0,
    wins: 0,
    losses: 0,
    marsWins: 0,
    currentStreak: 0,
    bestStreak: 0,
  });
  assert.deepEqual(doc.modeStats, {
    short: {
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      currentWinStreak: 0,
      bestWinStreak: 0,
    },
    long: {
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      currentWinStreak: 0,
      bestWinStreak: 0,
    },
  });
});

test('Telegram create payload keeps required authUid and telegram metadata', () => {
  const doc = buildUserProfileCreateDoc({
    uid: 'tg_123456789',
    name: 'Армен',
    country: '',
    preferredLanguage: 'ru',
    avatar: { type: 'preset', id: 'crown' },
    email: '',
    provider: 'telegram',
    isTelegramProfile: true,
    telegramId: 123456789,
    authUid: 'anonUid999',
    username: 'armen',
    firstName: 'Армен',
    lastName: '',
    languageCode: 'ru',
    touchSeen: true,
    serverTimestamp: () => SERVER_TS,
  });

  assert.equal(doc.uid, 'tg_123456789');
  assert.equal(doc.email, '');
  assert.equal(doc.provider, 'telegram');
  assert.equal(doc.telegramId, 123456789);
  assert.equal(doc.authUid, 'anonUid999');
  assert.equal(doc.username, 'armen');
  assert.equal(doc.lastSeenAt, SERVER_TS);
  assert.equal(doc.lastLoginAt, SERVER_TS);
  assert.equal(doc.initial1000GrantedAt, SERVER_TS);
  assert.equal(doc.createdAt, SERVER_TS);
  assert.equal(doc.updatedAt, SERVER_TS);
});
