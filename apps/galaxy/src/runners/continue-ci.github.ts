// What the CI continuation reads of GitHub (PRD 3480 s3): a parked job's pull request, and the check runs of the commit it
// waits on, read as the Omni Loop App through its installation on the job's own repository (BR-PRODUCT-63), at `background`
// priority through the shared, budget-aware client (packages/github, PRD 902 s1): nobody waits on it, so it steps back when
// the installation's budget runs low. A repository the App is not installed on, or a pull request or commit GitHub does not
// find, reads as null, which holds the park back; any other refusal throws, and the service answers that park with why.
// Its installation tokens are kept in server memory until a minute before they expire, and never leave this module.
import 'server-only';
import { githubClient, type GithubStore } from '@omni/github';
import { z } from 'zod';
import { githubApp, REPO, type AppCredentials } from '../signup/github-app';
import { keptInstallationTokens } from '../signup/installation-tokens';
import { ownsRepository } from '../signup/owns-repository';
import type { CiChecks, CiGithub, CiPull } from './continue-ci';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const GITHUB = 'https://api.github.com';
const SHA = /^[0-9a-f]{7,40}$/i;

const Pull = z.object({
  state: z.enum(['open', 'closed']),
  merged: z.boolean().nullable().optional(),
  merged_at: z.string().nullable().optional(),
  head: z.object({ ref: z.string() }),
  body: z.string().nullable().optional(),
});

const CheckRuns = z.object({ check_runs: z.array(z.object({ id: z.number(), name: z.string(), status: z.string() })) });

/** The check runs of a commit as the continuation counts them: the newest run of each check (a re-run replaces the run it
 * re-ran), and how many of those completed. At most the first hundred. */
export function countChecks(runs: z.infer<typeof CheckRuns>['check_runs']): CiChecks {
  const newest = new Map<string, { id: number; status: string }>();
  for (const run of runs) {
    const kept = newest.get(run.name);
    if (!kept || run.id > kept.id) newest.set(run.name, run);
  }
  const all = [...newest.values()];
  return { total: all.length, completed: all.filter((run) => run.status === 'completed').length };
}

export function ciReader(creds: AppCredentials, fetchImpl: Fetch = fetch, clock: () => number = Date.now, store: GithubStore | null = null): CiGithub {
  const app = githubApp(creds, fetchImpl, clock);
  const github = githubClient({ store, fetch: fetchImpl, clock });
  const tokenFor = keptInstallationTokens((id) => app.installationToken(id), clock);
  const installations = new Map<string, number>();
  const headersFor = async (installation: number) => ({
    authorization: `Bearer ${await tokenFor(installation)}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28',
  });

  /** The App's installation on the repository, kept once found; null while it is not installed there. */
  async function installationOf(repository: string, account: string | null): Promise<number | null> {
    const id = installations.get(repository) ?? (await app.repoInstallation(repository, account))?.id ?? null;
    if (id !== null) installations.set(repository, id);
    return id;
  }

  /** The route's JSON on the repository; null when the App is not installed there or GitHub finds nothing. */
  async function read(repository: string, route: string, account: string | null): Promise<unknown> {
    if (!REPO.test(repository)) throw new Error(`${repository} is not a repository name`);
    // Checked before the kept installations: one kept for the repository's own workspace never serves another.
    if (!ownsRepository(account, repository)) return null;
    const installation = await installationOf(repository, account);
    if (installation === null) return null;
    const answer = await github.fetch(`${GITHUB}/repos/${repository}${route}`, { installation, priority: 'background', cache: 'no-store', headers: await headersFor(installation) });
    if (answer.ok) return answer.json();
    if (answer.status === 404) return null;
    throw new Error(`GitHub answered ${String(answer.status)} to ${route}`);
  }

  return {
    async pull(repository, pr, account): Promise<CiPull | null> {
      const json = await read(repository, `/pulls/${String(pr)}`, account);
      if (json === null) return null;
      const pull = Pull.parse(json);
      return { state: pull.state, merged: pull.merged === true || Boolean(pull.merged_at), head: pull.head.ref, body: pull.body ?? '' };
    },
    async checks(repository, sha, account): Promise<CiChecks | null> {
      if (!SHA.test(sha)) throw new Error(`${sha} is not a commit`);
      const json = await read(repository, `/commits/${sha}/check-runs?per_page=100`, account);
      return json === null ? null : countChecks(CheckRuns.parse(json).check_runs);
    },
  };
}
