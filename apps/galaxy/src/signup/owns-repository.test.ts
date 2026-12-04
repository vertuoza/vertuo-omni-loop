import { describe, expect, it } from 'vitest';
import { notOwnedReason, ownsRepository } from './owns-repository';

// The rule every place acting as the Omni App for a workspace checks first (./owns-repository.ts).

describe('a workspace\'s GitHub account', () => {
  it('owns the repositories under its own name', () => {
    expect(ownsRepository('demo-org', 'demo-org/app')).toBe(true);
  });

  it('owns them whatever the letter case on either side', () => {
    expect(ownsRepository('Demo-Org', 'demo-org/app')).toBe(true);
    expect(ownsRepository('demo-org', 'DEMO-ORG/App')).toBe(true);
  });

  it('owns no repository of another account, a namesake prefix included', () => {
    expect(ownsRepository('demo-org', 'other-org/app')).toBe(false);
    expect(ownsRepository('demo', 'demo-org/app')).toBe(false);
    expect(ownsRepository('demo-org', 'demo-org-evil/app')).toBe(false);
  });

  it('owns nothing when the workspace has no account', () => {
    expect(ownsRepository(null, 'demo-org/app')).toBe(false);
    expect(ownsRepository('', 'demo-org/app')).toBe(false);
    expect(ownsRepository(undefined as unknown as null, 'demo-org/app')).toBe(false);
  });

  it('owns nothing that is not owner/name', () => {
    expect(ownsRepository('demo-org', 'demo-org')).toBe(false);
    expect(ownsRepository('demo-org', 'demo-org/')).toBe(false);
    expect(ownsRepository('demo-org', '/app')).toBe(false);
    expect(ownsRepository('demo-org', 'demo-org/app/extra')).toBe(false);
  });
});

describe('the reason given', () => {
  it('names the repository', () => {
    expect(notOwnedReason('other-org/app')).toBe('other-org/app is not a repository of this workspace\'s GitHub account: the Omni App acts only on its own account\'s repositories');
  });
});
