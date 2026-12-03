import { expect, galata, test } from '@jupyterlab/galata';
import type { Page } from '@playwright/test';

import { mockApi } from './mock-api';

test.use({ autoGoto: false });

const TAB = '.jp-SideBar .lm-TabBar-tab[data-id="vertica-explorer:panel"]';
const row = (page: Page, label: string) =>
  page.locator('[role="treeitem"]', { hasText: label }).first();

async function openTree(page: Page, connection: string): Promise<void> {
  await mockApi(page);
  await page.goto();
  await page.locator(TAB).click();
  await page.getByLabel(connection, { exact: true }).selectOption('prod');
  await row(page, 'public').click();
  await row(page, 'public').press('ArrowRight');
  await expect(row(page, 'clients')).toBeVisible();
}

async function expectHelp(
  page: Page,
  scope: ReturnType<Page['locator']>,
  label: { help: string; close: string },
  title: RegExp
): Promise<void> {
  await scope.getByRole('button', { name: label.help, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(title);
  expect(await dialog.locator('li').count()).toBeGreaterThanOrEqual(4);
  await dialog.getByRole('button', { name: label.close }).click();
  await expect(dialog).toHaveCount(0, { timeout: 15000 });
}

test('CA-L0-14 : un bouton « ? » dans le panneau, l’aperçu, les statistiques et l’éditeur SQL', async ({
  page
}) => {
  await openTree(page, 'Connexion');
  const fr = { help: 'Aide', close: 'Fermer' };
  // Panneau
  await expectHelp(
    page,
    page.locator('.jp-VerticaExplorer-body'),
    fr,
    /Explorateur Vertica/
  );
  // Aperçu (Échap ferme aussi)
  await row(page, 'clients').click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Prévisualiser', exact: true })
    .click();
  const tab = page.locator('.jp-VerticaExplorer-previewWidget:visible');
  await tab.getByRole('button', { name: 'Aide', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Aperçu');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0, {
    timeout: 15000
  });
  // Statistiques (même onglet, bascule)
  await tab.getByRole('button', { name: 'Statistiques' }).click();
  await expectHelp(page, tab, fr, /Statistiques/);
  // Éditeur SQL
  await page.getByRole('button', { name: 'Nouvelle requête SQL' }).click();
  await expectHelp(
    page,
    page.locator('.jp-VerticaExplorer-sqlTab:visible'),
    fr,
    /Éditeur SQL/
  );
});

test.describe('aide en anglais', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      'jupyterlab-vertica-explorer:plugin': { language: 'en' }
    }
  });

  test('CA-L0-14 : l’aide est en anglais avec « language = en »', async ({
    page
  }) => {
    await openTree(page, 'Connection');
    const en = { help: 'Help', close: 'Close' };
    await expectHelp(
      page,
      page.locator('.jp-VerticaExplorer-body'),
      en,
      /Vertica Explorer/
    );
    await page
      .getByRole('button', { name: 'Help', exact: true })
      .first()
      .click();
    const text = await page.getByRole('dialog').innerText();
    expect(text).toContain('Choose a connection');
    expect(text).not.toMatch(/[éèêàçùôîâû]/);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'New SQL query' }).click();
    await expectHelp(
      page,
      page.locator('.jp-VerticaExplorer-sqlTab:visible'),
      en,
      /SQL editor/
    );
  });
});
