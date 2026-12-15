// Lane Layout mode check (toy only, TODO.factory.7 P1-5): ↑↓ panel
// reorder persists per device across reloads, Reset layout restores
// the default order, Done leaves Layout mode. Grip-drag is not
// driven here (the ↑↓ path is the accessible equivalent and shares
// the same persisted order). Manual script — see ./README.md.
import { rig, makeRepo, TOY_CFG } from './harness.mjs';

await rig({ prefix: 'factory-layout-', bin: 'toy' }, async ({ scratch, boot, check, newPage, gotoHash, waitText }) => {
  const { call } = boot;
  const repo = makeRepo(scratch, 'layout', { email: 'layout@factory.test' });
  const project = await call('project.register', { repoPath: repo, config: TOY_CFG });

  const page = await newPage();
  await gotoHash(page, `/projects/${project.id}`);
  await waitText(page, 'No execution yet');
  const firstPanel = () => page.evaluate(() =>
    document.querySelector('.dock-panel')?.getAttribute('data-panel'));
  check('default order starts with terminal', (await firstPanel()) === 'terminal');

  await page.getByRole('button', { name: /Layout/ }).click();
  await waitText(page, 'Reset layout');
  check('Layout mode shows the dock hint bar', true);
  await page.getByRole('button', { name: 'Move Terminal down' }).click();
  await page.waitForFunction(
    () => document.querySelector('.dock-panel')?.getAttribute('data-panel') === 'composer',
    null, { timeout: 10000 },
  );
  check('Move down puts composer first', true);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitText(page, 'No execution yet');
  check('panel order persists across reload', (await firstPanel()) === 'composer');

  await page.getByRole('button', { name: /Layout/ }).click();
  await waitText(page, 'Reset layout');
  await page.getByRole('button', { name: 'Reset layout' }).click();
  await page.waitForFunction(
    () => document.querySelector('.dock-panel')?.getAttribute('data-panel') === 'terminal',
    null, { timeout: 10000 },
  );
  check('Reset layout restores terminal first', true);

  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.waitForTimeout(400);
  const dockBars = await page.evaluate(() => document.querySelectorAll('.dock-bar').length);
  check('Done leaves Layout mode (no dock bars)', dockBars === 0);
});
