#!/usr/bin/env node
// Stands in for `osascript -l JavaScript desktop-ax.js` in tests. Its scripted
// state lives in the JSON file named by AGYBIRD_FAKE_DESKTOP_STATE, and every
// call is appended to `calls` there.
//
// State keys: trusted, version, frontmost, preset, model, project, missingLabel,
// runningPolls (snapshots after send or answer that still show a run), stuck
// (never finishes once sent), lag (snapshots after send or answer before the run
// shows as running, with the earlier reply still on screen), dialog
// ({ question, options }), replyBeforeDialog (on screen while the dialog waits),
// reply, paste (what paste-input puts in the composer instead of the clipboard), clipboard,
// clipboardMarkers (its org.nspasteboard.* types), clipboardOther (it also holds
// non-text content, which a restore loses),
// dialog.fragments (the question as separate text nodes), extraDialog (a second
// { question, options } dialog shown below the first),
// copyNoop (Copy leaves the clipboard as it was), renameAfter (snapshots after
// Send after which the app renames the run's conversation to `renamed`, in
// renamedProject if set, showing renamedMessage instead if set), title (the conversation title
// once sent), switchAfter (snapshots after which the app shows another
// conversation), untitledPolls (snapshots after send that still show the new
// conversation untitled; Send then returns no title), switchWhileUntitled (the
// app shows another conversation once those are over), titleBeforeSend (the
// title shown before send instead of the untitled new conversation),
// earlier ({ title, running, message }: the conversation of an earlier run on
// screen until a new conversation opens),
// message (the user's message the run's conversation shows; Send sets it to
// the pasted prompt, so a resumed run's state names it), namesakeAfter
// (snapshots after which the app shows another conversation under the run's
// own title), rivalDuringNaming (the name of a new conversation the user
// creates and the app titles during Send's wait, shown from then on),
// conversations (the names the sidebar lists before send; default
// ['Other Chat']), switchDuringNaming (the name of a listed conversation the
// user opens while the app is still naming the run's, during Send's wait),
// sendReturnsNoTitle (Send returns no title though the app titles it at once),
// failSnapshotAfterSend (every snapshot after send fails), stopFails (Stop
// execution cannot be pressed), answerThenCrash (the answer is pressed, then
// the bridge exits with an error), secondPaneIn (the commands during which,
// once sent, a second conversation window shows the same dialog, reply, Copy
// and Stop), secondComposerIn (the commands during which an untitled pane, an
// unlabelled web area before the run's conversation, holds its own Message
// input and Send message; what reaches it is recorded as rivalComposer,
// rivalCleared and rivalSent), truncatedIn (the commands during which the
// tree read stops at the node cap: everything from the first Stop execution
// on, or whatever follows the window's end, lies past the cut),
// truncatedPolls (snapshots after send or answer read cut off that way),
// onSend ({ path, content }: a file the "agent" writes when the
// prompt is sent), delays ({ command: ms }), exit (exit code), raw (printed
// instead of JSON), hang (never answers), idleSeq (the idle seconds successive
// probes report, the last repeated; default 60), locked (the screen is
// locked), onScreen (an app window is on the Space shown; default true),
// clipboardItems (every item of the clipboard, as clipboard-get saves it whole),
// restoreFails (clipboard-restore answers ok false), frontFails (front leaves
// the app behind), frontLostBeforePaste (another app is in front at the paste),
// userAtChecks ({ clipboard, frontmost } the user sets during a paste retry's checks),
// userWhileAway (state such as model, branch or quotaBanner the user changes
// while the run waits after a lost front),
// notListed (new-conversation finds no such project), olderRehide ({ after,
// hidden }: once that many snapshots after send were made, the turn has grown
// so that the run's own message needs `hidden` presses of Load older again),
// olderAfterAnswer (the presses it needs again once an answer is pressed).
// Each call records the app in front as it starts in frontmostAtCalls.
//
// A version of 2.36.x shows the 2.36 layout: one New Conversation link in the
// sidebar (newConversationLinks of them; default 1) and a composer that picks
// where the agent runs (location; default This Computer), the project
// (pickerCurrent, the project before new-conversation; default project) and
// the branch (branch; default main). The open project picker lists
// pickerProjects (default [project]) filtered by its search; pickerNoop leaves
// the picker unchanged when an item is pressed; locationAfterOpen is where the
// agent runs once the conversation has opened; titleWhileMenuOpen is the
// conversation the app shows once the project menu is open; sidebarExtra adds a
// sidebar entry (MARKER: one holding the run's marker). Every press of the flow is
// recorded in `pressed`. A turn shows Cancel (⌃C) instead of Stop execution and
// its reply as several groups.

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadAxDecisions } from '../../scripts/lib/desktop-bridge.mjs';

