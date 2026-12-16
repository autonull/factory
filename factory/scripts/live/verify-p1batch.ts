// P1 batch live check (toy only): P1-1 quick-prompt resume notice
// (paused-system info branch + blocked-lane branch), P1-5 dirty file
// list inline (>8 files), P1-7 segmented aria-pressed (no tablist) +
// queue input aria-label, P1-4 Activity tap-to-expand payload.
// Manual script — see ./README.md. Ported from the scratch rig of the
// same name (TODO.factory.6 P1-9); `.10` R7 port: dispatch, quick
// prompts and plan file live in the prompt-line Options disclosure.
import { rig, makeRepo, TOY_CFG } from './harness.ts';
import type { Page } from 'playwright-core';
import type { Project } from '@factory/shared';

const openOptions = async (page: Page) => {
  const open = await page.locator('.prompt-disclosure').evaluate(
    (el) => (el as HTMLDetailsElement).open,
  );
  if (!open) await page.locator('.prompt-disclosure summary').click();
};

await rig({ prefix: 'factory-p1batch-', bin: 'toy' }, async ({ scratch, boot, check, newPage, gotoHash, waitText }) => {
  const { call } = boot;
  const repo1 = makeRepo(scratch, 'repo-one');
  const repo2 = makeRepo(scratch, 'repo-two', { dirtyCount: 12 });
  const p1 = await call<Project>('project.register', { repoPath: repo1, config: TOY_CFG });
  const p2 = await call<Project>('project.register', { repoPath: repo2, config: TOY_CFG });
  // System stays START_PAUSED until the p2 dispatch below.

  const page = await newPage();
  await gotoHash(page, `/projects/${p1.id}`);
  await waitText(page, 'System paused', 20000);
  check('setup: system paused banner visible', true);

  // P1-7 (on lane 1): no tablist; exactly one aria-pressed segment.
  await openOptions(page);
  const tablistCount = await page.locator('[role="tablist"]').count();
  check('P1-7 no role=tablist', tablistCount === 0, `count=${tablistCount}`);
  const pressedTrue = await page.locator('.segmented button[aria-pressed="true"]').count();
  check('P1-7 one segment aria-pressed=true', pressedTrue === 1, `count=${pressedTrue}`);

  // P1-1 (info branch): quick prompt on paused system says it resumed it.
  await page.getByRole('button', { name: /Summarize status/ }).click();
  await page.waitForFunction(
    () => document.querySelector('.prompt-line [role="status"]')?.textContent.includes('system resumed to run it now'),
    null, { timeout: 20000 },
  );
  check('P1-1 paused-system notice is info (role=status)', true);
  // Wait for the toy summarize run to finish so later steps start clean:
  // poll server state (a swallowed DOM wait + fixed sleep hid failures).
  await boot.poll('quick-prompt execution to complete', async () => {
    const snap = await boot.snapshot();
    return snap.executions.some((e) => e.projectId === p1.id && e.status === 'completed') ? true : null;
  }, 30_000);

  // P1-5 + P1-1 (blocked branch): dirty repo blocks at prepare.
  await call('turn.create', { projectId: p2.id, path: 'TODO.md' });
  await call('project.start', { id: p2.id });
  await gotoHash(page, `/projects/${p2.id}`);
  await page.waitForFunction(
    () => document.querySelector('.dirty-file-list')?.textContent.includes('dirty-12.txt'),
    null, { timeout: 30000 },
  );
  check('P1-5 inline dirty list includes file #12 (past old 8-cap)', true);
  const dirtyLiCount = await page.locator('.dirty-file-list li').count();
  check('P1-5 all 12 dirty files listed', dirtyLiCount === 12, `count=${dirtyLiCount}`);

  await openOptions(page);
  await page.getByRole('button', { name: /Summarize status/ }).click();
  await page.waitForFunction(
    () => document.querySelector('.prompt-line [role="alert"]')?.textContent.includes('but this lane is blocked'),
    null, { timeout: 20000 },
  );
  const blockedNotice = (await page.textContent('.prompt-line [role="alert"]')) ?? '';
  check('P1-1 blocked notice names intervention remedy', blockedNotice.includes('Resolve the open intervention'));
  check('P1-1 blocked notice does not say press Start', !blockedNotice.includes('press Start'), JSON.stringify(blockedNotice));

  // P1-7 successor (`.8` S4): the old QueuePanel add-plan input is gone;
  // the prompt-line plan-file input (Options disclosure) stays labelled.
  await openOptions(page);
  const queueLabel = await page.getByLabel(/Plan file/).count();
  check('P1-7 prompt-line plan input is labelled', queueLabel === 1, `count=${queueLabel}`);

  // P1-4: Activity tap-to-expand.
  await gotoHash(page, '/activity');
  await page.waitForFunction(
    () => document.querySelector('.activity-expand') !== null,
    null, { timeout: 20000 },
  );
  const expandBtn = page.locator('.activity-expand').first();
  await expandBtn.click();
  await page.waitForFunction(
    () => document.querySelector('.activity-expand')?.getAttribute('aria-expanded') === 'true',
    null, { timeout: 10000 },
  );
  check('P1-4 detail button expands (aria-expanded=true)', true);
  const hashAfterExpand = await page.evaluate(() => window.location.hash);
  check('P1-4 expand does not navigate to lane', hashAfterExpand.startsWith('#/activity'), hashAfterExpand);
  const expandedLen = await page.evaluate(
    () => document.querySelector('.activity-expand')?.closest('td')?.innerText.length ?? 0,
  );
  check('P1-4 expanded payload longer than 220-char truncation', expandedLen > 220, `len=${expandedLen}`);
  await expandBtn.click();
  await page.waitForFunction(
    () => document.querySelector('.activity-expand')?.getAttribute('aria-expanded') === 'false',
    null, { timeout: 10000 },
  );
  check('P1-4 second click collapses', true);

});
