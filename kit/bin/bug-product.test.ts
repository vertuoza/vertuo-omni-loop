// `omni bug check --product <key> <file>` and `omni bug push --product <key> (--new | --bug <n>) <file>`
// (PRD 2011, s6), through `main()` with a fetch that answers as `POST /api/fixes` does: a check answers the
// product's repositories, a push the bug's id.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Tokens } from '../lib/ask/schema.ts';
import { makeRepo, realExec } from '../test/fixture.ts';
import type { FakeExec, FetchInit } from '../test/fixture.ts';
import { main } from './omni.ts';

const BASE = 'https://omni.example';
const HOST = 'omni.example';
const CONFIG = { '.omni-loop/config.yml': `kit: 1\nrepo:\n  slug: acme/widgets\nask:\n  url: ${BASE}\n` };

const tokens = () => {
  const store: Record<string, Tokens> = { [HOST]: { access_token: 'access-1', refresh_token: 'refresh-1' } };
  return { store, read: (host: string) => store[host] ?? null, write: (host: string, next: Tokens) => { store[host] = next; } };
};

type Call = { url: string; body: Record<string, unknown> };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function app() {
  const calls: Call[] = [];
  const fetch = (url: string, init: FetchInit) => {
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    calls.push({ url, body });
    return Promise.resolve(body.check === true
      ? json(200, { checked: true, product: { key: 'mobile', name: 'Mobile' }, repositories: [{ repository: 'acme/app', readOnly: false }, { repository: 'acme/api', readOnly: false }] })
      : json(201, {
        dossierId: 'd1', bug: 'mobile-B74', created: true, product: { id: 'p', name: 'Mobile' },
        rows: [{ position: 1, repository: 'acme/api', pull: 41, state: 'open' }], added: [{ kind: 'bug-record', version: 1 }], unchanged: [],
      }));
  };
  return { calls, fetch };
}

const record = (repository: string) => [
  '# Sign-in loops', '', '## Fixes', '', '| order | repository | pull request | what changes |', '| --- | --- | --- | --- |',
  `| 1 | ${repository} | #41 | the token is read once |`, '', '## Reproduction', '', `- **${repository}:** api.test.ts — red`, '', '## Guard', '', `- **${repository}:** api.test.ts`, '',
].join('\n');

/** What gh answers for a file the repository does not commit: here, a target with no Omni config. */
const NO_CONFIG = Object.assign(new Error('gh failed'), { stderr: 'gh: Not Found (HTTP 404)' });

async function omni(argv: string[], root: string, fetch: unknown, exec?: FakeExec) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { cwd: root, env: {}, tokens: tokens(), fetch, ...(exec === undefined ? {} : { exec }), stdout: { write: (s: string) => out.push(s) }, stderr: { write: (s: string) => err.push(s) } });
  return { code, out: out.join(''), err: err.join('') };
}

function repoWith(text: string) {
  const { root } = makeRepo({ git: true, files: CONFIG });
  writeFileSync(join(root, 'bug.md'), text);
  return root;
}

describe('omni bug check --product', () => {
  it('grades the rows against the product\'s repositories', async () => {
    const { calls, fetch } = app();
    const { code, out } = await omni(['bug', 'check', '--product', 'mobile', 'bug.md'], repoWith(record('acme/api')), fetch);
    expect(code).toBe(0);
    expect(out).toContain('1 Fixes row(s), each in a repository of product mobile.');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: `${BASE}/api/fixes`, body: { productKey: 'mobile', check: true, repo: 'acme/widgets' } });
  });

  it('names a row outside the product', async () => {
    const { code, out } = await omni(['bug', 'check', '--product', 'mobile', 'bug.md'], repoWith(record('acme/shop')), app().fetch);
    expect(code).toBe(1);
    expect(out).toContain('bug.md: Fixes row 1: acme/shop is not a repository of product mobile (acme/app, acme/api).');
  });
});

