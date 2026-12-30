// Turnkey: register autofactory in a running factory2, pick the model, queue TODO5.md.
// Usage: node scripts/queue-autofactory.mjs [model]
// Server: pnpm --dir factory2 factory (ws://127.0.0.1:8092/ws)
import WebSocket from 'ws';

const wsUrl = process.env.FACTORY_WS ?? 'ws://127.0.0.1:8092/ws';
const repoPath = process.env.AUTOFACTORY_REPO ?? '/home/me/bizagent/autofactory';
const model =
  process.argv[2] ??
  process.env.AUTOFACTORY_MODEL ??
  'nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b';
const planPath = process.env.AUTOFACTORY_PLAN ?? 'TODO5.md';
const projectName = process.env.AUTOFACTORY_NAME ?? 'autofactory';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const ws = new WebSocket(wsUrl);
      await new Promise((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
      });
      const client = { ws, nextId: 1, pending: new Map(), snapshot: null };
      let ready;
      const readyP = new Promise((resolve) => (ready = resolve));
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'snapshot') {
          client.snapshot = msg.snapshot;
          ready();
          return;
        }
        if (msg.id !== undefined) {
          const entry = client.pending.get(msg.id);
          if (!entry) return;
          client.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(String(msg.error)));
          else entry.resolve(msg.result);
        }
      });
      await readyP;
      return client;
    } catch {
      await sleep(100);
    }
  }
  throw new Error(`factory2 server not reachable at ${wsUrl}`);
}

function call(client, method, params = {}) {
  const id = client.nextId++;
  return new Promise((resolve, reject) => {
    client.pending.set(id, { resolve, reject });
    client.ws.send(JSON.stringify({ id, method, params }));
  });
}

async function waitFor(client, check, ms = 3000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (client.snapshot && check(client.snapshot)) return;
    await sleep(25);
  }
}

async function main() {
  const client = await connect();

  // 1. project
  let project = client.snapshot.projects.find((p) => p.repo_path === repoPath);
  if (!project) {
    await call(client, 'project.add', { repoPath, name: projectName });
    console.log(`registered project: ${repoPath}`);
  } else {
    console.log(`project already registered: ${project.id}`);
  }
  await waitFor(client, (s) => s.projects.some((p) => p.repo_path === repoPath));
  project = client.snapshot.projects.find((p) => p.repo_path === repoPath);
  if (!project) throw new Error('project not found after registration');

  // 2. model in queue
  let modelRow = client.snapshot.models.find((m) => m.identifier === model);
  if (!modelRow) {
    await call(client, 'model.add', { identifier: model });
    console.log(`added model: ${model}`);
  } else {
    console.log(`model already in queue: ${modelRow.identifier}`);
  }
  await waitFor(client, (s) => s.models.some((m) => m.identifier === model));
  modelRow = client.snapshot.models.find((m) => m.identifier === model);
  if (modelRow && modelRow.enabled === false) {
    await call(client, 'model.setEnabled', { id: modelRow.id, enabled: true });
    console.log(`enabled model: ${model}`);
  }

  // 3. lane preference: use this model first for this project
  if (project.model !== model) {
    await call(client, 'project.setModel', { id: project.id, model });
    console.log(`project model set: ${model}`);
  }

  // 4. queue the plan unless an identical plan task is already queued/running
  const active = client.snapshot.tasks.find(
    (t) =>
      t.project_id === project.id &&
      (t.plan_path === planPath || t.path === planPath) &&
      (t.status === 'queued' || t.status === 'running'),
  );
  let task;
  if (active) {
    task = active;
    console.log(`plan task already active: ${task.id} (${task.status})`);
  } else {
    task = await call(client, 'task.add', { projectId: project.id, path: planPath, dispatch: 'continue' });
    console.log(`queued plan task: ${task.id} (${task.status})`);
  }

  // 5. report state
  await waitFor(client, (s) => s.tasks.some((t) => t.id === task?.id));
  const info = await call(client, 'project.info', { id: project.id });
  console.log(
    JSON.stringify(
      {
        projectId: project.id,
        repoPath,
        model,
        planPath,
        taskId: task?.id ?? null,
        todoFiles: info?.todoFiles ?? [],
        plan: info?.plan ?? null,
        branch: info?.branch ?? null,
      },
      null,
      2,
    ),
  );
  client.ws.close();
}

main().catch((err) => {
  console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
