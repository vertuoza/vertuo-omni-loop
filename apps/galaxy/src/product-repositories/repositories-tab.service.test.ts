import { describe, expect, it, vi } from 'vitest';
import { GONE, NOT_MEMBER, NOT_OWNER } from '../products/approvers';
import type { RepositoriesTabRepository, StoredTabLink, StoredTabProduct } from './repositories-tab.repository';
import { repositoriesTabService } from './repositories-tab.service';

// The Repositories & approvers tab's rules (PRD 1364 s11) on a fake store: what the tab shows (the
// product's links, the workspace's repositories not in it yet, whether the reader owns the workspace,
// and its Approvers list), a product of another workspace not found, and each change answered in the
// tab's shapes, a refusal by its kind and in plain words.

const ACME = 'w-acme';
const MOBILE: StoredTabProduct = { id: 'p-mobile', workspace_id: ACME, name: 'Mobile', plan_repository: null };
const API: StoredTabLink = { repository: 'acme/api', role: 'api', knowledge: 'own', read_at: null, read_only: false, consumes: [], description: null, added_by: 'person', ladder_step: 5 };
const APP: StoredTabLink = { repository: 'acme/app', role: null, knowledge: 'own', read_at: null, read_only: true, consumes: ['acme/api'], description: null, added_by: 'prd', ladder_step: 5 };
const ROSTER = [
  { user_id: 'u-ada', name: 'Ada', github_login: 'ada', avatar_url: null, fleet: null },
  { user_id: 'u-bo', name: null, github_login: 'bo', avatar_url: null, fleet: null },
];

type Over = Partial<{ [K in keyof RepositoriesTabRepository]: RepositoriesTabRepository[K] }>;

function store(over: Over = {}) {
  const calls: string[] = [];
  const fake: RepositoriesTabRepository = {
    product: (id) => Promise.resolve(id === MOBILE.id ? MOBILE : null),
    links: () => Promise.resolve([API, APP]),
    repositories: () => Promise.resolve(['acme/app', 'acme/api', 'acme/web', 'acme/billing']),
    owner: () => Promise.resolve(true),
    roster: () => Promise.resolve(ROSTER),
    approvers: () => Promise.resolve([{ user_id: 'u-bo', state: 'asked' as const }]),
    openBornInGit: () => Promise.resolve([]),
    link: (product, link) => { calls.push(`link ${product} ${link.repository}`); return Promise.resolve({ ok: true as const, link: { ...link, added_by: 'person' as const, ladder_step: 1 } }); },
    unlink: (product, repo) => { calls.push(`unlink ${product} ${repo}`); return Promise.resolve({ ok: true as const, removed: true }); },
    setApprover: (product, member, state) => { calls.push(`set ${product} ${member} ${state}`); return Promise.resolve({ ok: true as const, state }); },
    removeApprover: (product, member) => { calls.push(`remove ${product} ${member}`); return Promise.resolve({ ok: true as const, removed: true }); },
    setPlan: (product, repo) => { calls.push(`plan ${product} ${String(repo)}`); return Promise.resolve({ ok: true as const, product: { workspace_id: ACME, plan_repository: repo } }); },
    ...over,
  };
  return { service: repositoriesTabService(fake), calls };
}

describe('the tab', () => {
  it('shows the product\'s links, the repositories not in it yet, the owner flag and the Approvers list', async () => {
    expect(await store().service.tab(ACME, MOBILE.id)).toEqual({
      product: { id: MOBILE.id, name: 'Mobile' },
      owner: true,
      links: [
        { repo: 'acme/api', role: 'api', knowledge: 'own', readAt: null, readOnly: false, consumes: [], description: null, addedBy: 'person', ladderStep: 5 },
        { repo: 'acme/app', role: null, knowledge: 'own', readAt: null, readOnly: true, consumes: ['acme/api'], description: null, addedBy: 'prd', ladderStep: 5 },
      ],
      addable: ['acme/billing', 'acme/web'],
      repositories: ['acme/api', 'acme/app', 'acme/billing', 'acme/web'],
      approvers: {
        owner: true,
        members: [{ id: 'u-ada', name: 'Ada', login: 'ada' }, { id: 'u-bo', name: null, login: 'bo' }],
        listed: [{ id: 'u-bo', name: null, login: 'bo', state: 'asked' }],
      },
      plan: null,
    });
  });

  it('is not found for a product the reader does not read, or one of another workspace', async () => {
    expect(await store().service.tab(ACME, 'p-nothing')).toBeNull();
    expect(await store().service.tab('w-other', MOBILE.id)).toBeNull();
  });

  it('reads a member, or anyone whose role cannot be read, as no owner', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await store({ owner: () => Promise.resolve(false) }).service.tab(ACME, MOBILE.id)).toMatchObject({ owner: false, approvers: { owner: false } });
    expect(await store({ owner: () => Promise.reject(new Error('down')) }).service.tab(ACME, MOBILE.id)).toMatchObject({ owner: false });
  });

  it('keeps the links when the Approvers list cannot be read, and says so with a null list', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await store({ roster: () => Promise.reject(new Error('down')) }).service.tab(ACME, MOBILE.id)).toMatchObject({ approvers: null, links: [{ repo: 'acme/api' }, { repo: 'acme/app' }] });
    expect(await store({ approvers: () => Promise.reject(new Error('down')) }).service.tab(ACME, MOBILE.id)).toMatchObject({ approvers: null });
  });

  it('throws when the links cannot be read', async () => {
    await expect(store({ links: () => Promise.reject(new Error('down')) }).service.tab(ACME, MOBILE.id)).rejects.toThrow('down');
  });
});

