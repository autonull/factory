> **Archived v1 specification.** Superseded by `factory2/` and `TODO.factory.1.md`. Kept for reference; not the active plan.

Below is the consolidated implementation specification. It incorporates the requirements discussed, distinguishes essential functionality from future extensions, and provides architectural decisions, workflows, data models, state transitions, and acceptance criteria.

The intended audience is an OpenCode coding session that will use this document as its primary development blueprint.

# Software Factory

## Complete Product and Technical Specification

**Version:** 1.0\
**Status:** Approved architectural baseline\
**Implementation language:** TypeScript / Node.js\
**Initial deployment:** Single machine\
**Future deployment:** Multi-machine capable\
**Primary coding environment:** OpenCode

---

# 1. Product Overview

## 1.1 Purpose

Build a self-contained, web-based software factory that autonomously manages development work across multiple software projects.

The system coordinates OpenCode executions, manages task queues, selects coding models, monitors provider availability, tracks Git changes, manages automated testing and verification, and provides a real-time dashboard.

The primary objective is to eliminate the need for continuous human supervision of coding sessions.

The user should be able to:

1. Register multiple software projects.
2. Give each project a queue of TODO files to implement.
3. Start the factory and let it work autonomously.
4. Have it repeatedly invoke OpenCode with predefined prompts.
5. Automatically detect completed tasks and advance the queue.
6. Execute optional review and maintenance prompts.
7. Switch models when providers become unavailable.
8. Monitor all activity from a single dashboard.
9. Leave the system running overnight or indefinitely.
10. Intervene only when decisions, approvals, or exceptional circumstances require human attention.

This is not an agent framework. It is a persistent development orchestration system that uses OpenCode as its execution engine.

## 1.2 Core Philosophy

The system should be:

- **Autonomous:** Continue working without waiting for human input between ordinary tasks.
- **Observable:** Make every project, execution, task, and test status visible.
- **Persistent:** Retain state across server restarts and interrupted executions.
- **Efficient:** Avoid unnecessary model calls, redundant testing, and repeated work.
- **Resilient:** Recover from model outages, process failures, and interrupted sessions.
- **Simple:** Use prompts and task files rather than introducing unnecessary agent abstractions.
- **Extensible:** Support additional languages, models, providers, and machines later.

The backend is authoritative. The dashboard is its control and visualization interface.

---

# 2. Technology Architecture

## 2.1 Recommended Technology Stack

| Component               | Technology                                                       |
| ----------------------- | ---------------------------------------------------------------- |
| Runtime                 | Node.js                                                          |
| Language                | TypeScript                                                       |
| Backend                 | Fastify                                                          |
| Frontend                | React + TypeScript                                               |
| UI styling              | Tailwind CSS                                                     |
| Database                | SQLite                                                           |
| Database access         | Drizzle ORM                                                      |
| Real-time communication | WebSockets                                                       |
| Process execution       | Node.js child processes                                          |
| OpenCode integration    | Official TypeScript SDK where supported; CLI adapter as fallback |
| Git integration         | Git CLI                                                          |
| Validation              | Zod                                                              |
| Testing                 | Vitest                                                           |
| Logging                 | Structured application logging                                   |
| Packaging               | Standard Node.js application                                     |

Use a modular monolith initially.

Do not introduce microservices, distributed message brokers, Kubernetes, or unnecessary infrastructure in version one.

The architecture must permit future extraction of execution workers and support multiple machines without requiring a fundamental redesign.

## 2.2 High-Level Architecture

The system consists of these major subsystems:

1. Web dashboard.
2. REST API and WebSocket server.
3. Project manager.
4. Task and queue manager.
5. Orchestration state machine.
6. OpenCode execution adapter.
7. Model and provider manager.
8. Internal CI and verification engine.
9. Git integration.
10. Context management.
11. Scheduling and recovery.
12. Notification and intervention management.

All subsystems communicate through defined internal interfaces.

The database stores authoritative application state.

The filesystem stores project source code, TODO documents, execution artifacts, and other project-owned files.

---

# 3. Project Management

## 3.1 Multiple Projects

The factory must support multiple independent projects.

Each project has:

- Unique ID.
- Display name.
- Repository path.
- Optional remote Git URL.
- Default branch.
- Project description.
- Programming language classification.
- Project configuration.
- TODO queue configuration.
- Prompt configuration.
- Model preferences.
- Verification configuration.
- Maintenance configuration.
- Current execution state.
- Project health information.

Initially, projects reside on the same machine.

Design project registration and execution interfaces so projects can eventually be assigned to remote workers.

## 3.2 Project Registration

The dashboard must support adding, editing, pausing, resuming, and removing projects.

Project registration should automatically inspect the repository and identify:

- Programming languages.
- Package managers.
- Project manifests.
- Build systems.
- Existing test frameworks.
- Existing linting and type-checking tools.
- Git configuration.
- Existing TODO documents.
- Existing OpenCode configuration where applicable.

Initial language support:

