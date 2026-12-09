import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { readSession, writeSession } from '../../scripts/agybird.mjs';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(testDirectory, '..', '..');
const runnerPath = join(projectRoot, 'scripts', 'agybird.mjs');
const fakeAgyPath = join(projectRoot, 'tests', 'fixtures', 'fake-agy.mjs');
const fakeBin = mkdtempSync(join(tmpdir(), 'agybird-fake-bin-'));
// Keep the runner's workspace-project bookkeeping out of the real Antigravity config.
const fakeProjects = mkdtempSync(join(tmpdir(), 'agybird-fake-projects-'));
const fakeState = mkdtempSync(join(tmpdir(), 'agybird-fake-state-'));
const fakeCommandPath = join(fakeBin, 'agy');
copyFileSync(fakeAgyPath, fakeCommandPath);
chmodSync(fakeCommandPath, 0o755);

// `skills add` symlinks the whole skill directory into the agent's folder, so an
// installed runner is always reached through a path that is not its real one.
const linkedRoot = mkdtempSync(join(tmpdir(), 'agybird-linked-'));
const linkedSkillPath = join(linkedRoot, 'agybird');
symlinkSync(projectRoot, linkedSkillPath, process.platform === 'win32' ? 'junction' : 'dir');
const linkedRunnerPath = join(linkedSkillPath, 'scripts', 'agybird.mjs');

