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
- dashboard bound to `127.0.0.1:8091`.

Container state lives in `factory/data/container`. It does not share the host
database, so repository paths inside the database stay container-relative.

## Egress

The default bridge network still allows outbound traffic. To enforce an allowlist:

1. Put the container on an internal Docker network and route provider traffic
   through an allowlisting proxy or host firewall.
2. Set `FACTORY_EGRESS_POLICY=allowlist`.
3. Set `REQUIRE_ISOLATION=true` so preflight fails while egress is open.

`REQUIRE_ISOLATION=true` also requires a container marker and a non-root user.

## OpenCode auth

`HOME` points at `factory/data/container/home`. Authenticate OpenCode inside that
home, or mount a dedicated config directory there. Do not mount the host home,
SSH keys, cloud tokens, or the Docker socket.

## Limits

The recipe covers process, CPU, memory, disk-mount, and capability limits. It does
not cover a network allowlist, secret injection policy, or image provenance
signing; keep the system paused until those are configured.
