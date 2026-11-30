import 'server-only';
import { supabaseAs, supabaseEnv } from '../data/supabase-server';
import { serverEnv } from '../env';
import { installUrl } from '../signup/github-app';
import type { SubSessionsDeps } from './sub-sessions-api';

// The sub-sessions read's real dependencies (PRD omni-loop-36 s1), for /api/products/sub-sessions: a
// Supabase client per call, acting as the caller's access token (never a service key), so
// product_sub_sessions() checks who calls. Without Supabase configured every call answers 503.
export function subSessionsDeps(): SubSessionsDeps {
  if (!supabaseEnv()) return { connect: null };
  return { connect: supabaseAs, installLink: installUrl(serverEnv().githubAppSlug) };
}