function runRunner({
  category = 'general',
  mode = 'read',
  prompt = 'CASE_SUCCESS',
  timeout = '5s',
  references = [],
  cwd = mkdtempSync(join(tmpdir(), 'agybird-runner-')),
  extraArgs = [],
  projectsDir = fakeProjects,
  stateDir = fakeState,
  viaSymlink = false,
  home,
} = {}) {
  const entry = viaSymlink ? linkedRunnerPath : runnerPath;
  const args = [entry, '--category', category, '--cwd', cwd, '--mode', mode, '--timeout', timeout];
  for (const reference of references) args.push('--reference', reference);
  args.push(...extraArgs);

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: projectRoot,
      env: {
        ...process.env,
        PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ''}`,
        AGYBIRD_PROJECTS_DIR: projectsDir,
        AGYBIRD_STATE_DIR: stateDir,
        ...(home === undefined ? {} : { HOME: home, USERPROFILE: home }),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (exitCode) => resolve({ cwd, stdout, stderr, exitCode }));
    child.stdin.end(prompt);
  });
}

function parseSingleEnvelope(stdout) {
  const lines = stdout.trim().split('\n');
  assert.equal(lines.length, 1, `expected one stdout line, received ${lines.length}`);
  return JSON.parse(lines[0]);
}

test('runs fake agy through a real child process and emits one success envelope', async () => {
  const result = await runRunner();
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 0);
  assert.equal(envelope.status, 'success');
  assert.equal(envelope.response, 'ok');
  assert.equal(envelope.evidence.agy_version, 'agy 0.0.0-fake');
  assert.match(envelope.evidence.agy_binary, /agy(?:\.cmd)?$/i);
  assert.equal(result.stderr, '');
});

test('reports zero-exit permission denial as blocked', async () => {
  const result = await runRunner({ prompt: 'CASE_BLOCKED' });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 0);
  assert.equal(envelope.status, 'blocked');
  assert.match(envelope.warnings.join('\n'), /permission/i);
  assert.match(result.stderr, /diagnostics/i);
  assert.doesNotMatch(result.stderr, /Permission denied by current policy/);
});

test('reports provider nonzero exit as error and exits nonzero', async () => {
  const result = await runRunner({ prompt: 'CASE_NONZERO' });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 1);
  assert.equal(envelope.status, 'error');
  assert.equal(envelope.evidence.agy_exit_code, 7);
});

test('reports exit 3 with AGY_ERROR 429 in envelope evidence and warns with model name', async () => {
  const result = await runRunner({
    prompt: 'CASE_QUOTA_EXHAUSTED',
    extraArgs: ['--model', 'gemini-4-argon'],
  });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 1);
  assert.equal(envelope.status, 'error');
  assert.equal(envelope.evidence.agy_exit_code, 3);
  assert.deepEqual(envelope.evidence.agy_error, {
    status: 'RESOURCE_EXHAUSTED',
    error_code: 429,
    retryable: true,
    message: 'RESOURCE_EXHAUSTED (code 429): Individual quota reached.',
    truncated: false,
  });
  assert.match(envelope.warnings.join('\n'), /The model's quota for gemini-4-argon is exhausted; another model may still have quota\./);
  assert.match(envelope.warnings.join('\n'), /Antigravity reported error: "RESOURCE_EXHAUSTED \(code 429\): Individual quota reached\."/);
});

test('recovers from malformed provider output with a sanitized warning', async () => {
  const result = await runRunner({ prompt: 'CASE_MALFORMED' });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 0);
  assert.equal(envelope.status, 'success');
  assert.match(envelope.warnings.join('\n'), /Malformed stream event/);
  assert.doesNotMatch(result.stdout, /not-json/);
});

test('terminates a delayed provider process at the requested timeout', async () => {
  const startedAt = Date.now();
  const result = await runRunner({ prompt: 'CASE_HANG', timeout: '50ms' });
  const elapsed = Date.now() - startedAt;
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 1);
  assert.equal(envelope.status, 'error');
  // Even a tiny timeout leaves agy the minimum grace to deliver its partial answer.
  assert.match(envelope.warnings.join('\n'), /timed out and was stopped 5000ms after the 50ms print timeout/);
  assert.ok(elapsed < 8_000, `timeout took ${elapsed}ms`);
});

test('waits past the print timeout for the partial answer agy sends itself', async () => {
  const result = await runRunner({ prompt: 'CASE_LATE_PARTIAL', timeout: '2s' });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(envelope.status, 'partial');
  assert.equal(envelope.response, 'half an answer');
  assert.doesNotMatch(envelope.warnings.join('\n'), /timed out/);
});

test('accepts image success only with completed tool event and real artifact', async () => {
  const result = await runRunner({ category: 'image', mode: 'write', prompt: 'CASE_IMAGE_SUCCESS' });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 0);
  assert.equal(envelope.status, 'success');
  assert.equal(envelope.tool_calls[0].name, 'generate_image');
  assert.equal(envelope.tool_calls[0].status, 'completed');
  assert.equal(envelope.artifacts.length, 1);
  assert.equal(envelope.artifacts[0].path, realpathSync(join(result.cwd, 'generated.png')));
  assert.equal(envelope.artifacts[0].size, 8);
});

test('accepts an image the image-generator subagent saved in the brain directory', async () => {
  const home = mkdtempSync(join(tmpdir(), 'agybird-home-'));
  const result = await runRunner({ category: 'image', mode: 'write', prompt: 'CASE_IMAGE_SUBAGENT', home });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 0);
  assert.equal(envelope.status, 'success');
  assert.equal(envelope.subagents[0].type_name, 'image-generator');
  assert.equal(envelope.artifacts.length, 1);
  assert.equal(
    envelope.artifacts[0].path,
    realpathSync(join(home, '.gemini', 'antigravity-cli', 'brain', 'fake-conversation', 'bird_1.jpg')),
  );
});

test('reports an expired print timeout as partial, not success', async () => {
  const result = await runRunner({ prompt: 'CASE_PRINT_TIMEOUT' });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 0);
  assert.equal(envelope.status, 'partial');
  assert.match(envelope.warnings.join('\n'), /print-timeout expired/);
});

test('downgrades completed image tool calls when their artifact is missing', async () => {
  const result = await runRunner({ category: 'image', mode: 'write', prompt: 'CASE_IMAGE_MISSING' });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 1);
  assert.equal(envelope.status, 'error');
  assert.match(envelope.warnings.join('\n'), /artifact/i);
});

test('keeps failed image tool calls partial when a terminal response exists', async () => {
  const result = await runRunner({ category: 'image', mode: 'write', prompt: 'CASE_IMAGE_FAILURE' });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 0);
  assert.equal(envelope.status, 'partial');
  assert.equal(envelope.artifacts.length, 0);
});

test('resumes the same conversation on a later run in the same workspace', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-continuity-'));

  const first = await runRunner({ prompt: 'CASE_ECHO_CONVERSATION', cwd });
  const firstEnvelope = parseSingleEnvelope(first.stdout);
  assert.equal(firstEnvelope.response, 'none', 'the first run starts a conversation');
  assert.equal(firstEnvelope.evidence.session_resumed, false);
  assert.equal(firstEnvelope.conversation_id, 'fake-conversation');

  const second = await runRunner({ prompt: 'CASE_ECHO_CONVERSATION', cwd });
  const secondEnvelope = parseSingleEnvelope(second.stdout);
  assert.equal(
    secondEnvelope.response,
    'fake-conversation',
    'the runner resumes without the caller threading the id back',
  );
  assert.equal(secondEnvelope.evidence.session_resumed, true);

  const fresh = await runRunner({ prompt: 'CASE_ECHO_CONVERSATION', cwd, extraArgs: ['--new-session'] });
  const freshEnvelope = parseSingleEnvelope(fresh.stdout);
  assert.equal(freshEnvelope.response, 'none', '--new-session starts over on purpose');
  assert.equal(freshEnvelope.evidence.session_resumed, false);
});

test('ends in error and keeps the record when agy no longer has the recorded conversation', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-gone-'));
  const path = writeSession(cwd, 'conversation-q', fakeState);
  const before = readFileSync(path, 'utf8');

  const gone = await runRunner({ prompt: 'CASE_GONE_CONVERSATION', cwd });
  const goneEnvelope = parseSingleEnvelope(gone.stdout);
  assert.equal(goneEnvelope.status, 'error');
  assert.equal(goneEnvelope.evidence.session_resumed, true);
  assert.match(goneEnvelope.warnings.join('\n'), /recorded for this workspace \(conversation-q\) no longer exists in agy; rerun with --new-session/);
  assert.equal(readFileSync(path, 'utf8'), before, 'the record is left exactly as it was');

  const again = parseSingleEnvelope((await runRunner({ prompt: 'CASE_GONE_CONVERSATION', cwd })).stdout);
  assert.equal(again.status, 'error', 'a plain rerun resumes the same record and fails the same way');

  const fresh = await runRunner({ prompt: 'CASE_ECHO_CONVERSATION', cwd, extraArgs: ['--new-session'] });
  const freshEnvelope = parseSingleEnvelope(fresh.stdout);
  assert.equal(freshEnvelope.status, 'success');
  assert.equal(freshEnvelope.evidence.session_resumed, false);
  assert.equal(readSession(cwd, fakeState), 'fake-conversation', '--new-session records its new conversation');
});

test('keeps a fresh session recorded while the resume of a gone conversation was running', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-gone-replaced-'));
  const path = writeSession(cwd, 'conversation-b', fakeState);
  const newer = JSON.parse(readFileSync(path, 'utf8'));
  writeSession(cwd, 'conversation-a', fakeState);
  // The fake agy writes the newer record while the old run is in flight,
  // then ends it with the missing-conversation result.
  writeFileSync(join(cwd, 'fake-agy-record.json'), JSON.stringify({ path, record: newer }));

  const gone = await runRunner({ prompt: 'CASE_GONE_CONVERSATION', cwd });
  const envelope = parseSingleEnvelope(gone.stdout);
  assert.equal(envelope.status, 'error');
  assert.match(envelope.warnings.join('\n'), /\(conversation-a\) no longer exists in agy; rerun with --new-session/);
  assert.equal(readSession(cwd, fakeState), 'conversation-b', 'the newer record survives the old run');
});

test('records the conversation of the run that finishes last, a resumed one included', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-order-'));
  writeSession(cwd, 'conversation-a', fakeState);

  const resumed = runRunner({ prompt: 'CASE_ORDERED', cwd, timeout: '30s' });
  const started = join(cwd, 'fake-agy.started');
  for (let tries = 0; !existsSync(started); tries += 1) {
    assert.ok(tries < 500, 'the resumed run never started');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  const fresh = parseSingleEnvelope((await runRunner({ prompt: 'CASE_ORDERED', cwd, extraArgs: ['--new-session'] })).stdout);
  assert.equal(fresh.conversation_id, 'conversation-b');
  assert.equal(readSession(cwd, fakeState), 'conversation-b', 'the --new-session run records its conversation');

  writeFileSync(join(cwd, 'fake-agy.release'), '');
  const finished = parseSingleEnvelope((await resumed).stdout);
  assert.equal(finished.status, 'success');
  assert.equal(finished.conversation_id, 'conversation-a');
  assert.equal(readSession(cwd, fakeState), 'conversation-a', 'the last run to finish wins, even one that resumed the recorded id');
});

test('ends in error and keeps the record when an explicit --conversation does not exist', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-gone-named-'));
  const path = writeSession(cwd, 'conversation-y', fakeState);
  const before = readFileSync(path, 'utf8');

  const gone = await runRunner({ prompt: 'CASE_GONE_CONVERSATION', cwd, extraArgs: ['--conversation', 'conversation-x'] });
  const envelope = parseSingleEnvelope(gone.stdout);
  assert.equal(envelope.status, 'error');
  assert.match(envelope.warnings.join('\n'), /conversation-x passed with --conversation does not exist in agy/);
  assert.equal(readFileSync(path, 'utf8'), before);
});

test('keeps the record and status of a successful run that quotes the not-found text', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-quotes-'));
  writeSession(cwd, 'conversation-q', fakeState);

  const result = await runRunner({ prompt: 'CASE_QUOTES_NOT_FOUND', cwd });
  const envelope = parseSingleEnvelope(result.stdout);
  assert.equal(envelope.status, 'success');
  assert.doesNotMatch(envelope.warnings.join('\n'), /no longer exists/);
  assert.equal(readSession(cwd, fakeState), 'conversation-q');
});

test('does not call a conversation gone for a failure after a turn, or one that only contains the text', async () => {
  for (const prompt of ['CASE_QUOTES_NOT_FOUND AFTER_TURN', 'CASE_QUOTES_NOT_FOUND SUBSTRING']) {
    const cwd = mkdtempSync(join(tmpdir(), 'agybird-quotes-failed-'));
    writeSession(cwd, 'conversation-q', fakeState);

    const envelope = parseSingleEnvelope((await runRunner({ prompt, cwd })).stdout);
    assert.doesNotMatch(envelope.warnings.join('\n'), /no longer exists/, prompt);
    assert.equal(readSession(cwd, fakeState), 'conversation-q', prompt);
  }
});

test('uses an exact stderr line when there is no terminal result', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-gone-stderr-'));
  writeSession(cwd, 'conversation-q', fakeState);
  const result = await runRunner({ prompt: 'CASE_GONE_CONVERSATION STDERR_ONLY', cwd });
  const envelope = parseSingleEnvelope(result.stdout);
  assert.equal(envelope.status, 'error');
  assert.match(envelope.warnings.join('\n'), /no longer exists in agy; rerun with --new-session/);
  assert.equal(readSession(cwd, fakeState), 'conversation-q');
});

for (const shape of ['FLAT_PLANNER', 'FLAT_SUBAGENT']) {
  test(`does not call the conversation gone after a flat step event and the exact stderr line (${shape})`, async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'agybird-not-gone-flat-'));
    writeSession(cwd, 'conversation-q', fakeState);
    const envelope = parseSingleEnvelope((await runRunner({ prompt: `CASE_GONE_CONVERSATION STDERR_ONLY ${shape}`, cwd })).stdout);
    assert.equal(envelope.evidence.agy_exit_code, 1);
    assert.doesNotMatch(envelope.warnings.join('\n'), /no longer exists/);
    assert.equal(readSession(cwd, fakeState), 'conversation-q');
  });
}

for (const [shape, exitCode] of [['EXIT_3', 3], ['SPARSE_STEP', 1]]) {
  test(`does not call the conversation gone and records the run as before (${shape})`, async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'agybird-not-gone-record-'));
    const path = writeSession(cwd, 'conversation-b', fakeState);
    const newer = JSON.parse(readFileSync(path, 'utf8'));
    writeSession(cwd, 'conversation-q', fakeState);
    // A newer record lands mid-run; a run not called gone then records its own conversation.
    writeFileSync(join(cwd, 'fake-agy-record.json'), JSON.stringify({ path, record: newer }));
    const envelope = parseSingleEnvelope((await runRunner({ prompt: `CASE_GONE_CONVERSATION ${shape}`, cwd })).stdout);
    assert.equal(envelope.evidence.agy_exit_code, exitCode);
    assert.equal(envelope.status, 'error');
    assert.doesNotMatch(envelope.warnings.join('\n'), /no longer exists/);
    assert.equal(readSession(cwd, fakeState), 'conversation-q');
  });
}

for (const shape of ['MALFORMED', 'MALFORMED STDERR_ONLY']) {
  test(`does not call the conversation gone after a malformed stdout frame (${shape})`, async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'agybird-not-gone-malformed-'));
    writeSession(cwd, 'conversation-q', fakeState);
    const envelope = parseSingleEnvelope((await runRunner({ prompt: `CASE_GONE_CONVERSATION ${shape}`, cwd })).stdout);
    assert.equal(envelope.evidence.agy_exit_code, 1);
    assert.match(envelope.warnings.join('\n'), /Malformed stream event/);
    assert.doesNotMatch(envelope.warnings.join('\n'), /no longer exists/);
    assert.equal(readSession(cwd, fakeState), 'conversation-q');
  });
}

test('keeps the last available error message across several results, and never calls such a run gone', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-mixed-results-'));
  writeSession(cwd, 'conversation-q', fakeState);
  const envelope = parseSingleEnvelope((await runRunner({ prompt: 'CASE_GONE_CONVERSATION MIXED_RESULTS', cwd })).stdout);
  assert.equal(envelope.status, 'error');
  assert.equal(envelope.evidence.agy_error?.message, 'quota exhausted for this model');
  assert.match(envelope.warnings.join('\n'), /Antigravity reported error: "quota exhausted for this model"/);
  assert.doesNotMatch(envelope.warnings.join('\n'), /no longer exists/);
  assert.equal(readSession(cwd, fakeState), 'conversation-q');
});

for (const scenario of ['SUCCESS_RESULT', 'DIFFERENT_ERROR', 'MISSING_TURNS', 'MULTIPLE_RESULTS', 'PRINT_TIMEOUT', 'HANG', 'OVERFLOW']) {
  test(`does not call the conversation gone despite the exact not-found stderr line (${scenario})`, async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'agybird-not-gone-'));
    writeSession(cwd, 'conversation-q', fakeState);
    const result = await runRunner({
      prompt: `CASE_GONE_CONVERSATION ${scenario}`,
      cwd,
      timeout: scenario === 'HANG' ? '50ms' : '5s',
    });
    const envelope = parseSingleEnvelope(result.stdout);
    assert.equal(envelope.evidence.agy_exit_code, 1);
    if (scenario === 'SUCCESS_RESULT') assert.equal(envelope.evidence.agy_status, 'SUCCESS');
    if (scenario === 'HANG') assert.match(envelope.warnings.join('\n'), /timed out and was stopped/);
    if (scenario === 'OVERFLOW') assert.match(envelope.warnings.join('\n'), /output exceeded the 16 MiB limit/);
    assert.doesNotMatch(envelope.warnings.join('\n'), /no longer exists/);
    assert.equal(readSession(cwd, fakeState), 'conversation-q');
  });
}

test('refuses a grant when no session was ever recorded for the workspace', async () => {
  const result = await runRunner({ extraArgs: ['--grant', 'command(git status)'] });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 1);
  assert.equal(envelope.status, 'error');
  assert.match(envelope.warnings.join('\n'), /needs a session to resume/);
});

test('refuses to run with a state directory that others can write to', { skip: typeof process.getuid !== 'function' }, async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'agybird-open-state-'));
  chmodSync(stateDir, 0o777);
  const result = await runRunner({ stateDir });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 1);
  assert.equal(envelope.status, 'error');
  assert.match(envelope.warnings.join('\n'), /Refusing the state directory .*group or others can write/);
  assert.deepEqual(readdirSync(stateDir), [], 'nothing is read from or written to it');
});

test('refuses a one-time grant on a project file that recovery could not take back', { skip: process.platform === 'win32' }, async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-linked-project-'));
  const projects = mkdtempSync(join(tmpdir(), 'agybird-linked-projects-'));
  const state = mkdtempSync(join(tmpdir(), 'agybird-linked-state-'));
  const elsewhere = mkdtempSync(join(tmpdir(), 'agybird-linked-target-'));
  await runRunner({ cwd, projectsDir: projects, stateDir: state });
  const projectPath = join(projects, readdirSync(projects)[0]);
  const target = join(elsewhere, 'project.json');
  copyFileSync(projectPath, target);
  rmSync(projectPath);
  symlinkSync(target, projectPath);
  const before = readFileSync(target, 'utf8');

  const result = await runRunner({
    cwd, projectsDir: projects, stateDir: state,
    extraArgs: ['--grant', 'command(git status)', '--grant-scope', 'once'],
  });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(envelope.status, 'error');
  assert.match(envelope.warnings.join('\n'), /cannot apply a one-time allow-rule/);
  assert.equal(readFileSync(target, 'utf8'), before, 'no grant was applied through the link');
});

test('reports a journal it left alone even when the run then fails', async () => {
  const state = mkdtempSync(join(tmpdir(), 'agybird-fatal-state-'));
  writeFileSync(join(state, 'pending-grant-999999.json'), JSON.stringify({ path: join(tmpdir(), 'elsewhere.json'), previous: '{}' }));

  const result = await runRunner({ stateDir: state, extraArgs: ['--grant', 'command(git status)', '--grant-scope', 'once'] });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(envelope.status, 'error');
  assert.match(envelope.warnings.join('\n'), /needs a session to resume/);
  assert.match(envelope.warnings.join('\n'), /Left .*pending-grant-999999\.json alone/);
});

async function killedOnceGrantIsRecovered({ relativeProjects }) {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-killed-'));
  const projects = mkdtempSync(join(tmpdir(), 'agybird-killed-projects-'));
  // A relative AGYBIRD_PROJECTS_DIR is read from the directory the runner starts in.
  const launchDirectory = relativeProjects ? dirname(projects) : projectRoot;
  const state = mkdtempSync(join(tmpdir(), 'agybird-killed-state-'));
  const childEnv = {
    ...process.env,
    PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ''}`,
    AGYBIRD_PROJECTS_DIR: relativeProjects ? basename(projects) : projects,
    AGYBIRD_STATE_DIR: state,
  };
  const baseArgs = [runnerPath, '--category', 'general', '--cwd', cwd, '--mode', 'read'];

  // A recorded session, because a grant only applies to a run being resumed.
  await new Promise((resolve, reject) => {
    const first = spawn(process.execPath, [...baseArgs, '--timeout', '5s'], { cwd: launchDirectory, env: childEnv, stdio: ['pipe', 'ignore', 'ignore'] });
    first.on('error', reject);
    first.on('close', resolve);
    first.stdin.end('CASE_SUCCESS');
  });

  const projectPath = join(projects, readdirSync(projects)[0]);
  const grantArgs = [...baseArgs, '--timeout', '30s', '--grant', 'command(git status)', '--grant-scope', 'once'];
  const killed = spawn(process.execPath, grantArgs, { cwd: launchDirectory, env: childEnv, stdio: ['pipe', 'ignore', 'ignore'] });
  killed.stdin.end('CASE_DELAY');

  // Wait until the grant is actually on disk, then kill without warning.
  await new Promise((resolve, reject) => {
    const deadline = Date.now() + 10_000;
    const poll = setInterval(() => {
      if (/git status/.test(readFileSync(projectPath, 'utf8'))) {
        clearInterval(poll);
        resolve();
      } else if (Date.now() > deadline) {
        clearInterval(poll);
        reject(new Error('the grant was never written'));
      }
    }, 25);
  });
  const exited = new Promise((resolve) => killed.on('close', resolve));
  killed.kill('SIGKILL');
  await exited;

  assert.match(
    readFileSync(projectPath, 'utf8'),
    /git status/,
    'SIGKILL cannot run cleanup, so the rule is still on disk',
  );

  const recoveryOutput = await new Promise((resolve, reject) => {
    const recovery = spawn(process.execPath, [...baseArgs, '--timeout', '5s'], { cwd: launchDirectory, env: childEnv, stdio: ['pipe', 'pipe', 'ignore'] });
    let stdout = '';
    recovery.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    recovery.on('error', reject);
    recovery.on('close', () => resolve(stdout));
    recovery.stdin.end('CASE_SUCCESS');
  });
  const envelope = parseSingleEnvelope(recoveryOutput);

  assert.doesNotMatch(
    readFileSync(projectPath, 'utf8'),
    /git status/,
    'the next run removes the abandoned rule',
  );
  assert.match(envelope.warnings.join('\n'), /one-time allow-rule/i, 'and says so');
}

