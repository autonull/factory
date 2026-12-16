// Wrap up & hand off live check (toy only, `.8` S5): a Continue turn
// pushes the toy session past the 90% red threshold (limit seeded via
// a temp models.dev catalog), the prompt line warns inline, and the
// Session Details section's Wrap up button takes the factory-synthetic
// path — TODO2.md written from deterministic facts + committed, lane
// session ended, and the next turn lands Fresh on TODO2.md.
// Manual script — see ./README.md. `.10` R7 port: open the collapsible
// Session section inside Details.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rig, makeRepo, TOY_CFG } from './harness.ts';
import type { Project } from '@factory/shared';

// Seeded catalog: toy model window 8500 so the toy Continue reading
// (cache.read 8000 + input) lands ≥90% without a real provider.
const CATALOG = '/tmp/opencode/factory-wrapup-models.json';
mkdirSync('/tmp/opencode', { recursive: true });
writeFileSync(CATALOG, JSON.stringify({
  toy: { models: { 'toy-model': { limit: { context: 8500 } } } },
}));

await rig(
  { prefix: 'factory-wrapup-', bin: 'toy', extraEnv: { FACTORY_MODELS_DEV_CACHE: CATALOG } },
  async ({ scratch, boot, check, newPage, gotoHash, waitText }) => {
    const { call, snapshot, poll } = boot;
    const repo = makeRepo(scratch, 'wrapup', { email: 'wrapup@factory.test' });
    const project = await call<Project>('project.register', { repoPath: repo, config: TOY_CFG });
    await call('system.resume');

    // Turn 1 (Fresh): establishes the lane session (small gauge).
    await call('turn.create', { projectId: project.id, path: 'TODO.md', dispatch: 'fresh' });
    await call('project.start', { id: project.id });
    await poll('fresh turn completes', async () => {
      const s = await snapshot();
      return s.projects.find((p) => p.id === project.id)?.state === 'finished' ? s : null;
    }, 90000);
    check('setup: fresh turn establishes lane session', true);

    const page = await newPage();
    await gotoHash(page, `/projects/${project.id}`);
    await waitText(page, 'Continue');

    // Turn 2 (Continue via prompt line): toy cache.read 8000 pushes
    // the gauge past 90% of the seeded 8500 limit.
    await page.fill('#prompt-line-input', 'continue probe for gauge');
    await page.getByRole('button', { name: /Send/ }).click();
    await poll('continue turn completes', async () => {
      const s = await snapshot();
      const execs = s.executions.filter((e) => e.projectId === project.id);
      return execs.some((e) => e.meta.dispatch === 'continue' && e.status === 'completed') ? s : null;
    }, 90000);
    await page.waitForFunction(
      () => document.body.innerText.includes('Session nearly full'),
      null, { timeout: 30000 },
    );
    check('prompt line warns at >=90% before dispatch', true);

    // Synthetic wrap-up from the Session disclosure (Details modal).
    await page.getByRole('button', { name: /Details/ }).click();
    await page.locator('.panel-section > summary', { hasText: 'Session' }).click();
    await page.getByRole('button', { name: /Wrap up & hand off \(synthetic\)/ }).waitFor({ timeout: 30000 });
    check('wrap-up offers synthetic mode at >=90%', true);
    await page.getByRole('button', { name: /Wrap up & hand off/ }).click();

    const handoffFile = join(repo, 'TODO2.md');
    await poll('synthetic handoff file + fresh turn', async () => {
      if (!existsSync(handoffFile)) return null;
      const s = await snapshot();
      const todo2 = s.turnsByProject[project.id]?.find((t) => t.path === 'TODO2.md');
      const exec = todo2
        ? s.executions.find((e) => e.turnId === todo2.id && e.meta.dispatch === 'fresh')
        : undefined;
      return exec && exec.status === 'completed' ? s : null;
    }, 90000);
    const content = readFileSync(handoffFile, 'utf8');
    check('TODO2.md handoff written from facts', content.includes('synthetic handoff') && content.includes('Ended session:'), content.split('\n')[0]);
    check('next turn landed Fresh on TODO2.md', true);
  },
);
