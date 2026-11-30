// The database call behind GET /api/products/sub-sessions (PRD omni-loop-36 s1): product_sub_sessions(),
// run as the caller (supabase/migrations/20270129210000_sub_sessions_flag.sql), the product named only
// when the query names one.
import type { SupabaseClient } from '@supabase/supabase-js';

/** product_sub_sessions() for `repo`, and `product` when one is named. */
export function productSubSessions(client: Pick<SupabaseClient, 'rpc'>, repo: string, product: string | null) {
  return client.rpc('product_sub_sessions', { p_repo: repo, ...(product === null ? {} : { p_product: product }) });
}