describe('omni bug check --product, ## Still open (PRD 2739)', () => {
  const POINT = 'The export job retries a 4xx forever.';
  const withPoint = () => `${record('acme/api')}\n## Still open\n\n- ${POINT}\n`;
  const FILE = '.omni-loop/delivery/follow-ups/2026-11-12-the-export-job-retries-a-4xx.md';
  const file = (source: string) => `---\nsource: ${source}\ndate: 2026-11-12\n---\n\n${POINT}\n`;

  it('refuses a point with no follow-up file of source <key>-B<n>, naming it', async () => {
    const { code, out } = await omni(['bug', 'check', '--product', 'mobile', '--bug', '74', 'bug.md'], repoWith(withPoint()), app().fetch);
    expect(code).toBe(1);
    expect(out).toContain(`bug.md: "${POINT}" is still open but has no follow-up: omni follow-up add --source 'mobile-B74' --text '${POINT}'`);
  });

  it('passes once the file exists', async () => {
    const root = repoWith(withPoint());
    mkdirSync(join(root, '.omni-loop/delivery/follow-ups'), { recursive: true });
    writeFileSync(join(root, FILE), file('mobile-B74'));
    const { code } = await omni(['bug', 'check', '--product', 'mobile', '--bug', 'mobile-B74', 'bug.md'], root, app().fetch);
    expect(code).toBe(0);
  });

  it('skips the check with --new and says so in one line', async () => {
    const { code, out } = await omni(['bug', 'check', '--product', 'mobile', '--new', 'bug.md'], repoWith(withPoint()), app().fetch);
    expect(code).toBe(0);
    expect(out).toContain('--new, the Still open points are not checked');
  });

  it('does not judge points when no bug is named', async () => {
    const { code, out } = await omni(['bug', 'check', '--product', 'mobile', 'bug.md'], repoWith(withPoint()), app().fetch);
    expect(code).toBe(1);
    expect(out).toContain('need --bug <n>');
  });

  it('passes a record with no Still open section', async () => {
    const { code } = await omni(['bug', 'check', '--product', 'mobile', '--bug', '74', 'bug.md'], repoWith(record('acme/api')), app().fetch);
    expect(code).toBe(0);
  });
});

describe('omni bug check --product --body-file (PRD 2578)', () => {
  const GIF = 'https://omni.example/api/proofs/9f0c1d2e-0000-4000-8000-000000000001/preview.gif';
  const withProof = (lines: string[]) => ['Fixes mobile-B74', '', '## Proof', '', `![Before and after the fix](${GIF})`, '', ...lines, ''].join('\n');
  const PASSING = [
    '- **Before the fix** (red): `boom`',
    '- **After the fix** (green, `a1b2c3d`): `ok`',
    '- **Proved on:** CI · reproduction test only, the screen was not filmed',
  ];

  function repoWithBody(body: string) {
    const root = repoWith(record('acme/api'));
    writeFileSync(join(root, 'body.md'), body);
    return root;
  }

  const HEAD = 'a1b2c3d'.padEnd(40, '0');
  const PR = ['--pr', 'acme/api#41'];
  const BODY = ['bug', 'check', '--product', 'mobile', 'bug.md', '--body-file', 'body.md'];
  /** A `gh pr view <n> --repo <slug>` that answers the head `HEAD`, or fails as told; `calls` are the argument lists it was given. */
  function gh(answer: Error | string = JSON.stringify({ headRefOid: HEAD, commits: [{ oid: HEAD }] })) {
    const calls: string[][] = [];
    const exec: FakeExec = (file, args, options) => {
      if (file !== 'gh') return realExec(file, args, options);
      calls.push([file, ...args]);
      if (args[0] === 'api') throw NO_CONFIG;
      if (answer instanceof Error) throw answer;
      return answer;
    };
    return { calls, exec };
  }

  it('grades the proof of the fix pull request beside the rows, and passes a body that cites its head (PRD 2741)', async () => {
    const fake = gh();
    const { code, out } = await omni([...BODY, ...PR], repoWithBody(withProof(PASSING)), app().fetch, fake.exec);
    expect(code).toBe(0);
    expect(out).toContain('1 Fixes row(s)');
    expect(fake.calls).toContainEqual(['gh', 'pr', 'view', '41', '--repo', 'acme/api', '--json', 'headRefOid,commits']);
  });

  it('refuses a proof citing a commit that is not the head of the pull request --pr names', async () => {
    const other = 'e'.repeat(40);
    const fake = gh(JSON.stringify({ headRefOid: other, commits: [{ oid: HEAD }, { oid: other }] }));
    const { code, out } = await omni([...BODY, ...PR], repoWithBody(withProof(PASSING)), app().fetch, fake.exec);
    expect(code).toBe(1);
    expect(out).toContain("the proof cites green at a1b2c3d, but acme/api#41's head is eeeeeee (1 commits later): run the reproduction again at the head and add a Re-proved line");
  });

  it('is one fault, not a pass, when gh cannot read the head', async () => {
    const { code, out } = await omni([...BODY, ...PR], repoWithBody(withProof(PASSING)), app().fetch, gh(new Error('no sign-in')).exec);
    expect(code).toBe(1);
    expect(out).toContain('not judged: could not read the head of acme/api#41: no sign-in');
  });

  it('is a usage error, exit 2, for --body-file without --pr', async () => {
    const fake = gh();
    const { code, err, out } = await omni(BODY, repoWithBody(withProof(PASSING)), app().fetch, fake.exec);
    expect(code).toBe(2);
    expect(err).toContain('omni bug check: --body-file needs --pr <owner/repo>#<n>, the fix pull request it belongs to');
    expect(out).toBe('');
    expect(fake.calls).toEqual([]);
  });

  it('is a usage error for a --pr that is no pull request, or one given with no body', async () => {
    const root = repoWithBody(withProof(PASSING));
    const bad = await omni([...BODY, '--pr', 'api#41'], root, app().fetch);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain('--pr "api#41" is not a pull request');
    const alone = await omni(['bug', 'check', '--product', 'mobile', 'bug.md', ...PR], root, app().fetch);
    expect(alone.code).toBe(2);
    expect(alone.err).toContain('--pr is for a --body-file');
  });

  it('refuses a body without its proof', async () => {
    const { code, out } = await omni([...BODY, ...PR], repoWithBody('Fixes mobile-B74\n'), app().fetch, gh().exec);
    expect(code).toBe(1);
    expect(out).toContain('bug.md: no ## Proof section');
  });

  it('refuses a GIF without its Proved on line', async () => {
    const { code, out } = await omni([...BODY, ...PR], repoWithBody(withProof(PASSING.slice(0, 2))), app().fetch, gh().exec);
    expect(code).toBe(1);
    expect(out).toContain('## Proof has no "Proved on" line');
  });

  it('is a usage error for a body file that cannot be read, and runs as before without the flag', async () => {
    const root = repoWith(record('acme/api'));
    const missing = await omni(['bug', 'check', '--product', 'mobile', 'bug.md', '--body-file', 'nope.md', ...PR], root, app().fetch, gh().exec);
    expect(missing.code).toBe(2);
    expect((await omni(['bug', 'check', '--product', 'mobile', 'bug.md'], root, app().fetch)).code).toBe(0);
  });

  it('is for check: push refuses it', async () => {
    const { code, err } = await omni(['bug', 'push', '--product', 'mobile', '--new', 'bug.md', '--body-file', 'body.md'], repoWithBody(''), app().fetch);
    expect(code).toBe(2);
    expect(err).toContain('--body-file is for check');
  });
});

