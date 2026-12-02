# Security Specification — Narde Online Rooms, Wallet & Admin Console

## 1. Admin RBAC Invariants (`/admins/{userId}`, `/config/admins`, `/config/economy`, `/adminAuditLog/{logId}`)
1. Root owner identity requires BOTH `request.auth.token.email == 'garagerennes35@gmail.com'` AND `request.auth.token.email_verified == true`. Additional admins are verified via `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` (`isAdmin()`).
2. Non-admin users cannot read `/config/admins`, read `/adminAuditLog`, list `/users`, list `/wallets`, read `/platformLedger`, modify `/config/economy`, set `isBanned` on any profile, execute `admin_adjustment`, or force-close other players' rooms.
3. Regular users cannot set `isBanned: true/false`, nor edit `rating` or `stats`, on `/users/{userId}`. On `create`, `rating` MUST equal `1200` and all `stats` counters MUST equal `0`; on `update`, `rating` and `stats` are immutable for regular users.
4. Banned users (`users/{uid}.isBanned == true`) are blocked from creating or joining online rooms.
5. `/config/boardTheme` `get` is readable by all players and guests (`allow list: if false`), while `create`/`update`/`delete` is restricted to `isAdmin()` with strict integer, boolean, `#RRGGBB` hex, `updatedBy`/`updatedByUid`, and `updatedAt == request.time` validation.
6. `/adminAuditLog/{logId}` is append-only (`allow update, delete: if false`), readable only by `isAdmin()`, and requires `adminUid == request.auth.uid`, valid `action`, `details` (`1..240` chars), and `createdAt == request.time`.

## 2. Room Data Invariants (`/rooms/{roomCode}`)
1. Every `/rooms/{roomCode}` document requires an authenticated Firebase user (`request.auth != null`).
2. `roomCode` path IDs must strictly match `^[A-Z0-9\-]{4,16}$`.
3. Private rooms (`isPublic == false`) block `get` and `list` from non-participants and block join (`update`) brute-forcing by room code.
4. On table creation, `hostUid` MUST equal `request.auth.uid`, `guestUid` MUST be `null`, `status` MUST be `'waiting'`, `payoutSettled` MUST be `false`, `stake` is an integer `0..1000000`, `pot == stake`, and `rakePercent` MUST match `/config/economy` (default `5`). If `stake > 0`, `turnDurationSec == 45` and `wallets/{hostUid}` MUST atomically transition with `lastAction == 'stake_lock_host'`.
5. `roomId`, `roomCode`, `hostUid`, `isPublic`, `stake`, and `rakePercent` are immutable after creation.
6. Joining a table (`waiting` -> `playing`) requires `existing().isPublic == true`, `existing().guestUid == null`, `incoming().guestUid == request.auth.uid`, `request.auth.uid != existing().hostUid`, `incoming().pot == existing().stake * 2`, and atomic `stake_lock_guest` when `stake > 0`.
7. Paid match settlement (`match_over`) requires atomic `settle_win`, `settle_loss`, and `/platformLedger/{roomCode}` creation. If `winReason == 'timeout'`, `request.time` MUST exceed `existing().turnStartedAt + turnDurationSec + reserveBankMs[stallingSide]`.
8. Admin force-close of a stuck table (`waiting`/`playing`/`round_over` -> `abandoned`/`cancelled`) requires atomic `stake_refund` on `hostUid` (and `guestUid` if seated in active game) when `stake > 0`.
9. Forced dice metadata (`adminDiceRoll`) on `rooms/{roomCode}` can ONLY be written by `isAdmin()` on **free** tables (`stake == 0`) while `status == 'playing'`; any paid table (`stake > 0`) strictly rejects `adminDiceRoll` writes in Firestore rules, client logic, and UI. Non-admins are strictly blocked from setting or modifying `adminDiceRoll` or `closedByAdmin`.

