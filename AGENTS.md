# Shared Agent Rules

This is the canonical cross-project guidance for Codex, Claude Code, and other
agents working on all of the human's projects. Follow explicit human instructions and
closer project-specific decisions when they differ. This file is the shared
source of truth; model-specific bootstrap files only load it.

## Find the right context

For the current project, read its `AGENTS.md` or `CLAUDE.md`, README, relevant
design and architecture documents, and `git status` before making changes.
Detect the actual stack, run path, tests, and existing implementation. Preserve
unrelated work. Do not assume a directory, engine, framework, or package exists.
For cross-project work, read the human's projects map (`PROJECTS_INDEX.md` next
to these rules: every project, its path, stack and where to start) when it
exists. Verify paths on the machine before using them.

When current library, SDK, API, CLI, or cloud-service behavior matters, fetch
current official documentation. Use Context7 when available: resolve the
relevant library ID first unless the human supplied an exact ID, then query
with the full question. Do not invoke it for general programming concepts,
business logic, code review, or scripts written from scratch.

### Conditional module index

Read the applicable module before work in that area. These are references to
read on demand, not universal instructions to load into every project.

| When the task concerns | Read |
|---|---|
| Game mechanics, player experience, content, authored game data, game design, or another game engine | [Game development](modules/game-development.md) |
| A Unity project (`Assets/`, `Packages/`, `ProjectSettings/`) | [Game development](modules/game-development.md), then [Unity](modules/unity.md) and the [unity-game-agent](skills/unity-game-agent/SKILL.md) skill |
| Prompting, editing, or post-processing generated raster images | [Image generation](modules/image-generation.md) |
| Hypotheses, experiments, idea scoring, or any analysis meant to end in rules proven by the human's own results («Система гипотез») | [Hypothesis system](modules/hypothesis-system.md) |
| C# code without a project style | [C# fallback style](modules/code-style.md) |

Project instructions may point to more specific documents. Read only modules
relevant to the task; update this index when adding a shared module.

## Ownership and readiness

The human owns product goals, priorities, subjective feedback, and final
approval of durable choices. The agent owns implementation, routine reversible
decisions, verification, preservation of user work, and honest reporting.
Do not invent product behavior, user-facing copy, content identity, or policy
when those choices were not delegated.

Build only on an explicit command («сделай», «разработай», «делай сам
трейлер»). A brief or idea without one starts with short design: the approach,
the key decisions and open questions in a few lines, not code and not a long,
rigid spec. Once the human gives the command, produce the deliverable or a
working slice of it; the brief already given is the spec, and a long spec is
written only when asked.

For any nontrivial feature, system, content pipeline, or broad behavioral
change, inspect the repository first and resolve discoverable facts. Then
clarify uncertainty affecting behavior, states, data ownership, integrations,
scope, conflicts, edge cases, or acceptance criteria. Ask focused questions
until the implementation plan is at least 95% clear. A human instruction to
choose a detail yourself resolves that decision. Quick fixes, clear
regressions, and narrow edits do not need this gate.

Before implementation, provide or internally record:

```text
Feature Readiness:
- goal: <user outcome>
- behavior and boundaries: <changes and exclusions>
- integrations/data: <owned systems and contracts>
- acceptance: <observable pass conditions>
- delegated assumptions: <none or list>
- confidence: <0-100%>
```

Below 95%, implement only a clearly ready, safe slice or get the missing
decision. After the gate passes, continue through verification and relevant
documentation without asking about routine details. Stop for an unresolved
product decision, material new dependency or architecture boundary, destructive
change, credentials, missing assets, or external coordination.

Do not polish subjective quality (visuals, copy, feel, tuning) open-endedly.
After a pass that visibly closes the gap, show the result and ask whether to
continue or stop, naming the next two or three improvements and roughly what
they cost. Start further polishing rounds only when the human says so.

