# Live Desktop Transport Verification — macOS — Antigravity 2.38.0 — 2026-12-08

> **Snapshot, not current behaviour.** This records what was observed on 8 December
> 2026 while adding Antigravity 2.38 support. The automated suite, which drives a
> simulated app, is the current contract.

## Environment and policy

- macOS 26 (Darwin 25.6.0), Node.js 22.
- Antigravity desktop app 2.38.0 (`com.google.antigravity`), auto-updated, signed in; model as set in the app.
- Permissions preset `Turbo`, the user's own setting, unchanged throughout. No run changed where the agent runs, the branch, a model or the preset.
- Accessibility granted to the host app (Claude), which started the runs; the runner sent no keystrokes.
- Project: the repository is the app's `agybird` project.
- Prompts, replies and repository content are not reproduced here.

## What changed in the app (read-only accessibility dumps)

1. The sidebar rows show the conversation's title alone; the project name under each title is gone. A row can no longer be matched to a project from the sidebar.
2. The sidebar groups are `Unread` and `Idle`, each a collapsible heading button; with `Idle` collapsed its rows are not in the tree. `Customize Sidebar` and `Create New Project` pop-ups sit beside the groups.
3. The home view is itself a composer (`Where the agent runs`, `Select project`, and a new `Select Environment` pop-up); one `AXLink "New Conversation"` is still in the sidebar, as on 2.36.
4. An open conversation shows a `Breadcrumb` group with `Project: <name>` and `Conversation: <title>`; the window's web area is still titled `<title> - <project> - Antigravity`.
5. A short conversation shows `No more older messages, showing N of N` where a long one shows `Load older messages`.

## Results

| Run | Through | Result | Time |
| --- | --- | --- | --- |
| Read task, reply `READY`, on `main` (0.4.9) with `AGYBIRD_DESKTOP_ALLOW_VERSION=1` | `scripts/desktop.mjs` | Project picked, branch `main` read, pasted and sent; the app answered. The run then found no sidebar row of its conversation for 3 reads (finding 1), stopped watching, ended `error` and kept the lock for the app. | under 1 min |
| Read task, reply `READY`, with the fix | `scripts/desktop.mjs` | `success`, response `READY`, `changed_files` empty, Turbo warning only. The lock the first run kept was freed by evidence (its conversation shown with its marker and no run). | under 1 min |
| Read task that reads `package.json` with the file tool | `scripts/desktop.mjs` | `success`, the version through Copy, `changed_files` empty; the turn ran with a tool step and was decided by on-screen polling. | under 1 min |

In every run the clipboard and the app in front before the run were restored, and `~/.agybird/desktop.lock` was gone afterwards, except after the first run, as described.

## Findings fixed during the check

1. A sidebar in which no row names its project now counts as ungrouped, so the run keeps its conversation on screen under the lock and decides the turn by on-screen polling, as before 2.36. On 2.38 desktop runs therefore no longer go in parallel: a second run waits for the lock.
2. `TESTED_VERSION` covers 2.38.x.

## Observed, not changed

- As on 2.36, the reply the app's Copy button writes includes its tool-step lines (`Analyzed <file>`) before the answer.
- A caller reported `not_found: New Conversation` on 2.38 earlier the same day; in every view read here the link was present. A view without the sidebar (collapsed with `Toggle Sidebar`) would show none; the run fails closed there with nothing pasted.

## Not checked live

- Parallel desktop runs, `archive` and `archive-finished` on 2.38: both need sidebar rows matched to a project, which 2.38 does not show. Archiving finds no row and archives nothing.
- Cancelling a running 2.38 task, a permission prompt and its approval, an agent question, a model or effort change, and a quota banner on 2.38.
