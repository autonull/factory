// Models bulk enable/disable live check (toy only, P1-11): filtering
// by provider scopes the bulk buttons and their counts; Enable filtered
// flips every disabled row in the filter set with a count notice;
// Disable filtered is armed two-step (a filter change disarms it, so
// an armed confirm never lands on a different set than armed).
// Manual script — see ./README.md.
import { rig } from './harness.mjs';

await rig({ prefix: 'factory-models-bulk-', bin: 'hang' }, async ({ boot, check, newPage, pageErrors }) => {
  const { call } = boot;
  const provider = await call('provider.add', { name: 'bulk-provider', maxConcurrency: 1 });
  const mk = (identifier, enabled) => call('model.add', { providerId: provider.id, identifier, enabled });
  await mk('bulk/a', false);
  await mk('bulk/b', false);
  await mk('bulk/c', true);

  const page = await newPage();
  await page.goto(`http://127.0.0.1:${boot.port}/#/models`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('toy/toy-model'), null, { timeout: 20000 });

  const checkedByIdent = (ident) => page.evaluate((id) => {
    const row = [...document.querySelectorAll('tbody tr')]
      .find((tr) => tr.querySelector('td:nth-child(2)')?.textContent === id);
    return row?.querySelector('input[type="checkbox"]')?.checked ?? null;
  }, ident);

  // Scope to the bulk provider: counts reflect the filtered set only
  // (the enabled toy preset is filtered out).
  await page.getByLabel('Provider filter').selectOption({ label: 'bulk-provider' });
  await page.waitForFunction(
    () => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Enable 2 filtered'),
    null, { timeout: 15000 },
  );
  check('provider filter scopes counts (Enable 2 / Disable 1)',
    (await page.getByRole('button', { name: 'Disable 1 filtered' }).count()) === 1);
  check('setup row states a/b off, c on',
    (await checkedByIdent('bulk/a')) === false
    && (await checkedByIdent('bulk/b')) === false
    && (await checkedByIdent('bulk/c')) === true);

  // Enable filtered: one click, count notice, checkboxes flip live.
  await page.getByRole('button', { name: 'Enable 2 filtered' }).click();
  await page.waitForFunction(
    () => [...document.querySelectorAll('[role="status"]')]
      .some((el) => el.textContent.includes('Enabled 2 model(s) (1 already enabled)')),
    null, { timeout: 15000 },
  );
  check('enable notice reports updated/already counts', true);
  await page.waitForFunction(
    () => [...document.querySelectorAll('tbody tr')]
      .filter((tr) => tr.querySelector('td:nth-child(2)')?.textContent.startsWith('bulk/'))
      .every((tr) => tr.querySelector('input[type="checkbox"]')?.checked),
    null, { timeout: 15000 },
  );
  check('all filtered rows enabled after bulk enable', true);

  // Disable filtered: first click only arms.
  await page.getByRole('button', { name: 'Disable 3 filtered' }).click();
  await page.waitForFunction(
    () => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Confirm disable 3'),
    null, { timeout: 10000 },
  );
  check('disable arms instead of firing', (await checkedByIdent('bulk/c')) === true);

  // Changing the filter disarms: the armed confirm must not survive
  // into a differently-scoped set.
  await page.getByLabel('Search models').fill('bulk/b');
  await page.waitForFunction(
    () => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Disable 1 filtered'),
    null, { timeout: 10000 },
  );
  check('filter change disarms bulk-disable', true);

  // Arm again on the full set and confirm: all three flip off.
  await page.getByLabel('Search models').fill('');
  await page.waitForFunction(
    () => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Disable 3 filtered'),
    null, { timeout: 10000 },
  );
  await page.getByRole('button', { name: 'Disable 3 filtered' }).click();
  await page.getByRole('button', { name: 'Confirm disable 3' }).click();
  await page.waitForFunction(
    () => [...document.querySelectorAll('[role="status"]')]
      .some((el) => el.textContent.includes('Disabled 3 model(s) (0 already disabled)')),
    null, { timeout: 15000 },
  );
  check('confirmed bulk-disable reports counts', true);
  await page.waitForFunction(
    () => [...document.querySelectorAll('tbody tr')]
      .filter((tr) => tr.querySelector('td:nth-child(2)')?.textContent.startsWith('bulk/'))
      .every((tr) => !tr.querySelector('input[type="checkbox"]')?.checked),
    null, { timeout: 15000 },
  );
  check('all filtered rows disabled after confirmed bulk-disable', true);
  check('no page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
});
