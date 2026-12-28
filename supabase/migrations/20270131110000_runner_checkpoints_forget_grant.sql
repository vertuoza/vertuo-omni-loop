-- The App's hourly checkpoints-forget job (apps/omni-app/src/jobs/checkpoints-forget.ts) deletes a save's bundle, then
-- stamps deleted_at on its row. 20270121103000_runner_checkpoints.sql gave the service role select alone, so every
-- stamp was refused (42501): the job failed at each slot, /api/health answered `jobs: late`, and each run took the same
-- oldest 200 saves again, so one past them could stay beyond its 7 days (L-GDPR-4).
--
-- The service role may now set deleted_at, and no other column: what a save holds, and until when it is kept, is still
-- written by runner_checkpoint_record() alone. It inserts and deletes no row; anyone signed in still only reads.
--
-- Proven by supabase/checks/runner_checkpoints.sql.
-- Rollback: a follow-up migration revokes update (deleted_at) on the table from service_role; the job then fails again.

grant update (deleted_at) on public.runner_checkpoints to service_role;

comment on table public.runner_checkpoints is
  'A runner job''s save (PRD 2809): portable once its git bundle is in the runner-checkpoints bucket at storage_path, local while its runner keeps it. The manifest says what it holds, never a file. Written only by runner_checkpoint_record(), save deleted_at, which the App''s checkpoints-forget job stamps.';
