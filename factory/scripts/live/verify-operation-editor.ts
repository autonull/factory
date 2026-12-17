// Operation editor live check (toy only, R9): the Operation dropdown
// opens the editor for existing operations (customize + queue), built-in
// templates (Add operation…), and custom operations (Add customized…).
// The Plan dropdown accepts custom paths beyond detected files.
// Progress/feedback markers in plan files are parsed into turn meta.
// Manual script — see ./README.md.
import { rig, makeRepo, TOY_CFG } from './harness.ts';
import type { Page } from 'playwright-core';

interface Project { id: string }

const openOptions = async (page: Page) => {
  const open = await page.locator('.prompt-disclosure').evaluate(
    (el) => (el as HTMLDetailsElement).open,
  );
  if (!open) await page.locator('.prompt-disclosure summary').click();
};

await rig({ prefix: 'factory-op-editor-', bin: 'toy' }, async ({ scratch, boot, check, newPage, gotoHash }) => {
  const { call } = boot;
  const repo = makeRepo(scratch, 'op-editor');
  const project = await call<Project>('project.register', { repoPath: repo, config: TOY_CFG });
  await call('system.resume');

  const page = await newPage();
  await gotoHash(page, `/projects/${project.id}`);
  await page.waitForFunction(() => document.querySelector('#prompt-line-input') !== null, null, { timeout: 15000 });

  // 1. Operation dropdown shows built-in templates and "Add operation…" / "Add customized…"
  await page.waitForFunction(
    () => document.querySelector('select[aria-label="Queue an operation"]') !== null,
    null, { timeout: 15000 },
  );
  const opOptions = await page.locator('select[aria-label="Queue an operation"] option').allTextContents();
  check('Operation dropdown has built-in templates', opOptions.some(o => o.includes('Implement plan')), JSON.stringify(opOptions));
  check('Operation dropdown has "Add operation…"', opOptions.includes('Add operation…'), JSON.stringify(opOptions));
  check('Operation dropdown has "Add customized…"', opOptions.includes('Add customized…'), JSON.stringify(opOptions));

  // 2. Select "Add operation…" → opens editor with template selector
  await page.getByLabel('Queue an operation').selectOption('__add__');
  await page.waitForFunction(
    () => document.querySelector('.modal-card')?.textContent?.includes('Add operation') ?? false,
    null, { timeout: 10000 },
  );
  check('Add operation modal opens with template selector', true);

  // 3. Pick a built-in template
  await page.locator('.modal-card select[aria-label="Operation template"]').selectOption('Implement plan');
  await page.waitForFunction(
    () => {
      const ta = document.querySelector('.modal-card textarea[aria-label="Operation prompt"]') as HTMLTextAreaElement | null;
      return ta?.value?.includes('{{task.plan}}') ?? false;
    },
    null, { timeout: 10000 },
  );
  check('Built-in template populates the editor', true);

  // 4. Name it and save (without queueing)
  await page.getByLabel('Operation name').fill('My Implement');
  await page.getByRole('button', { name: 'Add operation' }).click();
  await page.waitForFunction(
    () => !document.querySelector('.modal-card'),
    null, { timeout: 10000 },
  );
  check('Add operation saves and closes modal', true);

  // 5. The saved operation appears in the dropdown
  await page.waitForFunction(
    () => {
      const opts = document.querySelectorAll('select[aria-label="Queue an operation"] option');
      return [...opts].some(o => o.textContent.includes('My Implement'));
    },
    null, { timeout: 10000 },
  );
  const opOptionsAfterSave = await page.locator('select[aria-label="Queue an operation"] option').allTextContents();
  check('Saved operation appears in dropdown', opOptionsAfterSave.includes('My Implement'), JSON.stringify(opOptionsAfterSave));

  // 6. Select the saved operation → opens editor in "existing" mode (customize + queue)
  await page.getByLabel('Queue an operation').selectOption({ label: 'My Implement' });
  await page.waitForFunction(
    () => document.querySelector('.modal-card')?.textContent?.includes('Operation — customize and queue') ?? false,
    null, { timeout: 10000 },
  );
  check('Existing operation opens editor in customize mode', true);

  // 7. Verify the prompt is editable and queue it
  const editorPrompt = page.locator('.modal-card textarea[aria-label="Operation prompt"]');
  await editorPrompt.fill('Customized: {{task.plan}} — do the work');
  await page.getByRole('button', { name: 'Queue operation' }).click();
  await page.waitForFunction(
    () => !document.querySelector('.modal-card'),
    null, { timeout: 10000 },
  );
  check('Queue edited prompt works', true);

  // 8. Verify the turn was queued (plan group for TODO.md shows the operation)
  const planGroupsText = await page.evaluate(() => {
    const el = document.querySelector('.plan-groups');
    return el?.textContent ?? 'NOT FOUND';
  });
  console.log('DEBUG plan-groups text:', planGroupsText);
  // The operation is queued under TODO.md plan, so expand TODO.md and check for the operation
  await page.locator('.plan-group-header', { hasText: 'TODO.md' }).click();
  await page.waitForFunction(
    () => document.querySelector('.plan-groups')?.textContent?.includes('My Implement') ?? false,
    null, { timeout: 10000 },
  );
  check('Queued operation appears in TODO.md plan group', true);

  // 9. Add customized operation (custom, not from template)
  await page.getByLabel('Queue an operation').selectOption('__custom__');
  await page.waitForFunction(
    () => document.querySelector('.modal-card')?.textContent?.includes('Add customized operation') ?? false,
    null, { timeout: 10000 },
  );
  check('Add customized opens blank editor', true);

  await page.getByLabel('Operation name').fill('Custom Task');
  await page.getByLabel('Operation description').fill('A custom operation');
  await page.locator('.modal-card textarea[aria-label="Operation prompt"]').fill('Do something custom for {{task.plan}}');
  await page.getByRole('button', { name: 'Add & queue' }).click();
  await page.waitForFunction(
    () => !document.querySelector('.modal-card'),
    null, { timeout: 10000 },
  );
  check('Add customized saves, queues, and closes modal', true);

  // 10. Verify the custom operation was queued
  await page.waitForFunction(
    () => document.querySelector('.plan-groups')?.textContent?.includes('Custom Task') ?? false,
    null, { timeout: 15000 },
  );
  check('Custom operation queued in plan groups', true);

  // 11. Plan dropdown custom: type a custom plan path in Options and queue it
  await openOptions(page);
  await page.getByLabel(/Plan file/).fill('TODO3.md');
  await page.getByRole('button', { name: 'Queue this plan' }).click();
  await page.waitForFunction(
    () => document.querySelector('.plan-groups')?.textContent?.includes('TODO3.md') ?? false,
    null, { timeout: 15000 },
  );
  check('Custom plan path in Options queues a turn', true);

  // 12. Progress marker and feedback in plan file are parsed into turn meta
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  fs.writeFileSync(path.join(repo, 'TODO4.md'), '# plan with progress\n- [ ] slice\n<!-- factory:progress: 50% -->\n<!-- factory:feedback: halfway there -->\n');
  execFileSync('git', ['-C', repo, 'add', '-A']);
  execFileSync('git', ['-C', repo, 'commit', '--quiet', '-m', 'live: plan with progress']);

  // Refresh the lane to pick up new plan
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#prompt-line-input') !== null, null, { timeout: 15000 });

  // Wait for TODO4.md to appear in plan dropdown
  await page.waitForFunction(
    () => {
      const opts = document.querySelectorAll('select[aria-label="Queue a plan"] option');
      return [...opts].some(o => o.textContent.includes('TODO4.md'));
    },
    null, { timeout: 15000 },
  );

  // Queue the plan with progress
  await page.getByLabel('Queue a plan').selectOption('TODO4.md');
  await page.waitForFunction(
    () => document.querySelector('.plan-groups')?.textContent?.includes('TODO4.md') ?? false,
    null, { timeout: 15000 },
  );

  // Verify the turn's meta has progress and feedback
  await boot.poll('turn meta has progress 50', async () => {
    const snap = await boot.snapshot();
    const turns = snap.turnsByProject[project.id] ?? [];
    const todo4 = turns.find(t => t.path === 'TODO4.md');
    return todo4?.meta?.progress === 50 && todo4?.meta?.feedback === 'halfway there' ? true : null;
  }, 10000);
  check('Turn meta has progress 50 and feedback', true);
});

