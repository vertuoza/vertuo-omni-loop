import 'server-only';
import { log } from 'omni-loop/kit/lib/log/log.ts';
import { supabaseEnv, supabaseServer } from '../data/supabase-server';
import type { BriefDeps } from './brief.controller';
import { missionBriefReader } from './missions.repository';

// The Brief link's real dependencies (PRD omni-loop-44): the signed-in person's reads through their own
// session cookie, so row-level security shows a mission and its page to its workspace's members alone.
// Signed out, the reader is null; without Supabase (the demo, a closed build), it is null itself: not found.

async function signedInReader() {
  const db = await supabaseServer();
  const { data: { user } } = await db.auth.getUser();
  return user ? missionBriefReader(db) : null;
}

export function briefDeps(): BriefDeps {
  return {
    reader: supabaseEnv() === null ? null : signedInReader,
    log: (message) => { log.error({ event: 'mission-brief', outcome: 'failed', message }); },
  };
}