// The answer is decided by the shipped desktop-ax.js decisions, run on the
// node list this fake app would show.
const decisions = loadAxDecisions();
const LABELS = ['Message input', 'Select project', 'Select model', 'Agent permissions preset selector'];
const file = process.env.AGYBIRD_FAKE_DESKTOP_STATE;
const state = {
  trusted: true,
  version: '2.35.2',
  frontmost: 'com.example.host',
  preset: 'Request Review',
  model: 'Gemini 3.8 Flash Medium',
  project: 'workspace',
  runningPolls: 0,
  lag: 0,
  dialog: null,
  reply: 'done',
  clipboard: 'user clipboard',
  calls: [],
  ...JSON.parse(readFileSync(file, 'utf8')),
};
const [command, ...args] = process.argv.slice(2);
state.calls.push([command, ...args]);
// The app in front as each call starts, in call order.
(state.frontmostAtCalls ??= []).push(state.frontmost);
// Atomic, so a test reading the state mid-run never sees half a file.
const save = () => {
  writeFileSync(`${file}.${process.pid}`, JSON.stringify(state));
  renameSync(`${file}.${process.pid}`, file);
};
save();

const delay = state.delays?.[command];
if (delay) await new Promise((done) => setTimeout(done, delay));

if (state.hang) setInterval(() => {}, 1_000);
else if (state.exit) {
  process.stderr.write('fake bridge failure\n');
  process.exit(state.exit);
} else if (state.raw !== undefined) process.stdout.write(`${state.raw}\n`);
else if (command === 'clipboard-set' || command === 'clipboard-restore') {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const input = Buffer.concat(chunks).toString('utf8');
  if (command === 'clipboard-set') {
    state.clipboard = input;
    (state.clipboardWrites ??= []).push(state.clipboard);
  } else {
    // Only the text and its markers come back; anything else the clipboard held is gone.
    const saved = JSON.parse(input);
    state.clipboard = saved.text;
    state.restoredMarkers = saved.markers;
    // Saved whole, every item comes back; otherwise only the text does.
    if (Array.isArray(saved.items)) state.restoredItems = saved.items;
    else state.clipboardOther = false;
  }
  // restoreFails: the restore reports ok false, as the bridge did before it threw on a failed write.
  process.stdout.write(command === 'clipboard-restore' && state.restoreFails ? '{"ok":false}\n' : '{"ok":true}\n');
  save();
} else {
  process.stdout.write(`${JSON.stringify(answer())}\n`);
  save();
}

function pickerLayout() {
  return /^2\.36\./.test(String(state.version));
}

function isStopNode(node) {
  return node.role === 'AXButton' && (node.label === 'Stop execution' || node.label.startsWith('Cancel ('));
}

// quotaModels: models whose turns the app answers with its quota error.
function currentReply() {
  return state.quotaModels?.includes(state.model) ? 'Error: Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 1h2m3s.' : state.reply;
}

function title() {
  // shownElsewhere: another conversation on screen until a sidebar row is opened.
  if (state.shownElsewhere) return `${state.shownElsewhere} - ${state.project} - Antigravity`;
  if (state.menuOpen && state.titleWhileMenuOpen) return state.titleWhileMenuOpen;
  if (!state.sent && state.earlier) return state.earlier.title;
  if (!state.sent) return state.titleBeforeSend ?? 'Antigravity';
  if (state.rivalDuringNaming) return `${state.rivalDuringNaming} - ${state.project} - Antigravity`;
  if (state.switched) return `${state.switchDuringNaming} - ${state.project} - Antigravity`;
  if (state.untitledLeft > 0 || state.namingLeft > 0) return 'Antigravity';
  if (state.switchWhileUntitled) return `Other Chat - ${state.project} - Antigravity`;
  if (state.switchAfter !== undefined && (state.polled ?? 0) > state.switchAfter) return `Other Chat - ${state.project} - Antigravity`;
  if (renamedNow()) return `${state.renamed} - ${state.renamedProject ?? state.project} - Antigravity`;
  return state.title ?? `Fake Task - ${state.project} - Antigravity`;
}

// The app renames the run's conversation once more than `renameAfter` snapshots were read after Send.
function renamedNow() {
  return state.sent && state.renameAfter !== undefined && (state.polled ?? 0) > state.renameAfter;
}

// The user's message the conversation on screen shows, as title() picks that
// conversation: the run's own is the prompt it pasted (or `message`).
function conversationText() {
  const ANOTHER = 'Another task of the user.';
  if (!state.sent && state.earlier) return state.earlier.message ?? '';
  if (!state.sent) return '';
  if (state.rivalDuringNaming || state.switched) return ANOTHER;
  if (state.untitledLeft > 0 || state.namingLeft > 0) return state.message ?? '';
  if (state.switchWhileUntitled) return ANOTHER;
  if (state.switchAfter !== undefined && (state.polled ?? 0) > state.switchAfter) return ANOTHER;
  if (state.namesakeAfter !== undefined && (state.polled ?? 0) > state.namesakeAfter) return ANOTHER;
  if (renamedNow() && state.renamedMessage !== undefined) return state.renamedMessage;
  return state.message ?? '';
}

