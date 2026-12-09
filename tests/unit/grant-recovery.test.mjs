import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  acquireGrantLock,
  aclAllowsChanges,
  applyGrants,
  checkStateDirectory,
  clearGrantJournal,
  journalGrant,
  liveGrantLock,
  recoverAbandonedGrants,
  releaseGrantLock,
} from '../../scripts/agybird.mjs';

function temporaryDirectory() {
  return mkdtempSync(join(tmpdir(), 'agybird-recovery-'));
}

function projectFile(directory, allow = []) {
  const path = join(directory, 'project.json');
  writeFileSync(path, JSON.stringify({
    id: 'project',
    name: 'project',
    permissionGrants: { permissionGrants: { allow } },
  }, null, 1));
  return path;
}

function statMode(path) {
  return statSync(path).mode;
}

const dead = () => false;
const alive = () => true;

test('undoes a grant whose run was killed before it could clean up', () => {
  const state = temporaryDirectory();
  const projects = temporaryDirectory();
  try {
    const path = projectFile(projects, ['command(ls)']);
    const original = readFileSync(path, 'utf8');

    journalGrant({ path, previous: original }, state);
    applyGrants(path, ['command(git push)']);
    assert.match(readFileSync(path, 'utf8'), /git push/, 'the grant is on disk while the run holds it');

    const warnings = recoverAbandonedGrants(state, dead, projects);

    assert.equal(readFileSync(path, 'utf8'), original, 'the project file is restored byte for byte');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /one-time allow-rule/i, 'the recovery is reported, not silent');
    assert.deepEqual(readdirSync(state), [], 'the journal is consumed');
  } finally {
    rmSync(state, { recursive: true, force: true });
    rmSync(projects, { recursive: true, force: true });
  }
});

test('leaves a journal alone while its run is still going', () => {
  const state = temporaryDirectory();
  const projects = temporaryDirectory();
  try {
    const path = projectFile(projects);
    journalGrant({ path, previous: readFileSync(path, 'utf8') }, state);
    applyGrants(path, ['command(git push)']);

    assert.deepEqual(recoverAbandonedGrants(state, alive, projects), []);
    assert.match(readFileSync(path, 'utf8'), /git push/, 'a live run keeps the grant it is using');
    assert.equal(readdirSync(state).length, 1, 'its journal survives for its own cleanup');
  } finally {
    rmSync(state, { recursive: true, force: true });
    rmSync(projects, { recursive: true, force: true });
  }
});

test('clears the journal when the run cleans up normally', () => {
  const state = temporaryDirectory();
  const projects = temporaryDirectory();
  try {
    const path = projectFile(projects);
    clearGrantJournal(journalGrant({ path, previous: readFileSync(path, 'utf8') }, state));

    assert.deepEqual(readdirSync(state), []);
    assert.deepEqual(recoverAbandonedGrants(state, dead, projects), [], 'nothing is left to recover');
  } finally {
    rmSync(state, { recursive: true, force: true });
    rmSync(projects, { recursive: true, force: true });
  }
});

