// The CI continuation's real wiring (PRD 3480 s3), for the two triggers that ask it (../touched/live.ts and
// ../stages/sync/live.ts): the continuation rules over the service role's client, and GitHub read as the Omni Loop App
// (GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY) through the server's one ETag store. The reader is made at its first call and kept
// for the process, so its installation tokens are too; a deployment without the App's credentials fails the call, which the
// trigger logs.
import 'server-only';
import type { PrNumber } from 'omni-loop/kit/lib/ids.ts';
import { serviceDb } from '../data/sign-in-live';
import { githubStore } from '../dossier/github/server';
import { appCredentials } from '../signup/github-app';
import type { CiContinued, CiGithub } from './continue-ci';
import { ciReader } from './continue-ci.github';
import { continuationsRepository, runnersRepository } from './runners.repository';
import { continuationsService } from './runners.service';

let reader: CiGithub | undefined;
const github = () => (reader ??= ciReader(appCredentials(), fetch, Date.now, githubStore()));

/** Continues the bug fixes parked for CI on one pull request (a touch), or every recent one (the sync). */
export function continueCiLive(scope: { repository: string; pr: PrNumber } | 'all'): Promise<CiContinued[]> {
  const db = serviceDb();
  return continuationsService(runnersRepository(db), continuationsRepository(db)).continueCi(scope, github(), new Date());
}
