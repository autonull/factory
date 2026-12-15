// Stale-snapshot fix live check (toy only): two already-open dashboards
// must reflect silent mutations (provider.add, project.register) and a
// rapid burst, with NO reload. Pre-fix, silent mutations emitted no
// event and the observer tab stayed stale. Marker on window proves no
// reload.
// Manual script — see ./README.md. Ported from the scratch rig of the
// same name (TODO.factory.6 P1-9).
import { rig, makeRepo, TOY_CFG } from './harness.ts';
import type { Page } from 'playwright-core';
import type { Project } from '@factory/shared';

await rig({ prefix: 'factory-stale-', bin: 'hang' }, async ({ scratch, boot, check, newPage, gotoHash, waitText }) => {
  const { call } = boot;
  const mkRepo = (name: string) => makeRepo(scratch, name, { email: 'stale@factory.test' });
  const p1 = await call<Project>('project.register', { repoPath: mkRepo('repo-one'), config: TOY_CFG });
  await call('system.resume'); // banner starts absent; START_PAUSED=true boots paused

  const pageA = await newPage('A'); // Overview observer
  const pageB = await newPage('B'); // Models observer
  await gotoHash(pageA, '/');
  await gotoHash(pageB, '/models');
  await waitText(pageA, 'repo-one', 20000);
  await pageB.waitForSelector('input', { timeout: 20000 });
  await pageA.evaluate(() => { (window as unknown as { __noReload?: string }).__noReload = 'A-1'; });
  await pageB.evaluate(() => { (window as unknown as { __noReload?: string }).__noReload = 'B-1'; });
  check('setup: both tabs loaded, repo-one visible', true, p1.id);

  const providerVisible = (page: Page, name: string) => page.waitForFunction((n) => {
    return document.body.innerText.includes(n)
      || [...document.querySelectorAll('input')].some((i) => i.value === n);
  }, name, { timeout: 15000 });

  // C1: silent mutation (provider.add emitted no event pre-fix)
  const absentBefore = await pageB.evaluate((n) => document.body.innerText.includes(n)
    || [...document.querySelectorAll('input')].some((i) => i.value === n), 'stale-probe-provider');
  check('C1 provider absent before', absentBefore === false);
  await call('provider.add', { name: 'stale-probe-provider' });
  await providerVisible(pageB, 'stale-probe-provider');
  check('C1 silent provider.add appears live in other tab (no reload)', true);

  // C2: evented path still works + seq guard does not drop it.
  // (.paused-banner lives on the Lane page — B4-proven selector.)
  await gotoHash(pageA, `/projects/${p1.id}`);
  await waitText(pageA, 'repo-one', 20000);
  await pageA.waitForFunction(() => !document.querySelector('.paused-banner'), null, { timeout: 15000 });
  await call('system.pause');
  await pageA.waitForSelector('.paused-banner', { timeout: 15000 });
  check('C2 system.pause banner appears live', true);
  await call('system.resume');
  await pageA.waitForFunction(() => !document.querySelector('.paused-banner'), null, { timeout: 15000 });
  check('C2 system.resume banner clears live', true);
  await gotoHash(pageA, '/');
  await waitText(pageA, 'repo-one', 20000);

  // C3: silent project.register appears in Overview/sidebar
  const p2 = await call<Project>('project.register', { repoPath: mkRepo('repo-two'), config: TOY_CFG });
  await waitText(pageA, p2.name, 15000);
  check('C3 silent project.register appears live', true, p2.name);

  // C4: rapid burst settles to correct final state in both tabs
  const burstProviders = Array.from({ length: 6 }, (_, i) => `burst-provider-${i + 1}`);
  const burstRepos = ['repo-three', 'repo-four', 'repo-five'].map((n) => mkRepo(n));
  const inflight = [
    ...burstProviders.map((name) => call('provider.add', { name })),
    ...burstRepos.map((repoPath) => call('project.register', { repoPath, config: TOY_CFG })),
  ];
  const settled = await Promise.allSettled(inflight);
  const rejected = settled.filter((s) => s.status === 'rejected');
  check('C4 burst mutations all applied server-side', rejected.length === 0, rejected.map((s) => String(s.reason)).join(';').slice(0, 200));
  const burstNames = settled.flatMap((s) => (s.status === 'fulfilled' && s.value && typeof s.value === 'object' && 'name' in s.value ? [String(s.value.name)] : []));
  await pageB.waitForFunction((names) => names.every((n) => document.body.innerText.includes(n)
    || [...document.querySelectorAll('input')].some((i) => i.value === n)),
    burstProviders, { timeout: 20000 });
  check('C4 all burst providers visible live in Models tab', true);
  await pageA.waitForFunction((names) => names.every((n) => document.body.innerText.includes(n)),
    burstNames.filter((n) => n.startsWith('repo-')), { timeout: 20000 });
  check('C4 all burst lanes visible live in Overview tab', true, burstNames.filter((n) => n.startsWith('repo-')).join(','));

  // C5: no tab ever reloaded (markers survive only without reload)
  const markerA = await pageA.evaluate(() => (window as unknown as { __noReload?: string }).__noReload);
  const markerB = await pageB.evaluate(() => (window as unknown as { __noReload?: string }).__noReload);
  check('C5 no reload in either tab', markerA === 'A-1' && markerB === 'B-1', `${markerA}/${markerB}`);
});