- TypeScript.
- JavaScript where relevant to TypeScript projects.
- Python.

The architecture should permit additional languages later.

## 3.3 Project-Level Configuration

Each project should have configurable:

- TODO directory and queue ordering.
- Continuation prompt.
- Completion detection strategy.
- Optional review prompt.
- Review requirements.
- Model selection preferences.
- Execution retry limits.
- Git behavior.
- Verification policies.
- Maintenance prompts.
- Scheduling preferences.
- Resource limits.

Provide sensible defaults so adding a project requires minimal configuration.

---

# 4. Task Management

## 4.1 TODO Files as the Primary Work Definition

The existing development workflow uses individual TODO files.

Preserve this workflow.

A TODO file describes implementation work and remains the source of truth for its requirements and implementation progress.

The factory should not require users to migrate their existing TODO files into a proprietary task format.

Support Markdown TODO files initially.

The factory maintains a separate record of execution metadata rather than continually modifying TODO files with orchestration information.

## 4.2 Separate Task Metadata

Create separate persistent records for:

- Task ID.
- Project ID.
- TODO file path.
- Queue position.
- Task status.
- Execution count.
- Current execution ID.
- Last execution timestamp.
- Completion timestamp.
- Associated commits.
- Review status.
- Verification status.
- Error information.
- Last known progress.
- Execution history.

The TODO document contains implementation requirements and human-readable progress.

The database contains orchestration state and execution history.

Do not unnecessarily duplicate the entire TODO document in the database.

## 4.3 Queue Management

Each project has an ordered queue of TODO files.

Required operations:

- Add TODO files.
- Remove TODO files.
- Reorder tasks.
- Pause individual tasks.
- Skip tasks.
- Retry failed tasks.
- View completed tasks.
- Reopen tasks.
- Import existing TODO files.

The queue should support explicit ordering rather than relying exclusively on alphabetical filenames.

Task selection should skip completed, paused, and blocked tasks unless explicitly instructed otherwise.

## 4.4 Generic Prompt Jobs

Not all work comes from TODO files.

Support reusable prompt-based jobs, including:

- UI cleanup.
- UI audits.
- Architecture reviews.
- Code cleanup.
- Documentation improvements.
- Dependency reviews.
- Technical debt identification.
- General maintenance.

A generic prompt job has:

- Name.
- Description.
- Prompt.
- Target project.
- Schedule or queue position.
- Execution settings.
- Completion criteria.
- Optional recurrence.

These jobs use the same OpenCode execution engine as TODO implementation.

They must not require a separate agent architecture.

## 4.5 Alternate Work When the TODO Queue Is Empty

An empty TODO queue must not necessarily mean the factory becomes permanently idle.

Support configurable fallback jobs.

Examples:

- UI audit.
- Code quality review.
- Architecture audit.
- Documentation review.
- Technical debt identification.
- Dependency health review.

Fallback jobs should run only when no eligible implementation task exists.

They must not repeatedly execute the same maintenance task without purpose.

Each maintenance job should have a recurrence interval, cooldown, or completion record.

Maintenance must not starve implementation work when new TODOs arrive.

The dashboard must distinguish implementation work from maintenance work.

---

# 5. Orchestration State Machine

## 5.1 General Principles

The orchestration engine is the heart of the factory.

It controls which task runs, when OpenCode is invoked, how completion is determined, and what happens next.

There must be no more than one active OpenCode execution per project.

Different projects may execute concurrently.

Provider-level concurrency limits apply independently.

The state machine must be persisted so it can recover after application restarts.

## 5.2 Project Execution States

The initial state model:

| State      | Description                                                 |
| ---------- | ----------------------------------------------------------- |
| IDLE       | No current execution; awaiting eligible work.               |
| SELECTING  | Selecting the next task or fallback job.                    |
| PREPARING  | Building execution context and resolving configuration.     |
| EXECUTING  | OpenCode is actively working.                               |
| CHECKING   | Evaluating whether the task is complete.                    |
| REVIEWING  | Optional review prompt is running.                          |
| VERIFYING  | Required verification is being evaluated.                   |
| COMMITTING | Git changes are being committed.                            |
| ADVANCING  | Recording completion and selecting subsequent work.         |
| BLOCKED    | Human intervention or an unresolved issue is required.      |
| PAUSED     | Project execution has been intentionally paused.            |
| FINISHED   | No eligible work remains and no fallback work is scheduled. |
| ERROR      | An unrecoverable orchestration error occurred.              |

## 5.3 Main Execution Flow

1. Select the next eligible TODO.
2. Load its contents.
3. Build execution context.
4. Select an available model.
5. Start OpenCode.
6. Stream execution events and optionally console output.
7. Wait for execution to finish.
8. Inspect task completion status.
9. If incomplete, invoke the continuation prompt again.
10. If complete, optionally run a review.
11. Evaluate required verification results.
12. Commit the completed work.
13. Record completion.
14. Advance to the next TODO.
15. If the queue is empty, select eligible fallback work.
16. If no work is available, enter IDLE or FINISHED as appropriate.

