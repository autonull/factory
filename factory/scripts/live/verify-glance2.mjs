// Fleet-glance #2 + first-run guidance (toy only): blocked lane shows
// ⚠ in sidebar and browser tab title on Overview; fresh lane terminal
// guides instead of blank; running silent lane shows "Waiting for
// output…"; Activity filters are labelled; Models slot saves confirm
// with a notice.
// Manual script — see ./README.md. Ported from the scratch rig of the
// same name (TODO.factory.6 P1-9).
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { rig, makeRepo, TOY_CFG } from './harness.mjs';

await rig(
  { prefix: 'factory-glance2-', bin: 'hang', extraEnv: { FACTORY_MODEL_CONCURRENCY: '1' } },
  async ({ scratch, boot, check, newPage, pageErrors }) => {
    const { call, snapshot, poll } = boot;
    const mkRepo = (name) => makeRepo(scratch, name, { email: 'glance2@factory.test' }).repo;
    const repoBlocked = mkRepo('repo-blocked');
    const repoA = mkRepo('repo-a');
    const repoB = mkRepo('repo-b');
    const repoFresh = mkRepo('repo-fresh');
    const pBlocked = await call('project.register', { repoPath: repoBlocked, config: TOY_CFG });
    const pA = await call('project.register', { repoPath: repoA, config: TOY_CFG });
    const pB = await call('project.register', { repoPath: repoB, config: TOY_CFG });
    const pFresh = await call('project.register', { repoPath: repoFresh, config: TOY_CFG });
    await call('system.resume');

    // Blocked lane: dirty tree at first dispatch -> intervention.
    appendFileSync(join(repoBlocked, 'README.md'), 'dirty edit\n');
    await call('task.create', { projectId: pBlocked.id, path: 'TODO.md' });
    await call('project.start', { id: pBlocked.id });
    await poll('blocked lane in snapshot', async () => {
      const s = await snapshot();
      return s.projects.find((p) => p.id === pBlocked.id)?.state === 'blocked' ? s : null;
    });
    check('setup: lane blocked (dirty tree)', true);

    // Slot pair so lane A has a silent running execution.
    await call('task.create', { projectId: pA.id, path: 'TODO.md' });
    await call('task.create', { projectId: pB.id, path: 'TODO.md' });
    await call('project.start', { id: pA.id });
    await call('project.start', { id: pB.id });
    await poll('A running + B preparing', async () => {
      const s = await snapshot();
      const aRun = s.executions.some((e) => e.projectId === pA.id && ['starting', 'running'].includes(e.status));
      const bPrep = s.projects.find((p) => p.id === pB.id)?.state === 'preparing';
      return aRun && bPrep ? s : null;
    });
    check('setup: A running silently, B slot-parked', true);

    const page = await newPage();
    await page.goto(`http://127.0.0.1:${boot.port}/#/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.title.startsWith('⚠'), null, { timeout: 30000 });
    check('tab title warns on Overview while a lane is blocked', true, await page.title());
    const sidebarBlocked = await page.evaluate((id) => {
      const link = document.querySelector(`nav.side-nav a[href="#/projects/${id}"]`);
      return link?.textContent ?? null;
    }, pBlocked.id);
    check('sidebar shows ⚠ glyph on blocked lane', (sidebarBlocked ?? '').includes('⚠'), sidebarBlocked ?? 'missing');

    await page.goto(`http://127.0.0.1:${boot.port}/#/projects/${pFresh.id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('.output-panel pre')?.textContent.includes('No execution yet') ?? false, null, { timeout: 30000 });
    check('fresh lane terminal guides instead of blank', true,
      (await page.evaluate(() => document.querySelector('.output-panel pre')?.textContent))?.slice(0, 120));

    await page.goto(`http://127.0.0.1:${boot.port}/#/projects/${pA.id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('.output-panel pre')?.textContent.includes('Waiting for output') ?? false, null, { timeout: 30000 });
    check('running silent lane shows Waiting for output', true);

    await page.goto(`http://127.0.0.1:${boot.port}/#/activity`, { waitUntil: 'domcontentloaded' });
    const labels = await page.evaluate(() => [...document.querySelectorAll('.activity-filters input, .activity-filters select')]
      .map((el) => el.getAttribute('aria-label')));
    check('activity filters labelled', labels.includes('Search events') && labels.includes('Event type') && labels.includes('Level'),
      JSON.stringify(labels));

    await page.goto(`http://127.0.0.1:${boot.port}/#/models`, { waitUntil: 'domcontentloaded' });
    const slots = page.locator('tr', { has: page.locator('input[value="toy"]') })
      .locator('input[type="number"]').first();
    await slots.waitFor({ timeout: 30000 });
    await slots.fill('2');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => [...document.querySelectorAll('[role="status"]')]
      .some((el) => el.textContent.includes('Provider saved.')), null, { timeout: 30000 });
    check('slots blur-save shows Provider saved notice', true);
    check('no page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
  },
);
