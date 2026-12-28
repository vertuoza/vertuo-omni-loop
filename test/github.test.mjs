// Landing by pull request, on a GitHub played by bin/gh.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { project, SUM } from './project.mjs';

const change = { 'product.js': 'export const product = (a, b) => a * b;\n' };
/** A project on GitHub with one piece of work, proven and checked. */
function ready(t, says) {
  const p = project(t, SUM), hub = p.hub(says);
  p.init();
  const work = p.build('Add a product', change);
  assert.equal(p.omni('prove', work.id).code, 0);
  p.check(work.id);
  return { p, hub, ...work };
}
/** Someone else lands a file on the main branch, on GitHub. */
function elsewhere(p, hub, file = 'other.txt') {
  const dir = `${p.root}-hub/other`;
  p.run('git', ['clone', '-q', `${p.root}-hub/git`, dir]);
  p.put({ [file]: 'x' }, dir);
  for (const args of [['add', '-A'], ['commit', '-qm', 'someone else'], ['push', '-q', 'origin', 'HEAD:main']]) p.run('git', args, dir);
}

test('from idea to merged by pull request, and nothing is left behind', (t) => {
  const { p, hub, id } = ready(t);
  const [pull] = hub.state().pulls;
  assert.equal(pull.title, 'Add a product');
  assert.match(pull.body, /Done when: the test passes/);
  const { code, out } = p.omni('merge', id);
  assert.equal(code, 0, out);
  assert.match(out, /^Merged: Add a product\nTime: .*\nTo undo: git revert \w{10}$/);
  assert.equal(hub.git('show', 'main:product.js'), change['product.js'].trim());
  assert.equal(hub.git('branch', '--list', 'omni/*'), '');
  assert.equal(p.git('for-each-ref', '--format=%(refname)'), 'refs/heads/main\nrefs/remotes/origin/main');
  assert.ok(existsSync(join(p.root, 'product.js')), 'the folder of the person has the change');
});

test('the pull request opens before our own checks, so that all run at the same time', (t) => {
  const p = project(t, SUM), hub = p.hub();
  p.init();
  p.build('Add a product', change);
  assert.equal(hub.state().pulls.length, 1);
});

test('its title and text can follow the rules of the project, and change later', (t) => {
  const p = project(t, SUM), hub = p.hub();
  p.init();
  const { id } = p.build('Add a product', change);
  assert.equal(p.omni('built', id, '--title', 'feat: product', '--body', 'Why').code, 0);
  const { pulls } = hub.state();
  assert.deepEqual([pulls.length, pulls[0].title, pulls[0].body], [1, 'feat: product', 'Why']);
});

test('what is in the memory, a password or the .omni folder never goes to GitHub', (t) => {
  const p = project(t, SUM), hub = p.hub();
  p.init();
  p.omni('remember', 'decision', 'Only for the memory');
  const { id, copy } = p.build('Add a product', change);
  assert.doesNotMatch(JSON.stringify(hub.state().pulls), /Only for the memory/);
  assert.match(p.omni('built', id, '--body', `ghp_${'a'.repeat(36)}`).out, /password or a key/);
  assert.match(p.omni('idea', `Use ghp_${'b'.repeat(36)}`, '--done', 'x').out, /say the idea without it/);
  assert.doesNotMatch(`${hub.git('for-each-ref')}${p.git('for-each-ref')}${p.omni('start').out}`, /ghp/i);
  p.put({ '.omni/handover.md': 'x' }, copy);
  p.run('git', ['add', '-f', '.omni'], copy);
  p.run('git', ['commit', '-qm', 'oops'], copy);
  assert.match(p.omni('built', id).out, /never leaves this machine/);
  assert.equal(hub.git('ls-tree', '-r', '--name-only', `omni/${id}`, '.omni'), '');
});

test('a key in any commit stops the push, and the person says once that it is none', (t) => {
  const p = project(t, SUM), hub = p.hub(), key = `ghp_${'c'.repeat(36)}`;
  p.init();
  const { id, copy } = p.build('Add a product', change);
  const commit = (files, message = 'more') => { p.put(files, copy); p.run('git', ['add', '-A', '-f'], copy); p.run('git', ['commit', '-qm', message], copy); return p.omni('built', id); };
  const sent = hub.git('rev-parse', `omni/${id}`);
  commit({ 'config.js': `export const key = '${key}';\n` });
  const { code, out } = commit({ 'config.js': 'export const key = process.env.KEY;\n' });
  assert.equal(code, 2);
  assert.match(out, /Nothing was sent:\n- config\.js, in commit \w+\nTake it out of every commit/);
  assert.equal(out.includes(key), false, 'the key itself is not shown');
  assert.equal(hub.git('rev-parse', `omni/${id}`), sent);
  assert.equal(p.omni('built', id, '--no-secret', 'It is an example').code, 0);
  assert.equal(commit({ 'b.txt': 'b' }).code, 0, 'said once');
  assert.match(commit({ 'other.js': key }).out, /- other\.js/, 'another place is asked again');
  assert.equal(readFileSync(join(p.root, '.omni/settings.json'), 'utf8').includes(key), false);
});