## 5.4 State Transitions

| Current state | Condition               | Next state              |
| ------------- | ----------------------- | ----------------------- |
| IDLE          | Work available          | SELECTING               |
| SELECTING     | Task selected           | PREPARING               |
| SELECTING     | No implementation tasks | SELECTING fallback jobs |
| SELECTING     | No eligible work        | FINISHED                |
| PREPARING     | Context ready           | EXECUTING               |
| EXECUTING     | OpenCode completes      | CHECKING                |
| EXECUTING     | Recoverable failure     | PREPARING or retry      |
| EXECUTING     | Unrecoverable failure   | BLOCKED                 |
| CHECKING      | Task incomplete         | PREPARING               |
| CHECKING      | Task complete           | REVIEWING or VERIFYING  |
| REVIEWING     | Approved                | VERIFYING               |
| REVIEWING     | Changes requested       | PREPARING               |
| VERIFYING     | Verification acceptable | COMMITTING              |
| VERIFYING     | Verification fails      | PREPARING or BLOCKED    |
| COMMITTING    | Commit succeeds         | ADVANCING               |
| ADVANCING     | More work exists        | SELECTING               |
| ADVANCING     | No more work            | FINISHED                |

Transitions must be validated and recorded.

The state machine must prevent invalid transitions and duplicate execution.

## 5.5 Completion Detection

Completion must not depend exclusively on an OpenCode process exiting successfully.

Use multiple signals:

- Explicit completion declaration in the TODO document.
- Recognized completion markers where configured.
- Task metadata.
- Optional structured completion output from OpenCode.
- Required verification results.
- Review status when review is required.

Completion criteria must be configurable per project and task.

The system should not silently mark ambiguous work as complete.

If completion cannot be established, return to execution or mark the task BLOCKED according to configured retry limits.

## 5.6 Optional Review Stage

Review must be configurable.

Possible policies:

- Disabled.
- Always review.
- Review selected tasks.
- Review based on task labels or risk.
- Review only when explicitly requested.

A review uses a separate configurable prompt.

The reviewer should inspect the implementation and provide actionable feedback.

If changes are required, return the task to EXECUTING with the review feedback included in context.

Avoid endless review loops by implementing retry limits and human escalation.

---

# 6. OpenCode Integration

## 6.1 Execution Interface

OpenCode is the coding execution engine.

The factory must be able to:

- Start OpenCode sessions.
- Select a model.
- Select a project working directory.
- Submit prompts.
- Continue existing sessions where appropriate.
- Receive execution events.
- Capture output.
- Detect completion.
- Detect errors.
- Stop executions.
- Recover or reconcile execution status after interruptions.

Use the official OpenCode TypeScript SDK if it supports the required operations.

If an SDK operation is unavailable or unsuitable, use a CLI adapter.

Do not assume SDK and CLI capabilities are interchangeable. Validate the supported API and event contracts during implementation.

Create a stable internal interface so the rest of the application does not depend directly on OpenCode implementation details.

## 6.2 Prompt Templates

Prompts should be configurable and reusable.

Initial required prompts:

1. Continue implementing a TODO file.
2. Review completed work.
3. UI audit.
4. Code cleanup.
5. Architecture audit.
6. Documentation review.
7. General maintenance.

The default continuation prompt should preserve the existing workflow:

- Read the designated TODO file.
- Determine what remains.
- Continue implementing.
- Update progress in the TODO document.
- Record useful discoveries and information for future sessions.
- Update completion status when appropriate.
- Commit changes according to project Git policy.

The factory should supply the task filename and execution context automatically.

## 6.3 Execution Context

Every execution should receive relevant information, including:

- Project identity and description.
- Repository location.
- Current task.
- TODO contents.
- Previous execution summary.
- Relevant project knowledge.
- Recent commits.
- Current test status.
- Existing test failures.
- Relevant stale verification results.
- Review feedback.
- Applicable project instructions.
- Model and execution constraints.

Avoid dumping excessive historical information into prompts.

Context should be summarized and relevant.

## 6.4 Session Management

Persist:

- OpenCode session identifier.
- Execution identifier.
- Model used.
- Prompt template.
- Start time.
- End time.
- Process status.
- Exit information.
- Output references.
- Associated task.
- Associated commits.

Support configurable behavior for creating a new session versus continuing an existing one.

Default to a fresh execution context when this is safer or more reliable, while preserving project knowledge and task progress externally.

---

# 7. Model and Provider Management

## 7.1 Purpose

The user prioritizes high-quality coding models at the lowest possible cost.

Free models and unlimited plans are particularly desirable.

Model availability and provider conditions change frequently.

The system must therefore support an editable model catalog rather than hardcoding a fixed list.

## 7.2 Model Catalog

Provide an interface to:

- Discover available models.
- Add models manually.
- Edit model identifiers.
- Enable or disable models.
- Remove models.
- Refresh available model information.
- View provider information.
- Select preferred models.
- Configure fallback models.

