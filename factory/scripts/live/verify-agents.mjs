// OpenCode agent selection live check (toy only): a project-level
// default agent (crunch) applies to work executions, a per-run pin
// from the Composer overrides it (plan), the Lane terminal names the
// agent beside the model, and Settings round-trips the default +
// per-stage agents. Manual script — see ./README.md.
import { rig, makeRepo, TOY_CFG } from './harness.mjs';

await rig({ prefix: 'factory-agents-' }, async ({ scratch, boot, check, newPage, pageErrors }) => {
  const { call, poll } = boot;
  const repo = makeRepo(scratch, 'repo-one', { email: 'agents@factory.test' }).repo;
  const p1 = await call('project.register', {
    repoPath: repo,
    config: { ...TOY_CFG, agent: 'crunch', stageAgents: { review: 'plan' } },
  });
  await call('system.resume');
  await call('task.create', { projectId: p1.id, path: 'TODO.md' });
  await call('project.start', { id: p1.id });

  const executionsOf = async () => {
    const snap = await call('snapshot.get');
    return (snap.executions ?? []).filter((e) => e.projectId === p1.id);
  };
  const work = await poll('work execution agent', async () => {
    const execs = await executionsOf();
    return execs.find((e) => e.template === 'continue' && e.agent === 'crunch') ?? null;
  });
  check('work execution ran as project agent crunch', Boolean(work), work?.agent);

  const page = await newPage();
  await page.goto(`http://127.0.0.1:${boot.port}/#/projects/${p1.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => document.body.innerText.includes('· crunch'),
    null,
    { timeout: 20000 },
  );
  check('lane terminal shows agent next to model', true);

  // Per-run pin: Composer Custom mode + Agent field.
  await page.getByRole('button', { name: /Custom/ }).click();
  await page.fill('#composer-prompt', 'agents rig probe prompt');
  await page.locator('.composer-options summary').click();
  await page.getByLabel('Agent', { exact: true }).fill('plan');
  await page.getByRole('button', { name: /Queue run/ }).click();
  const pinned = await poll('pinned agent execution', async () => {
    const execs = await executionsOf();
    return execs.find((e) => e.agent === 'plan') ?? null;
  });
  check('composer per-run pin ran as plan', Boolean(pinned), pinned?.agent);

  // Settings round-trip: default + per-stage agents from registration.
  const defaultAgent = await page.getByLabel('Default agent (all stages)').inputValue();
  check('settings default agent shows crunch', defaultAgent === 'crunch', defaultAgent);
  const reviewAgent = await page.getByLabel('Review agent').inputValue();
  check('settings review agent shows plan', reviewAgent === 'plan', reviewAgent);
  check('no page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
});
