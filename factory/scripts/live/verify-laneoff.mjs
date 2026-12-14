// Lane-off hint live check (toy only): on a ⏻-off lane the composer
// notice must say to turn the lane on (not "Press Resume"), a quick
// prompt must explain why its auto-start will not run, and re-enabling
// via the header switch clears the lane-off hint.
// Manual script — see ./README.md. Ported from the scratch rig of the
// same name (TODO.factory.6 P1-9).
import { rig, makeRepo, TOY_CFG } from './harness.mjs';

await rig({ prefix: 'factory-laneoff-', bin: 'hang' }, async ({ scratch, boot, check, newPage, pageErrors }) => {
  const { call } = boot;
  const repo = makeRepo(scratch, 'repo-one', { email: 'laneoff@factory.test' }).repo;
  const p1 = await call('project.register', { repoPath: repo, config: TOY_CFG });
  await call('system.resume');
  await call('project.setEnabled', { id: p1.id, enabled: false });

  const page = await newPage();
  await page.goto(`http://127.0.0.1:${boot.port}/#/projects/${p1.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('⏻ Lane off'), null, { timeout: 20000 });
  check('setup: lane page shows ⏻ Lane off', true);

  const queueCustom = async (text) => {
    const before = ((await page.textContent('.composer-bar [role="status"]').catch(() => '')) ?? '').trim();
    await page.getByRole('button', { name: /Custom/ }).click();
    await page.fill('#composer-prompt', text);
    await page.getByRole('button', { name: /Queue run/ }).click();
    // Wait for the notice to CHANGE (the previous notice also says "Queued").
    await page.waitForFunction((prev) => {
      const el = document.querySelector('.composer-bar [role="status"]');
      return el && el.textContent.trim() !== prev && el.textContent.includes('Queued');
    }, before, { timeout: 15000 });
    return (await page.textContent('.composer-bar [role="status"]'))?.trim() ?? '';
  };

  // C1: composer hint on disabled lane names the master switch, not Resume
  let notice = await queueCustom('laneoff probe one');
  check('C1 disabled hint says turn lane on', notice.includes('Turn the lane on (⏻) first'), JSON.stringify(notice));
  check('C1 no misleading Resume remedy', !notice.includes('Press Resume'));

  // C2: quick prompt on disabled lane explains queued-but-off
  await page.getByRole('button', { name: /Summarize status/ }).click();
  await page.waitForFunction(
    () => document.body.innerText.includes('queued at the front — but this lane is off'),
    null, { timeout: 20000 },
  );
  check('C2 quick prompt notice explains lane off', true);

  // C3: re-enable via header switch; hint clears
  await page.getByRole('button', { name: /⏻ Lane off/ }).click();
  await page.waitForFunction(() => document.body.innerText.includes('⏻ Lane on'), null, { timeout: 20000 });
  check('C3 header switch re-enables lane', true);
  notice = await queueCustom('laneoff probe two');
  check('C3 hint clears after enable', notice.startsWith('Queued your prompt') && !notice.includes('Turn the lane on'), JSON.stringify(notice));
  check('no page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
});