Where supported, retrieve models from OpenCode's configured providers.

Also support manual model entry when discovery is unavailable.

The initial catalog should prioritize leading coding models, including available free and low-cost options.

Do not assume a model remains free, unlimited, or available indefinitely.

Display provider metadata and availability information when known.

## 7.3 Model Configuration

Each model record should support:

- Provider.
- Provider connection/account.
- Model identifier.
- Display name.
- Enabled status.
- Selection priority.
- Availability status.
- Context-window information where available.
- Known pricing information where available.
- User-defined notes.
- Last successful execution.
- Last failure.
- Temporary cooldown.

Support project-specific restrictions as a future extension.

For version one, use a straightforward enabled model list and ordered fallback preferences.

## 7.4 Provider Concurrency

Avoid overloading individual provider connections.

Implement configurable concurrency limits.

Default behavior:

- One active execution per project.
- One active execution per provider connection unless explicitly configured otherwise.
- Independent limits for separate provider accounts.
- Respect known rate limits when available.

Model selection must consider the provider connection, not merely the model name.

## 7.5 Automatic Failover

When a provider or model becomes unavailable:

1. Detect the failure.
2. Classify the failure.
3. Mark the affected connection or model as temporarily unavailable where appropriate.
4. Apply cooldown and retry policy.
5. Select the next eligible model.
6. Resume or restart execution safely.
7. Record the failover event.
8. Notify the dashboard.

Distinguish:

- Authentication failures.
- Rate limits.
- Provider outages.
- Model availability failures.
- Network errors.
- Execution-specific errors.
- Invalid model configuration.

Do not automatically switch models for every coding error.

Failover must preserve task progress and avoid duplicate commits.

---

# 8. Internal CI and Test Intelligence

## 8.1 Purpose

The software factory must provide its own CI and verification functionality.

It must not require GitHub Actions, GitLab CI, or another external CI service.

The user should not need to manually configure test infrastructure for ordinary supported projects.

The factory should discover existing project tooling and manage verification automatically.

## 8.2 Language Support

Initial support:

- TypeScript.
- JavaScript within TypeScript projects.
- Python.

The architecture should support future language adapters.

## 8.3 Automatic Project Detection

Inspect project files to discover:

**TypeScript / JavaScript**

- package.json.
- Lockfiles.
- Existing test scripts.
- Vitest.
- Jest.
- Playwright.
- ESLint.
- TypeScript compiler configuration.
- Build commands.
- Package manager.

**Python**

- pyproject.toml.
- requirements files.
- pytest configuration.
- unittest.
- Ruff.
- Mypy.
- Build configuration.
- Virtual environments and package managers.

Do not blindly assume every project uses the same tooling.

Use existing project configuration whenever possible.

## 8.4 Automatic Verification

The factory should:

1. Detect available checks.
2. Determine how to execute them.
3. Create or reuse an appropriate execution environment.
4. Run tests and quality checks.
5. Capture results.
6. Record output and failures.
7. Associate results with the relevant Git revision.
8. Update project health.
9. Make results available to future OpenCode executions.

The verification engine should use isolated processes and enforce timeouts and resource limits.

Where a project already runs continuous tests or a development test watcher, the factory should be able to observe and integrate those results rather than launching unnecessary duplicate processes.

## 8.5 Test State Tracking

Each project should display:

- Tests passing.
- Tests failing.
- Tests currently running.
- Tests not yet discovered.
- Tests not yet executed.
- Stale results.
- Last successful verification.
- Last failed verification.

Test results must be associated with:

- Project.
- Commit SHA or working-tree fingerprint.
- Test suite.
- Environment.
- Tool version.
- Execution timestamp.
- Duration.
- Result.
- Failure details.

## 8.6 Intelligent Test Reuse

Avoid unnecessary test executions.

Maintain a verification history and determine whether previous results remain applicable.

Use:

- Git change detection.
- Relevant file changes.
- Test suite dependencies where discoverable.
- Configuration changes.
- Dependency and lockfile changes.
- Environment fingerprints.
- Commit identity.

A passing result must not automatically be considered valid after relevant code changes.

Use conservative invalidation when dependency relationships are unknown.

Support both:

- Exact-input result reuse.
- Carefully justified selective test execution.

If validity cannot be established, mark the result stale and rerun the relevant check.

## 8.7 Prompt Integration

Every new OpenCode execution should receive a concise verification summary.

Example:

```
PROJECT VERIFICATION STATUS

Last verified revision: abc123

Unit tests:
- TypeScript: 142 passed
- Python: 86 passed

Build:
- TypeScript: PASS

Lint:
- Python: PASS

Potentially stale:
- 12 tests associated with recently modified files

Outstanding failures:
- None

Review the existing verification status before
deciding which checks need to be executed.
Avoid repeating valid checks unnecessarily.
```

The execution should understand what has already passed, what is stale, and what remains unresolved.

## 8.8 Completion Gates

Verification policy should be configurable.

Examples:

- Tests required before task completion.
- Build required before task completion.
- Lint required before task completion.
- Selected checks required only for specific task types.
- Verification advisory for maintenance jobs.

Do not permanently block a task merely because a project has no existing test suite.

Distinguish unavailable checks from failed checks.

---

# 9. Git Management

## 9.1 Git Integration

The factory must manage Git operations and maintain traceability between tasks and commits.

Required functionality:

- Detect repository state.
- Inspect changed files.
- Read commit history.
- Associate commits with tasks.
- Record commit SHAs.
- Detect uncommitted changes.
- Identify conflicting changes.
- Support branch management.
- Support worktrees.
- Detect merge conflicts.

## 9.2 Commit Policy

The existing workflow expects OpenCode to commit after completing work.

Preserve this behavior.

The factory must verify that expected commits exist and record their identifiers.

Support configurable commit policies:

- OpenCode-managed commits.
- Factory-managed commits.
- Human approval before committing.

Default behavior should preserve the existing OpenCode-managed workflow.

Avoid duplicate commits if OpenCode has already committed successfully.

## 9.3 Isolation

Use Git worktrees where practical to prevent concurrent projects or execution contexts from interfering.

Never allow two active executions to modify the same project working directory concurrently.

Preserve user changes.

Do not automatically discard uncommitted user work.

---

# 10. Real-Time Output and Monitoring

## 10.1 Optional Output Streaming

The dashboard must optionally display live OpenCode execution output.

The user wants to be able to watch an execution without opening the OpenCode interface.

Support:

- Live console output.
- Structured OpenCode events.
- Execution progress.
- Tool activity where exposed.
- Errors.
- Model information.
- Session information.
- Process lifecycle events.

Streaming must be independently configurable per project and execution.

When streaming is disabled, lightweight execution status updates must continue.

## 10.2 Output Storage

Persist useful execution logs.

Support:

- Timestamped events.
- Execution identifiers.
- Log levels.
- Output references.
- Searchable execution history.
- Configurable log retention.

Avoid allowing unbounded logs to consume disk space.

## 10.3 Dashboard Execution View

For each active execution, show:

- Project.
- Current task.
- Current state.
- Selected model.
- Provider.
- Start time.
- Elapsed time.
- Latest output.
- Live output stream when enabled.
- Recent tool activity where available.
- Last successful commit.
- Current verification status.

Provide a way to inspect historical executions.

---

# 11. Dashboard

## 11.1 General Requirements

The dashboard is the primary user interface.

It should be clean, information-dense, responsive, and designed for monitoring multiple projects simultaneously.

It must not be responsible for executing or scheduling work. Those responsibilities belong to the backend.

## 11.2 Global Overview

The home page should display:

- Total projects.
- Active projects.
- Active executions.
- Queued tasks.
- Completed tasks.
- Blocked tasks.
- Failed executions.
- Overall test health.
- Provider availability.
- Current model usage where available.
- Recent activity.

## 11.3 Project Overview

Each project should have its own page showing:

- Project health.
- Current state.
- Current TODO.
- Task queue.
- Completed tasks.
- Upcoming tasks.
- Maintenance jobs.
- Test status.
- Recent commits.
- Current model.
- Recent execution history.
- Errors and intervention requests.

## 11.4 Task Management Interface

Allow the user to:

- View TODO files.
- Inspect task progress.
- Reorder tasks.
- Add tasks.
- Pause tasks.
- Skip tasks.
- Retry tasks.
- Reopen completed tasks.
- Launch generic prompt jobs.

## 11.5 Model Management Interface

Provide a model management page with:

- Available models.
- Provider information.
- Model identifiers.
- Enabled/disabled status.
- Priority.
- Connection status.
- Concurrency limits.
- Recent failures.
- Last successful execution.

Allow manual editing and discovery of available models.

## 11.6 Execution Controls

Global controls:

- Start factory.
- Pause factory.
- Resume factory.
- Stop new executions.
- Stop all executions.
- View intervention queue.

Project controls:

- Start.
- Pause.
- Resume.
- Stop current execution.
- Skip current task.
- Retry.
- Enable or disable maintenance.

Stopping an execution must be distinct from pausing a project.

## 11.7 Live Updates

Use WebSockets to update the dashboard without refreshing.

Update:

- Execution states.
- Queue positions.
- Logs.
- Model availability.
- Test results.
- Commit information.
- Project health.
- Alerts.

Implement reconnection and state reconciliation.

The dashboard must obtain the authoritative state from the API after reconnecting.

---

# 12. Scheduling and Unattended Operation

## 12.1 Continuous Operation

The factory should run continuously as a background service.

The dashboard may close without affecting executions.

## 12.2 Scheduling

Support:

- Immediate execution.
- Continuous queue processing.
- Scheduled maintenance.
- Recurring audits.
- Configurable execution windows.
- Overnight operation.

## 12.3 Recovery

On restart:

1. Load persisted project state.
2. Inspect active execution records.
3. Reconcile them against actual OpenCode sessions and operating-system processes.
4. Determine whether an execution is still running.
5. Recover or safely terminate orphaned processes.
6. Restore queue positions.
7. Revalidate uncertain task completion.
8. Resume eligible work.

Never blindly start a duplicate execution because the application restarted.

## 12.4 Retry Management

Implement configurable retry limits for:

- Provider failures.
- Network failures.
- Process crashes.
- Invalid execution responses.
- Verification failures.
- Review cycles.

Use exponential backoff for transient infrastructure failures.

Coding errors should generally return actionable feedback to OpenCode rather than being treated as infrastructure failures.

After repeated failures, mark the task BLOCKED and request human attention.

---

# 13. Human Intervention and Notifications

## 13.1 Intervention Queue

Create a centralized human intervention queue.

Reasons include:

- Unrecoverable provider failure.
- Authentication problem.
- Repeated execution failure.
- Unresolved merge conflict.
- Review rejection beyond retry limits.
- Ambiguous task completion.
- Destructive operation requiring approval.
- Missing project configuration.

## 13.2 Intervention Actions

The user should be able to:

- Approve.
- Reject.
- Retry.
- Skip.
- Edit task instructions.
- Change model.
- Resume.
- Pause.
- Abandon a task.

Store intervention history.

## 13.3 Notifications

Provide in-dashboard notifications initially.

Future notification channels may include email, desktop notifications, or messaging integrations.

Notifications should be configurable to avoid excessive noise.

---

# 14. Project Knowledge and Execution Memory

## 14.1 Purpose

Preserve useful information across OpenCode executions.

The factory should not rely on one long-running session to retain all context.

## 14.2 Knowledge Categories

Store:

- Architecture summaries.
- Development conventions.
- Important design decisions.
- Known issues.
- Useful implementation discoveries.
- Dependencies between components.
- Project-specific instructions.
- Previous execution summaries.

## 14.3 Context Selection

The context builder should retrieve relevant information for each task.

Avoid including the entire project history in every prompt.

Keep implementation progress in the TODO documents, orchestration metadata in the database, and reusable project knowledge in a separate knowledge store.

---

# 15. Security and Execution Isolation

The factory executes arbitrary project code and model-generated commands.

Security must be treated as a core architectural requirement.

Implement:

- Secure storage of provider credentials.
- No plaintext credentials in logs.
- Configurable execution working directories.
- Process timeouts.
- Resource limits where supported.
- Restricted environment-variable exposure.
- Safe handling of user-provided prompts.
- Explicit approval for destructive operations.
- Protection against accidental repository deletion.
- Audit logs for sensitive actions.

Use isolated execution environments where practical.

Do not expose the dashboard or execution API publicly without authentication.

For the initial local deployment, bind to localhost by default.

---

# 16. Database Design

Use SQLite initially.

Design the schema so it can migrate to PostgreSQL if multi-machine operation eventually requires it.

Suggested entities:

| Entity               | Purpose                                 |
| -------------------- | --------------------------------------- |
| projects             | Registered projects and configuration   |
| repositories         | Git repository information              |
| tasks                | TODO and generic job metadata           |
| queues               | Task ordering and queue configuration   |
| executions           | OpenCode execution records              |
| execution_events     | Structured execution events             |
| execution_logs       | Captured console output                 |
| prompts              | Reusable prompt templates               |
| models               | Model catalog                           |
| providers            | Provider connections                    |
| provider_health      | Availability and failure history        |
| verification_runs    | Test and build executions               |
| verification_results | Individual suite results                |
| verification_cache   | Validatable cached results              |
| commits              | Git commit records                      |
| reviews              | Review outcomes                         |
| project_knowledge    | Reusable project context                |
| maintenance_jobs     | Recurring maintenance definitions       |
| interventions        | Human approval and intervention records |
| settings             | Global and project-level settings       |
| audit_events         | Important application actions           |

All entities should have stable identifiers and timestamps.

Use database transactions for important state transitions.

Maintain a schema migration system.

---

# 17. API and Internal Interfaces

Use a versioned REST API and WebSockets.

Suggested API groups:

**Projects**

- GET /api/projects
- POST /api/projects
- GET /api/projects/:id
- PATCH /api/projects/:id
- DELETE /api/projects/:id

**Tasks**

- GET /api/projects/:id/tasks
- POST /api/projects/:id/tasks
- PATCH /api/tasks/:id
- POST /api/tasks/:id/retry
- POST /api/tasks/:id/skip

**Executions**

- GET /api/executions
- GET /api/executions/:id
- POST /api/projects/:id/start
- POST /api/projects/:id/pause
- POST /api/projects/:id/resume
- POST /api/executions/:id/stop

**Models**

- GET /api/models
- POST /api/models
- PATCH /api/models/:id
- DELETE /api/models/:id
- POST /api/models/discover

**Verification**

- GET /api/projects/:id/verification
- GET /api/projects/:id/verification/history
- GET /api/verification/:id

**Interventions**

