# Security Specification — Narde Online Rooms & Virtual Wallet

## 1. Room Data Invariants (`/rooms/{roomCode}`)
1. Every `/rooms/{roomCode}` document requires an authenticated Firebase user (`request.auth != null`).
2. `roomCode` path IDs must strictly match `^[A-Z0-9\-]{4,16}$`.
3. On table creation, `hostUid` MUST equal `request.auth.uid`, `guestUid` MUST be `null`, `status` MUST be `'waiting'`, `payoutSettled` MUST be `false`, `stake` is an integer `0..1000000`, and `pot == stake`. If `stake > 0`, `turnDurationSec == 45`, `rakePercent == 5`, and `wallets/{hostUid}` MUST atomically transition with `lastAction == 'stake_lock_host'`.
4. `roomId`, `roomCode`, `hostUid`, `stake`, and `rakePercent` are immutable after creation.
5. Joining a table (`waiting` -> `playing`) is only allowed when `existing().guestUid == null`, `incoming().guestUid == request.auth.uid`, `request.auth.uid != existing().hostUid`, and `incoming().pot == existing().stake * 2`. If `existing().stake > 0`, `wallets/{guestUid}` MUST atomically transition with `lastAction == 'stake_lock_guest'`.
6. Gameplay updates and round transitions are strictly restricted to `hostUid` or `guestUid`.
7. Paid tables (`stake > 0`) cannot be updated after `status == 'match_over'` and terminal state `'abandoned'` locks the document against all updates.
8. Paid match settlement (`match_over`) requires atomic `settle_win` on winner's wallet and `settle_loss` on loser's wallet. If `winReason == 'timeout'`, `request.time` MUST exceed `existing().turnStartedAt + turnDurationSec + reserveBankMs[stallingSide]`.
9. Deleting a waiting paid table requires atomic `stake_refund` on `wallets/{hostUid}`.

## 2. Wallet & Ledger Invariants (`/wallets/{userId}` & `/wallets/{userId}/transactions/{txId}`)
1. `/wallets/{userId}` `get` is strictly owner-only (`request.auth.uid == userId`), `list` is `false`, `delete` is `false`.
2. Wallet creation (`create`) is strictly owner-only with `balance == 1000`, `frozen == 0`, `lastAction == 'init'`, `lastRoomCode == null`, `createdAt == request.time`, `updatedAt == request.time`, and synchronous creation of `init_{userId}` transaction doc.
3. Arbitrary direct edits to `balance` or `frozen` are blocked; every wallet `update` MUST match one of six strictly verified atomic actions (`faucet`, `stake_lock_host`, `stake_lock_guest`, `stake_refund`, `settle_win`, `settle_loss`) bound to `updatedAt == request.time`, `get()`/`getAfter()` room verification, exact integer floor rake verification, and `existsAfter()` ledger document creation.
4. `/wallets/{userId}/transactions/{txId}` is strictly owner-only for `get` and `list`, append-only (`allow update, delete: if false`), and `create` requires atomic linkage (`getAfter(wallet).updatedAt == request.time`).

## 3. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated create/read/update (`request.auth == null`).
2. Self-minting coins by setting `balance: 999999` on wallet `create`.
3. Arbitrary client `update` increasing `balance` or reducing `frozen` without a valid room transition.
4. Claiming `faucet` (+500) when `existing().balance >= 100`.
5. Creating a paid table (`stake: 100`) without atomically locking `100` from `wallets/{hostUid}` into `frozen`.
6. Joining a paid table without locking `stake` from `wallets/{guestUid}` or setting wrong `pot`.
7. Canceling/deleting a paid waiting table without atomically refunding `stake` to `wallets/{hostUid}`.
8. Settling a paid match with forged `rakeAmount` / inflated `winAmount` (not matching `floor(pot * rakePercent / 100)`).
9. Double-settling an already settled paid match (`existing().payoutSettled == true`).
10. Prematurely claiming `winReason: 'timeout'` before `request.time > existing().turnStartedAt + turnDurationSec + reserveBankMs[stallingSide]`.
11. Re-opening / rematching a paid table after `status == 'match_over'`.
12. Deleting or tampering with existing `/wallets/{userId}/transactions/{txId}` ledger entries.
