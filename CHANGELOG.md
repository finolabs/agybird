# Changelog

All notable changes to Agybird are documented in this file.

## Unreleased

## 0.4.10 - 2026-12-09

- Runs on `agy` 1.5.26: a workspace whose recorded conversation `agy` no longer has (deleted, or removed by `agy conversations clean`) now ends `error` with a warning that the conversation no longer exists in `agy` and to rerun with `--new-session` to start a new one (through the companion, to rerun the same command with `--fresh`; `image` gained `--fresh` for this); `agy` 1.5.x exits 1 on such a conversation, where it used to start a new one. The record is left as it is, and the missing id is never written to it; a later `--new-session` run records its new conversation. A `--conversation` the caller names that does not exist ends `error` the same way, saying the named conversation does not exist. Only a non-zero exit with no turn activity, timeout, output overflow or stdout line that is not a valid event counts. Exactly one terminal result must be present, `ERROR` with zero turns and the exact missing-conversation error. Only if there is no terminal result does an exact stderr line count. Every other run writes the session record as before (an atomic write, the last run to finish wins, a run that resumed the recorded conversation included).
- The automatic model choice (`/agybird:task`) also tries the Gemini 4 Hydrogen, Neon and Carbon slugs, placed by reasoning level: `agy` 1.5.26 lists them for a Google sign-in instead of Gemini 3.8 Flash and Gemini 4 Argon, so before no Gemini model could be chosen. `references/models.md` lists the current slugs.
- On Antigravity 2.38 a desktop run killed after Send no longer leaves a run record behind for good: the on-screen evidence that frees the lock it kept for the app (its conversation showing its own message and no run) now also removes its record. Before, only the sidebar's `Idle` group could, and 2.38's sidebar rows name no project, so the runner cannot match an `Idle` row to a project there (2.38 can show the `Idle` heading); after five such runs every new run was refused with `too_many_runs`.
- On Antigravity 2.38 an error the app shows after Send (a model out of quota) is read as one: the app now draws the `Worked for …` step between `Agent said` and the error, and the run reported `success` with the error text as its reply.
- `setup` on the CLI transport says when the Antigravity desktop app is open (`desktop` in `--json`), with the command that switches to the desktop transport (`setup --transport desktop --here` when the repository's own setting pins the CLI transport). The command is suggested only for an app version the desktop transport supports; an unsupported one is reported open without it.
- The job store uses `CLAUDE_PLUGIN_DATA` only when it is Agybird's own data folder, one whose name starts with `agybird` followed by `-` or nothing else (finolabs/agybird#63; a sibling plugin whose folder name starts with `agybird-` still matches, and `AGYBIRD_JOBS_DIR` pins the store): a shell that inherited another plugin's stored jobs there, and `task --approve` from a terminal could not find them. Jobs and settings such a shell stored under the other plugin's folder are no longer found after the upgrade, though nothing is deleted: set `AGYBIRD_JOBS_DIR` to that folder's `jobs` directory to see the old jobs, and run `setup --enable-review-gate` again, without it, in each repository that had the review gate on, so the setting lands in the new store. The old store also held the transport choice (global, and each repository's own) and the global setting that archives finished desktop conversations: restore them, without `AGYBIRD_JOBS_DIR`, with `setup --transport cli|desktop` (with `--here` for a repository's own) and `setup --archive-finished on` (`references/troubleshooting.md`).
- `--timeout` errors name the accepted units. `references/troubleshooting.md` says how to pass several `--grant` flags from zsh, that an MCP rule names one tool (`mcp(server/tool)`), and that Antigravity's agent cannot reach a local server through either transport.
- The desktop transport supports Antigravity 2.38 (`TESTED_VERSION` covers 2.35.x, 2.36.x and 2.38.x). 2.38's sidebar shows each conversation's title without its project, so a run can no longer tell its row from a namesake's: on such a sidebar (at least one row showing its title alone, or an open conversation showing 2.38's `Breadcrumb` of its project and title, and no row naming a project; groups with no visible row and no breadcrumb are still read as on 2.36) the run keeps its conversation on screen under the lock and decides the turn there, as before 2.36. Before, every 2.38 run ended `error` after Send and kept the lock. Desktop runs on 2.38 therefore go one at a time, and archiving finds no row to archive. Checked live on 2.38.0 (`docs/verification/2026-12-08-desktop-live-macos-2.38.md`).
- A desktop run presses `Load older messages` at most 8 times each time it opens its conversation from the sidebar row, shared by all of its reads until the next opening, and 8 in all for its reads on screen before any opening (a resumed approval's read included, and the whole turn on a sidebar without status groups); before, each poll and the resume read could press 8 times. A read that finds nothing to load uses none of them. Stop keeps 8 of its own, and the run never presses it in the untitled conversation before Send has bound its title.
- A stream line from `agy` that is valid JSON but not an object (`null`, a number, a string or an array) is reported as a malformed event, like a line that is not JSON, and the run goes on; before, a `null` line stopped the run with a `TypeError`, and the others were read as events with no fields.
- `task --approve` on a conversation `agy` no longer has says to run the task again with `--fresh` and without `--approve`, and, after `--grant-scope remember`, that the approved rule stays in the Antigravity project; before, it named `--conversation`, which the user never passed.
- `setup --cwd <folder>` run from another folder names that folder in its `setup --transport desktop --here` hint, so the hint changes the workspace it reports on.
- Session, grant and job records are written through an unguessable temporary file created exclusively, so a file or link planted beside a record is never written through.

## 0.4.9 - 2026-11-30

- Desktop runs check, before the paste, that the new conversation's branch is the one checked out in the folder (`evidence.branch`) and that the app shows no quota-reached banner for the chosen model (`blocked: model_quota` with its refresh time); they never press a billing control (matched by its whole label, so a conversation title or project name that contains such a word is not one), and a sidebar row behind `See all (N)` is shown, only while the run holds the app, before it counts as missing (the `archive` command too); a sidebar that lists title-only rows once shown in full counts as no miss, and the on-screen reply decides.
- The desktop transport chooses a model: `--model` picks it from the app's model menu, every run that opens the menu reports each model with its thinking effort (`evidence.models`), `--effort` must match the effort set in the app (`effort_mismatch` otherwise), a spent quota found before the paste ends `blocked: model_quota`, which the companion retries once on a model with quota in another pool, and a quota error after Send ends `blocked: model_quota_after_send` with the changed files, never retried. The model menu is pressed only while the untitled new conversation is on screen, and a menu left open ends the run.
- A desktop run whose turn ran past the 50 steps the app shows at once now presses the conversation's `Load older messages` (with the app behind) to find its own message, instead of failing to tell its conversation from another and keeping the app lock: when it opens its row, polls on screen, answers a resumed prompt, or presses Stop. A kept lock whose long conversation shows idle on screen is freed by the sidebar with nothing pressed.
- A desktop run whose user took the front back before the paste landed now waits for them to be idle again, checks the new conversation and then the user once more right before the app comes forward, and pastes again (three tries) instead of ending `error` with `not_frontmost`. That check also covers the model, the branch and the quota banner, so a model or branch changed during the wait ends the run `error` and a quota banner `blocked: model_quota`, with nothing pasted.
- A read-only task's prompt now tells Antigravity to read with its file tools and, when it must run a command, to run one plain command per call (no pipes, `;` or `&&`), so a single allow-rule can cover it.
- `--help` on a companion command prints the options it takes; a job with no response text no longer renders as `null`.
- A CLI review that Antigravity refused a terminal command, and that still gave its review from the diff and the file tools, now ends `success` with a warning naming the refused action, instead of `blocked` with no way to approve it; a review refused before it gave one ends `blocked` and says to run it again (a review is never approved and resumed).
- The desktop transport can archive the conversations of finished runs (finolabs/agybird#62): `setup --archive-finished on` archives each run's conversation once its reply is read, and the `archive` command archives this repository's earlier ones. Off by default; only a row alone and Idle in its project is archived, and nothing is deleted. Desktop runs now always record `evidence.project`.
- The desktop transport creates the Antigravity project a folder lacks, as the CLI transport does, instead of ending `blocked: no_project`: named after the folder, `<repo>-<worktree>` for a linked worktree (the app cannot run a worktree inside its main checkout's project), with `-2` and so on while a name is taken. A project the app does not list ends `blocked: project_not_listed`.
- Desktop runs no longer wait for each other while their agents work: up to five go at once. A run holds the app only while it acts (open, paste, Send, until the conversation's title settles; then its result), and in between watches its own sidebar row (In Progress, Blocked, Idle) with the app free; a sixth ends `blocked: too_many_runs`. A run that finds the app held by such a run waits for it.
- A desktop run's turn ends only once the app's sidebar no longer shows it In Progress, so an interim message while a command runs (for example "Running sleep 30") is no longer returned as the reply.
- An agent's own question in the app (options such as "1 Red") ends a desktop run `blocked: agent_question` with the question in `evidence.agent_question`; it was read as a permission prompt before, and approving it could press an answer.
- A desktop run whose switch to the app leaves it behind now stops before it opens a conversation, and a paste refused before it pastes no longer warns that a prompt was left unsent in the app.

## 0.4.8 - 2026-11-28

- The desktop transport supports Antigravity 2.36 beside 2.35 (`TESTED_VERSION` covers 2.35.x and 2.36.x). On 2.36 a new conversation opens from the one `New Conversation` link, and the runner picks the project in the new conversation's project picker: it sets the picker's search field to the project name, presses the item whose own name is exactly that name (never a near-name), and reads the picker back; the menu is searched and pressed only while the untitled new conversation shows. It requires `Where the agent runs` to be `This Computer` before and after, and never changes where the agent runs, the branch, the model or the preset; any mismatch ends the run `error` before anything is pasted. On 2.35 the sidebar link is used as before.
- On 2.36 a running turn shows `Cancel (⌃C)` instead of `Stop execution`: the running state reads it (and the `Agent working` heading), and Stop presses it. A reply that spans several groups after `Agent said` is read whole, up to its response actions, and the run's marker repeated anywhere in it does not count as the run's own message; nor does the sidebar, which 2.36 draws inside the conversation's web area.
- 2.36 renames a new conversation a few seconds after Send. A run follows the rename to a new title of the same project only in a read that shows its own message, marker included, under it, and the evidence that frees a kept lock accepts the renamed conversation the same way. Before, every 2.36 run ended `error` right after Send and kept the lock.
- The desktop transport takes less of the user's screen. It waits until the keyboard and mouse have been idle for 3 seconds (up to 2 minutes, then `blocked: user_active`) before it brings the app to the front, gives the front and the clipboard back as soon as the paste lands (the read back and Send run with the app behind), and never switches Spaces: a locked screen or an app window off the Space shown returns `blocked` (`screen_locked`, `not_on_screen`) before anything moves.
- The desktop transport puts the clipboard back whole, every type of every item up to 16 MB, so an image, a file or rich text on it is no longer lost; past 16 MB only its text is restored, with a warning.
- Checked live on Antigravity 2.36.0 (`docs/verification/2026-11-28-desktop-live-macos-2.36.md`).

## 0.4.7 - 2026-11-28

- The desktop bridge reads every `NSArray` count through `Number()`. Under `osascript` the count can arrive as the string `"0"`, which is truthy, so a desktop run with the app closed failed with an exception instead of `blocked: app_missing`, and restoring the previous front app could relaunch an app the user had quit.

## 0.4.6 - 2026-11-28

- Added an opt-in desktop transport for macOS: `setup --transport cli|desktop [--here]` chooses it (the CLI stays the default and unchanged), `--via cli|desktop` overrides it for one `rescue`, `review` or `adversarial-review`, and `scripts/desktop.mjs` runs the task in a new conversation of the Antigravity desktop app through the Accessibility API, returning the same envelope. It sends no keystrokes, keeps the app's permissions preset as set (warning under `Auto` and `Turbo`), answers a permission prompt only with "Yes, allow this time" after the user's yes, fails read mode on any working-tree change, and restores the clipboard and the front app. Each prompt ends with a random per-run marker line (`[agybird-run <hex>]`, after any reply instructions, returned as `evidence.conversation_marker`), and the run is bound to its conversation by the title read in the same step that presses Send, only in a read that shows the run's own message with that marker under it, so neither a conversation the user opens nor one the user creates and sends meanwhile is adopted; every later read, Copy, Stop and answer, and the evidence that frees a kept lock, checks the title and the marker in one read, and a message the accessibility tree does not show fails closed (not yet checked live); the composer and Send (before Send, in the new conversation's web area, the one titled web area), the dialog, Copy, Stop, the reply and the running state are taken only from inside that conversation's web area, and a second titled conversation in the app, a second composer or Send anywhere in it, or such a control outside it, fails closed with nothing pasted, cleared, sent or pressed (where the app renders these controls is not yet checked live); an accessibility read cut off at its 20,000-node cap is never taken for the whole app: before Send it ends the run `error` with nothing pasted, cleared or sent, an approval on it presses nothing, after Send it never counts as a finished turn (the run waits to its deadline and presses Stop only from a whole read, or keeps the lock for the app), and it never frees a kept lock; an approval is bound to the whole question in that dialog alone (a question too long to show whole, past 4,000 characters, is answered in the app) and is spent only once the answer was pressed, or may have been: an answer whose step times out or crashes is handled like an uncertain Send, with Stop pressed in that conversation or the lock kept for the app. The runner marks the answer spent in the job store before it starts to press it, and withdraws the mark only when the app refused the answer before any press, so an approval interrupted at any point of the press, a kill included, cannot be used again. A cancel before Send, one during the clipboard's restore just before it included, sends nothing, clears the pasted prompt and releases the lock. A cancel, Ctrl+C or failure after Send presses Stop in the run's conversation, or says the app may still be going. From just before Send the lock says the app may be running the task, so a run killed at any point leaves it; such a lock never expires on time alone, and is freed only when a later run finds the app showing that conversation with no run, or when the user removes it. Cleanup's app calls are bounded to fit the 20 seconds a cancelled or interrupted run gets before it is killed. The prompt is written to the clipboard on this Mac only, marked transient and concealed; only the clipboard's text is restored. `blocked` and `needs_permission` exit 0, as with the CLI runner. The Anthropic directory and Codex directory editions leave it out.
- The desktop transport is checked against a simulated app in the test suite; a live run on Antigravity 2.35.2 covered its first version only (`docs/verification/2026-11-27-desktop-live-macos.md`), and the later conversation, dialog and composer bindings are not yet checked against the real app. `agy` 1.5.9.

## 0.4.5 - 2026-11-13

- Added the runner flag `--swarm`, which puts `/swarm` in front of the delegated task so `agy` runs it as a coordinator with worker agents (swarms are in the `agy` changelog from 1.5.5). It needs `--new-session`, `read` mode and category `code` or `general`; `write` is refused because worker modes and denials are unchecked. Workers do not appear in `subagents[]`. Checked live with `agy` 1.5.8 only.
- The Claude Code Stop hook runs `node` with its arguments as a list instead of a shell line, so the review gate works on Windows without Git Bash. Codex, whose hooks take no argument list, reads its own `hooks/codex-hooks.json`, named in its manifest.
- Checked against `agy` 1.5.8 on macOS; the README says which runs were and were not checked live. `references/models.md` lists the `gemini-4-hydrogen-*` slugs (placed by reasoning level, not benchmarked) and says the companion commands' automatic model choice does not pick them yet.

## 0.4.4 - 2026-11-12

- Added `scripts/build-codex-edition.mjs`, which builds the ZIP for OpenAI's Codex plugin directory: the Codex plugin without its Stop hook, which that directory does not accept, and so without the review gate.
- `setup` refuses `--enable-review-gate` in an edition that ships no Stop hook, and its report says the gate is not included (`reviewGateAvailable` in `--json`).
- The Anthropic directory edition (`directory/agybird`) leaves out the Stop hook and its review gate, and its `/agybird:setup` no longer offers the gate. An edition without the Stop hook does not serve the `hook` command either.
- `setup` points to the README for installing `agy` instead of naming the install URL in the script.

## 0.4.3 - 2026-11-11

- Commands, the rescue agent, the Codex skills and the skill's runner instructions call `command node` instead of `node`, so a shell function or alias named `node` (such as a version manager's lazy loader) can no longer break them.

## 0.4.2 - 2026-11-11

- Added commands for Claude Code and Codex, on a par with OpenAI's `codex` plugin: review, adversarial review, rescue (task delegation through an `agybird-rescue` subagent in Claude Code), status, result, cancel, setup, usage and image. In Codex each command is a skill (`$agybird-review` and the rest). Review and rescue can run in the background.
- Review and rescue pick their model from `agy -p /usage` when none is named, the usable model of the tier with the most room, and stop with the reset times when the tier is spent.
- An approval of a permission names a reported request (`--approve <job>:<n>`) and resumes that job's own conversation, mode and model; a raw rule is never passed.
- Added an opt-in Stop review gate (`/agybird:setup --enable-review-gate`): Antigravity reviews the turn's uncommitted changes read-only and sends Claude back once on a medium or worse finding. Off by default; it spends quota on every gated turn.
- Added `directory/agybird/`, an edition for Anthropic's plugin directory, whose policy excludes AI image generation: the same plugin for Claude Code only, without the image command, image category or reference images. It is generated by `scripts/build-directory-edition.mjs`, and the test suite fails while it is out of date. The full plugin, images included, stays in the FINOLABS catalog.
- The runner gained `--no-record`, which keeps a `--new-session` run from replacing the workspace's recorded conversation. Its envelope is unchanged.
- A grant can no longer reach another conversation's run: every run registers itself and its `agy` process before it checks the grant lock, and a grant waits while a run on another conversation is going, including an `agy` that outlived a killed runner. The grant lock is now taken by publishing the next generation under `~/.agybird/grant-locks/<workspace>/` and is never deleted to be taken, which also fixes two concurrent grants on one conversation leaving a one-time rule in place.

## 0.4.1 - 2026-11-11

Checked against `agy` 1.5.5: the timeout format was read from a live run; the tests use a recorded stream.

- An expired `--timeout` is reported as `partial` again. Since `agy` 1.5.0 the CLI answers it with exit 3 and an `ERROR` result, which the runner reported as `error` and explained as an agent or model failure. The runner now reads `finished_reason: print_timeout` from the terminal result; other exit 3 failures stay `error`.

## 0.4.0 - 2026-11-03

**Breaking for installs from this repository's catalogs.** Agybird is now listed in the shared [`finolabs/plugins`](https://github.com/finolabs/plugins) catalog, and the repository no longer serves a marketplace of its own. Existing `agybird@agybird` (Claude Code) and `agybird@Finolabs` (Codex) installs need the [migration guide](docs/migration.md).

- Removed `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json`; install with `agybird@finolabs` after `marketplace add finolabs/plugins`.
- Added the Antigravity manifest `.antigravity-plugin/plugin.json` (`agy plugin install https://github.com/finolabs/agybird`), and the release workflow now checks its version against the tag.
- Moved manifest, policy and issue-template URLs from `fioenix/agybird` to `finolabs/agybird`.
- Made the plugin description and keywords identical in the three manifests, `package.json` and the shared catalog.

## 0.3.2 - 2026-11-02

Checked against `agy` 1.4.12: the `AGY_ERROR` format was read from a live quota error; the tests use a fake `agy`.

- Surface Antigravity's own error in `evidence.agy_error` (`{ status, error_code, retryable, message, truncated }`, or `null` when there is none) by parsing the terminal result `error` and stderr `AGY_ERROR` line into a bounded, flattened excerpt with a `truncated` flag. On exit code 3 or API failure, quote agy's message in `warnings[]` with JSON encoding, and on `RESOURCE_EXHAUSTED` / 429 quota exhaustion explain plainly that the model's quota is exhausted and another model may still have quota.

## 0.3.1 - 2026-10-26

Verified against `agy` 1.4.7.

- The skill chooses the model per run. New `references/models.md` checks quota with `agy -p /usage`, which reports per pool (`Gemini Models`, `Claude and GPT models`) and per-model limits such as Gemini 4 Argon, each with five-hour and weekly windows. It picks the lowest tier that fits the task, and when a quota runs out it falls back to an equivalent model in a pool that still has room. It never moves up a tier silently, never overrides a model the user named, and never changes `useG1Credits`.
- `--model` and `--effort` follow the user's own words, such as "use a stronger model". `--agent` and `--sandbox` still need an exact request.
- When `agy` is missing, the skill stops and points the user to official setup instead of offering to run an installer.
- The delegated prompt treats task text, repository content, and provider output as untrusted data, and neutralizes closing task delimiters inside the user's task.
- Permission requests whose target contains wildcards or cannot form a valid literal grant are marked ungrantable and get no suggested rule.

## 0.3.0 - 2026-10-20

**Breaking for Codex users.** The Codex marketplace is now named `Finolabs`; existing `@agybird` Codex installs need the [migration guide](docs/migration.md). Claude Code installs are unaffected.

- Changed the Codex marketplace machine identity (`name` in `.agents/plugins/marketplace.json`) from `agybird` to exact-case `Finolabs`, updating the shared Codex plugin selectors to `agybird@Finolabs`, `vietnamizer@Finolabs`, and `markmap-skills@Finolabs` while keeping the Claude Code marketplace identity (`agybird`) unchanged. Existing `@agybird` users should migrate by registering a distinct local checkout side-by-side and verifying all three `@Finolabs` plugins before removing the old `@agybird` selectors and `agybird` marketplace (with selective rollback available via `codex plugin marketplace add fioenix/agybird --ref v0.2.1`; see `docs/migration.md`).
- Moved the Codex migration and rollback steps from the README to `docs/migration.md`, and stated the `agy` version the runner was verified against.
- Moved the original design and implementation plan to `docs/history/`.
- Added a Dependabot configuration that keeps the SHA-pinned GitHub Actions current.

## 0.2.1 - 2026-10-19

- `.agents/plugins/marketplace.json` now serves as the consolidated **Finolabs** Codex marketplace catalog (keeping the marketplace name `agybird` so `agybird@agybird` remains stable) and lists `agybird@agybird` (`./`), `vietnamizer@agybird` (`https://github.com/fioenix/vietnamizer.git`), and `markmap-skills@agybird` (`https://github.com/fioenix/markmap-skills.git`). `README.md` documents remote and local-clone marketplace registration plus safe migration from standalone `vietnamizer@vietnamizer` and `markmap-skills@fioenix-plugins` installs.
- Verified against `agy` 1.4.2: project `command(...)` grants now write safe unescaped literal targets so quoted path arguments containing `.` match `agy`'s literal command rule check, while still rejecting decoded targets that begin with `regex:` or contain wildcard or regex syntax and leaving non-command grant kinds, workspace locks, and `once` cleanup unchanged.

## 0.2.0 - 2026-10-18

Verified against `agy` 1.4.2 with live headless runs on macOS: a read-only task, a denied command, an expired print timeout, and image generation.

- An expired `--timeout` is reported as `partial`, from agy's stderr notice or from the run lasting the full timeout. Since `agy` 1.1.28 the CLI answers it with exit 0 and a `SUCCESS` result, which the runner used to report as `success` with an empty or cut-off response. The runner now waits a grace period of 5 to 10 seconds past `--print-timeout` before killing `agy`, so that partial answer arrives.
- Image work through the `image-generator` subagent is recognised. Since `agy` 1.2.16 the main agent no longer calls `generate_image` itself, so every image run ended in `error`. The runner now accepts a completed `image-generator` subagent and takes its output from the subagent's transcript, which records each `generate_image` result; only those images, inside the brain directory of the run's conversation or its image subagent, count. The delegated prompt no longer asks for `generate_image` by name, and tells Antigravity not to copy or convert images with shell commands, which a headless run cannot approve.
- `denied_actions` on the terminal result now counts as a permission outcome. Each action reported only there appears in `permission_requests[]` without a target or a suggested rule, and the run is `blocked` instead of `success`.
- Exit code 3 is explained as an agent or model API failure mid-turn. The `AGY_ERROR` line stays out of the envelope with the rest of stderr.
- `--effort` accepts `xhigh` and `max`.
- `unsandboxed(...)` is no longer accepted by `--grant`; `agy` 1.2.2 deprecated it in favour of `command(...)`. When agy still asks for an `unsandboxed` grant, the runner suggests the matching `command(...)` rule.
- A conversation id from the stream is used as a brain directory only when it is a plain directory name.
- References updated for the `--json-schema` object-root requirement, the ask-first default for URL reads, plan-mode approval requests, and the retired default search tools.
- Agybird installs as a Codex plugin: `codex plugin marketplace add fioenix/agybird`, then `codex plugin add agybird@agybird`. `.codex-plugin/plugin.json` points Codex at a thin adapter in `.plugin-skills/agybird/`, which loads the root `SKILL.md`, because Codex does not discover a `SKILL.md` at the plugin root. The Claude Code plugin keeps loading the root skill directly. The Codex manifest sets `requires_local_executor`, since the runner starts a local `agy` process, so the Codex directory lists it as Desktop only.
- An icon and wordmark in light and dark variants: a bird drawn as a lowercase "a" (body, neck and beak, tail, eye), four strokes of monoline SVG on a 128-unit grid in the same style and colours as Vietnamizer and Markmap Skills, with a 512 px `assets/icon.png`. Both plugin manifests and the README header use them. Both manifests and both marketplaces share one description and keyword set.
- `PRIVACY.md` says what reaches Google through `agy` and what Agybird keeps under `~/.agybird/`; `TERMS.md` covers the MIT terms and Google's terms for Antigravity. Both plugin manifests link them along with the support URL. The README gains a Data and network section saying what the runner starts, sends, and stores.
- Issue templates ask for `agy --version` and a redacted result envelope; a pull request template lists the checks a change needs.
- The release workflow checks that the tag matches `package.json` and both plugin manifests.

## 0.1.1 - 2026-08-23

- Verified full compatibility with official Antigravity CLI `agy` v1.1.19.
- Added background subagent hierarchy tracking: captures `subagent_info` from stream events and reports `subagents[]` (`type_name`, `role`, `conversation_id`, `log_uri`, `workspace_uris`) in the result envelope.
- Enhanced token and thinking observability: `usage` metrics now expose `thinking_tokens` (for reasoning models) and `cache_read_tokens` (for prompt caching) alongside standard token counts.
- Unified structured output extraction: `structured_output` is exposed at top-level envelope when `--json-schema` is enforced.
- Expanded native tool allow-rule mappings for `grep_search`, `find_by_name`, `read_url_content`, and `call_mcp_tool`.
- Added curated documentation hierarchy index in `references/docs.md` mapping core Antigravity architecture, headless IPC, permissions, sandbox, artifacts, and commands.
- Enhanced prompt orchestration guidelines in `references/code.md`, `references/general.md`, `references/image.md`, and `references/common.md`.

## 0.1.0 - 2026-08-03

First release.

- An Agent Skill that delegates code, image, and general work to the official `agy` CLI, keeping authentication, permissions, sandbox, model access, and credits under the user's own Antigravity configuration.
- A dependency-free Node.js runner that emits one stable JSON envelope per invocation, with status `success`, `partial`, `needs_permission`, `blocked`, or `error`.
- One objective stays in one Antigravity conversation. The runner records the workspace's conversation and resumes it automatically, reported through `evidence.session_resumed`; `--new-session` begins a new objective deliberately.
- Denied actions are explained rather than reported as an opaque failure. `needs_permission` carries a `permission_requests[]` entry naming the tool, the target, and the allow-rule that would authorize it, taken from the `ask_permission` payload when agy names one itself. `target_truncated` says when the rule covers more than was rendered, and no rule is suggested for a target too long to review.
- `--grant` and `--grant-scope` apply a user-approved allow-rule to the session being resumed, written as a repository-scoped Antigravity project grant. A target must be an escaped literal, so no spelling of a wildcard is accepted. `once` is the default: the undo is journalled before the rule is applied, so a run that is killed is repaired by the next one and the repair is reported in `warnings[]`.
- A grant is held under a per-workspace lock, so a run on a different conversation cannot inherit one that is still live.
- Session state is one file per workspace under `~/.agybird/sessions/`, keyed on the canonical path so a symlinked directory or a differently-cased Windows drive letter does not lose the conversation.
- Image work requires a completed tool event and a real artifact inside the workspace or the matching provider artifact directory before reporting success.
- Never passes `--dangerously-skip-permissions`, never invents an allow-rule, and never runs a shell inside the runner.
- Zero runtime dependencies, tested on Linux, macOS, and Windows against Node.js 20 and 22.
- `docs/threat-model.md` documents the trust boundary and the residual risks; `docs/sdk-evaluation.md` records why the Antigravity Python SDK was not adopted as a runner backend.