// A turn starting after send or after an answer: lag, then running, then done.
function begin() {
  state.sent = true;
  state.lagLeft = state.lag;
}

// The conversations the sidebar lists: the existing ones and, once the app has
// titled it, the run's own.
function listed() {
  const own = (state.title ?? `Fake Task - ${state.project} - Antigravity`).split(' - ')[0];
  const titled = state.sent && !(state.untitledLeft > 0) && !(state.namingLeft > 0);
  const rival = state.sent && state.rivalDuringNaming ? [state.rivalDuringNaming] : [];
  return [...(state.conversations ?? ['Other Chat']), ...rival, ...(titled ? [own] : [])];
}

// A conversation's controls once sent: the reply with its response actions
// (Copy) and Stop execution.
function controls() {
  // earlier.stepOnly: the earlier conversation shows 2.38's step-only frame;
  // earlier.reply: it shows a finished reply with its response actions.
  if (!state.sent && !state.earlier?.stepOnly && state.earlier?.reply === undefined) return [];
  if (!state.sent && state.earlier.reply !== undefined && !state.earlier.stepOnly) {
    return [
      { depth: 2, role: 'AXHeading', label: 'Agent said' },
      { depth: 2, role: 'AXGroup', label: '' },
      { depth: 3, role: 'AXStaticText', label: '', value: String(state.earlier.reply) },
      { depth: 2, role: 'AXGroup', label: 'Response actions' },
      { depth: 3, role: 'AXButton', label: 'Copy' },
    ];
  }
  // 2.38 between a turn's steps and its reply or error: `Agent said` and a
  // `Worked for` step group only.
  if (state.stepOnlyNow || !state.sent) {
    return [
      { depth: 2, role: 'AXHeading', label: 'Agent said' },
      { depth: 2, role: 'AXGroup', label: '' },
      { depth: 3, role: 'AXButton', label: 'Worked for 5s' },
    ];
  }
  if (pickerLayout()) {
    return [
      { depth: 2, role: 'AXHeading', label: 'Agent said' },
      { depth: 2, role: 'AXGroup', label: '' },
      { depth: 3, role: 'AXButton', label: 'Worked for 2s' },
      { depth: 2, role: 'AXGroup', label: '' },
      { depth: 3, role: 'AXStaticText', label: '', value: String(currentReply() ?? '') },
      { depth: 2, role: 'AXGroup', label: 'Response actions' },
      { depth: 3, role: 'AXButton', label: 'Copy' },
      { depth: 2, role: 'AXButton', label: 'Cancel (⌃C)' },
    ];
  }
  return [
    { depth: 2, role: 'AXHeading', label: 'Agent said' },
    { depth: 2, role: 'AXGroup', label: '' },
    // imageReply: a finished reply with no text on screen (an image); Copy
    // still gives it as written (`reply`).
    state.imageReply ? { depth: 3, role: 'AXImage', label: 'diagram.png' } : { depth: 3, role: 'AXStaticText', label: '', value: String(currentReply() ?? '') },
    { depth: 2, role: 'AXGroup', label: 'Response actions' },
    { depth: 3, role: 'AXButton', label: 'Copy' },
    { depth: 2, role: 'AXButton', label: 'Stop execution' },
  ];
}

function dialogNodes(withDialogs) {
  if (!withDialogs) return [];
  return [state.dialog, state.extraDialog].filter(Boolean).flatMap((dialog) => [
    { depth: 2, role: 'AXGroup', label: '' },
    ...(dialog.fragments ?? [dialog.question]).map((value) => ({ depth: 3, role: 'AXStaticText', label: '', value })),
    ...dialog.options.map((label) => ({ depth: 3, role: 'AXRadioButton', label })),
    { depth: 3, role: 'AXButton', label: 'Skip' },
    { depth: 3, role: 'AXButton', label: 'Submit' },
  ]);
}

// The composer and Send of a conversation pane; `rival` marks a second pane's.
function composer(rival) {
  return [
    { depth: 2, role: 'AXTextArea', label: 'Message input', ...(rival ? { rival } : {}) },
    { depth: 2, role: 'AXButton', label: 'Send message', ...(rival ? { rival } : {}) },
  ];
}

