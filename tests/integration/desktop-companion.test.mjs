import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

import { writeSession } from '../../scripts/agybird.mjs';
import { cancelWaitMs, DESKTOP_STOP_GRACE_MS } from '../../scripts/companion.mjs';
import { companionEnv, runCompanion } from './helpers.mjs';

const FAKE = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fake-desktop-bridge.mjs');
const COMPANION = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'companion.mjs');
const DIALOG = { question: 'Allow list directory contents?', options: ['1 Yes, allow this time', "2 Yes, and always allow 'ls' in this conversation", "3 Yes, and always allow 'ls'", '4 No (tell the agent what to do instead)'] };

function git(cwd, ...args) {
  assert.equal(spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...args], { cwd }).status, 0);
}

// A git workspace that Antigravity knows as project "ws", and a fake app.
function workspace(state = {}) {
  // native: on Windows the temp folder can be an 8.3 short name (RUNNER~1), and
  // the companion compares the long path git reports.
  const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'agybird-dc-ws-')));
  git(cwd, 'init', '-q');
  writeFileSync(join(cwd, 'a.txt'), 'one\n');
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '-m', 'init');
  const env = companionEnv({ AGYBIRD_DESKTOP_BRIDGE: FAKE, AGYBIRD_DESKTOP_POLL_MS: '10' });
  writeFileSync(join(env.AGYBIRD_PROJECTS_DIR, 'p.json'), JSON.stringify({ id: 'p', name: 'ws', projectResources: { resources: [{ gitFolder: { folderUri: pathToFileURL(cwd).href } }] } }));
  env.AGYBIRD_FAKE_DESKTOP_STATE = join(mkdtempSync(join(tmpdir(), 'agybird-dc-fake-')), 'state.json');
  writeFileSync(env.AGYBIRD_FAKE_DESKTOP_STATE, JSON.stringify(state));
  const fake = () => JSON.parse(readFileSync(env.AGYBIRD_FAKE_DESKTOP_STATE, 'utf8'));
  const set = (patch) => writeFileSync(env.AGYBIRD_FAKE_DESKTOP_STATE, JSON.stringify({ ...fake(), ...patch }));
  const companion = (args, input = '') => runCompanion(args, { env, cwd, input });
  // Chosen globally, as setup --transport would on macOS, so the tests run everywhere.
  const choose = (transport) => writeFileSync(join(env.AGYBIRD_JOBS_DIR, 'config.json'), JSON.stringify({ transport }));
  const calls = () => (fake().calls ?? []).map((call) => call.join(' '));
  return { cwd, env, fake, set, choose, companion, calls, sent: () => calls().some((call) => call.startsWith('send')) };
}

function json(result) {
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('with no transport chosen a task runs on the CLI exactly as before', async () => {
  const context = workspace();
  const { job, envelope } = json(await context.companion(['task', '--json', 'Say hi']));
  assert.equal('transport' in job, false);
  assert.equal(envelope.evidence.transport, undefined);
  assert.equal(context.fake().calls, undefined, 'the app was never touched');
});

test('with desktop chosen a task runs in the app, without a model pick', async () => {
  const context = workspace({ reply: 'hi from the app' });
  context.choose('desktop');
  const { job, envelope } = json(await context.companion(['task', '--json', 'Say hi']));
  assert.equal(job.transport, 'desktop');
  assert.equal(job.model, null);
  assert.equal(envelope.status, 'success', JSON.stringify(envelope.warnings));
  assert.equal(envelope.response, 'hi from the app');
  assert.ok(context.calls().includes('new-conversation ws'));
});

test('--via picks the transport for one call either way', async () => {
  const context = workspace();
  assert.equal(json(await context.companion(['task', '--via', 'desktop', '--json', 'Say hi'])).envelope.evidence.transport, 'desktop');
  context.choose('desktop');
  assert.equal(json(await context.companion(['task', '--via', 'cli', '--json', 'Say hi'])).envelope.evidence.transport, undefined);
});

test('a --via cli task on a gone recorded conversation, desktop chosen, says to rerun with task --via cli --fresh', async () => {
  const context = workspace();
  context.choose('desktop');
  writeSession(context.cwd, 'conversation-q', context.env.AGYBIRD_STATE_DIR);
  const run = await context.companion(['task', '--via', 'cli', 'CASE_GONE_CONVERSATION please inspect']);
  assert.match(run.stdout, /conversation-q\) no longer exists in agy; rerun with task --via cli --fresh to start a new one/);
  assert.equal(context.fake().calls, undefined, 'the app was never touched');
});

