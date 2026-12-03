import { expect, galata, test } from '@jupyterlab/galata';
import type { Page } from '@playwright/test';

import { mockApi } from './mock-api';

test.use({ autoGoto: false });

const TAB = '.jp-SideBar .lm-TabBar-tab[data-id="vertica-explorer:panel"]';
const row = (page: Page, label: string) =>
  page.locator('[role="treeitem"]', { hasText: label }).first();

async function openTree(page: Page): Promise<void> {
  await mockApi(page);
  await page.goto();
  await page.locator(TAB).click();
  await page.getByLabel('Connection', { exact: true }).selectOption('prod');
  await row(page, 'public').click();
  await row(page, 'public').press('ArrowRight');
  await expect(row(page, 'clients')).toBeVisible();
}

async function checkEnglishInterface(page: Page): Promise<void> {
  await openTree(page);
  // Panneau : filtre, portée, contexte, boutons.
  await expect(page.getByLabel('Search the tree')).toBeVisible();
  await expect(page.getByLabel('Filter on')).toBeVisible();
  await expect(page.getByText('All schemas')).toBeVisible();
  await row(page, 'public').click({ button: 'right' });
  await page
    .getByRole('menuitem', {
      name: 'Limit the filter to this schema',
      exact: true
    })
    .click();
  await expect(
    page.getByRole('button', { name: 'Remove this schema from the filter' })
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();
  await expect(
    page.getByRole('treeitem', { name: /Tables/ }).first()
  ).toBeVisible();
  // Menu contextuel : commandes traduites.
  await row(page, 'clients').click({ button: 'right' });
  for (const name of [
    'Copy name',
    'Copy name with schema',
    'Generate a SELECT',
    'Insert the name',
    'Preview',
    'Statistics',
    'SQL query'
  ]) {
    await expect(
      page.getByRole('menuitem', { name, exact: true })
    ).toBeVisible();
  }
  await page.getByRole('menuitem', { name: 'Preview', exact: true }).click();
  const widget = page.locator('.jp-VerticaExplorer-previewWidget:visible');
  await expect(widget).toContainText('Object');
  await expect(widget).toContainText('Duration');
  await expect(widget.getByRole('group', { name: 'Object' })).toContainText(
    'Table'
  );
  await expect(
    page.locator('.lm-DockPanel-tabBar .lm-TabBar-tabLabel', {
      hasText: 'public.clients'
    })
  ).toBeVisible();
  // Bascule vers les statistiques : en-têtes de colonnes et légende.
  await widget.getByRole('button', { name: 'Statistics' }).click();
  await expect(
    widget.getByRole('columnheader', { name: 'Non-null' })
  ).toBeVisible();
  await expect(widget.getByRole('group', { name: 'Legend' })).toBeVisible();
  // Éditeur SQL.
  await page.getByRole('button', { name: 'New SQL query' }).click();
  const sql = page.locator('.jp-VerticaExplorer-sqlTab:visible');
  await expect(sql.getByRole('button', { name: 'Run' })).toBeVisible();
  await expect(sql).toContainText('Write a query, then run it.');
}

test.describe('CA-L0-13 : réglage language = en', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      'jupyterlab-vertica-explorer:plugin': { language: 'en' }
    }
  });

  test('CA-L0-13 : panneau, menus, aperçu, statistiques et éditeur SQL en anglais', async ({
    page
  }) => {
    await checkEnglishInterface(page);
  });
});

test.describe('CA-L0-13 : réglage language = auto', () => {
  test.use({
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      'jupyterlab-vertica-explorer:plugin': { language: 'auto' }
    }
  });

  test('CA-L0-13 : « auto » suit la langue de JupyterLab (anglais dans ce test)', async ({
    page
  }) => {
    await openTree(page);
    await expect(page.getByLabel('Search the tree')).toBeVisible();
  });
});