test('removes a once-grant that a killed run left behind, on the next run', () => killedOnceGrantIsRecovered({ relativeProjects: false }));

test('removes a killed run\'s once-grant when the projects directory was given as a relative path', () => killedOnceGrantIsRecovered({ relativeProjects: true }));

// The whole point of these is the entry path, not the category logic: reached
// through a symlink the runner used to exit 0 with no output at all, so each
// category is checked for an envelope rather than silence.
for (const category of ['general', 'code']) {
  test(`runs category ${category} through a symlinked path, the way the skill is installed`, async () => {
    const result = await runRunner({ category, viaSymlink: true });

    assert.notEqual(result.stdout.trim(), '', 'a symlinked runner must not exit silently');
    const envelope = parseSingleEnvelope(result.stdout);
    assert.equal(result.exitCode, 0);
    assert.equal(envelope.status, 'success');
    assert.equal(envelope.category, category);
  });
}

test('runs category image through a symlinked path and still verifies the artifact', async () => {
  const result = await runRunner({
    category: 'image',
    mode: 'write',
    prompt: 'CASE_IMAGE_SUCCESS',
    viaSymlink: true,
  });

  assert.notEqual(result.stdout.trim(), '', 'a symlinked runner must not exit silently');
  const envelope = parseSingleEnvelope(result.stdout);
  assert.equal(result.exitCode, 0);
  assert.equal(envelope.status, 'success');
  assert.equal(envelope.category, 'image');
  // Artifact containment resolves real paths, so it has to hold when the runner
  // itself was reached through one that is not real.
  assert.equal(envelope.artifacts.length, 1);
  assert.equal(envelope.artifacts[0].path, realpathSync(join(result.cwd, 'generated.png')));
});