test('a --via cli task runs on the CLI when the saved transport is not valid', async () => {
  const context = workspace();
  context.choose('carrier-pigeon');
  const { job, envelope } = json(await context.companion(['task', '--via', 'cli', '--json', 'Say hi']));
  assert.equal(job.status, 'completed', job.error);
  assert.equal(envelope.evidence.transport, undefined);
  assert.equal(context.fake().calls, undefined, 'the app was never touched');
});

test('a --via cli task on a gone recorded conversation, CLI chosen, still says to rerun with task --via cli --fresh', async () => {
  const context = workspace();
  context.choose('cli');
  writeSession(context.cwd, 'conversation-q', context.env.AGYBIRD_STATE_DIR);
  const run = await context.companion(['task', '--via', 'cli', 'CASE_GONE_CONVERSATION please inspect']);
  assert.match(run.stdout, /conversation-q\) no longer exists in agy; rerun with task --via cli --fresh to start a new one/);
});

test('an image on a gone recorded conversation, desktop chosen, says to rerun with image --fresh', async () => {
  const context = workspace();
  context.choose('desktop');
  writeSession(context.cwd, 'conversation-q', context.env.AGYBIRD_STATE_DIR);
  const run = await context.companion(['image', 'CASE_GONE_CONVERSATION a red square']);
  assert.match(run.stdout, /rerun with image --fresh to start a new one/);
  assert.doesNotMatch(run.stdout, /task --fresh|--via/);
});

test('a model named on the desktop transport is chosen in the app, and a quota error after Send is never run again', async () => {
  const context = workspace({ reply: 'hi', models: [{ name: 'Gemini 3.8 Flash', effort: 'Medium' }, { name: 'Claude Sonnet 5.5', effort: 'Medium' }], quotaModels: ['Gemini 3.8 Flash Medium'] });
  context.choose('desktop');
  context.env.FAKE_AGY_USAGE = ['Gemini Models\tWeekly Limit Remaining\t0%\t2026-11-14T09:54:37Z', 'Claude and GPT models\tWeekly Limit Remaining\t90%\t2026-11-17T16:40:15Z'].join('\n') + '\n';
  const named = json(await context.companion(['task', '--model', 'claude-sonnet-5-5-medium', '--json', 'Say hi']));
  assert.equal(named.envelope.evidence.model, 'Claude Sonnet 5.5 Medium');
  context.set({ model: 'Gemini 3.8 Flash Medium' });
  const sends = () => context.calls().filter((call) => call.startsWith('send ')).length;
  const before = sends();
  const spent = json(await context.companion(['task', '--json', 'Say hi']));
  assert.equal(spent.envelope.status, 'blocked');
  assert.equal(spent.envelope.evidence.blocked_reason, 'model_quota_after_send');
  assert.equal(spent.envelope.evidence.model, 'Gemini 3.8 Flash Medium');
  assert.equal(sends() - before, 1, 'the task is sent once, not run again');
});

test('a quota banner found before the paste runs the task once more on a model with quota in another pool', async () => {
  const context = workspace({ reply: 'hi', model: 'Gemini 3.8 Flash Medium', models: [{ name: 'Gemini 3.8 Flash', effort: 'Medium' }, { name: 'Claude Sonnet 5.5', effort: 'Medium' }], quotaBannerModels: ['Gemini 3.8 Flash Medium'] });
  context.choose('desktop');
  context.env.FAKE_AGY_USAGE = ['Gemini Models\tWeekly Limit Remaining\t0%\t2026-11-14T09:54:37Z', 'Claude and GPT models\tWeekly Limit Remaining\t90%\t2026-11-17T16:40:15Z'].join('\n') + '\n';
  const swapped = json(await context.companion(['task', '--json', 'Say hi']));
  assert.equal(swapped.envelope.status, 'success', JSON.stringify(swapped.envelope.warnings));
  assert.equal(swapped.envelope.response, 'hi');
  assert.equal(swapped.envelope.evidence.model, 'Claude Sonnet 5.5 Medium');
  assert.match(swapped.envelope.warnings.join(' '), /out of quota .* ran again on Claude Sonnet 5.5 Medium/);
  assert.equal(context.calls().filter((call) => call.startsWith('send ')).length, 1, 'only the second run sent');
});

