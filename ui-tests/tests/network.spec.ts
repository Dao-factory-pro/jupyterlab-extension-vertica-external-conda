import { expect, test } from '@jupyterlab/galata';

import { mockApi } from './mock-api';

test.use({ autoGoto: false });

test('D-72 : une requête de données vers l’extérieur est signalée dans le navigateur', async ({
  page
}) => {
  const mock = await mockApi(page);
  // L'adresse externe est simulée : aucun paquet ne sort du test.
  await page.route('https://exemple.invalid/**', route =>
    route.fulfill({
      status: 200,
      body: 'x',
      headers: { 'access-control-allow-origin': '*' }
    })
  );
  await page.goto();
  await page.evaluate(() =>
    fetch('https://exemple.invalid/donnees')
      .then(r => r.text())
      .catch(() => '')
  );
  await expect(
    page.getByText(/Requête de données vers une adresse extérieure/).first()
  ).toBeVisible();
  await expect(page.getByText(/exemple\.invalid/).first()).toBeVisible();
  // Les appels de l'extension, eux, restent sur le serveur Jupyter.
  expect(mock.calls.every(c => !c.includes('exemple.invalid'))).toBe(true);
});
