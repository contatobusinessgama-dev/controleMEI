# Security Specification — Gestor MEI (Firestore)

## 1. Data Invariants
1. Every document lives under `/users/{userId}/...` and MUST belong to the authenticated, email-verified user (`request.auth.uid == userId` and `data.user_id == request.auth.uid`).
2. Document IDs (`profileId`, `requestId`, `paymentId`, `quoteId`, `fileId`, `userId`) MUST match `^[a-zA-Z0-9_\-]+$` with length `1..128`.
3. `user_id` and `created_at` are immutable after document creation.
4. `created_at` on create and `updated_at` on create/update MUST equal `request.time`.
5. No unknown ("ghost") keys are permitted on create (`hasAll` + `hasOnly`) or update (`affectedKeys().hasOnly`).
6. Every string has an explicit `.size()` upper bound; numeric amounts (`valor`, `valor_total`, `desconto`) have non-negative/positive bounds.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/u1/profile/main`.
2. Unverified email (`email_verified: false`) writing to `/users/u1/profile/main`.
3. Cross-tenant `get` or `list` by `u2` on `/users/u1/nfse_requests`.
4. Identity spoofing: `u2` creating `/users/u2/quotes/q1` with `user_id: "u1"`.
5. Shadow/ghost field on create: adding `isAdmin: true` to `/users/u1/profile/main`.
6. Shadow/ghost field on update: updating `user_id` or injecting `extraField` on `/users/u1/quotes/q1`.
7. Client timestamp tampering: sending `updated_at: "2020-01-01T00:00:00Z"` instead of `request.time`.
8. Immutable field tampering: attempting to change `created_at` on `/users/u1/nfse_requests/r1`.
9. ID poisoning: creating a document with 200-char ID or invalid characters (`../hack`).
10. Value poisoning: setting `valor: -500` on `nfse_requests` or `status: "hacked"` on `quotes`.
11. String bloat: sending a 10KB string into `cliente_nome` (max 160).
12. Accessing unmapped root path `/test_other/doc1` (blocked by global catch-all deny).
