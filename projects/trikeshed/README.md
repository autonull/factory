# TrikeShed

Causal analytical text ingest with Rete rule engines, content-addressed storage, and LCNC visual editor.

## Overview

TrikeShed is a Kotlin Multiplatform project for causal analytical text analysis, featuring a Rete production-rule engine, content-addressed storage with WAL and B+tree, and a visual node-graph editor (LCNC). The system adaptively forms CLIPS/Rete-level rules that mark trees of source fragments with meaning and analysis, with every conclusion traceable to the original source sentences.

## Language

- **Kotlin Multiplatform**
- Targets: JVM, JavaScript, Native (GraalVM JDK 25)
- Primary ecosystem: privacy-enhancing technologies, local-first software

## Core Capabilities

### Causal Analytical Text Ingest

- Drag a folder onto `/graal` to become a project database — content-addressed storage (CAS) backed, with every file a CAS attachment
- CoreNLP integration for concept and relation extraction through Rete rule candidates
- Rete production-rule engine with agenda, salience, and refraction (CLIPS-style)
- Each rule firing links back to the quoted source sentences behind it
- NARS integration for unresolved questions and contradiction resolution

### Columnar Core

- Lazy `Series`/`Cursor` algebra over zero-copy, memory-mapped I/O
- Single parser for JSON, YAML and CBOR (Confix format)
- Content-addressed store with write-ahead log (WAL) and copy-on-write B+tree
- Embedded content-addressed store managing provenance, identities, and revisions

### LCNC Visual Editor (`/panels`)

- Node-graph editor supporting nodes written in: Kotlin, Java, Clojure, JavaScript, Groovy, Ruby, Python
- In-process guest language execution with stepping at node boundaries
- Whole-program runs produce immutable, content-addressed receipts
- Visual node-graph editor with "robot" guides for ports, diagnostics, and connection bounds
- `POST /api/lcnc/run` to execute stored LCNC programs
- `GET /api/lcnc/contracts` for the node palette
- Scopes with `scope.in`/`scope.out` ports; collapsing/hiding interior while keeping public ports visible
- Language-authored document routes (Confix Camels) carrying CurationReceipt payloads

### Agent Isolation Harness

- AI agents run as revocable guest processes with bounded, deadline-limited host calls
- `council.seat` nodes present the same evidence to multiple models, preserving each model's identity and refusals
- Model output remains a proposal; never becomes a command
- `--airgap` flag keeps models local
- KeyMux and ModelMux endpoint management for provider keys and model selection

### Oroboros — Daemon History & Hot-Swapping

- Daemon absorbs worktree, git, agent-environment and runtime changes as content-addressed, peer-replicable history
- Hot-swaps code while the daemon runs
- Browser-based board: make cards, move them, kill the daemon mid-flight, restart, and verify nothing was lost
- Claims and receipts retained through CAS/WAL, restored on boot

### Durable Job Nexus

- Jobs and Kanban board on a write-ahead log
- Kill the daemon mid-flight and restart without losing work
- Board open to any MCP client via `POST /api/mcp`
- Claim admission uses priority and lane order, rechecks current allocation before work starts

### Userspace Btrfs

- Common-Kotlin native image creation and file operations
- File-backed volume growth/profile conversion
- Zstd/LZ4 metadata storage
- macFUSE adapter for Btrfs operations
- Commands, compatibility limits, and current constraints documented

### Model Council & Deliberation

- Council seats (`council.seat`) feed identical evidence to separate models (party-a, party-b, reviewer)
- Turn records retain actual model identities and refusals
- Agreement is not independent evidence; responses remain proposals, never rule admission or task creation
- Full council `legal.ingest` delegates to shared `document.curate` owner
- Model selection, token budgets, and credential filtering govern routing
- `GET /api/mux/reel` returns history and selection candidates; `/review`, `/retain`, `/payload` expose used operations

### Extensive Test Suite

- Rebuilt from ~20 `@Test` cases in February 2026 to ~4,400 in October 2026
- Comprehensive coverage of project functionality

## Quickstart

```bash
# Bring the latest GraalVM (JDK 25) if needed, then start the daemon
if ! (java -version 2>&1 | grep -q GraalVM && java -version 2>&1 | grep -q '"25\.'); then
  case "$(uname -sm)" in
    Darwin\ arm64) plat=macos-aarch64 ;;
    Darwin\ *) plat=macos-x64 ;;
    Linux\ aarch64) plat=linux-aarch64 ;;
    Linux\ *) plat=linux-x64 ;;
  esac
  jdk="$HOME/.trikeshed/graalvm-jdk-25"
  mkdir -p "$jdk"
  curl -fL "https://download.oracle.com/graalvm/25/latest/graalvm-jdk-25_${plat}_bin.tar.gz" |
    tar -xz -C "$jdk" --strip-components=1
  export JAVA_HOME="$jdk"
  export PATH="$JAVA_HOME/bin:$PATH"
fi

# Clone and build
[ -d TrikeShed ] || git clone --recurse-submodules https://github.com/jnorthrup/TrikeShed.git
cd TrikeShed
./gradlew runOroborosDaemon
```

After startup, open **http://localhost:8888** and interact with the daemon.

## Agent Notes

- 2026-11-02: Added to workspace. Cloned repository to repos/trikeshed.
- 2026-11-02: Project features causal text analysis, Rete production-rule engine, memory-mapped columnar core, and LCNC visual editor.
- 2026-11-02: Written in Kotlin, targets JDK 25 and GraalVM. Supports JSON, YAML, CBOR parsing with content-addressed storage and WAL.
- 2026-11-02: Includes agent isolation harness with revocable guest processes and model council seats.
- 2026-11-02: Features durable job nexus with Kanban board on write-ahead log, surviving daemon restarts.
- 2026-11-02: Userspace Btrfs operations with native image creation, volume conversion, and Zstd/LZ4 metadata.
- 2026-11-02: Test suite rebuilt from ~20 @Test cases in Feb 2026 to ~4,400 in Oct 2026.
- 2026-11-02: Council seat model deliberation with identity preservation and refusal tracking.
- 2026-11-02: Oroboros daemon history absorption and hot-swapping while running.