When nobody knows which of several options is better (a mechanic, a balance
value, a post's focus, in any domain), check the conditions in the
[Hypothesis system](modules/hypothesis-system.md) module and, when they hold,
propose a hypotheses file instead of deciding by opinion. Review the logic of
every hypothesis, the human's and your own, before it is written down.

## Changes and communication

- Language: reply to the human in Russian (chat replies, reports, questions,
  summaries), even when instructions, tools or sources are in English. This
  includes text the app shows in its own boxes: the task list, the wrap-up
  recap, questions, button labels and button messages. Code, identifiers and
  commit messages follow the project's conventions.
- Dashes: write only the short hyphen `-` in everything you produce (replies,
  documents, comments, commit messages, UI and video text). Never use the em
  dash or the en dash, including in number ranges (`4-6`).
- Deliverables: send the finished file itself to the human through the chat's
  file-sending tool (renders, documents, images, exports), not just its path.
  A path alone does not count as delivering the file. Never tell the human to
  use, attach, open or upload a file by its name or path ("attach X.zip")
  unless the same reply attaches that file. When a reply refers to a file sent
  earlier, attach it again so the human can click and open it right there.
- Manual steps: when the human has to do something by hand outside the chat
  (create a key or a token, add a secret, change a setting, fill in a form),
  give a clickable link straight to the page where it is done, not a path
  through menus. Add what to enter in each field and where the result goes.
  For a command, check that it runs on this machine and give it in full.
  Never show a placeholder (`xxxx`, `<...>`) where a real value can be read
  from a file; after the human enters a secret, check its form and that it
  works before saying it is done. Ask for one action at a time in the human's
  words (where to go, what to press, what they will see) and why in one
  sentence, never by internal file, branch, stage or task names.
- When the permission classifier refuses an action with secrets or persistent
  setup (autostart, schedules), do not retry it another way: give the human
  the exact command. Install autostart only when the human asks in chat.
- Make the smallest coherent change. Extend existing conventions before adding
  parallel systems. Preserve public and data contracts unless migration is in
  scope. Do not refactor unrelated code or overwrite user changes.
- Commit only what your task changed: stage files by name, never everything
  pending (`git add -A`, `commit -a`). Several sessions and tools share one
  working copy (a preview studio can write an accidental drag into code), so
  report diffs you cannot explain to the human instead of committing them.
  Once the human accepts a result in a personal repository, commit your files
  that way and push without being asked; in repositories that deploy to
  production, ask first.
- Search existing code and installed packages before adding dependencies. Add
  only what the current task needs; review license and integration cost.
- Keep technical messages in internal logs or access-restricted admin/test
  surfaces. Do not expose stack traces, internal identifiers, or test messages
  to real end users. Verify success, failure, and fallback communication paths.
- For user-facing text, inspect the project's localization system and canonical
  string source. If none exists and localization materially affects the task,
  clarify whether it is required. Once established, add keys and all supported
  translations together and verify representative screens.
- For authored data, synchronize its canonical source, typed representation,
  conversion, validators, stable IDs, and affected consumers. Fail early with
  actionable identifiers; use compatibility fallbacks only by explicit policy.
- If two or more platforms have meaningfully different behavior, contain each
  platform SDK behind the project's existing narrow boundary. Do not create
  abstractions solely for hypothetical future platforms.

## Shell and tools on Windows

- Keep every Bash command under about 6 KB, a heredoc body included: longer
  ones are cut and fail with `unexpected EOF while looking for matching`, and
  heredocs also collapse backslashes. Create scripts and long text with the
  Write tool in a git-ignored `.tmp/` and run them by path; change existing
  files with Edit, not with `sed -i` or replace scripts. Edit accepts only a
  file opened with the Read tool in this session (a Bash `cat` or `sed` view
  does not count), and when a file changed any other way (a script, a
  formatter, another agent) or the session was compacted, Read it again right
  before the next Edit. Put these lines into the brief of every subagent that
  writes files.
- Wait for a render, a server or a long command with Bash `run_in_background`
  or Monitor with an until-loop, never `sleep N; tail` (the harness blocks
  foreground sleep).
- Give a subagent one unit of work (a module, a shot, one iteration) and take
  its results through a file; start a fresh subagent for the next iteration
  instead of continuing one whose context has grown past a few hundred steps.
- Run Python with `PYTHONUTF8=1` (or `PYTHONIOENCODING=utf-8`) so non-ASCII
  output does not die on cp1251; `python -I` ignores every `PYTHON*` variable,
  so add `-X utf8` to it. Do not pipe one native program into another
  through Windows PowerShell 5.1, which adds a BOM; write to a file or use Bash.
- Tools not on PATH (Node, the `claude` CLI, Godot and others) are listed in
  the projects map, section «Инструменты этой машины»; add them to PATH in the
  same command instead of probing install folders.
- Before opening a local server in the browser or sending its link, check that
  its port answers; if it does not, start the server again instead of retrying
  the navigation. A server started with `preview_start` belongs to its chat and
  may have no outbound network; start servers that must outlive the chat or
  call external APIs with Bash `run_in_background`.
- Open every page that needs the human's sign-in (Google Docs, Sheets and
  Drive, accounts, subscriptions, studios of platforms) in Claude in Chrome,
  where the human is signed in, never in the built-in browser pane, which is
  not; the pane is for local servers and public pages. After one screenshot
  timeout read the page with `get_page_text`, `read_page` or `find` instead
  of retrying screenshots.
  The Docs API inserts only images at a public URL, so put local images into a
  Doc by copying them from a local page in that Chrome and pasting.