test('a key anywhere in what would be sent stops the push too', (t) => {
  const key = `AKIA${'D'.repeat(16)}`;
  const tries = {
    message: (p, run) => run('commit', '-q', '--allow-empty', '-m', `use ${key}`),
    binary: (p, run, copy) => { p.put({ 'a.bin': `\0\n${key}` }, copy); run('add', '-A'); run('commit', '-qm', 'x'); },
    'under a diff in a message': (p, run) => run('commit', '-q', '--allow-empty', '-m', `x\n\ndiff --git a/x b/x\n${key}`),
    'behind a strange character in a message': (p, run) => run('commit', '-q', '--allow-empty', '-m', `x\n\n\x01${key}`),
    'the .omni folder as a link': (p, run, copy) => { symlinkSync('/tmp', join(copy, '.omni')); run('add', '-Af'); run('commit', '-qm', 'x'); },
    'the name of an empty file': (p, run, copy) => { p.put({ [key]: '' }, copy); run('add', '-A'); run('commit', '-qm', 'x'); },
    'after a proof': (p, run, copy, id) => { p.omni('prove', id); p.put({ 'k.js': key }, copy); run('add', '-A'); run('commit', '-qm', 'x'); },
    'behind a tag': (p, run, copy, id) => { run('tag', `omni/${id}`); p.put({ 'k.js': key }, copy); run('add', '-A'); run('commit', '-qm', 'x'); },
    env: (p, run, copy) => { p.put({ '.env': 'A=b\n' }, copy); run('add', '-Af'); run('commit', '-qm', 'x'); },
    merge: (p, run, copy) => {
      run('checkout', '-q', '-b', 'side', 'HEAD~1'); run('commit', '-q', '--allow-empty', '-m', 'side'); run('checkout', '-q', '-');
      run('merge', '-q', '--no-commit', '--no-ff', 'side'); p.put({ 'product.js': key }, copy); run('commit', '-qam', 'joined');
    },
  };
  for (const [name, make] of Object.entries(tries)) {
    const p = project(t, SUM);
    p.hub();
    p.init();
    const { id, copy } = p.build('Add a product', change);
    make(p, (...args) => p.run('git', args, copy), copy, id);
    const { out } = p.omni('built', id);
    assert.match(out, /Nothing was sent|never leaves this machine/, name);
    assert.ok(!out.includes(key), `${name}: the key is not shown`);
  }
});

test('a yes to "no secret" is for what was seen, not for what comes after', (t) => {
  const p = project(t, SUM), hub = p.hub(), [one, two] = ['E', 'F'].map((c) => `AKIA${c.repeat(16)}`);
  p.init();
  const { id, copy } = p.build('Add a product', change);
  const send = (files, ...more) => { p.put(files, copy); p.run('git', ['add', '-Af'], copy); p.run('git', ['commit', '-qm', 'x'], copy); return p.omni('built', id, ...more); };
  assert.match(send({ k: `${one} ${two}`, '.env': 'PORT=1\n' }).out, /- k, in commit \w+: 2 of them/);
  assert.equal(p.omni('built', id, '--no-secret', 'examples').code, 0);
  assert.match(send({ '.env': 'PORT=1\nDB_PASSWORD=x\n' }).out, /- \.env, in commit/);
  assert.doesNotMatch(hub.git('show', `omni/${id}:.env`), /DB_PASSWORD/);
});

test('what was made after a person landed it is kept', (t) => {
  const { p, hub, id, copy } = ready(t);
  const sha = hub.git('rev-parse', `omni/${id}`);
  hub.git('update-ref', 'refs/heads/main', sha);
  const [pull] = hub.state().pulls;
  hub.state({ pulls: [{ ...pull, merged: true, merge_commit_sha: sha, state: 'closed' }] });
  p.put({ 'later.js': 'x' }, copy); p.run('git', ['add', '-A'], copy); p.run('git', ['commit', '-qm', 'later'], copy);
  assert.match(p.omni('merge', id).out, /is kept on this machine, on the branch/);
  assert.equal(p.git('show', `refs/heads/omni/${id}:later.js`), 'x');
});

test('it waits for the checks of the project, then lands', (t) => {
  const { p, hub, id } = ready(t, { checks: [{ ci: null }, { ci: 'success' }] });
  assert.equal(p.omni('merge', id).code, 0);
  assert.equal(hub.state().calls.filter((c) => c.endsWith('check-runs')).length, 2);
});

