# Reduced network transfer

The existing authenticated staff write APIs and local append-only save journal are preserved.

- `lm_cloud_delta` returns 36 bytes of JSON for an unchanged current workspace, record changes for a recent version, or a full snapshot when the baseline is missing/too old. The original read API remains available for first login and sandbox tests.
- The private, RLS-enabled journal retains at most 501 versions. Every API checks the existing staff authorization predicate; anonymous access is revoked.
- `lm_transfer_state` returns content fingerprints. Access edit tables and MYBOX file/link lists are fetched only when their fingerprints change. Missing files and deleted connections change their fingerprints.
- MYBOX metadata is cached per authenticated user in IndexedDB, with a memory fallback. Hidden pages do not poll lists. No source files are modified.
- Full original Access/OneNote offline backups are prepared once per PC. The existing explicit PC-copy refresh remains available. Edited archive tables continue to refresh automatically when changed.
- Kakao checks/bookmarks poll every 30 seconds instead of 5, and new messages retain their existing incremental receiver and pending upload retry.

Tests: `npm ci --prefix mybox`, `npm test --prefix mybox`, and `NODE_PATH=mybox/node_modules node --test transfer/transfer.test.cjs sync-v1/sync-engine.test.cjs tests/kakao-shared-sync.test.cjs`.

The SQL was applied transactionally through the authenticated Supabase SQL editor after the migration connector confirmation expired. Rollback-only database checks verified unchanged responses, row changes, scalar changes, manifest responses and outsider denial. Existing business records were unchanged by these checks.

Reducing future network transfer does not reverse quota usage already incurred, and cannot guarantee all workloads will fit a provider's free allowance. While the provider restricts the project, online login and API operations remain unavailable. Existing local snapshots and pending edits remain on each PC until authenticated synchronization succeeds.
