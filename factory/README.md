# Software Factory

Autonomous TODO execution loop for git repositories. Single Node process, SQLite WAL, Fastify HTTP/WS, React dashboard.

## Quick start

```bash
cd factory
pnpm install
cp .env.example .env
pnpm factory          # builds the dashboard, migrates, recovers, serves
```

Open `http://127.0.0.1:8091`. API health: `GET /api/v1/health`.

Register a repository:

```bash
curl -s http://127.0.0.1:8091/api/v1/projects \
  -H 'content-type: application/json' \
  -d '{"repoPath":"/absolute/path/to/repo"}'
```

The factory scans `TODO*.md` files, runs `opencode run --model <model>`, streams output over WebSocket, detects completion markers, associates commits, and advances the queue.

## Commands

```bash
pnpm factory              # dashboard build + backend
pnpm factory:server       # backend only
pnpm factory:dev          # backend watch
pnpm factory:test         # unit + integration tests
pnpm dashboard:build      # dashboard assets
pnpm dashboard:dev        # Vite dev server on :5173
pnpm db:generate          # generate Drizzle migration
pnpm db:migrate           # apply migrations
```

## Environment

See `.env.example`. Important values:

| Variable | Default | Purpose |
|----------|---------|---------|
| `HOST` | `127.0.0.1` | Bind address |
| `PORT` | `8091` | HTTP/WS port |
| `DB_PATH` | `./data/factory.db` | SQLite database |
| `OPENCODE_BIN` | `opencode` | CLI executable |
| `PROMPT_MODE` | `argv` | `argv` or `stdin` prompt delivery |
| `FACTORY_MODELS` | `kilo/~deepseek/deepseek-v4-flash-latest` | Comma-separated seeded models |
| `WS_TOKEN` | unset | Required when binding beyond localhost |

## Architecture

- `apps/backend/src/db` — 10-table schema, migrations, queries.
- `apps/backend/src/orchestration` — transition table, reconciler, handlers, completion detection.
- `apps/backend/src/executions` — OpenCode CLI adapter and execution service.
- `apps/backend/src/ws` — event hub, hello/replay, subscriptions, command RPC.
- `apps/backend/src/projects` — registration, inspection, controls.
- `apps/backend/src/system` — recovery, shutdown, snapshot.
- `apps/dashboard` — React 18 + Vite, TanStack Query, Zustand.
- `packages/shared` — enums, types, defaults, WS protocol.

The `events` table is the sequence, replay, and audit source. The reconciler is idempotent, locked per project, and driven by event kicks plus a safety poll.

## Milestone status

Milestone A (walking skeleton) is complete.

- Registration and inspection: complete.
- Queue and reconciler: complete.
- CLI adapter, prompt, completion, commit association: complete.
- Event log and WebSocket control plane: complete.
- Minimal dashboard (Overview, Project, Models): complete.
- Tests: 9 passing (`unit`, `orchestration`, `reliability`).

Deferred: verification runner (C), review execution (D), maintenance scheduler (D), model discovery, retention pruning (E).

## Tests

```bash
pnpm factory:test
```

Integration tests use a temporary SQLite database and a real git repository with a scripted adapter. They assert state, queue advancement, completion, commit association, selection, recovery, and events. No UI snapshots.

## Safety

- Child processes receive an allowlisted environment; provider keys are never forwarded.
- Git commands are argv arrays, never shell strings.
- No automatic amend, reset, or force-push.
- Destructive git happens only under `factory_managed`; `opencode_managed` never auto-commits.
- The API binds localhost by default.
