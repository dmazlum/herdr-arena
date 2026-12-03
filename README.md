# ⚔️ Arena

[![CI](https://github.com/dmazlum/herdr-arena/actions/workflows/ci.yml/badge.svg)](https://github.com/dmazlum/herdr-arena/actions/workflows/ci.yml)

Give one task to several coding agents at once in [Herdr](https://herdr.dev), each in its
own git worktree. See what each one actually built, keep the best, or fuse the strongest
parts into one result.

![Arena](preview.png)

Requires the **Herdr desktop app 0.1.16+** and **git**. Any agent in Herdr's program list
works; answers are read from the records of **Claude Code**, **Codex** and **OpenCode**
when their session can be identified, and from the screen otherwise. Codex lanes use
`--no-daemon` and need Codex 0.156 or newer, as Herdr's own launcher does.

## Features

- **Run in parallel.** One prompt, up to five lanes: different agents, the same agent more
  than once, or one agent with different flags (`claude --model haiku`). Add prompt
  variants (A, B, …) to compare wordings or skills.
- **Separate worktrees.** Each lane gets its own branch from a base you pick, so code
  changes never collide. Setup commands (`npm ci`) run in every new worktree first. Or let
  every lane share the project folder for questions and research.
- **Overview.** One card per lane: its status, its latest answer, `+120 −34 · 5 files`,
  and how long it took. Lanes waiting for you are counted first, since the run can't finish
  until you answer them.
- **Keep this.** Keep one lane; the others are snapshotted into a git ref, then their tabs,
  worktrees and branches are removed. Their work stays recoverable. If a helper or another
  terminal still uses a checkout, Arena keeps it and tells you which terminals to stop
  before retrying cleanup.
- **Fuse results.** Pick the finished lanes and an agent to judge them. When the lanes
  changed code, the judge gets its own worktree at their starting commit and reads each
  attempt from git; otherwise it combines their final answers. Fusion can also run by itself
  when every lane finishes.
- **Side by side.** All lanes' live terminals in one view. Type into any of them.
- **Diff.** Each lane's full change since its start, untracked files included.

## Install

In Herdr, ask your agent to add `github.com/dmazlum/herdr-arena` (it's listed at
[herdr.dev/mods](https://herdr.dev/mods)): it reads [`RECIPE.md`](RECIPE.md) and every file,
copies `mods/arena`, merges [`keys.json`](keys.json) and checks the mod. Or by hand:

```sh
git clone https://github.com/dmazlum/herdr-arena
cp -R herdr-arena/mods/arena ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/arena
```

Then merge [`keys.json`](keys.json) into `~/.config/herdr-app/keys.json`:

| Key / command | What it does |
| --- | --- |
| `cmd-shift-a` → `mod.open:arena` | Open the launcher over the shown space |
| `⌘↵` in the launcher | Start the run |
| Esc | Close the launcher, a picker or the diff |

While developing, copy the folder again after each change; Herdr reloads the mod within
a second. Copy, don't symlink: Herdr doesn't reload a symlinked mod folder when its files
change.

```sh
cp -R herdr-arena/mods/arena ~/.config/herdr-app/mods/
```

## Updates

Herdr updates its own mods, not ones you added: yours is a copy, and nothing tells you
when this repo changes. To hear about a new version, watch the repo for releases (on
GitHub: **Watch → Custom → Releases**). Each
[release](https://github.com/dmazlum/herdr-arena/releases) says what changed and whether
`keys.json` did; merge it again when it did.

The version you have is `"version"` in `~/.config/herdr-app/mods/arena/mod.json`. To
update, ask your agent to replace that folder with the latest `mods/arena` from
`github.com/dmazlum/herdr-arena`. Adding it again isn't enough: an agent never
overwrites a mod, it would add a second copy under a new name. If the mod was renamed when
it was added (a name clash), the renamed folder is the one to replace, renamed the same way.
Or by hand:

```sh
git -C herdr-arena pull          # or clone it again
rm -rf ~/.config/herdr-app/mods/arena
cp -R herdr-arena/mods/arena ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/arena
```

## How a run looks

A run is a few tabs in the shown space:

- **Arena · *title*** — the overview, a mod pane.
- ***title* · Claude Code**, ***title* · Codex #2**, … — one tab per lane, a normal agent
  terminal in its worktree. Herdr's agents list, attention and notifications work as usual.
- ***title* · Fusion · *agent*** — the fused result, shown first in the overview.

Checkouts follow Herdr's `worktrees.directory` setting in `settings.json`, defaulting to
`~/.herdr/worktrees/<repo>/`, on branches named `arena/<slug>/<agent>-<n>`. Use an absolute
path or one starting with `~/`. Each new run keeps its chosen root for later lanes and
fusions, even if you change that setting. Tabs open in the background; the overview is
shown once the launch finishes. Every snapshot gets its own ref, named for why and when
it was taken: `refs/herdr-arena/runs/<run>/<lane>/archive-<time>` when a lane is put away,
`…/fusion-<time>` when a fusion reads it.

```sh
git for-each-ref refs/herdr-arena                       # every saved lane
git show <ref>:src/app.ts                               # a file as that lane left it
git restore --source=<ref> --staged --worktree -- :/
                                                        # bring a lane's work back, deletions too
```

Arena never deletes those refs; remove them with `git update-ref -d` when you no longer
need them.

![Side by side](docs/side-by-side.png)

## Statuses

| Status | Means |
| --- | --- |
| Waiting for you | The agent reports `blocked`: a permission or a question |
| Working | Its turn is live |
| Finished | The turn ended. It says nothing about quality, so it is grey, not green |
| Finished without an answer | The turn ended with no answer text |
| Not started | No turn has ended and none is running |
| Stopped / Failed | The terminal ended, or the agent quit before answering |

A blue dot means the lane finished while you weren't looking.

## Limits

- Lanes run on this computer. A space on another machine shows a notice.
- Codex and OpenCode lanes sharing a folder with another lane of the same agent fall back
  to the screen because their sessions cannot be distinguished reliably. Screen reads are
  marked as such. Codex reads support both legacy and current rollout formats.
- Herdr starts an agent with the task as its last argument. Agents that don't take a first
  message that way start empty; paste the task yourself.
- Worktrees isolate the repository only, not databases, ports or other shared services.
- Git operations have up to ten minutes for large checkouts and snapshots. Setup commands
  run in each lane's terminal, so they have no mod execution timeout.

[`RECIPE.md`](RECIPE.md) describes the mod in detail.

## Development

```sh
npm test    # Node 20.6+: unit, host-integration and real git/worktree cleanup tests
```

The UI is checked in Herdr: `herdr-app check`, then `herdr-app shot` while a run is open.

## License

MIT
