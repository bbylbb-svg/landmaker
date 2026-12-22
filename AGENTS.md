# LandMaker operating constraints

Preserve existing records, staff permissions, individual bookmarks, offline snapshots and append-only pending changes. Never expose MYBOX tokens or private keys. Never delete, move or overwrite MYBOX originals without explicit authorization.

## Mandatory egress check before future work

For every new LandMaker feature, fix, deployment or bulk operation:

1. Check the organization's actual Supabase Usage dashboard for the current billing cycle and uncached Egress. Use a supported billing/usage connector if one becomes available. Do not mistake the currently paid plan's quota for the requested free operating budget.
2. The user no longer wants routine quota reports while on Pro. Report usage when explicitly requested for validation, when approaching limits, or before a free-plan downgrade. For such reports include billing cycle, used GB, remaining against a **5 GB monthly free-plan reference**, observation date/time, and dashboard reporting delay. `remaining = max(0, 5 - displayedUsedGB)`. Cached egress is a separate quota; do not add it to this allowance. If the current dashboard cannot be read, explicitly say usage is unverified. Never fabricate a remaining balance from browser-local counts, SQL data size or an old observation.
3. At 4 GB warn that only 1 GB or less remains against the free reference. At 4.5 GB avoid optional full-history reads, downloads and repeated tests against production. Preserve essential saves and staff security; never silently discard changes or disable the save journal.
4. Prefer fixtures, local tests, small read-only metadata checks and rollback-only DB tests. Do not repeatedly download production data for development. Never publish usage observations, billing details, staff/customer data or payment information in this public repository.

## Keep the low-transfer behavior

- Keep `lm_cloud_delta` and the tested transfer helper, falling back to a complete snapshot only when a baseline is missing or journal history has expired.
- Keep MYBOX content fingerprint checks and per-user metadata caching. Do not restore polling of every file/link list regardless of changes.
- Keep changed-only archive-edit refreshes and the explicit full-PC-copy refresh. Do not restore automatic complete source backups every few hours.
- Pause nonessential background polling in hidden pages, retain incremental Kakao reads, and avoid repeated original-image downloads when revisiting photos within an open gallery.
- Do not claim these optimizations guarantee usage below 5 GB: employee activity, photos, exports, first-device copies and external clients still consume bandwidth.

## Subscription

The user requested a single paid month followed by a free-plan downgrade. Never enable additional paid resources, remove the spend cap, or change billing without applicable authorization. Free-plan downgrade is separate from code optimization and may terminate Pro access immediately. A reminder is not a completed cancellation; verify actual plan status before reporting cancellation.
