// UI polish tranche checks (toy only, TODO.factory.7 P1-1): badge
// tone semantics, Preflight/Backups disclosures, Models filter row
// height (the descendant-checkbox stretch regression), compact
// terminals, plan chips, {{task.plan}} blank warning, armed
// Load-built-in + caret variable insert, Activity pause-live, and
// stacked mobile queue rows. Behavior-level only — see ./README.md;
// relax an assertion here only when the behavior is covered
// elsewhere, and say so in the check name.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rig, makeRepo, TOY_CFG } from './harness.mjs';

await rig({ prefix: 'factory-ui-polish-', bin: 'toy' }, async ({ scratch, boot, check, newPage, gotoHash, waitText }) => {
  const { call, poll, snapshot } = boot;
  const repo = makeRepo(scratch, 'ui-polish', { email: 'uipolish@factory.test' });
  writeFileSync(join(repo, 'TODO2.md'), '# second plan\n- [ ] slice two\n');
  execFileSync('git', ['-C', repo, 'add', '-A']);
  execFileSync('git', ['-C', repo, 'commit', '--quiet', '-m', 'live: second plan']);
  const project = await call('project.register', { repoPath: repo, config: TOY_CFG });
  // No task queued yet: plan candidates must still list both files
  // for the composer chips check below.

  const page = await newPage();
  await gotoHash(page, '/');
  await waitText(page, 'PREFLIGHT');

  // Badge tones: a normal idle lane is neutral, not amber "warn".
  const idleTone = await page.evaluate(() => {
    const card = document.querySelector('.lane-card');
    return card?.querySelector('.badge')?.className ?? '';
  });
  check('idle lane badge is neutral tone', idleTone.includes('neutral'), idleTone);

  const detailsWith = (text) => page.evaluate((t) => {
    const d = [...document.querySelectorAll('details')].find((el) => el.textContent.includes(t));
    return d ? d.open : null;
  }, text);
  const waitDetails = (text, open) => page.waitForFunction(
    (args) => {
      const d = [...document.querySelectorAll('details')]
        .find((el) => el.textContent.includes(args.t));
      return d?.open === args.open;
    },
    { t: text, open },
    { timeout: 15000 },
  );

  // Preflight: collapsed while passing (verdict in summary), opens on
  // summary click, and Re-run does not toggle it shut.
  await page.waitForFunction(
    () => [...document.querySelectorAll('details')]
      .some((d) => d.textContent.includes('Preflight') && d.textContent.includes('checks')),
    null, { timeout: 15000 },
  );
  check('passing Preflight starts collapsed', (await detailsWith('Preflight')) === false);
  await page.getByText('Preflight', { exact: true }).click();
  await waitDetails('Preflight', true);
  check('Preflight summary click opens the table', true);
  await page.getByRole('button', { name: 'Re-run' }).click();
  await page.waitForTimeout(800);
  check('Re-run button does not toggle Preflight shut', (await detailsWith('Preflight')) === true);

  // Backups: collapsed at rest; creating one opens it with the receipt.
  check('Backups starts collapsed', (await detailsWith('Backups')) === false);
  await page.getByRole('button', { name: 'Back up now' }).click();
  await waitText(page, 'Created');
  await waitDetails('Backups', true);
  check('fresh backup opens Backups with confirmation', true);

  // Models filter row: the "Enabled only" checkbox must not stretch
  // the whole row (was 190px tall).
  await gotoHash(page, '/models');
  await waitText(page, 'toy/toy-model', 20000);
  const filterHeights = await page.evaluate(() =>
    [...document.querySelectorAll('.activity-filters > *')]
      .map((el) => Math.round(el.getBoundingClientRect().height)));
  check('models filter row is not stretched by checkbox',
    filterHeights.length > 0 && filterHeights.every((h) => h < 80),
    `heights=${filterHeights.join(',')}`);

  // Lane: fresh terminal compact; chips; plan warning; queue chips.
  await gotoHash(page, `/projects/${project.id}`);
  await waitText(page, 'No execution yet');
  const freshH = await page.evaluate(() =>
    Math.round(document.querySelector('.output-panel .output')?.getBoundingClientRect().height ?? -1));
  check('never-run terminal is compact', freshH > 0 && freshH < 200, `height=${freshH}`);
  await page.waitForFunction(
    () => [...document.querySelectorAll('.composer-bar button')].some((b) => b.textContent === 'TODO2.md'),
    null, { timeout: 15000 },
  );
  check('composer shows detected-plan chips', (await page.getByRole('button', { name: 'TODO2.md' }).count()) >= 1);

  await page.getByRole('button', { name: /Custom/ }).click();
  await page.locator('#composer-prompt').fill('Run {{task.plan}} please');
  await page.waitForFunction(
    () => document.body.innerText.includes('renders blank'),
    null, { timeout: 10000 },
  );
  check('{{task.plan}} without plan file warns', true);
  await page.getByText(/Options — plan file/).click();
  await page.locator('.composer-options input').first().fill('TODO.md');
  await page.waitForFunction(
    () => !document.body.innerText.includes('renders blank'),
    null, { timeout: 10000 },
  );
  check('warning clears once a plan file is set', true);

  await page.getByText(/Up next:/).click();
  await waitText(page, 'Queue detected:');
  check('queue panel shows click-to-queue chips', true);

  // Settings: caret insert, then armed Load-built-in.
  await page.getByText(/Workflow settings/).click();
  const workPrompt = page.getByPlaceholder('Empty = built-in prompt.').first();
  await workPrompt.click();
  await workPrompt.fill('Do X now');
  await workPrompt.evaluate((el) => { el.focus(); el.setSelectionRange(5, 5); });
  await page.getByText(/Insert a variable/).click();
  await page.getByRole('button', { name: '{{task.path}}', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector('textarea[placeholder="Empty = built-in prompt."]')?.value === 'Do X {{task.path}} now',
    null, { timeout: 10000 },
  );
  check('variable inserts at the caret', true);
  await page.getByRole('button', { name: 'Load built-in' }).first().click();
  await page.waitForFunction(
    () => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Confirm replace'),
    null, { timeout: 10000 },
  );
  check('Load built-in arms over a custom prompt instead of firing', true);
  await page.getByRole('button', { name: 'Confirm replace' }).click();
  await page.waitForFunction(
    () => {
      const v = document.querySelector('textarea[placeholder="Empty = built-in prompt."]')?.value ?? '';
      return v.length > 10 && v !== 'Do X {{task.path}} now';
    },
    null, { timeout: 10000 },
  );
  check('armed Load-built-in replaces with the built-in prompt', true);

  // Quick prompt completes; finished short output shrinks the terminal.
  await page.getByRole('button', { name: /Continue plan/ }).click().catch(() => {});
  await gotoHash(page, `/projects/${project.id}`);
  await page.getByRole('button', { name: /Summarize status/ }).click();
  await poll('quick prompt completes', async () => {
    const s = await snapshot();
    return s.executions.some((e) => e.projectId === project.id && e.status === 'completed') ? s : null;
  }, 90000);
  await page.waitForFunction(
    () => document.querySelector('.output-panel pre')?.textContent.includes('Status summary') ?? false,
    null, { timeout: 30000 },
  );
  // The dashboard snapshot can lag the poll: wait until the panel
  // itself reports the compact (non-running) height.
  await page.waitForFunction(
    () => (document.querySelector('.output-panel .output')?.getBoundingClientRect().height ?? 9999) < 300,
    null, { timeout: 30000 },
  );
  const doneH = await page.evaluate(() =>
    Math.round(document.querySelector('.output-panel .output')?.getBoundingClientRect().height ?? -1));
  check('finished short output terminal is content-height', doneH > 0 && doneH < 300, `height=${doneH}`);

  // Activity pause-live.
  await gotoHash(page, '/activity');
  await waitText(page, 'Pause live');
  await page.getByRole('button', { name: /Pause live/ }).click();
  await waitText(page, 'Live paused');
  check('Activity pause-live stops the tail with a notice', true);

  // Mobile: queue rows stack (block layout), no side-scroll needed.
  await call('task.create', { projectId: project.id, path: 'TODO.md' });
  const mobile = await newPage('mobile');
  await mobile.setViewportSize({ width: 390, height: 844 });
  await gotoHash(mobile, `/projects/${project.id}`);
  await mobile.waitForFunction(
    () => document.body.innerText.includes('Up next:'),
    null, { timeout: 30000 },
  );
  await mobile.getByText(/Up next:/).click();
  await mobile.waitForTimeout(600);
  const rowDisplay = await mobile.evaluate(() => {
    const tr = document.querySelector('table.stack-table tbody tr');
    return tr ? getComputedStyle(tr).display : 'none';
  });
  check('mobile queue rows stack as blocks', rowDisplay === 'block', rowDisplay);
});