## 3. Wallet, Ledger & Platform Rake Invariants
1. `/wallets/{userId}` `get` and `/wallets/{userId}/transactions` `get`/`list` are strictly owner-or-admin (`request.auth.uid == userId || isAdmin()`); `/wallets` collection `list` is `isAdmin()` only.
2. Real Firebase wallet creation (`create`) enforces `balance == 0`, `frozen == 0`, `lastAction == 'init'`, `updatedAt == request.time`, and synchronous creation of `init_{userId}` with `amount == 0`, `signedDelta == 0`, `balanceAfter == 0`. Demo starter coins & test faucet apply strictly to local guest Demo mode (`local-tabs`) and are disabled for Firebase accounts.
3. Arbitrary direct edits to `balance` or `frozen` are blocked, and `faucet` is disallowed in Firebase rules; every Firebase wallet `update` MUST match a verified atomic action (`stake_lock_host`, `stake_lock_guest`, `stake_refund`, `settle_win`, `settle_loss`, or `isAdmin()`-only `admin_adjustment`).
4. `/wallets/{userId}/transactions/{txId}` creation strictly verifies `roomAfter` / `roomBefore` / `walletAfter` bindings so no user can inject fake transactions into another player's subcollection.
5. `/platformLedger/{entryId}` is readable only by admins, append-only (`allow update, delete: if false`), and creatable only atomically alongside a paid `rooms/{roomCode}` transition to `match_over` with exact `rakeAmount` and `pot`.

## 4. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated create/read/update (`request.auth == null`).
2. Self-minting coins, calling `faucet`, or setting non-zero initial balance on Firebase `wallets/{uid}` `create`/`update`.
3. Non-admin reading `/platformLedger`, reading `/adminAuditLog`, listing `/users`, or listing `/wallets`.
4. Spoofing admin email with `email_verified: false`.
5. Non-admin executing `admin_adjustment` on their own or another user's wallet.
6. Non-admin modifying `/config/economy` or `/config/boardTheme`.
7. Regular user modifying `rating`, `stats`, or `isBanned` on `/users/{uid}`.
8. Banned user creating or joining an online room.
9. Forcing `adminDiceRoll` on a paid table (`stake > 0`) or by a non-admin.
10. Reading (`get`) or brute-force joining (`update`) a private room (`isPublic == false`) by a non-participant.
11. Creating a transaction in another user's `/wallets/{otherUid}/transactions/{txId}` outside atomic room settlement/refund.
12. Deleting or tampering with `/wallets/{userId}/transactions/{txId}`, `/platformLedger/{entryId}`, or `/adminAuditLog/{logId}`.

## 5. Hybrid Cashier & Language Preference Invariants (`/depositRequests/{requestId}`, `/payoutRequests/{requestId}`)
1. Regular users may update `preferredLanguage` on `/users/{userId}` strictly within `['hy', 'ru', 'fr', 'en']`.
2. `/depositRequests/{requestId}` creation MUST have `uid == request.auth.uid`, `status == 'pending'`, and `mode == 'preparatory'`; it does NOT credit `wallets/{uid}` directly (preserving zero self-minting for real accounts). Only `isAdmin()` can transition `pending -> 'confirmed' | 'rejected'`, and `'confirmed'` atomically credits `wallets/{uid}` + logs `adminAuditLog`.
3. `/payoutRequests/{requestId}` creation MUST atomically hold `amountCoins` from `wallets/{uid}.balance` (never `frozen`) into `wallets/{uid}.frozen` (`lastAction == 'withdraw_hold'`, `lastRequestId == requestId`) and record `wallets/{uid}/transactions/{requestId + '_hold'}`.
4. Only `isAdmin()` can update `/payoutRequests/{requestId}` (`pending -> approved | paid | rejected`, `approved -> paid | rejected`). Setting `'paid'` atomically debits `wallets/{uid}.frozen` (`lastAction == 'withdraw_paid'`), setting `'rejected'` atomically refunds `amountCoins` back to `wallets/{uid}.balance` (`lastAction == 'withdraw_refund'`), and every admin cashier action writes an immutable `/adminAuditLog/{logId}` record.

