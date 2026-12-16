// UI polish checks (toy only, TODO.factory.7 P1-1; lane surface ported
// to the transcript screen in `.8` S4): badge tone semantics,
// Preflight/Backups disclosures, Models filter row height (the
// descendant-checkbox stretch regression), compact transcript,
// plan starters, {{task.plan}} blank warning, armed Load-built-in +
// caret variable insert, Activity pause-live, and mobile queued
// chips. Behavior-level only — see ./README.md; relax an assertion
// here only when the behavior is covered elsewhere, and say so in
// the check name. `.10` R7 port: quick prompts live in Options and
// Run settings is a collapsible Details section.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rig, makeRepo, TOY_CFG } from './harness.ts';
import type { Page } from 'playwright-core';
import type { Project } from '@factory/shared';

const openOptions = async (page: Page) => {
  const open = await page.locator('.prompt-disclosure').evaluate(
    (el) => (el as HTMLDetailsElement).open,
  );
  if (!open) await page.locator('.prompt-disclosure summary').click();
};

await rig({ prefix: 'factory-ui-polish-', bin: 'toy' }, async ({ scratch, boot, check, newPage, gotoHash, waitText }) => {
  const { call, poll, snapshot } = boot;
  const repo = makeRepo(scratch, 'ui-polish', { email: 'uipolish@factory.test' });
  writeFileSync(join(repo, 'TODO2.md'), '# second plan\n- [ ] slice two\n');
  execFileSync('git', ['-C', repo, 'add', '-A']);
  execFileSync('git', ['-C', repo, 'commit', '--quiet', '-m', 'live: second plan']);
  const project = await call<Project>('project.register', { repoPath: repo, config: TOY_CFG });
  // No turn queued yet: plan candidates must still list both files
  // for the prompt-line starter check below.

  const page = await newPage();
  await gotoHash(page, '/');
  await waitText(page, 'PREFLIGHT');

  // Badge tones: a normal idle lane is neutral, not amber "warn".
  const idleTone = await page.evaluate(() => {
    const card = document.querySelector('.lane-card');
    return card?.querySelector('.badge')?.className ?? '';
  });
  check('idle lane badge is neutral tone', idleTone.includes('neutral'), idleTone);

  const detailsWith = (text: string) => page.evaluate((t) => {
    const d = [...document.querySelectorAll('details')].find((el) => el.textContent.includes(t));
    return d ? d.open : null;
  }, text);
  const waitDetails = (text: string, open: boolean) => page.waitForFunction(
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

  // Lane: fresh transcript compact; starters; plan warning; queued chips.
  await gotoHash(page, `/projects/${project.id}`);
  await page.waitForFunction(() => document.querySelector('#prompt-line-input') !== null, null, { timeout: 15000 });
  const freshVoid = await page.locator('.lane-run .output-panel').count();
  check('never-run lane has no empty terminal panel', freshVoid === 0, `count=${freshVoid}`);
  await page.waitForFunction(
    () => document.querySelector('select[aria-label="Queue a plan"] option[value="TODO2.md"]') !== null,
    null, { timeout: 15000 },
  );
  const planOption = await page.locator('select[aria-label="Queue a plan"] option[value="TODO2.md"]').count();
  check('prompt line shows detected-plan starters', planOption >= 1, `count=${planOption}`);

  // {{task.plan}} warning: clear the plan file first (the prompt line
  // auto-adopts the first candidate), then type the variable.
  await page.locator('.prompt-disclosure summary', { hasText: 'Options' }).click();
  await page.getByLabel(/Plan file/).fill('');
  await page.fill('#prompt-line-input', 'Run {{task.plan}} please');
  await page.waitForFunction(
    () => document.body.innerText.includes('renders blank'),
    null, { timeout: 10000 },
  );
  check('{{task.plan}} without plan file warns', true);
  await page.getByLabel(/Plan file/).fill('TODO.md');
  await page.waitForFunction(
    () => !document.body.innerText.includes('renders blank'),
    null, { timeout: 10000 },
  );
  check('warning clears once a plan file is set', true);

  // Plan starter queues a turn; with the system paused the turn stays
  // pending so its chip is stable mid-check (no dispatch race).
  await call('system.pause');
  try {
    await page.getByLabel('Queue a plan').selectOption('TODO2.md');
    await page.waitForFunction(
      () => document.querySelector('.plan-groups')?.textContent?.includes('TODO2.md') ?? false,
      null, { timeout: 15000 },
    );
    check('plan starter queues a turn shown in plan groups', true);
  } finally {
    await call('system.resume');
  }

  // Settings: caret insert, then armed Load-built-in.
  await page.getByRole('button', { name: /Details/ }).click();
  await page.locator('.panel-section > summary', { hasText: 'Run settings' }).click();
  const workPrompt = page.getByPlaceholder('Empty = built-in prompt.').first();
  await workPrompt.click();
  await workPrompt.fill('Do X now');
  await workPrompt.evaluate((el) => { const ta = el as HTMLTextAreaElement; ta.focus(); ta.setSelectionRange(5, 5); });
  await page.getByText(/Insert a variable/).click();
  await page.getByRole('button', { name: '{{task.path}}', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector<HTMLTextAreaElement>('textarea[placeholder="Empty = built-in prompt."]')?.value === 'Do X {{task.path}} now',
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
      const v = document.querySelector<HTMLTextAreaElement>('textarea[placeholder="Empty = built-in prompt."]')?.value ?? '';
      return v.length > 10 && v !== 'Do X {{task.path}} now';
    },
    null, { timeout: 10000 },
  );
  check('armed Load-built-in replaces with the built-in prompt', true);

  await page.getByRole('button', { name: 'Close' }).click();
  // Quick prompt completes; finished short output shrinks the block.
  await gotoHash(page, `/projects/${project.id}`);
  await openOptions(page);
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
  check('finished short output block is content-height', doneH > 0 && doneH < 300, `height=${doneH}`);

  // Activity pause-live.
  await gotoHash(page, '/activity');
  await waitText(page, 'Pause live');
  await page.getByRole('button', { name: /Pause live/ }).click();
  await waitText(page, 'Live paused');
  check('Activity pause-live stops the tail with a notice', true);

  // Mobile: queued chips fit the viewport (no table, no side-scroll).
  // System paused so the queued turn stays pending/stable mid-check.
  await call('system.pause');
  await call('turn.create', { projectId: project.id, path: 'TODO.md' });
  const mobile = await newPage('mobile');
  await mobile.setViewportSize({ width: 390, height: 844 });
  await gotoHash(mobile, `/projects/${project.id}`);
  await mobile.waitForFunction(
    () => document.querySelector('.plan-groups')?.textContent?.includes('TODO.md') ?? false,
    null, { timeout: 30000 },
  );
  const overflow = await mobile.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('mobile queued plans fit without side-scroll', overflow <= 1, `overflow=${overflow}`);
  await call('system.resume');
});