- GET /api/interventions
- POST /api/interventions/:id/resolve

**Maintenance**

- GET /api/maintenance
- POST /api/maintenance
- PATCH /api/maintenance/:id

**System**

- GET /api/system/status
- POST /api/system/pause
- POST /api/system/resume

WebSocket events should include:

- project.state.changed
- task.state.changed
- execution.started
- execution.output
- execution.event
- execution.completed
- execution.failed
- model.status.changed
- provider.status.changed
- verification.started
- verification.completed
- commit.created
- intervention.created
- system.status.changed

Use consistent event envelopes with event ID, timestamp, project ID, and relevant entity ID.

---

# 18. Multi-Machine Future Architecture

Version one runs on one machine.

However, avoid assumptions that prevent future distributed execution.

The future architecture should permit:

- Central orchestration server.
- Multiple execution workers.
- Workers assigned to different machines.
- Worker registration and health monitoring.
- Project-to-worker assignment.
- Provider concurrency coordination.
- Remote execution logs.
- Worker recovery and reassignment.

Use stable project and execution identifiers.

Define execution interfaces independently of the local process implementation.

Do not implement distributed infrastructure in version one.

---

# 19. Version One Scope

The initial release should deliver a genuinely usable software factory rather than a collection of architectural placeholders.

## Required Version One Features

1. Node.js/TypeScript backend.
2. React web dashboard.
3. SQLite persistence.
4. Multiple project registration.
5. TypeScript and Python project detection.
6. TODO file queue management.
7. Generic prompt jobs.
8. Persistent orchestration state machine.
9. One active OpenCode execution per project.
10. OpenCode programmatic integration.
11. Configurable continuation prompt.
12. Optional review stage.
13. Live execution streaming.
14. Editable model catalog.
15. Model discovery where supported.
16. Provider concurrency management.
17. Provider/model health detection.
18. Automatic failover.
19. Git commit tracking.
20. Internal automated CI and verification.
21. Test history and status dashboard.
22. Intelligent verification result reuse.
23. Verification summaries in execution prompts.
24. Fallback maintenance jobs.
25. Execution recovery after restart.
26. Global and project-level controls.
27. Human intervention queue.
28. Structured logs and execution history.

## Later Enhancements

- Advanced task dependency graphs.
- Project-specific model selection policies.
- Cost optimization and model benchmarking.
- Multi-machine execution workers.
- Advanced knowledge retrieval.
- Additional programming languages.
- External notification integrations.
- Advanced analytics.
- Automated planning and task generation.
- More sophisticated security isolation.

---

# 20. Implementation Plan

Implement incrementally.

Each phase must produce working, testable functionality.

## Phase 1: Foundation

- Initialize Node.js/TypeScript application.
- Establish project structure.
- Configure SQLite and migrations.
- Implement core database entities.
- Implement project registration.
- Implement repository inspection.
- Implement basic API.

**Deliverable:** A functioning backend that can register and persist projects.

## Phase 2: Task Management and State Machine

- Implement TODO discovery.
- Implement queue management.
- Implement task metadata.
- Implement state machine.
- Implement generic prompt jobs.
- Implement persistent scheduling.
- Implement retry and blocked states.

**Deliverable:** The factory can select and manage work without executing OpenCode yet.

## Phase 3: OpenCode Execution

- Validate SDK capabilities.
- Implement OpenCode adapter.
- Implement CLI fallback.
- Implement prompt templates.
- Implement session management.
- Implement process monitoring.
- Implement output streaming.
- Implement execution recovery.

**Deliverable:** The factory can autonomously execute and continue TODO tasks.

## Phase 4: Model Management

- Implement provider discovery.
- Implement editable model catalog.
- Implement model selection.
- Implement connection concurrency.
- Implement availability monitoring.
- Implement automatic failover.
- Implement failure classification.

**Deliverable:** The factory can select and switch coding models automatically.

## Phase 5: Internal CI and Verification

- Implement TypeScript detection.
- Implement Python detection.
- Discover existing test frameworks.
- Implement build and test execution.
- Implement verification history.
- Implement result validity and cache management.
- Implement test status reporting.
- Implement prompt context integration.

**Deliverable:** Projects receive automated verification without external CI services.

## Phase 6: Git and Completion

- Implement Git inspection.
- Implement commit association.
- Implement branch and worktree support.
- Implement completion detection.
- Implement optional review.
- Implement verification gates.
- Implement task advancement.

**Deliverable:** Complete implementation tasks can be verified, recorded, and automatically advanced.

## Phase 7: Dashboard

- Implement global overview.
- Implement project pages.
- Implement task queue interface.
- Implement live execution view.
- Implement model management interface.
- Implement test health interface.
- Implement intervention queue.
- Implement global and project controls.

**Deliverable:** A complete operational dashboard.

## Phase 8: Autonomous Operation and Hardening

- Implement fallback maintenance.
- Implement recurring schedules.
- Implement full restart recovery.
- Implement resource controls.
- Implement security safeguards.
- Implement audit logging.
- Test long-running operation.
- Test provider outages.
- Test interrupted executions.
- Test simultaneous project execution.