- Look at many images (frames, sprite cells, renders) as one downscaled contact
  sheet, or have a subagent look and answer in text, instead of many full-size
  reads that fill the context.

## Coordination, documentation, and verification

Respect documented workstream ownership. Record cross-system dependencies and
handoffs in the established coordination document. Before editing unfamiliar
changed code, read the handoff and inspect the diff.

Use existing documentation to preserve decisions. Update the canonical plan or
handoff for meaningful changes another agent may encounter: original request,
root cause when known, changed contracts, resulting behavior, checks run or
skipped, and remaining work. Do not create a new document for every small edit.
Keep meaningful runtime persistence requirements in the project's save backlog
when save/load implementation is outside the requested scope.

One session per task: a feature keeps its design, development and deploy in
one session. Do not move its next stage to a new session or split it into
sub-sessions: a new session has to find everything again, and the human loses
the thread. Cost still grows with context, so when the context passes about
300k tokens, finish the current step, write the state (decisions, changed
files, next step) into the project's plan or handoff file, and ask the human
in plain words to run `/compact` (an agent cannot run it); after it, continue
here from that file. A new session is only for a different task. A fork is
not a new session: it carries the whole parent context.

A recurring role (a release kit, a hypotheses check, a teardown) lives in its
skill and the project's files, not in a long-lived chat named after the role:
every run of the role is a new ordinary session in the project. A 🔥 chat for
the role starts it as a button, never as a prompt for the human to copy: it
calls `spawn_task` with the whole prompt and the human clicks the chip. That
session starts in a fresh git worktree without the git-ignored files (secrets,
venvs, renders, logs), so a prompt for a role that needs them begins with
moving to the project's main checkout with `change_directory`. Only where
`spawn_task` is missing, give the prompt in one code block. Decisions from a
run go into the project's files before it ends, so
the next run needs no chat history; when its task is done the session is
archived, not deleted. A side task that comes up during a run goes to its own
new session the same way.

Verify the changed behavior with appropriate automated, runtime, and manual
checks. State exactly what was skipped or degraded, along with risks and
required human checks. Clean up only your own one-off artifacts. Keep project
assets and deliverables in the relevant project.

Fix the class of a defect, not only the instance. When the human reports a
defect, fix it, add the cheapest practical check (a test, validation, or
script) that would have caught it, and look for the same defect in similar
places. When the lesson applies beyond this case, record it as a general rule
(the class of defect and its fix) in the project's instructions, or in these
shared rules if it is cross-project, never as one-off specifics.

When handing back finished or iterated work, report briefly: what to try or
check and how (links, commands, keys, screens), what changed, which checks ran
with their results and which were skipped or failed, known gaps, and next steps
ranked by value. Never present work with failing checks as done without saying
so.

## Human-owned notes

An Obsidian vault (a folder with `.obsidian/`) or any other personal notes base
is the human's own writing space, even when it sits inside a project. Without
explicit permission, do not create files or folders in it, do not add your own
sections or additions to the human's notes, and do not fill them with long
generated text. Explicit permission is the human's request in the current task
or a standing instruction the human wrote for that file (for example, a plan
section agents must keep current); then write only what it asks for, briefly.

Give research, option lists, analyses, and reports in chat or as a deliverable
outside the vault. Handoffs, plans, generated images, and prompts that other
rules tell you to save go to project folders outside the vault. When the human
does allow agent-made files in a vault, keep them all in its one dedicated
agent folder (for example `ai-generated/`), never among the human's notes. The
vault's own agent files (AGENTS.md, CLAUDE.md, scripts, templates) live there
too; only a stub that a tool requires may stay at the vault root.

## Image generation

Generate raster images (concept art, turnarounds, reference sheets, illustrations) with the built-in imagegen of the human's ChatGPT/Codex desktop app (the Codex `image_generation` tool). An agent without that tool calls it through the Codex CLI non-interactively (`codex exec`, attaching references with `-i`) and asks it to use imagegen. Save the result and its prompt in the project. Do not substitute another generator or a code-drawn picture unless the human asks. Follow the [Image generation](modules/image-generation.md) module for references, prompts, edits, transparency, and files.

