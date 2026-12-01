# Security Specification — Narde Online Rooms, Wallet & Admin Console

## 1. Admin RBAC Invariants (`/admins/{userId}`, `/config/admins`, `/config/economy`)
1. Root owner identity requires BOTH `request.auth.token.email == 'garagerennes35@gmail.com'` AND `request.auth.token.email_verified == true`.
2. Non-admin users cannot read `/config/admins`, list `/users`, list `/wallets`, read `/platformLedger`, modify `/config/economy`, set `isBanned` on any profile, execute `admin_adjustment`, or force-close other players' rooms.
3. Regular users cannot set `isBanned: true/false` on their own `/users/{userId}` document at create or update time.
4. Banned users (`users/{uid}.isBanned == true`) are blocked from creating or joining online rooms.
5. `/config/boardTheme` `get` is readable by all players and guests (`allow list: if false`), while `create`/`update`/`delete` is restricted to `isAdmin()` with strict integer, boolean, `#RRGGBB` hex, `updatedBy`/`updatedByUid`, and `updatedAt == request.time` validation.

## 2. Room Data Invariants (`/rooms/{roomCode}`)
1. Every `/rooms/{roomCode}` document requires an authenticated Firebase user (`request.auth != null`).
2. `roomCode` path IDs must strictly match `^[A-Z0-9\-]{4,16}$`.
3. On table creation, `hostUid` MUST equal `request.auth.uid`, `guestUid` MUST be `null`, `status` MUST be `'waiting'`, `payoutSettled` MUST be `false`, `stake` is an integer `0..1000000`, `pot == stake`, and `rakePercent` MUST match `/config/economy` (default `5`). If `stake > 0`, `turnDurationSec == 45` and `wallets/{hostUid}` MUST atomically transition with `lastAction == 'stake_lock_host'`.
4. `roomId`, `roomCode`, `hostUid`, `stake`, and `rakePercent` are immutable after creation.
5. Joining a table (`waiting` -> `playing`) requires `existing().guestUid == null`, `incoming().guestUid == request.auth.uid`, `request.auth.uid != existing().hostUid`, `incoming().pot == existing().stake * 2`, and atomic `stake_lock_guest` when `stake > 0`.
6. Paid match settlement (`match_over`) requires atomic `settle_win`, `settle_loss`, and `/platformLedger/{roomCode}` creation. If `winReason == 'timeout'`, `request.time` MUST exceed `existing().turnStartedAt + turnDurationSec + reserveBankMs[stallingSide]`.
7. Admin force-close of a stuck table (`waiting`/`playing`/`round_over` -> `abandoned`/`cancelled`) requires atomic `stake_refund` on `hostUid` (and `guestUid` if seated in active game) when `stake > 0`.
8. Forced dice metadata (`adminDiceRoll`) and `closedByAdmin` on `rooms/{roomCode}` can only be written by verified `isAdmin()` users and must carry valid `[1..6, 1..6]` integer values; non-admins are strictly blocked from setting or modifying `adminDiceRoll` on create or update.

## 3. Wallet, Ledger & Platform Rake Invariants
1. `/wallets/{userId}` `get` is strictly owner-or-admin (`request.auth.uid == userId || isAdmin()`), `list` is owner-admin only.
2. Wallet creation (`create`) validates `balance == economy.initialBalance` (default `1000`), `frozen == 0`, `lastAction == 'init'`, `updatedAt == request.time`, and synchronous creation of `init_{userId}`.
3. Arbitrary direct edits to `balance` or `frozen` are blocked; every wallet `update` MUST match a verified atomic action (`faucet`, `stake_lock_host`, `stake_lock_guest`, `stake_refund`, `settle_win`, `settle_loss`, or `isAdmin()`-only `admin_adjustment`).
4. `/platformLedger/{entryId}` is readable only by admins, append-only (`allow update, delete: if false`), and creatable only atomically alongside a paid `rooms/{roomCode}` transition to `match_over` with exact `rakeAmount` and `pot`.

## 4. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated create/read/update (`request.auth == null`).
2. Self-minting coins or setting arbitrary `balance` on wallet `create`/`update`.
3. Non-admin reading `/platformLedger`, listing `/users`, or listing `/wallets`.
4. Spoofing admin email with `email_verified: false`.
5. Non-admin executing `admin_adjustment` on their own or another user's wallet.
6. Non-admin modifying `/config/economy` (`rakePercent`, `initialBalance`).
7. Regular user clearing or setting `isBanned` on `/users/{uid}`.
8. Banned user creating or joining an online room.
9. Creating a paid table without atomically locking `stake` or with a forged `rakePercent`.
10. Settling a paid match without atomically creating `/platformLedger/{roomCode}` or with forged `rakeAmount`.
11. Force-closing a paid table without atomically refunding frozen stakes to `hostUid` and `guestUid`.
12. Deleting or tampering with `/wallets/{userId}/transactions/{txId}` or `/platformLedger/{entryId}`.
