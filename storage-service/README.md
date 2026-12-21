# MYBOX managed storage

New photo/attachment writes use MYBOX. Existing Ncloud Object Storage objects remain untouched as fallback copies. Database rows retain IDs, file size, content digest, rights and property links; binary content is never stored in Supabase Storage.

Managed directory: `광장지인 공동물건장/물건사진/_랜드메이커`. Deterministic filenames retain existing object keys without changing property links. The MYBOX property index skips this directory. Upload uses the official upload URL endpoint, explicit parent ID, `isOverwrite:false`, multipart `Filedata`, and a read-back size/SHA-256 check. Existing mismatching contents cause failure instead of overwrite. No delete/move/rename operation exists in the adapter.

`landmaker-storage` is a job-token-authenticated migration/backup worker. Staff may request a backup after Auth user validation against the existing four account IDs. The storage control table is service-role only with RLS and revoked client grants. Personal bookmarks and auth secrets are not exported.

The migration copies original/full and thumbnail objects in resumable batches, checks existing DB size/digest before upload, verifies MYBOX read-back, then checkpoints the object key. Completed copies do not change existing business records. Legacy files are not physically removed. The migration cron runs every two minutes until completed.

A daily 03:00 Korea-time job stores the shared workspace, retained MYBOX-link migration backups, and photo/document metadata as an immutable JSON backup in MYBOX. The backup screen can request another current snapshot. This is not a full PostgreSQL/PITR backup: raw Access/OneNote source tables and authentication tables remain in their existing database, and local unsent journals stay on each PC. Backup restoration to production remains a separate validated operation.

Photo/document delivery still validates staff rights in the original API and travels through the Edge Function, so viewing files still consumes Supabase egress. These changes do not guarantee a monthly 5GB budget. Existing delta polling and photo caches must remain enabled. The PAT never goes to the browser. Short-lived upload/download URLs stay server-side.

Official API: https://developers.mybox.naver.com/docs/files_upload and https://developers.mybox.naver.com/docs/files_download . Folder resolution uses exact scoped paths and resource ancestry, and file lookup uses the managed folder's paged resource listing (search does not support a `name`/`parentId` filter).

Directory IDs are kept in the server-only control row to avoid repeating rate-limited folder searches. Each request validates the managed folder, photo root, and their original parent identities before using a hint. Requests are paced and one bounded 429 retry respects Retry-After. The immutable backup name includes a content digest, allowing identical backup requests to reuse and reverify a copy.

## Explicitly authorized legacy cleanup

The job-token-only `purgeLegacy` action is never scheduled automatically. It accepts no client-selected key list. Only catalogued photo/document keys in the completed migration checkpoint qualify. Each MYBOX copy and existing legacy object must match the catalogued size and digest; then DELETE applies only to the legacy Ncloud object and HEAD must return not found. Progress is retained in the service-only control row. This path cannot delete any MYBOX file, backup, directory or arbitrary bucket key. All property links and metadata remain available for MYBOX views.

Property lists and detail/edit screens use MYBOX workbook/photo view buttons, and the retired duplicate upload widgets are hidden in MYBOX-only mode. Managed uploads that were migrated retain their original property association and appear alongside the existing MYBOX links. Workbooks resolve an authenticated MYBOX viewer instead of downloading the XLSX into a local editor. Multiple linked ledgers display their filenames for selection; missing links are explained before opening an explicit connection picker. The photo gallery keeps its within-dialog cache.