test('a review on the desktop transport parses the findings block of the reply', async () => {
  const review = { verdict: 'approve', summary: 'Fine.', findings: [], next_steps: [] };
  const context = workspace({ reply: `Done.\n\`\`\`json\n${JSON.stringify(review)}\n\`\`\`` });
  writeFileSync(join(context.cwd, 'a.txt'), 'two\n');
  const { job, envelope } = json(await context.companion(['review', '--via', 'desktop', '--json']));
  assert.equal(job.transport, 'desktop');
  assert.equal(envelope.status, 'success', JSON.stringify(envelope.warnings));
  assert.deepEqual(envelope.structured_output, review);
});

test('an approved desktop request presses "allow this time" once in the waiting conversation', async () => {
  const context = workspace({ dialog: DIALOG, runningPolls: 0, reply: 'listed' });
  const first = json(await context.companion(['task', '--via', 'desktop', '--json', 'List the files']));
  assert.equal(first.envelope.status, 'needs_permission');
  const { requests } = json(await context.companion(['permissions', first.job.id, '--json']));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].question, DIALOG.question);
  assert.equal(requests[0].approvable, true);
  const before = context.calls().length;

  const second = json(await context.companion(['task', '--approve', requests[0].approval, '--json']));
  assert.equal(second.envelope.status, 'success', JSON.stringify(second.envelope.warnings));
  assert.equal(second.envelope.response, 'listed');
  const later = context.calls().slice(before);
  // In the conversation that asked, bound by the asking run's own marker.
  assert.deepEqual(later.filter((call) => call.startsWith('answer')), [`answer 1 ${DIALOG.question} Fake Task - ws - Antigravity ${first.envelope.evidence.conversation_marker}`]);
  assert.ok(!later.some((call) => /^(new-conversation|send|paste-input)/.test(call)));
});

test('an approval is refused when the app now asks something else, or with a grant scope', async () => {
  const context = workspace({ dialog: DIALOG });
  const first = json(await context.companion(['task', '--via', 'desktop', '--json', 'List the files']));
  const approval = `${first.job.id}:0`;
  const scoped = await context.companion(['task', '--approve', approval, '--grant-scope', 'remember']);
  assert.notEqual(scoped.code, 0);
  assert.match(scoped.stderr, /grant-scope/);

  context.set({ dialog: { ...DIALOG, question: 'Allow running rm -rf?' } });
  const changed = await context.companion(['task', '--approve', approval, '--json']);
  assert.equal(JSON.parse(changed.stdout).envelope.status, 'error');
  assert.match(JSON.parse(changed.stdout).envelope.warnings.join(' '), /no longer asks/);
  assert.ok(!context.calls().some((call) => call.startsWith('answer')));
});

test('a question too long to show whole, or a job with no conversation title, is not approvable', async () => {
  const long = `Allow running ${'x'.repeat(4_100)} tail`;
  const context = workspace({ dialog: { ...DIALOG, question: long } });
  const first = json(await context.companion(['task', '--via', 'desktop', '--json', 'List the files']));
  assert.equal(first.envelope.status, 'needs_permission');
  const { requests } = json(await context.companion(['permissions', first.job.id, '--json']));
  assert.equal(requests[0].question_truncated, true);
  assert.equal(requests[0].approvable, false);
  assert.match((await context.companion(['permissions', first.job.id])).stdout, /shortened/);
  const refused = await context.companion(['task', '--approve', requests[0].approval, '--json']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.stderr, /too long/);
  assert.ok(!context.calls().some((call) => call.startsWith('answer')));

  const untitled = workspace({ dialog: DIALOG });
  const asked = json(await untitled.companion(['task', '--via', 'desktop', '--json', 'List the files']));
  const store = readdirSync(untitled.env.AGYBIRD_JOBS_DIR).map((name) => join(untitled.env.AGYBIRD_JOBS_DIR, name)).find((path) => !path.endsWith('.json'));
  const resultFile = join(store, `${asked.job.id}.result.json`);
  const stored = JSON.parse(readFileSync(resultFile, 'utf8'));
  assert.equal(json(await untitled.companion(['permissions', asked.job.id, '--json'])).requests[0].approvable, true);
  // Without the asking run's marker the conversation cannot be bound either.
  const { conversation_marker: marker, ...unmarked } = stored.evidence;
  assert.match(marker, /^[0-9a-f]{16}$/);
  writeFileSync(resultFile, JSON.stringify({ ...stored, evidence: unmarked }));
  assert.equal(json(await untitled.companion(['permissions', asked.job.id, '--json'])).requests[0].approvable, false);
  const refusedUnmarked = await untitled.companion(['task', '--approve', `${asked.job.id}:0`, '--json']);
  assert.notEqual(refusedUnmarked.code, 0);
  assert.match(refusedUnmarked.stderr, /did not record which app conversation/);
  delete stored.evidence.conversation_title;
  writeFileSync(resultFile, JSON.stringify(stored));
  assert.equal(json(await untitled.companion(['permissions', asked.job.id, '--json'])).requests[0].approvable, false);
  assert.ok(!untitled.calls().some((call) => call.startsWith('answer')));
});