// The 2.36 sidebar: its New Conversation links and the conversations listed.
function sidebar236() {
  return [
    { depth: 2, role: 'AXGroup', label: 'Sidebar' },
    ...Array.from({ length: state.newConversationLinks ?? 1 }, () => ({ depth: 3, role: 'AXLink', label: 'New Conversation' })),
    ...listed().map((value) => ({ depth: 3, role: 'AXStaticText', label: '', value })),
    // A sidebar entry whose text holds a run marker (MARKER: the marker of the run in flight).
    ...(state.sidebarExtra ? [{ depth: 3, role: 'AXStaticText', label: '', value: state.sidebarExtra === 'MARKER' ? `Chat ${runMarker()}` : state.sidebarExtra }] : []),
  ];
}

// The marker line of the prompt the run sent, read from the composer it pasted.
function runMarker() {
  return /\[agybird-run [0-9a-f]+\]/.exec(String(state.composer ?? state.clipboardWrites?.[0] ?? ''))?.[0] ?? '';
}

// The 2.36 composer's pickers, with the project picker's menu while it is open.
function pickers() {
  if (!pickerLayout()) return [];
  const current = state.pickerCurrent ?? state.project;
  const shown = (state.pickerProjects ?? [state.project]).filter((name) => !state.search || name.includes(state.search));
  return [
    { depth: 2, role: 'AXPopUpButton', label: `Where the agent runs, current: ${state.location ?? 'This Computer'}` },
    { depth: 2, role: 'AXPopUpButton', label: `Select project, current: ${current}` },
    ...(state.menuOpen
      ? [
        { depth: 3, role: 'AXMenu', label: `Select project, current: ${current}` },
        { depth: 4, role: 'AXTextField', label: 'Search Projects', value: state.search ?? '' },
        ...shown.flatMap((name) => [
          { depth: 4, role: 'AXMenuItem', label: `${name} Project Settings` },
          { depth: 5, role: 'AXGroup', label: '' },
          { depth: 6, role: 'AXStaticText', label: '', value: name },
          { depth: 5, role: 'AXButton', label: 'Project Settings' },
        ]),
        { depth: 4, role: 'AXMenuItem', label: 'New Project' },
      ]
      : []),
    { depth: 2, role: 'AXPopUpButton', label: `Branch, current: ${state.branch ?? 'main'}` },
  ];
}

// The 2.36 flow of desktop-ax.js new-conversation, step by step on the window
// this fake shows, with the shipped decisions; each press is recorded.
function openWithPicker(project) {
  const pressed = (state.pressed ??= []);
  let nodes = screenNodes(false);
  const opened = decisions.chooseNewConversation(nodes, project);
  pressed.push(nodes[opened.index].label);
  delete state.earlier;
  nodes = screenNodes(false);
  decisions.requireLocal(nodes);
  const picker = decisions.choosePicker(nodes, 'Select project');
  if (picker.current !== project) {
    pressed.push(nodes[picker.index].label);
    state.menuOpen = true;
    nodes = screenNodes(false);
    decisions.chooseProjectSearch(nodes);
    state.search = project;
    pressed.push(`Search Projects = ${project}`);
    nodes = screenNodes(false);
    const item = decisions.chooseProjectItem(nodes, project);
    // As press() in desktop-ax.js: a whole billing label is never pressed.
    if (decisions.billingControl(nodes[item].label)) throw new Error(`refused: project ${project} is a billing control`);
    pressed.push(nodes[item].label);
    state.menuOpen = false;
    delete state.search;
    if (!state.pickerNoop) state.pickerCurrent = nodes[item + 2].value;
    const now = decisions.choosePicker(screenNodes(false), 'Select project');
    if (now.current !== project) throw new Error(`project_unchanged: the new conversation shows project ${now.current}`);
  }
  decisions.requireLocal(screenNodes(false));
  state.project = project;
  if (state.locationAfterOpen) state.location = state.locationAfterOpen;
}