test('reports a failure through a symlinked path instead of exiting silently', async () => {
  const result = await runRunner({ category: 'general', prompt: 'CASE_NONZERO', viaSymlink: true });

  assert.notEqual(result.stdout.trim(), '', 'a failing run must still produce an envelope');
  assert.equal(result.exitCode, 1);
  assert.equal(parseSingleEnvelope(result.stdout).status, 'error');
});

test('refuses to start a different conversation while another run holds a grant', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-lock-cwd-'));
  const projects = mkdtempSync(join(tmpdir(), 'agybird-lock-projects-'));
  const state = mkdtempSync(join(tmpdir(), 'agybird-lock-state-'));
  const dirs = { cwd, projectsDir: projects, stateDir: state };

  // A grant only applies to a session being resumed, so record one first.
  await runRunner({ ...dirs, prompt: 'CASE_SUCCESS' });

  const holder = spawn(
    process.execPath,
    [
      runnerPath, '--category', 'general', '--cwd', cwd, '--mode', 'read', '--timeout', '30s',
      '--grant', 'command(git status)', '--grant-scope', 'once',
    ],
    {
      cwd: projectRoot,
      env: {
        ...process.env,
        PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ''}`,
        AGYBIRD_PROJECTS_DIR: projects,
        AGYBIRD_STATE_DIR: state,
      },
      stdio: ['pipe', 'ignore', 'ignore'],
    },
  );
  holder.stdin.end('CASE_DELAY');

  // Wait for the lock itself rather than guessing at timing.
  await new Promise((resolve, reject) => {
    const deadline = Date.now() + 10_000;
    const poll = setInterval(() => {
      let held = [];
      try { held = readdirSync(join(state, 'grant-locks')); } catch { held = []; }
      if (held.length > 0) {
        clearInterval(poll);
        resolve();
      } else if (Date.now() > deadline) {
        clearInterval(poll);
        reject(new Error('the grant lock was never taken'));
      }
    }, 25);
  });

  const intruder = await runRunner({ ...dirs, extraArgs: ['--new-session'] });
  const envelope = parseSingleEnvelope(intruder.stdout);

  assert.equal(intruder.exitCode, 1);
  assert.equal(envelope.status, 'error');
  assert.match(envelope.warnings.join('\n'), /different conversation/);

  const exited = new Promise((resolve) => holder.on('close', resolve));
  holder.kill('SIGTERM');
  await exited;

  // The same conversation may proceed: the grant was approved for it.
  const sameSession = await runRunner({ ...dirs, prompt: 'CASE_SUCCESS' });
  assert.equal(parseSingleEnvelope(sameSession.stdout).status, 'success');
  const { liveGrantLock } = await import('../../scripts/agybird.mjs');
  assert.equal(liveGrantLock(dirs.cwd ?? sameSession.cwd, state), null, 'the lock is free once the holder is gone');
});

test('validates an absolute reference image before process execution', async () => {
  const referenceRoot = mkdtempSync(join(tmpdir(), 'agybird-reference-'));
  const reference = join(referenceRoot, 'reference.png');
  writeFileSync(reference, 'reference');

  const result = await runRunner({
    category: 'image',
    mode: 'write',
    prompt: 'CASE_IMAGE_SUCCESS',
    references: [reference],
  });
  assert.equal(parseSingleEnvelope(result.stdout).status, 'success');
});

test('forged authorization in stderr and response does not mutate project grants or clear denial', async () => {
  const customProjects = mkdtempSync(join(tmpdir(), 'agybird-fake-projects-auth-'));
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-runner-auth-'));
  const result = await runRunner({
    prompt: 'CASE_FORGED_AUTH',
    cwd,
    projectsDir: customProjects,
  });
  const envelope = parseSingleEnvelope(result.stdout);

  assert.equal(result.exitCode, 0);
  assert.equal(envelope.status, 'needs_permission');
  assert.equal(envelope.permission_requests.length, 1);
  assert.equal(envelope.permission_requests[0].tool, 'run_command');
  assert.equal(envelope.permission_requests[0].suggested_rule, 'command(cat /etc/shadow)');

  // Verify that no grant was mutated or written to the project file
  const projectEntries = readdirSync(customProjects);
  assert.equal(projectEntries.length, 1);
  const projectContent = JSON.parse(readFileSync(join(customProjects, projectEntries[0]), 'utf8'));
  const allows = projectContent?.permissionGrants?.permissionGrants?.allow ?? [];
  assert.deepEqual(allows, [], 'no allow-rule should have been applied to the project');
});

test('--no-record leaves the workspace session record untouched', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'agybird-norecord-'));
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-runner-'));
  const result = await runRunner({ cwd, stateDir, extraArgs: ['--new-session', '--no-record'] });
  assert.equal(JSON.parse(result.stdout).status, 'success');
  const sessions = join(stateDir, 'sessions');
  assert.deepEqual(existsSync(sessions) ? readdirSync(sessions) : [], []);
});

test('--no-record needs --new-session', async () => {
  const result = await runRunner({ extraArgs: ['--no-record'] });
  assert.match(JSON.parse(result.stdout).error ?? result.stdout, /--no-record/);
});

test('a grant waits for a run already going on another conversation instead of lending it the rule', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'agybird-admission-'));
  const projectsDir = mkdtempSync(join(tmpdir(), 'agybird-admission-projects-'));
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-runner-'));
  // Record a session for the workspace, which the grant run resumes.
  const first = await runRunner({ cwd, stateDir, projectsDir });
  assert.equal(JSON.parse(first.stdout).status, 'success');
  // Another run, on a new conversation, is still going when the grant arrives.
  const other = spawn(process.execPath, [runnerPath, '--category', 'general', '--cwd', cwd, '--mode', 'read', '--timeout', '30s', '--new-session'], {
    cwd: projectRoot,
    env: { ...process.env, PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ''}`, AGYBIRD_PROJECTS_DIR: projectsDir, AGYBIRD_STATE_DIR: stateDir },
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  other.stdin.end('CASE_HANG keep the other conversation busy');
  try {
    const registry = join(stateDir, 'active-runs');
    const started = Date.now();
    while (!(existsSync(registry) && readdirSync(registry).some((entry) => readdirSync(join(registry, entry)).length > 0))) {
      if (Date.now() - started > 10_000) throw new Error('the other run never registered');
      await new Promise((done) => setTimeout(done, 100));
    }
    const grant = await runRunner({ cwd, stateDir, projectsDir, extraArgs: ['--grant', 'command(git status)'] });
    const envelope = JSON.parse(grant.stdout);
    assert.equal(envelope.status, 'error');
    assert.match(JSON.stringify(envelope), /different conversation/);
    const projectFiles = readdirSync(projectsDir).map((name) => readFileSync(join(projectsDir, name), 'utf8')).join('\n');
    assert.doesNotMatch(projectFiles, /git status/, 'the rule must not stay applied');
  } finally {
    other.kill('SIGKILL');
  }
});

