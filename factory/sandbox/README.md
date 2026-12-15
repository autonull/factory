# Container sandbox

Optional recipe for running the factory with OS isolation. The host still owns
network egress, provider credentials, and repository backups.

## Run

Docker is **not** required, assumed, installed, or started by the factory. The
container recipe is opt-in and disabled by default. There is no engine
auto-detection: set `FACTORY_ENGINE` explicitly.

```bash
cd factory
FACTORY_ENGINE=docker FACTORY_EGRESS_POLICY=open ./sandbox/run.sh
# or
FACTORY_ENGINE=podman FACTORY_EGRESS_POLICY=open ./sandbox/run.sh
```

Without `FACTORY_ENGINE`, the script exits with instructions. The script builds
`software-factory:local` and runs it as uid `10001` with:

- read-only root filesystem and a tmpfs `/tmp`;
- all capabilities dropped and `no-new-privileges`;
- 2 GB memory, 2 CPUs, 256 PID limit;
- only `projects/` (read-only), `repos/` (read-write), and `factory/data/container` mounted;
- dashboard bound to `127.0.0.1:8091` on the host (override with `FACTORY_PORT`).

Container state lives in `factory/data/container`. It does not share the host
database, so repository paths inside the database stay container-relative.

## Egress

`FACTORY_EGRESS_POLICY` supports three modes:

- `open` — bridge network, no host filter.
- `deny` — runs the container with `--network none`.
- `allowlist` — requires `FACTORY_EGRESS_ALLOWLIST` and `FACTORY_EGRESS_PROXY`;
  the script maps `host.docker.internal`, sets `HTTPS_PROXY`/`HTTP_PROXY`, and
  sets `NODE_USE_ENV_PROXY=1`.

Start the host-managed proxy:

```bash
FACTORY_EGRESS_ALLOWLIST='api.provider.example, *.provider.example:443' \
  pnpm factory:egress
```

Then run through an internal network:

```bash
FACTORY_ENGINE=docker \
FACTORY_EGRESS_POLICY=allowlist \
FACTORY_EGRESS_ALLOWLIST='api.provider.example, *.provider.example:443' \
FACTORY_EGRESS_PROXY='http://host.docker.internal:8118' \
FACTORY_EGRESS_NETWORK=factory-internal \
./sandbox/run.sh
```

`FACTORY_EGRESS_NETWORK` must be a Docker network with no direct route.
`REQUIRE_ISOLATION=true` makes preflight fail while egress is open; it also
requires a container marker and a non-root user.

## OpenCode auth

`HOME` points at `factory/data/container/home`. Authenticate OpenCode inside that
home, or mount a dedicated config directory there. Do not mount the host home,
SSH keys, cloud tokens, or the Docker socket.

## Limits

The recipe covers process, CPU, memory, disk-mount, and capability limits. The
proxy covers application egress on an internal network. It does not replace a host
firewall, secret injection policy, or image provenance signing; keep the system
paused until those are configured.
