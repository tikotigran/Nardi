# Security Specification — Narde Online Rooms

## 1. Data Invariants
1. Every `/rooms/{roomCode}` document requires a verified authenticated Firebase user (`request.auth != null && request.auth.token.email_verified == true`).
2. `roomCode` path IDs (table IDs) must strictly match `^[A-Z0-9\-]{4,16}$` to prevent ID poisoning.
3. On table creation, `hostUid` MUST equal `request.auth.uid`, `guestUid` MUST be `null`, `hostSide` in `['white', 'black']`, `colorChoice` in `['auto', 'white', 'black']`, `targetScore` in `[1, 3, 5]`, `status` MUST be `'waiting'`, and `createdAt == request.time && updatedAt == request.time`.
4. `hostUid`, `hostSide`, `colorChoice`, `createdAt`, `roomId`, `roomCode`, `mode`, `targetScore`, `scoringMode`, `isPublic`, and `turnDurationSec` are immutable after creation.
5. Joining a table (`waiting` -> `playing`) is only allowed when `existing().guestUid == null`, `incoming().guestUid == request.auth.uid`, and `request.auth.uid != existing().hostUid`, updating only `['guestUid', 'players', 'status', 'turnDeadline', 'updatedAt']`.
6. Gameplay updates (`playing` -> `playing` or `round_over` or `match_over`) and round transitions (`round_over`/`match_over` -> `playing`) are strictly restricted to `hostUid` or `guestUid`.
7. Terminal state `'abandoned'` locks the document against all further updates.
8. `list` queries are strictly constrained on `resource.data` (`(resource.data.isPublic == true && resource.data.status == 'waiting') || resource.data.hostUid == request.auth.uid || resource.data.guestUid == request.auth.uid`) so open lobby tables can be listed securely without exposing closed/private tables.

## 2. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated create/read/update (`request.auth == null`).
2. Unverified email user create/update (`email_verified == false`).
3. Identity spoofing on create: `hostUid: "other-uid"` != `request.auth.uid`.
4. Pre-populated guest on create: `status: "playing"`, `guestUid: "someone"`.
5. Client-forged timestamps: `createdAt: "2026-01-01T00:00:00Z"` != `request.time`.
6. Oversized `roomCode` (>16 chars) or invalid chars (`"../bad"`).
7. Shadow/ghost field injection on create or update (`ghostField: true`).
8. Third-party hijacking: user C attempting to join an already-full `'playing'` room (`guestUid != null`).
9. Non-participant updating `boardState` in an active room.
10. Modifying immutable `hostUid` or `targetScore` during an update.
11. Mutating a room after `status == 'abandoned'`.
12. Listing private rooms (`isPublic == false`) owned by other users.

## 3. User Profile Invariants (`/users/{userId}`)
1. Every `/users/{userId}` document is strictly owner-only (`request.auth.uid == userId && isVerifiedUser()`).
2. `allow list: if false;` prevents enumerating user accounts.
3. On create, `uid == userId`, `createdAt == request.time`, `updatedAt == request.time`, `name` size 1..24, `country` size <= 24, and custom avatar dataUrl <= 32768 bytes.
4. On update, `uid` and `createdAt` are immutable, `updatedAt == request.time`, and only `['name', 'country', 'preferredMode', 'avatar', 'rating', 'stats', 'updatedAt']` may change.
5. Client deletions are disallowed (`allow delete: if false`).