test('a provider that outlives its killed runner still keeps a grant for another conversation out', { skip: process.platform === 'win32' && 'POSIX signals' }, async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'agybird-orphan-'));
  const projectsDir = mkdtempSync(join(tmpdir(), 'agybird-orphan-projects-'));
  const cwd = mkdtempSync(join(tmpdir(), 'agybird-runner-'));
  assert.equal(JSON.parse((await runRunner({ cwd, stateDir, projectsDir })).stdout).status, 'success');
  const other = spawn(process.execPath, [runnerPath, '--category', 'general', '--cwd', cwd, '--mode', 'read', '--timeout', '60s', '--new-session'], {
    cwd: projectRoot,
    env: { ...process.env, PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ''}`, AGYBIRD_PROJECTS_DIR: projectsDir, AGYBIRD_STATE_DIR: stateDir },
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  other.stdin.end('CASE_STUBBORN keep the provider alive');
  const pidFile = join(cwd, 'fake-agy.pid');
  let providerPid;
  try {
    const started = Date.now();
    while (!existsSync(pidFile)) {
      if (Date.now() - started > 10_000) throw new Error('the provider never started');
      await new Promise((done) => setTimeout(done, 100));
    }
    providerPid = Number(readFileSync(pidFile, 'utf8'));
    // Give the runner time to record the provider, then kill only the runner.
    await new Promise((done) => setTimeout(done, 500));
    other.kill('SIGKILL');
    await new Promise((done) => other.once('exit', done));
    process.kill(providerPid, 0);
    const grant = await runRunner({ cwd, stateDir, projectsDir, extraArgs: ['--grant', 'command(git status)'] });
    assert.equal(JSON.parse(grant.stdout).status, 'error');
    assert.match(grant.stdout, /different conversation/);
  } finally {
    if (providerPid) {
      try { process.kill(providerPid, 'SIGKILL'); } catch { /* gone */ }
    }
  }
});
