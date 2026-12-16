// OpenCode agent selection live check (toy only): a project-level
// default agent (crunch) applies to work executions, a per-run pin
// from the prompt line overrides it (plan), the transcript turn
// summary names the agent beside the model, and Settings round-trips the default +
// per-stage agents. Manual script — see ./README.md.
import { rig, makeRepo, TOY_CFG } from './harness.ts';
import type { Project, Snapshot } from '@factory/shared';

await rig({ prefix: 'factory-agents-' }, async ({ scratch, boot, check, newPage, gotoHash, waitText }) => {
  const { call, poll } = boot;
  const repo = makeRepo(scratch, 'repo-one', { email: 'agents@factory.test' });
  const p1 = await call<Project>('project.register', {
    repoPath: repo,
    config: { ...TOY_CFG, agent: 'crunch', stageAgents: { review: 'plan' } },
  });
  await call('system.resume');
  await call('turn.create', { projectId: p1.id, path: 'TODO.md' });
  await call('project.start', { id: p1.id });

  const executionsOf = async () => {
    const snap = await call<Snapshot>('snapshot.get');
    return (snap.executions ?? []).filter((e) => e.projectId === p1.id);
  };
  const work = await poll('work execution agent', async () => {
    const execs = await executionsOf();
    return execs.find((e) => e.template === 'continue' && e.agent === 'crunch') ?? null;
  });
  check('work execution ran as project agent crunch', Boolean(work), work?.agent);

  const page = await newPage();
  await gotoHash(page, `/projects/${p1.id}`);
  // Facts live behind the viewed turn's "Turn details" disclosure (R7).
  await page.locator('.turn-details summary').waitFor({ timeout: 20000 });
  await page.locator('.turn-details summary').click();
  await waitText(page, 'Agent crunch', 20000);
  check('turn details shows agent next to model', true);

  // Per-run pin: prompt line + Agent disclosure.
  await page.fill('#prompt-line-input', 'agents rig probe prompt');
  await page.locator('.prompt-disclosure summary', { hasText: 'Options' }).click();
  await page.getByLabel('Agent', { exact: true }).fill('plan');
  await page.getByRole('button', { name: /Send/ }).click();
  const pinned = await poll('pinned agent execution', async () => {
    const execs = await executionsOf();
    return execs.find((e) => e.agent === 'plan') ?? null;
  });
  check('prompt-line per-run pin ran as plan', Boolean(pinned), pinned?.agent);

  // Settings round-trip: default + per-stage agents from registration.
  await page.locator('.lane-details > summary').waitFor({ timeout: 20000 });
  await page.locator('.lane-details > summary').click();
  await page.locator('.panel-section > summary', { hasText: 'Run settings' }).click();
  const defaultAgent = await page.getByLabel('Default agent (all stages)').inputValue();
  check('settings default agent shows crunch', defaultAgent === 'crunch', defaultAgent);
  const reviewAgent = await page.getByLabel('Review agent').inputValue();
  check('settings review agent shows plan', reviewAgent === 'plan', reviewAgent);
});