describe('omni bug check --body-file, with no --product: the proof of one target of a mega bug fix (bug 3661)', () => {
  const HEAD = 'a1b2c3d'.padEnd(40, '0');
  const GIF = 'https://omni.example/api/proofs/9f0c1d2e-0000-4000-8000-000000000001/preview.gif';
  const PROVEN = [
    'Part of acme/plan#12', '', '## Proof', '', `![Before and after the fix](${GIF})`, '',
    '- **Proved on:** CI · reproduction test only, the screen was not filmed',
    '- **Before the fix** (red): `boom`',
    '- **After the fix** (green, `a1b2c3d`): `ok`', '',
  ].join('\n');
  const CHECK = ['bug', 'check', '--body-file', 'body.md'];
  const exec: FakeExec = (file, args, options) => {
    if (file !== 'gh') return realExec(file, args, options);
    if (args[0] === 'api') throw NO_CONFIG;
    return JSON.stringify({ headRefOid: HEAD, commits: [{ oid: HEAD }] });
  };

  function repoWithBody(body: string) {
    const root = repoWith(record('acme/api'));
    writeFileSync(join(root, 'body.md'), body);
    return root;
  }

  it('passes a body whose proof cites the head of the pull request, asking the server nothing', async () => {
    const { code, out } = await omni([...CHECK, '--pr', 'acme/api#41'], repoWithBody(PROVEN), () => Promise.reject(new Error('called')), exec);
    expect(code).toBe(0);
    expect(out).toContain('acme/api#41 carries its proof');
  });

  it('refuses a body without its proof', async () => {
    const { code, out } = await omni([...CHECK, '--pr', 'acme/api#41'], repoWithBody('Part of acme/plan#12\n'), app().fetch, exec);
    expect(code).toBe(1);
    expect(out).toContain('acme/api#41: no ## Proof section');
  });

  it('is a usage error without --pr, without a body, or with a record and no --product', async () => {
    const root = repoWithBody(PROVEN);
    for (const args of [CHECK, ['bug', 'check', '--pr', 'acme/api#41'], [...CHECK, '--pr', 'acme/api#41', 'bug.md']]) {
      expect((await omni(args, root, app().fetch, exec)).code).toBe(2);
    }
  });
});

