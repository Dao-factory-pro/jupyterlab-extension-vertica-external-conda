import { expect, test } from '@jupyterlab/galata';
import type { Page } from '@playwright/test';

import { mockApi } from './mock-api';

test.use({ autoGoto: false });

async function open(page: Page): Promise<void> {
  await page.goto();
  await page
    .locator('.jp-SideBar .lm-TabBar-tab[data-id="vertica-explorer:panel"]')
    .click();
}

test.describe('CA-L14-07 : boite d’authentification', () => {
  test('AUTH_FAILED : S’authentifier, mot de passe refusé puis accepté', async ({
    page
  }) => {
    const mock = await mockApi(page);
    mock.authRequired = true;
    await open(page);
    await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
    await page.getByRole('button', { name: 'S’authentifier…' }).click();
    const dialog = page.locator('.jp-VerticaExplorer-authDialog');
    await expect(dialog.getByLabel('Identifiant')).toHaveValue('alice');
    // Mot de passe refusé : message, champ vidé, la boite reste ouverte.
    await dialog.getByLabel('Mot de passe').fill('mauvais-mot-de-passe-fictif');
    await dialog.getByRole('button', { name: 'Se connecter' }).click();
    await expect(dialog.getByRole('alert')).toContainText('refusé');
    await expect(dialog.getByLabel('Mot de passe')).toHaveValue('');
    // Mot de passe correct : la boite se ferme et l'arbre se charge.
    await dialog.getByLabel('Mot de passe').fill(mock.authAccepted);
    await dialog.getByRole('button', { name: 'Se connecter' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.locator('[role="treeitem"]', { hasText: 'public' }).first()
    ).toBeVisible();
    expect(mock.authBodies).toHaveLength(2);
    expect(mock.authBodies[1]).toMatchObject({ login: 'alice', write: false });
  });

  test('connexion non chiffrée : avertissement affiché', async ({ page }) => {
    const mock = await mockApi(page);
    mock.authRequired = true;
    mock.encrypted = false;
    await open(page);
    await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
    await page.getByRole('button', { name: 'S’authentifier…' }).click();
    await expect(page.locator('.jp-VerticaExplorer-authDialog')).toContainText(
      'pas chiffrée'
    );
  });

  test('Échap ferme la boite sans appeler le serveur', async ({ page }) => {
    const mock = await mockApi(page);
    mock.authRequired = true;
    await open(page);
    await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
    await page.getByRole('button', { name: 'S’authentifier…' }).click();
    const dialog = page.locator('.jp-VerticaExplorer-authDialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(mock.authBodies).toHaveLength(0);
  });
});
