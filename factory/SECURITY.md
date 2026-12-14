# Factory Safety

The factory runs coding agents with the same OS permissions as the factory process. Treat every run as untrusted code execution until it is isolated.

## Current safeguards

- Starts **paused** by default (`START_PAUSED=true`).
- Startup preflight checks `git`, `opencode`, disk, models, repositories, and auth.
- One execution per project at a time; projects run in parallel, bounded by per-provider concurrency slots. Each lane has a master enable switch.
- Refuses a dirty work tree before an execution.
- Works on the currently checked-out branch, like a terminal tab. There is no required working branch.
- PATH shim blocks `git push`, `reset --hard`, `clean`, `rebase`, `remote set-url`, and branch deletion.
- Child environment is allowlisted; provider keys are not forwarded.
- Optional `FACTORY_TOKEN` guards `/ws`; dashboard persists it in localStorage.
- Executions have a timeout, process-group kill, and orphan cleanup.
- `opencode_managed` never auto-commits; `factory_managed` commits only after verification.
- Append-only events provide an audit trail.

## Threat model

An agent can still:

- Read any file the factory user can read, including home-directory secrets.
- Write outside the repository.
- Make arbitrary network requests and exfiltrate data.
- Run absolute-path binaries that bypass the PATH shim.
- Obey malicious instructions embedded in TODO files, READMEs, or dependencies.
- Consume CPU, memory, disk, and process slots.
- Push if it has credentials and bypasses the shim.

The current safeguards reduce accidental damage. They are not a security boundary.

## Required before unattended runs

1. **OS isolation** — run the factory and every agent as a dedicated user, container, or VM. Mount only the target repository. Do not mount the home directory, SSH keys, cloud credentials, or the Docker socket.
2. **Network egress** — deny outbound traffic by default. Allow only the model provider endpoint. Block GitHub, package registries, and arbitrary hosts unless a task explicitly needs them.
3. **Secrets** — use a separate model key with a low budget. No SSH agent, `~/.ssh`, cloud tokens, browser profiles, or password managers in the agent environment.
4. **Branch protection** — keep agents on `factory/*` branches. Protect `main`/`master`. Remove push credentials from the runtime; the shim is defense in depth, not the boundary.
5. **Backups** — snapshot the repository and database before a batch. Keep a tested rollback path.
6. **Resource limits** — cap CPU, memory, processes, wall time, and disk/log growth per execution.
7. **Agent permissions** — define explicit OpenCode allow/deny rules. Headless `--auto` is unsafe unless every dangerous command is denied.
8. **Approval gates** — require a human for submissions, merges, releases, deletions, and anything leaving the machine.
9. **Audit and redaction** — keep `events`, redact secrets from logs, and prune logs as well as events.
10. **Monitoring** — keep the system paused until preflight passes; watch interventions and stop on unexpected behavior.
11. **Prompt injection** — treat repository text as untrusted. Do not put secrets in prompts. Review TODO instructions before queueing.
12. **Remote access** — the default bind is `0.0.0.0` (LAN-reachable): set `FACTORY_TOKEN` on any shared network you do not fully trust (tokenless binds warn in preflight), or bind loopback (`HOST=127.0.0.1`) behind a TLS reverse proxy.

## Recommended sequence

```bash
# 1. Prepare isolated branches
git -C ../repos/<slug> switch -c factory

# 2. Verify preflight while paused
pnpm factory
# Open the dashboard, inspect Preflight, then resume deliberately.

# 3. Run one task, inspect the diff and commits, then continue.
```

## Container and soak

The container recipe is **optional and disabled by default**. The factory never
installs, starts, or assumes Docker. `sandbox/run.sh` exits unless
`FACTORY_ENGINE=docker` or `FACTORY_ENGINE=podman` is set explicitly.

When enabled, the script builds a dedicated image and runs it as a non-root user
with a read-only root filesystem, dropped capabilities, `no-new-privileges`,
memory/CPU/PID limits, and only `projects/`, `repos/`, and
`factory/data/container` mounted. With `FACTORY_EGRESS_POLICY=allowlist` it
requires `FACTORY_EGRESS_ALLOWLIST` and `FACTORY_EGRESS_PROXY`, points the
container at the host proxy, and sets `NODE_USE_ENV_PROXY=1`. Pair it with an
internal Docker network (`FACTORY_EGRESS_NETWORK`) so direct egress is blocked.
`REQUIRE_ISOLATION=true` makes the container, egress, and secret-name checks
blocking in preflight.

`pnpm factory:egress` runs the host-managed HTTP proxy. It allows exact hosts,
`*.domain` subdomains, and optional per-host ports, and refuses all other
`CONNECT` and HTTP requests.

`pnpm factory:soak` runs the orchestrator for a wall-clock duration on a scratch
repository and database, then drains and checks for failed work, active
executions, leaked slots, and open interventions. It also samples active
executions against reserved provider slots every `SOAK_CHECK_SECONDS` (default 30)
and records persistent mismatches as violations.

## Status

| Area | Status |
|------|--------|
| Start paused | done |
| Preflight | done |
| Single execution | done |
| Clean tree guard | done |
| Destructive git shim | done |
| Optional WS token | done |
| Isolation preflight | done |
| Container recipe | **optional** (`sandbox/run.sh`), disabled by default; explicit `FACTORY_ENGINE` required |
| OS/container isolation | **partial** — read-only root, non-root, dropped capabilities, resource limits |
| Network egress policy | **partial** — `FACTORY_EGRESS_POLICY` gate, allowlist proxy (`pnpm factory:egress`); host network policy still required |
| Secret-free environment | **partial** — secret-name preflight; dedicated mount still manual |
| CPU/memory/disk quotas | **partial** — container memory, CPU, PID, and disk mounts |
| OpenCode deny rules | **not done** |
| Branch protection / no push creds | **manual** |
| Wall-clock soak | **partial** — runner and invariant checks done; multi-hour validation pending |
