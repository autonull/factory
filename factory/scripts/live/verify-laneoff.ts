// Lane-off hint live check (toy only): on a lane-off lane the prompt-line
// notice must say to turn the lane on (not "Press Resume"), a quick
// prompt (Options) must explain why its auto-start will not run, and
// re-enabling via the header primary clears the lane-off status.
// Manual script — see ./README.md. Ported from the scratch rig of the
// same name (TODO.factory.6 P1-9); `.10` R7 port: quick prompts live
// in Options, lane enable is the header primary.
import { rig, makeRepo, TOY_CFG } from './harness.ts';
import type { Page } from 'playwright-core';
import type { Project } from '@factory/shared';

const openOptions = async (page: Page) => {
  const open = await page.locator('.prompt-disclosure').evaluate(
    (el) => (el as HTMLDetailsElement).open,
  );
  if (!open) await page.locator('.prompt-disclosure summary').click();
};

await rig({ prefix: 'factory-laneoff-', bin: 'hang' }, async ({ scratch, boot, check, newPage, gotoHash, waitText }) => {
  const { call } = boot;
  const repo = makeRepo(scratch, 'repo-one', { email: 'laneoff@factory.test' });
  const p1 = await call<Project>('project.register', { repoPath: repo, config: TOY_CFG });
  await call('system.resume');
  await call('project.setEnabled', { id: p1.id, enabled: false });

  const page = await newPage();
  await gotoHash(page, `/projects/${p1.id}`);
  await waitText(page, 'Lane off — queued tasks', 20000);
  check('setup: lane page shows Lane off status', true);

  const queueCustom = async (text: string) => {
    const before = ((await page.textContent('.prompt-line [role="status"]').catch(() => '')) ?? '').trim();
    await page.fill('#prompt-line-input', text);
    await page.getByRole('button', { name: /Send/ }).click();
    // Wait for the notice to CHANGE (the previous notice also says "Queued").
    await page.waitForFunction((prev) => {
      const el = document.querySelector('.prompt-line [role="status"]');
      return el && el.textContent.trim() !== prev && el.textContent.includes('Queued');
    }, before, { timeout: 15000 });
    return (await page.textContent('.prompt-line [role="status"]'))?.trim() ?? '';
  };

  // C1: prompt-line hint on disabled lane names the master switch, not Resume
  let notice = await queueCustom('laneoff probe one');
  check('C1 disabled hint says turn lane on', notice.includes('Turn the lane on first'), JSON.stringify(notice));
  check('C1 no misleading Resume remedy', !notice.includes('Press Resume'));

  // C2: quick prompt on disabled lane explains queued-but-off
  await openOptions(page);
  await page.getByRole('button', { name: /Summarize status/ }).click();
  await waitText(page, 'queued at the front — but this lane is off', 20000);
  check('C2 quick prompt notice explains lane off', true);

  // C3: re-enable via the header primary; the lane-off status clears
  await page.getByRole('button', { name: /Turn lane on/ }).click();
  await page.waitForFunction(
    () => !(document.querySelector('.lane-status')?.textContent ?? '').includes('Lane off'),
    null, { timeout: 20000 },
  );
  check('C3 header primary re-enables lane', true);
  notice = await queueCustom('laneoff probe two');
  check('C3 hint clears after enable', notice.startsWith('Queued your prompt') && !notice.includes('Turn the lane on'), JSON.stringify(notice));
});
