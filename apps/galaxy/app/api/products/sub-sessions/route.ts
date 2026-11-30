import { readSubSessions } from '../../../../src/products/sub-sessions-api';
import { subSessionsDeps } from '../../../../src/products/sub-sessions-live';

// GET /api/products/sub-sessions?repo=<owner/name>[&product=<key or name>] → 200 {name, key, workspace,
// product}: the sub-sessions values of the product a terminal works on, which `omni session flag`
// resolves (src/products/sub-sessions-api.ts, PRD omni-loop-36 s1).
export const maxDuration = 60;

export function GET(request: Request) {
  return readSubSessions(request, subSessionsDeps());
}