// The accessibility nodes of the window: the sidebar, its titled web area with
// the user's message, one text node per line, the conversation's controls,
// while one waits each dialog as the app renders it, then its composer. During the commands
// `secondPaneIn` names, once sent, a second conversation window shows the
// same dialog and controls. A read `cut` off at the node cap (truncatedIn) keeps
// the part before the cut and is marked `truncated`, as walk() marks it.
function screenNodes(withDialogs, cut = Boolean(state.truncatedIn?.includes(command))) {
  const text = conversationText();
  // 2.35 lists the projects in an untitled web area; 2.36 shows its sidebar inside the conversation's.
  const nodes = [
    { depth: 0, role: 'AXWindow', label: 'Antigravity' },
    { depth: 1, role: 'AXWebArea', label: '' },
    ...(pickerLayout()
      ? []
      : [
        { depth: 2, role: 'AXButton', label: state.project },
        { depth: 2, role: 'AXLink', label: 'New Conversation in Project' },
        ...listed().map((value) => ({ depth: 2, role: 'AXStaticText', label: '', value })),
      ]),
    { depth: 1, role: 'AXWebArea', label: title() },
    ...(pickerLayout() ? sidebar236() : []),
    ...(text ? [{ depth: 2, role: 'AXGroup', label: '' }, ...text.split('\n').map((value) => ({ depth: 3, role: 'AXStaticText', label: '', value }))] : []),
    ...controls(),
    ...dialogNodes(withDialogs),
    ...pickers(),
    ...composer(false),
  ];
  if (state.secondComposerIn?.includes(command)) {
    nodes.unshift({ depth: 0, role: 'AXWindow', label: 'Antigravity' }, { depth: 1, role: 'AXWebArea', label: '' }, ...composer(true));
  }
  if (state.sent && state.secondPaneIn?.includes(command)) {
    nodes.push(
      { depth: 0, role: 'AXWindow', label: 'Antigravity' },
      { depth: 1, role: 'AXWebArea', label: `Second Chat - ${state.project} - Antigravity` },
      { depth: 2, role: 'AXGroup', label: '' },
      { depth: 3, role: 'AXStaticText', label: '', value: 'Another task of the user.' },
      ...controls(),
      ...dialogNodes(withDialogs),
    );
  }
  if (cut) {
    const stop = nodes.findIndex(isStopNode);
    if (stop >= 0) nodes.splice(stop);
    nodes.truncated = true;
  }
  return nodes;
}

// A snapshot of a read cut off at the node cap: what the shipped decisions
// make of the part read, as desktop-ax.js snapshot() reads it, or, as they
// refuse a cut-off read, a snapshot marked truncated that shows no
// conversation.
function cutSnapshot(nonce) {
  const nodes = screenNodes(true, true);
  const base = { labels: Object.fromEntries(LABELS.map((label) => [label, label !== state.missingLabel])), preset: state.preset, model: state.model, project: shownProject(), location: shownLocation() };
  try {
    const found = decisions.dialogs(nodes)[0];
    return {
      ...base,
      title: decisions.title(nodes),
      running: decisions.running(nodes),
      sendable: false,
      dialog: found ? { question: found.question, options: [...found.options] } : null,
      reply: decisions.reply(nodes),
      ...(nonce === undefined ? {} : { own: decisions.ownConversation(nodes, nonce) }),
    };
  } catch (error) {
    if (!/^truncated/.test(error.message)) return { error: error.message };
    return { ...base, truncated: true, title: null, running: null, sendable: false, dialog: null, reply: null, ...(nonce === undefined ? {} : { own: false }) };
  }
}

// The composer or Send the shipped decision picks in the window, or an error.
function pick(expected, control) {
  try {
    const nodes = screenNodes(false);
    const index = decisions.chooseComposer(nodes, expected, control);
    return index < 0 ? { error: `not_found: ${control}` } : { node: nodes[index] };
  } catch (error) {
    return { error: error.message };
  }
}

// The project and the place the composer shows: 2.36 has both pickers, 2.35 only the project.
function shownProject() {
  return pickerLayout() ? (state.pickerCurrent ?? state.project) : state.project;
}

function shownLocation() {
  return pickerLayout() ? (state.location ?? 'This Computer') : null;
}

function waiting() {
  return Boolean(state.dialog) && !state.answered;
}