**Deliverable:** A reliable unattended software factory.

---

# 21. Acceptance Criteria

The initial release is considered functional when all the following scenarios work.

## Scenario A: Basic Autonomous Development

1. Register a project.
2. Add three TODO files.
3. Start the project.
4. Factory selects the first TODO.
5. Factory starts OpenCode.
6. OpenCode implements part of the task.
7. OpenCode updates progress.
8. Factory detects incomplete status.
9. Factory starts another continuation execution.
10. Task becomes complete.
11. Git commit is recorded.
12. Factory advances to the next TODO.

No manual intervention should be necessary during ordinary execution.

## Scenario B: Optional Review

1. Enable review for a project.
2. Complete a TODO.
3. Factory invokes the review prompt.
4. Review identifies a problem.
5. Factory sends feedback to OpenCode.
6. OpenCode addresses the issue.
7. Review is repeated.
8. Task proceeds after approval and required verification.

The review stage must also be disableable.

## Scenario C: Model Failover

1. Configure multiple models.
2. Start an execution using the preferred model.
3. Simulate provider unavailability.
4. Factory detects the failure.
5. Factory marks the connection unavailable.
6. Another eligible model is selected.
7. Work resumes without losing task progress.
8. The dashboard records the failover.

## Scenario D: Verification Intelligence

1. Register a TypeScript project.
2. Factory discovers its test tooling.
3. Factory runs initial verification.
4. Results appear on the dashboard.
5. A TODO modifies relevant source files.
6. Previously passing affected results become stale.
7. The next execution receives a verification summary.
8. Relevant checks are rerun.
9. Unaffected valid results are reused where safe.

Repeat with a Python project.

## Scenario E: Overnight Operation

1. Start multiple projects.
2. Queue implementation tasks.
3. Close the dashboard.
4. Allow the factory to run.
5. Simulate a provider outage.
6. Verify automatic failover.
7. Restart the application.
8. Verify recovery and reconciliation.
9. Confirm no duplicate executions or commits.
10. Open the dashboard and inspect the complete history.

## Scenario F: Empty Queue

1. Complete all implementation tasks.
2. Configure fallback maintenance jobs.
3. Verify maintenance work begins.
4. Add a new implementation task.
5. Verify implementation work takes priority.
6. Verify maintenance does not starve the implementation queue.

## Scenario G: Dashboard Monitoring

1. Start an execution.
2. View its live output.
3. Disable output streaming.
4. Confirm status updates continue.
5. Inspect historical logs.
6. View test results.
7. Pause the project.
8. Resume the project.
9. Confirm backend execution state remains authoritative.

---

# 22. Development Instructions

The implementation should follow these principles throughout development:

1. Build a working system incrementally.
2. Do not attempt to implement the entire specification in one enormous coding session.
3. Maintain a master TODO document with individually verifiable implementation tasks.
4. Break large features into smaller tasks.
5. Update implementation progress in the relevant TODO files.
6. Maintain architectural documentation.
7. Keep database migrations version-controlled.
8. Write automated tests for core business logic.
9. Do not introduce unnecessary abstractions.
10. Do not implement future multi-machine functionality prematurely.
11. Preserve existing OpenCode workflows wherever practical.
12. Ensure each completed task has an identifiable Git commit.
13. Keep the dashboard functional throughout development.
14. Prefer established libraries over reinventing infrastructure.
15. Document architectural decisions when they materially affect future development.

The factory itself should eventually be capable of developing and maintaining its own codebase.

---

# 23. Final Product Definition

The finished product is a persistent, autonomous software factory.

It manages multiple projects, each with its own ordered work queue and execution state.

It uses OpenCode to implement tasks through configurable prompts.

It automatically determines when work is incomplete or complete, optionally reviews implementations, manages Git commits, and advances to the next task.

When implementation work is exhausted, it can perform scheduled maintenance.

It manages coding models and provider connections, respects concurrency limits, and automatically switches to available alternatives when providers fail.

It provides internal CI and verification for TypeScript and Python projects, tracks test health, intelligently reuses valid results, and supplies verification context to future coding executions.

It provides a real-time dashboard with execution streaming, project monitoring, model management, task management, and centralized human intervention.

It runs unattended, persists its state, and recovers from interruptions.

**The ultimate objective is simple: the user provides direction and priorities; the factory continuously executes, verifies, records, and advances development work.**

The user should spend their time deciding what should be built and evaluating meaningful results, not repeatedly starting coding sessions, checking progress files, switching models, or supervising routine execution.

## **Implementation recommendation**

Start with Phase 1 and Phase 2, but have the coding session maintain a master implementation TODO derived from the complete specification. Each phase should leave the application in a working state.

One particularly important instruction: **do not let the implementation session simplify away the model failover, verification intelligence, or persistent state machine just because those features are harder.** They are fundamental to the product, even if some are implemented in later phases.

