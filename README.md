# eds-tui

Natural Language Command Executor — a one-shot terminal AI assistant powered
by a local (or network-routed) Ollama-compatible model.

TypeScript rewrite of [edstui](https://github.com/edantonio505/edstui)
(Python/pipx), designed to install as a plain package-manager pull over
HTTPS — no Python/pipx toolchain needed on the target machine.

## Install

```bash
npm install -g eds-tui@latest
```

Needs Node.js >=20. This gives you the `ask` command on PATH. `ask --upgrade`
pulls from the same place, so install and upgrade always agree on what
"latest" means. When npm is behind GitHub or unreachable,
`ask --github-upgrade` installs the current `main` from GitHub instead
(needs `git`).

If the npm registry isn't reachable (air-gapped, proxy, outage) or you need
something newer than what's published, there's a fallback installer that
clones this repo and installs a locally packed tarball:

```bash
curl -fsSL https://raw.githubusercontent.com/edantonio505/eds-tui-js/main/install.sh | bash
```

Windows (PowerShell): `irm https://raw.githubusercontent.com/edantonio505/eds-tui-js/main/install.ps1 | iex`

That path additionally needs `git`, and it bootstraps Node itself if the box
doesn't have a new enough one. It deliberately avoids `npm install -g
git+https://github.com/...`, which for this repo was confirmed unreliable —
it can report success while silently leaving an incomplete install.

## Configuration

Add to your `~/.bashrc`, `~/.bash_aliases`, or `~/.zshrc`:

```bash
export EDS_TUI_URL="http://your-ollama-host:11434"
export EDS_TUI_TOKEN="your_token_here"   # optional, only if your server requires auth

export EDS_TUI_MODEL="..."                # optional, your own main model; unset = the one chosen in the
                                         # AI Command Center's Settings (below), else qwen4:latest
export EDS_TUI_SMALL_MODEL="..."          # optional, a faster model for simpler requests;
                                         # unset = "helper" while ask routes by itself (the
                                         # ladder, below), else every request on EDS_TUI_MODEL
export EDS_TUI_LADDER=0                  # optional: no ladder (the small role is the main model)
export EDS_TUI_LEARNING=0                # optional: no playbooks from the AI Command Center (below)
```

Both models must be served from the same Ollama host and support tool calling.

### The main model follows the AI Command Center (0.13)

Settings → Main model in the AI Command Center changes the model every `ask`
runs on. The choice is in `~/.eds_tui/main_model.json`: written by the center on
its own machine, and by `ccd-node` (1.11+) on every server connected to it,
within half a minute. `ask` reads it each time it starts. An `EDS_TUI_MODEL`
naming an earlier main model (`qwen3.8:latest` in an old rc file) follows the
choice too; any other `EDS_TUI_MODEL` is your own pick and wins. A machine with
no center connected uses `qwen4:latest` until eds-tui is updated.

### Logging in (recommended over hand-editing rc files)

```bash
ask --login
```

Prompts for the hub URL and a relay API key (mint one at `<hub-url>/admin/api-keys`
— any logged-in miniaicloud user can create one, not just admins), **validates
it against a real request before saving anything**, and stores it in
`~/.eds_tui/credentials.json`. This is what a stale/wrong `EDS_TUI_TOKEN` used
to look like: it would fail silently somewhere deep in a real conversation on
whatever machine had the bad value in its shell rc file, with no clear signal
about what was actually wrong. `--login` catches that immediately instead —
an invalid token is rejected right there, before it's ever saved.

```bash
ask --whoami    # show the saved login and re-check it still works
ask --logout    # remove the saved login
```

`EDS_TUI_URL`/`EDS_TUI_TOKEN` env vars, if set, always take precedence over a
saved login — same "explicit override beats saved config beats default" shape
used elsewhere. `--login` warns you if it detects those env vars are already
set, since they'd otherwise silently shadow what you just logged in with.

### Auto-connecting through miniclosedai

If a [miniclosedai](https://github.com/edantonio505/miniclosedai) instance is
reachable and it's itself connected to the interdata relay, `ask` uses that
automatically — no config needed beyond what miniclosedai's own installer
already writes to `~/.bash_aliases`. Each run of `ask`:

1. Asks miniclosedai (`GET /relay/api/tags`, ~2s timeout) which models the
   interdata relay currently has.
2. If that succeeds, runs against interdata through miniclosedai's `/relay`
   proxy — preferring `EDS_TUI_MODEL`/`EDS_TUI_SMALL_MODEL` (or their
   `qwen4:latest` default) if interdata actually has them,
   else falling back to whatever models interdata does have.
3. If miniclosedai isn't reachable, or interdata isn't connected/enabled,
   `ask` falls straight back to `EDS_TUI_URL`/`EDS_TUI_TOKEN` above, silently
   — no error, no behavior change.

```bash
export EDS_TUI_MINICLOSEDAI_URL="https://127.0.0.1:8095"   # optional, default shown
export EDS_TUI_MINICLOSEDAI_TOKEN=""                       # optional, only if miniclosedai's API auth is enabled
```

### Direct and last-resort nodes

The hub picks a node per request and can't be told to avoid one, so a node
that answers the hub's health check but can't actually generate costs every
other request a long wait. You can list nodes for `ask` to call directly,
and nodes to fall back to when the hub can't serve a request:

```bash
export EDS_TUI_DIRECT_NODES="https://xxxx-11434.proxy.runpod.net"   # comma-separated
export EDS_TUI_LAST_RESORT_NODES="http://100.98.75.95:11434"         # comma-separated
# or ~/.eds_tui/nodes.json:
#   {"nodes": ["https://xxxx-11434.proxy.runpod.net"],
#    "lastResort": ["http://100.98.75.95:11434"]}
```

Each request goes, in order, to:

1. the **strongest direct node** (see below) with a free slot that passes its
   quick checks;
2. a small job (no tools: not an agentic step) when every direct node is full
   or failing: a **helper model** found on the network, biggest first; easy
   terminal work too (the ladder, below);
3. the **hub**, one attempt;
4. if that attempt fails or sends nothing in time (every node behind the
   hub busy or not responding), a **last-resort node** that passes its
   quick checks;
5. the hub again, with its full retries.

A quick check is a one-token reply, asked for twice with a 3s deadline each
(a node's model list answering is not enough — a wedged node still answers
that instantly). A passed check is trusted for 20s; a node that fails one,
or fails a request, is skipped for 60s before it's checked again. While the
hub is answering, last-resort nodes aren't contacted at all.

### Every qwen on the network, the strongest first, in parallel when needed

`delegate_tasks` runs its sub-agents at the same time, and several `ask`s can
run at once (the AI Command Center runs up to 6). So direct nodes aren't
tried in list order: each request goes to the **strongest server** that still
has a free slot.

- **Ranked by a benchmark**, not by hand: every server answers the same
  request (a ~2.5k-token prompt with a random start, so no cache helps, and
  64 tokens back) when it's new and every 30 minutes while it's idle; its time
  is kept in `~/.eds_tui/ranking.json` for every ask on the machine. A new
  server that answers faster takes the lead by itself. Not measured yet: after
  the measured ones, in the configured order. `ask --nodes` measures them all.
- **Strongest first**: a server's strength is what it answers with every slot
  busy, slots ÷ (benchmark × (1 + 0.6 × (slots − 1))) requests a second (RunPod
  batches several but slows each by about 0.6 per extra one: 8.4s alone, 18.5s
  each for 3 at once). Each request goes to the strongest server with a free
  slot, so RunPod's slots fill first, then the next. Measured: RunPod 0.26/s,
  the spark 0.21/s (a bit faster alone, but one at a time), vps-3 0.06/s.
- **Slots**: how many requests a node takes at once, `{"url": "...", "slots": 4}`
  in nodes.json (default 1; a plain Ollama answers one at a time at full speed).
- **Helper models** (any chat model of 3B+ loaded on a peer that doesn't run
  qwen4: qwen3.5 9B/4B, the Raspberry Pi's lfm2.5, gemma, phi…; never a
  second model on a qwen4 GPU, never cloud, embedding or one-job fine-tunes;
  `EDS_TUI_SMALL_MIN_B`) take small jobs (no tools) when every qwen4 server
  is full, biggest first, under their own model name.
- **The ladder** (0.11): ask's small model is `helper` while it routes, so its
  SIMPLE triage verdicts and `delegate_task` legwork ask for it. That's the
  main model on every node and the hub (strongest free one first, as always);
  when every node is full, a helper takes it, terminal tools and all, as long
  as what it does only reads (`src/readonly.ts`: `ls`, `df`, `systemctl
  status`, `git log`, `curl` GETs…). A command that changes something, a step
  it may not take (delegating), or a long conversation (`HELPER_MAX_TOKENS`)
  goes to the hub's qwen4 instead; an empty or garbled reply too, and the
  rest of that run stays off helpers. On a machine with the AI Command
  Center's router, the router does all of this (and learns which helpers do
  well).
- **Helpers learn** (0.12, `src/experience.ts`): each message ask answers is
  one kind of work (`src/task-kinds.ts`: git, docker, services, network,
  files, logs, packages, models, system, database, code, other), and the
  helpers that did a step of it are scored by how it ended (answered = good,
  out of turns or failed = bad, Esc = not counted; a garbled reply counts
  against its helper at once), in `~/.eds_tui/helper-experience.json`. For
  terminal work the helper with the best record for that kind goes first (the
  fastest on a tie), and one that failed at least twice, and more than twice
  as often as not, overall or at that kind, gets none of it for 6 hours. The
  AI Command Center's router keeps the same record when ask routes through it
  (each message's requests carry `X-CC-Run`).
- **Playbooks** (0.12, `src/learning.ts`): the AI Command Center writes notes
  on how a task was done the direct way into Edgar's local Eds LAN Brain
  ("unverified" until they've worked twice). ask run by hand gets them too:
  before answering, the playbooks that fit the message go into its system
  prompt (a dim "Playbooks from earlier work: …" line says which); after, a
  message that ran commands is reported (what was asked, what ran, the
  answer, the playbooks it got) and the center reviews it like one of its
  tasks: a new playbook, one counted again, one that was wrong. On the
  center's machine through the router's address in nodes.json; on another
  server through `ccd-node learning` (ccd-node 1.9+, which keeps that server's
  token). Not for the center's own tasks (it does this itself), nor with
  `EDS_TUI_LEARNING=0`. Fails soft in a few seconds: no center, no playbooks.
- **Through the relay**: with an https hub (`ask --login`, or `EDS_TUI_URL`),
  a node's requests go to the hub with `X-Interdata-Node: <node>`, so the relay
  logs them while the choice stays `ask`'s; a node the relay can't take them
  to is reached straight for a minute. A configured proxy URL's name on the
  relay is its Tailscale twin (found below). `EDS_TUI_VIA_RELAY=0`: straight.
- **Through the relay only**: a server this machine can't reach itself (the
  spark, whose Ollama takes only keyed requests from outside) can still be one
  of the direct nodes: `{"relay": "Home", "slots": 1}` in nodes.json (its name
  on the relay). It's checked, benchmarked and used through the relay, pinned
  to it, and ranked like the others.
- **The AI Command Center's router**: on a machine running it, put
  `"router": {"url": "http://127.0.0.1:8130/llm", "token": "<CC_TOKEN>"}` in
  nodes.json (or `EDS_TUI_ROUTER_URL` / `EDS_TUI_ROUTER_TOKEN`): every request
  goes there while it answers, so this machine's asks, tasks and Voice
  Engineer share one ranking and one count of busy slots; the relay is the
  last resort if it fails. Ignored when `EDS_TUI_URL` is set (the center's own
  tasks already point there).
- **Counted across every ask on this machine**: one empty file per request in
  flight under `~/.eds_tui/inflight/` (files left by a process that died are
  ignored and removed).
- **Found automatically**: `ask` also looks for qwen4 servers among the
  online Tailscale peers (`http://<peer>:11434`) and adds them with one slot
  each. One server reachable under two addresses (a RunPod pod at its proxy
  URL and at its Tailscale IP) is recognised by its model list, including
  each model's pull time, and used once. The result is cached in
  `~/.eds_tui/discovered.json` for 10 minutes. Turn this off with
  `EDS_TUI_DISCOVER=0` or `"discover": false` in nodes.json; an explicit
  `EDS_TUI_DIRECT_NODES` is also used exactly as given.
- The model is told how many tasks can run at full speed right now, so it
  splits independent work into that many `delegate_tasks` tasks.
- `ask --nodes` benchmarks the servers and lists them strongest first, with
  their slots, what's running on each now, and the smaller qwens.

```json
{
  "nodes": [
    {"url": "https://xxxx-11434.proxy.runpod.net", "slots": 4},
    {"url": "http://100.98.75.95:11434", "slots": 1}
  ],
  "lastResort": []
}
```

Some servers (RunPod's, and the hub when it routes to one) break streamed tool
calls: only the last fragment arrives (`{"arguments": "}"}`). The first time a server
does that, `ask` quietly asks it again for the whole reply and remembers it in
`~/.eds_tui/stream-quirks.json` for a week, so from then on its tool requests are
asked for whole replies straight away (generated once, no warning). Requests without
tools still stream.

Independently of direct nodes, a reply that sends nothing for too long is
abandoned and retried (so the hub moves on to another node): 20s for a
small request, more for a long conversation (+1s per 2,000 characters, at
most 90s), and longer on each retry.

## Usage

```bash
ask                  # start a fresh conversation (clears history)
ask --continue       # continue the previous conversation
ask --once           # answer one message and exit (the old behavior; also with EDS_TUI_ONESHOT=1 or CC_TASK_ID set)
ask --fast           # force the small model for this request
ask --smart          # force the main model for this request
ask --skills         # list installed skills
ask --skill-new NAME # scaffold a new skill
ask --login          # save a validated hub URL + relay API key to ~/.eds_tui/credentials.json
ask --whoami         # show the saved login and re-check it still works
ask --nodes          # the qwen servers ask uses, benchmarked, strongest first
ask --logout         # remove the saved login
ask --test           # self-check: prove routing, skills, delegation, escalation, specialist routing and consult work
ask --upgrade        # update to the latest published version (npm install -g eds-tui@latest)
ask --github-upgrade # update straight from GitHub (main) instead — no npm registry or login involved
ask --github-upgrade owner/repo   # ...or from another copy of the repo (owner/repo, a git URL, or a local path)
ask --version        # print the installed version and exit
```

### Keep typing while it works

`ask` works the way it always did: you type a message, it works on it, and it exits
when it's done. While it's working, the input line stays at the bottom with a status
line above it, so you can queue more:

```
⠹ Thinking...  (12s · esc to stop · ↑ edit queued)
  ↳ queued: and then add a test for it
 my-project ❯ what I'm typing now
```

| Key | What it does |
|---|---|
| Enter (while it works) | Queue the message. Queued messages run in order, in the same conversation; it exits after the last one. |
| Esc | Stop the current message: the model request in flight and the command running (its whole process group). The conversation records that it was stopped. With nothing queued, it then exits. |
| ↑ (empty line) | Take the last queued message back to edit it (Ctrl-U clears the line to drop it). |
| Enter (empty line) | After Esc with messages queued, they wait for you: this runs them (a new message goes first). |
| Ctrl-C | Clear the line; on an empty line: stop (while working), drop waiting queued messages and exit, or exit. |
| Ctrl-D, `/exit` | Leave. |

It only stays open after the work for things you asked for: messages still queued
after an Esc, or a message you were halfway through typing when the work finished
(Enter sends it; Ctrl-C leaves).

Programs that drive `ask` one message at a time (the AI Command Center pastes a
message into a pty and waits for `ask` to exit) get the one-shot behavior: it's on
with `--once`, `EDS_TUI_ONESHOT=1`, or whenever `CC_TASK_ID` is set.

## Model routing

Routing has three tiers. **Mainly the first two are used** — the third only
kicks in when a task genuinely proves too hard for the main model.

1. **Triage** (every request): a short classification call to the small
   model decides whether the request is simple — a lookup, a listing, a
   status check, a one-off command — or complex enough to need the main
   model. The whole agentic loop then runs on whichever model was picked,
   printed above the answer. Use `--fast`/`--smart` to skip triage and force
   a model.
2. **Escalation** (small → main): if the small model takes a request and
   then stalls — more than 6 tool-call rounds, or a request error — the
   conversation hands off to the main model and continues from there
   (`↑ escalating to ...`). It inherits the transcript, not the small
   model's spent turn budget, so it gets a full fresh 14 rounds.
3. **Tier 3 — specialist escalation** (main → a network specialist): if the
   *main* model also exhausts its own turn budget without concluding, `ask`
   tries once more before giving up — it asks the small model to pick the
   best-fit entry from a specialist pool you configure (see below), and, if
   one clearly fits, hands the request to that model instead, with a full
   fresh budget and the same tools the main model gets. Only fires once per
   request; if the specialist also can't finish, the run salvages an answer
   from whatever it found, same as tier 1→2.

Separately, see [Consulting a specialist mid-task](#consulting-a-specialist-mid-task)
for a way the main model can reach for a specialist **by choice**, on just
one hard piece of a task, without giving up control of the rest.

### Configuring the specialist pool

Not configured by default — tier 3 (and `consult_specialist`, below) simply
never fire until you set this up. Create `~/.eds_tui/models.json`. A good
starting point for coding work, using models live on the interdata network
as of this writing (check what your own network actually serves — model
availability changes; `qwen3-coder-next`, an earlier example here, has since
been retired):

```json
[
  { "name": "deepseek-v4-pro:cloud", "good_for": "deep multi-step reasoning, tricky algorithms, hard bug root-causing, proofs of correctness" },
  { "name": "kimi-k3:cloud", "good_for": "large-context codebase understanding, big multi-file refactors, long design/architecture writeups" },
  { "name": "glm-5.3:cloud", "good_for": "fast iterative debugging, translating between languages/frameworks, general-purpose coding help" },
  { "name": "qwen3-coder:30b", "good_for": "focused code generation and syntax-precise edits in a single file or function, fast local turnaround" }
]
```

Each entry needs a real model name reachable on whatever host `ask` is
already talking to, and a one-line `good_for` — that's the *only* thing the
routing model sees when deciding whether an entry fits a given request, the
same reason [skills](#skills) carry a one-line description rather than
expecting a model to infer intent from a bare name. Keep this list small and
genuinely differentiated: a live interdata-style network can carry 20-40+
models, many near-duplicate variants of the same base model at different
sizes or hosting — an undifferentiated dump of all of them doesn't give the
small model anything real to route on. The same pool file serves both tier-3
(matched against the whole original request) and `consult_specialist`
(matched against one sub-task at a time) — no duplication needed.

A malformed or missing file degrades to "no specialist pool," never an
error — same never-throws discipline the skills registry uses.

## Turn budget

Each model gets up to 40 tool-call rounds per request (8 for a
`consult_specialist` call, 5 for a delegated sub-agent). **Escalation resets
that budget** — the newly-active model inherits the transcript, not the
rounds already spent, so a request that escalates does not leave the next
tier with fewer rounds to finish an investigation it just walked into. (One
documented exception: if a model's own request *errors out* rather than
running out of rounds, the escalation that follows does *not* reset the
counter — it keeps counting from wherever it was. A budget-exhaustion
escalation and a request-failure escalation are different situations and get
different treatment.)

Three things keep a long run from either ending empty-handed or blowing up
its own context window:

- **Repeated commands are not re-run.** If the model asks for a command it
  already ran this session, the earlier output is replayed with a note
  saying so, and the round is not spent on the shell.
- **Command output is clipped at ~8,000 characters**, head and tail kept,
  with a note telling the model to narrow the search.
- **A long transcript is compacted, not left to grow forever.** Once a
  run's total message content passes ~60,000 characters, `ask` collapses
  the *middle* of the conversation into one short summary (produced by the
  small model), while always keeping the system prompt, the current
  request, and the last 3 rounds verbatim. This is what actually makes long
  coding sessions viable — a 40-round budget would otherwise mean sending
  an ever-growing transcript on every single round.
- **Running out of rounds produces an answer, not an error.** At the cap,
  `ask` first tries tier-3 escalation (if configured); failing that, it
  makes one final call with the tools removed, so the model has to conclude
  from the evidence already gathered and say what it could not confirm.

## Skills

A skill is a reusable procedure you write once and `ask` loads when it is
relevant — how *you* ship a release, how *you* restore a dev database, the
three commands that actually diagnose a bad deploy on *your* machine.

### Bundled default: `hard-task-claude`

The very first time `ask` runs and finds no `~/.eds_tui/skills/` at all — a
genuinely fresh install — it seeds one default skill there:
`hard-task-claude`, which reaches for the [Claude Code](https://claude.com/claude-code)
CLI (`claude -p`), if it's installed, for tasks that are truly beyond
direct shell work (large multi-file refactors, a stuck bug, real algorithm
design). This is **one-time only** — once the directory exists at all,
nothing is ever seeded again, so editing or deleting it is a durable choice,
not something that quietly comes back on the next run. If `claude` isn't
installed, the skill says so and falls back to `consult_specialist` (below)
or the model's own best effort, rather than pretending to have run it.

They live in `~/.eds_tui/skills/`, one directory each:

```
~/.eds_tui/skills/
  deploy-flow/
    SKILL.md
```

`SKILL.md` is frontmatter plus a Markdown body:

```markdown
---
name: deploy-flow
description: Ship a release from this repo — branch checks, tag, push, verify.
model: main
---

1. Confirm the working tree is clean and we are not on `main`.
2. ...
```

- `description` is **required** — the only thing the model sees until the
  skill loads, so make it specific.
- `name` defaults to the directory name.
- `model` is `main`, `small` or `any` (default).

Frontmatter is flat `key: value` only — nested YAML is not supported.

Three ways to write one, increasing order of how much you should trust the
result: `ask --skill-new NAME` scaffolds a starter file; ask `ask` for it
("remember how to check what's using a port, make it a skill") — the main
model has a `create_skill` tool that writes the file and immediately
re-reads it through the real parser; or write the file yourself.

**Read what the model writes before trusting it.** `create_skill` guarantees
the *file* is valid, not that the *commands in it* are correct.

Skills are read from your home directory only, never the working directory
— picking them up from whatever repo you `cd` into would turn cloning a
repository into a code-execution path.

## Delegation

The main model (or a tier-3 specialist standing in for it) also gets a
`delegate_task` tool and can spawn a sub-agent — by default the **small**
model — for mechanical legwork: gathering listings, counting things,
checking status — while it stays on the reasoning. A sub-agent gets shell
access but no delegation tool of its own and no view of the parent
conversation, so each delegated task has to stand alone. It runs its own
agentic loop (up to 5 steps) and returns a text report as the parent's tool
result.

Passing `model:"main"` hands the subtask to the **main** model instead — the
network's full-capability model (`qwen4:latest` by default) — for a
subtask that genuinely needs real reasoning, not just legwork.

### Parallel fan-out (`delegate_tasks`)

When it has several genuinely **independent** pieces of work — nothing that
depends on another task's result — the main model can hand them all to
`delegate_tasks` at once instead of calling `delegate_task` repeatedly.
They run **at the same time as each other**, not one after another: real
concurrency (`Promise.all`, not a queue), each with its own sub-agent, its
own shell, and no visibility into the others. Their combined reports come
back as one tool result, labeled by task number. The same `model:"small"|
"main"` choice applies to the whole batch.

This isn't just faster because the tasks overlap — it's faster because a
network with more than one node serving the delegate model spreads
concurrent requests across them for free. miniaicloud's relay round-robins
across every backend registered for a given model name on each request; `ask`
never has to know or care which physical node ends up doing the work.
Measured live against a real multi-node network: 4 independent delegated
tasks took **2.07x longer run one at a time than run concurrently**. Firing
several `model:"main"` tasks at once is how you deliberately spread real
reasoning work across the network's `qwen4:latest`-class nodes specifically
— not just the small model's cheap legwork.

## Consulting a specialist mid-task

`delegate_task`/`delegate_tasks` hand off work to the *small* model by
default, or the *main* model with `model:"main"`. Tier-3 escalation (above)
hands off the *entire remaining session* to a specialist, but only
mechanically, as a last resort, once the main model
has already run out of turns or hit an error.

`consult_specialist` is a third, different thing: the main model (or a
tier-3 specialist standing in for it) can reach for it **by choice**, any
number of times, for just ONE genuinely hard sub-piece of what it's working
on — a tricky function, a subtle bug, an algorithm it isn't confident about
— while staying in charge of the task overall. It automatically picks
whichever pool entry (same `~/.eds_tui/models.json` as tier-3) best fits
that specific sub-piece, hands it a self-contained brief (it can't see the
rest of the conversation), and runs its own bounded loop (up to 8 rounds)
with shell access. The result comes back labeled with which specialist
answered, and the main model picks up where it left off. If no specialist in
the pool is a clearly better fit, it says so instead of guessing — same
policy as tier-3's own routing.

Only offered to the model at all when a pool is configured — same gating
`load_skill` gets when no skills exist.

## Self-check

`ask --test` exercises the whole arrangement against your live server and
reports pass/fail, exiting nonzero if anything broke — including a real
tier-3 escalation and a real `consult_specialist` call if
`~/.eds_tui/models.json` is configured for your network. The skill checks
build a throwaway fixture in a temp directory — they never touch your real
`~/.eds_tui/skills`.

## Images

qwen4 sees images, and so does `ask`:

- An image path you type (`what's in ~/Pictures/wall.jpg?`, quoted or with `\ ` for
  spaces) is attached to your message, up to 4 per message.
- The model (and a delegated sub-agent) can open any image itself with the
  `view_image` tool: `look at the wallpapers in ~/Pictures and pick the darkest one`.
- Images are shrunk to 1280px on their longest side first (ImageMagick or ffmpeg,
  whichever is installed; without either, JPEG and PNG go as they are), and only the
  newest 6 stay attached to the conversation.
- A request with images goes only to a server that has shown it really sees them: a
  server can list "vision" and still drop every image (the RunPod pod runs llama.cpp
  without its vision projector, and invents a picture). Each server is shown a
  two-color picture once and must name both colors; the verdict is kept in
  `~/.eds_tui/vision.json` (a week for "sees", a day for "can't"), and `ask --nodes`
  shows it. With the AI Command Center's router, image requests skip the router and
  use this check. No server that sees means an error saying so, never a made-up answer.

## Conversation history

By default, every run of `ask` starts a completely fresh conversation. Use
`ask --continue` to keep the context going across multiple runs — history is
saved to `~/.eds_tui_history.json` after each response, and running `ask`
without `--continue` always clears it.
`EDS_TUI_HISTORY_FILE=/some/file.json` gives a run its own history file instead,
so several `ask` processes can run at once without clobbering each other.

## How it works

- Type your question and press Enter to submit
- Paste multi-line text — it collapses to `[+N lines]` so you can keep typing
- The model can run shell commands on your machine to answer questions
- Exits after one question and answer
