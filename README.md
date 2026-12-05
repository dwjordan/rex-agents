# Rex Agents for Stream Deck

A Stream Deck tile that lights up when a coding agent running in [Rex](https://www.superlogical.com/rex) is waiting on you, and shows which session.

- **Red, flashing**: an agent is blocked on a prompt or permission.
- **Blue, flashing**: an agent finished while you weren't looking.
- **Dark**: nothing waiting; shows how many agents are working.

Press to jump to the agent that has waited longest (blocked first). Press again to cycle through the rest.

## Setup

```bash
npm install
npm run build
npm run link
```

Then drag **Rex Agents → Waiting Agents** onto a key. The first time you press it, macOS asks whether Stream Deck may control Rex; allow it, or the tile can't switch Rex to the agent or tell when you've seen one.

## Configuration

Per tile, in the Property Inspector:

- **Provider**: All agents, Claude, Codex, Cursor, or any program reporting a status (builds, `brew`, and so on).
- **Session**: only watch one Rex session (by name); blank watches all.
- **Count finished**: include finished-but-unseen agents, not just blocked ones.
- **Flash**: flash while anything is waiting.

## How it works

Agents report what they're doing to the terminal with Rex's [Program Status Protocol](https://www.superlogical.com/rex/docs/build/program-status) (OSC 7501): `working`, `blocked` (with a `permission`, `question` or `auth` kind), `done`, `idle` or `error`. Claude Code already does this. A pane's state is its root record; a child record (such as one of Claude's background tasks) only matters when it is blocked. `error` counts as finished.

The plugin runs `lua/watch.lua` with `rex do --all`, one long-lived process that hears every session. On any status, layout or session change it reads every session's view and each terminal's `program_status`, and prints a JSON snapshot. Events are treated as invalidation signals and the snapshot is re-read from the server, with a full resync every 15s as a safety net. If Rex isn't running (`--autostart=false`, so the plugin never starts a server), the tile shows offline and the watcher retries with backoff.

Rex keeps a `done` record until you type in that pane, even after you've looked at it. So the plugin tracks "seen" itself: a finished agent stops counting once you press the tile to jump to it, or once Rex.app is frontmost showing its session with its pane focused (checked over AppleScript every 2s while something finished is unseen). A later finish in the same pane counts again.

Pressing runs `rex focus <pane>`, which makes the pane's tab active in its session, then AppleScript `show` switches Rex.app to that session and `activate` brings it forward (`show` alone does not raise the app). This doesn't need Rex's Remote Control setting.

Looks for `rex` in Rex's own install (`~/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/…`), then `/opt/homebrew/bin`, `/usr/local/bin` and `~/.local/bin`, since Stream Deck doesn't pass your shell's `PATH`.

Agents on other Rex hosts (`rex -S`) aren't watched yet.

## Development

```bash
npm run watch
```

Requires Stream Deck 6.5+, macOS 12+ and Rex 1.0+.