test('image work stays on the CLI when desktop is chosen', async () => {
  const context = workspace();
  context.choose('desktop');
  const run = await context.companion(['image', '--json', 'a red square']);
  assert.match(run.stderr, /image.*CLI/i);
  assert.equal(context.fake().calls, undefined);
});

test('cancelling a desktop job presses Stop execution in the app', { skip: process.platform === 'win32' }, async () => {
  const context = workspace({ stuck: true });
  const started = json(await context.companion(['task', '--via', 'desktop', '--background', '--json', 'Run forever']));
  for (let waited = 0; !context.sent(); waited += 100) {
    assert.ok(waited < 15_000, 'the job never sent its prompt');
    await new Promise((done) => setTimeout(done, 100));
  }
  const cancelled = json(await context.companion(['cancel', started.job.id, '--json']));
  assert.equal(cancelled.stopped, true);
  assert.ok(context.calls().some((call) => call.startsWith('stop')));
  assert.equal(context.fake().clipboard, 'user clipboard');
});

test('approving a CLI job stays on the CLI when desktop is chosen meanwhile', async () => {
  const context = workspace();
  const blocked = await context.companion(['task', '--json', 'CASE_FORGED_AUTH']);
  const job = JSON.parse(blocked.stdout).job;
  context.choose('desktop');
  const approved = await context.companion(['task', '--json', '--approve', `${job.id}:0`]);
  assert.equal(approved.code, 0, approved.stderr);
  const next = JSON.parse(approved.stdout).job;
  assert.equal(next.transport, undefined);
  const store = readdirSync(context.env.AGYBIRD_JOBS_DIR).map((name) => join(context.env.AGYBIRD_JOBS_DIR, name)).find((path) => !path.endsWith('.json'));
  const record = JSON.parse(readFileSync(join(store, `${next.id}.json`), 'utf8'));
  assert.ok(record.request.runnerArgs.includes('--grant'));
  assert.ok(record.request.runnerArgs.includes('--conversation'));
  assert.equal(context.fake().calls, undefined, 'the app was never touched');
});

test('cancel leaves a desktop run time to stop the app and put the clipboard back', { skip: process.platform === 'win32' }, async () => {
  const context = workspace({ stuck: true, delays: { stop: 3_500 } });
  const started = json(await context.companion(['task', '--via', 'desktop', '--background', '--json', 'Run forever']));
  for (let waited = 0; !context.sent(); waited += 100) {
    assert.ok(waited < 15_000, 'the job never sent its prompt');
    await new Promise((done) => setTimeout(done, 100));
  }
  const cancelled = json(await context.companion(['cancel', started.job.id, '--json']));
  assert.equal(cancelled.stopped, true);
  assert.equal(context.fake().stopped, true);
  assert.equal(context.fake().clipboard, 'user clipboard');
  assert.equal(context.fake().frontmost, 'com.example.host');
});

const waitForCall = async (context, prefix) => {
  for (let waited = 0; !context.calls().some((call) => call.startsWith(prefix)); waited += 100) {
    assert.ok(waited < 15_000, `the job never called ${prefix}`);
    await new Promise((done) => setTimeout(done, 100));
  }
};

