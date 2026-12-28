import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';

/** Metrics endpoint (JSON for Prometheus/Grafana scraping; Prometheus text with ?format=prometheus or Accept: text/plain). */
export function registerMetrics(app: FastifyInstance, db: Database): void {
  app.get('/metrics', async (req, reply) => {
    const projects = db.prepare('SELECT COUNT(*) AS n FROM projects').get() as { n: number };
    const tasks = db.prepare('SELECT COUNT(*) AS n FROM tasks').get() as { n: number };
    const runs = db.prepare('SELECT COUNT(*) AS n FROM runs').get() as { n: number };
    const events = db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number };
    const models = db.prepare('SELECT COUNT(*) AS n FROM models').get() as { n: number };
    const queuedTasks = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status = 'queued'").get() as { n: number };
    const runningTasks = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status = 'running'").get() as { n: number };
    const runningRuns = db.prepare("SELECT COUNT(*) AS n FROM runs WHERE status = 'running'").get() as { n: number };
    const mem = process.memoryUsage();
    const metrics = {
      timestamp: Date.now(),
      uptime_seconds: Math.floor(process.uptime()),
      projects: projects.n,
      tasks_total: tasks.n,
      tasks_queued: queuedTasks.n,
      tasks_running: runningTasks.n,
      runs_total: runs.n,
      runs_running: runningRuns.n,
      events: events.n,
      models: models.n,
      memory: {
        rss_bytes: mem.rss,
        heap_used_bytes: mem.heapUsed,
        heap_total_bytes: mem.heapTotal,
        external_bytes: mem.external,
      },
      cpu: process.cpuUsage(),
    };
    const query = (req.query ?? {}) as { format?: string };
    const wantsPrometheus =
      query.format === 'prometheus' ||
      query.format === 'prom' ||
      String(req.headers.accept ?? '').includes('text/plain');
    if (!wantsPrometheus) return metrics;
    const gauges: Array<[string, number, string]> = [
      ['factory2_uptime_seconds', metrics.uptime_seconds, 'Process uptime in seconds'],
      ['factory2_projects', metrics.projects, 'Projects in the workspace'],
      ['factory2_tasks_total', metrics.tasks_total, 'Tasks in the database'],
      ['factory2_tasks_queued', metrics.tasks_queued, 'Tasks waiting in the queue'],
      ['factory2_tasks_running', metrics.tasks_running, 'Tasks currently running'],
      ['factory2_runs_total', metrics.runs_total, 'Runs in the database'],
      ['factory2_runs_running', metrics.runs_running, 'Runs currently running'],
      ['factory2_events', metrics.events, 'Retained events'],
      ['factory2_models', metrics.models, 'Configured models'],
      ['factory2_memory_rss_bytes', metrics.memory.rss_bytes, 'Resident set size in bytes'],
      ['factory2_memory_heap_used_bytes', metrics.memory.heap_used_bytes, 'Heap used in bytes'],
      ['factory2_memory_heap_total_bytes', metrics.memory.heap_total_bytes, 'Heap total in bytes'],
      ['factory2_memory_external_bytes', metrics.memory.external_bytes, 'External memory in bytes'],
    ];
    const cpu = process.cpuUsage();
    gauges.push(
      ['factory2_cpu_user_seconds', cpu.user / 1_000_000, 'CPU user time in seconds'],
      ['factory2_cpu_system_seconds', cpu.system / 1_000_000, 'CPU system time in seconds'],
    );
    const lines: string[] = [];
    for (const [name, value, help] of gauges) {
      lines.push(
        `# HELP ${name} ${help}`,
        `# TYPE ${name} gauge`,
        `${name} ${Number.isInteger(value) ? value : value.toFixed(6)}`,
      );
    }
    lines.push('# EOF');
    return reply.type('text/plain; version=0.0.4; charset=utf-8').send(lines.join('\n') + '\n');
  });
}
