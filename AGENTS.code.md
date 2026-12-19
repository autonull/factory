# Code Guidelines

## Core Principles

- **Elegant** — Simple solutions to complex problems
- **Consolidated** — One canonical implementation per concept
- **Consistent** — Same patterns across the codebase
- **Organized** — Logical file/folder structure, clear boundaries
- **DRY** — Deeply deduplicated; extract shared logic
- **Abstract** — Hide implementation details behind clean interfaces
- **Modularized** — Small, focused modules with single responsibility
- **Parameterized** — Configurable behavior over hardcoded values

## Syntax & Style

- **Terse but readable** — Ternary, `??`, `?.`, template literals, destructuring
- **Latest language features** — ES2024+, modern Node.js APIs
- **Few comments** — Self-documenting code; JSDoc only for type signatures
- **Professional tone** — Not explanatory/educational

## Architecture

### Module Organization

```
factory2/
├── apps/
│   ├── backend/          # Fastify + WebSocket server
│   └── dashboard/        # Single-page UI
│       ├── shared/       # Cross-cutting utilities
│       │   ├── constants.js    # Magic numbers, config
│       │   ├── state.js        # Global state + pure functions
│       │   └── dom.js          # DOM helpers
│       └── panes/        # GoldenLayout components
│           ├── output.js
│           ├── enqueue.js
│           ├── queue.js
│           ├── advanced.js
│           ├── events.js
│           ├── sidebar.js
│           ├── lane-header.js
│           └── plan.js
├── packages/core/        # Core business logic
│   ├── src/
│   │   ├── runner.ts     # Task queue, execution, recovery
│   │   ├── adapter.ts    # opencode process management
│   │   ├── store.ts      # SQLite schema + queries
│   │   ├── plan.ts       # Plan parsing, progress tracking
│   │   ├── models.ts     # Context window, model lookup
│   │   └── ...
│   └── ...
└── tests/                # Unit + integration
```

### Dependency Rules

- **No circular imports** — Shared modules (`shared/`) have no deps on app/panes
- **Pan → Shared only** — Panes import from `shared/`, never from each other
- **Backend isolated** — Backend imports from `packages/core`, not dashboard

### State Management

- Single source of truth: `state` object in `shared/state.js`
- Pure functions for selectors (`currentProject`, `runsOf`, `laneData`)
- Action functions for mutations (`call`, `fail`, `toast`, `continuePlan`)
- UI helpers for formatting (`fmtDuration`, `shortText`, `fmtTime`)
- All exports from `shared/state.js` — panes import from there

## Code Quality

### Error Handling

- Specific error types, log with context
- Avoid empty catch blocks
- Early returns, handle at appropriate abstraction level
- User-facing errors via `toast()` or `fail()`

### Performance

- Avoid object creation in hot paths (render loops)
- Use `Set`/`Map` for membership checks
- Cache expensive operations (model list, context window lookup)
- Minimize I/O — batch DB writes, debounce renders
- Virtualized lists (500 entries max in DOM)

### Naming

- Descriptive: `planSelect` not `ps`, `displayedRun` not `dr`
- Consistent patterns: `create*Pane`, `update()`, `render()`
- No abbreviations except domain terms (`ctx`, `msg`, `env`)
- Boolean prefixes: `is`, `has`, `should`, `can`

### Imports

```js
// Group order: stdlib → third-party → local
import { h, state } from './shared/state.js';
import { createOutputPane } from './panes/output.js';
import { MAX_OUTPUT_CHARS } from './shared/constants.js';
```

## Testing

- **No mocks** — Test real objects, real DB, real processes
- **Focused, deterministic** — One behavior per test
- **Test behavior, not implementation** — Public API only
- **Never `tail` test output** — Capture full output
- Unit tests: `tests/unit.test.ts` (fast, isolated)
- Integration: `tests/factory.test.ts` (fake-opencode, real DB)

## Configuration

- All magic numbers in `shared/constants.js` (frontend) or `packages/core/src/config.ts` (backend)
- Environment variables with `FACTORY_` prefix documented in config schema
- No hardcoded timeouts, limits, or sizes in business logic

## Backwards Compatibility

- **None required** — No users yet; full-speed ahead
- Breaking changes welcome if they improve the architecture

## File Size Limits

- Target: <300 lines per module
- Max: 500 lines before mandatory split
- `app.js` should be <50 lines (entry point only)

## Recent Improvements (2026-12-19)

| Area | Before | After |
|------|--------|-------|
| Dashboard | 2403 lines in `app.js` | Modular panes + shared state |
| Constants | Scattered magic numbers | `shared/constants.js` |
| DOM helpers | Inline `h()` calls | `shared/dom.js` |
| State | Implicit globals | Explicit `state` object + pure selectors |
| Panes | Monolithic functions | Separate files, `update(projectId, data)` interface |
| Events | Basic list | Filterable, searchable, exportable |
| Plans | Read-only chips | Editable viewer with save |
| Backend | Basic server | Health/metrics, WebSocket heartbeats, DB maintenance |

## Commands

```bash
pnpm typecheck          # Strict TypeScript
pnpm test:unit          # Unit tests only
pnpm test:integration   # Full integration suite
pnpm factory            # Start backend + dashboard
pnpm factory:dev        # Watch mode
```