test('cancel during a long paste clears the composer, restores the clipboard and releases the lock', { skip: process.platform === 'win32' }, async () => {
  const context = workspace({ delays: { 'paste-input': 60_000 } });
  const started = json(await context.companion(['task', '--via', 'desktop', '--background', '--json', 'A long review']));
  await waitForCall(context, 'paste-input');
  const cancelled = json(await context.companion(['cancel', started.job.id, '--json']));
  assert.equal(cancelled.stopped, true);
  assert.equal(context.fake().clipboard, 'user clipboard');
  assert.equal(context.fake().frontmost, 'com.example.host');
  assert.equal(context.fake().cleared, true);
  assert.equal(existsSync(join(context.env.AGYBIRD_STATE_DIR, 'desktop.lock')), false);
  assert.ok(!context.sent());
});

test('a signal to a foreground desktop task gives the runner its grace to stop the app and restore', { skip: process.platform === 'win32' }, async () => {
  const context = workspace({ stuck: true, delays: { stop: 3_500 } });
  const child = spawn(process.execPath, [COMPANION, 'task', '--via', 'desktop', '--json', 'Run forever'], { cwd: context.cwd, env: context.env, stdio: ['pipe', 'ignore', 'ignore'] });
  child.stdin.end();
  const exited = new Promise((done) => child.on('close', (code, signal) => done({ code, signal })));
  // The signal waits until the runner has bound its conversation from Send's
  // answer (marked on the lock): the fake reports `sent` before that answer
  // reaches the runner, and a signal inside the Send call leaves the run no
  // title to press Stop in.
  const lock = join(context.env.AGYBIRD_STATE_DIR, 'desktop.lock');
  const bound = () => {
    try {
      return JSON.parse(readFileSync(lock, 'utf8')).conversation === 'Fake Task - ws - Antigravity';
    } catch {
      return false;
    }
  };
  for (let waited = 0; !bound(); waited += 50) {
    assert.ok(waited < 15_000, 'the runner never bound its conversation');
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.equal(context.fake().sent, true);
  assert.equal(context.fake().stopped, undefined, 'nothing stopped before the signal');
  child.kill('SIGTERM');
  const { code } = await exited;
  assert.equal(code, 143);
  assert.equal(context.fake().stopped, true);
  assert.ok(context.calls().some((call) => call.startsWith('stop Fake Task - ws - Antigravity ')), 'Stop pressed in its own conversation');
  assert.equal(context.fake().clipboard, 'user clipboard');
  assert.equal(context.fake().frontmost, 'com.example.host');
  assert.equal(existsSync(lock), false);
});

test('cancel waits long enough for a desktop runner to use its whole grace', () => {
  // The runner's cleanup calls are bounded to 16 s together; the grace exceeds them.
  assert.ok(DESKTOP_STOP_GRACE_MS > 16_000);
  // SIGTERM at the next worker poll (1 s), the grace, then killTree's own 3 s.
  assert.ok(cancelWaitMs({ request: { transport: 'desktop' } }) > 1_000 + DESKTOP_STOP_GRACE_MS + 3_000);
  assert.equal(cancelWaitMs({ request: {} }), 15_000);
});

test('an approval whose run is blocked before it presses the answer can be retried', async () => {
  const context = workspace({ dialog: DIALOG, reply: 'listed' });
  const first = json(await context.companion(['task', '--via', 'desktop', '--json', 'List the files']));
  const approval = `${first.job.id}:0`;
  const lock = join(context.env.AGYBIRD_STATE_DIR, 'desktop.lock');
  writeFileSync(lock, String(process.pid));
  const blocked = json(await context.companion(['task', '--approve', approval, '--json']));
  assert.equal(blocked.envelope.evidence.blocked_reason, 'locked');
  assert.equal(blocked.envelope.evidence.answered, undefined);
  rmSync(lock);
  const retried = json(await context.companion(['task', '--approve', approval, '--json']));
  assert.equal(retried.envelope.status, 'success', JSON.stringify(retried.envelope.warnings));
  assert.equal(retried.envelope.evidence.answered, '1');
  assert.equal(context.calls().filter((call) => call.startsWith('answer')).length, 1);
  const again = await context.companion(['task', '--approve', approval, '--json']);
  assert.match(again.stderr, /already answered/);
});

test('an approval interrupted after its answer was pressed is spent, so it cannot answer again', { skip: process.platform === 'win32' }, async () => {
  const context = workspace({ dialog: DIALOG, reply: 'listed' });
  const first = json(await context.companion(['task', '--via', 'desktop', '--json', 'List the files']));
  const approval = `${first.job.id}:0`;
  // The resumed turn runs until it is stopped.
  context.set({ stuck: true });
  const child = spawn(process.execPath, [COMPANION, 'task', '--approve', approval, '--json'], { cwd: context.cwd, env: context.env, stdio: ['pipe', 'ignore', 'ignore'] });
  child.stdin.end();
  const exited = new Promise((done) => child.on('close', (code) => done(code)));
  for (let waited = 0; context.fake().answered !== '1'; waited += 50) {
    assert.ok(waited < 15_000, 'the approval never pressed its answer');
    await new Promise((done) => setTimeout(done, 50));
  }
  child.kill('SIGTERM');
  assert.equal(await exited, 143);
  const again = await context.companion(['task', '--approve', approval, '--json']);
  assert.notEqual(again.code, 0);
  assert.match(again.stderr, /already answered/);
  assert.equal(context.calls().filter((call) => call.startsWith('answer')).length, 1);
});

// The pid of the runner the approval of `approval` started, from the job store.
function approvalRunner(context) {
  const store = readdirSync(context.env.AGYBIRD_JOBS_DIR).map((name) => join(context.env.AGYBIRD_JOBS_DIR, name)).find((path) => !path.endsWith('.json'));
  for (const name of readdirSync(store).filter((entry) => /^job-[^.]+\.json$/.test(entry))) {
    const record = JSON.parse(readFileSync(join(store, name), 'utf8'));
    if (record.runnerPid && record.request?.runnerArgs?.includes('--resume-ack')) return record.runnerPid;
  }
  return null;
}

test('an approval whose runner is killed while its answer step is in flight stays spent', { skip: process.platform === 'win32' }, async () => {
  const context = workspace({ dialog: DIALOG, reply: 'listed' });
  const first = json(await context.companion(['task', '--via', 'desktop', '--json', 'List the files']));
  const approval = `${first.job.id}:0`;
  // The answer step takes a while, and its press lands after the runner is gone.
  context.set({ stuck: true, delays: { answer: 1_500 } });
  const child = spawn(process.execPath, [COMPANION, 'task', '--approve', approval, '--json'], { cwd: context.cwd, env: context.env, stdio: ['pipe', 'ignore', 'ignore'] });
  child.stdin.end();
  const exited = new Promise((done) => child.on('close', (code) => done(code)));
  await waitForCall(context, 'answer');
  const runner = approvalRunner(context);
  assert.ok(runner, 'the approval started a runner');
  process.kill(runner, 'SIGKILL');
  await exited;
  for (let waited = 0; context.fake().answered !== '1'; waited += 50) {
    assert.ok(waited < 15_000, 'the answer step never pressed');
    await new Promise((done) => setTimeout(done, 50));
  }
  const again = await context.companion(['task', '--approve', approval, '--json']);
  assert.notEqual(again.code, 0);
  assert.match(again.stderr, /already answered/);
  assert.equal(context.calls().filter((call) => call.startsWith('answer')).length, 1);
});

test('a desktop request is approved once, and can be declined instead', async () => {
  const context = workspace({ dialog: DIALOG, reply: 'listed' });
  const first = json(await context.companion(['task', '--via', 'desktop', '--json', 'List the files']));
  const approval = `${first.job.id}:0`;
  json(await context.companion(['task', '--approve', approval, '--json']));
  const again = await context.companion(['task', '--approve', approval, '--json']);
  assert.notEqual(again.code, 0);
  assert.match(again.stderr, /already answered/);

  const other = workspace({ dialog: DIALOG, reply: 'declined' });
  const asked = json(await other.companion(['task', '--via', 'desktop', '--json', 'List the files']));
  const declined = json(await other.companion(['task', '--decline', `${asked.job.id}:0`, '--json']));
  assert.equal(declined.envelope.status, 'success');
  assert.doesNotMatch(declined.job.title, /granted/);
  assert.deepEqual(other.calls().filter((call) => call.startsWith('answer')), [`answer Skip ${DIALOG.question} Fake Task - ws - Antigravity ${asked.envelope.evidence.conversation_marker}`]);
  const cli = workspace();
  const blocked = JSON.parse((await cli.companion(['task', '--json', 'CASE_FORGED_AUTH'])).stdout).job;
  const refused = await cli.companion(['task', '--decline', `${blocked.id}:0`]);
  assert.notEqual(refused.code, 0);
  assert.match(refused.stderr, /desktop/);
});

test('setup still reports when the transport config holds an unknown value', async () => {
  const context = workspace();
  context.choose('gui');
  const report = json(await context.companion(['setup', '--json']));
  assert.equal(report.transportSource, 'invalid');
  assert.ok(report.problems.some((problem) => /gui/.test(problem)));
});

test('setup on the CLI transport says when the Antigravity app is open for the desktop transport', { skip: process.platform !== 'darwin' }, async () => {
  const context = workspace();
  const report = json(await context.companion(['setup', '--json']));
  assert.equal(report.transport, 'cli');
  assert.equal(report.desktop.running, true);
  assert.equal(report.desktop.version, context.fake().version);
  const text = (await context.companion(['setup'])).stdout;
  assert.match(text, /Desktop: Antigravity .* is open; setup --transport desktop runs tasks in it/);
  assert.doesNotMatch(text, /--here/);
  // A workspace setting pinned to cli outranks the global one: only --here switches it.
  const pinned = workspace();
  assert.equal((await pinned.companion(['setup', '--transport', 'cli', '--here'])).code, 0);
  const pinnedReport = json(await pinned.companion(['setup', '--json']));
  assert.deepEqual([pinnedReport.transport, pinnedReport.transportSource], ['cli', 'workspace']);
  assert.match((await pinned.companion(['setup'])).stdout, /Desktop: Antigravity .* is open; setup --transport desktop --here runs tasks in it/);
  // An app version the desktop transport does not support is still reported open, with no switch hint.
  const newer = workspace({ version: '2.40.1' });
  const newerReport = json(await newer.companion(['setup', '--json']));
  assert.deepEqual([newerReport.desktop.running, newerReport.desktop.version, newerReport.desktop.supported], [true, '2.40.1', false]);
  const newerText = (await newer.companion(['setup'])).stdout;
  assert.match(newerText, /Desktop: Antigravity 2\.40\.1 is open/);
  assert.doesNotMatch(newerText, /--transport desktop/);
  assert.equal(report.desktop.supported, true);
});

// finolabs/agybird#62: archiving finished desktop conversations.
test('setup --archive-finished on makes a finished desktop task archive its conversation', async () => {
  const context = workspace({ reply: 'done' });
  context.choose('desktop');
  const setup = await context.companion(['setup', '--archive-finished', 'on']);
  assert.match(setup.stdout, /Archive finished desktop conversations: on/);
  assert.equal(JSON.parse(readFileSync(join(context.env.AGYBIRD_JOBS_DIR, 'config.json'), 'utf8')).archiveFinished, true);
  const { envelope } = json(await context.companion(['task', '--json', 'Say hi']));
  assert.equal(envelope.evidence.archived, true, JSON.stringify(envelope.warnings));
  assert.deepEqual(context.fake().archived, ['Fake Task|ws']);
  assert.notEqual((await context.companion(['setup', '--archive-finished', 'maybe'])).code, 0);
});

test('archive archives the conversations of finished desktop jobs, once', async () => {
  const context = workspace({ reply: 'done' });
  context.choose('desktop');
  json(await context.companion(['task', '--json', 'Say hi']));
  assert.equal(context.fake().archived, undefined, 'off by default');
  const first = json(await context.companion(['archive', '--json']));
  assert.equal(first.candidates, 1);
  assert.deepEqual(first.archived, ['Fake Task - ws - Antigravity']);
  // Marked archived in its stored result: not offered again.
  const again = json(await context.companion(['archive', '--json']));
  assert.equal(again.candidates, 0);
  assert.notEqual((await context.companion(['archive', 'job-x'])).code, 0, 'no arguments');
});

test('archive leaves a desktop job that timed out before its reply was read', async () => {
  const context = workspace({ stuck: true });
  context.choose('desktop');
  json(await context.companion(['task', '--timeout', '1s', '--json', 'Run forever']));
  assert.equal(json(await context.companion(['archive', '--json'])).candidates, 0);
});