test('a red check of the project stops it, even when GitHub would let it land', (t) => {
  const { p, hub, id } = ready(t, { mergeable: 'unstable', checks: [{ ci: 'failure', other: 'success' }] });
  assert.match(p.omni('merge', id).out, /own checks are red: ci\. Repair/);
  assert.equal(hub.state().pulls[0].merged, false);
});

test('a red check says why, when GitHub knows', (t) => {
  const { p, id } = ready(t, { checks: [{ ci: 'failure' }], why: 'The job was not started: see the billing settings' });
  assert.match(p.omni('merge', id).out, /red: ci \(The job was not started: see the billing settings\)\. Repair/);
});

test('a check that is red on the main branch too does not stop it, and is said', (t) => {
  const { p, id } = ready(t, { mergeable: 'unstable', checks: [{ preview: 'failure' }], mainChecks: { preview: 'failure' } });
  const { code, out } = p.omni('merge', id);
  assert.equal(code, 0, out);
  assert.match(out, /Red on main before this change too: preview/);
});

test('a protection is respected: the person sees what it waits for, and it lands after', (t) => {
  const { p, hub, id } = ready(t);
  hub.state({ refuses: 'At least 1 approving review is required.' });
  assert.match(p.omni('merge', id).out, /At least 1 approving review.*Tell the person: https:\/\/github.com\/acme\/shop\/pull\/1/);
  assert.match(p.omni('status').out, /^Needs you:\n- Add a product: .*approving review.*pull\/1/);
  assert.equal(hub.state().pulls[0].merged, false);
  hub.state({ refuses: undefined });
  assert.equal(p.omni('merge', id).code, 0);
  assert.match(p.omni('status').out, /^You have nothing to do/);
});