describe("omni bug check --pr reads the target's own bug-fix.proof hooks (#3670)", () => {
  const HEAD = 'a1b2c3d'.padEnd(40, '0');
  const HOOK = '.omni-loop/flow/bug-evidence.md';
  const HOOKED = `kit: 1\nrepo:\n  slug: acme/api\nflow:\n  areas:\n    kernel:\n      paths: ['^packages/kernel/']\n      hooks:\n        bug-fix.proof:\n          after: ${HOOK}\n`;
  const SKIPPED = 'Part of acme/plan#12\n\n## Proof\n\nGIF not produced - A: no `bug-fix.proof` hook applies to this change; B: job story skipped; C: red not proven here\n';
  const failed = (stderr: string) => Object.assign(new Error('gh failed'), { stderr });

  /** gh as the target answers it: its pull request, the files it changes and its default branch's config (null: it has none). */
  function target({ config, files = ['packages/kernel/src/Name.php'] }: { config: string | null | Error; files?: string[] }) {
    const asked: string[] = [];
    const exec: FakeExec = (file, args, options) => {
      if (file !== 'gh') return realExec(file, args, options);
      const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
      asked.push(path);
      if (path.includes('/files')) return `${files.join('\n')}\n`;
      if (path.includes('/contents/')) {
        if (config === null) throw failed('gh: Not Found (HTTP 404)');
        if (config instanceof Error) throw config;
        return config;
      }
      return JSON.stringify({ headRefOid: HEAD, commits: [{ oid: HEAD }] });
    };
    return { exec, asked };
  }

  async function check(exec: FakeExec, args: string[] = []) {
    const root = repoWith(record('acme/api'));
    writeFileSync(join(root, 'body.md'), SKIPPED);
    return omni(['bug', 'check', ...args, '--body-file', 'body.md', '--pr', 'acme/api#41'], root, app().fetch, exec);
  }

  it("refuses a skipped level A when the target's hook applies to the files its pull request changes", async () => {
    const { exec, asked } = target({ config: HOOKED });
    const { code, out } = await check(exec);
    expect(out).toContain('acme/api#41: ## Proof\'s level A reason is not one the ladder gives: "no `bug-fix.proof` hook applies to this change"');
    expect(out).toContain(HOOK);
    expect(code).toBe(1);
    expect(asked).toContain('repos/acme/api/contents/.omni-loop/config.yml');
  });

  it("refuses it for a product bug's fix pull request too", async () => {
    const { code, out } = await check(target({ config: HOOKED }).exec, ['--product', 'mobile', '--new', 'bug.md']);
    expect(out).toContain(HOOK);
    expect(code).toBe(1);
  });

  it('takes it when no hook applies: files outside the area, or a target with no Omni config', async () => {
    expect((await check(target({ config: HOOKED, files: ['docs/a.md'] }).exec)).code).toBe(0);
    expect((await check(target({ config: null }).exec)).code).toBe(0);
  });

  it('never passes on hooks it could not read', async () => {
    for (const config of [failed('gh: Server Error (HTTP 502)'), 'flow: [']) {
      const { code, out } = await check(target({ config }).exec);
      expect(out).toContain("acme/api#41: not judged: could not read the target's bug-fix.proof hooks");
      expect(code).toBe(1);
    }
  });
});

describe('omni bug push --product', () => {
  it('creates the next bug and prints its id first', async () => {
    const { calls, fetch } = app();
    const { code, out } = await omni(['bug', 'push', '--product', 'mobile', '--new', 'bug.md'], repoWith(record('acme/api')), fetch);
    expect(code).toBe(0);
    expect(out.split('\n')[0]).toBe('mobile-B74');
    expect(out).toContain(`created · 1 row(s) · added bug-record v1 — ${BASE}/bugs/d1`);
    expect(calls.map((c) => c.body.check === true)).toEqual([true, false]);
    expect(calls[1]?.body).toMatchObject({ productKey: 'mobile', new: true, title: 'Sign-in loops', rows: [{ repo: 'acme/api', pull: 41 }] });
  });

  it('writes nothing, and says so, when a row is outside the product', async () => {
    const { calls, fetch } = app();
    const { code, err } = await omni(['bug', 'push', '--product', 'mobile', '--new', 'bug.md'], repoWith(record('acme/shop')), fetch);
    expect(code).toBe(1);
    expect(err).toContain('nothing was sent');
    expect(err).toContain('acme/shop is not a repository of product mobile');
    expect(calls.every((c) => c.body.check === true)).toBe(true);
  });

  it('pushes to a bug of the product by --bug mobile-B74, and refuses another product\'s', async () => {
    const root = repoWith(record('acme/api'));
    const { calls, fetch } = app();
    expect((await omni(['bug', 'push', '--product', 'mobile', '--bug', 'mobile-B74', 'bug.md'], root, fetch)).code).toBe(0);
    expect(calls[1]?.body).toMatchObject({ bug: 74 });
    expect((await omni(['bug', 'push', '--product', 'mobile', '--bug', 'web-B74', 'bug.md'], root, fetch)).code).toBe(2);
  });

  it('wants --new or --bug', async () => {
    expect((await omni(['bug', 'push', '--product', 'mobile', 'bug.md'], repoWith(record('acme/api')), app().fetch)).code).toBe(2);
  });
});
