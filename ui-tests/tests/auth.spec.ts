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

test.describe('CA-L22-08 : état du ticket Kerberos', () => {
  const ticket = {
    available: true,
    reason: null,
    principal: 'alice@EXEMPLE.TEST'
  } as const;

  test('ticket valide : la ligne d’état s’affiche, sans bouton', async ({
    page
  }) => {
    const mock = await mockApi(page);
    mock.ticket = {
      ...ticket,
      state: 'ok',
      expiresInS: 36000,
      renewalFailed: false
    };
    await open(page);
    await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
    const line = page.locator('.jp-VerticaExplorer-ticket');
    await expect(line).toContainText('Ticket Kerberos valide');
    await expect(line.getByRole('button')).toHaveCount(0);
  });

  test('aucun ticket : « Se connecter » ouvre la boîte d’authentification', async ({
    page
  }) => {
    const mock = await mockApi(page);
    mock.ticket = {
      ...ticket,
      state: 'absent',
      expiresInS: null,
      renewalFailed: false
    };
    await open(page);
    await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
    const line = page.locator('.jp-VerticaExplorer-ticket');
    await expect(line).toContainText('Aucun ticket Kerberos valide');
    await line.getByRole('button', { name: 'Se connecter' }).click();
    const dialog = page.locator('.jp-VerticaExplorer-authDialog');
    await expect(dialog).toBeVisible();
    // CA-L24-02 : boîte simple (lot 24) : login, mot de passe, deux boutons ; pas de ligne de ticket ni de consigne.
    await expect(dialog.getByLabel('Identifiant')).toBeVisible();
    await expect(dialog.getByLabel('Mot de passe')).toBeVisible();
    await expect(dialog).not.toContainText('terminal');
    await expect(dialog.locator('.jp-VerticaExplorer-ticket')).toHaveCount(0);
  });

  test('ticket non renouvelable : le message dit de se connecter à nouveau', async ({
    page
  }) => {
    const mock = await mockApi(page);
    mock.ticket = {
      ...ticket,
      state: 'expiring',
      expiresInS: 600,
      renewalFailed: true
    };
    await open(page);
    await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
    await expect(page.locator('.jp-VerticaExplorer-ticket')).toContainText(
      'non renouvelable'
    );
  });

  test('sans Kerberos sur le serveur : aucune ligne d’état', async ({
    page
  }) => {
    await mockApi(page);
    await open(page);
    await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
    await expect(page.locator('.jp-VerticaExplorer-ticket')).toHaveCount(0);
  });
});
