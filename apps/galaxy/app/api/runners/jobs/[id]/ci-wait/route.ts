import { runnersDeps } from '../../../../../../src/runners/runners.live';
import { readCiWait } from '../../../../../../src/runners/runners.controller';

// GET /api/runners/jobs/<id>/ci-wait → 200 what a bug fix parked for CI waits on, when it parked and the minutes
// since, for a member of the job's workspace with the page's session, or with the kit's sign-in (`omni runner ci
// <job>`); 404 when the job did not park, and to anyone else (src/runners/runners.controller.ts, PRD 3480).
export const maxDuration = 30;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return readCiWait(request, (await params).id, runnersDeps());
}