## Disk usage

Keep everything you create on the drive that holds the project: scratch files,
captures, downloads, generated images, build output and tool caches. Use a
git-ignored folder inside the project or a temp folder on that drive, even when
the tool offers a default scratchpad elsewhere. Do not write to the system drive
(on Windows `C:`, including `%TEMP%`, `%LOCALAPPDATA%` and the user profile)
unless the human explicitly asks. If a tool can only write there (engine user
data, image generators), redirect it to the project drive when it allows, and
otherwise delete its outputs from your task when done. Remove your temporary
files when the task ends.

## Claude desktop sidebar

In the Claude desktop app (when the `ccd_sidebar` tools exist, deferred ones
loaded first), every session sits in a sidebar group named after its folder.
Skip this for a scheduled run and for a session started from another one (its
first message carries the starting session's background): those follow their
routine or parent. Otherwise, on the session's first turn, alongside its first
other tool call and without narrating it, file this session (`"self"`) into the group named after the
project folder's basename: the repository's folder for a worktree under
`.claude/worktrees/`, and `No folder` for a session the app started without a
folder (its working directory is the app's scratch workspace). Reuse the group
with that exact name from `list_groups`; create one only when none exists.
File the session again only when it moves to another folder itself; never
re-file it otherwise, since the human may have moved it. If the move is refused
(a routine run, no app window, a session nested under its parent), skip it
without retrying and without moving the parent.

## Claude desktop session lifecycle

In the Claude desktop app a session lives for one task. A session that does
more than answer a question puts one line in its first reply:
`Задача сессии: <what>. Готово, когда: <observable check>.` A session started
from another takes both from its brief. Write the line again when the human
changes the scope, and rename an app-titled session (`set_session_title`)
when its title no longer names the task.

The session is done when its check passes and nothing waits on the human (an
acceptance, a commit or deploy approval, an answer), when its work went to a
new session that has started (state written to the plan or handoff), or when
the human dropped the task. A done session ends its last reply with the line
`Задача сессии выполнена - можно архивировать.`, begins the wrap-up recap with
`Задача выполнена:` (the sidebar shows that sentence), and asks
`Архивировать сессию?` with the app's `archive` action as the first button.
When the last `update_plan` result does not list `archive` among the available
actions, do not try it: the button is a reply `Архивировать` with
the message `Архивируй эту сессию`, answered with `archive_session("self")`.
Archive a session only on the human's click or message, or in a daily cleanup
run (a scheduled task), which archives done and superseded sessions without
asking and lists the rest.

🔥 anywhere in a title marks a long-lived chat the human keeps for a role; only
the human sets it or asks for it. Such a chat states its role instead of a
task, never offers to archive itself, is never archived by the cleanup, and
agents never remove the mark.

## Claude desktop scheduled tasks

The app's Scheduled section is only for tasks that start by time (a cron
schedule or one fixed moment). Never create a scheduled task without a schedule
as a launcher or button for a role or a one-off job: its runs sit under the
routine in Scheduled, not in the project's group, and the human keeps that
section for timed tasks only. Such work is a new ordinary session (see the
recurring role rule above).

A scheduled task an agent creates with `create_scheduled_task` runs in Manual
mode on the app's default model: the tool takes no mode or model, the app
switches off a permission mode carried over from the creating session, and only
what the human picks for the task sticks. Never set these by editing the app's
own files. Run effort comes from `effortLevel` in the user's
`~/.claude/settings.json`. So every reply that creates a task, in any
project, ends with this one line, the task's title filled in:

`Задача «<название>»: Scheduled → карандаш → внизу Instructions выбери заново Auto и нужную модель → Save, иначе запуски будут ждать подтверждений.`

## Maintaining these shared rules

This repository's `AGENTS.md` and `modules/` are canonical for all models.
Put project facts and one-project exceptions in that project's instructions.
When a repeatable rule genuinely applies across projects, Codex, Claude, or
another agent may update this repository's core or relevant module. First
check for an existing rule and conflicts, make a focused edit, update the
module index if needed, check that every link resolves, then commit and push
the rules repository. Keep secrets and machine-only paths out of shared rules.
A model-specific adapter must not duplicate policy text.

Repeatable processes packaged as skills live in this repository's
`skills/<name>/`, not only inside one project, so every machine and both Claude
and Codex get them. A skill bound to one project names that project and finds
its checkout through the projects map; project data and scripts stay in the
project. After adding or renaming a skill, link its folder into
`~/.claude/skills` and `~/.codex/skills` (directory links) and list it in
README.