test('a risky place that lands without asking is shown', (t) => {
  const p = project(t, { ...SUM, 'migrations/1.sql': 'create' });
  p.hub();
  p.init();
  const { id } = p.build('Add a column', { 'migrations/2.sql': 'add' });
  p.omni('prove', id);
  p.check(id, 'pass', '--risk', 'An empty column.');
  assert.match(p.omni('merge', id).out, /let through on the checker's reason: migrations\/2.sql: An empty column/);
});

test('it lands the way the project allows', (t) => {
  const { p, hub, id } = ready(t, { methods: ['merge'] });
  assert.match(p.omni('merge', id).out, /git revert -m 1/);
  assert.equal(hub.git('rev-list', '--parents', '-1', 'main').split(' ').length, 3);
});

test('when main moved on GitHub, the proof is made again', (t) => {
  const { p, hub, id } = ready(t);
  elsewhere(p, hub);
  assert.match(p.omni('merge', id).out, /main moved since the proof/);
  p.omni('prove', id);
  assert.equal(p.omni('merge', id).code, 0);
  assert.equal(hub.git('show', 'main:other.txt'), 'x');
});

test('what someone else pushed to its branch is neither landed nor lost', (t) => {
  const { p, hub, id } = ready(t);
  const theirs = hub.git('-c', 'user.name=O', '-c', 'user.email=o@example.com', 'commit-tree', `omni/${id}^{tree}`, '-p', `omni/${id}`, '-m', 'theirs');
  hub.git('update-ref', `refs/heads/omni/${id}`, theirs);
  assert.match(p.omni('merge', id).out, /someone else pushed/);
  assert.match(p.omni('drop', id).out, /stays on GitHub: someone else pushed/);
  assert.equal(hub.git('rev-parse', `omni/${id}`), theirs);
});

test('a person who lands it on GitHub is not asked again', (t) => {
  const { p, hub, id } = ready(t);
  const { pulls } = hub.state(), sha = hub.git('rev-parse', `omni/${id}`);
  hub.git('update-ref', 'refs/heads/main', sha);
  hub.state({ pulls: [{ ...pulls[0], state: 'closed', merged: true, merge_commit_sha: sha }] });
  const { code, out } = p.omni('merge', id);
  assert.equal(code, 0, out);
  assert.match(out, /A person landed it on GitHub/);
  assert.doesNotMatch(out, /not exactly what was proven/);
});

test('when something else came in with it, it is said', (t) => {
  const { p, hub, id } = ready(t);
  elsewhere(p, hub);
  const sha = hub.git('rev-parse', 'main');
  hub.state({ pulls: [{ ...hub.state().pulls[0], state: 'closed', merged: true, merge_commit_sha: sha }] });
  assert.match(p.omni('merge', id).out, /not exactly what was proven/);
});

test('a conflict, or a branch the project wants up to date, is said with what to do', (t) => {
  const { p, hub, id } = ready(t, { mergeable: 'dirty' });
  assert.match(p.omni('merge', id).out, /conflicts with main: repair/);
  hub.state({ mergeable: 'behind' });
  assert.match(p.omni('merge', id).out, /merge origin\/main into it/);
  assert.equal(hub.state().pulls[0].merged, false);
});

test('checks that GitHub has not started yet are waited for', (t) => {
  const p = project(t, { ...SUM, '.github/workflows/ci.yml': 'on: pull_request' }), hub = p.hub({ checks: [{}, { ci: 'failure' }] });
  p.init();
  const { id } = p.build('Add a product', change);
  p.omni('prove', id);
  p.check(id);
  assert.match(p.omni('merge', id).out, /own checks are red: ci/);
  assert.equal(hub.state().pulls[0].merged, false);
});

test('checks of another service are waited for when the main branch had some', (t) => {
  const { p, hub, id } = ready(t, { mainChecks: { outside: 'success' }, checks: [{}, { outside: 'failure' }] });
  assert.match(p.omni('merge', id).out, /own checks are red: outside/);
  assert.equal(hub.state().pulls[0].merged, false);
});

test('a commit that is not on GitHub does not land', (t) => {
  const { p, id, copy } = ready(t);
  p.run('git', ['commit', '-q', '--allow-empty', '-m', 'more'], copy);
  p.omni('prove', id);
  p.check(id);
  assert.match(p.omni('merge', id).out, /not on GitHub: omni built/);
});

test('changes of the person in their folder are left alone', (t) => {
  const { p, hub, id } = ready(t);
  p.put({ 'product.js': 'mine' });
  assert.match(p.omni('merge', id).out, /changes of their own/);
  assert.equal(readFileSync(join(p.root, 'product.js'), 'utf8'), 'mine');
  assert.equal(hub.state().pulls[0].merged, true);
});

test('dropped, its pull request is closed and its branch is gone', (t) => {
  const { p, hub, id } = ready(t);
  assert.match(p.omni('drop', id).out, /Closed: https/);
  assert.equal(hub.state().pulls[0].state, 'closed');
  assert.equal(hub.git('branch', '--list', 'omni/*'), '');
});

test('where git may not delete a branch, GitHub is asked, and a branch that stays is said', (t) => {
  for (const deletes of [true, false]) {
    const { p, hub, id } = ready(t, { deletes });
    hub.git('config', 'receive.denyDeletes', 'true');
    const { code, out } = p.omni('merge', id);
    assert.equal(code, 0, out);
    assert.equal(/may not delete it/.test(out), !deletes);
    assert.equal(hub.git('branch', '--list', 'omni/*') === '', deletes);
  }
});

test('taking Omni Loop out says which pull requests stay open', (t) => {
  const { p, hub } = ready(t);
  assert.match(p.omni('remove').out, /stay open on GitHub:\n- https:\/\/github.com\/acme\/shop\/pull\/1/);
  assert.match(p.omni('remove', '--yes').out, /stay open/);
  assert.equal(hub.state().pulls[0].state, 'open');
});

test('a project that is still empty on GitHub gets its first commit', (t) => {
  const p = project(t), hub = p.hub();
  p.init();
  const { id } = p.build('Say hello', SUM);
  p.omni('set', 'test', 'npm test');
  p.omni('prove', id);
  p.check(id);
  assert.equal(p.omni('merge', id).code, 0);
  assert.equal(hub.git('rev-list', '--count', 'main'), '2');
});

test('without the right to push, or on another kind of remote, nothing is started', (t) => {
  const p = project(t, SUM);
  p.hub({ push: false });
  p.init();
  assert.match(p.omni('idea', 'x', '--done', 'y').out, /may not push/);
  p.git('config', 'remote.origin.url', '/srv/shop.git');
  assert.match(p.omni('idea', 'x', '--done', 'y').out, /not one of GitHub/);
  assert.equal(p.git('branch', '--list', 'omni/*'), '');
});

test('a no given while the branch is sent is kept', (t) => {
  const p = project(t, SUM);
  p.hub();
  p.init();
  const { id, copy } = p.build('Add a product', change), hook = join(p.root, '.git/hooks/pre-push');
  const question = /Question: (\S+)/.exec(p.omni('ask', 'May I?', '--advice', 'x', '--work', id).out)[1];
  writeFileSync(hook, `#!/bin/sh\ncd "${p.root}" && env -u GIT_DIR "${process.execPath}" "${join(import.meta.dirname, '../omni.mjs')}" answer ${question} no "not that"\n`);
  chmodSync(hook, 0o755);
  p.put({ 'more.js': 'x' }, copy); p.run('git', ['add', '-A'], copy); p.run('git', ['commit', '-qm', 'more'], copy);
  p.omni('built', id); p.omni('prove', id); p.check(id);
  assert.match(p.omni('merge', id).out, /said no to exactly this: "not that"/);
});