describe('the changes', () => {
  const write = { repo: 'Acme/Web', role: ' web ', knowledge: 'own' as const, readAt: null, readOnly: false, consumes: ['acme/api'], description: null };

  it('writes a link with every field, the repository in lower case and an empty role as none', async () => {
    const { service, calls } = store();
    expect(await service.saveLink(MOBILE.id, write)).toEqual({
      ok: true,
      value: { link: { repo: 'acme/web', role: 'web', knowledge: 'own', readAt: null, readOnly: false, consumes: ['acme/api'], description: null, addedBy: 'person', ladderStep: 1 } },
    });
    expect(calls).toEqual([`link ${MOBILE.id} acme/web`]);
    expect(await service.saveLink(MOBILE.id, { ...write, role: '  ' })).toMatchObject({ ok: true, value: { link: { role: null } } });
  });

  it('AC-7: sends a tool with its description, trimmed, and an empty description as none (PRD 3594)', async () => {
    const sent: unknown[] = [];
    const { service } = store({ link: (_product, link) => { sent.push(link); return Promise.resolve({ ok: true as const, link: { ...link, added_by: 'person' as const, ladder_step: 1 } }); } });
    const saved = await service.saveLink(MOBILE.id, { ...write, role: 'tool', description: '  Reviews pull requests with AI  ' });
    expect(saved).toMatchObject({ ok: true, value: { link: { role: 'tool', description: 'Reviews pull requests with AI' } } });
    expect(sent[0]).toMatchObject({ role: 'tool', description: 'Reviews pull requests with AI' });
    expect(await service.saveLink(MOBILE.id, { ...write, description: '   ' })).toMatchObject({ ok: true, value: { link: { description: null } } });
  });

  it("shows the database's words for a tool with no description", async () => {
    const words = 'Description: a tool says what it does, in one line.';
    const refusing = store({ link: () => Promise.resolve({ ok: false as const, code: '22023', message: words }) }).service;
    expect(await refusing.saveLink(MOBILE.id, { ...write, role: 'tool' })).toEqual({ ok: false, kind: 'refused', error: words });
  });

  it('refuses a link write by kind, in the database\'s own words', async () => {
    const refusing = (code: string | null, message: string) => store({ link: () => Promise.resolve({ ok: false as const, code, message }) }).service;
    expect(await refusing('42501', 'Only an owner of the workspace changes the repositories of Mobile.').saveLink(MOBILE.id, write))
      .toEqual({ ok: false, kind: 'not-owner', error: 'Only an owner of the workspace changes the repositories of Mobile.' });
    expect(await refusing('22023', 'Role: Web App is not one kebab-case word.').saveLink(MOBILE.id, write))
      .toEqual({ ok: false, kind: 'refused', error: 'Role: Web App is not one kebab-case word.' });
    expect(await refusing('P0002', 'Repository: no repository acme/web in this workspace.').saveLink(MOBILE.id, write))
      .toEqual({ ok: false, kind: 'refused', error: 'Repository: no repository acme/web in this workspace.' });
    expect(await refusing('XX000', 'boom').saveLink(MOBILE.id, write)).toEqual({ ok: false, kind: 'database', error: 'boom' });
  });

  it('takes a repository out, or refuses while another consumes it', async () => {
    const { service, calls } = store();
    expect(await service.removeLink(MOBILE.id, 'Acme/API')).toEqual({ ok: true, value: { repo: 'acme/api', removed: true } });
    expect(calls).toEqual([`unlink ${MOBILE.id} acme/api`]);
    const consumed = 'Consumes: acme/app consumes acme/api; take it out of its consumes first.';
    expect(await store({ unlink: () => Promise.resolve({ ok: false as const, code: '22023', message: consumed }) }).service.removeLink(MOBILE.id, 'acme/api'))
      .toEqual({ ok: false, kind: 'refused', error: consumed });
  });

  it('sets and removes an approver, a refusal in the page\'s own words', async () => {
    const { service, calls } = store();
    expect(await service.setApprover(MOBILE.id, 'u-ada', 'skipped')).toEqual({ ok: true, value: { member: 'u-ada', state: 'skipped' } });
    expect(await service.removeApprover(MOBILE.id, 'u-ada')).toEqual({ ok: true, value: { member: 'u-ada', removed: true } });
    expect(calls).toEqual([`set ${MOBILE.id} u-ada skipped`, `remove ${MOBILE.id} u-ada`]);
    const refusing = (code: string) => store({ setApprover: () => Promise.resolve({ ok: false as const, code, message: 'x' }), removeApprover: () => Promise.resolve({ ok: false as const, code, message: 'x' }) }).service;
    expect(await refusing('42501').setApprover(MOBILE.id, 'u-ada', 'asked')).toEqual({ ok: false, kind: 'not-owner', error: NOT_OWNER });
    expect(await refusing('22023').setApprover(MOBILE.id, 'u-ada', 'asked')).toEqual({ ok: false, kind: 'refused', error: NOT_MEMBER });
    expect(await refusing('P0002').removeApprover(MOBILE.id, 'u-ada')).toEqual({ ok: false, kind: 'missing', error: GONE });
  });
});

