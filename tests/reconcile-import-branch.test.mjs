import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('../scripts/reconcile-import-branch.mjs', import.meta.url));
const branch = 'import/slackmojis-test';
const generated = 'public/api/emojis.json';

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'emoji-reconcile-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = path.join(root, 'origin.git');
  const cwd = path.join(root, 'data');
  mkdirSync(cwd);
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '--bare', remote);
  git('init', '-b', 'data');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  function write(file, value) {
    const destination = path.join(cwd, file);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, value);
  }
  write('README.md', 'catalog');
  git('add', 'README.md');
  git('commit', '-m', 'initial');
  git('remote', 'add', 'origin', remote);
  git('push', 'origin', 'data');
  git('switch', '-c', branch);
  const run = () => spawnSync(process.execPath, [script, '--source=slackmojis', '--branch=' + branch], { cwd, encoding: 'utf8' });
  return { cwd, git, write, run, exists: file => existsSync(path.join(cwd, file)) };
}

test('reconcile removes only the generated untracked API snapshot', t => {
  const f = fixture(t);
  f.write(generated, '[]');
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Already based on the latest data/);
  assert.equal(f.exists(generated), false);
  assert.equal(f.git('status', '--porcelain'), '');
});

test('reconcile removes both generated API snapshots', t => {
  const f = fixture(t);
  f.write(generated, '[]');
  f.write('public/api/categories.json', '[]');
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Already based on the latest data/);
  assert.equal(f.exists(generated), false);
  assert.equal(f.exists('public/api/categories.json'), false);
  assert.equal(f.git('status', '--porcelain'), '');
});

test('reconcile removes only generated categories snapshot', t => {
  const f = fixture(t);
  f.write('public/api/categories.json', '[]');
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.exists('public/api/categories.json'), false);
});

test('reconcile preserves tracked modifications', t => {
  const f = fixture(t);
  f.write(generated, '[]');
  f.write('README.md', 'changed');
  const result = f.run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Worktree must be clean before reconciling/);
  assert.match(result.stderr, /README\.md/);
  assert.equal(f.exists(generated), true);
});

test('reconcile rejects other untracked files without deleting them', t => {
  const f = fixture(t);
  f.write(generated, '[]');
  f.write('public/api/other.json', '{}');
  const result = f.run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /public\/api\/other\.json/);
  assert.equal(f.exists(generated), true);
  assert.equal(f.exists('public/api/other.json'), true);
});

test('reconcile never removes a tracked API snapshot', t => {
  const f = fixture(t);
  f.write(generated, '[]');
  f.git('add', generated);
  f.git('commit', '-m', 'tracked API');
  f.write(generated, '[1]');
  const result = f.run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /public\/api\/emojis\.json/);
  assert.equal(f.exists(generated), true);
});

const publishScript = fileURLToPath(new URL('../scripts/publish-import.sh', import.meta.url));
function publication(t) {
  const f = fixture(t);
  const publish = () => spawnSync('bash', [publishScript, branch, 'slackmojis'], {
    cwd: f.cwd, encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' }
  });
  f.write('src/data/index.json', '{}');
  f.write('public/emojis/community/slackmojis/a.png', 'fixture');
  f.git('add', '.');
  f.git('commit', '-m', 'checkpoint');
  f.git('push', 'origin', branch);
  return { ...f, publish };
}

test('publish fast-forwards data and safely repeats a successful publication', t => {
  const f = publication(t);
  for (let i = 0; i < 2; i++) {
    const result = f.publish();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(f.git('rev-parse', 'origin/data'), f.git('rev-parse', 'HEAD'));
  }
});

test('publish rejects a concurrent writer without overwriting data', t => {
  const f = publication(t);
  f.git('switch', 'data');
  f.git('commit', '--allow-empty', '-m', ' concurrent update');
  f.git('push', 'origin', 'data');
  f.git('switch', branch);
  assert.notEqual(f.publish().status, 0);
  assert.equal(f.git('rev-parse', 'origin/data'), f.git('rev-parse', 'data'));
});

test('publish rejects unpushed commits and out-of-scope changes', t => {
  const f = publication(t);
  f.write('README.md', 'unexpected');
  f.git('commit', '-am', 'unexpected');
  assert.match(f.publish().stderr, /Checkpoint moved/);
  f.git('push', 'origin', branch);
  assert.match(f.publish().stderr, /outside catalog/);
  assert.equal(f.git('rev-parse', 'origin/data'), f.git('rev-parse', 'data'));
});
