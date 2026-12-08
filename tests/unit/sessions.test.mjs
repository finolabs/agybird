import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';

import {
  forgetSession,
  parseArgs,
  readSession,
  resolveSession,
  sessionRecord,
  validateRequest,
  withSessionLock,
  writeSession,
} from '../../scripts/agybird.mjs';

function temporaryDirectory() {
  return mkdtempSync(join(tmpdir(), 'agybird-sessions-'));
}

test('records a conversation per workspace and reads it back', () => {
  const directory = temporaryDirectory();
  const workspace = temporaryDirectory();
  const other = temporaryDirectory();
  try {
    assert.equal(readSession(workspace, directory), null, 'an unknown workspace has no session');

    writeSession(workspace, 'conv-1', directory);
    assert.equal(readSession(workspace, directory), 'conv-1');
    assert.equal(readSession(other, directory), null, 'sessions do not leak across workspaces');

    writeSession(other, 'conv-2', directory);
    writeSession(workspace, 'conv-3', directory);
    assert.equal(readSession(workspace, directory), 'conv-3', 'the newest id replaces the old one');
    assert.equal(readSession(other, directory), 'conv-2', 'unrelated workspaces survive the write');

    assert.equal(readdirSync(join(directory, 'sessions')).length, 2, 'one file per workspace, never a shared map');
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});

test('resumes the recorded session by default so continuity is not left to the caller', () => {
  const directory = temporaryDirectory();
  const workspace = temporaryDirectory();
  try {
    const options = validateRequest(parseArgs(['--category', 'code', '--cwd', workspace]));
    assert.equal(resolveSession(options, directory), null, 'nothing to resume on the first run');

    writeSession(workspace, 'conv-1', directory);
    assert.equal(resolveSession(options, directory), 'conv-1', 'a later run resumes without being told to');
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('lets an explicit conversation or a new session override the record', () => {
  const directory = temporaryDirectory();
  const workspace = temporaryDirectory();
  try {
    writeSession(workspace, 'conv-stored', directory);

    const explicit = validateRequest(parseArgs([
      '--category', 'code', '--cwd', workspace, '--conversation', 'conv-explicit',
    ]));
    assert.equal(resolveSession(explicit, directory), 'conv-explicit');

    const fresh = validateRequest(parseArgs(['--category', 'code', '--cwd', workspace, '--new-session']));
    assert.equal(resolveSession(fresh, directory), null);
    assert.equal(readSession(workspace, directory), 'conv-stored', 'asking for a new session does not erase the record');
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('rejects flag combinations that contradict session continuity', () => {
  const base = ['--category', 'code', '--cwd', process.cwd()];
  assert.throws(
    () => validateRequest(parseArgs([...base, '--new-session', '--conversation', 'conv-1'])),
    /--new-session cannot be combined with --conversation/,
  );
  assert.throws(
    () => validateRequest(parseArgs([...base, '--new-session', '--grant', 'command(git status)'])),
    /--grant cannot be combined with --new-session/,
  );
});

test('accepts a grant without a hand-threaded conversation id', () => {
  const options = validateRequest(parseArgs([
    '--category', 'code', '--cwd', process.cwd(), '--grant', 'command(git status)',
  ]));
  assert.deepEqual(options.grants, ['command(git status)']);
  assert.equal(options.conversation, undefined);
});

test('treats an unreadable record as no session rather than failing the run', () => {
  const directory = temporaryDirectory();
  const workspace = temporaryDirectory();
  const other = temporaryDirectory();
  try {
    const path = writeSession(workspace, 'conv-1', directory);
    writeSession(other, 'conv-other', directory);
    writeFileSync(path, '{not json');

    assert.equal(readSession(workspace, directory), null);
    assert.equal(
      readSession(other, directory),
      'conv-other',
      'one damaged record cannot cost another workspace its session',
    );

    writeSession(workspace, 'conv-2', directory);
    assert.equal(readSession(workspace, directory), 'conv-2', 'the next run simply records its own');
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});

test('ignores a record that belongs to a different workspace', () => {
  const directory = temporaryDirectory();
  const workspace = temporaryDirectory();
  try {
    const path = writeSession(workspace, 'conv-1', directory);
    writeFileSync(path, JSON.stringify({ workspace: 'file:///somewhere/else', conversation: 'conv-theirs' }));

    assert.equal(readSession(workspace, directory), null, 'a digest collision must not hand over another session');
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('treats a symlinked workspace as the same session as its real path', () => {
  const directory = temporaryDirectory();
  const real = temporaryDirectory();
  const link = join(temporaryDirectory(), 'alias');
  try {
    // A directory symlink needs elevated rights on Windows; a junction does not.
    symlinkSync(real, link, process.platform === 'win32' ? 'junction' : 'dir');
    writeSession(real, 'conv-1', directory);
    assert.equal(readSession(link, directory), 'conv-1', 'the spelling of the path must not lose the session');

    writeSession(link, 'conv-2', directory);
    assert.equal(
      readdirSync(join(directory, 'sessions')).length,
      1,
      'one directory holds one record, not one per spelling',
    );
    assert.equal(readSession(real, directory), 'conv-2');
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(real, { recursive: true, force: true });
  }
});

function sessionLockFixture(t) {
  const directory = temporaryDirectory();
  const workspace = temporaryDirectory();
  t.after(() => {
    rmSync(directory, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  });
  const session = sessionRecord(workspace, directory);
  const lockFolder = join(directory, 'session-locks', basename(session.path, '.json'));
  mkdirSync(lockFolder, { recursive: true });
  return { directory, workspace, session, lockFolder };
}

test('supersedes a dead session lock without waiting for it to age or deleting it', (t) => {
  const { directory, workspace, session, lockFolder } = sessionLockFixture(t);
  const child = spawnSync(process.execPath, ['-e', '']);
  assert.equal(child.status, 0);
  const holder = JSON.stringify({ pid: child.pid });
  const dead = join(lockFolder, '0.json');
  writeFileSync(dead, holder);

  assert.equal(writeSession(workspace, 'conv-1', directory), session.path);
  assert.equal(readSession(workspace, directory), 'conv-1');
  assert.equal(readFileSync(dead, 'utf8'), holder);
  assert.equal(JSON.parse(readFileSync(join(lockFolder, '1.json'), 'utf8')).released, true);
});

test('neither writes nor forgets under a live session lock', (t) => {
  const { directory, workspace, lockFolder } = sessionLockFixture(t);
  writeSession(workspace, 'conv-1', directory);
  const lock = join(lockFolder, '1.json');
  const holder = JSON.stringify({ pid: process.pid });
  writeFileSync(lock, holder);

  assert.equal(writeSession(workspace, 'conv-2', directory), null, 'a live holder refuses the write');
  assert.equal(forgetSession(workspace, 'conv-1', directory), false, 'a live holder refuses the delete');
  assert.equal(readSession(workspace, directory), 'conv-1');
  assert.equal(readFileSync(lock, 'utf8'), holder);
});

test('supersedes a session lock whose pid is live but far older than any write', (t) => {
  const { directory, workspace, session, lockFolder } = sessionLockFixture(t);
  writeSession(workspace, 'conv-1', directory);
  const lock = join(lockFolder, '1.json');
  // A dead holder whose pid was reused: the pid answers, the file is old.
  const holder = JSON.stringify({ pid: process.pid });
  writeFileSync(lock, holder);
  const old = new Date(Date.now() - 120_000);
  utimesSync(lock, old, old);

  assert.equal(writeSession(workspace, 'conv-2', directory), session.path);
  assert.equal(readSession(workspace, directory), 'conv-2');
  assert.equal(forgetSession(workspace, 'conv-2', directory), true);
  assert.equal(readFileSync(lock, 'utf8'), holder, 'the old generation is superseded, not rewritten');
});

for (const [label, content] of [['cannot be read', ''], ['names no pid', '{}'], ['names an invalid pid', '{"pid":0}']]) {
  test(`holds a fresh session generation that ${label}, and supersedes it once stale`, (t) => {
    const { directory, workspace, session, lockFolder } = sessionLockFixture(t);
    const lock = join(lockFolder, '0.json');
    writeFileSync(lock, content);

    assert.equal(writeSession(workspace, 'conv-1', directory), null, 'a generation being written is held');
    assert.deepEqual(readdirSync(lockFolder), ['0.json']);

    const stale = new Date(Date.now() - 30_000);
    utimesSync(lock, stale, stale);
    assert.equal(writeSession(workspace, 'conv-1', directory), session.path);
    assert.equal(readSession(workspace, directory), 'conv-1');
    assert.equal(readFileSync(lock, 'utf8'), content, 'the stale generation is superseded, not rewritten');
  });
}

test('a finished write survives a release that fails', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, (t) => {
  const { lockFolder } = sessionLockFixture(t);
  let ran = false;
  let result;
  try {
    result = withSessionLock(lockFolder, () => {
      ran = true;
      // Release can no longer write or remove anything in the folder.
      chmodSync(lockFolder, 0o555);
    });
  } finally {
    chmodSync(lockFolder, 0o755);
  }
  assert.equal(ran, true);
  assert.equal(result, true, 'the release failure does not replace the result');
});

test('a session contender removes the generation it published below the lock', (t) => {
  const { lockFolder } = sessionLockFixture(t);
  writeFileSync(join(lockFolder, '0.json'), JSON.stringify({ pid: 111111 }));
  const DEE = 444444;
  let raced = false;
  let deeLive = true;
  let belowLeft = null;
  const isRunning = (pid) => {
    if (pid === 111111 && !raced) {
      raced = true;
      // Many writes later: a live holder at generation 40, older ones pruned.
      for (let n = 1; n < 40; n += 1) writeFileSync(join(lockFolder, `${n}.json`), JSON.stringify({ released: true }));
      writeFileSync(join(lockFolder, '40.json'), JSON.stringify({ pid: DEE }));
      for (let n = 0; n < 20; n += 1) rmSync(join(lockFolder, `${n}.json`), { force: true });
      return false;
    }
    if (pid === DEE && deeLive) {
      deeLive = false;
      // Checked before a later acquisition prunes old generations anyway.
      belowLeft = readdirSync(lockFolder).includes('1.json');
      return true;
    }
    return false;
  };
  let ran = false;
  assert.equal(withSessionLock(lockFolder, () => { ran = true; }, isRunning), true);
  assert.equal(ran, true);
  assert.equal(belowLeft, false, 'the generation published below the lock is removed at once');
  assert.equal(JSON.parse(readFileSync(join(lockFolder, '41.json'), 'utf8')).released, true);
});

test('a released generation lets the next writer or forgetter in without losing a newer record', (t) => {
  const { directory, workspace, session, lockFolder } = sessionLockFixture(t);
  assert.equal(writeSession(workspace, 'conv-1', directory), session.path);
  assert.equal(JSON.parse(readFileSync(join(lockFolder, '0.json'), 'utf8')).released, true);
  assert.equal(writeSession(workspace, 'conv-2', directory), session.path);
  assert.equal(forgetSession(workspace, 'conv-1', directory), false, 'another id is never forgotten');
  assert.equal(readSession(workspace, directory), 'conv-2');
  assert.equal(forgetSession(workspace, 'conv-2', directory), true);
  assert.equal(readSession(workspace, directory), null);
  assert.deepEqual(readdirSync(lockFolder).sort(), ['0.json', '1.json', '2.json', '3.json']);
});

test('keeps writing to the record pinned at resume when the workspace path then resolves elsewhere', () => {
  const directory = temporaryDirectory();
  const first = temporaryDirectory();
  const second = temporaryDirectory();
  const link = join(temporaryDirectory(), 'alias');
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  try {
    symlinkSync(first, link, type);
    const record = sessionRecord(link, directory);
    rmSync(link, { recursive: true, force: true });
    symlinkSync(second, link, type);
    writeSession(link, 'conv-1', directory, record);
    assert.equal(readSession(first, directory), 'conv-1');
    assert.equal(readSession(second, directory), null);
    assert.equal(forgetSession(link, 'conv-1', directory, record), true);
    const lockRoot = join(directory, 'session-locks');
    const digest = basename(record.path, '.json');
    assert.deepEqual(readdirSync(lockRoot), [digest], 'both mutations use the original workspace lock');
    assert.deepEqual(readdirSync(join(lockRoot, digest)).sort(), ['0.json', '1.json']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(first, { recursive: true, force: true });
    rmSync(second, { recursive: true, force: true });
  }
});

test('leaves no temporary file behind after recording a session', () => {
  const directory = temporaryDirectory();
  const workspace = temporaryDirectory();
  try {
    const path = writeSession(workspace, 'conv-1', directory);
    assert.deepEqual(readdirSync(join(directory, 'sessions')), [basename(path)]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
});