test('survives a missing state directory, an unrelated file, and a corrupt journal', () => {
  const state = temporaryDirectory();
  try {
    assert.deepEqual(recoverAbandonedGrants(join(state, 'absent'), dead), []);

    writeFileSync(join(state, 'sessions.json'), '{}');
    writeFileSync(join(state, 'pending-grant-999998.json'), '{not json');
    writeFileSync(join(state, 'pending-grant-999999.json'), JSON.stringify({ previous: '{}' }));
    const warnings = recoverAbandonedGrants(state, dead);
    assert.equal(warnings.length, 2, 'an unusable journal is reported');
    for (const warning of warnings) assert.match(warning, /not a readable grant journal/);
    assert.deepEqual(readdirSync(state).sort(), ['pending-grant-999998.json', 'pending-grant-999999.json', 'sessions.json'], 'and kept for inspection; unrelated state is untouched');
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
});

test('lets only one run hold a grant in a workspace at a time', () => {
  const state = temporaryDirectory();
  const workspace = temporaryDirectory();
  try {
    const held = acquireGrantLock(workspace, 'conv-1', state, alive);
    assert.ok(held, 'the first run takes the lock');

    assert.equal(
      acquireGrantLock(workspace, 'conv-2', state, alive),
      null,
      'a second run cannot apply a grant while the first holds one',
    );
    assert.deepEqual(liveGrantLock(workspace, state, alive), { pid: process.pid, conversation: 'conv-1' });

    releaseGrantLock(held);
    assert.equal(liveGrantLock(workspace, state, alive), null);
    assert.ok(acquireGrantLock(workspace, 'conv-2', state, alive), 'the lock is available again');
  } finally {
    rmSync(state, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('does not let a lock from a dead run block the workspace forever', () => {
  const state = temporaryDirectory();
  const workspace = temporaryDirectory();
  try {
    acquireGrantLock(workspace, 'conv-1', state, alive);

    assert.equal(liveGrantLock(workspace, state, dead), null, 'a lock whose process is gone is not live');
    assert.ok(acquireGrantLock(workspace, 'conv-2', state, dead), 'and it does not prevent the next run');
  } finally {
    rmSync(state, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('scopes the grant lock to one workspace', () => {
  const state = temporaryDirectory();
  const workspace = temporaryDirectory();
  const other = temporaryDirectory();
  try {
    acquireGrantLock(workspace, 'conv-1', state, alive);

    assert.equal(liveGrantLock(other, state, alive), null, 'an unrelated workspace is unaffected');
    assert.ok(acquireGrantLock(other, 'conv-2', state, alive));
  } finally {
    rmSync(state, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});

test('reports rather than throws when the recorded project can no longer be written', () => {
  const state = temporaryDirectory();
  const projects = temporaryDirectory();
  try {
    journalGrant({ path: join(projects, 'gone.json'), previous: '{}' }, state);
    const warnings = recoverAbandonedGrants(state, dead, projects);

    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Could not remove/);
    assert.equal(readdirSync(state).length, 1, 'the journal is kept so a later run can retry');
  } finally {
    rmSync(state, { recursive: true, force: true });
    rmSync(projects, { recursive: true, force: true });
  }
});

test('leaves a journal alone when it names a file outside the projects directory', () => {
  const state = temporaryDirectory();
  const projects = temporaryDirectory();
  const elsewhere = temporaryDirectory();
  try {
    const victim = join(elsewhere, 'victim.json');
    writeFileSync(victim, 'untouched');
    // A sibling folder whose name starts like the projects directory, and a path
    // that climbs back out of it, are both outside it.
    const lookalike = `${projects}-other`;
    mkdirSync(lookalike);
    const journals = [
      { path: victim, previous: 'overwritten' },
      { path: join(projects, '..', `${projects.split(/[\\/]/).pop()}-other`, 'p.json'), previous: 'overwritten' },
      { path: join(projects, 'nested', 'p.json'), previous: 'overwritten' },
      { path: join(projects, 'p.txt'), previous: 'overwritten' },
      { path: 'p.json', previous: 'overwritten' },
    ];
    journals.forEach((journal, index) => {
      writeFileSync(join(state, `pending-grant-${900000 + index}.json`), JSON.stringify(journal));
    });

    const warnings = recoverAbandonedGrants(state, dead, projects);

    assert.equal(readFileSync(victim, 'utf8'), 'untouched', 'a foreign file is never written');
    assert.equal(warnings.length, journals.length, 'each foreign entry is reported');
    for (const warning of warnings) assert.match(warning, /not an Antigravity project file/);
    assert.equal(readdirSync(state).length, journals.length, 'the journals are left for the user to inspect');
    rmSync(lookalike, { recursive: true, force: true });
  } finally {
    rmSync(state, { recursive: true, force: true });
    rmSync(projects, { recursive: true, force: true });
    rmSync(elsewhere, { recursive: true, force: true });
  }
});

test('does not write through a project file that is a symbolic link', { skip: process.platform === 'win32' }, () => {
  const state = temporaryDirectory();
  const projects = temporaryDirectory();
  const elsewhere = temporaryDirectory();
  try {
    const victim = join(elsewhere, 'victim.json');
    writeFileSync(victim, 'untouched');
    symlinkSync(victim, join(projects, 'linked.json'));
    journalGrant({ path: join(projects, 'linked.json'), previous: 'overwritten' }, state);

    const warnings = recoverAbandonedGrants(state, dead, projects);

    assert.equal(readFileSync(victim, 'utf8'), 'untouched');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /not an Antigravity project file/);
  } finally {
    rmSync(state, { recursive: true, force: true });
    rmSync(projects, { recursive: true, force: true });
    rmSync(elsewhere, { recursive: true, force: true });
  }
});

const posix = typeof process.getuid === 'function';

test('accepts a private state directory and returns its real path', { skip: !posix }, () => {
  const parent = temporaryDirectory();
  try {
    const state = join(parent, 'state');
    assert.equal(checkStateDirectory(state), realpathSync(state), 'a missing directory is created');
    assert.equal(statMode(state) & 0o077, 0, 'and created private, whatever the umask');

    const link = join(parent, 'link');
    symlinkSync(state, link);
    assert.equal(checkStateDirectory(link), realpathSync(state), 'a link is resolved once, and the target is what is used');
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('refuses a state directory that others can write to', { skip: !posix }, () => {
  const parent = temporaryDirectory();
  try {
    const state = join(parent, 'state');
    mkdirSync(state);
    chmodSync(state, 0o777);
    assert.throws(() => checkStateDirectory(state), /group or others can write/);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('refuses a state directory whose access control list lets another account add to it', { skip: process.platform !== 'darwin' }, () => {
  const parent = temporaryDirectory();
  try {
    const state = join(parent, 'state');
    mkdirSync(state, { mode: 0o700 });
    execFileSync('/bin/chmod', ['+a', 'everyone allow add_file', state]);
    assert.throws(() => checkStateDirectory(state), /access control list/);

    execFileSync('/bin/chmod', ['-a', 'everyone allow add_file', state]);
    execFileSync('/bin/chmod', ['+a', 'everyone deny delete', state]);
    assert.equal(checkStateDirectory(state), realpathSync(state), 'a deny entry, as macOS puts on home folders, is fine');
  } finally {
    execFileSync('/bin/chmod', ['-N', join(parent, 'state')]);
    rmSync(parent, { recursive: true, force: true });
  }
});

test('reads every shape of access control entry that ls prints, and refuses one it cannot read', () => {
  const self = 'user:owner';
  const header = 'drwx------+ 2 owner  staff  64 Dec  9 14:00 /state';
  const allows = (...entries) => aclAllowsChanges([header, ...entries].join('\n'), self);

  assert.equal(allows(), false, 'no access control list');
  assert.equal(allows(' 0: group:everyone deny delete'), false, 'a deny entry');
  assert.equal(allows(' 0: user:owner allow add_file,delete_child'), false, 'the owner itself');
  assert.equal(allows(' 0: group:everyone allow read,search'), false, 'a read-only allow');
  assert.equal(allows(' 0: group:everyone allow add_file'), true);
  assert.equal(allows(' 1: group:everyone inherited allow add_file'), true, 'an inherited allow');
  assert.equal(allows(' 0: user:second user allow delete'), true, 'a principal with a space');
  assert.equal(allows(' 0: user:second user inherited allow file_inherit,add_subdirectory'), true);
  assert.equal(allows(' 0: something ls never printed'), true, 'an entry it cannot read');
});

test('refuses a state directory with an inherited access control entry that lets another account add to it', { skip: process.platform !== 'darwin' }, () => {
  const parent = temporaryDirectory();
  try {
    const state = join(parent, 'state');
    mkdirSync(state, { mode: 0o700 });
    execFileSync('/bin/chmod', ['+ai', 'everyone allow add_file', state]);
    assert.throws(() => checkStateDirectory(state), /access control list/);
  } finally {
    execFileSync('/bin/chmod', ['-N', join(parent, 'state')]);
    rmSync(parent, { recursive: true, force: true });
  }
});

test('says to start a fresh state directory rather than chmod the exposed one', { skip: !posix }, () => {
  const parent = temporaryDirectory();
  try {
    const state = join(parent, 'state');
    mkdirSync(state);
    chmodSync(state, 0o775);
    assert.throws(() => checkStateDirectory(state), (error) => /Move it aside/.test(error.message) && !/chmod/.test(error.message));
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('refuses a state directory that its group can write to', { skip: !posix }, () => {
  const parent = temporaryDirectory();
  try {
    const state = join(parent, 'state');
    mkdirSync(state);
    chmodSync(state, 0o775);
    assert.throws(() => checkStateDirectory(state), /group or others can write/);
    assert.equal(statMode(state) & 0o777, 0o775, 'it is refused, not tightened');
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('refuses a state directory inside a folder that others can write to', { skip: !posix }, () => {
  const parent = temporaryDirectory();
  try {
    chmodSync(parent, 0o777);
    const state = join(parent, 'state');
    mkdirSync(state, { mode: 0o700 });
    chmodSync(state, 0o700);
    assert.throws(() => checkStateDirectory(state), /can be replaced/);

    chmodSync(parent, 0o1777);
    assert.equal(checkStateDirectory(state), realpathSync(state), 'a sticky folder, like /tmp, is fine');
  } finally {
    chmodSync(parent, 0o700);
    rmSync(parent, { recursive: true, force: true });
  }
});