describe('what is still in the plan repository (PRD 2011 s17)', () => {
  const PLANNED: StoredTabProduct = { ...MOBILE, plan_repository: 'acme/plan' };
  const planned = (over: Over = {}) => store({ product: () => Promise.resolve(PLANNED), ...over });
  const below = { ...APP, ladder_step: 3 };

  it('shows no plan while the product names none', async () => {
    expect((await store().service.tab(ACME, MOBILE.id))?.plan).toBeNull();
  });

  it('shows no hold when nothing is left in the plan repository', async () => {
    expect((await planned().service.tab(ACME, MOBILE.id))?.plan).toEqual({ repository: 'acme/plan', holds: [] });
  });

  it('names each hold: a repository below step 5 (the plan repository itself never holds), then a record born in git still open', async () => {
    const { service } = planned({
      links: () => Promise.resolve([API, below, { ...API, repository: 'acme/plan', ladder_step: 1 }]),
      openBornInGit: () => Promise.resolve([{ kind: 'roadmap', number: 412 }, { kind: 'bug', number: 1210 }, { kind: 'prd', number: 2011 }]),
    });
    expect((await service.tab(ACME, MOBILE.id))?.plan?.holds).toEqual([
      { name: 'app', why: 'step 3' },
      { name: 'roadmap 0412', why: 'in git' },
      { name: 'bug 1210', why: 'in git' },
      { name: 'PRD 2011', why: 'in git' },
    ]);
  });


  it('says so with one hold when what is open cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { service } = planned({ openBornInGit: () => Promise.reject(new Error('down')) });
    expect((await service.tab(ACME, MOBILE.id))?.plan?.holds).toEqual([{ name: 'Open records', why: 'could not be read just now' }]);
  });

});

describe('naming the plan repository', () => {
  const below = { ...APP, ladder_step: 3 };

  it('names one of the workspace\'s repositories in lower case, answering it with what is still in it', async () => {
    const { service, calls } = store({ links: () => Promise.resolve([API, below]), openBornInGit: () => Promise.resolve([{ kind: 'bug', number: 1210 }]) });
    expect(await service.setPlan(MOBILE.id, ' Acme/Plan ')).toEqual({
      ok: true,
      value: { plan: { repository: 'acme/plan', holds: [{ name: 'app', why: 'step 3' }, { name: 'bug 1210', why: 'in git' }] } },
    });
    expect(calls).toEqual([`plan ${MOBILE.id} acme/plan`]);
  });

  it('names none, answering no plan', async () => {
    const { service, calls } = store();
    expect(await service.setPlan(MOBILE.id, null)).toEqual({ ok: true, value: { plan: null } });
    expect(calls).toEqual([`plan ${MOBILE.id} null`]);
  });

  it('refuses by kind, in the database\'s own words: not an owner, a repository the workspace does not list, an archived product', async () => {
    const refusing = (code: string | null, message: string) => store({ setPlan: () => Promise.resolve({ ok: false as const, code, message }) }).service;
    const notOwner = 'Only an owner of the workspace changes the repositories of Mobile.';
    expect(await refusing('42501', notOwner).setPlan(MOBILE.id, 'acme/plan')).toEqual({ ok: false, kind: 'not-owner', error: notOwner });
    const unlisted = 'Repository: acme/gone is not one of this workspace\'s repositories.';
    expect(await refusing('P0002', unlisted).setPlan(MOBILE.id, 'acme/gone')).toEqual({ ok: false, kind: 'refused', error: unlisted });
    const archived = 'Product Mobile is archived: an owner restores it on its page.';
    expect(await refusing('P0002', archived).setPlan(MOBILE.id, 'acme/plan')).toEqual({ ok: false, kind: 'refused', error: archived });
    expect(await refusing('XX000', 'boom').setPlan(MOBILE.id, 'acme/plan')).toEqual({ ok: false, kind: 'database', error: 'boom' });
  });

  it('still answers the saved plan repository when the links cannot be read after, saying so with one hold', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { service } = store({ links: () => Promise.reject(new Error('down')) });
    expect(await service.setPlan(MOBILE.id, 'acme/plan')).toEqual({ ok: true, value: { plan: { repository: 'acme/plan', holds: [{ name: 'Open records', why: 'could not be read just now' }] } } });
  });
});