function answer() {
  if (command === 'clipboard-get') return { text: state.clipboard, markers: state.clipboardMarkers ?? [], other: Boolean(state.clipboardOther), items: state.clipboardItems ?? null };
  if (command === 'probe') {
    // idleSeq: the idle seconds of successive probes, the last one repeated.
    const idle = Array.isArray(state.idleSeq) && state.idleSeq.length > 0 ? (state.idleSeq.length > 1 ? state.idleSeq.shift() : state.idleSeq[0]) : 60;
    return { trusted: state.trusted, pid: 4242, version: state.version, frontmost: state.frontmost, idle, locked: Boolean(state.locked), on_screen: state.onScreen ?? true };
  }
  if (!state.trusted) return { error: 'not_trusted' };
  switch (command) {
    case 'snapshot': {
      // openRowLag: reads after open-row that still show the other conversation.
      if (state.viewLag !== undefined) {
        if (state.viewLag === 0) {
          state.shownElsewhere = null;
          delete state.viewLag;
        } else state.viewLag -= 1;
      }
      if (state.sent && state.failSnapshotAfterSend) return { error: 'snapshot_failed' };
      if (state.sent) state.polled = (state.polled ?? 0) + 1;
      if (state.olderRehide && state.polled > state.olderRehide.after) {
        state.olderHidden = state.olderRehide.hidden;
        delete state.olderRehide;
      }
      const cutRead = Boolean(state.truncatedIn?.includes('snapshot')) || (Boolean(state.sent) && state.truncatedPolls > 0);
      if (state.sent && state.truncatedPolls > 0) state.truncatedPolls -= 1;
      if (cutRead) return cutSnapshot(args[0]);
      // Read before the count drops, as the app shows it during this read.
      const shownTitle = title();
      let own;
      let pending;
      let shownReply;
      try {
        if (args[0] !== undefined) own = decisions.ownConversation(screenNodes(false), args[0]);
        // As desktop-ax.js reads them: only inside the one titled conversation.
        decisions.running(screenNodes(true));
        shownReply = decisions.reply(screenNodes(true));
        pending = decisions.replyPending(screenNodes(true));
        decisions.dialogs(screenNodes(true));
      } catch (error) {
        return { error: error.message };
      }
      // olderHidden: presses of Load older messages before the run's own message shows.
      if (state.olderHidden > 0 && own !== undefined) own = false;
      // unmarkedReads: reads after Send that redraw without the run's message.
      if (state.sent && state.unmarkedReads > 0 && own !== undefined) {
        state.unmarkedReads -= 1;
        own = false;
      }
      if (state.untitledLeft > 0) state.untitledLeft -= 1;
      const lagging = Boolean(state.sent) && state.lagLeft > 0;
      if (lagging) state.lagLeft -= 1;
      const found = state.sent && !lagging && waiting() ? decisions.dialogs(screenNodes(true))[0] : null;
      const dialog = found ? { question: found.question, options: [...found.options], permission: found.permission } : null;
      const running = Boolean(state.sent) && !lagging && !dialog && (state.stuck || state.runningPolls > 0);
      if (running && !state.stuck) state.runningPolls -= 1;
      let reply = null;
      if (lagging || dialog) reply = state.replyBeforeDialog ?? null;
      else if (state.sent && !running) reply = state.imageReply ? shownReply : currentReply();
      // agentError: the app shows an error where the reply goes.
      if (state.sent && !running && state.agentError) reply = null;
      // stepOnlyPolls: snapshots once the run stops that show only the turn's
      // steps (2.38), read as desktop-ax.js reads them, before its reply or error.
      let agentError = state.sent && !running ? state.agentError ?? null : null;
      if (state.sent && !running && !lagging && !dialog && state.stepOnlyPolls > 0) {
        state.stepOnlyPolls -= 1;
        state.stepOnlyShown = (state.stepOnlyShown ?? 0) + 1;
        state.stepOnlyNow = true;
        try {
          reply = decisions.reply(screenNodes(true));
          agentError = decisions.agentError(screenNodes(true));
          pending = decisions.replyPending(screenNodes(true));
        } finally {
          delete state.stepOnlyNow;
        }
      }
      return {
        labels: Object.fromEntries(LABELS.map((label) => [label, label !== state.missingLabel])),
        preset: running ? null : state.preset,
        model: state.model,
        agent_error: agentError,
        branch: state.branch ?? null,
        // quotaBannerModels: models the app shows its quota banner for.
        quota_banner: state.quotaBanner ?? (state.quotaBannerModels?.includes(state.model) ? { text: 'Baseline model quota reached', refresh: '11/29/2026, 1:56:58 AM' } : null),
        project: shownProject(),
        location: shownLocation(),
        title: shownTitle,
        running: running || Boolean(dialog) || Boolean(!state.sent && state.earlier?.running),
        sendable: !running && !dialog,
        dialog,
        reply,
        pending,
        ...(own === undefined ? {} : { own }),
      };
    }
    // choose-model: the app's model menu (models: [{ name, effort }]).
    case 'choose-model': {
      const models = state.models ?? [{ name: 'Gemini 3.8 Flash', effort: 'Medium' }, { name: 'Gemini 4 Argon', effort: 'Medium' }, { name: 'Claude Opus 5.5', effort: 'Medium' }, { name: 'GPT-OSS 120B (Medium)', effort: null }];
      // As desktop-ax.js: only while the untitled new conversation is on screen.
      if (!args[0]) return { error: 'usage: the expected conversation title is required' };
      if (title() !== args[0]) return { error: 'other_conversation' };
      let chosen = null;
      if (args[1] || args[2]) {
        try {
          chosen = decisions.chooseModelItem(models, args[1] || state.model, args[2]);
        } catch (error) {
          return { error: error.message };
        }
        state.model = chosen.effort ? `${chosen.name} ${chosen.effort}` : chosen.name;
      }
      return { ok: true, current: state.model, model: chosen?.name ?? null, effort: chosen?.effort ?? null, models };
    }
    case 'new-conversation':
      // A later run in the same fake app starts a fresh conversation.
      if (state.sent) {
        state.sent = false;
        state.composer = null;
        state.polled = 0;
      }
      // notListed: the app does not list the project yet.
      if (state.notListed) return { error: `not_found: project ${args[0]}` };
      if (pickerLayout()) {
        try {
          openWithPicker(args[0]);
        } catch (error) {
          return { error: error.message };
        }
        return { ok: true };
      }
      state.project = args[0];
      delete state.earlier;
      return { ok: true };
    case 'front':
      // frontFails: macOS keeps another app in front.
      if (!state.frontFails) state.frontmost = 'com.google.antigravity';
      return { ok: !state.frontFails };
    case 'restore':
      state.frontmost = args[0];
      return { ok: true };
    case 'paste-input': {
      const input = pick(args[0], 'Message input');
      if (input.error) return { error: input.error };
      // frontLostBeforePaste: another app takes the front between the switch and the paste.
      // A number loses it that many times, then no more.
      if (state.frontLostBeforePaste === true || state.frontLostBeforePaste > 0) {
        state.frontmost = 'com.example.other';
        if (typeof state.frontLostBeforePaste === 'number') state.frontLostBeforePaste -= 1;
        // userWhileAway: state the user changes in the app while the run waits, once.
        if (state.userWhileAway) {
          Object.assign(state, state.userWhileAway);
          delete state.userWhileAway;
        }
      }
      if (state.frontmost !== 'com.google.antigravity') return { error: 'not_frontmost' };
      const value = state.paste ?? state.clipboard;
      if (input.node.rival) state.rivalComposer = value;
      else state.composer = value;
      return { ok: true, landed: Boolean(value) };
    }
    case 'read-input': {
      const input = pick(args[0], 'Message input');
      if (input.error) return { error: input.error };
      // userAtChecks ({ clipboard, frontmost }): the user copies something and
      // switches apps while a paste retry checks the conversation, once.
      if (state.userAtChecks && state.calls.some(([name]) => name === 'paste-input')) {
        Object.assign(state, state.userAtChecks);
        delete state.userAtChecks;
      }
      return { ok: true, value: input.node.rival ? state.rivalComposer : state.composer };
    }
    case 'clear-input': {
      const input = pick(args[0], 'Message input');
      if (input.error) return { error: input.error };
      if (input.node.rival) state.rivalCleared = true;
      else state.cleared = true;
      return { ok: true };
    }
    case 'send': {
      const [expectedTitle, project, nonce] = args;
      if (!project) return { error: 'usage: send <expected title> <project> <run marker>' };
      try {
        decisions.marker(nonce);
      } catch (error) {
        return { error: error.message };
      }
      const button = pick(expectedTitle, 'Send message');
      if (button.error) return { error: button.error };
      if (button.node.rival) {
        state.rivalSent = state.rivalComposer ?? '';
        return { ok: true, title: null };
      }
      // The composer's text becomes the conversation's message.
      state.message = state.composer;
      begin();
      state.untitledLeft = state.untitledPolls ?? 0;
      // The user opens another conversation while the app is still naming the run's.
      state.namingLeft = state.switchDuringNaming ? 1 : 0;
      if (state.onSend) writeFileSync(state.onSend.path, state.onSend.content);
      if (state.sendReturnsNoTitle) return { ok: true, title: null };
      // The naming interval, read a few times as desktop-ax.js send reads it.
      let seen = null;
      for (let read = 0; read < 5; read += 1) {
        const named = decisions.namedConversation(screenNodes(false), expectedTitle, project, nonce);
        if (named?.title) return { ok: true, title: named.title };
        if (named?.refused) return { ok: true, title: null, refused: named.refused };
        if (title() !== expectedTitle) seen = title();
        if (state.namingLeft > 0) {
          state.namingLeft -= 1;
          state.switched = true;
        }
      }
      return seen ? { ok: true, title: null, refused: seen } : { ok: true, title: null };
    }
    case 'answer': {
      const [option, question, expectedTitle, nonce] = args;
      try {
        decisions.chooseAnswer(screenNodes(waiting()), option, question, expectedTitle, nonce);
      } catch (error) {
        return { error: error.message };
      }
      state.answered = option;
      if (option === '1') begin();
      if (state.olderAfterAnswer > 0) state.olderHidden = state.olderAfterAnswer;
      if (state.answerThenCrash) {
        save();
        process.stderr.write('fake bridge crashed after the press\n');
        process.exit(1);
      }
      return { ok: true };
    }
    case 'copy-reply':
      if (!state.sent) return { error: 'not_found: Response actions' };
      try {
        decisions.chooseCopy(screenNodes(false), args[0], args[1]);
      } catch (error) {
        return { error: error.message };
      }
      if (state.copyNoop) return { error: 'copy_unchanged' };
      state.clipboard = currentReply();
      return { ok: true, text: currentReply() };
    // The 2.36 sidebar row of the run's conversation, under its status. Each
    // read counts as a poll of a running task. sidebarUngrouped: no status
    // groups; sidebarLag: reads that still show In Progress after the turn
    // ended; sidebarMissing: the row is not listed (sidebarMissingAfter: once
    // more than that many reads were made); sidebarErrors: reads after Send
    // that fail, as a cut-off tree does.
    case 'sidebar-state': {
      (state.sidebarReads ??= []).push(state.frontmost);
      if (state.sent && state.sidebarErrors > 0) {
        state.sidebarErrors -= 1;
        return { error: 'truncated' };
      }
      const elsewhere = state.shownElsewhere;
      state.shownElsewhere = null;
      const own = title();
      state.shownElsewhere = elsewhere;
      const missing = state.sidebarMissing || (state.sidebarMissingAfter !== undefined && state.sidebarReads.length > state.sidebarMissingAfter);
      if (state.sidebarUngrouped) return { grouped: false, statuses: [] };
      // sidebarMore: the run's row hides behind "See all (N)" until it is
      // pressed (sidebarMoreAfter: only once more than that many reads were made).
      const hides = state.sidebarMoreAfter === undefined || state.sidebarReads.length > state.sidebarMoreAfter;
      if (state.sidebarMore && !state.seeAll && hides) return { grouped: true, statuses: [], more: state.sidebarMore };
      // sidebarRows: statuses of other conversations, keyed "<name>|<project>".
      if (state.sidebarRows?.[`${args[0]}|${args[1]}`]) return { grouped: true, statuses: state.sidebarRows[`${args[0]}|${args[1]}`] };
      // The sidebar lists the conversation by its name, without " - <project> - Antigravity".
      if (missing || !state.sent || `${args[0]} - ${args[1]} - Antigravity` !== own || args[1] !== state.project) return { grouped: true, statuses: [] };
      if (waiting()) return { grouped: true, statuses: ['Blocked'] };
      if (state.stuck) return { grouped: true, statuses: ['In Progress'] };
      if (state.runningPolls > 0) {
        state.runningPolls -= 1;
        return { grouped: true, statuses: ['In Progress'] };
      }
      if (state.sidebarLag > 0) {
        state.sidebarLag -= 1;
        return { grouped: true, statuses: ['In Progress'] };
      }
      return { grouped: true, statuses: ['Idle'] };
    }
    case 'load-older': {
      if (args[0] !== title()) return { error: 'other_conversation' };
      (state.olderPresses ??= 0);
      if (!(state.olderHidden > 0)) return { pressed: false };
      state.olderHidden -= 1;
      state.olderPresses += 1;
      return { pressed: true };
    }
    // archive-row: the run's own row reads Idle once the turn is over; other
    // conversations read as sidebarRows says. archiveFails: the press fails.
    case 'archive-row': {
      const own = state.sent && `${args[0]} - ${args[1]} - Antigravity` === title() && args[1] === state.project ? ['Idle'] : [];
      const rows = state.sidebarRows?.[`${args[0]}|${args[1]}`] ?? own;
      if (state.archiveFails) return { error: 'press_failed: Archive conversation' };
      // An archived conversation leaves the sidebar.
      if (state.archived?.includes(`${args[0]}|${args[1]}`)) return { error: `not_found: sidebar row ${args[0]}` };
      if (rows.length === 0) return { error: `not_found: sidebar row ${args[0]}` };
      if (rows.length > 1) return { error: `several_rows: ${args[0]}` };
      if (rows[0] !== 'Idle') return { error: `not_idle: ${rows[0]}` };
      (state.archived ??= []).push(`${args[0]}|${args[1]}`);
      return { ok: true };
    }
    case 'see-all':
      // seeAllLocked: whether the app lock was held at each call.
      (state.seeAllLocked ??= []).push(existsSync(join(process.env.AGYBIRD_STATE_DIR ?? '', 'desktop.lock')));
      if (!state.sidebarMore || state.seeAll) return { pressed: false };
      state.seeAll = true;
      return { pressed: true, hidden: state.sidebarMore };
    case 'open-row':
      if (state.openRowFails) return { error: 'not_found: sidebar row' };
      // As press() in desktop-ax.js: a whole billing label is never pressed.
      if (decisions.billingControl(args[0])) return { error: 'refused: sidebar row is a billing control' };
      (state.opened ??= 0);
      state.opened += 1;
      if (state.openRowLag > 0 && state.shownElsewhere) state.viewLag = state.openRowLag;
      else state.shownElsewhere = null;
      return { ok: true, rows: 1 };
    case 'stop':
      if (state.olderHidden > 0) return { error: "not_own: the run's own message is not on screen" };
      try {
        decisions.chooseStop(screenNodes(false), args[0], args[1]);
      } catch (error) {
        return { error: error.message };
      }
      if (state.stopFails) return { error: 'press_failed: Stop execution' };
      state.stuck = false;
      state.runningPolls = 0;
      state.stopped = true;
      return { ok: true };
    default:
      return { error: `unknown command: ${command}` };
  }
}
