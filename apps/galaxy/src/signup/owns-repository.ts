// Which repositories the Omni App acts on for a workspace: only its own GitHub account's. The App is public, so it may be installed
// on an account that has no workspace here, and repo_workspace() places a repository no workspace owns in the caller's own first
// workspace. Without this rule a person of any workspace could have the App read, write or mint a token on such an account's
// repositories. A workspace's account is `workspaces.github_org`, set from the App's installation when the workspace was made
// (create_workspace_from_installation()) and never by a person; a workspace with none owns no repository. Every place that acts as
// the Omni App on a repository a workspace names checks it before asking GitHub anything, so a stranger's repository is never even
// probed (where the App is installed is not told).

/** Whether the GitHub account `account` (a workspace's `github_org`) owns `repo` (`owner/name`), the owner's letter case aside. */
export function ownsRepository(account: string | null, repo: string): boolean {
  // Fails closed for anything but a non-empty account, a caller outside the type checker's sight included.
  if (typeof account !== 'string' || account === '') return false;
  const [owner = '', name = '', ...rest] = repo.split('/');
  return owner !== '' && name !== '' && rest.length === 0 && owner.toLowerCase() === account.toLowerCase();
}

/** A workspace's GitHub account (`github_org`) by its id; null when it has none (./workspace-account.repository.ts). */
export type AccountOf = (workspaceId: string) => Promise<string | null>;

/** Why the App does not act on `repo` for the workspace, in one line. */
export const notOwnedReason = (repo: string) =>
  `${repo} is not a repository of this workspace's GitHub account: the Omni App acts only on its own account's repositories`;
