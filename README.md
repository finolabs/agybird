![Agybird — Delegate work to the Antigravity CLI you already use.](assets/wordmark.svg#gh-light-mode-only)
![Agybird — Delegate work to the Antigravity CLI you already use.](assets/wordmark-dark.svg#gh-dark-mode-only)

<p align="center"><strong>Delegate work to the Antigravity CLI you already use.</strong><br>
Hand code, image generation and general tasks from Claude Code or Codex to the official Google Antigravity CLI (<code>agy</code>), on your own Gemini subscription. Unofficial; not affiliated with Google.</p>

<p align="center">
  <a href="https://github.com/finolabs/agybird/releases/latest"><img src="https://img.shields.io/github/v/release/finolabs/agybird" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/finolabs/agybird" alt="License: MIT"></a>
  <a href="https://github.com/finolabs/agybird/actions/workflows/ci.yml"><img src="https://github.com/finolabs/agybird/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="#as-a-claude-code-plugin"><img src="https://img.shields.io/badge/Claude%20Code-plugin-7FE2CE" alt="Claude Code plugin"></a>
  <a href="#as-a-codex-plugin"><img src="https://img.shields.io/badge/Codex-plugin-7FE2CE" alt="Codex plugin"></a>
  <a href="#as-an-antigravity-plugin"><img src="https://img.shields.io/badge/Antigravity-plugin-7FE2CE" alt="Antigravity plugin"></a>
</p>

<p align="center">
  <img src="docs/assets/banner.png" alt="Banner: Agybird, delegate work to the Antigravity CLI you already use. The prompt &quot;Use agy to review this repo, read-only, and cite the lines&quot; returns a JSON envelope with status success and evidence.session_resumed true." width="920">
</p>

Agybird is an MIT-licensed Agent Skill that lets Claude Code and Codex delegate work to the official Google Antigravity CLI (`agy`). It uses the user's existing Antigravity authentication and Gemini subscription instead of extracting credentials or calling private APIs.

Agybird is unofficial and is not affiliated with Google.

## What it covers

- **Code:** read-only review or scoped implementation, followed by independent diff and test verification.
- **Image:** new image generation and reference-image editing through Antigravity's built-in `image-generator` subagent and its `generate_image` tool, followed by artifact and visual verification.
- **General:** read-only analysis by default, structured JSON output, or explicit deliverable creation.

This is an Agent Skill, a small local runner and a set of [commands](#commands), not an MCP server. Claude Code or Codex remains the orchestrator; `agy` remains the authenticated provider process.

## Install at a glance

Run the commands for your host, then open a new chat. See [Install](#install) for updates, migration and the plain-skill option.

**Claude Code** (in a terminal):

```bash
claude plugin marketplace add finolabs/plugins
claude plugin install agybird@finolabs
```

**Codex** (in a terminal):

```bash
codex plugin marketplace add finolabs/plugins
codex plugin add agybird@finolabs
```

**Antigravity** (in a terminal):

```bash
agy plugin install https://github.com/finolabs/agybird
```

## Requirements

- Node.js 20 or newer.
- The [official Antigravity CLI](https://antigravity.google/docs/cli/install), installed and authenticated by running `agy` interactively.
- A Google account and Antigravity plan that is eligible for the requested capability.
- Last checked live with `agy` 1.5.26 on macOS (8 December 2026): a read-only run with a file tool and a recorded conversation that `agy` no longer has. With `agy` 1.5.8 (13 November 2026): an expired timeout, a `--json-schema` follow-up resumed with `--conversation`, and a write run in `accept-edits` mode. The commands' review, a task with automatic model choice, usage and the review gate were last checked live with `agy` 1.5.5, and image and permission-grant runs on earlier `agy` releases. In an installed Claude Code only `/agybird:setup` has run so far (0.4.3, through `command node`); the other commands and Codex have not been checked installed. CI runs the suite on Linux, macOS, and Windows against a simulated `agy`, so a newer CLI that changes its JSON stream can break the runner until a release catches up.

The opt-in [desktop transport](#desktop-transport) needs macOS, the Antigravity desktop app (2.35.x, 2.36.x and 2.38.x tested) signed in, and Accessibility granted to the app that runs Agybird; it does not need `agy`.

Google continues to enforce subscription eligibility, quota and credit availability, permissions, sandbox configuration, and generated-content policy. Agybird does not bypass any of them.

## Install

Every install path ships the same skill from the same files. Pick the plugin path for your agent to get versioned updates, or the Skills CLI for a plain skill install.

### As a Claude Code plugin

Agybird is listed in the shared [FINOLABS catalog](https://github.com/finolabs/plugins). Add the catalog, then install the plugin:

```bash
claude plugin marketplace add finolabs/plugins
claude plugin install agybird@finolabs
```

Update the catalog with `claude plugin marketplace update finolabs`. This path requires Claude Code v2.1.142 or newer. This repository no longer hosts its own marketplace, so a plugin installed as `agybird@agybird` gets no further updates: remove it and install `agybird@finolabs`.

### As a Codex plugin

```bash
codex plugin marketplace add finolabs/plugins
codex plugin add agybird@finolabs
```

Start a new session afterwards so the skill loads. Refresh the catalog with `codex plugin marketplace upgrade finolabs`, then run `codex plugin add agybird@finolabs` again. Codex caches each plugin by the version in `.codex-plugin/plugin.json`.

**Installed from the older `Finolabs` catalog (`agybird@Finolabs`)?** That catalog was served from this repository and is gone. Follow the [migration guide](docs/migration.md) before adding `finolabs/plugins`, because both names share one plugin cache folder on macOS.

### As an Antigravity plugin

Antigravity resolves `plugin@marketplace` only for its official marketplace, so install from the repository URL:

```bash
agy plugin install https://github.com/finolabs/agybird
```

Check it with `agy plugin list`. There is no catalog to upgrade from, so run the install command again to pick up a new release.

### As an Agent Skill

Use the interactive installer and select Claude Code, Codex, or both:

```bash
npx skills add finolabs/agybird
```

For an explicit global install into both agents:

```bash
npx skills add finolabs/agybird --global --agent claude-code codex
```

The command uses the open-source [Skills CLI](https://github.com/vercel-labs/skills). Review its prompt before confirming destinations.

## For AI agents: install and set up

You were given this repository's link to install it for the user. Follow these steps in order.

1. **Find your host**: Claude Code, Codex, Antigravity, or another agent that reads Agent Skills.
2. **Confirm with the user before installing.** The install changes their agent configuration for every project, and Agybird runs the user's own `agy` on their Gemini subscription, which spends their quota. Offer the plugin by default and the plain skill as the alternative; install only one of the two, since both together list the skill twice.
3. **Check the requirements**: Node.js 20 or newer, and `agy` installed and signed in (the user runs `agy` once interactively; you never handle their credentials). A user who will use only the opt-in [desktop transport](#desktop-transport) on macOS needs the Antigravity app instead of `agy`.
4. **Check for an existing install**: run `claude plugin list` or `codex plugin list`. If Agybird is installed as `agybird@agybird` or from the older `Finolabs` catalog, stop and ask the user, then follow the [migration guide](docs/migration.md).
5. **Install** with your host's commands:

   | Host | Commands |
   | --- | --- |
   | Claude Code | `claude plugin marketplace add finolabs/plugins`, then `claude plugin install agybird@finolabs` |
   | Codex | `codex plugin marketplace add finolabs/plugins`, then `codex plugin add agybird@finolabs` |
   | Antigravity | `agy plugin install https://github.com/finolabs/agybird` |
   | Other agents | `npx skills add finolabs/agybird` |

6. **Verify** that `claude plugin list`, `codex plugin list` or `agy plugin list` shows `agybird`, and report the output to the user as it is, failures included.
7. **Hand over.** Tell the user to open a new session and run `/agybird:setup` (`$agybird-setup` on Codex) to check `agy` and its sign-in and to choose the transport: the CLI (default) or, on macOS, the desktop app.

Done when the host lists `agybird` and the user knows to open a new session and run setup.

## Use

Agybird triggers only when the request explicitly mentions Agybird, `agy`, Antigravity CLI, or using the Gemini subscription through Antigravity. Examples:

```text
Use agy to review this repository read-only and cite the lines behind each finding.
```

```text
Use my Gemini subscription through Antigravity CLI to generate a minimal blue-bird image, then inspect the artifact visually.
```

```text
Ask agy to summarize docs/ as JSON with summary and risks. Do not write files.
```

The skill chooses a category and invokes `scripts/agybird.mjs` with the prompt on stdin. The runner emits one JSON envelope whose status is `success`, `partial`, `needs_permission`, `blocked`, or `error`.

One objective stays in one Antigravity conversation. The runner records the workspace's conversation and resumes it on the next invocation, so a follow-up continues where the last one stopped instead of paying to rediscover it; `evidence.session_resumed` reports whether that happened, and `--new-session` starts a new objective deliberately.

When headless `agy` denies an action it cannot prompt for, `needs_permission` carries a `permission_requests[]` entry naming the tool, the exact target, and the allow-rule that would authorize it, so the caller can ask the user instead of guessing at configuration. After the user approves, `--grant <rule>` applies it to the session being resumed; `--grant-scope once` (the default) removes it again when the run ends, and a rule left behind by an interrupted run is removed by the next one.

Because Antigravity applies a granted rule to every conversation in that project, a run on a *different* conversation in the same workspace returns `error` while a grant is live, rather than quietly inheriting it. Retry once the other run finishes.

## Commands

The plugin also adds commands that run through `scripts/companion.mjs`. In Claude Code they are slash commands; Codex has no plugin slash commands, so there each one is a skill you call by name.

| Claude Code | Codex | What it does |
| --- | --- | --- |
| `/agybird:review` | `$agybird-review` | Read-only review of the working-tree changes, or of the branch against `--base`, with findings by severity, file and line. |
| `/agybird:adversarial-review` | `$agybird-adversarial-review` | The same scope, but challenging the design, assumptions and tradeoffs. |
| `/agybird:rescue` | `$agybird-rescue` | Hands a task to Antigravity, read-only unless you pass `--write`, resuming the repository's conversation unless `--fresh`. |
| `/agybird:status`, `/agybird:result`, `/agybird:cancel` | `$agybird-status`, `$agybird-result`, `$agybird-cancel` | List, show and stop jobs; review and rescue take `--background`. |
| `/agybird:usage` | `$agybird-usage` | Quota per pool with local reset times, and the model each tier would use now. |
| `/agybird:setup` | `$agybird-setup` | Checks `agy` and its sign-in, switches the review gate for one repository, and chooses the transport: the CLI (default) or the desktop app. |
| `/agybird:image` | `$agybird-image` | Generates an image, or edits `--reference` images, resuming the repository's conversation unless `--fresh`. |

Review and rescue pick their model from Antigravity's own quota report when you name none: the usable model of the tier with the most room. When that tier has no quota left, the command stops and shows the reset times instead of moving to a more expensive tier.

A permission Antigravity asks for is never granted for you. `/agybird:rescue` reads the request from the stored result, asks you, and on a yes resumes the same conversation with that one rule (`--approve <job>:<n>`).

**Review gate.** `/agybird:setup --enable-review-gate` turns on a Stop hook for that repository: when Claude Code ends a turn with uncommitted changes, Antigravity reviews them read-only on a light-tier model, and a finding of medium severity or worse sends Claude back once to fix it or explain. It is off by default, spends quota on every gated turn, never blocks twice in a row, and lets the turn end with a notice when `agy` is missing, out of quota or slower than 12 minutes. Codex runs it only after you review and trust the plugin's hooks.

## Desktop transport

Agybird can also hand work to the Antigravity desktop app instead of `agy`. It is opt-in and macOS only: `/agybird:setup` (or `$agybird-setup`) asks once, with the CLI as the recommended default, and `setup --transport cli|desktop` changes the choice for every repository, or for one with `--here`. `--via cli|desktop` on `rescue`, `review` and `adversarial-review` overrides it for one call. With no choice made, nothing changes.

With `desktop`, the runner `scripts/desktop.mjs` drives the app through the macOS Accessibility API, by JXA under `osascript`, so it works the same from Claude Code, Codex and ZCode and adds no dependency. Each run opens a new conversation in the app's project for the repository (on 2.36 by picking that project, by its exact name, in the new conversation's project picker, and only when the agent runs on This Computer; the branch and preset are left as set, and the model too unless `--model` names one), pastes the task, sends it, waits for the turn to end and copies the reply with the app's own Copy button. It returns the same envelope as the CLI runner, with `evidence.transport: "desktop"`, the app version, the permissions preset and `changed_files`.

- **Before the first run:** grant Accessibility to the app that runs Agybird (System Settings > Privacy & Security > Accessibility) and start a new session. A folder that has no project in the app gets one (named after the folder, or `<repo>-<worktree>` for a linked worktree, with `-2` and so on when the name is taken), as the CLI transport already does. A refused preflight returns `blocked` with a reason such as `not_trusted` or `ambiguous_project`.
- **What it touches:** it waits until the keyboard and mouse have been idle for 3 seconds (up to 2 minutes, then `blocked: user_active`), brings the app to the front only to open the conversation and paste the task (about 4 seconds, and 2 to 4 more when `--model` opens the model menu), then gives the front back to your app (if you take the front back before the paste, it waits for you to be idle again and tries again, up to three times); reading the task back and Send run with the app behind. It never switches Spaces: a locked screen or an app window that is not on the Space shown (another Space, minimized, hidden or full screen) returns `blocked` before anything moves. The clipboard briefly holds the task (kept on this Mac and marked so clipboard managers skip it) and later the reply (as the app's Copy button writes it, unmarked); what it held before is put back whole, every type of every item, up to 16 MB (past that only its text, and the run warns). It sends no keystrokes, never moves the pointer and presses only the app's own controls, never one that spends money or changes the plan (`Enable Overages`, `See Plans`, `Upgrade`, `Buy Credits`). Before the paste it checks that the new conversation's branch is the one checked out in the folder (`error` otherwise, with nothing pasted); when the app shows no branch, or the folder is a detached HEAD or not a git repository, there is nothing to compare and the run goes on, recording the app's branch in `evidence.branch`. A paste that reads back wrong is never sent, and is cleared once you are idle again (or left in the input with a warning). Up to five desktop runs go at once: each holds the app only while it acts on it (opening, pasting and sending; then reading its result), and while its agent works it watches its own row in the app's sidebar (In Progress, Blocked, Idle) with the app free for the others. Antigravity 2.38 no longer shows a row's project in the sidebar, so there a run keeps the app for its whole turn and runs go one at a time.
- **Permissions:** the app's permissions preset (`Request Review`, `Default`, `Auto` or `Turbo`) is yours and is never changed. Under `Auto` and `Turbo` the app may run commands and edit files without asking; the envelope warns, and in read mode any working-tree change turns the run into `error`, which detects a change after the fact but cannot prevent it. Under `Request Review` a prompt in the app ends the run as `needs_permission`; `/agybird:rescue` asks you, and a yes answers "Yes, allow this time" once, after checking the app still shows the same conversation and question, and a no answers Skip there. A wider rule is yours to give in the app. A question the agent itself asks in the app ends the run `blocked: agent_question` with the question; you answer it in the app.
- **Archiving (opt-in):** `/agybird:setup --archive-finished on` makes each desktop run that ended (success, or an error after its reply was read) archive its conversation in the app, so the sidebar does not fill up; `node scripts/companion.mjs archive` does the same for this repository's earlier desktop jobs. A conversation is archived only when its sidebar row is the only one of its title in its project and Idle, never while it runs or waits for you; archived conversations stay in the app, and jobs and results stay in the job store. Nothing is ever deleted.
- **Models and thinking effort:** `--model` picks a model from the app's model menu (a slug such as `claude-sonnet-5-5-medium` or the name the app shows) before the task is pasted, and every run that opens the menu reports each model with the thinking effort set for it in the app (`evidence.models`), so a caller can pick the cheapest that fits. The effort itself is changed only in the app (its submenu opens on hover, which Agybird never drives): `--effort` that differs from the app's setting blocks with `effort_mismatch`. A spent quota found before the paste ends the run `blocked: model_quota`, and the companion runs it once more on the app's model with the most quota left in another pool (read from `agy`'s usage). A quota error after Send ends it `blocked: model_quota_after_send` with the files it changed, and it is never run again: that turn may have done part of the task.
- **Not supported:** image work (it stays on the CLI), changing a model's thinking effort, resuming a conversation, `--swarm`, the review gate and usage. Cancelling a job presses Stop in the app.

Checked live on macOS under `Turbo` with the app 2.35.2 ([record](docs/verification/2026-11-27-desktop-live-macos.md)) and 2.36.0 ([record](docs/verification/2026-11-28-desktop-live-macos-2.36.md), [focus and clipboard](docs/verification/2026-11-28-desktop-quiet-focus.md)) and 2.38.0 ([record](docs/verification/2026-12-08-desktop-live-macos-2.38.md)). The Anthropic directory and Codex directory editions leave the desktop transport out.

## Data and network

Agybird has no server, analytics, or telemetry. The runner starts one local `agy` process per invocation and talks to nothing else: it sends the task on standard input, reads `agy`'s JSON stream, and prints one envelope. Everything `agy` does with the task, including reading workspace files, fetching URLs, and generating images, happens in Google's CLI under the user's own Google account and Antigravity settings. Outside the workspace the runner writes only `~/.agybird/sessions/` (workspace path and conversation id, never prompts or results), small grant lock files under `~/.agybird/grant-locks/` (one per approved grant, marked released when it ends) and a record per running run under `~/.agybird/active-runs/`, with process and conversation ids only. The commands also keep a job store, in the plugin's data folder or `~/.agybird/jobs/`, holding each job's prompt, result and log, a five-minute quota cache, and the review gate switch. Reviews read `git` themselves and send the diff, and the gate also sends Claude's last message of the turn. The desktop transport sends the task through the Antigravity app instead of `agy`, reads only the conversation it started, and keeps the transport choice in the job store, a lock in `~/.agybird/desktop.lock` and one record per desktop run in `~/.agybird/desktop-runs/`; a workspace folder no Antigravity project points at gets a project file in `~/.gemini/config/projects/`, as the CLI transport writes one. See [PRIVACY.md](PRIVACY.md).

## Safety defaults

- Read-only unless the user requests a file-changing outcome.
- No token, keychain, browser-session, or private-endpoint access.
- No shell execution inside the runner and zero runtime dependencies.
- No `--dangerously-skip-permissions`.
- No change to the saved `useG1Credits`, model, effort, agent, or sandbox settings. The model is chosen per run by task and remaining quota; see [model selection](references/models.md).
- Image success requires a completed tool event and a real nonempty artifact in the working directory or the matching Antigravity conversation artifact directory.
- Reviews never let `git` start a program the repository configures: fsmonitor, textconv, external diff and filter drivers are switched off while the diff is collected.
- Commands run only when you call them; the review gate runs only where you switched it on.
- The desktop transport is opt-in, sends no keystrokes, never changes the app's permissions preset, never presses a billing control and approves a prompt only once, after your yes.

See the [threat model](docs/threat-model.md), [security policy](SECURITY.md), and [official Antigravity overview](https://antigravity.google/docs/cli/overview).

## Develop

```bash
npm ci
npm run check
```

`directory/agybird/` is the edition submitted to Anthropic's plugin directory, whose policy excludes AI image generation: the same plugin with every `// agybird:image-start` region removed, and without the Stop hook and its review gate. `node scripts/build-codex-edition.mjs` builds `dist/agybird-codex-<version>.zip` for OpenAI's Codex plugin directory, which does not accept hooks: the Codex plugin without the hook and the gate. It is generated, never edited by hand; run `node scripts/build-directory-edition.mjs` after changing a shared file, and the test suite fails while it is out of date.

Tests use a fake provider process and require no Google credentials. Live tests are manual and must never run in public CI.

The optional live wrapper refuses to spend credits unless `AGYBIRD_LIVE_CONFIRM=1` is set for that invocation. It still preserves the current Antigravity model, sandbox, permissions, and `useG1Credits` setting.

The automated suite is the current contract. Two earlier reports are kept as dated snapshots: [deterministic verification](docs/verification/2026-08-02-simulated.md) and [live macOS verification with `agy` 1.1.9](docs/verification/2026-08-02-live-macos.md). Both predate the permission and session work, so they record a denial as `blocked` where the runner now reports `needs_permission`. They are history, not a description of current behaviour.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities as [SECURITY.md](SECURITY.md) describes.

## License

[MIT](LICENSE). Use of Google Antigravity remains subject to [Google's Antigravity terms](https://antigravity.google/terms). See [PRIVACY.md](PRIVACY.md) for where delegated data goes and [TERMS.md](TERMS.md) for the terms of use.
