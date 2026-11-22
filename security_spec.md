# Security Specification — Basa43 Firestore Rules

## 1. Data Invariants
1. **Verified Identity**: Only authenticated users with `request.auth.token.email_verified == true` may read or write user-owned resources.
2. **Ownership Isolation (PII & Audit Dossiers)**: Every `/users/{userId}`, `/audits/{auditId}`, and `/driveSyncLogs/{logId}` document belongs exclusively to `ownerId == request.auth.uid` (or `userId == request.auth.uid`). No blanket `allow read: if isSignedIn()` or `allow list: if isSignedIn()` exists anywhere.
3. **Immutable Ownership & Timestamps**: `ownerId`, `uid`, and `createdAt` (`== request.time`) are immutable after creation; `updatedAt` must equal `request.time`.
4. **Role Escalation Prevention**: Users can only register `/users/{userId}` with `role == 'auditor'` and cannot self-grant `'admin'` or write to `/admins/{userId}`.
5. **Terminal State Locking**: Once an audit reaches `status == 'archived'`, updates are blocked for non-admin users.
6. **Strict Payload Boundaries**: Every string, number, map, and array enforces strict size/count bounds, regex ID validation (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and allowlisted keys (`hasAll` + `hasOnly`).

## 2. Adversarial Test Vectors ("Dirty Dozen")
1. **Unauthenticated read/write** on `/audits/{id}` -> `PERMISSION_DENIED`.
2. **Unverified email (`email_verified: false`)** trying to spoof admin email `balderasantosyasociados@gmail.com` -> `PERMISSION_DENIED`.
3. **Self-assigned admin role** on `/users/{uid}` with `{ role: "admin" }` -> `PERMISSION_DENIED`.
4. **Cross-user ownerId spoofing** on `/audits/{id}` create with `ownerId != request.auth.uid` -> `PERMISSION_DENIED`.
5. **Blanket collection list query** without `where('ownerId', '==', uid)` on `/audits` or `/driveSyncLogs` -> `PERMISSION_DENIED`.
6. **Cross-user PII get** on `/users/{otherUid}` -> `PERMISSION_DENIED`.
7. **Shadow ghost field injection** (`{ isVerified: true }` or `{ extraField: 1 }`) on create/update -> `PERMISSION_DENIED`.
8. **ID Poisoning** with 500-char or invalid-character `auditId` (`bad/id!..`) -> `PERMISSION_DENIED`.
9. **Resource exhaustion** (`name` > 180 chars or `processes.size() > 250`) -> `PERMISSION_DENIED`.
10. **Forged client timestamp** (`createdAt` != `request.time`) -> `PERMISSION_DENIED`.
11. **Post-archive mutation** updating an audit whose `existing().status == 'archived'` -> `PERMISSION_DENIED`.
12. **Drive link injection** with `javascript:alert(1)` in `webViewLink` (fails `^https://`) -> `PERMISSION_DENIED`.
