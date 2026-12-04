// A concept's issue, closed or reopened as the omni-loop App (PRD 2213, s3), as the approved label is added
// (../approval/label.ts): the App's installation on the repository, a token for this one call, then the
// issue's state and one comment naming who, every call through the shared, budget-aware client
// (packages/github) at `interactive` priority. The token stays on the server (N-PRODUCT-17). Throws when
// the App is not installed there or GitHub refuses; the comment, once the state changed, is best-effort.
import { githubClient, type GithubStore } from '@omni/github';
import type { IssueNumber } from 'omni-loop/kit/lib/ids.ts';
import { IssueAnswer, type FixIssue } from '../dossier/github/fix';
import { githubApp, type AppCredentials } from '../signup/github-app';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const GITHUB = 'https://api.github.com';

export type DoneGithubDeps = { creds: AppCredentials; fetch: Fetch; store: GithubStore | null; clock?: () => number };

/** What GitHub answers to the issue's update. */
const Updated = IssueAnswer;

/** The comment that says who marked it, or reopened it, on the Omni page. */
export const doneComment = (done: boolean, login: string) =>
  done ? `Marked done on the Omni page by @${login}.` : `Reopened on the Omni page by @${login}.`;

/** Closes (`done`, as completed) or reopens issue `issue` of `repo`, with the comment naming `login`, for the workspace whose
 * GitHub account is `account`; the issue as it stands after. Throws, asking GitHub nothing, when `account` does not own `repo`. */
export function issueSetter(deps: DoneGithubDeps): (repo: string, issue: IssueNumber, done: boolean, login: string, account: string | null) => Promise<FixIssue> {
  const { creds, fetch, store, clock = Date.now } = deps;
  const app = githubApp(creds, fetch, clock);
  const github = githubClient({ store, fetch, clock });
  return async (repo, issue, done, login, account) => {
    const installation = await app.repoInstallation(repo, account);
    if (!installation) throw new Error(`The Omni app is not installed on ${repo}.`);
    const { token } = await app.installationToken(installation.id);
    const call = (route: string, body: unknown) => github.fetch(`${GITHUB}/repos/${repo}/issues/${Number(issue)}${route}`, {
      method: route === '' ? 'PATCH' : 'POST',
      body: JSON.stringify(body),
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
      cache: 'no-store',
      installation: installation.id,
      priority: 'interactive',
    });
    const updated = await call('', done ? { state: 'closed', state_reason: 'completed' } : { state: 'open', state_reason: 'reopened' });
    if (!updated.ok) throw new Error(`GitHub answered ${updated.status} to updating ${repo}#${Number(issue)}`);
    const read = Updated.parse(await updated.json());
    const commented = await call('/comments', { body: doneComment(done, login) });
    if (!commented.ok) console.error(`concept done: ${repo}#${Number(issue)} is updated, but its comment was not added (GitHub answered ${commented.status})`);
    return { number: read.number, url: read.html_url, state: read.state, author: read.user?.login ?? null, createdAt: read.created_at, risk: null, regression: false };
  };
}
