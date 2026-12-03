import { expect, test } from '@jupyterlab/galata';
import type { Page } from '@playwright/test';

import { mockApi } from './mock-api';

test.use({ autoGoto: false });

const TAB = '.jp-SideBar .lm-TabBar-tab[data-id="vertica-explorer:panel"]';
const row = (page: Page, label: string) =>
  page.locator('[role="treeitem"]', { hasText: label }).first();

async function newSql(page: Page) {
  await mockApi(page);
  await page.goto();
  await page.locator(TAB).click();
  await page.getByLabel('Connexion', { exact: true }).selectOption('prod');
  await row(page, 'public').click();
  await page.getByRole('button', { name: 'Nouvelle requête SQL' }).click();
  const tab = page.locator('.jp-VerticaExplorer-sqlTab:visible');
  await expect(tab).toBeVisible();
  await page.locator('.jp-VerticaExplorer-sqlEditor .cm-content').click();
  return page.locator('.jp-VerticaExplorer-sqlEditor .cm-content');
}

const popup = (page: Page) => page.locator('.cm-tooltip-autocomplete');

test('CA-L13-06 : « clients » dans un éditeur vide propose SELECT * en tête et l’accepte au clavier', async ({
  page
}) => {
  const editor = await newSql(page);
  await page.keyboard.type('clients');
  await expect(popup(page)).toContainText('SELECT * FROM public.clients');
  await expect(popup(page)).toContainText('requête complète');
  await expect(popup(page).locator('li[aria-selected="true"]')).toContainText(
    'SELECT * FROM public.clients'
  );
  await page.waitForTimeout(250); // CodeMirror ignore Entrée juste après l'ouverture de la liste (interactionDelay)
  await page.keyboard.press('Enter');
  await expect(editor).toHaveText('SELECT * FROM public.clients');
});

test('CA-L13-06 : JOIN d’une seconde table propose alias et condition, avec le motif', async ({
  page
}) => {
  const editor = await newSql(page);
  await page.keyboard.type('SELECT * FROM clients c JOIN commandes ');
  await expect(popup(page)).toContainText('co ON c.id = co.client_id');
  await expect(popup(page)).toContainText('id ↔ client_id');
  await popup(page)
    .getByText('co ON c.id = co.client_id', { exact: true })
    .click();
  await expect(editor).toHaveText(
    'SELECT * FROM clients c JOIN commandes co ON c.id = co.client_id'
  );
});

test('CA-L13-11 : une table trouvée dans un autre schéma est écrite avec ce schéma', async ({
  page
}) => {
  const editor = await newSql(page);
  await page.keyboard.type('SELECT * FROM clients_');
  await expect(popup(page)).toContainText('ventes.clients_vip');
  await popup(page).getByText('ventes.clients_vip', { exact: true }).click();
  await expect(editor).toHaveText('SELECT * FROM ventes.clients_vip');
});

test('CA-L13-10 : une table ajoutée est écrite avec son schéma', async ({
  page
}) => {
  const editor = await newSql(page);
  await page.keyboard.type('SELECT * FROM clients c JOIN lar');
  await expect(popup(page)).toContainText('table · public');
  await popup(page).getByText('large', { exact: true }).click();
  await expect(editor).toHaveText('SELECT * FROM clients c JOIN public.large');
});
