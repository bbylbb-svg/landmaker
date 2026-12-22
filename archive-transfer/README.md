# MYBOX archive read offload

The canonical Access imports, OneNote imports, and shared Kakao messages remain in Postgres. Immutable gzip read copies live in the existing managed MYBOX folder. Business writes, RLS, pending journals, individual bookmarks and revision deltas retain their existing authority.

A statement trigger increments a source version. The fifteen-minute scheduler exports changed Access/OneNote sources; Kakao snapshots are refreshed at most daily and are followed by the existing revision delta. No original MYBOX file is deleted, moved or overwritten. Export checks the source version before publication and verifies uploaded bytes through the managed storage adapter.

The staff-only catalog contains versions, counts and SHA-256 hashes. An authenticated server function checks the existing four-person allowlist and managed-folder ancestry before issuing a download ticket of at most ten minutes. The browser downloads the gzip directly from MYBOX with no Supabase authorization header or referrer, verifies its hash, size, version and session, and retains the verified rows in the existing account-scoped PC cache. Ticket URLs are never persisted. Unsupported queries and unavailable or stale snapshots fall back to the existing database path.

Linked photo viewing similarly prefers a permission-checked MYBOX ticket, retaining the existing authenticated proxy as a compatibility fallback. Direct download refers to in-browser display, not saving the original file to the user's Downloads folder.

This reduces repeated full-source transfers and image proxying. It does not eliminate database egress: initial export, small metadata, changes, searches that require server semantics, saves, and fallback requests still consume resources. Local counters are diagnostics, not billing measurements. Free-plan suitability requires observation of the actual organization Usage dashboard across representative staff activity and a complete billing period.

Run `node --test archive-transfer/*.test.*` and the existing low-egress, MYBOX, shared-Kakao and managed-storage suites. Test fixtures contain no production data.
